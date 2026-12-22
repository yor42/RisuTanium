//! Rows of the fresh view: S3-CACHE, S3-SIZE, S3-SHORT, S3-DEDUPE-R and the Rust halves
//! of the reads that feed them. `cargo test --lib sync_folder::tests_view` selects them.
//! Packs and roots come from the real writers; the generic rows run on `MemSink`, the
//! session rows on a real folder through the desktop sink. Synthetic data only.

use std::cell::Cell;
use std::collections::BTreeSet;
use std::fs;

use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use serde_json::json;

use super::base::{BaseFile, BaseState};
use super::envelope::{ObjKeys, KIND_ROOT};
use super::ids::{oid_of, root_id32, Id32};
use super::pack::{PackWriter, Done};
use super::session::SessionCode;
use super::sink::{Id26, ObjName, SyncSink, Tag8};
use super::sink_desktop::DesktopSink;
use super::test_mem_sink::MemSink;
use super::tests_envelope::{folder_id, keys, plain_of, seal_self};
use super::tests_session::{id, is_zero, raw_keys, Rig};
use super::view::{
    build_view, encode_reads, index_seen_key, need, read_objects, root_seen_key, run_need, run_read_objects, run_view, BadSet,
    NeedItem, ObjRead, RootState, RunView, SeenMap, ViewCache, ViewData, READ_OBJECT_CAP, STATUS_DAMAGED,
    STATUS_DEFERRED, STATUS_MISSING, STATUS_OK, STATUS_TOO_LARGE,
};
use crate::durable_write::RealOps;

fn pid(c: char) -> Id26 {
    Id26::parse(&c.to_string().repeat(26)).expect("a valid id")
}

fn object(kind: u8, seed: u8, len: usize) -> (u8, Vec<u8>) {
    (kind, plain_of(len, seed))
}

/// Writes one pack of `objects`; the oids come back in order.
fn write_pack(sink: &MemSink, k: &ObjKeys, pack: &Id26, objects: &[(u8, Vec<u8>)]) -> (Done, Vec<Id32>) {
    let mut writer = PackWriter::new(sink).unwrap();
    let mut oids = Vec::new();
    for (kind, plain) in objects {
        let oid = oid_of(k.id, *kind, plain);
        writer.add_object(k, *kind, oid, plain, 64).unwrap();
        oids.push(oid);
    }
    (writer.finish(k, pack).unwrap(), oids)
}

fn put_root(sink: &MemSink, k: &ObjKeys, snap: &Id26, plain: &[u8]) {
    sink.put_raw(ObjName::Root(snap.clone()), &seal_self(k, KIND_ROOT, plain, 64, 5, root_id32(k.id, snap)));
}

fn view_of(sink: &MemSink, k: &ObjKeys, cache: &mut ViewCache) -> ViewData {
    build_view(sink, k, cache, &folder_id(), &|| false).expect("a view")
}

fn flip(sink: &MemSink, name: &ObjName, at: usize) {
    let mut bytes = sink.get(name).expect("the file");
    let at = at % bytes.len();
    bytes[at] ^= 0x01;
    sink.put_raw(name.clone(), &bytes);
}

fn run_with_state() -> RunView {
    let mut run = RunView::default();
    run.load(BadSet::default(), SeenMap::default());
    run
}

fn item(oid: Id32, in_r: bool) -> NeedItem {
    NeedItem { oid, in_r }
}

// ---------------------------------------------------------------- the view

#[test]
fn a_complete_pair_offers_every_object_and_two_packs_give_two_locations() {
    let ks = keys();
    let k = ks.obj();
    let sink = MemSink::new();
    let shared = object(1, 7, 90);
    let (_, a) = write_pack(&sink, &k, &pid('a'), &[shared.clone(), object(2, 8, 10)]);
    let (_, b) = write_pack(&sink, &k, &pid('b'), &[shared.clone()]);
    assert_eq!(a[0], b[0]);
    let view = view_of(&sink, &k, &mut ViewCache::default());
    assert_eq!(view.complete_packs, 2);
    assert_eq!(view.locations.len(), 2);
    let packs: Vec<&Id26> = view.locations[&a[0]].iter().map(|l| &l.pack).collect();
    assert_eq!(packs, vec![&pid('a'), &pid('b')], "every complete location, in pack-id order");
    assert_eq!(view.locations[&a[1]].len(), 1);
    assert!(view.damaged_indexes.is_empty() && view.short_indexes.is_empty() && view.newer_indexes.is_empty());
}

