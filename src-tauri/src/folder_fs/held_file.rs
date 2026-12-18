//! The durable write and, on Windows, the no-sharing hold of one small file in the
//! app's own data directory.
//!
//! The module is generic over the file: a caller passes the temp-name rule
//! (`TempNames`) and a `label` that words the log lines ("the <label> file ...").
//!
//! Invariants (Windows):
//! - The target name is never unheld by this process while a hold exists: the held
//!   old file moves aside under its own handle (A) strictly before the temp takes
//!   the name under its handle (B); the temp's handle becomes the hold and the side
//!   file is deleted through its own handle.
//! - The temp's bytes are `sync_all`ed before any rename; directory flushes follow.
//! - A failed A leaves the old file in place and held; a failed B renames the side
//!   file back through its handle; when that fails too the hold is gone.
//! - Every hold and temp handle is opened by the long name the caller passes, never
//!   an 8.3 alias, with no sharing. A temp is removed by name only after its handle
//!   is dropped, and an existing temp (`AlreadyExists`) is left alone.
//! - A start-up open retries a sharing violation on `OPEN_RETRY_DELAYS_MS`, creates
//!   the empty file durably when it is missing (the temp is the hold from birth) and
//!   reports anything else as `NotHeld`.
//!
//! Caller duties:
//! - (a) On Windows refuse every write while the hold is `None`, except the
//!   start-up creation inside `open_or_create_held`.
//! - (b) After a write `Err`, map a hold that is `None` to `NotHeld`.
//! - (c) The exit release drops the hold and leaves `NotHeld`, never empty.

use std::fs;
use std::io::{self, Write};
#[cfg(windows)]
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

use crate::durable_write::{rename_open_with_retry, FileOps};

const TEMP_SUFFIX: &str = ".tmp";
/// Waits before each retry of a start-up open that meets a sharing violation, as
/// the rename retries (a restart child overlapping its parent).
#[cfg(windows)]
const OPEN_RETRY_DELAYS_MS: [u64; 4] = [50, 100, 200, 400];

/// The temp-name rule of one file: `prefix` plus 16 lowercase hex digits plus
/// `.tmp`, as `RealOps::temp_name` builds its name. A prefix that does not start
/// with `risu-write-` keeps the store's sweeps (`is_temp_name`) off these names.
#[derive(Clone, Copy, Debug)]
pub(crate) struct TempNames {
    prefix: &'static str,
}

impl TempNames {
    pub(crate) const fn new(prefix: &'static str) -> TempNames {
        TempNames { prefix }
    }

    pub(crate) fn name(self) -> String {
        let id = uuid::Uuid::new_v4().simple().to_string();
        format!("{}{}{}", self.prefix, &id[..16], TEMP_SUFFIX)
    }

    /// Exactly the names `name` builds, mirroring `is_temp_name`.
    pub(crate) fn matches(self, name: &str) -> bool {
        let Some(rest) = name.strip_prefix(self.prefix) else {
            return false;
        };
        let Some(hex) = rest.strip_suffix(TEMP_SUFFIX) else {
            return false;
        };
        hex.len() == 16 && hex.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
    }
}

/// What the start-up open found.
#[cfg(windows)]
pub(crate) enum Held {
    /// The file existed and is held. `bytes` is what the read through the hold gave;
    /// a read error is the caller's to judge, the file is held either way.
    Opened { file: fs::File, bytes: io::Result<Vec<u8>> },
    /// The file was missing and was created durably; the slot is its hold.
    Created(Option<fs::File>),
    /// The hold could not be taken, or the creation failed.
    NotHeld,
}

