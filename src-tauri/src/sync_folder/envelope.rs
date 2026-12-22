//! The sealed envelope of the sync folder (#410), format `RTSO` v1, in two forms.
//!
//! - Self-describing (kind 9 index, kind 10 root): `H || chunks`, with the 68-byte
//!   header `H = "RTSO" | v u16=1 | kind u8 | 0 | chunkSize u32 | plainLen u64 |
//!   salt[16] | id32[32]`.
//! - In-pack (kinds 1-8): `salt[16] || chunks`. The host sees no kind, size or id of
//!   an object inside a pack (MC-14743); `H` is rebuilt from the authenticated index
//!   entry plus the salt.
//!
//! `K_obj = HKDF-SHA256(K_enc, salt, "RTS v1 obj" || H)`, so a changed header field
//! never opens. Chunks are AES-256-GCM with empty AAD; the nonce is the 11-byte
//! big-endian chunk index followed by a last-chunk flag. Integers are little-endian
//! except that index.
//!
//! A value a later version could write (`v >= 2`, kind above 10, a non-zero reserved
//! field, a chunk size or length above a cap) reads **newer**; a value no version
//! writes reads **damaged**. A file shorter than its header says reads **short**.
//! Every refusal is a static row name; no refusal carries bytes.

// The first non-test caller is a later stage.
#![cfg_attr(not(test), allow(dead_code))]

use ring::aead::{Aad, LessSafeKey, Nonce, UnboundKey, AES_256_GCM};
use ring::rand::{SecureRandom, SystemRandom};
use zeroize::Zeroizing;

use super::ids::{Id32, OidHasher, ID32_LEN};
use super::keys::{hkdf32, KEY_LEN};

pub(crate) const MAGIC: [u8; 4] = *b"RTSO";
pub(crate) const VERSION: u16 = 1;
pub(crate) const HEADER_LEN: usize = 68;
pub(crate) const SALT_LEN: usize = 16;
pub(crate) const TAG_LEN: usize = 16;
pub(crate) const MIN_CHUNK: u32 = 64;
pub(crate) const MAX_CHUNK: u32 = 16 * 1024 * 1024;
/// The chunk size a writer uses.
pub(crate) const WRITE_CHUNK: u32 = 1024 * 1024;
/// The largest in-pack envelope.
pub(crate) const OBJ_LEN_CAP: u128 = 1 << 31;
pub(crate) const INDEX_PLAIN_CAP: u64 = 16 * 1024 * 1024;
pub(crate) const ROOT_PLAIN_CAP: u64 = 4 * 1024 * 1024;
/// The in-pack object kinds are 1 to 8.
pub(crate) const MAX_OBJECT_KIND: u8 = 8;
pub(crate) const KIND_INDEX: u8 = 9;
pub(crate) const KIND_ROOT: u8 = 10;

const OBJ_INFO: &[u8] = b"RTS v1 obj";

/// How a refusal reads: see the module comment.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Class {
    Damaged,
    Newer,
    Short,
}

/// A refusal to open: its class and the row that decided, for tests and diagnostics.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct EnvErr {
    pub(crate) class: Class,
    pub(crate) row: &'static str,
}

pub(crate) fn damaged(row: &'static str) -> EnvErr {
    EnvErr { class: Class::Damaged, row }
}

pub(crate) fn newer(row: &'static str) -> EnvErr {
    EnvErr { class: Class::Newer, row }
}

fn short(row: &'static str) -> EnvErr {
    EnvErr { class: Class::Short, row }
}

/// Why a seal failed. None of these is a property of stored bytes.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum SealErr {
    /// The system random source failed; nothing may be written.
    Rng,
    /// The kind, id form, chunk size or length is not one a writer may produce.
    Spec,
    /// More plaintext than declared arrived.
    Overrun,
    /// The plaintext was shorter than declared, or its oid differs from the declared one.
    Mismatch,
    Cipher,
}