#[test]
fn s3_cache_an_index_is_read_once_and_dropped_when_either_file_leaves_or_changes() {
    let ks = keys();
    let k = ks.obj();
    let sink = MemSink::new();
    let mut cache = ViewCache::default();
    let (_, oids) = write_pack(&sink, &k, &pid('a'), &[object(1, 1, 10)]);
    let rti = ObjName::PackIndex(pid('a'));
    let rtp = ObjName::Pack(pid('a'));
    assert_eq!(view_of(&sink, &k, &mut cache).locations.len(), 1);
    let first = sink.read_lens(&rti).len();
    assert!(first > 0 && cache.len() == 1);
    assert_eq!(view_of(&sink, &k, &mut cache).locations.len(), 1);
    assert_eq!(sink.read_lens(&rti).len(), first, "the second view reads no index bytes");

    // The `.rtp` leaves the listing while its `.rti` stays: nothing is offered from memory.
    let rtp_bytes = sink.get(&rtp).unwrap();
    sink.delete_if_size(&rtp, rtp_bytes.len() as u64).unwrap();
    let gone = view_of(&sink, &k, &mut cache);
    assert!(gone.locations.is_empty() && gone.complete_packs == 0);
    assert_eq!(cache.len(), 0, "the entry is dropped");

    // It returns: the index is read again.
    sink.put_raw(rtp.clone(), &rtp_bytes);
    assert_eq!(view_of(&sink, &k, &mut cache).locations.len(), 1);
    let again = sink.read_lens(&rti).len();
    assert!(again > first, "a dropped entry is read again");

    // The `.rtp` changes size under a warm cache: the pair no longer matches its index.
    let mut longer = rtp_bytes.clone();
    longer.push(0);
    sink.put_raw(rtp.clone(), &longer);
    assert!(view_of(&sink, &k, &mut cache).locations.is_empty());
    assert_eq!(cache.len(), 0);
    sink.put_raw(rtp.clone(), &rtp_bytes);

    // The `.rti` leaves: the same.
    let rti_bytes = sink.get(&rti).unwrap();
    sink.delete_if_size(&rti, rti_bytes.len() as u64).unwrap();
    assert!(view_of(&sink, &k, &mut cache).locations.is_empty());
    assert_eq!(cache.len(), 0);
    sink.put_raw(rti.clone(), &rti_bytes);
    assert_eq!(view_of(&sink, &k, &mut cache).locations[&oids[0]].len(), 1);
}

#[test]
fn s3_cache_belongs_to_one_folder() {
    let ks = keys();
    let k = ks.obj();
    let sink = MemSink::new();
    let mut cache = ViewCache::default();
    write_pack(&sink, &k, &pid('a'), &[object(1, 1, 10)]);
    view_of(&sink, &k, &mut cache);
    assert_eq!(cache.len(), 1);
    let other = id('g');
    build_view(&sink, &k, &mut cache, &other, &|| false).unwrap();
    let rti = ObjName::PackIndex(pid('a'));
    assert!(sink.read_lens(&rti).len() >= 2, "another folder starts with an empty cache");
}

#[test]
fn s3_size_a_pack_not_exactly_the_indexed_length_is_not_a_location_and_not_damage() {
    let ks = keys();
    let k = ks.obj();
    let sink = MemSink::new();
    write_pack(&sink, &k, &pid('a'), &[object(1, 1, 10)]);
    let rtp = ObjName::Pack(pid('a'));
    let whole = sink.get(&rtp).unwrap();
    let mut longer = whole.clone();
    longer.push(0);
    for cut in [whole[..whole.len() - 1].to_vec(), longer] {
        sink.put_raw(rtp.clone(), &cut);
        let view = view_of(&sink, &k, &mut ViewCache::default());
        assert!(view.locations.is_empty(), "no location from a pack of the wrong size");
        assert_eq!(view.complete_packs, 0);
        assert!(view.damaged_indexes.is_empty() && view.short_indexes.is_empty());
    }
}

