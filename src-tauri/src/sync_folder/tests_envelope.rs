//! Rows of the sealed envelope: S2-TAMPER, S2-IDS and the envelope half of S2-CAPS.
//! `cargo test --lib sync_folder::tests_envelope` selects them. Fixtures come from the
//! real writer (`Sealer`); a fixed salt makes them reproducible. Synthetic data only.

use zeroize::Zeroizing;

use super::envelope::{
    chunk_nonce, obj_len, open_in_pack, open_pack_chunk, open_self, pack_chunk_span, parse_header, Class, Entry, EnvErr, Header, IdSpec, ObjKeys, SealErr, SealSpec,
    Sealer, HEADER_LEN, KIND_INDEX, KIND_ROOT, MAX_CHUNK, MIN_CHUNK,
};
use super::ids::{index_id32, oid_of, root_id32, Id32, OID_TEXT_LEN};
use super::keys::{derive_key, KeyLabel};
use super::sink::Id26;

pub(super) const FK_BASE: u8 = 0x20;

pub(super) fn fk() -> [u8; 32] {
    let mut out = [0u8; 32];
    for (i, b) in out.iter_mut().enumerate() {
        *b = FK_BASE + i as u8;
    }
    out
}

pub(super) fn id26(text: &str) -> Id26 {
    Id26::parse(text).expect("a valid id")
}

pub(super) fn folder_id() -> Id26 {
    id26("rsvectorfolder0000000000ab")
}

pub(super) fn snap_id() -> Id26 {
    id26("rssnapshot0000000000000000")
}

pub(super) fn pack_id() -> Id26 {
    id26("rspack0000000000000000ab12")
}

/// The derived keys of a fixture folder.
pub(super) struct Keys {
    pub(super) id: Zeroizing<[u8; 32]>,
    pub(super) enc: Zeroizing<[u8; 32]>,
    pub(super) commit: Zeroizing<[u8; 32]>,
}

impl Keys {
    pub(super) fn derive(fk: &[u8; 32], folder: &Id26) -> Keys {
        Keys {
            id: derive_key(fk, folder, KeyLabel::Id),
            enc: derive_key(fk, folder, KeyLabel::Enc),
            commit: derive_key(fk, folder, KeyLabel::Commit),
        }
    }

    pub(super) fn obj(&self) -> ObjKeys<'_> {
        ObjKeys { id: &self.id, enc: &self.enc }
    }
}

pub(super) fn keys() -> Keys {
    Keys::derive(&fk(), &folder_id())
}

pub(super) fn plain_of(len: usize, seed: u8) -> Vec<u8> {
    (0..len).map(|i| seed.wrapping_add((i % 251) as u8)).collect()
}

/// A real in-pack envelope: the writer's bytes and the entry that describes them at offset 0.
pub(super) fn seal_obj(k: &ObjKeys, kind: u8, plain: &[u8], chunk: u32, salt: u8) -> (Entry, Vec<u8>) {
    let oid = oid_of(k.id, kind, plain);
    let spec = SealSpec { kind, plain_len: plain.len() as u64, chunk_size: chunk, id: IdSpec::Oid(oid) };
    let mut sealer = Sealer::with_salt(k, &spec, [salt; 16]).expect("a sealer");
    let mut out = Vec::new();
    sealer.write(plain, &mut out).expect("write");
    let sealed = sealer.finish(&mut out).expect("finish");
    assert_eq!(sealed.len, out.len() as u64);
    (Entry { oid, offset: 0, len: out.len() as u64, plain_len: plain.len() as u64, chunk_size: chunk, kind }, out)
}

/// A real self-describing envelope of kind 9 or 10 under `id32`.
pub(super) fn seal_self(k: &ObjKeys, kind: u8, plain: &[u8], chunk: u32, salt: u8, id32: Id32) -> Vec<u8> {
    let spec = SealSpec { kind, plain_len: plain.len() as u64, chunk_size: chunk, id: IdSpec::Fixed(id32) };
    let mut sealer = Sealer::with_salt(k, &spec, [salt; 16]).expect("a sealer");
    let mut out = Vec::new();
    sealer.write(plain, &mut out).expect("write");
    sealer.finish(&mut out).expect("finish");
    out
}

fn root_bytes(k: &ObjKeys, plain: &[u8], chunk: u32) -> Vec<u8> {
    seal_self(k, KIND_ROOT, plain, chunk, 7, root_id32(k.id, &snap_id()))
}