/// The two derived keys an envelope needs, borrowed from their holder.
#[derive(Clone, Copy)]
pub(crate) struct ObjKeys<'a> {
    pub(crate) id: &'a [u8; KEY_LEN],
    pub(crate) enc: &'a [u8; KEY_LEN],
}

pub(crate) fn chunk_nonce(index: u64, last: bool) -> [u8; 12] {
    let mut nonce = [0u8; 12];
    nonce[3..11].copy_from_slice(&index.to_be_bytes());
    nonce[11] = u8::from(last);
    nonce
}

/// `max(1, ceil(plain_len / chunk_size))`.
pub(crate) fn chunk_count(plain_len: u64, chunk_size: u32) -> u64 {
    plain_len.div_ceil(u64::from(chunk_size)).max(1)
}

/// The bytes after the header or salt: the plaintext and one tag per chunk.
pub(crate) fn body_len(plain_len: u64, chunk_size: u32) -> u64 {
    plain_len + TAG_LEN as u64 * chunk_count(plain_len, chunk_size)
}

/// The length of an in-pack envelope: salt, then the body.
pub(crate) fn obj_len(plain_len: u64, chunk_size: u32) -> u64 {
    SALT_LEN as u64 + body_len(plain_len, chunk_size)
}

fn obj_len_wide(plain_len: u64, chunk_size: u32) -> u128 {
    let chunks = u128::from(plain_len.div_ceil(u64::from(chunk_size)).max(1));
    SALT_LEN as u128 + u128::from(plain_len) + TAG_LEN as u128 * chunks
}

/// Whether a plain length and chunk size are within the caps of `kind`; the chunk size
/// must already be in range.
fn within_caps(kind: u8, plain_len: u64, chunk_size: u32) -> bool {
    let cap = match kind {
        KIND_INDEX => INDEX_PLAIN_CAP,
        KIND_ROOT => ROOT_PLAIN_CAP,
        _ => u64::MAX,
    };
    plain_len <= cap && obj_len_wide(plain_len, chunk_size) <= OBJ_LEN_CAP
}

/// The class of a chunk size: below the floor damaged, above the cap newer.
pub(crate) fn check_chunk_size(chunk_size: u32) -> Result<(), EnvErr> {
    if chunk_size < MIN_CHUNK {
        Err(damaged("chunk"))
    } else if chunk_size > MAX_CHUNK {
        Err(newer("chunk"))
    } else {
        Ok(())
    }
}

/// The fields of `H`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct Header {
    pub(crate) kind: u8,
    pub(crate) chunk_size: u32,
    pub(crate) plain_len: u64,
    pub(crate) salt: [u8; SALT_LEN],
    pub(crate) id32: Id32,
}

impl Header {
    pub(crate) fn encode(&self) -> [u8; HEADER_LEN] {
        let mut out = [0u8; HEADER_LEN];
        out[0..4].copy_from_slice(&MAGIC);
        out[4..6].copy_from_slice(&VERSION.to_le_bytes());
        out[6] = self.kind;
        // out[7] is reserved and stays zero.
        out[8..12].copy_from_slice(&self.chunk_size.to_le_bytes());
        out[12..20].copy_from_slice(&self.plain_len.to_le_bytes());
        out[20..36].copy_from_slice(&self.salt);
        out[36..68].copy_from_slice(self.id32.as_bytes());
        out
    }
}

fn le_u16(bytes: &[u8]) -> u16 {
    u16::from_le_bytes([bytes[0], bytes[1]])
}

fn le_u32(bytes: &[u8]) -> u32 {
    u32::from_le_bytes(bytes[..4].try_into().expect("4 bytes"))
}

fn le_u64(bytes: &[u8]) -> u64 {
    u64::from_le_bytes(bytes[..8].try_into().expect("8 bytes"))
}