#[test]
fn s3_short_an_index_still_arriving_is_neither_a_location_nor_damaged_nor_seen() {
    let ks = keys();
    let k = ks.obj();
    let sink = MemSink::new();
    write_pack(&sink, &k, &pid('a'), &[object(1, 1, 10)]);
    let rti = ObjName::PackIndex(pid('a'));
    let whole = sink.get(&rti).unwrap();
    for len in [10, whole.len() - 5] {
        sink.put_raw(rti.clone(), &whole[..len]);
        let view = view_of(&sink, &k, &mut ViewCache::default());
        assert_eq!(view.short_indexes, vec![pid('a')], "cut at {len}");
        assert!(view.damaged_indexes.is_empty(), "cut at {len}");
        assert!(view.locations.is_empty());
        let mut run = run_with_state();
        run.adopt(view, 1_000);
        assert!(run.seen().is_empty(), "a file still arriving is not recorded as damaged");
    }
}

#[test]
fn a_damaged_index_is_seen_once_per_run_and_forgotten_when_it_is_ok_or_gone() {
    let ks = keys();
    let k = ks.obj();
    let sink = MemSink::new();
    write_pack(&sink, &k, &pid('a'), &[object(1, 1, 10)]);
    let rti = ObjName::PackIndex(pid('a'));
    let whole = sink.get(&rti).unwrap();
    flip(&sink, &rti, whole.len() - 20);
    let view = view_of(&sink, &k, &mut ViewCache::default());
    assert_eq!(view.damaged_indexes, vec![(pid('a'), "auth")]);
    let key = index_seen_key(&pid('a'));
    let mut run = run_with_state();
    run.adopt(view.clone(), 1_000);
    assert_eq!(run.seen().sightings(&key), Some(1));
    run.adopt(view.clone(), 2_000);
    assert_eq!(run.seen().sightings(&key), Some(1), "a second view of one run is not another sighting");
    // The next run carries the map over and counts again; the first sighting time stays.
    let mut next = RunView::default();
    next.load(BadSet::default(), SeenMap::from_map(&run.seen().to_map()));
    next.adopt(view, 9_000);
    assert_eq!(next.seen().sightings(&key), Some(2));
    assert_eq!(next.seen().to_map()[&key]["firstSeen"], json!(1_000));
    sink.put_raw(rti.clone(), &whole);
    next.adopt(view_of(&sink, &k, &mut ViewCache::default()), 10_000);
    assert!(next.seen().is_empty(), "an ok file is dropped from seen");
}

