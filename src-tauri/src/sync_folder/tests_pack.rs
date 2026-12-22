//! Rows of the pack and its index: S2-PAIR, S2-IDS (index) and the index half of
//! S2-CAPS. `cargo test --lib sync_folder::tests_pack` selects them. Packs are written
//! by `PackWriter` through a fault-injecting `MemSink`. Synthetic data only.

use super::envelope::{obj_len, Class, Entry, ObjKeys, KIND_INDEX};
use super::ids::{index_id32, oid_of, Id32};
use super::pack::{
    classify_pair, open_index, read_object, seal_index, AddErr, Cause, Done, FinishErr, Pair, PackIndex, PackWriter, ReadErr,
    COUNT_CAP, ENTRY_LEN, INDEX_HEADER_LEN,
};
use super::sink::{Id26, ObjName, SinkCode};
use super::envelope::{open_self, SealErr};
use super::test_mem_sink::MemSink;
use super::tests_envelope::{id26, keys, pack_id, plain_of};

fn add(w: &mut PackWriter<'_, MemSink>, k: &ObjKeys, kind: u8, plain: &[u8]) -> Result<Id32, AddErr> {
    let oid = oid_of(k.id, kind, plain);
    w.add_object(k, kind, oid, plain, 64).map(|_| oid)
}

/// Three objects of different sizes in one pack on a fresh sink.
fn pack_of_three(sink: &MemSink, k: &ObjKeys) -> (Done, Vec<(u8, Vec<u8>)>) {
    let objects: Vec<(u8, Vec<u8>)> = vec![(1, plain_of(10, 1)), (2, plain_of(64, 2)), (3, plain_of(200, 3))];
    let mut writer = PackWriter::new(sink).unwrap();
    for (kind, plain) in &objects {
        add(&mut writer, k, *kind, plain).unwrap();
    }
    (writer.finish(k, &pack_id()).unwrap(), objects)
}

fn sizes(sink: &MemSink, id: &Id26) -> (Option<u64>, Option<u64>) {
    let len = |name: ObjName| sink.get(&name).map(|b| b.len() as u64);
    (len(ObjName::Pack(id.clone())), len(ObjName::PackIndex(id.clone())))
}

fn classify(sink: &MemSink, k: &ObjKeys, id: &Id26) -> Pair {
    let (rtp, rti) = sizes(sink, id);
    classify_pair(sink, k, id, rtp, rti).unwrap()
}

/// A sink holding a real pack of `pack_len` bytes and `index` sealed under its id.
fn sink_with(k: &ObjKeys, index: &PackIndex, rtp_len: usize) -> MemSink {
    let sink = MemSink::new();
    sink.put_raw(ObjName::Pack(index.pack_id.clone()), &vec![0u8; rtp_len]);
    sink.put_raw(ObjName::PackIndex(index.pack_id.clone()), &seal_index(k, index).unwrap());
    sink
}

fn entry(k: &ObjKeys, seed: u8, offset: u64, plain_len: u64) -> Entry {
    let plain = plain_of(plain_len as usize, seed);
    Entry { oid: oid_of(k.id, 1, &plain), offset, len: obj_len(plain_len, 64), plain_len, chunk_size: 64, kind: 1 }
}

#[test]
fn a_written_pack_is_a_complete_pair_and_every_object_opens() {
    let keys = keys();
    let k = keys.obj();
    let sink = MemSink::new();
    let (done, objects) = pack_of_three(&sink, &k);
    assert!(done.flushed);
    assert_eq!(classify(&sink, &k, &pack_id()), Pair::Complete(done.index.clone()));
    assert_eq!(done.index.entries.len(), 3);
    for (entry, (_, plain)) in done.index.entries.iter().zip(&objects) {
        let opened = read_object(&sink, &k, &pack_id(), entry).unwrap();
        assert_eq!(opened.as_slice(), plain.as_slice());
    }
    // The pack has no header: the first envelope starts at offset 0.
    assert_eq!(done.index.entries[0].offset, 0);
    // Temps are gone; the pack, then its index, are the only files.
    assert_eq!(sink.names().len(), 2);
}