/// Classifies the first `HEADER_LEN` bytes of a self-describing file of type
/// `file_kind`, in this order: shorter than a header, magic, version, kind, reserved,
/// chunk size, caps, then the header kind against the file type.
pub(crate) fn parse_header(bytes: &[u8], file_kind: u8) -> Result<Header, EnvErr> {
    if bytes.len() < HEADER_LEN {
        return Err(short("header"));
    }
    if bytes[0..4] != MAGIC {
        return Err(damaged("magic"));
    }
    match le_u16(&bytes[4..6]) {
        0 => return Err(damaged("version")),
        1 => {}
        _ => return Err(newer("version")),
    }
    let kind = bytes[6];
    if kind == 0 {
        return Err(damaged("kind"));
    }
    if kind > KIND_ROOT {
        return Err(newer("kind"));
    }
    if bytes[7] != 0 {
        return Err(newer("reserved"));
    }
    let chunk_size = le_u32(&bytes[8..12]);
    check_chunk_size(chunk_size)?;
    let plain_len = le_u64(&bytes[12..20]);
    if !within_caps(kind, plain_len, chunk_size) {
        return Err(newer("cap"));
    }
    if kind != file_kind {
        return Err(damaged("kind-file"));
    }
    let mut salt = [0u8; SALT_LEN];
    salt.copy_from_slice(&bytes[20..36]);
    let mut id32 = [0u8; ID32_LEN];
    id32.copy_from_slice(&bytes[36..68]);
    Ok(Header { kind, chunk_size, plain_len, salt, id32: Id32(id32) })
}

/// `K_obj` as a ring key. The derived bytes are wiped on return; ring's own copy is
/// not claimed.
fn object_key(keys: &ObjKeys, header: &[u8; HEADER_LEN]) -> Result<LessSafeKey, ()> {
    let k_obj = hkdf32(keys.enc, &header[20..36], &[OBJ_INFO, header]);
    UnboundKey::new(&AES_256_GCM, &k_obj[..]).map(LessSafeKey::new).map_err(|_| ())
}

/// Compares every byte, with no early exit.
fn same_id(a: &Id32, b: &Id32) -> bool {
    a.as_bytes().iter().zip(b.as_bytes()).fold(0u8, |diff, (x, y)| diff | (x ^ y)) == 0
}

/// Plaintext that passed every check of its open: authentication of every chunk and
/// the id or oid binding. It is built only by `open_self` and `open_in_pack`.
#[derive(Debug)]
pub(crate) struct Verified(Vec<u8>);

impl Verified {
    pub(crate) fn as_slice(&self) -> &[u8] {
        &self.0
    }

    pub(crate) fn into_vec(self) -> Vec<u8> {
        self.0
    }
}

fn open_chunks(key: &LessSafeKey, body: &[u8], plain_len: u64, chunk_size: u32) -> Result<Vec<u8>, EnvErr> {
    let n = chunk_count(plain_len, chunk_size);
    if body.len() as u64 != body_len(plain_len, chunk_size) {
        return Err(damaged("length"));
    }
    let mut plain = Vec::with_capacity(plain_len as usize);
    let mut at = 0usize;
    for index in 0..n {
        let last = index + 1 == n;
        let this = if last { plain_len - index * u64::from(chunk_size) } else { u64::from(chunk_size) } as usize;
        let sealed = &body[at..at + this + TAG_LEN];
        at += this + TAG_LEN;
        let mut buf = Zeroizing::new(sealed.to_vec());
        let nonce = Nonce::assume_unique_for_key(chunk_nonce(index, last));
        let opened = key.open_in_place(nonce, Aad::empty(), &mut buf[..]).map_err(|_| damaged("auth"))?;
        plain.extend_from_slice(opened);
    }
    Ok(plain)
}

