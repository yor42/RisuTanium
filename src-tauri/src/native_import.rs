//! The native copy of a `.bin` backup's assets (#1033). The page picks a backup;
//! this module opens it read-only (a `content://` URI of another app), lists the
//! entry headers, and, once the page has sent its plan, copies every planned asset
//! entry into `<app data>/assets/` on its own thread. The asset bytes never cross
//! the invoke bridge: only names, a few small samples, counts and reasons do.
//!
//! The container framing is the one `backupContainer.ts` reads: per entry a u32
//! little-endian name length, the name, a u32 little-endian data length and the
//! body. Every length read from the file is untrusted: all arithmetic is checked
//! and a bad value ends the page with `truncated` or `overBound`, never a panic.
//!
//! One job per process lives in a `Slot`. States only move forward: `opened`,
//! `listed`, `planned`, `copying`, then one terminal state (`done`, `changed`,
//! `sourceRead`, `failed`). A copy ends only at a terminal state; there is no
//! stop between files. The sources and the file system are reached through two
//! seams (`RangeSource`, `FileOps`) so every rule runs on the host in tests.
//!
//! Writes go through `asset_batch::prepare_put` and `ungated_write_refusal`, so
//! every target is an `assets/` key that passes the creatable rules. A target is
//! old, absent or complete: bytes go to a `risu-write-<hex>.tmp` in the target's
//! directory, are flushed and renamed. Directories are flushed before `done`.
//!
//! Where the platform can commit a whole file system at once (`FileOps::sync_fs`,
//! Android API 28 and later), a target that is absent and alone in its fold group
//! skips its own flush: its temp waits in a batch and gets its final name only
//! after one commit of the file system covers it. A final name written by the
//! copy therefore holds committed bytes or is absent.

use crate::asset_batch::{
    lock, prepare_put, write_one_streamed, write_temp_streamed, DirState, StreamedFailure, TempFlush,
};
use crate::durable_write::{rename_with_retry, FileOps, FsCommitFd, RealOps};
use crate::native_measure::{self as measure, Stage};
use crate::native_paths::{path_text_refusal, under_root_by};
use crate::store2_gate::ungated_write_refusal;
use base64::{engine::general_purpose, Engine as _};
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::hash_map::RandomState;
use std::collections::{BTreeSet, HashMap, HashSet};
use std::fs;
use std::hash::{BuildHasher, Hasher};
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, OnceLock};

/// The size of the pieces a body is read and written in.
const PIECE_BYTES: usize = 1024 * 1024;
/// The longest name this module lists; a longer one answers `overBound`.
const MAX_NAME_BYTES: usize = 64 * 1024;
/// Header bytes around the longest name: both length fields and the name.
const MAX_HEADER_BYTES: usize = 8 + MAX_NAME_BYTES;
const LIST_PAGE_ENTRIES: usize = 4096;
const LIST_PAGE_NAME_BYTES: usize = 1024 * 1024;
/// The window the header walk reads the source in.
const LIST_WINDOW_BYTES: usize = 256 * 1024;
const MAX_SAMPLES: usize = 8;
const SAMPLE_BYTES: u64 = 4096;
const MAX_KEY_BYTES: usize = 4096;
/// Entries between two size re-checks of the source.
const FSTAT_EVERY: u64 = 256;
/// Bytes the memory bound counts per listed entry.
const LISTED_ENTRY_BYTES: u64 = 24;
/// Bytes counted per plan entry besides its key: 20 for the entry's own
/// overhead plus 16 reserved for its possible invalid record, which is a fixed
/// `(u32 ordinal, u32 reason index)` of 8 bytes and doubled for the growth
/// slack of the record vector. The reserve is charged at `plan` time, so the
/// invalid list stays within what the plan already accounted, apart from the
/// moment a growing vector holds its old and new buffers together.
const PLAN_ENTRY_BYTES: u64 = 20 + INVALID_RECORD_RESERVE_BYTES;
const INVALID_RECORD_RESERVE_BYTES: u64 = 16;
/// The most distinct refusal reasons a job keeps, and the longest one kept;
/// anything past either is reported as `OTHER_REASON`.
const MAX_REASONS: usize = 64;
const MAX_REASON_BYTES: usize = 256;
const OTHER_REASON: &str = "refused key";
/// What the memory bound accounts: listed entries (24 B each), plan entries
/// (key bytes plus `PLAN_ENTRY_BYTES`, which includes the invalid-record
/// reserve). The reason table (at most `MAX_REASONS` strings of at most
/// `MAX_REASON_BYTES`) is a fixed small addition outside the accounting.
pub(crate) const MEMORY_BOUND_BYTES: u64 = 192 * 1024 * 1024;
const MAX_WORKERS: u32 = 4;
const INVALID_PAGE: usize = 1024;
/// A batch commits when it holds this many temps, this many data bytes or this
/// many bytes of temp and target paths. The path bound caps the pending list.
const BATCH_FILES: usize = 1000;
const BATCH_BYTES: u64 = 64 * 1024 * 1024;
const BATCH_PATH_BYTES: usize = 1024 * 1024;

// ---------------------------------------------------------------------------
// The source seam
// ---------------------------------------------------------------------------

/// A source read by position. It is opened read-only and its size is the
/// descriptor's (`fstat`), so a growing or shrinking file shows in `len`.
pub(crate) trait RangeSource: Send + Sync {
    fn read_at(&self, offset: u64, buf: &mut [u8]) -> io::Result<usize>;
    fn len(&self) -> io::Result<u64>;
}

/// A file opened read-only.
pub(crate) struct FileSource(pub(crate) fs::File);

impl RangeSource for FileSource {
    #[cfg(windows)]
    fn read_at(&self, offset: u64, buf: &mut [u8]) -> io::Result<usize> {
        use std::os::windows::fs::FileExt;
        self.0.seek_read(buf, offset)
    }

    #[cfg(unix)]
    fn read_at(&self, offset: u64, buf: &mut [u8]) -> io::Result<usize> {
        use std::os::unix::fs::FileExt;
        FileExt::read_at(&self.0, buf, offset)
    }

    fn len(&self) -> io::Result<u64> {
        self.0.metadata().map(|meta| meta.len())
    }
}

/// Fills `buf` from `offset`; a count below `buf.len()` means the source ended.
fn read_full_at(source: &dyn RangeSource, offset: u64, buf: &mut [u8]) -> io::Result<usize> {
    let mut filled = 0usize;
    while filled < buf.len() {
        let at = offset
            .checked_add(filled as u64)
            .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "the read offset overflows"))?;
        match source.read_at(at, &mut buf[filled..]) {
            Ok(0) => break,
            Ok(n) => filled += n,
            Err(error) if error.kind() == io::ErrorKind::Interrupted => continue,
            Err(error) => return Err(error),
        }
    }
    Ok(filled)
}

// ---------------------------------------------------------------------------
// Job and slot
// ---------------------------------------------------------------------------

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum State {
    Opened,
    Listed,
    Planned,
    Copying,
    Done,
    Changed,
    SourceRead,
    Failed,
}

impl State {
    pub(crate) fn name(self) -> &'static str {
        match self {
            State::Opened => "opened",
            State::Listed => "listed",
            State::Planned => "planned",
            State::Copying => "copying",
            State::Done => "done",
            State::Changed => "changed",
            State::SourceRead => "sourceRead",
            State::Failed => "failed",
        }
    }
}

/// What Rust keeps of one listed header.
#[derive(Clone, Copy, Debug)]
struct Listed {
    offset: u64,
    name_len: u32,
    data_len: u32,
    /// The name's digest under the job's random key; a copy-time header that
    /// names something else has changed.
    digest: u64,
}

/// One planned asset write. `group` is the page's fold group and is not checked.
#[derive(Clone, Debug, Deserialize)]
pub struct PlanItem {
    pub ordinal: u32,
    pub key: String,
    pub compare: bool,
    pub group: u32,
}

struct Job {
    token: u64,
    source: Arc<dyn RangeSource>,
    size: u64,
    base: PathBuf,
    state: State,
    digest_key: RandomState,
    listed: Vec<Listed>,
    /// The offset of the next header to list.
    cursor: u64,
    list_finished: bool,
    list_truncated: bool,
    plan: Vec<PlanItem>,
    plan_last: Option<u32>,
    /// Bytes the memory bound counts: listed entries, plan keys with their
    /// per-entry overhead and invalid-record reserve.
    accounted: u64,
    /// The failure message of a `failed` job.
    failure: Option<String>,
    /// Entries listed and planned, kept after the copy moves the vectors away.
    listed_count: u64,
    planned_count: u64,
}

/// What the copy thread reports while it runs; reset by every open.
struct Progress {
    written: AtomicU64,
    present: AtomicU64,
    invalid_count: AtomicU64,
    bytes: AtomicU64,
    /// The ordinal being copied, plus one; 0 before the first.
    current: AtomicU64,
    invalid: Mutex<InvalidList>,
    flush_failed: AtomicBool,
}

/// The refused entries of a job: a fixed-size record per entry, each naming
/// its reason by index into a small table of distinct reasons.
struct InvalidList {
    records: Vec<(u32, u32)>,
    reasons: Vec<String>,
}

impl InvalidList {
    const fn new() -> InvalidList {
        InvalidList { records: Vec::new(), reasons: Vec::new() }
    }

    /// Frees both tables, so a new job starts with no capacity an earlier job grew.
    fn clear(&mut self) {
        self.records = Vec::new();
        self.reasons = Vec::new();
    }

    fn push(&mut self, ordinal: u32, reason: &str) {
        let index = if reason.len() > MAX_REASON_BYTES {
            u32::MAX
        } else if let Some(found) = self.reasons.iter().position(|known| known == reason) {
            found as u32
        } else if self.reasons.len() < MAX_REASONS {
            self.reasons.push(reason.to_string());
            (self.reasons.len() - 1) as u32
        } else {
            u32::MAX
        };
        self.records.push((ordinal, index));
    }

    fn reason(&self, index: u32) -> &str {
        self.reasons.get(index as usize).map_or(OTHER_REASON, String::as_str)
    }
}

impl Progress {
    const fn new() -> Progress {
        Progress {
            written: AtomicU64::new(0),
            present: AtomicU64::new(0),
            invalid_count: AtomicU64::new(0),
            bytes: AtomicU64::new(0),
            current: AtomicU64::new(0),
            invalid: Mutex::new(InvalidList::new()),
            flush_failed: AtomicBool::new(false),
        }
    }

    fn reset(&self) {
        self.written.store(0, Ordering::SeqCst);
        self.present.store(0, Ordering::SeqCst);
        self.invalid_count.store(0, Ordering::SeqCst);
        self.bytes.store(0, Ordering::SeqCst);
        self.current.store(0, Ordering::SeqCst);
        lock(&self.invalid).clear();
        self.flush_failed.store(false, Ordering::SeqCst);
    }
}

/// The one job slot of a process. `copying` changes only under the `inner`
/// lock, so open, close and the copy thread agree on it.
pub(crate) struct Slot {
    inner: Mutex<Option<Job>>,
    copying: AtomicBool,
    progress: Progress,
    bound: u64,
}

static SLOT: OnceLock<Arc<Slot>> = OnceLock::new();

/// The process slot.
pub(crate) fn slot() -> &'static Arc<Slot> {
    SLOT.get_or_init(|| Arc::new(Slot::new()))
}

/// The body bytes copied so far while a job is `copying`, else -1. No I/O.
/// The keep-alive JNI of the Android service reads it.
#[cfg_attr(not(any(target_os = "android", test)), allow(dead_code))]
pub(crate) fn copied_bytes() -> i64 {
    let slot = slot();
    if slot.copying.load(Ordering::SeqCst) {
        i64::try_from(slot.progress.bytes.load(Ordering::SeqCst)).unwrap_or(i64::MAX)
    } else {
        -1
    }
}

/// Whether the process slot holds a job in any state.
pub(crate) fn slot_holds_job() -> bool {
    slot().holds_job()
}

fn token_text(token: u64) -> String {
    format!("{:016x}", token)
}

fn parse_token(text: &str) -> Option<u64> {
    if text.len() != 16 {
        return None;
    }
    u64::from_str_radix(text, 16).ok()
}

/// 64 random bits: the first four bytes of two v4 UUIDs, which hold neither
/// the version nor the variant bits.
fn random_token() -> u64 {
    let first = uuid::Uuid::new_v4();
    let second = uuid::Uuid::new_v4();
    let (a, b) = (first.as_bytes(), second.as_bytes());
    u64::from_le_bytes([a[0], a[1], a[2], a[3], b[0], b[1], b[2], b[3]])
}

fn name_digest(key: &RandomState, name: &[u8]) -> u64 {
    let mut hasher = key.build_hasher();
    hasher.write(name);
    hasher.finish()
}

impl Slot {
    pub(crate) const fn new() -> Slot {
        Slot::with_bound(MEMORY_BOUND_BYTES)
    }

    /// A slot with its own memory bound, for tests.
    pub(crate) const fn with_bound(bound: u64) -> Slot {
        Slot { inner: Mutex::new(None), copying: AtomicBool::new(false), progress: Progress::new(), bound }
    }

    pub(crate) fn holds_job(&self) -> bool {
        lock(&self.inner).is_some()
    }

    fn with_job<T>(&self, token: &str, f: impl FnOnce(&mut Job) -> Result<T, String>) -> Result<T, String> {
        let parsed = parse_token(token).ok_or_else(|| "noJob".to_string())?;
        let mut guard = lock(&self.inner);
        match guard.as_mut() {
            Some(job) if job.token == parsed => f(job),
            _ => Err("noJob".to_string()),
        }
    }

    /// Puts a job in the slot. Refused `busy` while a copy runs; any other job
    /// is closed first.
    pub(crate) fn install(&self, source: Arc<dyn RangeSource>, size: u64, base: PathBuf) -> Result<Value, String> {
        let mut guard = lock(&self.inner);
        if self.copying.load(Ordering::SeqCst) {
            return Err("busy".to_string());
        }
        if let Some(old) = guard.take() {
            eprintln!("native import: closing the {} job that a new open replaces", old.state.name());
        }
        self.progress.reset();
        let token = random_token();
        *guard = Some(Job {
            token,
            source,
            size,
            base,
            state: State::Opened,
            digest_key: RandomState::new(),
            listed: Vec::new(),
            cursor: 0,
            list_finished: false,
            list_truncated: false,
            plan: Vec::new(),
            plan_last: None,
            accounted: 0,
            failure: None,
            listed_count: 0,
            planned_count: 0,
        });
        Ok(json!({ "job": token_text(token), "size": size }))
    }

    /// Up to 8 windows of up to 4096 bytes each, bounded by the source size, as base64.
    pub(crate) fn sample(&self, token: &str, offsets: &[u64]) -> Result<Vec<String>, String> {
        if offsets.len() > MAX_SAMPLES {
            return Err("overBound".to_string());
        }
        let (source, size) = self.with_job(token, |job| Ok((job.source.clone(), job.size)))?;
        let mut windows = Vec::with_capacity(offsets.len());
        for &offset in offsets {
            if offset >= size {
                windows.push(String::new());
                continue;
            }
            let length = (size - offset).min(SAMPLE_BYTES) as usize;
            let mut buf = vec![0u8; length];
            let read = read_full_at(source.as_ref(), offset, &mut buf).map_err(|_| "sourceRead".to_string())?;
            if read < length {
                return Err("sourceRead".to_string());
            }
            windows.push(general_purpose::STANDARD.encode(&buf));
        }
        Ok(windows)
    }

    /// One page of headers from `cursor`, which must be the job's next offset
    /// (0 for the first page).
    pub(crate) fn list(&self, token: &str, cursor: u64) -> Result<Value, String> {
        let (source, size, digest_key, first_ordinal) = self.with_job(token, |job| {
            if !matches!(job.state, State::Opened | State::Listed) {
                return Err("badState".to_string());
            }
            if cursor != job.cursor || job.list_truncated {
                return Err("badCursor".to_string());
            }
            Ok((job.source.clone(), job.size, job.digest_key.clone(), job.listed.len()))
        })?;
        let page = read_page(source.as_ref(), size, &digest_key, cursor)?;
        let added = page.entries.len() as u64;
        self.with_job(token, |job| {
            if job.cursor != cursor || job.listed.len() != first_ordinal || !matches!(job.state, State::Opened | State::Listed) {
                return Err("badCursor".to_string());
            }
            let accounted = job.accounted.saturating_add(added * LISTED_ENTRY_BYTES);
            if accounted > self.bound {
                return Err("overBound".to_string());
            }
            if first_ordinal as u64 + added > u64::from(u32::MAX) {
                return Err("overBound".to_string());
            }
            job.accounted = accounted;
            job.listed.extend(page.entries.iter().map(|(listed, _)| *listed));
            job.listed_count = job.listed.len() as u64;
            job.cursor = page.next;
            match page.status {
                PageStatus::End => job.list_finished = true,
                PageStatus::Truncated => job.list_truncated = true,
                PageStatus::More => {}
            }
            job.state = State::Listed;
            Ok(())
        })?;
        let entries: Vec<Value> = page
            .entries
            .iter()
            .enumerate()
            .map(|(index, (listed, name))| {
                json!({
                    "ordinal": first_ordinal + index,
                    "offset": listed.offset,
                    "nameLength": listed.name_len,
                    "dataLength": listed.data_len,
                    "name": general_purpose::STANDARD.encode(name),
                })
            })
            .collect();
        let status = match page.status {
            PageStatus::More => "next",
            PageStatus::End => "end",
            PageStatus::Truncated => "truncated",
        };
        Ok(json!({ "entries": entries, "status": status, "cursor": page.next }))
    }

    /// One page of the plan. Ordinals rise strictly across pages and are all
    /// listed; the listing must have ended whole. `group` is not checked: a wrong
    /// id can only misorder writes among the page's own collision set.
    pub(crate) fn plan(&self, token: &str, items: Vec<PlanItem>) -> Result<Value, String> {
        self.with_job(token, |job| {
            if !matches!(job.state, State::Listed | State::Planned) || !job.list_finished || job.list_truncated {
                return Err("badState".to_string());
            }
            let mut previous = job.plan_last;
            let mut added = 0u64;
            for item in &items {
                if item.key.len() > MAX_KEY_BYTES {
                    return Err("badKey".to_string());
                }
                if item.ordinal as usize >= job.listed.len() || previous.map_or(false, |last| item.ordinal <= last) {
                    return Err("badOrdinal".to_string());
                }
                previous = Some(item.ordinal);
                added = added.saturating_add(item.key.len() as u64 + PLAN_ENTRY_BYTES);
            }
            let accounted = job.accounted.saturating_add(added);
            if accounted > self.bound {
                return Err("overBound".to_string());
            }
            let count = items.len();
            job.accounted = accounted;
            job.plan_last = previous;
            job.plan.extend(items);
            job.planned_count = job.plan.len() as u64;
            job.state = State::Planned;
            Ok(json!({ "accepted": count }))
        })
    }

    pub(crate) fn close(&self, token: &str) -> Result<(), String> {
        let parsed = parse_token(token).ok_or_else(|| "noJob".to_string())?;
        let mut guard = lock(&self.inner);
        match guard.as_ref() {
            Some(job) if job.token == parsed => {
                if job.state == State::Copying {
                    return Err("busy".to_string());
                }
                *guard = None;
                Ok(())
            }
            _ => Err("noJob".to_string()),
        }
    }

    /// The job's state, or the slot's when `token` is `None`. `invalid_from`
    /// pages the list of refused entries.
    pub(crate) fn status(&self, token: Option<&str>, invalid_from: usize) -> Result<Value, String> {
        let guard = lock(&self.inner);
        let job = match (guard.as_ref(), token) {
            (None, None) => return Ok(json!({ "state": "none" })),
            (Some(job), None) => job,
            (Some(job), Some(text)) if parse_token(text) == Some(job.token) => job,
            _ => return Err("noJob".to_string()),
        };
        let invalid = lock(&self.progress.invalid);
        let page: Vec<Value> = invalid
            .records
            .iter()
            .skip(invalid_from)
            .take(INVALID_PAGE)
            .map(|(ordinal, reason)| json!({ "ordinal": ordinal, "reason": invalid.reason(*reason) }))
            .collect();
        let shown = invalid_from.saturating_add(page.len());
        let invalid_next = if shown < invalid.records.len() { json!(shown) } else { Value::Null };
        let current = self.progress.current.load(Ordering::SeqCst);
        let mut reply = json!({
            "job": token_text(job.token),
            "state": job.state.name(),
            "size": job.size,
            "listed": job.listed_count,
            "planned": job.planned_count,
            "counts": {
                "written": self.progress.written.load(Ordering::SeqCst),
                "present": self.progress.present.load(Ordering::SeqCst),
                "invalid": self.progress.invalid_count.load(Ordering::SeqCst),
            },
            "bytes": self.progress.bytes.load(Ordering::SeqCst),
            "current": if current == 0 { Value::Null } else { json!(current - 1) },
            "invalid": page,
            "invalidNext": invalid_next,
            "flushFailed": self.progress.flush_failed.load(Ordering::SeqCst),
            "failure": job.failure,
        });
        if let Some(block) = measure::status() {
            reply["measure"] = block;
        }
        Ok(reply)
    }
}

/// Opens `uri` read-only through `opener` and puts the job in `slot`. The export
/// rules (`export_append::check_target`) run before the opener, so a URI they
/// refuse is never opened; `own` is the app's own id.
pub(crate) fn open_with<S: RangeSource + 'static>(
    slot: &Slot,
    uri: &str,
    own: &str,
    base: PathBuf,
    opener: impl FnOnce(url::Url) -> io::Result<S>,
) -> Result<Value, String> {
    let target = crate::export_append::check_target(uri, own)?;
    if slot.copying.load(Ordering::SeqCst) {
        return Err("busy".to_string());
    }
    let source = opener(target).map_err(|_| "open-failed".to_string())?;
    let size = source.len().map_err(|_| "open-failed".to_string())?;
    slot.install(Arc::new(source), size, base)
}

// ---------------------------------------------------------------------------
// The path opener (desktop)
// ---------------------------------------------------------------------------

/// What a path names, without following a link.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Kind {
    File,
    Dir,
    Link,
    Other,
}

