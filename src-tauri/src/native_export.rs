//! The native writer of a desktop `.bin` export (#1131). The page keeps every
//! prompt, omission, encode and notice; this module owns the output file. The
//! page hands it the bytes it produced itself (the sealed database and the
//! page entries) as files under `derived/export-staging/` and the asset keys by
//! name; Rust copies the pushed asset keys into the output without the bytes
//! crossing the invoke bridge, then appends the sealed database last.
//!
//! Output order: page entries (appended by `take`), then the assets in key
//! order, then the database entry. `database.risudat` is the last entry of
//! every file that reaches `done` and appears nowhere else: the framing parser
//! that runs across the page pieces refuses that name, so older upstream
//! readers, which stop at the database entry, see every other entry first.
//!
//! One job per process lives in a `Slot`. States only move forward: `open`
//! (accepts `seal`, `keys`, `take`), `writing` (the copy thread), then one
//! terminal state (`done`, `failed`, `changed`, `tooLarge`). A staging file
//! reaches Rust only by name: Rust rebuilds every path from the app data
//! directory, the job token and an index, and opens regular files only.
//!
//! The file system is reached through `ExportFs` so every rule, the removal
//! fence included, runs on every host against a fake.
//!
//! Handover fence: a path-arm output is removed only while the path still names
//! the file the job holds (regular file, same identity) at the length the job
//! wrote; anything else is kept. A failed or aborted job never deletes a file
//! somebody else replaced or grew.

use crate::asset_batch::{addressable_violation, guarded_asset_path, lock};
use crate::native_import::{meta_of, Kind, Meta, MEMORY_BOUND_BYTES};
use crate::native_paths::{path_text_refusal, under_root_by};
use serde_json::{json, Value};
use std::fs;
use std::io::{self, Read, Seek, SeekFrom, Write};
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock};

/// The size of the buffer an asset body or the database is copied through.
const COPY_BUFFER_BYTES: usize = 1024 * 1024;
/// The most keys and the most key text one `keys` call carries.
const MAX_KEYS_PER_CALL: usize = 4096;
const MAX_KEY_TEXT_PER_CALL: usize = 1024 * 1024;
/// Bytes the memory bound counts per key besides its text.
const KEY_ACCOUNT_BYTES: u64 = 24;
/// The most missing keys one status reply carries.
const MISSING_PAGE: usize = 256;
/// The name of the database entry.
const DB_ENTRY_NAME: &[u8] = b"database.risudat";
pub(crate) const ASSET_PREFIX: &str = "assets/";

// ---------------------------------------------------------------------------
// The file system seam
// ---------------------------------------------------------------------------

/// Metadata plus length, as `lstat` and `fstat` answer them.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct Stat {
    pub(crate) meta: Meta,
    pub(crate) len: u64,
}

fn stat_of(meta: &fs::Metadata) -> Stat {
    Stat { meta: meta_of(meta), len: meta.len() }
}

/// The held output.
pub(crate) trait OutFile: Send {
    /// One `write` call; the count may be below `buf.len()`.
    fn write(&mut self, buf: &[u8]) -> io::Result<usize>;
    /// `fstat` of the handle.
    fn stat(&self) -> io::Result<Stat>;
    fn sync_all(&self) -> io::Result<()>;
}

/// An asset opened for reading.
pub(crate) trait AssetFile: Send {
    /// `fstat` of the handle.
    fn stat(&self) -> io::Result<Stat>;
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize>;
}

pub(crate) trait ExportFs: Send + Sync {
    /// Metadata of the path itself; a link is reported as `Kind::Link`.
    fn lstat(&self, path: &Path) -> io::Result<Stat>;
    fn canonicalize(&self, path: &Path) -> io::Result<PathBuf>;
    /// Create, truncate and open for writing; a final link is refused where the
    /// platform can say so.
    fn open_out(&self, path: &Path) -> io::Result<Box<dyn OutFile>>;
    fn remove_file(&self, path: &Path) -> io::Result<()>;
    fn open_asset(&self, path: &Path) -> io::Result<Box<dyn AssetFile>>;
}

pub(crate) struct RealOut(pub(crate) fs::File);

impl OutFile for RealOut {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        Write::write(&mut self.0, buf)
    }

    fn stat(&self) -> io::Result<Stat> {
        self.0.metadata().map(|meta| stat_of(&meta))
    }

    fn sync_all(&self) -> io::Result<()> {
        self.0.sync_all()
    }
}

/// An output that runs `after` once its inner handle is closed. The plugin
/// detaches the descriptor of a content URI at open, so a provider that records
/// the size on that event records an empty file. The invariant: `after` runs
/// only after every byte is written and the writer's descriptor is closed, and
/// the reopen it performs never truncates, so a provider that records the size
/// on open records the finished size. A panic in `after` is contained.
pub(crate) struct ReportSizeOnClose {
    inner: Option<Box<dyn OutFile>>,
    after: Option<Box<dyn FnOnce() + Send>>,
}

impl ReportSizeOnClose {
    pub(crate) fn new(inner: Box<dyn OutFile>, after: Box<dyn FnOnce() + Send>) -> ReportSizeOnClose {
        ReportSizeOnClose { inner: Some(inner), after: Some(after) }
    }

    fn held(&self) -> io::Result<&dyn OutFile> {
        self.inner.as_deref().ok_or_else(|| io::Error::new(io::ErrorKind::Other, "output closed"))
    }
}

impl OutFile for ReportSizeOnClose {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        match self.inner.as_mut() {
            Some(inner) => inner.write(buf),
            None => Err(io::Error::new(io::ErrorKind::Other, "output closed")),
        }
    }

    fn stat(&self) -> io::Result<Stat> {
        self.held()?.stat()
    }

    fn sync_all(&self) -> io::Result<()> {
        self.held()?.sync_all()
    }
}

impl Drop for ReportSizeOnClose {
    fn drop(&mut self) {
        drop(self.inner.take());
        if let Some(after) = self.after.take() {
            let _ = catch_unwind(AssertUnwindSafe(after));
        }
    }
}

struct RealAsset(fs::File);

impl AssetFile for RealAsset {
    fn stat(&self) -> io::Result<Stat> {
        self.0.metadata().map(|meta| stat_of(&meta))
    }

    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        Read::read(&mut self.0, buf)
    }
}

/// The real file system.
pub(crate) struct RealFs;

impl ExportFs for RealFs {
    fn lstat(&self, path: &Path) -> io::Result<Stat> {
        fs::symlink_metadata(path).map(|meta| stat_of(&meta))
    }

    fn canonicalize(&self, path: &Path) -> io::Result<PathBuf> {
        fs::canonicalize(path)
    }

    fn open_out(&self, path: &Path) -> io::Result<Box<dyn OutFile>> {
        let mut options = fs::OpenOptions::new();
        options.write(true).create(true).truncate(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.custom_flags(libc::O_NOFOLLOW);
        }
        options.open(path).map(|file| Box::new(RealOut(file)) as Box<dyn OutFile>)
    }

    fn remove_file(&self, path: &Path) -> io::Result<()> {
        fs::remove_file(path)
    }

    fn open_asset(&self, path: &Path) -> io::Result<Box<dyn AssetFile>> {
        let mut options = fs::OpenOptions::new();
        options.read(true);
        // A pipe must not block the open; the flag is cleared again for a
        // regular file.
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.custom_flags(libc::O_NONBLOCK);
        }
        let file = options.open(path)?;
        #[cfg(unix)]
        if file.metadata()?.is_file() {
            crate::native_paths::clear_nonblocking(&file)?;
        }
        Ok(Box::new(RealAsset(file)))
    }
}

// ---------------------------------------------------------------------------
// Entry framing
// ---------------------------------------------------------------------------

/// The header of an asset entry: u32 little-endian name length, the basename of
/// `key` (`\` folded to `/`, last segment), u32 little-endian body length.
pub(crate) fn entry_header(key: &str, body_len: u32) -> Vec<u8> {
    let folded = key.replace('\\', "/");
    let name = folded.rsplit('/').next().unwrap_or("").as_bytes();
    let mut header = Vec::with_capacity(8 + name.len());
    header.extend_from_slice(&(name.len() as u32).to_le_bytes());
    header.extend_from_slice(name);
    header.extend_from_slice(&body_len.to_le_bytes());
    header
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Phase {
    NameLen,
    Name,
    DataLen,
    Body,
}

#[derive(Debug, PartialEq, Eq)]
enum FramingError {
    /// An entry named `database.risudat` was seen.
    DatabaseEntry,
}

/// A parser over the page's out stream. It follows entry headers across piece
/// boundaries and refuses the database entry's name.
struct Framing {
    phase: Phase,
    head: [u8; 4],
    filled: usize,
    name_len: u32,
    name_pos: u64,
    name_matches: bool,
    remaining: u64,
}

impl Framing {
    fn new() -> Framing {
        Framing { phase: Phase::NameLen, head: [0; 4], filled: 0, name_len: 0, name_pos: 0, name_matches: true, remaining: 0 }
    }

    /// Whether the stream so far ends exactly between two entries.
    fn on_boundary(&self) -> bool {
        self.phase == Phase::NameLen && self.filled == 0
    }

    fn feed(&mut self, mut buf: &[u8]) -> Result<(), FramingError> {
        while !buf.is_empty() {
            match self.phase {
                Phase::NameLen | Phase::DataLen => {
                    let take = (4 - self.filled).min(buf.len());
                    self.head[self.filled..self.filled + take].copy_from_slice(&buf[..take]);
                    self.filled += take;
                    buf = &buf[take..];
                    if self.filled < 4 {
                        continue;
                    }
                    self.filled = 0;
                    let value = u32::from_le_bytes(self.head);
                    if self.phase == Phase::NameLen {
                        self.name_len = value;
                        self.name_pos = 0;
                        self.name_matches = true;
                        if value == 0 {
                            self.phase = Phase::DataLen;
                        } else {
                            self.phase = Phase::Name;
                        }
                    } else {
                        self.remaining = u64::from(value);
                        self.phase = if value == 0 { Phase::NameLen } else { Phase::Body };
                    }
                }
                Phase::Name => {
                    let left = u64::from(self.name_len) - self.name_pos;
                    let take = left.min(buf.len() as u64) as usize;
                    for byte in &buf[..take] {
                        let at = self.name_pos;
                        if at >= DB_ENTRY_NAME.len() as u64 || DB_ENTRY_NAME[at as usize] != *byte {
                            self.name_matches = false;
                        }
                        self.name_pos += 1;
                    }
                    buf = &buf[take..];
                    if self.name_pos == u64::from(self.name_len) {
                        if self.name_matches && self.name_len as usize == DB_ENTRY_NAME.len() {
                            return Err(FramingError::DatabaseEntry);
                        }
                        self.phase = Phase::DataLen;
                    }
                }
                Phase::Body => {
                    let take = self.remaining.min(buf.len() as u64) as usize;
                    self.remaining -= take as u64;
                    buf = &buf[take..];
                    if self.remaining == 0 {
                        self.phase = Phase::NameLen;
                    }
                }
            }
        }
        Ok(())
    }
}

// ---------------------------------------------------------------------------
// Staging files
// ---------------------------------------------------------------------------

fn staging_dir(app_data: &Path) -> PathBuf {
    app_data.join("derived").join("export-staging")
}

fn db_staging_path(app_data: &Path, token: &str) -> PathBuf {
    staging_dir(app_data).join(format!("{}-db.bin", token))
}

fn piece_staging_path(app_data: &Path, token: &str, n: u64) -> PathBuf {
    staging_dir(app_data).join(format!("{}-p{}.bin", token, n))
}

/// Removes every regular file in the staging directory (page pieces, the
/// database staging and any temp of the chunked writer). Directories and links
/// stay. A missing directory is fine; the first failure is returned after every
/// file has been tried.
fn clear_staging(app_data: &Path) -> io::Result<()> {
    let entries = match fs::read_dir(staging_dir(app_data)) {
        Ok(entries) => entries,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(()),
        Err(error) => return Err(error),
    };
    let mut first: Option<io::Error> = None;
    for entry in entries {
        match entry {
            Ok(entry) => {
                let regular = entry.file_type().map(|kind| kind.is_file()).unwrap_or(false);
                if regular {
                    if let Err(error) = fs::remove_file(entry.path()) {
                        first.get_or_insert(error);
                    }
                }
            }
            Err(error) => {
                first.get_or_insert(error);
            }
        }
    }
    first.map_or(Ok(()), Err)
}

#[derive(Debug)]
enum StageError {
    Missing,
    NotRegular,
    Io,
}

/// Opens a staging file read-only: a regular file by `symlink_metadata` and
/// again by the handle's own metadata.
fn open_staged(path: &Path) -> Result<(fs::File, u64), StageError> {
    let meta = fs::symlink_metadata(path).map_err(|error| {
        if error.kind() == io::ErrorKind::NotFound {
            StageError::Missing
        } else {
            StageError::Io
        }
    })?;
    if !meta.file_type().is_file() {
        return Err(StageError::NotRegular);
    }
    let file = fs::File::open(path).map_err(|_| StageError::Io)?;
    let opened = file.metadata().map_err(|_| StageError::Io)?;
    if !opened.is_file() {
        return Err(StageError::NotRegular);
    }
    Ok((file, opened.len()))
}

#[derive(Debug, PartialEq, Eq)]
enum DbCheck {
    Ok,
    /// Not exactly one `database.risudat` entry tiling the file.
    Bad,
    Io,
}

/// The staged database must be one entry named `database.risudat` whose
/// declared length tiles `len`: header (8 + name) plus body, nothing after.
fn check_db_entry(file: &mut fs::File, len: u64) -> DbCheck {
    let header_len = 8 + DB_ENTRY_NAME.len() as u64;
    if len < header_len {
        return DbCheck::Bad;
    }
    let mut head = vec![0u8; header_len as usize];
    if file.seek(SeekFrom::Start(0)).is_err() || file.read_exact(&mut head).is_err() {
        return DbCheck::Io;
    }
    let name_len = u32::from_le_bytes([head[0], head[1], head[2], head[3]]) as usize;
    if name_len != DB_ENTRY_NAME.len() || &head[4..4 + name_len] != DB_ENTRY_NAME {
        return DbCheck::Bad;
    }
    let at = 4 + name_len;
    let body = u32::from_le_bytes([head[at], head[at + 1], head[at + 2], head[at + 3]]);
    if header_len.checked_add(u64::from(body)) == Some(len) {
        DbCheck::Ok
    } else {
        DbCheck::Bad
    }
}

// ---------------------------------------------------------------------------
// Job and slot
// ---------------------------------------------------------------------------

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Arm {
    Path,
    /// The content-URI arm: it never removes, and once its open ran every failure reports the document kept.
    Uri,
}

/// Whether a failed or aborted job removes its output. The URI arm cannot.
pub(crate) fn removes_on_failure(arm: Arm) -> bool {
    matches!(arm, Arm::Path)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum State {
    Open,
    Writing,
    Done,
    Failed,
    Changed,
    TooLarge,
}

impl State {
    fn as_str(self) -> &'static str {
        match self {
            State::Open => "open",
            State::Writing => "writing",
            State::Done => "done",
            State::Failed => "failed",
            State::Changed => "changed",
            State::TooLarge => "tooLarge",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum FileOutcome {
    Removed,
    Kept,
    Untouched,
}

impl FileOutcome {
    fn as_str(self) -> &'static str {
        match self {
            FileOutcome::Removed => "removed",
            FileOutcome::Kept => "kept",
            FileOutcome::Untouched => "untouched",
        }
    }
}

#[derive(Default)]
struct End {
    synced: Option<bool>,
    reason: Option<String>,
    key: Option<String>,
    file: Option<FileOutcome>,
}

struct Job {
    token: u64,
    arm: Arm,
    state: State,
    app_data: PathBuf,
    out_path: PathBuf,
    fs: Arc<dyn ExportFs>,
    /// The held output; the copy thread owns it while `writing`.
    out: Option<Box<dyn OutFile>>,
    /// The database staging handle after `seal`; its name is already gone.
    sealed: Option<fs::File>,
    keys: Vec<String>,
    accounted: u64,
    total: usize,
    next_piece: u64,
    framing: Framing,
    end: End,
}

/// Counters the copy thread advances and `status` reads without the job lock.
struct Progress {
    index: AtomicUsize,
    written: AtomicUsize,
    missing: AtomicUsize,
    bytes: AtomicU64,
    missing_keys: Mutex<Vec<String>>,
}

impl Progress {
    const fn new() -> Progress {
        Progress {
            index: AtomicUsize::new(0),
            written: AtomicUsize::new(0),
            missing: AtomicUsize::new(0),
            bytes: AtomicU64::new(0),
            missing_keys: Mutex::new(Vec::new()),
        }
    }

    fn reset(&self) {
        self.index.store(0, Ordering::SeqCst);
        self.written.store(0, Ordering::SeqCst);
        self.missing.store(0, Ordering::SeqCst);
        self.bytes.store(0, Ordering::SeqCst);
        lock(&self.missing_keys).clear();
    }
}

/// The one job slot of a process.
pub(crate) struct Slot {
    inner: Mutex<Option<Job>>,
    progress: Progress,
    bound: u64,
    /// True only while a copy thread of the current job runs. Set and cleared
    /// only while `inner` is held; read without any lock by the keep-alive.
    writing: AtomicBool,
}

static SLOT: OnceLock<Arc<Slot>> = OnceLock::new();

/// The process slot.
pub(crate) fn slot() -> &'static Arc<Slot> {
    SLOT.get_or_init(|| Arc::new(Slot::new()))
}

pub(crate) fn token_text(token: u64) -> String {
    format!("{:016x}", token)
}

pub(crate) fn parse_token(text: &str) -> Option<u64> {
    if text.len() != 16 {
        return None;
    }
    u64::from_str_radix(text, 16).ok()
}

/// 64 random bits: the first four bytes of two v4 UUIDs, which hold neither
/// the version nor the variant bits.
pub(crate) fn random_token() -> u64 {
    let first = uuid::Uuid::new_v4();
    let second = uuid::Uuid::new_v4();
    let (a, b) = (first.as_bytes(), second.as_bytes());
    u64::from_le_bytes([a[0], a[1], a[2], a[3], b[0], b[1], b[2], b[3]])
}

fn no_job() -> Value {
    json!({ "refused": "noJob" })
}

fn refused(reason: &str) -> Value {
    json!({ "refused": reason })
}

fn failure(reason: &str) -> Value {
    json!({ "error": reason })
}

fn refused_open(reason: &str, touched: &str) -> Value {
    json!({ "refused": reason, "touched": touched })
}

/// Writes all of `data`, counting `bytes` per successful `write` return, so a
/// partial write that then fails still shows in the count the removal fence
/// compares with the handle's length.
fn write_counted(progress: &Progress, out: &mut dyn OutFile, mut data: &[u8]) -> io::Result<()> {
    while !data.is_empty() {
        match out.write(data) {
            Ok(0) => return Err(io::Error::new(io::ErrorKind::WriteZero, "the output accepted no bytes")),
            Ok(n) => {
                progress.bytes.fetch_add(n as u64, Ordering::SeqCst);
                data = &data[n..];
            }
            Err(error) if error.kind() == io::ErrorKind::Interrupted => continue,
            Err(error) => return Err(error),
        }
    }
    Ok(())
}

/// Removes the output of a path-arm job when, and only when, the path still
/// names the held file: a regular file with the handle's identity and the
/// handle's length, which is also the count of bytes written. Anything else, or
/// a failed removal, is `Kept`.
///
/// The identity compare is weaker on Windows: `file_id` there is built from the
/// size, the creation time and the last-write time, and the creation time can
/// tunnel across a delete-and-recreate of the same name within the tunneling
/// window. The explicit length checks (path length equals handle length, and
/// handle length equals the bytes written) are what cover another writer's
/// growth or a recreated file on that platform.
pub(crate) fn remove_under_fence(fs: &dyn ExportFs, path: &Path, out: &dyn OutFile, bytes_written: u64) -> FileOutcome {
    let Ok(held) = out.stat() else {
        return FileOutcome::Kept;
    };
    let Ok(named) = fs.lstat(path) else {
        return FileOutcome::Kept;
    };
    if named.meta.kind != Kind::File
        || named.meta.id != held.meta.id
        || named.len != held.len
        || held.len != bytes_written
    {
        return FileOutcome::Kept;
    }
    match fs.remove_file(path) {
        Ok(()) => FileOutcome::Removed,
        Err(_) => FileOutcome::Kept,
    }
}

/// What a job that stops without a copy thread leaves of its output: the path
/// arm removes under the fence; the URI arm keeps the document with or without
/// bytes, because its truncating open may already have emptied it.
fn dispose_output(job: &mut Job, bytes_written: u64) -> FileOutcome {
    match job.out.take() {
        Some(out) if removes_on_failure(job.arm) => remove_under_fence(&*job.fs, &job.out_path, &*out, bytes_written),
        Some(_) => FileOutcome::Kept,
        None => FileOutcome::Untouched,
    }
}

impl Slot {
    pub(crate) const fn new() -> Slot {
        Slot::with_bound(MEMORY_BOUND_BYTES)
    }

    /// A slot with its own memory bound, for tests.
    pub(crate) const fn with_bound(bound: u64) -> Slot {
        Slot { inner: Mutex::new(None), progress: Progress::new(), bound, writing: AtomicBool::new(false) }
    }

    fn guard(&self) -> MutexGuard<'_, Option<Job>> {
        lock(&self.inner)
    }

    /// The bytes the running copy thread has written, or -1 when none runs.
    /// Two atomic loads and no lock: the URI open holds `inner` across the
    /// plugin call, and a poll on the main thread must never wait there.
    #[cfg_attr(not(any(target_os = "android", test)), allow(dead_code))]
    pub(crate) fn active_bytes(&self) -> i64 {
        if self.writing.load(Ordering::SeqCst) {
            i64::try_from(self.progress.bytes.load(Ordering::SeqCst)).unwrap_or(i64::MAX)
        } else {
            -1
        }
    }

    /// Runs `act` on the job named by `token`, or answers `noJob`.
    fn with_job(&self, token: &str, act: impl FnOnce(&mut Job, &Progress) -> Value) -> Value {
        let Some(parsed) = parse_token(token) else {
            return no_job();
        };
        let mut guard = self.guard();
        match guard.as_mut() {
            Some(job) if job.token == parsed => act(job, &self.progress),
            _ => no_job(),
        }
    }

    /// Aborts an `open` job: the output is disposed under the fence and every
    /// staging file goes. The caller holds the slot lock.
    fn abort_open(&self, job: &mut Job) -> FileOutcome {
        let bytes = self.progress.bytes.load(Ordering::SeqCst);
        let outcome = dispose_output(job, bytes);
        job.sealed = None;
        let _ = clear_staging(&job.app_data);
        outcome
    }

    fn status_value(&self, job: Option<&Job>, missing_from: u64) -> Value {
        let Some(job) = job else {
            return json!({
                "ok": true, "job": null, "state": "none", "total": 0, "index": 0, "written": 0, "missing": 0,
                "bytesWritten": 0, "synced": null, "reason": null, "key": null, "file": null,
                "missingKeys": [], "missingNext": null,
            });
        };
        let progress = &self.progress;
        let (page, next) = {
            let keys = lock(&progress.missing_keys);
            let from = usize::try_from(missing_from).unwrap_or(usize::MAX).min(keys.len());
            let to = from.saturating_add(MISSING_PAGE).min(keys.len());
            let next = if to < keys.len() { Some(to as u64) } else { None };
            (keys[from..to].to_vec(), next)
        };
        json!({
            "ok": true,
            "job": token_text(job.token),
            "state": job.state.as_str(),
            "total": job.total,
            "index": progress.index.load(Ordering::SeqCst),
            "written": progress.written.load(Ordering::SeqCst),
            "missing": progress.missing.load(Ordering::SeqCst),
            "bytesWritten": progress.bytes.load(Ordering::SeqCst),
            "synced": job.end.synced,
            "reason": job.end.reason,
            "key": job.end.key,
            "file": job.end.file.map(FileOutcome::as_str),
            "missingKeys": page,
            "missingNext": next,
        })
    }

    pub(crate) fn status(&self, job: Option<&str>, missing_from: u64) -> Value {
        let guard = self.guard();
        match job {
            None => self.status_value(guard.as_ref(), missing_from),
            Some(text) => match (parse_token(text), guard.as_ref()) {
                (Some(parsed), Some(current)) if current.token == parsed => self.status_value(Some(current), missing_from),
                _ => no_job(),
            },
        }
    }

    /// The reload follow: the status of the current job, or `none`, in which case
    /// every staging file of an earlier process is cleared. A job is never
    /// touched here.
    pub(crate) fn boot(&self, app_data: &Path) -> Value {
        let guard = self.guard();
        if guard.is_none() {
            let _ = clear_staging(app_data);
        }
        self.status_value(guard.as_ref(), 0)
    }

    pub(crate) fn seal(&self, token: &str) -> Value {
        self.with_job(token, |job, _| {
            if job.state != State::Open || job.sealed.is_some() {
                return failure("state");
            }
            let path = db_staging_path(&job.app_data, &token_text(job.token));
            let Ok((mut file, len)) = open_staged(&path) else {
                return refused("io");
            };
            match check_db_entry(&mut file, len) {
                DbCheck::Ok => {}
                DbCheck::Bad => return failure("badStaging"),
                DbCheck::Io => return refused("io"),
            }
            // The name goes at once; the handle keeps the bytes readable.
            if fs::remove_file(&path).is_err() {
                return refused("io");
            }
            job.sealed = Some(file);
            json!({ "ok": true })
        })
    }

    pub(crate) fn keys(&self, token: &str, keys: Vec<String>) -> Value {
        let bound = self.bound;
        self.with_job(token, |job, _| {
            if job.state != State::Open {
                return failure("state");
            }
            let text: usize = keys.iter().map(|key| key.len()).sum();
            if keys.len() > MAX_KEYS_PER_CALL || text > MAX_KEY_TEXT_PER_CALL {
                return failure("page");
            }
            let add = text as u64 + keys.len() as u64 * KEY_ACCOUNT_BYTES;
            if job.accounted.saturating_add(add) > bound {
                return refused("overBound");
            }
            job.accounted += add;
            job.keys.extend(keys);
            job.total = job.keys.len();
            json!({ "ok": true, "total": job.keys.len() })
        })
    }

    pub(crate) fn take(&self, token: &str, n: u64) -> Value {
        self.with_job(token, |job, progress| {
            if job.state != State::Open || job.sealed.is_none() {
                return failure("state");
            }
            if n != job.next_piece {
                return failure("index");
            }
            let path = piece_staging_path(&job.app_data, &token_text(job.token), n);
            let (mut piece, _) = match open_staged(&path) {
                Ok(opened) => opened,
                Err(StageError::Missing) | Err(StageError::NotRegular) => return failure("badStaging"),
                Err(StageError::Io) => return failure("io"),
            };
            let Some(out) = job.out.as_mut() else {
                return failure("state");
            };
            let mut buf = vec![0u8; COPY_BUFFER_BYTES];
            loop {
                let read = match piece.read(&mut buf) {
                    Ok(0) => break,
                    Ok(read) => read,
                    Err(error) if error.kind() == io::ErrorKind::Interrupted => continue,
                    Err(_) => return failure("io"),
                };
                if job.framing.feed(&buf[..read]).is_err() {
                    return failure("badStaging");
                }
                if write_counted(progress, &mut **out, &buf[..read]).is_err() {
                    return failure("io");
                }
            }
            drop(piece);
            let _ = fs::remove_file(&path);
            job.next_piece += 1;
            json!({ "ok": true, "bytesWritten": progress.bytes.load(Ordering::SeqCst) })
        })
    }

    pub(crate) fn abort(&self, token: &str) -> Value {
        let Some(parsed) = parse_token(token) else {
            return no_job();
        };
        let mut guard = self.guard();
        let Some(job) = guard.as_mut() else {
            return no_job();
        };
        if job.token != parsed {
            return no_job();
        }
        let outcome = match job.state {
            State::Writing => return refused("busy"),
            State::Open => self.abort_open(job),
            _ => {
                let _ = clear_staging(&job.app_data);
                job.end.file.unwrap_or(FileOutcome::Untouched)
            }
        };
        *guard = None;
        json!({ "ok": true, "file": outcome.as_str() })
    }

    pub(crate) fn close(&self, token: &str) -> Value {
        let Some(parsed) = parse_token(token) else {
            return no_job();
        };
        let mut guard = self.guard();
        let Some(job) = guard.as_mut() else {
            return no_job();
        };
        if job.token != parsed {
            return no_job();
        }
        match job.state {
            State::Writing => return refused("busy"),
            State::Open => {
                let empty = self.progress.bytes.load(Ordering::SeqCst) == 0
                    && job.out.as_ref().map(|out| out.stat().map(|stat| stat.len == 0).unwrap_or(false)).unwrap_or(false);
                if !empty {
                    return refused("notEmpty");
                }
            }
            _ => {}
        }
        let _ = clear_staging(&job.app_data);
        *guard = None;
        json!({ "ok": true, "closed": "released" })
    }
}

// ---------------------------------------------------------------------------
// The path opener
// ---------------------------------------------------------------------------

/// Whether the canonical `path` lies in or is the canonical `root`; an identity
/// the file system cannot answer is an error.
fn under_root(fs: &dyn ExportFs, path: &Path, root: &Path) -> Result<bool, ()> {
    under_root_by(path, root, |candidate| fs.lstat(candidate).map(|stat| stat.meta.id))
}

/// What the opener needs besides the path: the app data directory, the roots
/// an output may not lie under, and whether an import job is held.
pub(crate) struct OpenContext<'a> {
    pub(crate) app_data: &'a Path,
    pub(crate) app_roots: &'a [PathBuf],
    pub(crate) import_held: bool,
}

