//! The root allow set and the root check.
//!
//! The allow set lives in `<app_local_data_dir>/.folder-roots.json`,
//! `{"v":1,"roots":[{"canon":"...","at":<unix ms>}]}`, a place the page's fs scope
//! never reaches. Only `folder_pick` adds a root; every other mutation narrows.
//! On Windows the process holds the file open with no sharing from before the first
//! webview exists until exit (`hold_plugin`): it creates the empty v1 file when it
//! is missing, reads it only through that handle, and replaces it by renaming the
//! held old file aside and the held temp into its place, both through their
//! handles, so the name is never held by anyone else. A crash between the two
//! renames loses the saved roots. When the hold cannot be taken (`NotHeld`) nothing
//! further is read from or written to the file for the rest of the session; memory
//! keeps what was already consented. The target being
//! either the old bytes or absent assumes one process writes: a second launch that
//! single-instance let through inside that gap can put its own empty file there, and
//! the saved roots are lost (the user picks again).
//! A file that cannot be read, or that a newer build wrote, is never honoured and
//! never rewritten except by `forget_all`: its bytes stay, and roots picked in the
//! meantime are held in memory only.
//!
//! Every mutation takes `&mut FolderRoots` from the held guard and writes the file
//! while that guard is held, so two mutations cannot interleave their writes.

use std::collections::BTreeMap;
use std::fs;
use std::io::{self, Write};
#[cfg(windows)]
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};

use super::floor;
use super::walk::{starts_with_components, Session};
use super::{Code, FResult, FolderFs, Kind};
use crate::durable_write::{rename_open_with_retry, FileOps, RealOps};

pub(crate) const ROOTS_FILE_NAME: &str = ".folder-roots.json";
pub(crate) const ROOTS_TEMP_PREFIX: &str = ".folder-roots-";
const ROOTS_TEMP_SUFFIX: &str = ".tmp";
/// The bytes of a file with no roots, written when the file is missing at start.
#[cfg(windows)]
const EMPTY_V1: &[u8] = br#"{"v":1,"roots":[]}"#;
/// Waits before each retry of a start-up open that meets a sharing violation, as
/// the rename retries (a restart child overlapping its parent).
#[cfg(windows)]
const OPEN_RETRY_DELAYS_MS: [u64; 4] = [50, 100, 200, 400];

/// The managed state. On Windows the hold plugin fills it at build; elsewhere it is
/// `None` until the first folder command loads the file.
pub(crate) type RootsLock = Mutex<Option<FolderRoots>>;

pub(crate) fn new_state() -> RootsLock {
    Mutex::new(None)
}

pub(crate) fn roots_file_path(app_local_data_dir: &Path) -> PathBuf {
    app_local_data_dir.join(ROOTS_FILE_NAME)
}

/// `.folder-roots-` plus 16 lowercase hex digits plus `.tmp`, as `RealOps::temp_name`
/// builds its name. The store's sweeps never match it.
pub(crate) fn roots_temp_name() -> String {
    let id = uuid::Uuid::new_v4().simple().to_string();
    format!("{}{}{}", ROOTS_TEMP_PREFIX, &id[..16], ROOTS_TEMP_SUFFIX)
}

/// Exactly the names `roots_temp_name` builds, mirroring `is_temp_name`.
pub(crate) fn is_roots_temp_name(name: &str) -> bool {
    let Some(rest) = name.strip_prefix(ROOTS_TEMP_PREFIX) else {
        return false;
    };
    let Some(hex) = rest.strip_suffix(ROOTS_TEMP_SUFFIX) else {
        return false;
    };
    hex.len() == 16 && hex.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum FileState {
    /// No file (only a NotFound read counts as missing). Windows production never
    /// reports it: a missing file is created at start.
    #[cfg_attr(all(windows, not(test)), allow(dead_code))]
    Missing,
    Loaded,
    /// Unreadable, unparsable, the wrong shape or a newer version.
    Unreadable,
    /// Windows: the hold could not be taken or was lost. Nothing further is read from
    /// or written to the file, `forget_all` included, so the saved bytes stay as they
    /// were; memory keeps what was already consented.
    #[cfg_attr(not(windows), allow(dead_code))]
    NotHeld,
}

#[derive(Deserialize)]
struct RootsFile {
    roots: Vec<RootRow>,
}

#[derive(Serialize, Deserialize)]
struct RootRow {
    canon: String,
    at: u64,
}

#[derive(Serialize)]
struct RootsOut<'a> {
    v: u8,
    roots: &'a [RootRow],
}

