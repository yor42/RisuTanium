//! Check and repair's native half (S6-CHECK-RS, S6-BADFULL and the native half of
//! S6-CHECK-STOPS). The reading rows run on `MemSink`, the begins over the real folder of the
//! sweep's tests. Synthetic data only. `cargo test --lib sync_folder::tests_check` selects them.

use std::cell::Cell;
use std::collections::{BTreeSet, HashSet};
use std::fs;

use serde_json::json;

use super::check::{run_begin as check_begin, run_step, run_step_within, CheckState, CheckStepReply};
use super::envelope::{ObjKeys, SALT_LEN};
use super::gc::tests_sweep::{frame, key, World, DAY, NOW};
use super::gc::VIEW_HOOK;
use super::ids::{oid_of, Id32};
use super::pack::PackWriter;
use super::push::{run_begin, run_repair_begin};
use super::session::{Lease, SessionCode};
use super::sink::{Id26, ObjName, SyncSink};
use super::test_mem_sink::MemSink;
use super::test_util::FaultOps;
use super::tests_envelope::{folder_id, keys, plain_of};
use super::tests_session::id;
use super::view::{build_view, need, read_objects, BadSet, NeedItem, ObjRead, ViewCache, ViewData, BAD_PLACES_CAP};
use crate::durable_write::RealOps;

fn write_pack(sink: &MemSink, k: &ObjKeys, pack: &Id26, plains: &[Vec<u8>]) -> Vec<Id32> {
    let mut writer = PackWriter::new(sink).unwrap();
    let mut oids = Vec::new();
    for plain in plains {
        let oid = oid_of(k.id, 1, plain);
        writer.add_object(k, 1, oid, plain, 64).unwrap();
        oids.push(oid);
    }
    writer.finish(k, pack).unwrap();
    oids
}

fn view(sink: &MemSink, k: &ObjKeys) -> ViewData {
    build_view(sink, k, &mut ViewCache::default(), &folder_id(), &|| false).expect("a view")
}

/// Flips a byte of the sealed object `oid` in `pack`.
fn damage(sink: &MemSink, view: &ViewData, pack: &Id26, oid: &Id32) {
    let loc = view.locations[oid].iter().find(|loc| loc.pack == *pack).expect("a place");
    let name = ObjName::Pack(pack.clone());
    let mut bytes = sink.get(&name).unwrap();
    bytes[loc.entry.offset as usize + SALT_LEN] ^= 1;
    sink.put_raw(name, &bytes);
}

fn steps(state: &mut CheckState, sink: &MemSink, k: &ObjKeys, bad: &mut BadSet, limit: u64) -> Vec<CheckStepReply> {
    let mut out = Vec::new();
    loop {
        let reply = state.step(sink, k, bad, limit, &|| false).expect("a step");
        let done = reply.done;
        out.push(reply);
        if done {
            return out;
        }
    }
}

fn last(state: &mut CheckState, sink: &MemSink, k: &ObjKeys, bad: &mut BadSet) -> CheckStepReply {
    steps(state, sink, k, bad, u64::MAX).pop().expect("a reply")
}

fn texts(oids: &[Id32]) -> Vec<String> {
    let mut out: Vec<String> = oids.iter().map(|oid| oid.to_text()).collect();
    out.sort_unstable();
    out
}

fn set(oids: &[Id32]) -> HashSet<Id32> {
    oids.iter().copied().collect()
}

/// An oid that no pack holds, one per number.
fn made_oid(n: u32) -> Id32 {
    let mut bytes = [0u8; 32];
    bytes[..4].copy_from_slice(&n.to_le_bytes());
    Id32(bytes)
}

// ---------------------------------------------------------------- S6-CHECK-RS, the reading