#[test]
fn roots_are_ok_damaged_or_newer_and_an_ok_root_returns_its_plaintext() {
    let ks = keys();
    let k = ks.obj();
    let sink = MemSink::new();
    let (ok, flipped, renamed, cut, newer) = (id('a'), id('b'), id('c'), id('d'), id('e'));
    put_root(&sink, &k, &ok, b"{\"rts\":1}");
    put_root(&sink, &k, &flipped, b"{\"rts\":1}");
    flip(&sink, &ObjName::Root(flipped.clone()), 90);
    // Sealed for one snapId, filed under another.
    let wrong = seal_self(&k, KIND_ROOT, b"x", 64, 5, root_id32(k.id, &ok));
    sink.put_raw(ObjName::Root(renamed.clone()), &wrong);
    let whole = seal_self(&k, KIND_ROOT, b"{\"rts\":1}", 64, 5, root_id32(k.id, &cut));
    sink.put_raw(ObjName::Root(cut.clone()), &whole[..whole.len() - 3]);
    let mut future = seal_self(&k, KIND_ROOT, b"{\"rts\":9}", 64, 5, root_id32(k.id, &newer));
    future[4] = 2;
    sink.put_raw(ObjName::Root(newer.clone()), &future);
    let view = view_of(&sink, &k, &mut ViewCache::default());
    let state = |snap: &Id26| view.roots.iter().find(|r| r.snap == *snap).map(|r| r.state.clone()).expect("listed");
    assert_eq!(state(&ok), RootState::Ok(b"{\"rts\":1}".to_vec()));
    assert_eq!(state(&flipped), RootState::Damaged("auth"));
    assert_eq!(state(&renamed), RootState::Damaged("id"));
    assert_eq!(state(&cut), RootState::Damaged("length"));
    assert_eq!(state(&newer), RootState::Newer("version"));
    assert!(view.newer());
    let mut run = run_with_state();
    run.adopt(view, 5);
    for snap in [&flipped, &renamed, &cut] {
        assert_eq!(run.seen().sightings(&root_seen_key(snap)), Some(1));
    }
    assert_eq!(run.seen().sightings(&root_seen_key(&ok)), None);
    assert_eq!(run.seen().sightings(&root_seen_key(&newer)), None, "a newer root is not damaged");
}

#[test]
fn a_newer_index_is_reported_and_a_view_without_one_is_not_newer() {
    let ks = keys();
    let k = ks.obj();
    let sink = MemSink::new();
    write_pack(&sink, &k, &pid('a'), &[object(1, 1, 10)]);
    assert!(!view_of(&sink, &k, &mut ViewCache::default()).newer());
    let rti = ObjName::PackIndex(pid('a'));
    let mut bytes = sink.get(&rti).unwrap();
    bytes[4] = 2;
    sink.put_raw(rti, &bytes);
    let view = view_of(&sink, &k, &mut ViewCache::default());
    assert_eq!(view.newer_indexes, vec![(pid('a'), "version")]);
    assert!(view.newer());
}

#[test]
fn a_revoked_session_stops_the_view_at_the_next_boundary() {
    let ks = keys();
    let k = ks.obj();
    let sink = MemSink::new();
    write_pack(&sink, &k, &pid('a'), &[object(1, 1, 10)]);
    assert_eq!(build_view(&sink, &k, &mut ViewCache::default(), &folder_id(), &|| true).err(), Some(SessionCode::SessionGone));
}

// ---------------------------------------------------------------- need

#[test]
fn s3_dedupe_r_present_only_in_r_or_in_own_pending_packs_at_a_location_not_in_bad() {
    let ks = keys();
    let k = ks.obj();
    let sink = MemSink::new();
    let shared = object(1, 7, 90);
    let (_, oids) = write_pack(&sink, &k, &pid('a'), &[shared.clone()]);
    let (_, _) = write_pack(&sink, &k, &pid('b'), &[shared]);
    let oid = oids[0];
    let view = view_of(&sink, &k, &mut ViewCache::default());
    let none = BTreeSet::new();
    let pending_a: BTreeSet<Id26> = [pid('a')].into();
    let mut bad = BadSet::default();

    assert_eq!(need(&view, &bad, &none, &[item(oid, false)]), vec![true], "outside R and not pending: upload");
    assert_eq!(need(&view, &bad, &none, &[item(oid, true)]), vec![false], "in R: present");
    assert_eq!(need(&view, &bad, &pending_a, &[item(oid, false)]), vec![false], "in an own pending pack: present");
    let unknown = Id32([9; 32]);
    assert_eq!(need(&view, &bad, &pending_a, &[item(unknown, true)]), vec![true], "no location at all: upload");

    // A location in `bad` does not count; another good location still does.
    bad.add(&pid('a'), oid);
    assert_eq!(need(&view, &bad, &none, &[item(oid, true)]), vec![false], "the second location is good");
    assert_eq!(need(&view, &bad, &pending_a, &[item(oid, false)]), vec![true], "a pending pack at a bad location");
    bad.add(&pid('b'), oid);
    assert_eq!(need(&view, &bad, &none, &[item(oid, true)]), vec![true], "only bad locations: upload");

    // The listed size must equal the indexed one.
    let mut resized = view.clone();
    for loc in resized.locations.get_mut(&oid).unwrap() {
        loc.rtp_size += 1;
    }
    assert_eq!(need(&resized, &BadSet::default(), &none, &[item(oid, true)]), vec![true]);
}