pub(crate) struct FolderRoots {
    roots: BTreeMap<String, u64>,
    file: FileState,
    path: PathBuf,
    /// Windows: the roots file, open with no sharing. While it is `None` the only
    /// write is the creation inside `open`; every other write refuses first.
    #[cfg(windows)]
    held: Option<fs::File>,
}

impl FolderRoots {
    fn bare(path: &Path, file: FileState) -> FolderRoots {
        FolderRoots {
            roots: BTreeMap::new(),
            file,
            path: path.to_path_buf(),
            #[cfg(windows)]
            held: None,
        }
    }

    /// The start-up state. Windows takes the hold and creates a missing file
    /// (`open_held`); elsewhere it is `load`, which never writes.
    #[cfg(windows)]
    pub(crate) fn open<O: FileOps>(path: &Path, ops: &O) -> FolderRoots {
        FolderRoots::open_held(path, ops)
    }

    #[cfg(not(windows))]
    pub(crate) fn open<O: FileOps>(path: &Path, _ops: &O) -> FolderRoots {
        FolderRoots::load(path)
    }

    /// Windows: opens the existing file by its long name for read, write and
    /// DELETE with no sharing, and reads it through that handle. A sharing
    /// violation is retried on the rename ladder. NotFound creates the empty v1
    /// through the durable path, whose temp is the hold from birth. Any other
    /// failure, or a failed creation at any step, is `NotHeld`.
    #[cfg(windows)]
    fn open_held<O: FileOps>(path: &Path, ops: &O) -> FolderRoots {
        let mut state = FolderRoots::bare(path, FileState::NotHeld);
        let mut attempt = 0;
        loop {
            match open_roots_hold(path) {
                Ok(mut file) => {
                    let mut bytes = Vec::new();
                    let read = file.seek(SeekFrom::Start(0)).and_then(|_| file.read_to_end(&mut bytes));
                    match read.ok().and_then(|_| parse(&bytes)) {
                        Some(roots) => {
                            state.roots = roots;
                            state.file = FileState::Loaded;
                        }
                        None => state.file = FileState::Unreadable,
                    }
                    state.held = Some(file);
                    return state;
                }
                Err(error) if error.kind() == io::ErrorKind::NotFound => {
                    let mut held = None;
                    match write_roots_durable(ops, path, EMPTY_V1, &mut held) {
                        Ok(_) => {
                            state.file = FileState::Loaded;
                            state.held = held;
                        }
                        Err(error) => eprintln!("the roots file could not be created at {}: {}", path.display(), error),
                    }
                    return state;
                }
                Err(error) if error.raw_os_error() == Some(32) && attempt < OPEN_RETRY_DELAYS_MS.len() => {
                    ops.sleep_ms(OPEN_RETRY_DELAYS_MS[attempt]);
                    attempt += 1;
                }
                Err(error) => {
                    eprintln!("the roots file could not be held at {}: {}", path.display(), error);
                    return state;
                }
            }
        }
    }

    /// Reads the roots file once by name. Never writes. On Windows this is for
    /// tests only: production reads through the hold.
    #[cfg(any(test, not(windows)))]
    pub(crate) fn load(path: &Path) -> FolderRoots {
        let mut state = FolderRoots::bare(path, FileState::Missing);
        match fs::read(path) {
            Ok(bytes) => match parse(&bytes) {
                Some(roots) => {
                    state.roots = roots;
                    state.file = FileState::Loaded;
                }
                None => state.file = FileState::Unreadable,
            },
            Err(e) if e.kind() == io::ErrorKind::NotFound => {}
            Err(_) => state.file = FileState::Unreadable,
        }
        state
    }

    pub(crate) fn contains(&self, canon: &str) -> bool {
        self.roots.contains_key(canon)
    }

    #[cfg(test)]
    pub(crate) fn len(&self) -> usize {
        self.roots.len()
    }

