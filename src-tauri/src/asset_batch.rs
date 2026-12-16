//! Batched asset I/O under `<app data>/assets/` for the desktop and Android .bin
//! restore and the desktop export. Keys are store keys (`assets/<name>`), never paths: the base is
//! always the app data directory.
//!
//! Writes: every file goes to a new temp file in its target's directory, is
//! flushed (`sync_all`), and is renamed over the target, so a reader sees the
//! old file, no file, or the complete new one. After the renames the directory
//! of every renamed file and the parent of every directory this call created
//! are flushed (a failure does not reject the write, as in `durable_write`; it
//! is reported as `flushed: false` on each entry it affects). A call that fails
//! before any write (a body that is not raw, a malformed body) writes nothing.
//!
//! Rules: a written key must start with `assets/`, pass the creatable rules of
//! `durable_write::key_violation`, and pass the lexical guard. A read key must
//! start with `assets/`, pass the addressable rules (`addressable_violation`,
//! the mirror of `tauriAddressableViolation` in
//! `src/ts/storage/store/keyRules.ts`), and pass the same lexical guard.
//!
//! Error text may hold absolute paths; it is for the console, not for the UI.

use crate::chunk_stage::{take_checked, Stage};
use crate::chunked_io::{abort_chunk_with, temp_name_for, write_chunk_final_with, MAX_CHUNK_BYTES};
use crate::durable_write::{
    decode_key_header, is_temp_name, rename_with_retry, resolve_key, FileOps, RealOps, KEY_HEADER,
};
use crate::store2_gate::ungated_write_refusal;
use base64::{engine::general_purpose, Engine as _};
use serde_json::{json, Value};
use std::collections::{BTreeSet, HashMap, HashSet};
use std::fs;
use std::io::{self, Read};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Mutex, MutexGuard};

const ASSET_PREFIX: &str = "assets/";
const ASSET_DIR: &str = "assets";

/// Worker threads a batch write may use.
const MAX_WORKERS: usize = 4;

const STATUS_OK: u8 = 0;
const STATUS_MISSING: u8 = 1;
const STATUS_INVALID: u8 = 2;
const STATUS_ERROR: u8 = 3;
/// The file alone is larger than `CHUNK_MAX`; the page reads it in ranges.
const STATUS_LARGE: u8 = 4;
/// Admitting the file would exceed the response budget; it and every later key
/// of the call are answered with this status and the page asks again.
const STATUS_DEFERRED: u8 = 5;

/// The most file bytes one `get_assets_batch` response admits for a single file,
/// and the size of the pieces the page reads and writes in. It is not enforced
/// on every command: `write_chunk_raw` accepts bodies up to 8 MiB and
/// `read_range` up to its own cap.
pub const CHUNK_MAX: u64 = 4 * 1024 * 1024;

/// The most file bytes one `get_assets_batch` response holds.
pub const RESPONSE_MAX: u64 = CHUNK_MAX;

/// What one frame of a write call came to. `Ok` is a write that reports no
/// flush status (a non-durable chunk). `Flushed` is a durable batch entry or a
/// durable chunk, whether or not it is the last: `true` when every directory
/// flush the entry depends on succeeded; `false` when one it depends on failed,
/// or when none happened because the file was kept as is (an existing final
/// key).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Outcome {
    Ok,
    Flushed(bool),
    Invalid(String),
    Error(String),
}

impl Outcome {
    fn to_json(&self) -> Value {
        match self {
            Outcome::Ok => json!({ "k": "ok" }),
            Outcome::Flushed(flushed) => json!({ "k": "ok", "flushed": flushed }),
            Outcome::Invalid(reason) => json!({ "k": "invalid", "reason": reason }),
            Outcome::Error(message) => json!({ "k": "error", "message": message }),
        }
    }
}

pub(crate) fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// The bytes of a raw request body. Any other body (the postMessage fallback
/// sends JSON) is refused with a `not-raw:` error before any disk access.
pub fn raw_body(body: &tauri::ipc::InvokeBody) -> Result<&[u8], String> {
    match body {
        tauri::ipc::InvokeBody::Raw(bytes) => Ok(bytes.as_slice()),
        _ => Err("not-raw: the request body is not raw bytes".to_string()),
    }
}

// ---------------------------------------------------------------------------
// Key rules
// ---------------------------------------------------------------------------

/// Why `key` may not be read, or `None` when it may. Mirrors
/// `tauriAddressableViolation` in `src/ts/storage/store/keyRules.ts` (without
/// its `prefix` mode): not empty, no NUL, not absolute, no drive prefix, and on
/// Windows no `:`; no empty, `.` or `..` segment, where on Windows a segment
/// ends at `\` as well as `/`.
pub fn addressable_violation(key: &str, windows: bool) -> Option<&'static str> {
    if key.is_empty() {
        return Some("a key is a non-empty string");
    }
    if key.contains('\0') {
        return Some("a key holds no NUL");
    }
    let bytes = key.as_bytes();
    if key.starts_with('/')
        || key.starts_with('\\')
        || (bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':')
    {
        return Some("a key is relative to the app data directory");
    }
    if windows && key.contains(':') {
        return Some("a key holds no : on Windows");
    }
    for segment in key.split(|c| c == '/' || (windows && c == '\\')) {
        if segment.is_empty() || segment == "." || segment == ".." {
            return Some("a key has no empty, . or .. segment");
        }
    }
    None
}

fn is_dot_or_space_only(segment: &str) -> bool {
    segment.chars().all(|c| c == '.' || c == ' ')
}

/// The path of an asset key under `base`, after the lexical guard: the key
/// starts with `assets/`, no segment is made only of dots and spaces, and the
/// joined path holds no `..` and stays under `<base>/assets`. The caller has
/// applied the creatable or the addressable rules first.
pub(crate) fn guarded_asset_path(base: &Path, key: &str, windows: bool) -> Result<PathBuf, String> {
    if !key.starts_with(ASSET_PREFIX) {
        return Err("a key starts with assets/".to_string());
    }
    let mut path = base.to_path_buf();
    for segment in key.split(|c| c == '/' || (windows && c == '\\')) {
        if is_dot_or_space_only(segment) {
            return Err("a key has no segment made only of dots and spaces".to_string());
        }
        path.push(segment);
    }
    let root = base.join(ASSET_DIR);
    let escapes = path.components().any(|c| matches!(c, Component::ParentDir));
    if escapes || !path.starts_with(&root) || path == root {
        return Err("a key stays under the assets directory".to_string());
    }
    Ok(path)
}

/// The target of a write, or the reason the key is refused.
pub(crate) fn prepare_put(base: &Path, key: &str) -> Result<PathBuf, String> {
    if !key.starts_with(ASSET_PREFIX) {
        return Err("a key starts with assets/".to_string());
    }
    let resolved = resolve_key(base, key)?;
    let guarded = guarded_asset_path(base, key, false)?;
    debug_assert_eq!(resolved, guarded);
    Ok(guarded)
}

// ---------------------------------------------------------------------------
// Write
// ---------------------------------------------------------------------------

pub(crate) struct Frame {
    pub(crate) key: String,
    pub(crate) start: usize,
    pub(crate) end: usize,
}

fn malformed(why: &str) -> String {
    format!("malformed: {}", why)
}

fn read_u32(body: &[u8], at: usize) -> Option<u32> {
    let bytes = body.get(at..at.checked_add(4)?)?;
    Some(u32::from_le_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]))
}

/// Parses the whole body with exact consumption: a truncated frame, a key that
/// is not UTF-8 or bytes left over after the last frame make the call fail.
pub(crate) fn parse_frames(body: &[u8]) -> Result<Vec<Frame>, String> {
    let mut frames = Vec::new();
    let mut at = 0usize;
    while at < body.len() {
        let key_len = read_u32(body, at).ok_or_else(|| malformed("truncated key length"))? as usize;
        at += 4;
        let key_end = at
            .checked_add(key_len)
            .filter(|end| *end <= body.len())
            .ok_or_else(|| malformed("truncated key"))?;
        let key = std::str::from_utf8(&body[at..key_end])
            .map_err(|_| malformed("a key is not valid UTF-8"))?
            .to_string();
        at = key_end;
        let data_len = read_u32(body, at).ok_or_else(|| malformed("truncated data length"))? as usize;
        at += 4;
        let data_end = at
            .checked_add(data_len)
            .filter(|end| *end <= body.len())
            .ok_or_else(|| malformed("truncated data"))?;
        frames.push(Frame { key, start: at, end: data_end });
        at = data_end;
    }
    Ok(frames)
}

/// Directories this call has seen or created. A directory is recorded as
/// created only by the call that made it, so the parent flush covers exactly
/// the new directory entries.
pub(crate) struct DirState {
    pub(crate) inner: Mutex<DirInner>,
}

pub(crate) struct DirInner {
    known: HashSet<PathBuf>,
    pub(crate) created: Vec<PathBuf>,
}

impl DirState {
    pub(crate) fn new() -> Self {
        DirState { inner: Mutex::new(DirInner { known: HashSet::new(), created: Vec::new() }) }
    }

    pub(crate) fn ensure<O: FileOps>(&self, ops: &O, dir: &Path) -> Result<(), String> {
        let mut inner = lock(&self.inner);
        if inner.known.contains(dir) {
            return Ok(());
        }
        let mut missing: Vec<PathBuf> = Vec::new();
        for ancestor in dir.ancestors() {
            if ancestor.as_os_str().is_empty() || inner.known.contains(ancestor) || ancestor.exists() {
                break;
            }
            missing.push(ancestor.to_path_buf());
        }
        if !missing.is_empty() {
            ops.create_dir_all(dir)
                .map_err(|e| format!("failed to create {}: {}", dir.display(), e))?;
        }
        missing.reverse();
        for created in missing {
            inner.known.insert(created.clone());
            inner.created.push(created);
        }
        inner.known.insert(dir.to_path_buf());
        Ok(())
    }
}

/// Writes one file: temp in the target's directory, flush, rename. Returns the
/// target's directory on success. On failure the target is untouched and the
/// call's own temp is removed.
fn write_one<O: FileOps>(ops: &O, dirs: &DirState, target: &Path, bytes: &[u8]) -> Result<PathBuf, String> {
    let directory = target
        .parent()
        .ok_or_else(|| "the target has no parent directory".to_string())?;
    dirs.ensure(ops, directory)?;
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
    Ok(directory.to_path_buf())
}

/// Why `write_one_streamed` stopped: the piece source failed (the target and
/// the temp are untouched), or a step of the write failed.
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum StreamedFailure {
    Piece(String),
    Write(String),
}

/// Writes one file of `total` bytes that `piece` supplies, never holding more
/// than `buf.len()` bytes: temp in the target's directory, flush, rename.
/// `piece(done, buf)` fills a prefix of `buf` with the bytes that follow the
/// first `done` and returns its length (at least 1 while bytes remain). An entry
/// that fits one piece is created and flushed in one open; a larger one is
/// created empty, appended piece by piece and flushed. Returns the target's
/// directory on success. On failure the target is untouched and the call's own
/// temp is removed.
pub(crate) fn write_one_streamed<O: FileOps>(
    ops: &O,
    dirs: &DirState,
    target: &Path,
    total: u64,
    buf: &mut [u8],
    piece: &mut dyn FnMut(u64, &mut [u8]) -> Result<usize, String>,
) -> Result<PathBuf, StreamedFailure> {
    let (directory, temp) = write_temp_streamed(ops, dirs, target, total, buf, piece, TempFlush::Flushed)?;
    if let Err(error) = rename_with_retry(ops, &temp, target) {
        let _ = ops.remove(&temp);
        return Err(StreamedFailure::Write(format!(
            "failed to rename {} to {}: {}",
            temp.display(),
            target.display(),
            error
        )));
    }
    Ok(directory)
}

/// Whether `write_temp_streamed` flushes the temp's data before it returns.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum TempFlush {
    Flushed,
    /// The caller commits the data (a file system commit) before the temp gets
    /// its final name.
    Unflushed,
}

/// The write half of `write_one_streamed`: the temp in the target's directory
/// holds all `total` bytes (flushed or not, as `flush` says) and has not been
/// renamed. Returns the target's directory and the temp. On failure nothing is
/// renamed and the call's own temp is removed.
pub(crate) fn write_temp_streamed<O: FileOps>(
    ops: &O,
    dirs: &DirState,
    target: &Path,
    total: u64,
    buf: &mut [u8],
    piece: &mut dyn FnMut(u64, &mut [u8]) -> Result<usize, String>,
    flush: TempFlush,
) -> Result<(PathBuf, PathBuf), StreamedFailure> {
    let directory = target
        .parent()
        .ok_or_else(|| StreamedFailure::Write("the target has no parent directory".to_string()))?;
    dirs.ensure(ops, directory).map_err(StreamedFailure::Write)?;
    let temp = directory.join(ops.temp_name());
    let single = total <= buf.len() as u64;
    // Set when the create found a temp that this call did not make.
    let mut foreign = false;
    let mut done = 0u64;
    let outcome: Result<(), StreamedFailure> = (|| {
        let refused = |e: io::Error| StreamedFailure::Write(format!("failed to write {}: {}", temp.display(), e));
        if single {
            let length = if total == 0 { 0 } else { piece(0, buf).map_err(StreamedFailure::Piece)? };
            if length as u64 != total {
                return Err(StreamedFailure::Piece("a piece is shorter than its entry".to_string()));
            }
            let created = match flush {
                TempFlush::Flushed => ops.create_synced(&temp, &buf[..length]),
                TempFlush::Unflushed => ops.create_unflushed(&temp, &buf[..length]),
            };
            return created.map_err(|e| {
                foreign = e.kind() == io::ErrorKind::AlreadyExists;
                refused(e)
            });
        }
        ops.create_empty(&temp).map_err(|e| {
            foreign = e.kind() == io::ErrorKind::AlreadyExists;
            refused(e)
        })?;
        while done < total {
            let length = piece(done, buf).map_err(StreamedFailure::Piece)?;
            if length == 0 || length > buf.len() || length as u64 > total - done {
                return Err(StreamedFailure::Piece("a piece has an unusable length".to_string()));
            }
            ops.append(&temp, done, &buf[..length]).map_err(refused)?;
            done += length as u64;
        }
        match flush {
            TempFlush::Flushed => ops.sync_file(&temp).map_err(refused),
            TempFlush::Unflushed => Ok(()),
        }
    })();
    if let Err(failure) = outcome {
        // An existing temp is not this call's file and is left alone.
        if !foreign {
            let _ = ops.remove(&temp);
        }
        return Err(failure);
    }
    Ok((directory.to_path_buf(), temp))
}

struct Entry<'a> {
    key: String,
    data: &'a [u8],
}

/// The key a write is routed by. Keys that differ only in letter case, as the
/// upper-case then lower-case round trip sees it (`ſ` and `s`, `ς` and `σ`,
/// `µ` and `μ` meet), share a route. Unicode normalization is not applied here.
pub(crate) fn route_key(key: &str) -> String {
    key.to_uppercase().to_lowercase()
}

