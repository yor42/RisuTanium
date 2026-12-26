//! The desktop `SyncSink`: a folder on the local file system. All OS access goes
//! through the path-based `SinkOs` seam so the rules run against a recording fake;
//! `RealSinkOs` is the production side, over the `folder_fs` primitives wherever
//! they exist (no-replace rename, unlink, listing) so the OS marks are the same.
//!
//! Containment: the sink owns a canonical root and builds every location from the
//! root plus validated name components; an own directory that is a link or not a
//! directory is refused (`blocked-dir`).

// The first non-test caller is a later stage.
#![cfg_attr(not(test), allow(dead_code))]

use std::ffi::{OsStr, OsString};
use std::fmt;
use std::fs::{self, File, OpenOptions};
use std::io::{self, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU8, Ordering};

use super::sink::{
    classify, Capability, Deleted, EntryKind, Listing, ObjName, OwnDir, Published, RawEntry, Shard2, SinkCode,
    SinkError, StrayRef, SyncSink, Tag8, Id26, SetAside, READ_RANGE_CAP, SET_ASIDE_DIR, is_component,
};
use crate::durable_write::{FileOps, RealOps};
use crate::folder_fs::{mark_of, FolderFs, FolderWriteFs, Kind, OsMark, RealFs};

/// The pauses before each retry of a call another handle blocks: at most four retries,
/// five attempts, 750 ms in all.
pub(crate) const SINK_RETRY_DELAYS_MS: [u64; 4] = [50, 100, 200, 400];

/// What a name is and how long, without following a link.
#[derive(Clone, Copy, Debug)]
pub(crate) struct OsMeta {
    pub(crate) kind: EntryKind,
    pub(crate) len: u64,
}

/// The OS calls the sink makes, one per method. Errors keep the `folder_fs` marks
/// where the call has one: `rename_noreplace` and `remove_file` answer
/// `OsMark::InUse` for a file another handle holds, and `rename_noreplace` answers
/// `Exists` and `NoReplaceUnsupported`.
pub(crate) trait SinkOs {
    type File;

    fn lstat(&self, path: &Path) -> io::Result<OsMeta>;
    fn list(&self, dir: &Path) -> io::Result<Vec<(OsString, OsMeta)>>;
    fn mkdir(&self, path: &Path) -> io::Result<()>;
    /// Creates a file that must not exist, writable, never append.
    fn create_new(&self, path: &Path) -> io::Result<Self::File>;
    /// Writes at the cursor.
    fn write_all(&self, file: &mut Self::File, bytes: &[u8]) -> io::Result<()>;
    /// Sets the length and then puts the cursor at it.
    fn set_len_and_seek(&self, file: &mut Self::File, len: u64) -> io::Result<()>;
    fn sync_file(&self, file: &mut Self::File) -> io::Result<()>;
    fn open_read(&self, path: &Path) -> io::Result<Self::File>;
    /// Fills `buf` from `off`; a file that ends first is `UnexpectedEof`.
    fn read_exact_at(&self, file: &Self::File, off: u64, buf: &mut [u8]) -> io::Result<()>;
    fn rename_noreplace(&self, from: &Path, to: &Path) -> io::Result<()>;
    fn hard_link(&self, from: &Path, to: &Path) -> io::Result<()>;
    fn rename_plain(&self, from: &Path, to: &Path) -> io::Result<()>;
    fn remove_file(&self, dir: &Path, name: &OsStr) -> io::Result<()>;
    fn sync_dir(&self, dir: &Path) -> io::Result<()>;
    fn free_bytes(&self, path: &Path) -> Option<u64>;
    fn sleep_ms(&self, ms: u64);
}

fn entry_kind(kind: Kind) -> EntryKind {
    match kind {
        Kind::File => EntryKind::File,
        Kind::Dir => EntryKind::Dir,
        Kind::Link => EntryKind::Link,
        Kind::Other => EntryKind::Other,
    }
}

