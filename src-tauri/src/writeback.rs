//! The pieces of the held-temp batch commit (`store2_put_batch`): a temp that stays
//! open until its flush, a writeback kick whose result is checked, and the
//! executor that runs one flush per held file from a few worker threads.
//!
//! The kick (`sync_file_range` with the write flag) only starts writeback; it is
//! never the step that makes data safe. Each file is made durable by its own
//! `fsync`, and both the kick and every `fsync` result are checked.

use std::fs::{self, File};
use std::io;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};

/// Worker threads that run the per-file flushes of one batch.
const WORKERS: usize = 4;

/// The errors that mean "the kick is not available here": `ENOSYS` and `EPERM`
/// on Linux and Android, and `ErrorKind::Unsupported` (a missing symbol, and
/// `EOPNOTSUPP` as the standard library maps it).
const ENOSYS: i32 = 38;
const EPERM: i32 = 1;

/// A temp of the batch under way, open until its flush has returned.
pub struct HeldTemp {
    pub temp: PathBuf,
    pub file: File,
}

/// Whether a kick error only says the kick cannot be used on this system. Any
/// other kick error is a write-pass error and fails the batch.
pub fn kick_is_unavailable(error: &io::Error) -> bool {
    error.kind() == io::ErrorKind::Unsupported || matches!(error.raw_os_error(), Some(ENOSYS) | Some(EPERM))
}

/// Set once a kick answered "not available"; later batches then run the plain
/// per-file routine. Process wide, reset only by a restart.
static KICKS_OFF: AtomicBool = AtomicBool::new(false);

/// Whether this platform can kick and no kick has said otherwise.
pub fn kicks_usable() -> bool {
    cfg!(any(target_os = "linux", target_os = "android")) && !KICKS_OFF.load(Ordering::SeqCst)
}

pub fn disable_kicks() {
    KICKS_OFF.store(true, Ordering::SeqCst);
}

/// Starts writeback of the whole file. `Unsupported` when the symbol does not
/// resolve or the platform has none.
#[cfg(any(target_os = "linux", target_os = "android"))]
pub fn kick(file: &File) -> io::Result<()> {
    use std::os::fd::AsRawFd;
    use std::sync::OnceLock;
    type SyncFileRangeFn = unsafe extern "C" fn(libc::c_int, i64, i64, libc::c_uint) -> libc::c_int;
    // Resolved at run time: the NDK stub for API 24 may not carry the symbol, so a
    // direct link could stop the app loading.
    static SYMBOL: OnceLock<Option<SyncFileRangeFn>> = OnceLock::new();
    let symbol = *SYMBOL.get_or_init(|| {
        let name = b"sync_file_range\0";
        // SAFETY: `name` is NUL-terminated and RTLD_DEFAULT searches the loaded libraries.
        let address = unsafe { libc::dlsym(libc::RTLD_DEFAULT, name.as_ptr() as *const libc::c_char) };
        if address.is_null() {
            None
        } else {
            // SAFETY: the C library's `sync_file_range` has this signature.
            Some(unsafe { std::mem::transmute::<*mut libc::c_void, SyncFileRangeFn>(address) })
        }
    });
    let Some(call) = symbol else {
        return Err(io::Error::new(io::ErrorKind::Unsupported, "sync_file_range is not available"));
    };
    const SYNC_FILE_RANGE_WRITE: libc::c_uint = 2;
    // SAFETY: the descriptor is open for the whole call; offset 0 and length 0 mean the whole file.
    if unsafe { call(file.as_raw_fd(), 0, 0, SYNC_FILE_RANGE_WRITE) } == -1 {
        Err(io::Error::last_os_error())
    } else {
        Ok(())
    }
}

#[cfg(not(any(target_os = "linux", target_os = "android")))]
pub fn kick(_file: &File) -> io::Result<()> {
    Err(io::Error::new(io::ErrorKind::Unsupported, "no writeback kick on this platform"))
}

/// Runs `per_file` on every item from worker threads (items distributed by
/// index) and returns one result per item, in input order. Every worker is joined
/// before it returns. A worker that cannot be started, or that panics, leaves
/// failed results for its items. The caller must check every result.
pub fn sync_concurrently<T: Sync>(items: &[T], per_file: impl Fn(&T) -> io::Result<()> + Sync) -> Vec<io::Result<()>> {
    sync_concurrently_with(items, per_file, WORKERS, None)
}

