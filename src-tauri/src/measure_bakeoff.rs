//! Step 3 bake-off of the store2 batch commit (#1545, measurement builds only).
//! The whole module is compiled only with the `measure` Cargo feature and nothing
//! here is reachable from a release build. The arms below write synthetic units
//! into a scratch `store2/` under the app data directory, never into the real
//! one, and answer in one device session which commit order is cheapest:
//!
//! - `step1`: the per-unit reference routine (a directory flush per unit).
//! - `step2`: the shipped batch routine (one directory flush per batch).
//! - `h`: temps held open and unflushed, a checked writeback kick on each, one
//!   `fsync` per file, close, renames, one directory flush per directory.
//! - `hc`: as `h` with the per-file `fsync`s issued from a few worker threads.
//! - `p`, `s`: ceilings only. `syncfs` over the directory instead of per-file
//!   `fsync`; `s` adds a per-file wait-and-error read after it. They cannot ship
//!   (a `syncfs` design cannot report every write error on older kernels), so no
//!   production path references them.
//!
//! Every arm that renames does so only after its data commit step, and flushes
//! each directory once after the last rename (order B). A failure before the
//! renames leaves no final name and no temp; a failure during the renames removes
//! the temps not yet renamed. The platform calls (`sync_file_range`, `syncfs`)
//! sit behind `BakeKernel` so the order of the steps is tested on any host with a
//! recording double.

use crate::durable_write::{FileOps, RealOps};
use crate::native_measure::{put_batch_routine, BatchRows, Timing, WINDOW};
use crate::store2_put_batch::UnitOutcome;
use serde_json::{json, Value};
use std::fs::{self, File, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

const MAX_BATCHES: u32 = 300;
const MAX_UNITS: u32 = 64;
const MAX_BYTES: u32 = 65536;
/// Total size of the unrelated file the loaded run keeps writing.
const LOAD_TOTAL_MIB: u64 = 256;
/// Worker threads of the concurrent fsync arm.
const WORKERS: usize = 4;

/// `sync_file_range` flags (the same values on every Linux and Android ABI).
#[cfg_attr(not(unix), allow(dead_code))]
const SYNC_FILE_RANGE_WAIT_BEFORE: u32 = 1;
#[cfg_attr(not(unix), allow(dead_code))]
const SYNC_FILE_RANGE_WRITE: u32 = 2;
#[cfg_attr(not(unix), allow(dead_code))]
const SYNC_FILE_RANGE_WAIT_AFTER: u32 = 4;
/// The two errors that mean "the kick is not available here".
const ENOSYS: i32 = 38;
const EPERM: i32 = 1;

/// Names of the arms and the commands in the binary: a release-absence scan finds
/// them in a measurement build and in no release build. Each arm marker ends in `;`
/// so no marker is a prefix of another and the scan can tell `h` from `hc`.
pub(crate) const MARKER_STEP1: &str = "risu-bakeoff-arm-step1;";
pub(crate) const MARKER_STEP2: &str = "risu-bakeoff-arm-step2;";
pub(crate) const MARKER_H: &str = "risu-bakeoff-arm-h;";
pub(crate) const MARKER_HC: &str = "risu-bakeoff-arm-hc;";
pub(crate) const MARKER_P: &str = "risu-bakeoff-arm-p;";
pub(crate) const MARKER_S: &str = "risu-bakeoff-arm-s;";
const COMMAND_NAME: &str = "measure_bakeoff_run";

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Arm {
    Step1,
    Step2,
    H,
    Hc,
    P,
    S,
}

impl Arm {
    fn parse(name: &str) -> Result<Arm, String> {
        match name {
            "step1" => Ok(Arm::Step1),
            "step2" => Ok(Arm::Step2),
            "h" => Ok(Arm::H),
            "hc" => Ok(Arm::Hc),
            "p" => Ok(Arm::P),
            "s" => Ok(Arm::S),
            other => Err(format!("unknown arm {}", other)),
        }
    }

    fn name(self) -> &'static str {
        match self {
            Arm::Step1 => "step1",
            Arm::Step2 => "step2",
            Arm::H => "h",
            Arm::Hc => "hc",
            Arm::P => "p",
            Arm::S => "s",
        }
    }

    fn marker(self) -> &'static str {
        match self {
            Arm::Step1 => MARKER_STEP1,
            Arm::Step2 => MARKER_STEP2,
            Arm::H => MARKER_H,
            Arm::Hc => MARKER_HC,
            Arm::P => MARKER_P,
            Arm::S => MARKER_S,
        }
    }

    /// The arms that call the platform kernel through `BakeKernel`.
    fn needs_kernel(self) -> bool {
        matches!(self, Arm::H | Arm::Hc | Arm::P | Arm::S)
    }
}

/// The platform steps and the file steps the arms are ordered by. A real
/// implementation exists only on unix; the test double records every step and
/// fails a chosen one. The default methods are the real file system.
pub(crate) trait BakeKernel: Sync {
    /// Starts writeback of the whole file without waiting (`sync_file_range`, write flag).
    fn kick(&self, file: &File, path: &Path) -> io::Result<()>;
    /// Writes back the file system that holds `dir` and waits (`syncfs`).
    fn syncfs(&self, dir: &Path) -> io::Result<()>;
    /// Waits for writeback of the file and reads its error (`sync_file_range`, wait-write-wait).
    fn wait_range(&self, file: &File, path: &Path) -> io::Result<()>;
    fn fsync(&self, file: &File, _path: &Path) -> io::Result<()> {
        file.sync_all()
    }
    fn present(&self, path: &Path) -> io::Result<bool> {
        RealOps.is_file(path)
    }
    fn rename(&self, from: &Path, to: &Path) -> io::Result<()> {
        fs::rename(from, to)
    }
    fn sync_dir(&self, dir: &Path) -> io::Result<()> {
        RealOps.sync_dir(dir)
    }
    /// The name of the temp of unit `index`.
    fn temp_name(&self, _index: usize) -> String {
        RealOps.temp_name()
    }
}

/// `BakeKernel` that counts every call of the kernel it wraps and the kick
/// results, so the run can report them.
pub(crate) struct Counting<K> {
    inner: K,
    kicks: AtomicU64,
    kicks_ok: AtomicU64,
    kicks_enosys: AtomicU64,
    kicks_eperm: AtomicU64,
    fsyncs: AtomicU64,
    syncfs_calls: AtomicU64,
    waits: AtomicU64,
    dir_syncs: AtomicU64,
    renames: AtomicU64,
}