fn class_text(class: Class) -> &'static str {
    match class {
        Class::Damaged => "damaged",
        Class::Newer => "newer",
        Class::Short => "short",
    }
}

/// One row of the header table both languages evaluate.
pub(super) struct HeaderCase {
    pub(super) name: &'static str,
    pub(super) file_kind: u8,
    pub(super) bytes: Vec<u8>,
    pub(super) class: &'static str,
    pub(super) row: &'static str,
}

pub(super) fn eval_header(bytes: &[u8], file_kind: u8) -> (&'static str, &'static str) {
    match parse_header(bytes, file_kind) {
        Ok(_) => ("ok", ""),
        Err(EnvErr { class, row }) => (class_text(class), row),
    }
}

fn base_header(kind: u8, plain_len: u64, chunk: u32) -> Vec<u8> {
    Header { kind, chunk_size: chunk, plain_len, salt: [1; 16], id32: Id32([2; 32]) }.encode().to_vec()
}

fn with(mut bytes: Vec<u8>, at: usize, patch: &[u8]) -> Vec<u8> {
    bytes[at..at + patch.len()].copy_from_slice(patch);
    bytes
}

pub(super) fn header_cases() -> Vec<HeaderCase> {
    let root = |plain: u64, chunk: u32| base_header(KIND_ROOT, plain, chunk);
    let case = |name, file_kind, bytes, class, row| HeaderCase { name, file_kind, bytes, class, row };
    vec![
        case("root-ok", KIND_ROOT, root(100, 64), "ok", ""),
        case("index-ok", KIND_INDEX, base_header(KIND_INDEX, 100, 64), "ok", ""),
        case("short-67", KIND_ROOT, root(100, 64)[..67].to_vec(), "short", "header"),
        case("magic", KIND_ROOT, with(root(100, 64), 0, b"RTSX"), "damaged", "magic"),
        case("version-0", KIND_ROOT, with(root(100, 64), 4, &[0, 0]), "damaged", "version"),
        case("version-2", KIND_ROOT, with(root(100, 64), 4, &[2, 0]), "newer", "version"),
        case("version-256", KIND_ROOT, with(root(100, 64), 4, &[0, 1]), "newer", "version"),
        case("kind-0", KIND_ROOT, with(root(100, 64), 6, &[0]), "damaged", "kind"),
        case("kind-11", KIND_ROOT, with(root(100, 64), 6, &[11]), "newer", "kind"),
        case("kind-9-in-root-file", KIND_ROOT, base_header(KIND_INDEX, 100, 64), "damaged", "kind-file"),
        case("kind-3-in-root-file", KIND_ROOT, base_header(3, 100, 64), "damaged", "kind-file"),
        case("reserved", KIND_ROOT, with(root(100, 64), 7, &[1]), "newer", "reserved"),
        case("chunk-63", KIND_ROOT, root(100, MIN_CHUNK - 1), "damaged", "chunk"),
        case("chunk-64", KIND_ROOT, root(100, MIN_CHUNK), "ok", ""),
        case("chunk-16Mi", KIND_ROOT, root(100, MAX_CHUNK), "ok", ""),
        case("chunk-16Mi+1", KIND_ROOT, root(100, MAX_CHUNK + 1), "newer", "chunk"),
        case("root-4Mi", KIND_ROOT, root(4 * 1024 * 1024, 1024 * 1024), "ok", ""),
        case("root-4Mi+1", KIND_ROOT, root(4 * 1024 * 1024 + 1, 1024 * 1024), "newer", "cap"),
        case("index-16Mi", KIND_INDEX, base_header(KIND_INDEX, 16 * 1024 * 1024, 1024 * 1024), "ok", ""),
        case("index-16Mi+1", KIND_INDEX, base_header(KIND_INDEX, 16 * 1024 * 1024 + 1, 1024 * 1024), "newer", "cap"),
        case("plain-len-max", KIND_ROOT, root(u64::MAX, 64), "newer", "cap"),
    ]
}

/// One row of the in-pack entry table both languages evaluate.
pub(super) struct EntryCase {
    pub(super) name: &'static str,
    pub(super) entry: Entry,
    pub(super) class: &'static str,
    pub(super) row: &'static str,
}