#[test]
fn s6_check_rs_every_location_is_read_and_a_damaged_second_one_is_found() {
    let ks = keys();
    let k = ks.obj();
    let sink = MemSink::new();
    let shared = plain_of(10, 1);
    let oids = write_pack(&sink, &k, &id('a'), &[shared.clone()]);
    write_pack(&sink, &k, &id('b'), &[shared]);
    let seen = view(&sink, &k);
    damage(&sink, &seen, &id('b'), &oids[0]);
    let mut bad = BadSet::default();
    let mut state = CheckState::new(&seen, &set(&oids), &bad);
    let reply = last(&mut state, &sink, &k, &mut bad);
    assert!(bad.contains(&id('b'), &oids[0]) && !bad.contains(&id('a'), &oids[0]));
    assert_eq!((reply.checked, reply.damaged.len(), reply.missing.len()), (1, 0, 0), "one place reads well");
}

#[test]
fn s6_check_rs_a_known_place_that_reads_well_is_cleared_and_one_that_is_not_in_use_is_checked_and_kept() {
    let ks = keys();
    let k = ks.obj();
    let sink = MemSink::new();
    let oids = write_pack(&sink, &k, &id('a'), &[plain_of(10, 1), plain_of(10, 2), plain_of(10, 3)]);
    let seen = view(&sink, &k);
    let [used, dead, unlisted] = [oids[0], oids[1], oids[2]];
    damage(&sink, &seen, &id('a'), &dead);
    let mut bad = BadSet::default();
    bad.add(&id('a'), used);
    bad.add(&id('a'), dead);
    let mut state = CheckState::new(&seen, &set(&[used]), &bad);
    assert_eq!(state.objects(), 2, "the place in use and the known places, not {unlisted:?}");
    let reply = last(&mut state, &sink, &k, &mut bad);
    assert!(!bad.contains(&id('a'), &used), "a place that reads well is cleared");
    assert!(bad.contains(&id('a'), &dead), "a place that still fails stays, in use or not");
    assert_eq!(reply.damaged, texts(&[dead]));
}

#[test]
fn s6_check_rs_an_object_in_use_with_no_place_is_missing() {
    let ks = keys();
    let k = ks.obj();
    let sink = MemSink::new();
    let oids = write_pack(&sink, &k, &id('a'), &[plain_of(10, 1)]);
    let seen = view(&sink, &k);
    let gone = made_oid(1);
    let mut bad = BadSet::default();
    let mut state = CheckState::new(&seen, &set(&[oids[0], gone]), &bad);
    let reply = last(&mut state, &sink, &k, &mut bad);
    assert_eq!((state.objects(), reply.checked), (2, 2));
    assert_eq!((reply.missing, reply.damaged.len()), (texts(&[gone]), 0));
}

#[test]
fn s6_check_rs_a_locked_or_vanished_pack_is_unchecked_and_its_part_of_bad_stays() {
    for row in ["locked", "vanished"] {
        let ks = keys();
        let k = ks.obj();
        let sink = MemSink::new();
        let a = write_pack(&sink, &k, &id('a'), &[plain_of(10, 1), plain_of(10, 2)]);
        let b = write_pack(&sink, &k, &id('b'), &[plain_of(10, 3)]);
        let seen = view(&sink, &k);
        let mut bad = BadSet::default();
        bad.add(&id('a'), a[1]);
        let mut state = CheckState::new(&seen, &set(&[a[0], a[1], b[0]]), &bad);
        let name = ObjName::Pack(id('a'));
        let before = sink.read_lens(&name).len();
        if row == "locked" {
            sink.lock_file(name.clone());
        } else {
            let size = sink.get(&name).unwrap().len() as u64;
            sink.delete_if_size(&name, size).unwrap();
        }
        let reply = last(&mut state, &sink, &k, &mut bad);
        assert_eq!((reply.unchecked, reply.damaged.len(), reply.missing.len(), reply.checked), (texts(&a), 0, 0, 1), "{row}");
        assert!(bad.contains(&id('a'), &a[1]) && !bad.contains(&id('a'), &a[0]), "{row}");
        assert_eq!(sink.read_lens(&name).len(), before + 1, "{row}: the rest of the pack is skipped");
    }
}