fn parent_and_name(path: &Path) -> io::Result<(&Path, &OsStr)> {
    match (path.parent(), path.file_name()) {
        (Some(parent), Some(name)) => Ok((parent, name)),
        _ => Err(io::Error::from(io::ErrorKind::InvalidInput)),
    }
}

#[cfg(unix)]
fn read_exact_at_file(file: &File, off: u64, buf: &mut [u8]) -> io::Result<()> {
    use std::os::unix::fs::FileExt;
    file.read_exact_at(buf, off)
}

/// `seek_read` moves the cursor and may return short, so the loop advances by what
/// it got; a zero read is the end of the file.
#[cfg(windows)]
fn read_exact_at_file(file: &File, mut off: u64, mut buf: &mut [u8]) -> io::Result<()> {
    use std::os::windows::fs::FileExt;
    while !buf.is_empty() {
        let n = file.seek_read(buf, off)?;
        if n == 0 {
            return Err(io::Error::from(io::ErrorKind::UnexpectedEof));
        }
        off += n as u64;
        let rest = std::mem::take(&mut buf);
        buf = &mut rest[n..];
    }
    Ok(())
}

#[cfg(windows)]
#[link(name = "kernel32")]
extern "system" {
    fn GetDiskFreeSpaceExW(dir: *const u16, available: *mut u64, total: *mut u64, free: *mut u64) -> i32;
}

#[cfg(unix)]
pub(crate) fn free_bytes_of(path: &Path) -> Option<u64> {
    crate::free_space::available_bytes(path).ok()
}

#[cfg(windows)]
pub(crate) fn free_bytes_of(path: &Path) -> Option<u64> {
    use std::os::windows::ffi::OsStrExt;
    let wide: Vec<u16> = path.as_os_str().encode_wide().chain(Some(0)).collect();
    let mut available: u64 = 0;
    // SAFETY: `wide` is NUL terminated and outlives the call; `available` is a valid out
    // pointer and the two other out pointers are null, which the call documents as "not requested".
    let done = unsafe { GetDiskFreeSpaceExW(wide.as_ptr(), &mut available, std::ptr::null_mut(), std::ptr::null_mut()) };
    (done != 0).then_some(available)
}

fn os_meta(meta: &crate::folder_fs::Meta) -> OsMeta {
    OsMeta { kind: entry_kind(meta.kind), len: meta.len }
}

pub(crate) struct RealSinkOs;

impl SinkOs for RealSinkOs {
    type File = File;

    fn lstat(&self, path: &Path) -> io::Result<OsMeta> {
        RealFs.lstat(path).map(|meta| os_meta(&meta))
    }

    fn list(&self, dir: &Path) -> io::Result<Vec<(OsString, OsMeta)>> {
        let open = RealFs.open_root(dir)?;
        Ok(RealFs.list(&open)?.into_iter().map(|(name, meta)| (name, os_meta(&meta))).collect())
    }

    fn mkdir(&self, path: &Path) -> io::Result<()> {
        fs::create_dir(path)
    }

    fn create_new(&self, path: &Path) -> io::Result<File> {
        OpenOptions::new().write(true).create_new(true).open(path)
    }

    fn write_all(&self, file: &mut File, bytes: &[u8]) -> io::Result<()> {
        file.write_all(bytes)
    }

    fn set_len_and_seek(&self, file: &mut File, len: u64) -> io::Result<()> {
        file.set_len(len)?;
        file.seek(SeekFrom::Start(len)).map(|_| ())
    }

    fn sync_file(&self, file: &mut File) -> io::Result<()> {
        file.sync_all()
    }

    fn open_read(&self, path: &Path) -> io::Result<File> {
        OpenOptions::new().read(true).open(path)
    }

    fn read_exact_at(&self, file: &File, off: u64, buf: &mut [u8]) -> io::Result<()> {
        read_exact_at_file(file, off, buf)
    }