    #[cfg(test)]
    pub(crate) fn file_state(&self) -> FileState {
        self.file
    }

    /// The bytes of the file read through the hold; `None` when nothing is held.
    /// A read error on an existing hold is an `Err`, never a fallback.
    #[cfg(all(test, windows))]
    pub(crate) fn held_bytes(&self) -> Option<io::Result<Vec<u8>>> {
        let mut file = self.held.as_ref()?;
        let mut bytes = Vec::new();
        Some(file.seek(SeekFrom::Start(0)).and_then(|_| file.read_to_end(&mut bytes)).map(|_| bytes))
    }

    #[cfg(all(test, not(windows)))]
    pub(crate) fn held_bytes(&self) -> Option<io::Result<Vec<u8>>> {
        None
    }

    /// The raw value of the hold's handle.
    #[cfg(all(test, windows))]
    pub(crate) fn held_raw(&self) -> Option<usize> {
        use std::os::windows::io::AsRawHandle;
        self.held.as_ref().map(|file| file.as_raw_handle() as usize)
    }

    fn writable(&self) -> bool {
        !matches!(self.file, FileState::Unreadable | FileState::NotHeld)
    }

    /// Writes the whole set. The writer creates the directories and flushes them;
    /// leftovers of an earlier crashed write are removed first. On Windows a write
    /// with no hold refuses before it touches the disk: the creation inside `open`
    /// is the only write that has none.
    fn write<O: FileOps>(&mut self, ops: &O) -> bool {
        #[cfg(windows)]
        if self.held.is_none() {
            return false;
        }
        let rows: Vec<RootRow> = self.roots.iter().map(|(canon, at)| RootRow { canon: canon.clone(), at: *at }).collect();
        let Ok(bytes) = serde_json::to_vec(&RootsOut { v: 1, roots: &rows }) else {
            return false;
        };
        #[cfg(windows)]
        let written = write_roots_durable(ops, &self.path, &bytes, &mut self.held);
        #[cfg(not(windows))]
        let written = write_roots_durable(ops, &self.path, &bytes);
        match written {
            Ok(_) => {
                self.file = FileState::Loaded;
                true
            }
            Err(_) => {
                // A failed rollback gave up the hold: nothing is honoured or written
                // from here on, and the next start opens the file again.
                #[cfg(windows)]
                if self.held.is_none() {
                    self.file = FileState::NotHeld;
                }
                false
            }
        }
    }

    #[cfg_attr(not(desktop), allow(dead_code))] // the dialog exists on desktop only
    /// Adds a root; `kept` is whether it is on disk. An unreadable file is not
    /// written, so the root lives in memory for this session only.
    pub(crate) fn add<O: FileOps>(&mut self, canon: String, at: u64, ops: &O) -> bool {
        self.roots.entry(canon).or_insert(at);
        self.writable() && self.write(ops)
    }

    /// Keeps only the listed roots; never adds one.
    pub(crate) fn retain<O: FileOps>(&mut self, keep: &[String], ops: &O) -> (usize, bool) {
        self.roots.retain(|canon, _| keep.iter().any(|k| k == canon));
        (self.roots.len(), self.writable() && self.write(ops))
    }

    pub(crate) fn forget<O: FileOps>(&mut self, canon: &str, ops: &O) -> (usize, bool) {
        self.roots.remove(canon);
        (self.roots.len(), self.writable() && self.write(ops))
    }

    /// Empties the set, and replaces an unreadable or newer file with an empty
    /// v1. A failed write still leaves memory empty. `NotHeld` never writes.
    pub(crate) fn forget_all<O: FileOps>(&mut self, ops: &O) -> FResult<()> {
        self.roots.clear();
        if self.file == FileState::NotHeld {
            return Err(Code::Io);
        }
        if self.write(ops) {
            Ok(())
        } else {
            Err(Code::Io)
        }
    }
}

fn parse(bytes: &[u8]) -> Option<BTreeMap<String, u64>> {
    let value: serde_json::Value = serde_json::from_slice(bytes).ok()?;
    if value.get("v")?.as_u64()? != 1 {
        return None;
    }
    let file: RootsFile = serde_json::from_value(value).ok()?;
    let mut roots = BTreeMap::new();
    for row in file.roots {
        roots.entry(row.canon).or_insert(row.at);
    }
    Some(roots)
}

