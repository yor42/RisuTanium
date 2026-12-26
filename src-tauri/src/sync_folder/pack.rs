//! Packs and pack indexes of the sync folder (#410).
//!
//! - `.rtp`: sealed in-pack envelopes back to back from offset 0, with no header.
//! - `.rti` (kind 9): a self-describing envelope whose plaintext is a 48-byte header
//!   `v u16 | 0 u16 | packId[26] | 0[2] | packLen u64 | count u32 | 0 u32` and then
//!   `count` entries of 64 bytes `oid[32] | offset u64 | len u64 | plainLen u64 |
//!   chunkSize u32 | kind u8 | 0[3]`.
//! - A **complete pair** has both files, an index that authenticates under the id its
//!   name implies, that names this pack, with `.rtp` exactly `packLen` long and every
//!   entry contiguous from offset 0, `len == objLen`, no oid twice.
//!
//! Format code reaches storage only through `SyncSink`.

// The first non-test caller is a later stage.
#![cfg_attr(not(test), allow(dead_code))]

use std::collections::HashSet;
use std::marker::PhantomData;
use std::ops::Deref;

use super::envelope::{
    self, damaged, newer, open_self, Class, Entry, EnvErr, IdSpec, ObjKeys, SealErr, SealSpec, Sealer, Verified, HEADER_LEN,
    KIND_INDEX,
};
use super::ids::{index_id32, Id32, ID32_LEN};
use super::sink::{put_file, Id26, ObjName, SinkCode, SinkError, SyncSink, READ_RANGE_CAP};

pub(crate) const INDEX_VERSION: u16 = 1;
pub(crate) const INDEX_HEADER_LEN: usize = 48;
pub(crate) const ENTRY_LEN: usize = 64;
/// The plaintext of an index is capped at 16 MiB, which bounds its entry count.
pub(crate) const MAX_ENTRIES: usize = (envelope::INDEX_PLAIN_CAP as usize - INDEX_HEADER_LEN) / ENTRY_LEN;
/// The entry count a format reader accepts.
pub(crate) const COUNT_CAP: u32 = 1 << 20;

/// What a sealed `.rti` records.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct PackIndex {
    pub(crate) pack_id: Id26,
    pub(crate) pack_len: u64,
    pub(crate) entries: Vec<Entry>,
}

impl PackIndex {
    pub(crate) fn encode(&self) -> Vec<u8> {
        let mut out = Vec::with_capacity(INDEX_HEADER_LEN + ENTRY_LEN * self.entries.len());
        out.extend_from_slice(&INDEX_VERSION.to_le_bytes());
        out.extend_from_slice(&[0u8; 2]);
        out.extend_from_slice(self.pack_id.as_str().as_bytes());
        out.extend_from_slice(&[0u8; 2]);
        out.extend_from_slice(&self.pack_len.to_le_bytes());
        out.extend_from_slice(&(self.entries.len() as u32).to_le_bytes());
        out.extend_from_slice(&[0u8; 4]);
        for entry in &self.entries {
            out.extend_from_slice(entry.oid.as_bytes());
            out.extend_from_slice(&entry.offset.to_le_bytes());
            out.extend_from_slice(&entry.len.to_le_bytes());
            out.extend_from_slice(&entry.plain_len.to_le_bytes());
            out.extend_from_slice(&entry.chunk_size.to_le_bytes());
            out.push(entry.kind);
            out.extend_from_slice(&[0u8; 3]);
        }
        out
    }

