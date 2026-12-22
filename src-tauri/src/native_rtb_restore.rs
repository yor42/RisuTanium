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
//! A deflated (method 8) asset entry is inflated natively: the output never
//! goes past the declared size, and the stream end and the CRC are checked
//! before the entry gets its final name.
//!
//! `AssetClaim` is the one word that keeps a restore copy and a native import
//! copy start from overlapping; both write `assets/`.

use crate::asset_batch::{lock, prepare_put, write_one_streamed, DirState, StreamedFailure};
use crate::durable_write::FileOps;
use crate::native_import::{self, FileSource};
use crate::rtb_native::{chunk_nonce, decode_exact, SealKey};
use crate::store2_gate::ungated_write_refusal;
use miniz_oxide::inflate::core::inflate_flags::{TINFL_FLAG_HAS_MORE_INPUT, TINFL_FLAG_USING_NON_WRAPPING_OUTPUT_BUF};
use miniz_oxide::inflate::core::{decompress_with_limit, DecompressorOxide};
use miniz_oxide::inflate::TINFLStatus;
use ring::aead::{Aad, Nonce};
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::BTreeSet;
use std::io::{self, Read};
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicU8, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Instant, SystemTime};
use zeroize::Zeroizing;

/// The pieces a body is read and written in.
const PIECE_BYTES: usize = 1024 * 1024;
/// The history window of a deflate stream, and the size of the buffer the
/// decompressor writes into. A power of two: the output position wraps by mask.
const INFLATE_WINDOW: usize = 32 * 1024;
/// The compressed bytes read from the source per refill.
const INFLATE_INPUT_BYTES: usize = 64 * 1024;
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
// The sealed source
// ---------------------------------------------------------------------------

/// The envelope's magic (`format.ts` `MAGIC`).
const SEAL_MAGIC: [u8; 8] = [0x52, 0x54, 0x42, 0x58, 0x0d, 0x0a, 0x1a, 0x0a];
/// Bytes of the envelope's fixed header; the part this module reads and checks.
const SEAL_FIXED: usize = 76;
const SEAL_TAG: u64 = 16;
const SEAL_MIN_CHUNK: u64 = 64;
const SEAL_MAX_CHUNK: u64 = 16 * 1024 * 1024;
const SEAL_MIN_HEADER: u64 = 80;
const SEAL_MAX_HEADER: u64 = 65_536;
/// The plaintext the chunk cache aims to hold, and its entry bounds.
const SEAL_CACHE_BYTES: u64 = 32 * 1024 * 1024;
const SEAL_CACHE_MAX: usize = 8;

/// A chunk failed its AEAD tag. It travels inside an `io::Error` as a fixed marker that carries no data, so the copy can
/// tell damage from a failed read.
#[derive(Debug)]
struct SealedAuth;

impl std::fmt::Display for SealedAuth {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("a sealed chunk failed authentication")
    }
}

impl std::error::Error for SealedAuth {}

fn sealed_auth_error() -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, SealedAuth)
}

fn is_sealed_auth(error: &io::Error) -> bool {
    error.get_ref().map_or(false, |inner| inner.is::<SealedAuth>())
}

/// The chunk count and the last chunk's plaintext length that `outer` bytes imply (`format.ts` `layoutOf`).
fn sealed_layout(header_len: u64, chunk: u64, outer: u64) -> Option<(u64, u64)> {
    let body = outer.checked_sub(header_len)?;
    if body < SEAL_TAG {
        return None;
    }
    let step = chunk + SEAL_TAG;
    let (q, r) = (body / step, body % step);
    match r {
        0 => Some((q, chunk)),
        r if r < SEAL_TAG => None,
        SEAL_TAG if q == 0 => Some((1, 0)),
        SEAL_TAG => None,
        r => Some((q + 1, r - SEAL_TAG)),
    }
}

/// How many decrypted chunks the cache keeps: about `SEAL_CACHE_BYTES`, never fewer than one more than the workers, never
/// more than `SEAL_CACHE_MAX`.
fn cache_entries(chunk: u64) -> usize {
    usize::try_from(SEAL_CACHE_BYTES / chunk.max(1)).unwrap_or(SEAL_CACHE_MAX).clamp(MAX_WORKERS as usize + 1, SEAL_CACHE_MAX)
}

/// A sealed `.rtb` read as its plaintext: each chunk is read, authenticated and decrypted on demand. The source owns the
/// payload key (wiped when it drops) and a small cache of decrypted chunks (wiped as they leave it). Reads stay inside the
/// plaintext, and a chunk that fails its tag is never cached or served.
struct SealedSource {
    inner: Arc<dyn RestoreSource>,
    key: SealKey,
    chunk: u64,
    header_len: u64,
    plain: u64,
    count: u64,
    entries: usize,
    /// Most recently used last.
    cache: Mutex<Vec<(u64, Zeroizing<Vec<u8>>)>>,
    #[cfg(test)]
    decrypts: Arc<AtomicU64>,
}

impl SealedSource {
    fn new(inner: Arc<dyn RestoreSource>, key: SealKey, chunk: u64, header_len: u64, plain: u64, count: u64) -> SealedSource {
        SealedSource {
            inner,
            key,
            chunk,
            header_len,
            plain,
            count,
            entries: cache_entries(chunk),
            cache: Mutex::new(Vec::new()),
            #[cfg(test)]
            decrypts: Arc::new(AtomicU64::new(0)),
        }
    }

    fn plain_len_of(&self, index: u64) -> u64 {
        if index + 1 == self.count {
            self.plain - index * self.chunk
        } else {
            self.chunk
        }
    }

    /// Reads, authenticates and decrypts chunk `index`. A short source is `UnexpectedEof`, a failed tag the auth marker.
    fn decrypt_chunk(&self, index: u64) -> io::Result<Zeroizing<Vec<u8>>> {
        let plain_len = self.plain_len_of(index) as usize;
        let sealed_len = plain_len + SEAL_TAG as usize;
        let at = index
            .checked_mul(self.chunk + SEAL_TAG)
            .and_then(|offset| offset.checked_add(self.header_len))
            .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "the chunk offset overflows"))?;
        let mut buf = Zeroizing::new(vec![0u8; sealed_len]);
        let got = read_full_at(self.inner.as_ref(), at, &mut buf[..])?;
        if got < sealed_len {
            return Err(io::Error::new(io::ErrorKind::UnexpectedEof, "the sealed chunk is cut short"));
        }
        let nonce = Nonce::assume_unique_for_key(chunk_nonce(index, index + 1 == self.count));
        if self.key.key().open_in_place(nonce, Aad::empty(), &mut buf[..]).is_err() {
            return Err(sealed_auth_error());
        }
        buf.truncate(plain_len);
        #[cfg(test)]
        self.decrypts.fetch_add(1, Ordering::SeqCst);
        Ok(buf)
    }

    /// Copies `out.len()` bytes of chunk `index` from `within` out of the cache; false when it is not cached.
    fn copy_cached(&self, index: u64, within: usize, out: &mut [u8]) -> bool {
        let mut cache = lock(&self.cache);
        let Some(at) = cache.iter().position(|(held, _)| *held == index) else {
            return false;
        };
        let entry = cache.remove(at);
        out.copy_from_slice(&entry.1[within..within + out.len()]);
        cache.push(entry);
        true
    }

    fn remember(&self, index: u64, plain: Zeroizing<Vec<u8>>) {
        let mut cache = lock(&self.cache);
        if cache.iter().any(|(held, _)| *held == index) {
            return;
        }
        if cache.len() >= self.entries {
            cache.remove(0);
        }
        cache.push((index, plain));
    }
}

impl RestoreSource for SealedSource {
    fn read_at(&self, offset: u64, buf: &mut [u8]) -> io::Result<usize> {
        if buf.is_empty() || offset >= self.plain {
            return Ok(0);
        }
        let index = offset / self.chunk;
        let within = (offset % self.chunk) as usize;
        let take = buf.len().min(self.plain_len_of(index) as usize - within);
        if self.copy_cached(index, within, &mut buf[..take]) {
            return Ok(take);
        }
        let plain = self.decrypt_chunk(index)?;
        buf[..take].copy_from_slice(&plain[within..within + take]);
        self.remember(index, plain);
        Ok(take)
    }

    fn len(&self) -> io::Result<u64> {
        Ok(self.plain)
    }

    fn stamp(&self) -> io::Result<Stamp> {
        self.inner.stamp()
    }
}

/// Checks the page's expectations against the header the source holds, then opens the key and authenticates the last
/// chunk. The refusal is a fixed code; no key byte reaches it. Every local that held key bytes drops on every path,
/// including an unwind.
fn unseal_open(
    slot: &Slot,
    source: Arc<dyn RestoreSource>,
    key_b64: &str,
    chunk: u64,
    header_len: u64,
    plain_size: u64,
) -> Result<SealedSource, &'static str> {
    #[cfg(not(test))]
    let _ = slot;
    let decoded = decode_exact::<32>(key_b64).ok_or("sealBad")?;
    let mut raw = Zeroizing::new([0u8; 32]);
    raw.copy_from_slice(&decoded);
    drop(decoded);
    let outer = source.len().map_err(|_| "sourceRead")?;
    let mut head = [0u8; SEAL_FIXED];
    let got = read_full_at(source.as_ref(), 0, &mut head).map_err(|_| "sourceRead")?;
    if got < SEAL_FIXED {
        return Err("sealHeader");
    }
    let word = |at: usize| u32::from_le_bytes([head[at], head[at + 1], head[at + 2], head[at + 3]]);
    let half = |at: usize| u16::from_le_bytes([head[at], head[at + 1]]);
    let in_header = u64::from(word(36));
    let in_chunk = u64::from(word(16));
    let consistent = head[..8] == SEAL_MAGIC
        && half(8) == 1
        && half(10) == 0
        && head[12] == 1
        && head[13..16] == [0, 0, 0]
        && (SEAL_MIN_CHUNK..=SEAL_MAX_CHUNK).contains(&in_chunk)
        && in_chunk == chunk
        && (SEAL_MIN_HEADER..=SEAL_MAX_HEADER).contains(&in_header)
        && in_header == header_len
        && in_header <= outer;
    if !consistent {
        return Err("sealHeader");
    }
    let Some((count, last)) = sealed_layout(header_len, chunk, outer) else {
        return Err("sealHeader");
    };
    if (count - 1) * chunk + last != plain_size {
        return Err("sealHeader");
    }
    let key = SealKey::new(&raw).ok_or("sealBad")?;
    drop(raw);
    #[cfg(test)]
    let key = {
        let mut key = key;
        key.set_tag(slot.knobs.key_tag.load(Ordering::SeqCst));
        key
    };
    #[cfg(test)]
    {
        if slot.knobs.panic_unseal.load(Ordering::SeqCst) {
            panic!("the forced unseal panic");
        }
    }
    #[cfg(test)]
    let sealed = {
        let mut sealed = SealedSource::new(source, key, chunk, header_len, plain_size, count);
        if let Some(counter) = lock(&slot.knobs.decrypts).clone() {
            sealed.decrypts = counter;
        }
        sealed
    };
    #[cfg(not(test))]
    let sealed = SealedSource::new(source, key, chunk, header_len, plain_size, count);
    match sealed.decrypt_chunk(count - 1) {
        Ok(_) => Ok(sealed),
        Err(error) if is_sealed_auth(&error) => Err("sealAuth"),
        Err(_) => Err("sourceRead"),
    }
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

/// What the first bytes of the source say it is. A sealed source is `SealedLocked` until `unseal` swaps its source for the
/// decrypting one; a locked job never plans.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Envelope {
    Plain,
    SealedLocked,
    SealedOpen,
}