/// Windows: opens the existing file by its long name for read, write and
/// DELETE with no sharing, and reads it through that handle. A sharing
/// violation is retried on the rename ladder. NotFound creates `empty`
/// through the durable path, whose temp is the hold from birth. Any other
/// failure, or a failed creation at any step, is `NotHeld`.
#[cfg(windows)]
pub(crate) fn open_or_create_held<O: FileOps>(
    path: &Path,
    names: TempNames,
    empty: &[u8],
    label: &str,
    ops: &O,
) -> Held {
    let mut attempt = 0;
    loop {
        match open_hold(path) {
            Ok(mut file) => {
                let mut bytes = Vec::new();
                let read = file.seek(SeekFrom::Start(0)).and_then(|_| file.read_to_end(&mut bytes)).map(|_| bytes);
                return Held::Opened { file, bytes: read };
            }
            Err(error) if error.kind() == io::ErrorKind::NotFound => {
                let mut held = None;
                match write_durable(ops, path, empty, names, label, &mut held) {
                    Ok(_) => return Held::Created(held),
                    Err(error) => {
                        eprintln!("the {label} file could not be created at {}: {}", path.display(), error);
                        return Held::NotHeld;
                    }
                }
            }
            Err(error) if error.raw_os_error() == Some(32) && attempt < OPEN_RETRY_DELAYS_MS.len() => {
                ops.sleep_ms(OPEN_RETRY_DELAYS_MS[attempt]);
                attempt += 1;
            }
            Err(error) => {
                eprintln!("the {label} file could not be held at {}: {}", path.display(), error);
                return Held::NotHeld;
            }
        }
    }
}

fn sweep_temps<O: FileOps>(dir: &Path, names: TempNames, ops: &O) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name();
        if name.to_str().map_or(false, |n| names.matches(n)) {
            let _ = ops.remove(&entry.path());
        }
    }
}