    /// Parses the plaintext of an index and applies the layout rules: count 1 to 2^20,
    /// sorted by offset, first offset 0, contiguous, the last ending at `packLen`,
    /// `len == objLen`, no duplicate oid.
    pub(crate) fn parse(plain: &[u8]) -> Result<PackIndex, EnvErr> {
        if plain.len() < INDEX_HEADER_LEN {
            return Err(damaged("index-short"));
        }
        match u16::from_le_bytes([plain[0], plain[1]]) {
            0 => return Err(damaged("index-version")),
            1 => {}
            _ => return Err(newer("index-version")),
        }
        let pack_text = std::str::from_utf8(&plain[4..30]).map_err(|_| damaged("index-pack-id"))?;
        let pack_id = Id26::parse(pack_text).ok_or(damaged("index-pack-id"))?;
        let pack_len = u64::from_le_bytes(plain[32..40].try_into().expect("8 bytes"));
        let count = u32::from_le_bytes(plain[40..44].try_into().expect("4 bytes"));
        if plain[2..4] != [0, 0] || plain[30..32] != [0, 0] || plain[44..48] != [0, 0, 0, 0] {
            return Err(newer("index-reserved"));
        }
        if count == 0 {
            return Err(damaged("index-count"));
        }
        if count > COUNT_CAP {
            return Err(newer("index-count"));
        }
        if plain.len() != INDEX_HEADER_LEN + ENTRY_LEN * count as usize {
            return Err(damaged("index-size"));
        }
        let mut entries = Vec::with_capacity(count as usize);
        let mut seen: HashSet<Id32> = HashSet::with_capacity(count as usize);
        let mut next = 0u64;
        for raw in plain[INDEX_HEADER_LEN..].chunks_exact(ENTRY_LEN) {
            let mut oid = [0u8; ID32_LEN];
            oid.copy_from_slice(&raw[..32]);
            if raw[61..64] != [0, 0, 0] {
                return Err(newer("entry-reserved"));
            }
            let entry = Entry {
                oid: Id32(oid),
                offset: u64::from_le_bytes(raw[32..40].try_into().expect("8 bytes")),
                len: u64::from_le_bytes(raw[40..48].try_into().expect("8 bytes")),
                plain_len: u64::from_le_bytes(raw[48..56].try_into().expect("8 bytes")),
                chunk_size: u32::from_le_bytes(raw[56..60].try_into().expect("4 bytes")),
                kind: raw[60],
            };
            entry.validate()?;
            if entry.offset != next {
                return Err(damaged("entry-offset"));
            }
            next = next.checked_add(entry.len).ok_or(damaged("entry-offset"))?;
            if !seen.insert(entry.oid) {
                return Err(damaged("entry-duplicate"));
            }
            entries.push(entry);
        }
        if next != pack_len {
            return Err(damaged("index-pack-len"));
        }
        Ok(PackIndex { pack_id, pack_len, entries })
    }
}

/// The bytes of a `.rti`: the index sealed as a self-describing kind-9 envelope.
pub(crate) fn seal_index(keys: &ObjKeys, index: &PackIndex) -> Result<Vec<u8>, SealErr> {
    let sealer = index_sealer(keys, index)?;
    finish_index(sealer, index)
}

/// As `seal_index` with a fixed salt. Tests only.
#[cfg(test)]
pub(crate) fn seal_index_with_salt(keys: &ObjKeys, index: &PackIndex, salt: [u8; envelope::SALT_LEN]) -> Result<Vec<u8>, SealErr> {
    let sealer = Sealer::with_salt(keys, &index_spec(keys, index), salt)?;
    finish_index(sealer, index)
}

fn index_spec(keys: &ObjKeys, index: &PackIndex) -> SealSpec {
    let plain_len = (INDEX_HEADER_LEN + ENTRY_LEN * index.entries.len()) as u64;
    SealSpec {
        kind: KIND_INDEX,
        plain_len,
        chunk_size: envelope::WRITE_CHUNK,
        id: IdSpec::Fixed(index_id32(keys.id, &index.pack_id)),
    }
}

fn index_sealer(keys: &ObjKeys, index: &PackIndex) -> Result<Sealer, SealErr> {
    Sealer::new(keys, &index_spec(keys, index))
}

fn finish_index(mut sealer: Sealer, index: &PackIndex) -> Result<Vec<u8>, SealErr> {
    let mut out = Vec::new();
    sealer.write(&index.encode(), &mut out)?;
    sealer.finish(&mut out)?;
    Ok(out)
}

/// Opens a `.rti` named for `pack_id`: header class, exact length, the id its name
/// implies, authentication, then the index rules and that it names this pack.
pub(crate) fn open_index(keys: &ObjKeys, pack_id: &Id26, bytes: &[u8]) -> Result<PackIndex, EnvErr> {
    let verified = open_self(keys, KIND_INDEX, &index_id32(keys.id, pack_id), bytes)?;
    let index = PackIndex::parse(verified.as_slice())?;
    if index.pack_id != *pack_id {
        return Err(damaged("index-pack-id"));
    }
    Ok(index)
}

/// Why a read of a pack object failed: the sink, or the bytes.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum ReadErr {
    Sink(SinkError),
    Env(EnvErr),
}

