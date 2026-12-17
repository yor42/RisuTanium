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
use std::path::Path;
#[cfg(windows)]
use std::path::PathBuf;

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

    #[test]
    fn neither_rule_matches_the_files_themselves() {
        for name in [".folder-roots.json", ".folder-roots.grants.json"] {
            assert!(!ROOTS.matches(name), "{name}");
            assert!(!GRANTS.matches(name), "{name}");
        }
    }
}
