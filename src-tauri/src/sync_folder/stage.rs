//! The stage of a pull (#410): verified copies of folder envelopes under
//! `<app_local_data>/sync-stage/<folderId>/<snapId>/<oidText>.rss`, device-local and never part
//! of a `.bin`, `.rtb` or store export.
//!
//! A stage file is a 32-byte header (`RTSS`, `v u16 = 1`, kind `u8`, `0`, chunk size `u32`,
//! plaintext length `u64`, 12 zero bytes) followed by the folder's envelope bytes verbatim:
//! the salt, then the sealed chunks. The envelope header `H` the key derives from is rebuilt
//! from the stage header and the oid in the file name, as the pack index entry rebuilds it, so
//! a stage file opens under the same keys as the folder's copy and a changed header field
//! never opens. Plaintext never lands.
//!
//! The writer copies one chunk at a time: a range read, the chunk opened, the plaintext fed
//! to the oid hasher, the sealed bytes appended to a temp. Only a copy whose chunks all
//! authenticate and whose plaintext hashes to the oid is published: the temp is synced, an
//! existing final of the same oid is removed (publish never relies on rename over an
//! existing file), the temp is renamed into place and the directory is synced. A crash
//! between the remove and the rename leaves no final file, which counts as not staged.
//!
//! The paths are built only from parsed `Id26` and `Id32` values. Every error is a static
//! code; no reply carries a path or a file system message.

use std::fs::{self, File};
use std::io::{self, Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

use ring::aead::{Aad, LessSafeKey, Nonce, UnboundKey, AES_256_GCM};
use zeroize::Zeroizing;

use super::base::{BaseState, BaseStore};
use super::envelope::{
    check_chunk_size, chunk_count, chunk_nonce, obj_len, pack_chunk_span, Entry, Header, ObjKeys, MAX_OBJECT_KIND, SALT_LEN, TAG_LEN,
};
use super::ids::{Id32, OidHasher};
use super::keys::hkdf32;
use super::sink::{Id26, ObjName, SinkCode, SyncSink};
use crate::durable_write::{rename_with_retry, FileOps};

/// The directory under the app's local data that holds every folder's stages.
pub(crate) const STAGE_ROOT: &str = "sync-stage";
pub(crate) const STAGE_HEADER_BYTES: usize = 32;
const STAGE_MAGIC: [u8; 4] = *b"RTSS";
const STAGE_VERSION: u16 = 1;
const STAGE_EXT: &str = "rss";
/// The info of the object key, as `envelope.rs` derives it. The round trip with a real
/// `PackWriter` envelope in `tests_stage.rs` fails if the two ever differ.
const OBJ_INFO: &[u8] = b"RTS v1 obj";

pub(crate) fn folder_stage_dir(local: &Path, folder: &Id26) -> PathBuf {
    local.join(STAGE_ROOT).join(folder.as_str())
}

pub(crate) fn snap_stage_dir(local: &Path, folder: &Id26, snap: &Id26) -> PathBuf {
    folder_stage_dir(local, folder).join(snap.as_str())
}

pub(crate) fn stage_file_path(dir: &Path, oid: &Id32) -> PathBuf {
    dir.join(format!("{}.{STAGE_EXT}", oid.to_text()))
}

/// What the stage header records about the object.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct StageHead {
    pub(crate) kind: u8,
    pub(crate) chunk_size: u32,
    pub(crate) plain_len: u64,
}

pub(crate) fn encode_stage_header(head: &StageHead) -> [u8; STAGE_HEADER_BYTES] {
    let mut out = [0u8; STAGE_HEADER_BYTES];
    out[0..4].copy_from_slice(&STAGE_MAGIC);
    out[4..6].copy_from_slice(&STAGE_VERSION.to_le_bytes());
    out[6] = head.kind;
    // out[7] and out[20..32] are reserved and stay zero.
    out[8..12].copy_from_slice(&head.chunk_size.to_le_bytes());
    out[12..20].copy_from_slice(&head.plain_len.to_le_bytes());
    out
}

/// The header of a v1 stage file; `None` for anything else (another version, a kind that is
/// not an in-pack object kind, a chunk size out of range, a non-zero reserved byte, a short
/// slice). A file without such a header counts as not staged.
pub(crate) fn decode_stage_header(bytes: &[u8]) -> Option<StageHead> {
    if bytes.len() < STAGE_HEADER_BYTES || bytes[0..4] != STAGE_MAGIC {
        return None;
    }
    if u16::from_le_bytes([bytes[4], bytes[5]]) != STAGE_VERSION || bytes[7] != 0 || bytes[20..STAGE_HEADER_BYTES].iter().any(|b| *b != 0) {
        return None;
    }
    let kind = bytes[6];
    if !(1..=MAX_OBJECT_KIND).contains(&kind) {
        return None;
    }
    let chunk_size = u32::from_le_bytes(bytes[8..12].try_into().ok()?);
    let plain_len = u64::from_le_bytes(bytes[12..20].try_into().ok()?);
    let head = StageHead { kind, chunk_size, plain_len };
    entry_of(&head, &Id32([0; 32])).validate().ok()?;
    Some(head)
}