/// Writes `entries` and returns one outcome per entry in input order. Entries
/// with the same route (`route_key`) are written one after another by one
/// worker in input order, so the last of them is what stays on disk. Aliases
/// that `route_key` does not merge are written on separate workers in no
/// defined order.
fn write_entries<O: FileOps + Sync>(ops: &O, base: &Path, entries: &[Entry<'_>], max_workers: usize) -> Vec<Outcome> {
    let mut outcomes: Vec<Option<Outcome>> = vec![None; entries.len()];
    let mut targets: Vec<Option<PathBuf>> = vec![None; entries.len()];
    let mut groups: Vec<Vec<usize>> = Vec::new();
    let mut group_of: HashMap<String, usize> = HashMap::new();
    for (index, entry) in entries.iter().enumerate() {
        match prepare_put(base, &entry.key) {
            Err(reason) => outcomes[index] = Some(Outcome::Invalid(reason)),
            Ok(target) => {
                targets[index] = Some(target);
                let group = *group_of.entry(route_key(&entry.key)).or_insert_with(|| {
                    groups.push(Vec::new());
                    groups.len() - 1
                });
                groups[group].push(index);
            }
        }
    }

    let dirs = DirState::new();
    let touched: Mutex<BTreeSet<PathBuf>> = Mutex::new(BTreeSet::new());
    // The directory each written entry landed in, for its flush status.
    let written_in: Mutex<Vec<Option<PathBuf>>> = Mutex::new(vec![None; entries.len()]);
    let results: Mutex<Vec<Option<Outcome>>> = Mutex::new(outcomes);
    let next = AtomicUsize::new(0);
    let workers = max_workers.max(1).min(groups.len()).max(1);
    std::thread::scope(|scope| {
        for _ in 0..workers {
            scope.spawn(|| loop {
                let group = next.fetch_add(1, Ordering::SeqCst);
                if group >= groups.len() {
                    break;
                }
                for &index in &groups[group] {
                    let target = targets[index].as_ref().expect("a grouped entry has a target");
                    let outcome = match write_one(ops, &dirs, target, entries[index].data) {
                        Ok(directory) => {
                            lock(&written_in)[index] = Some(directory.clone());
                            lock(&touched).insert(directory);
                            Outcome::Flushed(true)
                        }
                        Err(message) => {
                            eprintln!("asset write failed for {}: {}", entries[index].key, message);
                            Outcome::Error(message)
                        }
                    };
                    lock(&results)[index] = Some(outcome);
                }
            });
        }
    });

    // The renames are done. Flush each directory that received one, then the
    // parent of each directory this call created; a failure rejects nothing and
    // is reported on the entries it affects. A directory is flushed once, and
    // its result is kept for every entry that depends on it.
    let mut flush_ok: HashMap<PathBuf, bool> = HashMap::new();
    for directory in lock(&touched).iter() {
        if !flush_ok.contains_key(directory) {
            let ok = match ops.sync_dir(directory) {
                Ok(()) => true,
                Err(error) => {
                    eprintln!("directory flush after rename failed for {}: {}", directory.display(), error);
                    false
                }
            };
            flush_ok.insert(directory.clone(), ok);
        }
    }
    // Created directories whose entry in their parent may not survive.
    let mut unflushed_created: Vec<PathBuf> = Vec::new();
    for created in lock(&dirs.inner).created.iter() {
        if let Some(parent) = created.parent() {
            let ok = match flush_ok.get(parent) {
                Some(ok) => *ok,
                None => {
                    let ok = match ops.sync_dir(parent) {
                        Ok(()) => true,
                        Err(error) => {
                            eprintln!("directory flush for a new directory failed for {}: {}", parent.display(), error);
                            false
                        }
                    };
                    flush_ok.insert(parent.to_path_buf(), ok);
                    ok
                }
            };
            if !ok {
                unflushed_created.push(created.clone());
            }
        }
    }
    let mut finished = results
        .into_inner()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let written_in = written_in.into_inner().unwrap_or_else(|poisoned| poisoned.into_inner());
    for (index, directory) in written_in.iter().enumerate() {
        if let Some(directory) = directory {
            let unflushed = flush_ok.get(directory) == Some(&false)
                || unflushed_created.iter().any(|created| directory.starts_with(created));
            if unflushed {
                finished[index] = Some(Outcome::Flushed(false));
            }
        }
    }

    finished
        .into_iter()
        .map(|outcome| outcome.unwrap_or_else(|| Outcome::Error("the entry was not processed".to_string())))
        .collect()
}

/// The outcomes of a batch body, or a `malformed:` error with nothing written.
pub fn put_batch_with<O: FileOps + Sync>(
    ops: &O,
    base: &Path,
    body: &[u8],
    max_workers: usize,
) -> Result<Vec<Outcome>, String> {
    let frames = parse_frames(body)?;
    let entries: Vec<Entry<'_>> = frames
        .into_iter()
        .map(|frame| Entry { key: frame.key, data: &body[frame.start..frame.end] })
        .collect();
    Ok(write_entries(ops, base, &entries, max_workers))
}

pub fn put_assets_batch(base: &Path, body: &[u8]) -> Result<Value, String> {
    // A measurement build runs the same routine on operations that time each step.
    #[cfg(feature = "measure")]
    let outcomes = crate::native_measure::put_assets_batch_timed(base, body, MAX_WORKERS)?;
    #[cfg(not(feature = "measure"))]
    let outcomes = put_batch_with(&RealOps, base, body, MAX_WORKERS)?;
    Ok(Value::Array(outcomes.iter().map(Outcome::to_json).collect()))
}

/// The most bytes a base64 batch body may hold once decoded. A page batch is at
/// most its own byte budget of entries plus 8 bytes and the key per frame.
pub const MAX_B64_BODY_BYTES: usize = 8 * 1024 * 1024;

/// The frame body that `encoded` (standard base64, no whitespace) carries, or an
/// error with nothing decoded past the size cap.
pub fn decode_b64_body(encoded: &str) -> Result<Vec<u8>, String> {
    if encoded.len() > MAX_B64_BODY_BYTES / 3 * 4 + 4 {
        return Err("the batch is larger than a batch may be".to_string());
    }
    let body = general_purpose::STANDARD
        .decode(encoded.as_bytes())
        .map_err(|e| format!("the batch is not valid base64: {}", e))?;
    if body.len() > MAX_B64_BODY_BYTES {
        return Err("the batch is larger than a batch may be".to_string());
    }
    Ok(body)
}

/// `put_assets_batch` for a page whose bridge cannot deliver a raw body (the
/// Android app sends bytes as a JSON array): the body is the standard base64 of
/// the same frames. Invalid base64 is a whole-call error and nothing is written;
/// every other rule, outcome and flush is that of `put_assets_batch`.
pub fn put_assets_batch_b64(base: &Path, encoded: &str) -> Result<Value, String> {
    let body = decode_b64_body(encoded)?;
    put_assets_batch(base, &body)
}

/// `put_assets_batch_b64` for a batch the page staged as one binary frame (#1709):
/// the frame body is the same frames, taken from the memory stage at (`id`, 0).
/// The stage is taken first and consumed whatever follows, then the length the
/// page named, the batch size cap and the data directory lookup are checked, all
/// before any disk step, so no answer leaves an entry behind. The write is
/// `put_assets_batch` on the taken bytes: key rules, outcomes and flushes are those
/// of the base64 path. The three stage faults are the texts of `take_checked`.
pub fn put_staged_assets_batch_with(
    stage: &Stage,
    base: impl FnOnce() -> Result<PathBuf, String>,
    id: &str,
    length: u64,
) -> Result<Value, String> {
    let bytes = take_checked(stage, id, 0, length)?;
    if bytes.len() > MAX_B64_BODY_BYTES {
        return Err("the batch is larger than a batch may be".to_string());
    }
    let base = base()?;
    put_assets_batch(&base, &bytes)
}

// ---------------------------------------------------------------------------
// Chunked write with a raw body
// ---------------------------------------------------------------------------

/// The request headers of one raw chunk, parsed. The id is a valid write id.
#[derive(Debug, PartialEq, Eq)]
pub struct RawChunkHeaders {
    pub key: String,
    pub id: String,
    pub offset: u64,
    pub last: bool,
    pub durable: bool,
    /// The key the finished file takes instead of `key`; only the last chunk carries one.
    pub final_key: Option<String>,
}

const FINAL_KEY_HEADER: &str = "x-risu-final-key";
const ID_HEADER: &str = "x-risu-id";
const OFFSET_HEADER: &str = "x-risu-offset";
const LAST_HEADER: &str = "x-risu-last";
const DURABLE_HEADER: &str = "x-risu-durable";

fn header_text<'a>(headers: &'a tauri::http::HeaderMap, name: &str) -> Result<&'a str, String> {
    headers
        .get(name)
        .ok_or_else(|| malformed(&format!("missing header {}", name)))?
        .to_str()
        .map_err(|_| malformed(&format!("header {} is not text", name)))
}

fn header_flag(headers: &tauri::http::HeaderMap, name: &str) -> Result<bool, String> {
    match header_text(headers, name)? {
        "1" => Ok(true),
        "0" => Ok(false),
        _ => Err(malformed(&format!("header {} is 1 or 0", name))),
    }
}

/// The key, write id, offset and flags of a raw chunk. Any missing or malformed
/// header is a `malformed:` error.
pub fn parse_raw_chunk_headers(headers: &tauri::http::HeaderMap) -> Result<RawChunkHeaders, String> {
    let key = decode_key_header(header_text(headers, KEY_HEADER)?).map_err(|e| malformed(&e))?;
    let id = header_text(headers, ID_HEADER)?.to_string();
    temp_name_for(&id).map_err(|e| malformed(&e))?;
    let offset_text = header_text(headers, OFFSET_HEADER)?;
    if offset_text.is_empty() || !offset_text.bytes().all(|b| b.is_ascii_digit()) {
        return Err(malformed("header x-risu-offset is a decimal number"));
    }
    let offset = offset_text
        .parse::<u64>()
        .map_err(|_| malformed("header x-risu-offset is too large"))?;
    let final_key = match headers.get(FINAL_KEY_HEADER) {
        None => None,
        Some(value) => {
            let text = value
                .to_str()
                .map_err(|_| malformed(&format!("header {} is not text", FINAL_KEY_HEADER)))?;
            Some(decode_key_header(text).map_err(|e| malformed(&e))?)
        }
    };
    Ok(RawChunkHeaders {
        key,
        id,
        offset,
        last: header_flag(headers, LAST_HEADER)?,
        durable: header_flag(headers, DURABLE_HEADER)?,
        final_key,
    })
}

/// The target of a chunked write. An `assets/` key also passes the lexical guard
/// of a batch write; any other key follows the creatable rules alone.
fn chunk_target(base: &Path, key: &str) -> Result<PathBuf, String> {
    if key.starts_with(ASSET_PREFIX) {
        prepare_put(base, key)
    } else {
        resolve_key(base, key)
    }
}

/// Applies one chunk. A refused key is `Invalid` and nothing is written; a chunk
/// above `MAX_CHUNK_BYTES` or a failed disk step is `Error`, and a failed step
/// leaves the target unchanged and removes the temp (see `write_chunk_with`).
pub fn write_chunk_raw_with<O: FileOps>(
    ops: &O,
    base: &Path,
    headers: &RawChunkHeaders,
    bytes: &[u8],
) -> Outcome {
    // The destination is checked on every chunk, so a refused write leaves no temp behind.
    if let Some(reason) = ungated_write_refusal(headers.final_key.as_deref().unwrap_or(&headers.key)) {
        return Outcome::Invalid(reason.to_string());
    }
    if bytes.len() > MAX_CHUNK_BYTES {
        return Outcome::Error("the chunk is larger than a chunk may be".to_string());
    }
    let target = match chunk_target(base, &headers.key) {
        Ok(target) => target,
        Err(reason) => return Outcome::Invalid(reason),
    };
    let temp_name = match temp_name_for(&headers.id) {
        Ok(name) => name,
        Err(message) => return Outcome::Error(message),
    };
    let final_target = match &headers.final_key {
        None => None,
        Some(name) => match chunk_target(base, name) {
            Ok(path) => Some(path),
            Err(reason) => {
                // The temp of a write that has begun is this write's own.
                if headers.offset > 0 {
                    let _ = abort_chunk_with(ops, &target, &temp_name);
                }
                return Outcome::Invalid(reason);
            }
        },
    };
    let applied = write_chunk_final_with(
        ops,
        &target,
        &temp_name,
        headers.offset,
        bytes,
        headers.last,
        headers.durable,
        final_target.as_deref(),
    );
    match applied {
        Ok(flushed) if headers.durable => Outcome::Flushed(flushed),
        Ok(_) => Outcome::Ok,
        Err(message) => Outcome::Error(message),
    }
}

/// The chunk of a request: a non-raw body is refused with `not-raw:` and a bad
/// header with `malformed:`, both before any disk access.
pub fn parse_raw_chunk(
    headers: &tauri::http::HeaderMap,
    body: &tauri::ipc::InvokeBody,
) -> Result<(RawChunkHeaders, Vec<u8>), String> {
    let bytes = raw_body(body)?;
    let parsed = parse_raw_chunk_headers(headers)?;
    Ok((parsed, bytes.to_vec()))
}

/// The outcome of the chunk as the JSON the command returns.
pub fn write_chunk_raw(base: &Path, headers: &RawChunkHeaders, bytes: &[u8]) -> Value {
    write_chunk_raw_with(&RealOps, base, headers, bytes).to_json()
}

// ---------------------------------------------------------------------------
// Read
// ---------------------------------------------------------------------------

/// A frame length as the u32 the format holds; a longer value is refused, not truncated.
fn frame_length(len: u64) -> Result<u32, String> {
    u32::try_from(len).map_err(|_| format!("the file is {} bytes, more than a frame can hold", len))
}

fn push_frame(out: &mut Vec<u8>, status: u8, bytes: &[u8]) {
    out.push(status);
    out.extend_from_slice(&(bytes.len() as u32).to_le_bytes());
    out.extend_from_slice(bytes);
}

/// What a batch read demands of a file beyond the shared budget rules.
pub struct ReadRules {
    /// An admitted file's read length equals the size it reported.
    pub exact_length: bool,
    /// Only a regular file is admitted; anything else is an error frame.
    pub regular_file_only: bool,
    /// Names the batch in the log line of a failed read.
    pub label: &'static str,
}

pub const ASSET_READ: ReadRules = ReadRules { exact_length: false, regular_file_only: false, label: "asset" };
pub const STORE2_READ: ReadRules = ReadRules { exact_length: true, regular_file_only: true, label: "store2" };

/// What reading one file for a frame came to.
#[derive(Debug, PartialEq, Eq)]
enum FrameRead {
    /// An ok frame holding the file was appended to the output.
    Admitted,
    /// The file is absent; the output is unchanged.
    Missing,
    /// The file alone is over the per-call limit; the output is unchanged.
    Large,
    /// The file does not fit the remaining response budget; the output is unchanged.
    Deferred,
}