struct Job {
    token: u64,
    /// Dropped when the job ends, so a finished job holds no handle (and a sealed job no key).
    source: Option<Arc<dyn RestoreSource>>,
    envelope: Envelope,
    /// One `unseal` per job, tried or not.
    unseal_tried: bool,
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
    /// Makes the next unseal panic after its key exists.
    panic_unseal: AtomicBool,
    /// The wipe-probe tag of the next unsealed key.
    key_tag: AtomicU64,
    /// Counts the chunk decrypts of the next unsealed source.
    decrypts: Mutex<Option<Arc<AtomicU64>>>,
    /// Counts the inflaters the workers build.
    inflaters: AtomicU64,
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
        if item.method != 0 && item.method != 8 {
            return Err(("unsupported", Some(entry)));
        }
        if (item.method == 0 && item.compressed_size != item.size) || item.mode > 1 {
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

/// Ends a job's plan for good: never startable, no items, and no source (so no key) kept.
fn refuse_job(job: &mut Job, entry: Option<u32>, detail: &str) {
    job.state = State::Refused;
    job.items = Vec::new();
    job.source = None;
    job.failure = Some(Failure { cause: "plan", entry, detail: detail.to_string() });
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
            knobs: RunKnobs {
                skip_first_run: AtomicBool::new(false),
                panic_unseal: AtomicBool::new(false),
                key_tag: AtomicU64::new(0),
                decrypts: Mutex::new(None),
                inflaters: AtomicU64::new(0),
            },
        }
    }

    pub(crate) fn holds_job(&self) -> bool {
        lock(&self.inner).is_some()
    }

    /// The body bytes read and checked (counted before each piece is written) while a job is `copying`, else -1. No I/O, no lock.
    pub(crate) fn copied_bytes(&self) -> i64 {
        if self.copying.load(Ordering::SeqCst) {
            i64::try_from(self.progress.bytes.load(Ordering::SeqCst)).unwrap_or(i64::MAX)
        } else {
            -1
        }
    }

    /// The sum of the queued sizes while a job is `copying`, else -1. No I/O, no lock.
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
        envelope: Envelope,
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
            envelope,
            unseal_tried: false,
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
        if job.envelope == Envelope::SealedLocked {
            refuse_job(job, None, "unsupported");
            return Err("unsupported".to_string());
        }
        let count = items.len() as u64;
        match ingest_page(items, &job.base, job.plan_last, job.accounted, self.bound) {
            Err((code, entry)) => {
                refuse_job(job, entry, code);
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
    // A source shorter than the magic, or with another prefix, is a plain file; only a failed read refuses the open.
    let mut prefix = [0u8; SEAL_MAGIC.len()];
    let sniffed = read_full_at(&source, 0, &mut prefix[..size.min(SEAL_MAGIC.len() as u64) as usize])
        .map_err(|_| "open-failed".to_string())?;
    let envelope = if sniffed == SEAL_MAGIC.len() && prefix == SEAL_MAGIC { Envelope::SealedLocked } else { Envelope::Plain };
    slot.install(Arc::new(source), size, base, stamp, envelope)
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
    SealedAuth,
    /// The compressed stream is damaged, truncated or not a deflate stream.
    Inflate,
    /// The stream yields fewer or more bytes than the entry declares.
    Size,
}

/// The decompressor state and buffers of one worker, reused by every deflated
/// entry it copies. Nothing in it scales with the compressed or the declared
/// size, and nothing of one entry is read by the next: the cursor resets the
/// decompressor, and the window is read only below the entry's own output.
struct Inflater {
    decomp: Box<DecompressorOxide>,
    window: Box<[u8]>,
    input: Vec<u8>,
}

impl Inflater {
    fn new(input_bytes: usize) -> Inflater {
        Inflater {
            decomp: Box::<DecompressorOxide>::default(),
            window: vec![0u8; INFLATE_WINDOW].into_boxed_slice(),
            input: vec![0u8; input_bytes],
        }
    }
}

/// What one decompressor call did: where in the window it wrote and how much.
struct Inflated {
    at: usize,
    wrote: usize,
}

/// The raw deflate stream of one entry, read from `[start, start + compressed)`
/// of the source and decoded in bounded steps. The output is exactly what the
/// caller asks for: a call never writes past the room it is given, so a stream
/// that yields more than declared is seen after its first extra byte.
struct InflateCursor<'a> {
    inflater: &'a mut Inflater,
    source: &'a dyn RestoreSource,
    stopping: &'a dyn Fn() -> bool,
    next: u64,
    end: u64,
    input_at: usize,
    input_len: usize,
    window_pos: usize,
    produced: u64,
    ended: bool,
}

impl<'a> InflateCursor<'a> {
    fn new(inflater: &'a mut Inflater, source: &'a dyn RestoreSource, stopping: &'a dyn Fn() -> bool, start: u64, compressed: u64) -> Self {
        inflater.decomp.init();
        InflateCursor {
            inflater,
            source,
            stopping,
            next: start,
            end: start + compressed,
            input_at: 0,
            input_len: 0,
            window_pos: 0,
            produced: 0,
            ended: false,
        }
    }

    /// Reads the next compressed bytes once the held ones are used up, after a
    /// stop poll.
    fn refill(&mut self) -> Result<(), Why> {
        if self.input_at < self.input_len || self.next >= self.end {
            return Ok(());
        }
        if (self.stopping)() {
            return Err(Why::Stop);
        }
        let want = (self.end - self.next).min(self.inflater.input.len() as u64) as usize;
        match read_full_at(self.source, self.next, &mut self.inflater.input[..want]) {
            Ok(count) if count == want => {}
            Err(error) if is_sealed_auth(&error) => return Err(Why::SealedAuth),
            _ => return Err(Why::SourceRead),
        }
        self.next += want as u64;
        self.input_at = 0;
        self.input_len = want;
        Ok(())
    }

    /// One decompressor call that writes at most `room` bytes into the window.
    /// While the entry has produced less than one window the output buffer does
    /// not wrap, so a distance that reaches before the stream's own start is an
    /// error; afterwards the window holds a full history and wraps.
    fn step(&mut self, room: usize) -> Result<Inflated, Why> {
        self.refill()?;
        let mut flags = TINFL_FLAG_HAS_MORE_INPUT;
        if self.produced < INFLATE_WINDOW as u64 {
            flags |= TINFL_FLAG_USING_NON_WRAPPING_OUTPUT_BUF;
        }
        let at = self.window_pos;
        let (status, used, wrote) = decompress_with_limit(
            &mut self.inflater.decomp,
            &self.inflater.input[self.input_at..self.input_len],
            &mut self.inflater.window,
            at,
            room,
            flags,
        );
        self.input_at += used;
        self.produced += wrote as u64;
        self.window_pos = (at + wrote) & (INFLATE_WINDOW - 1);
        let drained = self.input_at == self.input_len && self.next >= self.end;
        match status {
            TINFLStatus::Done => self.ended = true,
            TINFLStatus::NeedsMoreInput if drained => return Err(Why::Inflate),
            TINFLStatus::NeedsMoreInput | TINFLStatus::HasMoreOutput => {}
            _ => return Err(Why::Inflate),
        }
        // A call that neither used nor wrote anything, with nothing left to refill, can never progress.
        let can_refill = self.input_at == self.input_len && self.next < self.end;
        if used == 0 && wrote == 0 && !self.ended && !can_refill {
            return Err(Why::Inflate);
        }
        Ok(Inflated { at, wrote })
    }

    /// Fills `out` completely from the stream. A stream that ended before `out`
    /// is full is a size error, and the source is not read past the refill
    /// that holds the stream's end.
    fn fill(&mut self, out: &mut [u8]) -> Result<(), Why> {
        let mut filled = 0;
        while filled < out.len() {
            if self.ended {
                return Err(Why::Size);
            }
            let step = self.step(out.len() - filled)?;
            out[filled..filled + step.wrote].copy_from_slice(&self.inflater.window[step.at..step.at + step.wrote]);
            filled += step.wrote;
        }
        Ok(())
    }

