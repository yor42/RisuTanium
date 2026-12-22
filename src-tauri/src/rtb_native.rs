//! Native `.rtb` export job (#1985). One stateful job per export owns the output from open to finish: the page sends
//! every non-asset byte with `put`; Rust copies, frames and CRCs the assets, and, sealed, seals every byte.
//!
//! The slot lock guards state swaps only. A job call takes the job out of the slot (`Busy`), works with no lock held and
//! hands it back (`Idle`) or releases the slot (`Empty`). A stop (`abort`, `boot`) that finds the job busy sets the job's
//! own mark; the call that took the job reads that mark when it locks again, so a stop is never lost and never reaches a
//! later job. No helper thread exists. No lock is held across I/O, a provider call or the drop of a job, key or handle.
//!
//! The format is the page route's, byte for byte: ZIP64 records as `zip64Format.ts` builds them, and the sealed envelope
//! as `encryptingSink.ts` seals it (chunk nonce: 11-byte big-endian index, then 1 for the last chunk; empty AAD).
//!
//! Android opens a `content://` document (`rtb_native_open_uri`, `rtb_native_put_b64`); desktop opens the picked path
//! (`rtb_native_open_path`, `rtb_native_put_raw`). Both feed the same job.

use crate::asset_batch::{addressable_violation, guarded_asset_path};
use crate::native_export::{self, parse_token, random_token, token_text, ExportFs, OutFile, ASSET_PREFIX};
use crate::native_paths::path_text_refusal;
use crate::native_import::Kind;
use base64::{engine::general_purpose, Engine as _};
use ring::aead::{Aad, LessSafeKey, Nonce, UnboundKey, AES_256_GCM};
use serde::Deserialize;
use serde_json::{json, Value};
use std::io;
use std::mem::MaybeUninit;
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use zeroize::{Zeroize, Zeroizing};

// The in-place wipe of `SealKey` is complete only while ring's key type owns no heap. A ring whose key gains drop glue
// (or whose `needs_drop` answers true conservatively) fails to compile here instead of leaving key bytes behind.
const _: () = assert!(!core::mem::needs_drop::<LessSafeKey>());

/// The longest run of bytes one read or write call handles between two looks at the stop mark.
const SLICE_BYTES: usize = 1024 * 1024;
/// The largest `bufferLimit` a batch may name; a local-form asset is held whole up to this size.
const MAX_BUFFER_LIMIT: u64 = 16 * 1024 * 1024;
const MIN_CHUNK: u64 = 64;
const MAX_CHUNK: u64 = 16 * 1024 * 1024;
/// `V1_HEADER_LEN` of the sealed envelope (`format.ts`).
const SEALED_HEADER_LEN: usize = 168;
/// An entry name is 1 to 65,535 UTF-8 bytes (`zip64Format.ts`).
const MAX_NAME_BYTES: usize = 0xFFFF;
const SENTINEL_32: u64 = 0xFFFF_FFFF;

const SIG_LOCAL: u32 = 0x0403_4B50;
const SIG_DESCRIPTOR: u32 = 0x0807_4B50;
const FLAG_UTF8: u16 = 0x0800;
const FLAG_DESCRIPTOR: u16 = 0x0008;
const LOCAL_FIXED: usize = 30;

type Mark = Arc<AtomicBool>;
/// The note the Android reopen leaves when the output closes: `{reopenSize}` or `{reopen}`.
pub(crate) type ReopenCell = Mutex<Option<Value>>;

fn lock_cell<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

// ---------------------------------------------------------------------------
// The wipe probe (tests only)
// ---------------------------------------------------------------------------

/// Records, by job tag, what each wiping `Drop` saw in its own storage after the wipe, and when a test output closed.
#[cfg(test)]
pub(crate) mod wipe_probe {
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::sync::Mutex;

    #[derive(Clone, Debug)]
    pub(crate) struct Record {
        pub(crate) what: &'static str,
        pub(crate) zero: bool,
        pub(crate) seq: u64,
    }

    static SEQ: AtomicU64 = AtomicU64::new(0);
    static RECORDS: Mutex<Vec<(u64, Record)>> = Mutex::new(Vec::new());

    fn push(tag: u64, what: &'static str, zero: bool) {
        let seq = SEQ.fetch_add(1, Ordering::SeqCst);
        super::lock_cell(&RECORDS).push((tag, Record { what, zero, seq }));
    }

    pub(crate) fn record(tag: u64, what: &'static str, storage: &[u8]) {
        push(tag, what, storage.iter().all(|byte| *byte == 0));
    }

    pub(crate) fn out_close(tag: u64) {
        push(tag, "out-close", true);
    }

    pub(crate) fn records(tag: u64) -> Vec<Record> {
        super::lock_cell(&RECORDS).iter().filter(|(t, _)| *t == tag).map(|(_, r)| r.clone()).collect()
    }

    pub(crate) fn seq_of(tag: u64, what: &str) -> Option<u64> {
        records(tag).iter().find(|r| r.what == what).map(|r| r.seq)
    }
}

// ---------------------------------------------------------------------------
// Key material
// ---------------------------------------------------------------------------

/// The 32 key bytes of a keyed job, zeroed when the job goes.
struct KeyBytes {
    bytes: Box<[u8; 32]>,
    #[cfg(test)]
    tag: u64,
}