impl From<SinkError> for ReadErr {
    fn from(e: SinkError) -> ReadErr {
        ReadErr::Sink(e)
    }
}

impl From<EnvErr> for ReadErr {
    fn from(e: EnvErr) -> ReadErr {
        ReadErr::Env(e)
    }
}

/// Reads `len` bytes at `off`, in ranges the sink accepts.
fn read_span<S: SyncSink>(sink: &S, name: &ObjName, off: u64, len: u64) -> Result<Vec<u8>, SinkError> {
    let mut out = Vec::with_capacity(len as usize);
    let mut at = 0u64;
    while at < len {
        let take = (len - at).min(READ_RANGE_CAP);
        out.extend_from_slice(&sink.read_range(name, off + at, take)?);
        at += take;
    }
    Ok(out)
}

/// Reads and opens one object of a complete pair from its index entry.
pub(crate) fn read_object<S: SyncSink>(sink: &S, keys: &ObjKeys, pack_id: &Id26, entry: &Entry) -> Result<Verified, ReadErr> {
    entry.validate()?;
    let bytes = read_span(sink, &ObjName::Pack(pack_id.clone()), entry.offset, entry.len)?;
    Ok(envelope::open_in_pack(keys, entry, &bytes)?)
}

/// What a pack and its index make together.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum Pair {
    Complete(PackIndex),
    /// A lone `.rti`, or a `.rtp` whose size is not `packLen`.
    Absent,
    /// An index that was listed and gone at the read.
    Vanished,
    /// A lone `.rtp`: its objects are not offered.
    Invisible,
    /// An index shorter than its header says: the rest may still be arriving.
    Short,
    Damaged(&'static str),
    Newer(&'static str),
}

fn pair_of(err: EnvErr) -> Pair {
    match err.class {
        Class::Short => Pair::Short,
        Class::Damaged => Pair::Damaged(err.row),
        Class::Newer => Pair::Newer(err.row),
    }
}

/// Classifies one pack id from the sizes a listing gave. A lone `.rti` is absent
/// without being read.
pub(crate) fn classify_pair<S: SyncSink>(
    sink: &S,
    keys: &ObjKeys,
    pack_id: &Id26,
    rtp: Option<u64>,
    rti: Option<u64>,
) -> Result<Pair, SinkError> {
    let Some(rti_size) = rti else {
        return Ok(if rtp.is_some() { Pair::Invisible } else { Pair::Absent });
    };
    let Some(rtp_size) = rtp else {
        return Ok(Pair::Absent);
    };
    if rti_size < HEADER_LEN as u64 {
        return Ok(Pair::Short);
    }
    let name = ObjName::PackIndex(pack_id.clone());
    let head = match read_span(sink, &name, 0, HEADER_LEN as u64) {
        Ok(head) => head,
        Err(e) if e.code() == SinkCode::NotFound => return Ok(Pair::Vanished),
        Err(e) => return Err(e),
    };
    let header = match envelope::parse_header(&head, KIND_INDEX) {
        Ok(header) => header,
        Err(e) => return Ok(pair_of(e)),
    };
    let total = HEADER_LEN as u64 + envelope::body_len(header.plain_len, header.chunk_size);
    if rti_size < total {
        return Ok(Pair::Short);
    }
    if rti_size > total {
        return Ok(Pair::Damaged("length"));
    }
    let bytes = match read_span(sink, &name, 0, total) {
        Ok(bytes) => bytes,
        Err(e) if e.code() == SinkCode::NotFound => return Ok(Pair::Vanished),
        Err(e) => return Err(e),
    };
    match open_index(keys, pack_id, &bytes) {
        Err(e) => Ok(pair_of(e)),
        Ok(index) if index.pack_len != rtp_size => Ok(Pair::Absent),
        Ok(index) => Ok(Pair::Complete(index)),
    }
}

/// Why an object could not be added to a pack.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Cause {
    Sink(SinkError),
    Seal(SealErr),
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum AddErr {
    /// The object was cut out of the temp; the writer stays usable.
    RolledBack(Cause),
    /// The temp could not be cut back, so it is abandoned. `returned` names every object
    /// the temp held, the failed one included; each goes into a new pack.
    Abandoned { returned: Vec<Id32> },
    /// The oid is already in this pack.
    Duplicate,
    /// The index could not hold one more entry.
    Full,
    /// A refused truncate already abandoned this writer.
    Dead,
    /// An object is already open, or none is.
    Sequence,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum FinishErr {
    Empty,
    Dead,
    Sink(SinkError),
    Seal(SealErr),
}

/// A published pack and its index.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Done {
    pub(crate) index: PackIndex,
    /// False when any best-effort directory flush failed.
    pub(crate) flushed: bool,
}

/// An object between `begin_object` and `end_object`.
struct OpenObject {
    sealer: Sealer,
    oid: Id32,
    kind: u8,
    plain_len: u64,
    chunk_size: u32,
}

/// Builds one pack in a sink temp. An object that fails to write is cut back out; if the
/// cut is refused the temp is abandoned and nothing is appended to it again.
///
/// The sink is held through `H`: a plain borrow, or a counted handle (`Arc<S>`) when the
/// writer must outlive the call that made it.
pub(crate) struct PackWriter<'s, S: SyncSink, H: Deref<Target = S> = &'s S> {
    sink: H,
    temp: Option<S::Temp>,
    entries: Vec<Entry>,
    oids: HashSet<Id32>,
    len: u64,
    open: Option<OpenObject>,
    /// Salt bytes derived from this base, one per sealed object, so a vector reproduces.
    #[cfg(test)]
    fixed_salts: Option<u8>,
    _borrow: PhantomData<&'s ()>,
}

impl<'s, S: SyncSink> PackWriter<'s, S, &'s S> {
    pub(crate) fn new(sink: &'s S) -> Result<Self, SinkError> {
        PackWriter::with_handle(sink)
    }
}

