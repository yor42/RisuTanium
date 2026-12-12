//! Memory stage for page-born bytes (#1696, #1709), present in every Android build. The page posts one
//! binary frame (a 32-byte header and a body of at most `MAX_CHUNK_BYTES`) over
//! the WebView message channel; Kotlin hands the byte array unread to a JNI export
//! that calls `stage_frame_with`, and the body waits in memory under its write id
//! and offset. A later Tauri command takes the stage once and checks its length.
//! A streamed chunk is written through `write_chunk_key_with`, so key rules, commit
//! order and flush order are the ones of `write_chunk`; an asset batch (offset 0)
//! is written through `put_assets_batch`, so those of `put_assets_batch_b64`, and
//! a store2 batch (offset 0) through `put_store2_units_core_bytes`, which
//! `put_store2_units_b64` also runs after its decode.
//! Nothing is written to disk by staging, and the stage never holds a final name.
//!
//! A stage entry is dropped when it is taken, when its write aborts, when the page
//! sweeps its write temps at boot, and when it is older than `MAX_AGE` at the next
//! put; no timer runs. A commit may wait, bounded, for its body to arrive (take_wait); clear and
//! drop_id cancel that wait. A poisoned lock is never recovered: every call then refuses
//! until the process restarts. On desktop nothing ever puts, so every take misses.
//!
//! Frame layout, little-endian:
//!
//! | Bytes | Field |
//! |---|---|
//! | 0-3 | ASCII `RSTG` |
//! | 4 | version 1 |
//! | 5-7 | zero |
//! | 8-15 | write id, 8 raw bytes, rendered as 16 lowercase hex digits in byte order |
//! | 16-23 | offset |
//! | 24-27 | body length, equal to frame length - 32 |
//! | 28-31 | page-global sequence number, 0 meaning unknown |
#![cfg_attr(not(target_os = "android"), allow(dead_code))]

use crate::chunked_io::{write_chunk_key_with, MAX_CHUNK_BYTES};
use crate::durable_write::FileOps;
use std::collections::HashMap;
#[cfg(test)]
use std::path::Path;
use std::path::PathBuf;
use std::sync::{Condvar, Mutex, OnceLock};
use std::time::{Duration, Instant};

pub const HEADER_BYTES: usize = 32;
const MAGIC: &[u8; 4] = b"RSTG";
const VERSION: u8 = 1;

/// An entry older than this is evicted by the next put.
pub const MAX_AGE: Duration = Duration::from_secs(60);
/// Pending bodies per write id.
pub const MAX_PER_ID: usize = 2;
/// Pending bodies in the whole stage.
pub const MAX_ENTRIES: usize = 12;
/// Pending body bytes in the whole stage.
pub const MAX_TOTAL_BYTES: usize = 64 * 1024 * 1024;
/// The longest a commit waits for its frame (`stageContract.json` `caps.maxWaitMs`).
pub const MAX_WAIT: Duration = Duration::from_secs(10);
/// Commits waiting for a frame at once; each holds one blocking thread.
pub const MAX_WAITERS: usize = MAX_ENTRIES;

/// The commit fault texts the page recognises (`src/ts/android/stageContract.json`
/// carries the same strings; a test keeps the two equal).
pub const FAULT_MISSING: &str = "no staged chunk for this write id and offset";
pub const FAULT_LENGTH: &str = "the staged chunk is not the length the commit named";
pub const FAULT_UNAVAILABLE: &str = "the memory stage is unavailable";

pub const STATUS_OK: i32 = 0;
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
pub const STATUS_PANIC: i32 = -1;
pub const STATUS_SHORT: i32 = -2;
pub const STATUS_BAD_HEADER: i32 = -3;
pub const STATUS_LENGTH_MISMATCH: i32 = -4;
pub const STATUS_BODY_TOO_LARGE: i32 = -5;
pub const STATUS_DUPLICATE: i32 = -7;
pub const STATUS_ID_CAP: i32 = -8;
pub const STATUS_ENTRY_CAP: i32 = -9;
pub const STATUS_BYTE_CAP: i32 = -10;
pub const STATUS_RESERVE_FAILED: i32 = -11;
pub const STATUS_READ_FAILED: i32 = -12;
pub const STATUS_POISONED: i32 = -13;

/// Why a frame was not staged; `code` is the status the page sees.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum StageRefusal {
    Short,
    BadHeader,
    LengthMismatch,
    BodyTooLarge,
    Duplicate,
    IdCap,
    EntryCap,
    ByteCap,
    ReserveFailed,
    ReadFailed,
    Poisoned,
}

impl StageRefusal {
    pub fn code(self) -> i32 {
        match self {
            StageRefusal::Short => STATUS_SHORT,
            StageRefusal::BadHeader => STATUS_BAD_HEADER,
            StageRefusal::LengthMismatch => STATUS_LENGTH_MISMATCH,
            StageRefusal::BodyTooLarge => STATUS_BODY_TOO_LARGE,
            StageRefusal::Duplicate => STATUS_DUPLICATE,
            StageRefusal::IdCap => STATUS_ID_CAP,
            StageRefusal::EntryCap => STATUS_ENTRY_CAP,
            StageRefusal::ByteCap => STATUS_BYTE_CAP,
            StageRefusal::ReserveFailed => STATUS_RESERVE_FAILED,
            StageRefusal::ReadFailed => STATUS_READ_FAILED,
            StageRefusal::Poisoned => STATUS_POISONED,
        }
    }
}

/// The stage lock was poisoned by a panic; it is never recovered.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Poisoned;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct FrameHeader {
    pub id: String,
    pub offset: u64,
    pub length: usize,
    pub seq: u32,
}

/// The JNI answer: the page's sequence number in the high 32 bits, the status in
/// the low 32 bits as a signed value.
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
pub fn pack_result(seq: u32, status: i32) -> i64 {
    (((seq as u64) << 32) | (status as u32 as u64)) as i64
}

fn le_u32(bytes: &[u8]) -> u32 {
    u32::from_le_bytes([bytes[0], bytes[1], bytes[2], bytes[3]])
}

fn le_u64(bytes: &[u8]) -> u64 {
    let mut raw = [0u8; 8];
    raw.copy_from_slice(&bytes[..8]);
    u64::from_le_bytes(raw)
}

/// Checks the header against the frame length; nothing is allocated for a frame
/// that fails. A body length that disagrees with the frame is refused before the
/// body cap, so the cap judges only a frame that describes itself truthfully.
pub fn parse_header(raw: &[u8; HEADER_BYTES], frame_len: usize) -> Result<FrameHeader, StageRefusal> {
    if raw[0..4] != MAGIC[..] || raw[4] != VERSION || raw[5..8] != [0, 0, 0] {
        return Err(StageRefusal::BadHeader);
    }
    let length = le_u32(&raw[24..28]) as usize;
    if frame_len < HEADER_BYTES || length != frame_len - HEADER_BYTES {
        return Err(StageRefusal::LengthMismatch);
    }
    if length > MAX_CHUNK_BYTES {
        return Err(StageRefusal::BodyTooLarge);
    }
    let mut id = String::with_capacity(16);
    for byte in &raw[8..16] {
        id.push_str(&format!("{:02x}", byte));
    }
    Ok(FrameHeader { id, offset: le_u64(&raw[16..24]), length, seq: le_u32(&raw[28..32]) })
}

struct Staged {
    bytes: Vec<u8>,
    at: Instant,
}

/// A commit waiting for the body of one (write id, offset). `cancelled` is set by
/// `clear` and `drop_id`; the waiter then misses.
struct Waiter {
    cancelled: bool,
}

struct Inner {
    entries: HashMap<(String, u64), Staged>,
    waiters: HashMap<(String, u64), Waiter>,
    /// Waiters registered because their entry was absent.
    waited: u64,
    /// Waiters whose deadline passed with no body.
    timed_out: u64,
}

/// Bodies waiting for their commit, by (write id, offset), and the commits
/// waiting for a body.
pub struct Stage {
    inner: Mutex<Inner>,
    arrived: Condvar,
}

/// The deadline of a commit that may wait: none when `wait_ms` is absent or 0,
/// else `now` plus `wait_ms` clamped to `MAX_WAIT`. The clock is monotonic.
pub fn wait_deadline(wait_ms: Option<u64>, now: Instant) -> Option<Instant> {
    match wait_ms {
        None | Some(0) => None,
        Some(ms) => Some(now + Duration::from_millis(ms).min(MAX_WAIT)),
    }
}

impl Stage {
    pub fn new() -> Stage {
        Stage {
            inner: Mutex::new(Inner { entries: HashMap::new(), waiters: HashMap::new(), waited: 0, timed_out: 0 }),
            arrived: Condvar::new(),
        }
    }