impl KeyBytes {
    fn new(source: &[u8; 32]) -> KeyBytes {
        KeyBytes { bytes: Box::new(*source), #[cfg(test)] tag: 0 }
    }
}

impl Drop for KeyBytes {
    fn drop(&mut self) {
        self.bytes.as_mut().zeroize();
        #[cfg(test)]
        wipe_probe::record(self.tag, "key", &self.bytes[..]);
    }
}

/// The ring AES-256-GCM key in boxed storage, so it moves as a pointer and is wiped where it lives.
pub(crate) struct SealKey {
    slot: Box<MaybeUninit<LessSafeKey>>,
    #[cfg(test)]
    tag: u64,
}

impl SealKey {
    pub(crate) fn new(key: &[u8; 32]) -> Option<SealKey> {
        let unbound = UnboundKey::new(&AES_256_GCM, key).ok()?;
        let mut slot: Box<MaybeUninit<LessSafeKey>> = Box::new(MaybeUninit::uninit());
        slot.write(LessSafeKey::new(unbound));
        Some(SealKey { slot, #[cfg(test)] tag: 0 })
    }

    pub(crate) fn key(&self) -> &LessSafeKey {
        // SAFETY: `new` initialises the slot and nothing de-initialises it before `drop`.
        unsafe { self.slot.assume_init_ref() }
    }

    /// Names this key's wipe record, so a test finds it by tag.
    #[cfg(test)]
    pub(crate) fn set_tag(&mut self, tag: u64) {
        self.tag = tag;
    }
}

impl Drop for SealKey {
    fn drop(&mut self) {
        let size = std::mem::size_of::<LessSafeKey>();
        let ptr = self.slot.as_mut_ptr();
        // SAFETY: the slot holds an initialised key (see `key`); it is dropped once, here, and its `size` bytes are then
        // overwritten as `MaybeUninit<u8>` through zeroize's volatile writes before the box is freed.
        unsafe {
            std::ptr::drop_in_place(ptr);
            std::slice::from_raw_parts_mut(ptr.cast::<MaybeUninit<u8>>(), size).zeroize();
        }
        #[cfg(test)]
        {
            // SAFETY: every byte was just written by the wipe above.
            let seen = unsafe { std::slice::from_raw_parts(ptr.cast::<u8>(), size) };
            wipe_probe::record(self.tag, "seal-key", seen);
        }
    }
}

/// The seal stream's held plaintext, one chunk long and never grown; zeroed whole when it goes.
struct HeldBuf {
    data: Box<[u8]>,
    #[cfg(test)]
    tag: u64,
}

impl Drop for HeldBuf {
    fn drop(&mut self) {
        self.data.zeroize();
        #[cfg(test)]
        wipe_probe::record(self.tag, "held", &self.data);
    }
}

// ---------------------------------------------------------------------------
// The seal stream
// ---------------------------------------------------------------------------

pub(crate) fn chunk_nonce(index: u64, last: bool) -> [u8; 12] {
    let mut nonce = [0u8; 12];
    nonce[3..11].copy_from_slice(&index.to_be_bytes());
    nonce[11] = u8::from(last);
    nonce
}

/// `EncryptingSink`'s sealed stream: the header first, then chunks. A full buffer is sealed only when one more byte
/// arrives, so the last chunk is never empty unless the whole plaintext is.
struct SealStream {
    key: SealKey,
    buf: HeldBuf,
    held: usize,
    index: u64,
    header: Vec<u8>,
    header_sent: bool,
}

type Emit<'a> = &'a mut dyn FnMut(&[u8]) -> io::Result<()>;

impl SealStream {
    fn new(key: &[u8; 32], header: Vec<u8>, chunk: usize) -> Option<SealStream> {
        Some(SealStream {
            key: SealKey::new(key)?,
            buf: HeldBuf { data: vec![0u8; chunk].into_boxed_slice(), #[cfg(test)] tag: 0 },
            held: 0,
            index: 0,
            header,
            header_sent: false,
        })
    }

    #[cfg(test)]
    fn set_tag(&mut self, tag: u64) {
        self.key.set_tag(tag);
        self.buf.tag = tag;
    }

    fn send_header(&mut self, emit: Emit) -> io::Result<()> {
        if self.header_sent {
            return Ok(());
        }
        self.header_sent = true;
        emit(&self.header)
    }

    fn write(&mut self, data: &[u8], emit: Emit) -> io::Result<()> {
        if data.is_empty() {
            return Ok(());
        }
        self.send_header(emit)?;
        let mut at = 0;
        while at < data.len() {
            if self.held == self.buf.data.len() {
                self.seal_held(false, emit)?;
            }
            let take = (self.buf.data.len() - self.held).min(data.len() - at);
            self.buf.data[self.held..self.held + take].copy_from_slice(&data[at..at + take]);
            self.held += take;
            at += take;
        }
        Ok(())
    }

    /// Seals what is held (empty only if nothing was written) with the last flag and writes it.
    fn finish(&mut self, emit: Emit) -> io::Result<()> {
        self.send_header(emit)?;
        self.seal_held(true, emit)
    }

    fn seal_held(&mut self, last: bool, emit: Emit) -> io::Result<()> {
        let nonce = Nonce::assume_unique_for_key(chunk_nonce(self.index, last));
        let held = self.held;
        let tag = self
            .key
            .key()
            .seal_in_place_separate_tag(nonce, Aad::empty(), &mut self.buf.data[..held])
            .map_err(|_| io::Error::other("seal failed"))?;
        self.index += 1;
        self.held = 0;
        emit(&self.buf.data[..held])?;
        emit(tag.as_ref())
    }
}

// ---------------------------------------------------------------------------
// ZIP64 records
// ---------------------------------------------------------------------------

/// 45 when the entry carries a ZIP64 extra in either header, else 20. `offset` is the entry's own local-header offset.
fn version_needed(descriptor: bool, offset: u64) -> u16 {
    if descriptor || offset >= SENTINEL_32 {
        45
    } else {
        20
    }
}

#[derive(Clone, Copy, Debug, Deserialize)]
pub(crate) struct Dos {
    time: u16,
    date: u16,
}

impl Dos {
    #[cfg(test)]
    pub(crate) fn new(time: u16, date: u16) -> Dos {
        Dos { time, date }
    }
}

/// The local header of an entry whose CRC and size are known: stored, no extra.
pub(crate) fn local_form_header(name: &[u8], offset: u64, dos: Dos, crc: u32, size: u32) -> Vec<u8> {
    let mut out = Vec::with_capacity(LOCAL_FIXED + name.len());
    out.extend_from_slice(&SIG_LOCAL.to_le_bytes());
    out.extend_from_slice(&version_needed(false, offset).to_le_bytes());
    out.extend_from_slice(&FLAG_UTF8.to_le_bytes());
    out.extend_from_slice(&0u16.to_le_bytes());
    out.extend_from_slice(&dos.time.to_le_bytes());
    out.extend_from_slice(&dos.date.to_le_bytes());
    out.extend_from_slice(&crc.to_le_bytes());
    out.extend_from_slice(&size.to_le_bytes());
    out.extend_from_slice(&size.to_le_bytes());
    out.extend_from_slice(&(name.len() as u16).to_le_bytes());
    out.extend_from_slice(&0u16.to_le_bytes());
    out.extend_from_slice(name);
    out
}

/// The local header of an entry whose CRC and size follow the body: flag bit 3, sentinels, a 16-byte ZIP64 extra.
pub(crate) fn descriptor_form_header(name: &[u8], offset: u64, dos: Dos) -> Vec<u8> {
    let mut out = Vec::with_capacity(LOCAL_FIXED + name.len() + 20);
    out.extend_from_slice(&SIG_LOCAL.to_le_bytes());
    out.extend_from_slice(&version_needed(true, offset).to_le_bytes());
    out.extend_from_slice(&(FLAG_UTF8 | FLAG_DESCRIPTOR).to_le_bytes());
    out.extend_from_slice(&0u16.to_le_bytes());
    out.extend_from_slice(&dos.time.to_le_bytes());
    out.extend_from_slice(&dos.date.to_le_bytes());
    out.extend_from_slice(&0u32.to_le_bytes());
    out.extend_from_slice(&(SENTINEL_32 as u32).to_le_bytes());
    out.extend_from_slice(&(SENTINEL_32 as u32).to_le_bytes());
    out.extend_from_slice(&(name.len() as u16).to_le_bytes());
    out.extend_from_slice(&20u16.to_le_bytes());
    out.extend_from_slice(name);
    out.extend_from_slice(&1u16.to_le_bytes());
    out.extend_from_slice(&16u16.to_le_bytes());
    out.extend_from_slice(&[0u8; 16]);
    out
}

pub(crate) fn descriptor_record(crc: u32, size: u64) -> Vec<u8> {
    let mut out = Vec::with_capacity(24);
    out.extend_from_slice(&SIG_DESCRIPTOR.to_le_bytes());
    out.extend_from_slice(&crc.to_le_bytes());
    out.extend_from_slice(&size.to_le_bytes());
    out.extend_from_slice(&size.to_le_bytes());
    out
}

// ---------------------------------------------------------------------------
// The job
// ---------------------------------------------------------------------------

/// The opened output with what the asset reads need.
struct Output {
    out: Box<dyn OutFile>,
    fs: Arc<dyn ExportFs>,
    base: PathBuf,
}

enum Stop {
    /// The stop mark was seen; the hand-back path disposes the job.
    Cancelled,
    /// A refusal or failure: the job is released.
    Failed(&'static str),
    /// A descriptor-form asset moved under its read.
    Changed(String),
}

#[derive(Deserialize)]
pub(crate) struct EntryArg {
    key: String,
    name: String,
}

pub(crate) struct Job {
    // The key and the seal state are declared, and dropped by `Drop`, before the output, so no key outlives the close.
    seal: Option<SealStream>,
    key: Option<KeyBytes>,
    token: u64,
    mark: Mark,
    output: Option<Output>,
    /// Plaintext bytes accepted so far (the zip stream position).
    plain: u64,
    /// Bytes written to the output (the sealed size when sealed).
    written: u64,
    reopen: Arc<ReopenCell>,
}

impl Job {
    fn jobless(token: u64, mark: Mark, output: Output, reopen: Arc<ReopenCell>) -> Job {
        Job { seal: None, key: None, token, mark, output: Some(output), plain: 0, written: 0, reopen }
    }

    fn with_key(token: u64, key: KeyBytes, seal: SealStream) -> Job {
        #[allow(unused_mut)]
        let mut job = Job {
            seal: Some(seal),
            key: Some(key),
            token,
            mark: Arc::new(AtomicBool::new(false)),
            output: None,
            plain: 0,
            written: 0,
            reopen: Arc::new(Mutex::new(None)),
        };
        #[cfg(test)]
        {
            job.tag_wipers();
        }
        job
    }

    #[cfg(test)]
    fn tag_wipers(&mut self) {
        let tag = self.token;
        if let Some(key) = self.key.as_mut() {
            key.tag = tag;
        }
        if let Some(seal) = self.seal.as_mut() {
            seal.set_tag(tag);
        }
    }

    fn cancelled(&self) -> bool {
        self.mark.load(Ordering::Relaxed)
    }

    /// Writes `data` through the seal stream (or as is), counting what reaches the output.
    fn emit(&mut self, data: &[u8]) -> Result<(), Stop> {
        let Some(output) = self.output.as_mut() else {
            return Err(Stop::Failed("state"));
        };
        let written = &mut self.written;
        let mut sink = |bytes: &[u8]| -> io::Result<()> {
            write_all(&mut *output.out, bytes)?;
            *written += bytes.len() as u64;
            Ok(())
        };
        let result = match self.seal.as_mut() {
            Some(seal) => seal.write(data, &mut sink),
            None => sink(data),
        };
        result.map_err(|_| Stop::Failed("io"))?;
        self.plain += data.len() as u64;
        Ok(())
    }

    /// `emit` in slices of at most `SLICE_BYTES`, looking at the stop mark before each.
    fn emit_polled(&mut self, data: &[u8]) -> Result<(), Stop> {
        for slice in data.chunks(SLICE_BYTES) {
            if self.cancelled() {
                return Err(Stop::Cancelled);
            }
            self.emit(slice)?;
        }
        Ok(())
    }

    fn put(&mut self, data: &[u8]) -> Result<(), Stop> {
        if self.output.is_none() {
            return Err(Stop::Failed("state"));
        }
        self.emit_polled(data)
    }

    fn assets(&mut self, plain_start: u64, buffer_limit: u64, dos: Dos, entries: &[EntryArg]) -> Result<Vec<Value>, Stop> {
        let (fs, base) = match self.output.as_ref() {
            Some(output) => (Arc::clone(&output.fs), output.base.clone()),
            None => return Err(Stop::Failed("state")),
        };
        if plain_start != self.plain {
            return Err(Stop::Failed("offset"));
        }
        if buffer_limit > MAX_BUFFER_LIMIT || entries.iter().any(|e| e.name.is_empty() || e.name.len() > MAX_NAME_BYTES) {
            return Err(Stop::Failed("bad"));
        }
        let mut buf: Vec<u8> = Vec::new();
        let mut replies = Vec::with_capacity(entries.len());
        for entry in entries {
            replies.push(self.copy_entry(&*fs, &base, entry, buffer_limit, dos, &mut buf)?);
        }
        Ok(replies)
    }

    /// One asset: `{form, crc, size}` or `{missing: true}`. The guard runs in `copy_one`'s order.
    fn copy_entry(
        &mut self,
        fs: &dyn ExportFs,
        base: &Path,
        entry: &EntryArg,
        buffer_limit: u64,
        dos: Dos,
        buf: &mut Vec<u8>,
    ) -> Result<Value, Stop> {
        let missing = || Ok(json!({ "missing": true }));
        let key = entry.key.as_str();
        if !key.starts_with(ASSET_PREFIX) || addressable_violation(key, cfg!(windows)).is_some() {
            return missing();
        }
        let Ok(path) = guarded_asset_path(base, key, cfg!(windows)) else {
            return missing();
        };
        let Ok(mut file) = fs.open_asset(&path) else {
            return missing();
        };
        let Ok(opened) = file.stat() else {
            return missing();
        };
        if opened.meta.kind != Kind::File {
            return missing();
        }
        let size = opened.len;
        let offset = self.plain;
        let name = entry.name.as_bytes();
        let local = size <= buffer_limit;
        let want = if local { size as usize } else { size.min(SLICE_BYTES as u64) as usize };
        if buf.len() < want {
            buf.resize(want, 0);
        }

        if local {
            let size = size as usize;
            let mut at = 0;
            while at < size {
                if self.cancelled() {
                    return Err(Stop::Cancelled);
                }
                let end = (at + SLICE_BYTES).min(size);
                match file.read(&mut buf[at..end]) {
                    Ok(0) => return missing(),
                    Ok(read) => at += read,
                    Err(error) if error.kind() == io::ErrorKind::Interrupted => continue,
                    Err(_) => return Err(Stop::Failed("io")),
                }
            }
            if !closes_at(&mut *file, opened.len)? {
                return missing();
            }
            let crc = crc32fast::hash(&buf[..size]);
            self.emit(&local_form_header(name, offset, dos, crc, size as u32))?;
            self.emit_polled(&buf[..size])?;
            return Ok(json!({ "form": "local", "crc": crc, "size": size }));
        }

        self.emit(&descriptor_form_header(name, offset, dos))?;
        let mut hasher = crc32fast::Hasher::new();
        let mut remaining = size;
        while remaining > 0 {
            if self.cancelled() {
                return Err(Stop::Cancelled);
            }
            let end = (remaining.min(SLICE_BYTES as u64)) as usize;
            let read = match file.read(&mut buf[..end]) {
                Ok(0) => return Err(Stop::Changed(key.to_string())),
                Ok(read) => read,
                Err(error) if error.kind() == io::ErrorKind::Interrupted => continue,
                Err(_) => return Err(Stop::Failed("io")),
            };
            hasher.update(&buf[..read]);
            self.emit(&buf[..read])?;
            remaining -= read as u64;
        }
        if !closes_at(&mut *file, opened.len)? {
            return Err(Stop::Changed(key.to_string()));
        }
        let crc = hasher.finalize();
        self.emit(&descriptor_record(crc, size))?;
        Ok(json!({ "form": "descriptor", "crc": crc, "size": size }))
    }

    /// Seals the last chunk, syncs and compares the output's length with the bytes written.
    fn finish(&mut self) -> Result<(u64, bool), &'static str> {
        let Some(output) = self.output.as_mut() else {
            return Err("state");
        };
        let written = &mut self.written;
        if let Some(seal) = self.seal.as_mut() {
            let mut sink = |bytes: &[u8]| -> io::Result<()> {
                write_all(&mut *output.out, bytes)?;
                *written += bytes.len() as u64;
                Ok(())
            };
            seal.finish(&mut sink).map_err(|_| "io")?;
        }
        let synced = output.out.sync_all().is_ok();
        // A regular file of another size than was written is a failed export.
        if let Ok(stat) = output.out.stat() {
            if stat.meta.kind == Kind::File && stat.len != *written {
                return Err("size");
            }
        }
        Ok((*written, synced))
    }
}

impl Drop for Job {
    fn drop(&mut self) {
        // Seal state and key first; the output (and its Android reopen) closes afterwards, as a field.
        drop(self.seal.take());
        drop(self.key.take());
    }
}

/// Whether the file ends where it began: no byte past `size` and the closing `fstat` length unchanged.
fn closes_at(file: &mut dyn native_export::AssetFile, size: u64) -> Result<bool, Stop> {
    let mut probe = [0u8; 1];
    loop {
        match file.read(&mut probe) {
            Ok(0) => break,
            Ok(_) => return Ok(false),
            Err(error) if error.kind() == io::ErrorKind::Interrupted => continue,
            Err(_) => return Err(Stop::Failed("io")),
        }
    }
    match file.stat() {
        Ok(closing) => Ok(closing.len == size),
        Err(_) => Err(Stop::Failed("io")),
    }
}

fn write_all(out: &mut dyn OutFile, mut data: &[u8]) -> io::Result<()> {
    while !data.is_empty() {
        match out.write(data) {
            Ok(0) => return Err(io::Error::new(io::ErrorKind::WriteZero, "the output accepted no bytes")),
            Ok(n) => data = &data[n..],
            Err(error) if error.kind() == io::ErrorKind::Interrupted => continue,
            Err(error) => return Err(error),
        }
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// The slot
// ---------------------------------------------------------------------------

enum SlotState {
    Empty,
    Idle(Box<Job>),
    /// A call owns the job. The mark is the job's own; only the taker leaves this state.
    Busy { token: u64, mark: Mark },
}

pub(crate) struct RtbSlot {
    state: Mutex<SlotState>,
}

static SLOT: RtbSlot = RtbSlot::new();

pub(crate) fn slot() -> &'static RtbSlot {
    &SLOT
}

/// What a job call is handed back as.
enum Handed {
    Idle,
    Cancelled,
    /// The slot no longer held this call's `Busy` state (cannot happen while only the taker leaves it).
    Lost,
}

/// A call's ownership of the slot's `Busy` state. Dropping it without a hand-back releases the slot to `Empty` first and
/// only then drops the job, so every exit, a panic included, leaves the slot usable and disposes the key.
struct Taken<'a> {
    slot: &'a RtbSlot,
    token: u64,
    mark: Mark,
    job: Option<Box<Job>>,
    done: bool,
}

impl Drop for Taken<'_> {
    fn drop(&mut self) {
        if !self.done {
            self.slot.release(self.token);
        }
        // `job` drops after this body, after the unlock.
    }
}

impl Taken<'_> {
    /// Puts the job back (`Idle`) unless the mark Busy holds is set, in which case the slot empties and the job is
    /// disposed after the unlock. Reads the mark stored in `Busy`, the one a stopper sets.
    fn hand_back(mut self) -> Handed {
        let Some(job) = self.job.take() else {
            return Handed::Lost;
        };
        self.done = true;
        let leftover;
        let handed;
        {
            let mut state = self.slot.guard();
            let marked = match &*state {
                SlotState::Busy { token, mark } if *token == self.token => Some(mark.load(Ordering::Relaxed)),
                _ => None,
            };
            match marked {
                Some(false) => {
                    *state = SlotState::Idle(job);
                    leftover = None;
                    handed = Handed::Idle;
                }
                Some(true) => {
                    *state = SlotState::Empty;
                    leftover = Some(job);
                    handed = Handed::Cancelled;
                }
                None => {
                    leftover = Some(job);
                    handed = Handed::Lost;
                }
            }
        }
        drop(leftover);
        handed
    }
}

/// How an opener found the slot.
enum Opening<'a> {
    /// Refused `pending`; the stale job, if one was taken out, drops after the unlock.
    Pending(Option<Box<Job>>),
    Open(Taken<'a>, Option<Box<Job>>),
}

/// The job argument of an opener.
#[derive(Clone, Copy)]
enum JobArg {
    None,
    Token(u64),
    /// A token that parses to no job.
    Invalid,
}

impl RtbSlot {
    pub(crate) const fn new() -> RtbSlot {
        RtbSlot { state: Mutex::new(SlotState::Empty) }
    }

    fn guard(&self) -> MutexGuard<'_, SlotState> {
        lock_cell(&self.state)
    }

    /// Installs a freshly built job. `Busy` refuses (the job comes back to be dropped after the unlock); an idle old job
    /// is taken out as stale.
    fn install(&self, job: Box<Job>) -> Result<Option<Box<Job>>, Box<Job>> {
        let mut state = self.guard();
        if matches!(&*state, SlotState::Busy { .. }) {
            return Err(job);
        }
        match std::mem::replace(&mut *state, SlotState::Idle(job)) {
            SlotState::Idle(old) => Ok(Some(old)),
            _ => Ok(None),
        }
    }

    fn take(&self, token: u64) -> Result<Taken<'_>, Value> {
        let mut state = self.guard();
        match std::mem::replace(&mut *state, SlotState::Empty) {
            SlotState::Idle(job) if job.token == token => {
                let mark = Arc::clone(&job.mark);
                *state = SlotState::Busy { token, mark: Arc::clone(&mark) };
                Ok(Taken { slot: self, token, mark, job: Some(job), done: false })
            }
            other => {
                let reply = match &other {
                    SlotState::Busy { token: busy, .. } if *busy == token => json!({ "error": "busy" }),
                    _ => json!({ "error": "noJob" }),
                };
                *state = other;
                Err(reply)
            }
        }
    }

    /// The swap of an opener: `Busy` refuses; with a job argument the matching idle job is taken and any other idle job
    /// is stale; without one an idle job is stale and the slot is `Busy` with `token` and `mark` and no job yet.
    fn open_swap(&self, arg: JobArg, token: u64, mark: Mark) -> Opening<'_> {
        let mut state = self.guard();
        if matches!(&*state, SlotState::Busy { .. }) {
            return Opening::Pending(None);
        }
        match arg {
            JobArg::None => {
                let stale = match std::mem::replace(&mut *state, SlotState::Busy { token, mark: Arc::clone(&mark) }) {
                    SlotState::Idle(old) => Some(old),
                    _ => None,
                };
                Opening::Open(Taken { slot: self, token, mark, job: None, done: false }, stale)
            }
            JobArg::Token(wanted) => match std::mem::replace(&mut *state, SlotState::Empty) {
                SlotState::Idle(job) if job.token == wanted => {
                    let own_mark = Arc::clone(&job.mark);
                    *state = SlotState::Busy { token: wanted, mark: Arc::clone(&own_mark) };
                    Opening::Open(Taken { slot: self, token: wanted, mark: own_mark, job: Some(job), done: false }, None)
                }
                SlotState::Idle(stale) => Opening::Pending(Some(stale)),
                _ => Opening::Pending(None),
            },
            JobArg::Invalid => match std::mem::replace(&mut *state, SlotState::Empty) {
                SlotState::Idle(stale) => Opening::Pending(Some(stale)),
                _ => Opening::Pending(None),
            },
        }
    }

    /// `Busy` of `token` to `Empty`. Anything else is left alone.
    fn release(&self, token: u64) {
        let mut state = self.guard();
        if matches!(&*state, SlotState::Busy { token: busy, .. } if *busy == token) {
            *state = SlotState::Empty;
        }
    }

    #[cfg(test)]
    pub(crate) fn state_name(&self) -> &'static str {
        match &*self.guard() {
            SlotState::Empty => "empty",
            SlotState::Idle(_) => "idle",
            SlotState::Busy { .. } => "busy",
        }
    }

    #[cfg(test)]
    fn poke(&self, token: u64, change: impl FnOnce(&mut Job)) {
        if let SlotState::Idle(job) = &mut *self.guard() {
            if job.token == token {
                change(job);
            }
        }
    }
}

// ---------------------------------------------------------------------------
// Replies and cores
// ---------------------------------------------------------------------------

fn refused(reason: &str, touched: &str) -> Value {
    json!({ "refused": reason, "touched": touched })
}

