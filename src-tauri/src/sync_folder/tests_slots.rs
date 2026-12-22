//! Rows of the folder side of slots and the marker: S2-CAPS (slot half), S2-UNLOCK (the
//! classification the page's unlock relies on), S2-SLOT (prune, publish), S2-SLOTCAP
//! (the 256 listing cap) and S2-MARKER. The password half is in `syncKeys.test.ts`.
//! `cargo test --lib sync_folder::tests_slots` selects them. Fixtures are slot bytes laid
//! out by `TestSlot`, a `MemSink` for the folder and its fault hooks. Synthetic data only.

use base64::engine::general_purpose::STANDARD;
use base64::Engine;

use super::sink::{Id26, ObjName, OwnDir, SyncSink, READ_RANGE_CAP};
use super::slots::{
    build_marker_at, classify_slot, init_begin, init_commit, parse_marker, scan_slots, slot_publish, slots_list,
    slots_prune, MarkerState, SlotClass, SlotsCode, TestSlot, MAX_SLOTS, SLOT_LEN, TEST_OFFSETS,
};
use super::test_mem_sink::MemSink;

fn id(c: char) -> Id26 {
    Id26::parse(&c.to_string().repeat(26)).expect("a valid id")
}

fn folder() -> Id26 {
    id('f')
}

fn other_folder() -> Id26 {
    id('g')
}

fn slot(c: char, replaces: Option<char>, created: u64) -> TestSlot {
    TestSlot { folder: folder(), id: id(c), replaces: replaces.map(id), created }
}

fn name(c: char) -> ObjName {
    ObjName::Slot(id(c))
}

fn put(sink: &MemSink, s: &TestSlot) {
    sink.put_raw(ObjName::Slot(s.id.clone()), &s.bytes());
}

fn put_marker(sink: &MemSink) {
    sink.put_raw(ObjName::Marker, &build_marker_at(&folder(), 1_000));
}

/// A folder with an ok marker and the given slots.
fn folder_with(slots: &[(char, Option<char>, u64)]) -> MemSink {
    let sink = MemSink::new();
    put_marker(&sink);
    for (c, replaces, created) in slots {
        put(&sink, &slot(*c, *replaces, *created));
    }
    sink
}

fn slot_names(sink: &MemSink) -> Vec<char> {
    sink.names()
        .into_iter()
        .filter_map(|n| match n {
            ObjName::Slot(id) => id.as_str().chars().next(),
            _ => None,
        })
        .collect()
}

fn classify_bytes(bytes: &[u8], c: char) -> SlotClass {
    classify_slot(&id(c), bytes.len() as u64, bytes, &folder())
}

fn offset(label: &str) -> usize {
    TEST_OFFSETS.iter().find(|(l, _)| *l == label).expect("a known field").1
}

fn is_candidate(class: &SlotClass) -> bool {
    matches!(class, SlotClass::Candidate(_))
}

// ---------------------------------------------------------------- S2-CAPS (slot)

#[test]
fn s2_caps_a_well_formed_slot_is_a_candidate_with_its_fields() {
    let bytes = slot('a', Some('b'), 77).bytes();
    assert_eq!(bytes.len(), SLOT_LEN);
    match classify_bytes(&bytes, 'a') {
        SlotClass::Candidate(info) => {
            assert_eq!(info.slot_id, id('a'));
            assert_eq!(info.created, 77);
            assert_eq!(info.replaces, Some(id('b')));
            assert_eq!(info.size, 220);
        }
        other => panic!("{other:?}"),
    }
    let plain = slot('a', None, 5).bytes();
    assert!(matches!(classify_bytes(&plain, 'a'), SlotClass::Candidate(info) if info.replaces.is_none()));
}

