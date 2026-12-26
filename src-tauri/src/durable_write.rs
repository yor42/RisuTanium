//! Durable file replacement under the app data directory. The write itself is
//! std only; only `decode_body` names a Tauri type (the request body enum).
//!
//! A write goes to a new temp file in the target's own directory, is flushed to
//! the file system (`sync_all`), and is renamed over the target. A reader sees
//! the old file or the complete new one, never a partial one. After the rename
//! the directory entry is flushed; that flush does not reject the write (the
//! rename has happened) but a failure is logged and reported to the caller as
//! `flushed = false`.
//!
//! The key rules repeat `creatableViolation` and `tauriCreatableViolation` in
//! `src/ts/storage/store/keyRules.ts`, plus the traversal rules of
//! `tauriAddressableViolation`. A key that fails them never reaches the disk.

use std::fs::{self, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};

/// The IPC header that carries the percent-encoded key.
pub const KEY_HEADER: &str = "x-risu-key";

const MAX_SEGMENT_BYTES: usize = 255;

/// Waits before each retry of a rename that a competing handle blocked.
const RENAME_RETRY_DELAYS_MS: [u64; 4] = [50, 100, 200, 400];

/// ERROR_ACCESS_DENIED and ERROR_SHARING_VIOLATION: a rename blocked by another handle.
const RETRYABLE_RENAME_ERRORS: [i32; 2] = [5, 32];

/// `ATOMIC_TEMP_NAME_PATTERN` in `src/ts/storage/tauriAtomicWrite.ts`:
/// `risu-write-` plus 16 lowercase hex digits plus `.tmp`.
pub fn is_temp_name(name: &str) -> bool {
    let Some(rest) = name.strip_prefix("risu-write-") else {
        return false;
    };
    let Some(hex) = rest.strip_suffix(".tmp") else {
        return false;
    };
    hex.len() == 16 && hex.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

/// Why `key` may not be written, or `None` when it may.
pub fn key_violation(key: &str) -> Option<&'static str> {
    if key.is_empty() {
        return Some("a key is a non-empty string");
    }
    if key.contains('\\') || key.chars().any(|c| (c as u32) < 0x20) {
        return Some("a key holds no backslash and no control character");
    }
    if key.starts_with('/') || key.ends_with('/') {
        return Some("a key does not start or end with /");
    }
    let bytes = key.as_bytes();
    if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
        return Some("a key is relative to the app data directory");
    }
    let segments: Vec<&str> = key.split('/').collect();
    for segment in &segments {
        if segment.is_empty() {
            return Some("a key has no empty segment");
        }
        if segment.starts_with('.') {
            return Some("no segment of a key starts with .");
        }
    }
    if is_temp_name(segments[segments.len() - 1]) {
        return Some("the last segment is reserved for temporary files");
    }
    if key.chars().any(|c| matches!(c, '<' | '>' | ':' | '"' | '|' | '?' | '*')) {
        return Some("a key holds none of < > : \" | ? *");
    }
    for segment in &segments {
        if segment.ends_with('.') || segment.ends_with(' ') {
            return Some("no segment of a key ends with a dot or a space");
        }
        if segment.len() > MAX_SEGMENT_BYTES {
            return Some("a segment is at most 255 UTF-8 bytes");
        }
    }
    None
}

/// Decodes the header value that `encodeURIComponent` produced. Only `%XX`
/// escapes are decoded; the result must be valid UTF-8.
pub fn decode_key_header(raw: &str) -> Result<String, String> {
    let bytes = raw.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            let hex = bytes
                .get(i + 1..i + 3)
                .and_then(|pair| std::str::from_utf8(pair).ok())
                .and_then(|pair| u8::from_str_radix(pair, 16).ok());
            match hex {
                Some(value) => out.push(value),
                None => return Err("the key header holds a bad escape".to_string()),
            }
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).map_err(|_| "the key header is not valid UTF-8".to_string())
}

/// The path of `key` under `base`, after the key rules. Every segment passed
/// the rules, so the result cannot leave `base`.
pub fn resolve_key(base: &Path, key: &str) -> Result<PathBuf, String> {
    if let Some(reason) = key_violation(key) {
        return Err(format!("refused key: {}", reason));
    }
    crate::store_keys::require_inside(key)?;
    let mut path = base.to_path_buf();
    for segment in key.split('/') {
        path.push(segment);
    }
    Ok(path)
}