fn error_reply(reason: &str) -> Value {
    json!({ "error": reason })
}

/// What a core needs besides the slot: the platform answer and the other slots' states, injected so every refusal runs
/// on the host.
pub(crate) struct Ctx {
    pub(crate) platform_ok: bool,
    /// A `.bin` export job is copying.
    pub(crate) export_busy: bool,
    /// An import job is held.
    pub(crate) import_held: bool,
}

impl Ctx {
    fn live() -> Ctx {
        Ctx {
            // Android opens a `content://` document, desktop a picked path; every Tauri build is one of the two.
            platform_ok: true,
            export_busy: native_export::active_bytes() >= 0,
            import_held: crate::native_rtb_restore::asset_jobs_held(),
        }
    }

    fn busy_refusal(&self) -> Option<Value> {
        if self.export_busy {
            return Some(refused("exportBusy", "none"));
        }
        if self.import_held {
            return Some(refused("busy", "none"));
        }
        None
    }
}

/// A core's body under `catch_unwind`: a panic anywhere answers an error. Every `Taken` inside the body drops during the
/// unwind, so the slot is released and the job disposed first.
fn guarded(work: impl FnOnce() -> Value) -> Value {
    catch_unwind(AssertUnwindSafe(work)).unwrap_or_else(|_| error_reply("internal"))
}

pub(crate) fn decode_exact<const N: usize>(text: &str) -> Option<Zeroizing<Vec<u8>>> {
    let bytes = Zeroizing::new(general_purpose::STANDARD.decode(text.as_bytes()).ok()?);
    (bytes.len() == N).then_some(bytes)
}

pub(crate) fn begin_core(slot: &RtbSlot, ctx: &Ctx, key_b64: &str, header_b64: &str, chunk: u64) -> Value {
    guarded(|| {
        let key = decode_exact::<32>(key_b64);
        let header = decode_exact::<SEALED_HEADER_LEN>(header_b64);
        let (Some(key), Some(header)) = (key, header) else {
            return refused("bad", "none");
        };
        if !(MIN_CHUNK..=MAX_CHUNK).contains(&chunk) {
            return refused("bad", "none");
        }
        if !ctx.platform_ok {
            return refused("platform", "none");
        }
        if let Some(reply) = ctx.busy_refusal() {
            return reply;
        }
        let mut raw = Zeroizing::new([0u8; 32]);
        raw.copy_from_slice(&key);
        let token = random_token();
        let Some(seal) = SealStream::new(&raw, header.to_vec(), chunk as usize) else {
            return refused("bad", "none");
        };
        let job = Box::new(Job::with_key(token, KeyBytes::new(&raw), seal));
        drop(raw);
        // A refused or stale job drops here, after `install` released the lock.
        match slot.install(job) {
            Ok(stale) => {
                drop(stale);
                json!({ "ok": true, "job": token_text(token) })
            }
            Err(refused_job) => {
                drop(refused_job);
                refused("pending", "none")
            }
        }
    })
}

fn job_arg(job: Option<&str>) -> JobArg {
    match job {
        None => JobArg::None,
        Some(text) => parse_token(text).map_or(JobArg::Invalid, JobArg::Token),
    }
}

/// Opens the document `uri` through `opener` (truncating) and hands the job back. Every refusal before the opener runs
/// answers `touched: none`; from the opener on the document exists and may be emptied, so a refusal answers `kept`. The
/// order: `check_target`; `exportBusy`, then `busy`; the swap (`pending` while a call has a job, or when the named job
/// is gone); the opener; the handle must be a regular file.
pub(crate) fn open_uri_with(
    slot: &RtbSlot,
    uri: &str,
    own: &str,
    ctx: &Ctx,
    job: Option<&str>,
    app_data: &Path,
    fs: Arc<dyn ExportFs>,
    opener: impl FnOnce(url::Url, Arc<ReopenCell>) -> io::Result<Box<dyn OutFile>>,
) -> Value {
    guarded(|| {
        let Ok(target) = crate::export_append::check_target(uri, own) else {
            return refused("target", "none");
        };
        if let Some(reply) = ctx.busy_refusal() {
            return reply;
        }
        open_job(slot, job, app_data, fs, |cell| {
            let out = match opener(target, cell) {
                Ok(out) => out,
                Err(_) => return Err(refused("open-failed", "kept")),
            };
            if !out.stat().map(|stat| stat.meta.kind == Kind::File).unwrap_or(false) {
                drop(out);
                return Err(refused("notFile", "kept"));
            }
            Ok(out)
        })
    })
}

/// Opens the output at the path the desktop save dialog picked (create, truncate, write) for the job named by `job`, or for
/// a new plain job when none is named. Every refusal before the create or truncate answers `touched: none`. The order:
/// the path text rules; `exportBusy`, then `busy`; the swap (as `open_uri_with`); then, with no lock held,
/// `checked_output_path` (scope, link and non-file, app roots, scope again) and the truncating open. A handle that is not a
/// regular file is removed under the fence (`removed` or `kept`). No staging directory is made.
pub(crate) fn open_path_with(
    slot: &RtbSlot,
    path: &str,
    ctx: &Ctx,
    job: Option<&str>,
    app_data: &Path,
    app_roots: &[PathBuf],
    in_scope: impl Fn(&Path) -> bool,
    fs: Arc<dyn ExportFs>,
) -> Value {
    guarded(|| {
        if let Some(reason) = path_text_refusal(path) {
            return refused(reason, "none");
        }
        if let Some(reply) = ctx.busy_refusal() {
            return reply;
        }
        let opening_fs = Arc::clone(&fs);
        open_job(slot, job, app_data, fs, |_cell| {
            let (out_path, existed) = match native_export::checked_output_path(&*opening_fs, path, app_roots, in_scope) {
                Ok(checked) => checked,
                Err(reason) => return Err(refused(reason, "none")),
            };
            let out = match opening_fs.open_out(&out_path) {
                Ok(out) => out,
                Err(_) => return Err(refused("open-failed", if existed { "kept" } else { "none" })),
            };
            if !out.stat().map(|stat| stat.meta.kind == Kind::File).unwrap_or(false) {
                let outcome = match native_export::remove_under_fence(&*opening_fs, &out_path, &*out, 0) {
                    native_export::FileOutcome::Removed => "removed",
                    _ => "kept",
                };
                return Err(refused("notFile", outcome));
            }
            Ok(out)
        })
    })
}

/// The swap and the hand-back every opener shares. `open` runs with no lock held and answers the regular output handle or
/// the refusal reply; a refusal releases the slot (a keyed job drops after the unlock).
fn open_job(
    slot: &RtbSlot,
    job: Option<&str>,
    app_data: &Path,
    fs: Arc<dyn ExportFs>,
    open: impl FnOnce(Arc<ReopenCell>) -> Result<Box<dyn OutFile>, Value>,
) -> Value {
    // The jobless opener's job shares the mark Busy holds: both come from this one allocation.
    let mark: Mark = Arc::new(AtomicBool::new(false));
    let token = random_token();
    let (mut taken, stale) = match slot.open_swap(job_arg(job), token, mark) {
        Opening::Pending(stale) => {
            drop(stale);
            return refused("pending", "none");
        }
        Opening::Open(taken, stale) => (taken, stale),
    };
    drop(stale);
    if taken.job.as_ref().is_some_and(|held| held.output.is_some()) {
        return refused("state", "none");
    }
    let cell = taken.job.as_ref().map_or_else(|| Arc::new(Mutex::new(None)), |held| Arc::clone(&held.reopen));
    let out = match open(Arc::clone(&cell)) {
        Ok(out) => out,
        Err(reply) => return reply,
    };
    let output = Output { out, fs, base: app_data.to_path_buf() };
    let reply_token = match taken.job.as_mut() {
        Some(held) => {
            held.output = Some(output);
            held.token
        }
        None => {
            taken.job = Some(Box::new(Job::jobless(taken.token, Arc::clone(&taken.mark), output, cell)));
            taken.token
        }
    };
    match taken.hand_back() {
        Handed::Idle => json!({ "ok": true, "job": token_text(reply_token) }),
        Handed::Cancelled => json!({ "cancelled": true }),
        Handed::Lost => error_reply("internal"),
    }
}

/// Takes the job for `token`, runs `work` on it with no lock held, and answers from its result: a hand-back for `Ok`
/// and `Cancelled`, a release for everything else.
fn with_job(slot: &RtbSlot, token: &str, work: impl FnOnce(&mut Job) -> Result<Value, Stop>) -> Value {
    guarded(|| {
        let Some(token) = parse_token(token) else {
            return error_reply("noJob");
        };
        let mut taken = match slot.take(token) {
            Ok(taken) => taken,
            Err(reply) => return reply,
        };
        let Some(job) = taken.job.as_mut() else {
            return error_reply("internal");
        };
        match work(job) {
            Ok(reply) => match taken.hand_back() {
                Handed::Idle => reply,
                Handed::Cancelled => json!({ "cancelled": true }),
                Handed::Lost => error_reply("internal"),
            },
            Err(Stop::Cancelled) => match taken.hand_back() {
                Handed::Cancelled => json!({ "cancelled": true }),
                Handed::Idle | Handed::Lost => error_reply("internal"),
            },
            Err(Stop::Failed(reason)) => {
                drop(taken);
                error_reply(reason)
            }
            Err(Stop::Changed(key)) => {
                drop(taken);
                json!({ "changed": key })
            }
        }
    })
}

pub(crate) fn put_core(slot: &RtbSlot, token: &str, data: &[u8]) -> Value {
    with_job(slot, token, |job| {
        job.put(data)?;
        Ok(json!({ "ok": true, "plain": job.plain }))
    })
}

pub(crate) fn assets_core(
    slot: &RtbSlot,
    token: &str,
    plain_start: u64,
    buffer_limit: u64,
    dos: Dos,
    entries: &[EntryArg],
) -> Value {
    with_job(slot, token, |job| {
        let replies = job.assets(plain_start, buffer_limit, dos, entries)?;
        Ok(json!({ "ok": true, "plainEnd": job.plain, "entries": replies }))
    })
}

/// Finishes the job: the last chunk, the sync, the length check, then the release and the disposal, and only then the
/// reply, so the Android reopen note the output's close leaves is in it. `finish` never hands back.
pub(crate) fn finish_core(slot: &RtbSlot, token: &str) -> Value {
    guarded(|| {
        let Some(token) = parse_token(token) else {
            return error_reply("noJob");
        };
        let mut taken = match slot.take(token) {
            Ok(taken) => taken,
            Err(reply) => return reply,
        };
        let Some(job) = taken.job.as_mut() else {
            return error_reply("internal");
        };
        let result = job.finish();
        let cell = Arc::clone(&job.reopen);
        // Release, then the key and seal state, then the output and its reopen.
        drop(taken);
        match result {
            Err(reason) => error_reply(reason),
            Ok((length, synced)) => {
                let mut reply = json!({ "ok": true, "length": length, "synced": synced });
                if let (Some(Value::Object(note)), Some(fields)) = (lock_cell(&cell).take(), reply.as_object_mut()) {
                    for (name, value) in note {
                        fields.entry(name).or_insert(value);
                    }
                }
                reply
            }
        }
    })
}

/// Disposes an idle matching job, marks a busy matching one, and otherwise changes nothing.
pub(crate) fn abort_core(slot: &RtbSlot, token: &str) -> Value {
    guarded(|| {
        let Some(token) = parse_token(token) else {
            return json!({ "ok": true, "file": "untouched" });
        };
        let disposed;
        {
            let mut state = slot.guard();
            match &*state {
                SlotState::Busy { token: busy, mark } if *busy == token => {
                    mark.store(true, Ordering::Relaxed);
                    return json!({ "ok": true, "stopping": true });
                }
                SlotState::Idle(job) if job.token == token => {}
                _ => return json!({ "ok": true, "file": "untouched" }),
            }
            disposed = std::mem::replace(&mut *state, SlotState::Empty);
        }
        let kept = matches!(&disposed, SlotState::Idle(job) if job.output.is_some());
        drop(disposed);
        json!({ "ok": true, "file": if kept { "kept" } else { "untouched" } })
    })
}

/// A reload: disposes an idle job, marks a busy one, answers `disposed: true | false | 'pending'`.
pub(crate) fn boot_core(slot: &RtbSlot) -> Value {
    guarded(|| {
        let disposed;
        {
            let mut state = slot.guard();
            match &*state {
                SlotState::Busy { mark, .. } => {
                    mark.store(true, Ordering::Relaxed);
                    return json!({ "disposed": "pending" });
                }
                SlotState::Empty => return json!({ "disposed": false }),
                SlotState::Idle(_) => {}
            }
            disposed = std::mem::replace(&mut *state, SlotState::Empty);
        }
        drop(disposed);
        json!({ "disposed": true })
    })
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

fn task_failed(error: tauri::Error) -> String {
    format!("the export task failed: {}", error)
}

/// Starts a keyed job: the payload key crosses once, here. `key` and `header` are base64; `chunk_size` is the sealed
/// chunk size.
#[tauri::command]
pub async fn rtb_native_begin(key: String, header: String, chunk_size: u64) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let key = Zeroizing::new(key);
        begin_core(slot(), &Ctx::live(), &key, &header, chunk_size)
    })
    .await
    .map_err(task_failed)
}

/// Opens the document of the Android save dialog (`content://`) for the job named by `job`, or for a new plain job when
/// none is named. Mobile only: other builds refuse with `platform`.
#[tauri::command]
pub async fn rtb_native_open_uri<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    uri: String,
    job: Option<String>,
) -> Result<Value, String> {
    if !cfg!(mobile) {
        return Ok(refused("platform", "none"));
    }
    use tauri::Manager;
    let own = app.config().identifier.clone();
    let Ok(data) = app.path().app_data_dir() else {
        return Ok(refused("open-failed", "none"));
    };
    tauri::async_runtime::spawn_blocking(move || {
        open_uri_with(
            slot(),
            &uri,
            &own,
            &Ctx::live(),
            job.as_deref(),
            &data,
            Arc::new(native_export::RealFs),
            |target, cell| {
                use tauri_plugin_fs::FsExt;
                let mut options = tauri_plugin_fs::OpenOptions::new();
                options.read(false).write(true).truncate(true);
                let file = app.fs().open(tauri_plugin_fs::FilePath::Url(target.clone()), options)?;
                let reopen_app = app.clone();
                let after = move || {
                    // Append mode never truncates; a provider that records the size on open sees the finished document.
                    let mut options = tauri_plugin_fs::OpenOptions::new();
                    options.read(false).write(true).append(true);
                    let note = crate::export_append::reopen_note(
                        AssertUnwindSafe(|| reopen_app.fs().open(tauri_plugin_fs::FilePath::Url(target), options)),
                        |f| f.metadata().map(|m| m.len()),
                    );
                    *lock_cell(&cell) = Some(note);
                };
                Ok(Box::new(native_export::ReportSizeOnClose::new(
                    Box::new(native_export::RealOut(file)),
                    Box::new(after),
                )) as Box<dyn OutFile>)
            },
        )
    })
    .await
    .map_err(task_failed)
}