// ---------------------------------------------------------------- read_objects

fn pack_file_name(c: char) -> ObjName {
    ObjName::Pack(pid(c))
}

#[test]
fn a_damaged_location_is_recorded_in_bad_and_the_next_read_tries_it_last() {
    let ks = keys();
    let k = ks.obj();
    let sink = MemSink::new();
    let shared = object(1, 7, 90);
    let (_, oids) = write_pack(&sink, &k, &pid('a'), &[shared.clone()]);
    write_pack(&sink, &k, &pid('b'), &[shared.clone()]);
    flip(&sink, &pack_file_name('a'), 30);
    let view = view_of(&sink, &k, &mut ViewCache::default());
    let mut bad = BadSet::default();
    let reads = read_objects(&sink, &k, &view, &mut bad, &[oids[0]], &|| false).unwrap();
    assert_eq!(reads, vec![ObjRead::Ok { oid: oids[0], kind: 1, plain: shared.1.clone() }]);
    assert!(bad.contains(&pid('a'), &oids[0]) && !bad.contains(&pid('b'), &oids[0]));
    let reads_of_a = sink.read_lens(&pack_file_name('a')).len();
    read_objects(&sink, &k, &view, &mut bad, &[oids[0]], &|| false).unwrap();
    assert_eq!(sink.read_lens(&pack_file_name('a')).len(), reads_of_a, "the bad location is not reached once a good one answers");
}

#[test]
fn an_oid_is_damaged_only_when_every_location_fails_and_missing_without_one() {
    let ks = keys();
    let k = ks.obj();
    let sink = MemSink::new();
    let shared = object(1, 7, 90);
    let (_, oids) = write_pack(&sink, &k, &pid('a'), &[shared.clone()]);
    write_pack(&sink, &k, &pid('b'), &[shared]);
    flip(&sink, &pack_file_name('a'), 30);
    flip(&sink, &pack_file_name('b'), 30);
    let view = view_of(&sink, &k, &mut ViewCache::default());
    let mut bad = BadSet::default();
    let unknown = Id32([3; 32]);
    let reads = read_objects(&sink, &k, &view, &mut bad, &[oids[0], unknown], &|| false).unwrap();
    assert_eq!(reads, vec![ObjRead::Damaged(oids[0]), ObjRead::Missing(unknown)]);
    assert!(bad.contains(&pid('a'), &oids[0]) && bad.contains(&pid('b'), &oids[0]));
}

#[test]
fn a_pack_that_vanished_is_missing_not_bad_and_a_shortened_one_is_damaged() {
    let ks = keys();
    let k = ks.obj();
    let sink = MemSink::new();
    let (_, oids) = write_pack(&sink, &k, &pid('a'), &[object(1, 1, 90)]);
    let view = view_of(&sink, &k, &mut ViewCache::default());
    let whole = sink.get(&pack_file_name('a')).unwrap();
    let mut bad = BadSet::default();
    sink.put_raw(pack_file_name('a'), &whole[..10]);
    assert_eq!(read_objects(&sink, &k, &view, &mut bad, &oids, &|| false).unwrap(), vec![ObjRead::Damaged(oids[0])]);
    assert!(bad.contains(&pid('a'), &oids[0]));
    let mut bad = BadSet::default();
    sink.delete_if_size(&pack_file_name('a'), 10).unwrap();
    assert_eq!(read_objects(&sink, &k, &view, &mut bad, &oids, &|| false).unwrap(), vec![ObjRead::Missing(oids[0])]);
    assert!(bad.is_empty());
}