    /// Stages one body. Everything runs under the lock, in this order: evict old
    /// entries, void the id on a duplicate (id, offset), refuse at a cap, reserve,
    /// fill. Every refusal comes before the reserve and before `fill`. The entry is
    /// inserted only when `fill` succeeds, and then every waiting commit is woken.
    pub fn put_with(
        &self,
        header: &FrameHeader,
        now: Instant,
        fill: impl FnOnce(&mut [u8]) -> Result<(), ()>,
    ) -> Result<(), StageRefusal> {
        let mut inner = self.inner.lock().map_err(|_| StageRefusal::Poisoned)?;
        let entries = &mut inner.entries;
        entries.retain(|_, staged| match now.checked_duration_since(staged.at) {
            Some(age) => age <= MAX_AGE,
            None => true,
        });
        if entries.contains_key(&(header.id.clone(), header.offset)) {
            entries.retain(|(id, _), _| *id != header.id);
            return Err(StageRefusal::Duplicate);
        }
        if entries.keys().filter(|(id, _)| *id == header.id).count() >= MAX_PER_ID {
            return Err(StageRefusal::IdCap);
        }
        if entries.len() >= MAX_ENTRIES {
            return Err(StageRefusal::EntryCap);
        }
        let total: usize = entries.values().map(|staged| staged.bytes.len()).sum();
        if total + header.length > MAX_TOTAL_BYTES {
            return Err(StageRefusal::ByteCap);
        }
        let mut bytes: Vec<u8> = Vec::new();
        bytes.try_reserve_exact(header.length).map_err(|_| StageRefusal::ReserveFailed)?;
        bytes.resize(header.length, 0);
        fill(&mut bytes).map_err(|_| StageRefusal::ReadFailed)?;
        entries.insert((header.id.clone(), header.offset), Staged { bytes, at: now });
        self.arrived.notify_all();
        Ok(())
    }

    /// Removes and returns the body staged for (id, offset). A body is taken once.
    pub fn take(&self, id: &str, offset: u64) -> Result<Option<Vec<u8>>, Poisoned> {
        self.take_wait(id, offset, None)
    }

    /// `take`, and with a `deadline` a miss waits for a put of exactly (id, offset).
    /// It returns `None` at the deadline, when `clear` or `drop_id` cancels the
    /// wait, when `MAX_WAITERS` commits already wait, or when another commit already
    /// waits for the same key. No lock is held while waiting, and the waiter is
    /// deregistered on every exit.
    pub fn take_wait(&self, id: &str, offset: u64, deadline: Option<Instant>) -> Result<Option<Vec<u8>>, Poisoned> {
        let key = (id.to_string(), offset);
        let mut inner = self.inner.lock().map_err(|_| Poisoned)?;
        if let Some(staged) = inner.entries.remove(&key) {
            return Ok(Some(staged.bytes));
        }
        let deadline = match deadline {
            Some(deadline) => deadline,
            None => return Ok(None),
        };
        if inner.waiters.contains_key(&key) || inner.waiters.len() >= MAX_WAITERS {
            return Ok(None);
        }
        inner.waiters.insert(key.clone(), Waiter { cancelled: false });
        inner.waited += 1;
        loop {
            if inner.waiters.get(&key).map_or(true, |waiter| waiter.cancelled) {
                inner.waiters.remove(&key);
                return Ok(None);
            }
            if let Some(staged) = inner.entries.remove(&key) {
                inner.waiters.remove(&key);
                return Ok(Some(staged.bytes));
            }
            let now = Instant::now();
            if now >= deadline {
                inner.waiters.remove(&key);
                inner.timed_out += 1;
                return Ok(None);
            }
            inner = match self.arrived.wait_timeout(inner, deadline - now) {
                Ok((guard, _)) => guard,
                Err(_) => return Err(Poisoned),
            };
        }
    }

    /// Drops every body of one write id and cancels its waiting commits. A
    /// poisoned stage does nothing.
    pub fn drop_id(&self, id: &str) {
        if let Ok(mut inner) = self.inner.lock() {
            inner.entries.retain(|(entry_id, _), _| entry_id != id);
            for ((waiter_id, _), waiter) in inner.waiters.iter_mut() {
                if waiter_id == id {
                    waiter.cancelled = true;
                }
            }
            self.arrived.notify_all();
        }
    }

    /// Drops every body and cancels every waiting commit. A poisoned stage does
    /// nothing.
    pub fn clear(&self) {
        if let Ok(mut inner) = self.inner.lock() {
            inner.entries.clear();
            for waiter in inner.waiters.values_mut() {
                waiter.cancelled = true;
            }
            self.arrived.notify_all();
        }
    }

    /// The pending entry count and body bytes. Only the measurement status command reads it.
    #[cfg_attr(not(feature = "measure"), allow(dead_code))]
    pub fn status(&self) -> Result<(usize, usize), Poisoned> {
        let inner = self.inner.lock().map_err(|_| Poisoned)?;
        Ok((inner.entries.len(), inner.entries.values().map(|staged| staged.bytes.len()).sum()))
    }

    /// The waiting commit count, the commits that waited and the waits that timed
    /// out. Only the measurement status command reads them.
    #[cfg_attr(not(feature = "measure"), allow(dead_code))]
    pub fn wait_stats(&self) -> Result<(usize, u64, u64), Poisoned> {
        let inner = self.inner.lock().map_err(|_| Poisoned)?;
        Ok((inner.waiters.len(), inner.waited, inner.timed_out))
    }
}

static PROCESS_STAGE: OnceLock<Stage> = OnceLock::new();

/// The process stage the JNI export fills and the commands drain.
pub fn process_stage() -> &'static Stage {
    PROCESS_STAGE.get_or_init(Stage::new)
}

/// The whole JNI export in testable form. `read(start, buf)` copies `buf.len()`
/// frame bytes from `start`; the header is read at 0 and the body at
/// `HEADER_BYTES`. The answer is `pack_result(seq, status)`, with seq 0 when the
/// frame is too short or its header cannot be read. A failed body read stages
/// nothing.
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
pub fn stage_frame_with(
    stage: &Stage,
    now: Instant,
    frame_len: usize,
    mut read: impl FnMut(usize, &mut [u8]) -> Result<(), ()>,
) -> i64 {
    if frame_len < HEADER_BYTES {
        return pack_result(0, StageRefusal::Short.code());
    }
    let mut raw = [0u8; HEADER_BYTES];
    if read(0, &mut raw).is_err() {
        return pack_result(0, STATUS_READ_FAILED);
    }
    let seq = le_u32(&raw[28..32]);
    let header = match parse_header(&raw, frame_len) {
        Ok(header) => header,
        Err(refusal) => return pack_result(seq, refusal.code()),
    };
    match stage.put_with(&header, now, |body| read(HEADER_BYTES, body)) {
        Ok(()) => pack_result(seq, STATUS_OK),
        Err(refusal) => pack_result(seq, refusal.code()),
    }
}

/// Takes the body staged for (id, offset) and checks its length against `length`.
/// The stage is consumed whatever follows. A missing stage, a poisoned stage or a
/// body whose length differs from `length` fails before any disk step. Error text
/// carries no bytes.
pub fn take_checked(stage: &Stage, id: &str, offset: u64, length: u64) -> Result<Vec<u8>, String> {
    take_checked_wait(stage, id, offset, length, None)
}

/// `take_checked`, and with a `deadline` a missing body is waited for (see
/// `Stage::take_wait`). A wait that ends without the body fails `FAULT_MISSING`.
pub fn take_checked_wait(stage: &Stage, id: &str, offset: u64, length: u64, deadline: Option<Instant>) -> Result<Vec<u8>, String> {
    let bytes = match stage.take_wait(id, offset, deadline) {
        Err(Poisoned) => return Err(FAULT_UNAVAILABLE.to_string()),
        Ok(None) => return Err(FAULT_MISSING.to_string()),
        Ok(Some(bytes)) => bytes,
    };
    if bytes.len() as u64 != length {
        return Err(FAULT_LENGTH.to_string());
    }
    Ok(bytes)
}

/// The commit tests' entry over a fixed base: it delegates to `commit_staged_with`,
/// so every commit test guards the production commit's offset, `last` and
/// final-key forwarding rather than a copy of it.
#[cfg(test)]
pub fn write_staged_key_with<O: FileOps>(
    ops: &O,
    stage: &Stage,
    base: &Path,
    key: &str,
    id: &str,
    offset: u64,
    length: u64,
    last: bool,
    durable: bool,
    final_key: Option<&str>,
) -> Result<bool, String> {
    commit_staged_with(ops, stage, || Ok(base.to_path_buf()), key, id, offset, length, None, last, durable, final_key)
}