#[test]
fn s2_caps_the_slot_classification_table() {
    let good = slot('a', None, 5).bytes();
    let mut cases: Vec<(&str, Vec<u8>, SlotClass)> = Vec::new();
    let with = |f: &dyn Fn(&mut Vec<u8>)| {
        let mut b = good.clone();
        f(&mut b);
        b
    };
    cases.push(("bad magic", with(&|b| b[0] ^= 1), SlotClass::Damaged));
    cases.push(("v0", with(&|b| b[8] = 0), SlotClass::Damaged));
    cases.push(("v2", with(&|b| b[8] = 2), SlotClass::Newer));
    cases.push(("v2 at 300 bytes", {
        let mut b = good.clone();
        b[8] = 2;
        b.resize(300, 0);
        b
    }, SlotClass::Newer));
    cases.push(("v2 at 10 bytes", {
        let mut b = good.clone();
        b[8] = 2;
        b.truncate(10);
        b
    }, SlotClass::Newer));
    cases.push(("219 bytes", good[..219].to_vec(), SlotClass::Damaged));
    cases.push(("221 bytes", {
        let mut b = good.clone();
        b.push(0);
        b
    }, SlotClass::Damaged));
    cases.push(("9 bytes", good[..9].to_vec(), SlotClass::Damaged));
    cases.push(("kdf 2", with(&|b| b[offset("kdf")] = 2), SlotClass::Newer));
    cases.push(("kdf 0", with(&|b| b[offset("kdf")] = 0), SlotClass::Damaged));
    cases.push(("reserved a", with(&|b| b[offset("reservedA")] = 1), SlotClass::Newer));
    cases.push(("reserved b", with(&|b| b[offset("reservedB") + 1] = 1), SlotClass::Newer));
    cases.push(("reserved c", with(&|b| b[118] = 1), SlotClass::Newer));
    cases.push(("lanes 9", with(&|b| b[offset("lanes")] = 9), SlotClass::Newer));
    cases.push(("lanes 0", with(&|b| b[offset("lanes")] = 0), SlotClass::Damaged));
    cases.push(("passes 0", with(&|b| b[offset("passes")] = 0), SlotClass::Damaged));
    cases.push(("mem below 8 per lane", with(&|b| b[offset("mem")] = 7), SlotClass::Damaged));
    cases.push(("mem over 1 GiB", with(&|b| b[offset("mem") + 3] = 0x10), SlotClass::Newer));
    cases.push(("work over 4 GiB-passes", with(&|b| {
        b[offset("mem") + 2] = 0x10; // 1 GiB
        b[offset("passes")] = 5;
    }), SlotClass::Newer));
    cases.push(("name differs from slotId", with(&|b| b[offset("slot")] = b'b'), SlotClass::Damaged));
    cases.push(("bad replaces", with(&|b| b[offset("replaces")] = b'Z'), SlotClass::Damaged));
    cases.push(("bad folderId", with(&|b| b[offset("folder")] = b'Z'), SlotClass::Damaged));
    cases.push(("another folder", with(&|b| b[offset("folder")] = b'g'), SlotClass::Foreign));
    for (label, bytes, want) in cases {
        let got = classify_slot(&id('a'), bytes.len() as u64, &bytes, &folder());
        assert_eq!(got, want, "{label}");
    }
    // Listed larger than what was read: only the first 10 bytes of a v2 are needed.
    assert_eq!(classify_slot(&id('a'), 300, &{
        let mut b = good.clone();
        b[8] = 2;
        b.truncate(10);
        b
    }, &folder()), SlotClass::Newer);
}

#[test]
fn s2_caps_the_name_is_checked_before_any_other_field_beyond_the_header() {
    // A slot copied under another name is damaged, never a candidate.
    let bytes = slot('a', None, 5).bytes();
    assert_eq!(classify_bytes(&bytes, 'b'), SlotClass::Damaged);
}

#[test]
fn s2_caps_boundary_parameters_are_accepted() {
    let mut b = slot('a', None, 5).bytes();
    b[offset("lanes")] = 8;
    b[offset("mem")..offset("mem") + 4].copy_from_slice(&64u32.to_le_bytes());
    assert!(is_candidate(&classify_bytes(&b, 'a')), "p 8, m 64");
    let mut b = slot('a', None, 5).bytes();
    b[offset("mem")..offset("mem") + 4].copy_from_slice(&1_048_576u32.to_le_bytes());
    b[offset("passes")..offset("passes") + 4].copy_from_slice(&4u32.to_le_bytes());
    assert!(is_candidate(&classify_bytes(&b, 'a')), "1 GiB for 4 passes is exactly the work cap");
}

// ---------------------------------------------------------------- S2-MARKER