#[test]
fn the_pack_is_published_before_its_index() {
    let keys = keys();
    let sink = MemSink::new();
    pack_of_three(&sink, &keys.obj());
    let log = sink.log();
    let publishes: Vec<usize> = log.iter().enumerate().filter(|(_, l)| *l == "publish").map(|(i, _)| i).collect();
    assert_eq!(publishes.len(), 2);
    // The index is a put_file: its temp is created after the first publish.
    let creates: Vec<usize> = log.iter().enumerate().filter(|(_, l)| *l == "create").map(|(i, _)| i).collect();
    assert!(creates[1] > publishes[0]);
}

#[test]
fn s2_pair_a_lone_index_is_absent_and_a_lone_pack_is_invisible() {
    let keys = keys();
    let k = keys.obj();
    let sink = MemSink::new();
    pack_of_three(&sink, &k);
    let (rtp, rti) = sizes(&sink, &pack_id());
    assert_eq!(classify_pair(&sink, &k, &pack_id(), None, rti).unwrap(), Pair::Absent);
    assert_eq!(classify_pair(&sink, &k, &pack_id(), rtp, None).unwrap(), Pair::Invisible);
}

#[test]
fn s2_pair_a_pack_one_byte_off_is_absent() {
    let keys = keys();
    let k = keys.obj();
    let sink = MemSink::new();
    let (done, _) = pack_of_three(&sink, &k);
    for delta in [-1i64, 1] {
        let rtp = (done.index.pack_len as i64 + delta) as u64;
        let (_, rti) = sizes(&sink, &pack_id());
        assert_eq!(classify_pair(&sink, &k, &pack_id(), Some(rtp), rti).unwrap(), Pair::Absent, "delta {delta}");
    }
}

#[test]
fn s2_pair_an_entry_length_other_than_obj_len_is_damaged() {
    let keys = keys();
    let k = keys.obj();
    let mut e = entry(&k, 1, 0, 10);
    e.len += 1;
    let index = PackIndex { pack_id: pack_id(), pack_len: e.len, entries: vec![e] };
    let sink = sink_with(&k, &index, e.len as usize);
    assert_eq!(classify(&sink, &k, &pack_id()), Pair::Damaged("entry-len"));
}

#[test]
fn s2_pair_a_gap_an_overlap_and_a_first_offset_are_damaged() {
    let keys = keys();
    let k = keys.obj();
    let (a, b) = (entry(&k, 1, 0, 10), entry(&k, 2, 0, 20));
    let rows: [(&str, u64, u64); 3] = [
        ("gap", a.len + 1, a.len + 1 + b.len),
        ("overlap", a.len - 1, a.len - 1 + b.len),
        ("first-offset", 0, a.len + b.len),
    ];
    for (name, second_offset, pack_len) in rows {
        let first = if name == "first-offset" { Entry { offset: 1, ..a } } else { a };
        let second = Entry { offset: second_offset, ..b };
        let index = PackIndex { pack_id: pack_id(), pack_len, entries: vec![first, second] };
        let sink = sink_with(&k, &index, pack_len as usize);
        assert_eq!(classify(&sink, &k, &pack_id()), Pair::Damaged("entry-offset"), "{name}");
    }
}

#[test]
fn s2_pair_swapped_offsets_in_a_resealed_index_are_damaged() {
    let keys = keys();
    let k = keys.obj();
    let (a, b) = (entry(&k, 1, 0, 10), entry(&k, 2, 0, 20));
    let (a, b) = (Entry { offset: b.len, ..a }, Entry { offset: 0, ..b });
    let index = PackIndex { pack_id: pack_id(), pack_len: a.len + b.len, entries: vec![a, b] };
    let sink = sink_with(&k, &index, (a.len + b.len) as usize);
    assert_eq!(classify(&sink, &k, &pack_id()), Pair::Damaged("entry-offset"));
}

#[test]
fn s2_pair_a_last_entry_short_of_the_pack_length_is_damaged() {
    let keys = keys();
    let k = keys.obj();
    let a = entry(&k, 1, 0, 10);
    let index = PackIndex { pack_id: pack_id(), pack_len: a.len + 5, entries: vec![a] };
    let sink = sink_with(&k, &index, (a.len + 5) as usize);
    assert_eq!(classify(&sink, &k, &pack_id()), Pair::Damaged("index-pack-len"));
}

#[test]
fn a_duplicate_oid_in_an_index_is_damaged() {
    let keys = keys();
    let k = keys.obj();
    let a = entry(&k, 1, 0, 10);
    let b = Entry { offset: a.len, ..a };
    let index = PackIndex { pack_id: pack_id(), pack_len: a.len * 2, entries: vec![a, b] };
    let sink = sink_with(&k, &index, (a.len * 2) as usize);
    assert_eq!(classify(&sink, &k, &pack_id()), Pair::Damaged("entry-duplicate"));
}