pub(super) fn entry_cases() -> Vec<EntryCase> {
    let base = |kind: u8, plain_len: u64, chunk_size: u32| Entry {
        oid: Id32([3; 32]),
        offset: 0,
        len: obj_len(plain_len, chunk_size),
        plain_len,
        chunk_size,
        kind,
    };
    let case = |name, entry, class, row| EntryCase { name, entry, class, row };
    let mut wrong_len = base(1, 50, 64);
    wrong_len.len += 1;
    vec![
        case("entry-ok", base(1, 50, 64), "ok", ""),
        case("entry-kind-8", base(8, 50, 64), "ok", ""),
        case("entry-kind-0", base(0, 50, 64), "damaged", "entry-kind"),
        case("entry-kind-9", base(9, 50, 64), "damaged", "entry-kind"),
        case("entry-kind-10", base(10, 50, 64), "damaged", "entry-kind"),
        case("entry-kind-11", base(11, 50, 64), "newer", "entry-kind"),
        case("entry-chunk-63", base(1, 50, 63), "damaged", "chunk"),
        case("entry-chunk-16Mi+1", base(1, 50, MAX_CHUNK + 1), "newer", "chunk"),
        case("entry-len-off-by-one", wrong_len, "damaged", "entry-len"),
        case("entry-over-obj-cap", base(1, 1 << 31, 1024 * 1024), "newer", "cap"),
    ]
}

pub(super) fn eval_entry(entry: &Entry) -> (&'static str, &'static str) {
    match entry.validate() {
        Ok(()) => ("ok", ""),
        Err(EnvErr { class, row }) => (class_text(class), row),
    }
}

#[test]
fn s2_caps_header_table_has_the_listed_class_and_row() {
    for case in header_cases() {
        assert_eq!(eval_header(&case.bytes, case.file_kind), (case.class, case.row), "{}", case.name);
    }
}

#[test]
fn s2_caps_entry_table_has_the_listed_class_and_row() {
    for case in entry_cases() {
        assert_eq!(eval_entry(&case.entry), (case.class, case.row), "{}", case.name);
    }
}

#[test]
fn oid_text_is_canonical_only() {
    let id = Id32(std::array::from_fn(|i| (i as u8).wrapping_mul(37).wrapping_add(5)));
    let text = id.to_text();
    assert_eq!(text.len(), OID_TEXT_LEN);
    assert_eq!(Id32::parse(&text), Some(id));
    // Another text for the same 256 bits: set a trailing pad bit.
    let mut loose = text.clone().into_bytes();
    let last = loose[OID_TEXT_LEN - 1];
    let value = if last <= b'9' { last - b'0' } else { last - b'a' + 10 };
    let bumped = value | 1;
    loose[OID_TEXT_LEN - 1] = if bumped < 10 { b'0' + bumped } else { b'a' + bumped - 10 };
    let loose = String::from_utf8(loose).unwrap();
    assert_ne!(loose, text);
    assert_eq!(Id32::parse(&loose), None);
    assert_eq!(Id32::parse(&text.to_uppercase()), None);
    assert_eq!(Id32::parse(&text[..51]), None);
    assert_eq!(Id32::parse(&format!("{text}0")), None);
    assert_eq!(Id32::parse(&text.replace(&text[3..4], "w")), None);
}

#[test]
fn chunk_nonce_is_big_endian_with_the_last_flag() {
    assert_eq!(chunk_nonce(1, true), [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1]);
    assert_eq!(chunk_nonce(0x0102, false), [0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 0]);
}

#[test]
fn in_pack_objects_round_trip_at_every_chunk_boundary() {
    let k = keys();
    for len in [0usize, 1, 63, 64, 65, 127, 128, 129, 192, 1000] {
        for kind in [1u8, 8] {
            let plain = plain_of(len, 9);
            let (entry, bytes) = seal_obj(&k.obj(), kind, &plain, 64, 3);
            assert_eq!(bytes.len() as u64, obj_len(len as u64, 64), "len {len}");
            let opened = open_in_pack(&k.obj(), &entry, &bytes).expect("opens");
            assert_eq!(opened.as_slice(), plain.as_slice(), "len {len}");
        }
    }
}