/// The identity a path and the handle opened from it must share. Unix: device,
/// inode. Windows: size, creation time, last write time (the stable metadata
/// the standard library exposes). The comparison is plain equality.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct FileId(pub(crate) u64, pub(crate) u64, pub(crate) u64);

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct Meta {
    pub(crate) kind: Kind,
    pub(crate) id: FileId,
}

/// The file system as the path opener uses it, so every rule runs on the host
/// against a fake. `open_read` answers the opened handle's own metadata.
pub(crate) trait PathFs {
    type Source: RangeSource + 'static;
    /// Metadata of the path itself; a link is reported as `Kind::Link`.
    fn lstat(&self, path: &Path) -> io::Result<Meta>;
    fn canonicalize(&self, path: &Path) -> io::Result<PathBuf>;
    fn open_read(&self, path: &Path) -> io::Result<(Self::Source, Meta)>;
}

#[cfg(unix)]
pub(crate) fn file_id(meta: &fs::Metadata) -> FileId {
    use std::os::unix::fs::MetadataExt;
    FileId(meta.dev(), meta.ino(), 0)
}

#[cfg(windows)]
pub(crate) fn file_id(meta: &fs::Metadata) -> FileId {
    use std::os::windows::fs::MetadataExt;
    FileId(meta.file_size(), meta.creation_time(), meta.last_write_time())
}

#[cfg(not(any(unix, windows)))]
pub(crate) fn file_id(meta: &fs::Metadata) -> FileId {
    FileId(meta.len(), 0, 0)
}

pub(crate) fn meta_of(meta: &fs::Metadata) -> Meta {
    let kind = meta.file_type();
    let kind = if kind.is_symlink() {
        Kind::Link
    } else if kind.is_dir() {
        Kind::Dir
    } else if kind.is_file() {
        Kind::File
    } else {
        Kind::Other
    };
    Meta { kind, id: file_id(meta) }
}

/// The real file system. On unix the open refuses a final link (`O_NOFOLLOW`)
/// and cannot block on a pipe (`O_NONBLOCK`); the flag is cleared again for a
/// regular file, so reads behave as on any other source. On Windows the
/// standard share mode applies: the open takes no lock that stops the copy or
/// another program from writing the file.
pub(crate) struct RealPathFs;

impl PathFs for RealPathFs {
    type Source = FileSource;

    fn lstat(&self, path: &Path) -> io::Result<Meta> {
        fs::symlink_metadata(path).map(|meta| meta_of(&meta))
    }

    fn canonicalize(&self, path: &Path) -> io::Result<PathBuf> {
        fs::canonicalize(path)
    }

    fn open_read(&self, path: &Path) -> io::Result<(FileSource, Meta)> {
        let mut options = fs::OpenOptions::new();
        options.read(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
        }
        let file = options.open(path)?;
        let meta = meta_of(&file.metadata()?);
        #[cfg(unix)]
        if meta.kind == Kind::File {
            crate::native_paths::clear_nonblocking(&file)?;
        }
        Ok((FileSource(file), meta))
    }
}

const REFUSED_OUT_OF_SCOPE: &str = "refused-path: not in scope";

fn refused_path(reason: &str) -> String {
    format!("refused-path: {}", reason)
}

/// Whether the canonical `path` lies in or is the canonical `root`; an identity
/// the file system cannot answer refuses the path as unresolvable.
fn under_root<F: PathFs>(fs: &F, path: &Path, root: &Path) -> Result<bool, String> {
    under_root_by(path, root, |candidate| fs.lstat(candidate).map(|meta| meta.id)).map_err(|()| refused_path("unresolvable"))
}

/// Opens the file at `path` read-only and puts the job in `slot`. The steps run
/// in this order and each refusal takes the page's own route:
/// 1. text rules, no file system call; 2. `busy`; 3. `in_scope(path)` before
/// anything of ours touches the file system, so an answer never tells whether
/// a path outside the scope exists; 4. `lstat`: a link or a non-file is
/// refused; 5. the canonical path must lie under none of `app_roots` and still
/// be in scope; 6. open read-only; 7. the handle must be a regular file with
/// the identity step 4 saw; 8. install. No refusal text carries the path.
pub(crate) fn open_path_with<F: PathFs>(
    slot: &Slot,
    path: &str,
    app_data: &Path,
    app_roots: &[PathBuf],
    in_scope: impl Fn(&Path) -> bool,
    fs: &F,
) -> Result<Value, String> {
    if let Some(reason) = path_text_refusal(path) {
        return Err(refused_path(reason));
    }
    if slot.copying.load(Ordering::SeqCst) {
        return Err("busy".to_string());
    }
    let target = Path::new(path);
    if !in_scope(target) {
        return Err(REFUSED_OUT_OF_SCOPE.to_string());
    }
    let seen = fs.lstat(target).map_err(|_| "open-failed".to_string())?;
    match seen.kind {
        Kind::Link => return Err(refused_path("a link")),
        Kind::File => {}
        Kind::Dir | Kind::Other => return Err(refused_path("not a regular file")),
    }
    let canonical = fs.canonicalize(target).map_err(|_| refused_path("unresolvable"))?;
    for root in app_roots {
        let root = match fs.canonicalize(root) {
            Ok(root) => root,
            // A root that does not exist holds no file.
            Err(error) if error.kind() == io::ErrorKind::NotFound => continue,
            Err(_) => return Err(refused_path("unresolvable")),
        };
        if under_root(fs, &canonical, &root)? {
            return Err(refused_path("under app data"));
        }
    }
    if !in_scope(&canonical) {
        return Err(REFUSED_OUT_OF_SCOPE.to_string());
    }
    let (source, opened) = fs.open_read(&canonical).map_err(|_| "open-failed".to_string())?;
    if opened.kind != Kind::File || opened.id != seen.id {
        return Err(refused_path("changed while opening"));
    }
    let size = source.len().map_err(|_| "open-failed".to_string())?;
    slot.install(Arc::new(source), size, app_data.to_path_buf())
}

/// `open_path_with` on the real file system, with the app's runtime fs scope
/// (grown only by dialog picks and launch files) as the scope rule. The command
/// reaches the scope check only through here.
pub(crate) fn open_path_in<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
    slot: &Slot,
    path: &str,
    app_data: &Path,
    app_roots: &[PathBuf],
) -> Result<Value, String> {
    use tauri_plugin_fs::FsExt;
    let scope = app.fs_scope();
    open_path_with(slot, path, app_data, app_roots, |candidate| scope.is_allowed(candidate), &RealPathFs)
}

// ---------------------------------------------------------------------------
// Listing
// ---------------------------------------------------------------------------

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum PageStatus {
    More,
    End,
    Truncated,
}

struct Page {
    entries: Vec<(Listed, Vec<u8>)>,
    /// The offset to continue from.
    next: u64,
    status: PageStatus,
}

/// A read-ahead window over the source, so a small header costs no read of its own.
struct Window {
    start: u64,
    buf: Vec<u8>,
}

impl Window {
    /// The `n` bytes at `pos`, or `None` when they run past `size`.
    fn get(&mut self, source: &dyn RangeSource, size: u64, pos: u64, n: usize) -> Result<Option<&[u8]>, String> {
        let end = match pos.checked_add(n as u64) {
            Some(end) if end <= size => end,
            _ => return Ok(None),
        };
        let inside = pos >= self.start && end <= self.start + self.buf.len() as u64;
        if !inside {
            let want = ((size - pos).min(LIST_WINDOW_BYTES as u64) as usize).max(n);
            self.buf.resize(want, 0);
            let got = read_full_at(source, pos, &mut self.buf).map_err(|_| "sourceRead".to_string())?;
            if got < n {
                self.buf.clear();
                return Err("sourceRead".to_string());
            }
            self.buf.truncate(got);
            self.start = pos;
        }
        let at = (pos - self.start) as usize;
        Ok(Some(&self.buf[at..at + n]))
    }
}

fn u32_at(bytes: &[u8], at: usize) -> Option<u32> {
    let slice = bytes.get(at..at.checked_add(4)?)?;
    Some(u32::from_le_bytes([slice[0], slice[1], slice[2], slice[3]]))
}

/// Walks headers from `start`: at most 4096 entries and 1 MiB of names. A
/// header or body that runs past `size` ends the page `Truncated`; a name over
/// 64 KiB is `overBound`.
fn read_page(source: &dyn RangeSource, size: u64, digest_key: &RandomState, start: u64) -> Result<Page, String> {
    let mut window = Window { start: 0, buf: Vec::new() };
    let mut entries: Vec<(Listed, Vec<u8>)> = Vec::new();
    let mut position = start;
    let mut name_bytes = 0usize;
    let mut status = None;
    while entries.len() < LIST_PAGE_ENTRIES {
        if position >= size {
            status = Some(if position == size { PageStatus::End } else { PageStatus::Truncated });
            break;
        }
        let Some(head) = window.get(source, size, position, 4)? else {
            status = Some(PageStatus::Truncated);
            break;
        };
        let name_len = u32_at(head, 0).unwrap_or(0) as usize;
        let header_end = position.checked_add(8).and_then(|at| at.checked_add(name_len as u64));
        match header_end {
            Some(end) if end <= size => {}
            _ => {
                status = Some(PageStatus::Truncated);
                break;
            }
        }
        if name_len > MAX_NAME_BYTES {
            return Err("overBound".to_string());
        }
        if !entries.is_empty() && name_bytes + name_len > LIST_PAGE_NAME_BYTES {
            status = Some(PageStatus::More);
            break;
        }
        let Some(header) = window.get(source, size, position, 8 + name_len)? else {
            status = Some(PageStatus::Truncated);
            break;
        };
        let name = header[4..4 + name_len].to_vec();
        let data_len = u32_at(header, 4 + name_len).unwrap_or(0);
        let body_end = header_end.and_then(|end| end.checked_add(u64::from(data_len)));
        match body_end {
            Some(end) if end <= size => {
                entries.push((
                    Listed { offset: position, name_len: name_len as u32, data_len, digest: name_digest(digest_key, &name) },
                    name,
                ));
                name_bytes += name_len;
                position = end;
            }
            _ => {
                status = Some(PageStatus::Truncated);
                break;
            }
        }
    }
    let status = status.unwrap_or(if position == size { PageStatus::End } else { PageStatus::More });
    Ok(Page { entries, next: position, status })
}

// ---------------------------------------------------------------------------
// Copy
// ---------------------------------------------------------------------------

/// The plan entries grouped by the page's `group`, each queue in plan order.
/// Workers take whole queues, so the members of one fold group are written one
/// after another by one thread and the last plan entry of a group is renamed
/// last whatever the file system folds. The grouping never uses the keys.
pub(crate) fn group_queues(plan: &[PlanItem]) -> Vec<Vec<usize>> {
    let mut queues: Vec<Vec<usize>> = Vec::new();
    let mut queue_of: HashMap<u32, usize> = HashMap::new();
    for (index, item) in plan.iter().enumerate() {
        let queue = *queue_of.entry(item.group).or_insert_with(|| {
            queues.push(Vec::new());
            queues.len() - 1
        });
        queues[queue].push(index);
    }
    queues
}

/// The file operations of the release copy: the real file system, plus a batched
/// commit where the platform has one. Off Android there is none, so every file
/// keeps its own flush.
pub(crate) struct ImportOps;

#[cfg(target_os = "android")]
type SyncfsFn = extern "C" fn(libc::c_int) -> libc::c_int;

/// `syncfs` from the C library, resolved once. It is looked up at run time:
/// the NDK stub for API 24 has no such symbol, so linking it directly would
/// stop the app from loading on API 24 to 27. A null result means no batch.
#[cfg(target_os = "android")]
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

impl FileOps for ImportOps {
    fn create_synced(&self, temp: &Path, bytes: &[u8]) -> io::Result<()> {
        RealOps.create_synced(temp, bytes)
    }
    fn create_empty(&self, temp: &Path) -> io::Result<()> {
        RealOps.create_empty(temp)
    }
    fn append(&self, temp: &Path, offset: u64, bytes: &[u8]) -> io::Result<()> {
        RealOps.append(temp, offset, bytes)
    }
    fn sync_file(&self, path: &Path) -> io::Result<()> {
        RealOps.sync_file(path)
    }
    fn rename(&self, from: &Path, to: &Path) -> io::Result<()> {
        RealOps.rename(from, to)
    }
    fn sync_dir(&self, dir: &Path) -> io::Result<()> {
        RealOps.sync_dir(dir)
    }
    fn remove(&self, path: &Path) -> io::Result<()> {
        RealOps.remove(path)
    }
    fn sleep_ms(&self, ms: u64) {
        RealOps.sleep_ms(ms)
    }
    fn temp_name(&self) -> String {
        RealOps.temp_name()
    }

    fn create_unflushed(&self, temp: &Path, bytes: &[u8]) -> io::Result<()> {
        use std::io::Write;
        let mut file = fs::OpenOptions::new().write(true).create_new(true).open(temp)?;
        file.write_all(bytes)
    }

    #[cfg(target_os = "android")]
    fn open_fs_commit(&self, dir: &Path) -> Option<io::Result<FsCommitFd>> {
        syncfs_symbol()?;
        Some(FsCommitFd::open(dir))
    }

    #[cfg(not(target_os = "android"))]
    fn open_fs_commit(&self, _dir: &Path) -> Option<io::Result<FsCommitFd>> {
        None
    }

    #[cfg(target_os = "android")]
    fn sync_fs(&self, fd: &FsCommitFd) -> io::Result<()> {
        use std::os::fd::AsRawFd;
        let Some(syncfs) = syncfs_symbol() else {
            return Err(io::Error::new(io::ErrorKind::Unsupported, "no file system commit"));
        };
        let Some(file) = fd.file() else {
            return Err(io::Error::new(io::ErrorKind::InvalidInput, "the commit descriptor holds no file"));
        };
        if syncfs(file.as_raw_fd()) == -1 {
            return Err(io::Error::last_os_error());
        }
        Ok(())
    }

    #[cfg(not(target_os = "android"))]
    fn sync_fs(&self, _fd: &FsCommitFd) -> io::Result<()> {
        Err(io::Error::new(io::ErrorKind::Unsupported, "no file system commit"))
    }
}

/// The groups of a plan with at least two members. Their members keep the
/// per-file flush and the immediate rename, in plan order.
fn multi_member_groups(plan: &[PlanItem]) -> HashSet<u32> {
    let mut seen: HashSet<u32> = HashSet::new();
    let mut multi: HashSet<u32> = HashSet::new();
    for item in plan {
        if !seen.insert(item.group) {
            multi.insert(item.group);
        }
    }
    multi
}

/// How much a batch holds before it commits.
#[derive(Clone, Copy)]
struct BatchLimits {
    files: usize,
    bytes: u64,
    path_bytes: usize,
}

const RELEASE_BATCH_LIMITS: BatchLimits =
    BatchLimits { files: BATCH_FILES, bytes: BATCH_BYTES, path_bytes: BATCH_PATH_BYTES };

struct BatchState {
    /// (temp, target) in the order the temps were queued.
    pending: Vec<(PathBuf, PathBuf)>,
    files: usize,
    bytes: u64,
    path_bytes: usize,
    /// Set by a failed commit or rename. From then on `add` only queues, so
    /// `discard` removes every temp.
    failed: bool,
}

/// The temps whose data is written but not committed. A temp gets its final name
/// only inside `commit_locked`, under the lock, after `FileOps::sync_fs`
/// returned `Ok` for a call that began after every queued temp was written.
struct Batch {
    fd: FsCommitFd,
    limits: BatchLimits,
    state: Mutex<BatchState>,
}

impl Batch {
    fn new(fd: FsCommitFd) -> Batch {
        Batch::with_limits(fd, RELEASE_BATCH_LIMITS)
    }

    fn with_limits(fd: FsCommitFd, limits: BatchLimits) -> Batch {
        Batch {
            fd,
            limits,
            state: Mutex::new(BatchState { pending: Vec::new(), files: 0, bytes: 0, path_bytes: 0, failed: false }),
        }
    }

    /// Queues a written temp. The caller has finished writing it. Commits the
    /// batch when a limit is reached; an `Err` is the job's failure message and
    /// the pending temps are already removed.
    fn add<O: FileOps>(&self, ops: &O, temp: PathBuf, target: PathBuf, data_len: u64) -> Result<(), String> {
        let mut state = lock(&self.state);
        state.path_bytes += temp.as_os_str().len() + target.as_os_str().len();
        state.bytes += data_len;
        state.files += 1;
        state.pending.push((temp, target));
        let full = state.files >= self.limits.files
            || state.bytes >= self.limits.bytes
            || state.path_bytes >= self.limits.path_bytes;
        if state.failed || !full {
            return Ok(());
        }
        self.commit_locked(ops, &mut state)
    }

    /// Commits the temps still queued, if any, once the last entry was written.
    fn finish<O: FileOps>(&self, ops: &O) -> Result<(), String> {
        let mut state = lock(&self.state);
        if state.pending.is_empty() {
            return Ok(());
        }
        if state.failed {
            Self::remove_pending(ops, &mut state);
            return Err("the batch commit failed".to_string());
        }
        self.commit_locked(ops, &mut state)
    }

    /// Removes the queued temps without a commit or a rename.
    fn discard<O: FileOps>(&self, ops: &O) {
        let mut state = lock(&self.state);
        Self::remove_pending(ops, &mut state);
    }

    fn remove_pending<O: FileOps>(ops: &O, state: &mut BatchState) {
        for (temp, _) in state.pending.drain(..) {
            let _ = ops.remove(&temp);
        }
        state.files = 0;
        state.bytes = 0;
        state.path_bytes = 0;
    }

    fn commit_locked<O: FileOps>(&self, ops: &O, state: &mut BatchState) -> Result<(), String> {
        if let Err(error) = ops.sync_fs(&self.fd) {
            state.failed = true;
            Self::remove_pending(ops, state);
            return Err(format!("the batch commit failed: {}", error));
        }
        let pending = std::mem::take(&mut state.pending);
        state.files = 0;
        state.bytes = 0;
        state.path_bytes = 0;
        let mut queue = pending.into_iter();
        while let Some((temp, target)) = queue.next() {
            if let Err(error) = rename_with_retry(ops, &temp, &target) {
                state.failed = true;
                let _ = ops.remove(&temp);
                for (rest, _) in queue {
                    let _ = ops.remove(&rest);
                }
                return Err(format!("failed to rename {} to {}: {}", temp.display(), target.display(), error));
            }
        }
        Ok(())
    }
}

/// Why a copy ended before its end.
#[derive(Debug)]
enum Stop {
    Changed,
    SourceRead,
    Failed(String),
}

/// What the copy thread owns.
struct CopyJob {
    token: u64,
    source: Arc<dyn RangeSource>,
    size: u64,
    base: PathBuf,
    digest_key: RandomState,
    listed: Vec<Listed>,
    plan: Vec<PlanItem>,
}

struct Shared<'a, O: FileOps + Sync> {
    slot: &'a Slot,
    job: &'a CopyJob,
    ops: &'a O,
    dirs: DirState,
    touched: Mutex<BTreeSet<PathBuf>>,
    stop: AtomicBool,
    verdict: Mutex<Option<Stop>>,
    processed: AtomicU64,
    /// Present only where the ops can commit a file system at once.
    batch: Option<Batch>,
    /// Groups with at least two plan items; empty without a batch.
    multi: HashSet<u32>,
}

impl<O: FileOps + Sync> Shared<'_, O> {
    /// Records the first reason the copy ends early and tells every worker to stop
    /// taking entries. Entries of other groups that a worker already started may
    /// still be renamed, so the set of orphan assets of a stopped import can differ
    /// from the sequential one; only the outcome is the same.
    fn halt(&self, why: Stop) {
        let mut verdict = lock(&self.verdict);
        if verdict.is_none() {
            *verdict = Some(why);
        }
        self.stop.store(true, Ordering::SeqCst);
    }
}

/// The buffers one copy thread reuses for every entry.
struct Buffers {
    /// A header and the first piece of a body; never sized to an entry.
    piece: Vec<u8>,
    /// The target's bytes while a compare runs; made on first use.
    compare: Vec<u8>,
}

impl Buffers {
    fn new() -> Buffers {
        Buffers { piece: vec![0u8; PIECE_BYTES + MAX_HEADER_BYTES], compare: Vec::new() }
    }
}

fn record_invalid<O: FileOps + Sync>(shared: &Shared<'_, O>, ordinal: u32, reason: String) {
    shared.slot.progress.invalid_count.fetch_add(1, Ordering::SeqCst);
    lock(&shared.slot.progress.invalid).push(ordinal, &reason);
}

/// Whether the file at `target` holds exactly the `data_len` body bytes at
/// `body_at`. Any doubt (not a regular file, a read error of the target, a
/// different length or byte) is `false`, so the entry is written. A source that
/// cannot be read is a stop. The handle is dropped before this returns.
#[allow(clippy::too_many_arguments)]
fn matches_existing<O: FileOps>(
    ops: &O,
    source: &dyn RangeSource,
    target: &Path,
    body_at: u64,
    data_len: u64,
    buffers: &mut Buffers,
    first_len: usize,
    first_valid: &mut bool,
) -> Result<bool, Stop> {
    match ops.is_file(target) {
        Ok(true) => {}
        _ => return Ok(false),
    }
    let mut reader = match ops.open_read(target) {
        Ok(reader) => reader,
        Err(_) => return Ok(false),
    };
    if buffers.compare.len() != PIECE_BYTES {
        buffers.compare.resize(PIECE_BYTES, 0);
    }
    let mut done = 0u64;
    while done < data_len {
        let length = if done == 0 { first_len } else { (data_len - done).min(PIECE_BYTES as u64) as usize };
        if done != 0 {
            let read = read_full_at(source, body_at + done, &mut buffers.piece[..length]).map_err(|_| Stop::SourceRead)?;
            if read < length {
                return Err(Stop::SourceRead);
            }
            *first_valid = false;
        }
        if reader.read_exact(&mut buffers.compare[..length]).is_err() {
            return Ok(false);
        }
        if buffers.compare[..length] != buffers.piece[..length] {
            return Ok(false);
        }
        done += length as u64;
    }
    let mut extra = [0u8; 1];
    Ok(matches!(reader.read(&mut extra), Ok(0)))
}