    /// Marks: `Exists`, `NoReplaceUnsupported` and (Windows sharing or access
    /// refusals) `InUse`; any other error stays raw.
    fn rename_noreplace(&self, from: &Path, to: &Path) -> io::Result<()> {
        let ((from_dir, from_name), (to_dir, to_name)) = (parent_and_name(from)?, parent_and_name(to)?);
        let (from_open, to_open) = (RealFs.open_root(from_dir)?, RealFs.open_root(to_dir)?);
        RealFs.rename_noreplace(&from_open, from_name, &to_open, to_name)
    }

    fn hard_link(&self, from: &Path, to: &Path) -> io::Result<()> {
        fs::hard_link(from, to)
    }

    fn rename_plain(&self, from: &Path, to: &Path) -> io::Result<()> {
        fs::rename(from, to)
    }

    /// Windows sharing or access refusals are `InUse`; a missing name stays `NotFound`.
    fn remove_file(&self, dir: &Path, name: &OsStr) -> io::Result<()> {
        let open = RealFs.open_root(dir)?;
        RealFs.unlink_at(&open, name)
    }

    fn sync_dir(&self, dir: &Path) -> io::Result<()> {
        RealOps.sync_dir(dir)
    }

    fn free_bytes(&self, path: &Path) -> Option<u64> {
        free_bytes_of(path)
    }

    fn sleep_ms(&self, ms: u64) {
        RealOps.sleep_ms(ms)
    }
}

/// An open temp file and what has been written to it.
pub(crate) struct DesktopTemp<F> {
    file: F,
    path: PathBuf,
    /// Bytes the file is known to hold; a failed write does not move it.
    tracked: u64,
    poisoned: bool,
    flushed: bool,
}

/// A temp file whose bytes are on disk.
pub(crate) struct DesktopSynced<F> {
    file: F,
    path: PathBuf,
    flushed: bool,
}

pub(crate) struct DesktopSink<O: SinkOs = RealSinkOs> {
    root: PathBuf,
    tag: Tag8,
    os: O,
    /// The strongest publish that still works: 3 no-replace rename, 2 link, 1 plain.
    /// It only moves down.
    cap: AtomicU8,
    /// Test seam: the target path of `create_exclusive` is refused.
    #[cfg(test)]
    refuse_target: std::sync::atomic::AtomicBool,
}

/// Without the root: a formatted sink must not carry a path.
impl<O: SinkOs> fmt::Debug for DesktopSink<O> {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("DesktopSink")
    }
}

impl DesktopSink<RealSinkOs> {
    pub(crate) fn open(root: &Path, tag: Tag8) -> Result<Self, SinkError> {
        DesktopSink::with_os(root, tag, RealSinkOs)
    }
}

impl<O: SinkOs> DesktopSink<O> {
    /// The root must be canonical already and a directory.
    pub(crate) fn with_os(root: &Path, tag: Tag8, os: O) -> Result<Self, SinkError> {
        let canon = fs::canonicalize(root).map_err(|_| SinkError(SinkCode::RootMissing))?;
        if canon.as_os_str() != root.as_os_str() {
            return Err(SinkError(SinkCode::RootMissing));
        }
        match os.lstat(root) {
            Ok(meta) if meta.kind == EntryKind::Dir => {}
            _ => return Err(SinkError(SinkCode::RootMissing)),
        }
        Ok(DesktopSink {
            root: root.to_path_buf(),
            tag,
            os,
            cap: AtomicU8::new(Capability::NoReplace as u8),
            #[cfg(test)]
            refuse_target: std::sync::atomic::AtomicBool::new(false),
        })
    }

    /// Makes every later `create_exclusive` meet a refused target path.
    #[cfg(test)]
    pub(crate) fn refuse_targets(&self) {
        self.refuse_target.store(true, Ordering::Relaxed);
    }

    /// The target of `create_exclusive`, resolved before any temp exists.
    fn exclusive_target(&self, to: &ObjName) -> Result<PathBuf, SinkError> {
        #[cfg(test)]
        if self.refuse_target.load(Ordering::Relaxed) {
            return Err(SinkError(SinkCode::Io));
        }
        self.path_of(&to.components())
    }