fn sweep_temps<O: FileOps>(dir: &Path, ops: &O) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name();
        if name.to_str().map_or(false, is_roots_temp_name) {
            let _ = ops.remove(&entry.path());
        }
    }
}

/// Creates the roots temp. On Windows it opens with read, write and DELETE access
/// and no sharing, so while it exists under this handle no other handle can open
/// it by any name for any access (read, write or DELETE), and the process can
/// read it back once it is the hold.
fn open_roots_temp(temp: &Path) -> io::Result<fs::File> {
    let mut options = fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        const GENERIC_READ: u32 = 0x8000_0000;
        const GENERIC_WRITE: u32 = 0x4000_0000;
        const DELETE: u32 = 0x0001_0000;
        options.access_mode(GENERIC_READ | GENERIC_WRITE | DELETE).share_mode(0);
    }
    options.open(temp)
}

/// Windows: opens the existing roots file by its long name, never created, for
/// read, write and DELETE with no sharing. It is never opened through an 8.3 name:
/// NTFS tunnelling follows the spelling of the handle that removed a name.
#[cfg(windows)]
fn open_roots_hold(path: &Path) -> io::Result<fs::File> {
    use std::os::windows::fs::OpenOptionsExt;
    const GENERIC_READ: u32 = 0x8000_0000;
    const GENERIC_WRITE: u32 = 0x4000_0000;
    const DELETE: u32 = 0x0001_0000;
    fs::OpenOptions::new()
        .read(true)
        .write(true)
        .access_mode(GENERIC_READ | GENERIC_WRITE | DELETE)
        .share_mode(0)
        .open(path)
}

/// Windows: marks the file `file` is open on for deletion when its last handle
/// closes (`FileDispositionInfo`), so the file leaves without ever being
/// unheld. `file` must carry DELETE access.
#[cfg(windows)]
fn delete_through_handle(file: &fs::File) -> io::Result<()> {
    use std::ffi::c_void;
    use std::os::windows::io::AsRawHandle;

    #[link(name = "kernel32")]
    extern "system" {
        fn SetFileInformationByHandle(file: *mut c_void, class: i32, info: *const c_void, size: u32) -> i32;
    }

    const FILE_DISPOSITION_INFO_CLASS: i32 = 4;
    // `FILE_DISPOSITION_INFO` is one BOOLEAN, `DeleteFile`.
    let info: u32 = 1;
    // SAFETY: `info` outlives the call and is at least as large as the one-byte
    // structure the class reads; the handle is open for the whole call.
    let done = unsafe {
        SetFileInformationByHandle(
            file.as_raw_handle().cast::<c_void>(),
            FILE_DISPOSITION_INFO_CLASS,
            (&raw const info).cast::<c_void>(),
            1,
        )
    };
    if done == 0 {
        Err(io::Error::last_os_error())
    } else {
        Ok(())
    }
}

/// The directories `directory` needs that do not exist yet, outermost first.
fn missing_ancestors(directory: &Path) -> Vec<&Path> {
    let mut created: Vec<&Path> = Vec::new();
    for ancestor in directory.ancestors() {
        if ancestor.as_os_str().is_empty() || ancestor.exists() {
            break;
        }
        created.push(ancestor);
    }
    created.reverse();
    created
}

/// The directory flushes after a rename; `false` when any failed.
fn flush_after_rename<O: FileOps>(ops: &O, directory: &Path, created: Vec<&Path>) -> bool {
    let mut flushed = true;
    if let Err(error) = ops.sync_dir(directory) {
        eprintln!("directory flush after rename failed for {}: {}", directory.display(), error);
        flushed = false;
    }
    // A directory created by this call has its own entry in its parent.
    for dir in created {
        if let Some(parent) = dir.parent() {
            if let Err(error) = ops.sync_dir(parent) {
                eprintln!("directory flush for a new directory failed for {}: {}", parent.display(), error);
                flushed = false;
            }
        }
    }
    flushed
}