/// The steps of a write that can fail or be made to fail. `RealOps` is the
/// file system; a test substitutes its own to inject a fault at one step.
pub trait FileOps {
    /// Creates `temp` (it must not exist), writes `bytes` and flushes the file.
    fn create_synced(&self, temp: &Path, bytes: &[u8]) -> io::Result<()>;
    /// Creates `temp` (it must not exist) and leaves it empty.
    fn create_empty(&self, temp: &Path) -> io::Result<()>;
    /// Appends `bytes` to `temp` and closes it. `temp` must hold exactly `offset`
    /// bytes already; any other length is an error and nothing is written.
    fn append(&self, temp: &Path, offset: u64, bytes: &[u8]) -> io::Result<()>;
    /// Flushes the data of the file at `path` to the file system.
    fn sync_file(&self, path: &Path) -> io::Result<()>;
    /// Flushes every file of `paths` and returns one result per path, in input order. `Ok` means the file's data was
    /// flushed. The default flushes one file at a time with `sync_file`.
    fn sync_files(&self, paths: &[PathBuf]) -> Vec<io::Result<()>> {
        paths.iter().map(|path| self.sync_file(path)).collect()
    }
    fn rename(&self, from: &Path, to: &Path) -> io::Result<()>;
    fn sync_dir(&self, dir: &Path) -> io::Result<()>;
    fn remove(&self, path: &Path) -> io::Result<()>;
    fn sleep_ms(&self, ms: u64);
    fn temp_name(&self) -> String;
    /// Creates `dir` and every missing ancestor. A substitute may override it to inject a fault.
    fn create_dir_all(&self, dir: &Path) -> io::Result<()> {
        fs::create_dir_all(dir)
    }
    /// Whether `path` is a regular file (a link is followed, as the page's
    /// `has` follows it). A directory is not a file, an absent path is `false`,
    /// and any other metadata error is an error, never `false`. A substitute may
    /// override it to inject a fault.
    fn is_file(&self, path: &Path) -> io::Result<bool> {
        match fs::metadata(path) {
            Ok(meta) => Ok(meta.is_file()),
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(false),
            Err(error) => Err(error),
        }
    }
    /// Opens `path` for reading only, for a byte compare against an existing
    /// target. The caller drops the handle before it writes the same key. A
    /// substitute may override it to serve the bytes from memory.
    fn open_read(&self, path: &Path) -> io::Result<Box<dyn io::Read + Send>> {
        Ok(Box::new(fs::File::open(path)?))
    }
    /// Creates `temp` (it must not exist) and writes `bytes` without flushing
    /// the file. The caller owns the commit. The default keeps the flush.
    fn create_unflushed(&self, temp: &Path, bytes: &[u8]) -> io::Result<()> {
        self.create_synced(temp, bytes)
    }
    /// Opens the descriptor that `sync_fs` commits through, on the file system
    /// that holds `dir`. `None` means this substitute has no batched commit and
    /// every file keeps its own flush.
    fn open_fs_commit(&self, _dir: &Path) -> Option<io::Result<FsCommitFd>> {
        None
    }
    /// Writes back every file of the file system behind `fd` that was dirty when
    /// the call began, and waits for it. Without a batched commit it is
    /// unsupported.
    fn sync_fs(&self, _fd: &FsCommitFd) -> io::Result<()> {
        Err(io::Error::new(io::ErrorKind::Unsupported, "no file system commit"))
    }
    /// Renames the file `file` is open on, which was created at `from`, to `to`,
    /// replacing an existing `to`. On Windows `file` must carry DELETE access: the
    /// rename moves the file this handle refers to, whatever name `from` names now.
    /// Elsewhere it is a rename by name. A substitute may override it to inject a
    /// fault and then call `RealOps.rename_open`; the default is the production
    /// rename.
    fn rename_open(&self, file: &fs::File, from: &Path, to: &Path) -> io::Result<()> {
        rename_open_file(file, from, to)
    }
    /// Whether the store2 batch routine holds its temps open and kicks writeback
    /// before the per-file flushes (the held routine). `false` runs the plain
    /// per-file routine. A substitute keeps the default unless it models the held
    /// routine.
    fn writeback_kicks(&self) -> bool {
        false
    }
    /// Records that a kick said it is not available, so later batches run the
    /// plain routine.
    fn disable_writeback_kicks(&self) {}
    /// Creates `temp` (it must not exist), writes `bytes` without any flush and
    /// keeps it open for the held routine.
    fn create_held(&self, temp: &Path, bytes: &[u8]) -> io::Result<fs::File> {
        crate::writeback::create_held(temp, bytes)
    }
    /// Starts writeback of `file`; the result is checked by the caller.
    fn kick_writeback(&self, file: &fs::File, _path: &Path) -> io::Result<()> {
        crate::writeback::kick(file)
    }
    /// Flushes every held file and returns one result per file in input order. The
    /// caller checks every result.
    fn sync_held(&self, files: &[crate::writeback::HeldTemp]) -> Vec<io::Result<()>> {
        crate::writeback::sync_concurrently(files, |held| held.file.sync_all())
    }
}

/// A descriptor on a directory of the file system that `FileOps::sync_fs`
/// commits. A test double holds none. Only an Android build constructs a real
/// one, so other targets see it unused.
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
pub struct FsCommitFd {
    file: Option<fs::File>,
}

#[cfg_attr(not(target_os = "android"), allow(dead_code))]
impl FsCommitFd {
    /// Opens `dir` read-only; a directory opens.
    pub fn open(dir: &Path) -> io::Result<FsCommitFd> {
        Ok(FsCommitFd { file: Some(fs::File::open(dir)?) })
    }

    /// A descriptor that holds no file, for a test double.
    #[cfg(test)]
    pub fn detached() -> FsCommitFd {
        FsCommitFd { file: None }
    }

    pub fn file(&self) -> Option<&fs::File> {
        self.file.as_ref()
    }
}

pub struct RealOps;

impl FileOps for RealOps {
    fn create_synced(&self, temp: &Path, bytes: &[u8]) -> io::Result<()> {
        let mut file = OpenOptions::new().write(true).create_new(true).open(temp)?;
        file.write_all(bytes)?;
        file.sync_all()
    }

    fn create_empty(&self, temp: &Path) -> io::Result<()> {
        OpenOptions::new().write(true).create_new(true).open(temp).map(|_| ())
    }