#[test]
fn read_objects_stops_at_the_boundary_after_a_revoke() {
    let ks = keys();
    let k = ks.obj();
    let sink = MemSink::new();
    let (_, oids) = write_pack(&sink, &k, &pid('a'), &[object(1, 1, 20), object(1, 2, 20), object(1, 3, 20)]);
    let view = view_of(&sink, &k, &mut ViewCache::default());
    let polls = Cell::new(0);
    let revoked = || {
        polls.set(polls.get() + 1);
        polls.get() > 3
    };
    let result = read_objects(&sink, &k, &view, &mut BadSet::default(), &oids, &revoked);
    assert_eq!(result.err(), Some(SessionCode::SessionGone));
}

#[test]
fn a_full_reply_defers_the_rest_and_an_over_cap_object_is_not_read() {
    let ks = keys();
    let k = ks.obj();
    let sink = MemSink::new();
    let (_, oids) = write_pack(&sink, &k, &pid('a'), &[object(1, 1, 60), object(1, 2, 60)]);
    let view = view_of(&sink, &k, &mut ViewCache::default());
    let reads = super::view::read_objects_within(&sink, &k, &view, &mut BadSet::default(), &oids, 100, &|| false).unwrap();
    assert!(matches!(reads[0], ObjRead::Ok { .. }));
    assert_eq!(reads[1], ObjRead::Deferred(oids[1]));
    let mut huge = view.clone();
    huge.locations.get_mut(&oids[0]).unwrap()[0].entry.plain_len = READ_OBJECT_CAP + 1;
    let reads = read_objects(&sink, &k, &huge, &mut BadSet::default(), &oids[..1], &|| false).unwrap();
    assert_eq!(reads, vec![ObjRead::TooLarge(oids[0])]);
}

#[test]
fn the_reply_frames_carry_status_oid_kind_length_and_plaintext() {
    let (a, b, c) = (Id32([1; 32]), Id32([2; 32]), Id32([3; 32]));
    let frames = encode_reads(&[
        ObjRead::Ok { oid: a, kind: 6, plain: vec![9, 8, 7] },
        ObjRead::Missing(b),
        ObjRead::Damaged(c),
        ObjRead::Deferred(c),
        ObjRead::TooLarge(c),
    ]);
    let head = 1 + 32 + 1 + 8;
    assert_eq!(frames.len(), 5 * head + 3);
    assert_eq!(&frames[..head], &[&[STATUS_OK][..], &[1; 32], &[6], &3u64.to_le_bytes()].concat()[..]);
    assert_eq!(&frames[head..head + 3], &[9, 8, 7]);
    let statuses: Vec<u8> = [0, head + 3, 2 * head + 3, 3 * head + 3, 4 * head + 3].iter().map(|at| frames[*at]).collect();
    assert_eq!(statuses, vec![STATUS_OK, STATUS_MISSING, STATUS_DAMAGED, STATUS_DEFERRED, STATUS_TOO_LARGE]);
}

#[test]
fn bad_and_seen_round_trip_through_the_record_shape() {
    let mut bad = BadSet::default();
    bad.add(&pid('a'), Id32([4; 32]));
    bad.add(&pid('a'), Id32([5; 32]));
    bad.add(&pid('b'), Id32([4; 32]));
    assert_eq!(BadSet::from_map(&bad.to_map()), bad);
    bad.prune(|pack| *pack == pid('b'));
    assert!(!bad.contains(&pid('a'), &Id32([4; 32])) && bad.contains(&pid('b'), &Id32([4; 32])));
    let mut run = RunView::default();
    run.load(BadSet::default(), SeenMap::default());
    let keys_damaged = ViewData { damaged_indexes: vec![(pid('a'), "auth")], ..ViewData::default() };
    run.adopt(keys_damaged, 77);
    let seen = run.seen().clone();
    assert_eq!(SeenMap::from_map(&seen.to_map()), seen);
    assert_eq!(seen.to_map()[&index_seen_key(&pid('a'))], json!({ "firstSeen": 77, "sightings": 1 }));
}

// ---------------------------------------------------------------- the calls on a session