fn entry_of(head: &StageHead, oid: &Id32) -> Entry {
    Entry {
        oid: *oid,
        offset: 0,
        len: obj_len(head.plain_len, head.chunk_size),
        plain_len: head.plain_len,
        chunk_size: head.chunk_size,
        kind: head.kind,
    }
}

/// `K_obj` for the envelope `entry` describes whose salt is `salt`, as `envelope.rs` derives it.
fn chunk_key(keys: &ObjKeys, entry: &Entry, salt: &[u8; SALT_LEN]) -> Option<LessSafeKey> {
    check_chunk_size(entry.chunk_size).ok()?;
    let header = Header { kind: entry.kind, chunk_size: entry.chunk_size, plain_len: entry.plain_len, salt: *salt, id32: entry.oid }.encode();
    let k_obj = hkdf32(keys.enc, salt, &[OBJ_INFO, &header]);
    UnboundKey::new(&AES_256_GCM, &k_obj[..]).map(LessSafeKey::new).ok()
}

/// The plaintext of sealed chunk `index`, authenticated; `None` when it does not open.
fn open_chunk(key: &LessSafeKey, entry: &Entry, index: u64, sealed: &[u8]) -> Option<Zeroizing<Vec<u8>>> {
    let last = index + 1 == chunk_count(entry.plain_len, entry.chunk_size);
    let mut buf = Zeroizing::new(sealed.to_vec());
    let nonce = Nonce::assume_unique_for_key(chunk_nonce(index, last));
    let opened = key.open_in_place(nonce, Aad::empty(), &mut buf[..]).ok()?.len();
    buf.truncate(opened);
    Some(buf)
}

/// Why a copy into the stage failed.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum StageErr {
    /// The pack the entry names is not in the folder.
    Missing,
    /// The folder's envelope does not open, is shorter than its entry says, or does not hash
    /// to its oid.
    Damaged,
    /// The folder or the stage could not be read or written.
    Io,
    /// The session was revoked between two chunks.
    Revoked,
}

fn sink_err(code: SinkCode) -> StageErr {
    match code {
        SinkCode::NotFound => StageErr::Missing,
        SinkCode::PastEof => StageErr::Damaged,
        _ => StageErr::Io,
    }
}

/// One range of the pack, which must come back whole.
fn read_whole<S: SyncSink>(sink: &S, name: &ObjName, off: u64, len: u64) -> Result<Vec<u8>, StageErr> {
    let bytes = sink.read_range(name, off, len).map_err(|e| sink_err(e.code()))?;
    if bytes.len() as u64 == len {
        Ok(bytes)
    } else {
        Err(StageErr::Damaged)
    }
}

/// Reads `len` bytes of an envelope, starting `at` bytes into it, whole or not at all.
pub(crate) type EnvelopeRead<'a> = &'a mut dyn FnMut(u64, u64) -> Result<Vec<u8>, StageErr>;

/// Copies the envelope `entry` of `pack` into the stage directory `dir`: every chunk is
/// authenticated and the plaintext is hashed against `entry.oid` before anything is
/// published. An existing staged copy of the oid is replaced. A failure removes its temp and
/// leaves any earlier final file as it was only when the failure came before the publish.
pub(crate) fn stage_object<S: SyncSink, O: FileOps>(
    sink: &S,
    ops: &O,
    keys: &ObjKeys,
    dir: &Path,
    pack: &Id26,
    entry: &Entry,
    revoked: &dyn Fn() -> bool,
) -> Result<(), StageErr> {
    let name = ObjName::Pack(pack.clone());
    stage_envelope(ops, keys, dir, entry, revoked, &mut |at, len| read_whole(sink, &name, entry.offset + at, len))
}

/// As `stage_object`, over envelope bytes `read` supplies: a read of the pack for one object,
/// or a slice of a range already read for several.
pub(crate) fn stage_envelope<O: FileOps>(
    ops: &O,
    keys: &ObjKeys,
    dir: &Path,
    entry: &Entry,
    revoked: &dyn Fn() -> bool,
    read: EnvelopeRead<'_>,
) -> Result<(), StageErr> {
    entry.validate().map_err(|_| StageErr::Damaged)?;
    ops.create_dir_all(dir).map_err(|_| StageErr::Io)?;
    let temp = dir.join(ops.temp_name());
    let copied = copy_chunks(ops, keys, &temp, entry, revoked, read);
    let published = copied.and_then(|()| publish(ops, dir, &temp, &stage_file_path(dir, &entry.oid)));
    if published.is_err() {
        let _ = ops.remove(&temp);
    }
    published
}

