//! The native restore of a `.rtb` backup's assets (#2503). The page opens the
//! backup file (a `content://` URI of another app), plans every asset entry it
//! wants copied, and a later step copies them into `<app data>/assets/` on a
//! thread of this module. The asset bytes never cross the invoke bridge: only
//! the plan, counts and reasons do.
//!
//! One job per process lives in a `Slot`. States only move forward: `opened`,
//! `planned`, `copying`, then one terminal state (`done`, `changed`,
//! `sourceRead`, `corrupt`, `failed`, `aborted`). A plan the module refuses
//! moves the job to `refused`, which is never startable: a copy that ran on a
//! partial plan could report `done` for a restore that skipped entries. The
//! source and the file system are reached through two seams (`RestoreSource`,
//! `FileOps`) so every rule runs on the host in tests.
//!
//! Plan ingest guards every key with `asset_batch::prepare_put` and
//! `store2_gate::ungated_write_refusal`: a refused key becomes an invalid record
//! and is never handed to a `FileOps` call, so only `assets/` keys that pass the
//! creatable rules can be written.
//!
//! `AssetClaim` is the one word that keeps a restore copy and a native import
//! copy start from overlapping; both write `assets/`.

use crate::asset_batch::{lock, prepare_put, write_one_streamed, DirState, StreamedFailure};
use crate::durable_write::FileOps;
use crate::native_import::{self, FileSource};
use crate::store2_gate::ungated_write_refusal;
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::BTreeSet;
use std::io::{self, Read};
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicU8, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Instant, SystemTime};

/// The pieces a body is read and written in.
const PIECE_BYTES: usize = 1024 * 1024;
/// The longest key a plan item may carry; a longer one answers `badKey`.
const MAX_KEY_BYTES: usize = 4096;
/// The most items one `plan` call carries; more answers `overBound`.
const MAX_PAGE_ITEMS: usize = 4096;
/// The most distinct refusal reasons a job keeps, and the longest one kept;
/// anything past either is reported as `OTHER_REASON`.
const MAX_REASONS: usize = 64;
const MAX_REASON_BYTES: usize = 256;
const OTHER_REASON: &str = "refused key";
const INVALID_PAGE: usize = 1024;
/// Bytes charged per queued item besides twice its struct size and its key: the
/// `u32` index of the queue and the share of one run record. The stable sorts
/// that build the queue use transient scratch of about 2 to 6 bytes per item
/// that is not charged; at the 450,000 items the bound is sized for that is a
/// few MB, inside the slack of the bound.
const QUEUE_SHARE_BYTES: u64 = 16;
/// Bytes charged per invalid record: an `(entry, reason index)` pair of 8 bytes,
/// doubled for the growth slack of the record vector.
const INVALID_RECORD_BYTES: u64 = 16;

// ---------------------------------------------------------------------------
// The source seam
// ---------------------------------------------------------------------------

/// What `fstat` says of the file under a source; only a change of it matters.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct Stamp {
    pub(crate) len: u64,
    pub(crate) modified: Option<SystemTime>,
}

/// A source read by position, opened read-only. `read_at` yields plain bytes
/// (a short count means the source ended), `len` is the logical length of
/// those bytes, and `stamp` is the `fstat` of the underlying file, used for
/// change detection only.
pub(crate) trait RestoreSource: Send + Sync {
    fn read_at(&self, offset: u64, buf: &mut [u8]) -> io::Result<usize>;
    fn len(&self) -> io::Result<u64>;
    fn stamp(&self) -> io::Result<Stamp>;
}

impl RestoreSource for FileSource {
    fn read_at(&self, offset: u64, buf: &mut [u8]) -> io::Result<usize> {
        <FileSource as native_import::RangeSource>::read_at(self, offset, buf)
    }

    fn len(&self) -> io::Result<u64> {
        self.0.metadata().map(|meta| meta.len())
    }

    fn stamp(&self) -> io::Result<Stamp> {
        let meta = self.0.metadata()?;
        Ok(Stamp { len: meta.len(), modified: meta.modified().ok() })
    }
}

/// Fills `buf` from `offset`; a count below `buf.len()` means the source ended.
/// An interrupted read is retried.
fn read_full_at(source: &dyn RestoreSource, offset: u64, buf: &mut [u8]) -> io::Result<usize> {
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
// Plan items
// ---------------------------------------------------------------------------

/// One planned asset copy, as the page's walk of the central directory found
/// it. `group` is the page's fold group and is not checked natively.
#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct RestoreItem {
    entry: u32,
    offset: u64,
    limit: u64,
    name_length: u16,
    name_crc: u32,
    method: u16,
    compressed_size: u64,
    size: u64,
    crc: u32,
    key: String,
    mode: u8,
    group: u32,
}

/// What the page says it planned: the length of its copy list and the sum of
/// its sizes, invalid keys included. `start` compares both with what ingest
/// counted.
#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Expect {
    items: u64,
    bytes: u64,
}

// ---------------------------------------------------------------------------
// Job and slot
// ---------------------------------------------------------------------------

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum State {
    Opened,
    Planned,
    /// The page's plan was refused; the job is never startable.
    Refused,
    Copying,
    Done,
    Changed,
    SourceRead,
    Corrupt,
    Failed,
    Aborted,
}

impl State {
    pub(crate) fn name(self) -> &'static str {
        match self {
            State::Opened => "opened",
            State::Planned => "planned",
            State::Refused => "refused",
            State::Copying => "copying",
            State::Done => "done",
            State::Changed => "changed",
            State::SourceRead => "sourceRead",
            State::Corrupt => "corrupt",
            State::Failed => "failed",
            State::Aborted => "aborted",
        }
    }
}

/// Why a job ended other than `done`. `cause` is one of `plan`, `changed`,
/// `sourceRead`, `corrupt`, `write`, `panic`, `internal`; `detail` is the
/// refusal code or a short reason.
struct Failure {
    cause: &'static str,
    entry: Option<u32>,
    detail: String,
}

struct Job {
    token: u64,
    /// Dropped when the job ends, so a finished job holds no handle.
    source: Option<Arc<dyn RestoreSource>>,
    size: u64,
    base: PathBuf,
    /// The source's stamp at open; a copy compares later stamps with it.
    open_stamp: Stamp,
    state: State,
    /// The items that passed every guard, in plan order.
    items: Vec<RestoreItem>,
    plan_last: Option<u32>,
    /// Bytes the memory bound counts: queued items and invalid records.
    accounted: u64,
    /// Every ingested item, invalid ones included, and the sum of their sizes:
    /// what the page's `expect` is compared with.
    ingested_items: u64,
    ingested_bytes: u64,
    failure: Option<Failure>,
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

    fn push(&mut self, entry: u32, reason: &str) {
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
        self.records.push((entry, index));
    }

    fn reason(&self, index: u32) -> &str {
        self.reasons.get(index as usize).map_or(OTHER_REASON, String::as_str)
    }
}

/// What the copy reports while it runs. It is reset only by `install`, so
/// the invalid records ingest wrote survive the start of the copy.
struct Progress {
    written: AtomicU64,
    present: AtomicU64,
    invalid_count: AtomicU64,
    /// Body bytes read and checked, counted per piece before the piece is written.
    bytes: AtomicU64,
    /// The sum of the queued sizes.
    planned_bytes: AtomicU64,
    /// The entry being copied, plus one; 0 before the first.
    current: AtomicU64,
    invalid: Mutex<InvalidList>,
    flush_failed: AtomicBool,
    /// When the copy last finished a piece or an entry; set when copying begins.
    last_progress: Mutex<Option<Instant>>,
}

impl Progress {
    const fn new() -> Progress {
        Progress {
            written: AtomicU64::new(0),
            present: AtomicU64::new(0),
            invalid_count: AtomicU64::new(0),
            bytes: AtomicU64::new(0),
            planned_bytes: AtomicU64::new(0),
            current: AtomicU64::new(0),
            invalid: Mutex::new(InvalidList::new()),
            flush_failed: AtomicBool::new(false),
            last_progress: Mutex::new(None),
        }
    }

    fn reset(&self) {
        self.written.store(0, Ordering::SeqCst);
        self.present.store(0, Ordering::SeqCst);
        self.invalid_count.store(0, Ordering::SeqCst);
        self.bytes.store(0, Ordering::SeqCst);
        self.planned_bytes.store(0, Ordering::SeqCst);
        self.current.store(0, Ordering::SeqCst);
        lock(&self.invalid).clear();
        self.flush_failed.store(false, Ordering::SeqCst);
        *lock(&self.last_progress) = None;
    }

    /// Marks now as the last progress.
    fn touch(&self) {
        *lock(&self.last_progress) = Some(Instant::now());
    }

    /// Milliseconds since the last progress, or `None` before the copy began.
    fn idle_ms(&self) -> Option<u64> {
        lock(&self.last_progress).map(|at| u64::try_from(at.elapsed().as_millis()).unwrap_or(u64::MAX))
    }
}

/// The one job slot of a process. `copying` changes only under the `inner`
/// lock, so open, close and the copy thread agree on it; `abort` is the stop
/// mark of the running copy.
pub(crate) struct Slot {
    inner: Mutex<Option<Job>>,
    copying: AtomicBool,
    abort: AtomicBool,
    progress: Progress,
    bound: u64,
    #[cfg(test)]
    knobs: RunKnobs,
}

/// What a test can change about a run.
#[cfg(test)]
#[derive(Default)]
struct RunKnobs {
    /// Leaves the first run of the queue out, as a lost queue entry would.
    skip_first_run: AtomicBool,
}

static SLOT: OnceLock<Arc<Slot>> = OnceLock::new();
static CLAIM: AssetClaim = AssetClaim::new();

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

/// What one `plan` page turned into, before it touches the job.
struct Ingested {
    queued: Vec<RestoreItem>,
    invalid: Vec<(u32, String)>,
    charge: u64,
    bytes: u64,
    queued_bytes: u64,
    last: Option<u32>,
}

/// Checks one page against the job's last entry and the memory bound. The
/// error is a refusal code with the entry it names.
fn ingest_page(
    items: Vec<RestoreItem>,
    base: &std::path::Path,
    plan_last: Option<u32>,
    accounted: u64,
    bound: u64,
) -> Result<Ingested, (&'static str, Option<u32>)> {
    if items.len() > MAX_PAGE_ITEMS {
        return Err(("overBound", None));
    }
    let mut page = Ingested {
        queued: Vec::new(),
        invalid: Vec::new(),
        charge: 0,
        bytes: 0,
        queued_bytes: 0,
        last: plan_last,
    };
    for item in items {
        let entry = item.entry;
        if item.method != 0 {
            return Err(("unsupported", Some(entry)));
        }
        if item.compressed_size != item.size || item.mode > 1 {
            return Err(("badItem", Some(entry)));
        }
        if item.key.len() > MAX_KEY_BYTES {
            return Err(("badKey", Some(entry)));
        }
        if page.last.map_or(false, |last| entry <= last) {
            return Err(("badOrder", Some(entry)));
        }
        page.last = Some(entry);
        page.bytes = page.bytes.saturating_add(item.size);
        let refusal = match prepare_put(base, &item.key) {
            Err(reason) => Some(reason),
            Ok(_) => ungated_write_refusal(&item.key).map(str::to_string),
        };
        match refusal {
            Some(reason) => {
                page.charge = page.charge.saturating_add(INVALID_RECORD_BYTES);
                page.invalid.push((entry, reason));
            }
            None => {
                let charge = 2 * std::mem::size_of::<RestoreItem>() as u64 + item.key.len() as u64 + QUEUE_SHARE_BYTES;
                page.charge = page.charge.saturating_add(charge);
                page.queued_bytes = page.queued_bytes.saturating_add(item.size);
                page.queued.push(item);
            }
        }
        if accounted.saturating_add(page.charge) > bound {
            return Err(("overBound", Some(entry)));
        }
    }
    Ok(page)
}

impl Slot {
    pub(crate) const fn new() -> Slot {
        Slot::with_bound(native_import::MEMORY_BOUND_BYTES)
    }

    /// A slot with its own memory bound, for tests.
    pub(crate) const fn with_bound(bound: u64) -> Slot {
        Slot {
            inner: Mutex::new(None),
            copying: AtomicBool::new(false),
            abort: AtomicBool::new(false),
            progress: Progress::new(),
            bound,
            #[cfg(test)]
            knobs: RunKnobs { skip_first_run: AtomicBool::new(false) },
        }
    }

    pub(crate) fn holds_job(&self) -> bool {
        lock(&self.inner).is_some()
    }

    /// The body bytes read and checked (counted before each piece is written) while a job is `copying`, else -1. No I/O, no lock.
    #[allow(dead_code)] // F2's Android wake-lock counter is the only reader
    pub(crate) fn copied_bytes(&self) -> i64 {
        if self.copying.load(Ordering::SeqCst) {
            i64::try_from(self.progress.bytes.load(Ordering::SeqCst)).unwrap_or(i64::MAX)
        } else {
            -1
        }
    }

    /// The sum of the queued sizes while a job is `copying`, else -1. No I/O, no lock.
    #[allow(dead_code)] // F2's Android wake-lock counter is the only reader
    pub(crate) fn planned_bytes(&self) -> i64 {
        if self.copying.load(Ordering::SeqCst) {
            i64::try_from(self.progress.planned_bytes.load(Ordering::SeqCst)).unwrap_or(i64::MAX)
        } else {
            -1
        }
    }

    /// Puts a job in the slot. Refused `busy` while a copy runs; any other job
    /// is closed first. The progress counters and the abort mark of the
    /// earlier job end here.
    pub(crate) fn install(
        &self,
        source: Arc<dyn RestoreSource>,
        size: u64,
        base: PathBuf,
        open_stamp: Stamp,
    ) -> Result<Value, String> {
        let mut guard = lock(&self.inner);
        if self.copying.load(Ordering::SeqCst) {
            return Err("busy".to_string());
        }
        if let Some(old) = guard.take() {
            eprintln!("native rtb restore: closing the {} job that a new open replaces", old.state.name());
        }
        self.progress.reset();
        self.abort.store(false, Ordering::SeqCst);
        let token = random_token();
        *guard = Some(Job {
            token,
            source: Some(source),
            size,
            base,
            open_stamp,
            state: State::Opened,
            items: Vec::new(),
            plan_last: None,
            accounted: 0,
            ingested_items: 0,
            ingested_bytes: 0,
            failure: None,
        });
        Ok(json!({ "job": token_text(token), "size": size }))
    }

    /// One page of the plan. `entry` rises strictly across pages. A page the
    /// module refuses (`unsupported`, `badItem`, `badKey`, `badOrder`,
    /// `overBound`) moves the job to `refused` and none of its items is kept;
    /// `badState` and `noJob` change nothing.
    pub(crate) fn plan(&self, token: &str, items: Vec<RestoreItem>) -> Result<Value, String> {
        let parsed = parse_token(token).ok_or_else(|| "noJob".to_string())?;
        let mut guard = lock(&self.inner);
        let job = match guard.as_mut() {
            Some(job) if job.token == parsed => job,
            _ => return Err("noJob".to_string()),
        };
        if !matches!(job.state, State::Opened | State::Planned) {
            return Err("badState".to_string());
        }
        let count = items.len() as u64;
        match ingest_page(items, &job.base, job.plan_last, job.accounted, self.bound) {
            Err((code, entry)) => {
                job.state = State::Refused;
                job.items = Vec::new();
                job.failure = Some(Failure { cause: "plan", entry, detail: code.to_string() });
                Err(code.to_string())
            }
            Ok(page) => {
                let accepted = page.queued.len();
                let refused = page.invalid.len();
                job.accounted = job.accounted.saturating_add(page.charge);
                job.plan_last = page.last;
                job.ingested_items = job.ingested_items.saturating_add(count);
                job.ingested_bytes = job.ingested_bytes.saturating_add(page.bytes);
                job.items.extend(page.queued);
                {
                    let mut invalid = lock(&self.progress.invalid);
                    for (entry, reason) in &page.invalid {
                        invalid.push(*entry, reason);
                    }
                }
                self.progress.invalid_count.fetch_add(refused as u64, Ordering::SeqCst);
                self.progress.planned_bytes.fetch_add(page.queued_bytes, Ordering::SeqCst);
                job.state = State::Planned;
                Ok(json!({ "accepted": accepted, "refused": refused }))
            }
        }
    }

    /// Asks a running copy to stop. The mark is set only while the job is
    /// `copying`, under the lock, so a mark can never outlive its copy
    /// unnoticed: `install` clears it.
    pub(crate) fn abort(&self, token: &str) -> Result<Value, String> {
        let parsed = parse_token(token).ok_or_else(|| "noJob".to_string())?;
        let guard = lock(&self.inner);
        match guard.as_ref() {
            Some(job) if job.token == parsed => {
                if job.state == State::Copying {
                    self.abort.store(true, Ordering::SeqCst);
                    Ok(json!({ "stopping": true }))
                } else {
                    Ok(json!({ "stopping": false, "state": job.state.name() }))
                }
            }
            _ => Err("noJob".to_string()),
        }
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
    /// pages the list of refused entries. `idleMs` is the time since the copy
    /// last finished a piece or an entry, and `null` unless a copy runs.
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
            .map(|(entry, reason)| json!({ "entry": entry, "reason": invalid.reason(*reason) }))
            .collect();
        let shown = invalid_from.saturating_add(page.len());
        let invalid_next = if shown < invalid.records.len() { json!(shown) } else { Value::Null };
        let current = self.progress.current.load(Ordering::SeqCst);
        let idle = if self.copying.load(Ordering::SeqCst) { self.progress.idle_ms() } else { None };
        let failure = job.failure.as_ref().map(|failure| {
            json!({ "cause": failure.cause, "entry": failure.entry, "detail": failure.detail })
        });
        Ok(json!({
            "job": token_text(job.token),
            "state": job.state.name(),
            "size": job.size,
            "planned": job.ingested_items,
            "plannedBytes": self.progress.planned_bytes.load(Ordering::SeqCst),
            "counts": {
                "written": self.progress.written.load(Ordering::SeqCst),
                "present": self.progress.present.load(Ordering::SeqCst),
                "invalid": self.progress.invalid_count.load(Ordering::SeqCst),
            },
            "bytes": self.progress.bytes.load(Ordering::SeqCst),
            "idleMs": idle,
            "current": if current == 0 { Value::Null } else { json!(current - 1) },
            "invalid": page,
            "invalidNext": invalid_next,
            "flushFailed": self.progress.flush_failed.load(Ordering::SeqCst),
            "failure": failure,
        }))
    }
}

