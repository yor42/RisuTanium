//! The pieces of the held-temp batch commit (`store2_put_batch`): a temp that stays
//! open until its flush, a writeback kick whose result is checked, and the
//! executor that runs one flush per held file from a few worker threads.
//!
//! The kick (`sync_file_range` with the write flag) only starts writeback; it is
//! never the step that makes data safe. Each file is made durable by its own
//! `fsync`, and both the kick and every `fsync` result are checked.
//!
//! `sync_batch` is the flush of a pull's files. Where `commit_unsynced` hands a
//! file to its drive without flushing the drive, the files are made durable by
//! one later drive flush per folder, and every result of that flush is checked.

use std::collections::HashSet;
use std::fs::{self, File};
use std::io;
use std::path::{Path, PathBuf};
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

/// Makes every file of `paths` durable with one drive flush per folder instead of one per file, and returns one result
/// per path, in input order. `commit` hands a file's data and metadata to the drive without flushing the drive; `full`
/// flushes a file and then the drive.
///
/// No path is `Ok` before a successful drive flush that began after every file of the call was handed to the drive.
/// Every `commit` has returned before the first `full`. A file whose `commit` did not succeed, for whatever reason, gets
/// `full` on the calling thread. Then each folder with a file still `Ok` gets one `full` of the first of them. A drive
/// flush that fails may have lost any write of the call, so it turns every `Ok` into `Err` and no folder flush follows it. A
/// failed `full` of the fallback counts as a failed drive flush unless it says the file could not be opened (`NotFound`
/// or `PermissionDenied`), which fails that file alone.
#[cfg_attr(not(windows), allow(dead_code))]
pub(crate) fn sync_batch(
    paths: &[PathBuf],
    commit: impl Fn(&Path) -> io::Result<()> + Sync,
    full: impl Fn(&Path) -> io::Result<()>,
) -> Vec<io::Result<()>> {
    let mut results = sync_concurrently(paths, |path| commit(path));
    let mut drive_failed = false;
    for (path, result) in paths.iter().zip(results.iter_mut()) {
        if result.is_err() {
            *result = full(path);
            if let Err(error) = result {
                drive_failed |= !matches!(error.kind(), io::ErrorKind::NotFound | io::ErrorKind::PermissionDenied);
            }
        }
    }
    if !drive_failed {
        let mut folders = HashSet::new();
        for (path, result) in paths.iter().zip(&results) {
            if result.is_ok() && folders.insert(path.parent()) && full(path).is_err() {
                drive_failed = true;
                break;
            }
        }
    }
    if drive_failed {
        for result in results.iter_mut().filter(|result| result.is_ok()) {
            *result = Err(io::Error::new(io::ErrorKind::Other, "a drive flush of this call failed"));
        }
    }
    results
}

/// Whether a file system takes a commit without a drive flush that a later drive flush then covers: a local disk with
/// NTFS. `device_type` and `characteristics` are those of the volume that holds the file.
#[cfg_attr(not(windows), allow(dead_code))]
pub(crate) fn no_sync_is_covered(device_type: u32, characteristics: u32, fs_name: &str) -> bool {
    const FILE_DEVICE_DISK: u32 = 7;
    const FILE_REMOTE_DEVICE: u32 = 0x10;
    device_type == FILE_DEVICE_DISK && characteristics & FILE_REMOTE_DEVICE == 0 && fs_name == "NTFS"
}

