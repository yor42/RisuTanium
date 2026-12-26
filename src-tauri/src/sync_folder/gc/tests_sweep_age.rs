//! The rows about time, loss and half files: S6-ABSENCE, S6-LASTCOUNT, S6-WEEKLY, S6-NOHEAD,
//! S6-CLOCK, S6-AGE-FAIL, S6-AGE-RESET, S6-LATE-TREE, S6-RECCAP (the pull row), S6-LOSS,
//! S6-RULES-AGE, and the sweep halves of S6-HALVES, S6-LEAFGAP, S6-ARRIVING, S6-INDEX-OLD,
//! S6-INFLIGHT, S6-MARK-FAIL and S6-RULES. Folders are made as in `tests_sweep`; the clock is an
//! argument. Synthetic data only.
//! `cargo test --lib sync_folder::gc::tests_sweep_age` selects them.

use std::fs;
use std::path::PathBuf;
use std::sync::Arc;

use serde_json::{json, Value};

use super::tests_sweep::{frame, key, remove_pack, sweep, two_due, watch, World, DAY, HOUR, NOW};
use super::{run_sweep, UNLINK_HOOK};
use crate::durable_write::RealOps;
use crate::sync_folder::base::{RefKind, Replacing, BASE_READ_CAP};
use crate::sync_folder::ids::{oid_of, Id32};
use crate::sync_folder::pull::{run_pull_add_replacing, run_pull_begin};
use crate::sync_folder::push::{run_begin, run_put_objects, run_recover_at};
use crate::sync_folder::sink::{ObjName, Tag8};
use crate::sync_folder::test_util::FaultOps;
use crate::sync_folder::tests_pull::{begin_body, ds, record, replacing_body, viewed};
use crate::sync_folder::tests_session::id;

fn day(n: u64) -> u64 {
    NOW + n * DAY
}

/// An oid no pack holds.
pub(in crate::sync_folder) fn absent_oid() -> Id32 {
    oid_of(&[7u8; 32], 2, b"not here")
}

/// Writes a file the pack writer does not make.
pub(in crate::sync_folder) fn put(path: PathBuf, bytes: &[u8]) {
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(path, bytes).unwrap();
}

/// The ways a pack can be only partly there.
#[derive(Clone, Copy, Debug)]
pub(in crate::sync_folder) enum Half {
    LoneRtp,
    LoneRti,
    Mismatch,
    ShortIndex,
}

const HALVES: [Half; 4] = [Half::LoneRtp, Half::LoneRti, Half::Mismatch, Half::ShortIndex];

/// A new unused pack `c` in the shape `half`; the paths of the files it has.
pub(in crate::sync_folder) fn make_half(world: &World, c: char, half: Half) -> Vec<PathBuf> {
    world.add_pack(c, 1, b"a pack that never arrives whole");
    let (rtp, rti) = (world.path(&ObjName::Pack(id(c))), world.path(&ObjName::PackIndex(id(c))));
    match half {
        Half::LoneRtp => fs::remove_file(&rti).unwrap(),
        Half::LoneRti => fs::remove_file(&rtp).unwrap(),
        Half::Mismatch => {
            let mut bytes = fs::read(&rtp).unwrap();
            bytes.push(0);
            fs::write(&rtp, bytes).unwrap();
        }
        Half::ShortIndex => {
            let bytes = fs::read(&rti).unwrap();
            fs::write(&rti, &bytes[..bytes.len() - 1]).unwrap();
        }
    }
    [rtp, rti].into_iter().filter(|path| path.exists()).collect()
}

/// A pack `c` whose index fails authentication at its right size.
pub(in crate::sync_folder) fn damaged_index(world: &World, c: char) {
    world.add_pack(c, 1, b"a pack with a damaged index");
    let path = world.path(&ObjName::PackIndex(id(c)));
    let mut bytes = fs::read(&path).unwrap();
    let last = bytes.len() - 1;
    bytes[last] ^= 1;
    fs::write(path, bytes).unwrap();
}

fn temp_of_another_pc(world: &World) -> PathBuf {
    let path = world.path(&ObjName::Temp(Tag8::parse("abcdefgh").unwrap(), id('m')));
    put(path.clone(), b"half written");
    path
}