#[test]
fn a_pack_chunk_opens_alone_by_its_span_and_only_with_its_own_index_and_last_flag() {
    let k = keys();
    for len in [0usize, 1, 64, 65, 200, 1000] {
        let plain = plain_of(len, 9);
        let (entry, bytes) = seal_obj(&k.obj(), 1, &plain, 64, 3);
        let n = super::envelope::chunk_count(len as u64, 64);
        let salt = &bytes[..16];
        for index in 0..n {
            let (at, sealed_len) = pack_chunk_span(&entry, index).expect("a span");
            let sealed = &bytes[at as usize..(at + sealed_len) as usize];
            assert_eq!(open_pack_chunk(&k.obj(), &entry, salt, index, sealed), Ok(()), "len {len} chunk {index}");
            let mut flipped = sealed.to_vec();
            flipped[0] ^= 1;
            assert!(open_pack_chunk(&k.obj(), &entry, salt, index, &flipped).is_err(), "len {len} chunk {index} flip");
            if n > 1 {
                let other = (index + 1) % n;
                let (_, other_len) = pack_chunk_span(&entry, other).unwrap();
                if other_len == sealed_len {
                    assert!(open_pack_chunk(&k.obj(), &entry, salt, other, sealed).is_err(), "another index's nonce");
                }
            }
        }
        assert_eq!(pack_chunk_span(&entry, n), None, "past the last chunk");
        assert!(open_pack_chunk(&k.obj(), &entry, &[0u8; 16], 0, &bytes[16..16 + pack_chunk_span(&entry, 0).unwrap().1 as usize]).is_err(), "wrong salt");
    }
    // A full chunk sealed as a non-last chunk does not pass as the last one.
    let plain = plain_of(128, 2);
    let (entry, bytes) = seal_obj(&k.obj(), 1, &plain, 64, 3);
    let (at0, len0) = pack_chunk_span(&entry, 0).unwrap();
    let (_, len1) = pack_chunk_span(&entry, 1).unwrap();
    assert_eq!(len0, len1);
    let first = &bytes[at0 as usize..(at0 + len0) as usize];
    assert!(open_pack_chunk(&k.obj(), &entry, &bytes[..16], 1, first).is_err(), "a truncation that moves the last flag fails");
}

#[test]
fn self_describing_root_round_trips_and_carries_its_header() {
    let k = keys();
    let plain = plain_of(200, 4);
    let bytes = root_bytes(&k.obj(), &plain, 64);
    assert_eq!(&bytes[..4], b"RTSO");
    let opened = open_self(&k.obj(), KIND_ROOT, &root_id32(&k.id, &snap_id()), &bytes).expect("opens");
    assert_eq!(opened.as_slice(), plain.as_slice());
}

#[test]
fn a_pack_object_has_no_plaintext_header() {
    let k = keys();
    let (_, bytes) = seal_obj(&k.obj(), 3, &plain_of(10, 1), 64, 5);
    assert_eq!(&bytes[..16], &[5u8; 16], "the salt leads and nothing else is plain");
    assert_eq!(bytes.len(), 16 + 10 + 16);
}

#[test]
fn s2_tamper_every_header_byte_of_a_root_is_refused() {
    let k = keys();
    let bytes = root_bytes(&k.obj(), &plain_of(150, 2), 64);
    let id = root_id32(&k.id, &snap_id());
    for at in 0..HEADER_LEN {
        let mut cut = bytes.clone();
        cut[at] ^= 0x01;
        assert!(open_self(&k.obj(), KIND_ROOT, &id, &cut).is_err(), "header byte {at}");
    }
}

#[test]
fn s2_tamper_every_body_byte_of_a_root_is_refused() {
    let k = keys();
    let bytes = root_bytes(&k.obj(), &plain_of(100, 2), 64);
    let id = root_id32(&k.id, &snap_id());
    for at in HEADER_LEN..bytes.len() {
        let mut cut = bytes.clone();
        cut[at] ^= 0x80;
        assert_eq!(open_self(&k.obj(), KIND_ROOT, &id, &cut).unwrap_err().row, "auth", "byte {at}");
    }
}

#[test]
fn s2_tamper_root_chunk_size_changed_under_one_chunk_fails_the_key() {
    let k = keys();
    let id = root_id32(&k.id, &snap_id());
    let bytes = root_bytes(&k.obj(), &plain_of(100, 2), 1024 * 1024);
    let cut = with(bytes, 8, &(2u32 * 1024 * 1024).to_le_bytes());
    let err = open_self(&k.obj(), KIND_ROOT, &id, &cut).unwrap_err();
    assert_eq!((err.class, err.row), (Class::Damaged, "auth"));
}