#[test]
fn s2_pair_a_tampered_index_is_damaged_and_a_short_one_is_short() {
    let keys = keys();
    let k = keys.obj();
    let sink = MemSink::new();
    pack_of_three(&sink, &k);
    let name = ObjName::PackIndex(pack_id());
    let good = sink.get(&name).unwrap();
    let mut bad = good.clone();
    let last = bad.len() - 1;
    bad[last] ^= 1;
    sink.put_raw(name.clone(), &bad);
    assert_eq!(classify(&sink, &k, &pack_id()), Pair::Damaged("auth"));
    sink.put_raw(name.clone(), &good[..good.len() - 1]);
    assert_eq!(classify(&sink, &k, &pack_id()), Pair::Short);
    sink.put_raw(name, &good[..10]);
    assert_eq!(classify(&sink, &k, &pack_id()), Pair::Short);
}

#[test]
fn an_index_with_a_newer_version_reads_newer() {
    let keys = keys();
    let k = keys.obj();
    let sink = MemSink::new();
    pack_of_three(&sink, &k);
    let name = ObjName::PackIndex(pack_id());
    let mut bytes = sink.get(&name).unwrap();
    bytes[4] = 2;
    sink.put_raw(name, &bytes);
    assert_eq!(classify(&sink, &k, &pack_id()), Pair::Newer("version"));
}

#[test]
fn s2_ids_an_index_under_another_pack_name_fails() {
    let keys = keys();
    let k = keys.obj();
    let sink = MemSink::new();
    pack_of_three(&sink, &k);
    let other = id26("rspack0000000000000000ab13");
    let bytes = sink.get(&ObjName::PackIndex(pack_id())).unwrap();
    assert_eq!(open_index(&k, &other, &bytes).unwrap_err().row, "id");
    // Placed under the other name beside a pack of the right size, it is damaged.
    let (rtp, _) = sizes(&sink, &pack_id());
    sink.put_raw(ObjName::PackIndex(other.clone()), &bytes);
    sink.put_raw(ObjName::Pack(other.clone()), &vec![0u8; rtp.unwrap() as usize]);
    assert_eq!(classify(&sink, &k, &other), Pair::Damaged("id"));
}

#[test]
fn an_index_whose_inner_pack_id_is_another_pack_is_damaged_even_under_the_right_id() {
    let keys = keys();
    let k = keys.obj();
    let a = entry(&k, 1, 0, 10);
    let inner = id26("rspack0000000000000000ab13");
    let index = PackIndex { pack_id: inner, pack_len: a.len, entries: vec![a] };
    // Sealed under the id of `pack_id()`, whose plaintext names another pack.
    let bytes = super::tests_envelope::seal_self(&k, KIND_INDEX, &index.encode(), 1024 * 1024, 9, index_id32(k.id, &pack_id()));
    assert_eq!(open_index(&k, &pack_id(), &bytes).unwrap_err().row, "index-pack-id");
}

#[test]
fn index_plaintext_rules_have_a_class_each() {
    let keys = keys();
    let k = keys.obj();
    let a = entry(&k, 1, 0, 10);
    let good = PackIndex { pack_id: pack_id(), pack_len: a.len, entries: vec![a] }.encode();
    let patched = |at: usize, patch: &[u8]| {
        let mut bytes = good.clone();
        bytes[at..at + patch.len()].copy_from_slice(patch);
        PackIndex::parse(&bytes).map(|_| ()).map_err(|e| (e.class, e.row))
    };
    assert_eq!(PackIndex::parse(&good).map(|_| ()).map_err(|e| (e.class, e.row)), Ok(()));
    assert_eq!(patched(0, &[0, 0]), Err((Class::Damaged, "index-version")));
    assert_eq!(patched(0, &[2, 0]), Err((Class::Newer, "index-version")));
    assert_eq!(patched(2, &[1]), Err((Class::Newer, "index-reserved")));
    assert_eq!(patched(30, &[1]), Err((Class::Newer, "index-reserved")));
    assert_eq!(patched(44, &[1]), Err((Class::Newer, "index-reserved")));
    assert_eq!(patched(40, &0u32.to_le_bytes()), Err((Class::Damaged, "index-count")));
    assert_eq!(patched(40, &(COUNT_CAP + 1).to_le_bytes()), Err((Class::Newer, "index-count")));
    assert_eq!(patched(40, &2u32.to_le_bytes()), Err((Class::Damaged, "index-size")));
    assert_eq!(patched(4, b"!"), Err((Class::Damaged, "index-pack-id")));
    assert_eq!(patched(INDEX_HEADER_LEN + 61, &[1]), Err((Class::Newer, "entry-reserved")));
    assert_eq!(patched(INDEX_HEADER_LEN + 60, &[9]), Err((Class::Damaged, "entry-kind")));
    assert_eq!(patched(INDEX_HEADER_LEN + 60, &[11]), Err((Class::Newer, "entry-kind")));
    assert_eq!(PackIndex::parse(&good[..INDEX_HEADER_LEN - 1]).map(|_| ()).map_err(|e| e.row), Err("index-short"));
    assert_eq!(good.len(), INDEX_HEADER_LEN + ENTRY_LEN);
}