    fn capability_now(&self) -> Capability {
        match self.cap.load(Ordering::Relaxed) {
            3 => Capability::NoReplace,
            2 => Capability::Link,
            _ => Capability::Plain,
        }
    }

    fn lower_to(&self, cap: Capability) {
        self.cap.fetch_min(cap as u8, Ordering::Relaxed);
    }

    /// The root plus validated components, nothing else.
    fn path_of(&self, components: &[String]) -> Result<PathBuf, SinkError> {
        let mut path = self.root.clone();
        for component in components {
            if !is_component(component) {
                return Err(SinkError(SinkCode::Io));
            }
            path.push(component);
        }
        Ok(path)
    }

    fn dir_path(&self, dir: &OwnDir) -> Result<PathBuf, SinkError> {
        self.path_of(&dir.components())
    }

    /// Creates each missing component of `dir`. A link or a non-directory is
    /// `blocked-dir`. The result says whether every directory flush succeeded; a flush
    /// error never fails the call.
    fn ensure_dir(&self, dir: &OwnDir) -> Result<bool, SinkError> {
        let mut flushed = true;
        let mut path = self.root.clone();
        for component in dir.components() {
            if !is_component(&component) {
                return Err(SinkError(SinkCode::Io));
            }
            let parent = path.clone();
            path.push(&component);
            flushed &= self.ensure_step(&parent, &path)?;
        }
        Ok(flushed)
    }

    /// Creates `path`, a child of `parent`, unless it is a directory already.
    fn ensure_step(&self, parent: &Path, path: &Path) -> Result<bool, SinkError> {
        match self.os.lstat(path) {
            Ok(meta) if meta.kind == EntryKind::Dir => return Ok(true),
            Ok(_) => return Err(SinkError(SinkCode::BlockedDir)),
            Err(e) if e.kind() == io::ErrorKind::NotFound => {}
            Err(e) => return Err(e.into()),
        }
        match self.os.mkdir(path) {
            Ok(()) => {}
            Err(e) if e.kind() == io::ErrorKind::AlreadyExists => {
                // Made by someone else since the check: it must be a directory.
                return match self.os.lstat(path) {
                    Ok(meta) if meta.kind == EntryKind::Dir => Ok(true),
                    Ok(_) => Err(SinkError(SinkCode::BlockedDir)),
                    Err(e) => Err(e.into()),
                };
            }
            Err(e) => return Err(e.into()),
        }
        Ok(self.os.sync_dir(parent).is_ok())
    }

    /// Moves `source` to `target` by the publishes that never replace, and where neither works by
    /// a check and a rename. A taken target is `exists` and leaves both as they are.
    fn move_no_replace(&self, source: &Path, target: &Path) -> Result<(), SinkError> {
        if self.publish_strong(source, target, true)?.is_some() {
            return Ok(());
        }
        match self.os.lstat(target) {
            Ok(_) => return Err(SinkError(SinkCode::Exists)),
            Err(e) if e.kind() == io::ErrorKind::NotFound => {}
            Err(e) => return Err(e.into()),
        }
        Ok(self.os.rename_plain(source, target)?)
    }

    /// Runs `op`, and again after each pause of `SINK_RETRY_DELAYS_MS` while it fails
    /// with the `InUse` mark. Every other result, `Exists` included, returns at once;
    /// when the ladder runs out the last error is returned.
    fn with_retry<T>(&self, mut op: impl FnMut() -> io::Result<T>) -> io::Result<T> {
        let mut retries = 0;
        loop {
            match op() {
                Err(e) if mark_of(&e) == Some(OsMark::InUse) && retries < SINK_RETRY_DELAYS_MS.len() => {
                    self.os.sleep_ms(SINK_RETRY_DELAYS_MS[retries]);
                    retries += 1;
                }
                other => return other,
            }
        }
    }

    fn raw_entries(entries: Vec<(OsString, OsMeta)>) -> Vec<RawEntry> {
        entries.into_iter().map(|(name, meta)| RawEntry { name, kind: meta.kind, size: meta.len }).collect()
    }