/// A root `o` after the head whose bucket row names an asset no pack holds. Everything it names
/// otherwise is there, so only that asset is missing.
pub(in crate::sync_folder) fn missing_asset(world: &World) {
    let rows = format!(r#"[["assets/missing.png","{}",5]]"#, absent_oid().to_text());
    let bucket = world.add_pack('q', 6, rows.as_bytes());
    let mut body = world.body('o', &['h'], &[], world.tree);
    body["assets"][0] = json!(bucket.to_text());
    world.put_root('o', &body);
}

/// Folder (i): the unused packs `p`, `e` and `s`, a lone `.rtp`, another PC's temp and a stray,
/// all found ripe on day 7 by two Syncs. Answers the paths of the last three.
pub(in crate::sync_folder) fn folder_one() -> (World, [PathBuf; 3]) {
    let world = World::new();
    let half = world.path(&ObjName::Pack(id('r')));
    put(half.clone(), b"half");
    let temp = temp_of_another_pc(&world);
    let stray = world.rig.folder_dir.join("tmp").join("junk.txt");
    put(stray.clone(), b"junk");
    world.sync(day(0));
    world.sync(day(7));
    assert_eq!(world.ages().len(), 7, "six ages and lastCount");
    (world, [half, temp, stray])
}

/// Folder (ii): a damaged root and a damaged index, both ripe on day 7.
pub(in crate::sync_folder) fn folder_two() -> World {
    let world = World::new();
    damaged_index(&world, 'r');
    put(world.path(&ObjName::Root(id('o'))), b"not a root");
    world.sync(day(0));
    world.sync(day(7));
    for name in [format!("rts:{}", id('o').as_str()), format!("rti:{}", id('r').as_str())] {
        assert_eq!(world.ages()[&name]["ripeAt"], json!(day(7)), "{name}");
    }
    world
}

// ---------------------------------------------------------------- S6-ABSENCE, S6-WEEKLY

#[test]
fn s6_absence_the_first_counting_sync_after_it_deletes_no_file() {
    for row in ["nothing changed", "a root arrived", "crashed", "discarded"] {
        let (world, others) = folder_one();
        world.root('d', &[], &[], world.tree);
        world.root('c', &['d'], &[], world.tree);
        world.root('a', &['c', 'd'], &[], world.tree);
        world.root('h', &['a', 'c', 'd'], &[], world.tree);
        let kept = || {
            for c in ['p', 'e', 's'] {
                assert_eq!(world.pack_there(c), (true, true), "{row}: {c}");
            }
            assert!(others.iter().all(|path| path.exists()), "{row}");
        };
        match row {
            "crashed" => drop(world.looked(day(21))),
            "discarded" => {
                let lease = world.looked(day(21));
                let token = lease.session().token();
                drop(lease);
                world.rig.sessions.close_with(&RealOps, token, true).expect("close");
            }
            _ => {
                let reply = world.sync(day(21));
                assert_eq!(reply.retention.deleted, 1, "{row}: the fourth root goes");
                assert_eq!((reply.packs.deleted, reply.halves.deleted, reply.temps.deleted), (0, 0, 0), "{row}");
                for (name, age) in world.ages().iter().filter(|(name, _)| *name != "lastCount") {
                    assert_eq!(age["ripeAt"], json!(day(21)), "{row}: {name} is found again");
                }
            }
        }
        kept();
        if row == "a root arrived" {
            world.root('o', &['h'], &[], world.tree_p);
        }
        let reply = world.sync(day(22));
        let counts = (reply.packs.deleted, reply.halves.deleted, reply.temps.deleted);
        match row {
            "nothing changed" => {
                assert_eq!(counts, (3, 1, 1));
                assert!(others[2].exists(), "a stray never goes in a Sync");
            }
            // `p` and the tree that names its leaf are in use.
            "a root arrived" => {
                assert_eq!(counts, (1, 1, 1));
                assert_eq!(world.pack_there('p'), (true, true));
                assert_eq!(world.pack_there('s'), (true, true));
            }
            _ => {
                assert_eq!(counts, (0, 0, 0), "{row}");
                kept();
            }
        }
    }
}

#[test]
fn s6_weekly_a_pc_that_syncs_once_a_week_frees_a_pack_at_the_third_sync() {
    for late in [0, 5 * HOUR] {
        let world = World::new();
        assert_eq!(world.sync(day(0)).packs.deleted, 0);
        assert_eq!(world.sync(day(7) + late).packs.deleted, 0);
        assert_eq!(world.sync(day(14) + 2 * late).packs.deleted, 3, "late by {late}");
    }
}

// ---------------------------------------------------------------- S6-LASTCOUNT

#[test]
fn s6_lastcount_a_missing_wrong_future_or_old_one_is_a_gap() {
    let rows: [(&str, Option<Value>, u64); 5] = [
        ("missing", None, 0),
        ("a text", Some(json!("yesterday")), 0),
        ("in the future", Some(json!(NOW + 1)), 0),
        ("eight days and a millisecond old", Some(json!(NOW - 8 * DAY - 1)), 0),
        ("eight days old", Some(json!(NOW - 8 * DAY)), 1),
    ];
    for (row, last, deleted) in rows {
        let world = World::new();
        world.ripen(NOW, &['p']);
        world.plant_record(|file| {
            match last {
                Some(value) => file.gc.insert("lastCount".to_owned(), value),
                None => file.gc.remove("lastCount"),
            };
        });
        assert_eq!(world.sync(NOW).packs.deleted, deleted, "{row}");
        if deleted == 0 {
            assert_eq!(world.ages()[&key('p')]["ripeAt"], json!(NOW), "{row}: found again");
        }
    }
}

#[test]
fn s6_lastcount_an_old_copy_of_the_record_put_back_is_an_absence() {
    let world = World::new();
    world.ripen(NOW, &['p']);
    let copy = fs::read(world.rig.base_path()).unwrap();
    assert_eq!(world.sync(day(9)).packs.deleted, 0);
    fs::write(world.rig.base_path(), copy).unwrap();
    assert_eq!(world.sync(day(10)).packs.deleted, 0);
    assert_eq!(world.pack_there('p'), (true, true));
}

#[test]
fn s6_lastcount_the_ages_and_the_time_come_through_a_read_and_a_write_unchanged() {
    let (world, _) = folder_one();
    let file = world.record();
    let names: Vec<&str> = file.gc.keys().map(String::as_str).collect();
    for prefix in ["pack:", "tmp:", "stray:", "lastCount"] {
        assert!(names.iter().any(|name| name.starts_with(prefix)), "{prefix}");
    }
    world.rig.base_store().write(&RealOps, &file).expect("the record");
    assert_eq!(world.record().gc, file.gc);
}

// ---------------------------------------------------------------- S6-NOHEAD

#[test]
fn s6_nohead_a_folder_that_does_not_show_this_pcs_last_sync_counts_nothing() {
    for (row, counts) in [("absent", false), ("no base", false), ("damaged", false), ("in a lineage", true), ("superseded", true)] {
        let world = World::new();
        world.ripen(NOW, &['p']);
        match row {
            "no base" => world.plant_record(|file| file.base = None),
            "damaged" => put(world.path(&ObjName::Root(id('h'))), b"not a root"),
            _ => world.plant_record(|file| file.base.as_mut().unwrap().snap_id = id('m').as_str().to_owned()),
        }
        match row {
            "in a lineage" => world.root('o', &['m'], &[], world.tree),
            "superseded" => world.root('o', &[], &['m'], world.tree),
            _ => {}
        }
        let mut lease = world.viewed(NOW);
        run_recover_at(&mut lease, &RealOps, NOW).expect("recover");
        world.close(lease);
        let last = if counts { NOW } else { NOW - DAY };
        assert_eq!(world.ages()["lastCount"], json!(last), "{row}");
    }
}

#[test]
fn s6_nohead_packs_that_arrive_before_the_roots_get_no_age() {
    let world = World::new();
    let head = world.path(&ObjName::Root(id('h')));
    let bytes = fs::read(&head).unwrap();
    fs::remove_file(&head).unwrap();
    for n in 0..=8 {
        assert_eq!(world.sync(day(n)).stop, Some("no-head"), "day {n}");
        assert!(world.ages().is_empty(), "day {n}");
    }
    fs::write(head, bytes).unwrap();
    world.sync(day(9));
    assert_eq!(world.ages()[&key('p')]["firstSeen"], json!(day(9)));
}

// ---------------------------------------------------------------- S6-CLOCK

#[test]
fn s6_clock_a_clock_behind_the_newest_sync_gives_nothing_and_drops_times_of_the_future() {
    let world = World::new();
    world.ripen(NOW, &['p', 'e']);
    world.plant_record(|file| {
        file.gc.get_mut(&key('e')).unwrap().as_object_mut().unwrap().remove("ripeAt");
    });
    let mut body = world.body('o', &['h'], &[], world.tree);
    body["createdAt"] = json!(NOW);
    world.put_root('o', &body);
    let reply = world.sync(NOW - 3 * DAY);
    assert_eq!((reply.stop, reply.packs.deleted), (Some("clock"), 0));
    assert!(!world.ages().contains_key(&key('p')), "found at a time later than now");
    assert!(world.ages().contains_key(&key('e')));
    assert_eq!(world.ages()["lastCount"], json!(NOW - DAY));
}

#[test]
fn s6_clock_a_time_in_the_future_starts_anew_after_the_correction() {
    // A clock that ran ahead for one Sync, and a finding made at a later time.
    for ahead in [false, true] {
        let world = World::new();
        let now = if ahead {
            world.sync(day(0));
            world.sync(day(30));
            day(1)
        } else {
            world.ripen(day(5), &['p']);
            NOW
        };
        assert_eq!(world.sync(now).packs.deleted, 0, "ahead: {ahead}");
        let sizes = world.sizes('p');
        assert_eq!(world.ages()[&key('p')], json!({ "firstSeen": now, "sizes": sizes }), "ahead: {ahead}");
        assert_eq!(world.ages()["lastCount"], json!(now));
    }
}

// ---------------------------------------------------------------- S6-AGE-FAIL, S6-AGE-RESET

#[test]
fn s6_age_fail_a_push_that_fails_at_its_first_pack_still_stores_the_finding() {
    let world = World::new();
    let mut lease = world.looked(NOW);
    run_begin(&mut lease, &RealOps, id('c').as_str(), None, NOW).expect("a begin");
    let tmp = world.rig.folder_dir.join("tmp");
    let _ = fs::remove_dir_all(&tmp);
    fs::write(tmp, b"a file").unwrap();
    let plain = b"the first object of the push";
    let oid = {
        let keys = lease.session().obj_keys().unwrap();
        oid_of(keys.id, 1, plain)
    };
    let mut frame = vec![1u8];
    frame.extend_from_slice(oid.as_bytes());
    frame.extend_from_slice(&(plain.len() as u64).to_le_bytes());
    frame.extend_from_slice(plain);
    assert!(run_put_objects(&mut lease, &RealOps, &frame).is_err());
    world.close(lease);
    assert_eq!(world.ages()[&key('p')]["firstSeen"], json!(NOW));
}

#[test]
fn s6_age_reset_a_root_nobody_can_read_starts_the_wait_of_every_whole_pack_again() {
    for damaged_root in [true, false] {
        let world = World::new();
        world.sync(day(0));
        world.sync(day(7));
        assert_eq!(world.ages()[&key('e')]["ripeAt"], json!(day(7)));
        let late = [ObjName::Pack(id('s')), ObjName::PackIndex(id('s'))].map(|name| {
            let path = world.path(&name);
            let bytes = fs::read(&path).unwrap();
            (path, bytes)
        });
        if damaged_root {
            put(world.path(&ObjName::Root(id('o'))), b"not a root");
        } else {
            remove_pack(&world, 's');
            world.root('o', &['h'], &[], world.tree_p);
        }
        assert_eq!(world.sync(day(8)).packs.deleted, 0, "damaged root: {damaged_root}");
        assert!(!world.ages().contains_key(&key('p')) && !world.ages().contains_key(&key('e')), "damaged root: {damaged_root}");
        // The root is moved away, or its tree pack arrives.
        if damaged_root {
            fs::remove_file(world.path(&ObjName::Root(id('o')))).unwrap();
        } else {
            for (path, bytes) in late {
                put(path, &bytes);
            }
        }
        assert_eq!(world.sync(day(9)).packs.deleted, 0, "damaged root: {damaged_root}");
        assert_eq!(world.pack_there('e'), (true, true), "damaged root: {damaged_root}");
    }
}

// ---------------------------------------------------------------- S6-LATE-TREE, S6-INFLIGHT

#[test]
fn s6_late_tree_a_leaf_of_a_root_whose_tree_never_came_waits_from_the_pruning() {
    let world = World::new();
    remove_pack(&world, 's');
    world.root('o', &['h'], &[], world.tree_p);
    for n in [0, 7, 8] {
        assert_eq!(world.sync(day(n)).stop, Some("incomplete"), "day {n}");
    }
    world.root('h', &[], &['o'], world.tree);
    assert_eq!(world.sync(day(9)).retention.deleted, 1);
    assert_eq!(world.pack_there('p'), (true, true));
    for n in [10, 17] {
        world.sync(day(n));
        assert_eq!(world.pack_there('p'), (true, true), "day {n}");
    }
    world.sync(day(18));
    assert_eq!(world.pack_there('p'), (false, false));
}

#[test]
fn s6_inflight_packs_without_a_root_stay_until_they_are_due() {
    let world = World::new();
    world.add_pack('r', 1, b"the pack of another PC, its root not here yet");
    for n in [0, 6, 7] {
        world.sync(day(n));
        assert_eq!(world.pack_there('r'), (true, true), "day {n}");
    }
}

#[test]
fn s6_inflight_a_root_that_dedupes_against_a_pruned_one_keeps_the_pack() {
    let world = World::new();
    world.root('a', &[], &[], world.tree_p);
    world.root('c', &['a'], &[], world.tree);
    world.root('d', &['c', 'a'], &[], world.tree);
    world.root('h', &['d', 'c', 'a'], &[], world.tree);
    assert_eq!(world.sync(day(0)).retention.deleted, 1);
    world.sync(day(1));
    assert!(world.ages().contains_key(&key('p')));
    // The other PC's root, made against `a`, arrives.
    world.root('o', &['h'], &[], world.tree_p);
    for n in [3, 8, 9] {
        world.sync(day(n));
        assert_eq!(world.pack_there('p'), (true, true), "day {n}");
    }
    assert!(!world.ages().contains_key(&key('p')));
}

// ---------------------------------------------------------------- S6-HALVES, S6-LEAFGAP

#[test]
fn s6_halves_every_half_kind_goes_when_all_is_there_and_stays_while_anything_is_missing() {
    for half in HALVES {
        for missing in ["nothing", "unit", "asset", "side"] {
            let world = World::new();
            let files = make_half(&world, 'r', half);
            world.sync(day(0));
            world.sync(day(7));
            match missing {
                "unit" => world.root('o', &['h'], &[], absent_oid()),
                "asset" => missing_asset(&world),
                "side" => {
                    let mut body = world.body('o', &['h'], &[], world.tree);
                    body["side"] = json!({ "meta": absent_oid().to_text() });
                    world.put_root('o', &body);
                }
                _ => {}
            }
            let reply = world.sync(day(8));
            let gone = missing == "nothing";
            assert_eq!(reply.halves.deleted, u64::from(gone), "{half:?}, {missing}");
            assert!(files.iter().all(|path| path.exists() != gone), "{half:?}, {missing}");
        }
    }
}

#[test]
fn s6_leafgap_a_missing_asset_holds_half_files_and_not_whole_packs() {
    for unit in [false, true] {
        let world = World::new();
        let files = make_half(&world, 'r', Half::LoneRtp);
        world.sync(day(0));
        world.sync(day(7));
        if unit {
            world.root('o', &['h'], &[], absent_oid());
        } else {
            missing_asset(&world);
        }
        let reply = world.sync(day(8));
        assert!(files[0].exists(), "unit: {unit}");
        assert_eq!(reply.halves.deleted, 0, "unit: {unit}");
        // `p`, `e` and `s` are unused; a missing unit holds them too.
        assert_eq!(reply.packs.deleted, if unit { 0 } else { 3 }, "unit: {unit}");
        let gaps: Vec<_> = reply.gaps.iter().map(|gap| (gap.snap_id.as_str(), gap.device.as_str(), gap.created_at, gap.count)).collect();
        assert_eq!(gaps, [(id('o').as_str(), "PC", 1, 1)], "unit: {unit}");
    }
}

// ---------------------------------------------------------------- S6-ARRIVING, S6-INDEX-OLD

#[test]
fn s6_arriving_a_young_half_file_or_temp_stops_and_a_ripe_one_does_not() {
    for half in HALVES {
        let world = World::new();
        make_half(&world, 'r', half);
        let young = if matches!(half, Half::LoneRtp) { None } else { Some("arriving") };
        assert_eq!(world.sync(day(0)).stop, young, "{half:?}");
        assert_eq!(world.sync(day(7)).stop, None, "{half:?}: ripe");
    }
    let world = World::new();
    temp_of_another_pc(&world);
    assert_eq!(world.sync(day(0)).stop, Some("arriving"));
    assert_eq!(world.sync(day(7)).stop, None);
}

#[test]
fn s6_index_old_a_ripe_damaged_index_stops_only_while_something_is_missing() {
    let world = World::new();
    damaged_index(&world, 'r');
    assert_eq!(world.sync(day(0)).stop, Some("damaged-index"));
    assert_eq!(world.sync(day(7)).stop, None);
    missing_asset(&world);
    assert_eq!(world.sync(day(8)).stop, Some("damaged-index"));
}

// ---------------------------------------------------------------- S6-MARK-FAIL, S6-RULES

#[test]
fn s6_mark_fail_an_unreadable_or_later_tree_takes_the_age_of_a_whole_pack() {
    // A tree object that fails to open.
    let world = World::new();
    world.ripen(NOW, &['p']);
    let path = world.path(&ObjName::Pack(id('t')));
    let mut bytes = fs::read(&path).unwrap();
    let middle = bytes.len() / 2;
    bytes[middle] ^= 1;
    fs::write(path, bytes).unwrap();
    let reply = world.sync(NOW);
    assert_eq!((reply.stop, reply.packs.deleted), (Some("incomplete"), 0));
    assert!(!world.ages().contains_key(&key('p')));

    // A tree of a later codec.
    let world = World::new();
    world.ripen(NOW, &['p']);
    let mut later = frame("{}");
    later[6] = 1;
    let tree = world.add_pack('q', 2, &later);
    world.root('o', &['h'], &[], tree);
    let reply = world.sync(NOW);
    assert_eq!((reply.stop, reply.retention.stop, reply.packs.deleted), (Some("newer"), Some("newer"), 0));
    assert!(!world.ages().contains_key(&key('p')));
}

#[test]
fn s6_rules_a_higher_or_unreadable_number_stops_the_sweep_and_a_lower_one_does_not() {
    for (number, stops) in [
        (None, false),
        (Some(json!(0)), false),
        (Some(json!(1)), false),
        (Some(json!(2)), true),
        (Some(json!("two")), true),
        (Some(json!(-1)), true),
        (Some(json!(1.5)), true),
    ] {
        let world = World::new();
        world.ripen(NOW, &['p']);
        let mut body = world.body('h', &[], &[], world.tree);
        match &number {
            Some(number) => body["max"]["deleteRules"] = number.clone(),
            None => {
                body["max"].as_object_mut().unwrap().remove("deleteRules");
            }
        }
        world.put_root('h', &body);
        let reply = world.sync(NOW);
        assert_eq!(reply.stop, stops.then_some("delete-rules"), "{number:?}");
        assert_eq!(reply.packs.deleted, u64::from(!stops), "{number:?}");
        assert_eq!(world.ages().is_empty(), stops, "{number:?}");
    }
}

#[test]
fn s6_rules_a_rejected_root_still_asks_and_pull_and_push_still_run() {
    let world = World::new();
    world.ripen(NOW, &['p']);
    let mut body = world.body('o', &['h'], &[], world.tree);
    body["max"]["deleteRules"] = json!(2);
    body.as_object_mut().unwrap().remove("writer");
    world.put_root('o', &body);
    assert_eq!(world.sync(NOW).stop, Some("delete-rules"));

    for pull in [false, true] {
        let world = World::new();
        let mut body = world.body('h', &[], &[], world.tree);
        body["max"]["deleteRules"] = json!(2);
        world.put_root('h', &body);
        let mut lease = world.viewed(NOW);
        if pull {
            run_pull_begin(&mut lease, &RealOps, &begin_body('t'), NOW).expect("a pull runs");
        } else {
            run_begin(&mut lease, &RealOps, id('c').as_str(), None, NOW).expect("a push runs");
        }
    }
}

// ---------------------------------------------------------------- S6-RECCAP

#[test]
fn s6_reccap_a_pull_at_the_record_bound_goes_on_and_loses_only_the_ages() {
    let rig = ds(4);
    let mut lease = viewed(&rig);
    let mut entries = 0;
    let edited = lease.session_mut().edit_base(&RealOps, |file| {
        for n in 0..9_000 {
            file.gc.insert(format!("pack:{n:0>26}"), json!({ "firstSeen": NOW, "sizes": [100, 50] }));
        }
        file.gc.insert("lastCount".to_owned(), json!(NOW));
        file.bad.insert("loc".to_owned(), json!(["x"]));
        file.seen.insert("rts:a".to_owned(), json!({ "firstSeen": 1, "sightings": 2 }));
        let entry = |index: usize| Replacing {
            reference: format!("assets/{index:0>1000}"),
            kind: RefKind::Asset,
            pre_oid: None,
            target_oid: "tgt".into(),
            failed: 0,
        };
        let entry_len = serde_json::to_vec(&entry(0)).unwrap().len() + 1;
        entries = (BASE_READ_CAP - serde_json::to_vec(&*file).unwrap().len() - 100) / entry_len;
        for index in 0..entries {
            file.add_replacing(entry(index)).unwrap();
        }
    });
    assert!(edited);
    let (bad, seen) = {
        let file = match lease.session_mut().load_base(&RealOps) {
            crate::sync_folder::base::BaseState::Ok(file) => file,
            other => panic!("{other:?}"),
        };
        (file.bad.clone(), file.seen.clone())
    };
    for i in 0..2 {
        let body = replacing_body(&format!("assets/z{i:0>1000}"), None, "tgt");
        run_pull_add_replacing(&mut lease, &RealOps, &body).expect("the step writes");
    }
    drop(lease);
    let written = record(&rig);
    assert!(written.gc.is_empty());
    assert_eq!((written.bad, written.seen), (bad, seen));
    assert_eq!(written.pending.unwrap().replacing.unwrap().len(), entries + 2);
}

// ---------------------------------------------------------------- S6-RULES-AGE

#[test]
fn s6_rules_age_a_sync_under_newer_delete_rules_empties_the_ages_for_good() {
    for (label, number, rejected) in [("higher", json!(2), false), ("malformed", json!("two"), false), ("rejected", json!(2), true)] {
        let world = World::new();
        world.ripen(NOW, &['p']);
        let mut body = world.body('o', &['h'], &[], world.tree);
        body["max"]["deleteRules"] = number;
        if rejected {
            body.as_object_mut().unwrap().remove("writer");
        }
        world.put_root('o', &body);
        // Killed directly after the first look: the loss is on disk already.
        drop(world.looked(NOW));
        assert!(world.ages().is_empty(), "{label}");
        fs::remove_file(world.path(&ObjName::Root(id('o')))).unwrap();
        assert_eq!(world.sync(NOW + DAY).packs.deleted, 0, "{label}");
        assert_eq!(world.pack_there('p'), (true, true), "{label}");
    }

    // The root arrives after the first look, ahead of this PC's clock too.
    let world = World::new();
    world.ripen(NOW, &['p']);
    let mut body = world.body('o', &['h'], &[], world.tree);
    body["max"]["deleteRules"] = json!(2);
    body["createdAt"] = json!(NOW + DAY);
    let bytes = world.sealed('o', &body);
    let mut lease = world.looked(NOW);
    fs::write(world.path(&ObjName::Root(id('o'))), bytes).unwrap();
    assert_eq!(sweep(&mut lease, NOW).stop, Some("delete-rules"));
    assert!(world.ages().is_empty(), "lastCount is gone too");
}


#[test]
fn s6_rules_age_eight_days_under_newer_rules_leave_nothing_due() {
    let world = World::new();
    world.ripen(NOW, &['p']);
    let mut body = world.body('o', &['h'], &[], world.tree);
    body["max"]["deleteRules"] = json!(2);
    world.put_root('o', &body);
    for n in 0..8 {
        assert_eq!(world.sync(day(n)).stop, Some("delete-rules"), "day {n}");
    }
    fs::remove_file(world.path(&ObjName::Root(id('o')))).unwrap();
    assert_eq!(world.sync(day(8)).packs.deleted, 0);
    assert_eq!(world.pack_there('p'), (true, true));
    let sizes = world.sizes('p');
    assert_eq!(world.ages()[&key('p')], json!({ "firstSeen": day(8), "sizes": sizes }));
}

#[test]
fn s6_rules_age_every_kind_of_age_starts_anew_after_one_sight_of_newer_rules() {
    for second in [false, true] {
        let world = if second { folder_two() } else { folder_one().0 };
        let mut body = world.body('n', &['h'], &[], world.tree);
        body["max"]["deleteRules"] = json!(2);
        world.put_root('n', &body);
        world.sync(day(8));
        assert!(world.ages().is_empty(), "folder two: {second}");
        fs::remove_file(world.path(&ObjName::Root(id('n')))).unwrap();
        let reply = world.sync(day(9));
        assert_eq!((reply.packs.deleted, reply.halves.deleted, reply.temps.deleted), (0, 0, 0));
        let ages = world.ages();
        assert!(ages.len() > 1, "folder two: {second}");
        for (name, age) in ages.iter().filter(|(name, _)| *name != "lastCount") {
            assert_eq!(age["firstSeen"], json!(day(9)), "{name}");
            assert!(age.get("ripeAt").is_none(), "{name}");
        }
    }
}

#[test]
fn s6_rules_age_a_root_ahead_of_the_clock_seen_by_a_walk_that_ends_early_takes_all() {
    let world = World::new();
    world.ripen(NOW, &['p']);
    let mut body = world.body('o', &['h'], &[], world.tree);
    body["max"]["deleteRules"] = json!(2);
    body["createdAt"] = json!(NOW + DAY);
    world.put_root('o', &body);
    let mut lease = world.viewed(NOW);
    fs::remove_file(world.path(&ObjName::Pack(id('b')))).unwrap();
    run_recover_at(&mut lease, &RealOps, NOW).expect("recover");
    assert!(world.ages().is_empty(), "lastCount too, before any close");
}

// ---------------------------------------------------------------- S6-LOSS

#[test]
fn s6_loss_is_on_disk_before_the_first_unlink() {
    let world = two_due();
    let mut lease = world.looked(NOW);
    remove_pack(&world, 'e');
    let record = world.rig.base_path();
    let lost = key('e');
    UNLINK_HOOK.with(|hook| {
        *hook.borrow_mut() = Some(Box::new(move |_: &ObjName| {
            let file: Value = serde_json::from_slice(&fs::read(&record).unwrap()).unwrap();
            assert!(file["gc"].get(&lost).is_none(), "the age is still on disk");
            true
        }));
    });
    let reply = sweep(&mut lease, NOW);
    assert_eq!((reply.retention.deleted, reply.packs.deleted), (1, 1));
}

#[test]
fn s6_loss_after_a_failed_write_in_the_first_look_nothing_is_unlinked() {
    let world = two_due();
    let ops = FaultOps::new();
    remove_pack(&world, 'e');
    let mut lease = world.viewed(NOW);
    ops.fail_writes();
    run_recover_at(&mut lease, &ops, NOW).expect("the Sync goes on");
    ops.heal();
    lease.session_mut().set_published(Some(id('h')));
    let unlinks = watch(Vec::new());
    let reply = run_sweep(&mut lease, &ops, NOW).expect("sweep");
    assert_eq!((reply.stop, reply.retention.stop), (Some("io"), Some("io")), "a later success does not lift it");
    assert!(unlinks.borrow().is_empty());
    world.close(lease);
    assert!(!world.ages().contains_key(&key('e')), "the close wrote the loss");
}

#[test]
fn s6_loss_a_failed_write_in_either_view_of_the_sweep_stops_every_later_unlink() {
    // View 1.
    let world = two_due();
    let ops = FaultOps::new();
    let mut lease = world.looked(NOW);
    remove_pack(&world, 'e');
    ops.fail_writes();
    let unlinks = watch(Vec::new());
    let reply = run_sweep(&mut lease, &ops, NOW).expect("sweep");
    assert_eq!((reply.stop, reply.retention.stop), (Some("io"), Some("io")));
    ops.heal();
    lease.session_mut().flush_base(&ops).expect("a later write succeeds");
    assert_eq!(run_sweep(&mut lease, &ops, NOW).expect("sweep again").stop, Some("io"));
    assert!(unlinks.borrow().is_empty());

    // View 2: the change and the failure come with the unlink of the old root.
    let world = two_due();
    let ops = Arc::new(FaultOps::new());
    let mut lease = world.looked(NOW);
    let failing = Arc::clone(&ops);
    let gone = [world.path(&ObjName::Pack(id('e'))), world.path(&ObjName::PackIndex(id('e')))];
    UNLINK_HOOK.with(|hook| {
        *hook.borrow_mut() = Some(Box::new(move |name: &ObjName| {
            assert!(matches!(name, ObjName::Root(_)), "no file may go after the failed write");
            gone.iter().for_each(|path| fs::remove_file(path).unwrap());
            failing.fail_writes();
            true
        }));
    });
    let reply = run_sweep(&mut lease, &*ops, NOW).expect("sweep");
    assert_eq!((reply.stop, reply.retention.deleted), (Some("io"), 1));
    assert_eq!(world.pack_there('p'), (true, true));
}

#[test]
fn s6_loss_stands_when_the_session_is_killed_or_discarded() {
    for in_use in [false, true] {
        for discard in [false, true] {
            let world = World::new();
            world.ripen(NOW, &['p']);
            world.root('o', &['h'], &[], if in_use { world.tree_p } else { absent_oid() });
            let lease = world.looked(NOW);
            let token = lease.session().token();
            drop(lease);
            if discard {
                world.rig.sessions.close_with(&RealOps, token, true).expect("close");
            }
            fs::remove_file(world.path(&ObjName::Root(id('o')))).unwrap();
            assert_eq!(world.sync(NOW).packs.deleted, 0, "in use: {in_use}, discard: {discard}");
            assert_eq!(world.pack_there('p'), (true, true));
        }
    }
}

#[test]
fn s6_loss_a_standing_cause_costs_no_second_write() {
    for in_use in [false, true] {
        let world = World::new();
        world.ripen(NOW, &['p']);
        world.root('o', &['h'], &[], if in_use { world.tree_p } else { absent_oid() });
        let ops = FaultOps::new();
        for (now, writes) in [(NOW, 1), (NOW + HOUR, 0)] {
            let mut lease = world.viewed(now);
            let before = ops.renames();
            run_recover_at(&mut lease, &ops, now).expect("recover");
            assert_eq!(ops.renames() - before, writes, "in use: {in_use}");
            world.close(lease);
        }
    }
}

#[test]
fn s6_loss_the_close_carries_a_failed_write_when_nothing_else_is_given() {
    let world = World::new();
    world.ripen(NOW, &['p', 'e']);
    let mut body = world.body('o', &['h'], &[], world.tree);
    body["createdAt"] = json!(NOW + DAY);
    world.put_root('o', &body);
    remove_pack(&world, 'e');
    let ops = FaultOps::new();
    let mut lease = world.viewed(NOW);
    ops.fail_writes();
    run_recover_at(&mut lease, &ops, NOW).expect("the Sync goes on");
    ops.heal();
    world.close(lease);
    assert!(!world.ages().contains_key(&key('e')));
}

#[test]
fn s6_loss_an_entry_made_anew_on_the_same_day_is_carried_after_a_failed_write() {
    let world = World::new();
    world.ripen(NOW, &['p']);
    world.plant_record(|file| {
        file.gc.insert(key('p'), json!({ "firstSeen": NOW, "sizes": [1, 1] }));
    });
    let ops = FaultOps::new();
    let mut lease = world.viewed(NOW);
    ops.fail_writes();
    run_recover_at(&mut lease, &ops, NOW).expect("the Sync goes on");
    ops.heal();
    world.close(lease);
    let sizes = world.sizes('p');
    assert_eq!(world.ages()[&key('p')], json!({ "firstSeen": NOW, "sizes": sizes }));
}

#[test]
fn s6_loss_any_failed_record_write_of_the_session_stops_the_sweep() {
    let world = two_due();
    let ops = FaultOps::new();
    let mut lease = world.viewed(NOW);
    ops.fail_writes();
    assert!(lease.session_mut().edit_base(&ops, |_| {}));
    assert!(lease.session_mut().flush_base(&ops).is_err());
    ops.heal();
    run_recover_at(&mut lease, &ops, NOW).expect("recover");
    lease.session_mut().set_published(Some(id('h')));
    let unlinks = watch(Vec::new());
    let reply = run_sweep(&mut lease, &ops, NOW).expect("sweep");
    assert_eq!((reply.stop, reply.retention.stop), (Some("io"), Some("io")));
    assert!(unlinks.borrow().is_empty());
}