/// Opens the path the desktop save dialog picked for the job named by `job`, or for a new plain job when none is named.
/// Desktop only: a mobile build refuses with `platform`. The app's own data and local data directories are never an
/// output location.
#[tauri::command]
pub async fn rtb_native_open_path<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    path: String,
    job: Option<String>,
) -> Result<Value, String> {
    if cfg!(mobile) {
        return Ok(refused("platform", "none"));
    }
    let Ok((data, roots)) = native_export::app_open_roots(&app) else {
        return Ok(refused("open-failed", "none"));
    };
    tauri::async_runtime::spawn_blocking(move || {
        use tauri_plugin_fs::FsExt;
        let scope = app.fs_scope();
        open_path_with(
            slot(),
            &path,
            &Ctx::live(),
            job.as_deref(),
            &data,
            &roots,
            |candidate| scope.is_allowed(candidate),
            Arc::new(native_export::RealFs),
        )
    })
    .await
    .map_err(task_failed)
}

/// The request header that names the job of a raw `put`.
pub(crate) const JOB_HEADER: &str = "x-risu-job";

/// The job token (header) and the bytes (raw body) of a `put_raw` request. A body that is not raw is refused with
/// `not-raw:` and a missing or unreadable header with `malformed:`, both before the slot is touched.
pub(crate) fn raw_put_args<'a>(
    headers: &tauri::http::HeaderMap,
    body: &'a tauri::ipc::InvokeBody,
) -> Result<(String, &'a [u8]), String> {
    let bytes = crate::asset_batch::raw_body(body)?;
    let token = headers
        .get(JOB_HEADER)
        .and_then(|value| value.to_str().ok())
        .ok_or_else(|| format!("malformed: the {JOB_HEADER} header is missing"))?;
    Ok((token.to_string(), bytes))
}

/// `put` with the bytes as the raw request body and the job token in the `x-risu-job` header (desktop; no base64).
#[tauri::command]
pub async fn rtb_native_put_raw(request: tauri::ipc::Request<'_>) -> Result<Value, String> {
    let (job, bytes) = raw_put_args(request.headers(), request.body())?;
    let bytes = bytes.to_vec();
    tauri::async_runtime::spawn_blocking(move || put_core(slot(), &job, &bytes)).await.map_err(task_failed)
}

/// Appends page bytes (base64, at most `export_append::MAX_CHUNK_BYTES` decoded) to the job's output.
#[tauri::command]
pub async fn rtb_native_put_b64(job: String, data: String) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let Ok(bytes) = crate::export_append::decode_chunk(&data) else {
            return error_reply("bad");
        };
        drop(data);
        put_core(slot(), &job, &bytes)
    })
    .await
    .map_err(task_failed)
}

/// Copies one batch of assets into the job's output, framed and CRCed (and sealed, when the job is keyed).
#[tauri::command]
pub async fn rtb_native_assets(
    job: String,
    plain_start: u64,
    buffer_limit: u64,
    dos: Dos,
    entries: Vec<EntryArg>,
) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || assets_core(slot(), &job, plain_start, buffer_limit, dos, &entries))
        .await
        .map_err(task_failed)
}

/// The last chunk, the sync, the length check and the disposal of the job.
#[tauri::command]
pub async fn rtb_native_finish(job: String) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || finish_core(slot(), &job)).await.map_err(task_failed)
}

/// Disposes an idle job or stops a busy one.
#[tauri::command]
pub async fn rtb_native_abort(job: String) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || abort_core(slot(), &job)).await.map_err(task_failed)
}

/// A page load: disposes an idle job or stops a busy one.
#[tauri::command]
pub async fn rtb_native_boot() -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(|| boot_core(slot())).await.map_err(task_failed)
}

/// The whole sealed stream of `plain` under `key` with `header`, as the export's `SealStream` writes it.
#[cfg(test)]
pub(crate) fn seal_for_tests(key: &[u8; 32], header: &[u8], chunk: usize, plain: &[u8]) -> Vec<u8> {
    let mut stream = SealStream::new(key, header.to_vec(), chunk).expect("a 32-byte key");
    let mut out: Vec<u8> = Vec::new();
    let mut emit = |bytes: &[u8]| -> io::Result<()> {
        out.extend_from_slice(bytes);
        Ok(())
    };
    stream.write(plain, &mut emit).expect("seal");
    stream.finish(&mut emit).expect("finish");
    out
}

/// The sealed envelope vectors EV1 to EV3 (sealedVectors.test.ts): payload key, 168-byte header, chunk size 64. Each `EV`
/// row is (plaintext length, sealed length, SHA-256 of the sealed stream over a plaintext of bytes `i & 0xff`).
#[cfg(test)]
pub(crate) mod sealed_vectors {
    pub(crate) const KEY_HEX: &str = "ba05b2aeb68a6152119963dc220b41a5f886b9dd6673e492d1e9c9c3019bcc33";
    pub(crate) const HEADER_HEX: &str = "525442580d0a1a0a010000000100000040000000505152535455565758595a5b5c5d5e5fa8000000a546d0aad9d3f4ad520627a26273c2bccf8d3f5c625f5b73b7116ed711eccfd10100000001005800010001000001000002000000101112131415161718191a1b1c1d1e1f404142434445464748494a4b44e51b79941e16374072aaaa84d0e8a5a4711f599f1f13e01a3cb69b169cdf7f9406a72e425f336f85ffd4574472ab3d";
    pub(crate) const EV: [(usize, usize, &str); 3] = [
        (150, 366, "dbab4104b722e4e47980ecc5a5fdf34fff1c57ae4a8f7f5bc7723196f57deaad"),
        (128, 328, "7eaabdef1edc9c3787a0e9298cfd882b8bde4b8de70be3544a66ffeb46dc0f43"),
        (0, 184, "ed6553175747340a29af784fa88c7035f6cf6e206282cf2ef580569dbd9c2820"),
    ];
}

#[cfg(test)]
mod tests {
    use super::sealed_vectors::{EV, HEADER_HEX, KEY_HEX};
    use super::*;
    use crate::native_export::{AssetFile, Stat};
    use crate::native_import::{FileId, Meta};
    use sha2::{Digest, Sha256};
    use std::collections::HashMap;
    use std::sync::atomic::{AtomicBool, AtomicUsize};
    use std::sync::mpsc;
    use std::time::Duration;

    const SAF_URI: &str = "content://com.android.externalstorage.documents/document/primary%3ADownload%2Frisu-backup.rtb";
    const OWN: &str = "io.github.yor42.risutanium";
    // Produced by the page route's own builders (zip64Format.ts) for name "a/k1", body "hello", dos 0x1234/0x5678.
    const LOCAL_HELLO_20: &str = "504b03041400000800003412785686a61036050000000500000004000000612f6b31";
    const LOCAL_HELLO_45: &str = "504b03042d00000800003412785686a61036050000000500000004000000612f6b31";
    const DESCRIPTOR_HEADER: &str = "504b03042d00080800003412785600000000ffffffffffffffff04001400612f6b310100100000000000000000000000000000000000";
    const DESCRIPTOR_HELLO: &str = "504b070886a6103605000000000000000500000000000000";
    const HELLO_CRC: u32 = 0x3610_a686;
    const TAG_LEN: usize = 16;
    const TIMEOUT: Duration = Duration::from_secs(20);
    const QUICK: Duration = Duration::from_secs(5);
    const DOS: Dos = Dos { time: 0x1234, date: 0x5678 };
    const MIB: usize = 1024 * 1024;

    fn hexb(text: &str) -> Vec<u8> {
        (0..text.len() / 2).map(|i| u8::from_str_radix(&text[2 * i..2 * i + 2], 16).unwrap()).collect()
    }

    fn hex_of(bytes: &[u8]) -> String {
        bytes.iter().map(|byte| format!("{:02x}", byte)).collect()
    }

    fn sha_hex(bytes: &[u8]) -> String {
        hex_of(&Sha256::digest(bytes))
    }

    fn plaintext(len: usize) -> Vec<u8> {
        (0..len).map(|i| (i & 0xff) as u8).collect()
    }

    fn ctx() -> Ctx {
        Ctx { platform_ok: true, export_busy: false, import_held: false }
    }

    // -----------------------------------------------------------------------
    // Fakes
    // -----------------------------------------------------------------------

    type Hook = Arc<dyn Fn(usize) + Send + Sync>;
    type Bytes = Arc<Mutex<Vec<u8>>>;

    struct OutHooks {
        on_write: Option<Hook>,
        panic_on_write: Option<usize>,
        fail_writes: bool,
        on_drop: Option<Box<dyn FnOnce() + Send>>,
        tag: Option<u64>,
        reopen: Option<(Arc<ReopenCell>, Value)>,
        len_delta: i64,
        syncs: Arc<AtomicUsize>,
        kind: Kind,
    }

    struct FakeOut {
        data: Bytes,
        calls: usize,
        hooks: OutHooks,
    }

    impl FakeOut {
        fn new() -> (FakeOut, Bytes) {
            let data: Bytes = Arc::new(Mutex::new(Vec::new()));
            let hooks = OutHooks {
                on_write: None,
                panic_on_write: None,
                fail_writes: false,
                on_drop: None,
                tag: None,
                reopen: None,
                len_delta: 0,
                syncs: Arc::new(AtomicUsize::new(0)),
                kind: Kind::File,
            };
            (FakeOut { data: Arc::clone(&data), calls: 0, hooks }, data)
        }

        fn tagged(mut self, job: &str) -> FakeOut {
            self.hooks.tag = parse_token(job);
            self
        }
    }

    impl OutFile for FakeOut {
        fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
            self.calls += 1;
            if self.hooks.panic_on_write == Some(self.calls) {
                panic!("the fake output panics in write");
            }
            if let Some(hook) = self.hooks.on_write.clone() {
                hook(self.calls);
            }
            if self.hooks.fail_writes {
                return Err(io::Error::other("disk full"));
            }
            lock_cell(&self.data).extend_from_slice(buf);
            Ok(buf.len())
        }

        fn stat(&self) -> io::Result<Stat> {
            let len = (lock_cell(&self.data).len() as i64 + self.hooks.len_delta) as u64;
            Ok(Stat { meta: Meta { kind: self.hooks.kind, id: FileId(0, 0, 0) }, len })
        }