#[test]
fn s2_tamper_entry_chunk_size_changed_on_a_resealed_entry_fails_the_key() {
    let k = keys();
    let (mut entry, bytes) = seal_obj(&k.obj(), 2, &plain_of(50, 6), 1024 * 1024, 4);
    entry.chunk_size = 2 * 1024 * 1024;
    let err = open_in_pack(&k.obj(), &entry, &bytes).unwrap_err();
    assert_eq!((err.class, err.row), (Class::Damaged, "auth"));
}

#[test]
fn s2_tamper_entry_relabelled_to_another_kind_fails_the_key() {
    let k = keys();
    let (mut entry, bytes) = seal_obj(&k.obj(), 2, &plain_of(50, 6), 64, 4);
    entry.kind = 3;
    assert_eq!(open_in_pack(&k.obj(), &entry, &bytes).unwrap_err().row, "auth");
}

#[test]
fn s2_tamper_swapped_chunks_are_refused() {
    let k = keys();
    let (entry, bytes) = seal_obj(&k.obj(), 1, &plain_of(192, 8), 64, 2);
    let mut swapped = bytes.clone();
    let (a, b) = (16, 16 + 64 + 16);
    swapped[a..a + 80].copy_from_slice(&bytes[b..b + 80]);
    swapped[b..b + 80].copy_from_slice(&bytes[a..a + 80]);
    assert_eq!(open_in_pack(&k.obj(), &entry, &swapped).unwrap_err().row, "auth");
}

#[test]
fn s2_tamper_truncation_is_refused() {
    let k = keys();
    let id = root_id32(&k.id, &snap_id());
    let bytes = root_bytes(&k.obj(), &plain_of(192, 8), 64);
    let by_one = &bytes[..bytes.len() - 1];
    assert_eq!(open_self(&k.obj(), KIND_ROOT, &id, by_one).unwrap_err().class, Class::Short);
    let at_boundary = &bytes[..bytes.len() - 80];
    assert_eq!(open_self(&k.obj(), KIND_ROOT, &id, at_boundary).unwrap_err().class, Class::Short);
    let longer: Vec<u8> = bytes.iter().copied().chain([0]).collect();
    assert_eq!(open_self(&k.obj(), KIND_ROOT, &id, &longer).unwrap_err().class, Class::Damaged);
    let (entry, pack) = seal_obj(&k.obj(), 1, &plain_of(192, 8), 64, 2);
    assert!(open_in_pack(&k.obj(), &entry, &pack[..pack.len() - 1]).is_err());
    assert!(open_in_pack(&k.obj(), &entry, &pack[..pack.len() - 80]).is_err());
}

#[test]
fn s2_tamper_a_cleared_last_flag_is_refused() {
    let k = keys();
    let plain = plain_of(100, 1);
    let oid = oid_of(&k.id, 1, &plain);
    let spec = SealSpec { kind: 1, plain_len: 100, chunk_size: 64, id: IdSpec::Oid(oid) };
    let mut sealer = Sealer::with_salt(&k.obj(), &spec, [1; 16]).unwrap();
    sealer.clear_last_flag();
    let mut out = Vec::new();
    sealer.write(&plain, &mut out).unwrap();
    sealer.finish(&mut out).unwrap();
    let entry = Entry { oid, offset: 0, len: out.len() as u64, plain_len: 100, chunk_size: 64, kind: 1 };
    assert_eq!(open_in_pack(&k.obj(), &entry, &out).unwrap_err().row, "auth");
}

#[test]
fn s2_tamper_an_entry_oid_of_another_plaintext_is_refused_by_the_recomputed_oid() {
    let k = keys();
    let (x, y) = (plain_of(70, 1), plain_of(70, 2));
    let oid_x = oid_of(&k.id, 1, &x);
    let spec = SealSpec { kind: 1, plain_len: 70, chunk_size: 64, id: IdSpec::Oid(oid_x) };
    let mut sealer = Sealer::with_salt(&k.obj(), &spec, [1; 16]).unwrap();
    // The writer refuses this pairing; the check is skipped to build the bytes a damaged
    // or hostile writer could produce, which authenticate under their own header.
    sealer.skip_oid_check();
    let mut out = Vec::new();
    sealer.write(&y, &mut out).unwrap();
    sealer.finish(&mut out).unwrap();
    let entry = Entry { oid: oid_x, offset: 0, len: out.len() as u64, plain_len: 70, chunk_size: 64, kind: 1 };
    let err = open_in_pack(&k.obj(), &entry, &out).unwrap_err();
    assert_eq!((err.class, err.row), (Class::Damaged, "oid"));
}