/// Opens `uri` read-only through `opener` and puts the job in `slot`. The export
/// rules (`export_append::check_target`) run before the opener, so a URI they
/// refuse is never opened; `own` is the app's own id. Answers `busy`, before the
/// opener, while this slot copies, while `claim` is not free (an import copy is
/// starting) or while `other_busy` reports another asset job. A source whose
/// length is not `expected_size` answers `changed` and leaves no job.
pub(crate) fn open_with<S: RestoreSource + 'static>(
    slot: &Slot,
    claim: &AssetClaim,
    uri: &str,
    own: &str,
    base: PathBuf,
    expected_size: u64,
    other_busy: impl FnOnce() -> bool,
    opener: impl FnOnce(url::Url) -> io::Result<S>,
) -> Result<Value, String> {
    let target = crate::export_append::check_target(uri, own)?;
    if slot.copying.load(Ordering::SeqCst) || !claim.is_free() || other_busy() {
        return Err("busy".to_string());
    }
    let source = opener(target).map_err(|_| "open-failed".to_string())?;
    let size = RestoreSource::len(&source).map_err(|_| "open-failed".to_string())?;
    let stamp = source.stamp().map_err(|_| "open-failed".to_string())?;
    if size != expected_size {
        return Err("changed".to_string());
    }
    slot.install(Arc::new(source), size, base, stamp)
}

// ---------------------------------------------------------------------------
// The claim
// ---------------------------------------------------------------------------

const CLAIM_FREE: u8 = 0;
/// A native import copy is starting.
const CLAIM_IMPORT: u8 = 1;
/// A restore copy runs.
const CLAIM_RESTORE: u8 = 2;

/// One word that keeps a restore copy and the start of a native import copy
/// from overlapping. A restore copy takes it 0 to 2 and gives it back 2 to 0 in
/// the same lock section that publishes its terminal state (a failed thread spawn drops it a moment before `copying` is cleared, with no thread running); an import start
/// holds it 0 to 1 only across `start_copy`, which sets the import job's own
/// `copying` before it returns.
pub(crate) struct AssetClaim {
    word: AtomicU8,
}

/// Gives the import claim back when the import start ends, however it ends.
struct ImportRelease<'a>(&'a AtomicU8);

impl Drop for ImportRelease<'_> {
    fn drop(&mut self) {
        let _ = self.0.compare_exchange(CLAIM_IMPORT, CLAIM_FREE, Ordering::SeqCst, Ordering::SeqCst);
    }
}

impl AssetClaim {
    pub(crate) const fn new() -> AssetClaim {
        AssetClaim { word: AtomicU8::new(CLAIM_FREE) }
    }

    /// Runs `f` holding the import claim; `busy` (and `f` never runs) unless the
    /// claim was free.
    pub(crate) fn with_import<T>(&self, f: impl FnOnce() -> Result<T, String>) -> Result<T, String> {
        self.word
            .compare_exchange(CLAIM_FREE, CLAIM_IMPORT, Ordering::SeqCst, Ordering::SeqCst)
            .map_err(|_| "busy".to_string())?;
        let _release = ImportRelease(&self.word);
        f()
    }

    /// `busy` while a restore copy holds the claim.
    pub(crate) fn refuse_while_restoring(&self) -> Result<(), String> {
        if self.word.load(Ordering::SeqCst) == CLAIM_RESTORE {
            Err("busy".to_string())
        } else {
            Ok(())
        }
    }

    pub(crate) fn is_free(&self) -> bool {
        self.word.load(Ordering::SeqCst) == CLAIM_FREE
    }

    /// Takes the claim for a restore copy; false when it is not free.
    pub(crate) fn take_restore(&self) -> bool {
        self.word
            .compare_exchange(CLAIM_FREE, CLAIM_RESTORE, Ordering::SeqCst, Ordering::SeqCst)
            .is_ok()
    }

    pub(crate) fn release_restore(&self) {
        let _ = self.word.compare_exchange(CLAIM_RESTORE, CLAIM_FREE, Ordering::SeqCst, Ordering::SeqCst);
    }
}

// ---------------------------------------------------------------------------
// The copy
// ---------------------------------------------------------------------------

/// The most copy workers one job runs; the default is the most.
const MAX_WORKERS: u32 = 4;
/// A worker compares the source's stamp with the open stamp every this many
/// processed entries.
const STAMP_EVERY: u64 = 256;
const SIG_LOCAL: u32 = 0x0403_4B50;
const LOCAL_FIXED: usize = 30;

/// How a job ends other than `done` and `aborted`.
struct Verdict {
    state: State,
    failure: Failure,
}

impl Verdict {
    fn changed(entry: Option<u32>) -> Verdict {
        Verdict {
            state: State::Changed,
            failure: Failure { cause: "changed", entry, detail: "the backup file changed while it was copied".to_string() },
        }
    }

    fn source_read(entry: Option<u32>) -> Verdict {
        Verdict {
            state: State::SourceRead,
            failure: Failure { cause: "sourceRead", entry, detail: "the backup file could not be read".to_string() },
        }
    }

    fn corrupt(entry: u32, detail: &str) -> Verdict {
        Verdict { state: State::Corrupt, failure: Failure { cause: "corrupt", entry: Some(entry), detail: detail.to_string() } }
    }

    fn failed(cause: &'static str, entry: Option<u32>, detail: String) -> Verdict {
        Verdict { state: State::Failed, failure: Failure { cause, entry, detail } }
    }
}

/// Why a worker stops: another stop or the abort mark (no verdict of its own),
/// or the first verdict of the job.
enum Halt {
    Stop,
    Verdict(Verdict),
}

/// Why the piece source of one entry refused to go on.
enum Why {
    Stop,
    SourceRead,
    Crc,
}

/// The claim a running restore holds. It gives the claim back once: in the
/// publish section, or on drop when the job never got that far.
struct ClaimGuard {
    claim: &'static AssetClaim,
    released: bool,
}

impl ClaimGuard {
    fn take(claim: &'static AssetClaim) -> Option<ClaimGuard> {
        if claim.take_restore() {
            Some(ClaimGuard { claim, released: false })
        } else {
            None
        }
    }

    fn release(&mut self) {
        if !self.released {
            self.released = true;
            self.claim.release_restore();
        }
    }
}

impl Drop for ClaimGuard {
    fn drop(&mut self) {
        self.release();
    }
}

/// What every worker of one copy shares.
struct Run<'a, O: FileOps> {
    slot: &'a Slot,
    source: &'a dyn RestoreSource,
    ops: &'a O,
    base: &'a Path,
    open_stamp: Stamp,
    /// The logical length of the source, read once when the copy began.
    len: u64,
    items: &'a [RestoreItem],
    dirs: DirState,
    touched: Mutex<BTreeSet<PathBuf>>,
    stop: AtomicBool,
    verdict: Mutex<Option<Verdict>>,
    processed: AtomicU64,
}

impl<O: FileOps> Run<'_, O> {
    fn halt(&self, halt: Halt) {
        if let Halt::Verdict(verdict) = halt {
            let mut first = lock(&self.verdict);
            if first.is_none() {
                *first = Some(verdict);
            }
        }
        self.stop.store(true, Ordering::SeqCst);
    }

    fn stopping(&self) -> bool {
        self.stop.load(Ordering::SeqCst) || self.slot.abort.load(Ordering::SeqCst)
    }

    /// The halt for an entry that looks damaged. The source is stamped first: a
    /// file that changed under the job reports `changed`, not damage.
    fn corrupt(&self, item: &RestoreItem, detail: &str) -> Halt {
        match self.source.stamp() {
            Err(_) => Halt::Verdict(Verdict::source_read(Some(item.entry))),
            Ok(stamp) if stamp != self.open_stamp => Halt::Verdict(Verdict::changed(Some(item.entry))),
            Ok(_) => Halt::Verdict(Verdict::corrupt(item.entry, detail)),
        }
    }
}

/// The plan order as indices sorted stably by fold group, and one run per group
/// `(first index, start, end)` into that vector, in the order of the first index.
/// A worker takes whole runs, so the entries of one group stay in plan order.
fn build_queue(items: &[RestoreItem]) -> (Vec<u32>, Vec<(u32, u32, u32)>) {
    let mut order: Vec<u32> = (0..items.len() as u32).collect();
    order.sort_by_key(|&index| items[index as usize].group);
    let mut runs: Vec<(u32, u32, u32)> = Vec::new();
    let mut start = 0usize;
    while start < order.len() {
        let group = items[order[start] as usize].group;
        let mut end = start + 1;
        while end < order.len() && items[order[end] as usize].group == group {
            end += 1;
        }
        runs.push((order[start], start as u32, end as u32));
        start = end;
    }
    runs.sort_by_key(|run| run.0);
    (order, runs)
}

/// Whether the file at `target` is a regular file of `size` bytes whose CRC-32 is
/// `crc`. Any doubt (an unreadable target) answers false, and the entry is written.
fn target_holds<O: FileOps>(ops: &O, target: &Path, size: u64, crc: u32, buffer: &mut [u8]) -> bool {
    if !ops.is_file(target).unwrap_or(false) {
        return false;
    }
    let Ok(mut reader) = ops.open_read(target) else {
        return false;
    };
    let mut hasher = crc32fast::Hasher::new();
    let mut counted = 0u64;
    loop {
        let room = (size - counted + 1).min(buffer.len() as u64) as usize;
        match reader.read(&mut buffer[..room]) {
            Ok(0) => break,
            Ok(n) => {
                counted += n as u64;
                if counted > size {
                    return false;
                }
                hasher.update(&buffer[..n]);
            }
            Err(error) if error.kind() == io::ErrorKind::Interrupted => continue,
            Err(_) => return false,
        }
    }
    counted == size && hasher.finalize() == crc
}

/// Copies one entry. `Ok` means the entry is accounted for (written or present).
fn process_entry<O: FileOps + Sync>(run: &Run<'_, O>, buffer: &mut [u8], index: usize) -> Result<(), Halt> {
    if run.stopping() {
        return Err(Halt::Stop);
    }
    let item = &run.items[index];
    let progress = &run.slot.progress;
    progress.current.store(u64::from(item.entry) + 1, Ordering::SeqCst);
    let read_failed = || Halt::Verdict(Verdict::source_read(Some(item.entry)));
    let seen = run.processed.fetch_add(1, Ordering::SeqCst);
    if seen > 0 && seen % STAMP_EVERY == 0 {
        match run.source.stamp() {
            Ok(stamp) if stamp == run.open_stamp => {}
            Ok(_) => return Err(Halt::Verdict(Verdict::changed(Some(item.entry)))),
            Err(_) => return Err(read_failed()),
        }
    }
    let mut head = [0u8; LOCAL_FIXED];
    let got = read_full_at(run.source, item.offset, &mut head).map_err(|_| read_failed())?;
    if got < LOCAL_FIXED || u32::from_le_bytes([head[0], head[1], head[2], head[3]]) != SIG_LOCAL {
        return Err(run.corrupt(item, "local-header"));
    }
    let name_len = u16::from_le_bytes([head[26], head[27]]);
    let extra_len = u16::from_le_bytes([head[28], head[29]]);
    if name_len != item.name_length {
        return Err(run.corrupt(item, "local-name"));
    }
    let Some(name_at) = item.offset.checked_add(LOCAL_FIXED as u64) else {
        return Err(run.corrupt(item, "local-header"));
    };
    let name = &mut buffer[..usize::from(name_len)];
    let got = read_full_at(run.source, name_at, name).map_err(|_| read_failed())?;
    if got < name.len() {
        return Err(run.corrupt(item, "local-header"));
    }
    if crc32fast::hash(name) != item.name_crc {
        return Err(run.corrupt(item, "local-name"));
    }
    let Some(data_start) = name_at.checked_add(u64::from(name_len)).and_then(|at| at.checked_add(u64::from(extra_len))) else {
        return Err(run.corrupt(item, "local-header"));
    };
    if data_start > item.limit || data_start > run.len {
        return Err(run.corrupt(item, "local-header"));
    }
    match data_start.checked_add(item.compressed_size) {
        Some(end) if end <= item.limit && item.limit <= run.len => {}
        _ => return Err(run.corrupt(item, "overlap")),
    }
    // An empty entry never reaches the piece callback, so its CRC is checked here.
    if item.size == 0 && item.crc != 0 {
        return Err(run.corrupt(item, "crc"));
    }
    let target = prepare_put(run.base, &item.key)
        .map_err(|reason| Halt::Verdict(Verdict::failed("internal", Some(item.entry), reason)))?;
    if item.mode == 1 && target_holds(run.ops, &target, item.size, item.crc, buffer) {
        progress.present.fetch_add(1, Ordering::SeqCst);
        progress.bytes.fetch_add(item.size, Ordering::SeqCst);
        progress.touch();
        return Ok(());
    }
    let mut hasher = crc32fast::Hasher::new();
    let mut why: Option<Why> = None;
    let written = {
        let mut piece = |done: u64, out: &mut [u8]| -> Result<usize, String> {
            if run.stopping() {
                why = Some(Why::Stop);
                return Err("stopped".to_string());
            }
            let want = (item.size - done).min(out.len() as u64) as usize;
            match read_full_at(run.source, data_start + done, &mut out[..want]) {
                Ok(count) if count == want => {}
                _ => {
                    why = Some(Why::SourceRead);
                    return Err("the source read failed".to_string());
                }
            }
            hasher.update(&out[..want]);
            // The last piece is compared before it is handed back, so a body that
            // fails its CRC never gets its final name.
            if done + want as u64 == item.size && hasher.clone().finalize() != item.crc {
                why = Some(Why::Crc);
                return Err("the CRC does not match".to_string());
            }
            progress.bytes.fetch_add(want as u64, Ordering::SeqCst);
            progress.touch();
            Ok(want)
        };
        write_one_streamed(run.ops, &run.dirs, &target, item.size, buffer, &mut piece)
    };
    match written {
        Ok(directory) => {
            lock(&run.touched).insert(directory);
            progress.written.fetch_add(1, Ordering::SeqCst);
            progress.touch();
            Ok(())
        }
        Err(StreamedFailure::Piece(message)) => Err(match why {
            Some(Why::Stop) => Halt::Stop,
            Some(Why::Crc) => run.corrupt(item, "crc"),
            Some(Why::SourceRead) => read_failed(),
            None => Halt::Verdict(Verdict::failed("internal", Some(item.entry), message)),
        }),
        Err(StreamedFailure::Write(message)) => Err(Halt::Verdict(Verdict::failed("write", Some(item.entry), message))),
    }
}

/// One worker: takes whole runs and copies their entries in plan order. A panic
/// in the body ends the job as `failed{panic}`.
fn worker<O: FileOps + Sync>(run: &Run<'_, O>, order: &[u32], runs: &[(u32, u32, u32)], next: &AtomicUsize) {
    let outcome = catch_unwind(AssertUnwindSafe(|| {
        let mut buffer = vec![0u8; PIECE_BYTES];
        loop {
            if run.stop.load(Ordering::SeqCst) {
                return;
            }
            let Some(&(_, start, end)) = runs.get(next.fetch_add(1, Ordering::SeqCst)) else {
                return;
            };
            for &index in &order[start as usize..end as usize] {
                if let Err(halt) = process_entry(run, &mut buffer, index as usize) {
                    run.halt(halt);
                    return;
                }
            }
        }
    }));
    if outcome.is_err() {
        run.halt(Halt::Verdict(Verdict::failed("panic", None, "a copy worker panicked".to_string())));
    }
}

/// Flushes every directory that received a rename and the parent of every
/// directory the copy created. A failure is a note on the job, not a failure.
fn flush_directories<O: FileOps + Sync>(run: &Run<'_, O>) {
    let mut to_flush: BTreeSet<PathBuf> = lock(&run.touched).clone();
    for created in lock(&run.dirs.inner).created.iter() {
        if let Some(parent) = created.parent() {
            to_flush.insert(parent.to_path_buf());
        }
    }
    for directory in to_flush {
        if let Err(error) = run.ops.sync_dir(&directory) {
            eprintln!("native rtb restore: directory flush failed for {}: {}", directory.display(), error);
            run.slot.progress.flush_failed.store(true, Ordering::SeqCst);
        }
    }
}