/// Creates the temp. On Windows it opens with read, write and DELETE access
/// and no sharing, so while it exists under this handle no other handle can open
/// it by any name for any access (read, write or DELETE), and the process can
/// read it back once it is the hold.
fn open_temp(temp: &Path) -> io::Result<fs::File> {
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

/// Windows: opens the existing file by its long name, never created, for
/// read, write and DELETE with no sharing. It is never opened through an 8.3 name:
/// NTFS tunnelling follows the spelling of the handle that removed a name.
#[cfg(windows)]
fn open_hold(path: &Path) -> io::Result<fs::File> {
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
/// A and B loses the saved file, which the next start recreates empty.
///
/// A failed A leaves the old file in place and held. A failed B renames the side
/// file back through its handle; when that fails too `held` is `None` and the
/// side file is left for the next sweep. A temp left by name is never renamed,
/// only swept. The temp's handle is closed before the temp is removed by name,
/// because a share-0 handle blocks the removal. The `bool` is whether every
/// directory flush succeeded.
#[cfg(windows)]
pub(crate) fn write_durable<O: FileOps>(
    ops: &O,
    target: &Path,
    bytes: &[u8],
    names: TempNames,
    label: &str,
    held: &mut Option<fs::File>,
) -> io::Result<bool> {
    let directory = target
        .parent()
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, format!("the {label} file has no parent directory")))?;
    sweep_temps(directory, names, ops);
    let created = missing_ancestors(directory);
    fs::create_dir_all(directory)?;
    let temp = directory.join(names.name());
    let mut file = match open_temp(&temp) {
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
        let side = directory.join(names.name());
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
                Err(back) => eprintln!("the {label} file could not be put back from {}: {}", side.display(), back),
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
pub(crate) fn write_durable<O: FileOps>(
    ops: &O,
    target: &Path,
    bytes: &[u8],
    names: TempNames,
    label: &str,
) -> io::Result<bool> {
    let directory = target
        .parent()
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, format!("the {label} file has no parent directory")))?;
    sweep_temps(directory, names, ops);
    let created = missing_ancestors(directory);
    fs::create_dir_all(directory)?;
    let temp = directory.join(names.name());
    let mut file = match open_temp(&temp) {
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

// ---------------------------------------------------------------------------
// The held store
// ---------------------------------------------------------------------------

/// What the store knows about its file.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum StoreState {
    /// No file (only a NotFound read counts as missing). Windows production never
    /// reports it: a missing file is created at open.
    #[cfg_attr(windows, allow(dead_code))]
    Missing,
    Loaded,
    /// Unreadable, or its bytes failed the caller's decode.
    Unreadable,
    /// Nothing is held (never opened, the hold could not be taken, was lost, or was
    /// released at exit): nothing is read from or written to the file.
    NotHeld,
}

/// One file with the three caller duties of the module above built in: a write with
/// no hold refuses before it touches the disk (a), a failed write that lost the hold
/// leaves `NotHeld` (b), and the exit release drops the hold and leaves `NotHeld`
/// (c). The caller decides what the bytes mean; the store decides when they may be
/// replaced.
#[derive(Debug)]
pub(crate) struct HeldStore {
    path: PathBuf,
    names: TempNames,
    label: &'static str,
    state: StoreState,
    /// Windows: the file, open with no sharing.
    #[cfg(windows)]
    held: Option<fs::File>,
}

impl HeldStore {
    /// The state before any open: `NotHeld`, so nothing is read or written.
    pub(crate) fn unopened(names: TempNames, label: &'static str) -> HeldStore {
        HeldStore {
            path: PathBuf::new(),
            names,
            label,
            state: StoreState::NotHeld,
            #[cfg(windows)]
            held: None,
        }
    }

    /// Windows: takes the hold, reads the file through it and creates `empty` when it
    /// is missing. Elsewhere reads the file by name and never writes. The bytes are
    /// `None` when there is nothing to decode (missing, created, unreadable, not held).
    #[cfg(windows)]
    pub(crate) fn open<O: FileOps>(
        path: &Path,
        names: TempNames,
        label: &'static str,
        empty: &[u8],
        ops: &O,
    ) -> (HeldStore, Option<Vec<u8>>) {
        let mut store = HeldStore::unopened(names, label);
        store.path = path.to_path_buf();
        let mut bytes = None;
        match open_or_create_held(path, names, empty, label, ops) {
            Held::Opened { file, bytes: read } => {
                match read {
                    Ok(read) => {
                        store.state = StoreState::Loaded;
                        bytes = Some(read);
                    }
                    Err(_) => store.state = StoreState::Unreadable,
                }
                store.held = Some(file);
            }
            Held::Created(held) => {
                store.state = StoreState::Loaded;
                store.held = held;
            }
            Held::NotHeld => {}
        }
        (store, bytes)
    }

    #[cfg(not(windows))]
    pub(crate) fn open<O: FileOps>(
        path: &Path,
        names: TempNames,
        label: &'static str,
        _empty: &[u8],
        _ops: &O,
    ) -> (HeldStore, Option<Vec<u8>>) {
        let mut store = HeldStore::unopened(names, label);
        store.path = path.to_path_buf();
        let mut bytes = None;
        match fs::read(path) {
            Ok(read) => {
                store.state = StoreState::Loaded;
                bytes = Some(read);
            }
            Err(error) if error.kind() == io::ErrorKind::NotFound => store.state = StoreState::Missing,
            Err(_) => store.state = StoreState::Unreadable,
        }
        (store, bytes)
    }

    pub(crate) fn state(&self) -> StoreState {
        self.state
    }

    /// The caller's decode failed: the bytes stay, nothing is honoured.
    pub(crate) fn mark_unreadable(&mut self) {
        if self.state != StoreState::NotHeld {
            self.state = StoreState::Unreadable;
        }
    }

    /// Replaces the file with `bytes`. `NotHeld` never writes; `Unreadable` writes only
    /// with `over_unreadable`; on Windows nothing is written while the hold is `None`.
    /// A failed write that lost the hold leaves `NotHeld`. `true` is a durable write.
    pub(crate) fn write<O: FileOps>(&mut self, bytes: &[u8], ops: &O, over_unreadable: bool) -> bool {
        match self.state {
            StoreState::NotHeld => return false,
            StoreState::Unreadable if !over_unreadable => return false,
            _ => {}
        }
        #[cfg(windows)]
        if self.held.is_none() {
            return false;
        }
        #[cfg(windows)]
        let written = write_durable(ops, &self.path, bytes, self.names, self.label, &mut self.held);
        #[cfg(not(windows))]
        let written = write_durable(ops, &self.path, bytes, self.names, self.label);
        match written {
            Ok(_) => {
                self.state = StoreState::Loaded;
                true
            }
            Err(_) => {
                #[cfg(windows)]
                if self.held.is_none() {
                    self.state = StoreState::NotHeld;
                }
                false
            }
        }
    }

    /// The exit release: the hold is dropped so a restart child can take it, and the
    /// state stays `NotHeld`, never empty.
    pub(crate) fn release_for_exit(&mut self) {
        self.state = StoreState::NotHeld;
        #[cfg(windows)]
        {
            self.held = None;
        }
    }

    /// The file's bytes as the tests read them: through the hold on Windows, where no
    /// other open by name is allowed, and by name when nothing is held.
    #[cfg(test)]
    pub(crate) fn read_back(&self) -> Option<Vec<u8>> {
        #[cfg(windows)]
        if let Some(mut file) = self.held.as_ref() {
            let mut bytes = Vec::new();
            return file.seek(SeekFrom::Start(0)).and_then(|_| file.read_to_end(&mut bytes)).ok().map(|_| bytes);
        }
        fs::read(&self.path).ok()
    }

    /// A store in a given state over an explicit hold, for the duty tests.
    #[cfg(all(test, windows))]
    pub(crate) fn for_test(
        path: &Path,
        names: TempNames,
        label: &'static str,
        state: StoreState,
        held: Option<fs::File>,
    ) -> HeldStore {
        let mut store = HeldStore::unopened(names, label);
        store.path = path.to_path_buf();
        store.state = state;
        store.held = held;
        store
    }
}

#[cfg(test)]
mod tests {
    use super::TempNames;
    use crate::durable_write::is_temp_name;
    use crate::folder_fs::roots::{is_roots_temp_name, roots_temp_name};

    const GRANTS: TempNames = TempNames::new(".folder-roots-grants-");
    const ROOTS: TempNames = TempNames::new(".folder-roots-");

    #[test]
    fn grants_names_match_only_their_own_rule() {
        for _ in 0..64 {
            let name = GRANTS.name();
            assert!(GRANTS.matches(&name), "{name}");
            assert!(!is_roots_temp_name(&name), "{name}");
            assert!(!is_temp_name(&name), "{name}");
        }
    }

    #[test]
    fn roots_names_never_match_the_grants_rule() {
        for _ in 0..64 {
            let name = roots_temp_name();
            assert!(ROOTS.matches(&name), "{name}");
            assert!(!GRANTS.matches(&name), "{name}");
        }
        assert!(!GRANTS.matches(".folder-roots-0123456789abcdef.tmp"));
    }

    /// Duty (a): a store with no hold writes nothing, whatever its state, and never
    /// creates the target.
    #[test]
    fn folder_grant_h1_held_store_refuses_write_while_hold_is_none() {
        #[cfg(windows)]
        {
            use super::{HeldStore, StoreState};
            use crate::durable_write::RealOps;

            let dir = std::env::temp_dir().join(format!("risu-held-store-{}", uuid::Uuid::new_v4().simple()));
            std::fs::create_dir_all(&dir).unwrap();
            let target = dir.join("held-store.json");
            let mut store = HeldStore::for_test(&target, GRANTS, "grants", StoreState::Loaded, None);
            assert!(!store.write(b"{}", &RealOps, false));
            assert!(!store.write(b"{}", &RealOps, true));
            assert!(!target.exists(), "the target was never created");
            assert_eq!(store.state(), StoreState::Loaded, "a refused write changes nothing");
            let _ = std::fs::remove_dir_all(&dir);
        }
        #[cfg(not(windows))]
        println!("SKIPPED folder_grant_h1_held_store_refuses_write_while_hold_is_none: the Windows hold");
    }

    #[test]
    fn neither_rule_matches_the_files_themselves() {
        for name in [".folder-roots.json", ".folder-roots.grants.json"] {
            assert!(!ROOTS.matches(name), "{name}");
            assert!(!GRANTS.matches(name), "{name}");
        }
    }
}