/// The checks every path output passes before it is created or truncated: 1. the
/// picked text is in scope; 2. `lstat` (absent is fine, a link or a non-file is
/// refused); 3. the canonical parent lies under no app root; 4. the canonical
/// target is in scope. Returns the canonical output path and whether the file
/// existed, or the refusal reason; every refusal is `touched: none`.
pub(crate) fn checked_output_path(
    fs: &dyn ExportFs,
    path: &str,
    app_roots: &[PathBuf],
    in_scope: impl Fn(&Path) -> bool,
) -> Result<(PathBuf, bool), &'static str> {
    let target = Path::new(path);
    if !in_scope(target) {
        return Err("scope");
    }
    let existed = match fs.lstat(target) {
        Ok(seen) => match seen.meta.kind {
            Kind::File => true,
            Kind::Link => return Err("link"),
            Kind::Dir | Kind::Other => return Err("notFile"),
        },
        Err(error) if error.kind() == io::ErrorKind::NotFound => false,
        Err(_) => return Err("open-failed"),
    };
    let (Some(name), Some(parent)) = (target.file_name(), target.parent()) else {
        return Err("notFile");
    };
    let Ok(parent) = fs.canonicalize(parent) else {
        return Err("unresolvable");
    };
    for root in app_roots {
        let root = match fs.canonicalize(root) {
            Ok(root) => root,
            // A root that does not exist holds no file.
            Err(error) if error.kind() == io::ErrorKind::NotFound => continue,
            Err(_) => return Err("unresolvable"),
        };
        match under_root(fs, &parent, &root) {
            Ok(true) => return Err("appData"),
            Ok(false) => {}
            Err(()) => return Err("unresolvable"),
        }
    }
    let out_path = parent.join(name);
    if !in_scope(&out_path) {
        return Err("scope");
    }
    Ok((out_path, existed))
}

/// Opens the output at `path` (create, truncate, write) and puts the job in
/// `slot`. Every refusal before the create or truncate answers `touched:
/// none`. The order: 1. text rules; 2. `exportBusy` (an export `writing`), then
/// `busy` (an import job held); 3. a stale `open` job is aborted under the fence and its
/// staging cleared; 4. `in_scope`; 5. `lstat` (absent is fine, a link or a
/// non-file is refused); 6. the canonical parent lies under no app root and the
/// target is in scope; 7. the staging directory is created and cleared; 8. the
/// output is opened; 9. the handle must be a regular file.
pub(crate) fn open_path_with(
    slot: &Slot,
    path: &str,
    context: &OpenContext<'_>,
    in_scope: impl Fn(&Path) -> bool,
    fs: Arc<dyn ExportFs>,
) -> Value {
    if let Some(reason) = path_text_refusal(path) {
        return refused_open(reason, "none");
    }
    let mut guard = slot.guard();
    // `exportBusy` is a failure to the page, never a fallback: the JS route would write the file this job still writes.
    if guard.as_ref().map(|job| job.state == State::Writing).unwrap_or(false) {
        return refused_open("exportBusy", "none");
    }
    if context.import_held {
        return refused_open("busy", "none");
    }
    if let Some(job) = guard.as_mut() {
        if job.state == State::Open {
            slot.abort_open(job);
        }
    }
    *guard = None;
    slot.progress.reset();

    let (out_path, existed) = match checked_output_path(&*fs, path, context.app_roots, in_scope) {
        Ok(checked) => checked,
        Err(reason) => return refused_open(reason, "none"),
    };
    if fs::create_dir_all(staging_dir(context.app_data)).is_err() || clear_staging(context.app_data).is_err() {
        return refused_open("staging", "none");
    }
    let touched_on_failure = if existed { "kept" } else { "none" };
    let out = match fs.open_out(&out_path) {
        Ok(out) => out,
        Err(_) => return refused_open("open-failed", touched_on_failure),
    };
    let regular = out.stat().map(|stat| stat.meta.kind == Kind::File).unwrap_or(false);
    if !regular {
        let outcome = match remove_under_fence(&*fs, &out_path, &*out, 0) {
            FileOutcome::Removed => "removed",
            _ => "kept",
        };
        return refused_open("notFile", outcome);
    }
    let token = random_token();
    *guard = Some(Job {
        token,
        arm: Arm::Path,
        state: State::Open,
        app_data: context.app_data.to_path_buf(),
        out_path,
        fs,
        out: Some(out),
        sealed: None,
        keys: Vec::new(),
        accounted: 0,
        total: 0,
        next_piece: 0,
        framing: Framing::new(),
        end: End::default(),
    });
    json!({ "ok": true, "job": token_text(token) })
}

/// Opens the save dialog's document `uri` through `opener` (truncate, write) and
/// puts the job in `slot`. Every refusal before the opener runs answers
/// `touched: none`; from the opener on the document exists and may be emptied, so
/// every refusal answers `kept`. The order: 1. `check_target`; 2. `exportBusy`,
/// then `busy`; 3. a stale `open` job is aborted by its own arm and the progress
/// reset; 4. the staging directory is created and cleared; 5. the opener (an
/// error or a panic is `open-failed`); 6. the handle must be a regular file and
/// is dropped before a refusal returns; 7. the job, arm `Uri`, with `fs` for the
/// asset reads. The slot guard is held across the opener, so a later `boot`
/// waits for the outcome and never sees an empty slot while the document is
/// open. Nothing here removes a file.
pub(crate) fn open_uri_with(
    slot: &Slot,
    uri: &str,
    own: &str,
    context: &OpenContext<'_>,
    opener: impl FnOnce(url::Url) -> io::Result<Box<dyn OutFile>>,
    fs: Arc<dyn ExportFs>,
) -> Value {
    let Ok(target) = crate::export_append::check_target(uri, own) else {
        return refused_open("target", "none");
    };
    let mut guard = slot.guard();
    if guard.as_ref().map(|job| job.state == State::Writing).unwrap_or(false) {
        return refused_open("exportBusy", "none");
    }
    if context.import_held {
        return refused_open("busy", "none");
    }
    if let Some(job) = guard.as_mut() {
        if job.state == State::Open {
            slot.abort_open(job);
        }
    }
    *guard = None;
    slot.progress.reset();

    if fs::create_dir_all(staging_dir(context.app_data)).is_err() || clear_staging(context.app_data).is_err() {
        return refused_open("staging", "none");
    }
    let out = match catch_unwind(AssertUnwindSafe(|| opener(target))) {
        Ok(Ok(out)) => out,
        Ok(Err(_)) | Err(_) => return refused_open("open-failed", "kept"),
    };
    let regular = out.stat().map(|stat| stat.meta.kind == Kind::File).unwrap_or(false);
    if !regular {
        drop(out);
        return refused_open("notFile", "kept");
    }
    let token = random_token();
    *guard = Some(Job {
        token,
        arm: Arm::Uri,
        state: State::Open,
        app_data: context.app_data.to_path_buf(),
        out_path: PathBuf::new(),
        fs,
        out: Some(out),
        sealed: None,
        keys: Vec::new(),
        accounted: 0,
        total: 0,
        next_piece: 0,
        framing: Framing::new(),
        end: End::default(),
    });
    json!({ "ok": true, "job": token_text(token) })
}

/// The app data directory and every app-owned root an output may not lie under
/// (app data and app local data, where the webview profile lives on Windows and
/// Linux). A resolver failure refuses before any file system call.
pub(crate) fn app_open_roots<R: tauri::Runtime>(app: &tauri::AppHandle<R>) -> Result<(PathBuf, Vec<PathBuf>), ()> {
    use tauri::Manager;
    let resolver = app.path();
    let (Ok(data), Ok(local)) = (resolver.app_data_dir(), resolver.app_local_data_dir()) else {
        return Err(());
    };
    let roots = vec![data.clone(), local];
    Ok((data, roots))
}

// ---------------------------------------------------------------------------
// The copy
// ---------------------------------------------------------------------------

enum Stop {
    Changed(String),
    TooLarge(String),
    Failed(&'static str),
}

/// Copies one asset. `Ok(true)` written, `Ok(false)` counted missing.
fn copy_one(
    progress: &Progress,
    fs: &dyn ExportFs,
    base: &Path,
    key: &str,
    out: &mut dyn OutFile,
    buf: &mut [u8],
) -> Result<bool, Stop> {
    if !key.starts_with(ASSET_PREFIX) || addressable_violation(key, cfg!(windows)).is_some() {
        return Ok(false);
    }
    let Ok(path) = guarded_asset_path(base, key, cfg!(windows)) else {
        return Ok(false);
    };
    let Ok(mut file) = fs.open_asset(&path) else {
        return Ok(false);
    };
    let Ok(opened) = file.stat() else {
        return Ok(false);
    };
    if opened.meta.kind != Kind::File {
        return Ok(false);
    }
    let Ok(size) = u32::try_from(opened.len) else {
        return Err(Stop::TooLarge(key.to_string()));
    };
    if write_counted(progress, out, &entry_header(key, size)).is_err() {
        return Err(Stop::Failed("write"));
    }
    let mut remaining = u64::from(size);
    while remaining > 0 {
        let want = (buf.len() as u64).min(remaining) as usize;
        let read = match file.read(&mut buf[..want]) {
            Ok(0) => return Err(Stop::Changed(key.to_string())),
            Ok(read) => read,
            Err(error) if error.kind() == io::ErrorKind::Interrupted => continue,
            Err(_) => return Err(Stop::Changed(key.to_string())),
        };
        if write_counted(progress, out, &buf[..read]).is_err() {
            return Err(Stop::Failed("write"));
        }
        remaining -= read as u64;
    }
    // A byte past the size, or a different closing size, means the file moved
    // under the read.
    loop {
        match file.read(&mut buf[..1]) {
            Ok(0) => break,
            Ok(_) => return Err(Stop::Changed(key.to_string())),
            Err(error) if error.kind() == io::ErrorKind::Interrupted => continue,
            Err(_) => return Err(Stop::Changed(key.to_string())),
        }
    }
    match file.stat() {
        Ok(closing) if closing.len == u64::from(size) => {}
        _ => return Err(Stop::Changed(key.to_string())),
    }
    Ok(true)
}

fn copy_all(
    progress: &Progress,
    fs: &dyn ExportFs,
    base: &Path,
    keys: &[String],
    out: &mut dyn OutFile,
    sealed: &mut fs::File,
) -> Result<(), Stop> {
    let mut buf = vec![0u8; COPY_BUFFER_BYTES];
    for (index, key) in keys.iter().enumerate() {
        if copy_one(progress, fs, base, key, out, &mut buf)? {
            progress.written.fetch_add(1, Ordering::SeqCst);
        } else {
            progress.missing.fetch_add(1, Ordering::SeqCst);
            lock(&progress.missing_keys).push(key.clone());
        }
        progress.index.store(index + 1, Ordering::SeqCst);
    }
    // The sealed database goes last.
    if sealed.seek(SeekFrom::Start(0)).is_err() {
        return Err(Stop::Failed("database"));
    }
    loop {
        let read = match sealed.read(&mut buf) {
            Ok(0) => break,
            Ok(read) => read,
            Err(error) if error.kind() == io::ErrorKind::Interrupted => continue,
            Err(_) => return Err(Stop::Failed("database")),
        };
        if write_counted(progress, out, &buf[..read]).is_err() {
            return Err(Stop::Failed("write"));
        }
    }
    Ok(())
}

struct Work {
    token: u64,
    arm: Arm,
    fs: Arc<dyn ExportFs>,
    base: PathBuf,
    out_path: PathBuf,
    keys: Vec<String>,
    out: Box<dyn OutFile>,
    sealed: fs::File,
}

/// Clears `writing` when the copy thread unwinds past the terminal section, so
/// the keep-alive never holds a lock for a thread that no longer runs. Taking
/// `inner` orders the clear after `start_with`'s set.
struct ClearWritingOnUnwind<'a> {
    slot: &'a Slot,
}