    fn append(&self, temp: &Path, offset: u64, bytes: &[u8]) -> io::Result<()> {
        let mut file = OpenOptions::new().append(true).open(temp)?;
        let length = file.metadata()?.len();
        if length != offset {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                format!("the chunk starts at {} but the temp file holds {} bytes", offset, length),
            ));
        }
        file.write_all(bytes)
    }

    fn sync_file(&self, path: &Path) -> io::Result<()> {
        OpenOptions::new().write(true).open(path)?.sync_all()
    }

    /// One drive flush per folder where the volume allows it, a full flush of the file everywhere else.
    #[cfg(windows)]
    fn sync_files(&self, paths: &[PathBuf]) -> Vec<io::Result<()>> {
        crate::writeback::sync_batch(paths, crate::writeback::commit_unsynced, |path| self.sync_file(path))
    }

    fn rename(&self, from: &Path, to: &Path) -> io::Result<()> {
        fs::rename(from, to)
    }

    #[cfg(windows)]
    fn sync_dir(&self, dir: &Path) -> io::Result<()> {
        use std::os::windows::fs::OpenOptionsExt;
        // FILE_FLAG_BACKUP_SEMANTICS opens a directory handle.
        OpenOptions::new()
            .write(true)
            .custom_flags(0x0200_0000)
            .open(dir)?
            .sync_all()
    }

    #[cfg(not(windows))]
    fn sync_dir(&self, dir: &Path) -> io::Result<()> {
        fs::File::open(dir)?.sync_all()
    }

    fn remove(&self, path: &Path) -> io::Result<()> {
        fs::remove_file(path)
    }

    fn sleep_ms(&self, ms: u64) {
        std::thread::sleep(std::time::Duration::from_millis(ms));
    }

    fn temp_name(&self) -> String {
        let id = uuid::Uuid::new_v4().simple().to_string();
        format!("risu-write-{}.tmp", &id[..16])
    }

    fn writeback_kicks(&self) -> bool {
        crate::writeback::kicks_usable()
    }

    fn disable_writeback_kicks(&self) {
        crate::writeback::disable_kicks();
    }
}

fn is_retryable_rename_error(error: &io::Error) -> bool {
    cfg!(windows)
        && error
            .raw_os_error()
            .map_or(false, |code| RETRYABLE_RENAME_ERRORS.contains(&code))
}

pub(crate) fn rename_with_retry<O: FileOps>(ops: &O, from: &Path, to: &Path) -> io::Result<()> {
    let mut attempt = 0;
    loop {
        match ops.rename(from, to) {
            Ok(()) => return Ok(()),
            Err(error) => {
                if attempt >= RENAME_RETRY_DELAYS_MS.len() || !is_retryable_rename_error(&error) {
                    return Err(error);
                }
            }
        }
        ops.sleep_ms(RENAME_RETRY_DELAYS_MS[attempt]);
        attempt += 1;
    }
}

#[cfg(not(windows))]
fn rename_open_file(_file: &fs::File, from: &Path, to: &Path) -> io::Result<()> {
    fs::rename(from, to)
}

/// Renames through the handle (`FileRenameInfo`, replace if exists), so the file
/// that moves is the one the handle holds, never whatever `from` names now.
#[cfg(windows)]
fn rename_open_file(file: &fs::File, _from: &Path, to: &Path) -> io::Result<()> {
    use std::ffi::c_void;
    use std::mem::{offset_of, size_of};
    use std::os::windows::ffi::OsStrExt;
    use std::os::windows::io::AsRawHandle;

    /// Mirrors `FILE_RENAME_INFO`: the union of BOOLEAN `ReplaceIfExists` and
    /// DWORD `Flags`, the root directory handle, the name length in bytes and the
    /// name, which runs past the declared single unit.
    #[repr(C)]
    struct FileRenameInfo {
        replace_if_exists: u32,
        root_directory: *mut c_void,
        file_name_length: u32,
        file_name: [u16; 1],
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn SetFileInformationByHandle(file: *mut c_void, class: i32, info: *const c_void, size: u32) -> i32;
    }

    const FILE_RENAME_INFO_CLASS: i32 = 3;

    // A relative name resolves against the process working directory and would
    // move the file there.
    if !to.is_absolute() {
        return Err(io::Error::new(io::ErrorKind::InvalidInput, "a handle rename needs an absolute target"));
    }
    let name: Vec<u16> = to.as_os_str().encode_wide().collect();
    let name_bytes = name.len() * 2;
    let name_offset = offset_of!(FileRenameInfo, file_name);
    let size = name_offset + name_bytes + 2;
    let too_long = || io::Error::new(io::ErrorKind::InvalidInput, "the rename target is too long");
    let size_u32 = u32::try_from(size).map_err(|_| too_long())?;
    let name_bytes_u32 = u32::try_from(name_bytes).map_err(|_| too_long())?;
    // Zeroed, 8-byte aligned and never shorter than the struct: the terminating
    // NUL and any padding stay zero.
    let mut buffer = vec![0u64; size.max(size_of::<FileRenameInfo>()).div_ceil(8)];
    let base = buffer.as_mut_ptr().cast::<u8>();
    // SAFETY: `buffer` holds at least `size` bytes, aligned for `FileRenameInfo`
    // (align 8). Every field is written through a pointer derived from `base`,
    // never through a reference to the struct, and the name is copied to
    // `name_offset` where `name_bytes + 2` bytes remain inside the buffer. The
    // call only reads `size` bytes of it, and `file` stays borrowed, so the handle
    // is open for the whole call.
    let renamed = unsafe {
        let info = base.cast::<FileRenameInfo>();
        (&raw mut (*info).replace_if_exists).write(1);
        (&raw mut (*info).root_directory).write(std::ptr::null_mut());
        (&raw mut (*info).file_name_length).write(name_bytes_u32);
        base.add(name_offset).cast::<u16>().copy_from_nonoverlapping(name.as_ptr(), name.len());
        SetFileInformationByHandle(file.as_raw_handle().cast::<c_void>(), FILE_RENAME_INFO_CLASS, base.cast::<c_void>(), size_u32)
    };
    if renamed == 0 {
        Err(io::Error::last_os_error())
    } else {
        Ok(())
    }
}