#[test]
fn s6_check_rs_a_folder_that_cannot_be_listed_either_is_io() {
    let ks = keys();
    let k = ks.obj();
    let sink = MemSink::new();
    let a = write_pack(&sink, &k, &id('a'), &[plain_of(10, 1)]);
    let seen = view(&sink, &k);
    let mut bad = BadSet::default();
    let mut state = CheckState::new(&seen, &set(&a), &bad);
    sink.lock_file(ObjName::Pack(id('a')));
    sink.refuse_list(true);
    assert_eq!(state.step(&sink, &k, &mut bad, u64::MAX, &|| false).map(|_| ()), Err(SessionCode::Io));
}

#[test]
fn s6_check_rs_a_step_stays_within_its_bytes_and_does_at_least_one_place() {
    let ks = keys();
    let k = ks.obj();
    let sink = MemSink::new();
    let a = write_pack(&sink, &k, &id('a'), &[plain_of(10, 1), plain_of(10, 2), plain_of(10, 3)]);
    let seen = view(&sink, &k);
    let each = seen.locations[&a[0]][0].entry.len;
    for (limit, count) in [(2 * each, 2), (1, 3), (3 * each, 1)] {
        let mut bad = BadSet::default();
        let mut state = CheckState::new(&seen, &set(&a), &bad);
        let total = state.bytes();
        assert_eq!(total, 3 * each);
        let replies = steps(&mut state, &sink, &k, &mut bad, limit);
        assert_eq!(replies.len(), count, "limit {limit}");
        assert!(replies.iter().all(|reply| reply.bytes <= limit.max(each)));
        assert_eq!(replies.iter().map(|reply| reply.bytes).sum::<u64>(), total);
    }
}

#[test]
fn s6_check_rs_holds_one_chunk_at_a_time_never_a_pack() {
    let ks = keys();
    let k = ks.obj();
    let sink = MemSink::new();
    let a = write_pack(&sink, &k, &id('a'), &[plain_of(1000, 1), plain_of(1000, 2)]);
    let seen = view(&sink, &k);
    let name = ObjName::Pack(id('a'));
    let before = sink.read_lens(&name).len();
    let mut bad = BadSet::default();
    last(&mut CheckState::new(&seen, &set(&a), &bad), &sink, &k, &mut bad);
    let lens = sink.read_lens(&name)[before..].to_vec();
    assert!(lens.len() > 30 && lens.iter().all(|len| *len <= 64 + 16), "{lens:?}");
}

#[test]
fn s6_check_rs_a_revoked_session_stops_between_two_places() {
    let ks = keys();
    let k = ks.obj();
    let sink = MemSink::new();
    let a = write_pack(&sink, &k, &id('a'), &[plain_of(10, 1)]);
    let b = write_pack(&sink, &k, &id('b'), &[plain_of(10, 2)]);
    let seen = view(&sink, &k);
    let mut bad = BadSet::default();
    let mut state = CheckState::new(&seen, &set(&[a[0], b[0]]), &bad);
    let name = ObjName::Pack(id('b'));
    let before = sink.read_lens(&name).len();
    // One poll before the first place and one before its only chunk.
    let polls = Cell::new(0);
    let revoked = || {
        polls.set(polls.get() + 1);
        polls.get() > 2
    };
    assert_eq!(state.step(&sink, &k, &mut bad, u64::MAX, &revoked).map(|_| ()), Err(SessionCode::SessionGone));
    assert_eq!(sink.read_lens(&name).len(), before, "the second place is not read");
}

// ---------------------------------------------------------------- S6-BADFULL

#[test]
fn s6_badfull_past_the_bound_every_pack_with_an_entry_is_wholly_bad_and_counting_starts_again() {
    let [a, b, c] = [id('a'), id('b'), id('c')];
    let mut bad = BadSet::default();
    let half = BAD_PLACES_CAP as u32 / 2;
    for n in 0..half + 1 {
        bad.add(&a, made_oid(n));
    }
    for n in 0..half - 1 {
        bad.add(&b, made_oid(n));
    }
    let other = made_oid(1_000_000);
    assert!(!bad.contains(&a, &other) && !bad.contains(&b, &other), "at the bound every place is single");
    assert!(bad.add(&b, made_oid(half)), "the add past the bound is new");
    assert!(bad.contains(&a, &other) && bad.contains(&b, &other), "and nothing was dropped");
    let map = bad.to_map();
    assert_eq!(map, *json!({ a.as_str(): ["*"], b.as_str(): ["*"] }).as_object().unwrap());
    assert_eq!(BadSet::from_map(&map), bad);

    for n in 0..BAD_PLACES_CAP as u32 {
        bad.add(&c, made_oid(n));
    }
    assert!(!bad.contains(&c, &other), "a new count");
    bad.add(&c, made_oid(BAD_PLACES_CAP as u32));
    assert!(bad.contains(&c, &other));
}