    /// Lists `path`; a directory that vanished is an empty one.
    fn list_dir(&self, path: &Path) -> Result<Vec<RawEntry>, SinkError> {
        match self.os.list(path) {
            Ok(entries) => Ok(Self::raw_entries(entries)),
            Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(Vec::new()),
            Err(e) => Err(e.into()),
        }
    }

    fn delete_in(&self, dir: &Path, name: &OsStr, size: u64) -> Result<Deleted, SinkError> {
        match self.os.lstat(&dir.join(name)) {
            Ok(meta) if meta.kind != EntryKind::File => return Err(SinkError(SinkCode::NotFile)),
            Ok(meta) if meta.len != size => return Ok(Deleted::SizeChanged),
            Ok(_) => {}
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(Deleted::Absent),
            Err(e) => return Err(e.into()),
        }
        match self.with_retry(|| self.os.remove_file(dir, name)) {
            Ok(()) => Ok(Deleted::Deleted),
            Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(Deleted::Absent),
            Err(_) => Err(SinkError(SinkCode::Io)),
        }
    }

    /// The publishes that never replace: a no-replace rename, then a hard link. `None`
    /// means neither works on this volume (the capability is now `Plain`) and the temp is
    /// untouched; `Exists` and every other failure leave the temp in place.
    fn publish_strong(&self, temp: &Path, target: &Path, flushed: bool) -> Result<Option<Published>, SinkError> {
        if self.capability_now() >= Capability::NoReplace {
            match self.with_retry(|| self.os.rename_noreplace(temp, target)) {
                Ok(()) => return Ok(Some(Published { via: Capability::NoReplace, flushed })),
                Err(e) => match mark_of(&e) {
                    Some(OsMark::Exists) => return Err(SinkError(SinkCode::Exists)),
                    Some(OsMark::NoReplaceUnsupported) => self.lower_to(Capability::Link),
                    _ => return Err(SinkError(SinkCode::Io)),
                },
            }
        }
        if self.capability_now() >= Capability::Link {
            match self.os.hard_link(temp, target) {
                Ok(()) => {
                    self.remove_quietly(temp);
                    return Ok(Some(Published { via: Capability::Link, flushed }));
                }
                Err(e) if e.kind() == io::ErrorKind::AlreadyExists || mark_of(&e) == Some(OsMark::Exists) => {
                    return Err(SinkError(SinkCode::Exists));
                }
                Err(_) => self.lower_to(Capability::Plain),
            }
        }
        Ok(None)
    }

    /// Writes the target itself with `create_new`, the last resort of `create_exclusive`
    /// when the volume has neither a no-replace rename nor a hard link. A write failure
    /// removes the file this call created.
    fn create_new_target(&self, target: &Path, bytes: &[u8], flushed: bool) -> Result<Published, SinkError> {
        let mut file = match self.os.create_new(target) {
            Ok(file) => file,
            Err(e) if e.kind() == io::ErrorKind::AlreadyExists => return Err(SinkError(SinkCode::Exists)),
            Err(e) => return Err(e.into()),
        };
        let written = self.os.write_all(&mut file, bytes).and_then(|()| self.os.sync_file(&mut file));
        drop(file);
        if written.is_err() {
            self.remove_quietly(target);
            return Err(SinkError(SinkCode::Io));
        }
        Ok(Published { via: Capability::Plain, flushed })
    }

    /// Removes a temp that was published by another route; a failure leaves a stray
    /// in `tmp/`.
    fn remove_quietly(&self, path: &Path) {
        if let Ok((dir, name)) = parent_and_name(path) {
            let _ = self.os.remove_file(dir, name);
        }
    }
}

impl<O: SinkOs> SyncSink for DesktopSink<O> {
    type Temp = DesktopTemp<O::File>;
    type Synced = DesktopSynced<O::File>;