impl<'s, S: SyncSink, H: Deref<Target = S>> PackWriter<'s, S, H> {
    /// A writer that keeps `sink` for as long as it lives.
    pub(crate) fn with_handle(sink: H) -> Result<Self, SinkError> {
        let temp = sink.create_temp()?;
        Ok(PackWriter {
            sink,
            _borrow: PhantomData,
            temp: Some(temp),
            entries: Vec::new(),
            oids: HashSet::new(),
            len: 0,
            open: None,
            #[cfg(test)]
            fixed_salts: None,
        })
    }

    /// Fixes the salts: object n gets `base + n` repeated, the index gets `0xEE`. Tests only.
    #[cfg(test)]
    pub(crate) fn fix_salts(&mut self, base: u8) {
        self.fixed_salts = Some(base);
    }

    /// The bytes written so far.
    pub(crate) fn len(&self) -> u64 {
        self.len
    }

    pub(crate) fn count(&self) -> usize {
        self.entries.len()
    }

    fn rollback(&mut self, cause: Cause, oid: Id32) -> AddErr {
        let cut = match self.temp.as_mut() {
            Some(temp) => self.sink.truncate(temp, self.len),
            None => Err(SinkError(SinkCode::Io)),
        };
        match cut {
            Ok(()) => AddErr::RolledBack(cause),
            Err(_) => {
                self.temp = None;
                let mut returned: Vec<Id32> = self.entries.iter().map(|e| e.oid).collect();
                returned.push(oid);
                AddErr::Abandoned { returned }
            }
        }
    }

    /// Seals `plain` as an in-pack object of `kind` whose declared oid is `oid`.
    pub(crate) fn add_object(&mut self, keys: &ObjKeys, kind: u8, oid: Id32, plain: &[u8], chunk_size: u32) -> Result<(), AddErr> {
        self.begin_object(keys, kind, oid, plain.len() as u64, chunk_size)?;
        for piece in plain.chunks(chunk_size as usize) {
            self.write_part(piece)?;
        }
        self.end_object().map(|_| ())
    }

    /// Opens one in-pack object of `plain_len` plaintext bytes whose declared oid is `oid`.
    /// Its parts follow through `write_part` and `end_object` seals it; until then no
    /// other object can be opened, and `finish` abandons the pack.
    pub(crate) fn begin_object(&mut self, keys: &ObjKeys, kind: u8, oid: Id32, plain_len: u64, chunk_size: u32) -> Result<(), AddErr> {
        if self.temp.is_none() {
            return Err(AddErr::Dead);
        }
        if self.open.is_some() {
            return Err(AddErr::Sequence);
        }
        if self.oids.contains(&oid) {
            return Err(AddErr::Duplicate);
        }
        if self.entries.len() >= MAX_ENTRIES {
            return Err(AddErr::Full);
        }
        let spec = SealSpec { kind, plain_len, chunk_size, id: IdSpec::Oid(oid) };
        #[cfg(test)]
        let made = match self.fixed_salts {
            Some(base) => Sealer::with_salt(keys, &spec, [base.wrapping_add(self.entries.len() as u8); envelope::SALT_LEN]),
            None => Sealer::new(keys, &spec),
        };
        #[cfg(not(test))]
        let made = Sealer::new(keys, &spec);
        let sealer = made.map_err(|e| AddErr::RolledBack(Cause::Seal(e)))?;
        self.open = Some(OpenObject { sealer, oid, kind, plain_len, chunk_size });
        Ok(())
    }