/// Opens a self-describing file (kind 9 or 10). `expected` is the id32 the file's own
/// name implies, so a file renamed to another valid name fails. Order: header class,
/// exact length (shorter reads `short`), id32, decryption.
pub(crate) fn open_self(keys: &ObjKeys, file_kind: u8, expected: &Id32, bytes: &[u8]) -> Result<Verified, EnvErr> {
    let header = parse_header(bytes, file_kind)?;
    let total = HEADER_LEN as u64 + body_len(header.plain_len, header.chunk_size);
    if (bytes.len() as u64) < total {
        return Err(short("length"));
    }
    if bytes.len() as u64 > total {
        return Err(damaged("length"));
    }
    if !same_id(&header.id32, expected) {
        return Err(damaged("id"));
    }
    let raw: &[u8; HEADER_LEN] = bytes[..HEADER_LEN].try_into().expect("a header");
    let key = object_key(keys, raw).map_err(|_| damaged("key"))?;
    open_chunks(&key, &bytes[HEADER_LEN..], header.plain_len, header.chunk_size).map(Verified)
}

/// What the sealed index records about one in-pack object.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct Entry {
    pub(crate) oid: Id32,
    pub(crate) offset: u64,
    pub(crate) len: u64,
    pub(crate) plain_len: u64,
    pub(crate) chunk_size: u32,
    pub(crate) kind: u8,
}

impl Entry {
    /// An in-pack entry is kind 1-8, has a chunk size in range, fits the envelope cap
    /// and records exactly the length its sizes imply.
    pub(crate) fn validate(&self) -> Result<(), EnvErr> {
        match self.kind {
            0 | KIND_INDEX | KIND_ROOT => return Err(damaged("entry-kind")),
            1..=MAX_OBJECT_KIND => {}
            _ => return Err(newer("entry-kind")),
        }
        check_chunk_size(self.chunk_size)?;
        if !within_caps(self.kind, self.plain_len, self.chunk_size) {
            return Err(newer("cap"));
        }
        if self.len != obj_len(self.plain_len, self.chunk_size) {
            return Err(damaged("entry-len"));
        }
        Ok(())
    }
}

/// Opens an in-pack envelope. `H` is rebuilt from the entry, so a relabelled entry
/// derives another key and fails; the oid is then recomputed from the plaintext.
pub(crate) fn open_in_pack(keys: &ObjKeys, entry: &Entry, bytes: &[u8]) -> Result<Verified, EnvErr> {
    entry.validate()?;
    if bytes.len() as u64 != entry.len {
        return Err(damaged("length"));
    }
    let mut salt = [0u8; SALT_LEN];
    salt.copy_from_slice(&bytes[..SALT_LEN]);
    let header = Header { kind: entry.kind, chunk_size: entry.chunk_size, plain_len: entry.plain_len, salt, id32: entry.oid };
    let key = object_key(keys, &header.encode()).map_err(|_| damaged("key"))?;
    let plain = open_chunks(&key, &bytes[SALT_LEN..], entry.plain_len, entry.chunk_size)?;
    let oid = super::ids::oid_of(keys.id, entry.kind, &plain);
    if !same_id(&oid, &entry.oid) {
        return Err(damaged("oid"));
    }
    Ok(Verified(plain))
}

/// Where chunk `index` of an in-pack envelope lies: its offset inside the envelope and its
/// sealed length (plaintext and tag). `None` when the entry is not valid or the chunk is
/// past the last one.
pub(crate) fn pack_chunk_span(entry: &Entry, index: u64) -> Option<(u64, u64)> {
    entry.validate().ok()?;
    let n = chunk_count(entry.plain_len, entry.chunk_size);
    if index >= n {
        return None;
    }
    let size = u64::from(entry.chunk_size);
    let plain = if index + 1 == n { entry.plain_len - index * size } else { size };
    Some((SALT_LEN as u64 + index * (size + TAG_LEN as u64), plain + TAG_LEN as u64))
}