fn copy_chunks<O: FileOps>(
    ops: &O,
    keys: &ObjKeys,
    temp: &Path,
    entry: &Entry,
    revoked: &dyn Fn() -> bool,
    read: EnvelopeRead<'_>,
) -> Result<(), StageErr> {
    let salt_bytes = read(0, SALT_LEN as u64)?;
    let mut salt = [0u8; SALT_LEN];
    salt.copy_from_slice(&salt_bytes);
    let key = chunk_key(keys, entry, &salt).ok_or(StageErr::Damaged)?;
    let head = StageHead { kind: entry.kind, chunk_size: entry.chunk_size, plain_len: entry.plain_len };
    let mut first = encode_stage_header(&head).to_vec();
    first.extend_from_slice(&salt);
    ops.create_synced(temp, &first).map_err(|_| StageErr::Io)?;
    let mut written = first.len() as u64;
    let mut hasher = OidHasher::new(keys.id, entry.kind);
    for index in 0..chunk_count(entry.plain_len, entry.chunk_size) {
        if revoked() {
            return Err(StageErr::Revoked);
        }
        let (at, len) = pack_chunk_span(entry, index).ok_or(StageErr::Damaged)?;
        let sealed = read(at, len)?;
        let plain = open_chunk(&key, entry, index, &sealed).ok_or(StageErr::Damaged)?;
        hasher.update(&plain);
        ops.append(temp, written, &sealed).map_err(|_| StageErr::Io)?;
        written += sealed.len() as u64;
    }
    let oid = hasher.finish();
    if oid.as_bytes().iter().zip(entry.oid.as_bytes()).fold(0u8, |diff, (a, b)| diff | (a ^ b)) != 0 {
        return Err(StageErr::Damaged);
    }
    Ok(())
}

/// The temp is synced, an existing final goes, the temp takes its name and the directory is
/// flushed. The reply of the caller follows the flush.
fn publish<O: FileOps>(ops: &O, dir: &Path, temp: &Path, final_path: &Path) -> Result<(), StageErr> {
    ops.sync_file(temp).map_err(|_| StageErr::Io)?;
    match ops.remove(final_path) {
        Ok(()) => {}
        Err(e) if e.kind() == io::ErrorKind::NotFound => {}
        Err(_) => return Err(StageErr::Io),
    }
    rename_with_retry(ops, temp, final_path).map_err(|_| StageErr::Io)?;
    // The rename happened; a failed flush only leaves it less durable, as the base record's
    // directory flush does.
    let _ = ops.sync_dir(dir);
    Ok(())
}

/// Why a read of a staged chunk failed.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum StageReadErr {
    /// No stage file, or one whose header is not a v1 stage header.
    Missing,
    /// The chunk does not open, the file ends inside it, or the chunk is past the last.
    Damaged,
    /// The file could not be read.
    Io,
}

fn io_err(error: &io::Error) -> StageReadErr {
    match error.kind() {
        io::ErrorKind::NotFound => StageReadErr::Missing,
        io::ErrorKind::UnexpectedEof => StageReadErr::Damaged,
        _ => StageReadErr::Io,
    }
}

/// The authenticated plaintext of chunk `index` of the staged copy of `oid` in `dir`. It
/// records nothing in `bad`: a stage file is no folder location.
pub(crate) fn stage_read_chunk(keys: &ObjKeys, dir: &Path, oid: &Id32, index: u64) -> Result<Vec<u8>, StageReadErr> {
    let mut file = File::open(stage_file_path(dir, oid)).map_err(|e| io_err(&e))?;
    let mut head_bytes = [0u8; STAGE_HEADER_BYTES];
    match file.read_exact(&mut head_bytes) {
        Ok(()) => {}
        Err(e) if e.kind() == io::ErrorKind::UnexpectedEof => return Err(StageReadErr::Missing),
        Err(e) => return Err(io_err(&e)),
    }
    let head = decode_stage_header(&head_bytes).ok_or(StageReadErr::Missing)?;
    let entry = entry_of(&head, oid);
    let (at, len) = pack_chunk_span(&entry, index).ok_or(StageReadErr::Damaged)?;
    let mut salt = [0u8; SALT_LEN];
    file.read_exact(&mut salt).map_err(|e| io_err(&e))?;
    file.seek(SeekFrom::Start(STAGE_HEADER_BYTES as u64 + at)).map_err(|e| io_err(&e))?;
    let mut sealed = vec![0u8; len as usize];
    file.read_exact(&mut sealed).map_err(|e| io_err(&e))?;
    let key = chunk_key(keys, &entry, &salt).ok_or(StageReadErr::Damaged)?;
    let plain = open_chunk(&key, &entry, index, &sealed).ok_or(StageReadErr::Damaged)?;
    debug_assert_eq!(plain.len() as u64 + TAG_LEN as u64, len);
    Ok(plain.to_vec())
}