#[test]
fn s2_ids_a_root_under_another_snap_id_fails() {
    let k = keys();
    let bytes = root_bytes(&k.obj(), &plain_of(30, 2), 64);
    let other = id26("rssnapshot0000000000000001");
    let err = open_self(&k.obj(), KIND_ROOT, &root_id32(&k.id, &other), &bytes).unwrap_err();
    assert_eq!((err.class, err.row), (Class::Damaged, "id"));
}

#[test]
fn s2_ids_a_root_is_not_an_index_and_the_domains_differ() {
    let k = keys();
    let id = id26("rssnapshot0000000000000000");
    assert_ne!(root_id32(&k.id, &id), index_id32(&k.id, &id));
    let bytes = root_bytes(&k.obj(), &plain_of(30, 2), 64);
    let as_index = open_self(&k.obj(), KIND_INDEX, &root_id32(&k.id, &snap_id()), &bytes);
    assert_eq!(as_index.unwrap_err().row, "kind-file");
}

#[test]
fn an_oid_depends_on_the_kind_and_the_plaintext() {
    let k = keys();
    let a = oid_of(&k.id, 1, b"abc");
    assert_ne!(a, oid_of(&k.id, 2, b"abc"));
    assert_ne!(a, oid_of(&k.id, 1, b"abd"));
    assert_eq!(a, oid_of(&k.id, 1, b"abc"));
}

#[test]
fn the_sealer_refuses_what_a_writer_must_not_produce() {
    let k = keys();
    let o = k.obj();
    let oid = oid_of(&k.id, 1, b"abcd");
    let spec = |kind, plain_len, chunk_size, id| SealSpec { kind, plain_len, chunk_size, id };
    // Overrun, a short plaintext and a wrong oid.
    let mut sealer = Sealer::with_salt(&o, &spec(1, 3, 64, IdSpec::Oid(oid)), [0; 16]).unwrap();
    assert_eq!(sealer.write(b"abcd", &mut Vec::new()), Err(SealErr::Overrun));
    let mut sealer = Sealer::with_salt(&o, &spec(1, 4, 64, IdSpec::Oid(oid)), [0; 16]).unwrap();
    sealer.write(b"abc", &mut Vec::new()).unwrap();
    assert_eq!(sealer.finish(&mut Vec::new()), Err(SealErr::Mismatch));
    let mut sealer = Sealer::with_salt(&o, &spec(1, 4, 64, IdSpec::Oid(oid)), [0; 16]).unwrap();
    sealer.write(b"abce", &mut Vec::new()).unwrap();
    assert_eq!(sealer.finish(&mut Vec::new()), Err(SealErr::Mismatch));
    // Kind and id form must agree; chunk sizes and caps are enforced.
    assert!(matches!(Sealer::with_salt(&o, &spec(1, 4, 64, IdSpec::Fixed(oid)), [0; 16]), Err(SealErr::Spec)));
    assert!(matches!(Sealer::with_salt(&o, &spec(10, 4, 64, IdSpec::Oid(oid)), [0; 16]), Err(SealErr::Spec)));
    assert!(matches!(Sealer::with_salt(&o, &spec(0, 4, 64, IdSpec::Oid(oid)), [0; 16]), Err(SealErr::Spec)));
    assert!(matches!(Sealer::with_salt(&o, &spec(1, 4, 63, IdSpec::Oid(oid)), [0; 16]), Err(SealErr::Spec)));
    assert!(matches!(Sealer::with_salt(&o, &spec(10, 4 * 1024 * 1024 + 1, 64, IdSpec::Fixed(oid)), [0; 16]), Err(SealErr::Spec)));
}

#[test]
fn a_random_salt_differs_between_seals() {
    let k = keys();
    let plain = plain_of(10, 1);
    let oid = oid_of(&k.id, 1, &plain);
    let spec = SealSpec { kind: 1, plain_len: 10, chunk_size: 64, id: IdSpec::Oid(oid) };
    let seal = || {
        let mut sealer = Sealer::new(&k.obj(), &spec).unwrap();
        let mut out = Vec::new();
        sealer.write(&plain, &mut out).unwrap();
        sealer.finish(&mut out).unwrap();
        out
    };
    assert_ne!(seal(), seal());
}