/// `rename_with_retry` for `FileOps::rename_open`: the same waits and the same
/// retryable errors.
pub(crate) fn rename_open_with_retry<O: FileOps>(ops: &O, file: &fs::File, from: &Path, to: &Path) -> io::Result<()> {
    let mut attempt = 0;
    loop {
        match ops.rename_open(file, from, to) {
            Ok(()) => return Ok(()),
            Err(error) => {
                if attempt >= RENAME_RETRY_DELAYS_MS.len() || !is_retryable_rename_error(&error) {
                    return Err(error);
                }
            }
        }
        ops.sleep_ms(RENAME_RETRY_DELAYS_MS[attempt]);
        attempt += 1;
    }
}

/// Replaces the file at `target` with `bytes`, or creates it. `Err` means the
/// target was not replaced and the temp file was removed where possible. `Ok`
/// means the target holds `bytes` and the bytes were flushed before the rename.
/// The `bool` is whether every directory flush after the rename succeeded;
/// `false` means the bytes are written but the directory entry may not survive
/// power loss.
pub fn write_durable_with<O: FileOps>(ops: &O, target: &Path, bytes: &[u8]) -> Result<bool, String> {
    let directory = target
        .parent()
        .ok_or_else(|| "the target has no parent directory".to_string())?;
    // Directories this call creates, outermost first.
    let mut created: Vec<&Path> = Vec::new();
    for ancestor in directory.ancestors() {
        if ancestor.as_os_str().is_empty() || ancestor.exists() {
            break;
        }
        created.push(ancestor);
    }
    created.reverse();
    fs::create_dir_all(directory).map_err(|e| format!("failed to create {}: {}", directory.display(), e))?;
    let temp = directory.join(ops.temp_name());
    if let Err(error) = ops.create_synced(&temp, bytes) {
        // An existing temp is not this call's file and is left alone.
        if error.kind() != io::ErrorKind::AlreadyExists {
            let _ = ops.remove(&temp);
        }
        return Err(format!("failed to write {}: {}", temp.display(), error));
    }
    if let Err(error) = rename_with_retry(ops, &temp, target) {
        let _ = ops.remove(&temp);
        return Err(format!("failed to rename {} to {}: {}", temp.display(), target.display(), error));
    }
    let mut flushed = true;
    if let Err(error) = ops.sync_dir(directory) {
        eprintln!("directory flush after rename failed for {}: {}", directory.display(), error);
        flushed = false;
    }
    // A directory created by this call has its own entry in its parent. Those
    // flushes are best-effort like the one above: a failure does not reject the
    // write, it is reported by clearing the returned flush status.
    for dir in created {
        if let Some(parent) = dir.parent() {
            if let Err(error) = ops.sync_dir(parent) {
                eprintln!("directory flush for a new directory failed for {}: {}", parent.display(), error);
                flushed = false;
            }
        }
    }
    Ok(flushed)
}

/// The bytes of a request body. A raw body is the bytes. A JSON body must be an
/// array of integers 0 to 255, which is how the postMessage fallback sends a
/// `Uint8Array`. Anything else is rejected before any disk access.
pub fn decode_body(body: &tauri::ipc::InvokeBody) -> Result<Vec<u8>, String> {
    match body {
        tauri::ipc::InvokeBody::Raw(bytes) => Ok(bytes.clone()),
        tauri::ipc::InvokeBody::Json(serde_json::Value::Array(items)) => items
            .iter()
            .map(|item| {
                item.as_u64()
                    .and_then(|n| u8::try_from(n).ok())
                    .ok_or_else(|| "the body must be an array of byte values".to_string())
            })
            .collect(),
        _ => Err("the body must be raw bytes or an array of byte values".to_string()),
    }
}

#[allow(dead_code)]
pub fn write_durable(target: &Path, bytes: &[u8]) -> Result<bool, String> {
    write_durable_with(&RealOps, target, bytes)
}

/// The command's whole job apart from reading the request: resolve the key
/// under `base` and write durably. The `bool` is the flush status of
/// `write_durable_with`.
#[cfg_attr(feature = "measure", allow(dead_code))]
pub fn write_key_durable(base: &Path, key: &str, bytes: &[u8]) -> Result<bool, String> {
    write_key_durable_with(&RealOps, base, key, bytes)
}