/// Appends an ok frame holding `reader`'s bytes to `out`, reading straight into
/// it. `size` is the length the file reported and `limit` the most bytes this
/// frame may hold. A `size` over `limit` is `Deferred` before any byte is read;
/// bytes beyond `limit` that arrive anyway (the file grew) are `Deferred` when
/// `deferrable` and an error otherwise, and never leave a frame above `limit`. On
/// every result but `Admitted`, `out` is cut back to its length on entry. The
/// asset batch does not demand an exact length, so only the tests call it directly.
#[cfg(test)]
fn fill_frame<R: Read>(
    out: &mut Vec<u8>,
    reader: R,
    size: u64,
    limit: u64,
    deferrable: bool,
) -> Result<FrameRead, String> {
    fill_frame_checked(out, reader, size, limit, deferrable, false)
}

/// `fill_frame`, and under `exact` a read whose length is not the reported `size`
/// (a shrink, or growth that stays within `limit`) is an error instead of an
/// admitted frame, with `out` cut back to its length on entry. A unit read for
/// the store2 batch must be the whole file a per-key read would return.
fn fill_frame_checked<R: Read>(
    out: &mut Vec<u8>,
    reader: R,
    size: u64,
    limit: u64,
    deferrable: bool,
    exact: bool,
) -> Result<FrameRead, String> {
    if size > limit {
        return Ok(FrameRead::Deferred);
    }
    let start = out.len();
    out.push(STATUS_OK);
    out.extend_from_slice(&[0u8; 4]);
    out.reserve(size as usize);
    let read = reader.take(limit.saturating_add(1)).read_to_end(out);
    let length = out.len() - start - 5;
    let outcome = match read {
        Err(error) => Err(format!("failed to read: {}", error)),
        Ok(_) if length as u64 > limit => {
            if deferrable {
                Ok(FrameRead::Deferred)
            } else {
                Err(format!("the file grew to over {} bytes while it was read", limit))
            }
        }
        Ok(_) if exact && length as u64 != size => Err(format!("the file changed size while it was read: {} bytes reported, {} read", size, length)),
        Ok(_) => match frame_length(length as u64) {
            Ok(frame) => {
                out[start + 1..start + 5].copy_from_slice(&frame.to_le_bytes());
                Ok(FrameRead::Admitted)
            }
            Err(message) => Err(message),
        },
    };
    if outcome != Ok(FrameRead::Admitted) {
        out.truncate(start);
    }
    outcome
}

/// Reads the file at `path` for one frame. `chunk_max` is the most a single file
/// may hold, `limit` the most this frame may hold (`chunk_max` or the remaining
/// response budget, whichever is less, except for the first file of a call, which
/// is bound by `chunk_max` alone: `first`). The size is checked against the
/// file's metadata before any byte is read, and the read itself is bounded by
/// `limit`.
fn read_frame_into(
    out: &mut Vec<u8>,
    path: &Path,
    chunk_max: u64,
    limit: u64,
    first: bool,
    rules: &ReadRules,
) -> Result<FrameRead, String> {
    let file = match fs::File::open(path) {
        Ok(file) => file,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(FrameRead::Missing),
        Err(error) => return Err(format!("failed to open {}: {}", path.display(), error)),
    };
    let metadata = file
        .metadata()
        .map_err(|e| format!("failed to stat {}: {}", path.display(), e))?;
    if rules.regular_file_only && !metadata.is_file() {
        return Err(format!("{} is not a file", path.display()));
    }
    if metadata.len() > chunk_max {
        return Ok(FrameRead::Large);
    }
    fill_frame_checked(out, file, metadata.len(), limit, !first, rules.exact_length).map_err(|message| format!("{} ({})", message, path.display()))
}

/// The response of a read call: one frame per key in key order,
/// `[u8 status][u32 LE len][bytes]`. `chunk_max` is the most one file may hold
/// (a larger file answers `large`); `response_max` is the most file bytes the
/// whole response holds. Keys are answered in order: once a file does not fit
/// the remaining budget, it and every later key answer `deferred` and carry no
/// bytes. The first file of a call is bound by `chunk_max` alone, so a call
/// always makes progress.
pub fn get_batch_with(base: &Path, keys: &[String], windows: bool, chunk_max: u64, response_max: u64) -> Vec<u8> {
    let resolve = |key: &str| -> Result<PathBuf, String> {
        if let Some(reason) = addressable_violation(key, windows) {
            return Err(reason.to_string());
        }
        guarded_asset_path(base, key, windows)
    };
    read_batch_with(keys, &resolve, chunk_max, response_max, &ASSET_READ)
}

/// The read loop both batch commands share. `resolve` turns a key into the path
/// to read or the reason it is invalid (answered as an `invalid` frame); `rules`
/// adds what the caller demands of each file.
pub(crate) fn read_batch_with(
    keys: &[String],
    resolve: &dyn Fn(&str) -> Result<PathBuf, String>,
    chunk_max: u64,
    response_max: u64,
    rules: &ReadRules,
) -> Vec<u8> {
    let chunk_max = chunk_max.min(u64::from(u32::MAX));
    let mut out = Vec::new();
    let mut remaining = response_max;
    let mut admitted_any = false;
    let mut deferred = false;
    for key in keys {
        if deferred {
            push_frame(&mut out, STATUS_DEFERRED, &[]);
            continue;
        }
        let path = match resolve(key) {
            Ok(path) => path,
            Err(reason) => {
                push_frame(&mut out, STATUS_INVALID, reason.as_bytes());
                continue;
            }
        };
        let first = !admitted_any;
        let limit = if first { chunk_max } else { chunk_max.min(remaining) };
        let before = out.len();
        match read_frame_into(&mut out, &path, chunk_max, limit, first, rules) {
            Ok(FrameRead::Admitted) => {
                admitted_any = true;
                remaining = remaining.saturating_sub((out.len() - before - 5) as u64);
            }
            Ok(FrameRead::Missing) => push_frame(&mut out, STATUS_MISSING, &[]),
            Ok(FrameRead::Large) => push_frame(&mut out, STATUS_LARGE, &[]),
            Ok(FrameRead::Deferred) => {
                deferred = true;
                push_frame(&mut out, STATUS_DEFERRED, &[]);
            }
            Err(message) => {
                eprintln!("{} read failed for {}: {}", rules.label, key, message);
                push_frame(&mut out, STATUS_ERROR, message.as_bytes());
            }
        }
    }
    out
}

pub fn get_assets_batch(base: &Path, keys: &[String]) -> Vec<u8> {
    get_batch_with(base, keys, cfg!(windows), CHUNK_MAX, RESPONSE_MAX)
}

// ---------------------------------------------------------------------------
// List
// ---------------------------------------------------------------------------

/// Appends the keys under `directory` in the order `std::fs::read_dir` gives,
/// descending into a subdirectory at its own position. A name that is not UTF-8
/// is skipped; a temp-file name is hidden at every depth; a symbolic link is
/// listed only while it resolves and is never entered.
fn collect(directory: &Path, key_prefix: &str, out: &mut Vec<(String, u64)>) -> Result<(), String> {
    let entries = match fs::read_dir(directory) {
        Ok(entries) => entries,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(()),
        Err(error) => return Err(format!("failed to read directory {}: {}", directory.display(), error)),
    };
    for entry in entries {
        let Ok(entry) = entry else { continue };
        let Ok(name) = entry.file_name().into_string() else { continue };
        let file_type = entry.file_type();
        let key = format!("{}/{}", key_prefix, name);
        let (is_file, is_dir, is_symlink) = match &file_type {
            Ok(kind) => (kind.is_file(), kind.is_dir(), kind.is_symlink()),
            Err(_) => (false, false, false),
        };
        if is_dir {
            collect(&entry.path(), &key, out)?;
        } else if is_temp_name(&name) {
            continue;
        } else if is_file {
            let size = entry.metadata().map(|m| m.len()).unwrap_or(0);
            out.push((key, size));
        } else if is_symlink {
            if let Ok(metadata) = fs::metadata(entry.path()) {
                out.push((key, metadata.len()));
            }
        }
    }
    Ok(())
}