fn plant_pack(rig: &Rig, pack: &Id26, objects: &[(u8, Vec<u8>)]) -> Vec<Id32> {
    let raw = raw_keys();
    let (id_key, enc_key): ([u8; 32], [u8; 32]) = (raw[..32].try_into().unwrap(), raw[32..].try_into().unwrap());
    let k = ObjKeys { id: &id_key, enc: &enc_key };
    let sink = DesktopSink::open(&rig.folder_dir, Tag8::parse("0123abcd").unwrap()).unwrap();
    let mut writer = PackWriter::new(&sink).unwrap();
    let mut oids = Vec::new();
    for (kind, plain) in objects {
        let oid = oid_of(k.id, *kind, plain);
        writer.add_object(&k, *kind, oid, plain, 64).unwrap();
        oids.push(oid);
    }
    writer.finish(&k, pack).unwrap();
    oids
}

fn plant_root(rig: &Rig, snap: &Id26, plain: &[u8], newer: bool) {
    let raw = raw_keys();
    let (id_key, enc_key): ([u8; 32], [u8; 32]) = (raw[..32].try_into().unwrap(), raw[32..].try_into().unwrap());
    let k = ObjKeys { id: &id_key, enc: &enc_key };
    let mut bytes = seal_self(&k, KIND_ROOT, plain, 64, 5, root_id32(k.id, snap));
    if newer {
        bytes[4] = 2;
    }
    let sink = DesktopSink::open(&rig.folder_dir, Tag8::parse("0123abcd").unwrap()).unwrap();
    sink.create_exclusive(&ObjName::Root(snap.clone()), &bytes).unwrap();
}

fn pack_path(rig: &Rig, pack: &Id26, ext: &str) -> std::path::PathBuf {
    rig.folder_dir.join("packs").join(&pack.as_str()[..2]).join(format!("{}.{ext}", pack.as_str()))
}

fn flip_file(path: &std::path::Path, at: usize) {
    let mut bytes = fs::read(path).unwrap();
    let at = at % bytes.len();
    bytes[at] ^= 1;
    fs::write(path, bytes).unwrap();
}

fn need_body(items: &[(Id32, u8)]) -> Vec<u8> {
    items.iter().flat_map(|(oid, flag)| oid.as_bytes().iter().copied().chain([*flag])).collect()
}

#[test]
fn a_session_view_offers_the_packs_and_roots_of_the_folder_and_writes_no_record() {
    let rig = Rig::new();
    let oids = plant_pack(&rig, &pid('a'), &[object(2, 1, 40)]);
    plant_root(&rig, &id('r'), b"{\"rts\":1}", false);
    let reply = rig.open().unwrap();
    {
        let mut lease = rig.sessions.lease(reply.token).unwrap();
        let view = run_view(&mut lease, &RealOps, 5).unwrap();
        assert_eq!((view.complete_packs, view.objects, view.newer), (1, 1, false));
        assert_eq!(view.roots.len(), 1);
        assert_eq!(view.roots[0].state, "ok");
        assert_eq!(STANDARD.decode(view.roots[0].plain.as_ref().unwrap()).unwrap(), b"{\"rts\":1}");
        let body = run_read_objects(&mut lease, &RealOps, oids[0].as_bytes()).unwrap();
        assert_eq!(body[0], STATUS_OK);
        assert_eq!(&body[body.len() - 40..], &plain_of(40, 1)[..]);
    }
    rig.sessions.close(&RealOps, reply.token).unwrap();
    assert!(!rig.base_path().exists(), "nothing damaged, nothing to remember");
}

#[test]
fn a_damaged_index_is_remembered_at_close_and_counted_again_by_the_next_run() {
    let rig = Rig::new();
    plant_pack(&rig, &pid('a'), &[object(2, 1, 40)]);
    flip_file(&pack_path(&rig, &pid('a'), "rti"), 100);
    for expected in [1u64, 2] {
        let reply = rig.open().unwrap();
        {
            let mut lease = rig.sessions.lease(reply.token).unwrap();
            let view = run_view(&mut lease, &RealOps, 5).unwrap();
            assert_eq!(view.damaged_indexes.len(), 1);
            assert_eq!(view.damaged_indexes[0].sightings, Some(expected));
        }
        rig.sessions.close(&RealOps, reply.token).unwrap();
    }
    match rig.base_store().read(&RealOps) {
        BaseState::Ok(file) => assert!(file.seen.contains_key(&index_seen_key(&pid('a')))),
        other => panic!("{other:?}"),
    }
}