/// Windows: replaces the file at `target`, or creates it when `held` is `None`,
/// in the order of `write_durable_with`: sweep, parents, temp beside the target,
/// bytes and `sync_all` on the temp's handle, then two renames through handles:
/// the held old file to a fresh side name (A), then the temp onto the vacated
/// target (B). The side file is deleted through its own handle and the temp's
/// handle becomes the hold, so the target name is never unheld and the side file
/// is never unheld while it has a name. Directory flushes follow. A crash between
/// A and B loses the saved roots, which the next start recreates empty.
///
/// A failed A leaves the old file in place and held. A failed B renames the side
/// file back through its handle; when that fails too `held` is `None` and the
/// side file is left for the next sweep. A temp left by name is never renamed,
/// only swept. The temp's handle is closed before the temp is removed by name,
/// because a share-0 handle blocks the removal. The `bool` is whether every
/// directory flush succeeded.
#[cfg(windows)]
fn write_roots_durable<O: FileOps>(
    ops: &O,
    target: &Path,
    bytes: &[u8],
    held: &mut Option<fs::File>,
) -> io::Result<bool> {
    let directory = target
        .parent()
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "the roots file has no parent directory"))?;
    sweep_temps(directory, ops);
    let created = missing_ancestors(directory);
    fs::create_dir_all(directory)?;
    let temp = directory.join(roots_temp_name());
    let mut file = match open_roots_temp(&temp) {
        Ok(file) => file,
        Err(error) => {
            // An existing temp is not this call's file and is left alone.
            if error.kind() != io::ErrorKind::AlreadyExists {
                let _ = ops.remove(&temp);
            }
            return Err(error);
        }
    };
    if let Err(error) = file.write_all(bytes).and_then(|()| file.sync_all()) {
        drop(file);
        let _ = ops.remove(&temp);
        return Err(error);
    }
    // A: the held old file moves aside under its own handle.
    let mut aside: Option<(fs::File, PathBuf)> = None;
    if let Some(old) = held.take() {
        let side = directory.join(roots_temp_name());
        if let Err(error) = rename_open_with_retry(ops, &old, target, &side) {
            *held = Some(old);
            drop(file);
            let _ = ops.remove(&temp);
            return Err(error);
        }
        aside = Some((old, side));
    }
    // B: the temp takes the vacated name.
    if let Err(error) = rename_open_with_retry(ops, &file, &temp, target) {
        if let Some((old, side)) = aside {
            match rename_open_with_retry(ops, &old, &side, target) {
                Ok(()) => *held = Some(old),
                Err(back) => eprintln!("the roots file could not be put back from {}: {}", side.display(), back),
            }
        }
        drop(file);
        let _ = ops.remove(&temp);
        return Err(error);
    }
    if let Some((old, side)) = aside {
        if delete_through_handle(&old).is_err() {
            drop(old);
            let _ = ops.remove(&side);
        }
    }
    *held = Some(file);
    Ok(flush_after_rename(ops, directory, created))
}

/// Replaces the file at `target`, or creates it, in the order of
/// `write_durable_with`: sweep, parents, temp beside the target, bytes and
/// `sync_all` on the temp's handle, rename by name, then the directory flushes. A
/// temp left by name (a crash, a failed remove) is never renamed, only swept. The
/// handle is closed before the temp is removed by name. The `bool` is whether
/// every directory flush succeeded.
#[cfg(not(windows))]
fn write_roots_durable<O: FileOps>(ops: &O, target: &Path, bytes: &[u8]) -> io::Result<bool> {
    let directory = target
        .parent()
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "the roots file has no parent directory"))?;
    sweep_temps(directory, ops);
    let created = missing_ancestors(directory);
    fs::create_dir_all(directory)?;
    let temp = directory.join(roots_temp_name());
    let mut file = match open_roots_temp(&temp) {
        Ok(file) => file,
        Err(error) => {
            // An existing temp is not this call's file and is left alone.
            if error.kind() != io::ErrorKind::AlreadyExists {
                let _ = ops.remove(&temp);
            }
            return Err(error);
        }
    };
    if let Err(error) = file.write_all(bytes).and_then(|()| file.sync_all()) {
        drop(file);
        let _ = ops.remove(&temp);
        return Err(error);
    }
    if let Err(error) = rename_open_with_retry(ops, &file, &temp, target) {
        drop(file);
        let _ = ops.remove(&temp);
        return Err(error);
    }
    drop(file);
    Ok(flush_after_rename(ops, directory, created))
}