impl<K> Counting<K> {
    pub(crate) fn new(inner: K) -> Counting<K> {
        Counting {
            inner,
            kicks: AtomicU64::new(0),
            kicks_ok: AtomicU64::new(0),
            kicks_enosys: AtomicU64::new(0),
            kicks_eperm: AtomicU64::new(0),
            fsyncs: AtomicU64::new(0),
            syncfs_calls: AtomicU64::new(0),
            waits: AtomicU64::new(0),
            dir_syncs: AtomicU64::new(0),
            renames: AtomicU64::new(0),
        }
    }
}

fn bump(counter: &AtomicU64) {
    counter.fetch_add(1, Ordering::Relaxed);
}

impl<K: BakeKernel> BakeKernel for Counting<K> {
    fn kick(&self, file: &File, path: &Path) -> io::Result<()> {
        bump(&self.kicks);
        let result = self.inner.kick(file, path);
        match &result {
            Ok(()) => bump(&self.kicks_ok),
            Err(error) if error.raw_os_error() == Some(ENOSYS) => bump(&self.kicks_enosys),
            Err(error) if error.raw_os_error() == Some(EPERM) => bump(&self.kicks_eperm),
            Err(_) => {}
        }
        result
    }
    fn syncfs(&self, dir: &Path) -> io::Result<()> {
        bump(&self.syncfs_calls);
        self.inner.syncfs(dir)
    }
    fn wait_range(&self, file: &File, path: &Path) -> io::Result<()> {
        bump(&self.waits);
        self.inner.wait_range(file, path)
    }
    fn fsync(&self, file: &File, path: &Path) -> io::Result<()> {
        bump(&self.fsyncs);
        self.inner.fsync(file, path)
    }
    fn present(&self, path: &Path) -> io::Result<bool> {
        self.inner.present(path)
    }
    fn rename(&self, from: &Path, to: &Path) -> io::Result<()> {
        bump(&self.renames);
        self.inner.rename(from, to)
    }
    fn sync_dir(&self, dir: &Path) -> io::Result<()> {
        bump(&self.dir_syncs);
        self.inner.sync_dir(dir)
    }
    fn temp_name(&self, index: usize) -> String {
        self.inner.temp_name(index)
    }
}

#[cfg(unix)]
mod real {
    use super::{BakeKernel, ENOSYS, SYNC_FILE_RANGE_WAIT_AFTER, SYNC_FILE_RANGE_WAIT_BEFORE, SYNC_FILE_RANGE_WRITE};
    use std::fs::File;
    use std::io;
    use std::os::fd::AsRawFd;
    use std::path::Path;
    use std::sync::OnceLock;

    type SyncFileRangeFn = unsafe extern "C" fn(libc::c_int, i64, i64, libc::c_uint) -> libc::c_int;
    type SyncfsFn = unsafe extern "C" fn(libc::c_int) -> libc::c_int;

    /// The C library's `sync_file_range`, resolved once at run time: the NDK stub
    /// for API 24 may not carry it, so a direct link could stop the app loading.
    fn sync_file_range_symbol() -> Option<SyncFileRangeFn> {
        static SYMBOL: OnceLock<Option<SyncFileRangeFn>> = OnceLock::new();
        *SYMBOL.get_or_init(|| {
            let name = b"sync_file_range\0";
            // SAFETY: `name` is NUL-terminated and RTLD_DEFAULT searches the loaded libraries.
            let address = unsafe { libc::dlsym(libc::RTLD_DEFAULT, name.as_ptr() as *const libc::c_char) };
            if address.is_null() {
                None
            } else {
                // SAFETY: the C library's `sync_file_range` has this signature.
                Some(unsafe { std::mem::transmute::<*mut libc::c_void, SyncFileRangeFn>(address) })
            }
        })
    }

    /// The C library's `syncfs`, resolved once at run time like the import copy does.
    fn syncfs_symbol() -> Option<SyncfsFn> {
        static SYMBOL: OnceLock<Option<SyncfsFn>> = OnceLock::new();
        *SYMBOL.get_or_init(|| {
            let name = b"syncfs\0";
            // SAFETY: `name` is NUL-terminated and RTLD_DEFAULT searches the loaded libraries.
            let address = unsafe { libc::dlsym(libc::RTLD_DEFAULT, name.as_ptr() as *const libc::c_char) };
            if address.is_null() {
                None
            } else {
                // SAFETY: the C library's `syncfs` has this signature.
                Some(unsafe { std::mem::transmute::<*mut libc::c_void, SyncfsFn>(address) })
            }
        })
    }

    fn checked(result: libc::c_int) -> io::Result<()> {
        if result == -1 {
            Err(io::Error::last_os_error())
        } else {
            Ok(())
        }
    }

    fn range(file: &File, flags: u32) -> io::Result<()> {
        let Some(call) = sync_file_range_symbol() else {
            return Err(io::Error::from_raw_os_error(ENOSYS));
        };
        // SAFETY: the descriptor is open for the whole call; offset 0 and length 0 mean the whole file.
        checked(unsafe { call(file.as_raw_fd(), 0, 0, flags) })
    }

    pub(crate) struct RealKernel;

    impl BakeKernel for RealKernel {
        fn kick(&self, file: &File, _path: &Path) -> io::Result<()> {
            range(file, SYNC_FILE_RANGE_WRITE)
        }
        fn syncfs(&self, dir: &Path) -> io::Result<()> {
            let Some(call) = syncfs_symbol() else {
                return Err(io::Error::from_raw_os_error(ENOSYS));
            };
            let directory = File::open(dir)?;
            // SAFETY: the descriptor is open for the whole call.
            checked(unsafe { call(directory.as_raw_fd()) })
        }
        fn wait_range(&self, file: &File, _path: &Path) -> io::Result<()> {
            range(file, SYNC_FILE_RANGE_WAIT_BEFORE | SYNC_FILE_RANGE_WRITE | SYNC_FILE_RANGE_WAIT_AFTER)
        }
    }
}

#[cfg(unix)]
use real::RealKernel as PlatformKernel;
#[cfg(unix)]
const KERNEL_AVAILABLE: bool = true;

/// No real kernel steps off unix: the kernel arms refuse to run there.
#[cfg(not(unix))]
pub(crate) struct PlatformKernel;
#[cfg(not(unix))]
const KERNEL_AVAILABLE: bool = false;