#[test]
fn s2_pair_a_refused_truncate_abandons_the_temp_and_returns_every_object() {
    let keys = keys();
    let k = keys.obj();
    let sink = MemSink::new();
    let mut writer = PackWriter::new(&sink).unwrap();
    let first = add(&mut writer, &k, 1, &plain_of(100, 1)).unwrap();
    // The second object has 3 chunks (appended piece by piece), then one append fails.
    sink.fail_append_in(2);
    sink.refuse_truncate(true);
    let plain = plain_of(192, 2);
    let second = oid_of(k.id, 2, &plain);
    let err = writer.add_object(&k, 2, second, &plain, 64).unwrap_err();
    assert_eq!(err, AddErr::Abandoned { returned: vec![first, second] });
    // Nothing is appended after the refusal, and the pack cannot be finished.
    let appends = sink.log().iter().filter(|l| *l == "append").count();
    assert_eq!(add(&mut writer, &k, 3, &plain_of(5, 3)).unwrap_err(), AddErr::Dead);
    assert_eq!(sink.log().iter().filter(|l| *l == "append").count(), appends);
    assert_eq!(writer.finish(&k, &pack_id()).unwrap_err(), FinishErr::Dead);
    assert!(sink.names().iter().all(|n| !matches!(n, ObjName::Pack(_) | ObjName::PackIndex(_))));
    // The objects go into a new pack.
    let mut again = PackWriter::new(&sink).unwrap();
    again.add_object(&k, 1, first, &plain_of(100, 1), 64).unwrap();
    again.add_object(&k, 2, second, &plain, 64).unwrap();
    let done = again.finish(&k, &pack_id()).unwrap();
    assert_eq!(classify(&sink, &k, &pack_id()), Pair::Complete(done.index));
}

#[test]
fn a_failed_append_is_cut_back_and_the_pack_stays_usable() {
    let keys = keys();
    let k = keys.obj();
    let sink = MemSink::new();
    let mut writer = PackWriter::new(&sink).unwrap();
    add(&mut writer, &k, 1, &plain_of(100, 1)).unwrap();
    let kept = writer.len();
    sink.fail_append_in(2);
    let plain = plain_of(192, 2);
    let err = writer.add_object(&k, 2, oid_of(k.id, 2, &plain), &plain, 64).unwrap_err();
    assert_eq!(err, AddErr::RolledBack(Cause::Sink(super::sink::SinkError(SinkCode::Io))));
    assert_eq!(writer.len(), kept);
    assert_eq!(writer.count(), 1);
    // The retry of the same object lands after the first one with no hole.
    add(&mut writer, &k, 2, &plain).unwrap();
    let done = writer.finish(&k, &pack_id()).unwrap();
    assert_eq!(done.index.entries[1].offset, kept);
    assert_eq!(classify(&sink, &k, &pack_id()), Pair::Complete(done.index.clone()));
    let opened = read_object(&sink, &k, &pack_id(), &done.index.entries[1]).unwrap();
    assert_eq!(opened.as_slice(), plain.as_slice());
}