    fn list(&self) -> Result<Listing, SinkError> {
        let top = match self.os.list(&self.root) {
            Ok(entries) => Self::raw_entries(entries),
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Err(SinkError(SinkCode::RootMissing)),
            Err(e) => return Err(e.into()),
        };
        let mut dirs: Vec<(OwnDir, Vec<RawEntry>)> = Vec::new();
        for (name, dir) in [("keys", OwnDir::Keys), ("packs", OwnDir::Packs), ("snapshots", OwnDir::Snapshots), ("tmp", OwnDir::Tmp)] {
            if !top.iter().any(|e| e.kind == EntryKind::Dir && e.name == name) {
                continue;
            }
            let entries = self.list_dir(&self.dir_path(&dir)?)?;
            dirs.push((dir, entries));
        }
        let shards: Vec<Shard2> = dirs
            .iter()
            .filter(|(dir, _)| *dir == OwnDir::Packs)
            .flat_map(|(_, entries)| entries.iter())
            .filter(|e| e.kind == EntryKind::Dir)
            .filter_map(|e| e.name.to_str().and_then(Shard2::parse))
            .collect();
        for shard in shards {
            let dir = OwnDir::Shard(shard);
            let entries = self.list_dir(&self.dir_path(&dir)?)?;
            dirs.push((dir, entries));
        }
        Ok(classify(&top, &dirs))
    }

    fn create_temp(&self) -> Result<Self::Temp, SinkError> {
        let flushed = self.ensure_dir(&OwnDir::Tmp)?;
        for _ in 0..3 {
            let name = ObjName::Temp(self.tag.clone(), Id26::random()?);
            let path = self.path_of(&name.components())?;
            match self.os.create_new(&path) {
                Ok(file) => return Ok(DesktopTemp { file, path, tracked: 0, poisoned: false, flushed }),
                Err(e) if e.kind() == io::ErrorKind::AlreadyExists => continue,
                Err(e) => return Err(e.into()),
            }
        }
        Err(SinkError(SinkCode::Exists))
    }

    fn append(&self, temp: &mut Self::Temp, bytes: &[u8]) -> Result<u64, SinkError> {
        if temp.poisoned {
            return Err(SinkError(SinkCode::Io));
        }
        let offset = temp.tracked;
        if self.os.write_all(&mut temp.file, bytes).is_err() {
            temp.poisoned = true;
            return Err(SinkError(SinkCode::Io));
        }
        temp.tracked += bytes.len() as u64;
        Ok(offset)
    }

    fn truncate(&self, temp: &mut Self::Temp, len: u64) -> Result<(), SinkError> {
        if len > temp.tracked {
            return Err(SinkError(SinkCode::Io));
        }
        self.os.set_len_and_seek(&mut temp.file, len).map_err(|_| SinkError(SinkCode::Io))?;
        temp.tracked = len;
        temp.poisoned = false;
        Ok(())
    }

    fn sync_all(&self, mut temp: Self::Temp) -> Result<Self::Synced, SinkError> {
        if temp.poisoned {
            return Err(SinkError(SinkCode::Io));
        }
        self.os.sync_file(&mut temp.file).map_err(|_| SinkError(SinkCode::Io))?;
        Ok(DesktopSynced { file: temp.file, path: temp.path, flushed: temp.flushed })
    }

    fn publish(&self, synced: Self::Synced, to: &ObjName) -> Result<Published, SinkError> {
        let DesktopSynced { file, path: temp, flushed } = synced;
        drop(file);
        let made = self.ensure_dir(&to.dir())?;
        let flushed = flushed && made;
        let target = self.path_of(&to.components())?;
        if let Some(published) = self.publish_strong(&temp, &target, flushed)? {
            return Ok(published);
        }
        match self.os.lstat(&target) {
            Ok(_) => return Err(SinkError(SinkCode::Exists)),
            Err(e) if e.kind() == io::ErrorKind::NotFound => {}
            Err(e) => return Err(e.into()),
        }
        self.os.rename_plain(&temp, &target)?;
        Ok(Published { via: Capability::Plain, flushed })
    }