/// Runs `f` on the loaded set while the guard is held; opens on first use with
/// the real file system.
#[cfg_attr(not(test), allow(dead_code))] // the commands pass their own `FileOps` through `with_roots_ops`
pub(crate) fn with_roots<T>(lock: &RootsLock, path: &Path, f: impl FnOnce(&mut FolderRoots) -> T) -> T {
    with_roots_ops(lock, path, &RealOps, f)
}

/// `with_roots` with the `FileOps` the first-use open (the creation of a missing
/// file included) runs on.
pub(crate) fn with_roots_ops<O: FileOps, T>(
    lock: &RootsLock,
    path: &Path,
    ops: &O,
    f: impl FnOnce(&mut FolderRoots) -> T,
) -> T {
    let mut guard = lock.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let roots = guard.get_or_insert_with(|| FolderRoots::open(path, ops));
    f(roots)
}

/// Windows: the exit release. The hold is dropped so a restart child can take it,
/// and the state stays `NotHeld`, never empty, so a command already dispatched
/// cannot reopen the file and create it.
#[cfg(windows)]
pub(crate) fn release_for_exit(lock: &RootsLock) {
    let mut guard = lock.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    match guard.as_mut() {
        Some(roots) => {
            roots.file = FileState::NotHeld;
            roots.held = None;
        }
        None => *guard = Some(FolderRoots::bare(Path::new(""), FileState::NotHeld)),
    }
}

/// Windows: the plugin whose setup takes the hold. Plugin setups run inside
/// `Builder::build`, before any webview exists, so the file is held before the
/// page can reach it. It has no commands. The setup always succeeds: a failed
/// path resolution leaves the state empty, and every command resolves the same
/// path and fails before it reaches the state.
#[cfg(windows)]
pub(crate) fn hold_plugin<R: tauri::Runtime>() -> tauri::plugin::TauriPlugin<R> {
    use tauri::Manager;

    tauri::plugin::Builder::<R>::new("risu-roots-hold")
        .setup(|app, _api| {
            let Some(state) = app.try_state::<RootsLock>() else {
                eprintln!("the roots state is not managed; the roots file is not held");
                return Ok(());
            };
            match super::commands::roots_path(app.path()) {
                Ok(path) => {
                    let opened = FolderRoots::open(&path, &RealOps);
                    if opened.file == FileState::NotHeld {
                        eprintln!("the roots file is not held; roots are not honoured this session");
                    }
                    *state.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) = Some(opened);
                }
                Err(code) => eprintln!("the roots path did not resolve at start: {}", code.as_str()),
            }
            Ok(())
        })
        .build()
}

// ---------------------------------------------------------------------------
// The root check
// ---------------------------------------------------------------------------

/// The directories the check compares a root with, as the resolver spells them.
#[derive(Clone, Debug)]
pub(crate) struct RawEnv {
    pub(crate) app_data: PathBuf,
    pub(crate) app_local_data: PathBuf,
    pub(crate) home: PathBuf,
}

/// A resolver failure is `unusable` when the check needs it.
pub(crate) type EnvInput = FResult<RawEnv>;

/// What differs per OS, as parameters: the case rule for names and whether a
/// mount point (a device differing from the parent's) is a drive root.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Policy {
    pub(crate) fold: bool,
    pub(crate) mount_check: bool,
}

impl Policy {
    pub(crate) const fn host() -> Policy {
        Policy { fold: cfg!(any(windows, target_os = "macos")), mount_check: cfg!(unix) }
    }
}

/// Canonical form of a directory that may not exist yet: the deepest existing
/// ancestor canonicalized, the rest appended as spelled.
fn canonical_with_rest<F: FolderFs>(fs: &F, path: &Path) -> FResult<PathBuf> {
    let mut rest: Vec<std::ffi::OsString> = Vec::new();
    let mut cur = path.to_path_buf();
    loop {
        match fs.canonicalize(&cur) {
            Ok(mut canon) => {
                for part in rest.iter().rev() {
                    canon.push(part);
                }
                return Ok(canon);
            }
            Err(e) if e.kind() == io::ErrorKind::NotFound => {
                let name = cur.file_name().map(|n| n.to_owned()).ok_or(Code::Unusable)?;
                let parent = cur.parent().map(Path::to_path_buf).ok_or(Code::Unusable)?;
                rest.push(name);
                cur = parent;
            }
            Err(_) => return Err(Code::Unusable),
        }
    }
}