    /// Checks that the stream ends right where the output does: one more byte
    /// is a size error (written into the window, never handed out), a missing
    /// end of stream an inflate error. Once the stream has ended, no refill
    /// follows: bytes after the end are never decoded.
    fn finish(&mut self) -> Result<(), Why> {
        while !self.ended {
            if self.step(1)?.wrote > 0 {
                return Err(Why::Size);
            }
        }
        Ok(())
    }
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
fn process_entry<O: FileOps + Sync>(
    run: &Run<'_, O>,
    buffer: &mut [u8],
    inflater: &mut Option<Inflater>,
    index: usize,
) -> Result<(), Halt> {
    if run.stopping() {
        return Err(Halt::Stop);
    }
    let item = &run.items[index];
    let progress = &run.slot.progress;
    progress.current.store(u64::from(item.entry) + 1, Ordering::SeqCst);
    let read_failed = || Halt::Verdict(Verdict::source_read(Some(item.entry)));
    // A failed chunk tag is damage, every other read error a source error.
    let read_error = |error: io::Error| {
        if is_sealed_auth(&error) {
            run.corrupt(item, "sealed-auth")
        } else {
            read_failed()
        }
    };
    let seen = run.processed.fetch_add(1, Ordering::SeqCst);
    if seen > 0 && seen % STAMP_EVERY == 0 {
        match run.source.stamp() {
            Ok(stamp) if stamp == run.open_stamp => {}
            Ok(_) => return Err(Halt::Verdict(Verdict::changed(Some(item.entry)))),
            Err(_) => return Err(read_failed()),
        }
    }
    let mut head = [0u8; LOCAL_FIXED];
    let got = read_full_at(run.source, item.offset, &mut head).map_err(read_error)?;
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
    let got = read_full_at(run.source, name_at, name).map_err(read_error)?;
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
    let stopping = || run.stopping();
    let halt_of = |why: Why| match why {
        Why::Stop => Halt::Stop,
        Why::Crc => run.corrupt(item, "crc"),
        Why::SealedAuth => run.corrupt(item, "sealed-auth"),
        Why::SourceRead => read_failed(),
        Why::Inflate => run.corrupt(item, "inflate"),
        Why::Size => run.corrupt(item, "size"),
    };
    // A deflated entry with a declared size but no stream yields nothing.
    if item.method == 8 && item.size > 0 && item.compressed_size == 0 {
        return Err(halt_of(Why::Size));
    }
    let mut cursor = if item.method == 8 && item.compressed_size > 0 {
        let inflater = inflater.get_or_insert_with(|| {
            #[cfg(test)]
            run.slot.knobs.inflaters.fetch_add(1, Ordering::SeqCst);
            Inflater::new(INFLATE_INPUT_BYTES)
        });
        Some(InflateCursor::new(inflater, run.source, &stopping, data_start, item.compressed_size))
    } else {
        None
    };
    // An empty entry never reaches the piece callback: its stream, if any, must
    // end without yielding a byte.
    if item.size == 0 {
        if let Some(cursor) = cursor.as_mut() {
            cursor.finish().map_err(halt_of)?;
        }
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
            let last = done + want as u64 == item.size;
            if let Some(cursor) = cursor.as_mut() {
                // The stream end is checked before the CRC and both before the
                // last piece is handed back.
                let inflated = cursor.fill(&mut out[..want]).and_then(|()| if last { cursor.finish() } else { Ok(()) });
                if let Err(reason) = inflated {
                    why = Some(reason);
                    return Err("the compressed body failed".to_string());
                }
            } else {
                match read_full_at(run.source, data_start + done, &mut out[..want]) {
                    Ok(count) if count == want => {}
                    Err(error) if is_sealed_auth(&error) => {
                        why = Some(Why::SealedAuth);
                        return Err("a sealed chunk failed authentication".to_string());
                    }
                    _ => {
                        why = Some(Why::SourceRead);
                        return Err("the source read failed".to_string());
                    }
                }
            }
            hasher.update(&out[..want]);
            // The last piece is compared before it is handed back, so a body that
            // fails its CRC never gets its final name.
            if last && hasher.clone().finalize() != item.crc {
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
            Some(why) => halt_of(why),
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
        // Built by the first deflated entry this worker copies.
        let mut inflater: Option<Inflater> = None;
        loop {
            if run.stop.load(Ordering::SeqCst) {
                return;
            }
            let Some(&(_, start, end)) = runs.get(next.fetch_add(1, Ordering::SeqCst)) else {
                return;
            };
            for &index in &order[start as usize..end as usize] {
                if let Err(halt) = process_entry(run, &mut buffer, &mut inflater, index as usize) {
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
        refuse_job(job, None, "badPlan");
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
        // Every early return below drops this clone inside the lock, so a refused job's sealed source (and its key)
        // is gone when the call returns, not when this frame unwinds.
        let job = match startable(&mut guard, token, expect) {
            Ok(job) => job,
            Err(code) => {
                drop(source);
                return Err(code);
            }
        };
        let Some(mut held) = ClaimGuard::take(claim) else {
            drop(source);
            return Err("busy".to_string());
        };
        if other_busy() {
            drop(source);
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
            drop(source);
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

/// Unseals the opened job of a sealed file: the page's key and its expectations of the header (`chunk`, `header_len`,
/// `plain_size`) are checked against the header the source holds, and on success the job's source becomes the decrypting
/// one. One try per job, before any plan page. A refusal ends the job (`refused`, no source, no key); only `noJob` and
/// `badState` leave it as it was. The key is wiped on every path, including a panic (answered `internal`).
pub(crate) fn unseal_core(
    slot: &Slot,
    job: &str,
    key_b64: &str,
    chunk: u64,
    header_len: u64,
    plain_size: u64,
) -> Result<Value, String> {
    let token = parse_token(job).ok_or_else(|| "noJob".to_string())?;
    let source = {
        let mut guard = lock(&slot.inner);
        let job = match guard.as_mut() {
            Some(job) if job.token == token => job,
            _ => return Err("noJob".to_string()),
        };
        if job.state != State::Opened || job.envelope != Envelope::SealedLocked || job.unseal_tried || job.plan_last.is_some() {
            return Err("badState".to_string());
        }
        job.unseal_tried = true;
        job.source.clone().ok_or_else(|| "badState".to_string())?
    };
    let built = catch_unwind(AssertUnwindSafe(|| unseal_open(slot, source, key_b64, chunk, header_len, plain_size)))
        .unwrap_or(Err("internal"));
    let mut guard = lock(&slot.inner);
    match built {
        Ok(sealed) => match guard.as_mut() {
            Some(job) if job.token == token && job.state == State::Opened && job.envelope == Envelope::SealedLocked => {
                job.source = Some(Arc::new(sealed));
                job.envelope = Envelope::SealedOpen;
                Ok(json!({ "sealed": true, "size": plain_size }))
            }
            Some(job) if job.token == token => {
                drop(sealed);
                Err("badState".to_string())
            }
            _ => {
                drop(sealed);
                Err("noJob".to_string())
            }
        },
        Err(code) => {
            if let Some(job) = guard.as_mut().filter(|job| job.token == token && job.state == State::Opened) {
                refuse_job(job, None, code);
            }
            Err(code.to_string())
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
/// The Android JNI readers are the callers; other targets never call it.
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
pub(crate) fn copied_bytes() -> i64 {
    slot().copied_bytes()
}

/// The sum of the queued sizes while the process slot is `copying`, else -1.
/// The Android JNI readers are the callers; other targets never call it.
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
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

/// Unseals the opened job of a sealed `.rtb` with the 32-byte payload key (base64) and the page's expectations of the
/// header: `{ sealed: true, size }`, `size` being the plaintext length. The key is wrapped before anything else touches
/// it. It must stay out of every log and error: Tauri's `tracing` feature records IPC bodies, so that feature stays off
/// for this command and for the export's key handoff.
#[tauri::command]
pub async fn native_rtb_restore_unseal(
    job: String,
    key: String,
    chunk_size: u64,
    header_len: u64,
    plain_size: u64,
) -> Result<Value, String> {
    let key = Zeroizing::new(key);
    tauri::async_runtime::spawn_blocking(move || unseal_core(slot(), &job, &key, chunk_size, header_len, plain_size))
        .await
        .map_err(|_| "internal".to_string())?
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
    use crate::rtb_native::sealed_vectors::{EV, HEADER_HEX, KEY_HEX};
    use crate::rtb_native::{seal_for_tests, wipe_probe};
    use base64::{engine::general_purpose, Engine as _};
    use sha2::{Digest, Sha256};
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
            ("unsupported", Box::new(|i| i.method = 12)),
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
        bad.method = 93;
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
            .install(Arc::new(made.handle()), 4, scratch.path(), Stamp { len: 4, modified: None }, Envelope::Plain)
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
        bad.method = 93;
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
    // The copy: deflated entries
    // -----------------------------------------------------------------------

    /// Raw deflate by `miniz_oxide`, the zlib family that zip tools use.
    fn deflate_of(body: &[u8]) -> Vec<u8> {
        miniz_oxide::deflate::compress_to_vec(body, 6)
    }

    /// Raw deflate made of stored blocks only: no Huffman coding, so it does not
    /// depend on any encoder or on the decoder under test.
    fn stored_stream(body: &[u8]) -> Vec<u8> {
        if body.is_empty() {
            return vec![1, 0, 0, 0xff, 0xff];
        }
        let mut out = Vec::new();
        let count = body.chunks(65535).count();
        for (n, chunk) in body.chunks(65535).enumerate() {
            out.push(u8::from(n + 1 == count));
            out.extend_from_slice(&(chunk.len() as u16).to_le_bytes());
            out.extend_from_slice(&(!(chunk.len() as u16)).to_le_bytes());
            out.extend_from_slice(chunk);
        }
        out
    }

    /// A fixed-Huffman deflate writer, so a test can place a literal or a match
    /// exactly where it needs one.
    struct Bits {
        out: Vec<u8>,
        acc: u32,
        n: u32,
    }

    impl Bits {
        /// A writer that has written the header of one final fixed-Huffman block.
        fn new() -> Bits {
            let mut bits = Bits { out: Vec::new(), acc: 0, n: 0 };
            bits.put(1, 1);
            bits.put(1, 2);
            bits
        }

        /// `count` bits of `value`, least significant first.
        fn put(&mut self, value: u32, count: u32) {
            for i in 0..count {
                self.acc |= ((value >> i) & 1) << self.n;
                self.n += 1;
                if self.n == 8 {
                    self.out.push(self.acc as u8);
                    self.acc = 0;
                    self.n = 0;
                }
            }
        }

        /// A Huffman code, most significant bit first.
        fn code(&mut self, code: u32, len: u32) {
            for i in (0..len).rev() {
                self.put((code >> i) & 1, 1);
            }
        }

        fn lit(&mut self, value: u8) {
            if value < 144 {
                self.code(0x30 + u32::from(value), 8);
            } else {
                self.code(0x190 + u32::from(value) - 144, 9);
            }
        }

        /// A match of length 258 at a distance of 24577 to 32768.
        fn far258(&mut self, dist: u32) {
            self.code(0xC5, 8);
            self.code(29, 5);
            self.put(dist - 24577, 13);
        }

        /// A match of length 258 at distance 1.
        fn near258(&mut self) {
            self.code(0xC5, 8);
            self.code(0, 5);
        }

        /// A match of length 3 at distance 1.
        fn near3(&mut self) {
            self.code(1, 7);
            self.code(0, 5);
        }

        fn end_block(&mut self) {
            self.code(0, 7);
        }

        fn bytes(mut self) -> Vec<u8> {
            if self.n > 0 {
                self.out.push(self.acc as u8);
            }
            self.out
        }
    }

    /// Literals `0..lits`, then `matches` far matches at `dist`, then the end of
    /// the block; with the bytes a conforming decoder yields, or `None` when a
    /// match reaches before the stream's start.
    fn crafted(lits: usize, dist: usize, matches: usize) -> (Vec<u8>, Option<Vec<u8>>) {
        let mut bits = Bits::new();
        let mut plain = Vec::new();
        for n in 0..lits {
            bits.lit((n % 251) as u8);
            plain.push((n % 251) as u8);
        }
        let mut valid = true;
        for _ in 0..matches {
            bits.far258(dist as u32);
            if dist > plain.len() {
                valid = false;
                break;
            }
            for _ in 0..258 {
                plain.push(plain[plain.len() - dist]);
            }
        }
        bits.end_block();
        (bits.bytes(), valid.then_some(plain))
    }

    /// One zero literal and `matches` matches of length 258 at distance 1: each
    /// 13 bits of stream yield 258 bytes, the shape of a decompression bomb.
    fn bomb(matches: usize) -> Vec<u8> {
        let mut bits = Bits::new();
        bits.lit(0);
        for _ in 0..matches {
            bits.near258();
        }
        bits.end_block();
        bits.bytes()
    }

    /// Fixed-Huffman deflate of 50 lines of `risu tanium restore\n`, written by
    /// fflate 0.8.3 `deflateSync` at level 6 (the producer of the page's own
    /// `repackRtb`).
    const FFLATE_VECTOR: &str = "2bca2c2e552849cccb2ccd55284a2d2ec92f4ae51a151b151b151b5e6200";

    fn fflate_plain() -> Vec<u8> {
        b"risu tanium restore\n".repeat(50)
    }

    /// Pseudo-random bytes that no deflate encoder shrinks.
    fn noise(seed: u64, len: usize) -> Vec<u8> {
        let mut state = seed | 1;
        (0..len)
            .map(|_| {
                state ^= state << 13;
                state ^= state >> 7;
                state ^= state << 17;
                (state >> 24) as u8
            })
            .collect()
    }

    impl Container {
        /// An entry whose body is the deflate `stream`. The plan item, the local
        /// header (method 8) and the descriptor record all say that it inflates to
        /// `size` bytes of CRC `crc`; the compressed extent is the whole stream.
        fn add_stream(&mut self, key: &str, stream: &[u8], size: u64, crc: u32, form: Form, group: u32) -> usize {
            let index = self.add_form(key, stream, form, group);
            let at = self.items[index].offset as usize;
            self.bytes[at + 8..at + 10].copy_from_slice(&8u16.to_le_bytes());
            match form {
                Form::Local => {
                    self.bytes[at + 14..at + 18].copy_from_slice(&crc.to_le_bytes());
                    self.bytes[at + 22..at + 26].copy_from_slice(&(size as u32).to_le_bytes());
                }
                Form::Descriptor => {
                    let record = self.items[index].limit as usize - 24;
                    self.bytes[record + 4..record + 8].copy_from_slice(&crc.to_le_bytes());
                    self.bytes[record + 16..record + 24].copy_from_slice(&size.to_le_bytes());
                }
            }
            let item = &mut self.items[index];
            item.method = 8;
            item.size = size;
            item.crc = crc;
            index
        }

        /// A deflated entry of the plain bytes `plain`, compressed by `miniz_oxide`.
        fn add_deflated(&mut self, key: &str, plain: &[u8], form: Form, group: u32) -> usize {
            self.add_stream(key, &deflate_of(plain), plain.len() as u64, crc32fast::hash(plain), form, group)
        }

        /// A deflated entry of `plain` whose stream is the `stream` of another producer.
        fn add_produced(&mut self, key: &str, stream: &[u8], plain: &[u8], form: Form, group: u32) -> usize {
            self.add_stream(key, stream, plain.len() as u64, crc32fast::hash(plain), form, group)
        }
    }

    /// Remembers the highest source offset a read started at.
    fn track_reads(made: &Made) -> Arc<AtomicU64> {
        let highest = Arc::new(AtomicU64::new(0));
        let seen = highest.clone();
        *lock(&made.shared.on_read) = Some(Arc::new(move |at| {
            seen.fetch_max(at, Ordering::SeqCst);
        }));
        highest
    }

    fn why_name(why: Why) -> &'static str {
        match why {
            Why::Stop => "stop",
            Why::SourceRead => "sourceRead",
            Why::Crc => "crc",
            Why::SealedAuth => "sealedAuth",
            Why::Inflate => "inflate",
            Why::Size => "size",
        }
    }

    /// Runs the cursor over `stream` as the copy does: pieces of `piece` bytes of
    /// the declared `size`, then the end check. `Err` names the refusal.
    fn inflate_through(inflater: &mut Inflater, stream: &[u8], size: usize, piece: usize) -> Result<Vec<u8>, &'static str> {
        let made = Made::new(stream.to_vec());
        let source = made.handle();
        let stopping = || false;
        let mut cursor = InflateCursor::new(inflater, &source, &stopping, 0, stream.len() as u64);
        let mut out = vec![0u8; size];
        let mut done = 0;
        while done < size {
            let want = (size - done).min(piece);
            cursor.fill(&mut out[done..done + want]).map_err(why_name)?;
            done += want;
        }
        cursor.finish().map_err(why_name)?;
        Ok(out)
    }

    #[test]
    fn nr_def_r0_ingest_takes_stored_and_deflated_and_refuses_the_rest() {
        let scratch = Scratch::new("def-ingest");
        let claim = AssetClaim::new();
        let cases: Vec<(Result<(), &str>, Box<dyn Fn(&mut RestoreItem)>)> = vec![
            (Ok(()), Box::new(|i| i.method = 8)),
            (Ok(()), Box::new(|i| {
                i.method = 8;
                i.compressed_size = 1;
                i.size = 1_000_000;
            })),
            (Ok(()), Box::new(|i| {
                i.method = 8;
                i.mode = 1;
            })),
            (Err("unsupported"), Box::new(|i| i.method = 12)),
            (Err("unsupported"), Box::new(|i| i.method = 93)),
            (Err("badItem"), Box::new(|i| i.compressed_size = i.size + 1)),
            (Err("badItem"), Box::new(|i| i.compressed_size = i.size - 1)),
            (Err("badItem"), Box::new(|i| i.mode = 2)),
            (Err("badItem"), Box::new(|i| {
                i.method = 8;
                i.mode = 2;
            })),
        ];
        for (outcome, change) in cases {
            let slot = Slot::new();
            let token = planned_job(&slot, &claim, &scratch.path());
            let mut changed = item(0, "assets/a", 10);
            change(&mut changed);
            match outcome {
                Ok(()) => assert_eq!(slot.plan(&token, vec![changed]).unwrap()["accepted"], 1),
                Err(code) => {
                    assert_eq!(slot.plan(&token, vec![changed]).unwrap_err(), code);
                    assert_eq!(state_of(&slot), "refused");
                }
            }
        }
    }

    #[test]
    fn nr_def_r1_deflated_assets_restore_byte_for_byte_from_every_producer() {
        const MIB: usize = 1024 * 1024;
        let text = fflate_plain();
        let fflate = hex_bytes(FFLATE_VECTOR);
        let one = body_of(5, 1);
        let small = body_of(6, 100);
        let under = body_of(7, 1000);
        let exact = body_of(8, MIB);
        let big = body_of(9, 3 * MIB + 17);
        let hard = noise(3, 300 * 1024);
        for workers in [Some(1u32), None] {
            let mut container = Container::new();
            let mut group = 0;
            let mut want: Vec<(String, Vec<u8>)> = Vec::new();
            let mut forms = [Form::Local, Form::Descriptor].into_iter().cycle();
            let mut add = |container: &mut Container, name: &str, stream: Vec<u8>, plain: &[u8]| {
                let key = format!("assets/{}", name);
                container.add_produced(&key, &stream, plain, forms.next().unwrap(), group);
                group += 1;
                want.push((key, plain.to_vec()));
            };
            for (name, plain) in [("one", &one), ("small", &small), ("under", &under), ("exact", &exact), ("big", &big), ("hard", &hard)] {
                add(&mut container, &format!("miniz-{}", name), deflate_of(plain), plain);
            }
            for (name, plain) in [("one", &one), ("small", &small), ("hard", &hard)] {
                add(&mut container, &format!("stored-{}", name), stored_stream(plain), plain);
            }
            add(&mut container, "fflate", fflate.clone(), &text);
            add(&mut container, "empty-stored", stored_stream(b""), b"");
            let count = container.items.len() as u64;
            let rig = Rig::new(container);
            let status = rig.run(workers);
            assert_eq!(status["state"], "done", "{}", status);
            assert_eq!(status["counts"]["written"], count);
            assert_eq!(status["bytes"], status["plannedBytes"], "progress counts the uncompressed bytes");
            for (key, plain) in &want {
                assert!(rig.file(key).as_deref() == Some(plain.as_slice()), "{} (workers {:?})", key, workers);
            }
            assert!(rig.temps().is_empty());
        }
    }

    #[test]
    fn nr_def_r2_a_worker_resets_the_decoder_and_window_for_every_entry() {
        let first = body_of(1, 200 * 1024);
        let second = noise(4, 90 * 1024);
        let third = body_of(3, 5000);
        let mut container = Container::new();
        container.add_deflated("assets/d1", &first, Form::Local, 0);
        container.add_deflated("assets/d2", &second, Form::Descriptor, 1);
        container.add("assets/s", &body_of(4, 3000));
        container.add_deflated("assets/d3", &third, Form::Local, 3);
        container.add_deflated("assets/d4", &first, Form::Local, 4);
        let rig = Rig::new(container);
        let status = rig.run(Some(1));
        assert_eq!(status["state"], "done", "{}", status);
        assert!(rig.file("assets/d1").unwrap() == first);
        assert!(rig.file("assets/d2").unwrap() == second);
        assert_eq!(rig.file("assets/s").unwrap(), body_of(4, 3000));
        assert_eq!(rig.file("assets/d3").unwrap(), third);
        assert!(rig.file("assets/d4").unwrap() == first);
    }

    #[test]
    fn nr_def_r3_bytes_after_the_end_of_the_stream_are_ignored_and_not_refilled() {
        // Trailing bytes inside the compressed extent are ignored.
        let plain = body_of(1, 5000);
        let mut stream = deflate_of(&plain);
        stream.extend_from_slice(&[0xab; 100]);
        let mut container = Container::new();
        container.add_stream("assets/t", &stream, plain.len() as u64, crc32fast::hash(&plain), Form::Local, 0);
        let rig = Rig::new(container);
        assert_eq!(rig.run(Some(1))["state"], "done");
        assert_eq!(rig.file("assets/t").unwrap(), plain);

        // Past the stream's end nothing is read: after the one refill that holds
        // it, the source is not asked for another, even with 200 KiB of tail.
        let plain = body_of(2, 5000);
        let mut stream = deflate_of(&plain);
        stream.extend_from_slice(&[0xab; 200 * 1024]);
        let mut container = Container::new();
        container.add_stream("assets/t", &stream, plain.len() as u64, crc32fast::hash(&plain), Form::Local, 0);
        let start = container.data_start(0);
        let rig = Rig::new(container);
        let highest = track_reads(&rig.made);
        assert_eq!(rig.run(Some(1))["state"], "done");
        assert_eq!(rig.file("assets/t").unwrap(), plain);
        assert!(highest.load(Ordering::SeqCst) < start + INFLATE_INPUT_BYTES as u64, "a refill read past the end of the stream");
    }

    #[test]
    fn nr_def_r3b_a_stream_that_ended_before_the_declared_size_reads_no_more_input() {
        // 65531 stored bytes make a stream of exactly one input refill. Declared
        // one byte larger, the stream has ended by the last piece, which must
        // answer "size" without asking the source for the bytes behind it.
        let plain = noise(5, INFLATE_INPUT_BYTES - 5);
        let stream = stored_stream(&plain);
        assert_eq!(stream.len(), INFLATE_INPUT_BYTES);
        let mut tail = stream.clone();
        tail.extend_from_slice(&[0xcd; 100 * 1024]);
        let mut container = Container::new();
        container.add_stream("assets/t", &tail, plain.len() as u64 + 1, 0, Form::Local, 0);
        let start = container.data_start(0);
        let rig = Rig::new(container);
        let highest = track_reads(&rig.made);
        let status = rig.run(Some(1));
        assert_ended(&status, "corrupt", "corrupt", Some("size"));
        assert!(highest.load(Ordering::SeqCst) < start + INFLATE_INPUT_BYTES as u64, "a refill read past the end of the stream");
        assert!(rig.file("assets/t").is_none());
        assert!(rig.temps().is_empty());
    }

    #[test]
    fn nr_def_r4_a_damaged_stream_is_corrupt_inflate_and_names_no_file() {
        let plain = body_of(1, 4000);
        let stream = deflate_of(&plain);
        let crc = crc32fast::hash(&plain);
        let size = plain.len() as u64;
        // A conforming-looking end of the stream is missing: the output is all there.
        let mut bits = Bits::new();
        for n in 0..50u8 {
            bits.lit(n);
        }
        let no_end = bits.bytes();
        let no_end_plain: Vec<u8> = (0..50u8).collect();
        let cases: Vec<(&str, Vec<u8>, u64, u32)> = vec![
            ("garbage", vec![0xff; 40], size, crc),
            ("half the stream", stream[..stream.len() / 2].to_vec(), size, crc),
            ("last byte dropped", stream[..stream.len() - 1].to_vec(), size, crc),
            ("no end of block", no_end, 50, crc32fast::hash(&no_end_plain)),
        ];
        for (name, bad, size, crc) in cases {
            let mut container = Container::new();
            container.add("assets/a", &body_of(1, 10));
            container.add_stream("assets/b", &bad, size, crc, Form::Local, 100);
            container.add("assets/c", &body_of(3, 10));
            let rig = Rig::new(container);
            rig.put("assets/b", b"old bytes");
            let status = rig.run(Some(1));
            assert_ended(&status, "corrupt", "corrupt", Some("inflate"));
            assert_eq!(status["failure"]["entry"], 1, "{}", name);
            assert_eq!(rig.file("assets/a").unwrap(), body_of(1, 10));
            assert_eq!(rig.file("assets/b").unwrap(), b"old bytes", "{}", name);
            assert!(rig.file("assets/c").is_none());
            assert!(rig.temps().is_empty());
            assert_eq!(rig.ops.renames().len(), 1, "{}: only the good entry was renamed", name);
        }
    }

    #[test]
    fn nr_def_r5_a_stream_that_yields_more_or_less_than_declared_is_corrupt_size() {
        let plain = body_of(1, 4000);
        let stream = deflate_of(&plain);
        let size = plain.len() as u64;
        let mut rows: Vec<(String, Vec<u8>, u64, u32)> = vec![
            ("size - 1".to_string(), stream.clone(), size - 1, crc32fast::hash(&plain[..plain.len() - 1])),
            ("size + 1".to_string(), stream.clone(), size + 1, 0),
        ];
        let bomb_stream = bomb(600_000);
        for declared in [1000u64, 3 * 1024 * 1024] {
            rows.push((format!("bomb for {}", declared), bomb_stream.clone(), declared, crc32fast::hash(&vec![0u8; declared as usize])));
        }
        for (name, bad, declared, crc) in rows {
            let mut container = Container::new();
            container.add_stream("assets/b", &bad, declared, crc, Form::Local, 0);
            let start = container.data_start(0);
            let rig = Rig::new(container);
            rig.put("assets/b", b"old bytes");
            let highest = track_reads(&rig.made);
            let status = rig.run(Some(1));
            assert_ended(&status, "corrupt", "corrupt", Some("size"));
            assert_eq!(rig.file("assets/b").unwrap(), b"old bytes", "{}", name);
            assert!(rig.temps().is_empty(), "{}", name);
            assert!(rig.ops.renames().is_empty(), "{}: no rename", name);
            if name.starts_with("bomb") {
                assert!(
                    highest.load(Ordering::SeqCst) < start + 2 * INFLATE_INPUT_BYTES as u64,
                    "{}: reads went past the second refill",
                    name
                );
            }
        }
    }

    #[test]
    fn nr_def_r6_a_bad_crc_of_a_deflated_body_never_gets_its_final_name() {
        const BIG: usize = 3 * 1024 * 1024;
        for len in [100usize, BIG] {
            let plain = body_of(2, len);
            let mut container = Container::new();
            container.add("assets/a", &body_of(1, 10));
            container.add_stream("assets/b", &deflate_of(&plain), len as u64, crc32fast::hash(&plain) ^ 1, Form::Local, 100);
            let rig = Rig::new(container);
            rig.put("assets/b", b"old bytes");
            let status = rig.run(Some(1));
            assert_ended(&status, "corrupt", "corrupt", Some("crc"));
            assert_eq!(rig.file("assets/b").unwrap(), b"old bytes");
            assert!(rig.temps().is_empty());
            assert_eq!(rig.ops.renames().len(), 1);
        }
    }

    #[test]
    fn nr_def_r7_a_distance_before_the_start_of_the_stream_is_corrupt_inflate() {
        // Length 3 at distance 1 with no literal before it; the CRC is the one of
        // the zeros a zero-filled window would produce.
        let mut bits = Bits::new();
        bits.near3();
        bits.end_block();
        let before_start = bits.bytes();
        let zeros_crc = crc32fast::hash(&[0u8; 3]);
        let mut container = Container::new();
        container.add_stream("assets/z", &before_start, 3, zeros_crc, Form::Local, 0);
        let rig = Rig::new(container);
        let status = rig.run(Some(1));
        assert_ended(&status, "corrupt", "corrupt", Some("inflate"));
        assert!(rig.file("assets/z").is_none());

        // Again after an entry that filled the window and the history of the
        // worker with other bytes: nothing of it is reachable.
        let first = noise(6, 100 * 1024);
        let mut container = Container::new();
        container.add_deflated("assets/first", &first, Form::Local, 0);
        container.add_stream("assets/z", &before_start, 3, zeros_crc, Form::Local, 1);
        let rig = Rig::new(container);
        let status = rig.run(Some(1));
        assert_ended(&status, "corrupt", "corrupt", Some("inflate"));
        assert_eq!(status["failure"]["entry"], 1);
        assert!(rig.file("assets/first").unwrap() == first);
        assert!(rig.file("assets/z").is_none());
    }

    #[test]
    fn nr_def_r8_empty_extents_follow_the_page() {
        let mut one_literal = Bits::new();
        one_literal.lit(b'x');
        one_literal.end_block();
        let one_literal = one_literal.bytes();
        // (name, stream, declared size, expected state, expected detail)
        let rows: Vec<(&str, Vec<u8>, u64, &str, Option<&str>)> = vec![
            ("no stream, size 5", vec![], 5, "corrupt", Some("size")),
            ("no stream, size 0", vec![], 0, "done", None),
            ("empty final block", vec![0x03, 0x00], 0, "done", None),
            ("empty stored block", vec![1, 0, 0, 0xff, 0xff], 0, "done", None),
            ("one byte of output, size 0", one_literal, 0, "corrupt", Some("size")),
            ("garbage, size 0", vec![0xff; 8], 0, "corrupt", Some("inflate")),
            ("truncated, size 0", vec![0x00], 0, "corrupt", Some("inflate")),
        ];
        for (name, stream, size, state, detail) in rows {
            let mut container = Container::new();
            container.add_stream("assets/e", &stream, size, 0, Form::Local, 0);
            let rig = Rig::new(container);
            rig.put("assets/e", b"old");
            let status = rig.run(Some(1));
            assert_eq!(status["state"], state, "{}: {}", name, status);
            match detail {
                Some(detail) => {
                    assert_ended(&status, "corrupt", "corrupt", Some(detail));
                    assert_eq!(rig.ops.total(), 0, "{}: no file operation ran", name);
                    assert_eq!(rig.file("assets/e").unwrap(), b"old", "{}", name);
                }
                None => assert_eq!(rig.file("assets/e").unwrap(), Vec::<u8>::new(), "{}", name),
            }
        }
    }

    #[test]
    fn nr_def_r8b_a_present_target_is_skipped_before_an_empty_extent_is_judged() {
        // Mode 1 and a target that holds the declared bytes: the entry is not
        // read, as for a stored entry.
        let mut container = Container::new();
        container.add_stream("assets/e", &[0xff; 4], 0, 0, Form::Local, 0);
        container.add_stream("assets/f", &[], 5, crc32fast::hash(b"hello"), Form::Local, 1);
        for item in &mut container.items {
            item.mode = 1;
        }
        let rig = Rig::new(container);
        rig.put("assets/e", b"");
        rig.put("assets/f", b"hello");
        let status = rig.run(Some(1));
        assert_eq!(status["state"], "done", "{}", status);
        assert_eq!(status["counts"]["present"], 2);
        assert_eq!(rig.ops.total(), 0);
        assert_eq!(rig.file("assets/f").unwrap(), b"hello");

        // A target that does not hold them does not skip it.
        let mut container = Container::new();
        container.add_stream("assets/f", &[], 5, crc32fast::hash(b"hello"), Form::Local, 0);
        container.items[0].mode = 1;
        let rig = Rig::new(container);
        rig.put("assets/f", b"other");
        let status = rig.run(Some(1));
        assert_ended(&status, "corrupt", "corrupt", Some("size"));
        assert_eq!(rig.file("assets/f").unwrap(), b"other");
    }

    #[test]
    fn nr_def_r9_a_stop_is_seen_between_the_input_refills_of_one_piece() {
        // A 900 KiB incompressible body is one piece and about fourteen refills.
        let plain = noise(7, 900 * 1024);
        let mut container = Container::new();
        let a = container.add_produced("assets/a", &stored_stream(&plain), &plain, Form::Local, 0);
        let at = container.data_start(a) + INFLATE_INPUT_BYTES as u64;
        let rig = Rig::new(container);
        rig.plan();
        let park = park_at_read(&rig.made, at);
        rig.start(Some(1)).unwrap();
        park.wait_reached(1);
        rig.slot.abort(&rig.token).unwrap();
        park.allow_all();
        let status = rig.finish();
        assert_eq!(status["state"], "aborted", "{}", status);
        assert!(rig.file("assets/a").is_none());
        assert!(rig.temps().is_empty());
        assert_released(&rig);

        // And between the pieces of a larger one, at a refill after the first piece.
        let plain = noise(8, 3 * 1024 * 1024);
        let mut container = Container::new();
        let a = container.add_produced("assets/a", &stored_stream(&plain), &plain, Form::Local, 0);
        let at = container.data_start(a) + 20 * INFLATE_INPUT_BYTES as u64;
        let rig = Rig::new(container);
        rig.plan();
        let park = park_at_read(&rig.made, at);
        rig.start(Some(1)).unwrap();
        park.wait_reached(1);
        rig.slot.abort(&rig.token).unwrap();
        park.allow_all();
        let status = rig.finish();
        assert_eq!(status["state"], "aborted", "{}", status);
        assert!(rig.ops.appends() < 3, "appends {}", rig.ops.appends());
        assert!(rig.file("assets/a").is_none());
        assert!(rig.temps().is_empty());
    }

    #[test]
    fn nr_def_r10_a_source_that_shrinks_or_changes_under_a_stream_is_not_called_damage() {
        // The source ends inside the compressed extent.
        let plain = noise(9, 200 * 1024);
        let mut container = Container::new();
        let a = container.add_produced("assets/a", &stored_stream(&plain), &plain, Form::Local, 0);
        let trigger = container.data_start(a) + INFLATE_INPUT_BYTES as u64;
        let keep = container.data_start(a) + 150 * 1024;
        let rig = Rig::new(container);
        let shared = rig.made.shared.clone();
        on_read_once(&rig.made, trigger, move || lock(&shared.bytes).truncate(keep as usize));
        let status = rig.run(Some(1));
        assert_ended(&status, "sourceRead", "sourceRead", None);
        assert!(rig.file("assets/a").is_none());
        assert!(rig.temps().is_empty());

        // A damaged stream in a file that changed reports the change.
        for (bump_time, state) in [(true, "changed"), (false, "corrupt")] {
            let mut container = Container::new();
            container.add_stream("assets/a", &[0xff; 40], 20, 0, Form::Local, 0);
            let trigger = container.data_start(0);
            let rig = Rig::new(container);
            let shared = rig.made.shared.clone();
            on_read_once(&rig.made, trigger, move || {
                if bump_time {
                    lock(&shared.stamp).modified = Some(SystemTime::UNIX_EPOCH + Duration::from_secs(99));
                }
            });
            let status = rig.run(Some(1));
            assert_ended(&status, state, state, None);
            assert!(rig.file("assets/a").is_none());
        }
    }

    #[test]
    fn nr_def_r11_sealed_and_deflated_restores_and_a_failed_tag_is_sealed_auth() {
        let make = || {
            let mut container = Container::new();
            container.add_deflated("assets/a", &body_of(1, 3000), Form::Local, 0);
            container.add_deflated("assets/b", &noise(2, 4000), Form::Descriptor, 1);
            container.add("assets/c", &body_of(3, 500));
            container.add_deflated("assets/d", &body_of(4, 20_000), Form::Local, 3);
            container
        };
        for workers in [1u32, 4] {
            let (rig, plain) = sealed_rig(make(), 64);
            let status = run_sealed(&rig, 64, plain, workers);
            assert_eq!(status["state"], "done", "{}", status);
            assert_eq!(rig.file("assets/a").unwrap(), body_of(1, 3000));
            assert_eq!(rig.file("assets/b").unwrap(), noise(2, 4000));
            assert_eq!(rig.file("assets/c").unwrap(), body_of(3, 500));
            assert_eq!(rig.file("assets/d").unwrap(), body_of(4, 20_000));
        }
        // A flipped byte inside a compressed extent fails its chunk tag.
        let container = make();
        let at = container.data_start(1) + 10;
        let (rig, plain) = sealed_rig(container, 64);
        lock(&rig.made.shared.bytes)[(chunk_start(64, at) + at % 64) as usize] ^= 0x01;
        let status = run_sealed(&rig, 64, plain, 1);
        assert_ended(&status, "corrupt", "corrupt", Some("sealed-auth"));
        assert_eq!(status["failure"]["entry"], 1);
        assert_eq!(rig.file("assets/a").unwrap(), body_of(1, 3000));
        assert!(rig.file("assets/b").is_none());
        assert!(rig.temps().is_empty());
    }

    #[test]
    fn nr_def_r12_a_worker_builds_at_most_one_inflater_and_a_stored_plan_none() {
        let built = |rig: &Rig| rig.slot.knobs.inflaters.load(Ordering::SeqCst);
        let rig = Rig::new(simple_container(5));
        assert_eq!(rig.run(Some(4))["state"], "done");
        assert_eq!(built(&rig), 0, "a stored-only plan builds no inflater");

        let mut container = Container::new();
        for n in 0..6u32 {
            container.add_deflated(&format!("assets/d{}", n), &body_of(n as u8, 3000 + n as usize), Form::Local, n);
        }
        container.add_deflated("assets/e", b"", Form::Local, 6);
        let rig = Rig::new(container.clone());
        assert_eq!(rig.run(Some(1))["state"], "done");
        assert_eq!(built(&rig), 1, "one worker, one inflater for all entries");

        let rig = Rig::new(container);
        assert_eq!(rig.run(Some(4))["state"], "done");
        assert!((1..=4).contains(&built(&rig)), "built {}", built(&rig));

        // An empty extent builds none.
        let mut container = Container::new();
        container.add_stream("assets/e", &[], 0, 0, Form::Local, 0);
        let rig = Rig::new(container);
        assert_eq!(rig.run(Some(1))["state"], "done");
        assert_eq!(built(&rig), 0);
    }

    #[test]
    fn nr_def_r13_the_cursor_equals_the_body_for_every_feed_and_piece_size() {
        let mid = noise(10, 100 * 1024 + 3);
        let mut mixed = body_of(11, 3 * 1024 * 1024 + 17);
        for (n, byte) in noise(12, 40_000).into_iter().enumerate() {
            mixed[n * 70 + 3] = byte;
        }
        // The one-byte feed runs on a body of about 100 KiB that crosses the
        // window switch and wraps; the larger feeds run on the 3 MiB body.
        for (feed, piece, plain) in [
            (1usize, 1000usize, &mid),
            (1, 1 << 20, &mid),
            (7, 1000, &mixed),
            (7, 1 << 20, &mixed),
            (4096, 1000, &mixed),
            (4096, 1 << 20, &mixed),
            (INFLATE_INPUT_BYTES, 1 << 20, &mixed),
        ] {
            for stream in [deflate_of(plain), stored_stream(plain)] {
                let mut inflater = Inflater::new(feed);
                let out = inflate_through(&mut inflater, &stream, plain.len(), piece).unwrap();
                assert!(out == *plain, "feed {} piece {}", feed, piece);
                // The same inflater serves the next stream.
                let again = inflate_through(&mut inflater, &stream, plain.len(), piece).unwrap();
                assert!(again == *plain, "second run, feed {} piece {}", feed, piece);
            }
        }
    }

    #[test]
    fn nr_def_r13b_the_window_switch_keeps_the_refusal_of_a_distance_before_the_start() {
        // (literals, distance, matches of 258): the first window does not wrap, the
        // following ones do. A distance that reaches before the stream's start is
        // refused up to the byte; one that reaches exactly to it is not.
        let rows: [(usize, usize, usize); 7] = [
            (32767, 32767, 3),
            (32767, 32768, 1),
            (32768, 32768, 1),
            (32768, 32768, 300),
            (40000, 32768, 5),
            (100, 24577, 1),
            (24577, 24577, 200),
        ];
        for (lits, dist, matches) in rows {
            let (stream, plain) = crafted(lits, dist, matches);
            for feed in [1usize, 7, 4096, INFLATE_INPUT_BYTES] {
                for piece in [1000usize, 1 << 20] {
                    // A dirty window must change nothing: the same inflater has just decoded other bytes.
                    let mut inflater = Inflater::new(feed);
                    let noisy = noise(13, 70_000);
                    inflate_through(&mut inflater, &stored_stream(&noisy), noisy.len(), piece).unwrap();
                    let size = plain.as_ref().map_or(lits + 258, Vec::len);
                    let result = inflate_through(&mut inflater, &stream, size, piece);
                    match &plain {
                        Some(plain) => {
                            assert!(result.as_ref().map(|out| out == plain).unwrap_or(false), "{:?} feed {} piece {}", (lits, dist, matches), feed, piece)
                        }
                        None => assert_eq!(result.unwrap_err(), "inflate", "{:?} feed {} piece {}", (lits, dist, matches), feed, piece),
                    }
                }
            }
        }
    }

    #[test]
    fn nr_def_r13c_the_cursor_refuses_a_bomb_after_the_first_extra_byte() {
        let stream = bomb(600_000);
        let mut inflater = Inflater::new(INFLATE_INPUT_BYTES);
        assert_eq!(inflate_through(&mut inflater, &stream, 1000, 1 << 20).unwrap_err(), "size");
        assert_eq!(inflate_through(&mut inflater, &stream, 3 * 1024 * 1024, 1 << 20).unwrap_err(), "size");
        // The exact size is not a bomb.
        let small = bomb(1000);
        let out = inflate_through(&mut inflater, &small, 1 + 1000 * 258, 1 << 20).unwrap();
        assert!(out.iter().all(|byte| *byte == 0) && out.len() == 1 + 1000 * 258);
    }

    #[test]
    fn nr_def_r14_mode_1_skips_a_deflated_target_that_holds_and_rewrites_one_that_does_not() {
        let plain = body_of(3, 5000);
        let mut container = Container::new();
        container.add_deflated("assets/a", &plain, Form::Local, 0);
        container.add_deflated("assets/b", &plain, Form::Local, 1);
        for item in &mut container.items {
            item.mode = 1;
        }
        let rig = Rig::new(container);
        rig.put("assets/a", &plain);
        rig.put("assets/b", b"different");
        let status = rig.run(Some(1));
        assert_eq!(status["state"], "done", "{}", status);
        assert_eq!(status["counts"]["present"], 1);
        assert_eq!(status["counts"]["written"], 1);
        assert_eq!(rig.file("assets/b").unwrap(), plain);
        assert_eq!(rig.ops.creates(), 1, "the present target is not written");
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
                native_rtb_restore_unseal,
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
    // Sealed sources
    // -----------------------------------------------------------------------

    const SEALED_GOLDEN: &[u8] =
        include_bytes!(concat!(env!("CARGO_MANIFEST_DIR"), "/../src/ts/drive/tests/rtbGoldens/v1-sealed-small.rtb"));
    const SEALED_GOLDEN_PLAIN: &[u8] =
        include_bytes!(concat!(env!("CARGO_MANIFEST_DIR"), "/../src/ts/drive/tests/rtbGoldens/v1-sealed-small.plain.rtb"));
    const SEALED_GOLDEN_JSON: &str =
        include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/../src/ts/drive/tests/rtbGoldens/native-rtb/restore-sealed-golden5.json"));
    /// A payload key for the sealed twins; distinctive so a leak is found by value.
    const TWIN_KEY: [u8; 32] = [
        0x91, 0x2e, 0x7c, 0xd4, 0x38, 0xa5, 0x6b, 0xf0, 0x1d, 0xc9, 0x84, 0x53, 0xe2, 0x0a, 0x77, 0xb6, 0x4f, 0x9c, 0x25, 0xd1,
        0x68, 0xee, 0x13, 0xaa, 0x5d, 0xc7, 0x3b, 0x80, 0xf9, 0x42, 0x16, 0xbd,
    ];
    const OTHER_KEY: [u8; 32] = [0x17; 32];
    const TWIN_HEADER_LEN: u64 = 168;

    fn hex_bytes(text: &str) -> Vec<u8> {
        (0..text.len() / 2).map(|i| u8::from_str_radix(&text[2 * i..2 * i + 2], 16).unwrap()).collect()
    }

    fn hex_text(bytes: &[u8]) -> String {
        bytes.iter().map(|byte| format!("{:02x}", byte)).collect()
    }

    fn b64(bytes: &[u8]) -> String {
        general_purpose::STANDARD.encode(bytes)
    }

    fn sealed_plain(len: usize) -> Vec<u8> {
        (0..len).map(|i| (i & 0xff) as u8).collect()
    }

    /// A tag no other test's wipe records carry.
    fn fresh_tag() -> u64 {
        static NEXT: AtomicU64 = AtomicU64::new(0x5ea1_0000_0000);
        NEXT.fetch_add(1, Ordering::SeqCst)
    }

    /// The `seal-key` wipe records of one tag: whether each wiped copy read all zero.
    fn seal_key_records(tag: u64) -> Vec<bool> {
        wipe_probe::records(tag).iter().filter(|record| record.what == "seal-key").map(|record| record.zero).collect()
    }

    fn assert_key_wiped(tag: u64) {
        assert_eq!(seal_key_records(tag), vec![true], "exactly one wiped seal key");
    }

    /// A 168-byte header the unseal accepts for `chunk`; the rest of the slot area is zero (the unseal reads only the
    /// fixed part).
    fn twin_header(chunk: u32) -> Vec<u8> {
        let mut header = vec![0u8; TWIN_HEADER_LEN as usize];
        header[..8].copy_from_slice(&SEAL_MAGIC);
        header[8] = 1;
        header[12] = 1;
        header[16..20].copy_from_slice(&chunk.to_le_bytes());
        header[36..40].copy_from_slice(&(TWIN_HEADER_LEN as u32).to_le_bytes());
        header
    }

    /// The offset in the sealed stream where the chunk holding plaintext offset `plain_at` starts.
    fn chunk_start(chunk: u64, plain_at: u64) -> u64 {
        TWIN_HEADER_LEN + (plain_at / chunk) * (chunk + SEAL_TAG)
    }

    /// A job over `container` sealed by the native sealer; the plan items stay the plaintext container's.
    fn sealed_rig(container: Container, chunk: usize) -> (Rig, u64) {
        let plain_len = container.bytes.len() as u64;
        let sealed = seal_for_tests(&TWIN_KEY, &twin_header(chunk as u32), chunk, &container.bytes);
        (Rig::new(Container { bytes: sealed, items: container.items }), plain_len)
    }

    fn unseal_rig(rig: &Rig, key: &[u8], chunk: u64, plain: u64) -> Result<Value, String> {
        unseal_core(&rig.slot, &rig.token, &b64(key), chunk, TWIN_HEADER_LEN, plain)
    }

    /// Unseals with the twin key, plans, runs and waits.
    fn run_sealed(rig: &Rig, chunk: u64, plain: u64, workers: u32) -> Value {
        unseal_rig(rig, &TWIN_KEY, chunk, plain).unwrap();
        rig.plan();
        rig.start(Some(workers)).unwrap();
        rig.finish()
    }

    fn three_assets() -> Container {
        let mut container = Container::new();
        container.add("assets/a", &body_of(1, 300));
        container.add("assets/b", &body_of(2, 1000));
        container.add("assets/c", &body_of(3, 500));
        container
    }

    fn source_gone(rig: &Rig) -> bool {
        read_job(&rig.slot, |job| job.source.is_none())
    }

    struct Golden5 {
        key: Vec<u8>,
        header_len: u64,
        chunk: u64,
        plain: u64,
        outer: u64,
    }

    fn golden5() -> Golden5 {
        let json: Value = serde_json::from_str(SEALED_GOLDEN_JSON).unwrap();
        Golden5 {
            key: hex_bytes(json["payloadKeyHex"].as_str().unwrap()),
            header_len: json["headerLen"].as_u64().unwrap(),
            chunk: json["chunkSize"].as_u64().unwrap(),
            plain: json["plaintextSize"].as_u64().unwrap(),
            outer: json["outerSize"].as_u64().unwrap(),
        }
    }

    fn golden_rig() -> (Rig, Vec<RestoreItem>, Golden5) {
        let golden = golden5();
        assert_eq!(SEALED_GOLDEN.len() as u64, golden.outer);
        assert_eq!(SEALED_GOLDEN_PLAIN.len() as u64, golden.plain);
        let items = golden_assets(SEALED_GOLDEN_PLAIN);
        let rig = Rig::new(Container { bytes: SEALED_GOLDEN.to_vec(), items: items.clone() });
        (rig, items, golden)
    }

    fn golden_unseal(rig: &Rig, golden: &Golden5) -> Result<Value, String> {
        unseal_core(&rig.slot, &rig.token, &b64(&golden.key), golden.chunk, golden.header_len, golden.plain)
    }

    #[test]
    fn nr_open_s_short_and_other_prefixes_open_plain_and_a_magic_is_locked() {
        for bytes in [vec![1u8; 4], vec![7u8; 7], b"PK\x03\x04and some more bytes".to_vec(), SEAL_MAGIC[..7].to_vec()] {
            let scratch = Scratch::new("open-s");
            let slot = Slot::new();
            let claim = AssetClaim::new();
            let made = Made::new(bytes);
            let token = open_job(&slot, &claim, &made, &scratch.path());
            assert_eq!(read_job(&slot, |job| job.envelope), Envelope::Plain);
            assert!(slot.plan(&token, vec![item(0, "assets/a", 1)]).is_ok());
        }
        // The magic and nothing else is a locked sealed source, whatever follows it.
        for bytes in [SEAL_MAGIC.to_vec(), [&SEAL_MAGIC[..], &[0u8; 30][..]].concat()] {
            let scratch = Scratch::new("open-s2");
            let slot = Slot::new();
            let claim = AssetClaim::new();
            let made = Made::new(bytes);
            let token = open_job(&slot, &claim, &made, &scratch.path());
            assert_eq!(read_job(&slot, |job| job.envelope), Envelope::SealedLocked);
            assert_eq!(slot.plan(&token, vec![item(0, "assets/a", 1)]).unwrap_err(), "unsupported");
            assert_eq!(state_of(&slot), "refused");
            assert!(made.dropped.load(Ordering::SeqCst), "a refused plan drops the source");
        }
        // Only a failed sniff read refuses the open.
        let scratch = Scratch::new("open-s3");
        let slot = Slot::new();
        let claim = AssetClaim::new();
        let made = Made::new(vec![9u8; 20]);
        *lock(&made.shared.fail_read_from) = Some(0);
        assert_eq!(open(&slot, &claim, &made, &scratch.path()).unwrap_err(), "open-failed");
        assert!(!slot.holds_job());
    }

    #[test]
    fn nr_seal_gold_golden_5_restores_byte_for_byte_with_one_and_four_workers() {
        for workers in [1u32, 4] {
            let (rig, items, golden) = golden_rig();
            let reply = golden_unseal(&rig, &golden).unwrap();
            assert_eq!(reply, json!({ "sealed": true, "size": golden.plain }));
            rig.plan();
            rig.start(Some(workers)).unwrap();
            let status = rig.finish();
            assert_eq!(status["state"], "done", "{}", status);
            assert_eq!(status["counts"]["written"], 2);
            assert_eq!(status["bytes"], status["plannedBytes"]);
            for item in &items {
                let at = item.offset as usize;
                let extra = usize::from(u16::from_le_bytes([SEALED_GOLDEN_PLAIN[at + 28], SEALED_GOLDEN_PLAIN[at + 29]]));
                let start = at + LOCAL_FIXED + usize::from(item.name_length) + extra;
                let body = &SEALED_GOLDEN_PLAIN[start..start + item.size as usize];
                assert_eq!(rig.file(&item.key).as_deref(), Some(body), "{} with {} workers", item.key, workers);
            }
            assert!(source_gone(&rig));
            assert!(rig.temps().is_empty());
        }
    }

    #[test]
    fn nr_seal_native_a_native_sealed_file_restores_with_entries_across_chunks() {
        let mut container = Container::new();
        for n in 0..6u8 {
            container.add(&format!("assets/n{}", n), &body_of(n, 4000 + 777 * usize::from(n)));
        }
        container.add_form("assets/desc", &body_of(8, 9000), Form::Descriptor, 99);
        let bodies: Vec<(String, Vec<u8>)> = (0..6u8)
            .map(|n| (format!("assets/n{}", n), body_of(n, 4000 + 777 * usize::from(n))))
            .chain([("assets/desc".to_string(), body_of(8, 9000))])
            .collect();
        let (rig, plain) = sealed_rig(container, 4096);
        let status = run_sealed(&rig, 4096, plain, 3);
        assert_eq!(status["state"], "done", "{}", status);
        for (key, body) in &bodies {
            assert_eq!(rig.file(key).as_ref(), Some(body), "{}", key);
        }
    }

    #[test]
    fn nr_seal_ev_the_native_sealer_equals_the_pinned_vectors_and_the_source_returns_the_plaintext() {
        let key: [u8; 32] = hex_bytes(KEY_HEX).try_into().unwrap();
        let header = hex_bytes(HEADER_HEX);
        for (len, sealed_len, sha) in EV {
            let plain = sealed_plain(len);
            let sealed = seal_for_tests(&key, &header, 64, &plain);
            assert_eq!(sealed.len(), sealed_len);
            assert_eq!(hex_text(&Sha256::digest(&sealed)), sha, "plaintext {}", len);
            let count = if len == 0 { 1 } else { ((len + 63) / 64) as u64 };
            let inner: Arc<dyn RestoreSource> = Arc::new(Made::new(sealed).handle());
            let source = SealedSource::new(inner, SealKey::new(&key).unwrap(), 64, 168, len as u64, count);
            assert_eq!(source.len().unwrap(), len as u64);
            for step in [1usize, 7, 50, 64, 200] {
                let mut got = Vec::new();
                let mut buf = vec![0u8; step];
                loop {
                    let n = source.read_at(got.len() as u64, &mut buf).unwrap();
                    if n == 0 {
                        break;
                    }
                    got.extend_from_slice(&buf[..n]);
                }
                assert_eq!(got, plain, "plaintext {} read in steps of {}", len, step);
            }
        }
    }

    #[test]
    fn nr_seal_u1_a_wrong_key_is_refused_and_leaves_no_source_and_no_write() {
        let (rig, plain) = sealed_rig(three_assets(), 64);
        let tag = fresh_tag();
        rig.slot.knobs.key_tag.store(tag, Ordering::SeqCst);
        assert_eq!(unseal_rig(&rig, &OTHER_KEY, 64, plain).unwrap_err(), "sealAuth");
        assert_eq!(rig.status()["state"], "refused");
        assert_eq!(rig.status()["failure"]["cause"], "plan");
        assert_eq!(rig.status()["failure"]["detail"], "sealAuth");
        assert!(source_gone(&rig));
        assert!(rig.made.dropped.load(Ordering::SeqCst));
        assert_key_wiped(tag);
        assert_eq!(rig.slot.plan(&rig.token, rig.items.clone()).unwrap_err(), "badState");
        assert_eq!(rig.start(Some(1)).unwrap_err(), "badState");
        assert_eq!(rig.ops.total(), 0);
    }

    #[test]
    fn nr_seal_u2_every_header_or_expectation_mismatch_is_sealheader_and_a_bad_key_is_sealbad() {
        let (probe, plain) = sealed_rig(three_assets(), 64);
        let good = lock(&probe.made.shared.bytes).clone();
        let edits: [(&str, usize, u8); 6] =
            [("version", 8, 2), ("flags", 10, 1), ("aead", 12, 2), ("reserved", 13, 1), ("chunk", 16, 128), ("headerLen", 36, 172)];
        for (name, at, value) in edits {
            let mut bytes = good.clone();
            bytes[at] = value;
            let rig = Rig::new(Container { bytes, items: probe.items.clone() });
            assert_eq!(unseal_rig(&rig, &TWIN_KEY, 64, plain).unwrap_err(), "sealHeader", "{}", name);
            assert_eq!(rig.status()["state"], "refused", "{}", name);
            assert!(source_gone(&rig), "{}", name);
        }
        // The page's own expectations against a good header.
        let expectations: [(&str, u64, u64, u64); 4] = [
            ("chunk", 128, TWIN_HEADER_LEN, plain),
            ("headerLen", 64, TWIN_HEADER_LEN + 4, plain),
            ("plainSize", 64, TWIN_HEADER_LEN, plain + 1),
            ("plainSize low", 64, TWIN_HEADER_LEN, plain - 1),
        ];
        for (name, chunk, header_len, size) in expectations {
            let (rig, _) = sealed_rig(three_assets(), 64);
            let reply = unseal_core(&rig.slot, &rig.token, &b64(&TWIN_KEY), chunk, header_len, size);
            assert_eq!(reply.unwrap_err(), "sealHeader", "{}", name);
            assert_eq!(rig.status()["state"], "refused", "{}", name);
        }
        for (name, key) in [("not base64", "!!!!".to_string()), ("31 bytes", b64(&TWIN_KEY[..31])), ("33 bytes", b64(&[1u8; 33]))] {
            let (rig, _) = sealed_rig(three_assets(), 64);
            let reply = unseal_core(&rig.slot, &rig.token, &key, 64, TWIN_HEADER_LEN, plain);
            assert_eq!(reply.unwrap_err(), "sealBad", "{}", name);
            assert_eq!(rig.status()["state"], "refused", "{}", name);
        }
    }

    #[test]
    fn nr_seal_u3_a_plan_on_a_locked_job_is_refused_before_ingest() {
        let (rig, _) = sealed_rig(three_assets(), 64);
        assert_eq!(rig.slot.plan(&rig.token, rig.items.clone()).unwrap_err(), "unsupported");
        assert_eq!(rig.status()["state"], "refused");
        assert_eq!(rig.status()["failure"]["detail"], "unsupported");
        assert_eq!(rig.status()["planned"], 0);
        assert!(source_gone(&rig));
        assert!(rig.made.dropped.load(Ordering::SeqCst));
    }

    #[test]
    fn nr_seal_u4_an_unseal_after_a_plan_page_or_a_second_unseal_or_on_a_plain_job_is_bad_state() {
        let (rig, plain) = sealed_rig(three_assets(), 64);
        unseal_rig(&rig, &TWIN_KEY, 64, plain).unwrap();
        assert_eq!(unseal_rig(&rig, &TWIN_KEY, 64, plain).unwrap_err(), "badState");
        assert_eq!(rig.status()["state"], "opened", "a refused second try changes nothing");
        rig.slot.plan(&rig.token, vec![rig.items[0].clone()]).unwrap();
        assert_eq!(unseal_rig(&rig, &TWIN_KEY, 64, plain).unwrap_err(), "badState");

        let scratch = Scratch::new("u4");
        let slot = Slot::new();
        let claim = AssetClaim::new();
        let made = Made::new(vec![5u8; 300]);
        let token = open_job(&slot, &claim, &made, &scratch.path());
        let reply = unseal_core(&slot, &token, &b64(&TWIN_KEY), 64, TWIN_HEADER_LEN, 100);
        assert_eq!(reply.unwrap_err(), "badState");
        slot.plan(&token, vec![item(0, "assets/a", 1)]).unwrap();
        assert_eq!(state_of(&slot), "planned");

        let none = unseal_core(&slot, "0000000000000001", &b64(&TWIN_KEY), 64, TWIN_HEADER_LEN, 100);
        assert_eq!(none.unwrap_err(), "noJob");
        assert_eq!(unseal_core(&slot, "bogus", &b64(&TWIN_KEY), 64, TWIN_HEADER_LEN, 100).unwrap_err(), "noJob");
    }

    #[test]
    fn nr_seal_u5_a_panic_in_the_unseal_is_internal_refuses_the_job_and_wipes_the_key() {
        let (rig, plain) = sealed_rig(three_assets(), 64);
        let tag = fresh_tag();
        rig.slot.knobs.key_tag.store(tag, Ordering::SeqCst);
        rig.slot.knobs.panic_unseal.store(true, Ordering::SeqCst);
        assert_eq!(unseal_rig(&rig, &TWIN_KEY, 64, plain).unwrap_err(), "internal");
        assert_eq!(rig.status()["state"], "refused");
        assert_eq!(rig.status()["failure"]["detail"], "internal");
        assert!(source_gone(&rig));
        assert!(rig.made.dropped.load(Ordering::SeqCst));
        assert_key_wiped(tag);
    }

    /// Runs a sealed three-asset job with one flipped byte at plaintext offset `at` (`tag_byte` flips the chunk's
    /// first tag byte instead) and returns the terminal status.
    fn run_with_flip(at_plain: impl Fn(&Container) -> u64, tag_byte: bool) -> (Rig, Value) {
        let container = three_assets();
        let at = at_plain(&container);
        let (rig, plain) = sealed_rig(container, 64);
        let flip = if tag_byte { chunk_start(64, at) + 64 } else { chunk_start(64, at) + at % 64 };
        lock(&rig.made.shared.bytes)[flip as usize] ^= 0x01;
        let status = run_sealed(&rig, 64, plain, 1);
        (rig, status)
    }

    #[test]
    fn nr_seal_t1_a_flipped_body_tag_or_header_byte_is_corrupt_sealed_auth_and_names_no_file() {
        let (rig, body) = run_with_flip(|c| c.data_start(1) + 500, false);
        assert_ended(&body, "corrupt", "corrupt", Some("sealed-auth"));
        assert_eq!(body["failure"]["entry"], 1);
        assert_eq!(rig.file("assets/a").unwrap(), body_of(1, 300));
        assert!(rig.file("assets/b").is_none());
        assert!(rig.temps().is_empty());

        let (rig, tag) = run_with_flip(|c| c.data_start(1) + 500, true);
        assert_ended(&tag, "corrupt", "corrupt", Some("sealed-auth"));
        assert!(rig.file("assets/b").is_none());

        // Entry 0's local header sits in the first chunk: the header read fails, not the body piece.
        let (rig, header) = run_with_flip(|c| c.items[0].offset + 2, false);
        assert_ended(&header, "corrupt", "corrupt", Some("sealed-auth"));
        assert_eq!(header["failure"]["entry"], 0);
        assert!(rig.file("assets/a").is_none());
    }

    #[test]
    fn nr_seal_t2_a_failed_chunk_is_never_cached_and_reads_stop_at_the_plaintext() {
        let key: [u8; 32] = hex_bytes(KEY_HEX).try_into().unwrap();
        let (len, _, _) = EV[0];
        let plain = sealed_plain(len);
        let sealed = seal_for_tests(&key, &hex_bytes(HEADER_HEX), 64, &plain);
        let made = Made::new(sealed);
        let inner: Arc<dyn RestoreSource> = Arc::new(made.handle());
        let source = SealedSource::new(inner, SealKey::new(&key).unwrap(), 64, 168, len as u64, 3);
        let flip = chunk_start(64, 64) as usize + 5;
        lock(&made.shared.bytes)[flip] ^= 0x80;
        let mut buf = [0u8; 64];
        for _ in 0..2 {
            let error = source.read_at(64, &mut buf).unwrap_err();
            assert!(is_sealed_auth(&error), "{:?}", error);
        }
        assert_eq!(source.decrypts.load(Ordering::SeqCst), 0);
        lock(&made.shared.bytes)[flip] ^= 0x80;
        assert_eq!(source.read_at(64, &mut buf).unwrap(), 64);
        assert_eq!(&buf[..], &plain[64..128]);
        assert_eq!(source.read_at(len as u64, &mut buf).unwrap(), 0);
        assert_eq!(source.read_at(len as u64 + 1000, &mut buf).unwrap(), 0);
        assert_eq!(source.read_at(140, &mut buf).unwrap(), 10, "a read stops at the end of the plaintext");
        assert_eq!(&buf[..10], &plain[140..150]);
    }

    #[test]
    fn nr_seal_len_an_extent_past_the_plaintext_but_inside_the_outer_file_is_overlap() {
        let mut container = three_assets();
        let (_, plain) = sealed_rig(container.clone(), 64);
        container.items[0].limit = plain + 5;
        let (rig, plain) = sealed_rig(container, 64);
        let status = run_sealed(&rig, 64, plain, 1);
        assert_ended(&status, "corrupt", "corrupt", Some("overlap"));
        assert!(rig.file("assets/a").is_none());
    }

    #[test]
    fn nr_seal_c_the_cache_holds_about_32_mib_between_workers_plus_one_and_eight() {
        assert_eq!(cache_entries(16 * 1024 * 1024), 5);
        assert_eq!(cache_entries(1024 * 1024), 8);
        assert_eq!(cache_entries(64), 8);
        assert_eq!(cache_entries(8 * 1024 * 1024), 5);
    }

    #[test]
    fn nr_seal_z1_every_terminal_kind_wipes_the_key_before_the_status_shows_it() {
        let body_chunk = |container: &Container| chunk_start(64, container.data_start(1) + 500);
        for kind in ["done", "corrupt", "sourceRead", "write", "panic", "changed", "aborted"] {
            let container = three_assets();
            let trigger = body_chunk(&container);
            let (rig, plain) = sealed_rig(container, 64);
            let tag = fresh_tag();
            rig.slot.knobs.key_tag.store(tag, Ordering::SeqCst);
            unseal_rig(&rig, &TWIN_KEY, 64, plain).unwrap();
            rig.plan();
            let status = match kind {
                "done" => {
                    rig.start(Some(2)).unwrap();
                    rig.finish()
                }
                "corrupt" => {
                    lock(&rig.made.shared.bytes)[trigger as usize + 1] ^= 0x01;
                    rig.start(Some(1)).unwrap();
                    rig.finish()
                }
                "sourceRead" => {
                    *lock(&rig.made.shared.fail_read_from) = Some(trigger);
                    rig.start(Some(1)).unwrap();
                    rig.finish()
                }
                "write" => {
                    rig.ops.set_hook(|event| match event {
                        Event::Create(_) => Err(io::Error::new(io::ErrorKind::Other, "no space left on device")),
                        _ => Ok(()),
                    });
                    rig.start(Some(1)).unwrap();
                    rig.finish()
                }
                "panic" => {
                    rig.ops.set_hook(|event| match event {
                        Event::Create(_) => panic!("injected panic"),
                        _ => Ok(()),
                    });
                    rig.start(Some(1)).unwrap();
                    rig.finish()
                }
                "changed" => {
                    let shared = rig.made.shared.clone();
                    on_read_once(&rig.made, trigger, move || lock(&shared.stamp).len += 1);
                    rig.start(Some(1)).unwrap();
                    rig.finish()
                }
                _ => {
                    let park = park_at_read(&rig.made, trigger);
                    rig.start(Some(1)).unwrap();
                    park.wait_reached(1);
                    rig.slot.abort(&rig.token).unwrap();
                    end_parked(&rig.slot, &park, &rig.token)
                }
            };
            let wanted = match kind {
                "write" | "panic" => "failed",
                other => other,
            };
            assert_eq!(status["state"], wanted, "{}: {}", kind, status);
            assert_key_wiped(tag);
            assert!(source_gone(&rig), "{}", kind);
        }
    }

    #[test]
    fn nr_seal_z2_close_replace_and_every_refusal_wipe_the_key_before_the_call_returns() {
        // Close, opened (after unseal) and planned.
        for planned in [false, true] {
            let (rig, plain) = sealed_rig(three_assets(), 64);
            let tag = fresh_tag();
            rig.slot.knobs.key_tag.store(tag, Ordering::SeqCst);
            unseal_rig(&rig, &TWIN_KEY, 64, plain).unwrap();
            if planned {
                rig.plan();
            }
            assert!(seal_key_records(tag).is_empty(), "the key lives while the job does");
            rig.slot.close(&rig.token).unwrap();
            assert_key_wiped(tag);
            assert!(!rig.slot.holds_job());
        }
        // Replace by a new open.
        let (rig, plain) = sealed_rig(three_assets(), 64);
        let tag = fresh_tag();
        rig.slot.knobs.key_tag.store(tag, Ordering::SeqCst);
        unseal_rig(&rig, &TWIN_KEY, 64, plain).unwrap();
        let other = Made::new(vec![1u8; 10]);
        open_job(&rig.slot, rig.claim, &other, &rig.base());
        assert_key_wiped(tag);
        // A refused plan page.
        let (rig, plain) = sealed_rig(three_assets(), 64);
        let tag = fresh_tag();
        rig.slot.knobs.key_tag.store(tag, Ordering::SeqCst);
        unseal_rig(&rig, &TWIN_KEY, 64, plain).unwrap();
        let mut foreign = rig.items[0].clone();
        foreign.method = 93;
        assert_eq!(rig.slot.plan(&rig.token, vec![foreign]).unwrap_err(), "unsupported");
        assert_key_wiped(tag);
        assert!(source_gone(&rig));
        // A start whose expectation is not the plan (`badPlan`).
        let (rig, plain) = sealed_rig(three_assets(), 64);
        let tag = fresh_tag();
        rig.slot.knobs.key_tag.store(tag, Ordering::SeqCst);
        unseal_rig(&rig, &TWIN_KEY, 64, plain).unwrap();
        rig.plan();
        let wrong = Expect { items: 99, bytes: 1 };
        let reply = start(&rig.slot, rig.claim, &rig.token, wrong, Some(1), || false, rig.ops.clone());
        assert_eq!(reply.unwrap_err(), "badPlan");
        assert_key_wiped(tag);
        assert!(source_gone(&rig));
        // A start that finds the file changed.
        let (rig, plain) = sealed_rig(three_assets(), 64);
        let tag = fresh_tag();
        rig.slot.knobs.key_tag.store(tag, Ordering::SeqCst);
        unseal_rig(&rig, &TWIN_KEY, 64, plain).unwrap();
        rig.plan();
        lock(&rig.made.shared.stamp).len += 1;
        assert_eq!(rig.start(Some(1)).unwrap_err(), "changed");
        assert_key_wiped(tag);
        assert!(source_gone(&rig));
        assert_eq!(rig.ops.total(), 0);
    }

    #[test]
    fn nr_sec1_no_key_form_appears_in_any_reply_error_status_or_ipc_error() {
        let forms: Vec<String> = {
            let mut forms = vec![
                hex_text(&TWIN_KEY),
                hex_text(&TWIN_KEY).to_uppercase(),
                b64(&TWIN_KEY),
                general_purpose::URL_SAFE.encode(TWIN_KEY),
                format!("{:?}", TWIN_KEY),
                TWIN_KEY.iter().map(|byte| byte.to_string()).collect::<Vec<_>>().join(","),
            ];
            forms.extend(TWIN_KEY.chunks(8).map(hex_text));
            forms
        };
        let mut seen: Vec<String> = Vec::new();
        let mut note = |text: String| seen.push(text);

        let (rig, plain) = sealed_rig(three_assets(), 64);
        note(format!("{:?}", unseal_rig(&rig, &TWIN_KEY, 64, plain)));
        rig.plan();
        rig.start(Some(1)).unwrap();
        note(rig.finish().to_string());
        let (rig, _) = sealed_rig(three_assets(), 64);
        note(format!("{:?}", unseal_rig(&rig, &OTHER_KEY, 64, plain)));
        note(rig.status().to_string());
        let (rig, _) = sealed_rig(three_assets(), 64);
        note(format!("{:?}", unseal_core(&rig.slot, &rig.token, &b64(&TWIN_KEY), 128, TWIN_HEADER_LEN, plain)));
        note(rig.status().to_string());
        let (rig, status) = run_with_flip(|c| c.data_start(1) + 500, false);
        note(status.to_string());
        note(rig.status().to_string());
        let (rig, _) = sealed_rig(three_assets(), 64);
        note(format!("{:?}", unseal_core(&rig.slot, &rig.token, &b64(&TWIN_KEY[..31]), 64, TWIN_HEADER_LEN, plain)));
        note(format!("{:?}", rig.slot.plan(&rig.token, rig.items.clone())));
        let ipc = through_ipc(
            "native_rtb_restore_unseal",
            json!({ "job": "bogus", "key": b64(&TWIN_KEY), "chunkSize": 64, "headerLen": 168, "plainSize": 10 }),
        );
        let refused = ipc.expect_err("no such job");
        assert_eq!(refused, json!("noJob"));
        note(refused.to_string());
        let snake = through_ipc(
            "native_rtb_restore_unseal",
            json!({ "job": "bogus", "key": b64(&TWIN_KEY), "chunk_size": 64, "header_len": 168, "plain_size": 10 }),
        );
        let missing = snake.expect_err("snake_case names are missing arguments");
        assert_ne!(missing, json!("noJob"));
        note(missing.to_string());
        assert!(seen.len() >= 10);
        for text in &seen {
            for form in &forms {
                assert!(!text.contains(form.as_str()), "{} appears in {}", form, text);
            }
        }
    }

    #[test]
    fn nr_seal_a1_one_worker_decrypts_each_chunk_once_plus_the_last_chunk_probe() {
        let (rig, _, golden) = golden_rig();
        let counter = Arc::new(AtomicU64::new(0));
        *lock(&rig.slot.knobs.decrypts) = Some(counter.clone());
        golden_unseal(&rig, &golden).unwrap();
        rig.plan();
        rig.start(Some(1)).unwrap();
        assert_eq!(rig.finish()["state"], "done");
        let chunks = (golden.plain + golden.chunk - 1) / golden.chunk;
        let decrypts = counter.load(Ordering::SeqCst);
        println!("NR-SEAL-A1: {} decrypts for {} chunks", decrypts, chunks);
        assert!(decrypts <= chunks + 1, "{} decrypts for {} chunks", decrypts, chunks);
    }

    #[test]
    fn nr_seal_a2_four_workers_decrypt_count_is_reported() {
        let (rig, _, golden) = golden_rig();
        let counter = Arc::new(AtomicU64::new(0));
        *lock(&rig.slot.knobs.decrypts) = Some(counter.clone());
        golden_unseal(&rig, &golden).unwrap();
        rig.plan();
        rig.start(Some(4)).unwrap();
        assert_eq!(rig.finish()["state"], "done");
        println!("NR-SEAL-A2: {} decrypts with 4 workers", counter.load(Ordering::SeqCst));
        assert!(counter.load(Ordering::SeqCst) > 0);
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