#[test]
fn an_object_whose_oid_does_not_match_is_cut_out_of_the_pack() {
    let keys = keys();
    let k = keys.obj();
    let sink = MemSink::new();
    let mut writer = PackWriter::new(&sink).unwrap();
    add(&mut writer, &k, 1, &plain_of(100, 1)).unwrap();
    let kept = writer.len();
    let plain = plain_of(70, 2);
    let wrong = oid_of(k.id, 2, &plain_of(70, 3));
    let err = writer.add_object(&k, 2, wrong, &plain, 64).unwrap_err();
    assert_eq!(err, AddErr::RolledBack(Cause::Seal(SealErr::Mismatch)));
    assert_eq!(writer.len(), kept);
    let done = writer.finish(&k, &pack_id()).unwrap();
    assert_eq!(done.index.pack_len, kept);
}

#[test]
fn a_duplicate_oid_and_an_empty_pack_are_refused_without_a_write() {
    let keys = keys();
    let k = keys.obj();
    let sink = MemSink::new();
    let mut writer = PackWriter::new(&sink).unwrap();
    add(&mut writer, &k, 1, &plain_of(10, 1)).unwrap();
    assert_eq!(add(&mut writer, &k, 1, &plain_of(10, 1)).unwrap_err(), AddErr::Duplicate);
    assert_eq!(writer.count(), 1);
    let empty = PackWriter::new(&sink).unwrap();
    assert_eq!(empty.finish(&k, &pack_id()).unwrap_err(), FinishErr::Empty);
}

#[test]
fn a_pack_name_already_taken_is_never_replaced() {
    let keys = keys();
    let k = keys.obj();
    let sink = MemSink::new();
    pack_of_three(&sink, &k);
    let before = sink.get(&ObjName::Pack(pack_id())).unwrap();
    let mut writer = PackWriter::new(&sink).unwrap();
    add(&mut writer, &k, 1, &plain_of(10, 9)).unwrap();
    assert_eq!(writer.finish(&k, &pack_id()).unwrap_err(), FinishErr::Sink(super::sink::SinkError(SinkCode::Exists)));
    assert_eq!(sink.get(&ObjName::Pack(pack_id())).unwrap(), before);
}

#[test]
fn reading_an_object_from_a_damaged_pack_is_refused() {
    let keys = keys();
    let k = keys.obj();
    let sink = MemSink::new();
    let (done, _) = pack_of_three(&sink, &k);
    let name = ObjName::Pack(pack_id());
    let mut bytes = sink.get(&name).unwrap();
    let second = done.index.entries[1];
    bytes[second.offset as usize + 20] ^= 1;
    sink.put_raw(name, &bytes);
    let err = read_object(&sink, &k, &pack_id(), &second).unwrap_err();
    assert!(matches!(err, ReadErr::Env(e) if e.row == "auth"));
    let first = read_object(&sink, &k, &pack_id(), &done.index.entries[0]);
    assert!(first.is_ok());
    // An entry that runs past the end of the file is a sink refusal, not a panic.
    let past = Entry { offset: second.offset + 1_000_000, ..second };
    assert!(matches!(read_object(&sink, &k, &pack_id(), &past), Err(ReadErr::Sink(_))));
}

#[test]
fn an_index_opens_only_under_its_own_keys() {
    let keys = keys();
    let k = keys.obj();
    let sink = MemSink::new();
    pack_of_three(&sink, &k);
    let bytes = sink.get(&ObjName::PackIndex(pack_id())).unwrap();
    let other = super::tests_envelope::Keys::derive(&[9u8; 32], &id26("rsvectorfolder0000000000ab"));
    let err = open_self(&other.obj(), KIND_INDEX, &index_id32(&other.id, &pack_id()), &bytes).unwrap_err();
    assert_eq!(err.row, "id");
}

/// Deterministic noise, so a dropped or reordered chunk changes the sealed bytes.
fn noise(len: usize) -> Vec<u8> {
    let mut x: u64 = 0x9E37_79B9_7F4A_7C15;
    (0..len)
        .map(|_| {
            x ^= x << 13;
            x ^= x >> 7;
            x ^= x << 17;
            (x >> 24) as u8
        })
        .collect()
}

const MIB: u32 = 1 << 20;