        fn sync_all(&self) -> io::Result<()> {
            self.hooks.syncs.fetch_add(1, Ordering::SeqCst);
            Ok(())
        }
    }

    impl Drop for FakeOut {
        fn drop(&mut self) {
            if let Some(tag) = self.hooks.tag {
                wipe_probe::out_close(tag);
            }
            if let Some((cell, note)) = self.hooks.reopen.take() {
                *lock_cell(&cell) = Some(note);
            }
            if let Some(on_drop) = self.hooks.on_drop.take() {
                on_drop();
            }
        }
    }

    struct FakeFile {
        data: Vec<u8>,
        kind: Kind,
    }

    struct FsShared {
        files: Mutex<HashMap<PathBuf, Arc<Mutex<FakeFile>>>>,
        opens: AtomicUsize,
        slices: AtomicUsize,
        hook: Mutex<Option<Hook>>,
        /// What `lstat` finds at a path (a path with no entry is absent).
        nodes: Mutex<HashMap<PathBuf, (Kind, u64)>>,
        /// `canonicalize` answers the mapped path, or the path itself.
        canon: Mutex<HashMap<PathBuf, PathBuf>>,
        /// The output the next `open_out` hands out.
        next_out: Mutex<Option<FakeOut>>,
        fail_open: AtomicBool,
        out_opens: AtomicUsize,
        removed: Mutex<Vec<PathBuf>>,
    }

    struct FakeFs(Arc<FsShared>);

    impl FakeFs {
        fn new() -> FakeFs {
            FakeFs(Arc::new(FsShared {
                files: Mutex::new(HashMap::new()),
                opens: AtomicUsize::new(0),
                slices: AtomicUsize::new(0),
                hook: Mutex::new(None),
                nodes: Mutex::new(HashMap::new()),
                canon: Mutex::new(HashMap::new()),
                next_out: Mutex::new(None),
                fail_open: AtomicBool::new(false),
                out_opens: AtomicUsize::new(0),
                removed: Mutex::new(Vec::new()),
            }))
        }

        /// A node with an identity of its own (the output handle's identity is 0).
        fn set_node(&self, path: &Path, kind: Kind) {
            let mut nodes = lock_cell(&self.0.nodes);
            let id = nodes.len() as u64 + 1;
            nodes.insert(path.to_path_buf(), (kind, id));
        }

        /// `path` and every ancestor of it are directories.
        fn dirs(&self, path: &Path) {
            for ancestor in path.ancestors() {
                if !self.has_node(ancestor) {
                    self.set_node(ancestor, Kind::Dir);
                }
            }
        }

        fn has_node(&self, path: &Path) -> bool {
            lock_cell(&self.0.nodes).contains_key(path)
        }

        fn set_canonical(&self, path: &Path, canonical: &Path) {
            lock_cell(&self.0.canon).insert(path.to_path_buf(), canonical.to_path_buf());
        }

        fn hand_out(&self, out: FakeOut) {
            *lock_cell(&self.0.next_out) = Some(out);
        }

        fn out_opens(&self) -> usize {
            self.0.out_opens.load(Ordering::SeqCst)
        }

        fn removed(&self) -> Vec<PathBuf> {
            lock_cell(&self.0.removed).clone()
        }

        fn add_at(&self, path: PathBuf, data: Vec<u8>, kind: Kind) {
            lock_cell(&self.0.files).insert(path, Arc::new(Mutex::new(FakeFile { data, kind })));
        }

        fn add(&self, key: &str, data: Vec<u8>) {
            let path = guarded_asset_path(Path::new("/app"), key, cfg!(windows)).expect("a guarded key");
            self.add_at(path, data, Kind::File);
        }

        fn file(&self, key: &str) -> Arc<Mutex<FakeFile>> {
            let path = guarded_asset_path(Path::new("/app"), key, cfg!(windows)).unwrap();
            Arc::clone(lock_cell(&self.0.files).get(&path).unwrap())
        }

        fn on_read(&self, hook: Hook) {
            *lock_cell(&self.0.hook) = Some(hook);
        }

        fn opens(&self) -> usize {
            self.0.opens.load(Ordering::SeqCst)
        }

        fn slices(&self) -> usize {
            self.0.slices.load(Ordering::SeqCst)
        }
    }

    struct FakeAsset {
        file: Arc<Mutex<FakeFile>>,
        shared: Arc<FsShared>,
        pos: usize,
    }

    impl AssetFile for FakeAsset {
        fn stat(&self) -> io::Result<Stat> {
            let file = lock_cell(&self.file);
            Ok(Stat { meta: Meta { kind: file.kind, id: FileId(0, 0, 0) }, len: file.data.len() as u64 })
        }

        fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
            if buf.len() > 1 {
                let n = self.shared.slices.fetch_add(1, Ordering::SeqCst) + 1;
                let hook = lock_cell(&self.shared.hook).clone();
                if let Some(hook) = hook {
                    hook(n);
                }
            }
            let file = lock_cell(&self.file);
            let end = (self.pos + buf.len()).min(file.data.len());
            let count = end.saturating_sub(self.pos);
            buf[..count].copy_from_slice(&file.data[self.pos..self.pos + count]);
            self.pos += count;
            Ok(count)
        }
    }

    impl ExportFs for FakeFs {
        fn lstat(&self, path: &Path) -> io::Result<Stat> {
            match lock_cell(&self.0.nodes).get(path) {
                Some((kind, id)) => Ok(Stat { meta: Meta { kind: *kind, id: FileId(*id, 0, 0) }, len: 0 }),
                None => Err(io::Error::from(io::ErrorKind::NotFound)),
            }
        }

        fn canonicalize(&self, path: &Path) -> io::Result<PathBuf> {
            Ok(lock_cell(&self.0.canon).get(path).cloned().unwrap_or_else(|| path.to_path_buf()))
        }

        fn open_out(&self, path: &Path) -> io::Result<Box<dyn OutFile>> {
            self.0.out_opens.fetch_add(1, Ordering::SeqCst);
            if self.0.fail_open.load(Ordering::SeqCst) {
                return Err(io::Error::from(io::ErrorKind::PermissionDenied));
            }
            let out = lock_cell(&self.0.next_out).take().ok_or_else(|| io::Error::from(io::ErrorKind::Unsupported))?;
            lock_cell(&self.0.nodes).insert(path.to_path_buf(), (Kind::File, 0));
            Ok(Box::new(out))
        }

        fn remove_file(&self, path: &Path) -> io::Result<()> {
            lock_cell(&self.0.removed).push(path.to_path_buf());
            lock_cell(&self.0.nodes).remove(path);
            Ok(())
        }

        fn open_asset(&self, path: &Path) -> io::Result<Box<dyn AssetFile>> {
            self.0.opens.fetch_add(1, Ordering::SeqCst);
            let file = lock_cell(&self.0.files).get(path).cloned();
            match file {
                Some(file) => Ok(Box::new(FakeAsset { file, shared: Arc::clone(&self.0), pos: 0 })),
                None => Err(io::Error::from(io::ErrorKind::NotFound)),
            }
        }
    }

    struct Block {
        entered: mpsc::Receiver<()>,
        release: mpsc::Sender<()>,
    }

    impl Block {
        fn wait_entered(&self) {
            self.entered.recv_timeout(TIMEOUT).expect("the call reached its blocking point");
        }

        fn release(&self) {
            self.release.send(()).unwrap();
        }
    }

    /// A hook that blocks its `at`-th call until released; every other call passes.
    fn blocker(at: usize) -> (Hook, Block) {
        let (entered_tx, entered_rx) = mpsc::channel();
        let (release_tx, release_rx) = mpsc::channel::<()>();
        let release_rx = Mutex::new(release_rx);
        let hook: Hook = Arc::new(move |call| {
            if call == at {
                entered_tx.send(()).unwrap();
                lock_cell(&release_rx).recv_timeout(TIMEOUT).expect("released");
            }
        });
        (hook, Block { entered: entered_rx, release: release_tx })
    }

    fn run(work: impl FnOnce() -> Value + Send + 'static) -> mpsc::Receiver<Value> {
        let (tx, rx) = mpsc::channel();
        std::thread::spawn(move || {
            let _ = tx.send(work());
        });
        rx
    }

    fn reply_of(rx: &mpsc::Receiver<Value>) -> Value {
        rx.recv_timeout(TIMEOUT).expect("the call replied")
    }

    fn quick_reply_of(rx: &mpsc::Receiver<Value>) -> Value {
        rx.recv_timeout(QUICK).expect("the call replied while another call held the job")
    }

    struct Rig {
        slot: Arc<RtbSlot>,
        fs: Arc<FakeFs>,
    }

    impl Rig {
        fn new() -> Rig {
            Rig { slot: Arc::new(RtbSlot::new()), fs: Arc::new(FakeFs::new()) }
        }

        fn begin_reply(&self, chunk: u64) -> Value {
            begin_core(&self.slot, &ctx(), &b64(&hexb(KEY_HEX)), &b64(&hexb(HEADER_HEX)), chunk)
        }

        fn begin(&self, chunk: u64) -> String {
            let reply = self.begin_reply(chunk);
            reply["job"].as_str().unwrap_or_else(|| panic!("begin refused: {reply}")).to_string()
        }

        fn open_reply(&self, job: Option<&str>, out: FakeOut) -> Value {
            let fs: Arc<dyn ExportFs> = Arc::clone(&self.fs) as Arc<dyn ExportFs>;
            open_uri_with(&self.slot, SAF_URI, OWN, &ctx(), job, Path::new("/app"), fs, move |_target, _cell| {
                Ok(Box::new(out) as Box<dyn OutFile>)
            })
        }

        /// A keyed job, opened on a fresh fake output.
        fn keyed(&self, chunk: u64) -> (String, Bytes) {
            let job = self.begin(chunk);
            let (out, data) = FakeOut::new();
            let reply = self.open_reply(Some(&job), out.tagged(&job));
            assert_eq!(reply["ok"], json!(true), "open: {reply}");
            (job, data)
        }

        /// A plain job (no key), opened on a fresh fake output.
        fn plain(&self) -> (String, Bytes) {
            let (out, data) = FakeOut::new();
            let reply = self.open_reply(None, out);
            (reply["job"].as_str().unwrap_or_else(|| panic!("open: {reply}")).to_string(), data)
        }

        fn put(&self, job: &str, data: &[u8]) -> Value {
            put_core(&self.slot, job, data)
        }

        fn assets(&self, job: &str, start: u64, limit: u64, list: &[(&str, &str)]) -> Value {
            assets_core(&self.slot, job, start, limit, DOS, &entries(list))
        }

        fn finish(&self, job: &str) -> Value {
            finish_core(&self.slot, job)
        }
    }

    fn entries(list: &[(&str, &str)]) -> Vec<EntryArg> {
        list.iter().map(|(key, name)| EntryArg { key: key.to_string(), name: name.to_string() }).collect()
    }

    fn b64(bytes: &[u8]) -> String {
        general_purpose::STANDARD.encode(bytes)
    }

    fn tag_of(job: &str) -> u64 {
        parse_token(job).unwrap()
    }

    fn assert_wiped(job: &str) {
        let records = wipe_probe::records(tag_of(job));
        for what in ["key", "seal-key", "held"] {
            let record = records.iter().find(|record| record.what == what).unwrap_or_else(|| panic!("no {what} record"));
            assert!(record.zero, "{what} was not zeroed");
        }
    }

    fn test_nonce(index: u64, last: bool) -> Nonce {
        let mut nonce = [0u8; 12];
        let mut rest = index;
        for at in (0..=10).rev() {
            nonce[at] = (rest % 256) as u8;
            rest /= 256;
        }
        nonce[11] = u8::from(last);
        Nonce::assume_unique_for_key(nonce)
    }

    /// An independent open of a sealed file: nonces built per `format.ts`, the last chunk flagged.
    fn open_sealed(file: &[u8], chunk: usize) -> Vec<u8> {
        let key = LessSafeKey::new(UnboundKey::new(&AES_256_GCM, &hexb(KEY_HEX)).unwrap());
        let body = &file[SEALED_HEADER_LEN..];
        let step = chunk + TAG_LEN;
        let count = body.len().div_ceil(step).max(1);
        let mut plain = Vec::new();
        for index in 0..count {
            let start = index * step;
            let mut sealed = body[start..(start + step).min(body.len())].to_vec();
            let opened = key
                .open_in_place(test_nonce(index as u64, index == count - 1), Aad::empty(), &mut sealed)
                .expect("the chunk opens");
            plain.extend_from_slice(opened);
        }
        plain
    }

    fn bytes_of(data: &Bytes) -> Vec<u8> {
        lock_cell(data).clone()
    }

    // -----------------------------------------------------------------------
    // R1: framing
    // -----------------------------------------------------------------------

    #[test]
    fn crc32_of_the_check_string_is_the_standard_value() {
        assert_eq!(crc32fast::hash(b"123456789"), 0xcbf4_3926);
    }

    #[test]
    fn r1_local_and_descriptor_forms_equal_the_page_route_bytes() {
        let rig = Rig::new();
        rig.fs.add("assets/k1", b"hello".to_vec());
        let (job, data) = rig.plain();
        // size == bufferLimit is the local form.
        let reply = rig.assets(&job, 0, 5, &[("assets/k1", "a/k1")]);
        assert_eq!(reply["entries"][0], json!({ "form": "local", "crc": HELLO_CRC, "size": 5 }));
        assert_eq!(reply["plainEnd"], json!(LOCAL_HELLO_20.len() / 2 + 5));
        assert_eq!(hex_of(&bytes_of(&data)), format!("{}{}", LOCAL_HELLO_20, hex_of(b"hello")));

        let rig = Rig::new();
        rig.fs.add("assets/k1", b"hello".to_vec());
        let (job, data) = rig.plain();
        let reply = rig.assets(&job, 0, 4, &[("assets/k1", "a/k1")]);
        assert_eq!(reply["entries"][0], json!({ "form": "descriptor", "crc": HELLO_CRC, "size": 5 }));
        assert_eq!(
            hex_of(&bytes_of(&data)),
            format!("{}{}{}", DESCRIPTOR_HEADER, hex_of(b"hello"), DESCRIPTOR_HELLO)
        );
    }

    #[test]
    fn r1b_version_needed_flips_at_the_sentinel_in_the_local_form_only() {
        let name = b"a/k1";
        for (offset, expected) in [(0x1234u64, LOCAL_HELLO_20), (0xFFFF_FFFE, LOCAL_HELLO_20), (0xFFFF_FFFF, LOCAL_HELLO_45), (1 << 32, LOCAL_HELLO_45)] {
            assert_eq!(hex_of(&local_form_header(name, offset, DOS, HELLO_CRC, 5)), expected, "offset {offset:#x}");
            assert_eq!(hex_of(&descriptor_form_header(name, offset, DOS)), DESCRIPTOR_HEADER, "offset {offset:#x}");
        }
        assert_eq!(hex_of(&descriptor_record(HELLO_CRC, 5)), DESCRIPTOR_HELLO);
    }

    #[test]
    fn r1c_version_needed_follows_each_entrys_own_offset() {
        let rig = Rig::new();
        rig.fs.add("assets/a", vec![1u8; 30]);
        rig.fs.add("assets/b", vec![2u8; 30]);
        let (job, data) = rig.plain();
        let start = 0xFFFF_FFFFu64 - 40;
        rig.slot.poke(tag_of(&job), |job| job.plain = start);
        let reply = rig.assets(&job, start, 64, &[("assets/a", "a/k1"), ("assets/b", "a/k2")]);
        assert_eq!(reply["ok"], json!(true), "{reply}");
        let out = bytes_of(&data);
        let second = LOCAL_FIXED + 4 + 30;
        assert_eq!(u16::from_le_bytes([out[4], out[5]]), 20);
        assert_eq!(u16::from_le_bytes([out[second + 4], out[second + 5]]), 45);
    }

    // -----------------------------------------------------------------------
    // R3, R3b: seal
    // -----------------------------------------------------------------------

    #[test]
    fn r3_sealed_vectors_ev1_to_ev3_with_puts_split_arbitrarily() {
        for (len, size, sha) in EV {
            for split in [1usize, 7, 63, 64, 65, 1000] {
                let rig = Rig::new();
                let (job, data) = rig.keyed(64);
                let plain = plaintext(len);
                for piece in plain.chunks(split) {
                    assert_eq!(rig.put(&job, piece)["ok"], json!(true));
                }
                let reply = rig.finish(&job);
                assert_eq!(reply["length"], json!(size), "{reply}");
                let file = bytes_of(&data);
                assert_eq!(file.len(), size);
                assert_eq!(sha_hex(&file), sha, "plaintext {len}, split {split}");
                assert_eq!(hex_of(&file[..SEALED_HEADER_LEN]), HEADER_HEX);
                assert_eq!(open_sealed(&file, 64), plain);
            }
        }
    }

    #[test]
    fn r3b_sealed_at_the_production_chunk_with_an_exact_multiple_length() {
        let chunk = MIB;
        let plain: Vec<u8> = (0..3 * chunk).map(|i| (i.wrapping_mul(31).wrapping_add(7) >> 3) as u8).collect();
        let rig = Rig::new();
        let (job, data) = rig.keyed(chunk as u64);
        let mut at = 0;
        for take in [1, chunk - 1, chunk + 17, chunk - 17] {
            assert_eq!(rig.put(&job, &plain[at..at + take])["ok"], json!(true));
            at += take;
        }
        assert_eq!(at, plain.len());
        let reply = rig.finish(&job);
        let file = bytes_of(&data);
        assert_eq!(reply["length"], json!(file.len()));
        // Header, three full chunks and three tags; no empty trailing chunk.
        assert_eq!(file.len(), SEALED_HEADER_LEN + 3 * chunk + 3 * TAG_LEN);
        assert_eq!(open_sealed(&file, chunk), plain);
        // The last chunk is sealed with the last flag: opening it without the flag fails.
        let key = LessSafeKey::new(UnboundKey::new(&AES_256_GCM, &hexb(KEY_HEX)).unwrap());
        let step = chunk + TAG_LEN;
        let mut last = file[SEALED_HEADER_LEN + 2 * step..].to_vec();
        assert!(key.open_in_place(test_nonce(2, false), Aad::empty(), &mut last).is_err());
        let mut first = file[SEALED_HEADER_LEN..SEALED_HEADER_LEN + step].to_vec();
        assert!(key.open_in_place(test_nonce(0, true), Aad::empty(), &mut first).is_err());
    }

    #[test]
    fn a_sealed_job_counts_plaintext_in_plain_and_sealed_bytes_in_length() {
        let rig = Rig::new();
        let (job, _data) = rig.keyed(64);
        assert_eq!(rig.put(&job, &plaintext(100))["plain"], json!(100));
        assert_eq!(rig.finish(&job)["length"], json!(SEALED_HEADER_LEN + 100 + 2 * TAG_LEN));
    }

    #[test]
    fn a_sealed_asset_batch_matches_the_sealed_plain_stream() {
        let rig = Rig::new();
        rig.fs.add("assets/k1", plaintext(300));
        let (job, data) = rig.keyed(64);
        assert_eq!(rig.put(&job, b"prefix")["ok"], json!(true));
        let reply = rig.assets(&job, 6, 64, &[("assets/k1", "a/k1")]);
        assert_eq!(reply["entries"][0]["form"], json!("descriptor"));
        rig.finish(&job);
        let opened = open_sealed(&bytes_of(&data), 64);
        let mut expected = b"prefix".to_vec();
        expected.extend(hexb(DESCRIPTOR_HEADER));
        expected.extend(plaintext(300));
        assert_eq!(&opened[..expected.len()], &expected[..]);
        assert_eq!(opened.len(), expected.len() + 24);
    }

    // -----------------------------------------------------------------------
    // R4: guards, R5/R6: change
    // -----------------------------------------------------------------------

    #[test]
    fn r4_unguarded_assets_are_missing_and_nothing_is_written() {
        let rig = Rig::new();
        rig.fs.add_at(PathBuf::from("/app/assets/dir"), Vec::new(), Kind::Dir);
        for key in ["other/x", "assets/.../x", "assets/ /x", "assets/a\0b", ""] {
            rig.fs.add_at(Path::new("/app").join(key), b"x".to_vec(), Kind::File);
        }
        let (job, data) = rig.plain();
        let reply = rig.assets(
            &job,
            0,
            64,
            &[
                ("assets/absent", "a/1"),
                ("assets/dir", "a/2"),
                ("other/x", "a/3"),
                ("assets/.../x", "a/4"),
                ("assets/ /x", "a/5"),
                ("assets/a\0b", "a/6"),
                ("", "a/7"),
            ],
        );
        assert_eq!(reply["ok"], json!(true), "{reply}");
        assert_eq!(reply["entries"], json!(vec![json!({ "missing": true }); 7]));
        assert_eq!(reply["plainEnd"], json!(0));
        assert!(bytes_of(&data).is_empty());
        // Only the absent file and the directory reached the file system.
        assert_eq!(rig.fs.opens(), 2);
    }

    #[test]
    fn r5_a_local_form_asset_that_changes_is_missing_and_the_job_goes_on() {
        let rig = Rig::new();
        rig.fs.add("assets/a", vec![1u8; 100]);
        rig.fs.add("assets/b", b"hello".to_vec());
        let (job, data) = rig.plain();
        let file = rig.fs.file("assets/a");
        // An extra byte appears while the body is read.
        rig.fs.on_read(Arc::new(move |call| {
            if call == 1 {
                lock_cell(&file).data.push(9);
            }
        }));
        let reply = rig.assets(&job, 0, 1000, &[("assets/a", "a/0"), ("assets/b", "a/k1")]);
        assert_eq!(reply["entries"][0], json!({ "missing": true }));
        assert_eq!(reply["entries"][1]["form"], json!("local"));
        assert_eq!(hex_of(&bytes_of(&data)), format!("{}{}", LOCAL_HELLO_20, hex_of(b"hello")));
        assert_eq!(rig.slot.state_name(), "idle");
    }

    #[test]
    fn r5_a_local_form_asset_that_shrinks_is_missing() {
        let rig = Rig::new();
        rig.fs.add("assets/a", vec![1u8; 100]);
        let (job, data) = rig.plain();
        let file = rig.fs.file("assets/a");
        rig.fs.on_read(Arc::new(move |_| lock_cell(&file).data.truncate(50)));
        let reply = rig.assets(&job, 0, 1000, &[("assets/a", "a/1")]);
        assert_eq!(reply["entries"][0], json!({ "missing": true }));
        assert_eq!(reply["plainEnd"], json!(0));
        assert!(bytes_of(&data).is_empty());
    }

    #[test]
    fn r6_a_descriptor_form_asset_that_changes_fails_the_job_and_wipes_the_key() {
        let rig = Rig::new();
        rig.fs.add("assets/a", vec![1u8; 100]);
        let (job, _data) = rig.keyed(64);
        let file = rig.fs.file("assets/a");
        rig.fs.on_read(Arc::new(move |_| lock_cell(&file).data.push(9)));
        let reply = rig.assets(&job, 0, 10, &[("assets/a", "a/1")]);
        assert_eq!(reply, json!({ "changed": "assets/a" }));
        assert_eq!(rig.slot.state_name(), "empty");
        assert_wiped(&job);
    }

    // -----------------------------------------------------------------------
    // R7: refusals
    // -----------------------------------------------------------------------

    #[test]
    fn r7_begin_refuses_a_bad_key_header_or_chunk_size() {
        let rig = Rig::new();
        let key = b64(&hexb(KEY_HEX));
        let header = b64(&hexb(HEADER_HEX));
        let cases = [
            (b64(&[1u8; 31]), header.clone(), 64),
            (key.clone(), b64(&[1u8; 167]), 64),
            ("not base64!".to_string(), header.clone(), 64),
            (key.clone(), header.clone(), 63),
            (key.clone(), header.clone(), 16 * 1024 * 1024 + 1),
        ];
        for (key, header, chunk) in cases {
            assert_eq!(begin_core(&rig.slot, &ctx(), &key, &header, chunk), refused("bad", "none"));
            assert_eq!(rig.slot.state_name(), "empty");
        }
        let platform = Ctx { platform_ok: false, ..ctx() };
        assert_eq!(begin_core(&rig.slot, &platform, &key, &header, 64), refused("platform", "none"));
    }

    #[test]
    fn r7_busy_other_slots_refuse_begin_and_both_openers_and_change_nothing() {
        for busy in [
            Ctx { export_busy: true, ..ctx() },
            Ctx { import_held: true, ..ctx() },
        ] {
            let reason = if busy.export_busy { "exportBusy" } else { "busy" };
            for keyed in [true, false] {
                let rig = Rig::new();
                let job = rig.begin(64);
                let key = b64(&hexb(KEY_HEX));
                let header = b64(&hexb(HEADER_HEX));
                assert_eq!(begin_core(&rig.slot, &busy, &key, &header, 64), refused(reason, "none"));
                let fs: Arc<dyn ExportFs> = Arc::clone(&rig.fs) as Arc<dyn ExportFs>;
                let (out, _data) = FakeOut::new();
                let reply = open_uri_with(
                    &rig.slot,
                    SAF_URI,
                    OWN,
                    &busy,
                    if keyed { Some(job.as_str()) } else { None },
                    Path::new("/app"),
                    fs,
                    move |_target, _cell| Ok(Box::new(out) as Box<dyn OutFile>),
                );
                assert_eq!(reply, refused(reason, "none"));
                // The idle keyed job is still there and still opens.
                assert_eq!(rig.slot.state_name(), "idle");
                let (out, _data) = FakeOut::new();
                assert_eq!(rig.open_reply(Some(&job), out)["ok"], json!(true));
            }
        }
    }

    #[test]
    fn r7_open_refuses_a_target_that_is_not_a_foreign_content_uri() {
        let rig = Rig::new();
        let fs: Arc<dyn ExportFs> = Arc::clone(&rig.fs) as Arc<dyn ExportFs>;
        let reply = open_uri_with(&rig.slot, "file:///x.rtb", OWN, &ctx(), None, Path::new("/app"), fs, |_t, _c| {
            panic!("the opener must not run")
        });
        assert_eq!(reply, refused("target", "none"));
        assert_eq!(rig.slot.state_name(), "empty");
    }

    #[test]
    fn r7_batch_refusals_release_the_job_and_write_nothing() {
        let list = [("assets/a", "a/1")];
        let long = "n".repeat(MAX_NAME_BYTES + 1);
        let ok_long = "n".repeat(MAX_NAME_BYTES);
        let cases: Vec<(u64, u64, Vec<(&str, &str)>, &str)> = vec![
            (1, 64, list.to_vec(), "offset"),
            (0, MAX_BUFFER_LIMIT + 1, list.to_vec(), "bad"),
            (0, 64, vec![("assets/a", "")], "bad"),
            (0, 64, vec![("assets/a", long.as_str())], "bad"),
        ];
        for (start, limit, batch, expected) in cases {
            let rig = Rig::new();
            rig.fs.add("assets/a", b"hello".to_vec());
            let (job, data) = rig.keyed(64);
            let before = bytes_of(&data).len();
            assert_eq!(rig.assets(&job, start, limit, &batch), json!({ "error": expected }));
            assert_eq!(rig.slot.state_name(), "empty");
            assert_eq!(bytes_of(&data).len(), before);
            assert_wiped(&job);
            assert_eq!(rig.fs.opens(), 0);
        }
        // The longest name is accepted.
        let rig = Rig::new();
        rig.fs.add("assets/a", b"hello".to_vec());
        let (job, _data) = rig.plain();
        assert_eq!(rig.assets(&job, 0, 64, &[("assets/a", ok_long.as_str())])["ok"], json!(true));
    }

    #[test]
    fn r7_put_before_open_and_unknown_tokens() {
        let rig = Rig::new();
        let job = rig.begin(64);
        assert_eq!(rig.put(&job, b"x"), json!({ "error": "state" }));
        assert_eq!(rig.slot.state_name(), "empty");
        assert_wiped(&job);
        assert_eq!(rig.put(&job, b"x"), json!({ "error": "noJob" }));
        assert_eq!(rig.put("zz", b"x"), json!({ "error": "noJob" }));
        assert_eq!(rig.finish(&job), json!({ "error": "noJob" }));
    }

    #[test]
    fn r7_finish_refuses_a_length_the_output_does_not_show() {
        let rig = Rig::new();
        let job = rig.begin(64);
        let (mut out, _data) = FakeOut::new();
        out.hooks.len_delta = 1;
        rig.open_reply(Some(&job), out);
        assert_eq!(rig.put(&job, b"abc")["ok"], json!(true));
        assert_eq!(rig.finish(&job), json!({ "error": "size" }));
        assert_eq!(rig.slot.state_name(), "empty");
    }

    #[test]
    fn an_open_names_a_job_that_is_gone_or_already_open() {
        let rig = Rig::new();
        let job = rig.begin(64);
        assert_eq!(abort_core(&rig.slot, &job)["file"], json!("untouched"));
        let (out, _data) = FakeOut::new();
        // Slot Empty with a job argument: pending, touched none, the opener never runs.
        assert_eq!(rig.open_reply(Some(&job), out), refused("pending", "none"));
        // Another job idle: it is stale and goes.
        let first = rig.begin(64);
        let second_token = random_token();
        let (out, _data) = FakeOut::new();
        assert_eq!(rig.open_reply(Some(&token_text(second_token)), out), refused("pending", "none"));
        assert_eq!(rig.slot.state_name(), "empty");
        assert_wiped(&first);
        // An already opened job refuses a second open and is disposed.
        let (job, _data) = rig.keyed(64);
        let (out, _data) = FakeOut::new();
        assert_eq!(rig.open_reply(Some(&job), out), refused("state", "none"));
        assert_eq!(rig.slot.state_name(), "empty");
        assert_wiped(&job);
    }

    #[test]
    fn a_call_naming_the_busy_token_answers_busy_and_any_other_token_answers_no_job() {
        let rig = Rig::new();
        let gone = rig.begin(64);
        abort_core(&rig.slot, &gone);
        let (hook, block) = blocker(1);
        let (mut out, _data) = FakeOut::new();
        out.hooks.on_write = Some(hook);
        let reply = rig.open_reply(None, out);
        let busy_job = reply["job"].as_str().unwrap().to_string();
        let slot = Arc::clone(&rig.slot);
        let token = busy_job.clone();
        let running = run(move || put_core(&slot, &token, &vec![0u8; 2 * MIB]));
        block.wait_entered();
        assert_eq!(rig.put(&busy_job, b"x"), json!({ "error": "busy" }));
        assert_eq!(rig.put(&gone, b"x"), json!({ "error": "noJob" }));
        block.release();
        assert_eq!(reply_of(&running)["ok"], json!(true));
    }

    // -----------------------------------------------------------------------
    // R8: wipe
    // -----------------------------------------------------------------------

    #[test]
    fn r8_finish_wipes_before_the_output_closes_and_the_records_exist_at_the_reply() {
        let rig = Rig::new();
        let job = rig.begin(64);
        let (out, _data) = FakeOut::new();
        rig.open_reply(Some(&job), out.tagged(&job));
        rig.put(&job, &plaintext(130));
        let reply = rig.finish(&job);
        assert_eq!(reply["ok"], json!(true), "{reply}");
        assert_wiped(&job);
        let tag = tag_of(&job);
        let close = wipe_probe::seq_of(tag, "out-close").expect("the output closed before the reply");
        for what in ["key", "seal-key", "held"] {
            assert!(wipe_probe::seq_of(tag, what).unwrap() < close, "{what} must be wiped before the output closes");
        }
    }

    #[test]
    fn r8_every_exit_wipes_key_and_held_buffer() {
        // A write that fails.
        let rig = Rig::new();
        let job = rig.begin(64);
        let (mut out, _data) = FakeOut::new();
        out.hooks.fail_writes = true;
        rig.open_reply(Some(&job), out);
        assert_eq!(rig.put(&job, &plaintext(200)), json!({ "error": "io" }));
        assert_eq!(rig.slot.state_name(), "empty");
        assert_wiped(&job);

        // An idle abort and an idle boot.
        let rig = Rig::new();
        let (job, _data) = rig.keyed(64);
        assert_eq!(abort_core(&rig.slot, &job), json!({ "ok": true, "file": "kept" }));
        assert_wiped(&job);
        let (job, _data) = rig.keyed(64);
        assert_eq!(boot_core(&rig.slot), json!({ "disposed": true }));
        assert_wiped(&job);
        assert_eq!(boot_core(&rig.slot), json!({ "disposed": false }));

        // A stale replace at begin and at an opener.
        let first = rig.begin(64);
        let second = rig.begin(64);
        assert_wiped(&first);
        let (out, _data) = FakeOut::new();
        assert_eq!(rig.open_reply(None, out)["ok"], json!(true));
        assert_wiped(&second);
    }

    #[test]
    fn r8_hand_back_after_a_mark_wipes_and_replies_cancelled() {
        let rig = Rig::new();
        let job = rig.begin(MIB as u64);
        let (mut out, _data) = FakeOut::new();
        let (hook, block) = blocker(2);
        out.hooks.on_write = Some(hook);
        rig.open_reply(Some(&job), out.tagged(&job));
        let slot = Arc::clone(&rig.slot);
        let token = job.clone();
        let running = run(move || put_core(&slot, &token, &vec![5u8; 2 * MIB]));
        block.wait_entered();
        assert_eq!(boot_core(&rig.slot), json!({ "disposed": "pending" }));
        block.release();
        assert_eq!(reply_of(&running), json!({ "cancelled": true }));
        assert_eq!(rig.slot.state_name(), "empty");
        assert_wiped(&job);
        assert_eq!(rig.finish(&job), json!({ "error": "noJob" }));
    }

    // -----------------------------------------------------------------------
    // R11: no leak
    // -----------------------------------------------------------------------

    #[test]
    fn r11_no_reply_carries_the_key() {
        let rig = Rig::new();
        rig.fs.add("assets/a", plaintext(100));
        let mut replies = vec![rig.begin_reply(64)];
        let job = replies[0]["job"].as_str().unwrap().to_string();
        let (out, _data) = FakeOut::new();
        replies.push(rig.open_reply(Some(&job), out));
        replies.push(rig.put(&job, b"abc"));
        replies.push(rig.assets(&job, 3, 10, &[("assets/a", "a/1")]));
        replies.push(rig.put(&job, b"abc"));
        replies.push(rig.finish(&job));
        replies.push(abort_core(&rig.slot, &job));
        replies.push(boot_core(&rig.slot));
        let key = hexb(KEY_HEX);
        for reply in replies {
            let text = reply.to_string().to_lowercase();
            assert!(!text.contains(KEY_HEX), "{text}");
            assert!(!text.contains(&b64(&key).to_lowercase()), "{text}");
        }
    }

    // -----------------------------------------------------------------------
    // The reopen note
    // -----------------------------------------------------------------------

    #[test]
    fn finish_replies_after_the_output_closed_so_the_reopen_note_is_in_it() {
        let rig = Rig::new();
        let fs: Arc<dyn ExportFs> = Arc::clone(&rig.fs) as Arc<dyn ExportFs>;
        let (out, _data) = FakeOut::new();
        let reply = open_uri_with(&rig.slot, SAF_URI, OWN, &ctx(), None, Path::new("/app"), fs, move |_t, cell| {
            let mut out = out;
            out.hooks.reopen = Some((cell, json!({ "reopenSize": 3 })));
            Ok(Box::new(out) as Box<dyn OutFile>)
        });
        let job = reply["job"].as_str().unwrap().to_string();
        rig.put(&job, b"abc");
        let reply = rig.finish(&job);
        assert_eq!(reply, json!({ "ok": true, "length": 3, "synced": true, "reopenSize": 3 }));
    }

    #[test]
    fn abort_answers_kept_for_an_opened_job_and_untouched_for_an_unopened_one() {
        let rig = Rig::new();
        let job = rig.begin(64);
        assert_eq!(abort_core(&rig.slot, &job), json!({ "ok": true, "file": "untouched" }));
        let (plain, _data) = rig.plain();
        assert_eq!(abort_core(&rig.slot, &plain), json!({ "ok": true, "file": "kept" }));
    }

    // -----------------------------------------------------------------------
    // R12: stop and lock rules
    // -----------------------------------------------------------------------

    #[test]
    fn r12a_a_stop_is_answered_while_a_call_works_and_the_work_ends_within_a_slice() {
        // Assets: a 6-slice descriptor-form asset blocked inside slice 2.
        let rig = Rig::new();
        rig.fs.add("assets/a", vec![3u8; 6 * MIB]);
        let (job, _data) = rig.keyed(64);
        let (hook, block) = blocker(2);
        rig.fs.on_read(hook);
        let (slot, token) = (Arc::clone(&rig.slot), job.clone());
        let running = run(move || assets_core(&slot, &token, 0, 0, DOS, &entries(&[("assets/a", "a/1")])));
        block.wait_entered();
        let (slot, token) = (Arc::clone(&rig.slot), job.clone());
        assert_eq!(quick_reply_of(&run(move || abort_core(&slot, &token))), json!({ "ok": true, "stopping": true }));
        assert_eq!(rig.begin_reply(64), refused("pending", "none"));
        let (out, _data) = FakeOut::new();
        assert_eq!(rig.open_reply(None, out), refused("pending", "none"));
        let slot = Arc::clone(&rig.slot);
        assert_eq!(quick_reply_of(&run(move || boot_core(&slot))), json!({ "disposed": "pending" }));
        block.release();
        assert_eq!(reply_of(&running), json!({ "cancelled": true }));
        // Blocked in slice 2: at most one further slice was started.
        assert!(rig.fs.slices() <= 3, "{} slices", rig.fs.slices());
        assert_eq!(rig.slot.state_name(), "empty");
        assert_wiped(&job);

        // Put: the same over a 6-slice put.
        let rig = Rig::new();
        let job = rig.begin(MIB as u64);
        let (mut out, data) = FakeOut::new();
        let (hook, block) = blocker(2);
        out.hooks.on_write = Some(hook);
        rig.open_reply(Some(&job), out.tagged(&job));
        let (slot, token) = (Arc::clone(&rig.slot), job.clone());
        let running = run(move || put_core(&slot, &token, &vec![1u8; 6 * MIB]));
        block.wait_entered();
        let (slot, token) = (Arc::clone(&rig.slot), job.clone());
        assert_eq!(quick_reply_of(&run(move || abort_core(&slot, &token))), json!({ "ok": true, "stopping": true }));
        block.release();
        assert_eq!(reply_of(&running), json!({ "cancelled": true }));
        // Header, the first sealed chunk (two writes) and at most one more slice's worth.
        assert!(bytes_of(&data).len() <= SEALED_HEADER_LEN + 2 * (MIB + TAG_LEN), "{}", bytes_of(&data).len());
        assert_eq!(rig.slot.state_name(), "empty");
        assert_wiped(&job);
    }

    #[test]
    fn r12b_a_stop_landing_after_the_last_poll_is_not_lost() {
        for (stopper, run_no) in [("abort", 1), ("boot", 2), ("assets", 3)] {
            let rig = Rig::new();
            let job = rig.begin(MIB as u64);
            let (mut out, _data) = FakeOut::new();
            let syncs = Arc::clone(&out.hooks.syncs);
            let block;
            let running;
            if run_no == 3 {
                // The last read slice of a descriptor-form asset: no poll follows it.
                rig.fs.add("assets/a", vec![3u8; 2 * MIB]);
                let (hook, b) = blocker(2);
                rig.fs.on_read(hook);
                block = b;
                rig.open_reply(Some(&job), out.tagged(&job));
                let (slot, token) = (Arc::clone(&rig.slot), job.clone());
                running = run(move || assets_core(&slot, &token, 0, 0, DOS, &entries(&[("assets/a", "a/1")])));
            } else {
                // The last slice's first write (a sealed chunk), after that slice's poll.
                let (hook, b) = blocker(2);
                out.hooks.on_write = Some(hook);
                block = b;
                rig.open_reply(Some(&job), out.tagged(&job));
                let (slot, token) = (Arc::clone(&rig.slot), job.clone());
                running = run(move || put_core(&slot, &token, &vec![1u8; 2 * MIB]));
            }
            block.wait_entered();
            let stop = if stopper == "boot" {
                boot_core(&rig.slot)
            } else {
                abort_core(&rig.slot, &job)
            };
            assert!(stop.get("stopping").is_some() || stop["disposed"] == json!("pending"), "{stop}");
            block.release();
            assert_eq!(reply_of(&running), json!({ "cancelled": true }));
            assert_eq!(rig.slot.state_name(), "empty");
            assert_wiped(&job);
            assert_eq!(rig.finish(&job), json!({ "error": "noJob" }));
            assert_eq!(syncs.load(Ordering::SeqCst), 0);
        }
    }

    #[test]
    fn r12b_run4_a_stop_during_an_open_ends_cancelled_for_keyed_and_plain_openers() {
        for keyed in [true, false] {
            let rig = Rig::new();
            let job = if keyed { Some(rig.begin(64)) } else { None };
            let (entered_tx, entered_rx) = mpsc::channel::<()>();
            let (release_tx, release_rx) = mpsc::channel::<()>();
            let (slot, fs, token) = (Arc::clone(&rig.slot), Arc::clone(&rig.fs), job.clone());
            let (out, _data) = FakeOut::new();
            let tagged = match &job {
                Some(job) => out.tagged(job),
                None => out,
            };
            let running = run(move || {
                open_uri_with(&slot, SAF_URI, OWN, &ctx(), token.as_deref(), Path::new("/app"), fs as Arc<dyn ExportFs>, move |_t, _c| {
                    entered_tx.send(()).unwrap();
                    release_rx.recv_timeout(TIMEOUT).expect("released");
                    Ok(Box::new(tagged) as Box<dyn OutFile>)
                })
            });
            entered_rx.recv_timeout(TIMEOUT).expect("the opener is inside the provider open");
            let slot = Arc::clone(&rig.slot);
            assert_eq!(quick_reply_of(&run(move || boot_core(&slot))), json!({ "disposed": "pending" }));
            assert_eq!(rig.begin_reply(64), refused("pending", "none"));
            release_tx.send(()).unwrap();
            assert_eq!(reply_of(&running), json!({ "cancelled": true }));
            assert_eq!(rig.slot.state_name(), "empty");
            if let Some(job) = &job {
                assert_wiped(job);
            }
        }
    }

    #[test]
    fn r12c_a_stop_reaches_only_a_job_that_existed_when_it_landed() {
        // Run 1: an idle job aborted; the next job runs to the end.
        let rig = Rig::new();
        let (first, _data) = rig.keyed(64);
        assert_eq!(abort_core(&rig.slot, &first)["file"], json!("kept"));
        let (second, _data) = rig.keyed(64);
        assert_eq!(rig.put(&second, b"abc")["ok"], json!(true));
        assert_eq!(rig.finish(&second)["ok"], json!(true));

        // Run 2: a busy job marked and disposed at hand-back; the next job is not marked.
        let rig = Rig::new();
        let first = rig.begin(MIB as u64);
        let (mut out, _data) = FakeOut::new();
        let (hook, block) = blocker(2);
        out.hooks.on_write = Some(hook);
        rig.open_reply(Some(&first), out);
        let (slot, token) = (Arc::clone(&rig.slot), first.clone());
        let running = run(move || put_core(&slot, &token, &vec![1u8; 2 * MIB]));
        block.wait_entered();
        boot_core(&rig.slot);
        block.release();
        assert_eq!(reply_of(&running), json!({ "cancelled": true }));
        let (second, _data) = rig.keyed(64);
        assert_eq!(rig.put(&second, b"abc")["ok"], json!(true));
        assert_eq!(rig.finish(&second)["ok"], json!(true));

        // Run 3: a stale token's abort changes nothing while another job is busy.
        let rig = Rig::new();
        let (stale, _data) = rig.keyed(64);
        abort_core(&rig.slot, &stale);
        let job = rig.begin(MIB as u64);
        let (mut out, _data) = FakeOut::new();
        let (hook, block) = blocker(2);
        out.hooks.on_write = Some(hook);
        rig.open_reply(Some(&job), out);
        let (slot, token) = (Arc::clone(&rig.slot), job.clone());
        let running = run(move || put_core(&slot, &token, &vec![1u8; 2 * MIB]));
        block.wait_entered();
        assert_eq!(abort_core(&rig.slot, &stale), json!({ "ok": true, "file": "untouched" }));
        block.release();
        assert_eq!(reply_of(&running)["ok"], json!(true));
        assert_eq!(rig.slot.state_name(), "idle");
    }

    #[test]
    fn r12d_a_job_drops_after_the_unlock_so_begin_never_waits_for_a_close() {
        for run_no in 1..=3 {
            let rig = Rig::new();
            let job = rig.begin(MIB as u64);
            let (mut out, _data) = FakeOut::new();
            let (dropping_tx, dropping_rx) = mpsc::channel::<()>();
            let (resume_tx, resume_rx) = mpsc::channel::<()>();
            out.hooks.on_drop = Some(Box::new(move || {
                dropping_tx.send(()).unwrap();
                let _ = resume_rx.recv_timeout(TIMEOUT);
            }));
            let mut put_block = None;
            if run_no == 2 {
                let (hook, block) = blocker(2);
                out.hooks.on_write = Some(hook);
                put_block = Some(block);
            }
            rig.open_reply(Some(&job), out);
            let slot = Arc::clone(&rig.slot);
            let token = job.clone();
            let disposing = match run_no {
                1 => run(move || boot_core(&slot)),
                2 => run(move || put_core(&slot, &token, &vec![1u8; 2 * MIB])),
                _ => run(move || finish_core(&slot, &token)),
            };
            if let Some(block) = &put_block {
                block.wait_entered();
                boot_core(&rig.slot);
                block.release();
            }
            dropping_rx.recv_timeout(TIMEOUT).expect("the output is closing");
            // The close is blocked; the slot is already Empty and a new job begins.
            let slot = Arc::clone(&rig.slot);
            let key = b64(&hexb(KEY_HEX));
            let header = b64(&hexb(HEADER_HEX));
            let began = quick_reply_of(&run(move || begin_core(&slot, &ctx(), &key, &header, 64)));
            assert_eq!(began["ok"], json!(true), "run {run_no}: {began}");
            resume_tx.send(()).unwrap();
            let _ = reply_of(&disposing);
        }
    }

    // -----------------------------------------------------------------------
    // R13: panic release
    // -----------------------------------------------------------------------

    #[test]
    fn r13_a_panicking_write_releases_the_slot_and_wipes_the_key() {
        let rig = Rig::new();
        let job = rig.begin(64);
        let (mut out, _data) = FakeOut::new();
        out.hooks.panic_on_write = Some(1);
        rig.open_reply(Some(&job), out);
        assert_eq!(rig.put(&job, &plaintext(10)), json!({ "error": "internal" }));
        assert_eq!(rig.slot.state_name(), "empty");
        assert_wiped(&job);
        assert_eq!(rig.begin_reply(64)["ok"], json!(true));
    }

    #[test]
    fn r13_a_panicking_opener_releases_the_slot_and_wipes_the_key() {
        for keyed in [true, false] {
            let rig = Rig::new();
            let job = if keyed { Some(rig.begin(64)) } else { None };
            let fs: Arc<dyn ExportFs> = Arc::clone(&rig.fs) as Arc<dyn ExportFs>;
            let reply = open_uri_with(&rig.slot, SAF_URI, OWN, &ctx(), job.as_deref(), Path::new("/app"), fs, |_t, _c| {
                panic!("the provider open panics")
            });
            assert_eq!(reply, json!({ "error": "internal" }));
            assert_eq!(rig.slot.state_name(), "empty");
            if let Some(job) = &job {
                assert_wiped(job);
            }
            assert_eq!(rig.begin_reply(64)["ok"], json!(true));
        }
    }

    #[test]
    fn r13_a_panicking_asset_read_releases_the_slot_and_wipes_the_key() {
        let rig = Rig::new();
        rig.fs.add("assets/a", vec![1u8; 100]);
        let (job, _data) = rig.keyed(64);
        rig.fs.on_read(Arc::new(|_| panic!("the asset read panics")));
        assert_eq!(rig.assets(&job, 0, 1000, &[("assets/a", "a/1")]), json!({ "error": "internal" }));
        assert_eq!(rig.slot.state_name(), "empty");
        assert_wiped(&job);
        assert_eq!(rig.begin_reply(64)["ok"], json!(true));
    }

    // -----------------------------------------------------------------------
    // The desktop arm: path opener, raw put (T1d, R10)
    // -----------------------------------------------------------------------

    fn fake_root() -> PathBuf {
        PathBuf::from(if cfg!(windows) { r"C:\fake" } else { "/fake" })
    }

    /// A rig whose fake file system has the folders a path opener walks.
    struct PathRig {
        rig: Rig,
        out_dir: PathBuf,
        protected: PathBuf,
    }

    impl PathRig {
        fn new() -> PathRig {
            let rig = Rig::new();
            let out_dir = fake_root().join("out");
            let protected = fake_root().join("protected");
            rig.fs.dirs(&out_dir);
            rig.fs.dirs(&protected);
            rig.fs.dirs(Path::new("/app"));
            PathRig { rig, out_dir, protected }
        }

        fn target(&self, name: &str) -> PathBuf {
            self.out_dir.join(name)
        }

        fn open_as(&self, ctx: &Ctx, job: Option<&str>, path: &str, roots: &[PathBuf], scope: impl Fn(&Path) -> bool) -> Value {
            let fs: Arc<dyn ExportFs> = Arc::clone(&self.rig.fs) as Arc<dyn ExportFs>;
            open_path_with(&self.rig.slot, path, ctx, job, Path::new("/app"), roots, scope, fs)
        }

        fn open_scoped(&self, job: Option<&str>, path: &str, scope: impl Fn(&Path) -> bool) -> Value {
            self.open_as(&ctx(), job, path, std::slice::from_ref(&self.protected), scope)
        }

        fn open(&self, job: Option<&str>, path: &str) -> Value {
            self.open_scoped(job, path, |_| true)
        }
    }

    /// The same sequence the page sends: a prefix, a batch of two assets (one per form), a suffix, `finish`.
    fn drive_job(rig: &Rig, job: &str) -> Value {
        assert_eq!(rig.put(job, b"PREFIX")["ok"], json!(true));
        let reply = rig.assets(job, 6, 4, &[("assets/k1", "a/k1"), ("assets/k2", "a/k2")]);
        assert_eq!(reply["ok"], json!(true), "{reply}");
        assert_eq!(reply["entries"][0]["form"], json!("descriptor"));
        assert_eq!(reply["entries"][1]["form"], json!("local"));
        assert_eq!(rig.put(job, b"SUFFIX")["ok"], json!(true));
        rig.finish(job)
    }

    #[test]
    fn t1d_a_path_job_writes_the_bytes_the_uri_job_writes() {
        for keyed in [false, true] {
            let reference = {
                let rig = Rig::new();
                rig.fs.add("assets/k1", b"hello".to_vec());
                rig.fs.add("assets/k2", b"abc".to_vec());
                let (job, data) = if keyed { rig.keyed(64) } else { rig.plain() };
                assert_eq!(drive_job(&rig, &job)["ok"], json!(true));
                bytes_of(&data)
            };
            let desk = PathRig::new();
            desk.rig.fs.add("assets/k1", b"hello".to_vec());
            desk.rig.fs.add("assets/k2", b"abc".to_vec());
            let job = if keyed { Some(desk.rig.begin(64)) } else { None };
            let (out, data) = FakeOut::new();
            desk.rig.fs.hand_out(match &job {
                Some(job) => out.tagged(job),
                None => out,
            });
            let target = desk.target("backup.rtb");
            let opened = desk.open(job.as_deref(), target.to_str().unwrap());
            assert_eq!(opened["ok"], json!(true), "{opened}");
            assert!(desk.rig.fs.has_node(&target));
            let job = opened["job"].as_str().unwrap().to_string();
            let finished = drive_job(&desk.rig, &job);
            assert_eq!(finished["ok"], json!(true), "{finished}");
            assert!(finished.get("reopen").is_none() && finished.get("reopenSize").is_none());
            assert_eq!(bytes_of(&data), reference, "keyed {keyed}");
            assert_eq!(desk.rig.slot.state_name(), "empty");
        }
    }

    #[test]
    fn r10_the_path_rules_refuse_with_touched_none_and_never_open_the_output() {
        // `(path, reason, refused after the swap)`: the text rules answer before the swap and leave the idle job alone.
        let desk = PathRig::new();
        let good = desk.target("x.rtb");
        let good_text = good.to_str().unwrap().to_string();
        let a_dir = desk.target("a-dir");
        desk.rig.fs.set_node(&a_dir, Kind::Dir);
        let a_link = desk.target("a-link");
        desk.rig.fs.set_node(&a_link, Kind::Link);
        let cases: Vec<(String, &str, bool)> = vec![
            (String::new(), "empty", false),
            ("relative/x.rtb".to_string(), "not absolute", false),
            (format!("{good_text}\0x"), "contains NUL", false),
            ("a".repeat(crate::native_paths::MAX_PATH_BYTES + 1), "too long", false),
            (a_dir.to_str().unwrap().to_string(), "notFile", true),
            (a_link.to_str().unwrap().to_string(), "link", true),
        ];
        for (path, reason, after_swap) in cases {
            let job = desk.rig.begin(64);
            assert_eq!(desk.open(Some(&job), &path), refused(reason, "none"), "{reason}");
            assert_eq!(desk.rig.slot.state_name(), if after_swap { "empty" } else { "idle" }, "{reason}");
            if after_swap {
                assert_wiped(&job);
            } else {
                abort_core(&desk.rig.slot, &job);
            }
        }
        // Scope, and the canonical form checked against scope too.
        let job = desk.rig.begin(64);
        assert_eq!(desk.open_scoped(Some(&job), &good_text, |_| false), refused("scope", "none"));
        let elsewhere = fake_root().join("elsewhere");
        desk.rig.fs.dirs(&elsewhere);
        desk.rig.fs.set_canonical(&desk.out_dir, &elsewhere);
        let job = desk.rig.begin(64);
        let inside = desk.out_dir.clone();
        assert_eq!(desk.open_scoped(Some(&job), &good_text, move |p| p.starts_with(&inside)), refused("scope", "none"));
        // An output under an app root.
        let job = desk.rig.begin(64);
        let protect = [fake_root().join("elsewhere")];
        assert_eq!(desk.open_as(&ctx(), Some(&job), &good_text, &protect, |_| true), refused("appData", "none"));
        assert_eq!(desk.rig.slot.state_name(), "empty");
        assert_wiped(&job);
        assert_eq!(desk.rig.fs.out_opens(), 0);
        assert!(!desk.rig.fs.has_node(&good));
    }

    #[test]
    fn r10_a_failed_open_reports_what_it_touched_and_a_non_regular_handle_is_removed() {
        let desk = PathRig::new();
        desk.rig.fs.0.fail_open.store(true, Ordering::SeqCst);
        let fresh = desk.target("fresh.rtb");
        assert_eq!(desk.open(None, fresh.to_str().unwrap()), refused("open-failed", "none"));
        let old = desk.target("old.rtb");
        desk.rig.fs.set_node(&old, Kind::File);
        assert_eq!(desk.open(None, old.to_str().unwrap()), refused("open-failed", "kept"));
        assert_eq!(desk.rig.slot.state_name(), "empty");
        desk.rig.fs.0.fail_open.store(false, Ordering::SeqCst);
        let (mut out, _data) = FakeOut::new();
        out.hooks.kind = Kind::Other;
        desk.rig.fs.hand_out(out);
        assert_eq!(desk.open(None, fresh.to_str().unwrap()), refused("notFile", "removed"));
        assert_eq!(desk.rig.fs.removed(), vec![fresh.clone()]);
        assert!(!desk.rig.fs.has_node(&fresh));
        assert_eq!(desk.rig.slot.state_name(), "empty");
    }

    #[test]
    fn r10_busy_other_slots_refuse_the_path_opener_and_change_nothing() {
        for busy in [Ctx { export_busy: true, ..ctx() }, Ctx { import_held: true, ..ctx() }] {
            let reason = if busy.export_busy { "exportBusy" } else { "busy" };
            for keyed in [true, false] {
                let desk = PathRig::new();
                let job = desk.rig.begin(64);
                let target = desk.target("busy.rtb");
                let reply = desk.open_as(
                    &busy,
                    if keyed { Some(job.as_str()) } else { None },
                    target.to_str().unwrap(),
                    std::slice::from_ref(&desk.protected),
                    |_| true,
                );
                assert_eq!(reply, refused(reason, "none"));
                assert_eq!(desk.rig.slot.state_name(), "idle");
                assert_eq!(desk.rig.fs.out_opens(), 0);
                let (out, _data) = FakeOut::new();
                desk.rig.fs.hand_out(out);
                assert_eq!(desk.open(Some(&job), target.to_str().unwrap())["ok"], json!(true));
            }
        }
    }

    #[test]
    fn a_path_open_names_a_job_that_is_gone_or_already_open() {
        let desk = PathRig::new();
        let target = desk.target("again.rtb");
        let text = target.to_str().unwrap();
        let job = desk.rig.begin(64);
        abort_core(&desk.rig.slot, &job);
        assert_eq!(desk.open(Some(&job), text), refused("pending", "none"));
        let job = desk.rig.begin(64);
        let (out, _data) = FakeOut::new();
        desk.rig.fs.hand_out(out);
        assert_eq!(desk.open(Some(&job), text)["ok"], json!(true));
        assert_eq!(desk.open(Some(&job), text), refused("state", "none"));
        assert_eq!(desk.rig.slot.state_name(), "empty");
        assert_eq!(desk.rig.fs.out_opens(), 1);
    }

    #[test]
    fn r12b_run4_a_stop_during_a_path_open_ends_cancelled_for_keyed_and_plain_openers() {
        for keyed in [true, false] {
            let desk = PathRig::new();
            let job = if keyed { Some(desk.rig.begin(64)) } else { None };
            let (out, _data) = FakeOut::new();
            desk.rig.fs.hand_out(match &job {
                Some(job) => out.tagged(job),
                None => out,
            });
            let (entered_tx, entered_rx) = mpsc::channel::<()>();
            let (release_tx, release_rx) = mpsc::channel::<()>();
            let release_rx = Mutex::new(release_rx);
            let (slot, fs, token) = (Arc::clone(&desk.rig.slot), Arc::clone(&desk.rig.fs), job.clone());
            let text = desk.target("stopped.rtb").to_str().unwrap().to_string();
            let roots = vec![desk.protected.clone()];
            let running = run(move || {
                let blocked_once = AtomicBool::new(false);
                open_path_with(
                    &slot,
                    &text,
                    &ctx(),
                    token.as_deref(),
                    Path::new("/app"),
                    &roots,
                    move |_| {
                        if !blocked_once.swap(true, Ordering::SeqCst) {
                            entered_tx.send(()).unwrap();
                            lock_cell(&release_rx).recv_timeout(TIMEOUT).expect("released");
                        }
                        true
                    },
                    fs as Arc<dyn ExportFs>,
                )
            });
            entered_rx.recv_timeout(TIMEOUT).expect("the opener is inside the path checks");
            let slot = Arc::clone(&desk.rig.slot);
            assert_eq!(quick_reply_of(&run(move || boot_core(&slot))), json!({ "disposed": "pending" }));
            assert_eq!(desk.rig.begin_reply(64), refused("pending", "none"));
            release_tx.send(()).unwrap();
            assert_eq!(reply_of(&running), json!({ "cancelled": true }));
            assert_eq!(desk.rig.slot.state_name(), "empty");
            if let Some(job) = &job {
                assert_wiped(job);
            }
        }
    }

    #[test]
    fn r13_a_panicking_path_opener_releases_the_slot_and_wipes_the_key() {
        for keyed in [true, false] {
            let desk = PathRig::new();
            let job = if keyed { Some(desk.rig.begin(64)) } else { None };
            let target = desk.target("panic.rtb");
            let reply = desk.open_scoped(job.as_deref(), target.to_str().unwrap(), |_| panic!("the path check panics"));
            assert_eq!(reply, json!({ "error": "internal" }));
            assert_eq!(desk.rig.slot.state_name(), "empty");
            if let Some(job) = &job {
                assert_wiped(job);
            }
            assert_eq!(desk.rig.begin_reply(64)["ok"], json!(true));
        }
    }

    #[test]
    fn put_raw_takes_the_bytes_from_a_raw_body_and_the_job_from_its_header() {
        let mut headers = tauri::http::HeaderMap::new();
        let raw = tauri::ipc::InvokeBody::Raw(vec![1, 2, 3]);
        assert!(raw_put_args(&headers, &raw).unwrap_err().starts_with("malformed:"));
        headers.insert(JOB_HEADER, "00000000000000ab".parse().unwrap());
        let (job, bytes) = raw_put_args(&headers, &raw).unwrap();
        assert_eq!((job.as_str(), bytes), ("00000000000000ab", &[1u8, 2, 3][..]));
        let json_body = tauri::ipc::InvokeBody::Json(json!([1, 2, 3]));
        assert!(raw_put_args(&headers, &json_body).unwrap_err().starts_with("not-raw:"));
        // The token then reaches `put_core` as the base64 command's token does.
        let desk = PathRig::new();
        let (out, data) = FakeOut::new();
        desk.rig.fs.hand_out(out);
        let opened = desk.open(None, desk.target("raw.rtb").to_str().unwrap());
        let mut headers = tauri::http::HeaderMap::new();
        headers.insert(JOB_HEADER, opened["job"].as_str().unwrap().parse().unwrap());
        let (token, bytes) = raw_put_args(&headers, &raw).unwrap();
        assert_eq!(put_core(&desk.rig.slot, &token, bytes)["ok"], json!(true));
        assert_eq!(bytes_of(&data), vec![1, 2, 3]);
    }

    #[test]
    fn the_live_context_accepts_this_build() {
        assert!(Ctx::live().platform_ok);
    }

    // -----------------------------------------------------------------------
    // R9: the cross-language fixture (the page route's bytes), generated by rtbNativeVectors.test.ts
    // -----------------------------------------------------------------------

    /// The committed fixture is the page route's own output (a failure here after a TypeScript change means the fixture was
    /// regenerated: this test then decides whether the native job still produces the page route's bytes).
    #[test]
    fn r9_native_job_reproduces_the_page_route_fixture() {
        let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("../src/ts/drive/tests/rtbGoldens/native-rtb/vectors.json");
        let text = std::fs::read_to_string(&path).unwrap_or_else(|e| panic!("the fixture is missing: {e}"));
        let fixture: Value = serde_json::from_str(&text).unwrap();
        let export = &fixture["export"];
        let text_of = |name: &str| export[name].as_str().unwrap_or_else(|| panic!("fixture field {name}")).to_string();
        let dos = Dos { time: export["dos"]["time"].as_u64().unwrap() as u16, date: export["dos"]["date"].as_u64().unwrap() as u16 };
        let chunk = export["chunkSize"].as_u64().unwrap();
        let limit = export["bufferLimit"].as_u64().unwrap();
        let prefix = hexb(&text_of("prefixHex"));
        let suffix = hexb(&text_of("suffixHex"));
        let mut list = Vec::new();
        for asset in export["assets"].as_array().unwrap() {
            list.push((asset["key"].as_str().unwrap().to_string(), asset["name"].as_str().unwrap().to_string()));
        }
        for sealed in [false, true] {
            let rig = Rig::new();
            for asset in export["assets"].as_array().unwrap() {
                rig.fs.add(asset["key"].as_str().unwrap(), hexb(asset["bodyHex"].as_str().unwrap()));
            }
            let (job, data) = if sealed {
                let job = begin_core(&rig.slot, &ctx(), &b64(&hexb(&text_of("keyHex"))), &b64(&hexb(&text_of("headerHex"))), chunk)["job"]
                    .as_str()
                    .unwrap()
                    .to_string();
                let (out, data) = FakeOut::new();
                rig.open_reply(Some(&job), out);
                (job, data)
            } else {
                rig.plain()
            };
            for piece in prefix.chunks(5) {
                assert_eq!(rig.put(&job, piece)["ok"], json!(true));
            }
            let mut batch: Vec<(String, String)> = list.clone();
            batch.push((text_of("missingKey"), "a/missing".to_string()));
            let refs: Vec<(&str, &str)> = batch.iter().map(|(k, n)| (k.as_str(), n.as_str())).collect();
            let reply = assets_core(&rig.slot, &job, export["plainStart"].as_u64().unwrap(), limit, dos, &entries(&refs));
            assert_eq!(reply["ok"], json!(true), "{reply}");
            assert_eq!(rig.put(&job, &suffix)["ok"], json!(true));
            rig.finish(&job);
            let digest = sha_hex(&bytes_of(&data));
            assert_eq!(digest, text_of(if sealed { "sealedSha256" } else { "plainSha256" }));
        }
    }
}