    /// Seals and appends the next plaintext bytes of the open object. A failure cuts the
    /// whole object back to where it began.
    pub(crate) fn write_part(&mut self, data: &[u8]) -> Result<(), AddErr> {
        let Some(open) = self.open.as_mut() else {
            return Err(if self.temp.is_none() { AddErr::Dead } else { AddErr::Sequence });
        };
        let oid = open.oid;
        let mut out = Vec::new();
        if let Err(e) = open.sealer.write(data, &mut out) {
            return Err(self.abort_object(Cause::Seal(e), oid));
        }
        if let Err(e) = self.append(&out) {
            return Err(self.abort_object(Cause::Sink(e), oid));
        }
        Ok(())
    }

    /// Seals the last chunk and records the object. A short plaintext or an oid that does
    /// not match the declared one cuts the object back out.
    pub(crate) fn end_object(&mut self) -> Result<Entry, AddErr> {
        let Some(open) = self.open.take() else {
            return Err(if self.temp.is_none() { AddErr::Dead } else { AddErr::Sequence });
        };
        let OpenObject { sealer, oid, kind, plain_len, chunk_size } = open;
        let mut out = Vec::new();
        let sealed = match sealer.finish(&mut out) {
            Ok(sealed) => sealed,
            Err(e) => return Err(self.rollback(Cause::Seal(e), oid)),
        };
        if let Err(e) = self.append(&out) {
            return Err(self.rollback(Cause::Sink(e), oid));
        }
        let entry = Entry { oid, offset: self.len, len: sealed.len, plain_len, chunk_size, kind };
        self.entries.push(entry);
        self.oids.insert(oid);
        self.len += sealed.len;
        Ok(entry)
    }

    fn abort_object(&mut self, cause: Cause, oid: Id32) -> AddErr {
        self.open = None;
        self.rollback(cause, oid)
    }

    fn append(&mut self, bytes: &[u8]) -> Result<(), SinkError> {
        match self.temp.as_mut() {
            Some(temp) => self.sink.append(temp, bytes).map(|_| ()),
            None => Err(SinkError(SinkCode::Io)),
        }
    }

    /// Publishes the `.rtp`, then its `.rti`, then flushes the directory.
    pub(crate) fn finish(mut self, keys: &ObjKeys, pack_id: &Id26) -> Result<Done, FinishErr> {
        let Some(temp) = self.temp.take() else {
            return Err(FinishErr::Dead);
        };
        if self.open.is_some() {
            return Err(FinishErr::Dead);
        }
        if self.entries.is_empty() {
            return Err(FinishErr::Empty);
        }
        let synced = self.sink.sync_all(temp).map_err(FinishErr::Sink)?;
        let pack_name = ObjName::Pack(pack_id.clone());
        let published = self.sink.publish(synced, &pack_name).map_err(FinishErr::Sink)?;
        let mut flushed = published.flushed;
        flushed &= self.sink.sync_dir_soft(&pack_name.dir());
        let index = PackIndex { pack_id: pack_id.clone(), pack_len: self.len, entries: std::mem::take(&mut self.entries) };
        #[cfg(test)]
        let sealed = match self.fixed_salts {
            Some(_) => seal_index_with_salt(keys, &index, [0xEE; envelope::SALT_LEN]),
            None => seal_index(keys, &index),
        };
        #[cfg(not(test))]
        let sealed = seal_index(keys, &index);
        let bytes = sealed.map_err(FinishErr::Seal)?;
        let put = put_file(&*self.sink, &ObjName::PackIndex(pack_id.clone()), &[&bytes]).map_err(FinishErr::Sink)?;
        flushed &= put.flushed;
        Ok(Done { index, flushed })
    }
}