/// The production commit: `take_checked_wait` first (it waits for the body only
/// with a `deadline`), then `base()` (the data directory
/// lookup, which may fail), then the `write_chunk_key_with` write. A failing lookup
/// still leaves the stage consumed, so no answer leaves an entry behind. A
/// measurement build commits through `take_checked` and its timed write instead.
#[cfg_attr(feature = "measure", allow(dead_code))]
pub fn commit_staged_with<O: FileOps>(
    ops: &O,
    stage: &Stage,
    base: impl FnOnce() -> Result<PathBuf, String>,
    key: &str,
    id: &str,
    offset: u64,
    length: u64,
    deadline: Option<Instant>,
    last: bool,
    durable: bool,
    final_key: Option<&str>,
) -> Result<bool, String> {
    let bytes = take_checked_wait(stage, id, offset, length, deadline)?;
    let base = base()?;
    write_chunk_key_with(ops, move |_| Ok(bytes), &base, key, id, offset, "", last, durable, final_key)
}

/// Drops every body of `id` before `then` runs, so a failing `then` (a path lookup)
/// still leaves no stage behind.
pub fn drop_first<T>(stage: &Stage, id: &str, then: impl FnOnce() -> T) -> T {
    stage.drop_id(id);
    then()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::durable_write::RealOps;
    use std::cell::{Cell, RefCell};
    use std::fs;
    use std::io;
    use std::path::PathBuf;
    use std::sync::Arc;

    // These are guards: the module is new, so none of them can fail on a base that lacks it for the
    // intended reason. Each builds its own `Stage`; none touches `process_stage()`, because the
    // poison test would break every parallel test that shared one.

    const ID: &str = "0123456789abcdef";
    const ID_BYTES: [u8; 8] = [0x01, 0x23, 0x45, 0x67, 0x89, 0xab, 0xcd, 0xef];

    // ---- fixtures copied from the private test module of chunked_io.rs ----

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("risu-stage-test-{}-{}", name, uuid::Uuid::new_v4().simple()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    /// The real file system with one injected fault (a step name and which
    /// occurrence of it fails, counting from 1) and a record of every step.
    struct Faulty {
        fail: Option<(&'static str, usize)>,
        steps: RefCell<Vec<&'static str>>,
    }

    impl Faulty {
        fn new() -> Self {
            Faulty { fail: None, steps: RefCell::new(Vec::new()) }
        }
        fn failing(step: &'static str, nth: usize) -> Self {
            Faulty { fail: Some((step, nth)), steps: RefCell::new(Vec::new()) }
        }
        fn hit(&self, step: &'static str) -> bool {
            self.steps.borrow_mut().push(step);
            match self.fail {
                Some((name, nth)) => name == step && self.steps.borrow().iter().filter(|s| **s == step).count() == nth,
                None => false,
            }
        }
        fn fault() -> io::Error {
            io::Error::new(io::ErrorKind::Other, "injected fault")
        }
    }

    impl FileOps for Faulty {
        fn create_synced(&self, temp: &Path, bytes: &[u8]) -> io::Result<()> {
            RealOps.create_synced(temp, bytes)
        }
        fn create_empty(&self, temp: &Path) -> io::Result<()> {
            if self.hit("create_empty") {
                return Err(Self::fault());
            }
            RealOps.create_empty(temp)
        }
        fn append(&self, temp: &Path, offset: u64, bytes: &[u8]) -> io::Result<()> {
            if self.hit("append") {
                // A cut chunk is left behind, as a full disk leaves one.
                let _ = RealOps.append(temp, offset, &bytes[..bytes.len() / 2]);
                return Err(Self::fault());
            }
            RealOps.append(temp, offset, bytes)
        }
        fn sync_file(&self, path: &Path) -> io::Result<()> {
            if self.hit("sync_file") {
                return Err(Self::fault());
            }
            RealOps.sync_file(path)
        }
        fn rename(&self, from: &Path, to: &Path) -> io::Result<()> {
            if self.hit("rename") {
                return Err(io::Error::from_raw_os_error(1));
            }
            RealOps.rename(from, to)
        }
        fn sync_dir(&self, dir: &Path) -> io::Result<()> {
            if self.hit("sync_dir") {
                return Err(Self::fault());
            }
            RealOps.sync_dir(dir)
        }
        fn remove(&self, path: &Path) -> io::Result<()> {
            self.steps.borrow_mut().push("remove");
            RealOps.remove(path)
        }
        fn sleep_ms(&self, _ms: u64) {}
        fn temp_name(&self) -> String {
            RealOps.temp_name()
        }
        fn is_file(&self, path: &Path) -> io::Result<bool> {
            if self.hit("is_file") {
                return Err(Self::fault());
            }
            RealOps.is_file(path)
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

    fn patterned(len: usize) -> Vec<u8> {
        (0..len).map(|i| (i * 7 % 251) as u8).collect()
    }

    // ---- stage fixtures ----

    fn frame(id: [u8; 8], offset: u64, body: &[u8], seq: u32) -> Vec<u8> {
        let mut out = Vec::with_capacity(HEADER_BYTES + body.len());
        out.extend_from_slice(b"RSTG");
        out.extend_from_slice(&[1, 0, 0, 0]);
        out.extend_from_slice(&id);
        out.extend_from_slice(&offset.to_le_bytes());
        out.extend_from_slice(&(body.len() as u32).to_le_bytes());
        out.extend_from_slice(&seq.to_le_bytes());
        out.extend_from_slice(body);
        out
    }

    fn stage_bytes(stage: &Stage, frame: &[u8]) -> i64 {
        stage_frame_with(stage, Instant::now(), frame.len(), |start, buf| {
            buf.copy_from_slice(&frame[start..start + buf.len()]);
            Ok(())
        })
    }

    fn header(id: &str, offset: u64, length: usize) -> FrameHeader {
        FrameHeader { id: id.to_string(), offset, length, seq: 0 }
    }

    fn put_ok(stage: &Stage, id: &str, offset: u64, body: &[u8], now: Instant) -> Result<(), StageRefusal> {
        stage.put_with(&header(id, offset, body.len()), now, |buf| {
            buf.copy_from_slice(body);
            Ok(())
        })
    }

    /// Stages `len` zero bytes and counts how often `fill` ran.
    fn put_counting(stage: &Stage, id: &str, offset: u64, len: usize, now: Instant, fills: &Cell<usize>) -> Result<(), StageRefusal> {
        stage.put_with(&header(id, offset, len), now, |_| {
            fills.set(fills.get() + 1);
            Ok(())
        })
    }

    fn id_n(n: usize) -> String {
        format!("{:016x}", n)
    }

    /// Stages and commits `bytes` to `key` in chunks of `chunk` bytes; at least one chunk. The answer is the AND of
    /// every commit's flush status.
    fn write_staged_in_chunks<O: FileOps>(ops: &O, stage: &Stage, base: &Path, key: &str, bytes: &[u8], chunk: usize, durable: bool) -> Result<bool, String> {
        let mut offset = 0;
        let mut flushed = true;
        loop {
            let end = (offset + chunk).min(bytes.len());
            put_ok(stage, ID, offset as u64, &bytes[offset..end], Instant::now()).unwrap();
            flushed &= write_staged_key_with(ops, stage, base, key, ID, offset as u64, (end - offset) as u64, end == bytes.len(), durable, None)?;
            if end == bytes.len() {
                return Ok(flushed);
            }
            offset = end;
        }
    }

    fn hex_to_bytes(hex: &str) -> Vec<u8> {
        (0..hex.len() / 2).map(|i| u8::from_str_radix(&hex[i * 2..i * 2 + 2], 16).unwrap()).collect()
    }

    // ---- T1 / T2: frame parsing ----

    #[test]
    fn pack_result_follows_the_literal_table() {
        assert_eq!(pack_result(0, 0), 0);
        assert_eq!(pack_result(1, 0), 4294967296);
        assert_eq!(pack_result(7, -1), 34359738367);
        assert_eq!(pack_result(0xFFFFFFFE, -3), -4294967299);
    }

    #[test]
    fn a_frame_stages_its_body_under_the_header_id_and_offset() {
        let stage = Stage::new();
        let packed = stage_bytes(&stage, &frame(ID_BYTES, 5_000_000_000, b"abc", 9));
        assert_eq!(packed, pack_result(9, 0));
        assert_eq!(stage.status(), Ok((1, 3)));
        assert_eq!(stage.take("0123456789abcdef", 5_000_000_000), Ok(Some(b"abc".to_vec())));
        assert_eq!(stage.status(), Ok((0, 0)));
    }

    #[test]
    fn the_page_encoder_vectors_parse_to_their_id_offset_length_and_seq() {
        let vectors: Vec<serde_json::Value> = serde_json::from_str(include_str!("chunk_stage_vectors.json")).unwrap();
        assert!(vectors.len() >= 3);
        for vector in &vectors {
            let name = vector["name"].as_str().unwrap();
            let frame_bytes = hex_to_bytes(vector["frameHex"].as_str().unwrap());
            let body = hex_to_bytes(vector["bodyHex"].as_str().unwrap());
            let mut raw = [0u8; HEADER_BYTES];
            raw.copy_from_slice(&frame_bytes[..HEADER_BYTES]);
            let parsed = parse_header(&raw, frame_bytes.len()).unwrap_or_else(|refusal| panic!("{}: {:?}", name, refusal));
            assert_eq!(parsed.id, vector["id"].as_str().unwrap(), "{}", name);
            assert_eq!(parsed.offset, vector["offset"].as_u64().unwrap(), "{}", name);
            assert_eq!(parsed.length, body.len(), "{}", name);
            assert_eq!(parsed.seq as u64, vector["seq"].as_u64().unwrap(), "{}", name);

            let stage = Stage::new();
            assert_eq!(stage_bytes(&stage, &frame_bytes), pack_result(parsed.seq, STATUS_OK), "{}", name);
            assert_eq!(stage.take(&parsed.id, parsed.offset), Ok(Some(body)), "{}", name);
        }
        assert!(vectors.iter().any(|vector| vector["offset"].as_u64().unwrap() > u32::MAX as u64));
    }

    #[test]
    fn stage_frame_with_reads_the_header_at_zero_then_the_body_at_32_and_stages_exactly_the_body() {
        let stage = Stage::new();
        let body = patterned(100);
        let bytes = frame(ID_BYTES, 4096, &body, 3);
        let reads: RefCell<Vec<(usize, usize)>> = RefCell::new(Vec::new());
        let packed = stage_frame_with(&stage, Instant::now(), bytes.len(), |start, buf| {
            reads.borrow_mut().push((start, buf.len()));
            buf.copy_from_slice(&bytes[start..start + buf.len()]);
            Ok(())
        });
        assert_eq!(packed, pack_result(3, STATUS_OK));
        assert_eq!(*reads.borrow(), vec![(0, HEADER_BYTES), (HEADER_BYTES, 100)]);
        assert_eq!(stage.take(ID, 4096), Ok(Some(body)));
    }

    /// Stages `bytes` and answers the packed result, with the reads that were made.
    fn stage_with_reads(stage: &Stage, bytes: &[u8], len: usize) -> (i64, Vec<(usize, usize)>) {
        let reads: RefCell<Vec<(usize, usize)>> = RefCell::new(Vec::new());
        let packed = stage_frame_with(stage, Instant::now(), len, |start, buf| {
            reads.borrow_mut().push((start, buf.len()));
            buf.copy_from_slice(&bytes[start..start + buf.len()]);
            Ok(())
        });
        let seen = reads.borrow().clone();
        (packed, seen)
    }

    #[test]
    fn a_frame_shorter_than_the_header_answers_seq_zero_and_never_reads() {
        for len in [0usize, 1, 31] {
            let stage = Stage::new();
            let reads = Cell::new(0);
            let packed = stage_frame_with(&stage, Instant::now(), len, |_, _| {
                reads.set(reads.get() + 1);
                Ok(())
            });
            assert_eq!(packed, pack_result(0, STATUS_SHORT), "len {}", len);
            assert_eq!(reads.get(), 0, "len {}", len);
            assert_eq!(stage.status(), Ok((0, 0)));
        }
    }

    #[test]
    fn a_malformed_header_is_refused_with_its_code_and_the_page_seq_and_stages_nothing() {
        let good = frame(ID_BYTES, 0, b"abc", 77);
        let edits: Vec<(&str, Box<dyn Fn(&mut Vec<u8>)>, i32)> = vec![
            ("magic", Box::new(|f| f[0] = b'X'), STATUS_BAD_HEADER),
            ("version", Box::new(|f| f[4] = 2), STATUS_BAD_HEADER),
            ("reserved 5", Box::new(|f| f[5] = 1), STATUS_BAD_HEADER),
            ("reserved 6", Box::new(|f| f[6] = 1), STATUS_BAD_HEADER),
            ("reserved 7", Box::new(|f| f[7] = 1), STATUS_BAD_HEADER),
            ("length field one above the frame", Box::new(|f| f[24] = 4), STATUS_LENGTH_MISMATCH),
            ("length field one below the frame", Box::new(|f| f[24] = 2), STATUS_LENGTH_MISMATCH),
            ("length field zero on a frame with a body", Box::new(|f| f[24] = 0), STATUS_LENGTH_MISMATCH),
            ("a frame one byte longer than its length field", Box::new(|f| f.push(0)), STATUS_LENGTH_MISMATCH),
            ("a frame one byte shorter than its length field", Box::new(|f| {
                f.pop();
            }), STATUS_LENGTH_MISMATCH),
        ];
        for (name, edit, code) in edits {
            let mut bytes = good.clone();
            edit(&mut bytes);
            let stage = Stage::new();
            let (packed, reads) = stage_with_reads(&stage, &bytes, bytes.len());
            assert_eq!(packed, pack_result(77, code), "{}", name);
            assert_eq!(reads, vec![(0, HEADER_BYTES)], "{}: only the header is read", name);
            assert_eq!(stage.status(), Ok((0, 0)), "{}", name);
        }
    }

    #[test]
    fn a_body_above_the_chunk_size_is_refused_without_reading_or_allocating_it() {
        let stage = Stage::new();
        let bytes = frame(ID_BYTES, 0, &vec![0u8; MAX_CHUNK_BYTES + 1], 5);
        let (packed, reads) = stage_with_reads(&stage, &bytes, bytes.len());
        assert_eq!(packed, pack_result(5, STATUS_BODY_TOO_LARGE));
        assert_eq!(reads, vec![(0, HEADER_BYTES)]);
        assert_eq!(stage.status(), Ok((0, 0)));

        // Exactly the chunk size is the largest body that stages.
        let exact = frame(ID_BYTES, 0, &vec![1u8; MAX_CHUNK_BYTES], 6);
        assert_eq!(stage_bytes(&stage, &exact), pack_result(6, STATUS_OK));
        assert_eq!(stage.status(), Ok((1, MAX_CHUNK_BYTES)));
    }

    #[test]
    fn an_empty_body_stages_as_an_empty_entry() {
        let stage = Stage::new();
        assert_eq!(stage_bytes(&stage, &frame(ID_BYTES, 0, b"", 2)), pack_result(2, STATUS_OK));
        assert_eq!(stage.take(ID, 0), Ok(Some(Vec::new())));
    }

    #[test]
    fn an_unreadable_header_answers_minus_12_with_seq_zero_and_stages_nothing() {
        let stage = Stage::new();
        let bytes = frame(ID_BYTES, 0, b"abc", 9);
        let reads = Cell::new(0);
        let packed = stage_frame_with(&stage, Instant::now(), bytes.len(), |_, _| {
            reads.set(reads.get() + 1);
            Err(())
        });
        assert_eq!(packed, pack_result(0, STATUS_READ_FAILED));
        assert_eq!(reads.get(), 1);
        assert_eq!(stage.status(), Ok((0, 0)));
    }

    #[test]
    fn an_unreadable_body_answers_minus_12_with_the_page_seq_and_inserts_nothing() {
        let stage = Stage::new();
        let bytes = frame(ID_BYTES, 0, b"abc", 9);
        let packed = stage_frame_with(&stage, Instant::now(), bytes.len(), |start, buf| {
            if start == 0 {
                buf.copy_from_slice(&bytes[..buf.len()]);
                Ok(())
            } else {
                Err(())
            }
        });
        assert_eq!(packed, pack_result(9, STATUS_READ_FAILED));
        assert_eq!(stage.status(), Ok((0, 0)));
        assert_eq!(stage.take(ID, 0), Ok(None));
    }

    #[test]
    fn the_seq_is_unsigned_in_the_high_half_and_the_status_signed_in_the_low_half() {
        let stage = Stage::new();
        let mut bad = frame(ID_BYTES, 0, b"abc", 0xFFFF_FFFE);
        bad[0] = b'X';
        let packed = stage_bytes(&stage, &bad);
        assert_eq!(packed, -4294967299);
        assert_eq!((packed as u64 >> 32) as u32, 0xFFFF_FFFE);
        assert_eq!(packed as i32, STATUS_BAD_HEADER);
        // A negative status never leaks into the sequence number.
        let mut other = frame(ID_BYTES, 0, b"abc", 7);
        other[0] = b'X';
        assert_eq!(stage_bytes(&stage, &other) >> 32, 7);
    }

    // ---- T3: caps ----

    #[test]
    fn every_cap_refuses_before_the_reserve_and_the_fill() {
        let now = Instant::now();
        let fills = Cell::new(0);

        // Per id: the third pending body of one id.
        let stage = Stage::new();
        put_counting(&stage, ID, 0, 1, now, &fills).unwrap();
        put_counting(&stage, ID, 1, 1, now, &fills).unwrap();
        assert_eq!(put_counting(&stage, ID, 2, 1, now, &fills), Err(StageRefusal::IdCap));
        assert_eq!(fills.get(), 2);
        assert_eq!(stage.status(), Ok((2, 2)));

        // Entries: the ninth pending body overall.
        let stage = Stage::new();
        fills.set(0);
        for n in 0..MAX_ENTRIES {
            put_counting(&stage, &id_n(n), 0, 1, now, &fills).unwrap();
        }
        assert_eq!(put_counting(&stage, &id_n(MAX_ENTRIES), 0, 1, now, &fills), Err(StageRefusal::EntryCap));
        assert_eq!(fills.get(), MAX_ENTRIES);
        assert_eq!(stage.status(), Ok((MAX_ENTRIES, MAX_ENTRIES)));

        // Bytes: exactly the byte cap in total is accepted, one byte more is refused.
        let stage = Stage::new();
        fills.set(0);
        let full = MAX_TOTAL_BYTES / MAX_CHUNK_BYTES;
        for n in 0..full {
            put_counting(&stage, &id_n(n), 0, MAX_CHUNK_BYTES, now, &fills).unwrap();
        }
        assert_eq!(stage.status(), Ok((full, MAX_TOTAL_BYTES)));
        assert_eq!(put_counting(&stage, &id_n(full), 0, 1, now, &fills), Err(StageRefusal::ByteCap));
        assert_eq!(put_counting(&stage, &id_n(0), 1, 0, now, &fills), Ok(()), "an empty body adds no bytes");
        assert_eq!(fills.get(), full + 1);
        assert_eq!(stage.status(), Ok((full + 1, MAX_TOTAL_BYTES)));
    }

    #[test]
    fn a_failed_fill_inserts_nothing_and_a_refused_put_leaves_the_stage_as_it_was() {
        let stage = Stage::new();
        let now = Instant::now();
        put_ok(&stage, ID, 0, b"abcd", now).unwrap();
        let failed = stage.put_with(&header(ID, 4, 8), now, |_| Err(()));
        assert_eq!(failed, Err(StageRefusal::ReadFailed));
        assert_eq!(stage.status(), Ok((1, 4)));
        assert_eq!(stage.take(ID, 4), Ok(None));
    }

    // ---- T9: duplicates ----

    #[test]
    fn a_duplicate_id_and_offset_is_refused_and_voids_every_body_of_its_id_only() {
        let stage = Stage::new();
        let now = Instant::now();
        let other = "fedcba9876543210";
        put_ok(&stage, ID, 0, b"abcd", now).unwrap();
        put_ok(&stage, ID, 4, b"efgh", now).unwrap();
        put_ok(&stage, other, 0, b"zz", now).unwrap();
        assert_eq!(put_ok(&stage, ID, 0, b"WXYZ", now), Err(StageRefusal::Duplicate));
        assert_eq!(stage.take(ID, 0), Ok(None));
        assert_eq!(stage.take(ID, 4), Ok(None));
        assert_eq!(stage.status(), Ok((1, 2)));
        assert_eq!(stage.take(other, 0), Ok(Some(b"zz".to_vec())));
    }

    // ---- T10: drop, clear, age, status ----

    #[test]
    fn drop_id_removes_every_offset_of_its_id_and_clear_removes_everything() {
        let stage = Stage::new();
        let now = Instant::now();
        let other = "fedcba9876543210";
        put_ok(&stage, ID, 0, b"abcd", now).unwrap();
        put_ok(&stage, ID, 4, b"efgh", now).unwrap();
        put_ok(&stage, other, 0, b"zz", now).unwrap();
        assert_eq!(stage.status(), Ok((3, 10)));
        stage.drop_id(ID);
        assert_eq!(stage.status(), Ok((1, 2)));
        assert_eq!(stage.take(ID, 0), Ok(None));
        assert_eq!(stage.take(ID, 4), Ok(None));
        stage.clear();
        assert_eq!(stage.status(), Ok((0, 0)));
        assert_eq!(stage.take(other, 0), Ok(None));
    }

    #[test]
    fn a_body_older_than_sixty_seconds_is_evicted_by_the_next_put_and_one_of_exactly_sixty_stays() {
        let stage = Stage::new();
        let t0 = Instant::now();
        put_ok(&stage, ID, 0, b"abcd", t0).unwrap();
        put_ok(&stage, "fedcba9876543210", 0, b"zz", t0 + Duration::from_secs(60)).unwrap();
        assert_eq!(stage.status(), Ok((2, 6)), "an entry exactly at the age limit stays");
        put_ok(&stage, "00000000000000aa", 0, b"y", t0 + Duration::from_secs(61)).unwrap();
        assert_eq!(stage.status(), Ok((2, 3)), "the first entry is older than the limit and the next put evicts it");
        assert_eq!(stage.take(ID, 0), Ok(None));
    }

    #[test]
    fn eviction_frees_the_caps_for_the_put_that_triggers_it() {
        let stage = Stage::new();
        let t0 = Instant::now();
        let fills = Cell::new(0);
        for n in 0..MAX_ENTRIES {
            put_counting(&stage, &id_n(n), 0, 1, t0, &fills).unwrap();
        }
        let later = t0 + MAX_AGE + Duration::from_secs(1);
        assert_eq!(put_counting(&stage, &id_n(100), 0, 1, later, &fills), Ok(()));
        assert_eq!(stage.status(), Ok((1, 1)));
    }

    // ---- T4: byte identity ----

    #[test]
    fn the_file_is_byte_identical_for_every_chunk_boundary_durable_or_not() {
        let dir = scratch("identical");
        for len in [0usize, 1, 3, 4, 5, 8, 9, 23] {
            for durable in [false, true] {
                let stage = Stage::new();
                write_staged_in_chunks(&RealOps, &stage, &dir, "blocks/x", &patterned(len), 4, durable).unwrap();
                let target = dir.join("blocks").join("x");
                assert_eq!(fs::read(&target).unwrap(), patterned(len), "len {} durable {}", len, durable);
                assert_eq!(names_in(target.parent().unwrap()), vec!["x"]);
                assert_eq!(stage.status(), Ok((0, 0)));
            }
        }
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_final_key_names_the_file_the_temp_becomes() {
        let dir = scratch("final-key");
        let stage = Stage::new();
        put_ok(&stage, ID, 0, b"abcdef", Instant::now()).unwrap();
        let flushed = write_staged_key_with(&RealOps, &stage, &dir, "blocks/x", ID, 0, 6, true, true, Some("blocks/y")).unwrap();
        assert!(flushed);
        assert_eq!(fs::read(dir.join("blocks").join("y")).unwrap(), b"abcdef");
        assert_eq!(names_in(&dir.join("blocks")), vec!["y"]);
        fs::remove_dir_all(&dir).unwrap();
    }

    // ---- T5: step order, success after rename ----

    #[test]
    fn a_durable_staged_write_syncs_the_file_renames_then_flushes_the_directory() {
        let dir = scratch("order");
        // An existing directory is not flushed into its parent, so the steps are the write's own.
        fs::create_dir_all(dir.join("blocks")).unwrap();
        let ops = Faulty::new();
        let stage = Stage::new();
        let flushed = write_staged_in_chunks(&ops, &stage, &dir, "blocks/a.bin", &patterned(10), 4, true).unwrap();
        assert!(flushed);
        assert_eq!(
            *ops.steps.borrow(),
            vec!["create_empty", "append", "append", "append", "sync_file", "rename", "sync_dir"]
        );
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_non_durable_staged_write_adds_no_flush() {
        let dir = scratch("plain");
        let ops = Faulty::new();
        let stage = Stage::new();
        write_staged_in_chunks(&ops, &stage, &dir, "blocks/new/a.bin", &patterned(10), 4, false).unwrap();
        assert_eq!(*ops.steps.borrow(), vec!["create_empty", "append", "append", "append", "rename"]);
        assert_eq!(fs::read(dir.join("blocks").join("new").join("a.bin")).unwrap(), patterned(10));
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn success_is_answered_only_after_the_rename_and_a_failed_rename_leaves_the_old_target() {
        let dir = scratch("rename");
        fs::create_dir_all(dir.join("blocks")).unwrap();
        fs::write(dir.join("blocks").join("a.bin"), b"old").unwrap();
        let ops = Faulty::failing("rename", 1);
        let stage = Stage::new();
        let result = write_staged_in_chunks(&ops, &stage, &dir, "blocks/a.bin", &patterned(10), 4, true);
        assert!(result.is_err());
        assert!(ops.steps.borrow().contains(&"rename"), "the fault was reached");
        assert_eq!(fs::read(dir.join("blocks").join("a.bin")).unwrap(), b"old");
        assert_eq!(names_in(&dir.join("blocks")), vec!["a.bin"], "no temp is left behind");
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_failed_file_sync_fails_the_write_before_the_rename() {
        let dir = scratch("sync-file");
        fs::create_dir_all(dir.join("blocks")).unwrap();
        fs::write(dir.join("blocks").join("a.bin"), b"old").unwrap();
        let ops = Faulty::failing("sync_file", 1);
        let stage = Stage::new();
        let result = write_staged_in_chunks(&ops, &stage, &dir, "blocks/a.bin", &patterned(10), 4, true);
        assert!(result.is_err());
        assert_eq!(fs::read(dir.join("blocks").join("a.bin")).unwrap(), b"old");
        assert!(ops.steps.borrow().contains(&"sync_file"), "the fault was reached");
        assert!(!ops.steps.borrow().contains(&"rename"));
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_failed_directory_flush_after_the_rename_reports_false_without_failing_the_write() {
        let dir = scratch("sync-dir");
        // The directory exists, so the only flush of this write is the one after the rename.
        fs::create_dir_all(dir.join("blocks")).unwrap();
        let ops = Faulty::failing("sync_dir", 1);
        let stage = Stage::new();
        let flushed = write_staged_in_chunks(&ops, &stage, &dir, "blocks/a.bin", &patterned(10), 4, true).unwrap();
        assert!(!flushed);
        assert_eq!(fs::read(dir.join("blocks").join("a.bin")).unwrap(), patterned(10));
        fs::remove_dir_all(&dir).unwrap();
    }

    // ---- T6: missing stage and length mismatch ----

    #[test]
    fn a_commit_without_a_stage_fails_before_any_disk_step() {
        let dir = scratch("missing");
        let ops = Faulty::new();
        let stage = Stage::new();
        let result = write_staged_key_with(&ops, &stage, &dir, "blocks/x", ID, 0, 4, true, true, None);
        assert!(result.is_err());
        assert!(ops.steps.borrow().is_empty());
        assert!(names_in(&dir).is_empty());
        assert_eq!(stage.status(), Ok((0, 0)));
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_commit_naming_another_length_fails_before_any_disk_step_and_consumes_the_stage() {
        for named in [0u64, 3, 10, 12] {
            let dir = scratch("length");
            let ops = Faulty::new();
            let stage = Stage::new();
            put_ok(&stage, ID, 0, b"SECRETBYTES", Instant::now()).unwrap();
            let result = write_staged_key_with(&ops, &stage, &dir, "blocks/x", ID, 0, named, true, true, None);
            let error = result.unwrap_err();
            assert!(!error.contains("SECRET"), "the error carries no bytes: {}", error);
            assert!(ops.steps.borrow().is_empty());
            assert!(names_in(&dir).is_empty());
            assert_eq!(stage.status(), Ok((0, 0)));
            // The stage is gone, so the same commit with the right length now finds nothing.
            assert!(write_staged_key_with(&ops, &stage, &dir, "blocks/x", ID, 0, 11, true, true, None).is_err());
            assert!(ops.steps.borrow().is_empty());
            fs::remove_dir_all(&dir).unwrap();
        }
    }

    #[test]
    fn a_commit_for_another_offset_finds_no_stage_and_leaves_the_staged_body_alone() {
        let dir = scratch("offset");
        let ops = Faulty::new();
        let stage = Stage::new();
        put_ok(&stage, ID, 0, b"abcd", Instant::now()).unwrap();
        assert!(write_staged_key_with(&ops, &stage, &dir, "blocks/x", ID, 4, 4, true, true, None).is_err());
        assert!(ops.steps.borrow().is_empty());
        assert_eq!(stage.status(), Ok((1, 4)));
        fs::remove_dir_all(&dir).unwrap();
    }

    // ---- T7: key rules ----

    #[test]
    fn a_refused_key_fails_before_any_disk_step_and_consumes_the_stage() {
        for key in ["store2-commit", "store2-fence", "native-reply/x", "a/../b"] {
            let dir = scratch("keys");
            let ops = Faulty::new();
            let stage = Stage::new();
            put_ok(&stage, ID, 0, b"abcd", Instant::now()).unwrap();
            let result = write_staged_key_with(&ops, &stage, &dir, key, ID, 0, 4, true, true, None);
            assert!(result.is_err(), "{}", key);
            assert!(ops.steps.borrow().is_empty(), "{}", key);
            assert!(names_in(&dir).is_empty(), "{}", key);
            assert_eq!(stage.status(), Ok((0, 0)), "{}: the stage is consumed", key);
            fs::remove_dir_all(&dir).unwrap();
        }
    }

    #[test]
    fn a_gated_final_key_fails_before_any_disk_step_and_consumes_the_stage() {
        let dir = scratch("final-gated");
        let ops = Faulty::new();
        let stage = Stage::new();
        put_ok(&stage, ID, 0, b"abcd", Instant::now()).unwrap();
        let result = write_staged_key_with(&ops, &stage, &dir, "blocks/a.bin", ID, 0, 4, true, true, Some("store2-commit"));
        assert!(result.is_err());
        assert!(ops.steps.borrow().is_empty());
        assert!(names_in(&dir).is_empty());
        assert_eq!(stage.status(), Ok((0, 0)));
        fs::remove_dir_all(&dir).unwrap();
    }

    // ---- T8: append fault ----

    #[test]
    fn an_append_fault_leaves_no_stage_and_no_temp_and_a_retry_at_offset_zero_is_refused() {
        let dir = scratch("append-fault");
        let ops = Faulty::failing("append", 1);
        let stage = Stage::new();
        put_ok(&stage, ID, 0, b"abcd", Instant::now()).unwrap();
        let result = write_staged_key_with(&ops, &stage, &dir, "blocks/x", ID, 0, 4, false, true, None);
        assert!(result.is_err());
        assert_eq!(stage.status(), Ok((0, 0)));
        assert!(names_in(&dir.join("blocks")).is_empty(), "the temp is removed");
        let steps_after_fault = ops.steps.borrow().len();

        let retry = write_staged_key_with(&ops, &stage, &dir, "blocks/x", ID, 0, 4, false, true, None);
        assert!(retry.is_err());
        assert_eq!(ops.steps.borrow().len(), steps_after_fault, "the retry takes no disk step");
        assert!(names_in(&dir.join("blocks")).is_empty());
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_fault_on_a_later_chunk_removes_the_temp_keeps_the_target_and_leaves_no_stage() {
        let dir = scratch("later-fault");
        fs::create_dir_all(dir.join("blocks")).unwrap();
        fs::write(dir.join("blocks").join("a.bin"), b"old").unwrap();
        let ops = Faulty::failing("append", 2);
        let stage = Stage::new();
        let result = write_staged_in_chunks(&ops, &stage, &dir, "blocks/a.bin", &patterned(10), 4, true);
        assert!(result.is_err());
        assert_eq!(fs::read(dir.join("blocks").join("a.bin")).unwrap(), b"old");
        assert_eq!(names_in(&dir.join("blocks")), vec!["a.bin"]);
        assert_eq!(stage.status(), Ok((0, 0)));
        fs::remove_dir_all(&dir).unwrap();
    }

    // ---- T22: poison ----

    #[test]
    fn a_poisoned_stage_refuses_every_call_and_never_recovers() {
        let stage = Arc::new(Stage::new());
        let now = Instant::now();
        put_ok(&stage, ID, 0, b"abcd", now).unwrap();
        let poisoner = Arc::clone(&stage);
        let joined = std::thread::spawn(move || {
            let _held = poisoner.inner.lock().unwrap();
            panic!("poison the stage lock");
        })
        .join();
        assert!(joined.is_err());

        assert_eq!(put_ok(&stage, "fedcba9876543210", 0, b"zz", now), Err(StageRefusal::Poisoned));
        assert_eq!(StageRefusal::Poisoned.code(), STATUS_POISONED);
        assert_eq!(stage.take(ID, 0), Err(Poisoned));
        assert_eq!(stage.status(), Err(Poisoned));
        stage.drop_id(ID);
        stage.clear();
        assert_eq!(stage.take(ID, 0), Err(Poisoned), "drop_id and clear do not recover the lock");

        let packed = stage_bytes(&stage, &frame(ID_BYTES, 0, b"abc", 4));
        assert_eq!(packed, pack_result(4, STATUS_POISONED));

        let dir = scratch("poison");
        let ops = Faulty::new();
        assert!(write_staged_key_with(&ops, &stage, &dir, "blocks/x", ID, 0, 4, true, true, None).is_err());
        assert!(ops.steps.borrow().is_empty());
        assert!(names_in(&dir).is_empty());
        fs::remove_dir_all(&dir).unwrap();
    }

    // ---- #1709 S2a: the page contract and the production commit ----

    fn contract() -> serde_json::Value {
        serde_json::from_str(include_str!("../../src/ts/android/stageContract.json")).unwrap()
    }

    // New-rule guard: the page reads its budget from the JSON, so the Rust consts must equal it.
    #[test]
    fn the_contract_caps_equal_the_rust_consts() {
        let caps = &contract()["caps"];
        assert_eq!(caps["frameMaxBytes"].as_u64(), Some(MAX_CHUNK_BYTES as u64));
        assert_eq!(caps["maxPerId"].as_u64(), Some(MAX_PER_ID as u64));
        assert_eq!(caps["maxEntries"].as_u64(), Some(MAX_ENTRIES as u64));
        assert_eq!(caps["maxTotalBytes"].as_u64(), Some(MAX_TOTAL_BYTES as u64));
        assert_eq!(caps["maxAgeMs"].as_u64(), Some(MAX_AGE.as_millis() as u64));
    }

    // New-rule guard: the page recognises a commit fault by its text.
    #[test]
    fn the_contract_faults_equal_the_rust_texts() {
        let faults: Vec<String> = contract()["faults"]
            .as_array()
            .unwrap()
            .iter()
            .map(|text| text.as_str().unwrap().to_string())
            .collect();
        assert_eq!(faults, vec![FAULT_MISSING, FAULT_LENGTH, FAULT_UNAVAILABLE]);
    }

    fn commit_counting<O: FileOps>(
        ops: &O,
        stage: &Stage,
        base: &Path,
        looked_up: &Cell<usize>,
        offset: u64,
        length: u64,
    ) -> Result<bool, String> {
        commit_staged_with(
            ops,
            stage,
            || {
                looked_up.set(looked_up.get() + 1);
                Ok(base.to_path_buf())
            },
            "blocks/x",
            ID,
            offset,
            length,
            None,
            true,
            true,
            None,
        )
    }

    // New-rule guard: the stage is taken before the data directory is asked for.
    #[test]
    fn a_commit_takes_before_it_looks_up_the_base_and_refuses_a_bad_commit_before_the_lookup() {
        let dir = scratch("commit-order");
        let ops = Faulty::new();
        let looked_up = Cell::new(0);

        let stage = Stage::new();
        assert_eq!(commit_counting(&ops, &stage, &dir, &looked_up, 0, 4), Err(FAULT_MISSING.to_string()));

        for named in [0u64, 3, 5] {
            put_ok(&stage, ID, 0, b"abcd", Instant::now()).unwrap();
            assert_eq!(commit_counting(&ops, &stage, &dir, &looked_up, 0, named), Err(FAULT_LENGTH.to_string()));
            assert_eq!(stage.status(), Ok((0, 0)), "a refused commit consumes the stage");
        }

        put_ok(&stage, ID, 0, b"abcd", Instant::now()).unwrap();
        assert_eq!(commit_counting(&ops, &stage, &dir, &looked_up, 4, 4), Err(FAULT_MISSING.to_string()));
        assert_eq!(stage.status(), Ok((1, 4)), "another offset leaves the staged body alone");

        assert_eq!(looked_up.get(), 0);
        assert!(ops.steps.borrow().is_empty());
        assert!(names_in(&dir).is_empty());
        fs::remove_dir_all(&dir).unwrap();
    }

    // New-rule guard: a failing lookup has already consumed the stage.
    #[test]
    fn a_failing_base_lookup_still_consumes_the_stage() {
        let ops = Faulty::new();
        let stage = Stage::new();
        put_ok(&stage, ID, 0, b"abcd", Instant::now()).unwrap();
        let result = commit_staged_with(
            &ops,
            &stage,
            || Err("no data directory".to_string()),
            "blocks/x",
            ID,
            0,
            4,
            None,
            true,
            true,
            None,
        );
        assert_eq!(result, Err("no data directory".to_string()));
        assert_eq!(stage.status(), Ok((0, 0)));
        assert!(ops.steps.borrow().is_empty());
    }

    #[test]
    fn a_poisoned_stage_refuses_a_commit_before_the_lookup() {
        let stage = Arc::new(Stage::new());
        let poisoner = Arc::clone(&stage);
        assert!(std::thread::spawn(move || {
            let _held = poisoner.inner.lock().unwrap();
            panic!("poison the stage lock");
        })
        .join()
        .is_err());
        let dir = scratch("commit-poison");
        let ops = Faulty::new();
        let looked_up = Cell::new(0);
        assert_eq!(commit_counting(&ops, &stage, &dir, &looked_up, 0, 4), Err(FAULT_UNAVAILABLE.to_string()));
        assert_eq!(looked_up.get(), 0);
        fs::remove_dir_all(&dir).unwrap();
    }

    // Guard: a successful commit asks for the base once and writes the staged bytes under it.
    #[test]
    fn a_commit_writes_the_staged_bytes_to_the_key_under_the_looked_up_base() {
        let dir = scratch("commit-writes");
        let stage = Stage::new();
        put_ok(&stage, ID, 0, b"abcd", Instant::now()).unwrap();
        let looked_up = Cell::new(0);
        let flushed = commit_counting(&RealOps, &stage, &dir, &looked_up, 0, 4).unwrap();
        assert!(flushed);
        assert_eq!(looked_up.get(), 1);
        assert_eq!(fs::read(dir.join("blocks").join("x")).unwrap(), b"abcd");
        fs::remove_dir_all(&dir).unwrap();
    }

    // New-rule guard: the drop precedes the path lookup, also when the lookup fails.
    #[test]
    fn drop_first_drops_before_then_runs_and_also_when_then_fails() {
        let stage = Stage::new();
        put_ok(&stage, ID, 0, b"abcd", Instant::now()).unwrap();
        put_ok(&stage, ID, 4, b"efgh", Instant::now()).unwrap();
        put_ok(&stage, "fedcba9876543210", 0, b"zz", Instant::now()).unwrap();
        let seen = drop_first(&stage, ID, || stage.status());
        assert_eq!(seen, Ok((1, 2)), "then observes the stage already dropped, other ids kept");

        put_ok(&stage, ID, 0, b"abcd", Instant::now()).unwrap();
        let result: Result<(), String> = drop_first(&stage, ID, || Err("no data directory".to_string()));
        assert!(result.is_err());
        assert_eq!(stage.status(), Ok((1, 2)));
    }

    // ---- #1726: a commit waits for its frame ----

    const FIVE_S: Duration = Duration::from_secs(5);

    /// Blocks until `count` commits wait on the stage; the waiters are registered
    /// before the caller acts, so no test depends on thread scheduling.
    fn wait_for_waiters(stage: &Stage, count: usize) {
        let started = Instant::now();
        while stage.wait_stats().unwrap().0 != count {
            assert!(started.elapsed() < FIVE_S, "waiters never reached {}", count);
            std::thread::sleep(Duration::from_millis(2));
        }
    }

    type Taken = Result<Option<Vec<u8>>, Poisoned>;

    /// A commit that waits on its own thread; the answer carries how long the call took.
    fn spawn_waiter(stage: &Arc<Stage>, id: &str, offset: u64, ms: u64) -> std::thread::JoinHandle<(Taken, Duration)> {
        let stage = Arc::clone(stage);
        let id = id.to_string();
        std::thread::spawn(move || {
            let started = Instant::now();
            let taken = stage.take_wait(&id, offset, wait_deadline(Some(ms), started));
            (taken, started.elapsed())
        })
    }

    // New-rule guard (MF2, MF18): a put wakes the waiter, which takes the body and deregisters.
    #[test]
    fn a_put_after_the_wait_began_is_taken_by_the_waiter() {
        let stage = Arc::new(Stage::new());
        let waiter = spawn_waiter(&stage, ID, 0, 10_000);
        wait_for_waiters(&stage, 1);
        put_ok(&stage, ID, 0, b"abcd", Instant::now()).unwrap();
        let (taken, took) = waiter.join().unwrap();
        assert_eq!(taken, Ok(Some(b"abcd".to_vec())));
        assert!(took < FIVE_S, "the put must wake the waiter, not leave it to its deadline");
        assert_eq!(stage.wait_stats().unwrap().0, 0, "the waiter deregisters after its hit");
        assert_eq!(stage.status(), Ok((0, 0)));
    }

    // New-rule guard (MF1): a waiter takes only its own (id, offset).
    #[test]
    fn a_waiter_ignores_puts_of_another_offset_or_id() {
        let stage = Arc::new(Stage::new());
        let waiter = spawn_waiter(&stage, ID, 0, 10_000);
        wait_for_waiters(&stage, 1);
        put_ok(&stage, ID, 4, b"efgh", Instant::now()).unwrap();
        put_ok(&stage, "fedcba9876543210", 0, b"zz", Instant::now()).unwrap();
        // Long enough for a waiter that wrongly took one of the bodies to have woken and done so.
        std::thread::sleep(Duration::from_millis(50));
        assert_eq!(stage.wait_stats().unwrap().0, 1, "the waiter is still waiting after both puts");
        assert_eq!(stage.status(), Ok((2, 6)), "both bodies remain staged");
        stage.clear();
        let (taken, _) = waiter.join().unwrap();
        assert_eq!(taken, Ok(None));
    }

    // New-rule guard: with no put the wait ends at its deadline and is counted.
    #[test]
    fn a_wait_with_no_put_misses_at_its_deadline() {
        let stage = Arc::new(Stage::new());
        let waiter = spawn_waiter(&stage, ID, 0, 300);
        let (taken, took) = waiter.join().unwrap();
        assert_eq!(taken, Ok(None));
        assert!(took >= Duration::from_millis(300), "no earlier than the deadline, took {:?}", took);
        assert!(took < FIVE_S, "ended at its own deadline, not at the 10 s cap, took {:?}", took);
        assert_eq!(stage.wait_stats(), Ok((0, 1, 1)));
    }

    // New-rule guard (MF4, MF18): clear and drop_id cancel the waits of their ids at once.
    #[test]
    fn clear_and_drop_id_cancel_matching_waiters() {
        let stage = Arc::new(Stage::new());
        let first = spawn_waiter(&stage, ID, 0, 10_000);
        let second = spawn_waiter(&stage, ID, 4, 10_000);
        wait_for_waiters(&stage, 2);
        stage.clear();
        for waiter in [first, second] {
            let (taken, took) = waiter.join().unwrap();
            assert_eq!(taken, Ok(None));
            assert!(took < FIVE_S);
        }
        assert_eq!(stage.wait_stats().unwrap().0, 0);

        let waiter = spawn_waiter(&stage, ID, 0, 10_000);
        wait_for_waiters(&stage, 1);
        stage.drop_id(ID);
        let (taken, took) = waiter.join().unwrap();
        assert_eq!(taken, Ok(None));
        assert!(took < FIVE_S);
        assert_eq!(stage.wait_stats().unwrap().0, 0);
    }

    // New-rule guard: dropping another id leaves the waiter, which a later put still serves.
    #[test]
    fn drop_id_of_another_id_leaves_the_waiter_registered() {
        let stage = Arc::new(Stage::new());
        let waiter = spawn_waiter(&stage, ID, 0, 10_000);
        wait_for_waiters(&stage, 1);
        stage.drop_id("fedcba9876543210");
        std::thread::sleep(Duration::from_millis(50));
        assert_eq!(stage.wait_stats().unwrap().0, 1);
        put_ok(&stage, ID, 0, b"abcd", Instant::now()).unwrap();
        assert_eq!(waiter.join().unwrap().0, Ok(Some(b"abcd".to_vec())));
    }

    // New-rule guard (MF5): at MAX_WAITERS waiters a further wait misses at once, a hit still takes.
    #[test]
    fn a_wait_beyond_the_waiter_cap_misses_at_once() {
        let stage = Arc::new(Stage::new());
        let waiters: Vec<_> = (0..MAX_WAITERS).map(|n| spawn_waiter(&stage, &id_n(n), 0, 10_000)).collect();
        wait_for_waiters(&stage, MAX_WAITERS);
        let started = Instant::now();
        assert_eq!(stage.take_wait(&id_n(99), 0, wait_deadline(Some(10_000), started)), Ok(None));
        assert!(started.elapsed() < FIVE_S, "the thirteenth wait misses without waiting");
        assert_eq!(stage.wait_stats().unwrap().0, MAX_WAITERS);
        put_ok(&stage, &id_n(0), 0, b"abcd", Instant::now()).unwrap();
        let mut waiters = waiters.into_iter();
        assert_eq!(waiters.next().unwrap().join().unwrap().0, Ok(Some(b"abcd".to_vec())));
        stage.clear();
        for waiter in waiters {
            assert_eq!(waiter.join().unwrap().0, Ok(None));
        }
    }

    // New-rule guard (MF19): a second waiter on a key in use misses at once, with one waiter registered,
    // so the cap check cannot be what refuses it.
    #[test]
    fn a_second_waiter_on_a_key_in_use_misses_at_once_and_leaves_the_first() {
        let stage = Arc::new(Stage::new());
        let first = spawn_waiter(&stage, ID, 0, 10_000);
        wait_for_waiters(&stage, 1);
        let started = Instant::now();
        assert_eq!(stage.take_wait(ID, 0, wait_deadline(Some(10_000), started)), Ok(None));
        assert!(started.elapsed() < FIVE_S);
        assert_eq!(stage.wait_stats().unwrap().0, 1, "the first waiter is still registered");
        put_ok(&stage, ID, 0, b"abcd", Instant::now()).unwrap();
        assert_eq!(first.join().unwrap().0, Ok(Some(b"abcd".to_vec())));
    }

    // New-rule + compatibility guard (MF3, I5): deadline arithmetic, and no deadline is `take`.
    #[test]
    fn wait_deadline_clamps_and_no_deadline_is_a_plain_take() {
        let now = Instant::now();
        assert_eq!(wait_deadline(None, now), None);
        assert_eq!(wait_deadline(Some(0), now), None);
        assert_eq!(wait_deadline(Some(60_000), now), Some(now + Duration::from_secs(10)));
        assert_eq!(wait_deadline(Some(5), now), Some(now + Duration::from_millis(5)));

        let stage = Stage::new();
        assert_eq!(stage.take_wait(ID, 0, None), Ok(None));
        put_ok(&stage, ID, 0, b"abcd", now).unwrap();
        assert_eq!(stage.take_wait(ID, 0, wait_deadline(Some(10_000), now)), Ok(Some(b"abcd".to_vec())));
        assert_eq!(stage.wait_stats(), Ok((0, 0, 0)), "a present body registers no waiter and counts no wait");
    }

    // New-rule guard: a poisoned stage refuses a wait at once.
    #[test]
    fn a_poisoned_stage_refuses_a_wait_at_once() {
        let stage = Arc::new(Stage::new());
        let poisoner = Arc::clone(&stage);
        assert!(std::thread::spawn(move || {
            let _held = poisoner.inner.lock().unwrap();
            panic!("poison the stage lock");
        })
        .join()
        .is_err());
        let started = Instant::now();
        assert_eq!(stage.take_wait(ID, 0, wait_deadline(Some(10_000), started)), Err(Poisoned));
        assert!(started.elapsed() < FIVE_S);
        assert_eq!(take_checked_wait(&stage, ID, 0, 4, wait_deadline(Some(10_000), started)), Err(FAULT_UNAVAILABLE.to_string()));
    }

    // New-rule guard: a commit with a deadline writes a body that arrives later, byte-exact; a timeout
    // fails before the base lookup and any disk step.
    #[test]
    fn a_commit_with_a_deadline_writes_a_late_body_and_a_timeout_touches_no_disk() {
        let dir = scratch("commit-wait");
        let stage = Arc::new(Stage::new());
        let late = Arc::clone(&stage);
        let committer = {
            let dir = dir.clone();
            std::thread::spawn(move || {
                let looked_up = Cell::new(0);
                commit_staged_with(
                    &RealOps,
                    &late,
                    || {
                        looked_up.set(looked_up.get() + 1);
                        Ok(dir)
                    },
                    "blocks/x",
                    ID,
                    0,
                    4,
                    wait_deadline(Some(10_000), Instant::now()),
                    true,
                    true,
                    None,
                )
            })
        };
        wait_for_waiters(&stage, 1);
        put_ok(&stage, ID, 0, b"abcd", Instant::now()).unwrap();
        assert_eq!(committer.join().unwrap(), Ok(true));
        assert_eq!(fs::read(dir.join("blocks").join("x")).unwrap(), b"abcd");
        fs::remove_dir_all(&dir).unwrap();

        let dir = scratch("commit-wait-timeout");
        let ops = Faulty::new();
        let looked_up = Cell::new(0);
        let result = commit_staged_with(
            &ops,
            &stage,
            || {
                looked_up.set(looked_up.get() + 1);
                Ok(dir.clone())
            },
            "blocks/y",
            ID,
            0,
            4,
            wait_deadline(Some(200), Instant::now()),
            true,
            true,
            None,
        );
        assert_eq!(result, Err(FAULT_MISSING.to_string()));
        assert_eq!(looked_up.get(), 0);
        assert!(ops.steps.borrow().is_empty());
        assert!(names_in(&dir).is_empty());
        fs::remove_dir_all(&dir).unwrap();
    }

    // New-rule guard (MF12): a put never waits behind a waiter, and the waiter stays registered.
    #[test]
    fn a_put_of_another_key_returns_while_a_waiter_waits() {
        let stage = Arc::new(Stage::new());
        let waiter = spawn_waiter(&stage, ID, 0, 10_000);
        wait_for_waiters(&stage, 1);
        let started = Instant::now();
        put_ok(&stage, "fedcba9876543210", 0, b"zz", Instant::now()).unwrap();
        assert!(started.elapsed() < FIVE_S, "the lock is not held while a commit waits");
        assert_eq!(stage.wait_stats().unwrap().0, 1);
        stage.clear();
        assert_eq!(waiter.join().unwrap().0, Ok(None));
    }

    // New-rule guard: the page reads the wait cap from the JSON.
    #[test]
    fn the_contract_wait_cap_equals_the_rust_const() {
        assert_eq!(contract()["caps"]["maxWaitMs"].as_u64(), Some(MAX_WAIT.as_millis() as u64));
    }
}