#[cfg(not(unix))]
impl BakeKernel for PlatformKernel {
    fn kick(&self, _file: &File, _path: &Path) -> io::Result<()> {
        Err(io::Error::new(io::ErrorKind::Unsupported, "no writeback kick on this platform"))
    }
    fn syncfs(&self, _dir: &Path) -> io::Result<()> {
        Err(io::Error::new(io::ErrorKind::Unsupported, "no syncfs on this platform"))
    }
    fn wait_range(&self, _file: &File, _path: &Path) -> io::Result<()> {
        Err(io::Error::new(io::ErrorKind::Unsupported, "no sync_file_range on this platform"))
    }
}

/// One synthetic unit: its file name inside the scratch `store2/` and its bytes.
pub(crate) struct Unit {
    pub(crate) name: String,
    pub(crate) bytes: Vec<u8>,
}

/// A temp of the batch under way, with the descriptor while it is held open.
struct Held {
    temp: PathBuf,
    target: PathBuf,
    file: Option<File>,
}

/// Creates and fills the temps of `units` without any flush. `keep_open` keeps
/// each descriptor in `held`; otherwise it is closed after the write. Every temp
/// created is in `held` even when a later step fails, so the caller can remove it.
fn stage<K: BakeKernel>(kernel: &K, dir: &Path, units: &[Unit], held: &mut Vec<Held>, keep_open: bool) -> Result<(), String> {
    for (index, unit) in units.iter().enumerate() {
        let target = dir.join(&unit.name);
        match kernel.present(&target) {
            Ok(false) => {}
            Ok(true) => return Err(format!("{} already exists", unit.name)),
            Err(error) => return Err(format!("failed to check {}: {}", unit.name, error)),
        }
        let temp = dir.join(kernel.temp_name(index));
        let file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&temp)
            .map_err(|error| format!("failed to create {}: {}", temp.display(), error))?;
        held.push(Held { temp: temp.clone(), target, file: Some(file) });
        let entry = held.last_mut().expect("the temp was just pushed");
        let Some(file) = entry.file.as_mut() else {
            return Err("the staged file is not held".to_string());
        };
        file.write_all(&unit.bytes).map_err(|error| format!("failed to write {}: {}", temp.display(), error))?;
        if !keep_open {
            entry.file = None;
        }
    }
    Ok(())
}

/// Closes every descriptor and removes every temp still in `held`.
fn abandon(held: &mut Vec<Held>) {
    for entry in held.iter_mut() {
        entry.file = None;
    }
    for entry in held.iter() {
        let _ = fs::remove_file(&entry.temp);
    }
    held.clear();
}

/// The renames and the directory flushes, after the data commit. Before each
/// rename the present check runs again. A failure removes every temp not yet
/// renamed; the units renamed before it stay, and their directories are still
/// flushed. Each distinct directory is flushed once, after the last rename.
fn publish<K: BakeKernel>(kernel: &K, held: &mut Vec<Held>) -> Result<(), String> {
    for entry in held.iter_mut() {
        entry.file = None;
    }
    let mut directories: Vec<PathBuf> = Vec::new();
    let mut renamed = 0;
    let mut failure: Option<String> = None;
    for entry in held.iter() {
        match kernel.present(&entry.target) {
            Ok(false) => {}
            Ok(true) => {
                failure = Some(format!("{} appeared before its rename", entry.target.display()));
                break;
            }
            Err(error) => {
                failure = Some(format!("failed to re-check {}: {}", entry.target.display(), error));
                break;
            }
        }
        if let Err(error) = kernel.rename(&entry.temp, &entry.target) {
            failure = Some(format!("failed to rename {}: {}", entry.temp.display(), error));
            break;
        }
        renamed += 1;
        if let Some(parent) = entry.target.parent() {
            if !directories.iter().any(|known| known == parent) {
                directories.push(parent.to_path_buf());
            }
        }
    }
    for entry in &held[renamed..] {
        let _ = fs::remove_file(&entry.temp);
    }
    for directory in &directories {
        if let Err(error) = kernel.sync_dir(directory) {
            failure.get_or_insert(format!("directory flush of {} failed: {}", directory.display(), error));
        }
    }
    held.clear();
    match failure {
        Some(message) => Err(message),
        None => Ok(()),
    }
}

/// Starts writeback of every held file. `ENOSYS` or `EPERM` ends the kicks of this
/// batch and the batch goes on; any other error fails it, because the kick is the
/// only report of a write-pass error.
fn kick_all<K: BakeKernel>(kernel: &K, held: &[Held]) -> Result<(), String> {
    for entry in held {
        let Some(file) = entry.file.as_ref() else {
            return Err("a staged file is not held".to_string());
        };
        match kernel.kick(file, &entry.temp) {
            Ok(()) => {}
            Err(error) if matches!(error.raw_os_error(), Some(ENOSYS) | Some(EPERM)) => return Ok(()),
            Err(error) => return Err(format!("writeback kick of {} failed: {}", entry.temp.display(), error)),
        }
    }
    Ok(())
}

/// Runs `per_file` on every item from worker threads (items distributed by
/// index) and returns one result per item, in input order. Every worker is joined
/// before it returns. A worker that cannot be started, or that panics, leaves
/// failed results for its items. The caller must check every result.
pub(crate) fn sync_concurrently<T: Sync>(items: &[T], per_file: impl Fn(&T) -> io::Result<()> + Sync) -> Vec<io::Result<()>> {
    sync_concurrently_with(items, per_file, WORKERS, None)
}