/// Authenticates one sealed chunk of an in-pack envelope: `salt` is the first `SALT_LEN`
/// bytes of the envelope and `sealed` the bytes `pack_chunk_span` names. Only the chunk's
/// authentication is checked, with the last-chunk flag it must carry; the oid binding needs
/// the whole plaintext and is not checked. The opened bytes are wiped on return.
pub(crate) fn open_pack_chunk(keys: &ObjKeys, entry: &Entry, salt: &[u8], index: u64, sealed: &[u8]) -> Result<(), EnvErr> {
    entry.validate()?;
    let Some((_, sealed_len)) = pack_chunk_span(entry, index) else {
        return Err(damaged("chunk-index"));
    };
    if sealed.len() as u64 != sealed_len || salt.len() != SALT_LEN {
        return Err(damaged("length"));
    }
    let mut salt16 = [0u8; SALT_LEN];
    salt16.copy_from_slice(salt);
    let header = Header { kind: entry.kind, chunk_size: entry.chunk_size, plain_len: entry.plain_len, salt: salt16, id32: entry.oid };
    let key = object_key(keys, &header.encode()).map_err(|_| damaged("key"))?;
    let last = index + 1 == chunk_count(entry.plain_len, entry.chunk_size);
    let mut buf = Zeroizing::new(sealed.to_vec());
    let nonce = Nonce::assume_unique_for_key(chunk_nonce(index, last));
    key.open_in_place(nonce, Aad::empty(), &mut buf[..]).map_err(|_| damaged("auth"))?;
    Ok(())
}

/// Which id binds the sealed object: the oid of an in-pack object (checked against the
/// plaintext at `finish`), or the fixed id32 of a root or an index.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum IdSpec {
    Oid(Id32),
    Fixed(Id32),
}

/// What a sealer is told up front: the header needs the length and the id.
#[derive(Clone, Copy, Debug)]
pub(crate) struct SealSpec {
    pub(crate) kind: u8,
    pub(crate) plain_len: u64,
    pub(crate) chunk_size: u32,
    pub(crate) id: IdSpec,
}

/// What `finish` reports.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct Sealed {
    pub(crate) id32: Id32,
    /// The length of everything the sealer emitted.
    pub(crate) len: u64,
}

/// Seals one object as a stream. The prefix (the header, or the salt in a pack) goes out
/// with the first call. A full chunk is sealed only when one more byte arrives, so the
/// last chunk is empty only when the whole plaintext is.
pub(crate) struct Sealer {
    key: LessSafeKey,
    prefix: Vec<u8>,
    prefix_sent: bool,
    buf: Zeroizing<Vec<u8>>,
    held: usize,
    index: u64,
    written: u64,
    emitted: u64,
    plain_len: u64,
    check: Option<(OidHasher, Id32)>,
    fixed: Id32,
    #[cfg(test)]
    last_flag: bool,
}

impl Sealer {
    pub(crate) fn new(keys: &ObjKeys, spec: &SealSpec) -> Result<Sealer, SealErr> {
        let mut salt = [0u8; SALT_LEN];
        SystemRandom::new().fill(&mut salt).map_err(|_| SealErr::Rng)?;
        Sealer::build(keys, spec, salt)
    }

    /// A fixed salt, so a vector is reproducible. Tests only.
    #[cfg(test)]
    pub(crate) fn with_salt(keys: &ObjKeys, spec: &SealSpec, salt: [u8; SALT_LEN]) -> Result<Sealer, SealErr> {
        Sealer::build(keys, spec, salt)
    }