#[test]
fn s6_badfull_a_record_over_the_bound_reads_as_it_stands() {
    let listed: Vec<String> = (0..BAD_PLACES_CAP as u32 + 1).map(|n| made_oid(n).to_text()).collect();
    let map = json!({ id('a').as_str(): listed }).as_object().unwrap().clone();
    let bad = BadSet::from_map(&map);
    assert!(bad.contains(&id('a'), &made_oid(BAD_PLACES_CAP as u32)) && !bad.contains(&id('a'), &made_oid(1_000_000)));
}

#[test]
fn s6_badfull_a_whole_pack_mark_is_lifted_only_when_every_place_was_checked() {
    let mut bad = BadSet::from_map(json!({ id('a').as_str(): ["*"] }).as_object().unwrap());
    bad.checked(&id('a'), &[made_oid(1)], &[], false);
    assert!(bad.contains(&id('a'), &made_oid(1)), "a place that was not checked keeps what it had");
    bad.checked(&id('a'), &[made_oid(1)], &[made_oid(2)], true);
    assert!(!bad.contains(&id('a'), &made_oid(1)) && bad.contains(&id('a'), &made_oid(2)));
}

#[test]
fn s6_badfull_need_asks_for_everything_reads_still_work_and_the_lists_name_only_what_failed() {
    let ks = keys();
    let k = ks.obj();
    let sink = MemSink::new();
    let a = write_pack(&sink, &k, &id('a'), &[plain_of(10, 1), plain_of(10, 2), plain_of(10, 3)]);
    let b = write_pack(&sink, &k, &id('b'), &[plain_of(10, 4), plain_of(10, 5)]);
    let all: Vec<Id32> = a.iter().chain(&b).copied().collect();
    let seen = view(&sink, &k);
    let mut bad = BadSet::default();
    for n in 0..BAD_PLACES_CAP as u32 / 2 + 1 {
        bad.add(&id('a'), made_oid(n));
        bad.add(&id('b'), made_oid(n));
    }
    let items: Vec<NeedItem> = all.iter().map(|oid| NeedItem { oid: *oid, in_r: true }).collect();
    assert_eq!(need(&seen, &bad, &BTreeSet::new(), &items), vec![true; all.len()]);
    let reads = read_objects(&sink, &k, &seen, &mut bad, &all, &|| false).unwrap();
    assert!(reads.iter().all(|read| matches!(read, ObjRead::Ok { .. })), "a wholly bad place is tried, last");

    damage(&sink, &seen, &id('a'), &a[1]);
    let mut state = CheckState::new(&seen, &HashSet::new(), &bad);
    assert_eq!(state.objects(), all.len() as u64, "all places of a wholly bad pack");
    let reply = last(&mut state, &sink, &k, &mut bad);
    assert_eq!((reply.damaged, reply.missing.len(), reply.unchecked.len()), (texts(&[a[1]]), 0, 0));
    assert_eq!(bad.to_map(), *json!({ id('a').as_str(): [a[1].to_text()] }).as_object().unwrap());
}

