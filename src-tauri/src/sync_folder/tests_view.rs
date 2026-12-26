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
use super::envelope::{Entry, IdSpec, ObjKeys, SealSpec, Sealer, HEADER_LEN, KIND_ROOT, SALT_LEN};
use super::ids::{oid_of, root_id32, Id32};
use super::pack::{PackWriter, Done};
use super::session::SessionCode;
use super::sink::{Id26, ObjName, OwnDir, SyncSink, Tag8};
use super::sink_desktop::DesktopSink;
use super::test_mem_sink::MemSink;
use super::test_util::full_root_body;
use super::tests_envelope::{folder_id, keys, plain_of, seal_self};
use super::tests_session::{folder, id, is_zero, raw_keys, Rig};
use super::view::{
    build_view, encode_locates, encode_reads, index_seen_key, leaf_head, locate, need, plan_ranges, read_objects, root_seen_key,
    run_leaf_head, run_locate, run_need, run_read_objects, run_view, BadSet, Located, NeedItem, ObjRead, RangePlan, RootState, RunView,
    Location, SeenMap, Span, ViewCache, ViewData, FRAME_HEADER_BYTES, MAX_REQUEST_OIDS, RANGE_GAP, RANGE_MAX, READ_OBJECT_CAP, STATUS_DAMAGED,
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

/// A root body of `snap` in `folder` that the page reads as ok.
fn ok_body(snap: &Id26, folder: &Id26) -> Vec<u8> {
    serde_json::to_vec(&full_root_body(snap.as_str(), folder.as_str(), None, &[], &[], &"0".repeat(52))).unwrap()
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
    let good = ok_body(&ok, &folder_id());
    put_root(&sink, &k, &ok, &good);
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
    assert_eq!(state(&ok), RootState::Ok(good));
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
    let body = ok_body(&id('r'), &folder());
    plant_root(&rig, &id('r'), &body, false);
    let reply = rig.open().unwrap();
    {
        let mut lease = rig.sessions.lease(reply.token).unwrap();
        let view = run_view(&mut lease, &RealOps, 5).unwrap();
        assert_eq!((view.complete_packs, view.objects, view.newer), (1, 1, false));
        assert_eq!(view.roots.len(), 1);
        assert_eq!(view.roots[0].state, "ok");
        assert_eq!(STANDARD.decode(view.roots[0].plain.as_ref().unwrap()).unwrap(), ok_body(&id('r'), &folder()));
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

// ---------------------------------------------------------------- S4-RANGE, S4-LOCATIONS

fn span_of(view: &ViewData, oid: &Id32) -> (u64, u64) {
    let entry = &view.locations[oid][0].entry;
    (entry.offset, entry.len)
}

fn ok_plain(read: &ObjRead) -> &[u8] {
    match read {
        ObjRead::Ok { plain, .. } => plain,
        other => panic!("{other:?}"),
    }
}

#[test]
fn s4_range_adjacent_objects_of_one_pack_are_read_in_one_range() {
    let ks = keys();
    let k = ks.obj();
    let sink = MemSink::new();
    let objects: Vec<(u8, Vec<u8>)> = (0..5).map(|i| object(1, 10 + i, 60)).collect();
    let (_, oids) = write_pack(&sink, &k, &pid('a'), &objects);
    let view = view_of(&sink, &k, &mut ViewCache::default());
    let before = sink.read_ranges(&pack_file_name('a')).len();
    let reads = read_objects(&sink, &k, &view, &mut BadSet::default(), &oids, &|| false).unwrap();
    assert_eq!(reads.len(), 5);
    for (read, (_, plain)) in reads.iter().zip(&objects) {
        assert_eq!(ok_plain(read), plain.as_slice());
    }
    let ranges = sink.read_ranges(&pack_file_name('a'));
    let (first, last) = (span_of(&view, &oids[0]), span_of(&view, &oids[4]));
    assert_eq!(&ranges[before..], &[(first.0, last.0 + last.1 - first.0)], "one range from the first object to the last");
}

#[test]
fn s4_range_a_gap_of_at_most_one_mib_merges_and_a_larger_one_does_not() {
    for (middle, merged) in [(900 * 1024usize, true), (1100 * 1024usize, false)] {
        let ks = keys();
        let k = ks.obj();
        let sink = MemSink::new();
        let mut writer = PackWriter::new(&sink).unwrap();
        let mut oids = Vec::new();
        for (kind, plain) in [object(1, 1, 50), object(1, 2, middle), object(1, 3, 50)] {
            let oid = oid_of(k.id, kind, &plain);
            writer.add_object(&k, kind, oid, &plain, 1 << 16).unwrap();
            oids.push(oid);
        }
        writer.finish(&k, &pid('a')).unwrap();
        let view = view_of(&sink, &k, &mut ViewCache::default());
        let before = sink.read_ranges(&pack_file_name('a')).len();
        let wanted = [oids[0], oids[2]];
        let reads = read_objects(&sink, &k, &view, &mut BadSet::default(), &wanted, &|| false).unwrap();
        assert!(reads.iter().all(|r| matches!(r, ObjRead::Ok { .. })));
        let ranges = sink.read_ranges(&pack_file_name('a'));
        let (first, last) = (span_of(&view, &oids[0]), span_of(&view, &oids[2]));
        if merged {
            assert_eq!(&ranges[before..], &[(first.0, last.0 + last.1 - first.0)], "the gap is read through");
        } else {
            assert_eq!(&ranges[before..], &[first, last], "a gap over one MiB splits the range");
        }
    }
}

#[test]
fn s4_range_packs_the_request_does_not_need_are_not_read() {
    let ks = keys();
    let k = ks.obj();
    let sink = MemSink::new();
    let (_, a) = write_pack(&sink, &k, &pid('a'), &[object(1, 1, 60)]);
    write_pack(&sink, &k, &pid('b'), &[object(1, 2, 60)]);
    let view = view_of(&sink, &k, &mut ViewCache::default());
    let before = sink.read_ranges(&pack_file_name('b')).len();
    read_objects(&sink, &k, &view, &mut BadSet::default(), &a, &|| false).unwrap();
    assert_eq!(sink.read_ranges(&pack_file_name('b')).len(), before);
}

#[test]
fn s4_range_the_deferred_set_is_the_request_order_set_and_a_later_object_still_fits() {
    let ks = keys();
    let k = ks.obj();
    let sink = MemSink::new();
    let (_, oids) = write_pack(&sink, &k, &pid('a'), &[object(1, 1, 60), object(1, 2, 60), object(1, 3, 10), object(1, 4, 60)]);
    let view = view_of(&sink, &k, &mut ViewCache::default());
    let reads = super::view::read_objects_within(&sink, &k, &view, &mut BadSet::default(), &oids, 100, &|| false).unwrap();
    let shape: Vec<&str> = reads
        .iter()
        .map(|r| match r {
            ObjRead::Ok { .. } => "ok",
            ObjRead::Deferred(_) => "deferred",
            other => panic!("{other:?}"),
        })
        .collect();
    assert_eq!(shape, ["ok", "deferred", "ok", "deferred"], "S3's rule: an object that does not fit is deferred, a later one that fits is read");
    // An object that brings the reply exactly to the cap still fits.
    let (_, exact) = write_pack(&sink, &k, &pid('b'), &[object(1, 5, 60), object(1, 6, 40)]);
    let reads = super::view::read_objects_within(&sink, &k, &view_of(&sink, &k, &mut ViewCache::default()), &mut BadSet::default(), &exact, 100, &|| false).unwrap();
    assert!(reads.iter().all(|r| matches!(r, ObjRead::Ok { .. })), "{reads:?}");
}

#[test]
fn s4_range_a_range_that_fails_falls_back_per_oid_and_marks_only_the_failing_object() {
    let ks = keys();
    let k = ks.obj();
    let sink = MemSink::new();
    let objects: Vec<(u8, Vec<u8>)> = (0..3).map(|i| object(1, 20 + i, 60)).collect();
    let (_, oids) = write_pack(&sink, &k, &pid('a'), &objects);
    let view = view_of(&sink, &k, &mut ViewCache::default());
    let whole = sink.get(&pack_file_name('a')).unwrap();
    // The pack ends inside the last object: the range read past the end fails as a whole.
    let last = span_of(&view, &oids[2]);
    sink.put_raw(pack_file_name('a'), &whole[..(last.0 + last.1 / 2) as usize]);
    let mut bad = BadSet::default();
    let reads = read_objects(&sink, &k, &view, &mut bad, &oids, &|| false).unwrap();
    assert_eq!(ok_plain(&reads[0]), objects[0].1.as_slice());
    assert_eq!(ok_plain(&reads[1]), objects[1].1.as_slice());
    assert_eq!(reads[2], ObjRead::Damaged(oids[2]));
    assert!(bad.contains(&pid('a'), &oids[2]) && !bad.contains(&pid('a'), &oids[0]) && !bad.contains(&pid('a'), &oids[1]));
}

#[test]
fn s4_locations_a_flipped_first_location_succeeds_from_the_second_alone_and_inside_a_range() {
    let ks = keys();
    let k = ks.obj();
    let sink = MemSink::new();
    let objects: Vec<(u8, Vec<u8>)> = (0..3).map(|i| object(1, 30 + i, 60)).collect();
    let (_, oids) = write_pack(&sink, &k, &pid('a'), &objects);
    write_pack(&sink, &k, &pid('b'), &objects);
    let view = view_of(&sink, &k, &mut ViewCache::default());
    assert_eq!(view.locations[&oids[1]].len(), 2);
    // Alone: the first location's bytes are flipped, the second answers.
    let middle = span_of(&view, &oids[1]);
    flip(&sink, &pack_file_name('a'), (middle.0 + 20) as usize);
    let mut bad = BadSet::default();
    let reads = read_objects(&sink, &k, &view, &mut bad, &oids[1..2], &|| false).unwrap();
    assert_eq!(ok_plain(&reads[0]), objects[1].1.as_slice());
    assert!(bad.contains(&pid('a'), &oids[1]));
    // Inside a range: the neighbours of the flipped object are read from the same range.
    let mut bad = BadSet::default();
    let before_a = sink.read_ranges(&pack_file_name('a')).len();
    let reads = read_objects(&sink, &k, &view, &mut bad, &oids, &|| false).unwrap();
    for (read, (_, plain)) in reads.iter().zip(&objects) {
        assert_eq!(ok_plain(read), plain.as_slice());
    }
    assert!(bad.contains(&pid('a'), &oids[1]) && !bad.contains(&pid('a'), &oids[0]) && !bad.contains(&pid('a'), &oids[2]));
    assert_eq!(sink.read_ranges(&pack_file_name('a')).len() - before_a, 1 + 1, "one range, then the flipped object alone");
    // First location in `bad`: the range is read from the other pack and the bad one is not touched.
    let before_a = sink.read_ranges(&pack_file_name('a')).len();
    let mut bad = BadSet::default();
    bad.add(&pid('a'), oids[0]);
    bad.add(&pid('a'), oids[1]);
    bad.add(&pid('a'), oids[2]);
    let reads = read_objects(&sink, &k, &view, &mut bad, &oids, &|| false).unwrap();
    assert!(reads.iter().all(|r| matches!(r, ObjRead::Ok { .. })));
    assert_eq!(sink.read_ranges(&pack_file_name('a')).len(), before_a, "a location in bad is not read while another answers");
}

fn span(pack: char, offset: u64, len: u64) -> Span {
    Span { pack: pid(pack), offset, len }
}

#[test]
fn s4_range_the_planner_merges_by_pack_and_offset_within_the_gap_and_the_cap() {
    // Unsorted input; one pack; a gap of exactly RANGE_GAP merges, one byte more does not.
    let spans = [span('a', 200, 100), span('a', 0, 100), span('a', 300 + RANGE_GAP, 50), span('a', 350 + 2 * RANGE_GAP + 1, 10)];
    let plan = plan_ranges(&spans);
    assert_eq!(
        plan,
        vec![
            RangePlan { pack: pid('a'), start: 0, end: 350 + RANGE_GAP, members: vec![1, 0, 2] },
            RangePlan { pack: pid('a'), start: 350 + 2 * RANGE_GAP + 1, end: 360 + 2 * RANGE_GAP + 1, members: vec![3] },
        ]
    );
    // Two packs never share a range.
    let plan = plan_ranges(&[span('b', 0, 10), span('a', 0, 10), span('b', 10, 10)]);
    assert_eq!(plan.iter().map(|r| (r.pack.clone(), r.members.clone())).collect::<Vec<_>>(), vec![(pid('a'), vec![1]), (pid('b'), vec![0, 2])]);
    // A range stops growing at RANGE_MAX; an object above it is read alone, whatever its neighbours.
    let half = RANGE_MAX / 2;
    let plan = plan_ranges(&[span('a', 0, half), span('a', half, half), span('a', RANGE_MAX, 1)]);
    assert_eq!(plan.iter().map(|r| (r.start, r.end)).collect::<Vec<_>>(), vec![(0, RANGE_MAX), (RANGE_MAX, RANGE_MAX + 1)]);
    let plan = plan_ranges(&[span('a', 0, 10), span('a', 10, RANGE_MAX + 1), span('a', 10 + RANGE_MAX + 1, 10)]);
    assert_eq!(plan.iter().map(|r| r.members.clone()).collect::<Vec<_>>(), vec![vec![0], vec![1], vec![2]]);
    // The same span twice (one oid asked for twice) shares its range.
    let plan = plan_ranges(&[span('a', 5, 10), span('a', 5, 10)]);
    assert_eq!(plan.len(), 1);
    assert!(plan_ranges(&[]).is_empty());
}

// ---------------------------------------------------------------- S4a-LOCATE

#[test]
fn s4a_locate_answers_kind_and_lengths_from_the_index_and_opens_nothing() {
    let ks = keys();
    let k = ks.obj();
    let sink = MemSink::new();
    let (_, oids) = write_pack(&sink, &k, &pid('a'), &[object(3, 1, 150), object(6, 2, 10)]);
    let view = view_of(&sink, &k, &mut ViewCache::default());
    let before = sink.read_ranges(&pack_file_name('a')).len();
    let unknown = Id32([9; 32]);
    let answers = locate(&view, &BadSet::default(), &[oids[1], unknown, oids[0]]);
    let entry = |oid: &Id32| view.locations[oid][0].entry;
    assert_eq!(
        answers,
        vec![
            Located::Good { oid: oids[1], kind: 6, plain_len: 10, len: entry(&oids[1]).len },
            Located::Missing(unknown),
            Located::Good { oid: oids[0], kind: 3, plain_len: 150, len: entry(&oids[0]).len },
        ]
    );
    assert_eq!(sink.read_ranges(&pack_file_name('a')).len(), before, "locate reads no pack bytes");
    let frames = encode_locates(&answers);
    assert_eq!(frames.len(), 3 * (1 + 32 + 1 + 8 + 8));
    assert_eq!(frames[0], STATUS_OK);
    assert_eq!(&frames[1..33], oids[1].as_bytes());
    assert_eq!(frames[33], 6);
    assert_eq!(u64::from_le_bytes(frames[34..42].try_into().unwrap()), 10);
    assert_eq!(u64::from_le_bytes(frames[42..50].try_into().unwrap()), entry(&oids[1]).len);
    assert_eq!(frames[50], STATUS_MISSING);
    assert!(frames[51..83].iter().all(|b| *b == 9) && frames[83..100].iter().all(|b| *b == 0));
}

#[test]
fn s4a_locate_a_bad_only_oid_is_answered_bad_only_although_its_bytes_would_authenticate() {
    let ks = keys();
    let k = ks.obj();
    let sink = MemSink::new();
    let shared = object(1, 7, 90);
    let (_, oids) = write_pack(&sink, &k, &pid('a'), &[shared.clone(), object(1, 8, 20)]);
    write_pack(&sink, &k, &pid('b'), &[shared]);
    let view = view_of(&sink, &k, &mut ViewCache::default());
    let mut bad = BadSet::default();
    bad.add(&pid('a'), oids[1]);
    bad.add(&pid('a'), oids[0]);
    let answers = locate(&view, &bad, &oids);
    assert!(matches!(answers[0], Located::Good { .. }), "one location outside bad is enough");
    assert_eq!(answers[1], Located::BadOnly(oids[1]));
    let frames = encode_locates(&answers[1..]);
    assert_eq!(frames[0], STATUS_DAMAGED);
    assert_eq!(&frames[1..33], oids[1].as_bytes());
    // A read of the bad-only oid still opens (its bytes are intact): locate must not have asked it.
    let reads = read_objects(&sink, &k, &view, &mut BadSet::default(), &oids[1..], &|| false).unwrap();
    assert!(matches!(reads[0], ObjRead::Ok { .. }));
}

#[test]
fn s4a_locate_a_request_over_the_oid_cap_is_bad_request_and_needs_a_view() {
    let rig = Rig::new();
    let oids = plant_pack(&rig, &pid('a'), &[object(2, 1, 40)]);
    let reply = rig.open().unwrap();
    let mut lease = rig.sessions.lease(reply.token).unwrap();
    assert_eq!(run_locate(&mut lease, oids[0].as_bytes()), Err(SessionCode::Order), "no view yet");
    run_view(&mut lease, &RealOps, 5).unwrap();
    let ok = run_locate(&mut lease, oids[0].as_bytes()).unwrap();
    assert_eq!(ok[0], STATUS_OK);
    let at_cap = vec![7u8; MAX_REQUEST_OIDS * 32];
    assert_eq!(run_locate(&mut lease, &at_cap).unwrap().len(), MAX_REQUEST_OIDS * 50);
    let over = vec![7u8; (MAX_REQUEST_OIDS + 1) * 32];
    assert_eq!(run_locate(&mut lease, &over), Err(SessionCode::BadRequest));
    assert_eq!(run_locate(&mut lease, &[0u8; 31]), Err(SessionCode::BadRequest));
}

// ---------------------------------------------------------------- S4a-HEAD

fn heads(sink: &MemSink, k: &ObjKeys, view: &ViewData, bad: &mut BadSet, oids: &[Id32]) -> Vec<ObjRead> {
    leaf_head(sink, k, view, bad, oids, &|| false).unwrap()
}

#[test]
fn s4a_head_answers_the_first_sixteen_bytes_only_after_the_whole_oid_matched() {
    let ks = keys();
    let k = ks.obj();
    let sink = MemSink::new();
    let big = object(2, 5, 400);
    let (_, oids) = write_pack(&sink, &k, &pid('a'), &[big.clone(), object(2, 6, 9)]);
    let view = view_of(&sink, &k, &mut ViewCache::default());
    let mut bad = BadSet::default();
    let reads = heads(&sink, &k, &view, &mut bad, &oids);
    assert_eq!(reads[0], ObjRead::Ok { oid: oids[0], kind: 2, plain: big.1[..FRAME_HEADER_BYTES].to_vec() });
    assert_eq!(ok_plain(&reads[1]).len(), 9, "an object shorter than the head is answered whole");
    assert!(bad.is_empty());
    // A flipped byte in the last chunk: the head would still decode, the oid did not match.
    let span = span_of(&view, &oids[0]);
    flip(&sink, &pack_file_name('a'), (span.0 + span.1 - 5) as usize);
    let reads = heads(&sink, &k, &view, &mut bad, &oids[..1]);
    assert_eq!(reads, vec![ObjRead::Damaged(oids[0])]);
    assert!(bad.contains(&pid('a'), &oids[0]));
}

#[test]
fn s4a_head_an_oid_mismatch_tries_the_next_location_and_adds_the_failing_one_to_bad() {
    let ks = keys();
    let k = ks.obj();
    let sink = MemSink::new();
    let big = object(2, 5, 400);
    let (_, oids) = write_pack(&sink, &k, &pid('a'), &[big.clone()]);
    write_pack(&sink, &k, &pid('b'), &[big.clone()]);
    let view = view_of(&sink, &k, &mut ViewCache::default());
    let span = span_of(&view, &oids[0]);
    flip(&sink, &pack_file_name('a'), (span.0 + span.1 - 5) as usize);
    let mut bad = BadSet::default();
    let reads = heads(&sink, &k, &view, &mut bad, &oids);
    assert_eq!(ok_plain(&reads[0]), &big.1[..FRAME_HEADER_BYTES]);
    assert!(bad.contains(&pid('a'), &oids[0]) && !bad.contains(&pid('b'), &oids[0]));
    // The location in `bad` is tried last on the next request.
    let before = sink.read_ranges(&pack_file_name('a')).len();
    heads(&sink, &k, &view, &mut bad, &oids);
    assert_eq!(sink.read_ranges(&pack_file_name('a')).len(), before);
}

#[test]
fn s4a_head_a_removed_pack_is_missing_and_marks_nothing_and_every_failing_location_is_damaged() {
    let ks = keys();
    let k = ks.obj();
    let sink = MemSink::new();
    let (_, oids) = write_pack(&sink, &k, &pid('a'), &[object(2, 1, 300)]);
    let view = view_of(&sink, &k, &mut ViewCache::default());
    let whole = sink.get(&pack_file_name('a')).unwrap();
    let unknown = Id32([4; 32]);
    sink.delete_if_size(&pack_file_name('a'), whole.len() as u64).unwrap();
    let mut bad = BadSet::default();
    assert_eq!(heads(&sink, &k, &view, &mut bad, &[oids[0], unknown]), vec![ObjRead::Missing(oids[0]), ObjRead::Missing(unknown)]);
    assert!(bad.is_empty());
    sink.put_raw(pack_file_name('a'), &whole[..whole.len() / 2]);
    assert_eq!(heads(&sink, &k, &view, &mut bad, &oids), vec![ObjRead::Damaged(oids[0])]);
    assert!(bad.contains(&pid('a'), &oids[0]));
}

#[test]
fn s4a_head_reads_one_chunk_at_a_time_and_stops_at_the_boundary_after_a_revoke() {
    let ks = keys();
    let k = ks.obj();
    let sink = MemSink::new();
    let (_, oids) = write_pack(&sink, &k, &pid('a'), &[object(2, 1, 640)]);
    let view = view_of(&sink, &k, &mut ViewCache::default());
    let before = sink.read_ranges(&pack_file_name('a')).len();
    heads(&sink, &k, &view, &mut BadSet::default(), &oids);
    let reads: Vec<(u64, u64)> = sink.read_ranges(&pack_file_name('a'))[before..].to_vec();
    assert_eq!(reads.len(), 1 + 10, "the salt, then one read per 64-byte chunk");
    assert!(reads[1..].iter().all(|(_, len)| *len == 64 + 16));
    let polls = Cell::new(0);
    let revoked = || {
        polls.set(polls.get() + 1);
        polls.get() > 3
    };
    assert_eq!(leaf_head(&sink, &k, &view, &mut BadSet::default(), &oids, &revoked).err(), Some(SessionCode::SessionGone));
}

#[test]
fn s4a_head_a_session_call_keeps_the_failing_location_in_the_record_and_refuses_over_the_cap() {
    let rig = Rig::new();
    let oids = plant_pack(&rig, &pid('a'), &[object(2, 1, 300)]);
    flip_file(&pack_path(&rig, &pid('a'), "rtp"), 200);
    let reply = rig.open().unwrap();
    {
        let mut lease = rig.sessions.lease(reply.token).unwrap();
        assert_eq!(run_leaf_head(&mut lease, &RealOps, oids[0].as_bytes()), Err(SessionCode::Order), "no view yet");
        run_view(&mut lease, &RealOps, 5).unwrap();
        let frames = run_leaf_head(&mut lease, &RealOps, oids[0].as_bytes()).unwrap();
        assert_eq!(frames[0], STATUS_DAMAGED);
        let over = vec![7u8; (MAX_REQUEST_OIDS + 1) * 32];
        assert_eq!(run_leaf_head(&mut lease, &RealOps, &over), Err(SessionCode::BadRequest));
    }
    rig.sessions.close(&RealOps, reply.token).unwrap();
    match rig.base_store().read(&RealOps) {
        BaseState::Ok(file) => assert!(file.bad.contains_key(pid('a').as_str()), "{:?}", file.bad),
        other => panic!("{other:?}"),
    }
}

#[test]
fn s4a_head_checks_the_oid_after_every_chunk_authenticated() {
    // Every chunk opens under the entry's header, but the plaintext does not hash to the oid
    // the entry names: the envelope was sealed under a foreign oid.
    let ks = keys();
    let k = ks.obj();
    let sink = MemSink::new();
    let plain = plain_of(300, 5);
    let foreign = oid_of(k.id, 2, b"another object");
    let spec = SealSpec { kind: 2, plain_len: 300, chunk_size: 64, id: IdSpec::Oid(foreign) };
    let mut sealer = Sealer::with_salt(&k, &spec, [9; SALT_LEN]).unwrap();
    sealer.skip_oid_check();
    let mut out = Vec::new();
    sealer.write(&plain, &mut out).unwrap();
    sealer.finish(&mut out).unwrap();
    sink.put_raw(pack_file_name('a'), &out);
    let entry = Entry { oid: foreign, offset: 0, len: out.len() as u64, plain_len: 300, chunk_size: 64, kind: 2 };
    let mut view = ViewData::default();
    view.locations.insert(foreign, vec![Location { pack: pid('a'), entry, rtp_size: out.len() as u64, pack_len: out.len() as u64 }]);
    let mut bad = BadSet::default();
    assert_eq!(heads(&sink, &k, &view, &mut bad, &[foreign]), vec![ObjRead::Damaged(foreign)]);
    assert!(bad.contains(&pid('a'), &foreign));
}

#[test]
fn s5n_view_answers_when_a_damaged_root_or_index_was_first_seen_and_counts_stray_marker_copies() {
    let rig = Rig::new();
    plant_pack(&rig, &pid('a'), &[object(2, 1, 40)]);
    flip_file(&pack_path(&rig, &pid('a'), "rti"), 100);
    plant_root(&rig, &id('r'), &ok_body(&id('r'), &folder()), false);
    plant_root(&rig, &id('d'), &ok_body(&id('d'), &folder()), false);
    flip_file(&rig.folder_dir.join("snapshots").join(format!("{}.rts", id('d').as_str())), HEADER_LEN);
    for copy in ["risutanium-sync (1).json", "risutanium-sync (2).json"] {
        fs::write(rig.folder_dir.join(copy), b"{}").unwrap();
    }
    for now in [5u64, 500] {
        let reply = rig.open().unwrap();
        {
            let mut lease = rig.sessions.lease(reply.token).unwrap();
            let view = run_view(&mut lease, &RealOps, now).unwrap();
            assert_eq!(view.marker_copies, 2);
            assert_eq!(view.damaged_indexes[0].first_seen, Some(5), "{now}");
            let of = |snap: Id26| view.roots.iter().find(|root| root.snap_id == snap.as_str()).unwrap();
            assert_eq!((of(id('d')).state, of(id('d')).first_seen), ("damaged", Some(5)), "{now}");
            assert_eq!((of(id('r')).state, of(id('r')).first_seen), ("ok", None), "{now}");
        }
        rig.sessions.close(&RealOps, reply.token).unwrap();
    }
}

#[test]
fn s6_body_a_root_with_a_rejected_body_is_seen_and_keeps_its_first_time() {
    let rig = Rig::new();
    plant_root(&rig, &id('r'), b"{\"rts\":1}", false);
    plant_root(&rig, &id('s'), b"not json", false);
    plant_root(&rig, &id('t'), &ok_body(&id('u'), &folder()), false);
    for (now, expected) in [(5u64, 1u64), (500, 2)] {
        let reply = rig.open().unwrap();
        {
            let mut lease = rig.sessions.lease(reply.token).unwrap();
            let view = run_view(&mut lease, &RealOps, now).unwrap();
            for snap in [id('r'), id('s'), id('t')] {
                let root = view.roots.iter().find(|root| root.snap_id == snap.as_str()).unwrap();
                assert_eq!((root.state, root.sightings, root.first_seen), ("ok", Some(expected), Some(5)));
            }
        }
        rig.sessions.close(&RealOps, reply.token).unwrap();
    }
}

#[test]
fn s6_seen_an_entry_from_a_time_to_come_starts_anew() {
    let rig = Rig::new();
    plant_root(&rig, &id('d'), &ok_body(&id('d'), &folder()), false);
    flip_file(&rig.folder_dir.join("snapshots").join(format!("{}.rts", id('d').as_str())), HEADER_LEN);
    let mut file = BaseFile::fresh(&folder());
    file.seen.insert(root_seen_key(&id('d')), json!({ "firstSeen": 10_000, "sightings": 9 }));
    rig.base_store().write(&RealOps, &file).unwrap();
    let reply = rig.open().unwrap();
    {
        let mut lease = rig.sessions.lease(reply.token).unwrap();
        let view = run_view(&mut lease, &RealOps, 5).unwrap();
        assert_eq!((view.roots[0].first_seen, view.roots[0].sightings), (Some(5), Some(1)));
    }
}

#[test]
fn s6_view_keeps_every_half_pair_temp_stray_blocked_directory_vanished_file_and_rejected_root() {
    let ks = keys();
    let k = ks.obj();
    let sink = MemSink::new();
    for (letter, seed) in [('a', 1u8), ('b', 2), ('c', 3), ('d', 4), ('e', 5), ('f', 6)] {
        write_pack(&sink, &k, &pid(letter), &[object(2, seed, 40)]);
    }
    let size = |name: &ObjName| sink.get(name).unwrap().len() as u64;
    let gone = |name: ObjName| {
        sink.delete_if_size(&name, size(&name)).unwrap();
    };
    gone(ObjName::PackIndex(pid('b')));
    gone(ObjName::Pack(pid('c')));
    let mut long = sink.get(&ObjName::Pack(pid('d'))).unwrap();
    long.push(0);
    sink.put_raw(ObjName::Pack(pid('d')), &long);
    let index = sink.get(&ObjName::PackIndex(pid('e'))).unwrap();
    sink.put_raw(ObjName::PackIndex(pid('e')), &index[..index.len() - 5]);
    let temp = ObjName::Temp(Tag8::parse("0123abcd").unwrap(), pid('t'));
    sink.put_raw(temp.clone(), b"xy");
    sink.put_stray(OwnDir::Snapshots, "junk.txt", b"abc");
    sink.put_blocked(OwnDir::Keys);
    let body = |snap: &Id26, created: u64, label: &str| {
        let mut body = full_root_body(snap.as_str(), folder_id().as_str(), None, &[], &[], &"0".repeat(52));
        body["createdAt"] = json!(created);
        body["device"]["label"] = json!(label);
        serde_json::to_vec(&body).unwrap()
    };
    put_root(&sink, &k, &id('p'), &body(&id('p'), 10, "old"));
    put_root(&sink, &k, &id('q'), &body(&id('q'), 20, "new"));
    // Its ids are another root's, so its body is rejected although it is the latest.
    put_root(&sink, &k, &id('r'), &body(&id('u'), 30, "other"));
    put_root(&sink, &k, &id('v'), &body(&id('v'), 40, "gone"));
    sink.vanish_after_list(ObjName::PackIndex(pid('f')));
    sink.vanish_after_list(ObjName::Root(id('v')));

    let view = view_of(&sink, &k, &mut ViewCache::default());

    let halves: Vec<(Id26, bool, bool)> = view.halves.iter().map(|h| (h.pack.clone(), h.rtp.is_some(), h.rti.is_some())).collect();
    assert_eq!(halves, vec![(pid('b'), true, false), (pid('c'), false, true), (pid('d'), true, true), (pid('e'), true, true)]);
    assert_eq!(view.short_indexes, vec![pid('e')]);
    assert_eq!(view.temps, vec![(temp, 2)]);
    assert_eq!(view.strays.len(), 1);
    assert_eq!(view.strays[0].name_lossy, "junk.txt");
    assert_eq!(view.blocked, vec![OwnDir::Keys]);
    assert_eq!(view.vanished, vec![ObjName::PackIndex(pid('f')), ObjName::Root(id('v'))]);
    assert_eq!(view.rejected, vec![id('r')]);
    assert!(view.damaged_indexes.is_empty() && view.newer_indexes.is_empty());
    let newest = view.newest().expect("an ok root");
    assert_eq!((newest.snap, newest.device.as_str(), newest.created_at), (id('q'), "new", 20));
}

#[test]
fn s6_view_the_reply_to_the_page_has_the_members_it_had() {
    let rig = Rig::new();
    plant_pack(&rig, &pid('a'), &[object(2, 1, 40)]);
    fs::remove_file(pack_path(&rig, &pid('a'), "rti")).unwrap();
    let reply = rig.open().unwrap();
    let mut lease = rig.sessions.lease(reply.token).unwrap();
    let view = run_view(&mut lease, &RealOps, 5).unwrap();
    let value = serde_json::to_value(&view).unwrap();
    let members: BTreeSet<&str> = value.as_object().unwrap().keys().map(String::as_str).collect();
    let expected: BTreeSet<&str> = [
        "roots", "damagedIndexes", "newerIndexes", "shortIndexes", "completePacks", "objects", "blocked", "newer", "markerCopies",
    ]
    .into_iter()
    .collect();
    assert_eq!(members, expected);
    assert_eq!(view.blocked, 0);
}