#[test]
fn a_newer_view_leaves_the_base_record_alone() {
    let rig = Rig::new();
    plant_pack(&rig, &pid('a'), &[object(2, 1, 40)]);
    flip_file(&pack_path(&rig, &pid('a'), "rti"), 100);
    plant_root(&rig, &id('r'), b"{}", true);
    let reply = rig.open().unwrap();
    {
        let mut lease = rig.sessions.lease(reply.token).unwrap();
        let view = run_view(&mut lease, &RealOps, 5).unwrap();
        assert!(view.newer);
        assert_eq!(view.roots[0].state, "newer");
    }
    rig.sessions.close(&RealOps, reply.token).unwrap();
    assert!(!rig.base_path().exists());
}

#[test]
fn read_objects_remembers_a_failing_location_in_the_base_record() {
    let rig = Rig::new();
    let oids = plant_pack(&rig, &pid('a'), &[object(2, 1, 40)]);
    flip_file(&pack_path(&rig, &pid('a'), "rtp"), 30);
    let reply = rig.open().unwrap();
    {
        let mut lease = rig.sessions.lease(reply.token).unwrap();
        run_view(&mut lease, &RealOps, 5).unwrap();
        let body = run_read_objects(&mut lease, &RealOps, oids[0].as_bytes()).unwrap();
        assert_eq!(body[0], STATUS_DAMAGED);
    }
    rig.sessions.close(&RealOps, reply.token).unwrap();
    match rig.base_store().read(&RealOps) {
        BaseState::Ok(file) => assert_eq!(file.bad.get(pid('a').as_str()), Some(&json!([oids[0].to_text()]))),
        other => panic!("{other:?}"),
    }
}

#[test]
fn need_needs_a_view_a_well_formed_body_and_counts_the_pending_packs_of_the_record() {
    let rig = Rig::new();
    let oids = plant_pack(&rig, &pid('a'), &[object(2, 1, 40)]);
    let mut file = BaseFile::fresh(&super::tests_session::folder());
    file.begin_push(&id('p'), None, 1);
    file.add_pack(&pid('a')).unwrap();
    rig.base_store().write(&RealOps, &file).unwrap();
    let reply = rig.open().unwrap();
    let mut lease = rig.sessions.lease(reply.token).unwrap();
    let body = need_body(&[(oids[0], 0)]);
    assert_eq!(run_need(&mut lease, &RealOps, &body), Err(SessionCode::Order), "no view yet");
    run_view(&mut lease, &RealOps, 5).unwrap();
    assert_eq!(run_need(&mut lease, &RealOps, &body), Ok(vec![0]), "in the push's own pending pack");
    assert_eq!(run_need(&mut lease, &RealOps, &need_body(&[(Id32([8; 32]), 1)])), Ok(vec![1]));
    assert_eq!(run_need(&mut lease, &RealOps, &body[..10]), Err(SessionCode::BadRequest));
    assert_eq!(run_need(&mut lease, &RealOps, &need_body(&[(oids[0], 2)])), Err(SessionCode::BadRequest));
    assert_eq!(run_read_objects(&mut lease, &RealOps, &[0u8; 31]), Err(SessionCode::BadRequest));
}

#[test]
fn a_reload_before_a_view_ends_the_call_and_wipes_the_keys() {
    let rig = Rig::new();
    let reply = rig.open().unwrap();
    let mut lease = rig.sessions.lease(reply.token).unwrap();
    rig.sessions.revoke_on_reload();
    assert_eq!(run_view(&mut lease, &RealOps, 5).err(), Some(SessionCode::SessionGone));
    assert!(is_zero(&lease.session().keys().probe()));
    drop(lease);
    assert!(!rig.state.running());
}