impl Drop for ClearWritingOnUnwind<'_> {
    fn drop(&mut self) {
        if std::thread::panicking() {
            let _held = self.slot.guard();
            self.slot.writing.store(false, Ordering::SeqCst);
        }
    }
}

/// The process slot's active byte count: see `Slot::active_bytes`.
#[cfg_attr(not(any(target_os = "android", test)), allow(dead_code))]
pub(crate) fn active_bytes() -> i64 {
    slot().active_bytes()
}

/// The export of one started job, run on the copy thread. Every step that can
/// panic runs under its own `catch_unwind`, so the terminal state is always
/// reached: a panic in the copy or in the finish step ends the job `failed`
/// with the reason `internal` (the output then follows the arm's failure rule,
/// and a removal that panics leaves the file `kept`), and a panic while a
/// handle drops keeps the state the export computed. The handles drop before
/// the terminal state is set, and `writing` clears in the same critical section
/// as the terminal state. Code added after the copy brings its own catch.
fn run_export(slot: &Slot, work: Work) {
    let Work { token, arm, fs, base, out_path, keys, mut out, mut sealed } = work;
    let progress = &slot.progress;
    let result = catch_unwind(AssertUnwindSafe(|| copy_all(progress, &*fs, &base, &keys, &mut *out, &mut sealed)));
    let mut stop = match result {
        Ok(Ok(())) => None,
        Ok(Err(stop)) => Some(stop),
        Err(_) => Some(Stop::Failed("internal")),
    };
    let mut synced = None;
    if stop.is_none() {
        let finished = catch_unwind(AssertUnwindSafe(|| {
            synced = Some(out.sync_all().is_ok());
            // A regular file of another size than was written is a failed export.
            if let Ok(stat) = out.stat() {
                if stat.meta.kind == Kind::File && stat.len != progress.bytes.load(Ordering::SeqCst) {
                    stop = Some(Stop::Failed("size"));
                }
            }
        }));
        if finished.is_err() {
            stop = Some(Stop::Failed("internal"));
        }
    }
    let mut end = End { synced, ..End::default() };
    let state = match &stop {
        None => {
            end.file = Some(FileOutcome::Untouched);
            State::Done
        }
        Some(stop) => {
            let bytes = progress.bytes.load(Ordering::SeqCst);
            end.file = Some(if removes_on_failure(arm) {
                catch_unwind(AssertUnwindSafe(|| remove_under_fence(&*fs, &out_path, &*out, bytes))).unwrap_or(FileOutcome::Kept)
            } else {
                FileOutcome::Kept
            });
            match stop {
                Stop::Changed(key) => {
                    end.key = Some(key.clone());
                    State::Changed
                }
                Stop::TooLarge(key) => {
                    end.key = Some(key.clone());
                    State::TooLarge
                }
                Stop::Failed(reason) => {
                    end.reason = Some((*reason).to_string());
                    State::Failed
                }
            }
        }
    };
    // A panic while a handle drops leaves the computed state in place.
    let _ = catch_unwind(AssertUnwindSafe(move || {
        drop(out);
        drop(sealed);
    }));
    let mut guard = slot.guard();
    if let Some(job) = guard.as_mut() {
        if job.token == token {
            job.end = end;
            job.state = state;
        }
    }
    slot.writing.store(false, Ordering::SeqCst);
}

/// Takes the handles and the key list out of the job the copy thread was
/// started for, under the slot lock. Without both handles the job ends `failed`
/// with the reason `internal`: whatever handle remains is dropped first, and a
/// path-arm output is removed under the fence only while its handle is there.
/// None when there is nothing to copy.
fn take_work(slot: &Slot, job: &mut Job, token: u64) -> Option<Work> {
    if job.token != token || job.state != State::Writing {
        return None;
    }
    match (job.out.take(), job.sealed.take()) {
        (Some(out), Some(sealed)) => Some(Work {
            token: job.token,
            arm: job.arm,
            fs: job.fs.clone(),
            base: job.app_data.clone(),
            out_path: job.out_path.clone(),
            keys: std::mem::take(&mut job.keys),
            out,
            sealed,
        }),
        (out, sealed) => {
            let bytes = slot.progress.bytes.load(Ordering::SeqCst);
            let file = match &out {
                Some(held) if removes_on_failure(job.arm) => {
                    catch_unwind(AssertUnwindSafe(|| remove_under_fence(&*job.fs, &job.out_path, &**held, bytes)))
                        .unwrap_or(FileOutcome::Kept)
                }
                _ => FileOutcome::Kept,
            };
            let _ = catch_unwind(AssertUnwindSafe(move || {
                drop(out);
                drop(sealed);
            }));
            job.end = End { reason: Some("internal".to_string()), file: Some(file), ..End::default() };
            job.state = State::Failed;
            None
        }
    }
}

/// The copy thread. It blocks on the slot lock until `start_with` has set
/// `writing`, so it can never clear the flag before the set, then takes its
/// job's handles. When the slot does not hold that job in `writing` there is
/// nothing to copy and the flag clears, unless another job's thread owns it.
fn copy_thread(slot: &Slot, token: u64) {
    // Declared first so it drops last, after the handles and the terminal guard.
    let _clear_on_unwind = ClearWritingOnUnwind { slot };
    let work = {
        let mut guard = slot.guard();
        let work = guard.as_mut().and_then(|job| take_work(slot, job, token));
        if work.is_none() {
            let another_writes = matches!(guard.as_ref(), Some(job) if job.token != token && job.state == State::Writing);
            if !another_writes {
                slot.writing.store(false, Ordering::SeqCst);
            }
        }
        work
    };
    if let Some(work) = work {
        run_export(slot, work);
    }
}

/// Starts the copy thread and returns at once.
pub(crate) fn start_with(slot: &Arc<Slot>, token: &str) -> Value {
    start_with_spawner(slot, token, |body| {
        std::thread::Builder::new().name("native-export-copy".into()).spawn(body).map(|_| ())
    })
}

/// `start_with` over the thread spawner. The job is `writing`, and the flag set,
/// only once the spawner accepted the body, both under the slot lock; a refused
/// spawn answers `spawn` and leaves the job `open` with its handles and keys.
fn start_with_spawner(
    slot: &Arc<Slot>,
    token: &str,
    spawn: impl FnOnce(Box<dyn FnOnce() + Send + 'static>) -> io::Result<()>,
) -> Value {
    let Some(parsed) = parse_token(token) else {
        return no_job();
    };
    let mut guard = slot.guard();
    let Some(job) = guard.as_mut() else {
        return no_job();
    };
    if job.token != parsed {
        return no_job();
    }
    if job.state != State::Open {
        return failure("state");
    }
    if job.sealed.is_none() {
        return failure("notSealed");
    }
    if !job.framing.on_boundary() {
        return failure("badStaging");
    }
    if job.out.is_none() || job.sealed.is_none() {
        return failure("state");
    }
    let job_token = job.token;
    let for_thread = slot.clone();
    if spawn(Box::new(move || copy_thread(&for_thread, job_token))).is_err() {
        return failure("spawn");
    }
    // After the spawn, under the guard: no thread can clear before this set, and
    // a failed spawn never leaves the flag set.
    job.state = State::Writing;
    slot.writing.store(true, Ordering::SeqCst);
    json!({ "ok": true })
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

fn task_failed(error: tauri::Error) -> String {
    format!("the export task failed: {}", error)
}

/// Opens the output at a path the page picked through the save dialog. Desktop
/// only: a mobile build refuses with `platform`. The app's own data and local
/// data directories are never an output location.
#[tauri::command]
pub async fn native_export_open_path<R: tauri::Runtime>(app: tauri::AppHandle<R>, path: String) -> Result<Value, String> {
    if cfg!(mobile) {
        return Ok(refused_open("platform", "none"));
    }
    let Ok((data, roots)) = app_open_roots(&app) else {
        return Ok(refused_open("open-failed", "none"));
    };
    tauri::async_runtime::spawn_blocking(move || {
        use tauri_plugin_fs::FsExt;
        let scope = app.fs_scope();
        let context = OpenContext { app_data: &data, app_roots: &roots, import_held: crate::native_rtb_restore::asset_jobs_held() };
        open_path_with(slot(), &path, &context, |candidate| scope.is_allowed(candidate), Arc::new(RealFs))
    })
    .await
    .map_err(|e| task_failed(e))
}

/// Opens the document of the Android save dialog (`content://`) for writing,
/// truncating it. Mobile only: other builds refuse with `platform`. The target
/// must pass `export_append::check_target`.
#[tauri::command]
pub async fn native_export_open_uri<R: tauri::Runtime>(app: tauri::AppHandle<R>, uri: String) -> Result<Value, String> {
    if !cfg!(mobile) {
        return Ok(refused_open("platform", "none"));
    }
    use tauri::Manager;
    let own = app.config().identifier.clone();
    let Ok(data) = app.path().app_data_dir() else {
        return Ok(refused_open("open-failed", "none"));
    };
    tauri::async_runtime::spawn_blocking(move || {
        let context = OpenContext { app_data: &data, app_roots: &[], import_held: crate::native_rtb_restore::asset_jobs_held() };
        open_uri_with(
            slot(),
            &uri,
            &own,
            &context,
            |target| {
                use tauri_plugin_fs::FsExt;
                let mut options = tauri_plugin_fs::OpenOptions::new();
                options.read(false).write(true).truncate(true);
                let file = app.fs().open(tauri_plugin_fs::FilePath::Url(target.clone()), options)?;
                let reopen_app = app.clone();
                let after = move || {
                    // Append mode never truncates; a provider that records the size on open sees the finished document.
                    let mut options = tauri_plugin_fs::OpenOptions::new();
                    options.read(false).write(true).append(true);
                    let _ = reopen_app.fs().open(tauri_plugin_fs::FilePath::Url(target), options);
                };
                Ok(Box::new(ReportSizeOnClose::new(Box::new(RealOut(file)), Box::new(after))) as Box<dyn OutFile>)
            },
            Arc::new(RealFs),
        )
    })
    .await
    .map_err(|e| task_failed(e))
}

/// Checks and unlinks the database staging; the open handle is kept.
#[tauri::command]
pub async fn native_export_seal(job: String) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || slot().seal(&job)).await.map_err(task_failed)
}

/// Stores asset keys, in page order.
#[tauri::command]
pub async fn native_export_keys(job: String, keys: Vec<String>) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || slot().keys(&job, keys)).await.map_err(task_failed)
}

/// Appends page piece `n` to the output and removes it.
#[tauri::command]
pub async fn native_export_take(job: String, n: u64) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || slot().take(&job, n)).await.map_err(task_failed)
}

/// Starts the copy thread and returns at once.
#[tauri::command]
pub async fn native_export_start(job: String) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || start_with(slot(), &job)).await.map_err(task_failed)
}

/// The state of the job, or of the slot when no job is named.
#[tauri::command]
pub async fn native_export_status(job: Option<String>, missing_from: Option<u64>) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || slot().status(job.as_deref(), missing_from.unwrap_or(0)))
        .await
        .map_err(task_failed)
}

/// The status of the current job with its token, or `none`; with no job it
/// clears the staging directory of an earlier process. It never aborts a job.
#[tauri::command]
pub async fn native_export_boot<R: tauri::Runtime>(app: tauri::AppHandle<R>) -> Result<Value, String> {
    use tauri::Manager;
    let data = app.path().app_data_dir().map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || slot().boot(&data)).await.map_err(task_failed)
}

/// Aborts an `open` job (the path-arm output is removed under the fence) or
/// releases a terminal one.
#[tauri::command]
pub async fn native_export_abort(job: String) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || slot().abort(&job)).await.map_err(task_failed)
}

/// Releases a terminal job, or an `open` job with zero output bytes.
#[tauri::command]
pub async fn native_export_close(job: String) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || slot().close(&job)).await.map_err(task_failed)
}

#[cfg(test)]
mod tests {
    use super::*;
    use base64::{engine::general_purpose, Engine as _};
    use crate::native_import::FileId;
    use crate::native_paths::MAX_PATH_BYTES;
    use std::collections::HashMap;
    use std::sync::atomic::AtomicBool;
    use std::sync::Condvar;
    use std::time::{Duration, Instant};

    // -----------------------------------------------------------------------
    // Fixtures
    // -----------------------------------------------------------------------

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("risu-native-export-{}-{}", name, uuid::Uuid::new_v4().simple()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    /// An app data directory and a directory for outputs, both real.
    struct Env {
        app: PathBuf,
        out_dir: PathBuf,
    }

    impl Env {
        fn new(name: &str) -> Env {
            let root = scratch(name);
            let app = root.join("app");
            let out_dir = root.join("out");
            fs::create_dir_all(&app).unwrap();
            fs::create_dir_all(&out_dir).unwrap();
            Env { app, out_dir }
        }

        fn out(&self, name: &str) -> PathBuf {
            self.out_dir.join(name)
        }

        fn staging(&self) -> PathBuf {
            staging_dir(&self.app)
        }
    }

    /// One container entry as the page frames it.
    fn frame(name: &[u8], data: &[u8]) -> Vec<u8> {
        let mut out = Vec::new();
        out.extend_from_slice(&(name.len() as u32).to_le_bytes());
        out.extend_from_slice(name);
        out.extend_from_slice(&(data.len() as u32).to_le_bytes());
        out.extend_from_slice(data);
        out
    }

    fn db_frame(body: &[u8]) -> Vec<u8> {
        frame(DB_ENTRY_NAME, body)
    }

    fn open_real(slot: &Slot, env: &Env, out: &Path) -> String {
        let reply = open_real_reply(slot, env, out, false);
        assert_eq!(reply["ok"], true, "open refused: {}", reply);
        reply["job"].as_str().unwrap().to_string()
    }

    fn open_real_reply(slot: &Slot, env: &Env, out: &Path, import_held: bool) -> Value {
        let roots = vec![env.app.clone()];
        let context = OpenContext { app_data: &env.app, app_roots: &roots, import_held };
        open_path_with(slot, out.to_str().unwrap(), &context, |_| true, Arc::new(RealFs))
    }

    fn stage_db(env: &Env, token: &str, entry: &[u8]) {
        fs::create_dir_all(env.staging()).unwrap();
        fs::write(db_staging_path(&env.app, token), entry).unwrap();
    }

    fn stage_piece(env: &Env, token: &str, n: u64, bytes: &[u8]) {
        fs::create_dir_all(env.staging()).unwrap();
        fs::write(piece_staging_path(&env.app, token, n), bytes).unwrap();
    }

    fn put_asset(env: &Env, key: &str, bytes: &[u8]) {
        let path = guarded_asset_path(&env.app, key, cfg!(windows)).unwrap();
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, bytes).unwrap();
    }

    fn keys_of(list: &[&str]) -> Vec<String> {
        list.iter().map(|key| key.to_string()).collect()
    }

    fn wait_terminal(slot: &Slot, token: &str) -> Value {
        let started = Instant::now();
        loop {
            let status = slot.status(Some(token), 0);
            let state = status["state"].as_str().unwrap().to_string();
            if !matches!(state.as_str(), "open" | "writing") {
                return status;
            }
            assert!(started.elapsed() < Duration::from_secs(60), "the job did not end: {}", state);
            std::thread::sleep(Duration::from_millis(2));
        }
    }

    /// Runs one export through the core on real files: opens `out_path`, stages
    /// `db_entry`, seals, takes each piece, pushes `keys`, starts and waits.
    /// Returns the output bytes and the terminal status. The golden-file test of
    /// the page stage calls this with the captured producer bytes.
    pub(crate) fn export_through_core_for_golden(
        app_data: &Path,
        out_path: &Path,
        db_entry: &[u8],
        pieces: &[Vec<u8>],
        keys: &[String],
    ) -> (Vec<u8>, Value) {
        let env = Env { app: app_data.to_path_buf(), out_dir: out_path.parent().unwrap().to_path_buf() };
        let slot = Arc::new(Slot::new());
        let token = open_real(&slot, &env, out_path);
        stage_db(&env, &token, db_entry);
        assert_eq!(slot.seal(&token)["ok"], true);
        for (n, piece) in pieces.iter().enumerate() {
            stage_piece(&env, &token, n as u64, piece);
            assert_eq!(slot.take(&token, n as u64)["ok"], true);
        }
        assert_eq!(slot.keys(&token, keys.to_vec())["ok"], true);
        assert_eq!(start_with(&slot, &token)["ok"], true);
        let status = wait_terminal(&slot, &token);
        let output = fs::read(out_path).unwrap();
        assert_eq!(slot.close(&token)["closed"], "released");
        (output, status)
    }

    // -----------------------------------------------------------------------
    // The fake file system
    // -----------------------------------------------------------------------

    struct Gate {
        open: Mutex<bool>,
        cv: Condvar,
    }

    impl Gate {
        fn new() -> Arc<Gate> {
            Arc::new(Gate { open: Mutex::new(false), cv: Condvar::new() })
        }

        fn release(&self) {
            *lock(&self.open) = true;
            self.cv.notify_all();
        }

        fn wait(&self) {
            let mut open = lock(&self.open);
            while !*open {
                open = self.cv.wait(open).unwrap();
            }
        }
    }

    #[derive(Clone, Copy)]
    enum ReadMode {
        Normal,
        /// End of file after this many bytes.
        ShortAt(usize),
        /// A read error after this many bytes.
        ErrorAt(usize),
        /// One byte more than the reported size.
        ExtraByte,
    }

    #[derive(Clone)]
    struct FakeAssetSpec {
        kind: Kind,
        reported_len: u64,
        data: Vec<u8>,
        mode: ReadMode,
        /// The length a later `fstat` reports.
        closing_len: Option<u64>,
        gate: Option<Arc<Gate>>,
    }

    impl FakeAssetSpec {
        fn file(data: &[u8]) -> FakeAssetSpec {
            FakeAssetSpec {
                kind: Kind::File,
                reported_len: data.len() as u64,
                data: data.to_vec(),
                mode: ReadMode::Normal,
                closing_len: None,
                gate: None,
            }
        }
    }

    struct Node {
        kind: Kind,
        id: u64,
        len: u64,
    }

    #[derive(Default)]
    struct FakeState {
        nodes: Mutex<HashMap<PathBuf, Node>>,
        assets: Mutex<HashMap<PathBuf, FakeAssetSpec>>,
        opened_assets: Mutex<Vec<PathBuf>>,
        removed: Mutex<Vec<PathBuf>>,
        next_id: AtomicU64,
        /// The output accepts at most this many bytes in total, then fails.
        out_limit: Mutex<Option<u64>>,
        sync_fails: AtomicBool,
        /// `sync_all` panics.
        sync_panics: AtomicBool,
        /// `OutFile::stat` of the fake output panics.
        stat_panics: AtomicBool,
        /// `remove_file` panics before it records or removes anything.
        remove_panics: AtomicBool,
        /// How many `lstat` calls ran.
        lstats: AtomicUsize,
        lie_len: AtomicBool,
        fail_open: AtomicBool,
        handle_is_other: AtomicBool,
        syncs: AtomicUsize,
    }

    #[derive(Clone, Default)]
    struct FakeFs(Arc<FakeState>);

    fn fake_id(id: u64) -> FileId {
        FileId(id, 0, 0)
    }

    impl FakeFs {
        fn new_id(&self) -> u64 {
            self.0.next_id.fetch_add(1, Ordering::SeqCst) + 1
        }

        fn set_node(&self, path: &Path, kind: Kind, id: u64, len: u64) {
            lock(&self.0.nodes).insert(path.to_path_buf(), Node { kind, id, len });
        }

        fn node(&self, path: &Path) -> Option<(Kind, u64, u64)> {
            lock(&self.0.nodes).get(path).map(|node| (node.kind, node.id, node.len))
        }

        /// Every ancestor of `path` (and `path` itself) is a directory.
        fn dirs(&self, path: &Path) {
            for ancestor in path.ancestors() {
                if lock(&self.0.nodes).get(ancestor).is_none() {
                    let id = self.new_id();
                    self.set_node(ancestor, Kind::Dir, id, 0);
                }
            }
        }

        fn add_asset(&self, path: PathBuf, spec: FakeAssetSpec) {
            lock(&self.0.assets).insert(path, spec);
        }

        fn opened(&self) -> Vec<PathBuf> {
            lock(&self.0.opened_assets).clone()
        }

        fn removed(&self) -> Vec<PathBuf> {
            lock(&self.0.removed).clone()
        }
    }

    struct FakeOut {
        state: Arc<FakeState>,
        path: PathBuf,
        id: u64,
        len: u64,
    }

    impl OutFile for FakeOut {
        fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
            let take = match *lock(&self.state.out_limit) {
                Some(limit) => {
                    let room = limit.saturating_sub(self.len);
                    if room == 0 {
                        return Err(io::Error::new(io::ErrorKind::Other, "no space left on device"));
                    }
                    (room as usize).min(buf.len())
                }
                None => buf.len(),
            };
            self.len += take as u64;
            if let Some(node) = lock(&self.state.nodes).get_mut(&self.path) {
                if node.id == self.id {
                    node.len += take as u64;
                }
            }
            Ok(take)
        }