fn same_path(a: &Path, b: &Path, fold: bool) -> bool {
    starts_with_components(a, b, fold) && starts_with_components(b, a, fold)
}

/// A2.1 over a canonical root string. Order: root missing, drive root, profile
/// root, app data, floor directory. The environment is canonicalized on every
/// call. Returns the root as a path.
pub(crate) fn check_root<F: FolderFs>(fs: &F, env: &EnvInput, root: &str, policy: Policy) -> FResult<PathBuf> {
    let canon = PathBuf::from(root);
    match fs.canonicalize(&canon) {
        Ok(p) if p.as_os_str() == canon.as_os_str() => {}
        _ => return Err(Code::RootMissing),
    }
    match fs.lstat(&canon) {
        Ok(meta) if meta.kind == Kind::Dir => {}
        _ => return Err(Code::RootMissing),
    }
    match canon.parent() {
        None => return Err(Code::DriveRoot),
        Some(parent) if policy.mount_check => {
            let own = fs.lstat(&canon).map_err(|_| Code::RootMissing)?;
            let above = fs.lstat(parent).map_err(|_| Code::Unusable)?;
            if own.dev != above.dev {
                return Err(Code::DriveRoot);
            }
        }
        Some(_) => {}
    }
    let env = env.as_ref().map_err(|code| *code)?;
    let home = canonical_with_rest(fs, &env.home)?;
    if same_path(&canon, &home, policy.fold) {
        return Err(Code::ProfileRoot);
    }
    for dir in [&env.app_data, &env.app_local_data] {
        let dir = canonical_with_rest(fs, dir)?;
        if starts_with_components(&canon, &dir, policy.fold) || starts_with_components(&dir, &canon, policy.fold) {
            return Err(Code::AppData);
        }
    }
    if floor::floor_dir_path(&canon, policy.fold) {
        return Err(Code::FloorDir);
    }
    Ok(canon)
}

#[cfg_attr(not(desktop), allow(dead_code))] // the dialog exists on desktop only
/// The pick's check: canonicalize the chosen directory, run A2.1 on it, then
/// open it and prove the handle; a failing final-path query is `unusable` here.
pub(crate) fn check_pick<F: FolderFs>(fs: &F, env: &EnvInput, chosen: &Path, policy: Policy) -> FResult<(PathBuf, String)> {
    let canon = fs.canonicalize(chosen).map_err(|_| Code::Unusable)?;
    let text = canon.to_str().ok_or(Code::Unusable)?.to_owned();
    let canon = check_root(fs, env, &text, policy)?;
    Session::new(fs, &canon, policy.fold, Code::Unusable).root()?;
    Ok((canon, text))
}

#[cfg(test)]
mod name_tests {
    use super::{is_roots_temp_name, roots_temp_name};
    use crate::durable_write::is_temp_name;

    #[test]
    fn roots_temp_names_match_the_roots_rule_and_never_the_store_rule() {
        for _ in 0..50 {
            let name = roots_temp_name();
            assert!(is_roots_temp_name(&name), "{name}");
            assert!(!is_temp_name(&name), "{name}");
            assert!(name.starts_with(".folder-roots-") && name.ends_with(".tmp"), "{name}");
        }
    }

    #[test]
    fn the_roots_rule_is_exact() {
        assert!(is_roots_temp_name(".folder-roots-0123456789abcdef.tmp"));
        for name in [
            ".folder-roots-0123456789ABCDEF.tmp",
            ".folder-roots-0123456789abcde.tmp",
            ".folder-roots-0123456789abcdef0.tmp",
            ".folder-roots-0123456789abcdef.tmp.bak",
            "x.folder-roots-0123456789abcdef.tmp",
            ".folder-roots-0123456789abcdeg.tmp",
            "risu-write-0123456789abcdef.tmp",
            ".folder-roots.json",
            ".folder-roots",
            "",
        ] {
            assert!(!is_roots_temp_name(name), "{name:?}");
        }
    }
}