    fn build(keys: &ObjKeys, spec: &SealSpec, salt: [u8; SALT_LEN]) -> Result<Sealer, SealErr> {
        let (id32, in_pack) = match (spec.kind, spec.id) {
            (1..=MAX_OBJECT_KIND, IdSpec::Oid(oid)) => (oid, true),
            (KIND_INDEX | KIND_ROOT, IdSpec::Fixed(id)) => (id, false),
            _ => return Err(SealErr::Spec),
        };
        if check_chunk_size(spec.chunk_size).is_err() || !within_caps(spec.kind, spec.plain_len, spec.chunk_size) {
            return Err(SealErr::Spec);
        }
        let header = Header { kind: spec.kind, chunk_size: spec.chunk_size, plain_len: spec.plain_len, salt, id32 };
        let raw = header.encode();
        let key = object_key(keys, &raw).map_err(|_| SealErr::Cipher)?;
        let prefix = if in_pack { salt.to_vec() } else { raw.to_vec() };
        Ok(Sealer {
            key,
            prefix,
            prefix_sent: false,
            buf: Zeroizing::new(vec![0u8; spec.chunk_size as usize]),
            held: 0,
            index: 0,
            written: 0,
            emitted: 0,
            plain_len: spec.plain_len,
            check: in_pack.then(|| (OidHasher::new(keys.id, spec.kind), id32)),
            fixed: id32,
            #[cfg(test)]
            last_flag: true,
        })
    }

    /// Makes the final chunk carry a cleared last flag. Tests only.
    #[cfg(test)]
    pub(crate) fn clear_last_flag(&mut self) {
        self.last_flag = false;
    }

    /// Drops the oid check, so a test can seal a plaintext under another plaintext's oid.
    #[cfg(test)]
    pub(crate) fn skip_oid_check(&mut self) {
        self.check = None;
    }

    fn put_prefix(&mut self, out: &mut Vec<u8>) {
        if !self.prefix_sent {
            self.prefix_sent = true;
            self.emitted += self.prefix.len() as u64;
            out.extend_from_slice(&self.prefix);
        }
    }

    /// Appends sealed bytes for `data` to `out`.
    pub(crate) fn write(&mut self, data: &[u8], out: &mut Vec<u8>) -> Result<(), SealErr> {
        self.put_prefix(out);
        if self.written + data.len() as u64 > self.plain_len {
            return Err(SealErr::Overrun);
        }
        if let Some((hasher, _)) = self.check.as_mut() {
            hasher.update(data);
        }
        self.written += data.len() as u64;
        let mut at = 0;
        while at < data.len() {
            if self.held == self.buf.len() {
                self.seal_held(false, out)?;
            }
            let take = (self.buf.len() - self.held).min(data.len() - at);
            self.buf[self.held..self.held + take].copy_from_slice(&data[at..at + take]);
            self.held += take;
            at += take;
        }
        Ok(())
    }

    fn seal_held(&mut self, last: bool, out: &mut Vec<u8>) -> Result<(), SealErr> {
        #[cfg(test)]
        let last = last && self.last_flag;
        let nonce = Nonce::assume_unique_for_key(chunk_nonce(self.index, last));
        let held = self.held;
        let tag = self
            .key
            .seal_in_place_separate_tag(nonce, Aad::empty(), &mut self.buf[..held])
            .map_err(|_| SealErr::Cipher)?;
        self.index += 1;
        self.held = 0;
        out.extend_from_slice(&self.buf[..held]);
        out.extend_from_slice(tag.as_ref());
        self.emitted += (held + TAG_LEN) as u64;
        Ok(())
    }

    /// Seals the last chunk. A short plaintext or an oid that differs from the declared
    /// one fails `Mismatch`, after the bytes were emitted: the caller discards them.
    pub(crate) fn finish(mut self, out: &mut Vec<u8>) -> Result<Sealed, SealErr> {
        self.put_prefix(out);
        self.seal_held(true, out)?;
        if self.written != self.plain_len {
            return Err(SealErr::Mismatch);
        }
        if let Some((hasher, declared)) = self.check.take() {
            if !same_id(&hasher.finish(), &declared) {
                return Err(SealErr::Mismatch);
            }
        }
        Ok(Sealed { id32: self.fixed, len: self.emitted })
    }
}