#[test]
fn s6_badfull_the_delete_gate_sees_the_gaps_and_the_record_still_writes() {
    let world = World::new();
    world.plant_record(|file| {
        file.bad.insert(id('k').as_str().to_owned(), json!(["*"]));
    });
    assert!(!world.sync(NOW).gaps.is_empty(), "the head names a leaf of the wholly bad pack");

    let mut bad = BadSet::default();
    for n in 0..BAD_PLACES_CAP as u32 {
        bad.add(&id(['a', 'b', 'c', 'd'][n as usize % 4]), made_oid(n));
    }
    let map = bad.to_map();
    assert!(serde_json::to_vec(&map).unwrap().len() < 128 * 1024);
    world.plant_record(|file| file.bad = map.clone());
    assert_eq!(world.record().bad, map);
}

// ---------------------------------------------------------------- the begin over a real folder

/// A session that has taken no view, as the page's Check opens one.
fn session(world: &World) -> Lease<'_> {
    world.rig.sessions.revoke_on_reload();
    let token = world.rig.open().expect("open").token;
    world.rig.sessions.lease(token).unwrap()
}

fn finish(lease: &mut Lease<'_>) -> CheckStepReply {
    loop {
        let reply = run_step(lease, &RealOps).expect("a step");
        if reply.done {
            return reply;
        }
    }
}

#[test]
fn s6_check_rs_the_begin_takes_ages_on_disk_and_gives_none() {
    let world = World::new();
    world.ripen(NOW, &['k', 'p']);
    let kept = world.ages()[&key('p')].clone();
    let mut lease = session(&world);
    let reply = check_begin(&mut lease, &RealOps, NOW).expect("a begin");
    let ages = world.ages();
    assert!(!ages.contains_key(&key('k')), "the age of a pack in use is off the disk before the answer");
    assert_eq!(ages.len(), 2, "no entry is made: {ages:?}");
    assert_eq!((&ages[&key('p')], &ages["lastCount"]), (&kept, &json!(NOW - DAY)));
    // The head's tree, the bucket, the leaf in use and the id the tree holds as a name.
    assert_eq!((reply.stop, reply.objects, reply.incomplete), (None, 4, false));
    assert!(reply.bytes > 0);
    let done = finish(&mut lease);
    assert_eq!((done.checked, done.damaged.len(), done.missing.len()), (4, 0, 1));
    assert_eq!(run_step(&mut lease, &RealOps).map(|_| ()), Err(SessionCode::Order), "the list is done with");
    world.close(lease);
    assert_eq!(world.ages(), ages, "and the close gives nothing either");
}

#[test]
fn s6_check_rs_a_step_keeps_what_failed_in_the_record() {
    let world = World::new();
    let mut lease = world.viewed(NOW);
    let loc = lease
        .session()
        .run_view()
        .data()
        .unwrap()
        .locations
        .values()
        .flatten()
        .find(|loc| loc.pack == id('k'))
        .expect("the leaf")
        .clone();
    let path = world.path(&ObjName::Pack(id('k')));
    let mut bytes = fs::read(&path).unwrap();
    bytes[loc.entry.offset as usize + SALT_LEN] ^= 1;
    fs::write(&path, bytes).unwrap();
    check_begin(&mut lease, &RealOps, NOW).expect("a begin");
    let reply = run_step_within(&mut lease, &RealOps, u64::MAX).expect("a step");
    assert_eq!((reply.done, reply.damaged), (true, texts(&[loc.entry.oid])));
    world.close(lease);
    assert_eq!(world.record().bad[id('k').as_str()], json!([loc.entry.oid.to_text()]));
}

#[test]
fn s6_check_rs_runs_while_a_push_and_a_choice_are_pending_and_no_base_is_recorded() {
    let world = World::new();
    let mut lease = world.viewed(NOW);
    run_begin(&mut lease, &RealOps, id('c').as_str(), None, NOW).expect("a push begin");
    world.close(lease);
    world.plant_record(|file| {
        file.base = None;
        file.pending.as_mut().expect("a pending push").choice = Some(json!({ "snapId": id('o').as_str(), "kept": id('h').as_str() }));
    });
    let before = world.record().pending;
    let mut lease = session(&world);
    assert_eq!(check_begin(&mut lease, &RealOps, NOW).expect("a begin").stop, None);
    finish(&mut lease);
    world.close(lease);
    assert_eq!(world.record().pending, before);
}