/// `write_key_durable` on the given operations, so a measurement build times the
/// same key checks and the same write.
pub fn write_key_durable_with<O: FileOps>(ops: &O, base: &Path, key: &str, bytes: &[u8]) -> Result<bool, String> {
    if let Some(reason) = crate::store2_gate::ungated_write_refusal(key) {
        return Err(reason.to_string());
    }
    let target = resolve_key(base, key)?;
    write_durable_with(ops, &target, bytes)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::{Cell, RefCell};

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("risu-durable-test-{}-{}", name, uuid::Uuid::new_v4().simple()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    /// The real file system with an optional fault and a record of the order of steps.
    struct Faulty {
        fail_create: bool,
        fail_rename: Cell<u32>,
        rename_error_code: i32,
        fail_sync_dir: bool,
        /// The 1-based occurrence of `sync_dir` that fails; 0 means none.
        fail_sync_dir_nth: Cell<u32>,
        steps: RefCell<Vec<&'static str>>,
        sleeps: RefCell<Vec<u64>>,
    }

    impl Faulty {
        fn new() -> Self {
            Faulty {
                fail_create: false,
                fail_rename: Cell::new(0),
                rename_error_code: 1,
                fail_sync_dir: false,
                fail_sync_dir_nth: Cell::new(0),
                steps: RefCell::new(Vec::new()),
                sleeps: RefCell::new(Vec::new()),
            }
        }
    }

    impl FileOps for Faulty {
        fn create_synced(&self, temp: &Path, bytes: &[u8]) -> io::Result<()> {
            self.steps.borrow_mut().push("create_synced");
            if self.fail_create {
                // A cut file is left behind, as a full disk leaves one.
                fs::write(temp, &bytes[..bytes.len() / 2])?;
                return Err(io::Error::new(io::ErrorKind::Other, "disk full"));
            }
            RealOps.create_synced(temp, bytes)
        }
        fn create_empty(&self, temp: &Path) -> io::Result<()> {
            self.steps.borrow_mut().push("create_empty");
            RealOps.create_empty(temp)
        }
        fn append(&self, temp: &Path, offset: u64, bytes: &[u8]) -> io::Result<()> {
            self.steps.borrow_mut().push("append");
            RealOps.append(temp, offset, bytes)
        }
        fn sync_file(&self, path: &Path) -> io::Result<()> {
            self.steps.borrow_mut().push("sync_file");
            RealOps.sync_file(path)
        }
        fn rename(&self, from: &Path, to: &Path) -> io::Result<()> {
            self.steps.borrow_mut().push("rename");
            if self.fail_rename.get() > 0 {
                self.fail_rename.set(self.fail_rename.get() - 1);
                return Err(io::Error::from_raw_os_error(self.rename_error_code));
            }
            RealOps.rename(from, to)
        }
        fn sync_dir(&self, dir: &Path) -> io::Result<()> {
            self.steps.borrow_mut().push("sync_dir");
            let occurrence = self.steps.borrow().iter().filter(|s| **s == "sync_dir").count() as u32;
            if self.fail_sync_dir || occurrence == self.fail_sync_dir_nth.get() {
                return Err(io::Error::new(io::ErrorKind::Other, "flush failed"));
            }
            RealOps.sync_dir(dir)
        }
        fn remove(&self, path: &Path) -> io::Result<()> {
            self.steps.borrow_mut().push("remove");
            RealOps.remove(path)
        }
        fn sleep_ms(&self, ms: u64) {
            self.sleeps.borrow_mut().push(ms);
        }
        fn temp_name(&self) -> String {
            RealOps.temp_name()
        }
        fn rename_open(&self, file: &fs::File, from: &Path, to: &Path) -> io::Result<()> {
            if self.fail_rename.get() > 0 {
                self.fail_rename.set(self.fail_rename.get() - 1);
                return Err(io::Error::from_raw_os_error(self.rename_error_code));
            }
            RealOps.rename_open(file, from, to)
        }
    }

    fn names_in(dir: &Path) -> Vec<String> {
        let mut names: Vec<String> = fs::read_dir(dir)
            .unwrap()
            .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        names.sort();
        names
    }

    #[test]
    fn writes_syncs_renames_then_flushes_the_directory_in_that_order() {
        let dir = scratch("order");
        let target = dir.join("a.bin");
        let ops = Faulty::new();

        let flushed = write_durable_with(&ops, &target, b"new bytes").unwrap();

        assert!(flushed);
        assert_eq!(fs::read(&target).unwrap(), b"new bytes");
        assert_eq!(*ops.steps.borrow(), vec!["create_synced", "rename", "sync_dir"]);
        assert_eq!(names_in(&dir), vec!["a.bin"]);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn replaces_an_existing_file_and_creates_missing_directories() {
        let dir = scratch("replace");
        let target = dir.join("blocks").join("gen").join("c").join("x");
        write_durable(&target, b"one").unwrap();
        write_durable(&target, b"two-longer").unwrap();
        assert_eq!(fs::read(&target).unwrap(), b"two-longer");
        assert_eq!(names_in(target.parent().unwrap()), vec!["x"]);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_failure_before_the_rename_rejects_keeps_the_old_bytes_and_removes_the_temp() {
        let dir = scratch("before-rename");
        let target = dir.join("a.bin");
        fs::write(&target, b"old bytes").unwrap();
        let mut ops = Faulty::new();
        ops.fail_create = true;

        let result = write_durable_with(&ops, &target, b"new bytes that fail");

        assert!(result.is_err());
        assert_eq!(fs::read(&target).unwrap(), b"old bytes");
        assert_eq!(names_in(&dir), vec!["a.bin"]);
        assert!(!ops.steps.borrow().contains(&"rename"));
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_rename_failure_rejects_keeps_the_old_bytes_and_removes_the_temp() {
        let dir = scratch("rename-fails");
        let target = dir.join("a.bin");
        fs::write(&target, b"old bytes").unwrap();
        let ops = Faulty::new();
        ops.fail_rename.set(1);

        let result = write_durable_with(&ops, &target, b"new bytes");

        assert!(result.is_err());
        assert_eq!(fs::read(&target).unwrap(), b"old bytes");
        assert_eq!(names_in(&dir), vec!["a.bin"]);
        assert!(!ops.steps.borrow().contains(&"sync_dir"));
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_directory_flush_failure_after_the_rename_still_resolves() {
        let dir = scratch("dir-flush");
        let target = dir.join("a.bin");
        fs::write(&target, b"old bytes").unwrap();
        let mut ops = Faulty::new();
        ops.fail_sync_dir = true;

        let flushed = write_durable_with(&ops, &target, b"new bytes").unwrap();

        assert!(!flushed);
        assert_eq!(fs::read(&target).unwrap(), b"new bytes");
        assert_eq!(*ops.steps.borrow(), vec!["create_synced", "rename", "sync_dir"]);
        assert_eq!(names_in(&dir), vec!["a.bin"]);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_failed_flush_of_a_new_directorys_parent_reports_unflushed() {
        let base = scratch("new-dir-flush-fails");
        let target = base.join("blocks").join("x");
        let ops = Faulty::new();
        ops.fail_sync_dir_nth.set(2);

        let flushed = write_durable_with(&ops, &target, b"bytes").unwrap();

        assert!(!flushed);
        assert_eq!(fs::read(&target).unwrap(), b"bytes");
        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn the_real_directory_flush_does_not_fail_on_this_platform() {
        let dir = scratch("real-flush");
        RealOps.sync_dir(&dir).unwrap();
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn the_temp_name_matches_the_pattern_the_boot_sweep_uses() {
        for _ in 0..50 {
            assert!(is_temp_name(&RealOps.temp_name()));
        }
        assert!(!is_temp_name("risu-write-ABCDEF0123456789.tmp"));
        assert!(!is_temp_name("risu-write-0123456789abcde.tmp"));
        assert!(!is_temp_name("x-risu-write-0123456789abcdef.tmp"));
        assert!(!is_temp_name("risu-write-0123456789abcdef.tmp.bak"));
    }

    #[cfg(windows)]
    #[test]
    fn a_blocked_rename_is_retried_with_the_waits_and_then_succeeds() {
        let dir = scratch("retry");
        let target = dir.join("a.bin");
        let mut ops = Faulty::new();
        ops.rename_error_code = 32;
        ops.fail_rename.set(3);

        write_durable_with(&ops, &target, b"new bytes").unwrap();

        assert_eq!(*ops.sleeps.borrow(), vec![50, 100, 200]);
        assert_eq!(fs::read(&target).unwrap(), b"new bytes");
        fs::remove_dir_all(&dir).unwrap();
    }

    #[cfg(windows)]
    #[test]
    fn a_rename_blocked_past_every_retry_rejects_and_removes_the_temp() {
        let dir = scratch("retry-exhausted");
        let target = dir.join("a.bin");
        fs::write(&target, b"old bytes").unwrap();
        let mut ops = Faulty::new();
        ops.rename_error_code = 5;
        ops.fail_rename.set(100);

        assert!(write_durable_with(&ops, &target, b"new bytes").is_err());

        assert_eq!(*ops.sleeps.borrow(), vec![50, 100, 200, 400]);
        assert_eq!(fs::read(&target).unwrap(), b"old bytes");
        assert_eq!(names_in(&dir), vec!["a.bin"]);
        fs::remove_dir_all(&dir).unwrap();
    }

    /// A temp opened as the roots writer opens it: with DELETE access and no
    /// sharing on Windows, so a handle rename is permitted.
    fn open_renamable(temp: &Path, bytes: &[u8]) -> fs::File {
        let mut options = OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(windows)]
        {
            use std::os::windows::fs::OpenOptionsExt;
            // GENERIC_WRITE | DELETE
            options.access_mode(0x4000_0000 | 0x0001_0000).share_mode(0);
        }
        let mut file = options.open(temp).unwrap();
        file.write_all(bytes).unwrap();
        file.sync_all().unwrap();
        file
    }

    #[cfg(windows)]
    #[test]
    fn a_blocked_handle_rename_is_retried_with_the_waits_and_then_succeeds() {
        let dir = scratch("retry-open");
        let temp = dir.join("t.tmp");
        let target = dir.join("a.bin");
        let file = open_renamable(&temp, b"new bytes");
        let mut ops = Faulty::new();
        ops.rename_error_code = 32;
        ops.fail_rename.set(3);

        rename_open_with_retry(&ops, &file, &temp, &target).unwrap();

        assert_eq!(*ops.sleeps.borrow(), vec![50, 100, 200]);
        drop(file);
        assert_eq!(fs::read(&target).unwrap(), b"new bytes");
        assert_eq!(names_in(&dir), vec!["a.bin"]);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[cfg(windows)]
    #[test]
    fn a_handle_rename_blocked_past_every_retry_fails_and_leaves_the_temp() {
        let dir = scratch("retry-open-exhausted");
        let temp = dir.join("t.tmp");
        let target = dir.join("a.bin");
        let file = open_renamable(&temp, b"new bytes");
        let mut ops = Faulty::new();
        ops.rename_error_code = 5;
        ops.fail_rename.set(100);

        assert!(rename_open_with_retry(&ops, &file, &temp, &target).is_err());

        assert_eq!(*ops.sleeps.borrow(), vec![50, 100, 200, 400]);
        drop(file);
        assert_eq!(names_in(&dir), vec!["t.tmp"]);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_handle_rename_error_that_is_not_a_sharing_error_is_not_retried() {
        let dir = scratch("retry-open-other");
        let temp = dir.join("t.tmp");
        let target = dir.join("a.bin");
        let file = open_renamable(&temp, b"new bytes");
        let mut ops = Faulty::new();
        // ERROR_FILE_EXISTS on Windows; on other platforms 32 is not retryable.
        ops.rename_error_code = if cfg!(windows) { 183 } else { 32 };
        ops.fail_rename.set(100);

        assert!(rename_open_with_retry(&ops, &file, &temp, &target).is_err());

        assert!(ops.sleeps.borrow().is_empty());
        drop(file);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[cfg(windows)]
    #[test]
    fn a_handle_rename_creates_an_absent_target_replaces_an_existing_one_and_refuses_a_directory() {
        let dir = scratch("rename-open");
        let target = dir.join("a.bin");

        let first = dir.join("first.tmp");
        let file = open_renamable(&first, b"first");
        RealOps.rename_open(&file, &first, &target).unwrap();
        drop(file);
        assert_eq!(fs::read(&target).unwrap(), b"first");
        assert_eq!(names_in(&dir), vec!["a.bin"]);

        let second = dir.join("second.tmp");
        let file = open_renamable(&second, b"second");
        RealOps.rename_open(&file, &second, &target).unwrap();
        drop(file);
        assert_eq!(fs::read(&target).unwrap(), b"second");
        assert_eq!(names_in(&dir), vec!["a.bin"]);

        let folder = dir.join("folder");
        fs::create_dir(&folder).unwrap();
        let third = dir.join("third.tmp");
        let file = open_renamable(&third, b"third");
        let error = RealOps.rename_open(&file, &third, &folder).unwrap_err();
        assert_eq!(error.raw_os_error(), Some(5));
        assert!(third.exists(), "the temp stays until the writer removes it");
        drop(file);
        RealOps.remove(&third).unwrap();
        assert!(folder.is_dir());
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_refused_key_touches_nothing_on_disk() {
        let outer = scratch("refused");
        let base = outer.join("base");
        fs::create_dir_all(&base).unwrap();
        let refused = [
            "", "/abs", "a/", "/a", "a//b", "a/./b", "a/../b", "../x", "..", ".hidden", "a/.hidden",
            "C:x", "c:/x", "a\\b", "a\u{0}b", "a\nb", "x/a:b", "a<b", "a|b", "a?b", "a*b", "a\"b", "a>b",
            "a/b.", "a/b ", "blocks/risu-write-0123456789abcdef.tmp",
        ];
        for key in refused {
            assert!(key_violation(key).is_some(), "should refuse {:?}", key);
            assert!(write_key_durable(&base, key, b"x").is_err(), "should refuse {:?}", key);
        }
        let too_long = format!("a/{}", "x".repeat(256));
        assert!(write_key_durable(&base, &too_long, b"x").is_err());
        assert!(names_in(&base).is_empty());
        assert_eq!(names_in(&outer), vec!["base"]);
        fs::remove_dir_all(&outer).unwrap();
    }

    #[test]
    fn accepted_keys_resolve_under_the_base_directory() {
        let base = PathBuf::from("base");
        for key in [
            "blocks/head",
            "blocks/20261005-abc/c/6162",
            "database/dbbackup-17909517188.bin",
            "coldstorage/unit-1",
            "blocks/g/\u{d55c}\u{ae00}",
        ] {
            assert!(key_violation(key).is_none(), "should accept {:?}", key);
            assert!(resolve_key(&base, key).unwrap().starts_with(&base));
        }
    }

    #[test]
    fn write_key_durable_writes_under_the_base_directory() {
        let base = scratch("key");
        write_key_durable(&base, "blocks/gen/root", b"root bytes").unwrap();
        assert_eq!(fs::read(base.join("blocks").join("gen").join("root")).unwrap(), b"root bytes");
        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn a_raw_body_decodes_to_its_bytes() {
        let body = tauri::ipc::InvokeBody::Raw(vec![0, 1, 255]);
        assert_eq!(decode_body(&body).unwrap(), vec![0, 1, 255]);
    }

    #[test]
    fn a_json_array_of_byte_values_decodes_to_those_bytes() {
        let body = tauri::ipc::InvokeBody::Json(serde_json::json!([0, 7, 128, 255]));
        assert_eq!(decode_body(&body).unwrap(), vec![0, 7, 128, 255]);
        let empty = tauri::ipc::InvokeBody::Json(serde_json::json!([]));
        assert_eq!(decode_body(&empty).unwrap(), Vec::<u8>::new());
    }

    #[test]
    fn a_malformed_body_is_rejected_and_a_write_after_it_touches_nothing() {
        let base = scratch("bad-body");
        let rejected = [
            serde_json::json!({ "a": 1 }),
            serde_json::json!("text"),
            serde_json::json!(5),
            serde_json::Value::Null,
            serde_json::json!([1, 256]),
            serde_json::json!([1, -1]),
            serde_json::json!([1, 2.5]),
            serde_json::json!([1, "2"]),
            serde_json::json!([1, null]),
            serde_json::json!([[1]]),
            serde_json::json!([true]),
        ];
        for value in rejected {
            let body = tauri::ipc::InvokeBody::Json(value.clone());
            let decoded = decode_body(&body);
            assert!(decoded.is_err(), "should reject {}", value);
            // The command writes only what decoded, so an Err stops before the disk.
            if let Ok(bytes) = decoded {
                write_key_durable(&base, "blocks/gen/x", &bytes).unwrap();
            }
        }
        assert!(names_in(&base).is_empty());
        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn new_directories_are_flushed_into_their_parents() {
        let base = scratch("new-dirs");
        let target = base.join("blocks").join("gen").join("x");
        let ops = Faulty::new();

        write_durable_with(&ops, &target, b"bytes").unwrap();

        // The target directory, then the parent of `blocks` (the base) and `blocks` itself.
        let flushes = ops.steps.borrow().iter().filter(|s| **s == "sync_dir").count();
        assert_eq!(flushes, 1 + 2);
        assert_eq!(fs::read(&target).unwrap(), b"bytes");
        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn the_key_header_decodes_what_encode_uri_component_produces() {
        assert_eq!(decode_key_header("blocks%2Fgen%2Fc%2F6162").unwrap(), "blocks/gen/c/6162");
        assert_eq!(decode_key_header("a%20b%2Bc").unwrap(), "a b+c");
        assert_eq!(decode_key_header("%ED%95%9C").unwrap(), "\u{d55c}");
        assert!(decode_key_header("%").is_err());
        assert!(decode_key_header("%zz").is_err());
        assert!(decode_key_header("%FF").is_err());
    }

    #[test]
    fn an_encoded_traversal_is_refused_after_decoding() {
        let base = scratch("encoded");
        let key = decode_key_header("..%2F..%2Fx").unwrap();
        assert!(write_key_durable(&base, &key, b"x").is_err());
        let key = decode_key_header("%2Fetc%2Fx").unwrap();
        assert!(write_key_durable(&base, &key, b"x").is_err());
        assert!(names_in(&base).is_empty());
        fs::remove_dir_all(&base).unwrap();
    }

    /// Only the required steps; every defaulted method stays at its default.
    struct Minimal {
        synced: Cell<u32>,
        flushed: RefCell<Vec<PathBuf>>,
    }

    impl FileOps for Minimal {
        fn create_synced(&self, _temp: &Path, _bytes: &[u8]) -> io::Result<()> {
            self.synced.set(self.synced.get() + 1);
            Ok(())
        }
        fn create_empty(&self, _temp: &Path) -> io::Result<()> {
            Ok(())
        }
        fn append(&self, _temp: &Path, _offset: u64, _bytes: &[u8]) -> io::Result<()> {
            Ok(())
        }
        fn sync_file(&self, path: &Path) -> io::Result<()> {
            self.flushed.borrow_mut().push(path.to_path_buf());
            Ok(())
        }
        fn rename(&self, _from: &Path, _to: &Path) -> io::Result<()> {
            Ok(())
        }
        fn sync_dir(&self, _dir: &Path) -> io::Result<()> {
            Ok(())
        }
        fn remove(&self, _path: &Path) -> io::Result<()> {
            Ok(())
        }
        fn sleep_ms(&self, _ms: u64) {}
        fn temp_name(&self) -> String {
            "risu-write-0000000000000000.tmp".to_string()
        }
    }

    #[test]
    fn the_real_sync_files_answers_each_path_and_a_missing_one_fails_alone() {
        let base = scratch("syncfiles");
        let paths = [base.join("a"), base.join("missing"), base.join("b")];
        fs::write(&paths[0], b"x").unwrap();
        fs::write(&paths[2], b"x").unwrap();
        let results = RealOps.sync_files(&paths);
        assert_eq!(results.len(), 3);
        assert!(results[0].is_ok(), "{:?}", results[0]);
        assert_eq!(results[1].as_ref().unwrap_err().kind(), io::ErrorKind::NotFound);
        assert!(results[2].is_ok(), "{:?}", results[2]);
        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn the_batch_defaults_keep_the_per_file_flush() {
        let ops = Minimal { synced: Cell::new(0), flushed: RefCell::new(Vec::new()) };
        let paths = [PathBuf::from("one"), PathBuf::from("two")];
        assert!(ops.sync_files(&paths).iter().all(|result| result.is_ok()));
        assert_eq!(*ops.flushed.borrow(), paths, "the default sync_files flushes each path once, in order");
        ops.create_unflushed(Path::new("temp"), b"x").unwrap();
        assert_eq!(ops.synced.get(), 1, "the default create_unflushed flushes through create_synced");
        assert!(ops.open_fs_commit(Path::new("dir")).is_none(), "no batched commit by default");
        let error = ops.sync_fs(&FsCommitFd::detached()).unwrap_err();
        assert_eq!(error.kind(), io::ErrorKind::Unsupported);
    }

    #[test]
    fn a_commit_descriptor_opens_a_path_and_a_detached_one_holds_none() {
        let base = scratch("fsfd");
        // A directory opens on Unix only; a file opens everywhere.
        let file = base.join("probe");
        fs::write(&file, b"x").unwrap();
        assert!(FsCommitFd::open(&file).unwrap().file().is_some());
        #[cfg(unix)]
        assert!(FsCommitFd::open(&base).unwrap().file().is_some());
        assert!(FsCommitFd::detached().file().is_none());
        assert!(FsCommitFd::open(&base.join("missing")).is_err());
        fs::remove_dir_all(&base).unwrap();
    }
}