/// The plaintext length the stage header of the staged copy of `oid` in `dir` records. Only the
/// header is read: a chunk that does not open leaves the length readable, and a read of that
/// chunk answers damaged. `Missing` for no file or one without a v1 header.
pub(crate) fn stage_plain_len(dir: &Path, oid: &Id32) -> Result<u64, StageReadErr> {
    let mut file = File::open(stage_file_path(dir, oid)).map_err(|e| io_err(&e))?;
    let mut head_bytes = [0u8; STAGE_HEADER_BYTES];
    match file.read_exact(&mut head_bytes) {
        Ok(()) => {}
        Err(e) if e.kind() == io::ErrorKind::UnexpectedEof => return Err(StageReadErr::Missing),
        Err(e) => return Err(io_err(&e)),
    }
    decode_stage_header(&head_bytes).map(|head| head.plain_len).ok_or(StageReadErr::Missing)
}

/// N9: deletes the stage directories of `folder` that no pull pending of the record names.
/// It runs only over a missing or parsed v1 record: any other state deletes nothing. A stage
/// root that cannot be listed, or a directory that fails to delete, is not counted and the
/// call goes on; the directory is tried again at the next run. Answers how many went.
pub(crate) fn cleanup_stages(local: &Path, folder: &Id26, state: &BaseState) -> usize {
    let keep = match state {
        BaseState::Missing => None,
        BaseState::Ok(file) => file.pull_snap(),
        _ => return 0,
    };
    let Ok(entries) = fs::read_dir(folder_stage_dir(local, folder)) else {
        return 0;
    };
    let mut removed = 0;
    for entry in entries.flatten() {
        let named = keep.as_ref().is_some_and(|snap| entry.file_name().to_str() == Some(snap.as_str()));
        let is_dir = entry.file_type().is_ok_and(|kind| kind.is_dir());
        if !named && is_dir && fs::remove_dir_all(entry.path()).is_ok() {
            removed += 1;
        }
    }
    removed
}

/// N9 for the folders this PC no longer binds: each stage folder directory under
/// `<local>/sync-stage` other than `bound` goes by its own folder's record, through
/// `cleanup_stages`, so a kept pull pending keeps its snapshot. The folder directory itself is
/// removed only when it is empty and its record is missing or a parsed v1 one. Entries that are
/// not directories (links included), names that are not an `Id26`, and everything under a record
/// that is damaged, newer or unreadable stay. Answers how many stage directories went.
pub(crate) fn cleanup_other_stages<O: FileOps>(ops: &O, local: &Path, bound: &Id26) -> usize {
    let Ok(entries) = fs::read_dir(local.join(STAGE_ROOT)) else {
        return 0;
    };
    let folders: Vec<Id26> = entries
        .flatten()
        .filter(|entry| entry.file_type().is_ok_and(|kind| kind.is_dir()))
        .filter_map(|entry| entry.file_name().to_str().and_then(Id26::parse))
        .filter(|folder| folder != bound)
        .collect();
    let mut removed = 0;
    for folder in folders {
        let state = BaseStore::new(local, &folder).read(ops);
        removed += cleanup_stages(local, &folder, &state);
        if matches!(state, BaseState::Missing | BaseState::Ok(_)) {
            // Non-recursive: it succeeds only over an empty directory.
            let _ = fs::remove_dir(folder_stage_dir(local, &folder));
        }
    }
    removed
}

/// Makes the stage directory of one snapshot and flushes the directories above it, so that a
/// stage file's publish is reachable after a crash: the folder directory, `sync-stage` and `local`
/// are flushed in that order, after the creation. A failed flush leaves it less durable and is
/// ignored, as `publish` ignores one; a failed creation is `Io`.
pub(crate) fn ensure_stage_dir<O: FileOps>(ops: &O, local: &Path, folder: &Id26, snap: &Id26) -> Result<(), StageErr> {
    ops.create_dir_all(&snap_stage_dir(local, folder, snap)).map_err(|_| StageErr::Io)?;
    for dir in [folder_stage_dir(local, folder), local.join(STAGE_ROOT), local.to_path_buf()] {
        let _ = ops.sync_dir(&dir);
    }
    Ok(())
}

/// Deletes the stage directory of one snapshot. Answers whether it was there and went.
pub(crate) fn remove_stage(local: &Path, folder: &Id26, snap: &Id26) -> bool {
    fs::remove_dir_all(snap_stage_dir(local, folder, snap)).is_ok()
}