/// Runs the copy; the verdict is `None` when nothing ended it (the caller then
/// checks the abort mark and the counts). The source handle is dropped on return.
fn run_copy<O: FileOps + Sync>(
    slot: &Slot,
    source: Arc<dyn RestoreSource>,
    base: &Path,
    open_stamp: Stamp,
    items: Vec<RestoreItem>,
    ops: &O,
    workers: usize,
) -> Option<Verdict> {
    let Ok(len) = source.len() else {
        return Some(Verdict::source_read(None));
    };
    let (order, runs) = build_queue(&items);
    #[cfg(test)]
    let runs = {
        let mut runs = runs;
        if slot.knobs.skip_first_run.load(Ordering::SeqCst) && !runs.is_empty() {
            runs.remove(0);
        }
        runs
    };
    let run = Run {
        slot,
        source: source.as_ref(),
        ops,
        base,
        open_stamp,
        len,
        items: &items,
        dirs: DirState::new(),
        touched: Mutex::new(BTreeSet::new()),
        stop: AtomicBool::new(false),
        verdict: Mutex::new(None),
        processed: AtomicU64::new(0),
    };
    let next = AtomicUsize::new(0);
    std::thread::scope(|scope| {
        for _ in 0..workers.min(runs.len()).max(1) {
            scope.spawn(|| worker(&run, &order, &runs, &next));
        }
    });
    let verdict = lock(&run.verdict).take();
    if verdict.is_some() || slot.abort.load(Ordering::SeqCst) {
        return verdict;
    }
    flush_directories(&run);
    match source.stamp() {
        Ok(stamp) if stamp == open_stamp => None,
        Ok(_) => Some(Verdict::changed(None)),
        Err(_) => Some(Verdict::source_read(None)),
    }
}

/// Ends the job in one lock section: the verdict, else `aborted` when the mark
/// is set, else `failed{internal}` unless every ingested entry is accounted for
/// and the bytes match, else `done`. The source and the items go, `copying`
/// clears and the claim is given back in the same section.
fn publish(slot: &Slot, token: u64, verdict: Option<Verdict>, claim: &mut ClaimGuard) {
    let mut guard = lock(&slot.inner);
    let marked = slot.abort.load(Ordering::SeqCst);
    if let Some(job) = guard.as_mut().filter(|job| job.token == token) {
        let progress = &slot.progress;
        let (state, failure) = match verdict {
            Some(verdict) => (verdict.state, Some(verdict.failure)),
            None if marked => (State::Aborted, None),
            None => {
                let counted = progress.written.load(Ordering::SeqCst)
                    + progress.present.load(Ordering::SeqCst)
                    + progress.invalid_count.load(Ordering::SeqCst);
                if counted == job.ingested_items
                    && progress.bytes.load(Ordering::SeqCst) == progress.planned_bytes.load(Ordering::SeqCst)
                {
                    (State::Done, None)
                } else {
                    let detail = "the copy did not account for every planned entry".to_string();
                    (State::Failed, Some(Failure { cause: "internal", entry: None, detail }))
                }
            }
        };
        job.state = state;
        job.failure = failure;
        job.source = None;
        job.items = Vec::new();
    }
    slot.copying.store(false, Ordering::SeqCst);
    claim.release();
}

/// The checks `start` makes twice, before and after the source is stamped: the
/// token, the `planned` state and the page's `expect`. A job whose plan is not
/// what the page says it planned is refused for good.
fn startable(guard: &mut Option<Job>, token: u64, expect: Expect) -> Result<&mut Job, String> {
    let job = match guard.as_mut() {
        Some(job) if job.token == token => job,
        _ => return Err("noJob".to_string()),
    };
    if job.state != State::Planned {
        return Err("badState".to_string());
    }
    if expect.items != job.ingested_items || expect.bytes != job.ingested_bytes {
        job.state = State::Refused;
        job.items = Vec::new();
        job.failure = Some(Failure { cause: "plan", entry: None, detail: "badPlan".to_string() });
        return Err("badPlan".to_string());
    }
    Ok(job)
}

/// Starts the copy of the planned job on its own thread and returns at once.
/// The source is stamped on a handle taken out of the lock, so a stalled
/// descriptor never holds the slot. Then, in one lock section: the claim, the
/// other asset jobs, the stamp compared with the open stamp, and last the
/// `copying` flag. `workers` defaults to 4 and is clamped to 1 to 4.
pub(crate) fn start<O: FileOps + Send + Sync + 'static>(
    slot: &Arc<Slot>,
    claim: &'static AssetClaim,
    job: &str,
    expect: Expect,
    workers: Option<u32>,
    other_busy: impl FnOnce() -> bool,
    ops: Arc<O>,
) -> Result<Value, String> {
    let token = parse_token(job).ok_or_else(|| "noJob".to_string())?;
    let workers = workers.unwrap_or(MAX_WORKERS).clamp(1, MAX_WORKERS) as usize;
    let source = {
        let mut guard = lock(&slot.inner);
        let job = startable(&mut guard, token, expect)?;
        job.source.clone().ok_or_else(|| "badState".to_string())?
    };
    let fresh = source.stamp();
    let (items, base, open_stamp, held) = {
        let mut guard = lock(&slot.inner);
        let job = startable(&mut guard, token, expect)?;
        let mut held = ClaimGuard::take(claim).ok_or_else(|| "busy".to_string())?;
        if other_busy() {
            return Err("busy".to_string());
        }
        let moved = match &fresh {
            Ok(stamp) if *stamp == job.open_stamp => None,
            Ok(_) => Some(("changed", State::Changed, Verdict::changed(None))),
            Err(_) => Some(("sourceRead", State::SourceRead, Verdict::source_read(None))),
        };
        if let Some((code, state, verdict)) = moved {
            job.state = state;
            job.failure = Some(verdict.failure);
            job.source = None;
            job.items = Vec::new();
            held.release();
            return Err(code.to_string());
        }
        job.state = State::Copying;
        let items = std::mem::take(&mut job.items);
        let base = job.base.clone();
        let open_stamp = job.open_stamp;
        slot.progress.touch();
        slot.copying.store(true, Ordering::SeqCst);
        (items, base, open_stamp, held)
    };
    let thread_slot = Arc::clone(slot);
    let spawned = std::thread::Builder::new().name("native-rtb-restore".to_string()).spawn(move || {
        let mut held = held;
        let outcome = catch_unwind(AssertUnwindSafe(|| {
            run_copy(&thread_slot, source, &base, open_stamp, items, ops.as_ref(), workers)
        }));
        let verdict = match outcome {
            Ok(verdict) => verdict,
            Err(_) => Some(Verdict::failed("panic", None, "the copy thread panicked".to_string())),
        };
        publish(&thread_slot, token, verdict, &mut held);
    });
    match spawned {
        Ok(_) => Ok(json!({ "started": true })),
        Err(error) => {
            let mut guard = lock(&slot.inner);
            if let Some(job) = guard.as_mut().filter(|job| job.token == token) {
                job.state = State::Failed;
                job.failure = Some(Failure {
                    cause: "internal",
                    entry: None,
                    detail: format!("the copy thread did not start: {}", error),
                });
                job.source = None;
            }
            slot.copying.store(false, Ordering::SeqCst);
            Err("internal".to_string())
        }
    }
}

// ---------------------------------------------------------------------------
// The process globals
// ---------------------------------------------------------------------------

/// The process slot.
pub(crate) fn slot() -> &'static Arc<Slot> {
    SLOT.get_or_init(|| Arc::new(Slot::new()))
}

/// The process claim.
pub(crate) fn claim() -> &'static AssetClaim {
    &CLAIM
}

/// Whether the process slot holds a job in any state.
pub(crate) fn slot_holds_job() -> bool {
    slot().holds_job()
}

/// The body bytes read and checked (counted before each piece is written) while the process slot is `copying`, else -1.
#[allow(dead_code)] // F2's Android wake-lock counter is the only reader
pub(crate) fn copied_bytes() -> i64 {
    slot().copied_bytes()
}

/// The sum of the queued sizes while the process slot is `copying`, else -1.
#[allow(dead_code)] // F2's Android wake-lock counter is the only reader
pub(crate) fn planned_bytes() -> i64 {
    slot().planned_bytes()
}

/// Whether either import or restore holds a job, which keeps the boot sweep
/// and the exports away from `assets/`.
pub(crate) fn asset_jobs_held() -> bool {
    jobs_held_with(native_import::slot_holds_job, slot_holds_job)
}

fn jobs_held_with(import_held: impl FnOnce() -> bool, restore_held: impl FnOnce() -> bool) -> bool {
    import_held() || restore_held()
}

/// Whether a native import copy or a native export writes right now.
pub(crate) fn other_asset_job_busy() -> bool {
    other_busy_with(native_import::copied_bytes, crate::native_export::active_bytes)
}

fn other_busy_with(import_copied: impl FnOnce() -> i64, export_active: impl FnOnce() -> i64) -> bool {
    import_copied() >= 0 || export_active() >= 0
}

/// `busy` while a restore copy runs; the import open wrappers call it.
pub(crate) fn refuse_while_restoring() -> Result<(), String> {
    CLAIM.refuse_while_restoring()
}

/// Runs the import copy start `f` under the process claim.
pub(crate) fn with_import_claim<T>(f: impl FnOnce() -> Result<T, String>) -> Result<T, String> {
    CLAIM.with_import(f)
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

/// Opens a `content://` URI of another app read-only and puts a restore job in
/// the process slot. The answer is `{ job, size }`. Android only; every other
/// platform answers `refused-target: not on this platform`.
#[tauri::command]
pub async fn native_rtb_restore_open_uri<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    uri: String,
    expected_size: u64,
) -> Result<Value, String> {
    use tauri::Manager;
    if !cfg!(target_os = "android") {
        return Err("refused-target: not on this platform".to_string());
    }
    let own = app.config().identifier.clone();
    let base = app.path().app_data_dir().map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || {
        open_with(slot(), claim(), &uri, &own, base, expected_size, other_asset_job_busy, |target| {
            use tauri_plugin_fs::FsExt;
            let mut options = tauri_plugin_fs::OpenOptions::new();
            options.read(true).write(false);
            app.fs().open(tauri_plugin_fs::FilePath::Url(target), options).map(FileSource)
        })
    })
    .await
    .map_err(|e| format!("the open task failed: {}", e))?
}

/// One page of the plan: `{ accepted, refused }`.
#[tauri::command]
pub async fn native_rtb_restore_plan(job: String, entries: Vec<RestoreItem>) -> Result<Value, String> {
    slot().plan(&job, entries)
}

/// Starts the copy on its own thread and returns `{ started: true }` at once.
#[tauri::command]
pub async fn native_rtb_restore_start(job: String, expect: Expect, workers: Option<u32>) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        start(slot(), claim(), &job, expect, workers, other_asset_job_busy, Arc::new(native_import::ImportOps))
    })
    .await
    .map_err(|e| format!("the start task failed: {}", e))?
}

/// The state of the job, or of the slot when no job is named.
#[tauri::command]
pub async fn native_rtb_restore_status(job: Option<String>, invalid_from: Option<usize>) -> Result<Value, String> {
    slot().status(job.as_deref(), invalid_from.unwrap_or(0))
}

/// Asks a running copy to stop: `{ stopping, state }`.
#[tauri::command]
pub async fn native_rtb_restore_abort(job: String) -> Result<Value, String> {
    slot().abort(&job)
}