#[test]
fn s6_check_a_begin_of_a_push_or_repair_drops_the_list() {
    for row in ["push", "repair"] {
        let world = World::new();
        let mut lease = world.viewed(NOW);
        check_begin(&mut lease, &RealOps, NOW).expect("a begin");
        if row == "push" {
            run_begin(&mut lease, &RealOps, id('c').as_str(), None, NOW).expect("a push begin");
        } else {
            run_repair_begin(&mut lease, &RealOps).expect("a repair begin");
        }
        assert_eq!(run_step(&mut lease, &RealOps).map(|_| ()), Err(SessionCode::Order), "{row}");
    }
}

#[test]
fn s6_check_without_a_begin_is_out_of_order() {
    let world = World::new();
    assert_eq!(run_step(&mut session(&world), &RealOps).map(|_| ()), Err(SessionCode::Order));
}

// ---------------------------------------------------------------- S6-CHECK-STOPS, the native half

#[test]
fn s6_check_stops_a_higher_max_and_a_marker_copy_stop_the_begin_and_nothing_more_is_written() {
    for (row, stop) in [("max", "newer"), ("req", "newer"), ("index", "newer"), ("marker", "set-up-twice")] {
        let world = World::new();
        if row == "max" || row == "req" {
            let mut body = world.body('n', &['h'], &[], world.tree);
            if row == "max" {
                body["max"]["frameFmt"] = json!(2);
            } else {
                body["manifest"]["req"] = json!(["a-later-feature"]);
            }
            world.put_root('n', &body);
        } else if row == "index" {
            // An index of a later format, which the walk itself never meets.
            let path = world.path(&ObjName::PackIndex(id('p')));
            let mut bytes = fs::read(&path).unwrap();
            bytes[4] = 2;
            fs::write(&path, bytes).unwrap();
        } else {
            fs::write(world.rig.folder_dir.join("risutanium-sync (1).json"), b"{}").unwrap();
        }
        let before = fs::read(world.rig.base_path()).unwrap();
        let mut lease = session(&world);
        // An edit that the close would write.
        assert!(lease.session_mut().edit_base(&RealOps, |file| file.run_seq += 1));
        let reply = check_begin(&mut lease, &RealOps, NOW).expect("a begin");
        assert_eq!((reply.stop, reply.objects), (Some(stop), 0), "{row}");
        assert_eq!(run_step(&mut lease, &RealOps).map(|_| ()), Err(SessionCode::Order), "{row}");
        world.close(lease);
        assert_eq!(fs::read(world.rig.base_path()).unwrap(), before, "{row}");
    }
}

#[test]
fn s6_check_stops_at_a_tree_of_a_later_build() {
    let world = World::new();
    let mut later = frame("{}");
    later[6] = 1;
    let tree = world.add_pack('q', 2, &later);
    world.root('o', &['h'], &[], tree);
    let mut lease = session(&world);
    let reply = check_begin(&mut lease, &RealOps, NOW).expect("a begin");
    assert_eq!((reply.stop, reply.objects), (Some("newer"), 0));
    assert!(lease.session().writes_stopped());
    assert_eq!(run_step(&mut lease, &RealOps).map(|_| ()), Err(SessionCode::Order));
}

#[test]
fn s6_check_a_walk_that_ends_early_and_a_loss_that_cannot_be_written_are_io() {
    let world = World::new();
    let tree = world.path(&ObjName::Pack(id('t')));
    VIEW_HOOK.with(|hook| {
        *hook.borrow_mut() = Some(Box::new(move || {
            let _ = fs::remove_file(&tree);
        }));
    });
    let reply = check_begin(&mut session(&world), &RealOps, NOW);
    VIEW_HOOK.with(|hook| *hook.borrow_mut() = None);
    assert_eq!(reply.map(|_| ()), Err(SessionCode::Io));

    let world = World::new();
    world.ripen(NOW, &['k']);
    let ops = FaultOps::new();
    ops.fail_writes();
    assert_eq!(check_begin(&mut session(&world), &ops, NOW).map(|_| ()), Err(SessionCode::Io));
}