        fn stat(&self) -> io::Result<Stat> {
            if self.state.stat_panics.load(Ordering::SeqCst) {
                panic!("stat refused by panic");
            }
            let kind = if self.state.handle_is_other.load(Ordering::SeqCst) { Kind::Other } else { Kind::File };
            // Inode semantics: while the node at the path is this handle's file, its length is the handle's length.
            let node_len = lock(&self.state.nodes).get(&self.path).filter(|node| node.id == self.id).map(|node| node.len);
            let base = node_len.unwrap_or(self.len);
            let len = if self.state.lie_len.load(Ordering::SeqCst) { base + 1 } else { base };
            Ok(Stat { meta: Meta { kind, id: fake_id(self.id) }, len })
        }

        fn sync_all(&self) -> io::Result<()> {
            self.state.syncs.fetch_add(1, Ordering::SeqCst);
            if self.state.sync_panics.load(Ordering::SeqCst) {
                panic!("sync refused by panic");
            }
            if self.state.sync_fails.load(Ordering::SeqCst) {
                Err(io::Error::new(io::ErrorKind::Other, "sync refused"))
            } else {
                Ok(())
            }
        }
    }

    struct FakeAssetFile {
        spec: FakeAssetSpec,
        pos: usize,
        stats: usize,
        extra_given: bool,
    }

    impl AssetFile for FakeAssetFile {
        fn stat(&self) -> io::Result<Stat> {
            let _ = self.stats;
            Ok(Stat { meta: Meta { kind: self.spec.kind, id: fake_id(7) }, len: self.spec.reported_len })
        }

        fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
            if let Some(gate) = &self.spec.gate {
                gate.wait();
            }
            let end = match self.spec.mode {
                ReadMode::ShortAt(n) => n.min(self.spec.data.len()),
                ReadMode::ErrorAt(n) => {
                    if self.pos >= n {
                        return Err(io::Error::new(io::ErrorKind::Other, "read refused"));
                    }
                    n.min(self.spec.data.len())
                }
                _ => self.spec.data.len(),
            };
            if self.pos >= end {
                if matches!(self.spec.mode, ReadMode::ExtraByte) && !self.extra_given {
                    self.extra_given = true;
                    buf[0] = 0xEE;
                    return Ok(1);
                }
                return Ok(0);
            }
            let take = (end - self.pos).min(buf.len());
            buf[..take].copy_from_slice(&self.spec.data[self.pos..self.pos + take]);
            self.pos += take;
            Ok(take)
        }
    }

    /// Reports `closing_len` from the second `fstat` on.
    struct ClosingAsset(FakeAssetFile);

    impl AssetFile for ClosingAsset {
        fn stat(&self) -> io::Result<Stat> {
            let mut stat = self.0.stat()?;
            let calls = self.0.stats;
            let _ = calls;
            if let Some(closing) = self.0.spec.closing_len {
                if self.0.pos > 0 || self.0.extra_given || self.0.spec.data.is_empty() {
                    stat.len = closing;
                }
            }
            Ok(stat)
        }

        fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
            self.0.read(buf)
        }
    }

    impl ExportFs for FakeFs {
        fn lstat(&self, path: &Path) -> io::Result<Stat> {
            self.0.lstats.fetch_add(1, Ordering::SeqCst);
            match lock(&self.0.nodes).get(path) {
                Some(node) => Ok(Stat { meta: Meta { kind: node.kind, id: fake_id(node.id) }, len: node.len }),
                None => Err(io::Error::new(io::ErrorKind::NotFound, "not found")),
            }
        }

        fn canonicalize(&self, path: &Path) -> io::Result<PathBuf> {
            Ok(path.to_path_buf())
        }

        fn open_out(&self, path: &Path) -> io::Result<Box<dyn OutFile>> {
            if self.0.fail_open.load(Ordering::SeqCst) {
                return Err(io::Error::new(io::ErrorKind::PermissionDenied, "open refused"));
            }
            let id = self.new_id();
            self.set_node(path, Kind::File, id, 0);
            Ok(Box::new(FakeOut { state: self.0.clone(), path: path.to_path_buf(), id, len: 0 }))
        }

        fn remove_file(&self, path: &Path) -> io::Result<()> {
            if self.0.remove_panics.load(Ordering::SeqCst) {
                panic!("remove refused by panic");
            }
            lock(&self.0.removed).push(path.to_path_buf());
            lock(&self.0.nodes).remove(path);
            Ok(())
        }

        fn open_asset(&self, path: &Path) -> io::Result<Box<dyn AssetFile>> {
            lock(&self.0.opened_assets).push(path.to_path_buf());
            let spec = lock(&self.0.assets).get(path).cloned();
            match spec {
                Some(spec) => Ok(Box::new(ClosingAsset(FakeAssetFile { spec, pos: 0, stats: 0, extra_given: false }))),
                None => Err(io::Error::new(io::ErrorKind::NotFound, "not found")),
            }
        }
    }

    fn fake_abs(name: &str) -> PathBuf {
        PathBuf::from(if cfg!(windows) { r"C:\fake" } else { "/fake" }).join(name)
    }

    fn asset_path(env: &Env, key: &str) -> PathBuf {
        guarded_asset_path(&env.app, key, cfg!(windows)).unwrap()
    }

    /// A job over `fake`, installed directly: the output is opened through the
    /// fake and the staging directory is the env's real one.
    fn install_job(slot: &Slot, fake: &FakeFs, env: &Env, out_path: &Path) -> String {
        slot.progress.reset();
        let fs: Arc<dyn ExportFs> = Arc::new(fake.clone());
        let out = fs.open_out(out_path).unwrap();
        let token = random_token();
        *slot.guard() = Some(Job {
            token,
            arm: Arm::Path,
            state: State::Open,
            app_data: env.app.clone(),
            out_path: out_path.to_path_buf(),
            fs,
            out: Some(out),
            sealed: None,
            keys: Vec::new(),
            accounted: 0,
            total: 0,
            next_piece: 0,
            framing: Framing::new(),
            end: End::default(),
        });
        token_text(token)
    }

    fn seal_ok(slot: &Slot, env: &Env, token: &str) {
        stage_db(env, token, &db_frame(b"db-body"));
        assert_eq!(slot.seal(token)["ok"], true);
    }

    /// Fake job with a sealed database and `keys` pushed, not started.
    fn sealed_fake_job(slot: &Slot, fake: &FakeFs, env: &Env, keys: &[&str]) -> String {
        let token = install_job(slot, fake, env, &fake_abs("out/export.bin"));
        seal_ok(slot, env, &token);
        assert_eq!(slot.keys(&token, keys_of(keys))["ok"], true);
        token
    }

    /// A fake job with one piece taken, so the output holds bytes.
    fn job_with_bytes(slot: &Slot, fake: &FakeFs, env: &Env) -> (String, PathBuf) {
        let out = fake_abs("out/with-bytes.bin");
        let token = install_job(slot, fake, env, &out);
        seal_ok(slot, env, &token);
        stage_piece(env, &token, 0, &frame(b"a.txt", b"hello"));
        assert_eq!(slot.take(&token, 0)["ok"], true);
        (token, out)
    }

    // -----------------------------------------------------------------------
    // R1: header vectors shared with the page tests
    // -----------------------------------------------------------------------

    #[test]
    fn r1_header_bytes_match_the_shared_vectors() {
        let vectors: Value =
            serde_json::from_str(include_str!("../../src/ts/drive/tests/binGoldens/native-export/vectors.json")).unwrap();
        let headers = vectors["headers"].as_array().unwrap();
        assert!(headers.len() >= 7);
        for vector in headers {
            let key = vector["key"].as_str().unwrap();
            let body = vector["bodyLength"].as_u64().unwrap() as u32;
            let hex: String = entry_header(key, body).iter().map(|byte| format!("{:02x}", byte)).collect();
            assert_eq!(hex, vector["headerHex"].as_str().unwrap(), "{}", vector["name"]);
        }
    }

    // -----------------------------------------------------------------------
    // R2: the core end to end
    // -----------------------------------------------------------------------

    #[test]
    fn r2_output_is_pieces_then_assets_then_the_database_once() {
        let env = Env::new("r2");
        let big: Vec<u8> = (0..(COPY_BUFFER_BYTES + 77)).map(|i| (i % 251) as u8).collect();
        put_asset(&env, "assets/aa.png", b"first asset");
        put_asset(&env, "assets/sub/bb.webp", &big);
        put_asset(&env, "assets/empty.bin", b"");
        let mut page = Vec::new();
        page.extend(frame(b"inlays/one", &[1u8; 50]));
        page.extend(frame(b"coldstorage_x.json", b"[]"));
        page.extend(frame(b"stub", &[9u8; 1000]));
        let pieces = vec![page[..7].to_vec(), page[7..33].to_vec(), page[33..700].to_vec(), page[700..].to_vec()];
        let db = db_frame(b"the sealed database body");
        let keys = keys_of(&["assets/aa.png", "assets/gone.png", "assets/sub/bb.webp", "assets/empty.bin"]);
        let (output, status) = export_through_core_for_golden(&env.app, &env.out("r2.bin"), &db, &pieces, &keys);

        let mut expected = page.clone();
        expected.extend(entry_header("assets/aa.png", 11));
        expected.extend_from_slice(b"first asset");
        expected.extend(entry_header("assets/sub/bb.webp", big.len() as u32));
        expected.extend_from_slice(&big);
        expected.extend(entry_header("assets/empty.bin", 0));
        expected.extend_from_slice(&db);
        assert_eq!(output, expected);
        assert!(output.ends_with(&db));
        let name_hits = output.windows(DB_ENTRY_NAME.len()).filter(|window| *window == DB_ENTRY_NAME).count();
        assert_eq!(name_hits, 1);
        assert_eq!(status["state"], "done");
        assert_eq!(status["written"], 3);
        assert_eq!(status["missing"], 1);
        assert_eq!(status["missingKeys"], json!(["assets/gone.png"]));
        assert_eq!(status["bytesWritten"], expected.len() as u64);
        assert!(status["synced"].is_boolean());
    }

    // -----------------------------------------------------------------------
    // R2 golden: the bytes the page producer captured, through the core
    // -----------------------------------------------------------------------

    #[test]
    fn r2_golden_page_bytes_through_the_core_equal_the_producer_file() {
        let page_db: &[u8] = include_bytes!("../../src/ts/drive/tests/binGoldens/native-export/page-db.bin");
        let page_out: &[u8] = include_bytes!("../../src/ts/drive/tests/binGoldens/native-export/page-out.bin");
        let expected: &[u8] = include_bytes!("../../src/ts/drive/tests/binGoldens/native-export/expected.bin");
        let fixture: Value =
            serde_json::from_str(include_str!("../../src/ts/drive/tests/binGoldens/native-export/assets.json")).unwrap();
        assert_eq!(fixture["version"], 1);
        let env = Env::new("r2-golden");
        let mut keys = Vec::new();
        for key in fixture["keys"].as_array().unwrap() {
            let key = key.as_str().unwrap();
            let bytes = general_purpose::STANDARD.decode(fixture["assets"][key].as_str().unwrap()).unwrap();
            put_asset(&env, key, &bytes);
            keys.push(key.to_string());
        }
        // Odd cut points, so a piece boundary falls inside an entry header and inside a body.
        let cuts = [0usize, 3, 11, 12, 700, page_out.len()];
        let mut pieces: Vec<Vec<u8>> = Vec::new();
        for pair in cuts.windows(2) {
            if pair[0] < pair[1] {
                pieces.push(page_out[pair[0]..pair[1]].to_vec());
            }
        }
        assert_eq!(pieces.concat(), page_out);
        let (output, status) = export_through_core_for_golden(&env.app, &env.out("golden.bin"), page_db, &pieces, &keys);
        assert_eq!(status["state"], "done");
        assert_eq!(status["missing"], 0);
        assert_eq!(output, expected);
    }

    // -----------------------------------------------------------------------
    // R3: refused keys are never opened
    // -----------------------------------------------------------------------

    #[test]
    fn r3_refused_keys_count_missing_and_are_never_opened() {
        let env = Env::new("r3");
        let fake = FakeFs::default();
        let good = "assets/ok.png";
        fake.add_asset(asset_path(&env, good), FakeAssetSpec::file(b"ok"));
        fake.add_asset(asset_path(&env, "assets/adir"), FakeAssetSpec { kind: Kind::Dir, ..FakeAssetSpec::file(b"") });
        let refused = [
            "store2/x",
            "assets/../store2/x",
            "/abs/path",
            "assets/a/./b",
            "assets//b",
            "assets/",
            "",
            "assets",
            "assets/\0nul",
            "C:/assets/x",
        ];
        let mut keys: Vec<&str> = vec![good, "assets/adir", "assets/absent.png"];
        keys.extend(refused);
        let slot = Arc::new(Slot::new());
        let token = sealed_fake_job(&slot, &fake, &env, &keys);
        assert_eq!(start_with(&slot, &token)["ok"], true);
        let status = wait_terminal(&slot, &token);
        assert_eq!(status["state"], "done");
        assert_eq!(status["written"], 1);
        assert_eq!(status["missing"], keys.len() - 1);
        let opened = fake.opened();
        assert!(opened.contains(&asset_path(&env, good)));
        assert!(opened.contains(&asset_path(&env, "assets/adir")));
        assert!(opened.contains(&asset_path(&env, "assets/absent.png")));
        assert_eq!(opened.len(), 3, "a refused key was opened: {:?}", opened);
    }

    // -----------------------------------------------------------------------
    // R4, R5: a moving or oversize asset ends the job
    // -----------------------------------------------------------------------

    fn run_with_asset(name: &str, spec: FakeAssetSpec, after: bool) -> (Value, FakeFs, PathBuf) {
        let env = Env::new(name);
        let fake = FakeFs::default();
        fake.add_asset(asset_path(&env, "assets/one.bin"), spec);
        fake.add_asset(asset_path(&env, "assets/two.bin"), FakeAssetSpec::file(b"never reached"));
        let slot = Arc::new(Slot::new());
        let out = fake_abs("out/export.bin");
        let token = install_job(&slot, &fake, &env, &out);
        seal_ok(&slot, &env, &token);
        let list = if after { vec!["assets/one.bin", "assets/two.bin"] } else { vec!["assets/one.bin"] };
        assert_eq!(slot.keys(&token, keys_of(&list))["ok"], true);
        assert_eq!(start_with(&slot, &token)["ok"], true);
        (wait_terminal(&slot, &token), fake, out)
    }

    #[test]
    fn r4_read_faults_and_growth_end_the_job_changed() {
        let body = b"0123456789";
        let cases: Vec<(&str, FakeAssetSpec)> = vec![
            ("short", FakeAssetSpec { mode: ReadMode::ShortAt(4), ..FakeAssetSpec::file(body) }),
            ("error", FakeAssetSpec { mode: ReadMode::ErrorAt(4), ..FakeAssetSpec::file(body) }),
            ("extra byte", FakeAssetSpec { mode: ReadMode::ExtraByte, ..FakeAssetSpec::file(body) }),
            ("closing size", FakeAssetSpec { closing_len: Some(11), ..FakeAssetSpec::file(body) }),
        ];
        for (label, spec) in cases {
            let (status, _fake, _out) = run_with_asset(&format!("r4-{}", label.replace(' ', "-")), spec, true);
            assert_eq!(status["state"], "changed", "{}", label);
            assert_eq!(status["key"], "assets/one.bin", "{}", label);
            assert_eq!(status["written"], 0, "{}", label);
            assert_eq!(status["index"], 0, "{}: nothing after the changed key", label);
        }
    }

    #[test]
    fn r5_an_asset_over_u32_max_is_too_large_before_its_header() {
        let spec = FakeAssetSpec { reported_len: u64::from(u32::MAX) + 1, ..FakeAssetSpec::file(b"") };
        let (status, _fake, _out) = run_with_asset("r5", spec, true);
        assert_eq!(status["state"], "tooLarge");
        assert_eq!(status["key"], "assets/one.bin");
        assert_eq!(status["bytesWritten"], 0);
        // u32::MAX itself is a size the header can carry.
        let at_limit = FakeAssetSpec { reported_len: u64::from(u32::MAX), ..FakeAssetSpec::file(b"") };
        let (status, _fake, _out) = run_with_asset("r5-limit", at_limit, false);
        assert_eq!(status["state"], "changed", "an in-range size is read, and the empty data ends early");
    }

    // -----------------------------------------------------------------------
    // R6: finish
    // -----------------------------------------------------------------------

    #[test]
    fn r6_finish_syncs_once_checks_the_size_and_tolerates_a_sync_error() {
        let env = Env::new("r6");
        let fake = FakeFs::default();
        let slot = Arc::new(Slot::new());
        let token = sealed_fake_job(&slot, &fake, &env, &[]);
        assert_eq!(start_with(&slot, &token)["ok"], true);
        let status = wait_terminal(&slot, &token);
        assert_eq!(status["state"], "done");
        assert_eq!(status["synced"], true);
        assert_eq!(fake.0.syncs.load(Ordering::SeqCst), 1);

        let env = Env::new("r6-sync");
        let fake = FakeFs::default();
        fake.0.sync_fails.store(true, Ordering::SeqCst);
        let slot = Arc::new(Slot::new());
        let token = sealed_fake_job(&slot, &fake, &env, &[]);
        assert_eq!(start_with(&slot, &token)["ok"], true);
        let status = wait_terminal(&slot, &token);
        assert_eq!(status["state"], "done");
        assert_eq!(status["synced"], false);

        let env = Env::new("r6-size");
        let fake = FakeFs::default();
        fake.0.lie_len.store(true, Ordering::SeqCst);
        let slot = Arc::new(Slot::new());
        let token = sealed_fake_job(&slot, &fake, &env, &[]);
        assert_eq!(start_with(&slot, &token)["ok"], true);
        let status = wait_terminal(&slot, &token);
        assert_eq!(status["state"], "failed");
        assert_eq!(status["reason"], "size");
    }

    // -----------------------------------------------------------------------
    // R7: seal and the out-stream parser
    // -----------------------------------------------------------------------

    #[test]
    fn r7_seal_refuses_everything_but_one_tiling_database_entry() {
        let mut declared_long = db_frame(b"abc");
        declared_long.truncate(declared_long.len() - 1);
        let mut trailing = db_frame(b"abc");
        trailing.push(0);
        let two = [db_frame(b"a"), db_frame(b"b")].concat();
        let cases: Vec<(&str, Vec<u8>)> = vec![
            ("empty", Vec::new()),
            ("wrong name", frame(b"database.risudat2", b"abc")),
            ("other name", frame(b"x.bin", b"abc")),
            ("short", declared_long),
            ("trailing", trailing),
            ("two entries", two),
            ("header only", vec![15, 0, 0, 0]),
        ];
        for (label, entry) in cases {
            let env = Env::new("r7");
            let slot = Slot::new();
            let token = open_real(&slot, &env, &env.out("r7.bin"));
            stage_db(&env, &token, &entry);
            assert_eq!(slot.seal(&token), json!({ "error": "badStaging" }), "{}", label);
        }
        let env = Env::new("r7-ok");
        let slot = Slot::new();
        let token = open_real(&slot, &env, &env.out("r7.bin"));
        stage_db(&env, &token, &db_frame(b""));
        assert_eq!(slot.seal(&token)["ok"], true, "an empty body is a valid database entry");
    }

    #[test]
    fn r7_seal_without_a_readable_staging_file_is_an_io_refusal() {
        let env = Env::new("r7-io");
        let slot = Slot::new();
        let token = open_real(&slot, &env, &env.out("r7.bin"));
        assert_eq!(slot.seal(&token), json!({ "refused": "io" }));
        // A directory under the staging name is no regular file either.
        fs::create_dir_all(db_staging_path(&env.app, &token)).unwrap();
        assert_eq!(slot.seal(&token), json!({ "refused": "io" }));
    }

    #[test]
    fn r7_the_database_name_in_the_out_stream_is_bad_staging_even_across_pieces() {
        let env = Env::new("r7-out");
        let slot = Slot::new();
        let token = open_real(&slot, &env, &env.out("r7.bin"));
        stage_db(&env, &token, &db_frame(b"db"));
        assert_eq!(slot.seal(&token)["ok"], true);
        let entry = db_frame(b"smuggled");
        // The header is cut inside the name, across two pieces.
        stage_piece(&env, &token, 0, &frame(b"fine", b"1234"));
        assert_eq!(slot.take(&token, 0)["ok"], true);
        stage_piece(&env, &token, 1, &entry[..9]);
        assert_eq!(slot.take(&token, 1)["ok"], true);
        stage_piece(&env, &token, 2, &entry[9..]);
        assert_eq!(slot.take(&token, 2), json!({ "error": "badStaging" }));

        // A name that only starts like it is fine.
        let env = Env::new("r7-out2");
        let slot = Slot::new();
        let token = open_real(&slot, &env, &env.out("r7.bin"));
        stage_db(&env, &token, &db_frame(b"db"));
        assert_eq!(slot.seal(&token)["ok"], true);
        stage_piece(&env, &token, 0, &[frame(b"database.risudat2", b"x"), frame(b"database", b"y")].concat());
        assert_eq!(slot.take(&token, 0)["ok"], true);
    }

    #[test]
    fn r7_start_in_the_middle_of_an_entry_is_bad_staging() {
        let env = Env::new("r7-mid");
        let slot = Arc::new(Slot::new());
        let token = open_real(&slot, &env, &env.out("r7.bin"));
        stage_db(&env, &token, &db_frame(b"db"));
        assert_eq!(slot.seal(&token)["ok"], true);
        let whole = frame(b"entry", b"body bytes");
        for cut in [3usize, 6, 11, whole.len() - 1] {
            let env2 = Env::new("r7-mid2");
            let slot2 = Arc::new(Slot::new());
            let token2 = open_real(&slot2, &env2, &env2.out("r7.bin"));
            stage_db(&env2, &token2, &db_frame(b"db"));
            assert_eq!(slot2.seal(&token2)["ok"], true);
            stage_piece(&env2, &token2, 0, &whole[..cut]);
            assert_eq!(slot2.take(&token2, 0)["ok"], true);
            assert_eq!(start_with(&slot2, &token2), json!({ "error": "badStaging" }), "cut {}", cut);
        }
        stage_piece(&env, &token, 0, &whole);
        assert_eq!(slot.take(&token, 0)["ok"], true);
        assert_eq!(start_with(&slot, &token)["ok"], true);
    }

    // -----------------------------------------------------------------------
    // R8: states
    // -----------------------------------------------------------------------

    #[test]
    fn r8_commands_refuse_out_of_order_use() {
        let env = Env::new("r8");
        let slot = Arc::new(Slot::new());
        let token = open_real(&slot, &env, &env.out("r8.bin"));
        // `start` before `seal`.
        assert_eq!(start_with(&slot, &token), json!({ "error": "notSealed" }));
        // `take` before `seal`.
        stage_piece(&env, &token, 0, &frame(b"a", b"b"));
        assert_eq!(slot.take(&token, 0), json!({ "error": "state" }));
        stage_db(&env, &token, &db_frame(b"db"));
        assert_eq!(slot.seal(&token)["ok"], true);
        // `seal` twice.
        assert_eq!(slot.seal(&token), json!({ "error": "state" }));
        assert_eq!(slot.keys(&token, keys_of(&["assets/x"]))["total"], 1);
        assert_eq!(start_with(&slot, &token)["ok"], true);
        // After `start`.
        assert_eq!(start_with(&slot, &token), json!({ "error": "state" }));
        assert_eq!(slot.seal(&token), json!({ "error": "state" }));
        assert_eq!(slot.keys(&token, keys_of(&["assets/y"])), json!({ "error": "state" }));
        assert_eq!(slot.take(&token, 0), json!({ "error": "state" }));
        wait_terminal(&slot, &token);
        // A stale token.
        assert_eq!(slot.status(Some("0000000000000000"), 0), json!({ "refused": "noJob" }));
        assert_eq!(slot.take("zz", 0), json!({ "refused": "noJob" }));
        assert_eq!(slot.close("0000000000000000"), json!({ "refused": "noJob" }));
        assert_eq!(slot.abort("0000000000000000"), json!({ "refused": "noJob" }));
    }

    /// A `writing` job held by a gate on its asset read.
    fn writing_job(env: &Env) -> (Arc<Slot>, FakeFs, Arc<Gate>, String) {
        let fake = FakeFs::default();
        let gate = Gate::new();
        fake.add_asset(asset_path(env, "assets/slow.bin"), FakeAssetSpec { gate: Some(gate.clone()), ..FakeAssetSpec::file(b"abc") });
        let slot = Arc::new(Slot::new());
        let token = sealed_fake_job(&slot, &fake, env, &["assets/slow.bin"]);
        assert_eq!(start_with(&slot, &token)["ok"], true);
        (slot, fake, gate, token)
    }

    #[test]
    fn r8_a_writing_job_refuses_close_abort_and_open() {
        let env = Env::new("r8-busy");
        let (slot, _fake, gate, token) = writing_job(&env);
        assert_eq!(slot.status(Some(&token), 0)["state"], "writing");
        assert_eq!(slot.close(&token), json!({ "refused": "busy" }));
        assert_eq!(slot.abort(&token), json!({ "refused": "busy" }));
        let reply = open_real_reply(&slot, &env, &env.out("second.bin"), false);
        assert_eq!(reply, json!({ "refused": "exportBusy", "touched": "none" }));
        assert!(!env.out("second.bin").exists());
        // Even an import-held slot answers `exportBusy` first: the page must not run the JS route over this job's file.
        let held = open_real_reply(&slot, &env, &env.out("third.bin"), true);
        assert_eq!(held, json!({ "refused": "exportBusy", "touched": "none" }));
        assert!(!env.out("third.bin").exists());
        assert_eq!(slot.status(Some(&token), 0)["state"], "writing");
        gate.release();
        let status = wait_terminal(&slot, &token);
        assert_eq!(status["state"], "done");
        assert_eq!(slot.close(&token), json!({ "ok": true, "closed": "released" }));
    }

    #[test]
    fn r8_open_over_an_open_job_aborts_it_and_an_import_job_blocks_open() {
        let env = Env::new("r8-stale");
        let slot = Slot::new();
        let first = open_real(&slot, &env, &env.out("first.bin"));
        assert!(env.out("first.bin").exists());
        let held = open_real_reply(&slot, &env, &env.out("blocked.bin"), true);
        assert_eq!(held, json!({ "refused": "busy", "touched": "none" }));
        assert!(!env.out("blocked.bin").exists());
        assert_eq!(slot.status(Some(&first), 0)["state"], "open", "a refused open leaves the job");
        let second = open_real(&slot, &env, &env.out("second.bin"));
        assert_ne!(first, second);
        assert!(!env.out("first.bin").exists(), "the stale job's empty output is removed under the fence");
        assert_eq!(slot.status(Some(&first), 0), json!({ "refused": "noJob" }));
        assert_eq!(slot.status(Some(&second), 0)["state"], "open");
    }

    #[test]
    fn r8_a_terminal_job_is_released_by_the_next_open() {
        let env = Env::new("r8-terminal");
        let slot = Arc::new(Slot::new());
        let token = open_real(&slot, &env, &env.out("one.bin"));
        stage_db(&env, &token, &db_frame(b"db"));
        slot.seal(&token);
        start_with(&slot, &token);
        wait_terminal(&slot, &token);
        let next = open_real(&slot, &env, &env.out("two.bin"));
        assert_ne!(next, token);
        assert!(env.out("one.bin").exists(), "a finished output is never touched by the next open");
    }

    // -----------------------------------------------------------------------
    // R9: removal under the fence
    // -----------------------------------------------------------------------

    #[test]
    fn r9_removes_a_path_that_names_the_held_file_at_the_bytes_written() {
        // Abort after a take.
        let env = Env::new("r9-abort");
        let fake = FakeFs::default();
        let slot = Slot::new();
        let (token, out) = job_with_bytes(&slot, &fake, &env);
        assert_eq!(slot.abort(&token), json!({ "ok": true, "file": "removed" }));
        assert_eq!(fake.removed(), vec![out.clone()]);
        assert!(fake.node(&out).is_none());
        assert_eq!(slot.status(None, 0)["state"], "none");

        // A failure terminal on the copy thread.
        let (status, fake, out) = run_with_asset(
            "r9-fail",
            FakeAssetSpec { mode: ReadMode::ShortAt(2), ..FakeAssetSpec::file(b"0123") },
            false,
        );
        assert_eq!(status["state"], "changed");
        assert_eq!(status["file"], "removed");
        assert_eq!(fake.removed(), vec![out]);
    }

    #[test]
    fn r9_stale_open_abort_removes_the_real_output_and_the_staging() {
        let env = Env::new("r9-stale");
        let slot = Slot::new();
        let token = open_real(&slot, &env, &env.out("stale.bin"));
        stage_db(&env, &token, &db_frame(b"db"));
        assert_eq!(slot.seal(&token)["ok"], true);
        stage_piece(&env, &token, 0, &frame(b"a", b"hello"));
        assert_eq!(slot.take(&token, 0)["ok"], true);
        assert!(fs::metadata(env.out("stale.bin")).unwrap().len() > 0);
        stage_piece(&env, &token, 1, b"left behind");
        let next = open_real(&slot, &env, &env.out("next.bin"));
        assert!(!env.out("stale.bin").exists());
        assert!(!piece_staging_path(&env.app, &token, 1).exists());
        assert_eq!(slot.status(Some(&next), 0)["state"], "open");
    }

    #[test]
    fn r9_b1_a_file_another_writer_grew_is_kept() {
        let env = Env::new("r9-b1");
        let fake = FakeFs::default();
        let slot = Slot::new();
        let (token, out) = job_with_bytes(&slot, &fake, &env);
        let (kind, id, len) = fake.node(&out).unwrap();
        fake.set_node(&out, kind, id, len + 5);
        assert_eq!(slot.abort(&token), json!({ "ok": true, "file": "kept" }));
        assert!(fake.removed().is_empty());
        assert!(fake.node(&out).is_some());
    }

    #[test]
    fn r9_b1_the_real_file_system_keeps_a_file_a_second_writer_grew() {
        // Through the held handle and through the path the length is the same after another writer appends, so only the
        // bytes-written clause of the fence can refuse the removal.
        let env = Env::new("r9-b1-real");
        let slot = Slot::new();
        let token = open_real(&slot, &env, &env.out("grown.bin"));
        stage_db(&env, &token, &db_frame(b"db"));
        assert_eq!(slot.seal(&token)["ok"], true);
        stage_piece(&env, &token, 0, &frame(b"a", b"hello"));
        assert_eq!(slot.take(&token, 0)["ok"], true);
        let written = fs::metadata(env.out("grown.bin")).unwrap().len();
        {
            use std::io::Write as _;
            let mut other = fs::OpenOptions::new().append(true).open(env.out("grown.bin")).unwrap();
            other.write_all(b"another writer").unwrap();
        }
        assert!(fs::metadata(env.out("grown.bin")).unwrap().len() > written);
        assert_eq!(slot.abort(&token), json!({ "ok": true, "file": "kept" }));
        assert!(fs::metadata(env.out("grown.bin")).unwrap().len() > written, "the grown file keeps its bytes");
    }

    #[test]
    fn r9_b2_a_different_file_of_the_same_length_is_kept() {
        let env = Env::new("r9-b2");
        let fake = FakeFs::default();
        let slot = Slot::new();
        let (token, out) = job_with_bytes(&slot, &fake, &env);
        let (_, id, len) = fake.node(&out).unwrap();
        fake.set_node(&out, Kind::File, id + 1000, len);
        assert_eq!(slot.abort(&token), json!({ "ok": true, "file": "kept" }));
        assert!(fake.removed().is_empty());
    }

    #[test]
    fn r9_b3_a_link_at_the_path_is_kept() {
        let env = Env::new("r9-b3");
        let fake = FakeFs::default();
        let slot = Slot::new();
        let (token, out) = job_with_bytes(&slot, &fake, &env);
        let (_, id, len) = fake.node(&out).unwrap();
        fake.set_node(&out, Kind::Link, id, len);
        assert_eq!(slot.abort(&token), json!({ "ok": true, "file": "kept" }));
        assert!(fake.removed().is_empty());
    }

    #[test]
    fn r9_b3_the_real_file_system_reports_a_link_without_following_it() {
        let dir = scratch("r9-link");
        let target = dir.join("target.bin");
        let link = dir.join("link.bin");
        fs::write(&target, b"target bytes").unwrap();
        #[cfg(unix)]
        let made = std::os::unix::fs::symlink(&target, &link).is_ok();
        #[cfg(windows)]
        let made = std::os::windows::fs::symlink_file(&target, &link).is_ok();
        if !made {
            eprintln!("skipped: this host cannot create a symlink");
            return;
        }
        assert_eq!(RealFs.lstat(&link).unwrap().meta.kind, Kind::Link);
        let mut out = RealFs.open_out(&target).unwrap();
        assert_eq!(out.write(b"12345").unwrap(), 5);
        assert_eq!(remove_under_fence(&RealFs, &link, &*out, 5), FileOutcome::Kept);
        assert!(fs::symlink_metadata(&link).is_ok());
        assert_eq!(remove_under_fence(&RealFs, &target, &*out, 5), FileOutcome::Removed);
        assert!(!target.exists());
    }

    #[test]
    fn r9_the_real_file_system_removes_its_own_output_at_the_written_length() {
        let env = Env::new("r9-real");
        let slot = Slot::new();
        let token = open_real(&slot, &env, &env.out("real.bin"));
        stage_db(&env, &token, &db_frame(b"db"));
        assert_eq!(slot.seal(&token)["ok"], true);
        stage_piece(&env, &token, 0, &frame(b"a", b"hello"));
        assert_eq!(slot.take(&token, 0)["ok"], true);
        assert_eq!(slot.abort(&token), json!({ "ok": true, "file": "removed" }));
        assert!(!env.out("real.bin").exists());
    }

    #[test]
    fn r9_a_partial_write_then_a_failure_is_still_removable() {
        let env = Env::new("r9-enospc");
        let fake = FakeFs::default();
        *lock(&fake.0.out_limit) = Some(10);
        let slot = Slot::new();
        let out = fake_abs("out/partial.bin");
        let token = install_job(&slot, &fake, &env, &out);
        seal_ok(&slot, &env, &token);
        let piece = frame(b"a.txt", &[7u8; 20]);
        stage_piece(&env, &token, 0, &piece);
        assert_eq!(slot.take(&token, 0), json!({ "error": "io" }));
        assert_eq!(slot.status(Some(&token), 0)["bytesWritten"], 10);
        assert_eq!(fake.node(&out).unwrap().2, 10);
        assert_eq!(slot.abort(&token), json!({ "ok": true, "file": "removed" }));
        assert_eq!(fake.removed(), vec![out]);
    }

    #[test]
    fn r9_a_partial_write_on_the_copy_thread_is_removable() {
        let env = Env::new("r9-enospc-copy");
        let fake = FakeFs::default();
        *lock(&fake.0.out_limit) = Some(20);
        fake.add_asset(asset_path(&env, "assets/big.bin"), FakeAssetSpec::file(&[3u8; 64]));
        let slot = Arc::new(Slot::new());
        let out = fake_abs("out/export.bin");
        let token = install_job(&slot, &fake, &env, &out);
        seal_ok(&slot, &env, &token);
        slot.keys(&token, keys_of(&["assets/big.bin"]));
        assert_eq!(start_with(&slot, &token)["ok"], true);
        let status = wait_terminal(&slot, &token);
        assert_eq!(status["state"], "failed");
        assert_eq!(status["reason"], "write");
        assert_eq!(status["bytesWritten"], 20);
        assert_eq!(status["file"], "removed");
    }

    #[test]
    fn r9_the_uri_arm_never_removes() {
        assert!(removes_on_failure(Arm::Path));
        assert!(!removes_on_failure(Arm::Uri));
        let env = Env::new("r9-uri");
        let fake = FakeFs::default();
        let slot = Slot::new();
        let (token, out) = job_with_bytes(&slot, &fake, &env);
        lock(&slot.inner).as_mut().unwrap().arm = Arm::Uri;
        assert_eq!(slot.abort(&token), json!({ "ok": true, "file": "kept" }));
        assert!(fake.removed().is_empty());
        assert!(fake.node(&out).is_some());
    }

    // -----------------------------------------------------------------------
    // R10, R11: the opener
    // -----------------------------------------------------------------------

    #[test]
    fn r10_open_clears_staging_files_and_temps_but_not_directories() {
        let env = Env::new("r10");
        fs::create_dir_all(env.staging().join("keep-dir")).unwrap();
        fs::write(env.staging().join("0123456789abcdef-db.bin"), b"old").unwrap();
        fs::write(env.staging().join("0123456789abcdef-p3.bin"), b"old").unwrap();
        fs::write(env.staging().join("risu-write-0123456789abcdef.tmp"), b"tmp").unwrap();
        let slot = Slot::new();
        open_real(&slot, &env, &env.out("r10.bin"));
        let left: Vec<String> =
            fs::read_dir(env.staging()).unwrap().map(|entry| entry.unwrap().file_name().to_string_lossy().to_string()).collect();
        assert_eq!(left, vec!["keep-dir".to_string()]);
    }

    #[test]
    fn r10_open_while_writing_clears_nothing() {
        let env = Env::new("r10-writing");
        let (slot, _fake, gate, token) = writing_job(&env);
        let stray = env.staging().join("0123456789abcdef-p0.bin");
        fs::write(&stray, b"in use").unwrap();
        let reply = open_real_reply(&slot, &env, &env.out("again.bin"), false);
        assert_eq!(reply["refused"], "exportBusy");
        assert!(stray.exists());
        gate.release();
        wait_terminal(&slot, &token);
    }

    #[test]
    fn r10_a_staging_directory_that_cannot_be_made_refuses_before_any_output() {
        let env = Env::new("r10-nostage");
        fs::write(env.app.join("derived"), b"not a directory").unwrap();
        let slot = Slot::new();
        let reply = open_real_reply(&slot, &env, &env.out("never.bin"), false);
        assert_eq!(reply, json!({ "refused": "staging", "touched": "none" }));
        assert!(!env.out("never.bin").exists());
        assert_eq!(slot.status(None, 0)["state"], "none");
    }

    #[test]
    fn r11_path_rules_refuse_before_the_output_is_touched() {
        let env = Env::new("r11");
        let slot = Slot::new();
        let existing = env.out("existing.bin");
        fs::write(&existing, b"keep me").unwrap();
        let in_app = env.app.join("inside.bin");
        let a_dir = env.out_dir.join("a-dir");
        fs::create_dir_all(&a_dir).unwrap();
        let cases: Vec<(String, &str)> = vec![
            (String::new(), "empty"),
            ("relative/file.bin".to_string(), "not absolute"),
            (format!("{}\0x", env.out("nul.bin").display()), "contains NUL"),
            (in_app.to_string_lossy().to_string(), "appData"),
            (a_dir.to_string_lossy().to_string(), "notFile"),
            ("a".repeat(MAX_PATH_BYTES + 1), "too long"),
        ];
        for (path, reason) in cases {
            let roots = vec![env.app.clone()];
            let context = OpenContext { app_data: &env.app, app_roots: &roots, import_held: false };
            let reply = open_path_with(&slot, &path, &context, |_| true, Arc::new(RealFs));
            assert_eq!(reply, json!({ "refused": reason, "touched": "none" }), "{}", reason);
        }
        assert!(!in_app.exists());
        assert_eq!(fs::read(&existing).unwrap(), b"keep me");
        let roots = vec![env.app.clone()];
        let context = OpenContext { app_data: &env.app, app_roots: &roots, import_held: false };
        let out_of_scope = open_path_with(&slot, existing.to_str().unwrap(), &context, |_| false, Arc::new(RealFs));
        assert_eq!(out_of_scope, json!({ "refused": "scope", "touched": "none" }));
        assert_eq!(fs::read(&existing).unwrap(), b"keep me", "a scope refusal never truncates");
        assert_eq!(slot.status(None, 0)["state"], "none");
    }

    #[test]
    fn r11_the_canonical_form_of_the_path_is_checked_against_the_scope_too() {
        let env = Env::new("r11-canonical");
        let slot = Slot::new();
        // The picked text spells the folder with a `.` component, so the canonical path has another text.
        let picked = format!("{}{}.{}scoped.bin", env.out_dir.display(), std::path::MAIN_SEPARATOR, std::path::MAIN_SEPARATOR);
        let roots = vec![env.app.clone()];
        let context = OpenContext { app_data: &env.app, app_roots: &roots, import_held: false };
        let only_picked = picked.clone();
        let reply = open_path_with(&slot, &picked, &context, move |path| path.to_str() == Some(only_picked.as_str()), Arc::new(RealFs));
        assert_eq!(reply, json!({ "refused": "scope", "touched": "none" }));
        assert!(!env.out("scoped.bin").exists(), "a canonical-form scope refusal creates nothing");
    }

    #[cfg(windows)]
    #[test]
    fn r11_a_stream_name_is_refused_on_windows() {
        let env = Env::new("r11-stream");
        let slot = Slot::new();
        let path = format!("{}:stream", env.out("x.bin").display());
        let roots = vec![env.app.clone()];
        let context = OpenContext { app_data: &env.app, app_roots: &roots, import_held: false };
        let reply = open_path_with(&slot, &path, &context, |_| true, Arc::new(RealFs));
        assert_eq!(reply, json!({ "refused": "stream name", "touched": "none" }));
    }

    #[test]
    fn r11_a_link_at_the_target_is_refused_untouched() {
        let env = Env::new("r11-link");
        let target = env.out("target.bin");
        fs::write(&target, b"keep me").unwrap();
        let link = env.out("link.bin");
        #[cfg(unix)]
        let made = std::os::unix::fs::symlink(&target, &link).is_ok();
        #[cfg(windows)]
        let made = std::os::windows::fs::symlink_file(&target, &link).is_ok();
        if !made {
            eprintln!("skipped: this host cannot create a symlink");
            return;
        }
        let slot = Slot::new();
        let reply = open_real_reply(&slot, &env, &link, false);
        assert_eq!(reply, json!({ "refused": "link", "touched": "none" }));
        assert_eq!(fs::read(&target).unwrap(), b"keep me");
    }

    #[test]
    fn r11_a_new_path_is_created_and_an_old_one_truncated() {
        let env = Env::new("r11-create");
        let slot = Slot::new();
        let fresh = env.out("fresh.bin");
        open_real(&slot, &env, &fresh);
        assert_eq!(fs::metadata(&fresh).unwrap().len(), 0);
        let old = env.out("old.bin");
        fs::write(&old, b"previous contents").unwrap();
        open_real(&slot, &env, &old);
        assert_eq!(fs::metadata(&old).unwrap().len(), 0);
    }

    #[test]
    fn r11_failed_opens_report_what_they_touched() {
        let env = Env::new("r11-touched");
        let fake = FakeFs::default();
        let out_dir = fake_abs("out");
        fake.dirs(&out_dir);
        fake.dirs(&env.app);
        let roots = vec![env.app.clone()];
        let context = OpenContext { app_data: &env.app, app_roots: &roots, import_held: false };
        let slot = Slot::new();
        fake.0.fail_open.store(true, Ordering::SeqCst);
        let fresh = out_dir.join("fresh.bin");
        let reply = open_path_with(&slot, fresh.to_str().unwrap(), &context, |_| true, Arc::new(fake.clone()));
        assert_eq!(reply, json!({ "refused": "open-failed", "touched": "none" }));
        let id = fake.new_id();
        let existing = out_dir.join("existing.bin");
        fake.set_node(&existing, Kind::File, id, 40);
        let reply = open_path_with(&slot, existing.to_str().unwrap(), &context, |_| true, Arc::new(fake.clone()));
        assert_eq!(reply, json!({ "refused": "open-failed", "touched": "kept" }));
        fake.0.fail_open.store(false, Ordering::SeqCst);
        fake.0.handle_is_other.store(true, Ordering::SeqCst);
        let reply = open_path_with(&slot, fresh.to_str().unwrap(), &context, |_| true, Arc::new(fake.clone()));
        assert_eq!(reply, json!({ "refused": "notFile", "touched": "removed" }));
        assert!(fake.node(&fresh).is_none());
        assert_eq!(slot.status(None, 0)["state"], "none");
    }

    // -----------------------------------------------------------------------
    // R13: staging lifetimes
    // -----------------------------------------------------------------------

    #[test]
    fn r13_the_database_name_is_gone_after_seal_and_the_bytes_still_reach_the_output() {
        let env = Env::new("r13-seal");
        let slot = Arc::new(Slot::new());
        let token = open_real(&slot, &env, &env.out("r13.bin"));
        stage_db(&env, &token, &db_frame(b"sealed body"));
        let path = db_staging_path(&env.app, &token);
        assert!(path.exists());
        assert_eq!(slot.seal(&token)["ok"], true);
        #[cfg(unix)]
        assert!(!path.exists());
        // On Windows the name may linger as a delete-pending entry; either way
        // the held handle is the only way the bytes are read from here on.
        assert_eq!(start_with(&slot, &token)["ok"], true);
        wait_terminal(&slot, &token);
        assert_eq!(fs::read(env.out("r13.bin")).unwrap(), db_frame(b"sealed body"));
        assert!(!path.exists(), "the name is gone once the handle drops");
    }

    #[test]
    fn r13_a_piece_is_gone_after_its_take() {
        let env = Env::new("r13-piece");
        let slot = Slot::new();
        let token = open_real(&slot, &env, &env.out("r13.bin"));
        stage_db(&env, &token, &db_frame(b"db"));
        slot.seal(&token);
        stage_piece(&env, &token, 0, &frame(b"a", b"b"));
        let piece = piece_staging_path(&env.app, &token, 0);
        assert!(piece.exists());
        assert_eq!(slot.take(&token, 0)["ok"], true);
        assert!(!piece.exists());
    }

    #[test]
    fn r13_boot_clears_only_with_no_job() {
        let env = Env::new("r13-boot");
        let slot = Slot::new();
        fs::create_dir_all(env.staging()).unwrap();
        let stray = env.staging().join("0123456789abcdef-p0.bin");
        fs::write(&stray, b"old process").unwrap();
        let none = slot.boot(&env.app);
        assert_eq!(none["state"], "none");
        assert!(none["job"].is_null());
        assert!(!stray.exists(), "boot with no job clears the staging directory");

        let token = open_real(&slot, &env, &env.out("r13.bin"));
        fs::write(&stray, b"this process").unwrap();
        let open = slot.boot(&env.app);
        assert_eq!(open["state"], "open");
        assert_eq!(open["job"], token.as_str());
        assert!(stray.exists(), "boot with a job clears nothing");
        assert!(env.out("r13.bin").exists(), "boot never aborts");
        assert_eq!(slot.status(Some(&token), 0)["state"], "open");
    }

    #[test]
    fn r13_boot_never_clears_while_writing() {
        let env = Env::new("r13-boot-writing");
        let (slot, _fake, gate, token) = writing_job(&env);
        let stray = env.staging().join("0123456789abcdef-p0.bin");
        fs::write(&stray, b"in use").unwrap();
        let status = slot.boot(&env.app);
        assert_eq!(status["state"], "writing");
        assert_eq!(status["job"], token.as_str());
        assert!(stray.exists());
        gate.release();
        wait_terminal(&slot, &token);
    }

    #[test]
    fn r13_a_stale_open_job_abort_leaves_no_temp_behind() {
        let env = Env::new("r13-reload");
        let slot = Slot::new();
        let token = open_real(&slot, &env, &env.out("reload.bin"));
        // The old page was writing the database when it went away.
        let temp = env.staging().join("risu-write-0123456789abcdef.tmp");
        fs::write(&temp, b"half a database").unwrap();
        assert_eq!(slot.abort(&token)["ok"], true);
        assert!(!temp.exists(), "abort clears the staging directory");
        // The same through the next open, which aborts the stale job itself.
        let token = open_real(&slot, &env, &env.out("reload2.bin"));
        fs::write(&temp, b"half a database").unwrap();
        let next = open_real(&slot, &env, &env.out("next.bin"));
        assert_ne!(token, next);
        assert!(!temp.exists());
    }

    fn regular_files_in(dir: &Path) -> Vec<PathBuf> {
        match fs::read_dir(dir) {
            Ok(entries) => entries.filter_map(|entry| entry.ok()).filter(|entry| entry.file_type().map(|kind| kind.is_file()).unwrap_or(false)).map(|entry| entry.path()).collect(),
            Err(_) => Vec::new(),
        }
    }

    #[test]
    fn r13_close_of_an_empty_open_job_clears_every_staging_file() {
        let env = Env::new("r13-close");
        let slot = Slot::new();
        let token = open_real(&slot, &env, &env.out("closed.bin"));
        stage_db(&env, &token, &db_frame(b"plain text database"));
        fs::write(env.staging().join("risu-write-0123456789abcdef.tmp"), b"half a piece").unwrap();
        assert_eq!(slot.close(&token), json!({ "ok": true, "closed": "released" }));
        assert!(regular_files_in(&env.staging()).is_empty(), "close leaves no regular file in the staging folder");
        assert_eq!(slot.status(None, 0)["state"], "none");
    }

    #[test]
    fn r13_close_after_a_refused_seal_clears_the_staging() {
        let env = Env::new("r13-close-seal");
        let slot = Slot::new();
        let token = open_real(&slot, &env, &env.out("closed.bin"));
        // The database staging name is a directory, so `seal` refuses `io` and no staged file is unlinked by it.
        fs::create_dir_all(db_staging_path(&env.app, &token)).unwrap();
        stage_piece(&env, &token, 0, &frame(b"a", b"staged piece"));
        assert_eq!(slot.seal(&token), json!({ "refused": "io" }));
        assert!(piece_staging_path(&env.app, &token, 0).exists());
        assert_eq!(slot.close(&token), json!({ "ok": true, "closed": "released" }));
        assert!(regular_files_in(&env.staging()).is_empty());
    }

    // -----------------------------------------------------------------------
    // R14: the memory bound
    // -----------------------------------------------------------------------

    #[test]
    fn r14_keys_over_the_bound_are_refused_and_the_job_stays_closable() {
        let env = Env::new("r14");
        let slot = Slot::with_bound(200);
        let token = open_real(&slot, &env, &env.out("r14.bin"));
        let first = keys_of(&["assets/aaaaaaaaaa", "assets/bbbbbbbbbb"]);
        assert_eq!(slot.keys(&token, first)["total"], 2);
        let many: Vec<String> = (0..10).map(|i| format!("assets/key-number-{}", i)).collect();
        assert_eq!(slot.keys(&token, many), json!({ "refused": "overBound" }));
        assert_eq!(slot.status(Some(&token), 0)["total"], 2, "a refused call stores nothing");
        assert_eq!(slot.close(&token), json!({ "ok": true, "closed": "released" }));
        assert!(env.out("r14.bin").exists());
    }

    #[test]
    fn r14_one_call_is_bounded_in_keys_and_text() {
        let env = Env::new("r14-page");
        let slot = Slot::new();
        let token = open_real(&slot, &env, &env.out("r14.bin"));
        let too_many: Vec<String> = (0..MAX_KEYS_PER_CALL + 1).map(|i| format!("assets/{}", i)).collect();
        assert_eq!(slot.keys(&token, too_many), json!({ "error": "page" }));
        let long = vec!["a".repeat(MAX_KEY_TEXT_PER_CALL + 1)];
        assert_eq!(slot.keys(&token, long), json!({ "error": "page" }));
        let exact: Vec<String> = (0..MAX_KEYS_PER_CALL).map(|i| format!("assets/{}", i)).collect();
        assert_eq!(slot.keys(&token, exact)["total"], MAX_KEYS_PER_CALL);
    }

    #[test]
    fn status_pages_the_missing_keys() {
        let env = Env::new("status-missing");
        let fake = FakeFs::default();
        let slot = Arc::new(Slot::new());
        let token = install_job(&slot, &fake, &env, &fake_abs("out/export.bin"));
        seal_ok(&slot, &env, &token);
        let keys: Vec<String> = (0..300).map(|i| format!("assets/m{}.bin", i)).collect();
        slot.keys(&token, keys.clone());
        assert_eq!(start_with(&slot, &token)["ok"], true);
        wait_terminal(&slot, &token);
        let first = slot.status(Some(&token), 0);
        assert_eq!(first["missingKeys"].as_array().unwrap().len(), 256);
        assert_eq!(first["missingNext"], 256);
        let second = slot.status(Some(&token), 256);
        assert_eq!(second["missingKeys"].as_array().unwrap().len(), 44);
        assert!(second["missingNext"].is_null());
        assert_eq!(second["missingKeys"][0], keys[256].as_str());
    }

    // -----------------------------------------------------------------------
    // R15: take
    // -----------------------------------------------------------------------

    #[test]
    fn r15_take_refuses_a_wrong_index_and_a_bad_piece_without_touching_the_output() {
        let env = Env::new("r15");
        let slot = Slot::new();
        let token = open_real(&slot, &env, &env.out("r15.bin"));
        stage_db(&env, &token, &db_frame(b"db"));
        slot.seal(&token);
        stage_piece(&env, &token, 1, &frame(b"a", b"b"));
        assert_eq!(slot.take(&token, 1), json!({ "error": "index" }));
        assert_eq!(slot.take(&token, 0), json!({ "error": "badStaging" }), "a missing piece");
        fs::create_dir_all(piece_staging_path(&env.app, &token, 0)).unwrap();
        assert_eq!(slot.take(&token, 0), json!({ "error": "badStaging" }), "a directory piece");
        assert_eq!(fs::metadata(env.out("r15.bin")).unwrap().len(), 0);
        assert_eq!(slot.status(Some(&token), 0)["bytesWritten"], 0);
        fs::remove_dir(piece_staging_path(&env.app, &token, 0)).unwrap();
        stage_piece(&env, &token, 0, &frame(b"x", b"yz"));
        assert_eq!(slot.take(&token, 0)["ok"], true);
        assert_eq!(slot.take(&token, 0), json!({ "error": "index" }), "a piece is taken once");
        assert_eq!(slot.take(&token, 1)["ok"], true);
    }

    #[test]
    fn r15_a_link_piece_is_bad_staging() {
        let env = Env::new("r15-link");
        let slot = Slot::new();
        let token = open_real(&slot, &env, &env.out("r15.bin"));
        stage_db(&env, &token, &db_frame(b"db"));
        slot.seal(&token);
        let real = env.out("real-piece.bin");
        fs::write(&real, frame(b"a", b"b")).unwrap();
        #[cfg(unix)]
        let made = std::os::unix::fs::symlink(&real, piece_staging_path(&env.app, &token, 0)).is_ok();
        #[cfg(windows)]
        let made = std::os::windows::fs::symlink_file(&real, piece_staging_path(&env.app, &token, 0)).is_ok();
        if !made {
            eprintln!("skipped: this host cannot create a symlink");
            return;
        }
        assert_eq!(slot.take(&token, 0), json!({ "error": "badStaging" }));
    }

    // -----------------------------------------------------------------------
    // R16: close
    // -----------------------------------------------------------------------

    #[test]
    fn r16_close_releases_an_open_job_only_while_the_output_is_empty() {
        let env = Env::new("r16");
        let slot = Slot::new();
        let token = open_real(&slot, &env, &env.out("r16.bin"));
        stage_db(&env, &token, &db_frame(b"db"));
        slot.seal(&token);
        assert_eq!(slot.close(&token), json!({ "ok": true, "closed": "released" }));
        assert!(env.out("r16.bin").exists(), "the output stays as Rust left it");
        assert_eq!(fs::metadata(env.out("r16.bin")).unwrap().len(), 0);
        assert_eq!(slot.status(None, 0)["state"], "none");

        let token = open_real(&slot, &env, &env.out("r16b.bin"));
        stage_db(&env, &token, &db_frame(b"db"));
        slot.seal(&token);
        stage_piece(&env, &token, 0, &frame(b"a", b"b"));
        assert_eq!(slot.take(&token, 0)["ok"], true);
        assert_eq!(slot.close(&token), json!({ "refused": "notEmpty" }));
        assert_eq!(slot.status(Some(&token), 0)["state"], "open", "a refused close leaves the job");
        assert_eq!(slot.abort(&token)["file"], "removed");
    }

    #[test]
    fn r16_a_nonzero_handle_length_blocks_close_even_with_no_counted_bytes() {
        let env = Env::new("r16-len");
        let fake = FakeFs::default();
        let slot = Slot::new();
        let out = fake_abs("out/len.bin");
        let token = install_job(&slot, &fake, &env, &out);
        fake.0.lie_len.store(true, Ordering::SeqCst);
        assert_eq!(slot.close(&token), json!({ "refused": "notEmpty" }));
    }

    #[test]
    fn a_terminal_job_closes_and_aborts_with_its_recorded_outcome() {
        let env = Env::new("terminal");
        let (status, _fake, _out) = run_with_asset(
            "terminal-fail",
            FakeAssetSpec { mode: ReadMode::ShortAt(1), ..FakeAssetSpec::file(b"abc") },
            false,
        );
        assert_eq!(status["file"], "removed");
        let slot = Arc::new(Slot::new());
        let token = open_real(&slot, &env, &env.out("t.bin"));
        stage_db(&env, &token, &db_frame(b"db"));
        slot.seal(&token);
        start_with(&slot, &token);
        wait_terminal(&slot, &token);
        assert_eq!(slot.abort(&token), json!({ "ok": true, "file": "untouched" }));
        assert!(env.out("t.bin").exists(), "a done output is never removed");
    }

    // -----------------------------------------------------------------------
    // The URI opener (stage B): R12, R17, R18
    // -----------------------------------------------------------------------

    const OWN: &str = "io.github.yor42.risutanium";
    const SAF_URI: &str = "content://com.android.externalstorage.documents/document/primary%3ADownload%2Frisu-backup.bin";
    const PICKER_URIS: &str = include_str!("../gen/android/app/src/test/resources/picker-result-v1/uris.txt");
    /// The accept rows that name a document tree, listed by hand so this test never shares the predicate it checks.
    const TREE_FORM_ROWS: [&str; 1] = ["content://com.android.externalstorage.documents/tree/primary%3ADownload"];

    /// An output that records when it is dropped and can report another kind.
    struct TrackedOut {
        inner: Box<dyn OutFile>,
        kind: Option<Kind>,
        dropped: Arc<AtomicBool>,
    }

    impl OutFile for TrackedOut {
        fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
            self.inner.write(buf)
        }

        fn stat(&self) -> io::Result<Stat> {
            let mut stat = self.inner.stat()?;
            if let Some(kind) = self.kind {
                stat.meta.kind = kind;
            }
            Ok(stat)
        }

        fn sync_all(&self) -> io::Result<()> {
            self.inner.sync_all()
        }
    }

    impl Drop for TrackedOut {
        fn drop(&mut self) {
            self.dropped.store(true, Ordering::SeqCst);
        }
    }

    #[derive(Clone, Copy)]
    enum Opener {
        Opens,
        Fails,
        Panics,
        NonRegular,
    }

    struct UriRun {
        reply: Value,
        calls: usize,
        dropped: Arc<AtomicBool>,
    }

    fn uri_run_with(slot: &Slot, env: &Env, fake: &FakeFs, uri: &str, import_held: bool, how: Opener) -> UriRun {
        let calls = Arc::new(AtomicUsize::new(0));
        let dropped = Arc::new(AtomicBool::new(false));
        let context = OpenContext { app_data: &env.app, app_roots: &[], import_held };
        let (counted, flag, opener_fs) = (calls.clone(), dropped.clone(), fake.clone());
        let reply = open_uri_with(
            slot,
            uri,
            OWN,
            &context,
            move |_| {
                counted.fetch_add(1, Ordering::SeqCst);
                match how {
                    Opener::Fails => Err(io::Error::new(io::ErrorKind::PermissionDenied, "open refused")),
                    Opener::Panics => panic!("a null descriptor"),
                    Opener::Opens | Opener::NonRegular => {
                        let inner = opener_fs.open_out(&fake_abs("uri-doc"))?;
                        let kind = if matches!(how, Opener::NonRegular) { Some(Kind::Other) } else { None };
                        Ok(Box::new(TrackedOut { inner, kind, dropped: flag }) as Box<dyn OutFile>)
                    }
                }
            },
            Arc::new(fake.clone()),
        );
        UriRun { reply, calls: calls.load(Ordering::SeqCst), dropped }
    }

    fn uri_run(slot: &Slot, env: &Env, fake: &FakeFs, how: Opener) -> UriRun {
        uri_run_with(slot, env, fake, SAF_URI, false, how)
    }

    /// An open URI job over `fake`.
    fn uri_job(slot: &Slot, env: &Env, fake: &FakeFs) -> String {
        let run = uri_run(slot, env, fake, Opener::Opens);
        assert_eq!(run.reply["ok"], true, "open refused: {}", run.reply);
        run.reply["job"].as_str().unwrap().to_string()
    }

    fn refused_target() -> Value {
        json!({ "refused": "target", "touched": "none" })
    }

    fn picker_rows(accept: bool) -> Vec<String> {
        PICKER_URIS
            .lines()
            .filter(|line| !line.is_empty())
            .filter_map(|line| {
                let (kind, text) = line.split_once('\t').expect("a row is kind, tab, text");
                match kind {
                    "accept" => Some((true, text)),
                    "refuse" => Some((false, text)),
                    other => panic!("unknown row kind {other}"),
                }
            })
            .filter(|(is_accept, _)| *is_accept == accept)
            .map(|(_, text)| text.to_string())
            .collect()
    }

    #[test]
    fn r12_every_refused_target_answers_target_untouched_and_never_reaches_the_opener() {
        let env = Env::new("r12-refuse");
        let long = format!("content://auth/{}", "a".repeat(4097));
        let mut refused: Vec<String> = picker_rows(false);
        assert!(!refused.is_empty(), "the shared fixture holds refuse rows");
        refused.extend(
            [
                "content://localhost/C:/dv603/x",
                "content://LocalHost/C:/dv603/x",
                "content://LOCALHOST/x",
                "content://0@localhost/C:/dv603/x",
                "content://10@LocalHost/x",
                "content://localhost:80/x",
                "../x.bin",
                "/x.bin",
                "file:///x.bin",
                "https://auth/x",
                "",
                "content://auth/x\0y",
                "content:foo",
                "content://auth/doc/../other",
                " content://auth/x",
                "content://auth/a\tb",
            ]
            .iter()
            .map(|text| text.to_string()),
        );
        refused.push(long);
        let mut wrong: Vec<String> = Vec::new();
        for uri in &refused {
            let slot = Slot::new();
            let fake = FakeFs::default();
            let run = uri_run_with(&slot, &env, &fake, uri, false, Opener::Opens);
            if run.reply != refused_target() || run.calls != 0 || slot.status(None, 0)["state"] != "none" {
                wrong.push(format!("{:?}: {} after {} opener calls", uri, run.reply, run.calls));
            }
        }
        assert!(wrong.is_empty(), "refuse rows that were not refused before the opener: {wrong:#?}");
    }

    #[test]
    fn r12_every_accept_row_reaches_the_opener() {
        let env = Env::new("r12-accept");
        let accepted = picker_rows(true);
        assert!(!accepted.is_empty(), "the shared fixture holds accept rows");
        let unlisted: Vec<&String> = accepted
            .iter()
            .filter(|uri| uri.to_ascii_lowercase().contains("/tree/") && !TREE_FORM_ROWS.contains(&uri.as_str()))
            .collect();
        assert!(unlisted.is_empty(), "fixture rows naming a tree that TREE_FORM_ROWS lacks: {unlisted:?}");
        let mut wrong: Vec<String> = Vec::new();
        for uri in &accepted {
            let slot = Slot::new();
            let fake = FakeFs::default();
            let run = uri_run_with(&slot, &env, &fake, uri, false, Opener::Opens);
            if TREE_FORM_ROWS.contains(&uri.as_str()) {
                if run.reply != refused_target() || run.calls != 0 {
                    wrong.push(format!("{:?}: tree row not refused: {} after {} opener calls", uri, run.reply, run.calls));
                }
            } else if run.reply["ok"] != true || run.calls != 1 {
                wrong.push(format!("{:?}: {} after {} opener calls", uri, run.reply, run.calls));
            }
        }
        assert!(wrong.is_empty(), "accept rows that did not reach the opener: {wrong:#?}");
    }

    #[test]
    fn r17_exportbusy_and_busy_answer_before_the_opener() {
        let env = Env::new("r17-busy");
        let (slot, fake, gate, token) = writing_job(&env);
        let run = uri_run(&slot, &env, &fake, Opener::Opens);
        assert_eq!(run.reply, json!({ "refused": "exportBusy", "touched": "none" }));
        assert_eq!(run.calls, 0);
        gate.release();
        wait_terminal(&slot, &token);

        let env = Env::new("r17-import");
        let slot = Slot::new();
        let fake = FakeFs::default();
        let first = install_job(&slot, &fake, &env, &fake_abs("out/stale.bin"));
        let run = uri_run_with(&slot, &env, &fake, SAF_URI, true, Opener::Opens);
        assert_eq!(run.reply, json!({ "refused": "busy", "touched": "none" }));
        assert_eq!(run.calls, 0);
        assert_eq!(slot.status(Some(&first), 0)["state"], "open", "a busy refusal leaves the open job");
    }

    #[test]
    fn r17_a_stale_open_path_job_is_aborted_with_its_file_removed_and_staging_cleared() {
        let env = Env::new("r17-stale");
        let fake = FakeFs::default();
        let slot = Slot::new();
        let (stale, out) = job_with_bytes(&slot, &fake, &env);
        stage_piece(&env, &stale, 1, b"left behind");
        let run = uri_run(&slot, &env, &fake, Opener::Opens);
        assert_eq!(run.reply["ok"], true);
        assert_eq!(fake.removed(), vec![out.clone()]);
        assert!(fake.node(&out).is_none());
        assert!(!piece_staging_path(&env.app, &stale, 1).exists());
        assert!(!db_staging_path(&env.app, &stale).exists());
        let token = run.reply["job"].as_str().unwrap();
        assert_ne!(token, stale);
        assert_eq!(slot.status(Some(token), 0)["state"], "open");
    }

    #[test]
    fn r17_a_staging_directory_that_cannot_be_made_refuses_before_the_opener() {
        let env = Env::new("r17-nostage");
        fs::write(env.app.join("derived"), b"not a directory").unwrap();
        let slot = Slot::new();
        let fake = FakeFs::default();
        let run = uri_run(&slot, &env, &fake, Opener::Opens);
        assert_eq!(run.reply, json!({ "refused": "staging", "touched": "none" }));
        assert_eq!(run.calls, 0);
        assert_eq!(slot.status(None, 0)["state"], "none");
    }

    #[test]
    fn r17_an_opener_error_or_panic_answers_open_failed_kept() {
        let env = Env::new("r17-fail");
        for how in [Opener::Fails, Opener::Panics] {
            let slot = Slot::new();
            let fake = FakeFs::default();
            let run = uri_run(&slot, &env, &fake, how);
            assert_eq!(run.reply, json!({ "refused": "open-failed", "touched": "kept" }));
            assert_eq!(run.calls, 1);
            assert_eq!(slot.status(None, 0)["state"], "none");
            // The slot lock is free again after a panicked opener.
            let again = uri_run(&slot, &env, &fake, Opener::Opens);
            assert_eq!(again.reply["ok"], true);
        }
    }

    #[test]
    fn r17_a_non_regular_handle_is_refused_kept_and_dropped_without_a_removal() {
        let env = Env::new("r17-notfile");
        let slot = Slot::new();
        let fake = FakeFs::default();
        let run = uri_run(&slot, &env, &fake, Opener::NonRegular);
        assert_eq!(run.reply, json!({ "refused": "notFile", "touched": "kept" }));
        assert!(run.dropped.load(Ordering::SeqCst), "the handle is gone before the refusal is answered");
        assert!(fake.removed().is_empty());
        assert_eq!(slot.status(None, 0)["state"], "none");
    }

    #[test]
    fn r17_success_holds_a_uri_arm_job_with_no_output_path() {
        let env = Env::new("r17-ok");
        let slot = Slot::new();
        let fake = FakeFs::default();
        let token = uri_job(&slot, &env, &fake);
        let guard = slot.guard();
        let job = guard.as_ref().unwrap();
        assert_eq!(token_text(job.token), token);
        assert_eq!(job.arm, Arm::Uri);
        assert_eq!(job.state, State::Open);
        assert!(job.out_path.as_os_str().is_empty());
        assert!(job.out.is_some());
    }

    #[test]
    fn r17_close_of_an_empty_uri_job_drops_the_handle_before_it_answers_released() {
        let env = Env::new("r17-close");
        let slot = Slot::new();
        let fake = FakeFs::default();
        let run = uri_run(&slot, &env, &fake, Opener::Opens);
        let token = run.reply["job"].as_str().unwrap().to_string();
        assert!(!run.dropped.load(Ordering::SeqCst));
        assert_eq!(slot.close(&token), json!({ "ok": true, "closed": "released" }));
        assert!(run.dropped.load(Ordering::SeqCst), "no descriptor outlives the hand-over");
        assert!(fake.removed().is_empty());
    }

    #[test]
    fn r18_an_aborted_uri_job_is_kept_with_or_without_bytes_and_never_removes() {
        let env = Env::new("r18-abort");
        let fake = FakeFs::default();
        let slot = Slot::new();
        let token = uri_job(&slot, &env, &fake);
        assert_eq!(slot.abort(&token), json!({ "ok": true, "file": "kept" }));
        assert!(fake.removed().is_empty());

        let token = uri_job(&slot, &env, &fake);
        seal_ok(&slot, &env, &token);
        stage_piece(&env, &token, 0, &frame(b"a.txt", b"hello"));
        assert_eq!(slot.take(&token, 0)["ok"], true);
        // Where the job's output path is empty, a node that names the held file would pass the removal fence, so a URI
        // arm that removed would show here.
        let (kind, id, len) = fake.node(&fake_abs("uri-doc")).unwrap();
        fake.set_node(Path::new(""), kind, id, len);
        assert_eq!(slot.abort(&token), json!({ "ok": true, "file": "kept" }));
        assert!(fake.removed().is_empty());
        assert!(fake.node(&fake_abs("uri-doc")).is_some());
    }

    #[test]
    fn r18_a_stale_uri_job_replaced_by_the_next_open_is_not_removed() {
        let env = Env::new("r18-stale");
        let fake = FakeFs::default();
        let slot = Slot::new();
        let token = uri_job(&slot, &env, &fake);
        seal_ok(&slot, &env, &token);
        let next = uri_job(&slot, &env, &fake);
        assert_ne!(next, token);
        assert!(fake.removed().is_empty());
    }

    fn uri_failure(spec: FakeAssetSpec) -> (Value, FakeFs) {
        let env = Env::new("r18-fail");
        let fake = FakeFs::default();
        fake.add_asset(asset_path(&env, "assets/one.bin"), spec);
        let slot = Arc::new(Slot::new());
        let token = uri_job(&slot, &env, &fake);
        seal_ok(&slot, &env, &token);
        assert_eq!(slot.keys(&token, keys_of(&["assets/one.bin"]))["ok"], true);
        assert_eq!(start_with(&slot, &token)["ok"], true);
        (wait_terminal(&slot, &token), fake)
    }

    #[test]
    fn r18_a_uri_failure_after_bytes_is_kept_and_removes_nothing() {
        let (status, fake) =
            uri_failure(FakeAssetSpec { mode: ReadMode::ShortAt(2), ..FakeAssetSpec::file(b"0123") });
        assert_eq!(status["state"], "changed");
        assert!(status["bytesWritten"].as_u64().unwrap() > 0);
        assert_eq!(status["file"], "kept");
        assert!(fake.removed().is_empty());
    }

    #[test]
    fn r18_a_uri_failure_with_zero_bytes_is_kept_not_untouched() {
        let spec = FakeAssetSpec { reported_len: u64::from(u32::MAX) + 1, ..FakeAssetSpec::file(b"") };
        let (status, fake) = uri_failure(spec);
        assert_eq!(status["state"], "tooLarge");
        assert_eq!(status["bytesWritten"], 0);
        assert_eq!(status["file"], "kept");
        assert!(fake.removed().is_empty());
    }

    #[test]
    fn r18_a_terminal_uri_job_releases_with_its_recorded_kept_outcome() {
        let env = Env::new("r18-terminal");
        let fake = FakeFs::default();
        fake.add_asset(asset_path(&env, "assets/one.bin"), FakeAssetSpec { mode: ReadMode::ShortAt(1), ..FakeAssetSpec::file(b"abc") });
        let slot = Arc::new(Slot::new());
        let token = uri_job(&slot, &env, &fake);
        seal_ok(&slot, &env, &token);
        slot.keys(&token, keys_of(&["assets/one.bin"]));
        start_with(&slot, &token);
        wait_terminal(&slot, &token);
        assert_eq!(slot.abort(&token), json!({ "ok": true, "file": "kept" }));
        assert!(fake.removed().is_empty());
    }

    #[test]
    fn r18_a_full_uri_job_writes_the_same_bytes_as_a_path_job() {
        let env = Env::new("r18-same");
        put_asset(&env, "assets/aa.png", b"first asset");
        put_asset(&env, "assets/sub/bb.webp", &[5u8; 3000]);
        let db = db_frame(b"the sealed database body");
        let pieces = vec![frame(b"inlays/one", &[1u8; 50]), frame(b"stub", &[9u8; 300])];
        let keys = keys_of(&["assets/aa.png", "assets/gone.png", "assets/sub/bb.webp"]);
        let (path_bytes, path_status) = export_through_core_for_golden(&env.app, &env.out("path.bin"), &db, &pieces, &keys);
        assert_eq!(path_status["state"], "done");

        let slot = Arc::new(Slot::new());
        let uri_path = env.out("uri.bin");
        let context = OpenContext { app_data: &env.app, app_roots: &[], import_held: false };
        let target = uri_path.clone();
        let reply = open_uri_with(
            &slot,
            SAF_URI,
            OWN,
            &context,
            move |_| RealFs.open_out(&target),
            Arc::new(RealFs),
        );
        assert_eq!(reply["ok"], true, "open refused: {}", reply);
        let token = reply["job"].as_str().unwrap().to_string();
        stage_db(&env, &token, &db);
        assert_eq!(slot.seal(&token)["ok"], true);
        for (n, piece) in pieces.iter().enumerate() {
            stage_piece(&env, &token, n as u64, piece);
            assert_eq!(slot.take(&token, n as u64)["ok"], true);
        }
        assert_eq!(slot.keys(&token, keys.clone())["ok"], true);
        assert_eq!(start_with(&slot, &token)["ok"], true);
        let status = wait_terminal(&slot, &token);
        assert_eq!(status["state"], "done");
        assert_eq!(status["missing"], 1);
        assert_eq!(fs::read(&uri_path).unwrap(), path_bytes);
        assert_eq!(slot.close(&token)["closed"], "released");
        assert!(uri_path.exists(), "a URI job never removes its document");
    }

    /// A counting `after` around `inner`.
    fn counted(inner: Box<dyn OutFile>, count: &Arc<AtomicUsize>) -> Box<dyn OutFile> {
        let count = count.clone();
        Box::new(ReportSizeOnClose::new(
            inner,
            Box::new(move || {
                count.fetch_add(1, Ordering::SeqCst);
            }),
        ))
    }

    /// A fake output that logs its own close.
    struct ClosingOut {
        log: Arc<Mutex<Vec<&'static str>>>,
    }

    impl OutFile for ClosingOut {
        fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
            Ok(buf.len())
        }

        fn stat(&self) -> io::Result<Stat> {
            Err(io::Error::new(io::ErrorKind::Other, "no stat"))
        }

        fn sync_all(&self) -> io::Result<()> {
            Ok(())
        }
    }

    impl Drop for ClosingOut {
        fn drop(&mut self) {
            self.log.lock().unwrap().push("closed");
        }
    }

    fn open_counted_uri(slot: &Slot, env: &Env, target: PathBuf, count: &Arc<AtomicUsize>) -> String {
        let context = OpenContext { app_data: &env.app, app_roots: &[], import_held: false };
        let count = count.clone();
        let reply = open_uri_with(
            slot,
            SAF_URI,
            OWN,
            &context,
            move |_| Ok(counted(RealFs.open_out(&target)?, &count)),
            Arc::new(RealFs),
        );
        assert_eq!(reply["ok"], true, "open refused: {}", reply);
        reply["job"].as_str().unwrap().to_string()
    }

    // The reopen that makes the provider record the real size runs once, after the writer's descriptor is closed with
    // every byte on disk, and before the terminal state is published.
    #[test]
    fn f1405_the_reopen_runs_once_after_the_last_byte_and_before_done_is_published() {
        let env = Env::new("f1405-done");
        let slot = Arc::new(Slot::new());
        let target = env.out("t.bin");
        let seen: Arc<Mutex<Vec<(u64, Value)>>> = Arc::new(Mutex::new(Vec::new()));
        let context = OpenContext { app_data: &env.app, app_roots: &[], import_held: false };
        let (probe_slot, probe_seen, probe_path) = (slot.clone(), seen.clone(), target.clone());
        let reply = open_uri_with(
            &slot,
            SAF_URI,
            OWN,
            &context,
            move |_| {
                let after = move || {
                    let len = fs::metadata(&probe_path).unwrap().len();
                    probe_seen.lock().unwrap().push((len, probe_slot.status(None, 0)));
                };
                Ok(Box::new(ReportSizeOnClose::new(RealFs.open_out(&target)?, Box::new(after))) as Box<dyn OutFile>)
            },
            Arc::new(RealFs),
        );
        assert_eq!(reply["ok"], true, "open refused: {}", reply);
        let token = reply["job"].as_str().unwrap().to_string();
        stage_db(&env, &token, &db_frame(b"the sealed database body"));
        assert_eq!(slot.seal(&token)["ok"], true);
        assert_eq!(start_with(&slot, &token)["ok"], true);
        let status = wait_terminal(&slot, &token);
        assert_eq!(status["state"], "done");
        let seen = seen.lock().unwrap();
        assert_eq!(seen.len(), 1, "the reopen runs exactly once");
        let (len, at_reopen) = &seen[0];
        let final_len = fs::metadata(env.out("t.bin")).unwrap().len();
        assert_eq!(*len, final_len, "every byte is on disk when the reopen runs");
        assert_eq!(*len, status["bytesWritten"].as_u64().unwrap());
        assert_ne!(at_reopen["state"], "done", "the page cannot see done before the reopen has run");
    }

    // The inner descriptor is closed before `after` starts, and a panicking `after` never escapes the drop.
    #[test]
    fn f1405_the_inner_handle_closes_before_after_and_a_panic_in_after_is_contained() {
        let log = Arc::new(Mutex::new(Vec::new()));
        let after_log = log.clone();
        let out = ReportSizeOnClose::new(
            Box::new(ClosingOut { log: log.clone() }),
            Box::new(move || after_log.lock().unwrap().push("after")),
        );
        drop(out);
        assert_eq!(*log.lock().unwrap(), vec!["closed", "after"]);

        let panicking = ReportSizeOnClose::new(Box::new(ClosingOut { log: log.clone() }), Box::new(|| panic!("provider gone")));
        drop(panicking);
        assert_eq!(log.lock().unwrap().last(), Some(&"closed"), "the drop returned after the panic");
    }

    // A document handed to the page and then dropped without a copy still gets its reopen exactly once, on an
    // abort and on the notFile refusal.
    #[test]
    fn f1405_an_aborted_job_and_a_notfile_refusal_each_run_the_reopen_once() {
        let env = Env::new("f1405-abort");
        let slot = Slot::new();
        let count = Arc::new(AtomicUsize::new(0));
        let token = open_counted_uri(&slot, &env, env.out("a.bin"), &count);
        assert_eq!(count.load(Ordering::SeqCst), 0, "an open job holds the document");
        assert_eq!(slot.abort(&token), json!({ "ok": true, "file": "kept" }));
        assert_eq!(count.load(Ordering::SeqCst), 1);

        let fake = FakeFs::default();
        let refused_count = Arc::new(AtomicUsize::new(0));
        let context = OpenContext { app_data: &env.app, app_roots: &[], import_held: false };
        let (opener_fs, opener_count) = (fake.clone(), refused_count.clone());
        let reply = open_uri_with(
            &slot,
            SAF_URI,
            OWN,
            &context,
            move |_| {
                let inner = opener_fs.open_out(&fake_abs("uri-doc"))?;
                let tracked = TrackedOut { inner, kind: Some(Kind::Other), dropped: Arc::new(AtomicBool::new(false)) };
                Ok(counted(Box::new(tracked), &opener_count))
            },
            Arc::new(fake.clone()),
        );
        assert_eq!(reply, json!({ "refused": "notFile", "touched": "kept" }));
        assert_eq!(refused_count.load(Ordering::SeqCst), 1);
    }

    // -----------------------------------------------------------------------
    // C: the keep-alive reader (`active_bytes`)
    //
    // No test can hang: every holder of the slot lock releases itself after
    // HOLD_BOUND, which exceeds every RECV_BOUND, and every reader call that can
    // race a held lock runs on its own thread whose result main receives with a
    // timeout. A reader that takes the lock fails by timeout instead.
    // -----------------------------------------------------------------------

    use std::sync::mpsc;

    const HOLD_BOUND: Duration = Duration::from_secs(10);
    const RECV_BOUND: Duration = Duration::from_secs(2);

    struct Holder {
        held: mpsc::Receiver<()>,
        release: mpsc::Sender<()>,
        thread: std::thread::JoinHandle<()>,
    }

    impl Holder {
        /// Holds the slot lock until `finish`, or until HOLD_BOUND at the latest.
        fn start(slot: &Arc<Slot>) -> Holder {
            let (held_tx, held) = mpsc::channel();
            let (release, release_rx) = mpsc::channel::<()>();
            let for_holder = slot.clone();
            let thread = std::thread::spawn(move || {
                let _guard = for_holder.guard();
                let _ = held_tx.send(());
                let _ = release_rx.recv_timeout(HOLD_BOUND);
            });
            let holder = Holder { held, release, thread };
            holder.held.recv_timeout(RECV_BOUND).expect("the holder did not take the slot lock");
            holder
        }

        fn finish(self) {
            let _ = self.release.send(());
            self.thread.join().unwrap();
        }
    }

    /// One `active_bytes` call on its own thread.
    fn read_on_thread(slot: &Arc<Slot>) -> (mpsc::Receiver<i64>, std::thread::JoinHandle<()>) {
        let (tx, rx) = mpsc::channel();
        let for_reader = slot.clone();
        let thread = std::thread::spawn(move || {
            let _ = tx.send(for_reader.active_bytes());
        });
        (rx, thread)
    }

    fn wait_active(slot: &Slot, want: i64) {
        let started = Instant::now();
        while slot.active_bytes() != want {
            assert!(started.elapsed() < Duration::from_secs(10), "active_bytes stayed {} (wanted {})", slot.active_bytes(), want);
            std::thread::sleep(Duration::from_millis(2));
        }
    }

    /// A started job blocked on its gated asset read, after one piece was
    /// taken. The count is what the output holds once the entry header of the
    /// gated asset is written, which precedes the read.
    struct GatedExport {
        slot: Arc<Slot>,
        gate: Arc<Gate>,
        token: String,
        header_end: i64,
        piece_end: i64,
        dropped: Arc<AtomicBool>,
    }

    fn gated_export(name: &str) -> GatedExport {
        let env = Env::new(name);
        let fake = FakeFs::default();
        let gate = Gate::new();
        fake.add_asset(asset_path(&env, "assets/slow.bin"), FakeAssetSpec { gate: Some(gate.clone()), ..FakeAssetSpec::file(b"abc") });
        let slot = Arc::new(Slot::new());
        let token = install_job(&slot, &fake, &env, &fake_abs("out/export.bin"));
        let dropped = Arc::new(AtomicBool::new(false));
        if let Some(job) = slot.guard().as_mut() {
            if let Some(inner) = job.out.take() {
                job.out = Some(Box::new(TrackedOut { inner, kind: None, dropped: dropped.clone() }));
            }
        }
        seal_ok(&slot, &env, &token);
        stage_piece(&env, &token, 0, &frame(b"a.txt", b"hello"));
        assert_eq!(slot.take(&token, 0)["ok"], true);
        assert_eq!(slot.keys(&token, keys_of(&["assets/slow.bin"]))["ok"], true);
        let piece_end = slot.progress.bytes.load(Ordering::SeqCst) as i64;
        assert!(piece_end > 0);
        assert_eq!(start_with(&slot, &token)["ok"], true);
        let header_end = piece_end + entry_header("assets/slow.bin", 3).len() as i64;
        GatedExport { slot, gate, token, header_end, piece_end, dropped }
    }

    #[test]
    fn c1_no_job_and_an_open_job_with_bytes_read_minus_one() {
        assert_eq!(Slot::new().active_bytes(), -1);
        let env = Env::new("c1");
        let fake = FakeFs::default();
        let slot = Slot::new();
        let (token, _out) = job_with_bytes(&slot, &fake, &env);
        assert_eq!(slot.status(Some(&token), 0)["state"], "open");
        assert!(slot.progress.bytes.load(Ordering::SeqCst) > 0);
        assert_eq!(slot.active_bytes(), -1);
    }

    #[test]
    fn c2_a_writing_job_reads_its_output_bytes_and_ends_at_minus_one() {
        let run = gated_export("c2");
        wait_active(&run.slot, run.header_end);
        assert!(run.header_end > run.piece_end);
        assert_eq!(run.slot.status(Some(&run.token), 0)["bytesWritten"], run.header_end);
        run.gate.release();
        let status = wait_terminal(&run.slot, &run.token);
        assert_eq!(status["state"], "done");
        assert_eq!(run.slot.active_bytes(), -1);
    }

    #[test]
    fn c3_the_reader_answers_while_another_thread_holds_the_slot_lock() {
        let run = gated_export("c3");
        wait_active(&run.slot, run.header_end);
        let holder = Holder::start(&run.slot);
        let (rx, reader) = read_on_thread(&run.slot);
        let got = rx.recv_timeout(RECV_BOUND);
        holder.finish();
        reader.join().unwrap();
        run.gate.release();
        wait_terminal(&run.slot, &run.token);
        assert_eq!(got, Ok(run.header_end), "the reader waited for the slot lock");
    }

    #[test]
    fn c4_the_reader_answers_minus_one_while_another_thread_holds_the_slot_lock() {
        let slot = Arc::new(Slot::new());
        let holder = Holder::start(&slot);
        let (rx, reader) = read_on_thread(&slot);
        let got = rx.recv_timeout(RECV_BOUND);
        holder.finish();
        reader.join().unwrap();
        assert_eq!(got, Ok(-1), "the reader waited for the slot lock");
    }

    #[test]
    fn c5_every_terminal_state_reads_minus_one_once_status_shows_it() {
        let env = Env::new("c5-done");
        let fake = FakeFs::default();
        let slot = Arc::new(Slot::new());
        let token = sealed_fake_job(&slot, &fake, &env, &[]);
        assert_eq!(start_with(&slot, &token)["ok"], true);
        assert_eq!(wait_terminal(&slot, &token)["state"], "done");
        assert_eq!(slot.active_bytes(), -1);

        let env = Env::new("c5-failed");
        let fake = FakeFs::default();
        *lock(&fake.0.out_limit) = Some(20);
        fake.add_asset(asset_path(&env, "assets/big.bin"), FakeAssetSpec::file(&[3u8; 64]));
        let slot = Arc::new(Slot::new());
        let token = sealed_fake_job(&slot, &fake, &env, &["assets/big.bin"]);
        assert_eq!(start_with(&slot, &token)["ok"], true);
        assert_eq!(wait_terminal(&slot, &token)["state"], "failed");
        assert_eq!(slot.active_bytes(), -1);

        let cases = vec![
            ("changed", "changed", FakeAssetSpec { mode: ReadMode::ShortAt(2), ..FakeAssetSpec::file(b"0123") }),
            ("toolarge", "tooLarge", FakeAssetSpec { reported_len: u64::from(u32::MAX) + 1, ..FakeAssetSpec::file(b"") }),
        ];
        for (label, state, spec) in cases {
            let env = Env::new(&format!("c5-{}", label));
            let fake = FakeFs::default();
            fake.add_asset(asset_path(&env, "assets/one.bin"), spec);
            let slot = Arc::new(Slot::new());
            let token = sealed_fake_job(&slot, &fake, &env, &["assets/one.bin"]);
            assert_eq!(start_with(&slot, &token)["ok"], true);
            assert_eq!(wait_terminal(&slot, &token)["state"], state, "{}", label);
            assert_eq!(slot.active_bytes(), -1, "{}", label);
        }
    }

    #[test]
    fn c6_the_flag_stays_set_until_the_terminal_state_is_stored() {
        let run = gated_export("c6");
        wait_active(&run.slot, run.header_end);
        // With the lock held the copy thread can finish, sync and drop its output,
        // but not store the terminal state.
        let holder = Holder::start(&run.slot);
        let (tx, rx) = mpsc::channel::<i64>();
        let stop = Arc::new(AtomicBool::new(false));
        let sampler = {
            let (slot, stop) = (run.slot.clone(), stop.clone());
            std::thread::spawn(move || {
                while !stop.load(Ordering::SeqCst) {
                    if tx.send(slot.active_bytes()).is_err() {
                        break;
                    }
                    std::thread::sleep(Duration::from_millis(2));
                }
            })
        };
        run.gate.release();
        let mut failure: Option<String> = None;
        let mut check = |sample: Result<i64, mpsc::RecvTimeoutError>| match sample {
            Ok(value) if value >= 0 => {}
            Ok(value) => failure = failure.take().or(Some(format!("the flag cleared early: {}", value))),
            Err(_) => failure = failure.take().or(Some("no sample arrived".to_string())),
        };
        let started = Instant::now();
        while !run.dropped.load(Ordering::SeqCst) && started.elapsed() < Duration::from_secs(5) {
            check(rx.recv_timeout(RECV_BOUND));
        }
        let dropped = run.dropped.load(Ordering::SeqCst);
        let window = Instant::now();
        while window.elapsed() < Duration::from_millis(300) {
            check(rx.recv_timeout(RECV_BOUND));
        }
        stop.store(true, Ordering::SeqCst);
        holder.finish();
        sampler.join().unwrap();
        assert!(dropped, "the output was not dropped within 5 s");
        assert_eq!(failure, None);
        wait_active(&run.slot, -1);
        assert_eq!(run.slot.status(Some(&run.token), 0)["state"], "done");
    }

    #[test]
    fn c7_a_panic_after_the_copy_still_clears_the_flag() {
        let env = Env::new("c7");
        let fake = FakeFs::default();
        fake.0.sync_panics.store(true, Ordering::SeqCst);
        let slot = Arc::new(Slot::new());
        let token = sealed_fake_job(&slot, &fake, &env, &[]);
        assert_eq!(start_with(&slot, &token)["ok"], true);
        wait_active(&slot, -1);
        assert_eq!(fake.0.syncs.load(Ordering::SeqCst), 1);
        let status = wait_ended(&slot, &token);
        assert_eq!(status["state"], "failed");
        assert_eq!(status["reason"], "internal");
    }

    /// The job's state once it left `open` and `writing`, within a short bound.
    fn wait_ended(slot: &Slot, token: &str) -> Value {
        let started = Instant::now();
        loop {
            let status = slot.status(Some(token), 0);
            let state = status["state"].as_str().unwrap().to_string();
            if !matches!(state.as_str(), "open" | "writing") {
                return status;
            }
            assert!(started.elapsed() < Duration::from_secs(5), "the job did not end: {}", state);
            std::thread::sleep(Duration::from_millis(2));
        }
    }

    /// An output whose drop panics once, outside an unwind.
    struct PanicOnDropOut {
        inner: Box<dyn OutFile>,
    }

    impl OutFile for PanicOnDropOut {
        fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
            self.inner.write(buf)
        }

        fn stat(&self) -> io::Result<Stat> {
            self.inner.stat()
        }

        fn sync_all(&self) -> io::Result<()> {
            self.inner.sync_all()
        }
    }

    impl Drop for PanicOnDropOut {
        fn drop(&mut self) {
            if !std::thread::panicking() {
                panic!("drop refused by panic");
            }
        }
    }

    #[test]
    fn r19a_a_sync_panic_on_the_path_arm_ends_failed_internal_and_removes_under_the_fence() {
        let env = Env::new("r19a");
        let fake = FakeFs::default();
        fake.0.sync_panics.store(true, Ordering::SeqCst);
        let slot = Arc::new(Slot::new());
        let token = sealed_fake_job(&slot, &fake, &env, &[]);
        assert_eq!(start_with(&slot, &token)["ok"], true);
        let status = wait_ended(&slot, &token);
        assert_eq!(status["state"], "failed");
        assert_eq!(status["reason"], "internal");
        assert_eq!(status["synced"], Value::Null);
        assert_eq!(status["file"], "removed");
        assert_eq!(fake.removed(), vec![fake_abs("out/export.bin")]);
        wait_active(&slot, -1);
        assert_eq!(slot.close(&token)["closed"], "released");
    }

    #[test]
    fn r19b_a_sync_panic_on_the_uri_arm_keeps_the_document_and_never_reaches_the_fence() {
        let env = Env::new("r19b");
        let fake = FakeFs::default();
        let slot = Arc::new(Slot::new());
        let token = uri_job(&slot, &env, &fake);
        seal_ok(&slot, &env, &token);
        fake.0.sync_panics.store(true, Ordering::SeqCst);
        let before = fake.0.lstats.load(Ordering::SeqCst);
        assert_eq!(start_with(&slot, &token)["ok"], true);
        let status = wait_ended(&slot, &token);
        assert_eq!(status["state"], "failed");
        assert_eq!(status["reason"], "internal");
        assert_eq!(status["file"], "kept");
        assert!(fake.removed().is_empty());
        assert_eq!(fake.0.lstats.load(Ordering::SeqCst), before, "the fence ran on the URI arm");
        wait_active(&slot, -1);
    }

    #[test]
    fn r19c_a_stat_panic_in_the_size_check_ends_failed_internal_and_keeps_the_file() {
        let env = Env::new("r19c");
        let fake = FakeFs::default();
        let slot = Arc::new(Slot::new());
        let token = sealed_fake_job(&slot, &fake, &env, &[]);
        fake.0.stat_panics.store(true, Ordering::SeqCst);
        assert_eq!(start_with(&slot, &token)["ok"], true);
        let status = wait_ended(&slot, &token);
        assert_eq!(status["state"], "failed");
        assert_eq!(status["reason"], "internal");
        assert_eq!(status["synced"], true);
        assert_eq!(status["file"], "kept");
        assert!(fake.removed().is_empty());
        wait_active(&slot, -1);
    }

    #[test]
    fn r19d_a_removal_panic_after_a_sync_panic_keeps_the_file() {
        let env = Env::new("r19d");
        let fake = FakeFs::default();
        fake.0.sync_panics.store(true, Ordering::SeqCst);
        fake.0.remove_panics.store(true, Ordering::SeqCst);
        let slot = Arc::new(Slot::new());
        let token = sealed_fake_job(&slot, &fake, &env, &[]);
        assert_eq!(start_with(&slot, &token)["ok"], true);
        let status = wait_ended(&slot, &token);
        assert_eq!(status["state"], "failed");
        assert_eq!(status["reason"], "internal");
        assert_eq!(status["file"], "kept");
        assert!(fake.removed().is_empty());
        assert!(fake.node(&fake_abs("out/export.bin")).is_some());
        wait_active(&slot, -1);
    }

    #[test]
    fn r19e_a_drop_panic_after_a_clean_copy_keeps_the_done_state() {
        let env = Env::new("r19e");
        let fake = FakeFs::default();
        let slot = Arc::new(Slot::new());
        let token = install_job(&slot, &fake, &env, &fake_abs("out/export.bin"));
        seal_ok(&slot, &env, &token);
        if let Some(job) = slot.guard().as_mut() {
            if let Some(inner) = job.out.take() {
                job.out = Some(Box::new(PanicOnDropOut { inner }));
            }
        }
        assert_eq!(start_with(&slot, &token)["ok"], true);
        let status = wait_ended(&slot, &token);
        assert_eq!(status["state"], "done");
        assert_eq!(status["file"], "untouched");
        assert!(fake.removed().is_empty());
        wait_active(&slot, -1);
        assert_eq!(slot.active_bytes(), -1);
    }

    type Body = Box<dyn FnOnce() + Send + 'static>;

    /// A spawner that keeps the body instead of running it, and the place it is kept.
    fn deferring() -> (Arc<Mutex<Option<Body>>>, impl FnOnce(Body) -> io::Result<()>) {
        let held: Arc<Mutex<Option<Body>>> = Arc::new(Mutex::new(None));
        let keep = held.clone();
        (held, move |body| {
            *lock(&keep) = Some(body);
            Ok(())
        })
    }

    fn run_held(held: &Arc<Mutex<Option<Body>>>) {
        let body = lock(held).take().expect("the spawner kept a body");
        body();
    }

    #[test]
    fn r20_a_refused_spawn_answers_spawn_and_leaves_the_job_open_and_untouched() {
        let env = Env::new("r20");
        let fake = FakeFs::default();
        let slot = Arc::new(Slot::new());
        let (token, _out) = job_with_bytes(&slot, &fake, &env);
        slot.keys(&token, keys_of(&[]));
        let reply = start_with_spawner(&slot, &token, |_body| Err(io::Error::other("no thread")));
        assert_eq!(reply, json!({ "error": "spawn" }));
        assert_eq!(slot.status(Some(&token), 0)["state"], "open");
        assert_eq!(slot.active_bytes(), -1);
        // The handles stayed in the job: the same job starts again with the real spawner.
        assert_eq!(start_with(&slot, &token)["ok"], true);
        assert_eq!(wait_ended(&slot, &token)["state"], "done");
    }

    #[test]
    fn r20_a_refused_spawn_leaves_the_output_for_the_abort_to_remove() {
        let env = Env::new("r20-abort");
        let fake = FakeFs::default();
        let slot = Arc::new(Slot::new());
        let (token, out) = job_with_bytes(&slot, &fake, &env);
        let reply = start_with_spawner(&slot, &token, |_body| Err(io::Error::other("no thread")));
        assert_eq!(reply, json!({ "error": "spawn" }));
        stage_piece(&env, &token, 5, b"stray");
        assert_eq!(slot.abort(&token), json!({ "ok": true, "file": "removed" }));
        assert_eq!(fake.removed(), vec![out]);
        assert!(!piece_staging_path(&env.app, &token, 5).exists());
        assert_eq!(slot.status(Some(&token), 0), no_job());
    }

    #[test]
    fn r20b_a_deferred_spawn_is_writing_with_the_flag_set_and_ends_done_when_the_body_runs() {
        let env = Env::new("r20b");
        let fake = FakeFs::default();
        let slot = Arc::new(Slot::new());
        let token = sealed_fake_job(&slot, &fake, &env, &[]);
        let (held, spawner) = deferring();
        assert_eq!(start_with_spawner(&slot, &token, spawner)["ok"], true);
        assert_eq!(slot.status(Some(&token), 0)["state"], "writing");
        assert!(slot.active_bytes() >= 0);
        run_held(&held);
        assert_eq!(wait_ended(&slot, &token)["state"], "done");
        assert_eq!(slot.active_bytes(), -1);
    }

    #[test]
    fn r20c_a_body_that_finds_no_job_to_copy_clears_the_flag_and_changes_nothing() {
        let env = Env::new("r20c-none");
        let fake = FakeFs::default();
        let slot = Arc::new(Slot::new());
        let token = sealed_fake_job(&slot, &fake, &env, &[]);
        let (held, spawner) = deferring();
        assert_eq!(start_with_spawner(&slot, &token, spawner)["ok"], true);
        *slot.guard() = None;
        run_held(&held);
        assert_eq!(slot.active_bytes(), -1);
        assert!(slot.guard().is_none());
    }

    #[test]
    fn r20c_a_writing_job_without_an_output_ends_failed_internal_kept_and_clears_the_flag() {
        let env = Env::new("r20c-out");
        let fake = FakeFs::default();
        let slot = Arc::new(Slot::new());
        let token = sealed_fake_job(&slot, &fake, &env, &[]);
        let (held, spawner) = deferring();
        assert_eq!(start_with_spawner(&slot, &token, spawner)["ok"], true);
        if let Some(job) = slot.guard().as_mut() {
            job.out = None;
        }
        run_held(&held);
        let status = slot.status(Some(&token), 0);
        assert_eq!(status["state"], "failed");
        assert_eq!(status["reason"], "internal");
        assert_eq!(status["file"], "kept");
        assert!(fake.removed().is_empty());
        assert_eq!(slot.active_bytes(), -1);
    }

    #[test]
    fn r20d_a_writing_job_without_its_database_handle_drops_the_output_and_removes_it_under_the_fence() {
        let env = Env::new("r20d");
        let fake = FakeFs::default();
        let slot = Arc::new(Slot::new());
        let token = sealed_fake_job(&slot, &fake, &env, &[]);
        let (held, spawner) = deferring();
        assert_eq!(start_with_spawner(&slot, &token, spawner)["ok"], true);
        if let Some(job) = slot.guard().as_mut() {
            job.sealed = None;
        }
        run_held(&held);
        let status = slot.status(Some(&token), 0);
        assert_eq!(status["state"], "failed");
        assert_eq!(status["reason"], "internal");
        assert_eq!(status["file"], "removed");
        assert_eq!(fake.removed(), vec![fake_abs("out/export.bin")]);
        assert_eq!(slot.active_bytes(), -1);
        assert!(slot.guard().as_ref().is_some_and(|job| job.out.is_none()));
    }

    #[test]
    fn r20d_the_uri_arm_without_its_database_handle_keeps_the_document_and_never_reaches_the_fence() {
        let env = Env::new("r20d-uri");
        let fake = FakeFs::default();
        let slot = Arc::new(Slot::new());
        let token = uri_job(&slot, &env, &fake);
        seal_ok(&slot, &env, &token);
        let (held, spawner) = deferring();
        assert_eq!(start_with_spawner(&slot, &token, spawner)["ok"], true);
        if let Some(job) = slot.guard().as_mut() {
            job.sealed = None;
        }
        let before = fake.0.lstats.load(Ordering::SeqCst);
        run_held(&held);
        let status = slot.status(Some(&token), 0);
        assert_eq!(status["state"], "failed");
        assert_eq!(status["file"], "kept");
        assert!(fake.removed().is_empty());
        assert_eq!(fake.0.lstats.load(Ordering::SeqCst), before);
        assert_eq!(slot.active_bytes(), -1);
    }

    #[test]
    fn r20e_a_body_that_finds_another_writing_job_leaves_the_flag_to_that_job() {
        let env = Env::new("r20e");
        let fake = FakeFs::default();
        let slot = Arc::new(Slot::new());
        let token = sealed_fake_job(&slot, &fake, &env, &[]);
        let (held, spawner) = deferring();
        assert_eq!(start_with_spawner(&slot, &token, spawner)["ok"], true);
        if let Some(job) = slot.guard().as_mut() {
            job.token ^= 1;
        }
        run_held(&held);
        assert!(slot.active_bytes() >= 0);
        assert_eq!(slot.guard().as_ref().map(|job| job.state), Some(State::Writing));
    }

    #[test]
    fn c8_the_process_reader_reads_minus_one_without_a_job() {
        assert_eq!(active_bytes(), -1);
    }
}