/// Hands the data and metadata of one file to its drive and sends the drive no flush, so the file is durable only after
/// a later drive flush. `Ok` only where `no_sync_is_covered` holds for the volume of the open file; anything else is an
/// error, and the file then needs a full flush.
#[cfg(windows)]
pub(crate) fn commit_unsynced(path: &Path) -> io::Result<()> {
    use std::ffi::c_void;
    use std::os::windows::io::AsRawHandle;

    #[repr(C)]
    struct IoStatusBlock {
        status: usize,
        information: usize,
    }
    #[repr(C)]
    struct DeviceInformation {
        device_type: u32,
        characteristics: u32,
    }
    #[repr(C)]
    struct AttributeInformation {
        attributes: u32,
        max_component: i32,
        name_bytes: u32,
        name: [u16; 32],
    }

    #[link(name = "ntdll")]
    extern "system" {
        fn NtQueryVolumeInformationFile(file: *mut c_void, status: *mut IoStatusBlock, info: *mut c_void, length: u32, class: i32) -> i32;
        fn NtFlushBuffersFileEx(file: *mut c_void, flags: u32, parameters: *mut c_void, size: u32, status: *mut IoStatusBlock) -> i32;
    }

    const FS_ATTRIBUTE_CLASS: i32 = 5;
    const FS_DEVICE_CLASS: i32 = 4;
    const FLUSH_FLAGS_NO_SYNC: u32 = 2;

    let file = fs::OpenOptions::new().write(true).open(path)?;
    let handle = file.as_raw_handle();
    let unsupported = |what: &str| io::Error::new(io::ErrorKind::Unsupported, what.to_owned());

    let mut status = IoStatusBlock { status: 0, information: 0 };
    let mut device = DeviceInformation { device_type: 0, characteristics: 0 };
    let mut attribute = AttributeInformation { attributes: 0, max_component: 0, name_bytes: 0, name: [0; 32] };
    // SAFETY: `file` is open for the whole call, `status` and the buffer outlive it, and the length given is the
    // buffer's size. The handle is synchronous, so nothing is written after the call returns.
    let queried = unsafe {
        NtQueryVolumeInformationFile(
            handle,
            &mut status,
            (&mut device as *mut DeviceInformation).cast(),
            std::mem::size_of::<DeviceInformation>() as u32,
            FS_DEVICE_CLASS,
        )
    };
    if queried != 0 {
        return Err(unsupported("the volume's device could not be read"));
    }
    // SAFETY: as above.
    let queried = unsafe {
        NtQueryVolumeInformationFile(
            handle,
            &mut status,
            (&mut attribute as *mut AttributeInformation).cast(),
            std::mem::size_of::<AttributeInformation>() as u32,
            FS_ATTRIBUTE_CLASS,
        )
    };
    if queried != 0 {
        return Err(unsupported("the volume's file system could not be read"));
    }
    let name = attribute.name.get(..attribute.name_bytes as usize / 2).map(String::from_utf16_lossy).unwrap_or_default();
    if !no_sync_is_covered(device.device_type, device.characteristics, &name) {
        return Err(unsupported("this volume needs a full flush"));
    }
    // SAFETY: `file` is open with write access for the whole call, `status` outlives it and no parameters are passed.
    let flushed = unsafe { NtFlushBuffersFileEx(handle, FLUSH_FLAGS_NO_SYNC, std::ptr::null_mut(), 0, &mut status) };
    // Only 0 counts: another success code, STATUS_PENDING included, does not say the data reached the drive.
    if flushed != 0 {
        return Err(io::Error::new(io::ErrorKind::Other, format!("the commit answered status {flushed:#010x}")));
    }
    Ok(())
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

    /// Paths that are never opened: the steps under test are closures.
    fn paths(names: &[&str]) -> Vec<PathBuf> {
        names.iter().map(PathBuf::from).collect()
    }

    fn name_of(path: &Path) -> String {
        path.to_str().expect("a plain name").to_owned()
    }

    fn oks(results: &[io::Result<()>]) -> Vec<bool> {
        results.iter().map(|result| result.is_ok()).collect()
    }

    #[test]
    fn sync_batch_has_every_commit_returned_before_the_first_full_flush() {
        let items = paths(&["a/1", "a/2", "a/3", "a/4", "a/5", "a/6", "a/7", "a/8"]);
        let committed = AtomicU64::new(0);
        let seen = std::cell::RefCell::new(Vec::new());
        let results = sync_batch(
            &items,
            |_| {
                std::thread::sleep(Duration::from_millis(5));
                committed.fetch_add(1, Ordering::SeqCst);
                Ok(())
            },
            |_| {
                seen.borrow_mut().push(committed.load(Ordering::SeqCst));
                Ok(())
            },
        );
        assert_eq!(oks(&results), vec![true; 8]);
        assert_eq!(seen.into_inner(), vec![8], "one drive flush, after all the commits");
    }

    /// The results and the files `full` ran for, when the commit of `a/2` fails and `full` of it answers `fallback`.
    fn with_one_failed_commit(fallback: Option<io::ErrorKind>) -> (Vec<bool>, Vec<String>) {
        let items = paths(&["a/1", "a/2", "a/3"]);
        let calls = std::cell::RefCell::new(Vec::new());
        let results = sync_batch(
            &items,
            |path| if name_of(path) == "a/2" { Err(io::Error::from(io::ErrorKind::Unsupported)) } else { Ok(()) },
            |path| {
                calls.borrow_mut().push(name_of(path));
                match fallback {
                    Some(kind) if name_of(path) == "a/2" => Err(io::Error::from(kind)),
                    _ => Ok(()),
                }
            },
        );
        (oks(&results), calls.into_inner())
    }

    #[test]
    fn sync_batch_gives_a_failed_commit_a_full_flush_that_decides_it() {
        assert_eq!(with_one_failed_commit(None), (vec![true; 3], vec!["a/2".to_owned(), "a/1".to_owned()]));
        for kind in [io::ErrorKind::NotFound, io::ErrorKind::PermissionDenied] {
            assert_eq!(with_one_failed_commit(Some(kind)).0, vec![true, false, true], "{kind:?}: a file that does not open fails alone");
        }
        let (results, calls) = with_one_failed_commit(Some(io::ErrorKind::Other));
        assert_eq!(results, vec![false; 3], "a failed drive flush fails every file of the call");
        assert_eq!(calls, ["a/2"], "no drive flush follows a failed one");
    }

    #[test]
    fn sync_batch_flushes_a_folder_whose_first_file_does_not_open_through_the_next_one() {
        let items = paths(&["a/1", "a/2", "a/3"]);
        let calls = std::cell::RefCell::new(Vec::new());
        let missing = |path: &Path| if name_of(path) == "a/1" { Err(io::Error::from(io::ErrorKind::NotFound)) } else { Ok(()) };
        let results = sync_batch(&items, missing, |path| {
            calls.borrow_mut().push(name_of(path));
            missing(path)
        });
        assert_eq!(oks(&results), vec![false, true, true]);
        assert_eq!(calls.into_inner(), ["a/1", "a/2"], "the files left are not answered without a drive flush");
    }

    #[test]
    fn sync_batch_gives_every_file_of_a_panicked_worker_a_full_flush() {
        let items = paths(&["a/0", "a/1", "a/2", "a/3", "a/4", "a/5", "a/6", "a/7", "a/8", "a/9"]);
        let calls = std::cell::RefCell::new(Vec::new());
        let results = sync_batch(
            &items,
            |path| {
                if name_of(path) == "a/5" {
                    panic!("commit panic");
                }
                Ok(())
            },
            |path| {
                calls.borrow_mut().push(name_of(path));
                Ok(())
            },
        );
        assert_eq!(oks(&results), vec![true; 10]);
        assert_eq!(calls.into_inner(), ["a/1", "a/5", "a/9", "a/0"], "the lost worker's files, then the drive flush");
    }

    #[test]
    fn sync_batch_flushes_the_drive_once_per_folder_and_a_failure_fails_every_file() {
        let items = paths(&["a/1", "a/2", "b/3", "b/4"]);
        let run = |failing: Option<&str>| {
            let calls = std::cell::RefCell::new(Vec::new());
            let results = sync_batch(&items, |_| Ok(()), |path| {
                calls.borrow_mut().push(name_of(path));
                if failing == Some(name_of(path).as_str()) {
                    Err(io::Error::from(io::ErrorKind::Other))
                } else {
                    Ok(())
                }
            });
            (oks(&results), calls.into_inner())
        };
        assert_eq!(run(None), (vec![true; 4], vec!["a/1".to_owned(), "b/3".to_owned()]));
        assert_eq!(run(Some("a/1")), (vec![false; 4], vec!["a/1".to_owned()]), "neither a second file of the folder nor another folder is tried");
        assert_eq!(run(Some("b/3")), (vec![false; 4], vec!["a/1".to_owned(), "b/3".to_owned()]), "a folder flushed earlier is failed too");
    }

    #[test]
    fn only_a_local_ntfs_disk_takes_a_commit_without_a_drive_flush() {
        assert!(no_sync_is_covered(7, 0, "NTFS"));
        assert!(no_sync_is_covered(7, 0x2_0000, "NTFS"), "another characteristic does not matter");
        for name in ["ReFS", "FAT32", "exFAT", "", "ntfs", "NTFS2"] {
            assert!(!no_sync_is_covered(7, 0, name), "{name:?}");
        }
        assert!(!no_sync_is_covered(7, 0x10, "NTFS"), "a remote volume");
        assert!(!no_sync_is_covered(7, 0x2_0010, "NTFS"), "a remote volume with another characteristic");
        assert!(!no_sync_is_covered(0x14, 0, "NTFS"), "a network file system device");
    }

    #[cfg(windows)]
    #[test]
    fn commit_unsynced_takes_a_temp_file_and_refuses_a_missing_one() {
        let dir = std::env::temp_dir().join(format!("risu-commit-{}", uuid::Uuid::new_v4().simple()));
        fs::create_dir_all(&dir).unwrap();
        let file = dir.join("f");
        fs::write(&file, b"x").unwrap();
        commit_unsynced(&file).expect("the temp directory must be on a local NTFS disk");
        assert_eq!(commit_unsynced(&dir.join("missing")).unwrap_err().kind(), io::ErrorKind::NotFound);
        fs::remove_dir_all(&dir).unwrap();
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