#[test]
fn s3_stream_a_streamed_object_equals_the_whole_buffer_object() {
    let keys = keys();
    let k = keys.obj();
    let plain = noise(3 * MIB as usize + 12_345);
    let oid = oid_of(k.id, 1, &plain);

    let whole = MemSink::new();
    let mut a = PackWriter::new(&whole).unwrap();
    a.fix_salts(7);
    a.add_object(&k, 1, oid, &plain, MIB).unwrap();
    let done_a = a.finish(&k, &pack_id()).unwrap();

    let streamed = MemSink::new();
    let mut b = PackWriter::new(&streamed).unwrap();
    b.fix_salts(7);
    b.begin_object(&k, 1, oid, plain.len() as u64, MIB).unwrap();
    // Parts that straddle chunk boundaries, ending on a short tail.
    for part in plain.chunks(700_001) {
        b.write_part(part).unwrap();
    }
    let entry = b.end_object().unwrap();
    let done_b = b.finish(&k, &pack_id()).unwrap();

    assert_eq!(entry, done_b.index.entries[0]);
    assert_eq!(done_a.index, done_b.index);
    assert_eq!(whole.get(&ObjName::Pack(pack_id())), streamed.get(&ObjName::Pack(pack_id())));
    assert_eq!(whole.get(&ObjName::PackIndex(pack_id())), streamed.get(&ObjName::PackIndex(pack_id())));
    let opened = read_object(&streamed, &k, &pack_id(), &entry).unwrap();
    assert_eq!(opened.as_slice(), plain.as_slice());
}

#[test]
fn s3_stream_a_mismatch_at_the_end_cuts_back_to_the_object_start() {
    let keys = keys();
    let k = keys.obj();
    let sink = MemSink::new();
    let mut writer = PackWriter::new(&sink).unwrap();
    add(&mut writer, &k, 1, &plain_of(100, 1)).unwrap();
    let kept = writer.len();
    let plain = noise(200_000);
    let wrong = oid_of(k.id, 1, &noise(200_001));
    writer.begin_object(&k, 1, wrong, plain.len() as u64, 64 * 1024).unwrap();
    for part in plain.chunks(50_000) {
        writer.write_part(part).unwrap();
    }
    assert_eq!(writer.end_object().unwrap_err(), AddErr::RolledBack(Cause::Seal(SealErr::Mismatch)));
    assert_eq!(writer.len(), kept);
    assert_eq!(writer.count(), 1);
    // The cut is real: the temp ends where the object began, and the writer takes the next object.
    add(&mut writer, &k, 2, &plain_of(30, 2)).unwrap();
    let done = writer.finish(&k, &pack_id()).unwrap();
    assert_eq!(done.index.entries[1].offset, kept);
    assert_eq!(classify(&sink, &k, &pack_id()), Pair::Complete(done.index));
}

#[test]
fn s3_stream_a_failed_part_cuts_the_whole_object_and_calls_out_of_order_are_refused() {
    let keys = keys();
    let k = keys.obj();
    let sink = MemSink::new();
    let mut writer = PackWriter::new(&sink).unwrap();
    assert_eq!(writer.write_part(&[1]).unwrap_err(), AddErr::Sequence);
    assert_eq!(writer.end_object().unwrap_err(), AddErr::Sequence);
    add(&mut writer, &k, 1, &plain_of(100, 1)).unwrap();
    let kept = writer.len();
    let plain = plain_of(192, 2);
    let oid = oid_of(k.id, 2, &plain);
    writer.begin_object(&k, 2, oid, 192, 64).unwrap();
    assert_eq!(writer.begin_object(&k, 2, oid, 192, 64).unwrap_err(), AddErr::Sequence);
    writer.write_part(&plain[..64]).unwrap();
    sink.fail_append_in(1);
    let err = writer.write_part(&plain[64..]).unwrap_err();
    assert_eq!(err, AddErr::RolledBack(Cause::Sink(super::sink::SinkError(SinkCode::Io))));
    assert_eq!(writer.len(), kept);
    assert_eq!(writer.write_part(&[1]).unwrap_err(), AddErr::Sequence);
    add(&mut writer, &k, 2, &plain).unwrap();
    let done = writer.finish(&k, &pack_id()).unwrap();
    assert_eq!(done.index.entries[1].offset, kept);
}

#[test]
fn s3_stream_an_open_object_abandons_the_pack_at_finish() {
    let keys = keys();
    let k = keys.obj();
    let sink = MemSink::new();
    let mut writer = PackWriter::new(&sink).unwrap();
    add(&mut writer, &k, 1, &plain_of(10, 1)).unwrap();
    writer.begin_object(&k, 2, oid_of(k.id, 2, &plain_of(10, 2)), 10, 64).unwrap();
    assert_eq!(writer.finish(&k, &pack_id()).unwrap_err(), FinishErr::Dead);
}