/// Closes the job; refused `busy` while it copies.
#[tauri::command]
pub async fn native_rtb_restore_close(job: String) -> Result<(), String> {
    slot().close(&job)
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;
    use crate::durable_write::RealOps;
    use std::fs;
    use std::sync::Condvar;
    use std::time::Duration;

    const OWN: &str = "io.github.yor42.risutanium";
    const FOREIGN_URI: &str = "content://com.android.externalstorage.documents/document/primary%3ADownload%2Fb.rtb";

    // -----------------------------------------------------------------------
    // Fixtures and fakes
    // -----------------------------------------------------------------------

    /// A real directory under the OS temp dir, removed when it drops.
    struct Scratch(PathBuf);

    impl Scratch {
        fn new(name: &str) -> Scratch {
            let dir = std::env::temp_dir().join(format!("risu-native-rtb-restore-{}-{}", name, uuid::Uuid::new_v4().simple()));
            fs::create_dir_all(&dir).unwrap();
            Scratch(dir)
        }

        fn path(&self) -> PathBuf {
            self.0.clone()
        }
    }

    impl Drop for Scratch {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    /// The state of a test source that the test can change under the job.
    struct Shared {
        bytes: Mutex<Vec<u8>>,
        stamp: Mutex<Stamp>,
        /// A read that starts at or after this offset fails.
        fail_read_from: Mutex<Option<u64>>,
        stamp_error: AtomicBool,
        /// 0 is unlimited; otherwise one read yields at most this many bytes.
        chunk: AtomicUsize,
        interrupt_once: AtomicBool,
        reads: AtomicU64,
        /// Called with the offset of every read, before it runs.
        on_read: Mutex<Option<SourceHook>>,
        /// Called with the index of every `stamp` call, before it answers.
        on_stamp: Mutex<Option<SourceHook>>,
        stamp_calls: AtomicU64,
    }

    type SourceHook = Arc<dyn Fn(u64) + Send + Sync>;

    impl Shared {
        fn new(bytes: Vec<u8>) -> Arc<Shared> {
            let stamp = Stamp { len: bytes.len() as u64, modified: Some(SystemTime::UNIX_EPOCH + Duration::from_secs(1)) };
            Arc::new(Shared {
                bytes: Mutex::new(bytes),
                stamp: Mutex::new(stamp),
                fail_read_from: Mutex::new(None),
                stamp_error: AtomicBool::new(false),
                chunk: AtomicUsize::new(0),
                interrupt_once: AtomicBool::new(false),
                reads: AtomicU64::new(0),
                on_read: Mutex::new(None),
                on_stamp: Mutex::new(None),
                stamp_calls: AtomicU64::new(0),
            })
        }
    }

    /// Sets a flag when the handle that owns it drops.
    struct Probe(Arc<AtomicBool>);

    impl Drop for Probe {
        fn drop(&mut self) {
            self.0.store(true, Ordering::SeqCst);
        }
    }

    /// The source the job owns: reads `Shared`, and tells when it is dropped.
    struct Handle {
        shared: Arc<Shared>,
        _probe: Probe,
    }

    impl RestoreSource for Handle {
        fn read_at(&self, offset: u64, buf: &mut [u8]) -> io::Result<usize> {
            self.shared.reads.fetch_add(1, Ordering::SeqCst);
            let hook = lock(&self.shared.on_read).clone();
            if let Some(hook) = hook {
                hook(offset);
            }
            if self.shared.interrupt_once.swap(false, Ordering::SeqCst) {
                return Err(io::Error::new(io::ErrorKind::Interrupted, "interrupted"));
            }
            if let Some(from) = *lock(&self.shared.fail_read_from) {
                if offset + buf.len() as u64 > from {
                    return Err(io::Error::new(io::ErrorKind::Other, "read failed"));
                }
            }
            let bytes = lock(&self.shared.bytes);
            if offset >= bytes.len() as u64 {
                return Ok(0);
            }
            let from = offset as usize;
            let mut n = buf.len().min(bytes.len() - from);
            let chunk = self.shared.chunk.load(Ordering::SeqCst);
            if chunk > 0 {
                n = n.min(chunk);
            }
            buf[..n].copy_from_slice(&bytes[from..from + n]);
            Ok(n)
        }

        fn len(&self) -> io::Result<u64> {
            Ok(lock(&self.shared.bytes).len() as u64)
        }

        fn stamp(&self) -> io::Result<Stamp> {
            let call = self.shared.stamp_calls.fetch_add(1, Ordering::SeqCst);
            let hook = lock(&self.shared.on_stamp).clone();
            if let Some(hook) = hook {
                hook(call);
            }
            if self.shared.stamp_error.load(Ordering::SeqCst) {
                return Err(io::Error::new(io::ErrorKind::Other, "stamp failed"));
            }
            Ok(*lock(&self.shared.stamp))
        }
    }

    struct Made {
        shared: Arc<Shared>,
        dropped: Arc<AtomicBool>,
    }

    impl Made {
        fn new(bytes: Vec<u8>) -> Made {
            Made { shared: Shared::new(bytes), dropped: Arc::new(AtomicBool::new(false)) }
        }

        fn handle(&self) -> Handle {
            Handle { shared: self.shared.clone(), _probe: Probe(self.dropped.clone()) }
        }

        fn size(&self) -> u64 {
            lock(&self.shared.bytes).len() as u64
        }
    }

    fn open(slot: &Slot, claim: &AssetClaim, made: &Made, base: &Path) -> Result<Value, String> {
        open_with(slot, claim, FOREIGN_URI, OWN, base.to_path_buf(), made.size(), || false, |_| Ok(made.handle()))
    }

    fn open_job(slot: &Slot, claim: &AssetClaim, made: &Made, base: &Path) -> String {
        open(slot, claim, made, base).unwrap()["job"].as_str().unwrap().to_string()
    }

    fn item(entry: u32, key: &str, size: u64) -> RestoreItem {
        RestoreItem {
            entry,
            offset: 0,
            limit: 0,
            name_length: 0,
            name_crc: 0,
            method: 0,
            compressed_size: size,
            size,
            crc: 0,
            key: key.to_string(),
            mode: 0,
            group: entry,
        }
    }

    fn state_of(slot: &Slot) -> String {
        slot.status(None, 0).unwrap()["state"].as_str().unwrap().to_string()
    }

    fn leaked_claim() -> &'static AssetClaim {
        Box::leak(Box::new(AssetClaim::new()))
    }

    fn expect_of(slot: &Slot) -> Expect {
        read_job(slot, |job| Expect { items: job.ingested_items, bytes: job.ingested_bytes })
    }

    /// Holds callers until the test lets them pass: the n-th caller passes once
    /// n permits were given. A caller never waits longer than its limit.
    struct Park {
        state: Mutex<(u32, u32)>,
        cv: Condvar,
    }

    impl Park {
        fn new() -> Arc<Park> {
            Arc::new(Park { state: Mutex::new((0, 0)), cv: Condvar::new() })
        }

        fn hold(&self) {
            self.hold_for(Duration::from_secs(20));
        }

        fn hold_for(&self, limit: Duration) {
            let deadline = Instant::now() + limit;
            let mut state = lock(&self.state);
            state.0 += 1;
            let ticket = state.0;
            self.cv.notify_all();
            while state.1 < ticket {
                let left = deadline.saturating_duration_since(Instant::now());
                if left.is_zero() {
                    break;
                }
                state = self.cv.wait_timeout(state, left).unwrap().0;
            }
        }

        fn wait_reached(&self, callers: u32) {
            let deadline = Instant::now() + Duration::from_secs(20);
            let mut state = lock(&self.state);
            while state.0 < callers {
                let left = deadline.saturating_duration_since(Instant::now());
                assert!(!left.is_zero(), "nobody reached the park");
                state = self.cv.wait_timeout(state, left).unwrap().0;
            }
        }

        fn allow(&self, permits: u32) {
            lock(&self.state).1 += permits;
            self.cv.notify_all();
        }

        fn allow_all(&self) {
            self.allow(u32::MAX / 2);
        }
    }

    /// What a `Faulty` file system was asked to do.
    #[derive(Clone, Debug, PartialEq, Eq)]
    enum Event {
        Create(PathBuf),
        Append(PathBuf, u64),
        Rename(PathBuf, PathBuf),
        SyncDir(PathBuf),
        Remove(PathBuf),
    }

    type OpHook = Arc<dyn Fn(&Event) -> io::Result<()> + Send + Sync>;

    /// The real file system that records each step and lets a hook fail, park or
    /// panic it before it runs.
    struct Faulty {
        events: Mutex<Vec<Event>>,
        hook: Mutex<Option<OpHook>>,
    }

    impl Faulty {
        fn new() -> Arc<Faulty> {
            Arc::new(Faulty { events: Mutex::new(Vec::new()), hook: Mutex::new(None) })
        }

        fn set_hook(&self, hook: impl Fn(&Event) -> io::Result<()> + Send + Sync + 'static) {
            *lock(&self.hook) = Some(Arc::new(hook));
        }

        fn note(&self, event: Event) -> io::Result<()> {
            lock(&self.events).push(event.clone());
            let hook = lock(&self.hook).clone();
            match hook {
                Some(hook) => hook(&event),
                None => Ok(()),
            }
        }

        fn count(&self, wanted: impl Fn(&Event) -> bool) -> usize {
            lock(&self.events).iter().filter(|event| wanted(event)).count()
        }

        fn creates(&self) -> usize {
            self.count(|event| matches!(event, Event::Create(_)))
        }

        fn appends(&self) -> usize {
            self.count(|event| matches!(event, Event::Append(..)))
        }

        fn renames(&self) -> Vec<(PathBuf, PathBuf)> {
            lock(&self.events)
                .iter()
                .filter_map(|event| match event {
                    Event::Rename(from, to) => Some((from.clone(), to.clone())),
                    _ => None,
                })
                .collect()
        }

        fn total(&self) -> usize {
            lock(&self.events).len()
        }
    }

    impl FileOps for Faulty {
        fn create_synced(&self, temp: &Path, bytes: &[u8]) -> io::Result<()> {
            self.note(Event::Create(temp.to_path_buf()))?;
            RealOps.create_synced(temp, bytes)
        }
        fn create_empty(&self, temp: &Path) -> io::Result<()> {
            self.note(Event::Create(temp.to_path_buf()))?;
            RealOps.create_empty(temp)
        }
        fn append(&self, temp: &Path, offset: u64, bytes: &[u8]) -> io::Result<()> {
            self.note(Event::Append(temp.to_path_buf(), offset))?;
            RealOps.append(temp, offset, bytes)
        }
        fn sync_file(&self, path: &Path) -> io::Result<()> {
            RealOps.sync_file(path)
        }
        fn rename(&self, from: &Path, to: &Path) -> io::Result<()> {
            self.note(Event::Rename(from.to_path_buf(), to.to_path_buf()))?;
            RealOps.rename(from, to)
        }
        fn sync_dir(&self, dir: &Path) -> io::Result<()> {
            self.note(Event::SyncDir(dir.to_path_buf()))?;
            RealOps.sync_dir(dir)
        }
        fn remove(&self, path: &Path) -> io::Result<()> {
            self.note(Event::Remove(path.to_path_buf()))?;
            RealOps.remove(path)
        }
        fn sleep_ms(&self, ms: u64) {
            RealOps.sleep_ms(ms)
        }
        fn temp_name(&self) -> String {
            RealOps.temp_name()
        }
    }

    #[derive(Clone, Copy, PartialEq, Eq)]
    enum Form {
        Local,
        Descriptor,
    }

    /// A container built with `rtb_native`'s own header builders, and the plan
    /// items a page would send for it. Each entry's `limit` is the end of its
    /// record, which is where the next record starts.
    #[derive(Clone)]
    struct Container {
        bytes: Vec<u8>,
        items: Vec<RestoreItem>,
    }

    impl Container {
        fn new() -> Container {
            Container { bytes: Vec::new(), items: Vec::new() }
        }

        /// A local-form entry in its own fold group.
        fn add(&mut self, key: &str, body: &[u8]) -> usize {
            let group = self.items.len() as u32;
            self.add_form(key, body, Form::Local, group)
        }

        fn add_form(&mut self, key: &str, body: &[u8], form: Form, group: u32) -> usize {
            use crate::rtb_native::{descriptor_form_header, descriptor_record, local_form_header, Dos};
            let index = self.items.len();
            let offset = self.bytes.len() as u64;
            let name = format!("a/{}", key.trim_start_matches("assets/"));
            let crc = crc32fast::hash(body);
            let dos = Dos::new(0, 0x21);
            match form {
                Form::Local => self.bytes.extend(local_form_header(name.as_bytes(), offset, dos, crc, body.len() as u32)),
                Form::Descriptor => self.bytes.extend(descriptor_form_header(name.as_bytes(), offset, dos)),
            }
            self.bytes.extend_from_slice(body);
            if form == Form::Descriptor {
                self.bytes.extend(descriptor_record(crc, body.len() as u64));
            }
            self.items.push(RestoreItem {
                entry: index as u32,
                offset,
                limit: self.bytes.len() as u64,
                name_length: name.len() as u16,
                name_crc: crc32fast::hash(name.as_bytes()),
                method: 0,
                compressed_size: body.len() as u64,
                size: body.len() as u64,
                crc,
                key: key.to_string(),
                mode: 0,
                group,
            });
            index
        }

        /// Where the body of entry `index` starts.
        fn data_start(&self, index: usize) -> u64 {
            let item = &self.items[index];
            let at = item.offset as usize;
            let extra = u16::from_le_bytes([self.bytes[at + 28], self.bytes[at + 29]]);
            item.offset + LOCAL_FIXED as u64 + u64::from(item.name_length) + u64::from(extra)
        }
    }

    fn body_of(seed: u8, len: usize) -> Vec<u8> {
        (0..len).map(|n| (n as u8).wrapping_mul(31).wrapping_add(seed)).collect()
    }

    /// A job over a container, on its own slot and claim, with a recording file
    /// system.
    struct Rig {
        scratch: Scratch,
        slot: Arc<Slot>,
        claim: &'static AssetClaim,
        made: Made,
        ops: Arc<Faulty>,
        token: String,
        items: Vec<RestoreItem>,
    }

    impl Rig {
        fn new(container: Container) -> Rig {
            let scratch = Scratch::new("rig");
            let slot = Arc::new(Slot::new());
            let claim = leaked_claim();
            let made = Made::new(container.bytes);
            let token = open_job(&slot, claim, &made, &scratch.path());
            Rig { scratch, slot, claim, made, ops: Faulty::new(), token, items: container.items }
        }

        /// A new job on the same slot, claim and directory.
        fn reopen(&mut self, container: Container) {
            self.made = Made::new(container.bytes);
            self.token = open_job(&self.slot, self.claim, &self.made, &self.scratch.path());
            self.items = container.items;
            self.ops = Faulty::new();
        }

        fn base(&self) -> PathBuf {
            self.scratch.path()
        }

        fn plan(&self) {
            for page in self.items.chunks(MAX_PAGE_ITEMS) {
                self.slot.plan(&self.token, page.to_vec()).unwrap();
            }
        }

        fn expect(&self) -> Expect {
            Expect { items: self.items.len() as u64, bytes: self.items.iter().map(|item| item.size).sum() }
        }

        fn start(&self, workers: Option<u32>) -> Result<Value, String> {
            start(&self.slot, self.claim, &self.token, self.expect(), workers, || false, self.ops.clone())
        }

        fn finish(&self) -> Value {
            wait_terminal(&self.slot, &self.token)
        }

        fn run(&self, workers: Option<u32>) -> Value {
            self.plan();
            self.start(workers).unwrap();
            self.finish()
        }

        fn status(&self) -> Value {
            self.slot.status(Some(&self.token), 0).unwrap()
        }

        fn file(&self, key: &str) -> Option<Vec<u8>> {
            fs::read(self.base().join(key)).ok()
        }

        fn put(&self, key: &str, bytes: &[u8]) {
            let path = self.base().join(key);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(path, bytes).unwrap();
        }

        /// Every `risu-write-*.tmp` left under the directory.
        fn temps(&self) -> Vec<String> {
            fn walk(dir: &Path, out: &mut Vec<String>) {
                let Ok(read) = fs::read_dir(dir) else { return };
                for entry in read.flatten() {
                    let path = entry.path();
                    if path.is_dir() {
                        walk(&path, out);
                    } else if let Some(name) = path.file_name().and_then(|n| n.to_str()) {
                        if crate::durable_write::is_temp_name(name) {
                            out.push(name.to_string());
                        }
                    }
                }
            }
            let mut out = Vec::new();
            walk(&self.base().join("assets"), &mut out);
            out
        }
    }

    /// Polls until the job leaves `copying`; the job's final status.
    fn wait_terminal(slot: &Slot, token: &str) -> Value {
        let deadline = Instant::now() + Duration::from_secs(30);
        loop {
            let status = slot.status(Some(token), 0).unwrap();
            if status["state"] != "copying" {
                return status;
            }
            assert!(Instant::now() < deadline, "the copy did not end: {}", status);
            std::thread::sleep(Duration::from_millis(5));
        }
    }

    /// Starts a copy of the planned job that parks at its first source read.
    fn begin_parked(slot: &Arc<Slot>, claim: &'static AssetClaim, made: &Made, token: &str) -> Arc<Park> {
        let park = Park::new();
        let held = park.clone();
        *lock(&made.shared.on_read) = Some(Arc::new(move |_| held.hold()));
        start(slot, claim, token, expect_of(slot), Some(1), || false, Faulty::new()).unwrap();
        park.wait_reached(1);
        park
    }

    /// Lets a parked copy go and waits for its end.
    fn end_parked(slot: &Slot, park: &Park, token: &str) -> Value {
        park.allow_all();
        wait_terminal(slot, token)
    }

    fn read_job<T>(slot: &Slot, f: impl FnOnce(&Job) -> T) -> T {
        f(lock(&slot.inner).as_ref().unwrap())
    }

    // -----------------------------------------------------------------------
    // Source seam
    // -----------------------------------------------------------------------

    #[test]
    fn read_full_at_retries_an_interrupt_and_reports_a_short_read() {
        let made = Made::new((0u8..10).collect());
        made.shared.chunk.store(3, Ordering::SeqCst);
        made.shared.interrupt_once.store(true, Ordering::SeqCst);
        let handle = made.handle();
        let mut buf = [0u8; 6];
        assert_eq!(read_full_at(&handle, 2, &mut buf).unwrap(), 6);
        assert_eq!(buf, [2, 3, 4, 5, 6, 7]);
        let mut tail = [0u8; 6];
        assert_eq!(read_full_at(&handle, 7, &mut tail).unwrap(), 3);
        *lock(&made.shared.fail_read_from) = Some(4);
        assert!(read_full_at(&handle, 3, &mut buf).is_err());
    }

    #[test]
    fn file_source_reads_by_position_and_stamps_the_file() {
        let scratch = Scratch::new("file-source");
        let path = scratch.path().join("b.rtb");
        fs::write(&path, b"0123456789").unwrap();
        let source = FileSource(fs::File::open(&path).unwrap());
        let mut buf = [0u8; 4];
        assert_eq!(RestoreSource::read_at(&source, 3, &mut buf).unwrap(), 4);
        assert_eq!(&buf, b"3456");
        assert_eq!(RestoreSource::len(&source).unwrap(), 10);
        let stamp = source.stamp().unwrap();
        assert_eq!(stamp.len, 10);
        assert!(stamp.modified.is_some());
        fs::write(&path, b"01234567890").unwrap();
        assert_ne!(source.stamp().unwrap(), stamp);
    }

    // -----------------------------------------------------------------------
    // Open
    // -----------------------------------------------------------------------

    #[test]
    fn nr_open1_target_refusals_run_before_the_opener() {
        let scratch = Scratch::new("open1");
        let slot = Slot::new();
        let claim = AssetClaim::new();
        let own_uri = format!("content://{}.fileprovider/root/b.rtb", OWN);
        let uris = [
            "",
            "/storage/emulated/0/b.rtb",
            "https://example.invalid/b.rtb",
            "content:///no-host",
            own_uri.as_str(),
            "content://com.android.externalstorage.documents/tree/primary%3ADownload",
        ];
        let calls = AtomicUsize::new(0);
        for uri in uris {
            let outcome = open_with(&slot, &claim, uri, OWN, scratch.path(), 0, || false, |_| {
                calls.fetch_add(1, Ordering::SeqCst);
                Ok(Made::new(Vec::new()).handle())
            });
            let error = outcome.unwrap_err();
            assert!(error.starts_with("refused-target:"), "{}: {}", uri, error);
        }
        assert_eq!(calls.load(Ordering::SeqCst), 0);
        assert!(!slot.holds_job());
    }

    #[test]
    fn nr_open2_a_changed_size_or_a_failing_source_leaves_no_job() {
        let scratch = Scratch::new("open2");
        let slot = Slot::new();
        let claim = AssetClaim::new();
        let made = Made::new(vec![1; 7]);
        let wrong = open_with(&slot, &claim, FOREIGN_URI, OWN, scratch.path(), 8, || false, |_| Ok(made.handle()));
        assert_eq!(wrong.unwrap_err(), "changed");
        assert!(!slot.holds_job());
        assert!(made.dropped.load(Ordering::SeqCst), "a refused source is dropped");

        let failing = open_with(&slot, &claim, FOREIGN_URI, OWN, scratch.path(), 7, || false, |_| -> io::Result<Handle> {
            Err(io::Error::new(io::ErrorKind::NotFound, "gone"))
        });
        assert_eq!(failing.unwrap_err(), "open-failed");
        made.shared.stamp_error.store(true, Ordering::SeqCst);
        assert_eq!(open(&slot, &claim, &made, &scratch.path()).unwrap_err(), "open-failed");
        assert!(!slot.holds_job());

        made.shared.stamp_error.store(false, Ordering::SeqCst);
        let opened = open(&slot, &claim, &made, &scratch.path()).unwrap();
        assert_eq!(opened["size"], 7);
        assert_eq!(state_of(&slot), "opened");
        assert!(claim.is_free(), "an open never takes the claim");
    }

    // -----------------------------------------------------------------------
    // Busy
    // -----------------------------------------------------------------------

    #[test]
    fn nr_busy1_open_is_refused_before_the_opener_while_copying() {
        let scratch = Scratch::new("busy1");
        let slot = Arc::new(Slot::new());
        let claim = leaked_claim();
        let made = Made::new(vec![0; 4]);
        let token = open_job(&slot, claim, &made, &scratch.path());
        slot.plan(&token, vec![item(0, "assets/a", 1)]).unwrap();
        let park = begin_parked(&slot, claim, &made, &token);
        let calls = AtomicUsize::new(0);
        let outcome = open_with(&slot, claim, FOREIGN_URI, OWN, scratch.path(), 4, || false, |_| {
            calls.fetch_add(1, Ordering::SeqCst);
            Ok(made.handle())
        });
        assert_eq!(outcome.unwrap_err(), "busy");
        assert_eq!(calls.load(Ordering::SeqCst), 0);
        // A free claim must not hide the slot's own `copying` flag.
        let outcome = open_with(&slot, leaked_claim(), FOREIGN_URI, OWN, scratch.path(), 4, || false, |_| {
            calls.fetch_add(1, Ordering::SeqCst);
            Ok(made.handle())
        });
        assert_eq!(outcome.unwrap_err(), "busy");
        assert_eq!(calls.load(Ordering::SeqCst), 0);
        assert_eq!(slot.status(Some(&token), 0).unwrap()["state"], "copying");
        end_parked(&slot, &park, &token);
    }

    #[test]
    fn nr_busy2_close_waits_for_a_copy_and_an_open_replaces_a_planned_job() {
        let scratch = Scratch::new("busy2");
        let slot = Arc::new(Slot::new());
        let claim = leaked_claim();
        let made = Made::new(vec![0; 4]);
        let first = open_job(&slot, claim, &made, &scratch.path());
        slot.plan(&first, vec![item(0, "assets/a", 1)]).unwrap();
        let park = begin_parked(&slot, claim, &made, &first);
        assert_eq!(slot.close(&first).unwrap_err(), "busy");
        assert_eq!(slot.status(Some("0000000000000001"), 0).unwrap_err(), "noJob");
        end_parked(&slot, &park, &first);

        let second = open_job(&slot, claim, &made, &scratch.path());
        assert_ne!(first, second);
        assert_eq!(slot.status(Some(&first), 0).unwrap_err(), "noJob");
        slot.plan(&second, vec![item(0, "assets/a", 1)]).unwrap();
        let third = open_job(&slot, &claim, &made, &scratch.path());
        assert_eq!(slot.close(&second).unwrap_err(), "noJob");
        slot.close(&third).unwrap();
        assert!(!slot.holds_job());
        assert_eq!(slot.close(&third).unwrap_err(), "noJob");
    }

    #[test]
    fn nr_busy3_open_answers_busy_for_another_asset_job_or_a_held_claim() {
        let scratch = Scratch::new("busy3");
        let slot = Slot::new();
        let claim = AssetClaim::new();
        let made = Made::new(vec![0; 4]);
        let calls = AtomicUsize::new(0);
        let outcome = open_with(&slot, &claim, FOREIGN_URI, OWN, scratch.path(), 4, || true, |_| {
            calls.fetch_add(1, Ordering::SeqCst);
            Ok(made.handle())
        });
        assert_eq!(outcome.unwrap_err(), "busy");
        assert_eq!(calls.load(Ordering::SeqCst), 0);
        assert!(claim.is_free());
        assert!(!slot.holds_job());

        let held = claim.with_import(|| {
            open_with(&slot, &claim, FOREIGN_URI, OWN, scratch.path(), 4, || false, |_| {
                calls.fetch_add(1, Ordering::SeqCst);
                Ok(made.handle())
            })
        });
        assert_eq!(held.unwrap_err(), "busy");
        assert_eq!(calls.load(Ordering::SeqCst), 0);
        assert!(claim.is_free());
    }

    #[test]
    fn nr_busy4_the_claim_excludes_an_import_start_while_a_restore_copies() {
        let claim = AssetClaim::new();
        // (i) A restore copy holds the claim.
        assert!(claim.take_restore());
        let ran = AtomicBool::new(false);
        let blocked = claim.with_import(|| {
            ran.store(true, Ordering::SeqCst);
            Ok(1)
        });
        assert_eq!(blocked.unwrap_err(), "busy");
        assert!(!ran.load(Ordering::SeqCst));
        assert_eq!(claim.refuse_while_restoring().unwrap_err(), "busy");
        assert!(!claim.take_restore(), "the claim is taken once");
        // (iii) Released, the import start runs.
        claim.release_restore();
        assert!(claim.refuse_while_restoring().is_ok());
        assert_eq!(claim.with_import(|| Ok(7)).unwrap(), 7);
        assert!(claim.is_free());
        // While an import start runs, a restore cannot take the claim and the
        // import open wrappers are not refused.
        claim
            .with_import(|| {
                assert!(!claim.take_restore());
                assert!(claim.refuse_while_restoring().is_ok());
                assert!(claim.with_import(|| Ok(())).is_err(), "no nested import start");
                Ok(())
            })
            .unwrap();
        // (iv) Released after an error and after a panic of the start.
        assert_eq!(claim.with_import(|| -> Result<(), String> { Err("x".to_string()) }).unwrap_err(), "x");
        assert!(claim.is_free());
        let panicked = catch_unwind(AssertUnwindSafe(|| claim.with_import(|| -> Result<(), String> { panic!("boom") })));
        assert!(panicked.is_err());
        assert!(claim.is_free());
        assert!(claim.take_restore());
    }

    #[test]
    fn nr_busy4_release_restore_leaves_an_import_claim_alone() {
        let claim = AssetClaim::new();
        claim
            .with_import(|| {
                claim.release_restore();
                assert!(!claim.is_free());
                Ok(())
            })
            .unwrap();
        assert!(claim.is_free());
    }

    // -----------------------------------------------------------------------
    // Ingest
    // -----------------------------------------------------------------------

    fn planned_job(slot: &Slot, claim: &AssetClaim, base: &Path) -> String {
        open_job(slot, claim, &Made::new(vec![0; 4]), base)
    }

    #[test]
    fn nr_ingest1_unsupported_and_bad_items_refuse_the_page_and_the_job() {
        let scratch = Scratch::new("ingest1");
        let claim = AssetClaim::new();
        let cases: Vec<(&str, Box<dyn Fn(&mut RestoreItem)>)> = vec![
            ("unsupported", Box::new(|i| i.method = 8)),
            ("badItem", Box::new(|i| i.compressed_size = i.size + 1)),
            ("badItem", Box::new(|i| i.mode = 2)),
        ];
        for (code, change) in cases {
            let slot = Slot::new();
            let token = planned_job(&slot, &claim, &scratch.path());
            slot.plan(&token, vec![item(0, "assets/ok", 3)]).unwrap();
            let mut bad = item(1, "assets/bad", 3);
            change(&mut bad);
            assert_eq!(slot.plan(&token, vec![item(2, "assets/fine", 1), bad]).unwrap_err(), code);
            let status = slot.status(Some(&token), 0).unwrap();
            assert_eq!(status["state"], "refused");
            assert_eq!(status["failure"]["cause"], "plan");
            assert_eq!(status["failure"]["detail"], code);
            assert_eq!(status["failure"]["entry"], 1);
            // A refused job takes no more pages and keeps no item.
            assert_eq!(slot.plan(&token, vec![item(5, "assets/x", 1)]).unwrap_err(), "badState");
            assert_eq!(read_job(&slot, |job| job.items.len()), 0);
        }
    }

    #[test]
    fn nr_ingest2_order_key_length_and_bounds_refuse_the_page() {
        let scratch = Scratch::new("ingest2");
        let claim = AssetClaim::new();
        let long = format!("assets/{}", "k".repeat(MAX_KEY_BYTES));
        assert!(long.len() > MAX_KEY_BYTES);
        let edge = format!("assets/{}", "e".repeat(MAX_KEY_BYTES - 7));
        assert_eq!(edge.len(), MAX_KEY_BYTES);

        let slot = Slot::new();
        let token = planned_job(&slot, &claim, &scratch.path());
        slot.plan(&token, vec![item(3, "assets/a", 1)]).unwrap();
        assert_eq!(slot.plan(&token, vec![item(3, "assets/b", 1)]).unwrap_err(), "badOrder");
        assert_eq!(state_of(&slot), "refused");

        for pair in [vec![item(4, "assets/a", 1), item(4, "assets/b", 1)], vec![item(4, "assets/a", 1), item(2, "assets/b", 1)]] {
            let slot = Slot::new();
            let token = planned_job(&slot, &claim, &scratch.path());
            assert_eq!(slot.plan(&token, pair).unwrap_err(), "badOrder");
        }

        let slot = Slot::new();
        let token = planned_job(&slot, &claim, &scratch.path());
        assert_eq!(slot.plan(&token, vec![item(0, &long, 1)]).unwrap_err(), "badKey");
        let slot = Slot::new();
        let token = planned_job(&slot, &claim, &scratch.path());
        assert!(slot.plan(&token, vec![item(0, &edge, 1)]).is_ok(), "a key of exactly the bound passes the length check");

        let slot = Slot::new();
        let token = planned_job(&slot, &claim, &scratch.path());
        let page: Vec<RestoreItem> = (0..=MAX_PAGE_ITEMS as u32).map(|n| item(n, &format!("assets/p{}", n), 1)).collect();
        assert_eq!(slot.plan(&token, page).unwrap_err(), "overBound");
        let slot = Slot::new();
        let token = planned_job(&slot, &claim, &scratch.path());
        let page: Vec<RestoreItem> = (0..MAX_PAGE_ITEMS as u32).map(|n| item(n, &format!("assets/p{}", n), 1)).collect();
        assert_eq!(slot.plan(&token, page).unwrap()["accepted"], MAX_PAGE_ITEMS);
    }

    #[test]
    fn nr_ingest2_the_memory_charge_counts_key_bytes() {
        let scratch = Scratch::new("ingest2-bound");
        let claim = AssetClaim::new();
        let per_item = 2 * std::mem::size_of::<RestoreItem>() as u64 + QUEUE_SHARE_BYTES;
        let short = |n: u32| format!("assets/{:03}", n);
        let long = |n: u32| format!("assets/{:03}{}", n, "x".repeat(200));
        let count = 10u32;
        let bound = count as u64 * (per_item + short(0).len() as u64);

        let slot = Slot::with_bound(bound);
        let token = planned_job(&slot, &claim, &scratch.path());
        let fits: Vec<RestoreItem> = (0..count).map(|n| item(n, &short(n), 1)).collect();
        assert_eq!(slot.plan(&token, fits).unwrap()["accepted"], count);
        assert_eq!(slot.plan(&token, vec![item(count, &short(count), 1)]).unwrap_err(), "overBound");

        let slot = Slot::with_bound(bound);
        let token = planned_job(&slot, &claim, &scratch.path());
        let too_long: Vec<RestoreItem> = (0..count).map(|n| item(n, &long(n), 1)).collect();
        assert_eq!(slot.plan(&token, too_long).unwrap_err(), "overBound");
        assert_eq!(state_of(&slot), "refused");
    }

    #[test]
    fn nr_ingest3_a_refused_page_leaves_no_startable_job() {
        let scratch = Scratch::new("ingest3");
        let slot = Slot::new();
        let claim = AssetClaim::new();
        let token = planned_job(&slot, &claim, &scratch.path());
        assert_eq!(slot.plan(&token, vec![item(0, "assets/a", 2)]).unwrap()["accepted"], 1);
        let mut bad = item(1, "assets/b", 2);
        bad.method = 8;
        assert_eq!(slot.plan(&token, vec![bad]).unwrap_err(), "unsupported");
        assert_eq!(read_job(&slot, |job| job.state), State::Refused);
        assert_ne!(read_job(&slot, |job| job.state), State::Planned);
        // Only close or a new open follow.
        slot.close(&token).unwrap();
        assert!(!slot.holds_job());
    }

    #[test]
    fn nr_ingest_bad_state_and_no_job_change_nothing() {
        let scratch = Scratch::new("ingest-state");
        let slot = Arc::new(Slot::new());
        let claim = leaked_claim();
        let made = Made::new(vec![0; 4]);
        let token = open_job(&slot, claim, &made, &scratch.path());
        assert_eq!(slot.plan("0000000000000001", vec![]).unwrap_err(), "noJob");
        assert_eq!(slot.plan("short", vec![]).unwrap_err(), "noJob");
        slot.plan(&token, vec![item(0, "assets/a", 1)]).unwrap();
        let park = begin_parked(&slot, claim, &made, &token);
        assert_eq!(slot.plan(&token, vec![item(1, "assets/b", 1)]).unwrap_err(), "badState");
        assert_eq!(state_of(&slot), "copying");
        assert_eq!(read_job(&slot, |job| job.items.len()), 0, "start took the items");
        end_parked(&slot, &park, &token);
    }

    #[test]
    fn nr_key1_refused_keys_become_invalid_records_and_valid_items_queue() {
        let scratch = Scratch::new("key1");
        let slot = Slot::new();
        let claim = AssetClaim::new();
        let token = planned_job(&slot, &claim, &scratch.path());
        let page = vec![
            item(0, "assets/ok/a", 10),
            item(1, "assets/../escape", 20),
            item(2, "notassets/x", 30),
            item(3, "assets/ . /x", 40),
            item(4, "assets/ok/b", 50),
            item(6, "assets/a/../../b", 60),
        ];
        let reply = slot.plan(&token, page).unwrap();
        assert_eq!(reply["accepted"], 2);
        assert_eq!(reply["refused"], 4);
        let status = slot.status(Some(&token), 0).unwrap();
        assert_eq!(status["planned"], 6);
        assert_eq!(status["plannedBytes"], 60);
        assert_eq!(status["counts"]["invalid"], 4);
        let entries: Vec<u64> = status["invalid"].as_array().unwrap().iter().map(|r| r["entry"].as_u64().unwrap()).collect();
        assert_eq!(entries, vec![1, 2, 3, 6]);
        assert!(status["invalid"][0]["reason"].as_str().unwrap().len() > 0);
        assert_eq!(status["invalidNext"], Value::Null);
        assert_eq!(read_job(&slot, |job| job.items.iter().map(|i| i.entry).collect::<Vec<_>>()), vec![0, 4]);
        // The page's expect counts the invalid records' sizes too.
        assert_eq!(read_job(&slot, |job| (job.ingested_items, job.ingested_bytes)), (6, 210));
        // Ingest does not hand the invalid keys to the file system.
        assert_eq!(fs::read_dir(scratch.path()).unwrap().count(), 0);
    }

    #[test]
    fn nr_key1_invalid_records_page_and_survive_the_end_of_a_copy() {
        let scratch = Scratch::new("key1-page");
        let slot = Arc::new(Slot::new());
        let claim = leaked_claim();
        let token = planned_job(&slot, claim, &scratch.path());
        let page: Vec<RestoreItem> = (0..1500u32).map(|n| item(n, &format!("loose/{}", n), 1)).collect();
        let reply = slot.plan(&token, page).unwrap();
        assert_eq!(reply["accepted"], 0);
        assert_eq!(reply["refused"], 1500);
        let first = slot.status(Some(&token), 0).unwrap();
        assert_eq!(first["invalid"].as_array().unwrap().len(), INVALID_PAGE);
        assert_eq!(first["invalidNext"], INVALID_PAGE);
        let second = slot.status(Some(&token), INVALID_PAGE).unwrap();
        assert_eq!(second["invalid"].as_array().unwrap().len(), 1500 - INVALID_PAGE);
        assert_eq!(second["invalidNext"], Value::Null);
        // Nothing is queued: the copy ends `done` at once, and the invalid
        // records ingest wrote survive the start of the copy.
        start(&slot, claim, &token, expect_of(&slot), None, || false, Faulty::new()).unwrap();
        let done = wait_terminal(&slot, &token);
        assert_eq!(done["state"], "done");
        assert_eq!(done["counts"]["invalid"], 1500);
        assert_eq!(done["invalid"].as_array().unwrap().len(), INVALID_PAGE);
        // One reason string for all the same refusals.
        assert_eq!(lock(&slot.progress.invalid).reasons.len(), 1);
    }

    // -----------------------------------------------------------------------
    // Status, abort, counters
    // -----------------------------------------------------------------------

    #[test]
    fn nr_status1_shape_per_state() {
        let scratch = Scratch::new("status1");
        let slot = Arc::new(Slot::new());
        let claim = leaked_claim();
        assert_eq!(slot.status(None, 0).unwrap(), json!({ "state": "none" }));
        assert_eq!(slot.status(Some("0000000000000001"), 0).unwrap_err(), "noJob");

        let made = Made::new(vec![0; 4]);
        let token = open_job(&slot, claim, &made, &scratch.path());
        let expected: BTreeSet<&str> = [
            "job", "state", "size", "planned", "plannedBytes", "counts", "bytes", "idleMs", "current", "invalid",
            "invalidNext", "flushFailed", "failure",
        ]
        .into_iter()
        .collect();
        let shape = |status: &Value| -> BTreeSet<String> { status.as_object().unwrap().keys().cloned().collect() };
        let opened = slot.status(Some(&token), 0).unwrap();
        assert_eq!(shape(&opened), expected.iter().map(|k| k.to_string()).collect());
        assert_eq!(opened["state"], "opened");
        assert_eq!(opened["size"], 4);
        assert_eq!(opened["planned"], 0);
        assert_eq!(opened["idleMs"], Value::Null);
        assert_eq!(opened["current"], Value::Null);
        assert_eq!(opened["failure"], Value::Null);
        assert_eq!(opened["flushFailed"], false);
        assert_eq!(opened["counts"], json!({ "written": 0, "present": 0, "invalid": 0 }));

        slot.plan(&token, vec![item(0, "assets/a", 5)]).unwrap();
        let planned = slot.status(Some(&token), 0).unwrap();
        assert_eq!(planned["state"], "planned");
        assert_eq!(planned["planned"], 1);
        assert_eq!(planned["plannedBytes"], 5);

        // The held job answers without its token, with the token in it.
        let held = slot.status(None, 0).unwrap();
        assert_eq!(held["job"], json!(token));

        let park = begin_parked(&slot, claim, &made, &token);
        let copying = slot.status(Some(&token), 0).unwrap();
        assert_eq!(copying["state"], "copying");
        assert!(copying["idleMs"].is_u64());
        assert_eq!(slot.status(None, 0).unwrap()["job"], json!(token), "status(None) reattaches while copying");
        let ended = end_parked(&slot, &park, &token);
        assert_eq!(ended["state"], "corrupt");
        assert_eq!(ended["failure"]["cause"], "corrupt");
        assert_eq!(ended["failure"]["detail"], "local-header");
        assert_eq!(ended["idleMs"], Value::Null);

        let mut bad = item(1, "assets/z", 1);
        bad.mode = 9;
        let refused_token = planned_job(&slot, claim, &scratch.path());
        assert_eq!(slot.plan(&refused_token, vec![bad]).unwrap_err(), "badItem");
        let refused = slot.status(Some(&refused_token), 0).unwrap();
        assert_eq!(refused["state"], "refused");
        assert_eq!(refused["failure"], json!({ "cause": "plan", "entry": 1, "detail": "badItem" }));
        assert_eq!(slot.status(Some(&token), 0).unwrap_err(), "noJob");
    }

    #[test]
    fn nr_abort_marks_only_a_copying_job_and_install_clears_the_mark() {
        let scratch = Scratch::new("abort");
        let slot = Arc::new(Slot::new());
        let claim = leaked_claim();
        let made = Made::new(vec![0; 4]);
        let token = open_job(&slot, claim, &made, &scratch.path());
        assert_eq!(slot.abort("0000000000000001").unwrap_err(), "noJob");
        assert_eq!(slot.abort(&token).unwrap(), json!({ "stopping": false, "state": "opened" }));
        slot.plan(&token, vec![item(0, "assets/a", 1)]).unwrap();
        assert_eq!(slot.abort(&token).unwrap(), json!({ "stopping": false, "state": "planned" }));
        assert!(!slot.abort.load(Ordering::SeqCst));

        let park = begin_parked(&slot, claim, &made, &token);
        assert_eq!(slot.abort(&token).unwrap(), json!({ "stopping": true }));
        assert!(slot.abort.load(Ordering::SeqCst));
        // A terminal job takes no new mark, and the next open starts clean. The
        // fake entry's own verdict ends this job; a mark only decides a job that
        // has none.
        assert_eq!(end_parked(&slot, &park, &token)["state"], "corrupt");
        assert_eq!(slot.abort(&token).unwrap(), json!({ "stopping": false, "state": "corrupt" }));
        assert!(slot.abort.load(Ordering::SeqCst), "the mark stays until the next install");
        let next = planned_job(&slot, claim, &scratch.path());
        assert!(!slot.abort.load(Ordering::SeqCst));
        assert_ne!(next, token);
    }

    #[test]
    fn nr_wl1_the_counters_follow_the_copy_and_reset_at_open() {
        let mut container = Container::new();
        container.add("assets/a", &body_of(1, 7));
        container.add("assets/b", &body_of(2, 8));
        let mut rig = Rig::new(container);
        assert_eq!((rig.slot.copied_bytes(), rig.slot.planned_bytes()), (-1, -1));
        rig.plan();
        assert_eq!((rig.slot.copied_bytes(), rig.slot.planned_bytes()), (-1, -1));
        // Park the copy at the first file creation: that entry's body is read and
        // counted, the second is not started.
        let park = Park::new();
        let held = park.clone();
        let creates = AtomicUsize::new(0);
        rig.ops.set_hook(move |event| {
            if matches!(event, Event::Create(_)) && creates.fetch_add(1, Ordering::SeqCst) == 0 {
                held.hold();
            }
            Ok(())
        });
        rig.start(Some(1)).unwrap();
        park.wait_reached(1);
        assert_eq!(rig.slot.planned_bytes(), 15);
        let copied = rig.slot.copied_bytes();
        assert_eq!(copied, 7);
        assert_eq!(rig.status()["bytes"], 7);
        assert!(rig.slot.copied_bytes() >= copied, "the count never goes down while copying");
        park.allow_all();
        let done = rig.finish();
        assert_eq!(done["state"], "done");
        assert_eq!((rig.slot.copied_bytes(), rig.slot.planned_bytes()), (-1, -1));
        assert_eq!(done["bytes"], done["plannedBytes"]);
        assert_eq!(done["bytes"], 15);

        // The next open resets the counters; none counts before its start.
        let mut next = Container::new();
        next.add("assets/c", &body_of(3, 5));
        rig.reopen(next);
        let status = rig.status();
        assert_eq!(status["bytes"], 0);
        assert_eq!(status["plannedBytes"], 0);
        assert_eq!((rig.slot.copied_bytes(), rig.slot.planned_bytes()), (-1, -1));
        rig.plan();
        assert_eq!((rig.slot.copied_bytes(), rig.slot.planned_bytes()), (-1, -1));
    }

    #[test]
    fn nr_wl1_every_terminal_kind_drops_the_counters_and_the_claim() {
        let mut container = Container::new();
        container.add("assets/a", &body_of(1, 7));
        container.add("assets/b", &body_of(2, 8));
        let mut rig = Rig::new(container.clone());
        // done
        assert_eq!(rig.run(Some(1))["state"], "done");
        assert_eq!((rig.slot.copied_bytes(), rig.slot.planned_bytes()), (-1, -1));
        assert!(rig.claim.is_free());
        // failed
        rig.reopen(container.clone());
        rig.ops.set_hook(|event| match event {
            Event::Create(_) => Err(io::Error::new(io::ErrorKind::Other, "no space left on device")),
            _ => Ok(()),
        });
        assert_eq!(rig.run(Some(1))["state"], "failed");
        assert_eq!((rig.slot.copied_bytes(), rig.slot.planned_bytes()), (-1, -1));
        assert!(rig.claim.is_free());
        // panic
        rig.reopen(container.clone());
        rig.ops.set_hook(|event| match event {
            Event::Create(_) => panic!("injected panic"),
            _ => Ok(()),
        });
        let panicked = rig.run(Some(1));
        assert_eq!(panicked["failure"]["cause"], "panic");
        assert_eq!((rig.slot.copied_bytes(), rig.slot.planned_bytes()), (-1, -1));
        assert!(rig.claim.is_free());
        // changed at start
        rig.reopen(container.clone());
        rig.plan();
        lock(&rig.made.shared.stamp).len += 1;
        assert_eq!(rig.start(Some(1)).unwrap_err(), "changed");
        assert_eq!((rig.slot.copied_bytes(), rig.slot.planned_bytes()), (-1, -1));
        assert!(rig.claim.is_free());
    }

    #[test]
    fn nr_wl1_a_busy_open_does_not_reset_the_running_job() {
        let scratch = Scratch::new("wl1-busy");
        let slot = Arc::new(Slot::new());
        let claim = leaked_claim();
        let made = Made::new(vec![0; 4]);
        let token = open_job(&slot, claim, &made, &scratch.path());
        slot.plan(&token, vec![item(0, "assets/a", 7)]).unwrap();
        let park = begin_parked(&slot, claim, &made, &token);
        assert!(slot
            .install(Arc::new(made.handle()), 4, scratch.path(), Stamp { len: 4, modified: None })
            .is_err());
        assert_eq!(slot.copied_bytes(), 0);
        assert_eq!(slot.planned_bytes(), 7);
        end_parked(&slot, &park, &token);
    }

    #[test]
    fn nr_release_a_replaced_or_closed_job_drops_its_source() {
        let scratch = Scratch::new("release");
        let slot = Slot::new();
        let claim = AssetClaim::new();
        let first = Made::new(vec![0; 4]);
        let token = open_job(&slot, &claim, &first, &scratch.path());
        assert!(!first.dropped.load(Ordering::SeqCst));
        slot.close(&token).unwrap();
        assert!(first.dropped.load(Ordering::SeqCst));

        let second = Made::new(vec![0; 4]);
        open_job(&slot, &claim, &second, &scratch.path());
        let third = Made::new(vec![0; 4]);
        open_job(&slot, &claim, &third, &scratch.path());
        assert!(second.dropped.load(Ordering::SeqCst), "an open replaces and drops the old source");
        assert!(!third.dropped.load(Ordering::SeqCst));
    }

    // -----------------------------------------------------------------------
    // Globals
    // -----------------------------------------------------------------------

    #[test]
    fn nr_sweep1_the_hold_is_either_slot() {
        assert!(jobs_held_with(|| true, || false));
        assert!(jobs_held_with(|| false, || true));
        assert!(jobs_held_with(|| true, || true));
        assert!(!jobs_held_with(|| false, || false));
        // The restore half, directly on a local slot: any state holds.
        let scratch = Scratch::new("sweep1");
        let slot = Slot::new();
        let claim = AssetClaim::new();
        assert!(!slot.holds_job());
        let token = planned_job(&slot, &claim, &scratch.path());
        assert!(slot.holds_job());
        slot.close(&token).unwrap();
        assert!(!slot.holds_job());
    }

    #[test]
    fn nr_busy_other_asset_jobs_are_import_copy_or_export_write() {
        assert!(!other_busy_with(|| -1, || -1));
        assert!(other_busy_with(|| 0, || -1));
        assert!(other_busy_with(|| -1, || 0));
        assert!(other_busy_with(|| 5, || 9));
    }

    #[test]
    fn restore_item_and_expect_read_camel_case_and_refuse_unknown_fields() {
        let good = json!({
            "entry": 1, "offset": 2, "limit": 3, "nameLength": 4, "nameCrc": 5, "method": 0,
            "compressedSize": 6, "size": 6, "crc": 7, "key": "assets/a", "mode": 0, "group": 8
        });
        let parsed: RestoreItem = serde_json::from_value(good.clone()).unwrap();
        assert_eq!((parsed.entry, parsed.name_length, parsed.name_crc, parsed.compressed_size), (1, 4, 5, 6));
        let mut extra = good.clone();
        extra["surprise"] = json!(1);
        assert!(serde_json::from_value::<RestoreItem>(extra).is_err());
        let mut snake = good;
        snake["name_length"] = json!(4);
        assert!(serde_json::from_value::<RestoreItem>(snake).is_err());
        assert!(serde_json::from_value::<Expect>(json!({ "items": 1, "bytes": 2 })).is_ok());
        assert!(serde_json::from_value::<Expect>(json!({ "items": 1, "bytes": 2, "more": 3 })).is_err());
    }

    // -----------------------------------------------------------------------
    // The copy: helpers
    // -----------------------------------------------------------------------

    /// Runs `action` the first time a read starts at `offset`, before it reads.
    fn on_read_once(made: &Made, offset: u64, action: impl Fn() + Send + Sync + 'static) {
        let hit = AtomicBool::new(false);
        *lock(&made.shared.on_read) = Some(Arc::new(move |at| {
            if at == offset && !hit.swap(true, Ordering::SeqCst) {
                action();
            }
        }));
    }

    /// Parks the first read that starts at `offset`.
    fn park_at_read(made: &Made, offset: u64) -> Arc<Park> {
        let park = Park::new();
        let held = park.clone();
        on_read_once(made, offset, move || held.hold());
        park
    }

    fn assert_ended(status: &Value, state: &str, cause: &str, detail: Option<&str>) {
        assert_eq!(status["state"], state, "{}", status);
        assert_eq!(status["failure"]["cause"], cause, "{}", status);
        if let Some(detail) = detail {
            assert_eq!(status["failure"]["detail"], detail, "{}", status);
        }
    }

    /// The stored assets of a real `.rtb` read from its central directory, as the
    /// page's plan would list them. The limit of an entry is the next record's start.
    fn golden_assets(bytes: &[u8]) -> Vec<RestoreItem> {
        let u16_at = |at: usize| usize::from(u16::from_le_bytes([bytes[at], bytes[at + 1]]));
        let u32_at = |at: usize| u32::from_le_bytes([bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]]);
        let eocd = bytes.len() - 22;
        assert_eq!(u32_at(eocd), 0x0605_4B50);
        let count = u16_at(eocd + 10);
        let directory = u32_at(eocd + 16) as usize;
        let mut at = directory;
        let mut entries = Vec::new();
        for index in 0..count {
            assert_eq!(u32_at(at), 0x0201_4B50);
            let name_len = u16_at(at + 28);
            let name = String::from_utf8(bytes[at + 46..at + 46 + name_len].to_vec()).unwrap();
            entries.push((index as u32, name, u16_at(at + 10), u32_at(at + 16), u32_at(at + 24), u64::from(u32_at(at + 42))));
            at += 46 + name_len + u16_at(at + 30) + u16_at(at + 32);
        }
        let mut starts: Vec<u64> = entries.iter().map(|entry| entry.5).collect();
        starts.push(directory as u64);
        starts.sort_unstable();
        entries
            .into_iter()
            .filter(|(_, name, method, ..)| name.starts_with("a/") && *method == 0)
            .map(|(index, name, _, crc, size, offset)| RestoreItem {
                entry: index,
                offset,
                limit: *starts.iter().find(|start| **start > offset).unwrap(),
                name_length: name.len() as u16,
                name_crc: crc32fast::hash(name.as_bytes()),
                method: 0,
                compressed_size: u64::from(size),
                size: u64::from(size),
                crc,
                key: format!("assets/{}", &name[2..]),
                mode: 0,
                group: index,
            })
            .collect()
    }

    // -----------------------------------------------------------------------
    // The copy: containers
    // -----------------------------------------------------------------------

    #[test]
    fn nr_gold1_a_real_export_restores_byte_for_byte() {
        let bytes = include_bytes!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../src/ts/drive/tests/rtbGoldens/v1-sealed-small.plain.rtb"
        ))
        .to_vec();
        let items = golden_assets(&bytes);
        assert_eq!(items.len(), 2);
        let rig = Rig::new(Container { bytes: bytes.clone(), items: items.clone() });
        let status = rig.run(Some(2));
        assert_eq!(status["state"], "done", "{}", status);
        assert_eq!(status["counts"]["written"], 2);
        assert_eq!(status["bytes"], status["plannedBytes"]);
        for item in &items {
            let at = item.offset as usize;
            let extra = usize::from(u16::from_le_bytes([bytes[at + 28], bytes[at + 29]]));
            let start = at + LOCAL_FIXED + usize::from(item.name_length) + extra;
            let body = &bytes[start..start + item.size as usize];
            assert_eq!(crc32fast::hash(body), item.crc, "the golden's own CRC");
            assert_eq!(rig.file(&item.key).as_deref(), Some(body), "{}", item.key);
        }
        assert!(rig.claim.is_free());
        assert!(rig.temps().is_empty());
    }

    #[test]
    fn nr_form1_local_and_descriptor_forms_copy_including_multi_piece_bodies() {
        let big = body_of(7, 3 * 1024 * 1024);
        let odd = body_of(9, 3 * 1024 * 1024 + 17);
        let mut container = Container::new();
        container.add_form("assets/local", &body_of(1, 100), Form::Local, 0);
        container.add_form("assets/desc", &body_of(2, 100), Form::Descriptor, 1);
        container.add_form("assets/desc-big", &big, Form::Descriptor, 2);
        container.add_form("assets/local-big", &odd, Form::Local, 3);
        container.add_form("assets/sub/dir/empty", b"", Form::Local, 4);
        let rig = Rig::new(container);
        let status = rig.run(None);
        assert_eq!(status["state"], "done", "{}", status);
        assert_eq!(status["counts"]["written"], 5);
        assert_eq!(rig.file("assets/local").unwrap(), body_of(1, 100));
        assert_eq!(rig.file("assets/desc").unwrap(), body_of(2, 100));
        assert!(rig.file("assets/desc-big").unwrap() == big);
        assert!(rig.file("assets/local-big").unwrap() == odd);
        assert_eq!(rig.file("assets/sub/dir/empty").unwrap(), Vec::<u8>::new());
        assert!(rig.temps().is_empty());
    }

    #[test]
    fn nr_crc1_a_bad_byte_never_gets_its_final_name() {
        const BIG: usize = 3 * 1024 * 1024;
        for (len, flip) in [(100usize, 50usize), (BIG, 5), (BIG, BIG - 1)] {
            let mut container = Container::new();
            container.add("assets/a", &body_of(1, 10));
            let b = container.add_form("assets/b", &body_of(2, len), Form::Local, 100);
            container.add_form("assets/c", &body_of(3, 10), Form::Local, 100);
            let at = container.data_start(b) as usize + flip;
            container.bytes[at] ^= 0xff;
            let rig = Rig::new(container);
            rig.put("assets/b", b"old bytes");
            let status = rig.run(Some(1));
            assert_ended(&status, "corrupt", "corrupt", Some("crc"));
            assert_eq!(status["failure"]["entry"], 1);
            assert_eq!(rig.file("assets/a").unwrap(), body_of(1, 10), "the entry before the bad one is whole");
            assert_eq!(rig.file("assets/b").unwrap(), b"old bytes", "the old target is identical (len {} flip {})", len, flip);
            assert!(rig.file("assets/c").is_none(), "a later entry of the same queue is not started");
            assert!(rig.temps().is_empty(), "no temp is left");
            assert_eq!(rig.ops.renames().len(), 1, "only the good entry was renamed");
        }
    }

    #[test]
    fn nr_crc2_a_source_that_ends_inside_a_body_is_a_read_error() {
        const BIG: usize = 3 * 1024 * 1024;
        for len in [100usize, BIG] {
            let mut container = Container::new();
            let a = container.add("assets/a", &body_of(1, len));
            let trigger = container.data_start(a) + if len > PIECE_BYTES { PIECE_BYTES as u64 } else { 0 };
            let keep = container.data_start(a) + len as u64 - 10;
            let rig = Rig::new(container);
            let shared = rig.made.shared.clone();
            on_read_once(&rig.made, trigger, move || lock(&shared.bytes).truncate(keep as usize));
            let status = rig.run(Some(1));
            assert_ended(&status, "sourceRead", "sourceRead", None);
            assert!(rig.file("assets/a").is_none());
            assert!(rig.temps().is_empty());
        }
    }

    #[test]
    fn nr_crc3_an_empty_entry_is_checked_before_anything_is_written() {
        // A recorded CRC that an empty body cannot have.
        let mut container = Container::new();
        let e = container.add("assets/e", b"");
        container.items[e].crc = 5;
        let rig = Rig::new(container);
        rig.put("assets/e", b"old");
        let status = rig.run(Some(1));
        assert_ended(&status, "corrupt", "corrupt", Some("crc"));
        assert_eq!(rig.ops.total(), 0, "no file operation ran");
        assert_eq!(rig.file("assets/e").unwrap(), b"old");

        // An empty entry with CRC 0 is written empty.
        let mut container = Container::new();
        container.add("assets/e", b"");
        let rig = Rig::new(container);
        rig.put("assets/e", b"old");
        assert_eq!(rig.run(Some(1))["state"], "done");
        assert_eq!(rig.file("assets/e").unwrap(), Vec::<u8>::new());
        assert_eq!(rig.ops.creates(), 1);

        // Mode 1 does not turn the check off: an empty target is not "present".
        let mut container = Container::new();
        let e = container.add("assets/e", b"");
        container.items[e].crc = 5;
        container.items[e].mode = 1;
        let rig = Rig::new(container);
        rig.put("assets/e", b"");
        let status = rig.run(Some(1));
        assert_ended(&status, "corrupt", "corrupt", Some("crc"));
        assert_eq!(rig.ops.total(), 0);
        assert_eq!(rig.file("assets/e").unwrap(), Vec::<u8>::new());
        assert_eq!(status["counts"]["present"], 0);
    }

    #[test]
    fn nr_local_a_damaged_local_header_or_extent_is_corrupt() {
        type Damage = Box<dyn Fn(&mut Container)>;
        let cases: Vec<(&str, Damage)> = vec![
            ("local-header", Box::new(|c| {
                let at = c.items[0].offset as usize;
                c.bytes[at] ^= 0xff;
            })),
            ("local-name", Box::new(|c| c.items[0].name_crc ^= 1)),
            ("local-name", Box::new(|c| c.items[0].name_length += 1)),
            ("overlap", Box::new(|c| c.items[0].limit -= 1)),
            ("overlap", Box::new(|c| c.items[0].limit = c.bytes.len() as u64 + 5)),
            ("local-header", Box::new(|c| c.items[0].limit = c.items[0].offset + 31)),
            ("overlap", Box::new(|c| c.items[0].compressed_size = u64::MAX - 4)),
        ];
        for (detail, damage) in cases {
            let mut container = Container::new();
            container.add("assets/a", &body_of(1, 20));
            damage(&mut container);
            if container.items[0].compressed_size == u64::MAX - 4 {
                container.items[0].size = container.items[0].compressed_size;
            }
            let rig = Rig::new(container);
            let status = rig.run(Some(1));
            assert_ended(&status, "corrupt", "corrupt", Some(detail));
            assert_eq!(status["failure"]["entry"], 0);
            assert_eq!(rig.ops.total(), 0, "{}: no file operation ran", detail);
            assert!(rig.file("assets/a").is_none());
        }
    }

    // -----------------------------------------------------------------------
    // The copy: keys
    // -----------------------------------------------------------------------

    #[test]
    fn nr_key1_a_copy_writes_the_valid_keys_and_never_touches_the_rest() {
        let edge = format!("assets/{}", "e".repeat(MAX_KEY_BYTES - 7));
        let mut container = Container::new();
        container.add("assets/ok/a", &body_of(1, 10));
        container.add("assets/../escape", &body_of(2, 20));
        container.add("notassets/x", &body_of(3, 30));
        container.add(&edge, &body_of(4, 40));
        container.add("assets/ . /x", &body_of(5, 50));
        container.add("assets/ok/b", &body_of(6, 60));
        let rig = Rig::new(container);
        let status = rig.run(Some(2));
        assert_eq!(status["state"], "done", "{}", status);
        assert_eq!(status["planned"], 6);
        assert_eq!(status["counts"]["written"], 2);
        assert_eq!(status["counts"]["invalid"], 4);
        assert_eq!(rig.ops.creates(), 2, "an invalid key reaches no file operation");
        let entries: Vec<u64> = status["invalid"].as_array().unwrap().iter().map(|r| r["entry"].as_u64().unwrap()).collect();
        assert_eq!(entries, vec![1, 2, 3, 4]);
        assert_eq!(rig.file("assets/ok/a").unwrap(), body_of(1, 10));
        assert_eq!(rig.file("assets/ok/b").unwrap(), body_of(6, 60));
        assert!(!rig.base().join("escape").exists());
    }

    #[test]
    fn nr_ingest3_a_refused_page_leaves_no_startable_job_even_with_matching_totals() {
        let mut container = Container::new();
        container.add("assets/a", &body_of(1, 10));
        container.add("assets/b", &body_of(2, 10));
        let rig = Rig::new(container);
        rig.slot.plan(&rig.token, vec![rig.items[0].clone()]).unwrap();
        let mut bad = rig.items[1].clone();
        bad.method = 8;
        assert_eq!(rig.slot.plan(&rig.token, vec![bad]).unwrap_err(), "unsupported");
        let page_one = Expect { items: 1, bytes: 10 };
        let outcome = start(&rig.slot, rig.claim, &rig.token, page_one, Some(1), || false, rig.ops.clone());
        assert_eq!(outcome.unwrap_err(), "badState");
        assert_eq!(rig.ops.total(), 0);
        assert!(rig.claim.is_free());
    }

    #[test]
    fn nr_ingest4_a_plan_that_is_not_the_pages_plan_is_refused_for_good() {
        let mut container = Container::new();
        container.add("assets/a", &body_of(1, 10));
        container.add("assets/b", &body_of(2, 10));
        let mut rig = Rig::new(container.clone());
        rig.plan();
        let exact = rig.expect();
        for wrong in [Expect { items: exact.items + 1, ..exact }, Expect { bytes: exact.bytes + 1, ..exact }] {
            let outcome = start(&rig.slot, rig.claim, &rig.token, wrong, Some(1), || false, rig.ops.clone());
            assert_eq!(outcome.unwrap_err(), "badPlan");
            let status = rig.status();
            assert_eq!(status["state"], "refused");
            assert_eq!(status["failure"]["detail"], "badPlan");
            assert!(rig.claim.is_free());
            assert_eq!(rig.ops.total(), 0);
            assert_eq!(rig.start(Some(1)).unwrap_err(), "badState", "a refused job never starts");
            rig.reopen(container.clone());
            rig.plan();
        }
    }

    #[test]
    fn nr_done1_a_copy_that_skipped_an_entry_is_not_done() {
        let mut container = Container::new();
        for n in 0..4 {
            container.add(&format!("assets/s{}", n), &body_of(n as u8, 10));
        }
        let rig = Rig::new(container);
        rig.slot.knobs.skip_first_run.store(true, Ordering::SeqCst);
        let status = rig.run(Some(1));
        assert_ended(&status, "failed", "internal", None);
        assert!(rig.claim.is_free());
    }

    // -----------------------------------------------------------------------
    // The copy: a source that changes
    // -----------------------------------------------------------------------

    #[test]
    fn nr_stale1a_a_change_is_seen_within_the_stamp_period() {
        // One worker and one fold group per entry: "after the 256th" is in plan order.
        let mut container = Container::new();
        for n in 0..600u32 {
            container.add(&format!("assets/s{}", n), &[n as u8]);
        }
        let trigger = container.data_start(10);
        let rig = Rig::new(container);
        let shared = rig.made.shared.clone();
        on_read_once(&rig.made, trigger, move || lock(&shared.stamp).len += 1);
        let status = rig.run(Some(1));
        assert_ended(&status, "changed", "changed", None);
        let written = status["counts"]["written"].as_u64().unwrap();
        assert!((11..=256).contains(&written), "written {}", written);
        assert_eq!(rig.ops.creates() as u64, written, "no create after the check");
    }

    #[test]
    fn nr_stale1b_a_change_after_the_last_body_is_seen_by_the_closing_check() {
        let mut container = Container::new();
        for n in 0..3u8 {
            container.add(&format!("assets/s{}", n), &body_of(n, 20));
        }
        let trigger = container.data_start(2);
        let rig = Rig::new(container);
        let shared = rig.made.shared.clone();
        on_read_once(&rig.made, trigger, move || lock(&shared.stamp).len += 1);
        let status = rig.run(Some(1));
        assert_ended(&status, "changed", "changed", None);
        assert_eq!(status["counts"]["written"], 3);
    }

    #[test]
    fn nr_stale2_a_new_modification_time_alone_is_a_change() {
        let mut container = Container::new();
        container.add("assets/a", &body_of(1, 20));
        container.add("assets/b", &body_of(2, 20));
        let trigger = container.data_start(1);
        let rig = Rig::new(container);
        let shared = rig.made.shared.clone();
        on_read_once(&rig.made, trigger, move || {
            lock(&shared.stamp).modified = Some(SystemTime::UNIX_EPOCH + Duration::from_secs(99));
        });
        let status = rig.run(Some(1));
        assert_ended(&status, "changed", "changed", None);
    }

    #[test]
    fn nr_stale3_a_stamp_that_moved_before_start_ends_the_job_without_writing() {
        let mut container = Container::new();
        container.add("assets/a", &body_of(1, 20));
        let rig = Rig::new(container.clone());
        rig.plan();
        lock(&rig.made.shared.stamp).len += 1;
        assert_eq!(rig.start(Some(1)).unwrap_err(), "changed");
        assert_eq!(rig.ops.total(), 0);
        assert_ended(&rig.status(), "changed", "changed", None);
        assert!(rig.claim.is_free());
        assert_eq!(rig.slot.copied_bytes(), -1);

        let mut rig = rig;
        rig.reopen(container);
        rig.plan();
        rig.made.shared.stamp_error.store(true, Ordering::SeqCst);
        assert_eq!(rig.start(Some(1)).unwrap_err(), "sourceRead");
        assert_ended(&rig.status(), "sourceRead", "sourceRead", None);
        assert!(rig.claim.is_free());
    }

    #[test]
    fn nr_stale4_a_damaged_entry_of_a_changed_file_reports_the_change() {
        for (bump_time, state, cause) in [(true, "changed", "changed"), (false, "corrupt", "corrupt")] {
            let mut container = Container::new();
            container.add("assets/a", &body_of(1, 20));
            let trigger = container.data_start(0);
            let rig = Rig::new(container);
            let shared = rig.made.shared.clone();
            on_read_once(&rig.made, trigger, move || {
                lock(&shared.bytes)[trigger as usize + 3] ^= 0xff;
                if bump_time {
                    lock(&shared.stamp).modified = Some(SystemTime::UNIX_EPOCH + Duration::from_secs(99));
                }
            });
            let status = rig.run(Some(1));
            assert_ended(&status, state, cause, None);
            assert!(rig.file("assets/a").is_none());
        }
    }

    #[test]
    fn nr_read1_a_read_error_ends_the_job_with_the_entries_before_it_whole() {
        let mut container = Container::new();
        for n in 0..5u8 {
            container.add(&format!("assets/s{}", n), &body_of(n, 40));
        }
        let fail_from = container.items[3].offset;
        let rig = Rig::new(container);
        *lock(&rig.made.shared.fail_read_from) = Some(fail_from);
        let status = rig.run(Some(1));
        assert_ended(&status, "sourceRead", "sourceRead", None);
        assert_eq!(status["failure"]["entry"], 3);
        for n in 0..3u8 {
            assert_eq!(rig.file(&format!("assets/s{}", n)).unwrap(), body_of(n, 40));
        }
        assert!(rig.file("assets/s3").is_none() && rig.file("assets/s4").is_none());
        assert!(rig.temps().is_empty());
        assert_eq!(rig.slot.copied_bytes(), -1);
    }

    // -----------------------------------------------------------------------
    // The copy: write failures
    // -----------------------------------------------------------------------

    #[test]
    fn nr_space1_a_full_disk_fails_the_job_and_keeps_the_old_target() {
        const BIG: usize = 3 * 1024 * 1024;
        let no_space = || io::Error::new(io::ErrorKind::Other, "no space left on device");
        for (len, on_append) in [(BIG, true), (100usize, false)] {
            let mut container = Container::new();
            container.add("assets/big", &body_of(1, len));
            let rig = Rig::new(container);
            rig.put("assets/big", b"old bytes");
            rig.ops.set_hook(move |event| match event {
                Event::Append(_, offset) if on_append && *offset > 0 => Err(no_space()),
                Event::Create(_) if !on_append => Err(no_space()),
                _ => Ok(()),
            });
            let status = rig.run(Some(1));
            assert_ended(&status, "failed", "write", None);
            assert_eq!(rig.file("assets/big").unwrap(), b"old bytes");
            assert!(rig.temps().is_empty(), "the writer removed its temp");
        }
    }

    #[test]
    fn nr_fail1_a_failure_stops_the_queue() {
        // Every entry has its own fold group, so processing order is plan order
        // and "after the failure" means the same in both.
        let mut container = Container::new();
        for n in 0..5u8 {
            container.add(&format!("assets/s{}", n), &body_of(n, 30));
        }
        let rig = Rig::new(container);
        let seen = AtomicUsize::new(0);
        rig.ops.set_hook(move |event| match event {
            Event::Create(_) if seen.fetch_add(1, Ordering::SeqCst) == 2 => {
                Err(io::Error::new(io::ErrorKind::Other, "no space left on device"))
            }
            _ => Ok(()),
        });
        let status = rig.run(Some(1));
        assert_ended(&status, "failed", "write", None);
        assert_eq!(status["failure"]["entry"], 2);
        assert_eq!(rig.ops.creates(), 3, "no entry starts after the failure");
        assert!(rig.file("assets/s1").is_some());
        assert!(rig.file("assets/s2").is_none() && rig.file("assets/s3").is_none() && rig.file("assets/s4").is_none());
    }

    // -----------------------------------------------------------------------
    // The copy: order
    // -----------------------------------------------------------------------

    #[test]
    fn nr_fold1_entries_of_one_fold_group_keep_plan_order_across_workers() {
        let mut container = Container::new();
        container.add_form("assets/dup", &body_of(1, 50), Form::Local, 1);
        container.add_form("assets/x", &body_of(2, 50), Form::Local, 2);
        container.add_form("assets/y", &body_of(3, 50), Form::Local, 3);
        container.add_form("assets/z", &body_of(4, 50), Form::Local, 4);
        container.add_form("assets/dup", &body_of(9, 60), Form::Local, 1);
        for n in 0..8u32 {
            container.add_form(&format!("assets/f{}", n), &body_of(5, 50), Form::Local, 10 + n);
        }
        let first = container.data_start(0);
        let rig = Rig::new(container);
        let park = Park::new();
        let held = park.clone();
        on_read_once(&rig.made, first, move || held.hold_for(Duration::from_secs(2)));
        let status = rig.run(Some(4));
        assert_eq!(status["state"], "done", "{}", status);
        assert_eq!(rig.file("assets/dup").unwrap(), body_of(9, 60), "the later duplicate ends with its bytes");
        let target = rig.base().join("assets").join("dup");
        assert_eq!(rig.ops.renames().iter().filter(|(_, to)| *to == target).count(), 2);
    }

    // -----------------------------------------------------------------------
    // The copy: mode 1
    // -----------------------------------------------------------------------

    #[test]
    fn nr_mode1a_an_equal_target_is_present_and_untouched() {
        let mut container = Container::new();
        let a = container.add("assets/a", &body_of(1, 300));
        container.items[a].mode = 1;
        let rig = Rig::new(container);
        rig.put("assets/a", &body_of(1, 300));
        let status = rig.run(Some(1));
        assert_eq!(status["state"], "done", "{}", status);
        assert_eq!(status["counts"]["present"], 1);
        assert_eq!(status["counts"]["written"], 0);
        assert_eq!(status["bytes"], 300);
        assert_eq!(rig.ops.total(), 0, "no create, rename or flush");
    }

    #[test]
    fn nr_mode1b_a_target_that_is_not_equal_is_written() {
        // Same length, other bytes.
        let mut container = Container::new();
        let a = container.add("assets/a", &body_of(1, 300));
        container.items[a].mode = 1;
        let rig = Rig::new(container.clone());
        rig.put("assets/a", &body_of(2, 300));
        let status = rig.run(Some(1));
        assert_eq!(status["counts"]["written"], 1);
        assert_eq!(rig.file("assets/a").unwrap(), body_of(1, 300));

        // Absent.
        let rig = Rig::new(container.clone());
        assert_eq!(rig.run(Some(1))["counts"]["written"], 1);
        assert_eq!(rig.file("assets/a").unwrap(), body_of(1, 300));

        // A longer target.
        let rig = Rig::new(container.clone());
        rig.put("assets/a", &body_of(1, 301));
        assert_eq!(rig.run(Some(1))["counts"]["written"], 1);
        assert_eq!(rig.file("assets/a").unwrap(), body_of(1, 300));

        // A directory in the target's place fails the write.
        let rig = Rig::new(container);
        fs::create_dir_all(rig.base().join("assets").join("a")).unwrap();
        let status = rig.run(Some(1));
        assert_ended(&status, "failed", "write", None);
    }

    #[test]
    fn nr_mode1c_a_corrupt_entry_is_not_hidden_by_mode_1() {
        let mut container = Container::new();
        let a = container.add("assets/a", &body_of(1, 300));
        container.items[a].mode = 1;
        let at = container.data_start(a) as usize + 7;
        container.bytes[at] ^= 0xff;
        let rig = Rig::new(container);
        rig.put("assets/a", &body_of(2, 300));
        let status = rig.run(Some(1));
        assert_ended(&status, "corrupt", "corrupt", Some("crc"));
        assert_eq!(rig.file("assets/a").unwrap(), body_of(2, 300));
    }

    // -----------------------------------------------------------------------
    // The copy: panics
    // -----------------------------------------------------------------------

    fn simple_container(count: u32) -> Container {
        let mut container = Container::new();
        for n in 0..count {
            container.add(&format!("assets/s{}", n), &body_of(n as u8, 40));
        }
        container
    }

    fn assert_released(rig: &Rig) {
        assert!(!rig.slot.copying.load(Ordering::SeqCst));
        assert_eq!((rig.slot.copied_bytes(), rig.slot.planned_bytes()), (-1, -1));
        assert!(rig.claim.is_free());
        assert!(rig.status()["state"].is_string(), "status answers");
    }

    #[test]
    fn nr_panic1_a_panic_inside_an_entry_fails_the_job() {
        let rig = Rig::new(simple_container(3));
        rig.ops.set_hook(|event| match event {
            Event::Create(_) => panic!("injected panic"),
            _ => Ok(()),
        });
        let status = rig.run(Some(1));
        assert_ended(&status, "failed", "panic", None);
        assert_released(&rig);
    }

    #[test]
    fn nr_panic2_a_panic_in_one_worker_halts_the_others() {
        let rig = Rig::new(simple_container(40));
        let seen = AtomicUsize::new(0);
        rig.ops.set_hook(move |event| {
            if matches!(event, Event::Create(_)) && seen.fetch_add(1, Ordering::SeqCst) == 2 {
                panic!("injected panic");
            }
            Ok(())
        });
        let status = rig.run(Some(4));
        assert_ended(&status, "failed", "panic", None);
        assert!(rig.ops.creates() <= 3 + 4, "entries started after the panic: {}", rig.ops.creates());
        assert_released(&rig);
    }

    #[test]
    fn nr_panic3_a_panic_in_the_directory_flush_still_ends_the_job() {
        let rig = Rig::new(simple_container(3));
        rig.ops.set_hook(|event| match event {
            Event::SyncDir(_) => panic!("injected panic"),
            _ => Ok(()),
        });
        let status = rig.run(Some(1));
        assert_ended(&status, "failed", "panic", None);
        assert_released(&rig);
    }

    #[test]
    fn nr_panic4_a_panic_in_the_closing_stamp_still_ends_the_job() {
        let rig = Rig::new(simple_container(3));
        let closing = rig.made.shared.stamp_calls.load(Ordering::SeqCst) + 1;
        *lock(&rig.made.shared.on_stamp) = Some(Arc::new(move |call| {
            if call == closing {
                panic!("injected panic");
            }
        }));
        let status = rig.run(Some(1));
        assert_ended(&status, "failed", "panic", None);
        assert_released(&rig);
    }

    #[test]
    fn nr_flush1_a_failed_directory_flush_is_a_note_not_a_failure() {
        let rig = Rig::new(simple_container(3));
        rig.ops.set_hook(|event| match event {
            Event::SyncDir(_) => Err(io::Error::new(io::ErrorKind::Other, "flush failed")),
            _ => Ok(()),
        });
        let status = rig.run(Some(1));
        assert_eq!(status["state"], "done", "{}", status);
        assert_eq!(status["flushFailed"], true);
    }

    // -----------------------------------------------------------------------
    // The copy: abort
    // -----------------------------------------------------------------------

    #[test]
    fn nr_abort1_an_abort_stops_before_the_next_entry_body() {
        let mut container = Container::new();
        for n in 0..5u8 {
            container.add(&format!("assets/s{}", n), &body_of(n, 40));
        }
        let at = container.items[2].offset;
        let rig = Rig::new(container);
        rig.plan();
        assert_eq!(rig.slot.abort(&rig.token).unwrap(), json!({ "stopping": false, "state": "planned" }));
        assert_eq!(rig.slot.abort("0000000000000001").unwrap_err(), "noJob");
        let park = park_at_read(&rig.made, at);
        rig.start(Some(1)).unwrap();
        park.wait_reached(1);
        assert_eq!(rig.slot.abort(&rig.token).unwrap(), json!({ "stopping": true }));
        park.allow_all();
        let status = rig.finish();
        assert_eq!(status["state"], "aborted", "{}", status);
        assert_eq!(status["failure"], Value::Null);
        assert!(rig.file("assets/s0").is_some() && rig.file("assets/s1").is_some());
        assert!(rig.file("assets/s2").is_none() && rig.file("assets/s3").is_none() && rig.file("assets/s4").is_none());
        assert!(rig.temps().is_empty());
        assert_released(&rig);
    }

    #[test]
    fn nr_abort2_an_abort_stops_between_the_pieces_of_a_body() {
        let mut container = Container::new();
        let big = container.add("assets/big", &body_of(1, 5 * 1024 * 1024));
        let at = container.data_start(big) + 2 * PIECE_BYTES as u64;
        let rig = Rig::new(container);
        rig.plan();
        let park = park_at_read(&rig.made, at);
        rig.start(Some(1)).unwrap();
        park.wait_reached(1);
        rig.slot.abort(&rig.token).unwrap();
        park.allow_all();
        let status = rig.finish();
        assert_eq!(status["state"], "aborted", "{}", status);
        assert!(rig.ops.appends() < 5, "appends {}", rig.ops.appends());
        assert!(rig.file("assets/big").is_none());
        assert!(rig.temps().is_empty());
    }

    #[test]
    fn nr_abort3_a_mark_set_during_the_end_decides_that_job_and_not_the_next() {
        let mut rig = Rig::new(simple_container(2));
        rig.plan();
        let closing = rig.made.shared.stamp_calls.load(Ordering::SeqCst) + 1;
        let park = Park::new();
        let held = park.clone();
        *lock(&rig.made.shared.on_stamp) = Some(Arc::new(move |call| {
            if call == closing {
                held.hold();
            }
        }));
        rig.start(Some(1)).unwrap();
        park.wait_reached(1);
        assert_eq!(rig.slot.abort(&rig.token).unwrap(), json!({ "stopping": true }));
        park.allow_all();
        assert_eq!(rig.finish()["state"], "aborted");

        rig.reopen(simple_container(2));
        let status = rig.run(Some(1));
        assert_eq!(status["state"], "done", "the next job does not inherit the mark: {}", status);
    }

    // -----------------------------------------------------------------------
    // The copy: release, claim, progress
    // -----------------------------------------------------------------------

    #[test]
    fn nr_rel1_every_terminal_state_drops_the_source() {
        let mut rig = Rig::new(simple_container(2));
        assert_eq!(rig.run(Some(1))["state"], "done");
        assert!(rig.made.dropped.load(Ordering::SeqCst), "done");

        rig.reopen(simple_container(2));
        rig.ops.set_hook(|event| match event {
            Event::Create(_) => Err(io::Error::new(io::ErrorKind::Other, "no space left on device")),
            _ => Ok(()),
        });
        assert_eq!(rig.run(Some(1))["state"], "failed");
        assert!(rig.made.dropped.load(Ordering::SeqCst), "failed");

        let container = simple_container(2);
        let at = container.items[1].offset;
        rig.reopen(container);
        rig.plan();
        let park = park_at_read(&rig.made, at);
        rig.start(Some(1)).unwrap();
        park.wait_reached(1);
        rig.slot.abort(&rig.token).unwrap();
        park.allow_all();
        assert_eq!(rig.finish()["state"], "aborted");
        assert!(rig.made.dropped.load(Ordering::SeqCst), "aborted");

        rig.reopen(simple_container(2));
        rig.plan();
        lock(&rig.made.shared.stamp).len += 1;
        assert_eq!(rig.start(Some(1)).unwrap_err(), "changed");
        assert!(rig.made.dropped.load(Ordering::SeqCst), "changed");
    }

    #[test]
    fn nr_busy3_start_answers_busy_for_another_asset_job_and_keeps_the_job_planned() {
        let rig = Rig::new(simple_container(2));
        rig.plan();
        let outcome = start(&rig.slot, rig.claim, &rig.token, rig.expect(), Some(1), || true, rig.ops.clone());
        assert_eq!(outcome.unwrap_err(), "busy");
        assert!(rig.claim.is_free());
        assert_eq!(rig.status()["state"], "planned");
        assert_eq!(rig.ops.total(), 0);
        rig.start(Some(1)).unwrap();
        assert_eq!(rig.finish()["state"], "done");
    }

    #[test]
    fn nr_busy4_start_and_the_end_of_a_copy_against_the_import_claim() {
        let mut rig = Rig::new(simple_container(2));
        rig.plan();
        // (ii) A restore start inside an import start answers busy and leaves the claim.
        let blocked = rig.claim.with_import(|| rig.start(Some(1)));
        assert_eq!(blocked.unwrap_err(), "busy");
        assert!(rig.claim.is_free());
        assert_eq!(rig.status()["state"], "planned");
        // (i) A parked restore copy keeps the import start out.
        let park = park_at_read(&rig.made, rig.items[0].offset);
        rig.start(Some(1)).unwrap();
        park.wait_reached(1);
        let ran = AtomicBool::new(false);
        let refused = rig.claim.with_import(|| {
            ran.store(true, Ordering::SeqCst);
            Ok(())
        });
        assert_eq!(refused.unwrap_err(), "busy");
        assert!(!ran.load(Ordering::SeqCst));
        assert_eq!(rig.claim.refuse_while_restoring().unwrap_err(), "busy");
        park.allow_all();
        assert_eq!(rig.finish()["state"], "done");
        // (iii) After done, failed, aborted and panic the import start runs.
        assert_eq!(rig.claim.with_import(|| Ok(1)).unwrap(), 1);
        assert!(rig.claim.refuse_while_restoring().is_ok());
        rig.reopen(simple_container(2));
        rig.ops.set_hook(|event| match event {
            Event::Create(_) => Err(io::Error::new(io::ErrorKind::Other, "no space left on device")),
            _ => Ok(()),
        });
        assert_eq!(rig.run(Some(1))["state"], "failed");
        assert_eq!(rig.claim.with_import(|| Ok(2)).unwrap(), 2);
        rig.reopen(simple_container(2));
        rig.ops.set_hook(|event| match event {
            Event::Create(_) => panic!("injected panic"),
            _ => Ok(()),
        });
        assert_eq!(rig.run(Some(1))["failure"]["cause"], "panic");
        assert_eq!(rig.claim.with_import(|| Ok(3)).unwrap(), 3);
        let container = simple_container(2);
        let at = container.items[1].offset;
        rig.reopen(container);
        rig.plan();
        let park = park_at_read(&rig.made, at);
        rig.start(Some(1)).unwrap();
        park.wait_reached(1);
        rig.slot.abort(&rig.token).unwrap();
        park.allow_all();
        assert_eq!(rig.finish()["state"], "aborted");
        assert_eq!(rig.claim.with_import(|| Ok(4)).unwrap(), 4);
    }

    #[test]
    fn nr_idle1_the_idle_time_counts_from_the_last_progress() {
        let rig = Rig::new(simple_container(2));
        rig.plan();
        let park = Park::new();
        let held = park.clone();
        rig.ops.set_hook(move |event| {
            if matches!(event, Event::Create(_)) {
                held.hold();
            }
            Ok(())
        });
        assert_eq!(rig.status()["idleMs"], Value::Null);
        rig.start(Some(1)).unwrap();
        let first = rig.status()["idleMs"].as_u64().expect("a number while copying");
        assert!(first < 200, "the baseline is the start of the copy: {}", first);
        park.wait_reached(1);
        std::thread::sleep(Duration::from_millis(300));
        let parked = rig.status()["idleMs"].as_u64().unwrap();
        assert!(parked >= 200, "idleMs {}", parked);
        park.allow(1);
        park.wait_reached(2);
        let after = rig.status()["idleMs"].as_u64().unwrap();
        assert!(after < parked, "{} should be below {}", after, parked);
        park.allow_all();
        let done = rig.finish();
        assert_eq!(done["state"], "done");
        assert_eq!(done["idleMs"], Value::Null);
    }

    // -----------------------------------------------------------------------
    // The commands through the IPC layer
    // -----------------------------------------------------------------------

    /// One command through a mock app's IPC layer. Every call in these tests
    /// names a job that does not exist or is refused before it reaches the
    /// process slot, so no global state changes.
    fn through_ipc(cmd: &str, args: Value) -> Result<tauri::ipc::InvokeResponseBody, Value> {
        use tauri::ipc::{CallbackFn, InvokeBody};
        use tauri::test::{get_ipc_response, mock_builder, mock_context, noop_assets, INVOKE_KEY};
        let app = mock_builder()
            .invoke_handler(tauri::generate_handler![
                native_rtb_restore_open_uri,
                native_rtb_restore_plan,
                native_rtb_restore_start,
                native_rtb_restore_status,
                native_rtb_restore_abort,
                native_rtb_restore_close,
            ])
            .build(mock_context(noop_assets()))
            .expect("the mock app builds");
        let webview = tauri::WebviewWindowBuilder::new(&app, "main", tauri::WebviewUrl::App("index.html".into()))
            .build()
            .expect("a mock webview");
        let local_url = if cfg!(any(windows, target_os = "android")) { "http://tauri.localhost" } else { "tauri://localhost" };
        get_ipc_response(
            &webview,
            tauri::webview::InvokeRequest {
                cmd: cmd.into(),
                callback: CallbackFn(0),
                error: CallbackFn(1),
                url: local_url.parse().unwrap(),
                body: InvokeBody::Json(args),
                headers: tauri::http::HeaderMap::new(),
                invoke_key: INVOKE_KEY.to_string(),
            },
        )
    }

    fn item_json() -> Value {
        json!({
            "entry": 0, "offset": 0, "limit": 100, "nameLength": 1, "nameCrc": 0, "method": 0,
            "compressedSize": 1, "size": 1, "crc": 0, "key": "assets/a", "mode": 0, "group": 0
        })
    }

    #[test]
    fn nr_ipc1_the_commands_take_camel_case_arguments_and_refuse_unknown_fields() {
        // Open: the host build refuses before it looks at the arguments' values, but a
        // snake_case name is a missing argument and fails earlier with another message.
        let host = through_ipc("native_rtb_restore_open_uri", json!({ "uri": FOREIGN_URI, "expectedSize": 5 }));
        if cfg!(target_os = "android") {
            assert_ne!(host.expect_err("no fs plugin in the mock"), json!("noJob"));
        } else {
            assert_eq!(host.expect_err("host refuses"), json!("refused-target: not on this platform"));
        }
        let snake = through_ipc("native_rtb_restore_open_uri", json!({ "uri": FOREIGN_URI, "expected_size": 5 }))
            .expect_err("the snake_case name is not the argument");
        assert_ne!(snake, json!("refused-target: not on this platform"));

        // Plan: a bogus job; an unknown item field is a deserialization failure, not noJob.
        let plan = through_ipc("native_rtb_restore_plan", json!({ "job": "bogus", "entries": [item_json()] }));
        assert_eq!(plan.expect_err("no such job"), json!("noJob"));
        let mut extra = item_json();
        extra["surprise"] = json!(1);
        let refused = through_ipc("native_rtb_restore_plan", json!({ "job": "bogus", "entries": [extra] }))
            .expect_err("an unknown item field is refused");
        assert_ne!(refused, json!("noJob"));

        // Start: camelCase-free arguments, a bogus job; an unknown expect field is refused.
        let start = through_ipc("native_rtb_restore_start", json!({ "job": "bogus", "expect": { "items": 1, "bytes": 2 }, "workers": 1 }));
        assert_eq!(start.expect_err("no such job"), json!("noJob"));
        let extra_expect =
            through_ipc("native_rtb_restore_start", json!({ "job": "bogus", "expect": { "items": 1, "bytes": 2, "x": 3 } }))
                .expect_err("an unknown expect field is refused");
        assert_ne!(extra_expect, json!("noJob"));

        // Status with a bogus token and the camelCase `invalidFrom`; abort and close.
        let status = through_ipc("native_rtb_restore_status", json!({ "job": "bogus", "invalidFrom": 3 }));
        assert_eq!(status.expect_err("no such job"), json!("noJob"));
        assert_eq!(through_ipc("native_rtb_restore_abort", json!({ "job": "bogus" })).expect_err("no such job"), json!("noJob"));
        assert_eq!(through_ipc("native_rtb_restore_close", json!({ "job": "bogus" })).expect_err("no such job"), json!("noJob"));
    }

    // -----------------------------------------------------------------------
    // The copy: diagnostics
    // -----------------------------------------------------------------------

    #[test]
    fn nr_kill_d_after_a_halt_every_final_name_is_whole_or_absent() {
        let container = simple_container(30);
        let expected: Vec<(String, Vec<u8>)> = (0..30u32).map(|n| (format!("assets/s{}", n), body_of(n as u8, 40))).collect();
        let rig = Rig::new(container);
        let seen = AtomicUsize::new(0);
        rig.ops.set_hook(move |event| match event {
            Event::Create(_) if seen.fetch_add(1, Ordering::SeqCst) == 9 => {
                Err(io::Error::new(io::ErrorKind::Other, "no space left on device"))
            }
            _ => Ok(()),
        });
        let status = rig.run(Some(4));
        assert_eq!(status["state"], "failed");
        for (key, body) in &expected {
            if let Some(found) = rig.file(key) {
                assert_eq!(&found, body, "{}", key);
            }
        }
        let mut stray = 0;
        for entry in fs::read_dir(rig.base().join("assets")).unwrap().flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            let known = expected.iter().any(|(key, _)| key.ends_with(&format!("/{}", name)));
            if !known {
                assert!(crate::durable_write::is_temp_name(&name), "unexpected file {}", name);
                stray += 1;
            }
        }
        println!("NR-KILL-D: {} leftover temp name(s) after the halt", stray);
    }

    #[test]
    #[ignore = "prints a rate; run with --ignored --nocapture"]
    fn nr_diag1_small_entries_per_second() {
        let rig = Rig::new(simple_container(2000));
        let began = Instant::now();
        let status = rig.run(Some(4));
        let seconds = began.elapsed().as_secs_f64();
        assert_eq!(status["state"], "done");
        println!("NR-DIAG1: 2000 small entries, 4 workers, {:.1} files/s ({:.2} s)", 2000.0 / seconds, seconds);
    }
}