#[test]
fn s2_marker_parse_table() {
    let ok = build_marker_at(&folder(), 42);
    assert_eq!(parse_marker(&ok), MarkerState::Ok { folder_id: folder(), created: 42 });
    let f = folder();
    let t = |text: String| parse_marker(text.as_bytes());
    // Any key order is fine.
    assert!(matches!(
        t(format!(r#"{{"created":1,"folderId":"{}","v":1,"format":"risutanium-sync"}}"#, f.as_str())),
        MarkerState::Ok { .. }
    ));
    // Newer is by `v`, whatever else is in the file.
    assert_eq!(t(r#"{"v":2}"#.to_owned()), MarkerState::Newer);
    assert_eq!(t(r#"{"v":99,"anything":[1]}"#.to_owned()), MarkerState::Newer);
    // Damaged shapes.
    let damaged = [
        String::new(),
        "not json".to_owned(),
        "[1]".to_owned(),
        r#"{"v":0}"#.to_owned(),
        r#"{"v":"1"}"#.to_owned(),
        r#"{"v":-1}"#.to_owned(),
        r#"{"v":1.5}"#.to_owned(),
        format!(r#"{{"format":"risutanium-sync","v":1,"folderId":"{}","created":1,"extra":true}}"#, f.as_str()),
        format!(r#"{{"format":"risutanium-sync","v":1,"folderId":"{}"}}"#, f.as_str()),
        format!(r#"{{"format":"other","v":1,"folderId":"{}","created":1}}"#, f.as_str()),
        r#"{"format":"risutanium-sync","v":1,"folderId":"short","created":1}"#.to_owned(),
        format!(r#"{{"format":"risutanium-sync","v":1,"folderId":"{}","created":"1"}}"#, f.as_str()),
        format!(r#"{{"format":"risutanium-sync","v":1,"folderId":{},"created":1}}"#, 5),
    ];
    for text in damaged {
        assert_eq!(parse_marker(text.as_bytes()), MarkerState::Damaged, "{text}");
    }
}

#[test]
fn s2_marker_states_through_the_listing() {
    let sink = MemSink::new();
    let snap = |sink: &MemSink| slots_list(sink).unwrap();
    assert_eq!(snap(&sink).marker, "absent");
    assert!(!snap(&sink).copies);
    sink.put_marker_copy("risutanium-sync (1).json", b"{}");
    let reply = snap(&sink);
    assert_eq!((reply.marker, reply.copies), ("absent", true), "a copy alone is not a marker");
    sink.put_raw(ObjName::Marker, &build_marker_at(&folder(), 3));
    assert_eq!(snap(&sink).marker, "ok");
    sink.put_raw(ObjName::Marker, br#"{"v":2}"#);
    assert_eq!(snap(&sink).marker, "newer");
    sink.put_raw(ObjName::Marker, b"junk");
    assert_eq!(snap(&sink).marker, "damaged");
    // A well-formed marker padded past the cap is refused by size, not by its content.
    let mut padded = build_marker_at(&folder(), 3);
    padded.resize(4097, b' ');
    sink.put_raw(ObjName::Marker, &padded);
    assert_eq!(snap(&sink).marker, "damaged", "over the 4 KiB cap");
    padded.truncate(4096);
    sink.put_raw(ObjName::Marker, &padded);
    assert_eq!(snap(&sink).marker, "ok", "exactly at the cap");
}

#[test]
fn s2_marker_the_mem_sink_listing_fills_the_same_buckets_as_the_real_one() {
    let sink = MemSink::new();
    sink.put_raw(ObjName::Marker, b"m");
    sink.put_marker_copy("risutanium-sync-copy.json", b"c");
    sink.put_stray(OwnDir::Keys, "notes.txt", b"s");
    put(&sink, &slot('a', None, 1));
    let tmp = sink.create_temp().unwrap();
    let listing = sink.list().unwrap();
    assert_eq!(listing.marker, Some(1));
    assert_eq!(listing.marker_copies.len(), 1);
    assert_eq!(listing.strays.len(), 1);
    assert_eq!(listing.strays[0].name_lossy, "notes.txt");
    assert!(listing.valid.iter().any(|(n, _)| matches!(n, ObjName::Temp(..))), "temps are valid entries of tmp/");
    assert!(listing.valid.iter().any(|(n, _)| *n == name('a')));
    drop(tmp);
}

// ---------------------------------------------------------------- init (S2-MARKER, S2-WRONG)

fn fresh_slot(folder_id: &Id26, slot_id: &Id26) -> Vec<u8> {
    TestSlot { folder: folder_id.clone(), id: slot_id.clone(), replaces: None, created: 555 }.bytes()
}

#[test]
fn s2_marker_init_slot_first_then_marker_and_a_second_init_joins() {
    let sink = MemSink::new();
    let begin = init_begin(&sink).unwrap();
    assert_eq!(begin.state, "fresh");
    let (fid, sid) = (Id26::parse(begin.folder_id.as_deref().unwrap()).unwrap(), Id26::parse(begin.slot_id.as_deref().unwrap()).unwrap());
    let bytes = fresh_slot(&fid, &sid);
    assert_eq!(init_commit(&sink, &bytes, &fid, &sid).unwrap().state, "created");
    assert_eq!(sink.log(), vec!["create_exclusive", "create_exclusive"]);
    assert_eq!(sink.get(&ObjName::Slot(sid.clone())), Some(bytes.clone()));
    assert_eq!(parse_marker(&sink.get(&ObjName::Marker).unwrap()), MarkerState::Ok { folder_id: fid.clone(), created: 555 });
    // A second begin answers the marker's state and carries its folderId.
    let again = init_begin(&sink).unwrap();
    assert_eq!((again.state, again.folder_id.as_deref()), ("markerOk", Some(fid.as_str())));
    // A second commit over the marker writes nothing.
    let before = (sink.names(), sink.log());
    let (fid2, sid2) = (id('p'), id('q'));
    assert_eq!(init_commit(&sink, &fresh_slot(&fid2, &sid2), &fid2, &sid2).unwrap().state, "joinExisting");
    assert_eq!((sink.names(), sink.log()), before);
}

#[test]
fn s2_marker_a_marker_that_wins_the_race_takes_the_losers_slot_away() {
    let sink = MemSink::new();
    let (fid, sid) = (id('p'), id('q'));
    let winner = build_marker_at(&id('t'), 9);
    sink.plant_before_create(ObjName::Marker, &winner);
    let reply = init_commit(&sink, &fresh_slot(&fid, &sid), &fid, &sid).unwrap();
    assert_eq!(reply.state, "joinExisting");
    assert!(sink.get(&ObjName::Slot(sid)).is_none(), "the loser removed its own slot");
    assert_eq!(sink.get(&ObjName::Marker), Some(winner), "the existing marker is unchanged");
}

#[test]
fn s2_marker_leftover_sync_data_without_a_marker_stops_with_zero_writes() {
    let leftovers: Vec<(&str, Box<dyn Fn(&MemSink)>)> = vec![
        ("slot", Box::new(|s: &MemSink| put(s, &slot('a', None, 1)))),
        ("pack", Box::new(|s: &MemSink| s.put_raw(ObjName::Pack(id('a')), b"x"))),
        ("index", Box::new(|s: &MemSink| s.put_raw(ObjName::PackIndex(id('a')), b"x"))),
        ("root", Box::new(|s: &MemSink| s.put_raw(ObjName::Root(id('a')), b"x"))),
        ("copy", Box::new(|s: &MemSink| s.put_marker_copy("risutanium-sync (2).json", b"x"))),
    ];
    for (label, plant) in leftovers {
        let sink = MemSink::new();
        plant(&sink);
        assert_eq!(init_begin(&sink).unwrap().state, "leftoverData", "{label} at begin");
        let before = (sink.names(), sink.stray_count());
        let (fid, sid) = (id('p'), id('q'));
        assert_eq!(init_commit(&sink, &fresh_slot(&fid, &sid), &fid, &sid).unwrap().state, "leftoverData", "{label} at commit");
        assert_eq!((sink.names(), sink.stray_count()), before, "{label}: zero writes");
        assert!(!sink.log().iter().any(|l| l == "create_exclusive"), "{label}");
    }
}

#[test]
fn s2_marker_temps_and_strays_alone_allow_init() {
    let sink = MemSink::new();
    sink.put_stray(OwnDir::Keys, "readme.txt", b"x");
    let _temp = sink.create_temp().unwrap();
    assert_eq!(init_begin(&sink).unwrap().state, "fresh");
    let (fid, sid) = (id('p'), id('q'));
    assert_eq!(init_commit(&sink, &fresh_slot(&fid, &sid), &fid, &sid).unwrap().state, "created");
}

#[test]
fn s2_marker_init_commit_refuses_a_slot_that_is_not_the_begin_slot() {
    let (fid, sid) = (id('p'), id('q'));
    let good = fresh_slot(&fid, &sid);
    let cases: Vec<(&str, Vec<u8>, Id26, Id26)> = vec![
        ("another folderId", fresh_slot(&other_folder(), &sid), fid.clone(), sid.clone()),
        ("another slotId", fresh_slot(&fid, &id('r')), fid.clone(), sid.clone()),
        ("begin ids differ", good.clone(), id('t'), sid.clone()),
        ("a replaces", TestSlot { folder: fid.clone(), id: sid.clone(), replaces: Some(id('a')), created: 1 }.bytes(), fid.clone(), sid.clone()),
        ("garbage", vec![1, 2, 3], fid.clone(), sid.clone()),
    ];
    for (label, bytes, f, s) in cases {
        let sink = MemSink::new();
        assert_eq!(init_commit(&sink, &bytes, &f, &s).unwrap_err(), SlotsCode::SlotInvalid, "{label}");
        assert!(sink.names().is_empty() && sink.log().is_empty(), "{label}: zero writes");
    }
}

#[test]
fn s2_marker_init_over_a_newer_or_damaged_marker_writes_nothing() {
    for (bytes, begin, commit) in [
        (&br#"{"v":2}"#[..], "markerNewer", "markerNewer"),
        (&b"junk"[..], "markerDamaged", "markerDamaged"),
    ] {
        let sink = MemSink::new();
        sink.put_raw(ObjName::Marker, bytes);
        assert_eq!(init_begin(&sink).unwrap().state, begin);
        let (fid, sid) = (id('p'), id('q'));
        assert_eq!(init_commit(&sink, &fresh_slot(&fid, &sid), &fid, &sid).unwrap().state, commit);
        assert_eq!(sink.names(), vec![ObjName::Marker]);
    }
}

// ---------------------------------------------------------------- S2-UNLOCK (folder side)

#[test]
fn s2_unlock_list_reports_candidates_newest_first_with_bytes_and_flags() {
    let sink = folder_with(&[('a', None, 10), ('c', Some('a'), 30), ('b', Some('a'), 20)]);
    sink.put_raw(name('d'), &{
        let mut v2 = slot('d', None, 1).bytes();
        v2[8] = 2;
        v2
    });
    sink.put_raw(name('e'), &[1, 2, 3]);
    let other = TestSlot { folder: other_folder(), id: id('h'), replaces: None, created: 99 };
    put(&sink, &other);
    let reply = slots_list(&sink).unwrap();
    assert_eq!(reply.marker, "ok");
    assert_eq!(reply.folder_id.as_deref(), Some(folder().as_str()));
    let order: Vec<&str> = reply.slots.iter().map(|s| &s.slot_id[..1]).collect();
    assert_eq!(order, ["c", "b", "a"]);
    assert!(reply.newer_present && reply.damaged_present && !reply.too_many);
    assert_eq!(STANDARD.decode(&reply.slots[0].bytes).unwrap(), slot('c', Some('a'), 30).bytes());
    assert_eq!(reply.slots[0].replaces.as_deref().map(|r| &r[..1]), Some("a"));
}

#[test]
fn s2_unlock_a_slot_that_is_not_220_bytes_is_classified_from_its_first_10_bytes_only() {
    // A 300-byte v2 slot: newer, read as 10 bytes.
    let sink = folder_with(&[('a', None, 10)]);
    let mut v2 = slot('n', None, 1).bytes();
    v2[8] = 2;
    v2.resize(300, 0);
    sink.put_raw(name('n'), &v2);
    let reply = slots_list(&sink).unwrap();
    assert!(reply.newer_present);
    assert_eq!(sink.read_lens(&name('n')), vec![10]);
    assert_eq!(sink.read_lens(&name('a')), vec![220], "a 220-byte slot is read whole");

    // A file over the read cap under a slot name is damaged, never an io failure that
    // takes every slots command down with it.
    let junk = folder_with(&[('a', None, 10)]);
    junk.put_raw(name('j'), &vec![0u8; (READ_RANGE_CAP + 1) as usize]);
    let reply = slots_list(&junk).unwrap();
    assert!(reply.damaged_present && reply.slots.len() == 1, "the other slot stays usable");
    assert_eq!(junk.read_lens(&name('j')), vec![10]);
    assert_eq!(slots_prune(&junk, &id('a')).unwrap().deleted.len(), 0);
    slot_publish(&junk, &slot('b', Some('a'), 11).bytes()).unwrap();
}

#[test]
fn s2_unlock_foreign_only_and_no_slots_report_no_candidates_and_no_flags() {
    let sink = folder_with(&[]);
    let reply = slots_list(&sink).unwrap();
    assert!(reply.slots.is_empty() && !reply.newer_present && !reply.damaged_present);
    put(&sink, &TestSlot { folder: other_folder(), id: id('h'), replaces: None, created: 1 });
    let reply = slots_list(&sink).unwrap();
    assert!(reply.slots.is_empty() && !reply.newer_present && !reply.damaged_present, "foreign is not damaged");
}

#[test]
fn s2_unlock_a_slot_that_vanished_since_the_listing_is_skipped_not_an_error() {
    let sink = folder_with(&[('a', None, 10)]);
    let listing = sink.list().unwrap();
    sink.delete_if_size(&name('a'), SLOT_LEN as u64).unwrap();
    let scan = scan_slots(&sink, &listing, &folder()).unwrap();
    assert!(scan.candidates.is_empty() && !scan.damaged);
}

// ---------------------------------------------------------------- S2-SLOTCAP (listing cap)

#[test]
fn s2_slotcap_more_than_256_slots_is_too_many_and_none_is_read() {
    let sink = MemSink::new();
    put_marker(&sink);
    // 257 distinct ids over the alphabet.
    let alphabet: Vec<char> = "0123456789abcdefghijklmnopqrstuv".chars().collect();
    let mut made = 0;
    'outer: for a in &alphabet {
        for b in &alphabet {
            let text: String = format!("{a}{b}{}", "0".repeat(24));
            let sid = Id26::parse(&text).unwrap();
            put(&sink, &TestSlot { folder: folder(), id: sid, replaces: None, created: 1 });
            made += 1;
            if made == MAX_SLOTS + 1 {
                break 'outer;
            }
        }
    }
    let reply = slots_list(&sink).unwrap();
    assert!(reply.too_many && reply.slots.is_empty());
    assert_eq!(slots_prune(&sink, &id('0')).unwrap_err(), SlotsCode::TooMany);
}

// ---------------------------------------------------------------- S2-SLOT: prune

#[test]
fn s2_slot_race_two_prunes_over_the_same_set_leave_exactly_the_newest() {
    // B and C both replace A; C orders after B.
    let set = [('a', None, 10), ('b', Some('a'), 20), ('c', Some('a'), 30)];
    let (one, two) = (folder_with(&set), folder_with(&set));
    slots_prune(&one, &id('b')).unwrap();
    slots_prune(&two, &id('c')).unwrap();
    assert!(slot_names(&one).contains(&'c'), "keep=B must not delete the greater slot C");
    let mut merged: Vec<char> = ['a', 'b', 'c'].into_iter().filter(|c| slot_names(&one).contains(c) && slot_names(&two).contains(c)).collect();
    merged.sort();
    assert_eq!(merged, vec!['c'], "merged deletes leave exactly C");
    // The same, one after the other on a single sink.
    let seq = folder_with(&set);
    slots_prune(&seq, &id('b')).unwrap();
    slots_prune(&seq, &id('c')).unwrap();
    assert_eq!(slot_names(&seq), vec!['c']);
}

#[test]
fn s2_slot_race_keep_c_deletes_the_older_sibling_b_not_only_its_replaces_target() {
    let sink = folder_with(&[('a', None, 10), ('b', Some('a'), 20), ('c', Some('a'), 30)]);
    let reply = slots_prune(&sink, &id('c')).unwrap();
    let mut gone: Vec<&str> = reply.deleted.iter().map(|s| &s[..1]).collect();
    gone.sort();
    assert_eq!(gone, ["a", "b"]);
    assert_eq!(slot_names(&sink), vec!['c']);
}

#[test]
fn s2_slot_a_created_tie_goes_by_slot_id() {
    let sink = folder_with(&[('a', None, 50), ('b', None, 50)]);
    assert!(slots_prune(&sink, &id('a')).unwrap().deleted.is_empty(), "a is before b");
    assert_eq!(slots_prune(&sink, &id('b')).unwrap().deleted.len(), 1);
    assert_eq!(slot_names(&sink), vec!['b']);
}

#[test]
fn s2_slot_no_zero_the_three_prunes_of_the_skew_cycle_never_delete_every_slot() {
    // S (100), T replaces S (101, a monotonic rewrap), U (75): keep=T over {S,T,U}, keep=S
    // over {S,U} (T has not arrived), keep=U over {S,T,U}.
    let full = [('s', None, 100), ('t', Some('s'), 101), ('u', None, 75)];
    let runs = [(folder_with(&full), 't'), (folder_with(&[('s', None, 100), ('u', None, 75)]), 's'), (folder_with(&full), 'u')];
    let mut deleted: Vec<char> = Vec::new();
    for (sink, keep) in &runs {
        for gone in slots_prune(sink, &id(*keep)).unwrap().deleted {
            deleted.push(gone.chars().next().unwrap());
        }
    }
    deleted.sort();
    deleted.dedup();
    assert_eq!(deleted, vec!['s', 'u'], "the merged deletes leave T");
}

#[test]
fn s2_slot_skew_a_replaces_edge_deletes_its_target_even_when_created_runs_backwards() {
    let sink = folder_with(&[('a', None, 10), ('b', Some('a'), 5)]);
    let reply = slots_prune(&sink, &id('b')).unwrap();
    assert_eq!(reply.deleted.len(), 1);
    assert_eq!(slot_names(&sink), vec!['b']);
}

#[test]
fn s2_slot_prune_refusals_delete_nothing() {
    // keep absent.
    let sink = folder_with(&[('a', None, 10), ('b', None, 20)]);
    assert_eq!(slots_prune(&sink, &id('m')).unwrap_err(), SlotsCode::KeepNotCandidate);
    // keep is a foreign slot: not a candidate.
    put(&sink, &TestSlot { folder: other_folder(), id: id('h'), replaces: None, created: 99 });
    assert_eq!(slots_prune(&sink, &id('h')).unwrap_err(), SlotsCode::KeepNotCandidate);
    // keep is damaged: not a candidate.
    sink.put_raw(name('d'), &[1, 2, 3]);
    assert_eq!(slots_prune(&sink, &id('d')).unwrap_err(), SlotsCode::KeepNotCandidate);
    assert_eq!(slot_names(&sink).len(), 4);

    // keep is named in `replaces` by a candidate (A(10), B(20) replaces A, Z(5)): keep=A
    // would delete Z by order if the refusal were missing, so Z surviving shows the refusal.
    let named = folder_with(&[('a', None, 10), ('b', Some('a'), 20), ('u', None, 5)]);
    assert_eq!(slots_prune(&named, &id('a')).unwrap_err(), SlotsCode::KeepNamed);
    assert_eq!(slot_names(&named).len(), 3);

    // A newer slot beside the candidates.
    let newer = folder_with(&[('a', None, 10), ('b', None, 20)]);
    newer.put_raw(name('n'), &{
        let mut b = slot('n', None, 1).bytes();
        b[8] = 2;
        b
    });
    assert_eq!(slots_prune(&newer, &id('b')).unwrap_err(), SlotsCode::NewerSlot);
    assert_eq!(slot_names(&newer).len(), 3);

    // The marker is newer, damaged or absent.
    for marker in [Some(&br#"{"v":2}"#[..]), Some(&b"junk"[..]), None] {
        let sink = MemSink::new();
        if let Some(bytes) = marker {
            sink.put_raw(ObjName::Marker, bytes);
        }
        put(&sink, &slot('a', None, 1));
        put(&sink, &slot('b', None, 2));
        assert_eq!(slots_prune(&sink, &id('b')).unwrap_err(), SlotsCode::MarkerNotOk);
        assert_eq!(slot_names(&sink).len(), 2);
    }
}

#[test]
fn s2_slot_prune_never_deletes_foreign_damaged_or_stray_files() {
    let sink = folder_with(&[('a', None, 10), ('b', None, 20)]);
    put(&sink, &TestSlot { folder: other_folder(), id: id('h'), replaces: None, created: 1 });
    sink.put_raw(name('d'), &[9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9]);
    sink.put_stray(OwnDir::Keys, "notes.txt", b"s");
    sink.put_raw(ObjName::Pack(id('p')), b"pack");
    let reply = slots_prune(&sink, &id('b')).unwrap();
    assert_eq!(reply.deleted.len(), 1);
    let mut left = slot_names(&sink);
    left.sort();
    assert_eq!(left, vec!['b', 'd', 'h']);
    assert_eq!(sink.stray_count(), 1);
    assert!(sink.get(&ObjName::Pack(id('p'))).is_some());
}

#[test]
fn s2_slot_a_size_change_counts_as_not_deleted_and_is_reported() {
    let sink = folder_with(&[('a', None, 10), ('b', None, 20)]);
    sink.grow_before_delete(name('a'));
    let reply = slots_prune(&sink, &id('b')).unwrap();
    assert!(reply.deleted.is_empty(), "{reply:?}");
    assert_eq!(reply.size_changed.len(), 1);
    assert_eq!(&reply.size_changed[0][..1], "a");
    assert!(slot_names(&sink).contains(&'a'), "the changed file is left");
}

// ---------------------------------------------------------------- S2-SLOT: publish

fn snapshot_of(sink: &MemSink) -> (Vec<ObjName>, Vec<String>) {
    (sink.names(), sink.log())
}

#[test]
fn s2_slot_publish_adds_a_candidate_through_create_exclusive() {
    let sink = folder_with(&[('a', None, 10)]);
    let next = slot('b', Some('a'), 11);
    slot_publish(&sink, &next.bytes()).unwrap();
    assert_eq!(sink.log(), vec!["create_exclusive"]);
    assert_eq!(sink.get(&name('b')), Some(next.bytes()));
    // The same slot again: it exists.
    assert_eq!(slot_publish(&sink, &next.bytes()).unwrap_err(), SlotsCode::SlotExists);
}

#[test]
fn s2_slot_publish_refuses_with_zero_writes() {
    let base = || folder_with(&[('a', None, 10)]);
    let refused: Vec<(&str, MemSink, Vec<u8>, SlotsCode)> = vec![
        ("replaces with an equal created", base(), slot('b', Some('a'), 10).bytes(), SlotsCode::ReplacesOrder),
        ("replaces with a smaller created", base(), slot('b', Some('a'), 9).bytes(), SlotsCode::ReplacesOrder),
        ("another folder", base(), TestSlot { folder: other_folder(), id: id('b'), replaces: None, created: 50 }.bytes(), SlotsCode::SlotInvalid),
        ("garbage", base(), vec![0u8; 5], SlotsCode::SlotInvalid),
        ("a v2 slot", base(), {
            let mut b = slot('b', None, 50).bytes();
            b[8] = 2;
            b
        }, SlotsCode::SlotInvalid),
    ];
    for (label, sink, bytes, want) in refused {
        let before = snapshot_of(&sink);
        assert_eq!(slot_publish(&sink, &bytes).unwrap_err(), want, "{label}");
        assert_eq!(snapshot_of(&sink), before, "{label}: zero writes");
    }
    // A newer slot is listed.
    let newer = base();
    newer.put_raw(name('n'), &{
        let mut b = slot('n', None, 1).bytes();
        b[8] = 2;
        b
    });
    let before = snapshot_of(&newer);
    assert_eq!(slot_publish(&newer, &slot('b', Some('a'), 20).bytes()).unwrap_err(), SlotsCode::NewerSlot);
    assert_eq!(snapshot_of(&newer), before);
    // The marker is v2, damaged or absent.
    for marker in [Some(&br#"{"v":2}"#[..]), Some(&b"junk"[..]), None] {
        let sink = MemSink::new();
        if let Some(bytes) = marker {
            sink.put_raw(ObjName::Marker, bytes);
        }
        let before = snapshot_of(&sink);
        assert_eq!(slot_publish(&sink, &slot('b', None, 20).bytes()).unwrap_err(), SlotsCode::MarkerNotOk);
        assert_eq!(snapshot_of(&sink), before);
    }
    // Strictly greater created is accepted: the equality is the boundary.
    let ok = base();
    slot_publish(&ok, &slot('b', Some('a'), 11).bytes()).unwrap();
    // A replaces naming no listed slot has no order to check.
    slot_publish(&ok, &slot('c', Some('u'), 1).bytes()).unwrap();
}

#[test]
fn s2_slot_publish_refuses_too_many_slots() {
    let sink = MemSink::new();
    put_marker(&sink);
    let alphabet: Vec<char> = "0123456789abcdefghijklmnopqrstuv".chars().collect();
    let mut made = 0;
    'outer: for a in &alphabet {
        for b in &alphabet {
            let sid = Id26::parse(&format!("{a}{b}{}", "0".repeat(24))).unwrap();
            put(&sink, &TestSlot { folder: folder(), id: sid, replaces: None, created: 1 });
            made += 1;
            if made == MAX_SLOTS + 1 {
                break 'outer;
            }
        }
    }
    assert_eq!(slot_publish(&sink, &slot('u', None, 5).bytes()).unwrap_err(), SlotsCode::TooMany);
}

// ---------------------------------------------------------------- S3-L1

#[test]
fn s3_l1_slot_commands_answer_busy_while_a_run_holds_the_lock() {
    use super::record::{record_file_path, RootRec, SyncState};
    use super::test_util::{Scratch, AT};
    use crate::durable_write::RealOps;

    let scratch = Scratch::new();
    let local = scratch.path().join("local");
    let root = scratch.path().join("folder");
    std::fs::create_dir_all(&local).unwrap();
    std::fs::create_dir_all(&root).unwrap();
    let root = std::fs::canonicalize(&root).unwrap();
    let record = record_file_path(&local);
    let state = SyncState::new();
    state.pick_root(&RealOps, &record, RootRec::path(root.to_str().unwrap().to_owned(), "Leaf".into(), AT)).unwrap();

    let run = state.begin_owned_run().unwrap();
    let mut ran = false;
    let refused = super::slots::run_on_bound_sink(&state, &record, |sink| {
        ran = true;
        slots_list(sink)
    });
    assert_eq!(refused.unwrap_err(), SlotsCode::Busy);
    assert!(!ran, "the body never ran under a held run");
    assert!(state.running(), "the refused command did not release the run it never held");
    drop(run);

    let reply = super::slots::run_on_bound_sink(&state, &record, |sink| slots_list(sink)).expect("free again");
    assert_eq!(reply.marker, "absent");
    assert!(!state.running(), "the command releases the lock at its end");
}