/// Copies one plan entry. `Ok` covers written, present and refused keys.
fn process_entry<O: FileOps + Sync>(shared: &Shared<'_, O>, buffers: &mut Buffers, item: &PlanItem) -> Result<(), Stop> {
    measure::entry_begin();
    let job = shared.job;
    let progress = &shared.slot.progress;
    progress.current.store(u64::from(item.ordinal) + 1, Ordering::SeqCst);
    let count = shared.processed.fetch_add(1, Ordering::SeqCst) + 1;
    if count % FSTAT_EVERY == 0 {
        match job.source.len() {
            Ok(length) if length == job.size => {}
            Ok(_) => return Err(Stop::Changed),
            Err(_) => return Err(Stop::SourceRead),
        }
    }
    let Some(listed) = job.listed.get(item.ordinal as usize).copied() else {
        return Err(Stop::Failed("the plan names an unlisted ordinal".to_string()));
    };
    let name_len = listed.name_len as usize;
    let header_len = 8 + name_len;
    let data_len = u64::from(listed.data_len);
    let first_len = data_len.min(PIECE_BYTES as u64) as usize;
    let first_read = header_len + first_len;
    let read = measure::time(Stage::SourceRead, || read_full_at(job.source.as_ref(), listed.offset, &mut buffers.piece[..first_read])).map_err(|_| Stop::SourceRead)?;
    if read < first_read {
        return Err(Stop::SourceRead);
    }
    let header = &buffers.piece[..header_len];
    let same = u32_at(header, 0) == Some(listed.name_len)
        && u32_at(header, 4 + name_len) == Some(listed.data_len)
        && name_digest(&job.digest_key, &header[4..4 + name_len]) == listed.digest;
    if !same {
        return Err(Stop::Changed);
    }
    let target = match prepare_put(&job.base, &item.key).and_then(|path| match ungated_write_refusal(&item.key) {
        Some(reason) => Err(reason.to_string()),
        None => Ok(path),
    }) {
        Ok(path) => path,
        Err(reason) => {
            record_invalid(shared, item.ordinal, reason);
            return Ok(());
        }
    };
    // The first body piece moves to the front, so a piece is always a prefix of the buffer.
    buffers.piece.copy_within(header_len..first_read, 0);
    let body_at = listed.offset + header_len as u64;
    let mut first_valid = true;
    if item.compare
        && matches_existing(shared.ops, job.source.as_ref(), &target, body_at, data_len, buffers, first_len, &mut first_valid)?
    {
        progress.present.fetch_add(1, Ordering::SeqCst);
        progress.bytes.fetch_add(data_len, Ordering::SeqCst);
        return Ok(());
    }
    let source = job.source.as_ref();
    let mut piece = |done: u64, buf: &mut [u8]| -> Result<usize, String> {
        let want = (data_len - done).min(buf.len() as u64) as usize;
        if done == 0 && first_valid && want == first_len {
            return Ok(want);
        }
        let read = measure::time(Stage::SourceRead, || read_full_at(source, body_at + done, &mut buf[..want])).map_err(|_| "the source cannot be read".to_string())?;
        if read < want {
            return Err("the source ended early".to_string());
        }
        Ok(want)
    };
    // Only a target that is absent and alone in its fold group defers its flush
    // to the batch commit. An existing target keeps its per-file flush, an
    // `is_file` error counts as existing, and a group with several members
    // keeps plan order through immediate renames.
    let deferred = match &shared.batch {
        Some(batch) if !shared.multi.contains(&item.group) && matches!(shared.ops.is_file(&target), Ok(false)) => {
            Some(batch)
        }
        _ => None,
    };
    let written = match deferred {
        Some(batch) => {
            match write_temp_streamed(
                shared.ops,
                &shared.dirs,
                &target,
                data_len,
                &mut buffers.piece[..PIECE_BYTES],
                &mut piece,
                TempFlush::Unflushed,
            ) {
                Ok((directory, temp)) => batch
                    .add(shared.ops, temp, target.clone(), data_len)
                    .map(|()| directory)
                    .map_err(StreamedFailure::Write),
                Err(failure) => Err(failure),
            }
        }
        None => write_one_streamed(shared.ops, &shared.dirs, &target, data_len, &mut buffers.piece[..PIECE_BYTES], &mut piece),
    };
    match written {
        Ok(directory) => {
            lock(&shared.touched).insert(directory);
            progress.written.fetch_add(1, Ordering::SeqCst);
            progress.bytes.fetch_add(data_len, Ordering::SeqCst);
            measure::entry_end();
            Ok(())
        }
        Err(StreamedFailure::Piece(_)) => Err(Stop::SourceRead),
        Err(StreamedFailure::Write(message)) => Err(Stop::Failed(message)),
    }
}

fn process_in_order<O: FileOps + Sync>(shared: &Shared<'_, O>, buffers: &mut Buffers, indexes: &[usize]) {
    for &index in indexes {
        if shared.stop.load(Ordering::SeqCst) {
            return;
        }
        if let Err(why) = process_entry(shared, buffers, &shared.job.plan[index]) {
            shared.halt(why);
            return;
        }
    }
}

/// Flushes every directory that received a rename and the parent of every
/// directory the copy created. A failure is reported in the status and does not
/// fail the job.
fn flush_directories<O: FileOps + Sync>(shared: &Shared<'_, O>) {
    let mut to_flush: BTreeSet<PathBuf> = lock(&shared.touched).clone();
    for created in lock(&shared.dirs.inner).created.iter() {
        if let Some(parent) = created.parent() {
            to_flush.insert(parent.to_path_buf());
        }
    }
    for directory in to_flush {
        if let Err(error) = shared.ops.sync_dir(&directory) {
            eprintln!("native import: directory flush failed for {}: {}", directory.display(), error);
            shared.slot.progress.flush_failed.store(true, Ordering::SeqCst);
        }
    }
}

/// Runs the copy to a terminal state: the failure message for `Failed`.
fn run_copy<O: FileOps + Sync>(slot: &Slot, job: &CopyJob, ops: &O, workers: usize) -> (State, Option<String>) {
    // The descriptor opens before any write, so the commit's error check covers
    // everything this job dirties.
    let batch = match ops.open_fs_commit(&job.base) {
        Some(Ok(fd)) => Some(Batch::new(fd)),
        Some(Err(error)) => {
            eprintln!("native import: no batched commit, each file keeps its own flush: {}", error);
            None
        }
        None => None,
    };
    let multi = if batch.is_some() { multi_member_groups(&job.plan) } else { HashSet::new() };
    let shared = Shared {
        slot,
        job,
        ops,
        dirs: DirState::new(),
        touched: Mutex::new(BTreeSet::new()),
        stop: AtomicBool::new(false),
        verdict: Mutex::new(None),
        processed: AtomicU64::new(0),
        batch,
        multi,
    };
    if workers <= 1 {
        let order: Vec<usize> = (0..job.plan.len()).collect();
        process_in_order(&shared, &mut Buffers::new(), &order);
    } else {
        let queues = group_queues(&job.plan);
        let next = AtomicUsize::new(0);
        std::thread::scope(|scope| {
            for _ in 0..workers.min(queues.len().max(1)) {
                scope.spawn(|| {
                    let mut buffers = Buffers::new();
                    loop {
                        let queue = next.fetch_add(1, Ordering::SeqCst);
                        if queue >= queues.len() || shared.stop.load(Ordering::SeqCst) {
                            break;
                        }
                        process_in_order(&shared, &mut buffers, &queues[queue]);
                    }
                });
            }
        });
    }
    let verdict = lock(&shared.verdict).take();
    if verdict.is_some() {
        // The workers have joined. This stop path commits nothing and renames
        // nothing; the queued temps go. A commit that a worker reached after the
        // halt, by filling a batch with an entry it had already started, has
        // finished and its renamed files hold committed bytes.
        if let Some(batch) = &shared.batch {
            batch.discard(ops);
        }
    }
    match verdict {
        Some(Stop::Changed) => return (State::Changed, None),
        Some(Stop::SourceRead) => return (State::SourceRead, None),
        Some(Stop::Failed(message)) => return (State::Failed, Some(message)),
        None => {}
    }
    if let Some(batch) = &shared.batch {
        if let Err(message) = batch.finish(ops) {
            return (State::Failed, Some(message));
        }
    }
    // Directories are flushed before the closing size check, and `done` follows both.
    flush_directories(&shared);
    match job.source.len() {
        Ok(length) if length == job.size => (State::Done, None),
        Ok(_) => (State::Changed, None),
        Err(_) => (State::SourceRead, None),
    }
}

/// Starts the copy of the planned job on its own thread and returns at once.
/// `workers` defaults to 1 (plan order) and is clamped to 1 to 4.
pub(crate) fn start_copy<O: FileOps + Send + Sync + 'static>(
    slot: &Arc<Slot>,
    token: &str,
    workers: Option<u32>,
    ops: Arc<O>,
) -> Result<Value, String> {
    let workers = workers.unwrap_or(1).clamp(1, MAX_WORKERS) as usize;
    let copy_job = slot.with_job(token, |job| {
        if job.state != State::Planned || !job.list_finished || job.list_truncated {
            return Err("badState".to_string());
        }
        job.state = State::Copying;
        slot.copying.store(true, Ordering::SeqCst);
        Ok(CopyJob {
            token: job.token,
            source: job.source.clone(),
            size: job.size,
            base: job.base.clone(),
            digest_key: job.digest_key.clone(),
            listed: std::mem::take(&mut job.listed),
            plan: std::mem::take(&mut job.plan),
        })
    })?;
    measure::reset();
    let thread_slot = Arc::clone(slot);
    let spawned = std::thread::Builder::new().name("native-import-copy".to_string()).spawn(move || {
        let outcome = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            run_copy(&thread_slot, &copy_job, ops.as_ref(), workers)
        }))
        .unwrap_or_else(|_| (State::Failed, Some("the copy thread panicked".to_string())));
        let mut guard = lock(&thread_slot.inner);
        if let Some(job) = guard.as_mut() {
            if job.token == copy_job.token {
                job.state = outcome.0;
                job.failure = outcome.1;
            }
        }
        thread_slot.copying.store(false, Ordering::SeqCst);
    });
    match spawned {
        Ok(_) => Ok(json!({ "started": true })),
        Err(error) => {
            let mut guard = lock(&slot.inner);
            if let Some(job) = guard.as_mut() {
                job.state = State::Failed;
                job.failure = Some(format!("the copy thread did not start: {}", error));
            }
            slot.copying.store(false, Ordering::SeqCst);
            Err("failed: the copy thread did not start".to_string())
        }
    }
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

/// Opens a `content://` URI of another app read-only and starts a job. The answer
/// is `{ job, size }`; `busy` while a copy runs.
#[tauri::command]
pub async fn native_import_open_uri(app: tauri::AppHandle, uri: String) -> Result<Value, String> {
    use tauri::Manager;
    crate::native_rtb_restore::refuse_while_restoring()?;
    let own = app.config().identifier.clone();
    let base = app.path().app_data_dir().map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || {
        open_with(slot(), &uri, &own, base, |target| {
            use tauri_plugin_fs::FsExt;
            let mut options = tauri_plugin_fs::OpenOptions::new();
            options.read(true).write(false);
            app.fs().open(tauri_plugin_fs::FilePath::Url(target), options).map(FileSource)
        })
    })
    .await
    .map_err(|e| format!("the open task failed: {}", e))?
}

/// The app data directory and every app-owned root the path opener refuses
/// (app data and app local data, where the webview profile lives on Windows and
/// Linux). A resolver failure refuses before any file system call.
fn app_open_roots<R: tauri::Runtime>(app: &tauri::AppHandle<R>) -> Result<(PathBuf, Vec<PathBuf>), String> {
    use tauri::Manager;
    let resolver = app.path();
    let (Ok(data), Ok(local)) = (resolver.app_data_dir(), resolver.app_local_data_dir()) else {
        return Err("open-failed".to_string());
    };
    let roots = vec![data.clone(), local];
    Ok((data, roots))
}

/// Opens a local file the page picked through the dialog read-only and starts a
/// job. The answer is `{ job, size }`; `busy` while a copy runs. Desktop only: a
/// refusal on mobile, where `native_import_open_uri` is the route. The app's own
/// data and local data directories are never opened.
#[tauri::command]
pub async fn native_import_open_path<R: tauri::Runtime>(app: tauri::AppHandle<R>, path: String) -> Result<Value, String> {
    if cfg!(mobile) {
        return Err("refused-path: not on this platform".to_string());
    }
    crate::native_rtb_restore::refuse_while_restoring()?;
    let (data, roots) = app_open_roots(&app)?;
    tauri::async_runtime::spawn_blocking(move || open_path_in(&app, slot(), &path, &data, &roots))
    .await
    .map_err(|e| format!("the open task failed: {}", e))?
}

/// Up to 8 windows of up to 4096 source bytes each, as base64.
#[tauri::command]
pub async fn native_import_sample(job: String, offsets: Vec<u64>) -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(move || slot().sample(&job, &offsets))
        .await
        .map_err(|e| format!("the sample task failed: {}", e))?
}

/// One page of entry headers from `cursor`.
#[tauri::command]
pub async fn native_import_list(job: String, cursor: u64) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || slot().list(&job, cursor))
        .await
        .map_err(|e| format!("the list task failed: {}", e))?
}

/// One page of the plan.
#[tauri::command]
pub async fn native_import_plan(job: String, entries: Vec<PlanItem>) -> Result<Value, String> {
    slot().plan(&job, entries)
}

/// Starts the copy on its own thread and returns at once.
#[cfg(not(feature = "measure"))]
#[tauri::command]
pub async fn native_import_copy(job: String, workers: Option<u32>) -> Result<Value, String> {
    crate::native_rtb_restore::with_import_claim(|| start_copy(slot(), &job, workers, Arc::new(ImportOps)))
}

/// Starts the copy on its own thread and returns at once. A measurement build
/// takes the optional `knobs` of the timed copy; without them it copies as the
/// release build does.
#[cfg(feature = "measure")]
#[tauri::command]
pub async fn native_import_copy(
    job: String,
    workers: Option<u32>,
    knobs: Option<crate::native_measure::Knobs>,
) -> Result<Value, String> {
    crate::native_rtb_restore::with_import_claim(|| {
        start_copy(slot(), &job, workers, Arc::new(crate::native_measure::MeasuredOps::new(knobs.unwrap_or_default())))
    })
}

/// The state of the job, or of the slot when no job is named.
#[tauri::command]
pub async fn native_import_status(job: Option<String>, invalid_from: Option<usize>) -> Result<Value, String> {
    slot().status(job.as_deref(), invalid_from.unwrap_or(0))
}