    fn create_exclusive(&self, to: &ObjName, bytes: &[u8]) -> Result<Published, SinkError> {
        let target = self.exclusive_target(to)?;
        let mut temp = self.create_temp()?;
        let temp_path = temp.path.clone();
        let staged = self.append(&mut temp, bytes).and_then(|_| self.sync_all(temp));
        let synced = match staged {
            Ok(synced) => synced,
            Err(e) => {
                self.remove_quietly(&temp_path);
                return Err(e);
            }
        };
        let flushed = synced.flushed;
        drop(synced.file);
        let made = match self.ensure_dir(&to.dir()) {
            Ok(made) => made,
            Err(e) => {
                self.remove_quietly(&temp_path);
                return Err(e);
            }
        };
        let flushed = flushed && made;
        let strong = self.publish_strong(&temp_path, &target, flushed);
        match strong {
            Ok(Some(published)) => Ok(published),
            Ok(None) => {
                self.remove_quietly(&temp_path);
                self.create_new_target(&target, bytes, flushed)
            }
            Err(e) => {
                self.remove_quietly(&temp_path);
                Err(e)
            }
        }
    }

    fn read_range(&self, name: &ObjName, off: u64, len: u64) -> Result<Vec<u8>, SinkError> {
        let path = self.path_of(&name.components())?;
        let meta = self.os.lstat(&path)?;
        if meta.kind != EntryKind::File {
            return Err(SinkError(SinkCode::NotFile));
        }
        if len > READ_RANGE_CAP {
            return Err(SinkError(SinkCode::TooLarge));
        }
        if off.checked_add(len).map_or(true, |end| end > meta.len) {
            return Err(SinkError(SinkCode::PastEof));
        }
        let mut buf = vec![0u8; len as usize];
        if len > 0 {
            let file = self.os.open_read(&path)?;
            self.os.read_exact_at(&file, off, &mut buf)?;
        }
        Ok(buf)
    }

    fn delete_if_size(&self, name: &ObjName, size: u64) -> Result<Deleted, SinkError> {
        let dir = self.dir_path(&name.dir())?;
        self.delete_in(&dir, OsStr::new(&name.file_name()), size)
    }

    fn delete_stray_if_size(&self, stray: &StrayRef, size: u64) -> Result<Deleted, SinkError> {
        let dir = self.dir_path(&stray.dir)?;
        self.delete_in(&dir, &stray.name, size)
    }

    fn set_aside(&self, name: &ObjName, size: u64) -> Result<SetAside, SinkError> {
        if !matches!(name, ObjName::Root(_) | ObjName::PackIndex(_)) {
            return Err(SinkError(SinkCode::Io));
        }
        let source = self.path_of(&name.components())?;
        match self.os.lstat(&source) {
            Ok(meta) if meta.kind != EntryKind::File => return Err(SinkError(SinkCode::NotFile)),
            Ok(meta) if meta.len != size => return Ok(SetAside::SizeChanged),
            Ok(_) => {}
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(SetAside::Absent),
            Err(e) => return Err(e.into()),
        }
        let aside = self.path_of(&[SET_ASIDE_DIR.to_owned()])?;
        self.ensure_step(&self.root, &aside)?;
        let file = name.file_name();
        for n in 1..=9 {
            let taken_as = if n == 1 { file.clone() } else { format!("{file}.{n}") };
            let target = self.path_of(&[SET_ASIDE_DIR.to_owned(), taken_as])?;
            match self.move_no_replace(&source, &target) {
                Ok(()) => {
                    // A link whose old name could not be removed leaves the file in both places.
                    return match self.os.lstat(&source) {
                        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(SetAside::Moved),
                        _ => Err(SinkError(SinkCode::Io)),
                    };
                }
                Err(e) if e.code() == SinkCode::Exists => {}
                Err(e) => return Err(e),
            }
        }
        Err(SinkError(SinkCode::Exists))
    }

    fn sync_dir(&self, dir: &OwnDir) -> Result<(), SinkError> {
        let path = self.dir_path(dir)?;
        Ok(self.os.sync_dir(&path)?)
    }

    fn free_bytes(&self) -> Option<u64> {
        self.os.free_bytes(&self.root)
    }

    fn capability(&self) -> Capability {
        self.capability_now()
    }
}