/// `sync_concurrently` with the worker count given and, for a test, one worker
/// whose start is refused.
fn sync_concurrently_with<T: Sync>(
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

/// The first failed result of a per-file sync set as an error text, and an error
/// when the set does not hold one result per file.
fn check_sync_results(results: &[io::Result<()>], held: &[Held]) -> Result<(), String> {
    if results.len() != held.len() {
        return Err(format!("the sync set returned {} results for {} files", results.len(), held.len()));
    }
    for (entry, result) in held.iter().zip(results) {
        if let Err(error) = result {
            return Err(format!("fsync of {} failed: {}", entry.temp.display(), error));
        }
    }
    Ok(())
}

fn fsync_all<K: BakeKernel>(kernel: &K, held: &[Held], concurrent: bool) -> Result<(), String> {
    let one = |entry: &Held| match entry.file.as_ref() {
        Some(file) => kernel.fsync(file, &entry.temp),
        None => Err(io::Error::new(io::ErrorKind::Other, "a staged file is not held")),
    };
    if concurrent {
        let results = sync_concurrently(held, one);
        check_sync_results(&results, held)
    } else {
        for entry in held {
            if let Err(error) = one(entry) {
                return Err(format!("fsync of {} failed: {}", entry.temp.display(), error));
            }
        }
        Ok(())
    }
}

/// Arm `h` (and `hc` when `concurrent`).
fn arm_h<K: BakeKernel>(kernel: &K, dir: &Path, units: &[Unit], concurrent: bool) -> Result<(), String> {
    let mut held: Vec<Held> = Vec::with_capacity(units.len());
    let committed = stage(kernel, dir, units, &mut held, true)
        .and_then(|_| kick_all(kernel, &held))
        .and_then(|_| fsync_all(kernel, &held, concurrent));
    if let Err(message) = committed {
        abandon(&mut held);
        return Err(message);
    }
    publish(kernel, &mut held)
}

/// Arm `p`: unflushed closed temps, `syncfs`, renames.
fn arm_p<K: BakeKernel>(kernel: &K, dir: &Path, units: &[Unit]) -> Result<(), String> {
    let mut held: Vec<Held> = Vec::with_capacity(units.len());
    let committed = stage(kernel, dir, units, &mut held, false)
        .and_then(|_| kernel.syncfs(dir).map_err(|error| format!("syncfs of {} failed: {}", dir.display(), error)));
    if let Err(message) = committed {
        abandon(&mut held);
        return Err(message);
    }
    publish(kernel, &mut held)
}

/// Arm `s`: held unflushed temps, `syncfs`, a per-file wait-and-error read,
/// renames. Not production quality: it cannot report every error class.
fn arm_s<K: BakeKernel>(kernel: &K, dir: &Path, units: &[Unit]) -> Result<(), String> {
    let mut held: Vec<Held> = Vec::with_capacity(units.len());
    let committed = stage(kernel, dir, units, &mut held, true)
        .and_then(|_| kernel.syncfs(dir).map_err(|error| format!("syncfs of {} failed: {}", dir.display(), error)))
        .and_then(|_| {
            for entry in &held {
                let Some(file) = entry.file.as_ref() else {
                    return Err("a staged file is not held".to_string());
                };
                kernel
                    .wait_range(file, &entry.temp)
                    .map_err(|error| format!("error read of {} failed: {}", entry.temp.display(), error))?;
            }
            Ok(())
        });
    if let Err(message) = committed {
        abandon(&mut held);
        return Err(message);
    }
    publish(kernel, &mut held)
}

/// One batch on a kernel arm.
fn run_kernel_arm<K: BakeKernel>(arm: Arm, kernel: &K, dir: &Path, units: &[Unit]) -> Result<(), String> {
    match arm {
        Arm::H => arm_h(kernel, dir, units, false),
        Arm::Hc => arm_h(kernel, dir, units, true),
        Arm::P => arm_p(kernel, dir, units),
        Arm::S => arm_s(kernel, dir, units),
        Arm::Step1 | Arm::Step2 => Err("not a kernel arm".to_string()),
    }
}

/// Deterministic pseudo-random bytes (splitmix64 from `seed`).
fn pseudo_bytes(seed: u64, length: usize) -> Vec<u8> {
    let mut state = seed;
    let mut out = Vec::with_capacity(length + 8);
    while out.len() < length {
        state = state.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = state;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^= z >> 31;
        out.extend_from_slice(&z.to_le_bytes());
    }
    out.truncate(length);
    out
}

fn batch_units(batch: u32, units: u32, bytes: u32) -> Vec<Unit> {
    (0..units)
        .map(|unit| Unit {
            name: format!("b{:04}-u{:02}", batch, unit),
            bytes: pseudo_bytes(((batch as u64) << 32) | unit as u64 | 1 << 62, bytes as usize),
        })
        .collect()
}

/// The frames of `units` as the page encodes them, in standard base64, with the
/// keys under `store2/`.
fn frames_body(units: &[Unit]) -> String {
    use base64::{engine::general_purpose, Engine as _};
    let mut raw = Vec::new();
    for unit in units {
        let key = format!("store2/{}", unit.name);
        raw.extend_from_slice(&(key.len() as u32).to_le_bytes());
        raw.extend_from_slice(key.as_bytes());
        raw.extend_from_slice(&(unit.bytes.len() as u32).to_le_bytes());
        raw.extend_from_slice(&unit.bytes);
    }
    general_purpose::STANDARD.encode(raw)
}

fn millis(duration: Duration) -> f64 {
    (duration.as_secs_f64() * 1_000_000.0).round() / 1000.0
}

fn median(sorted: &[f64]) -> f64 {
    match sorted.len() {
        0 => 0.0,
        n if n % 2 == 1 => sorted[n / 2],
        n => (sorted[n / 2 - 1] + sorted[n / 2]) / 2.0,
    }
}

/// Nearest-rank percentile of a sorted list.
fn percentile(sorted: &[f64], fraction: f64) -> f64 {
    if sorted.is_empty() {
        return 0.0;
    }
    let rank = (fraction * sorted.len() as f64).ceil() as usize;
    sorted[rank.clamp(1, sorted.len()) - 1]
}

/// The mount line of `/proc/mounts` text whose mount point is the longest prefix
/// of `path` (path components, not characters); a later line wins a tie.
pub(crate) fn mount_line_for(mounts: &str, path: &Path) -> Option<String> {
    let mut best: Option<(usize, &str)> = None;
    for line in mounts.lines() {
        let mut parts = line.split_whitespace();
        let (Some(_device), Some(point)) = (parts.next(), parts.next()) else {
            continue;
        };
        let point = point.replace("\\040", " ");
        if path.starts_with(Path::new(&point)) && best.map_or(true, |(length, _)| point.len() >= length) {
            best = Some((point.len(), line));
        }
    }
    best.map(|(_, line)| line.to_string())
}

/// The scratch directory of a run, removed when the run ends however it ends.
struct Scratch(PathBuf);

impl Drop for Scratch {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

/// A thread that keeps writing an unrelated large file without any flush, so the
/// `syncfs` arms pay for other dirty data.
struct Load {
    stop: Arc<AtomicBool>,
    written_mib: Arc<AtomicU64>,
    handle: Option<JoinHandle<()>>,
    path: PathBuf,
}

impl Load {
    fn start(path: PathBuf) -> io::Result<Load> {
        let mut file = OpenOptions::new().write(true).create_new(true).open(&path)?;
        let stop = Arc::new(AtomicBool::new(false));
        let written_mib = Arc::new(AtomicU64::new(0));
        let (stop_flag, written) = (Arc::clone(&stop), Arc::clone(&written_mib));
        let handle = std::thread::Builder::new().name("risu-bakeoff-load".to_string()).spawn(move || {
            let block = pseudo_bytes(0x5EED, 1024 * 1024);
            for _ in 0..LOAD_TOTAL_MIB {
                if stop_flag.load(Ordering::Relaxed) || file.write_all(&block).is_err() {
                    break;
                }
                written.fetch_add(1, Ordering::Relaxed);
            }
        })?;
        Ok(Load { stop, written_mib, handle: Some(handle), path })
    }

    /// Stops and joins the writer, removes the file and returns how many MiB it wrote.
    fn finish(mut self) -> u64 {
        self.stop.store(true, Ordering::Relaxed);
        if let Some(handle) = self.handle.take() {
            let _ = handle.join();
        }
        let _ = fs::remove_file(&self.path);
        self.written_mib.load(Ordering::Relaxed)
    }
}

impl Drop for Load {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
        if let Some(handle) = self.handle.take() {
            let _ = handle.join();
        }
        let _ = fs::remove_file(&self.path);
    }
}

/// What the batches of one run did.
#[derive(Default)]
struct Totals {
    batch_ms: Vec<f64>,
    errors: u64,
    first_error: Option<String>,
    units_written: u64,
    file_syncs: u64,
    dir_syncs: u64,
    syncfs: u64,
    kicks: u64,
    renames: u64,
    waits: u64,
    kick_ok: u64,
    kick_enosys: u64,
    kick_eperm: u64,
}

impl Totals {
    fn fail(&mut self, message: String) {
        self.errors += 1;
        self.first_error.get_or_insert(message);
    }
}

/// One run: the arm over `batches` batches of `units` units of `bytes` bytes in a
/// fresh scratch directory under `root`, removed at the end. Platform steps run
/// on `kernel`.
fn run_with<K: BakeKernel>(
    root: &Path,
    arm: Arm,
    batches: u32,
    units: u32,
    bytes: u32,
    loaded: bool,
    kernel: &Counting<K>,
) -> Result<Value, String> {
    let parent = root.join("risu-bakeoff");
    fs::create_dir_all(&parent).map_err(|error| format!("cannot create {}: {}", parent.display(), error))?;
    let scratch = Scratch(parent.join(format!("{}-{}", arm.name(), uuid::Uuid::new_v4().simple())));
    let store2 = scratch.0.join("store2");
    fs::create_dir_all(&store2).map_err(|error| format!("cannot create {}: {}", store2.display(), error))?;
    let load = if loaded {
        Some(Load::start(parent.join(format!("load-{}.bin", uuid::Uuid::new_v4().simple()))).map_err(|error| format!("cannot start the load: {}", error))?)
    } else {
        None
    };

    let timing = Timing::new(WINDOW);
    let rows = Mutex::new(BatchRows::default());
    let mut totals = Totals::default();
    for batch in 0..batches {
        let made = batch_units(batch, units, bytes);
        if matches!(arm, Arm::Step1 | Arm::Step2) {
            let body = frames_body(&made);
            let started = Instant::now();
            let result = put_batch_routine(&timing, &rows, &scratch.0, &body, false, arm == Arm::Step1);
            totals.batch_ms.push(millis(started.elapsed()));
            match result {
                Ok(run) => {
                    totals.file_syncs += run.file_syncs;
                    totals.dir_syncs += run.dir_syncs;
                    totals.renames += run.renames;
                    let written = run.outcomes.iter().filter(|outcome| **outcome == UnitOutcome::Written(true)).count() as u64;
                    totals.units_written += written;
                    if let Some((at, outcome)) = run.outcomes.iter().enumerate().find(|(_, outcome)| **outcome != UnitOutcome::Written(true)) {
                        totals.fail(format!("unit {}: {:?}", at, outcome));
                    }
                }
                Err(message) => totals.fail(message),
            }
        } else {
            let started = Instant::now();
            let result = run_kernel_arm(arm, kernel, &store2, &made);
            totals.batch_ms.push(millis(started.elapsed()));
            match result {
                Ok(()) => totals.units_written += made.len() as u64,
                Err(message) => totals.fail(message),
            }
        }
    }
    let loaded_mib = load.map(Load::finish);

    if arm.needs_kernel() {
        totals.file_syncs = kernel.fsyncs.load(Ordering::Relaxed);
        totals.dir_syncs = kernel.dir_syncs.load(Ordering::Relaxed);
        totals.syncfs = kernel.syncfs_calls.load(Ordering::Relaxed);
        totals.kicks = kernel.kicks.load(Ordering::Relaxed);
        totals.renames = kernel.renames.load(Ordering::Relaxed);
        totals.waits = kernel.waits.load(Ordering::Relaxed);
        totals.kick_ok = kernel.kicks_ok.load(Ordering::Relaxed);
        totals.kick_enosys = kernel.kicks_enosys.load(Ordering::Relaxed);
        totals.kick_eperm = kernel.kicks_eperm.load(Ordering::Relaxed);
    }

    let mut sorted = totals.batch_ms.clone();
    sorted.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    let total_ms: f64 = totals.batch_ms.iter().sum();
    let per_put_ms = if totals.units_written > 0 { json!(total_ms / totals.units_written as f64) } else { Value::Null };
    let scratch_path = fs::canonicalize(&scratch.0).unwrap_or_else(|_| scratch.0.clone());
    let kernel_text = fs::read_to_string("/proc/version").ok().map(|text| text.trim().to_string());
    let mount = fs::read_to_string("/proc/mounts").ok().and_then(|mounts| mount_line_for(&mounts, &scratch_path));
    Ok(json!({
        "command": COMMAND_NAME,
        "arm": arm.name(),
        "marker": arm.marker(),
        "batches": batches,
        "units": units,
        "bytes": bytes,
        "loaded": loaded,
        "loadedMiB": loaded_mib,
        "totalMs": total_ms,
        "batchMs": totals.batch_ms,
        "minMs": sorted.first().copied().unwrap_or(0.0),
        "medianMs": median(&sorted),
        "p95Ms": percentile(&sorted, 0.95),
        "maxMs": sorted.last().copied().unwrap_or(0.0),
        "longestBatchMs": sorted.last().copied().unwrap_or(0.0),
        "perPutMs": per_put_ms,
        "unitsWritten": totals.units_written,
        "calls": {
            "fileSyncs": totals.file_syncs,
            "dirSyncs": totals.dir_syncs,
            "syncfs": totals.syncfs,
            "kicks": totals.kicks,
            "renames": totals.renames,
            "waits": totals.waits,
        },
        "errors": totals.errors,
        "firstError": totals.first_error,
        "kick": {
            "resolved": totals.kick_ok > 0,
            "enosys": totals.kick_enosys > 0,
            "eperm": totals.kick_eperm > 0,
        },
        "kernel": kernel_text,
        "mount": mount,
    }))
}

/// The command's work apart from reading the arguments, so a test can run it
/// under a directory of its own.
pub(crate) fn run_bakeoff(root: &Path, arm: &str, batches: u32, units: u32, bytes: u32, loaded: bool) -> Result<Value, String> {
    if batches == 0 || batches > MAX_BATCHES {
        return Err(format!("batches must be 1 to {}", MAX_BATCHES));
    }
    if units == 0 || units > MAX_UNITS {
        return Err(format!("units must be 1 to {}", MAX_UNITS));
    }
    if bytes == 0 || bytes > MAX_BYTES {
        return Err(format!("bytes must be 1 to {}", MAX_BYTES));
    }
    let arm = Arm::parse(arm)?;
    if arm.needs_kernel() && !KERNEL_AVAILABLE {
        return Err("arm unsupported on this platform".to_string());
    }
    run_with(root, arm, batches, units, bytes, loaded, &Counting::new(PlatformKernel))
}

/// Runs one arm of the bake-off on synthetic units in a scratch directory under
/// the app data directory. Registered only in a measurement build.
#[tauri::command]
pub async fn measure_bakeoff_run(
    app: tauri::AppHandle,
    arm: String,
    batches: u32,
    units: u32,
    bytes: u32,
    loaded: bool,
) -> Result<Value, String> {
    use tauri::Manager;
    let root = app.path().app_data_dir().map_err(|error| error.to_string())?;
    tauri::async_runtime::spawn_blocking(move || run_bakeoff(&root, &arm, batches, units, bytes, loaded))
        .await
        .map_err(|error| error.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;

    /// A planned failure: the `nth` call (from 1) of `op` on the file or directory
    /// named `name` fails, with `errno` when given.
    struct Fault {
        op: &'static str,
        name: String,
        nth: usize,
        errno: Option<i32>,
    }

    /// The real file system with a record of every step (`op:name`, the name being
    /// the last path component) and planned faults. Temps are named `tmp-<index>`.
    struct Recorder {
        trace: Mutex<Vec<String>>,
        seen: Mutex<HashMap<String, usize>>,
        faults: Vec<Fault>,
    }

    impl Recorder {
        fn new(faults: Vec<Fault>) -> Recorder {
            Recorder { trace: Mutex::new(Vec::new()), seen: Mutex::new(HashMap::new()), faults }
        }

        fn step(&self, op: &'static str, path: &Path) -> io::Result<()> {
            let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
            let key = format!("{}:{}", op, name);
            self.trace.lock().unwrap().push(key.clone());
            let count = {
                let mut seen = self.seen.lock().unwrap();
                let entry = seen.entry(key).or_insert(0);
                *entry += 1;
                *entry
            };
            for fault in &self.faults {
                if fault.op == op && fault.name == name && fault.nth == count {
                    return Err(match fault.errno {
                        Some(code) => io::Error::from_raw_os_error(code),
                        None => io::Error::new(io::ErrorKind::Other, "injected fault"),
                    });
                }
            }
            Ok(())
        }

        fn trace(&self) -> Vec<String> {
            self.trace.lock().unwrap().clone()
        }

        fn position(&self, entry: &str) -> Option<usize> {
            self.trace().iter().position(|step| step == entry)
        }

        fn last_with(&self, prefix: &str) -> Option<usize> {
            self.trace().iter().rposition(|step| step.starts_with(prefix))
        }

        fn first_with(&self, prefix: &str) -> Option<usize> {
            self.trace().iter().position(|step| step.starts_with(prefix))
        }
    }

    impl BakeKernel for Recorder {
        fn kick(&self, _file: &File, path: &Path) -> io::Result<()> {
            self.step("kick", path)
        }
        fn syncfs(&self, dir: &Path) -> io::Result<()> {
            self.step("syncfs", dir)
        }
        fn wait_range(&self, _file: &File, path: &Path) -> io::Result<()> {
            self.step("wait", path)
        }
        fn fsync(&self, file: &File, path: &Path) -> io::Result<()> {
            self.step("fsync", path)?;
            file.sync_all()
        }
        fn present(&self, path: &Path) -> io::Result<bool> {
            self.step("present", path)?;
            RealOps.is_file(path)
        }
        fn rename(&self, from: &Path, to: &Path) -> io::Result<()> {
            self.step("rename", to)?;
            fs::rename(from, to)
        }
        fn sync_dir(&self, dir: &Path) -> io::Result<()> {
            self.step("sync_dir", dir)?;
            RealOps.sync_dir(dir)
        }
        fn temp_name(&self, index: usize) -> String {
            format!("tmp-{}", index)
        }
    }

    fn fault(op: &'static str, name: &str, nth: usize) -> Fault {
        Fault { op, name: name.to_string(), nth, errno: None }
    }

    fn scratch(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("risu-bakeoff-test-{}-{}", tag, uuid::Uuid::new_v4().simple()));
        fs::create_dir_all(dir.join("store2")).unwrap();
        dir
    }

    fn units(count: usize) -> Vec<Unit> {
        (0..count).map(|n| Unit { name: format!("u{}", n), bytes: vec![n as u8 + 1; 64] }).collect()
    }

    fn names(dir: &Path) -> Vec<String> {
        let mut found: Vec<String> =
            fs::read_dir(dir).unwrap().map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned()).collect();
        found.sort();
        found
    }

    const KERNEL_ARMS: [Arm; 4] = [Arm::H, Arm::Hc, Arm::P, Arm::S];

    #[test]
    fn every_arm_commits_its_data_before_the_first_rename_and_flushes_directories_after_the_last() {
        for arm in KERNEL_ARMS {
            let base = scratch("order");
            let store2 = base.join("store2");
            let recorder = Recorder::new(vec![]);
            run_kernel_arm(arm, &recorder, &store2, &units(5)).unwrap();
            let first_rename = recorder.first_with("rename:").expect("renames ran");
            let last_rename = recorder.last_with("rename:").unwrap();
            let commit = match arm {
                Arm::H | Arm::Hc => recorder.last_with("fsync:"),
                _ => recorder.position("syncfs:store2"),
            }
            .expect("the data commit ran");
            assert!(commit < first_rename, "{arm:?}: a rename precedes the data commit: {:?}", recorder.trace());
            if arm == Arm::S {
                let wait = recorder.last_with("wait:").expect("S reads each file's error");
                assert!(commit < recorder.first_with("wait:").unwrap() && wait < first_rename, "{:?}", recorder.trace());
            }
            if matches!(arm, Arm::H | Arm::Hc) {
                assert_eq!(recorder.trace().iter().filter(|step| step.starts_with("fsync:")).count(), 5);
                assert_eq!(recorder.trace().iter().filter(|step| step.starts_with("kick:")).count(), 5);
                assert!(recorder.last_with("kick:").unwrap() < recorder.first_with("fsync:").unwrap());
            }
            let flush = recorder.first_with("sync_dir:").expect("a directory flush ran");
            assert!(flush > last_rename, "{arm:?}: a directory flush precedes the last rename: {:?}", recorder.trace());
            assert_eq!(recorder.trace().iter().filter(|step| step.starts_with("sync_dir:")).count(), 1);
            // A present check before each temp and again before each rename.
            assert_eq!(recorder.trace().iter().filter(|step| step.starts_with("present:")).count(), 10, "{arm:?}");
            assert_eq!(names(&store2), vec!["u0", "u1", "u2", "u3", "u4"], "{arm:?}");
            for (n, name) in names(&store2).iter().enumerate() {
                assert_eq!(fs::read(store2.join(name)).unwrap(), vec![n as u8 + 1; 64], "{arm:?}");
            }
            let _ = fs::remove_dir_all(&base);
        }
    }

    #[test]
    fn a_failure_before_the_renames_leaves_no_final_name_and_no_temp() {
        // (arm, the failing step): the kick, a file flush, the second present
        // check, the file system flush and the error read.
        let cases: Vec<(Arm, Fault)> = vec![
            (Arm::H, fault("kick", "tmp-2", 1)),
            (Arm::Hc, fault("kick", "tmp-2", 1)),
            (Arm::H, Fault { op: "kick", name: "tmp-1".to_string(), nth: 1, errno: Some(5) }),
            (Arm::H, fault("fsync", "tmp-1", 1)),
            (Arm::H, fault("fsync", "tmp-4", 1)),
            (Arm::Hc, fault("fsync", "tmp-2", 1)),
            (Arm::Hc, fault("fsync", "tmp-4", 1)),
            (Arm::H, fault("present", "u0", 2)),
            (Arm::Hc, fault("present", "u0", 2)),
            (Arm::P, fault("present", "u0", 2)),
            (Arm::S, fault("present", "u0", 2)),
            (Arm::P, fault("syncfs", "store2", 1)),
            (Arm::S, fault("syncfs", "store2", 1)),
            (Arm::S, fault("wait", "tmp-3", 1)),
        ];
        for (arm, planned) in cases {
            let label = format!("{:?} {}:{}", arm, planned.op, planned.name);
            let base = scratch("fail");
            let store2 = base.join("store2");
            let recorder = Recorder::new(vec![planned]);
            let result = run_kernel_arm(arm, &recorder, &store2, &units(5));
            assert!(result.is_err(), "{label}: {result:?}");
            assert!(names(&store2).is_empty(), "{label}: left {:?}", names(&store2));
            assert!(recorder.first_with("rename:").is_none(), "{label}: a rename ran: {:?}", recorder.trace());
            assert!(recorder.first_with("sync_dir:").is_none(), "{label}");
            let _ = fs::remove_dir_all(&base);
        }
    }

    #[test]
    fn a_failed_first_present_check_leaves_nothing() {
        for arm in KERNEL_ARMS {
            let base = scratch("present1");
            let store2 = base.join("store2");
            fs::write(store2.join("u2"), b"OLD").unwrap();
            let recorder = Recorder::new(vec![]);
            let result = run_kernel_arm(arm, &recorder, &store2, &units(5));
            assert!(result.is_err(), "{arm:?}");
            assert_eq!(names(&store2), vec!["u2"], "{arm:?}");
            assert_eq!(fs::read(store2.join("u2")).unwrap(), b"OLD");
            let _ = fs::remove_dir_all(&base);
        }
    }

    #[test]
    fn a_kick_that_is_not_available_skips_the_rest_of_the_kicks_and_the_batch_still_commits() {
        for code in [ENOSYS, EPERM] {
            for arm in [Arm::H, Arm::Hc] {
                let base = scratch("kick-skip");
                let store2 = base.join("store2");
                let recorder = Recorder::new(vec![Fault { op: "kick", name: "tmp-1".to_string(), nth: 1, errno: Some(code) }]);
                run_kernel_arm(arm, &recorder, &store2, &units(5)).unwrap();
                let kicks = recorder.trace().iter().filter(|step| step.starts_with("kick:")).count();
                assert_eq!(kicks, 2, "{arm:?} {code}: kicks after the refusal were skipped: {:?}", recorder.trace());
                assert_eq!(recorder.trace().iter().filter(|step| step.starts_with("fsync:")).count(), 5);
                assert_eq!(names(&store2).len(), 5);
                let _ = fs::remove_dir_all(&base);
            }
        }
    }

    #[test]
    fn a_failed_rename_removes_the_temps_not_yet_renamed_and_flushes_the_renamed_directory() {
        for arm in KERNEL_ARMS {
            let base = scratch("rename-fail");
            let store2 = base.join("store2");
            let recorder = Recorder::new(vec![fault("rename", "u2", 1)]);
            let result = run_kernel_arm(arm, &recorder, &store2, &units(5));
            assert!(result.is_err(), "{arm:?}");
            assert_eq!(names(&store2), vec!["u0", "u1"], "{arm:?}");
            assert!(recorder.first_with("sync_dir:").unwrap() > recorder.last_with("rename:").unwrap());
            let _ = fs::remove_dir_all(&base);
        }
    }

    #[test]
    fn two_directories_are_flushed_once_each_after_the_last_rename() {
        let base = scratch("two-dirs");
        let store2 = base.join("store2");
        fs::create_dir_all(store2.join("sub")).unwrap();
        let recorder = Recorder::new(vec![]);
        let mut made = units(4);
        made[1].name = "sub/u1".to_string();
        made[3].name = "sub/u3".to_string();
        arm_h(&recorder, &store2, &made, true).unwrap();
        let flushes: Vec<String> = recorder.trace().into_iter().filter(|step| step.starts_with("sync_dir:")).collect();
        assert_eq!(flushes, vec!["sync_dir:store2".to_string(), "sync_dir:sub".to_string()]);
        assert!(recorder.first_with("sync_dir:").unwrap() > recorder.last_with("rename:").unwrap());
        let _ = fs::remove_dir_all(&base);
    }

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
    fn the_batch_fails_when_the_sync_set_is_short_or_holds_any_error() {
        let base = scratch("check");
        let held: Vec<Held> = (0..3)
            .map(|at| Held { temp: base.join(format!("t{}", at)), target: base.join(format!("f{}", at)), file: None })
            .collect();
        assert!(check_sync_results(&[Ok(()), Ok(()), Ok(())], &held).is_ok());
        assert!(check_sync_results(&[Ok(()), Ok(())], &held).is_err());
        let boom = || io::Error::new(io::ErrorKind::Other, "boom");
        assert!(check_sync_results(&[Ok(()), Ok(()), Err(boom())], &held).is_err());
        assert!(check_sync_results(&[Ok(()), Err(boom()), Ok(())], &held).is_err());
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn the_arm_names_parse_and_carry_a_marker() {
        for (name, arm) in [("step1", Arm::Step1), ("step2", Arm::Step2), ("h", Arm::H), ("hc", Arm::Hc), ("p", Arm::P), ("s", Arm::S)] {
            assert_eq!(Arm::parse(name).unwrap(), arm);
            assert_eq!(arm.name(), name);
            assert!(arm.marker().starts_with("risu-bakeoff-arm-"));
        }
        assert!(Arm::parse("syncfs").is_err());
    }

    #[test]
    fn the_caps_and_unknown_arms_are_refused_before_anything_is_written() {
        let root = std::env::temp_dir().join(format!("risu-bakeoff-caps-{}", uuid::Uuid::new_v4().simple()));
        for (arm, batches, units, bytes) in [
            ("step2", 301, 4, 100),
            ("step2", 0, 4, 100),
            ("step2", 3, 65, 100),
            ("step2", 3, 0, 100),
            ("step2", 3, 4, 65537),
            ("step2", 3, 4, 0),
            ("nope", 3, 4, 100),
        ] {
            assert!(run_bakeoff(&root, arm, batches, units, bytes, false).is_err(), "{arm} {batches} {units} {bytes}");
        }
        assert!(!root.exists());
    }

    #[test]
    fn the_step_arms_run_the_real_routines_and_report_their_call_counts() {
        let root = std::env::temp_dir().join(format!("risu-bakeoff-steps-{}", uuid::Uuid::new_v4().simple()));
        let step1 = run_bakeoff(&root, "step1", 3, 6, 200, false).unwrap();
        let step2 = run_bakeoff(&root, "step2", 3, 6, 200, false).unwrap();
        for (reply, name) in [(&step1, "step1"), (&step2, "step2")] {
            assert_eq!(reply["arm"], json!(name));
            assert_eq!(reply["errors"], json!(0), "{reply}");
            assert_eq!(reply["unitsWritten"], json!(18));
            assert_eq!(reply["batchMs"].as_array().unwrap().len(), 3);
            assert_eq!(reply["calls"]["fileSyncs"], json!(18));
            assert_eq!(reply["calls"]["renames"], json!(18));
            assert_eq!(reply["calls"]["syncfs"], json!(0));
            assert_eq!(reply["calls"]["kicks"], json!(0));
            assert!(reply["perPutMs"].as_f64().unwrap() >= 0.0);
        }
        // One directory flush per unit against one per batch.
        assert_eq!(step1["calls"]["dirSyncs"], json!(18));
        assert_eq!(step2["calls"]["dirSyncs"], json!(3));
        // The scratch directory is gone after the run.
        let left: Vec<String> = fs::read_dir(root.join("risu-bakeoff")).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).collect();
        assert!(left.is_empty(), "{left:?}");
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn a_loaded_run_writes_its_file_beside_the_scratch_and_removes_it() {
        let root = std::env::temp_dir().join(format!("risu-bakeoff-load-{}", uuid::Uuid::new_v4().simple()));
        let reply = run_bakeoff(&root, "step2", 2, 4, 100, true).unwrap();
        assert!(reply["loadedMiB"].as_u64().unwrap() <= LOAD_TOTAL_MIB);
        assert_eq!(reply["loaded"], json!(true));
        assert_eq!(fs::read_dir(root.join("risu-bakeoff")).unwrap().count(), 0);
        let _ = fs::remove_dir_all(&root);
    }

    #[cfg(not(unix))]
    #[test]
    fn a_kernel_arm_is_unsupported_where_there_is_no_real_kernel() {
        let root = std::env::temp_dir().join(format!("risu-bakeoff-unsupported-{}", uuid::Uuid::new_v4().simple()));
        for arm in ["h", "hc", "p", "s"] {
            assert_eq!(run_bakeoff(&root, arm, 1, 1, 10, false), Err("arm unsupported on this platform".to_string()));
        }
        assert!(!root.exists());
    }

    #[cfg(unix)]
    #[test]
    fn every_kernel_arm_runs_on_the_real_kernel_or_names_what_is_missing() {
        let root = std::env::temp_dir().join(format!("risu-bakeoff-real-{}", uuid::Uuid::new_v4().simple()));
        for arm in ["h", "hc", "p", "s"] {
            let reply = run_bakeoff(&root, arm, 2, 8, 4096, false).unwrap();
            if reply["errors"] != json!(0) {
                assert!(reply["firstError"].as_str().unwrap().contains("failed"), "{reply}");
            }
        }
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn the_mount_line_is_the_one_with_the_longest_matching_mount_point() {
        let mounts = "rootfs / rootfs rw 0 0\n/dev/block/dm-3 /data ext4 rw,noatime 0 0\n/dev/fuse /data/media fuse rw 0 0\ntmpfs /dat tmpfs rw 0 0\n";
        let line = mount_line_for(mounts, Path::new("/data/user/0/app/risu-bakeoff/h-1")).unwrap();
        assert!(line.starts_with("/dev/block/dm-3 /data ext4"), "{line}");
        let media = mount_line_for(mounts, Path::new("/data/media/0/x")).unwrap();
        assert!(media.starts_with("/dev/fuse"), "{media}");
        assert!(mount_line_for("garbage\n", Path::new("/data/x")).is_none());
    }

    #[test]
    fn the_markers_are_distinct_and_in_the_reply() {
        let markers = [MARKER_STEP1, MARKER_STEP2, MARKER_H, MARKER_HC, MARKER_P, MARKER_S];
        for (at, marker) in markers.iter().enumerate() {
            assert!(markers.iter().skip(at + 1).all(|other| other != marker));
        }
        assert_eq!(MARKER_H, "risu-bakeoff-arm-h;");
        assert_eq!(MARKER_HC, "risu-bakeoff-arm-hc;");
        assert_eq!(MARKER_P, "risu-bakeoff-arm-p;");
        assert_eq!(MARKER_S, "risu-bakeoff-arm-s;");
    }
}