/// Closes the job; refused `busy` while it copies.
#[tauri::command]
pub async fn native_import_close(job: String) -> Result<(), String> {
    slot().close(&job)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::durable_write::is_temp_name;
    use crate::native_paths::MAX_PATH_BYTES;
    use std::io::Cursor;
    use std::time::{Duration, Instant, SystemTime};

    const OWN: &str = "io.github.yor42.risutanium";
    const FOREIGN_URI: &str = "content://com.android.externalstorage.documents/document/primary%3ADownload%2Fb.bin";

    // -----------------------------------------------------------------------
    // Fixtures and fakes
    // -----------------------------------------------------------------------

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("risu-native-import-{}-{}", name, uuid::Uuid::new_v4().simple()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn new_slot() -> Arc<Slot> {
        Arc::new(Slot::new())
    }

    /// One container entry as the exporter frames it.
    fn frame(name: &[u8], data: &[u8]) -> Vec<u8> {
        let mut out = Vec::new();
        out.extend_from_slice(&(name.len() as u32).to_le_bytes());
        out.extend_from_slice(name);
        out.extend_from_slice(&(data.len() as u32).to_le_bytes());
        out.extend_from_slice(data);
        out
    }

    fn container(entries: &[(&str, Vec<u8>)]) -> Vec<u8> {
        entries.iter().flat_map(|(name, data)| frame(name.as_bytes(), data)).collect()
    }

    /// A source over memory that records its reads and can change under the job.
    struct TestSource {
        bytes: Mutex<Vec<u8>>,
        reads: Mutex<Vec<(u64, usize)>>,
        on_len: Mutex<Option<Box<dyn Fn() + Send + Sync>>>,
    }

    impl TestSource {
        fn new(bytes: Vec<u8>) -> Arc<TestSource> {
            Arc::new(TestSource { bytes: Mutex::new(bytes), reads: Mutex::new(Vec::new()), on_len: Mutex::new(None) })
        }

        fn max_read(&self) -> usize {
            lock(&self.reads).iter().map(|(_, length)| *length).max().unwrap_or(0)
        }
    }

    impl RangeSource for TestSource {
        fn read_at(&self, offset: u64, buf: &mut [u8]) -> io::Result<usize> {
            lock(&self.reads).push((offset, buf.len()));
            let bytes = lock(&self.bytes);
            if offset >= bytes.len() as u64 {
                return Ok(0);
            }
            let from = offset as usize;
            let n = buf.len().min(bytes.len() - from);
            buf[..n].copy_from_slice(&bytes[from..from + n]);
            Ok(n)
        }

        fn len(&self) -> io::Result<u64> {
            if let Some(hook) = lock(&self.on_len).as_ref() {
                hook();
            }
            Ok(lock(&self.bytes).len() as u64)
        }
    }

    type Hook = Box<dyn Fn(&Path) + Send + Sync>;

    /// An in-memory `FileOps`. With `fold_on` the NFC/NFD pair and the case pair
    /// name one file, as on APFS.
    struct MemOps {
        fold_on: bool,
        files: Mutex<HashMap<String, Vec<u8>>>,
        temps: Mutex<HashMap<PathBuf, Vec<u8>>>,
        events: Mutex<Vec<String>>,
        renames: Mutex<Vec<PathBuf>>,
        appends: Mutex<Vec<usize>>,
        temp_names: Mutex<Vec<String>>,
        /// The paths `create_synced`/`create_empty` received, and the `from` of each rename.
        created: Mutex<Vec<PathBuf>>,
        rename_froms: Mutex<Vec<PathBuf>>,
        counter: AtomicU64,
        on_create: Option<Hook>,
        on_sync_dir: Option<Hook>,
        on_rename: Option<Hook>,
        fail_create: bool,
        fail_sync_file: bool,
        fail_rename: bool,
        fail_open_read: bool,
        /// A batched commit exists; off by default, so every vector of the
        /// per-file steps stays as it was.
        batch_on: bool,
        fail_open_commit: bool,
        /// The 1-based call of `sync_fs` that fails.
        fail_sync_fs: Option<usize>,
        fail_is_file: bool,
        /// The 1-based call of `is_file` that fails.
        fail_is_file_nth: Option<usize>,
        on_sync_fs: Option<Hook>,
        sync_fs_calls: AtomicU64,
        is_file_calls: AtomicU64,
        /// The keys of `files` at each `sync_fs`.
        sync_snapshots: Mutex<Vec<Vec<String>>>,
        /// Every step with the path it touched (a rename also names its target),
        /// in call order.
        trace: Mutex<Vec<(&'static str, PathBuf, Option<PathBuf>)>>,
    }

    impl MemOps {
        fn new() -> MemOps {
            MemOps {
                fold_on: false,
                files: Mutex::new(HashMap::new()),
                temps: Mutex::new(HashMap::new()),
                events: Mutex::new(Vec::new()),
                renames: Mutex::new(Vec::new()),
                appends: Mutex::new(Vec::new()),
                temp_names: Mutex::new(Vec::new()),
                created: Mutex::new(Vec::new()),
                rename_froms: Mutex::new(Vec::new()),
                counter: AtomicU64::new(1),
                on_create: None,
                on_sync_dir: None,
                on_rename: None,
                fail_create: false,
                fail_sync_file: false,
                fail_rename: false,
                fail_open_read: false,
                batch_on: false,
                fail_open_commit: false,
                fail_sync_fs: None,
                fail_is_file: false,
                fail_is_file_nth: None,
                on_sync_fs: None,
                sync_fs_calls: AtomicU64::new(0),
                is_file_calls: AtomicU64::new(0),
                sync_snapshots: Mutex::new(Vec::new()),
                trace: Mutex::new(Vec::new()),
            }
        }

        fn note(&self, what: &'static str, path: &Path) {
            lock(&self.trace).push((what, path.to_path_buf(), None));
        }

        fn count(&self, event: &str) -> usize {
            lock(&self.events).iter().filter(|e| e.as_str() == event).count()
        }

        fn key_of(&self, path: &Path) -> String {
            let text = path.to_string_lossy().replace('\\', "/");
            if self.fold_on {
                text.replace("e\u{301}", "\u{e9}").to_lowercase()
            } else {
                text
            }
        }

        fn put_file(&self, path: &Path, bytes: Vec<u8>) {
            lock(&self.files).insert(self.key_of(path), bytes);
        }

        fn file(&self, path: &Path) -> Option<Vec<u8>> {
            lock(&self.files).get(&self.key_of(path)).cloned()
        }

        fn log(&self, event: &str) {
            lock(&self.events).push(event.to_string());
        }
    }

    impl FileOps for MemOps {
        fn create_synced(&self, temp: &Path, bytes: &[u8]) -> io::Result<()> {
            self.log("create_synced");
            self.note("create_synced", temp);
            lock(&self.created).push(temp.to_path_buf());
            lock(&self.temps).insert(temp.to_path_buf(), bytes.to_vec());
            if let Some(hook) = &self.on_create {
                hook(temp);
            }
            if self.fail_create {
                return Err(io::Error::new(io::ErrorKind::Other, "injected create fault"));
            }
            Ok(())
        }

        fn create_empty(&self, temp: &Path) -> io::Result<()> {
            self.log("create_empty");
            self.note("create_empty", temp);
            lock(&self.created).push(temp.to_path_buf());
            lock(&self.temps).insert(temp.to_path_buf(), Vec::new());
            if let Some(hook) = &self.on_create {
                hook(temp);
            }
            Ok(())
        }

        fn append(&self, temp: &Path, offset: u64, bytes: &[u8]) -> io::Result<()> {
            self.log("append");
            self.note("append", temp);
            lock(&self.appends).push(bytes.len());
            let mut temps = lock(&self.temps);
            let held = temps.get_mut(temp).ok_or_else(|| io::Error::new(io::ErrorKind::NotFound, "no temp"))?;
            if held.len() as u64 != offset {
                return Err(io::Error::new(io::ErrorKind::InvalidData, "wrong offset"));
            }
            held.extend_from_slice(bytes);
            Ok(())
        }

        fn sync_file(&self, path: &Path) -> io::Result<()> {
            self.log("sync_file");
            self.note("sync_file", path);
            if self.fail_sync_file {
                return Err(io::Error::new(io::ErrorKind::Other, "injected sync fault"));
            }
            Ok(())
        }

        fn rename(&self, from: &Path, to: &Path) -> io::Result<()> {
            if let Some(hook) = &self.on_rename {
                hook(to);
            }
            self.log("rename");
            lock(&self.trace).push(("rename", from.to_path_buf(), Some(to.to_path_buf())));
            lock(&self.rename_froms).push(from.to_path_buf());
            if self.fail_rename {
                return Err(io::Error::new(io::ErrorKind::Other, "injected rename fault"));
            }
            let bytes = lock(&self.temps).remove(from).ok_or_else(|| io::Error::new(io::ErrorKind::NotFound, "no temp"))?;
            lock(&self.files).insert(self.key_of(to), bytes);
            lock(&self.renames).push(to.to_path_buf());
            Ok(())
        }

        fn sync_dir(&self, dir: &Path) -> io::Result<()> {
            self.log("sync_dir");
            if let Some(hook) = &self.on_sync_dir {
                hook(dir);
            }
            Ok(())
        }

        fn remove(&self, path: &Path) -> io::Result<()> {
            self.log("remove");
            self.note("remove", path);
            lock(&self.temps).remove(path);
            Ok(())
        }

        fn sleep_ms(&self, _ms: u64) {}

        fn temp_name(&self) -> String {
            let name = format!("risu-write-{:016x}.tmp", self.counter.fetch_add(1, Ordering::SeqCst));
            lock(&self.temp_names).push(name.clone());
            name
        }

        fn create_dir_all(&self, _dir: &Path) -> io::Result<()> {
            Ok(())
        }

        fn is_file(&self, path: &Path) -> io::Result<bool> {
            let call = self.is_file_calls.fetch_add(1, Ordering::SeqCst) + 1;
            if self.fail_is_file || self.fail_is_file_nth == Some(call as usize) {
                return Err(io::Error::new(io::ErrorKind::Other, "injected metadata fault"));
            }
            Ok(self.file(path).is_some())
        }

        fn open_read(&self, path: &Path) -> io::Result<Box<dyn Read + Send>> {
            if self.fail_open_read {
                return Err(io::Error::new(io::ErrorKind::Other, "injected read fault"));
            }
            match self.file(path) {
                Some(bytes) => Ok(Box::new(Cursor::new(bytes))),
                None => Err(io::Error::new(io::ErrorKind::NotFound, "absent")),
            }
        }

        fn create_unflushed(&self, temp: &Path, bytes: &[u8]) -> io::Result<()> {
            self.log("create_unflushed");
            self.note("create_unflushed", temp);
            lock(&self.created).push(temp.to_path_buf());
            lock(&self.temps).insert(temp.to_path_buf(), bytes.to_vec());
            if let Some(hook) = &self.on_create {
                hook(temp);
            }
            if self.fail_create {
                return Err(io::Error::new(io::ErrorKind::Other, "injected create fault"));
            }
            Ok(())
        }

        fn open_fs_commit(&self, dir: &Path) -> Option<io::Result<FsCommitFd>> {
            self.note("open_fs_commit", dir);
            if self.fail_open_commit {
                return Some(Err(io::Error::new(io::ErrorKind::Other, "injected open fault")));
            }
            if self.batch_on {
                Some(Ok(FsCommitFd::detached()))
            } else {
                None
            }
        }

        fn sync_fs(&self, _fd: &FsCommitFd) -> io::Result<()> {
            let call = self.sync_fs_calls.fetch_add(1, Ordering::SeqCst) + 1;
            self.log("sync_fs");
            self.note("sync_fs", Path::new(""));
            let mut keys: Vec<String> = lock(&self.files).keys().cloned().collect();
            keys.sort();
            lock(&self.sync_snapshots).push(keys);
            if let Some(hook) = &self.on_sync_fs {
                hook(Path::new(""));
            }
            if self.fail_sync_fs == Some(call as usize) {
                return Err(io::Error::new(io::ErrorKind::Other, "injected commit fault"));
            }
            Ok(())
        }
    }

    /// The real file system, with a hook after each temp is created.
    struct HookedReal {
        on_create: Hook,
    }

    impl FileOps for HookedReal {
        fn create_synced(&self, temp: &Path, bytes: &[u8]) -> io::Result<()> {
            RealOps.create_synced(temp, bytes)?;
            (self.on_create)(temp);
            Ok(())
        }
        fn create_empty(&self, temp: &Path) -> io::Result<()> {
            RealOps.create_empty(temp)?;
            (self.on_create)(temp);
            Ok(())
        }
        fn append(&self, temp: &Path, offset: u64, bytes: &[u8]) -> io::Result<()> {
            RealOps.append(temp, offset, bytes)
        }
        fn sync_file(&self, path: &Path) -> io::Result<()> {
            RealOps.sync_file(path)
        }
        fn rename(&self, from: &Path, to: &Path) -> io::Result<()> {
            RealOps.rename(from, to)
        }
        fn sync_dir(&self, dir: &Path) -> io::Result<()> {
            RealOps.sync_dir(dir)
        }
        fn remove(&self, path: &Path) -> io::Result<()> {
            RealOps.remove(path)
        }
        fn sleep_ms(&self, ms: u64) {
            RealOps.sleep_ms(ms)
        }
        fn temp_name(&self) -> String {
            RealOps.temp_name()
        }
    }

    /// The real file system with a batched commit that always succeeds, so the
    /// deferred renames run on a real disk.
    struct BatchReal;

    impl FileOps for BatchReal {
        fn create_synced(&self, temp: &Path, bytes: &[u8]) -> io::Result<()> {
            RealOps.create_synced(temp, bytes)
        }
        fn create_empty(&self, temp: &Path) -> io::Result<()> {
            RealOps.create_empty(temp)
        }
        fn append(&self, temp: &Path, offset: u64, bytes: &[u8]) -> io::Result<()> {
            RealOps.append(temp, offset, bytes)
        }
        fn sync_file(&self, path: &Path) -> io::Result<()> {
            RealOps.sync_file(path)
        }
        fn rename(&self, from: &Path, to: &Path) -> io::Result<()> {
            RealOps.rename(from, to)
        }
        fn sync_dir(&self, dir: &Path) -> io::Result<()> {
            RealOps.sync_dir(dir)
        }
        fn remove(&self, path: &Path) -> io::Result<()> {
            RealOps.remove(path)
        }
        fn sleep_ms(&self, ms: u64) {
            RealOps.sleep_ms(ms)
        }
        fn temp_name(&self) -> String {
            RealOps.temp_name()
        }
        fn create_unflushed(&self, temp: &Path, bytes: &[u8]) -> io::Result<()> {
            ImportOps.create_unflushed(temp, bytes)
        }
        fn open_fs_commit(&self, _dir: &Path) -> Option<io::Result<FsCommitFd>> {
            Some(Ok(FsCommitFd::detached()))
        }
        fn sync_fs(&self, _fd: &FsCommitFd) -> io::Result<()> {
            Ok(())
        }
    }

    fn item(ordinal: u32, key: &str, compare: bool, group: u32) -> PlanItem {
        PlanItem { ordinal, key: key.to_string(), compare, group }
    }

    fn open_job(slot: &Slot, source: &Arc<TestSource>, base: &Path) -> String {
        let dynamic: Arc<dyn RangeSource> = source.clone();
        let size = source.len().unwrap();
        let opened = slot.install(dynamic, size, base.to_path_buf()).unwrap();
        opened["job"].as_str().unwrap().to_string()
    }

    /// Every listed row of the job, following the cursor to `end`.
    fn list_all(slot: &Slot, token: &str) -> Vec<Value> {
        let mut rows = Vec::new();
        let mut cursor = 0u64;
        loop {
            let page = slot.list(token, cursor).unwrap();
            rows.extend(page["entries"].as_array().unwrap().iter().cloned());
            cursor = page["cursor"].as_u64().unwrap();
            match page["status"].as_str().unwrap() {
                "next" => continue,
                "end" => return rows,
                other => panic!("the listing ended {}", other),
            }
        }
    }

    fn wait_terminal(slot: &Slot, token: &str) -> Value {
        let started = Instant::now();
        loop {
            let status = slot.status(Some(token), 0).unwrap();
            let state = status["state"].as_str().unwrap().to_string();
            if !matches!(state.as_str(), "opened" | "listed" | "planned" | "copying") {
                return status;
            }
            assert!(started.elapsed() < Duration::from_secs(60), "the job did not end: {}", state);
            std::thread::sleep(Duration::from_millis(2));
        }
    }

    /// Lists, plans and copies; returns the token and the terminal status.
    fn run_job<O: FileOps + Send + Sync + 'static>(
        slot: &Arc<Slot>,
        source: &Arc<TestSource>,
        ops: &Arc<O>,
        base: &Path,
        plan: Vec<PlanItem>,
        workers: Option<u32>,
    ) -> (String, Value) {
        let token = open_job(slot, source, base);
        list_all(slot, &token);
        slot.plan(&token, plan).unwrap();
        start_copy(slot, &token, workers, ops.clone()).unwrap();
        let status = wait_terminal(slot, &token);
        (token, status)
    }

    fn state_of(slot: &Slot) -> String {
        slot.status(None, 0).unwrap()["state"].as_str().unwrap().to_string()
    }

    // The shared vectors.
    fn vector_dir() -> PathBuf {
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../src/ts/drive/tests/binGoldens/native-copy")
    }

    struct Vectors {
        bytes: Vec<u8>,
        json: Value,
    }

    fn vectors() -> Vectors {
        let bytes = fs::read(vector_dir().join("vectors.bin")).unwrap();
        let json: Value = serde_json::from_slice(&fs::read(vector_dir().join("vectors.json")).unwrap()).unwrap();
        Vectors { bytes, json }
    }

    impl Vectors {
        /// The asset plan the page's planner gives: ordinal is the entry's position.
        fn plan(&self) -> Vec<PlanItem> {
            self.json["plan"]
                .as_array()
                .unwrap()
                .iter()
                .enumerate()
                .filter(|(_, entry)| entry["kind"] == "asset")
                .map(|(ordinal, entry)| {
                    item(
                        ordinal as u32,
                        entry["key"].as_str().unwrap(),
                        entry["compare"].as_bool().unwrap(),
                        entry["group"].as_u64().unwrap() as u32,
                    )
                })
                .collect()
        }

        /// The body bytes of the entry at `ordinal`, cut by a frame parser of
        /// this test module (u32 LE name length, name, u32 LE data length,
        /// body), not by the engine's own listing.
        fn body(&self, ordinal: usize) -> Vec<u8> {
            let mut at = 0usize;
            let mut index = 0usize;
            loop {
                let name_len = u32::from_le_bytes(self.bytes[at..at + 4].try_into().unwrap()) as usize;
                let data_at = at + 4 + name_len;
                let data_len = u32::from_le_bytes(self.bytes[data_at..data_at + 4].try_into().unwrap()) as usize;
                let body_at = data_at + 4;
                if index == ordinal {
                    return self.bytes[body_at..body_at + data_len].to_vec();
                }
                at = body_at + data_len;
                index += 1;
            }
        }
    }

    fn list_all_in(bytes: &[u8]) -> Vec<Value> {
        let slot = new_slot();
        let source = TestSource::new(bytes.to_vec());
        let token = open_job(&slot, &source, Path::new("unused"));
        list_all(&slot, &token)
    }

    /// Groups of a plan with more than one member.
    fn fold_groups(plan: &[PlanItem]) -> Vec<Vec<usize>> {
        // Built here, not by `group_queues`, so the tests that use it do not depend on the seam they check.
        let mut by_group: std::collections::BTreeMap<u32, Vec<usize>> = std::collections::BTreeMap::new();
        for (index, entry) in plan.iter().enumerate() {
            by_group.entry(entry.group).or_default().push(index);
        }
        by_group.into_values().filter(|queue| queue.len() > 1).collect()
    }

    // -----------------------------------------------------------------------
    // T7: listing
    // -----------------------------------------------------------------------

    #[test]
    fn t7_listing_of_the_vectors_equals_the_vector_entries() {
        let vectors = vectors();
        let rows = list_all_in(&vectors.bytes);
        let expected = vectors.json["entries"].as_array().unwrap();
        assert_eq!(rows.len(), expected.len());
        for (index, (row, entry)) in rows.iter().zip(expected).enumerate() {
            assert_eq!(row["ordinal"].as_u64().unwrap(), index as u64);
            let raw = general_purpose::STANDARD.decode(row["name"].as_str().unwrap()).unwrap();
            assert_eq!(String::from_utf8(raw).unwrap(), entry["name"].as_str().unwrap());
            assert_eq!(row["dataLength"].as_u64().unwrap(), entry["size"].as_u64().unwrap());
            assert_eq!(row["nameLength"].as_u64().unwrap(), entry["name"].as_str().unwrap().len() as u64);
        }
    }

    #[test]
    fn t7_pages_are_bounded_by_entries_and_by_name_bytes_and_resume_from_the_cursor() {
        let mut many = Vec::new();
        for index in 0..5000u32 {
            many.extend(frame(format!("n{}", index).as_bytes(), b""));
        }
        let slot = new_slot();
        let token = open_job(&slot, &TestSource::new(many), Path::new("unused"));
        let first = slot.list(&token, 0).unwrap();
        assert_eq!(first["entries"].as_array().unwrap().len(), 4096);
        assert_eq!(first["status"], "next");
        let second = slot.list(&token, first["cursor"].as_u64().unwrap()).unwrap();
        assert_eq!(second["entries"].as_array().unwrap().len(), 904);
        assert_eq!(second["entries"][0]["ordinal"], 4096);
        assert_eq!(second["status"], "end");

        // 60,000-byte names: a page stops before the name that would pass 1 MiB.
        let long = "x".repeat(60_000);
        let mut names = Vec::new();
        for _ in 0..30 {
            names.extend(frame(long.as_bytes(), b""));
        }
        let slot = new_slot();
        let token = open_job(&slot, &TestSource::new(names), Path::new("unused"));
        let page = slot.list(&token, 0).unwrap();
        assert_eq!(page["entries"].as_array().unwrap().len(), 17);
        assert_eq!(page["status"], "next");
        // A cursor that is not the job's next offset is refused.
        assert_eq!(slot.list(&token, 5).unwrap_err(), "badCursor");
    }

    #[test]
    fn t7_a_header_or_body_past_the_end_is_truncated_and_never_panics() {
        let mut cases: Vec<Vec<u8>> = Vec::new();
        // A name length far past the end.
        cases.push(u32::MAX.to_le_bytes().to_vec());
        // A partial length field.
        cases.push(vec![1, 0]);
        // A name that fits but no data length.
        let mut no_data_length = 3u32.to_le_bytes().to_vec();
        no_data_length.extend_from_slice(b"abc");
        cases.push(no_data_length);
        // A body past the end, after a good entry.
        let mut body_past_end = frame(b"ok", b"1234");
        body_past_end.extend_from_slice(&1u32.to_le_bytes());
        body_past_end.push(b'n');
        body_past_end.extend_from_slice(&u32::MAX.to_le_bytes());
        cases.push(body_past_end);
        for bytes in cases {
            let slot = new_slot();
            let token = open_job(&slot, &TestSource::new(bytes), Path::new("unused"));
            let page = slot.list(&token, 0).unwrap();
            assert_eq!(page["status"], "truncated");
        }
        // The good entry before a bad tail is still listed.
        let mut tail = frame(b"ok", b"1234");
        tail.extend_from_slice(&[9, 9]);
        let slot = new_slot();
        let token = open_job(&slot, &TestSource::new(tail), Path::new("unused"));
        let page = slot.list(&token, 0).unwrap();
        assert_eq!(page["entries"].as_array().unwrap().len(), 1);
        assert_eq!(page["status"], "truncated");
    }

    #[test]
    fn t7_an_empty_source_lists_to_end() {
        let slot = new_slot();
        let token = open_job(&slot, &TestSource::new(Vec::new()), Path::new("unused"));
        let page = slot.list(&token, 0).unwrap();
        assert_eq!(page["status"], "end");
        assert!(page["entries"].as_array().unwrap().is_empty());
    }

    #[test]
    fn t7_sample_windows_are_bounded() {
        let bytes: Vec<u8> = (0..10_000u32).map(|n| (n % 251) as u8).collect();
        let slot = new_slot();
        let token = open_job(&slot, &TestSource::new(bytes.clone()), Path::new("unused"));
        let windows = slot.sample(&token, &[0, 9_000, 20_000]).unwrap();
        assert_eq!(general_purpose::STANDARD.decode(&windows[0]).unwrap(), bytes[..4096]);
        assert_eq!(general_purpose::STANDARD.decode(&windows[1]).unwrap(), bytes[9_000..]);
        assert_eq!(windows[2], "");
        assert_eq!(slot.sample(&token, &[0; 9]).unwrap_err(), "overBound");
    }

    // -----------------------------------------------------------------------
    // T13: plan validation and the memory bound
    // -----------------------------------------------------------------------

    #[test]
    fn t13_ordinals_must_be_listed_and_strictly_ascending_across_pages() {
        let bytes = container(&[("a", vec![1]), ("b", vec![2]), ("c", vec![3])]);
        let slot = new_slot();
        let token = open_job(&slot, &TestSource::new(bytes), Path::new("unused"));
        list_all(&slot, &token);
        assert_eq!(slot.plan(&token, vec![item(3, "assets/x", false, 0)]).unwrap_err(), "badOrdinal");
        assert_eq!(
            slot.plan(&token, vec![item(1, "assets/x", false, 0), item(1, "assets/y", false, 1)]).unwrap_err(),
            "badOrdinal"
        );
        assert_eq!(
            slot.plan(&token, vec![item(2, "assets/x", false, 0), item(1, "assets/y", false, 1)]).unwrap_err(),
            "badOrdinal"
        );
        slot.plan(&token, vec![item(1, "assets/x", false, 0)]).unwrap();
        // A later page repeats or descends below the last accepted ordinal.
        assert_eq!(slot.plan(&token, vec![item(1, "assets/y", false, 1)]).unwrap_err(), "badOrdinal");
        assert_eq!(slot.plan(&token, vec![item(0, "assets/y", false, 1)]).unwrap_err(), "badOrdinal");
        slot.plan(&token, vec![item(2, "assets/y", false, 1)]).unwrap();
        // A refused page changed nothing: the plan holds the two accepted entries.
        assert_eq!(slot.status(Some(&token), 0).unwrap()["planned"], 2);
    }

    #[test]
    fn t13_a_plan_before_the_listing_ends_or_with_a_long_key_is_refused() {
        let mut many = Vec::new();
        for index in 0..5000u32 {
            many.extend(frame(format!("n{}", index).as_bytes(), b""));
        }
        let slot = new_slot();
        let token = open_job(&slot, &TestSource::new(many), Path::new("unused"));
        slot.list(&token, 0).unwrap();
        assert_eq!(slot.plan(&token, vec![item(0, "assets/x", false, 0)]).unwrap_err(), "badState");
        let slot = new_slot();
        let token = open_job(&slot, &TestSource::new(container(&[("a", vec![1])])), Path::new("unused"));
        list_all(&slot, &token);
        let long_key = format!("assets/{}", "k".repeat(MAX_KEY_BYTES));
        assert_eq!(slot.plan(&token, vec![item(0, &long_key, false, 0)]).unwrap_err(), "badKey");
    }

    #[test]
    fn t13_the_memory_bound_refuses_a_list_and_a_plan_that_pass_it() {
        let entries: Vec<(&str, Vec<u8>)> = vec![("a", vec![1]), ("b", vec![2]), ("c", vec![3]), ("d", vec![4])];
        let bytes = container(&entries);
        // 4 listed entries are 96 bytes.
        let small = Arc::new(Slot::with_bound(95));
        let token = open_job(&small, &TestSource::new(bytes.clone()), Path::new("unused"));
        assert_eq!(small.list(&token, 0).unwrap_err(), "overBound");
        let exact = Arc::new(Slot::with_bound(96));
        let token = open_job(&exact, &TestSource::new(bytes.clone()), Path::new("unused"));
        list_all(&exact, &token);
        // One more byte of plan passes the bound.
        assert_eq!(exact.plan(&token, vec![item(0, "k", false, 0)]).unwrap_err(), "overBound");
        // A one-byte key costs its length plus the plan entry's overhead and invalid-record reserve.
        let entry = 1 + PLAN_ENTRY_BYTES;
        let roomy = Arc::new(Slot::with_bound(96 + entry));
        let token = open_job(&roomy, &TestSource::new(bytes.clone()), Path::new("unused"));
        list_all(&roomy, &token);
        roomy.plan(&token, vec![item(0, "k", false, 0)]).unwrap();
        assert_eq!(roomy.plan(&token, vec![item(1, "k", false, 0)]).unwrap_err(), "overBound");
        // A bound that fits the key and its 20-byte overhead, but not the
        // invalid-record reserve, refuses it.
        assert!(INVALID_RECORD_RESERVE_BYTES >= 8);
        let tight = Arc::new(Slot::with_bound(96 + 1 + 20));
        let token = open_job(&tight, &TestSource::new(bytes), Path::new("unused"));
        list_all(&tight, &token);
        assert_eq!(tight.plan(&token, vec![item(0, "k", false, 0)]).unwrap_err(), "overBound");
    }

    #[test]
    fn t13_refused_entries_cost_a_fixed_record_and_share_one_table_entry_per_reason() {
        let entries: Vec<(&str, Vec<u8>)> = (0..6).map(|_| ("n", vec![1u8])).collect();
        let bytes = container(&entries);
        let base = scratch("t13-invalid");
        let ops = Arc::new(MemOps::new());
        let slot = new_slot();
        // Two distinct refusals, three entries each; none is written.
        let plan: Vec<PlanItem> = (0..6u32)
            .map(|n| item(n, if n % 2 == 0 { "database/x" } else { "assets/../x" }, false, n))
            .collect();
        let (_, status) = run_job(&slot, &TestSource::new(bytes), &ops, &base, plan, None);
        assert_eq!(status["state"], "done");
        assert_eq!(status["counts"]["invalid"], 6);
        {
            let invalid = lock(&slot.progress.invalid);
            assert_eq!(invalid.records.len(), 6);
            assert_eq!(invalid.reasons.len(), 2);
            assert_eq!(std::mem::size_of_val(&invalid.records[0]), 8);
        }
        let reasons: Vec<String> = status["invalid"].as_array().unwrap().iter().map(|e| e["reason"].as_str().unwrap().to_string()).collect();
        assert_eq!(reasons.len(), 6);
        assert_eq!(reasons[0], reasons[2]);
        assert_ne!(reasons[0], reasons[1]);
        // Past the table cap, and for an over-long reason, a record names the fixed reason.
        let mut list = InvalidList::new();
        for n in 0..(MAX_REASONS as u32 + 5) {
            list.push(n, &format!("reason {}", n));
        }
        assert_eq!(list.reasons.len(), MAX_REASONS);
        assert_eq!(list.records.len(), MAX_REASONS + 5);
        assert_eq!(list.reason(list.records[MAX_REASONS].1), OTHER_REASON);
        assert_eq!(list.reason(list.records[0].1), "reason 0");
        // An over-long reason is not kept, even with room in the table.
        let mut fresh = InvalidList::new();
        fresh.push(1, &"x".repeat(MAX_REASON_BYTES + 1));
        assert!(fresh.reasons.is_empty());
        assert_eq!(fresh.reason(fresh.records[0].1), OTHER_REASON);
        // A cleared list keeps no capacity from an earlier job.
        list.clear();
        assert_eq!(list.records.capacity(), 0);
        assert_eq!(list.reasons.capacity(), 0);
    }

    #[test]
    fn t13_a_name_over_64_kib_is_over_bound() {
        let slot = new_slot();
        let token = open_job(&slot, &TestSource::new(frame(&vec![b'n'; MAX_NAME_BYTES + 1], b"")), Path::new("unused"));
        assert_eq!(slot.list(&token, 0).unwrap_err(), "overBound");
        let slot = new_slot();
        let token = open_job(&slot, &TestSource::new(frame(&vec![b'n'; MAX_NAME_BYTES], b"")), Path::new("unused"));
        assert_eq!(slot.list(&token, 0).unwrap()["entries"].as_array().unwrap().len(), 1);
    }

    // -----------------------------------------------------------------------
    // T8: keys
    // -----------------------------------------------------------------------

    #[test]
    fn t8_a_key_outside_assets_is_invalid_and_the_job_continues() {
        let bytes = container(&[("a", vec![1]), ("b", vec![2]), ("c", vec![3]), ("d", vec![4])]);
        let base = scratch("t8");
        let ops = Arc::new(MemOps::new());
        let plan = vec![
            item(0, "database/x", false, 0),
            item(1, "assets/../x", false, 1),
            item(2, "assets/ok.png", false, 2),
            item(3, "assets/.hidden", false, 3),
        ];
        let (token, status) = run_job(&new_slot(), &TestSource::new(bytes), &ops, &base, plan, None);
        assert_eq!(status["state"], "done");
        assert_eq!(status["counts"]["written"], 1);
        assert_eq!(status["counts"]["invalid"], 3);
        let reported: Vec<u64> = status["invalid"].as_array().unwrap().iter().map(|e| e["ordinal"].as_u64().unwrap()).collect();
        assert_eq!(reported, vec![0, 1, 3]);
        assert!(status["invalid"][0]["reason"].as_str().unwrap().len() > 3);
        assert_eq!(lock(&ops.files).len(), 1, "{}", token);
        assert_eq!(ops.file(&base.join("assets").join("ok.png")), Some(vec![3]));
    }

    // -----------------------------------------------------------------------
    // T6, T11: the source changes, short reads, pieces
    // -----------------------------------------------------------------------

    fn four_entries() -> (Vec<u8>, Vec<PlanItem>) {
        let bytes = container(&[("a", vec![1; 10]), ("b", vec![2; 10]), ("c", vec![3; 10]), ("d", vec![4; 10])]);
        let plan = (0..4).map(|n| item(n, &format!("assets/k{}", n), false, n)).collect();
        (bytes, plan)
    }

    fn copy_with_change(change: impl FnOnce(&mut Vec<u8>)) -> (Value, Arc<MemOps>) {
        let (bytes, plan) = four_entries();
        let base = scratch("t6");
        let slot = new_slot();
        let source = TestSource::new(bytes);
        let ops = Arc::new(MemOps::new());
        let token = open_job(&slot, &source, &base);
        list_all(&slot, &token);
        slot.plan(&token, plan).unwrap();
        change(&mut lock(&source.bytes));
        start_copy(&slot, &token, None, ops.clone()).unwrap();
        (wait_terminal(&slot, &token), ops)
    }

    #[test]
    fn t6_a_changed_name_stops_the_copy_and_leaves_later_entries_unwritten() {
        // Entry 1 starts at byte 19; its name byte is at 19 + 4.
        let (status, ops) = copy_with_change(|bytes| bytes[23] = b'Z');
        assert_eq!(status["state"], "changed");
        assert_eq!(status["counts"]["written"], 1);
        assert_eq!(lock(&ops.files).len(), 1);
    }

    #[test]
    fn t6_a_changed_data_length_or_name_length_stops_the_copy() {
        // The data length of entry 2 (starts at 38; length field at 38 + 4 + 1).
        let (status, ops) = copy_with_change(|bytes| bytes[43] = 11);
        assert_eq!(status["state"], "changed");
        assert_eq!(status["counts"]["written"], 2);
        assert_eq!(lock(&ops.files).len(), 2);
        // The name length of entry 3 (starts at 57), same total size.
        let (status, ops) = copy_with_change(|bytes| bytes[57] = 2);
        assert_eq!(status["state"], "changed");
        assert_eq!(status["counts"]["written"], 3);
        assert_eq!(lock(&ops.files).len(), 3);
    }

    #[test]
    fn t6_a_size_change_is_caught_at_the_256th_entry_and_at_the_end() {
        // 300 entries, then the source grows: the check at the 256th entry stops it.
        let entries: Vec<(String, Vec<u8>)> = (0..300).map(|n| (format!("e{}", n), vec![n as u8; 3])).collect();
        let bytes: Vec<u8> = entries.iter().flat_map(|(name, data)| frame(name.as_bytes(), data)).collect();
        let plan: Vec<PlanItem> = (0..300).map(|n| item(n, &format!("assets/k{}", n), false, n)).collect();
        let base = scratch("t6-size");
        let slot = new_slot();
        let source = TestSource::new(bytes);
        let ops = Arc::new(MemOps::new());
        let token = open_job(&slot, &source, &base);
        list_all(&slot, &token);
        slot.plan(&token, plan).unwrap();
        lock(&source.bytes).push(0);
        start_copy(&slot, &token, None, ops.clone()).unwrap();
        let status = wait_terminal(&slot, &token);
        assert_eq!(status["state"], "changed");
        assert_eq!(status["counts"]["written"], 255);

        // Fewer than 256 entries: the closing check still ends `changed`, after the writes.
        let (status, _) = copy_with_change(|bytes| bytes.push(0));
        assert_eq!(status["state"], "changed");
        assert_eq!(status["counts"]["written"], 4);
    }

    #[test]
    fn t6_workers_stop_on_a_change_too() {
        let (bytes, plan) = four_entries();
        let base = scratch("t6-workers");
        let slot = new_slot();
        let source = TestSource::new(bytes);
        let ops = Arc::new(MemOps::new());
        let token = open_job(&slot, &source, &base);
        list_all(&slot, &token);
        slot.plan(&token, plan).unwrap();
        lock(&source.bytes)[23] = b'Z';
        start_copy(&slot, &token, Some(4), ops.clone()).unwrap();
        assert_eq!(wait_terminal(&slot, &token)["state"], "changed");
    }

    #[test]
    fn t11_a_large_entry_is_read_and_written_in_pieces_of_at_most_one_mib() {
        let big: Vec<u8> = (0..5 * 1024 * 1024u32).map(|n| (n % 253) as u8).collect();
        let bytes = container(&[("big", big.clone())]);
        let base = scratch("t11");
        let source = TestSource::new(bytes);
        let ops = Arc::new(MemOps::new());
        let plan = vec![item(0, "assets/big.bin", false, 0)];
        let (_, status) = run_job(&new_slot(), &source, &ops, &base, plan, None);
        assert_eq!(status["state"], "done");
        assert_eq!(ops.file(&base.join("assets").join("big.bin")), Some(big));
        let appends = lock(&ops.appends).clone();
        assert_eq!(appends.len(), 5);
        assert!(appends.iter().all(|n| *n <= 1024 * 1024));
        // The copy-time read of the header carries the first piece.
        let reads = lock(&source.reads).clone();
        assert!(reads.iter().any(|(offset, length)| *offset == 0 && *length == 8 + 3 + 1024 * 1024));
        // No read is sized to the entry: the largest is the header plus one piece.
        assert_eq!(source.max_read(), 1024 * 1024 + 8 + 3);
    }

    #[test]
    fn t11_a_short_read_is_source_read_and_writes_no_target() {
        let big = vec![7u8; 3 * 1024 * 1024];
        let bytes = container(&[("big", big)]);
        let base = scratch("t11-short");
        let slot = new_slot();
        let source = TestSource::new(bytes);
        let ops = Arc::new(MemOps::new());
        let token = open_job(&slot, &source, &base);
        list_all(&slot, &token);
        slot.plan(&token, vec![item(0, "assets/big.bin", false, 0)]).unwrap();
        // The source ends inside the second piece.
        lock(&source.bytes).truncate(2 * 1024 * 1024 - 100);
        start_copy(&slot, &token, None, ops.clone()).unwrap();
        let status = wait_terminal(&slot, &token);
        assert_eq!(status["state"], "sourceRead");
        assert!(lock(&ops.files).is_empty());
        assert!(lock(&ops.temps).is_empty(), "the cut temp is removed");

        // A source that ends inside the first read.
        let slot = new_slot();
        let source = TestSource::new(container(&[("big", vec![7u8; 1000])]));
        let token = open_job(&slot, &source, &base);
        list_all(&slot, &token);
        slot.plan(&token, vec![item(0, "assets/big.bin", false, 0)]).unwrap();
        lock(&source.bytes).truncate(500);
        let ops = Arc::new(MemOps::new());
        start_copy(&slot, &token, None, ops.clone()).unwrap();
        assert_eq!(wait_terminal(&slot, &token)["state"], "sourceRead");
        assert!(lock(&ops.files).is_empty());
    }

    // -----------------------------------------------------------------------
    // T9: compare
    // -----------------------------------------------------------------------

    fn one_entry_run(data: Vec<u8>, compare: bool, prepare: impl FnOnce(&Path), ops: Arc<MemOps>, base: &Path) -> Value {
        prepare(base);
        let source = TestSource::new(container(&[("n", data)]));
        run_job(&new_slot(), &source, &ops, base, vec![item(0, "assets/t.bin", compare, 0)], None).1
    }

    #[test]
    fn t9_an_identical_target_is_present_and_nothing_is_written() {
        let base = scratch("t9-same");
        let ops = Arc::new(MemOps::new());
        let target = base.join("assets").join("t.bin");
        ops.put_file(&target, vec![5; 100]);
        let status = one_entry_run(vec![5; 100], true, |_| {}, ops.clone(), &base);
        assert_eq!(status["state"], "done");
        assert_eq!(status["counts"]["present"], 1);
        assert_eq!(status["counts"]["written"], 0);
        assert!(lock(&ops.events).iter().all(|event| event != "create_synced" && event != "create_empty" && event != "rename"));
    }

    #[test]
    fn t9_a_difference_or_a_missing_judge_writes() {
        let target_of = |base: &Path| base.join("assets").join("t.bin");
        // Last byte differs.
        let base = scratch("t9-last");
        let ops = Arc::new(MemOps::new());
        let mut old = vec![5u8; 100];
        old[99] = 6;
        ops.put_file(&target_of(&base), old);
        let status = one_entry_run(vec![5; 100], true, |_| {}, ops.clone(), &base);
        assert_eq!(status["counts"]["written"], 1);
        assert_eq!(ops.file(&target_of(&base)), Some(vec![5; 100]));
        // Shorter, longer.
        for old in [vec![5u8; 99], vec![5u8; 101], Vec::new()] {
            let base = scratch("t9-size");
            let ops = Arc::new(MemOps::new());
            ops.put_file(&target_of(&base), old);
            let status = one_entry_run(vec![5; 100], true, |_| {}, ops.clone(), &base);
            assert_eq!(status["counts"]["written"], 1);
            assert_eq!(ops.file(&target_of(&base)), Some(vec![5; 100]));
        }
        // compare false: identical bytes are still written.
        let base = scratch("t9-nocompare");
        let ops = Arc::new(MemOps::new());
        ops.put_file(&target_of(&base), vec![5; 100]);
        let status = one_entry_run(vec![5; 100], false, |_| {}, ops.clone(), &base);
        assert_eq!(status["counts"]["written"], 1);
        assert_eq!(status["counts"]["present"], 0);
        // A read error of the target: any doubt writes.
        let base = scratch("t9-readerr");
        let mut faulty = MemOps::new();
        faulty.fail_open_read = true;
        let ops = Arc::new(faulty);
        ops.put_file(&target_of(&base), vec![5; 100]);
        let status = one_entry_run(vec![5; 100], true, |_| {}, ops.clone(), &base);
        assert_eq!(status["counts"]["written"], 1);
    }

    #[test]
    fn t9_an_entry_of_several_pieces_is_compared_to_its_last_byte() {
        let data: Vec<u8> = (0..2_500_000u32).map(|n| (n % 241) as u8).collect();
        let target_of = |base: &Path| base.join("assets").join("t.bin");
        let base = scratch("t9-multi");
        let ops = Arc::new(MemOps::new());
        ops.put_file(&target_of(&base), data.clone());
        let status = one_entry_run(data.clone(), true, |_| {}, ops, &base);
        assert_eq!(status["counts"]["present"], 1);
        let mut changed = data.clone();
        *changed.last_mut().unwrap() ^= 1;
        let base = scratch("t9-multi-diff");
        let ops = Arc::new(MemOps::new());
        ops.put_file(&target_of(&base), changed);
        let status = one_entry_run(data.clone(), true, |_| {}, ops.clone(), &base);
        assert_eq!(status["counts"]["written"], 1);
        assert_eq!(ops.file(&target_of(&base)), Some(data));
    }

    #[test]
    fn t9_a_directory_at_the_target_is_never_replaced_or_left_with_a_temp() {
        let base = scratch("t9-dir");
        let target = base.join("assets").join("t.bin");
        fs::create_dir_all(&target).unwrap();
        let source = TestSource::new(container(&[("n", vec![1; 10])]));
        let (_, status) = run_job(&new_slot(), &source, &Arc::new(RealOps), &base, vec![item(0, "assets/t.bin", true, 0)], None);
        assert_eq!(status["state"], "failed");
        assert!(target.is_dir());
        let leftovers: Vec<String> = fs::read_dir(base.join("assets"))
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
            .filter(|name| is_temp_name(name))
            .collect();
        assert!(leftovers.is_empty(), "{:?}", leftovers);
    }

    // -----------------------------------------------------------------------
    // T10: durability order and state at the end
    // -----------------------------------------------------------------------

    #[test]
    fn t10_the_steps_of_a_large_and_a_small_write_run_in_order_with_sweepable_temps() {
        let base = scratch("t10-order");
        let ops = Arc::new(MemOps::new());
        let bytes = container(&[("big", vec![1; 2_500_000]), ("small", vec![2; 10])]);
        let plan = vec![item(0, "assets/big.bin", false, 0), item(1, "assets/small.bin", false, 1)];
        let (_, status) = run_job(&new_slot(), &TestSource::new(bytes), &ops, &base, plan, None);
        assert_eq!(status["state"], "done");
        let events = lock(&ops.events).clone();
        assert_eq!(
            events,
            vec![
                "create_empty", "append", "append", "append", "sync_file", "rename", "create_synced", "rename", "sync_dir",
                "sync_dir"
            ]
        );
        let names = lock(&ops.temp_names).clone();
        assert_eq!(names.len(), 2);
        assert!(names.iter().all(|name| is_temp_name(name)));
        // The paths the write actually creates and renames carry the sweep name
        // and sit in the target's directory, for the multi-piece and the single-piece entry.
        let created = lock(&ops.created).clone();
        let froms = lock(&ops.rename_froms).clone();
        assert_eq!(created.len(), 2);
        assert_eq!(froms, created);
        let directory = base.join("assets");
        for path in created.iter().chain(froms.iter()) {
            let name = path.file_name().unwrap().to_string_lossy().into_owned();
            assert!(is_temp_name(&name), "{}", name);
            assert_eq!(path.parent(), Some(directory.as_path()));
        }
    }

    #[test]
    fn t10_a_sync_or_rename_fault_keeps_the_old_target_and_removes_the_temp() {
        let target_of = |base: &Path| base.join("assets").join("t.bin");
        let big = vec![3u8; 2_500_000];
        for (data, fault) in [(big.clone(), "sync_file"), (vec![3u8; 10], "create"), (vec![3u8; 10], "rename"), (big, "rename")] {
            let base = scratch("t10-fault");
            let mut ops = MemOps::new();
            match fault {
                "sync_file" => ops.fail_sync_file = true,
                "create" => ops.fail_create = true,
                _ => ops.fail_rename = true,
            }
            let ops = Arc::new(ops);
            ops.put_file(&target_of(&base), vec![9; 4]);
            let status = one_entry_run(data, false, |_| {}, ops.clone(), &base);
            assert_eq!(status["state"], "failed", "{}", fault);
            assert_eq!(ops.file(&target_of(&base)), Some(vec![9; 4]), "{}", fault);
            assert!(lock(&ops.temps).is_empty(), "{}", fault);
        }
    }

    #[test]
    fn t10_the_job_is_copying_inside_the_last_flush_and_the_closing_size_check() {
        let slot = new_slot();
        let base = scratch("t10-state");
        let seen_flush: Arc<Mutex<Vec<String>>> = Arc::new(Mutex::new(Vec::new()));
        let seen_len: Arc<Mutex<Vec<String>>> = Arc::new(Mutex::new(Vec::new()));
        let mut ops = MemOps::new();
        {
            let slot = slot.clone();
            let seen = seen_flush.clone();
            ops.on_sync_dir = Some(Box::new(move |_| lock(&seen).push(state_of(&slot))));
        }
        let ops = Arc::new(ops);
        let source = TestSource::new(container(&[("a", vec![1; 10])]));
        {
            let slot = slot.clone();
            let seen = seen_len.clone();
            *lock(&source.on_len) = Some(Box::new(move || lock(&seen).push(state_of(&slot))));
        }
        let (_, status) = run_job(&slot, &source, &ops, &base, vec![item(0, "assets/a.bin", false, 0)], None);
        assert_eq!(status["state"], "done");
        let flushed = lock(&seen_flush).clone();
        assert!(!flushed.is_empty());
        assert!(flushed.iter().all(|state| state == "copying"), "{:?}", flushed);
        let lens = lock(&seen_len).clone();
        assert_eq!(lens.last().map(String::as_str), Some("copying"));
        // The closing check comes after the flush: the last flush precedes the last length call.
        assert!(lock(&ops.events).last().map(String::as_str) == Some("sync_dir"));
    }

    #[test]
    fn t10_real_temp_names_are_sweepable() {
        assert!(is_temp_name(&RealOps.temp_name()));
    }

    #[test]
    fn tc2_a_directory_at_the_target_fails_a_batched_copy_and_leaves_no_temp() {
        let base = scratch("tc2-dir");
        let target = base.join("assets").join("t.bin");
        fs::create_dir_all(&target).unwrap();
        let source = TestSource::new(container(&[("n", vec![1; 10])]));
        let (_, status) = run_job(&new_slot(), &source, &Arc::new(BatchReal), &base, vec![item(0, "assets/t.bin", true, 0)], None);
        assert_eq!(status["state"], "failed");
        assert!(target.is_dir());
        let leftovers: Vec<String> = fs::read_dir(base.join("assets"))
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
            .filter(|name| is_temp_name(name))
            .collect();
        assert!(leftovers.is_empty(), "{:?}", leftovers);
    }

    // -----------------------------------------------------------------------
    // TB: the batched commit
    // -----------------------------------------------------------------------

    fn batch_ops() -> MemOps {
        let mut ops = MemOps::new();
        ops.batch_on = true;
        ops
    }

    fn at(base: &Path, key: &str) -> PathBuf {
        base.join("assets").join(key.trim_start_matches("assets/"))
    }

    /// Runs `count` small fresh entries, each alone in its group, in plan order.
    fn fresh_run(ops: &Arc<MemOps>, base: &Path, count: usize) -> Value {
        let mut bytes = Vec::new();
        let mut plan = Vec::new();
        for index in 0..count {
            bytes.extend(frame(format!("n{}", index).as_bytes(), &[(index % 251) as u8; 8]));
            plan.push(item(index as u32, &format!("assets/f{}.bin", index), false, index as u32));
        }
        run_job(&new_slot(), &TestSource::new(bytes), ops, base, plan, None).1
    }

    /// The renames that follow each `sync_fs`, up to the next one.
    fn renames_after_each_sync_fs(events: &[String]) -> Vec<usize> {
        let mut out: Vec<usize> = Vec::new();
        for event in events {
            match event.as_str() {
                "sync_fs" => out.push(0),
                "rename" => {
                    if let Some(last) = out.last_mut() {
                        *last += 1;
                    }
                }
                _ => {}
            }
        }
        out
    }

    fn strings(names: &[&str]) -> Vec<String> {
        names.iter().map(|name| name.to_string()).collect()
    }

    #[test]
    fn tb1_fresh_targets_wait_for_the_commit_and_existing_ones_keep_their_flush() {
        let base = scratch("tb1");
        let ops = Arc::new(batch_ops());
        ops.put_file(&at(&base, "c.bin"), vec![0; 5]);
        ops.put_file(&at(&base, "d.bin"), vec![0; 5]);
        let bodies = [vec![1u8; 2_500_000], vec![2u8; 10], vec![3u8; 10], vec![4u8; 2_500_000]];
        let source = TestSource::new(container(&[
            ("a", bodies[0].clone()),
            ("b", bodies[1].clone()),
            ("c", bodies[2].clone()),
            ("d", bodies[3].clone()),
        ]));
        let plan = vec![
            item(0, "assets/a.bin", false, 0),
            item(1, "assets/b.bin", false, 1),
            item(2, "assets/c.bin", false, 2),
            item(3, "assets/d.bin", false, 3),
        ];
        let (_, status) = run_job(&new_slot(), &source, &ops, &base, plan, None);
        assert_eq!(status["state"], "done");
        assert_eq!(
            lock(&ops.events).clone(),
            strings(&[
                "create_empty", "append", "append", "append", "create_unflushed", "create_synced", "rename", "create_empty",
                "append", "append", "append", "sync_file", "rename", "sync_fs", "rename", "rename", "sync_dir", "sync_dir"
            ])
        );
        // At the commit neither fresh target had its final name yet.
        let snapshots = lock(&ops.sync_snapshots).clone();
        assert_eq!(snapshots.len(), 1);
        assert!(!snapshots[0].iter().any(|key| key.ends_with("/a.bin") || key.ends_with("/b.bin")), "{:?}", snapshots[0]);
        for (name, body) in ["a", "b", "c", "d"].iter().zip(&bodies) {
            assert_eq!(ops.file(&at(&base, &format!("{}.bin", name))).as_ref(), Some(body), "{}", name);
        }
    }

    #[test]
    fn tb2_the_job_is_copying_inside_the_commit_and_the_size_check_follows_the_last_rename() {
        let slot = new_slot();
        let base = scratch("tb2");
        let at_commit: Arc<Mutex<Vec<String>>> = Arc::new(Mutex::new(Vec::new()));
        let mut ops = batch_ops();
        {
            let slot = slot.clone();
            let seen = at_commit.clone();
            ops.on_sync_fs = Some(Box::new(move |_| lock(&seen).push(state_of(&slot))));
        }
        let ops = Arc::new(ops);
        let source = TestSource::new(container(&[("a", vec![1; 10]), ("b", vec![2; 10])]));
        let at_len: Arc<Mutex<Vec<(String, usize)>>> = Arc::new(Mutex::new(Vec::new()));
        {
            let slot = slot.clone();
            let seen = at_len.clone();
            let ops = ops.clone();
            *lock(&source.on_len) = Some(Box::new(move || lock(&seen).push((state_of(&slot), ops.count("rename")))));
        }
        let plan = vec![item(0, "assets/a.bin", false, 0), item(1, "assets/b.bin", false, 1)];
        let (_, status) = run_job(&slot, &source, &ops, &base, plan, None);
        assert_eq!(status["state"], "done");
        assert_eq!(lock(&at_commit).clone(), strings(&["copying"]));
        assert_eq!(lock(&at_len).last().cloned(), Some(("copying".to_string(), 2)));
    }

    #[test]
    fn tb3_a_failed_final_commit_renames_nothing_removes_the_temps_and_skips_the_directory_flush() {
        let base = scratch("tb3");
        let mut ops = batch_ops();
        ops.fail_sync_fs = Some(1);
        let ops = Arc::new(ops);
        ops.put_file(&at(&base, "c.bin"), vec![9; 4]);
        let source = TestSource::new(container(&[("a", vec![1; 10]), ("b", vec![2; 10]), ("c", vec![3; 10])]));
        let plan = vec![
            item(0, "assets/a.bin", false, 0),
            item(1, "assets/b.bin", false, 1),
            item(2, "assets/c.bin", false, 2),
        ];
        let (_, status) = run_job(&new_slot(), &source, &ops, &base, plan, None);
        assert_eq!(status["state"], "failed");
        assert!(status["failure"].as_str().unwrap().contains("batch commit"), "{}", status["failure"]);
        let events = lock(&ops.events).clone();
        let commit = events.iter().position(|event| event == "sync_fs").unwrap();
        assert!(events[commit..].iter().all(|event| event != "rename" && event != "sync_dir"), "{:?}", events);
        assert_eq!(ops.file(&at(&base, "a.bin")), None);
        assert_eq!(ops.file(&at(&base, "b.bin")), None);
        assert!(lock(&ops.temps).is_empty());
        // The existing target was replaced by its own flushed write.
        assert_eq!(ops.file(&at(&base, "c.bin")), Some(vec![3; 10]));
    }

    #[test]
    fn tb3b_a_failed_intermediate_commit_stops_the_copy_with_nothing_renamed() {
        let base = scratch("tb3b");
        let mut ops = batch_ops();
        ops.fail_sync_fs = Some(1);
        let ops = Arc::new(ops);
        let status = fresh_run(&ops, &base, 1001);
        assert_eq!(status["state"], "failed");
        assert_eq!(ops.count("sync_fs"), 1);
        assert_eq!(ops.count("rename"), 0);
        assert_eq!(ops.count("sync_dir"), 0);
        assert!(lock(&ops.files).is_empty());
        assert!(lock(&ops.temps).is_empty());
    }

    #[test]
    fn tb3c_a_failed_deferred_rename_fails_the_copy_and_removes_the_temps() {
        let base = scratch("tb3c");
        let mut ops = batch_ops();
        ops.fail_rename = true;
        let ops = Arc::new(ops);
        let status = fresh_run(&ops, &base, 2);
        assert_eq!(status["state"], "failed");
        assert_eq!(ops.count("sync_fs"), 1);
        assert_eq!(ops.count("rename"), 1);
        assert_eq!(ops.count("sync_dir"), 0);
        assert!(lock(&ops.temps).is_empty());
        assert!(lock(&ops.files).is_empty());
    }

    #[test]
    fn tb4_a_copy_that_writes_nothing_commits_nothing() {
        let base = scratch("tb4");
        let ops = Arc::new(batch_ops());
        ops.put_file(&at(&base, "a.bin"), vec![1; 10]);
        ops.put_file(&at(&base, "b.bin"), vec![2; 10]);
        let source = TestSource::new(container(&[("a", vec![1; 10]), ("b", vec![2; 10])]));
        let plan = vec![item(0, "assets/a.bin", true, 0), item(1, "assets/b.bin", true, 1)];
        let (_, status) = run_job(&new_slot(), &source, &ops, &base, plan, None);
        assert_eq!(status["state"], "done");
        assert_eq!(status["counts"]["present"], 2);
        assert_eq!(ops.count("sync_fs"), 0);
        let events = lock(&ops.events).clone();
        assert!(events.iter().all(|event| !event.starts_with("create") && event != "rename"), "{:?}", events);
    }

    #[test]
    fn tb5_a_stopped_copy_commits_and_renames_nothing_and_removes_its_temps() {
        for variant in ["changed", "sourceRead", "failed"] {
            let base = scratch("tb5");
            let big = vec![3u8; 2_500_000];
            let third = if variant == "failed" { big } else { vec![3; 10] };
            let source = TestSource::new(container(&[("n", vec![1; 10]), ("n", vec![2; 10]), ("n", third)]));
            let mut ops = batch_ops();
            if variant == "failed" {
                ops.fail_sync_file = true;
            } else {
                // After the second fresh entry was written, the source changes under the job.
                let creates = AtomicUsize::new(0);
                let source = source.clone();
                let corrupt = variant == "changed";
                ops.on_create = Some(Box::new(move |_| {
                    if creates.fetch_add(1, Ordering::SeqCst) == 1 {
                        let mut bytes = lock(&source.bytes);
                        if corrupt {
                            bytes[42] ^= 1;
                        } else {
                            bytes.truncate(38);
                        }
                    }
                }));
            }
            let ops = Arc::new(ops);
            if variant == "failed" {
                ops.put_file(&at(&base, "c.bin"), vec![9; 4]);
            }
            let plan = vec![
                item(0, "assets/a.bin", false, 0),
                item(1, "assets/b.bin", false, 1),
                item(2, "assets/c.bin", false, 2),
            ];
            let (_, status) = run_job(&new_slot(), &source, &ops, &base, plan, None);
            assert_eq!(status["state"], variant);
            assert_eq!(ops.count("sync_fs"), 0, "{}", variant);
            assert_eq!(ops.count("rename"), 0, "{}", variant);
            assert_eq!(ops.file(&at(&base, "a.bin")), None, "{}", variant);
            assert_eq!(ops.file(&at(&base, "b.bin")), None, "{}", variant);
            assert!(lock(&ops.temps).is_empty(), "{}", variant);
        }
    }

    #[test]
    fn tb6_with_four_workers_every_deferred_rename_follows_the_one_commit_and_the_others_their_flush() {
        let base = scratch("tb6");
        let ops = Arc::new(batch_ops());
        let mut entries: Vec<(String, Vec<u8>)> = Vec::new();
        let mut plan: Vec<PlanItem> = Vec::new();
        let mut push = |key: String, group: u32, data: Vec<u8>, entries: &mut Vec<(String, Vec<u8>)>| {
            plan.push(item(entries.len() as u32, &format!("assets/{}.bin", key), false, group));
            entries.push((key, data));
        };
        for index in 0..24u32 {
            push(format!("f{}", index), index, vec![index as u8 + 1; 16], &mut entries);
        }
        for pair in 0..4u32 {
            push(format!("m{}a", pair), 100 + pair, vec![50 + pair as u8; 16], &mut entries);
            push(format!("m{}b", pair), 100 + pair, vec![60 + pair as u8; 16], &mut entries);
        }
        for index in 0..8u32 {
            push(format!("e{}", index), 200 + index, vec![70 + index as u8; 16], &mut entries);
            ops.put_file(&at(&base, &format!("e{}.bin", index)), vec![0; 3]);
        }
        assert_eq!(entries.len(), 40);
        let bytes: Vec<u8> = entries.iter().flat_map(|(name, data)| frame(name.as_bytes(), data)).collect();
        let (_, status) = run_job(&new_slot(), &TestSource::new(bytes), &ops, &base, plan, Some(4));
        assert_eq!(status["state"], "done");
        assert_eq!(ops.count("sync_fs"), 1);
        assert_eq!(ops.count("rename"), 40);
        let trace = lock(&ops.trace).clone();
        for (index, (what, from, to)) in trace.iter().enumerate() {
            if *what != "rename" {
                continue;
            }
            let name = to.as_ref().unwrap().file_name().unwrap().to_string_lossy().into_owned();
            let flushed = trace[..index]
                .iter()
                .any(|(step, path, _)| (*step == "create_synced" || *step == "sync_file") && path == from);
            if name.starts_with('e') || name.starts_with('m') {
                assert!(flushed, "{} was renamed without its own flush", name);
            } else {
                assert!(!flushed, "{} was flushed one file at a time", name);
                let last_write = trace[..index]
                    .iter()
                    .rposition(|(step, path, _)| matches!(*step, "create_unflushed" | "create_empty" | "append") && path == from)
                    .unwrap();
                assert!(trace[last_write..index].iter().any(|(step, _, _)| *step == "sync_fs"), "{} was renamed before a commit", name);
            }
        }
        for (key, data) in &entries {
            assert_eq!(ops.file(&at(&base, &format!("{}.bin", key))).as_ref(), Some(data), "{}", key);
        }
    }

    #[test]
    fn tb7_a_metadata_error_on_the_target_takes_the_flushed_path() {
        let base = scratch("tb7");
        let mut ops = batch_ops();
        ops.fail_is_file = true;
        let ops = Arc::new(ops);
        let status = one_entry_run(vec![1; 10], false, |_| {}, ops.clone(), &base);
        assert_eq!(status["state"], "done");
        assert_eq!(lock(&ops.events).clone(), strings(&["create_synced", "rename", "sync_dir", "sync_dir"]));
    }

    #[test]
    fn tb8_the_batch_commits_every_thousand_files_and_once_more_for_the_rest() {
        let base = scratch("tb8");
        let ops = Arc::new(batch_ops());
        let status = fresh_run(&ops, &base, 2001);
        assert_eq!(status["state"], "done");
        let events = lock(&ops.events).clone();
        assert_eq!(renames_after_each_sync_fs(&events), vec![1000, 1000, 1]);
        let sizes: Vec<usize> = lock(&ops.sync_snapshots).iter().map(|keys| keys.len()).collect();
        assert_eq!(sizes, vec![0, 1000, 2000]);
        assert_eq!(lock(&ops.files).len(), 2001);

        let base = scratch("tb8-exact");
        let ops = Arc::new(batch_ops());
        let status = fresh_run(&ops, &base, 2000);
        assert_eq!(status["state"], "done");
        assert_eq!(renames_after_each_sync_fs(&lock(&ops.events)), vec![1000, 1000]);
    }

    #[test]
    fn tb10_a_duplicate_key_ends_as_the_later_entry_through_the_per_file_path() {
        let base = scratch("tb10");
        let ops = Arc::new(batch_ops());
        let key = at(&base, "k.bin");
        ops.put_file(&key, vec![2; 10]);
        let source = TestSource::new(container(&[("a", vec![1; 10]), ("b", vec![2; 10])]));
        let plan = vec![item(0, "assets/k.bin", false, 0), item(1, "assets/k.bin", true, 0)];
        let (_, status) = run_job(&new_slot(), &source, &ops, &base, plan, None);
        assert_eq!(status["state"], "done");
        assert_eq!(ops.file(&key), Some(vec![2; 10]));
        assert_eq!(ops.count("create_synced"), 2);
        assert_eq!(ops.count("sync_fs"), 0);
    }

    #[test]
    fn tb10b_a_group_with_two_members_never_defers_even_when_a_later_metadata_call_fails() {
        let base = scratch("tb10b");
        let mut ops = batch_ops();
        // Only a deferral decision calls `is_file` here (compare is off), so the
        // second call exists only if a member of the group was considered for it.
        ops.fail_is_file_nth = Some(2);
        let ops = Arc::new(ops);
        let source = TestSource::new(container(&[("a", vec![1; 10]), ("b", vec![2; 10])]));
        let plan = vec![item(0, "assets/k.bin", false, 0), item(1, "assets/k.bin", false, 0)];
        let (_, status) = run_job(&new_slot(), &source, &ops, &base, plan, None);
        assert_eq!(status["state"], "done");
        assert_eq!(ops.file(&at(&base, "k.bin")), Some(vec![2; 10]));
        assert_eq!(ops.count("sync_fs"), 0);
    }

    #[test]
    fn tb11_the_members_of_a_fold_group_are_written_per_file_and_the_later_one_wins() {
        let base = scratch("tb11");
        let mut ops = batch_ops();
        ops.fold_on = true;
        let ops = Arc::new(ops);
        let source = TestSource::new(container(&[("a", vec![1; 10]), ("b", vec![2; 10])]));
        let plan = vec![item(0, "assets/A.png", false, 0), item(1, "assets/a.png", false, 0)];
        let (_, status) = run_job(&new_slot(), &source, &ops, &base, plan, None);
        assert_eq!(status["state"], "done");
        assert_eq!(
            lock(&ops.events).clone(),
            strings(&["create_synced", "rename", "create_synced", "rename", "sync_dir", "sync_dir"])
        );
        assert_eq!(ops.file(&at(&base, "a.png")), Some(vec![2; 10]));
    }

    #[test]
    fn tb12_the_commit_descriptor_opens_once_before_any_write_and_a_failed_open_means_the_per_file_steps() {
        let base = scratch("tb12");
        let ops = Arc::new(batch_ops());
        let status = fresh_run(&ops, &base, 2);
        assert_eq!(status["state"], "done");
        let trace = lock(&ops.trace).clone();
        assert_eq!(trace.iter().filter(|(step, _, _)| *step == "open_fs_commit").count(), 1);
        assert_eq!(trace[0].0, "open_fs_commit");

        let base = scratch("tb12-fail");
        let mut ops = MemOps::new();
        ops.fail_open_commit = true;
        let ops = Arc::new(ops);
        let source = TestSource::new(container(&[("big", vec![1; 2_500_000]), ("small", vec![2; 10])]));
        let plan = vec![item(0, "assets/big.bin", false, 0), item(1, "assets/small.bin", false, 1)];
        let (_, status) = run_job(&new_slot(), &source, &ops, &base, plan, None);
        assert_eq!(status["state"], "done");
        assert_eq!(
            lock(&ops.events).clone(),
            strings(&[
                "create_empty", "append", "append", "append", "sync_file", "rename", "create_synced", "rename", "sync_dir",
                "sync_dir"
            ])
        );
    }

    // -----------------------------------------------------------------------
    // TU1: the batch on its own
    // -----------------------------------------------------------------------

    fn queued(ops: &MemOps, name: &str) -> (PathBuf, PathBuf) {
        let temp = Path::new("d").join(format!("risu-write-{}.tmp", name));
        ops.create_unflushed(&temp, b"x").unwrap();
        (temp, Path::new("d").join(format!("{}.bin", name)))
    }

    fn unit_batch(files: usize, bytes: u64, path_bytes: usize) -> Batch {
        Batch::with_limits(FsCommitFd::detached(), BatchLimits { files, bytes, path_bytes })
    }

    #[test]
    fn tu1_each_bound_commits_and_resets_and_finish_commits_only_what_is_pending() {
        // Files.
        let ops = MemOps::new();
        let batch = unit_batch(3, u64::MAX, usize::MAX);
        for round in 0..2 {
            for index in 0..2 {
                let (temp, target) = queued(&ops, &format!("f{}{}", round, index));
                batch.add(&ops, temp, target, 1).unwrap();
            }
            assert_eq!(ops.count("sync_fs"), round, "two files do not fill a batch of three");
            let (temp, target) = queued(&ops, &format!("f{}x", round));
            batch.add(&ops, temp, target, 1).unwrap();
            assert_eq!(ops.count("sync_fs"), round + 1);
            assert_eq!(ops.count("rename"), 3 * (round + 1));
        }
        // Nothing pending: finish commits nothing; with a pending temp it commits.
        batch.finish(&ops).unwrap();
        assert_eq!(ops.count("sync_fs"), 2);
        let (temp, target) = queued(&ops, "last");
        batch.add(&ops, temp, target, 1).unwrap();
        assert_eq!(ops.count("sync_fs"), 2);
        batch.finish(&ops).unwrap();
        assert_eq!(ops.count("sync_fs"), 3);
        assert!(ops.file(Path::new("d/last.bin")).is_some());

        // Data bytes.
        let ops = MemOps::new();
        let batch = unit_batch(usize::MAX, 100, usize::MAX);
        let (temp, target) = queued(&ops, "b1");
        batch.add(&ops, temp, target, 60).unwrap();
        assert_eq!(ops.count("sync_fs"), 0);
        let (temp, target) = queued(&ops, "b2");
        batch.add(&ops, temp, target, 60).unwrap();
        assert_eq!(ops.count("sync_fs"), 1);

        // Path bytes: two entries of equal path length reach exactly twice one entry's.
        let ops = MemOps::new();
        let (first_temp, first_target) = queued(&ops, "p1");
        let one = first_temp.as_os_str().len() + first_target.as_os_str().len();
        let batch = unit_batch(usize::MAX, u64::MAX, 2 * one);
        batch.add(&ops, first_temp, first_target, 1).unwrap();
        assert_eq!(ops.count("sync_fs"), 0);
        let (temp, target) = queued(&ops, "p2");
        batch.add(&ops, temp, target, 1).unwrap();
        assert_eq!(ops.count("sync_fs"), 1);
    }

    #[test]
    fn tu1_after_a_failed_commit_the_batch_only_queues_and_discard_removes_the_temps() {
        let mut ops = MemOps::new();
        ops.fail_sync_fs = Some(1);
        let batch = unit_batch(1, u64::MAX, usize::MAX);
        let (temp, target) = queued(&ops, "x1");
        let error = batch.add(&ops, temp, target, 1).unwrap_err();
        assert!(error.contains("batch commit"), "{}", error);
        assert!(lock(&ops.temps).is_empty());
        for name in ["x2", "x3"] {
            let (temp, target) = queued(&ops, name);
            batch.add(&ops, temp, target, 1).unwrap();
        }
        assert_eq!(ops.count("sync_fs"), 1, "a failed batch never commits again");
        assert_eq!(lock(&ops.temps).len(), 2);
        batch.discard(&ops);
        assert!(lock(&ops.temps).is_empty());
        assert_eq!(ops.count("rename"), 0);
    }

    // -----------------------------------------------------------------------
    // TI: the release ops
    // -----------------------------------------------------------------------

    #[test]
    #[cfg(not(target_os = "android"))]
    fn ti1_off_android_the_release_ops_have_no_batched_commit() {
        assert!(ImportOps.open_fs_commit(Path::new("unused")).is_none());
        let error = ImportOps.sync_fs(&FsCommitFd::detached()).unwrap_err();
        assert_eq!(error.kind(), io::ErrorKind::Unsupported);
    }

    #[test]
    fn ti2_an_unflushed_create_writes_the_bytes_and_refuses_an_existing_temp() {
        let dir = scratch("ti2");
        let temp = dir.join("risu-write-0123456789abcdef.tmp");
        ImportOps.create_unflushed(&temp, b"payload").unwrap();
        assert_eq!(fs::read(&temp).unwrap(), b"payload");
        let error = ImportOps.create_unflushed(&temp, b"other").unwrap_err();
        assert_eq!(error.kind(), io::ErrorKind::AlreadyExists);
        assert_eq!(fs::read(&temp).unwrap(), b"payload");
    }

    #[test]
    fn ti3_the_vectors_copy_through_the_release_ops_as_through_the_real_ones() {
        let vectors = vectors();
        let plan = vectors.plan();
        let copy = |ops_name: &str, run: &dyn Fn(&PathBuf) -> Value| -> (PathBuf, Value) {
            let base = scratch(ops_name);
            let status = run(&base);
            (base, status)
        };
        let source = |_: ()| TestSource::new(vectors.bytes.clone());
        let (real_base, real) = copy("ti3-real", &|base| {
            run_job(&new_slot(), &source(()), &Arc::new(RealOps), base, plan.clone(), None).1
        });
        let (import_base, import) = copy("ti3-import", &|base| {
            run_job(&new_slot(), &source(()), &Arc::new(ImportOps), base, plan.clone(), None).1
        });
        assert_eq!(real["state"], "done");
        assert_eq!(import["state"], "done");
        assert_eq!(real["counts"], import["counts"]);
        for entry in &plan {
            if entry.key == "assets/.hidden.png" {
                continue;
            }
            let relative = entry.key.trim_start_matches("assets/");
            let expected = fs::read(real_base.join("assets").join(relative)).unwrap();
            assert_eq!(fs::read(import_base.join("assets").join(relative)).unwrap(), expected, "{}", entry.key);
        }
    }

    // -----------------------------------------------------------------------
    // T12: the slot
    // -----------------------------------------------------------------------

    /// A hook that parks the first create until `release` is sent.
    fn parked_ops() -> (MemOps, std::sync::mpsc::Sender<()>, std::sync::mpsc::Receiver<()>) {
        let (release, wait) = std::sync::mpsc::channel::<()>();
        let (parked, arrived) = std::sync::mpsc::channel::<()>();
        let wait = Mutex::new(wait);
        let mut ops = MemOps::new();
        ops.on_create = Some(Box::new(move |_| {
            let _ = parked.send(());
            let _ = lock(&wait).recv();
        }));
        (ops, release, arrived)
    }

    #[test]
    fn t12_the_slot_refuses_open_and_close_while_copying_and_the_copy_still_ends_done() {
        let slot = new_slot();
        let base = scratch("t12");
        let (ops, release, arrived) = parked_ops();
        let ops = Arc::new(ops);
        let source = TestSource::new(container(&[("a", vec![1; 10])]));
        let token = open_job(&slot, &source, &base);
        list_all(&slot, &token);
        slot.plan(&token, vec![item(0, "assets/a.bin", false, 0)]).unwrap();
        start_copy(&slot, &token, None, ops.clone()).unwrap();
        arrived.recv_timeout(Duration::from_secs(30)).unwrap();
        assert_eq!(state_of(&slot), "copying");
        // An open is refused before its source is opened.
        let opened = AtomicBool::new(false);
        let refused = open_with(&slot, FOREIGN_URI, OWN, base.clone(), |_| {
            opened.store(true, Ordering::SeqCst);
            Ok(TestSource::new(Vec::new()).clone_source())
        });
        assert_eq!(refused.unwrap_err(), "busy");
        assert!(!opened.load(Ordering::SeqCst));
        assert_eq!(slot.close(&token).unwrap_err(), "busy");
        assert_eq!(slot.status(Some("0000000000000001"), 0).unwrap_err(), "noJob");
        // Forward only: no listing, plan or second copy while copying.
        assert_eq!(slot.list(&token, 0).unwrap_err(), "badState");
        assert_eq!(slot.plan(&token, Vec::new()).unwrap_err(), "badState");
        assert_eq!(start_copy(&slot, &token, None, ops.clone()).unwrap_err(), "badState");
        assert!(slot.holds_job());
        release.send(()).unwrap();
        assert_eq!(wait_terminal(&slot, &token)["state"], "done");
        assert_eq!(start_copy(&slot, &token, None, ops).unwrap_err(), "badState");
        slot.close(&token).unwrap();
        assert_eq!(slot.close(&token).unwrap_err(), "noJob");
        assert!(!slot.holds_job());
    }

    impl TestSource {
        fn clone_source(self: Arc<Self>) -> TestHandle {
            TestHandle(self)
        }
    }

    /// An owned handle so a test opener can return a `RangeSource` by value.
    struct TestHandle(Arc<TestSource>);

    impl RangeSource for TestHandle {
        fn read_at(&self, offset: u64, buf: &mut [u8]) -> io::Result<usize> {
            self.0.read_at(offset, buf)
        }
        fn len(&self) -> io::Result<u64> {
            self.0.len()
        }
    }

    #[test]
    fn t12_an_open_replaces_a_job_that_is_not_copying_and_the_old_token_is_stale() {
        let slot = new_slot();
        let base = scratch("t12-open");
        let source = TestSource::new(container(&[("a", vec![1; 10])]));
        let old = open_job(&slot, &source, &base);
        list_all(&slot, &old);
        // Pre-copy: a new open closes it.
        let opened = open_with(&slot, FOREIGN_URI, OWN, base.clone(), |_| Ok(source.clone().clone_source())).unwrap();
        let new = opened["job"].as_str().unwrap().to_string();
        assert_ne!(old, new);
        assert_eq!(slot.status(Some(&old), 0).unwrap_err(), "noJob");
        assert_eq!(slot.list(&old, 0).unwrap_err(), "noJob");
        assert_eq!(opened["size"].as_u64().unwrap(), source.len().unwrap());
        // After a terminal state too.
        list_all(&slot, &new);
        slot.plan(&new, vec![item(0, "assets/a.bin", false, 0)]).unwrap();
        let ops = Arc::new(MemOps::new());
        start_copy(&slot, &new, None, ops).unwrap();
        assert_eq!(wait_terminal(&slot, &new)["state"], "done");
        let again = open_with(&slot, FOREIGN_URI, OWN, base, |_| Ok(source.clone().clone_source())).unwrap();
        assert_ne!(again["job"].as_str().unwrap(), new);
        assert_eq!(slot.close(&new).unwrap_err(), "noJob");
        assert_eq!(state_of(&slot), "opened");
    }

    #[test]
    fn t12_workers_are_clamped_and_a_copy_needs_a_planned_job() {
        let slot = new_slot();
        let base = scratch("t12-state");
        let source = TestSource::new(container(&[("a", vec![1; 10])]));
        let token = open_job(&slot, &source, &base);
        let ops = Arc::new(MemOps::new());
        assert_eq!(start_copy(&slot, &token, None, ops.clone()).unwrap_err(), "badState");
        list_all(&slot, &token);
        assert_eq!(start_copy(&slot, &token, None, ops.clone()).unwrap_err(), "badState");
        slot.plan(&token, vec![item(0, "assets/a.bin", false, 0)]).unwrap();
        start_copy(&slot, &token, Some(99), ops).unwrap();
        assert_eq!(wait_terminal(&slot, &token)["state"], "done");
    }

    // -----------------------------------------------------------------------
    // TU1: the URI rules run before any open
    // -----------------------------------------------------------------------

    #[test]
    fn tu1_a_target_the_export_rules_refuse_never_reaches_the_opener() {
        let long = format!("content://auth/{}", "a".repeat(4097));
        let refused = [
            format!("content://{}.fileprovider/doc/1", OWN),
            format!("content://{}/doc/1", OWN),
            "file:///x.bin".to_string(),
            "content://localhost/doc/1".to_string(),
            "content://auth/doc/../x".to_string(),
            "content://auth/x\0y".to_string(),
            long,
            String::new(),
        ];
        for uri in refused {
            let slot = new_slot();
            let called = AtomicBool::new(false);
            let outcome = open_with(&slot, &uri, OWN, PathBuf::from("unused"), |_| {
                called.store(true, Ordering::SeqCst);
                Ok(TestSource::new(Vec::new()).clone_source())
            });
            let error = outcome.unwrap_err();
            assert!(error.starts_with("refused-target:"), "{}: {}", uri.len(), error);
            assert!(!called.load(Ordering::SeqCst));
            assert!(!slot.holds_job());
        }
        let slot = new_slot();
        let called = AtomicBool::new(false);
        let opened = open_with(&slot, FOREIGN_URI, OWN, PathBuf::from("unused"), |url| {
            called.store(true, Ordering::SeqCst);
            assert_eq!(url.as_str(), FOREIGN_URI);
            Ok(TestSource::new(vec![0; 7]).clone_source())
        })
        .unwrap();
        assert!(called.load(Ordering::SeqCst));
        assert_eq!(opened["size"], 7);
        // A failing opener leaves no job and a short reason.
        let slot = new_slot();
        let error = open_with(&slot, FOREIGN_URI, OWN, PathBuf::from("unused"), |_| -> io::Result<TestHandle> {
            Err(io::Error::new(io::ErrorKind::NotFound, "content://secret"))
        })
        .unwrap_err();
        assert_eq!(error, "open-failed");
    }

    // -----------------------------------------------------------------------
    // TG1, TG2, T5: fold groups
    // -----------------------------------------------------------------------

    #[test]
    fn tg2_group_queues_hold_each_fold_group_in_one_queue_in_plan_order() {
        let vectors = vectors();
        let plan = vectors.plan();
        // The NFC/NFD pair is not one route, so only the page's group can keep it together.
        let pair: Vec<&PlanItem> = plan.iter().filter(|p| p.key.starts_with("assets/caf")).collect();
        assert_eq!(pair.len(), 2);
        assert_ne!(pair[0].key, pair[1].key);
        assert_ne!(crate::asset_batch::route_key(&pair[0].key), crate::asset_batch::route_key(&pair[1].key));
        let queues = group_queues(&plan);
        for queue in &queues {
            let groups: BTreeSet<u32> = queue.iter().map(|&i| plan[i].group).collect();
            assert_eq!(groups.len(), 1);
            assert!(queue.windows(2).all(|w| w[0] < w[1]));
        }
        // Each group id sits in exactly one queue.
        let ids: BTreeSet<u32> = plan.iter().map(|p| p.group).collect();
        for id in ids {
            let holding = queues.iter().filter(|queue| queue.iter().any(|&i| plan[i].group == id)).count();
            assert_eq!(holding, 1, "group {}", id);
        }
        assert_eq!(queues.iter().map(|q| q.len()).sum::<usize>(), plan.len());
        let multi = fold_groups(&plan);
        assert_eq!(multi.len(), 2);
        assert!(multi.iter().all(|queue| queue.len() == 2));
    }

    fn tg1_run(workers: u32, preload_firsts: bool) {
        let vectors = vectors();
        let plan = vectors.plan();
        let base = scratch("tg1");
        let multi = fold_groups(&plan);
        let delayed: Vec<PathBuf> = multi
            .iter()
            .map(|queue| base.join("assets").join(plan[queue[0]].key.trim_start_matches("assets/")))
            .collect();
        let mut ops = MemOps::new();
        ops.fold_on = true;
        // The lower-ordinal member of each fold pair is renamed late, so a split routing loses the race.
        ops.on_rename = Some(Box::new(move |to| {
            if delayed.iter().any(|path| path == to) {
                std::thread::sleep(Duration::from_millis(150));
            }
        }));
        let ops = Arc::new(ops);
        if preload_firsts {
            // The first member of each group, and group 0, already hold identical bytes: the compare branch runs.
            for item in plan.iter().filter(|p| p.compare) {
                let path = base.join("assets").join(item.key.trim_start_matches("assets/"));
                ops.put_file(&path, vectors.body(item.ordinal as usize));
            }
        }
        let source = TestSource::new(vectors.bytes.clone());
        let (_, status) = run_job(&new_slot(), &source, &ops, &base, plan.clone(), Some(workers));
        assert_eq!(status["state"], "done", "workers {}", workers);
        for queue in &multi {
            let last = &plan[*queue.last().unwrap()];
            let path = base.join("assets").join(last.key.trim_start_matches("assets/"));
            assert_eq!(ops.file(&path), Some(vectors.body(last.ordinal as usize)), "workers {} preload {}", workers, preload_firsts);
            // Renames of one group come in ascending plan ordinal.
            let order: Vec<usize> = lock(&ops.renames)
                .iter()
                .filter_map(|to| queue.iter().position(|&i| base.join("assets").join(plan[i].key.trim_start_matches("assets/")) == *to))
                .collect();
            let mut sorted = order.clone();
            sorted.sort();
            assert_eq!(order, sorted, "workers {}", workers);
        }
        if preload_firsts {
            assert!(status["counts"]["present"].as_u64().unwrap() >= 2, "the compare branch ran through the fake");
        }
    }

    #[test]
    fn tg1_fold_pairs_keep_the_later_plan_entry_sequentially_and_with_workers() {
        for workers in [1, 4] {
            tg1_run(workers, false);
            tg1_run(workers, true);
        }
    }

    #[test]
    fn t5_the_vectors_copy_to_disk_as_the_host_folds_them_sequentially_and_with_workers() {
        t5_vectors_on_disk(Arc::new(RealOps));
    }

    #[test]
    fn t5_the_vectors_copy_the_same_through_a_batched_commit_on_disk() {
        t5_vectors_on_disk(Arc::new(BatchReal));
    }

    fn t5_vectors_on_disk<O: FileOps + Send + Sync + 'static>(ops: Arc<O>) {
        let vectors = vectors();
        let plan = vectors.plan();
        for workers in [1u32, 4] {
            let base = scratch("t5");
            let probe = scratch("t5-probe");
            let multi = fold_groups(&plan);
            let slot = new_slot();
            let source = TestSource::new(vectors.bytes.clone());
            let (_, status) = run_job(&slot, &source, &ops, &base, plan.clone(), Some(workers));
            assert_eq!(status["state"], "done");
            // `.hidden.png` is refused; everything else is written.
            assert_eq!(status["counts"]["written"], 7);
            assert_eq!(status["counts"]["invalid"], 1);
            let mut merged_with_last: HashMap<usize, usize> = HashMap::new();
            for queue in &multi {
                // Probe with this group's own member keys: write the first, stat the others.
                let first = probe.join(plan[queue[0]].key.trim_start_matches("assets/"));
                fs::write(&first, b"probe").unwrap();
                for &member in &queue[1..] {
                    let other = probe.join(plan[member].key.trim_start_matches("assets/"));
                    if other.exists() {
                        merged_with_last.insert(member, *queue.last().unwrap());
                    }
                }
                fs::remove_file(&first).unwrap();
            }
            for (position, entry) in plan.iter().enumerate() {
                if entry.key == "assets/.hidden.png" {
                    continue;
                }
                let on_disk = fs::read(base.join("assets").join(entry.key.trim_start_matches("assets/"))).unwrap();
                // A key the host merges with a later member holds that member's bytes.
                let in_group = multi.iter().find(|queue| queue.contains(&position));
                let expected_ordinal = match in_group {
                    Some(queue) if queue.iter().skip(1).all(|member| merged_with_last.contains_key(member)) => {
                        plan[*queue.last().unwrap()].ordinal
                    }
                    _ => entry.ordinal,
                };
                assert_eq!(on_disk, vectors.body(expected_ordinal as usize), "{} workers {}", entry.key, workers);
            }
            let _ = fs::remove_dir_all(&base);
            let _ = fs::remove_dir_all(&probe);
        }
    }

    // -----------------------------------------------------------------------
    // TS1: the sweep leaves a job's temps
    // -----------------------------------------------------------------------

    fn old_temp(path: &Path) {
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, b"x").unwrap();
        let file = fs::OpenOptions::new().write(true).open(path).unwrap();
        file.set_modified(SystemTime::now() - Duration::from_secs(86_400)).unwrap();
    }

    fn fresh_sweep(base: &Path, hold_assets: bool) {
        let sweep = crate::app_fs::StartupSweep::new();
        sweep.fail("not at process start".to_string());
        let listed: Vec<String> = crate::app_fs::STARTUP_SWEEP_DIRECTORIES.iter().map(|name| name.to_string()).collect();
        sweep.take_or_walk_holding(base, &listed, SystemTime::now(), hold_assets);
    }

    #[test]
    fn ts1_a_sweep_with_a_job_leaves_assets_temps_and_removes_the_others() {
        for (holding, assets_survive) in [(true, true), (false, false)] {
            let base = scratch("ts1");
            let asset_temp = base.join("assets").join("risu-write-0123456789abcdef.tmp");
            let nested_temp = base.join("assets").join("sub").join("risu-write-0123456789abcdee.tmp");
            let database_temp = base.join("database").join("risu-write-0123456789abcdef.tmp");
            old_temp(&asset_temp);
            old_temp(&nested_temp);
            old_temp(&database_temp);
            let slot = new_slot();
            if holding {
                open_job(&slot, &TestSource::new(Vec::new()), &base);
            }
            fresh_sweep(&base, slot.holds_job());
            assert_eq!(asset_temp.exists(), assets_survive);
            assert_eq!(nested_temp.exists(), assets_survive);
            assert!(!database_temp.exists());
        }
    }

    #[test]
    fn ts1_a_job_paused_in_a_write_survives_a_fresh_walk_and_ends_done() {
        let base = scratch("ts1-pause");
        let slot = new_slot();
        let (release, wait) = std::sync::mpsc::channel::<()>();
        let (parked, arrived) = std::sync::mpsc::channel::<()>();
        let wait = Mutex::new(wait);
        let ops = Arc::new(HookedReal {
            on_create: Box::new(move |temp| {
                // The temp looks old to the walk, so only the exclusion keeps it.
                let file = fs::OpenOptions::new().write(true).open(temp).unwrap();
                file.set_modified(SystemTime::now() - Duration::from_secs(86_400)).unwrap();
                drop(file);
                let _ = parked.send(());
                let _ = lock(&wait).recv();
            }),
        });
        let source = TestSource::new(container(&[("a", vec![1; 10])]));
        let token = open_job(&slot, &source, &base);
        list_all(&slot, &token);
        slot.plan(&token, vec![item(0, "assets/a.bin", false, 0)]).unwrap();
        start_copy(&slot, &token, None, ops).unwrap();
        arrived.recv_timeout(Duration::from_secs(30)).unwrap();
        fresh_sweep(&base, slot.holds_job());
        release.send(()).unwrap();
        let status = wait_terminal(&slot, &token);
        assert_eq!(status["state"], "done", "{}", status);
        assert_eq!(fs::read(base.join("assets").join("a.bin")).unwrap(), vec![1; 10]);
    }

    #[test]
    fn the_copied_bytes_read_is_minus_one_unless_a_job_copies() {
        // The process slot is not used by any other test.
        assert_eq!(copied_bytes(), -1);
        assert!(!slot_holds_job());
    }
    // -----------------------------------------------------------------------
    // The path opener: fakes
    // -----------------------------------------------------------------------

    /// A recording file system: every call is logged by name, a path maps to its
    /// canonical form (or an error kind) when set and to itself otherwise.
    struct FakeFs {
        calls: Mutex<Vec<&'static str>>,
        seen: Meta,
        opened: Meta,
        canon: Vec<(PathBuf, Result<PathBuf, io::ErrorKind>)>,
        bytes: Vec<u8>,
    }

    fn file_meta(tag: u64) -> Meta {
        Meta { kind: Kind::File, id: FileId(tag, 1, 2) }
    }

    impl FakeFs {
        fn new() -> FakeFs {
            FakeFs { calls: Mutex::new(Vec::new()), seen: file_meta(7), opened: file_meta(7), canon: Vec::new(), bytes: vec![9; 11] }
        }

        fn map(mut self, from: &Path, to: Result<PathBuf, io::ErrorKind>) -> FakeFs {
            self.canon.push((from.to_path_buf(), to));
            self
        }

        fn called(&self) -> Vec<&'static str> {
            lock(&self.calls).clone()
        }
    }

    impl PathFs for FakeFs {
        type Source = TestHandle;

        /// The first call is the checked file; any later one (a unix ancestor
        /// walk) answers a directory whose identity is its own path.
        fn lstat(&self, path: &Path) -> io::Result<Meta> {
            use std::hash::Hash;
            let mut calls = lock(&self.calls);
            let first = !calls.contains(&"lstat");
            calls.push("lstat");
            if first {
                return Ok(self.seen);
            }
            let mut hasher = std::collections::hash_map::DefaultHasher::new();
            path.hash(&mut hasher);
            Ok(Meta { kind: Kind::Dir, id: FileId(hasher.finish(), 0, 0) })
        }

        fn canonicalize(&self, path: &Path) -> io::Result<PathBuf> {
            lock(&self.calls).push("canonicalize");
            match self.canon.iter().find(|(from, _)| from == path) {
                Some((_, Ok(to))) => Ok(to.clone()),
                Some((_, Err(kind))) => Err(io::Error::new(*kind, "fake")),
                None => Ok(path.to_path_buf()),
            }
        }

        fn open_read(&self, _path: &Path) -> io::Result<(TestHandle, Meta)> {
            lock(&self.calls).push("open_read");
            Ok((TestSource::new(self.bytes.clone()).clone_source(), self.opened))
        }
    }

    /// An absolute path on the host, built from `parts`.
    fn abs(parts: &[&str]) -> PathBuf {
        let mut path = PathBuf::from(if cfg!(windows) { "C:\\" } else { "/" });
        path.extend(parts);
        path
    }

    fn open_fake(slot: &Slot, path: &Path, roots: &[PathBuf], in_scope: impl Fn(&Path) -> bool, fs: &FakeFs) -> Result<Value, String> {
        open_path_with(slot, path.to_str().unwrap(), &abs(&["app", "data"]), roots, in_scope, fs)
    }

    // -----------------------------------------------------------------------
    // TW2a: the path rules, on a recording file system
    // -----------------------------------------------------------------------

    #[test]
    fn tw2a_text_rules_refuse_before_the_scope_predicate_and_before_any_file_system_call() {
        let mut rows: Vec<(String, Option<&str>)> = vec![
            (String::new(), Some("refused-path: empty")),
            (format!("{}{}", abs(&[""]).to_str().unwrap(), "a".repeat(MAX_PATH_BYTES + 1)), Some("refused-path: too long")),
            (format!("{}\0x", abs(&["d"]).to_str().unwrap()), Some("refused-path: contains NUL")),
            ("zq-relative/b.bin".to_string(), Some("refused-path: not absolute")),
        ];
        if cfg!(windows) {
            rows.push((r"\\.\x".to_string(), None));
            rows.push((r"\\?\GLOBALROOT\x".to_string(), Some("refused-path: unsupported prefix")));
            rows.push((r"C:\a\b.bin:s".to_string(), Some("refused-path: stream name")));
        }
        for (text, reason) in rows {
            let slot = Slot::new();
            let fs = FakeFs::new();
            let asked = AtomicUsize::new(0);
            let error = open_path_with(&slot, &text, &abs(&["app", "data"]), &[], |_| {
                asked.fetch_add(1, Ordering::SeqCst);
                true
            }, &fs)
            .unwrap_err();
            assert!(error.starts_with("refused-path: "), "{}", error);
            if let Some(reason) = reason {
                assert_eq!(error, reason);
            }
            assert_eq!(asked.load(Ordering::SeqCst), 0, "{}", error);
            assert!(fs.called().is_empty(), "{}", error);
            assert!(!slot.holds_job());
        }
    }

    #[test]
    fn tw2a_an_out_of_scope_path_gets_one_answer_whether_it_exists_or_not() {
        let existing = abs(&["zq-exists", "zq-file.bin"]);
        let missing = abs(&["zq-missing", "zq-none.bin"]);
        let mut answers = Vec::new();
        for path in [&existing, &missing] {
            let slot = Slot::new();
            let fs = FakeFs::new();
            let error = open_fake(&slot, path, &[], |_| false, &fs).unwrap_err();
            assert!(fs.called().is_empty());
            assert!(!slot.holds_job());
            answers.push(error);
        }
        assert_eq!(answers[0], answers[1]);
        assert_eq!(answers[0], "refused-path: not in scope");
    }

    #[test]
    fn tw2a_an_app_root_is_refused_before_the_file_is_opened() {
        let data = abs(&["zq-app", "data"]);
        let local = abs(&["zq-app", "local"]);
        let roots = vec![data.clone(), local.clone()];
        for root in [&data, &local] {
            let inside = root.join("zq-sub").join("zq-x.bin");
            let slot = Slot::new();
            let fs = FakeFs::new();
            let error = open_fake(&slot, &inside, &roots, |_| true, &fs).unwrap_err();
            assert_eq!(error, "refused-path: under app data");
            assert!(!fs.called().contains(&"open_read"));
            assert!(!slot.holds_job());
        }
        // A sibling whose name only starts like the root is not under it.
        let sibling = abs(&["zq-app", "data-other", "zq-x.bin"]);
        let fs = FakeFs::new();
        let slot = Slot::new();
        assert_eq!(open_fake(&slot, &sibling, &roots, |_| true, &fs).unwrap()["size"], 11);
    }

    #[cfg(windows)]
    #[test]
    fn tw2a_the_app_root_compare_ignores_case_on_windows() {
        let path = abs(&["zq-picked", "zq-x.bin"]);
        let canonical_path = PathBuf::from(r"C:\Users\Zq\AppData\Roaming\App\sub\zq-x.bin");
        let root = PathBuf::from(r"C:\Users\Zq\AppData\Roaming\App");
        let canonical_root = PathBuf::from(r"c:\users\zq\appdata\roaming\APP");
        let fs = FakeFs::new().map(&path, Ok(canonical_path)).map(&root, Ok(canonical_root));
        let slot = Slot::new();
        let error = open_fake(&slot, &path, &[root], |_| true, &fs).unwrap_err();
        assert_eq!(error, "refused-path: under app data");
        assert!(!fs.called().contains(&"open_read"));
    }

    #[test]
    fn tw2a_a_root_that_does_not_exist_is_skipped_and_any_other_failure_refuses() {
        let path = abs(&["zq-picked", "zq-x.bin"]);
        let root = abs(&["zq-app", "data"]);
        let fs = FakeFs::new().map(&root, Err(io::ErrorKind::NotFound));
        let slot = Slot::new();
        assert_eq!(open_fake(&slot, &path, &[root.clone()], |_| true, &fs).unwrap()["size"], 11);
        let fs = FakeFs::new().map(&root, Err(io::ErrorKind::PermissionDenied));
        let slot = Slot::new();
        let error = open_fake(&slot, &path, &[root.clone()], |_| true, &fs).unwrap_err();
        assert_eq!(error, "refused-path: unresolvable");
        assert!(!fs.called().contains(&"open_read"));
        // The path itself failing to resolve refuses too.
        let fs = FakeFs::new().map(&path, Err(io::ErrorKind::NotFound));
        let slot = Slot::new();
        assert_eq!(open_fake(&slot, &path, &[], |_| true, &fs).unwrap_err(), "refused-path: unresolvable");
        assert!(!fs.called().contains(&"open_read"));
    }

    #[test]
    fn tw2a_the_scope_is_asked_again_about_the_canonical_path() {
        let path = abs(&["zq-picked", "zq-x.bin"]);
        let canonical = abs(&["zq-elsewhere", "zq-x.bin"]);
        let fs = FakeFs::new().map(&path, Ok(canonical.clone()));
        let slot = Slot::new();
        let error = open_fake(&slot, &path, &[], |p| p != canonical.as_path(), &fs).unwrap_err();
        assert_eq!(error, "refused-path: not in scope");
        assert!(!fs.called().contains(&"open_read"));
        assert!(!slot.holds_job());
    }

    #[test]
    fn tw2a_an_accepted_path_gives_a_job_and_the_size_and_no_refusal_names_the_path() {
        let path = abs(&["zq-picked", "zq-x.bin"]);
        let slot = Slot::new();
        let fs = FakeFs::new();
        let asked = Mutex::new(Vec::new());
        let opened = open_fake(&slot, &path, &[abs(&["zq-app"])], |p| {
            lock(&asked).push(p.to_path_buf());
            true
        }, &fs)
        .unwrap();
        assert_eq!(opened["size"], 11);
        assert_eq!(opened["job"].as_str().unwrap().len(), 16);
        assert_eq!(lock(&asked).first(), Some(&path));
        let calls = fs.called();
        assert_eq!(calls.first(), Some(&"lstat"));
        assert_eq!(calls.last(), Some(&"open_read"));
        assert_eq!(calls.iter().filter(|call| **call == "canonicalize").count(), 2);
        assert!(slot.holds_job());
        // Every refusal path leaves the path and its components out of the text.
        let hidden = abs(&["zq-hidden-dir", "zq-hidden-file.bin"]);
        let cases: Vec<Result<Value, String>> = vec![
            open_fake(&Slot::new(), &hidden, &[], |_| false, &FakeFs::new()),
            open_fake(&Slot::new(), &hidden, &[hidden.parent().unwrap().to_path_buf()], |_| true, &FakeFs::new()),
            open_fake(&Slot::new(), &hidden, &[], |_| true, &FakeFs::new().map(&hidden, Err(io::ErrorKind::NotFound))),
            open_fake(&Slot::new(), &hidden, &[], |_| true, &FakeFs { seen: Meta { kind: Kind::Link, id: FileId(1, 1, 1) }, ..FakeFs::new() }),
            open_fake(&Slot::new(), &hidden, &[], |_| true, &FakeFs { opened: file_meta(8), ..FakeFs::new() }),
        ];
        for outcome in cases {
            let Err(error) = outcome else { continue };
            assert!(!error.contains("zq-hidden"), "{}", error);
            assert!(!error.contains(hidden.to_str().unwrap()), "{}", error);
        }
    }

    #[test]
    fn tw2a_a_running_copy_answers_busy_before_the_scope_predicate() {
        let slot = new_slot();
        let base = scratch("tw2a-busy");
        let (ops, release, arrived) = parked_ops();
        let source = TestSource::new(container(&[("a", vec![1; 10])]));
        let token = open_job(&slot, &source, &base);
        list_all(&slot, &token);
        slot.plan(&token, vec![item(0, "assets/a.bin", false, 0)]).unwrap();
        start_copy(&slot, &token, None, Arc::new(ops)).unwrap();
        arrived.recv_timeout(Duration::from_secs(30)).unwrap();
        let fs = FakeFs::new();
        let asked = AtomicUsize::new(0);
        let error = open_fake(&slot, &abs(&["zq-picked", "zq-x.bin"]), &[], |_| {
            asked.fetch_add(1, Ordering::SeqCst);
            true
        }, &fs)
        .unwrap_err();
        assert_eq!(error, "busy");
        assert_eq!(asked.load(Ordering::SeqCst), 0);
        assert!(fs.called().is_empty());
        release.send(()).unwrap();
        assert_eq!(wait_terminal(&slot, &token)["state"], "done");
    }

    // -----------------------------------------------------------------------
    // TW3: link, directory, and a file that changed between check and open
    // -----------------------------------------------------------------------

    #[test]
    fn tw3_a_link_a_directory_or_a_non_file_is_refused_with_no_job_and_no_open() {
        for (kind, reason) in [
            (Kind::Link, "refused-path: a link"),
            (Kind::Dir, "refused-path: not a regular file"),
            (Kind::Other, "refused-path: not a regular file"),
        ] {
            let slot = Slot::new();
            let fs = FakeFs { seen: Meta { kind, id: FileId(7, 1, 2) }, ..FakeFs::new() };
            let error = open_fake(&slot, &abs(&["zq-picked", "zq-x.bin"]), &[], |_| true, &fs).unwrap_err();
            assert_eq!(error, reason);
            assert!(!fs.called().contains(&"open_read"));
            assert!(!slot.holds_job());
        }
    }

    #[test]
    fn tw3_a_handle_that_is_not_a_regular_file_or_not_the_checked_file_is_refused() {
        for opened in [Meta { kind: Kind::Dir, id: FileId(7, 1, 2) }, Meta { kind: Kind::Other, id: FileId(7, 1, 2) }, file_meta(8)] {
            let slot = Slot::new();
            let fs = FakeFs { opened, ..FakeFs::new() };
            let error = open_fake(&slot, &abs(&["zq-picked", "zq-x.bin"]), &[], |_| true, &fs).unwrap_err();
            assert_eq!(error, "refused-path: changed while opening");
            assert!(fs.called().contains(&"open_read"));
            assert!(!slot.holds_job());
        }
        // Each identity field counts.
        for opened in [FileId(7, 9, 2), FileId(7, 1, 9)] {
            let slot = Slot::new();
            let fs = FakeFs { opened: Meta { kind: Kind::File, id: opened }, ..FakeFs::new() };
            assert!(open_fake(&slot, &abs(&["zq-picked", "zq-x.bin"]), &[], |_| true, &fs).is_err());
            assert!(!slot.holds_job());
        }
    }

    #[cfg(windows)]
    #[test]
    fn tw3_real_windows_a_directory_is_refused_a_symlink_is_refused_and_a_read_only_file_opens() {
        let dir = scratch("tw3-real");
        let path_text = |p: &Path| p.to_str().unwrap().to_string();
        let slot = Slot::new();
        let error = open_path_with(&slot, &path_text(&dir), &dir, &[], |_| true, &RealPathFs).unwrap_err();
        assert_eq!(error, "refused-path: not a regular file");
        assert!(!slot.holds_job());

        let file = dir.join("ro.bin");
        fs::write(&file, b"read only bytes").unwrap();
        let mut permissions = fs::metadata(&file).unwrap().permissions();
        permissions.set_readonly(true);
        fs::set_permissions(&file, permissions).unwrap();
        let opened = open_path_with(&slot, &path_text(&file), &dir, &[], |_| true, &RealPathFs);
        let mut permissions = fs::metadata(&file).unwrap().permissions();
        permissions.set_readonly(false);
        fs::set_permissions(&file, permissions).unwrap();
        assert_eq!(opened.unwrap()["size"], 15);

        let link = dir.join("link.bin");
        match std::os::windows::fs::symlink_file(&file, &link) {
            Ok(()) => {
                let other = Slot::new();
                let error = open_path_with(&other, &path_text(&link), &dir, &[], |_| true, &RealPathFs).unwrap_err();
                assert_eq!(error, "refused-path: a link");
                assert!(!other.holds_job());
            }
            Err(error) => eprintln!("tw3: symlink creation needs a privilege here, symlink row skipped: {}", error),
        }
        let _ = fs::remove_dir_all(&dir);
    }

    #[cfg(unix)]
    #[test]
    fn tw3_real_unix_a_final_link_is_refused_by_lstat_and_by_the_open_flag() {
        let dir = scratch("tw3-unix");
        let file = dir.join("t.bin");
        fs::write(&file, b"bytes").unwrap();
        let link = dir.join("l.bin");
        std::os::unix::fs::symlink(&file, &link).unwrap();
        let slot = Slot::new();
        let error = open_path_with(&slot, link.to_str().unwrap(), &dir, &[], |_| true, &RealPathFs).unwrap_err();
        assert_eq!(error, "refused-path: a link");
        // A link swapped in after the check still fails to open.
        assert!(RealPathFs.open_read(&link).is_err());
        let (_, meta) = RealPathFs.open_read(&file).unwrap();
        assert_eq!(meta.kind, Kind::File);
        assert_eq!(meta.id, RealPathFs.lstat(&file).unwrap().id);
        let _ = fs::remove_dir_all(&dir);
    }

    // -----------------------------------------------------------------------
    // TW4: the open takes no lock that stops a write to the same file
    // -----------------------------------------------------------------------

    #[cfg(windows)]
    #[test]
    fn tw4_a_file_opened_by_path_can_be_rewritten_through_another_handle() {
        let dir = scratch("tw4");
        let file = dir.join("held.bin");
        fs::write(&file, b"first bytes").unwrap();
        let slot = Slot::new();
        let opened = open_path_with(&slot, file.to_str().unwrap(), &dir, &[], |_| true, &RealPathFs).unwrap();
        assert_eq!(opened["size"], 11);
        // The job still holds the handle; a write over the same target succeeds.
        fs::write(&file, b"rewritten with more bytes").unwrap();
        assert_eq!(fs::read(&file).unwrap(), b"rewritten with more bytes");
        assert!(slot.holds_job());
        let _ = fs::remove_dir_all(&dir);
    }

    // -----------------------------------------------------------------------
    // TW2b: the real runtime scope of a mock app
    // -----------------------------------------------------------------------

    struct MockApp {
        app: tauri::App<tauri::test::MockRuntime>,
        root: PathBuf,
        data: PathBuf,
        local: PathBuf,
    }

    impl Drop for MockApp {
        fn drop(&mut self) {
            if self.root.starts_with(std::env::temp_dir()) {
                let _ = fs::remove_dir_all(&self.root);
            }
        }
    }

    /// A mock app with the fs plugin and DISTINCT data and local data directories.
    fn mock_app() -> MockApp {
        use tauri::test::{mock_builder, mock_context, noop_assets, MockRuntime};
        use tauri::utils::config::{AppDirectoriesOverride, AppDirectoryOverrides};
        use tauri::Manager;
        let root = scratch("tw2b");
        let data = root.join("data");
        let local = root.join("local-data");
        fs::create_dir_all(&data).unwrap();
        fs::create_dir_all(&local).unwrap();
        let mut context = mock_context(noop_assets());
        context.config_mut().identifier = OWN.into();
        context.config_mut().app.app_directories_override = Some(AppDirectoriesOverride::Directories(AppDirectoryOverrides {
            data: Some(data.clone()),
            local_data: Some(local.clone()),
            ..Default::default()
        }));
        let builder = mock_builder().invoke_handler(tauri::generate_handler![native_import_open_path]);
        let app = crate::app_plugins::<MockRuntime>(builder, "windows").build(context).expect("the mock app builds");
        assert_eq!(app.path().app_data_dir().unwrap(), data);
        assert_eq!(app.path().app_local_data_dir().unwrap(), local);
        MockApp { app, root, data, local }
    }

    fn open_in_mock(mock: &MockApp, slot: &Slot, path: &Path) -> Result<Value, String> {
        let (data, roots) = app_open_roots(mock.app.handle()).unwrap();
        assert_eq!(data, mock.data);
        assert_eq!(roots, vec![mock.data.clone(), mock.local.clone()]);
        open_path_in(mock.app.handle(), slot, path.to_str().unwrap(), &data, &roots)
    }

    #[test]
    fn tw2b_a_file_is_opened_only_after_the_runtime_scope_allows_it() {
        use tauri_plugin_fs::FsExt;
        let mock = mock_app();
        let picked = mock.root.join("picked");
        fs::create_dir_all(&picked).unwrap();
        let file = picked.join("backup.bin");
        fs::write(&file, b"synthetic").unwrap();
        let slot = Slot::new();
        assert_eq!(open_in_mock(&mock, &slot, &file).unwrap_err(), "refused-path: not in scope");
        assert!(!slot.holds_job());
        mock.app.fs_scope().allow_file(&file).unwrap();
        assert_eq!(open_in_mock(&mock, &slot, &file).unwrap()["size"], 9);
        assert!(slot.holds_job());
    }

    #[test]
    fn tw2b_files_in_the_data_or_local_data_directory_are_refused_even_when_allowed() {
        use tauri_plugin_fs::FsExt;
        let mock = mock_app();
        for dir in [&mock.data, &mock.local] {
            let file = dir.join("inside.bin");
            fs::write(&file, b"synthetic").unwrap();
            mock.app.fs_scope().allow_file(&file).unwrap();
            let slot = Slot::new();
            assert_eq!(open_in_mock(&mock, &slot, &file).unwrap_err(), "refused-path: under app data");
            assert!(!slot.holds_job());
        }
    }

    #[test]
    fn tw2b_a_forbidden_file_stays_refused_after_it_is_allowed() {
        use tauri_plugin_fs::FsExt;
        let mock = mock_app();
        let file = mock.root.join("forbidden.bin");
        fs::write(&file, b"synthetic").unwrap();
        mock.app.fs_scope().allow_file(&file).unwrap();
        mock.app.fs_scope().forbid_file(&file).unwrap();
        let slot = Slot::new();
        assert_eq!(open_in_mock(&mock, &slot, &file).unwrap_err(), "refused-path: not in scope");
        assert!(!slot.holds_job());
    }

    /// The registered command itself, through the IPC layer: its own root
    /// resolution must refuse the local data directory as well as the data one.
    #[test]
    fn tw2b_the_command_refuses_both_app_roots_and_a_file_outside_the_scope() {
        use tauri::ipc::{CallbackFn, InvokeBody};
        use tauri::test::{get_ipc_response, INVOKE_KEY};
        use tauri_plugin_fs::FsExt;
        let mock = mock_app();
        let webview = tauri::WebviewWindowBuilder::new(&mock.app, "main", tauri::WebviewUrl::App("index.html".into()))
            .build()
            .expect("a mock webview");
        let local_url = if cfg!(any(windows, target_os = "android")) { "http://tauri.localhost" } else { "tauri://localhost" };
        let invoke = |path: &Path| {
            get_ipc_response(
                &webview,
                tauri::webview::InvokeRequest {
                    cmd: "native_import_open_path".into(),
                    callback: CallbackFn(0),
                    error: CallbackFn(1),
                    url: local_url.parse().unwrap(),
                    body: InvokeBody::Json(json!({ "path": path.to_str().unwrap() })),
                    headers: tauri::http::HeaderMap::new(),
                    invoke_key: INVOKE_KEY.to_string(),
                },
            )
        };
        for dir in [&mock.data, &mock.local] {
            let file = dir.join("inside.bin");
            fs::write(&file, b"synthetic").unwrap();
            mock.app.fs_scope().allow_file(&file).unwrap();
            let answer = invoke(&file).expect_err("an app root file is refused");
            assert_eq!(answer, json!("refused-path: under app data"));
        }
        let picked = mock.root.join("picked.bin");
        fs::write(&picked, b"synthetic").unwrap();
        assert_eq!(invoke(&picked).expect_err("not granted"), json!("refused-path: not in scope"));
        // A granted ordinary file opens in tw2b through the same root function; the process slot
        // is left untouched here because another test asserts it stays empty.
    }

    /// `native_import_copy` through the IPC layer of a mock app, for a job that
    /// does not exist, so no copy starts.
    fn copy_through_ipc(args: Value) -> Result<tauri::ipc::InvokeResponseBody, Value> {
        use tauri::ipc::{CallbackFn, InvokeBody};
        use tauri::test::{get_ipc_response, mock_builder, mock_context, noop_assets, INVOKE_KEY};
        let app = mock_builder()
            .invoke_handler(tauri::generate_handler![native_import_copy])
            .build(mock_context(noop_assets()))
            .expect("the mock app builds");
        let webview = tauri::WebviewWindowBuilder::new(&app, "main", tauri::WebviewUrl::App("index.html".into()))
            .build()
            .expect("a mock webview");
        let local_url = if cfg!(any(windows, target_os = "android")) { "http://tauri.localhost" } else { "tauri://localhost" };
        get_ipc_response(
            &webview,
            tauri::webview::InvokeRequest {
                cmd: "native_import_copy".into(),
                callback: CallbackFn(0),
                error: CallbackFn(1),
                url: local_url.parse().unwrap(),
                body: InvokeBody::Json(args),
                headers: tauri::http::HeaderMap::new(),
                invoke_key: INVOKE_KEY.to_string(),
            },
        )
    }

    #[cfg(feature = "measure")]
    #[test]
    fn the_measure_copy_command_refuses_an_unknown_knob_and_accepts_known_ones() {
        let unknown = copy_through_ipc(json!({ "job": "bogus", "workers": 1, "knobs": { "x": 1 } }))
            .expect_err("an unknown knob field is refused");
        assert_ne!(unknown, json!("noJob"));
        let empty = copy_through_ipc(json!({ "job": "bogus", "workers": 1, "knobs": {} })).expect_err("no such job");
        assert_eq!(empty, json!("noJob"));
        let absent = copy_through_ipc(json!({ "job": "bogus", "workers": 1 })).expect_err("no such job");
        assert_eq!(absent, json!("noJob"));
    }

    #[cfg(not(feature = "measure"))]
    #[test]
    fn the_release_copy_command_keeps_two_parameters_and_ignores_a_knobs_key() {
        use std::future::Future;
        fn takes<F, Fut>(_: F)
        where
            F: Fn(String, Option<u32>) -> Fut,
            Fut: Future<Output = Result<Value, String>>,
        {
        }
        takes(native_import_copy);
        let answer = copy_through_ipc(json!({ "job": "bogus", "workers": 1, "knobs": { "x": 1 } })).expect_err("no such job");
        assert_eq!(answer, json!("noJob"));
    }
}