pub fn list_assets_sized(base: &Path) -> Result<Vec<(String, u64)>, String> {
    let mut out = Vec::new();
    collect(&base.join(ASSET_DIR), ASSET_DIR, &mut out)?;
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("risu-asset-batch-{}-{}", name, uuid::Uuid::new_v4().simple()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn frame(key: &str, data: &[u8]) -> Vec<u8> {
        let mut out = Vec::new();
        out.extend_from_slice(&(key.len() as u32).to_le_bytes());
        out.extend_from_slice(key.as_bytes());
        out.extend_from_slice(&(data.len() as u32).to_le_bytes());
        out.extend_from_slice(data);
        out
    }

    fn body(entries: &[(&str, &[u8])]) -> Vec<u8> {
        entries.iter().flat_map(|(key, data)| frame(key, data)).collect()
    }

    /// Every file under `dir`, relative with `/`, sorted.
    fn tree(dir: &Path) -> Vec<String> {
        fn walk(dir: &Path, prefix: &str, out: &mut Vec<String>) {
            let Ok(entries) = fs::read_dir(dir) else { return };
            for entry in entries {
                let entry = entry.unwrap();
                let name = entry.file_name().to_string_lossy().into_owned();
                let rel = if prefix.is_empty() { name } else { format!("{}/{}", prefix, name) };
                if entry.file_type().unwrap().is_dir() {
                    out.push(format!("{}/", rel));
                    walk(&entry.path(), &rel, out);
                } else {
                    out.push(rel);
                }
            }
        }
        let mut out = Vec::new();
        walk(dir, "", &mut out);
        out.sort();
        out
    }

    fn temps_in(dir: &Path) -> Vec<String> {
        tree(dir).into_iter().filter(|p| is_temp_name(p.rsplit('/').next().unwrap())).collect()
    }

    /// The real file system with optional faults, a record of steps and an
    /// optional delay that scrambles the order in which workers finish.
    #[derive(Default)]
    struct Probe {
        /// `create_synced` fails when the payload equals this; a cut temp is left behind.
        fail_write_payload: Option<Vec<u8>>,
        /// `create_synced` fails after the whole payload was written (the flush failed).
        fail_sync_payload: Option<Vec<u8>>,
        /// `rename` fails when the target's file name equals this.
        fail_rename_name: Option<String>,
        /// `sync_dir` fails for exactly these directories.
        fail_sync_dirs: Vec<PathBuf>,
        scramble: bool,
        created: Mutex<HashSet<PathBuf>>,
        dir_flushes: Mutex<Vec<PathBuf>>,
        removes: Mutex<Vec<PathBuf>>,
        create_dirs: Mutex<Vec<PathBuf>>,
    }

    impl FileOps for Probe {
        fn create_synced(&self, temp: &Path, bytes: &[u8]) -> io::Result<()> {
            if self.scramble {
                let first = bytes.first().copied().unwrap_or(0) as u64;
                std::thread::sleep(Duration::from_millis(40u64.saturating_sub(first)));
            }
            if self.fail_write_payload.as_deref() == Some(bytes) {
                fs::write(temp, &bytes[..bytes.len() / 2])?;
                return Err(io::Error::new(io::ErrorKind::Other, "disk full"));
            }
            if self.fail_sync_payload.as_deref() == Some(bytes) {
                fs::write(temp, bytes)?;
                return Err(io::Error::new(io::ErrorKind::Other, "sync failed"));
            }
            RealOps.create_synced(temp, bytes)?;
            lock(&self.created).insert(temp.to_path_buf());
            Ok(())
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
            // A rename of a temp that was not written and flushed first is a defect.
            assert!(lock(&self.created).contains(from), "renamed a temp that was never written and flushed");
            if self.fail_rename_name.as_deref() == to.file_name().and_then(|n| n.to_str()) {
                return Err(io::Error::new(io::ErrorKind::PermissionDenied, "rename blocked"));
            }
            RealOps.rename(from, to)
        }
        fn sync_dir(&self, dir: &Path) -> io::Result<()> {
            lock(&self.dir_flushes).push(dir.to_path_buf());
            if self.fail_sync_dirs.iter().any(|failing| failing == dir) {
                return Err(io::Error::new(io::ErrorKind::Other, "flush failed"));
            }
            RealOps.sync_dir(dir)
        }
        fn remove(&self, path: &Path) -> io::Result<()> {
            lock(&self.removes).push(path.to_path_buf());
            RealOps.remove(path)
        }
        fn sleep_ms(&self, _ms: u64) {}
        fn temp_name(&self) -> String {
            RealOps.temp_name()
        }
        fn create_dir_all(&self, dir: &Path) -> io::Result<()> {
            lock(&self.create_dirs).push(dir.to_path_buf());
            fs::create_dir_all(dir)
        }
    }

    fn put(base: &Path, entries: &[(&str, &[u8])]) -> Vec<Outcome> {
        put_batch_with(&Probe::default(), base, &body(entries), MAX_WORKERS).unwrap()
    }

    // ----- parsing and call errors ------------------------------------------------

    #[test]
    fn a_well_formed_body_writes_every_file_and_answers_in_input_order() {
        let base = scratch("basic");
        let results = put(&base, &[("assets/a", b"one"), ("assets/d/e/b", b"two"), ("assets/c", b"")]);
        assert_eq!(results, vec![Outcome::Flushed(true), Outcome::Flushed(true), Outcome::Flushed(true)]);
        assert_eq!(fs::read(base.join("assets").join("a")).unwrap(), b"one");
        assert_eq!(fs::read(base.join("assets").join("d").join("e").join("b")).unwrap(), b"two");
        assert_eq!(fs::read(base.join("assets").join("c")).unwrap(), b"");
        assert!(temps_in(&base).is_empty());
        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn an_empty_body_is_an_empty_result() {
        let base = scratch("empty");
        assert_eq!(put_batch_with(&Probe::default(), &base, &[], MAX_WORKERS).unwrap(), vec![]);
        assert!(tree(&base).is_empty());
        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn a_malformed_body_is_a_call_error_and_nothing_is_written() {
        let base = scratch("malformed");
        let good = frame("assets/a", b"abc");
        let mut cases: Vec<Vec<u8>> = Vec::new();
        // Trailing bytes too short for a frame.
        cases.push([good.clone(), vec![1, 0]].concat());
        // Key length beyond the body.
        cases.push([good.clone(), 99u32.to_le_bytes().to_vec(), b"x".to_vec()].concat());
        // Data length beyond the body.
        let mut cut = frame("assets/b", b"abcdef");
        cut.truncate(cut.len() - 2);
        cases.push([good.clone(), cut].concat());
        // Missing data length.
        let mut no_len = good.clone();
        no_len.extend_from_slice(&4u32.to_le_bytes());
        no_len.extend_from_slice(b"abcd");
        cases.push(no_len);
        // Key that is not UTF-8.
        let mut bad_utf8 = Vec::new();
        bad_utf8.extend_from_slice(&2u32.to_le_bytes());
        bad_utf8.extend_from_slice(&[0xFF, 0xFE]);
        bad_utf8.extend_from_slice(&0u32.to_le_bytes());
        cases.push([good.clone(), bad_utf8].concat());
        // A length that would overflow when added to the position.
        let mut huge = Vec::new();
        huge.extend_from_slice(&u32::MAX.to_le_bytes());
        cases.push([good.clone(), huge].concat());
        for case in cases {
            let error = put_batch_with(&Probe::default(), &base, &case, MAX_WORKERS).unwrap_err();
            assert!(error.starts_with("malformed:"), "{}", error);
        }
        assert!(tree(&base).is_empty(), "a call error must leave the disk alone");
        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn a_body_that_is_not_raw_is_refused_with_the_not_raw_prefix() {
        for value in [serde_json::json!([1, 2, 3]), serde_json::json!({ "a": 1 }), serde_json::Value::Null] {
            let error = raw_body(&tauri::ipc::InvokeBody::Json(value)).unwrap_err();
            assert!(error.starts_with("not-raw:"), "{}", error);
        }
        let raw = tauri::ipc::InvokeBody::Raw(vec![1, 2, 3]);
        assert_eq!(raw_body(&raw).unwrap(), &[1, 2, 3]);
    }

    // ----- key rules --------------------------------------------------------------

    #[test]
    fn put_refuses_keys_outside_assets_or_failing_the_creatable_rules_and_writes_the_rest() {
        let base = scratch("put-rules");
        let refused = [
            "blocks/head",
            "head",
            "../x",
            "assets/../blocks/x",
            "assets/.x",
            "assets/a/.x",
            "assets/",
            "assets",
            "/assets/a",
            "assets//a",
            "assets/a/",
            "assets/a\\b",
            "assets/a:b",
            "assets/a<b",
            "assets/a.",
            "assets/a ",
            "assets/ ",
            "assets/...",
            "assets/. .",
            "assets/risu-write-0123456789abcdef.tmp",
            "C:/assets/a",
            "",
        ];
        let mut entries: Vec<(&str, &[u8])> = refused.iter().map(|k| (*k, b"x".as_slice())).collect();
        entries.push(("assets/ok", b"fine"));
        let results = put(&base, &entries);
        for (index, key) in refused.iter().enumerate() {
            assert!(matches!(results[index], Outcome::Invalid(_)), "should refuse {:?}: {:?}", key, results[index]);
        }
        assert_eq!(results[refused.len()], Outcome::Flushed(true));
        assert_eq!(tree(&base), vec!["assets/", "assets/ok"]);
        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn dot_and_space_only_segments_are_refused_by_the_guard_for_both_directions() {
        let base = PathBuf::from("base");
        for key in ["assets/ ", "assets/..", "assets/ .", "assets/a/ /b", "assets/a/.../b", "assets/."] {
            assert!(guarded_asset_path(&base, key, false).is_err(), "should refuse {:?}", key);
        }
        for key in ["assets/a", "assets/a/b.c", "assets/a.", "assets/x y"] {
            assert!(guarded_asset_path(&base, key, false).is_ok(), "should accept {:?}", key);
        }
        assert!(guarded_asset_path(&base, "blocks/x", false).is_err());
        assert!(guarded_asset_path(&base, "assets", false).is_err());
    }

    #[test]
    fn a_refused_key_in_the_middle_does_not_stop_the_others_and_results_keep_input_order() {
        let base = scratch("mid");
        let results = put(&base, &[("assets/a", b"1"), ("blocks/x", b"2"), ("assets/c", b"3"), ("assets/.d", b"4")]);
        assert_eq!(results[0], Outcome::Flushed(true));
        assert!(matches!(results[1], Outcome::Invalid(_)));
        assert_eq!(results[2], Outcome::Flushed(true));
        assert!(matches!(results[3], Outcome::Invalid(_)));
        assert!(!base.join("blocks").exists());
        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn addressable_rules_mirror_the_page_rules_on_each_platform() {
        // Both platforms.
        for windows in [false, true] {
            for key in ["", "/assets/a", "\\assets\\a", "C:x", "c:/x", "assets//a", "assets/./a", "assets/../a", "assets/a/", "assets\0a"] {
                assert!(addressable_violation(key, windows).is_some(), "should refuse {:?} (windows={})", key, windows);
            }
            for key in ["assets/a", "assets/a.", "assets/a b", "assets/.hidden", "assets/a<b", "assets/x/y.png"] {
                assert!(addressable_violation(key, windows).is_none(), "should accept {:?} (windows={})", key, windows);
            }
        }
        // Windows splits on both separators and refuses a colon.
        assert!(addressable_violation("assets/a\\..\\b", true).is_some());
        assert!(addressable_violation("assets\\a", true).is_none());
        assert!(addressable_violation("assets/a\\\\b", true).is_some());
        assert!(addressable_violation("assets/a:b", true).is_some());
        assert!(addressable_violation("assets/a::$DATA", true).is_some());
        // POSIX keeps a backslash and a colon as ordinary characters.
        assert!(addressable_violation("assets/a\\..\\b", false).is_none());
        assert!(addressable_violation("assets/a:b", false).is_none());
    }

    #[test]
    fn the_addressable_set_is_wider_than_the_creatable_set() {
        // Names upstream stored stay readable: a trailing dot, a leading dot, a colon on POSIX.
        let base = scratch("wide");
        let assets = base.join("assets");
        fs::create_dir_all(&assets).unwrap();
        fs::write(assets.join("hash."), b"empty extension").unwrap();
        fs::write(assets.join(".hidden"), b"dot").unwrap();
        let keys = vec!["assets/hash.".to_string(), "assets/.hidden".to_string()];
        let out = get_batch_with(&base, &keys, false, CHUNK_MAX, RESPONSE_MAX);
        let frames = read_frames(&out);
        assert_eq!(frames[0], (STATUS_OK, b"empty extension".to_vec()));
        assert_eq!(frames[1], (STATUS_OK, b"dot".to_vec()));
        fs::remove_dir_all(&base).unwrap();
    }

    // ----- faults -----------------------------------------------------------------

    fn fault_run(probe: Probe, k_payload: &[u8]) -> (PathBuf, Vec<Outcome>, Probe) {
        let base = scratch("fault");
        let assets = base.join("assets");
        fs::create_dir_all(assets.join("d")).unwrap();
        fs::write(assets.join("d").join("k"), b"old bytes of k").unwrap();
        let entries: Vec<(&str, &[u8])> = vec![
            ("assets/d/a", b"payload a"),
            ("assets/d/b", b"payload b"),
            ("assets/d/k", k_payload),
            ("assets/d/c", b"payload c"),
            ("assets/e/d", b"payload d"),
        ];
        let results = put_batch_with(&probe, &base, &body(&entries), MAX_WORKERS).unwrap();
        (base, results, probe)
    }

    fn assert_k_failed_others_fine(base: &Path, results: &[Outcome]) {
        assert!(matches!(results[2], Outcome::Error(_)), "{:?}", results[2]);
        for index in [0, 1, 3, 4] {
            assert_eq!(results[index], Outcome::Flushed(true));
        }
        let assets = base.join("assets");
        assert_eq!(fs::read(assets.join("d").join("k")).unwrap(), b"old bytes of k");
        assert_eq!(fs::read(assets.join("d").join("a")).unwrap(), b"payload a");
        assert_eq!(fs::read(assets.join("d").join("b")).unwrap(), b"payload b");
        assert_eq!(fs::read(assets.join("d").join("c")).unwrap(), b"payload c");
        assert_eq!(fs::read(assets.join("e").join("d")).unwrap(), b"payload d");
        assert!(temps_in(base).is_empty(), "no temp may remain: {:?}", temps_in(base));
    }

    #[test]
    fn a_write_fault_on_one_entry_removes_its_temp_keeps_its_target_and_spares_the_others() {
        let probe = Probe { fail_write_payload: Some(b"new k that fails".to_vec()), ..Probe::default() };
        let (base, results, probe) = fault_run(probe, b"new k that fails");
        assert_k_failed_others_fine(&base, &results);
        assert_eq!(lock(&probe.removes).len(), 1);
        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn a_flush_fault_on_one_entry_removes_its_complete_temp_and_keeps_its_target() {
        let probe = Probe { fail_sync_payload: Some(b"new k unsynced".to_vec()), ..Probe::default() };
        let (base, results, _) = fault_run(probe, b"new k unsynced");
        assert_k_failed_others_fine(&base, &results);
        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn a_rename_fault_on_one_entry_removes_its_temp_keeps_its_target_and_spares_the_others() {
        let probe = Probe { fail_rename_name: Some("k".to_string()), ..Probe::default() };
        let (base, results, _) = fault_run(probe, b"new k renamed");
        assert_k_failed_others_fine(&base, &results);
        fs::remove_dir_all(&base).unwrap();
    }

    #[cfg(windows)]
    #[test]
    fn a_rename_blocked_by_another_handle_is_retried_and_then_succeeds() {
        struct Blocked(AtomicUsize);
        impl FileOps for Blocked {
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
                if self.0.fetch_add(1, Ordering::SeqCst) < 3 {
                    return Err(io::Error::from_raw_os_error(32));
                }
                RealOps.rename(from, to)
            }
            fn sync_dir(&self, dir: &Path) -> io::Result<()> {
                RealOps.sync_dir(dir)
            }
            fn remove(&self, path: &Path) -> io::Result<()> {
                RealOps.remove(path)
            }
            fn sleep_ms(&self, _ms: u64) {}
            fn temp_name(&self) -> String {
                RealOps.temp_name()
            }
        }
        let base = scratch("retry");
        let outcomes = put_batch_with(&Blocked(AtomicUsize::new(0)), &base, &body(&[("assets/a", b"bytes")]), 1).unwrap();
        assert_eq!(outcomes, vec![Outcome::Flushed(true)]);
        assert_eq!(fs::read(base.join("assets").join("a")).unwrap(), b"bytes");
        assert!(temps_in(&base).is_empty());
        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn a_directory_that_cannot_be_created_is_an_error_for_that_entry_only() {
        let base = scratch("not-a-dir");
        let assets = base.join("assets");
        fs::create_dir_all(&assets).unwrap();
        fs::write(assets.join("blocker"), b"i am a file").unwrap();
        let results = put(&base, &[("assets/blocker/x", b"1"), ("assets/y", b"2")]);
        assert!(matches!(results[0], Outcome::Error(_)), "{:?}", results[0]);
        assert_eq!(results[1], Outcome::Flushed(true));
        assert_eq!(fs::read(assets.join("blocker")).unwrap(), b"i am a file");
        assert!(temps_in(&base).is_empty());
        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn every_written_file_is_flushed_before_its_rename_and_replaces_an_existing_target() {
        let base = scratch("replace");
        let assets = base.join("assets");
        fs::create_dir_all(&assets).unwrap();
        fs::write(assets.join("a"), b"old").unwrap();
        let probe = Probe::default();
        let results = put_batch_with(&probe, &base, &body(&[("assets/a", b"new longer"), ("assets/b", b"b")]), 4).unwrap();
        assert_eq!(results, vec![Outcome::Flushed(true), Outcome::Flushed(true)]);
        assert_eq!(fs::read(assets.join("a")).unwrap(), b"new longer");
        fs::remove_dir_all(&base).unwrap();
    }

    // ----- directory flushes ------------------------------------------------------

    #[test]
    fn touched_directories_and_the_parents_of_new_directories_are_flushed() {
        let base = scratch("flush");
        let probe = Probe::default();
        let results = put_batch_with(&probe, &base, &body(&[("assets/gen/x", b"bytes")]), 4).unwrap();
        assert_eq!(results, vec![Outcome::Flushed(true)]);
        // The target directory, then the parent of `assets` (the base) and `assets` itself.
        let flushes = lock(&probe.dir_flushes).clone();
        assert_eq!(flushes.len(), 1 + 2, "{:?}", flushes);
        assert!(flushes.contains(&base.join("assets").join("gen")));
        assert!(flushes.contains(&base));
        assert!(flushes.contains(&base.join("assets")));
        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn a_failed_directory_flush_marks_only_the_entries_that_depend_on_it() {
        let base = scratch("flush-status");
        fs::create_dir_all(base.join("assets").join("bad")).unwrap();
        fs::create_dir_all(base.join("assets").join("good")).unwrap();
        let probe = Probe { fail_sync_dirs: vec![base.join("assets").join("bad")], ..Probe::default() };
        let entries = [("assets/bad/a", b"1".as_slice()), ("assets/good/b", b"2"), ("assets/bad/c", b"3")];

        let results = put_batch_with(&probe, &base, &body(&entries), 4).unwrap();

        assert_eq!(results, vec![Outcome::Flushed(false), Outcome::Flushed(true), Outcome::Flushed(false)]);
        assert_eq!(fs::read(base.join("assets").join("bad").join("a")).unwrap(), b"1");
        assert!(temps_in(&base).is_empty());
        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn a_failed_flush_of_a_new_directorys_parent_marks_the_entries_beneath_it() {
        let base = scratch("flush-status-new");
        fs::create_dir_all(base.join("assets")).unwrap();
        // `assets/fresh` is new, so its entry lives in `assets`; `assets/old` is not new.
        fs::create_dir_all(base.join("assets").join("old")).unwrap();
        let probe = Probe { fail_sync_dirs: vec![base.join("assets")], ..Probe::default() };
        let entries = [("assets/fresh/deep/a", b"1".as_slice()), ("assets/old/b", b"2")];

        let results = put_batch_with(&probe, &base, &body(&entries), 4).unwrap();

        assert_eq!(results, vec![Outcome::Flushed(false), Outcome::Flushed(true)]);
        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn each_directory_is_flushed_once_and_an_existing_directory_adds_no_parent_flush() {
        let base = scratch("flush-once");
        fs::create_dir_all(base.join("assets").join("d")).unwrap();
        let probe = Probe::default();
        let entries = [("assets/d/a", b"1".as_slice()), ("assets/d/b", b"2"), ("assets/d/c", b"3"), ("assets/top", b"4")];
        put_batch_with(&probe, &base, &body(&entries), 4).unwrap();
        let mut flushes = lock(&probe.dir_flushes).clone();
        flushes.sort();
        assert_eq!(flushes, vec![base.join("assets"), base.join("assets").join("d")]);
        assert!(lock(&probe.create_dirs).is_empty(), "existing directories are not created again");
        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn a_directory_shared_by_many_entries_is_created_once() {
        let base = scratch("shared-dir");
        let probe = Probe::default();
        let names: Vec<String> = (0..20).map(|i| format!("assets/x/y/f{}", i)).collect();
        let entries: Vec<(&str, &[u8])> = names.iter().map(|n| (n.as_str(), b"z".as_slice())).collect();
        put_batch_with(&probe, &base, &body(&entries), 4).unwrap();
        assert_eq!(lock(&probe.create_dirs).len(), 1);
        // assets/x/y created: the parents of assets, x and y plus y itself.
        assert_eq!(lock(&probe.dir_flushes).len(), 1 + 3);
        fs::remove_dir_all(&base).unwrap();
    }

    // ----- order, duplicates, workers ----------------------------------------------

    #[test]
    fn results_stay_in_input_order_when_workers_finish_out_of_order() {
        let base = scratch("order");
        let names: Vec<String> = (0..40).map(|i| format!("assets/f{:02}", i)).collect();
        let datas: Vec<Vec<u8>> = (0..40u8).map(|i| vec![i, i, i]).collect();
        let mut entries: Vec<(&str, &[u8])> = names.iter().zip(&datas).map(|(n, d)| (n.as_str(), d.as_slice())).collect();
        entries.insert(7, ("blocks/bad", b"x"));
        entries.insert(20, ("assets/.bad", b"x"));
        let probe = Probe { scramble: true, ..Probe::default() };
        let results = put_batch_with(&probe, &base, &body(&entries), 4).unwrap();
        assert_eq!(results.len(), entries.len());
        for (index, (key, data)) in entries.iter().enumerate() {
            if key.contains("bad") {
                assert!(matches!(results[index], Outcome::Invalid(_)), "{}", key);
            } else {
                assert_eq!(results[index], Outcome::Flushed(true), "{}", key);
                assert_eq!(fs::read(base.join(key)).unwrap(), *data);
            }
        }
        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn the_last_duplicate_key_in_input_order_wins_even_with_several_workers() {
        let base = scratch("dup");
        for round in 0..10 {
            let mut entries: Vec<(String, Vec<u8>)> = Vec::new();
            for i in 0..12 {
                entries.push((format!("assets/other{}", i), vec![i as u8]));
            }
            entries.insert(1, ("assets/dup".to_string(), b"first".to_vec()));
            entries.insert(6, ("assets/dup".to_string(), b"second".to_vec()));
            entries.push(("assets/dup".to_string(), format!("last{}", round).into_bytes()));
            let refs: Vec<(&str, &[u8])> = entries.iter().map(|(k, d)| (k.as_str(), d.as_slice())).collect();
            let probe = Probe { scramble: true, ..Probe::default() };
            let results = put_batch_with(&probe, &base, &body(&refs), 4).unwrap();
            assert!(results.iter().all(|r| *r == Outcome::Flushed(true)));
            assert_eq!(fs::read(base.join("assets").join("dup")).unwrap(), format!("last{}", round).into_bytes());
        }
        assert!(temps_in(&base).is_empty());
        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn keys_that_differ_only_by_case_are_written_in_input_order_by_one_worker() {
        let base = scratch("case");
        let entries: Vec<(&str, &[u8])> = vec![("assets/Same", b"upper"), ("assets/same", b"lower")];
        let results = put(&base, &entries);
        assert_eq!(results, vec![Outcome::Flushed(true), Outcome::Flushed(true)]);
        // On a case-insensitive file system the second write is what stays.
        let on_disk = tree(&base.join("assets"));
        if on_disk.len() == 1 {
            assert_eq!(fs::read(base.join("assets").join("Same")).unwrap(), b"lower");
        }
        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn a_one_entry_batch_stores_the_data_and_refuses_a_bad_key() {
        let base = scratch("single");
        let big = [7u8; 300_000];
        assert_eq!(put(&base, &[("assets/n/big", &big)]), vec![Outcome::Flushed(true)]);
        assert_eq!(fs::read(base.join("assets").join("n").join("big")).unwrap(), vec![7u8; 300_000]);
        assert!(matches!(put(&base, &[("blocks/head", b"x")])[0], Outcome::Invalid(_)));
        assert!(!base.join("blocks").exists());
        let json = put_assets_batch(&base, &body(&[("assets/../x", b"x")])).unwrap();
        assert_eq!(json[0]["k"], "invalid");
        assert!(json[0]["reason"].is_string());
        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn the_json_shape_of_each_outcome_is_the_contract() {
        assert_eq!(Outcome::Ok.to_json(), json!({ "k": "ok" }));
        assert_eq!(Outcome::Flushed(true).to_json(), json!({ "k": "ok", "flushed": true }));
        assert_eq!(Outcome::Flushed(false).to_json(), json!({ "k": "ok", "flushed": false }));
        assert_eq!(Outcome::Invalid("r".into()).to_json(), json!({ "k": "invalid", "reason": "r" }));
        assert_eq!(Outcome::Error("m".into()).to_json(), json!({ "k": "error", "message": "m" }));
        let base = scratch("json");
        let value = put_assets_batch(&base, &body(&[("assets/a", b"1"), ("x", b"2")])).unwrap();
        assert_eq!(value[0], json!({ "k": "ok", "flushed": true }));
        assert_eq!(value[1]["k"], "invalid");
        fs::remove_dir_all(&base).unwrap();
    }

    // ----- base64 body ------------------------------------------------------------

    fn b64(bytes: &[u8]) -> String {
        general_purpose::STANDARD.encode(bytes)
    }

    #[test]
    fn a_base64_body_gives_the_outcomes_and_files_of_the_raw_body() {
        let entries: [(&str, &[u8]); 4] = [("assets/a", b"one"), ("assets/d/e/b", b"two"), ("blocks/x", b"no"), ("assets/c", b"")];
        let raw_base = scratch("b64-raw");
        let b64_base = scratch("b64-enc");
        let raw = put_assets_batch(&raw_base, &body(&entries)).unwrap();
        let encoded = put_assets_batch_b64(&b64_base, &b64(&body(&entries))).unwrap();
        assert_eq!(raw, encoded);
        assert_eq!(tree(&raw_base), tree(&b64_base));
        assert_eq!(fs::read(b64_base.join("assets").join("d").join("e").join("b")).unwrap(), b"two");
        assert!(!b64_base.join("blocks").exists());
        fs::remove_dir_all(&raw_base).unwrap();
        fs::remove_dir_all(&b64_base).unwrap();
    }

    // ----- staged body ------------------------------------------------------------

    const STAGED_ID: &str = "0123456789abcdef";
    const STAGED_ID_BYTES: [u8; 8] = [0x01, 0x23, 0x45, 0x67, 0x89, 0xab, 0xcd, 0xef];

    /// Stages `body` at (`STAGED_ID`, 0) from a frame laid out as the page's `encodeStageFrame` does, and asserts the ack is 0.
    fn stage_batch(stage: &Stage, body: &[u8]) {
        let mut stage_frame = Vec::with_capacity(crate::chunk_stage::HEADER_BYTES + body.len());
        stage_frame.extend_from_slice(b"RSTG");
        stage_frame.extend_from_slice(&[1, 0, 0, 0]);
        stage_frame.extend_from_slice(&STAGED_ID_BYTES);
        stage_frame.extend_from_slice(&0u64.to_le_bytes());
        stage_frame.extend_from_slice(&(body.len() as u32).to_le_bytes());
        stage_frame.extend_from_slice(&7u32.to_le_bytes());
        stage_frame.extend_from_slice(body);
        let packed = crate::chunk_stage::stage_frame_with(stage, std::time::Instant::now(), stage_frame.len(), |start, buf| {
            buf.copy_from_slice(&stage_frame[start..start + buf.len()]);
            Ok(())
        });
        assert_eq!(packed, crate::chunk_stage::pack_result(7, crate::chunk_stage::STATUS_OK));
    }

    fn data_dir(base: &Path) -> impl FnOnce() -> Result<PathBuf, String> + '_ {
        move || Ok(base.to_path_buf())
    }

    /// Every file under `dir` with its bytes, by relative path.
    fn files(dir: &Path) -> std::collections::BTreeMap<String, Vec<u8>> {
        tree(dir)
            .into_iter()
            .filter(|path| !path.ends_with('/'))
            .map(|path| {
                let bytes = fs::read(dir.join(&path)).unwrap();
                (path, bytes)
            })
            .collect()
    }

    fn patterned(len: usize) -> Vec<u8> {
        (0..len).map(|i| (i * 7 % 251) as u8).collect()
    }

    #[test]
    fn a_staged_body_gives_the_outcomes_and_file_bytes_of_the_base64_body() {
        let large = patterned(7 * 1024 * 1024 + 512 * 1024);
        let entries: [(&str, &[u8]); 5] = [
            ("assets/a", b"one"),
            ("assets/d/e/b", b"two"),
            ("blocks/x", b"no"),
            ("assets/c", b""),
            ("assets/large", &large),
        ];
        let staged_body = body(&entries);
        let stage = Stage::new();
        stage_batch(&stage, &staged_body);
        let staged_base = scratch("staged-commit");
        let b64_base = scratch("staged-b64");
        let staged = put_staged_assets_batch_with(&stage, data_dir(&staged_base), STAGED_ID, staged_body.len() as u64).unwrap();
        let encoded = put_assets_batch_b64(&b64_base, &b64(&staged_body)).unwrap();
        assert_eq!(staged, encoded);
        assert_eq!(staged[2]["k"], "invalid");
        let staged_files = files(&staged_base);
        assert_eq!(staged_files, files(&b64_base));
        assert_eq!(staged_files["assets/d/e/b"], b"two");
        assert_eq!(staged_files["assets/large"], large);
        assert!(!staged_base.join("blocks").exists());
        assert_eq!(stage.status(), Ok((0, 0)));
        fs::remove_dir_all(&staged_base).unwrap();
        fs::remove_dir_all(&b64_base).unwrap();
    }

    #[test]
    fn every_refused_staged_commit_consumes_the_entry_and_writes_nothing() {
        use crate::chunk_stage::{FrameHeader, FAULT_LENGTH, FAULT_MISSING, FAULT_UNAVAILABLE};
        let good = body(&[("assets/a", b"abc")]);
        let mut cut = frame("assets/b", b"abcdef");
        cut.truncate(cut.len() - 2);
        let base = scratch("staged-refused");

        // Nothing staged: the first fault.
        let stage = Stage::new();
        assert_eq!(put_staged_assets_batch_with(&stage, data_dir(&base), STAGED_ID, 3).unwrap_err(), FAULT_MISSING);

        // A length the entry does not have: the second fault, and the entry is taken.
        stage_batch(&stage, &good);
        assert_eq!(put_staged_assets_batch_with(&stage, data_dir(&base), STAGED_ID, good.len() as u64 + 1).unwrap_err(), FAULT_LENGTH);
        assert_eq!(stage.take(STAGED_ID, 0), Ok(None));

        // A poisoned stage: the third fault. A panicking fill poisons the stage lock and is never recovered.
        let poisoned = Stage::new();
        let header = FrameHeader { id: STAGED_ID.to_string(), offset: 0, length: 1, seq: 0 };
        let joined = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            let _ = poisoned.put_with(&header, std::time::Instant::now(), |_| panic!("poison the stage lock"));
        }));
        assert!(joined.is_err());
        assert_eq!(put_staged_assets_batch_with(&poisoned, data_dir(&base), STAGED_ID, 1).unwrap_err(), FAULT_UNAVAILABLE);

        // A body above the batch cap: refused, and the entry is taken. Only `put_with` can stage it, because a frame is capped.
        let over = FrameHeader { id: STAGED_ID.to_string(), offset: 0, length: MAX_B64_BODY_BYTES + 1, seq: 0 };
        stage.put_with(&over, std::time::Instant::now(), |_| Ok(())).unwrap();
        let error = put_staged_assets_batch_with(&stage, data_dir(&base), STAGED_ID, over.length as u64).unwrap_err();
        assert!(error.contains("larger"), "{}", error);
        assert_eq!(stage.take(STAGED_ID, 0), Ok(None));

        // A failing data directory lookup: its error, and the entry is taken.
        stage_batch(&stage, &good);
        let lookup = put_staged_assets_batch_with(&stage, || Err("no data directory".to_string()), STAGED_ID, good.len() as u64);
        assert_eq!(lookup.unwrap_err(), "no data directory");
        assert_eq!(stage.take(STAGED_ID, 0), Ok(None));

        // A malformed body: `malformed:` with nothing written, and the entry is taken.
        let malformed = [frame("assets/a", b"abc"), cut].concat();
        stage_batch(&stage, &malformed);
        let error = put_staged_assets_batch_with(&stage, data_dir(&base), STAGED_ID, malformed.len() as u64).unwrap_err();
        assert!(error.starts_with("malformed:"), "{}", error);
        assert_eq!(stage.take(STAGED_ID, 0), Ok(None));

        assert!(tree(&base).is_empty());
        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn an_invalid_base64_body_is_a_call_error_and_nothing_is_written() {
        let base = scratch("b64-bad");
        let good = b64(&body(&[("assets/a", b"abc")]));
        let url_safe = general_purpose::URL_SAFE.encode(body(&[("assets/a", &[0xFB, 0xFF, 0xFE][..])]));
        assert!(url_safe.contains('-') || url_safe.contains('_'), "the fixture must differ from the standard alphabet");
        let cases = [
            format!("{} ", good),
            format!("{}\n", good),
            format!("{}!", good),
            good[..good.len() - 1].to_string(),
            url_safe,
        ];
        for case in &cases {
            let error = put_assets_batch_b64(&base, case).unwrap_err();
            assert!(error.contains("base64"), "{}", error);
        }
        assert!(tree(&base).is_empty());
        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn a_malformed_frame_body_in_base64_is_a_call_error_and_nothing_is_written() {
        let base = scratch("b64-malformed");
        let mut cut = frame("assets/b", b"abcdef");
        cut.truncate(cut.len() - 2);
        let encoded = b64(&[frame("assets/a", b"abc"), cut].concat());
        assert!(put_assets_batch_b64(&base, &encoded).unwrap_err().starts_with("malformed:"));
        assert!(tree(&base).is_empty());
        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn a_base64_body_above_the_cap_is_refused_before_anything_is_written() {
        let base = scratch("b64-cap");
        let encoded = b64(&vec![0u8; MAX_B64_BODY_BYTES + 1]);
        assert!(put_assets_batch_b64(&base, &encoded).unwrap_err().contains("larger"));
        let huge = "A".repeat(MAX_B64_BODY_BYTES / 3 * 4 + 8);
        assert!(put_assets_batch_b64(&base, &huge).unwrap_err().contains("larger"));
        assert!(tree(&base).is_empty());
        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn an_oversize_encoded_string_is_refused_before_it_is_decoded() {
        // Not base64 at all: a decode would answer "not valid base64", so the size answer
        // proves the encoded length was checked first.
        let junk = "!".repeat(MAX_B64_BODY_BYTES / 3 * 4 + 8);
        assert!(decode_b64_body(&junk).unwrap_err().contains("larger"));
    }

    #[test]
    fn a_failed_frame_in_a_base64_batch_spares_the_frames_before_and_after_it() {
        let base = scratch("b64-partial");
        let probe = Probe { fail_rename_name: Some("f3".to_string()), ..Probe::default() };
        let entries: Vec<(String, Vec<u8>)> = (1..=6).map(|n| (format!("assets/f{}", n), format!("payload {}", n).into_bytes())).collect();
        let refs: Vec<(&str, &[u8])> = entries.iter().map(|(k, d)| (k.as_str(), d.as_slice())).collect();
        let decoded = decode_b64_body(&b64(&body(&refs))).unwrap();
        let results = put_batch_with(&probe, &base, &decoded, 4).unwrap();
        assert_eq!(results.len(), 6);
        for (index, result) in results.iter().enumerate() {
            if index == 2 {
                assert!(matches!(result, Outcome::Error(_)), "{:?}", result);
            } else {
                assert_eq!(*result, Outcome::Flushed(true), "frame {}", index + 1);
            }
        }
        for n in [1, 2, 4, 5, 6] {
            assert_eq!(fs::read(base.join("assets").join(format!("f{}", n))).unwrap(), format!("payload {}", n).into_bytes());
        }
        assert!(!base.join("assets").join("f3").exists());
        assert!(temps_in(&base).is_empty(), "{:?}", temps_in(&base));
        fs::remove_dir_all(&base).unwrap();
    }

    // ----- key rules shared with the page -------------------------------------------

    /// The key a parity case names: `{fill}` in `key` stands for `fill` repeated `times` times.
    fn parity_key(case: &Value) -> String {
        let key = case["key"].as_str().unwrap();
        match case["fill"].as_str() {
            Some(fill) => key.replace("{fill}", &fill.repeat(case["times"].as_u64().unwrap() as usize)),
            None => key.to_string(),
        }
    }

    #[test]
    fn the_key_rules_give_the_answers_of_the_table_the_page_tests_share() {
        let table: Value = serde_json::from_str(include_str!("../../src/ts/storage/tests/assetKeyParity.json")).unwrap();
        let cases = table.as_array().unwrap();
        assert!(cases.len() >= 30);
        let base = scratch("parity");
        for case in cases {
            let key = parity_key(case);
            let outcome = put_batch_with(&Probe::default(), &base, &body(&[(key.as_str(), b"x")]), 1).unwrap().remove(0);
            let accepted = !matches!(outcome, Outcome::Invalid(_));
            assert_eq!(accepted, case["accept"].as_bool().unwrap(), "{:?} ({}) gave {:?}", key, case["why"], outcome);
        }
        fs::remove_dir_all(&base).unwrap();
    }

    // ----- read -------------------------------------------------------------------

    fn read_frames(out: &[u8]) -> Vec<(u8, Vec<u8>)> {
        let mut frames = Vec::new();
        let mut at = 0;
        while at < out.len() {
            let status = out[at];
            let len = u32::from_le_bytes(out[at + 1..at + 5].try_into().unwrap()) as usize;
            frames.push((status, out[at + 5..at + 5 + len].to_vec()));
            at += 5 + len;
        }
        assert_eq!(at, out.len(), "exact consumption");
        frames
    }

    #[test]
    fn get_answers_one_frame_per_key_in_key_order_with_each_status() {
        let base = scratch("get");
        let assets = base.join("assets");
        fs::create_dir_all(assets.join("dir")).unwrap();
        fs::write(assets.join("a"), b"alpha").unwrap();
        fs::write(assets.join("empty"), b"").unwrap();
        let keys: Vec<String> = ["assets/a", "assets/nope", "blocks/head", "assets/empty", "../x", "assets/dir", "assets/a"]
            .iter()
            .map(|k| k.to_string())
            .collect();
        let frames = read_frames(&get_batch_with(&base, &keys, false, CHUNK_MAX, RESPONSE_MAX));
        assert_eq!(frames.len(), keys.len());
        assert_eq!(frames[0], (STATUS_OK, b"alpha".to_vec()));
        assert_eq!(frames[1], (STATUS_MISSING, vec![]));
        assert_eq!(frames[2].0, STATUS_INVALID);
        assert!(!frames[2].1.is_empty());
        assert_eq!(frames[3], (STATUS_OK, vec![]));
        assert_eq!(frames[4].0, STATUS_INVALID);
        assert_eq!(frames[5].0, STATUS_ERROR, "a directory holds no value");
        assert!(!frames[5].1.is_empty());
        assert_eq!(frames[6], (STATUS_OK, b"alpha".to_vec()));
        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn get_refuses_traversal_dot_only_segments_and_non_assets_keys() {
        let base = scratch("get-refuse");
        fs::write(base.join("secret"), b"top secret").unwrap();
        fs::create_dir_all(base.join("assets")).unwrap();
        let keys: Vec<String> = [
            "assets/../secret",
            "../secret",
            "assets/..",
            "assets/ ",
            "assets/...",
            "assets/a/../../secret",
            "blocks/head",
            "assets",
            "assets/",
            "/etc/passwd",
            "",
        ]
        .iter()
        .map(|k| k.to_string())
        .collect();
        for windows in [false, true] {
            let frames = read_frames(&get_batch_with(&base, &keys, windows, CHUNK_MAX, RESPONSE_MAX));
            assert_eq!(frames.len(), keys.len());
            for (index, frame) in frames.iter().enumerate() {
                assert_eq!(frame.0, STATUS_INVALID, "{:?} (windows={})", keys[index], windows);
            }
        }
        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn get_on_a_windows_platform_refuses_backslash_traversal_and_colons() {
        let base = scratch("get-win");
        let keys: Vec<String> = ["assets/a\\..\\..\\secret", "assets/a:b", "assets/a::$DATA", "assets\\a", "assets/x\\"]
            .iter()
            .map(|k| k.to_string())
            .collect();
        let frames = read_frames(&get_batch_with(&base, &keys, true, CHUNK_MAX, RESPONSE_MAX));
        for (index, frame) in frames.iter().enumerate() {
            assert_eq!(frame.0, STATUS_INVALID, "{:?}", keys[index]);
        }
        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn a_file_over_the_per_call_limit_answers_large_without_its_bytes() {
        assert_eq!(frame_length(0).unwrap(), 0);
        assert_eq!(frame_length(u64::from(u32::MAX)).unwrap(), u32::MAX);
        assert!(frame_length(u64::from(u32::MAX) + 1).is_err());
        assert!(frame_length(u64::MAX).is_err());

        let base = scratch("limit");
        let assets = base.join("assets");
        fs::create_dir_all(&assets).unwrap();
        fs::write(assets.join("fits"), vec![1u8; 10]).unwrap();
        fs::write(assets.join("big"), vec![2u8; 11]).unwrap();
        let keys: Vec<String> = ["assets/fits", "assets/big"].iter().map(|k| k.to_string()).collect();
        let frames = read_frames(&get_batch_with(&base, &keys, false, 10, 1000));
        assert_eq!(frames[0], (STATUS_OK, vec![1u8; 10]));
        assert_eq!(frames[1], (STATUS_LARGE, vec![]), "the bytes are not sent truncated or whole");
        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn a_large_file_in_the_middle_leaves_the_frames_around_it_intact() {
        let base = scratch("limit-middle");
        let assets = base.join("assets");
        fs::create_dir_all(&assets).unwrap();
        let first: Vec<u8> = (0..=255u8).cycle().take(3_000_000).collect();
        fs::write(assets.join("first"), &first).unwrap();
        fs::write(assets.join("big"), vec![9u8; 4_000_001]).unwrap();
        fs::write(assets.join("last"), b"tail").unwrap();
        let keys: Vec<String> = ["assets/first", "assets/big", "assets/gone", "assets/last"]
            .iter()
            .map(|k| k.to_string())
            .collect();
        let frames = read_frames(&get_batch_with(&base, &keys, false, 4_000_000, 4_000_000));
        assert_eq!(frames.len(), 4);
        assert_eq!(frames[0], (STATUS_OK, first));
        assert_eq!(frames[1], (STATUS_LARGE, vec![]));
        assert_eq!(frames[2], (STATUS_MISSING, vec![]));
        assert_eq!(frames[3], (STATUS_OK, b"tail".to_vec()));
        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn the_route_merges_letter_case_variants_that_a_plain_lowercase_keeps_apart() {
        for (a, b) in [("assets/\u{17f}.png", "assets/s.png"), ("assets/\u{3c2}", "assets/\u{3c3}"), ("assets/\u{b5}", "assets/\u{3bc}"), ("assets/A", "assets/a")] {
            assert_eq!(route_key(a), route_key(b), "{:?} and {:?}", a, b);
        }
        assert_ne!(route_key("assets/a"), route_key("assets/b"));
    }

    #[test]
    fn the_last_of_two_keys_that_meet_in_the_case_round_trip_wins_in_input_order() {
        for round in 0..10 {
            let base = scratch("long-s");
            let mut entries: Vec<(String, Vec<u8>)> = (0..12).map(|i| (format!("assets/o{}", i), vec![i as u8])).collect();
            entries.insert(2, ("assets/\u{17f}.png".to_string(), b"long s first".to_vec()));
            entries.push(("assets/s.png".to_string(), format!("s last {}", round).into_bytes()));
            let refs: Vec<(&str, &[u8])> = entries.iter().map(|(k, d)| (k.as_str(), d.as_slice())).collect();
            let probe = Probe { scramble: true, ..Probe::default() };
            let results = put_batch_with(&probe, &base, &body(&refs), 4).unwrap();
            assert!(results.iter().all(|r| *r == Outcome::Flushed(true)));
            // On a file system that treats the two names as one file, the later entry is what stays.
            let s = base.join("assets").join("s.png");
            let long_s = base.join("assets").join("\u{17f}.png");
            let same_file = fs::read_dir(base.join("assets")).unwrap().filter(|e| {
                let name = e.as_ref().unwrap().file_name().to_string_lossy().into_owned();
                name.ends_with(".png")
            }).count() == 1;
            if same_file {
                assert_eq!(fs::read(if s.exists() { &s } else { &long_s }).unwrap(), format!("s last {}", round).into_bytes());
            }
            fs::remove_dir_all(&base).unwrap();
        }
    }

    #[test]
    fn a_batch_written_by_put_reads_back_identically() {
        let base = scratch("roundtrip");
        let payload: Vec<u8> = (0..=255u8).cycle().take(100_000).collect();
        let entries: Vec<(&str, &[u8])> = vec![("assets/h1", &payload), ("assets/sub/h2", b"two"), ("assets/h3", b"")];
        assert!(put(&base, &entries).iter().all(|r| *r == Outcome::Flushed(true)));
        let keys: Vec<String> = entries.iter().map(|(k, _)| k.to_string()).collect();
        let frames = read_frames(&get_assets_batch(&base, &keys));
        for (index, (_, data)) in entries.iter().enumerate() {
            assert_eq!(frames[index], (STATUS_OK, data.to_vec()));
        }
        fs::remove_dir_all(&base).unwrap();
    }

    // ----- read limits ------------------------------------------------------------

    /// Writes `assets/<name>` files of the given sizes (filled with the size's low byte).
    fn assets_of(base: &Path, files: &[(&str, usize)]) -> Vec<String> {
        let assets = base.join("assets");
        fs::create_dir_all(&assets).unwrap();
        for (name, size) in files {
            fs::write(assets.join(name), vec![*size as u8; *size]).unwrap();
        }
        files.iter().map(|(name, _)| format!("assets/{}", name)).collect()
    }

    fn statuses(frames: &[(u8, Vec<u8>)]) -> Vec<u8> {
        frames.iter().map(|f| f.0).collect()
    }

    #[test]
    fn the_response_budget_is_filled_to_the_byte_and_the_next_key_is_deferred() {
        let base = scratch("budget-exact");
        let keys = assets_of(&base, &[("a", 6), ("b", 4), ("c", 1)]);
        let frames = read_frames(&get_batch_with(&base, &keys, false, 10, 10));
        assert_eq!(statuses(&frames), vec![STATUS_OK, STATUS_OK, STATUS_DEFERRED]);
        assert_eq!(frames[0].1.len(), 6);
        assert_eq!(frames[1].1.len(), 4);
        assert!(frames[2].1.is_empty());
        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn once_a_file_is_deferred_every_later_key_is_deferred_whatever_it_is() {
        let base = scratch("budget-defer");
        let mut keys = assets_of(&base, &[("a", 6), ("b", 5), ("c", 1)]);
        keys.push("assets/gone".to_string());
        keys.push("../x".to_string());
        keys.push("assets/c".to_string());
        let frames = read_frames(&get_batch_with(&base, &keys, false, 10, 10));
        assert_eq!(
            statuses(&frames),
            vec![STATUS_OK, STATUS_DEFERRED, STATUS_DEFERRED, STATUS_DEFERRED, STATUS_DEFERRED, STATUS_DEFERRED]
        );
        assert!(frames[1..].iter().all(|f| f.1.is_empty()));
        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn the_first_file_is_always_admitted_up_to_the_per_call_limit() {
        let base = scratch("first-progress");
        let keys = assets_of(&base, &[("a", 10), ("b", 1)]);
        // The budget is below the per-call limit; the first file still goes through.
        let frames = read_frames(&get_batch_with(&base, &keys, false, 10, 4));
        assert_eq!(statuses(&frames), vec![STATUS_OK, STATUS_DEFERRED]);
        assert_eq!(frames[0].1.len(), 10);
        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn an_empty_file_fits_an_exhausted_budget() {
        let base = scratch("budget-empty");
        let keys = assets_of(&base, &[("a", 10), ("e", 0)]);
        let frames = read_frames(&get_batch_with(&base, &keys, false, 10, 10));
        assert_eq!(statuses(&frames), vec![STATUS_OK, STATUS_OK]);
        assert!(frames[1].1.is_empty());
        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn a_large_file_is_decided_from_metadata_and_does_not_defer_the_keys_after_it() {
        let base = scratch("large");
        let keys = assets_of(&base, &[("a", 6), ("big", 11), ("c", 1), ("d", 3)]);
        let frames = read_frames(&get_batch_with(&base, &keys, false, 10, 10));
        assert_eq!(statuses(&frames), vec![STATUS_OK, STATUS_LARGE, STATUS_OK, STATUS_OK]);
        assert!(frames[1].1.is_empty());
        assert_eq!(frames[3].1.len(), 3);
        // A file above the per-call limit is large even when it is also over the budget.
        let again = read_frames(&get_batch_with(&base, &keys[1..2], false, 10, 5));
        assert_eq!(statuses(&again), vec![STATUS_LARGE]);
        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn the_command_limits_are_four_mebibytes_for_a_file_and_for_a_response() {
        assert_eq!(CHUNK_MAX, 4 * 1024 * 1024);
        assert_eq!(RESPONSE_MAX, CHUNK_MAX);
        let base = scratch("real-limits");
        let assets = base.join("assets");
        fs::create_dir_all(&assets).unwrap();
        fs::write(assets.join("half"), vec![1u8; (CHUNK_MAX / 2) as usize]).unwrap();
        fs::write(assets.join("rest"), vec![2u8; (CHUNK_MAX / 2) as usize + 1]).unwrap();
        fs::write(assets.join("over"), vec![3u8; CHUNK_MAX as usize + 1]).unwrap();
        fs::write(assets.join("exact"), vec![4u8; CHUNK_MAX as usize]).unwrap();
        let keys: Vec<String> = ["half", "rest", "over", "exact"].iter().map(|n| format!("assets/{}", n)).collect();
        let frames = read_frames(&get_assets_batch(&base, &keys));
        assert_eq!(statuses(&frames), vec![STATUS_OK, STATUS_DEFERRED, STATUS_DEFERRED, STATUS_DEFERRED]);
        let alone = read_frames(&get_assets_batch(&base, &keys[2..]));
        assert_eq!(statuses(&alone), vec![STATUS_LARGE, STATUS_OK]);
        assert_eq!(alone[1].1.len(), CHUNK_MAX as usize);
        fs::remove_dir_all(&base).unwrap();
    }

    /// A reader that yields `len` bytes whatever the file's reported size was.
    fn grown(len: usize) -> io::Cursor<Vec<u8>> {
        io::Cursor::new(vec![5u8; len])
    }

    #[test]
    fn a_file_that_grows_past_its_limit_never_yields_a_frame_above_it() {
        // The first file of a call: an error, and the output is cut back.
        let mut out = vec![9u8, 9];
        let result = fill_frame(&mut out, grown(25), 3, 10, false);
        assert!(result.unwrap_err().contains("grew to over 10 bytes"));
        assert_eq!(out, vec![9u8, 9]);
        // A later file: deferred, and the output is cut back.
        let mut out = vec![9u8, 9];
        assert_eq!(fill_frame(&mut out, grown(25), 3, 10, true), Ok(FrameRead::Deferred));
        assert_eq!(out, vec![9u8, 9]);
    }

    #[test]
    fn a_file_that_reaches_exactly_its_limit_is_admitted_and_one_byte_more_is_not() {
        let mut out = Vec::new();
        assert_eq!(fill_frame(&mut out, grown(10), 3, 10, false), Ok(FrameRead::Admitted));
        assert_eq!(out.len(), 5 + 10);
        assert_eq!(out[0], STATUS_OK);
        assert_eq!(&out[1..5], &10u32.to_le_bytes());
        let mut out = Vec::new();
        assert!(fill_frame(&mut out, grown(11), 3, 10, false).is_err());
        assert!(out.is_empty());
    }

    #[test]
    fn a_size_over_the_limit_is_deferred_before_any_byte_is_read() {
        struct Unreadable;
        impl Read for Unreadable {
            fn read(&mut self, _: &mut [u8]) -> io::Result<usize> {
                panic!("read a file that was already over the limit");
            }
        }
        let mut out = Vec::new();
        assert_eq!(fill_frame(&mut out, Unreadable, 11, 10, true), Ok(FrameRead::Deferred));
        assert!(out.is_empty());
    }

    #[test]
    fn an_exact_read_refuses_a_length_other_than_the_reported_size_and_cuts_the_output_back() {
        for read_len in [2usize, 7] {
            let mut out = vec![9u8, 9];
            let result = fill_frame_checked(&mut out, grown(read_len), 5, 10, false, true);
            assert!(result.unwrap_err().contains("changed size"), "read {} of 5", read_len);
            assert_eq!(out, vec![9u8, 9]);
            let mut out = vec![9u8, 9];
            assert_eq!(fill_frame_checked(&mut out, grown(read_len), 5, 10, false, false), Ok(FrameRead::Admitted));
            assert_eq!(out.len(), 2 + 5 + read_len);
        }
        let mut out = Vec::new();
        assert_eq!(fill_frame_checked(&mut out, grown(5), 5, 10, false, true), Ok(FrameRead::Admitted));
        assert_eq!(out.len(), 10);
    }

    #[test]
    fn growth_past_the_limit_is_deferred_or_an_error_whatever_exact_says() {
        for exact in [false, true] {
            let mut out = vec![9u8];
            assert_eq!(fill_frame_checked(&mut out, grown(25), 3, 10, true, exact), Ok(FrameRead::Deferred));
            assert_eq!(out, vec![9u8]);
            let mut out = vec![9u8];
            assert!(fill_frame_checked(&mut out, grown(25), 3, 10, false, exact).unwrap_err().contains("grew to over 10"));
            assert_eq!(out, vec![9u8]);
        }
    }

    #[test]
    fn the_read_rules_constants_demand_what_each_batch_needs() {
        assert!(STORE2_READ.exact_length && STORE2_READ.regular_file_only);
        assert!(!ASSET_READ.exact_length && !ASSET_READ.regular_file_only);
    }

    // ----- raw chunk write --------------------------------------------------------

    const CHUNK_ID: &str = "0123456789abcdef";

    fn chunk_headers(pairs: &[(&str, &str)]) -> tauri::http::HeaderMap {
        let mut map = tauri::http::HeaderMap::new();
        for (name, value) in pairs {
            map.insert(
                tauri::http::HeaderName::from_bytes(name.as_bytes()).unwrap(),
                tauri::http::HeaderValue::from_str(value).unwrap(),
            );
        }
        map
    }

    fn full_headers(key: &str, offset: &str, last: &str, durable: &str) -> tauri::http::HeaderMap {
        chunk_headers(&[
            (KEY_HEADER, key),
            (ID_HEADER, CHUNK_ID),
            (OFFSET_HEADER, offset),
            (LAST_HEADER, last),
            (DURABLE_HEADER, durable),
        ])
    }

    fn parsed(key: &str, offset: u64, last: bool, durable: bool) -> RawChunkHeaders {
        RawChunkHeaders { key: key.to_string(), id: CHUNK_ID.to_string(), offset, last, durable, final_key: None }
    }

    fn parsed_final(key: &str, offset: u64, last: bool, final_key: &str) -> RawChunkHeaders {
        RawChunkHeaders { final_key: Some(final_key.to_string()), ..parsed(key, offset, last, false) }
    }

    #[test]
    fn the_chunk_headers_are_parsed_and_the_key_is_percent_decoded() {
        let headers = full_headers("assets%2Fa%20b.png", "4194304", "1", "0");
        assert_eq!(parse_raw_chunk_headers(&headers).unwrap(), parsed("assets/a b.png", 4_194_304, true, false));
        let headers = full_headers("blocks%2Fhead", "0", "0", "1");
        assert_eq!(parse_raw_chunk_headers(&headers).unwrap(), parsed("blocks/head", 0, false, true));
    }

    #[test]
    fn a_missing_or_malformed_chunk_header_is_a_malformed_error() {
        let good = [
            (KEY_HEADER, "blocks%2Fhead"),
            (ID_HEADER, CHUNK_ID),
            (OFFSET_HEADER, "0"),
            (LAST_HEADER, "1"),
            (DURABLE_HEADER, "1"),
        ];
        for missing in 0..good.len() {
            let pairs: Vec<(&str, &str)> = good.iter().enumerate().filter(|(i, _)| *i != missing).map(|(_, p)| *p).collect();
            let error = parse_raw_chunk_headers(&chunk_headers(&pairs)).unwrap_err();
            assert!(error.starts_with("malformed:"), "{}", error);
        }
        let bad_values: [(&str, &str); 14] = [
            (KEY_HEADER, "%zz"),
            (KEY_HEADER, "%FF"),
            (ID_HEADER, "0123456789ABCDEF"),
            (ID_HEADER, "0123456789abcde"),
            (ID_HEADER, "../0123456789abcdef"),
            (OFFSET_HEADER, "-1"),
            (OFFSET_HEADER, "1.5"),
            (OFFSET_HEADER, ""),
            (OFFSET_HEADER, "18446744073709551616"),
            (OFFSET_HEADER, "0x10"),
            (LAST_HEADER, "true"),
            (LAST_HEADER, ""),
            (DURABLE_HEADER, "2"),
            (DURABLE_HEADER, "yes"),
        ];
        for (name, value) in bad_values {
            let pairs: Vec<(&str, &str)> = good.iter().map(|(n, v)| if *n == name { (*n, value) } else { (*n, *v) }).collect();
            let error = parse_raw_chunk_headers(&chunk_headers(&pairs)).unwrap_err();
            assert!(error.starts_with("malformed:"), "{} {:?}: {}", name, value, error);
        }
    }

    #[test]
    fn a_body_that_is_not_raw_is_refused_before_the_headers_or_the_disk() {
        let headers = full_headers("blocks%2Fhead", "0", "1", "1");
        for body in [
            tauri::ipc::InvokeBody::Json(json!([1, 2, 3])),
            tauri::ipc::InvokeBody::Json(Value::Null),
        ] {
            let error = parse_raw_chunk(&headers, &body).unwrap_err();
            assert!(error.starts_with("not-raw:"), "{}", error);
        }
        // Not-raw wins over a malformed header: the body is checked first.
        let error = parse_raw_chunk(&chunk_headers(&[]), &tauri::ipc::InvokeBody::Json(json!([]))).unwrap_err();
        assert!(error.starts_with("not-raw:"), "{}", error);
        let (got, bytes) = parse_raw_chunk(&headers, &tauri::ipc::InvokeBody::Raw(vec![1, 2, 3])).unwrap();
        assert_eq!(got, parsed("blocks/head", 0, true, true));
        assert_eq!(bytes, vec![1, 2, 3]);
    }

    #[test]
    fn a_refused_key_is_invalid_and_nothing_is_written() {
        let base = scratch("chunk-refused");
        let keys = [
            "", "/abs", "a/", "a//b", "a/../b", "../x", ".hidden", "assets/.hidden", "assets/../x", "assets/a:b",
            "assets/a.", "assets/a ", "blocks/risu-write-0123456789abcdef.tmp", "assets/risu-write-0123456789abcdef.tmp",
            "C:x", "a\\b",
        ];
        for key in keys {
            let outcome = write_chunk_raw_with(&RealOps, &base, &parsed(key, 0, true, true), b"data");
            assert!(matches!(outcome, Outcome::Invalid(_)), "{:?}: {:?}", key, outcome);
        }
        let json = write_chunk_raw(&base, &parsed("assets/../x", 0, true, true), b"data");
        assert_eq!(json["k"], "invalid");
        assert!(json["reason"].is_string());
        assert!(tree(&base).is_empty());
        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn a_chunk_over_the_limit_is_an_error_and_nothing_is_written() {
        let base = scratch("chunk-big");
        let bytes = vec![0u8; MAX_CHUNK_BYTES + 1];
        let outcome = write_chunk_raw_with(&RealOps, &base, &parsed("blocks/x", 0, true, false), &bytes);
        assert!(matches!(outcome, Outcome::Error(_)), "{:?}", outcome);
        assert!(tree(&base).is_empty());
        fs::remove_dir_all(&base).unwrap();
    }

    /// The real file system with a record of steps and an optional append fault.
    #[derive(Default)]
    struct ChunkSteps {
        fail_append: Option<usize>,
        /// The 1-based occurrence of `sync_dir` that fails.
        fail_sync_dir: Option<usize>,
        steps: std::cell::RefCell<Vec<&'static str>>,
    }

    impl ChunkSteps {
        fn note(&self, step: &'static str) {
            self.steps.borrow_mut().push(step);
        }
        fn count(&self, step: &str) -> usize {
            self.steps.borrow().iter().filter(|s| **s == step).count()
        }
    }

    impl FileOps for ChunkSteps {
        fn create_synced(&self, temp: &Path, bytes: &[u8]) -> io::Result<()> {
            RealOps.create_synced(temp, bytes)
        }
        fn create_empty(&self, temp: &Path) -> io::Result<()> {
            self.note("create_empty");
            RealOps.create_empty(temp)
        }
        fn append(&self, temp: &Path, offset: u64, bytes: &[u8]) -> io::Result<()> {
            self.note("append");
            if self.fail_append == Some(self.count("append")) {
                return Err(io::Error::new(io::ErrorKind::Other, "disk full"));
            }
            RealOps.append(temp, offset, bytes)
        }
        fn sync_file(&self, path: &Path) -> io::Result<()> {
            self.note("sync_file");
            RealOps.sync_file(path)
        }
        fn rename(&self, from: &Path, to: &Path) -> io::Result<()> {
            self.note("rename");
            RealOps.rename(from, to)
        }
        fn sync_dir(&self, dir: &Path) -> io::Result<()> {
            self.note("sync_dir");
            if self.fail_sync_dir == Some(self.count("sync_dir")) {
                return Err(io::Error::new(io::ErrorKind::Other, "flush failed"));
            }
            RealOps.sync_dir(dir)
        }
        fn remove(&self, path: &Path) -> io::Result<()> {
            self.note("remove");
            RealOps.remove(path)
        }
        fn sleep_ms(&self, _ms: u64) {}
        fn temp_name(&self) -> String {
            RealOps.temp_name()
        }
    }

    fn send_chunks(ops: &ChunkSteps, base: &Path, key: &str, data: &[u8], size: usize, durable: bool) -> Vec<Outcome> {
        let mut outcomes = Vec::new();
        let mut offset = 0usize;
        loop {
            let end = (offset + size).min(data.len());
            let headers = parsed(key, offset as u64, end == data.len(), durable);
            let outcome = write_chunk_raw_with(ops, base, &headers, &data[offset..end]);
            let stop = matches!(outcome, Outcome::Error(_) | Outcome::Invalid(_)) || end == data.len();
            outcomes.push(outcome);
            if stop {
                return outcomes;
            }
            offset = end;
        }
    }

    #[test]
    fn a_chunk_sequence_lands_whole_through_one_temp_and_a_rename() {
        let base = scratch("chunks");
        let data: Vec<u8> = (0..=255u8).cycle().take(25).collect();
        for key in ["blocks/gen/x", "assets/n/y"] {
            let ops = ChunkSteps::default();
            let outcomes = send_chunks(&ops, &base, key, &data, 10, false);
            assert_eq!(outcomes, vec![Outcome::Ok; 3]);
            let mut path = base.clone();
            for segment in key.split('/') {
                path.push(segment);
            }
            assert_eq!(fs::read(&path).unwrap(), data);
            assert_eq!(*ops.steps.borrow(), vec!["create_empty", "append", "append", "append", "rename"]);
        }
        assert!(temps_in(&base).is_empty());
        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn a_durable_chunk_sequence_flushes_the_file_before_the_rename_and_the_directory_after() {
        let base = scratch("chunks-durable");
        let ops = ChunkSteps::default();
        let outcomes = send_chunks(&ops, &base, "assets/d/z", &[1u8; 12], 5, true);
        assert_eq!(outcomes, vec![Outcome::Flushed(true); 3]);
        let steps = ops.steps.borrow();
        let at = |name: &str| steps.iter().position(|s| *s == name).unwrap();
        let last = |name: &str| steps.iter().rposition(|s| *s == name).unwrap();
        assert!(last("append") < at("sync_file"));
        assert!(at("sync_file") < at("rename"));
        assert!(at("rename") < last("sync_dir"));
        assert_eq!(steps.last().copied(), Some("sync_dir"));
        drop(steps);
        assert_eq!(fs::read(base.join("assets").join("d").join("z")).unwrap(), vec![1u8; 12]);
        assert!(temps_in(&base).is_empty());
        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn a_fault_at_any_chunk_removes_the_temp_and_keeps_the_old_file() {
        for k in 1..=3usize {
            let base = scratch("chunks-fault");
            let assets = base.join("assets");
            fs::create_dir_all(&assets).unwrap();
            fs::write(assets.join("t"), b"old bytes").unwrap();
            let ops = ChunkSteps { fail_append: Some(k), ..ChunkSteps::default() };

            let outcomes = send_chunks(&ops, &base, "assets/t", &[7u8; 12], 5, true);

            assert_eq!(outcomes.len(), k, "the sequence stops at the failed chunk");
            assert!(matches!(outcomes.last().unwrap(), Outcome::Error(message) if message.contains("disk full")));
            assert_eq!(fs::read(assets.join("t")).unwrap(), b"old bytes");
            assert!(temps_in(&base).is_empty(), "chunk {}", k);
            assert_eq!(ops.count("rename"), 0);
            fs::remove_dir_all(&base).unwrap();
        }
    }

    #[test]
    fn a_failed_directory_flush_on_a_durable_chunk_write_reports_unflushed_and_still_writes() {
        // Flush 1 is the new `assets` directory's parent (chunk 0), flush 2 the target directory.
        for nth in [1usize, 2] {
            let base = scratch("chunks-flush-fails");
            let ops = ChunkSteps { fail_sync_dir: Some(nth), ..ChunkSteps::default() };

            let outcomes = send_chunks(&ops, &base, "assets/d/z", &[1u8; 12], 5, true);

            assert_eq!(outcomes.len(), 3);
            assert!(outcomes.iter().any(|o| *o == Outcome::Flushed(false)), "flush {}: {:?}", nth, outcomes);
            assert_eq!(fs::read(base.join("assets").join("d").join("z")).unwrap(), vec![1u8; 12]);
            fs::remove_dir_all(&base).unwrap();
        }
    }

    #[test]
    fn a_chunk_out_of_order_is_an_error_and_ends_the_write() {
        let base = scratch("chunks-order");
        let ops = ChunkSteps::default();
        assert_eq!(write_chunk_raw_with(&ops, &base, &parsed("blocks/o", 0, false, false), b"abcd"), Outcome::Ok);
        let outcome = write_chunk_raw_with(&ops, &base, &parsed("blocks/o", 8, true, false), b"efgh");
        assert!(matches!(outcome, Outcome::Error(_)), "{:?}", outcome);
        assert!(temps_in(&base).is_empty());
        assert!(!base.join("blocks").join("o").exists());
        fs::remove_dir_all(&base).unwrap();
    }

    const PROVISIONAL: &str = "assets/provisional.png";
    const FINAL: &str = "assets/final.png";

    /// Sends `data` in chunks of `size` under the provisional key; the last chunk carries `final_key`.
    fn send_with_final(ops: &ChunkSteps, base: &Path, data: &[u8], size: usize, final_key: &str) -> Vec<Outcome> {
        let mut outcomes = Vec::new();
        let mut offset = 0usize;
        loop {
            let end = (offset + size).min(data.len());
            let last = end == data.len();
            let headers = if last { parsed_final(PROVISIONAL, offset as u64, true, final_key) } else { parsed(PROVISIONAL, offset as u64, false, false) };
            let outcome = write_chunk_raw_with(ops, base, &headers, &data[offset..end]);
            let stop = outcome != Outcome::Ok || last;
            outcomes.push(outcome);
            if stop {
                return outcomes;
            }
            offset = end;
        }
    }

    #[test]
    fn the_final_key_header_is_optional_and_percent_decoded() {
        let mut pairs = vec![
            (KEY_HEADER, "assets%2Fp.png"),
            (ID_HEADER, CHUNK_ID),
            (OFFSET_HEADER, "0"),
            (LAST_HEADER, "1"),
            (DURABLE_HEADER, "0"),
        ];
        assert_eq!(parse_raw_chunk_headers(&chunk_headers(&pairs)).unwrap().final_key, None);
        pairs.push((FINAL_KEY_HEADER, "assets%2Fa%20b.png"));
        assert_eq!(parse_raw_chunk_headers(&chunk_headers(&pairs)).unwrap().final_key, Some("assets/a b.png".to_string()));
        pairs.pop();
        pairs.push((FINAL_KEY_HEADER, "%zz"));
        assert!(parse_raw_chunk_headers(&chunk_headers(&pairs)).unwrap_err().starts_with("malformed:"));
    }

    #[test]
    fn the_last_chunk_renames_the_temp_to_the_final_key_and_the_provisional_key_never_appears() {
        let base = scratch("chunks-final");
        let data: Vec<u8> = (0..=255u8).cycle().take(25).collect();
        let ops = ChunkSteps::default();

        let outcomes = send_with_final(&ops, &base, &data, 10, FINAL);

        assert_eq!(outcomes, vec![Outcome::Ok; 3]);
        assert_eq!(fs::read(base.join("assets").join("final.png")).unwrap(), data);
        assert!(!base.join("assets").join("provisional.png").exists());
        assert!(temps_in(&base).is_empty());
        assert_eq!(*ops.steps.borrow(), vec!["create_empty", "append", "append", "append", "rename"]);
        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn a_single_chunk_write_with_a_final_key_lands_under_the_final_key() {
        let base = scratch("chunks-final-one");
        let outcomes = send_with_final(&ChunkSteps::default(), &base, b"abc", 10, FINAL);
        assert_eq!(outcomes, vec![Outcome::Ok]);
        assert_eq!(fs::read(base.join("assets").join("final.png")).unwrap(), b"abc");
        assert!(!base.join("assets").join("provisional.png").exists());
        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn an_existing_final_key_is_kept_the_temp_is_removed_and_the_call_succeeds() {
        let base = scratch("chunks-final-exists");
        let assets = base.join("assets");
        fs::create_dir_all(&assets).unwrap();
        fs::write(assets.join("final.png"), b"already here").unwrap();
        let ops = ChunkSteps::default();

        let outcomes = send_with_final(&ops, &base, &[9u8; 25], 10, FINAL);

        assert_eq!(outcomes, vec![Outcome::Ok; 3]);
        assert_eq!(fs::read(assets.join("final.png")).unwrap(), b"already here");
        assert_eq!(ops.count("rename"), 0);
        assert_eq!(tree(&assets), vec!["final.png"]);
        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn a_durable_write_onto_an_existing_final_key_reports_unflushed() {
        let base = scratch("chunks-final-exists-durable");
        let assets = base.join("assets");
        fs::create_dir_all(&assets).unwrap();
        fs::write(assets.join("final.png"), b"already here").unwrap();
        let headers = RawChunkHeaders { durable: true, ..parsed_final(PROVISIONAL, 0, true, FINAL) };

        let outcome = write_chunk_raw_with(&ChunkSteps::default(), &base, &headers, b"abcd");

        assert_eq!(outcome, Outcome::Flushed(false));
        assert_eq!(fs::read(assets.join("final.png")).unwrap(), b"already here");
        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn a_directory_at_the_final_key_does_not_read_as_an_existing_file() {
        let base = scratch("chunks-final-dir");
        let assets = base.join("assets");
        fs::create_dir_all(assets.join("final.png")).unwrap();

        let outcomes = send_with_final(&ChunkSteps::default(), &base, b"abcdef", 3, FINAL);

        assert!(matches!(outcomes.last().unwrap(), Outcome::Error(_)), "{:?}", outcomes);
        assert!(assets.join("final.png").is_dir());
        assert!(temps_in(&base).is_empty());
        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn a_refused_or_misplaced_final_key_is_refused_and_the_temp_of_a_begun_write_is_removed() {
        for (final_key, expect_invalid) in [
            ("assets/../x", true),
            ("assets/.hidden", true),
            ("assets/risu-write-0123456789abcdef.tmp", true),
            ("blocks/x", false),
            ("assets/sub/final.png", false),
        ] {
            let base = scratch("chunks-final-refused");
            let ops = ChunkSteps::default();

            let outcomes = send_with_final(&ops, &base, &[1u8; 25], 10, final_key);

            let refusal = outcomes.last().unwrap();
            if expect_invalid {
                assert!(matches!(refusal, Outcome::Invalid(_)), "{:?}: {:?}", final_key, refusal);
            } else {
                assert!(matches!(refusal, Outcome::Error(_)), "{:?}: {:?}", final_key, refusal);
            }
            assert_eq!(outcomes.len(), 3, "{:?}", final_key);
            assert!(temps_in(&base).is_empty(), "{:?}", final_key);
            assert_eq!(ops.count("rename"), 0, "{:?}", final_key);
            assert!(!base.join("assets").join("sub").join("final.png").exists());
            fs::remove_dir_all(&base).unwrap();
        }
    }

    #[test]
    fn a_final_key_on_a_chunk_that_is_not_the_last_ends_the_write() {
        let base = scratch("chunks-final-early");
        let ops = ChunkSteps::default();
        assert_eq!(write_chunk_raw_with(&ops, &base, &parsed(PROVISIONAL, 0, false, false), b"abcd"), Outcome::Ok);

        let outcome = write_chunk_raw_with(&ops, &base, &parsed_final(PROVISIONAL, 4, false, FINAL), b"efgh");

        assert!(matches!(outcome, Outcome::Error(_)), "{:?}", outcome);
        assert!(temps_in(&base).is_empty());
        assert!(!base.join("assets").join("final.png").exists());
        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn a_failed_append_on_the_last_chunk_with_a_final_key_leaves_neither_key_nor_temp() {
        let base = scratch("chunks-final-fault");
        let ops = ChunkSteps { fail_append: Some(3), ..ChunkSteps::default() };

        let outcomes = send_with_final(&ops, &base, &[7u8; 25], 10, FINAL);

        assert!(matches!(outcomes.last().unwrap(), Outcome::Error(message) if message.contains("disk full")));
        assert!(!base.join("assets").join("final.png").exists());
        assert!(!base.join("assets").join("provisional.png").exists());
        assert!(temps_in(&base).is_empty());
        fs::remove_dir_all(&base).unwrap();
    }

    // ----- list -------------------------------------------------------------------

    #[test]
    fn list_of_a_missing_assets_directory_is_empty() {
        let base = scratch("list-none");
        assert_eq!(list_assets_sized(&base).unwrap(), vec![]);
        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn list_gives_keys_sizes_and_hides_temp_files_at_every_depth() {
        let base = scratch("list");
        let assets = base.join("assets");
        fs::create_dir_all(assets.join("d").join("e")).unwrap();
        fs::write(assets.join("a"), b"12345").unwrap();
        fs::write(assets.join("risu-write-0123456789abcdef.tmp"), b"top temp").unwrap();
        fs::write(assets.join("d").join("b"), b"").unwrap();
        fs::write(assets.join("d").join("risu-write-fedcba9876543210.tmp"), b"nested temp").unwrap();
        fs::write(assets.join("d").join("e").join("c"), b"abc").unwrap();
        fs::write(assets.join("d").join("e").join("risu-write-00000000000000aa.tmp"), b"deep temp").unwrap();
        // Names that only resemble the temp pattern are real files.
        fs::write(assets.join("risu-write-ABCDEF0123456789.tmp"), b"upper").unwrap();
        fs::write(assets.join("risu-write-0123456789abcdef.tmp.bak"), b"bak").unwrap();

        let listed = list_assets_sized(&base).unwrap();
        let mut sorted = listed.clone();
        sorted.sort();
        assert_eq!(
            sorted,
            vec![
                ("assets/a".to_string(), 5),
                ("assets/d/b".to_string(), 0),
                ("assets/d/e/c".to_string(), 3),
                ("assets/risu-write-0123456789abcdef.tmp.bak".to_string(), 3),
                ("assets/risu-write-ABCDEF0123456789.tmp".to_string(), 5),
            ]
        );
        // A directory's keys are contiguous at the directory's own position.
        let d_positions: Vec<usize> = listed.iter().enumerate().filter(|(_, (k, _))| k.starts_with("assets/d/")).map(|(i, _)| i).collect();
        assert_eq!(d_positions.last().unwrap() - d_positions.first().unwrap() + 1, d_positions.len());
        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn list_follows_read_dir_order_with_depth_first_recursion() {
        let base = scratch("list-order");
        let assets = base.join("assets");
        for dir in ["x", "m/n", "z"] {
            fs::create_dir_all(assets.join(dir)).unwrap();
        }
        for file in ["x/1", "m/n/2", "m/3", "z/4", "5", "6"] {
            fs::write(assets.join(file), file.as_bytes()).unwrap();
        }
        fn reference(dir: &Path, prefix: &str, out: &mut Vec<String>) {
            for entry in fs::read_dir(dir).unwrap() {
                let entry = entry.unwrap();
                let key = format!("{}/{}", prefix, entry.file_name().to_string_lossy());
                if entry.file_type().unwrap().is_dir() {
                    reference(&entry.path(), &key, out);
                } else {
                    out.push(key);
                }
            }
        }
        let mut expected = Vec::new();
        reference(&assets, "assets", &mut expected);
        let listed: Vec<String> = list_assets_sized(&base).unwrap().into_iter().map(|(k, _)| k).collect();
        assert_eq!(listed, expected);
        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn a_directory_named_like_a_temp_file_is_entered() {
        let base = scratch("list-temp-dir");
        let dir = base.join("assets").join("risu-write-0123456789abcdef.tmp");
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("inner"), b"x").unwrap();
        let listed = list_assets_sized(&base).unwrap();
        assert_eq!(listed, vec![("assets/risu-write-0123456789abcdef.tmp/inner".to_string(), 1)]);
        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn a_failure_other_than_absence_is_a_list_error() {
        let base = scratch("list-file");
        fs::write(base.join("assets"), b"i am a file").unwrap();
        assert!(list_assets_sized(&base).is_err());
        fs::remove_dir_all(&base).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn list_skips_names_that_are_not_utf8() {
        use std::ffi::OsStr;
        use std::os::unix::ffi::OsStrExt;
        let base = scratch("list-utf8");
        let assets = base.join("assets");
        fs::create_dir_all(&assets).unwrap();
        fs::write(assets.join("good"), b"x").unwrap();
        if fs::write(assets.join(OsStr::from_bytes(b"bad\xff")), b"y").is_err() {
            fs::remove_dir_all(&base).unwrap();
            return;
        }
        let listed: Vec<String> = list_assets_sized(&base).unwrap().into_iter().map(|(k, _)| k).collect();
        assert_eq!(listed, vec!["assets/good".to_string()]);
        fs::remove_dir_all(&base).unwrap();
    }

    fn try_symlink(target: &Path, link: &Path) -> bool {
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(target, link).is_ok()
        }
        #[cfg(windows)]
        {
            if target.is_dir() {
                std::os::windows::fs::symlink_dir(target, link).is_ok()
            } else {
                std::os::windows::fs::symlink_file(target, link).is_ok()
            }
        }
    }

    #[test]
    fn list_keeps_a_resolving_symlink_drops_a_dangling_one_and_never_enters_a_linked_directory() {
        let base = scratch("list-links");
        let assets = base.join("assets");
        let outside = base.join("outside");
        fs::create_dir_all(&assets).unwrap();
        fs::create_dir_all(&outside).unwrap();
        fs::write(outside.join("leak"), b"must not be listed").unwrap();
        fs::write(outside.join("target"), b"1234").unwrap();
        let file_link = try_symlink(&outside.join("target"), &assets.join("file-link"));
        let dangling = try_symlink(&outside.join("missing"), &assets.join("dangling"));
        let dir_link = try_symlink(&outside, &assets.join("dir-link"));
        if !(file_link && dangling && dir_link) {
            // Creating links needs a privilege some platforms withhold.
            eprintln!(
                "NOTE: symlink listing test not exercised: this OS refused to create links (file {}, dangling {}, dir {})",
                file_link, dangling, dir_link
            );
            fs::remove_dir_all(&base).unwrap();
            return;
        }
        let listed = list_assets_sized(&base).unwrap();
        let keys: Vec<&str> = listed.iter().map(|(k, _)| k.as_str()).collect();
        assert!(keys.contains(&"assets/file-link"), "{:?}", keys);
        assert!(!keys.contains(&"assets/dangling"), "{:?}", keys);
        assert!(!keys.iter().any(|k| k.contains("leak")), "{:?}", keys);
        fs::remove_dir_all(&base).unwrap();
    }
}