/// `sync_concurrently` with the worker count given and, for a test, one worker
/// whose start is refused.
pub(crate) fn sync_concurrently_with<T: Sync>(
    items: &[T],
    per_file: impl Fn(&T) -> io::Result<()> + Sync,
    workers: usize,
    refuse_start: Option<usize>,
) -> Vec<io::Result<()>> {
    let count = items.len();
    let workers = workers.max(1).min(count.max(1));
    let mut slots: Vec<Option<io::Result<()>>> = Vec::with_capacity(count);
    slots.resize_with(count, || None);
    let per_file = &per_file;
    std::thread::scope(|scope| {
        let mut started = Vec::with_capacity(workers);
        for worker in 0..workers {
            let spawned = if refuse_start == Some(worker) {
                Err(io::Error::new(io::ErrorKind::WouldBlock, "the worker thread was not started"))
            } else {
                std::thread::Builder::new().spawn_scoped(scope, move || {
                    (worker..count).step_by(workers).map(|at| (at, per_file(&items[at]))).collect::<Vec<_>>()
                })
            };
            started.push((worker, spawned));
        }
        for (worker, spawned) in started {
            match spawned {
                Ok(handle) => {
                    if let Ok(done) = handle.join() {
                        for (at, result) in done {
                            slots[at] = Some(result);
                        }
                    }
                }
                Err(error) => {
                    for at in (worker..count).step_by(workers) {
                        slots[at] = Some(Err(io::Error::new(error.kind(), format!("sync worker not started: {}", error))));
                    }
                }
            }
        }
    });
    slots
        .into_iter()
        .map(|slot| slot.unwrap_or_else(|| Err(io::Error::new(io::ErrorKind::Other, "a sync worker ended without a result"))))
        .collect()
}

/// Creates `temp` (it must not exist), writes `bytes` without any flush and keeps
/// it open.
pub fn create_held(temp: &std::path::Path, bytes: &[u8]) -> io::Result<File> {
    use std::io::Write;
    let mut file = fs::OpenOptions::new().write(true).create_new(true).open(temp)?;
    file.write_all(bytes)?;
    Ok(file)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::AtomicU64;
    use std::time::Duration;

    #[test]
    fn sync_concurrently_returns_one_result_per_item_in_input_order() {
        let items: Vec<usize> = (0..9).collect();
        let results = sync_concurrently(&items, |_| Ok(()));
        assert_eq!(results.len(), 9);
        assert!(results.iter().all(|result| result.is_ok()));
        assert!(sync_concurrently::<usize>(&[], |_| Ok(())).is_empty());
        // The result of item i is the one the step returned for item i.
        let tagged = sync_concurrently(&items, |at| Err(io::Error::from_raw_os_error(*at as i32 + 100)));
        for (at, result) in tagged.iter().enumerate() {
            assert_eq!(result.as_ref().unwrap_err().raw_os_error(), Some(at as i32 + 100));
        }
    }

    #[test]
    fn sync_concurrently_reports_an_error_at_exactly_its_index() {
        let items: Vec<usize> = (0..10).collect();
        for failing in [9usize, 4, 0] {
            let results = sync_concurrently(&items, |at| if *at == failing { Err(io::Error::new(io::ErrorKind::Other, "boom")) } else { Ok(()) });
            let failed: Vec<usize> = results.iter().enumerate().filter(|(_, result)| result.is_err()).map(|(at, _)| at).collect();
            assert_eq!(failed, vec![failing]);
        }
    }

    #[test]
    fn sync_concurrently_maps_a_panicking_worker_to_a_failed_result() {
        let items: Vec<usize> = (0..6).collect();
        let results = sync_concurrently(&items, |at| {
            if *at == 3 {
                panic!("worker panic");
            }
            Ok(())
        });
        assert_eq!(results.len(), 6);
        let failed: Vec<usize> = results.iter().enumerate().filter(|(_, result)| result.is_err()).map(|(at, _)| at).collect();
        assert_eq!(failed, vec![3]);
    }

    #[test]
    fn sync_concurrently_maps_a_refused_worker_start_to_failed_results_and_still_joins_the_rest() {
        let items: Vec<usize> = (0..10).collect();
        let calls = AtomicU64::new(0);
        let results = sync_concurrently_with(
            &items,
            |_| {
                std::thread::sleep(Duration::from_millis(5));
                calls.fetch_add(1, Ordering::SeqCst);
                Ok(())
            },
            3,
            Some(1),
        );
        assert_eq!(results.len(), 10);
        let failed: Vec<usize> = results.iter().enumerate().filter(|(_, result)| result.is_err()).map(|(at, _)| at).collect();
        assert_eq!(failed, vec![1, 4, 7]);
        // Every worker that did start has finished by the time the call returned.
        assert_eq!(calls.load(Ordering::SeqCst), 7);
    }

    #[test]
    fn only_enosys_eperm_and_unsupported_mean_the_kick_is_unavailable() {
        assert!(kick_is_unavailable(&io::Error::from_raw_os_error(ENOSYS)));
        assert!(kick_is_unavailable(&io::Error::from_raw_os_error(EPERM)));
        assert!(kick_is_unavailable(&io::Error::new(io::ErrorKind::Unsupported, "none")));
        assert!(!kick_is_unavailable(&io::Error::from_raw_os_error(5)));
        assert!(!kick_is_unavailable(&io::Error::new(io::ErrorKind::Other, "disk")));
    }
}
