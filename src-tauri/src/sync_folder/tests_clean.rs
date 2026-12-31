//! The confirmed clean-up over a real folder: S6-CLEAN, S6-CLEAN-ALLROOTS, S6-CLEAN-APPLY,
//! S6-STRAY, S6-LOG, and the clean-up halves of S6-USED, S6-ABSENCE, S6-WAIT, S6-LASTCOUNT,
//! S6-NOHEAD, S6-LOSS, S6-RULES, S6-LEAFGAP, S6-INDEX-OLD, S6-LATE-NEWER, S6-MARK-FAIL and
//! S6-FRESH. The folders are those of the sweep's tests; the clock is an argument. Synthetic data
//! only. `cargo test --lib sync_folder::tests_clean` selects them.

use std::fs;
use std::path::PathBuf;

use serde_json::{json, Value};

use super::clean::{run_apply, run_list, ApplyReply, Chosen, Item, ListReply};
use super::gc::tests_sweep::{frame, key, remove_pack, watch, World, DAY, HOUR, NOW};
use super::gc::tests_sweep_age::{
    absent_oid, damaged_index, folder_one, folder_two, make_half, missing_asset, put, Half,
};
use super::gc::VIEW_HOOK;
use super::removed::{Removed, LOG_LIMIT};
use super::session::Lease;
use super::sink::{ObjName, Tag8};
use super::test_util::{FaultOps, Scratch};
use super::tests_session::{folder, id};
use crate::durable_write::RealOps;

fn day(n: u64) -> u64 {
    NOW + n * DAY
}

/// A session that has taken no view, as the page's clean-up opens one.
fn session(world: &World) -> Lease<'_> {
    world.rig.sessions.revoke_on_reload();
    let token = world.rig.open().expect("open").token;
    world.rig.sessions.lease(token).unwrap()
}

fn list_at(world: &World, now: u64) -> ListReply {
    let mut lease = session(world);
    let reply = run_list(&mut lease, &RealOps, now).expect("list");
    world.close(lease);
    reply
}

fn apply_at(world: &World, chosen: &[Chosen], now: u64) -> ApplyReply {
    let mut lease = session(world);
    let reply = run_apply(&mut lease, &RealOps, chosen, now).expect("apply");
    world.close(lease);
    reply
}

fn choose(items: &[Item]) -> Vec<Chosen> {
    items.iter().map(|item| Chosen { kind: item.kind.to_owned(), name: item.name.clone(), size: item.size }).collect()
}

fn pick(kind: &str, name: &str, size: u64) -> Chosen {
    Chosen { kind: kind.to_owned(), name: name.to_owned(), size }
}

fn kinds(reply: &ListReply) -> Vec<(&str, &str)> {
    reply.items.iter().map(|item| (item.kind, item.name.as_str())).collect()
}

fn root_name(c: char) -> String {
    ObjName::Root(id(c)).file_name()
}

fn pack_name(c: char) -> String {
    ObjName::Pack(id(c)).file_name()
}

fn index_name(c: char) -> String {
    ObjName::PackIndex(id(c)).file_name()
}

fn temp_name() -> String {
    ObjName::Temp(Tag8::parse("abcdefgh").unwrap(), id('m')).file_name()
}

fn lists_pack(reply: &ListReply, c: char) -> bool {
    reply.items.iter().any(|item| item.kind == "pack" && item.name == pack_name(c))
}

fn aside(world: &World, name: &str) -> PathBuf {
    world.rig.folder_dir.join("risutanium-set-aside").join(name)
}

/// Writes `name` below the folder and answers its path.
fn stray(world: &World, dir: &str, name: &str, bytes: &[u8]) -> PathBuf {
    let path = dir.split('/').fold(world.rig.folder_dir.clone(), |path, part| path.join(part)).join(name);
    put(path.clone(), bytes);
    path
}

/// Changes the folder between the listing and the reads of the next view.
fn at_the_view(mut change: impl FnMut() + 'static) {
    VIEW_HOOK.with(|hook| *hook.borrow_mut() = Some(Box::new(move || change())));
}

fn no_more_hooks() {
    VIEW_HOOK.with(|hook| *hook.borrow_mut() = None);
}

fn log_path(world: &World) -> PathBuf {
    world.rig.local.join(format!("sync-base-{}-removed.log", folder().as_str()))
}

fn log_lines(world: &World) -> Vec<Value> {
    fs::read_to_string(log_path(world))
        .unwrap()
        .lines()
        .map(|line| serde_json::from_str(line).unwrap())
        .collect()
}

// ---------------------------------------------------------------- S6-CLEAN, S6-WAIT

#[test]
fn s6_clean_list_names_every_due_file_in_the_order_of_the_apply() {
    let (world, _) = folder_one();
    let reply = list_at(&world, day(8));
    assert_eq!((reply.stop, reply.held.len(), reply.gaps.len()), (None, 0, 0));
    assert_eq!(
        kinds(&reply),
        [
            ("stray", "junk.txt"),
            ("half", pack_name('r').as_str()),
            ("temp", temp_name().as_str()),
            ("pack", pack_name('e').as_str()),
            ("pack", pack_name('p').as_str()),
            ("pack", pack_name('s').as_str()),
        ]
    );
    let [rtp, rti] = world.sizes('p');
    let item = &reply.items[4];
    assert_eq!((item.size, item.bytes, item.first_seen, item.why), (rtp, rtp + rti, day(0), None));
    assert_eq!((reply.items[1].size, reply.items[1].bytes), (4, 4));
}

#[test]
fn s6_clean_a_damaged_index_and_a_damaged_root_are_offered_as_moves() {
    let world = folder_two();
    let reply = list_at(&world, day(8));
    assert_eq!(reply.stop, Some("damaged-root"), "it closes only the deletes");
    assert_eq!(kinds(&reply), [("index", index_name('r').as_str()), ("root", root_name('o').as_str())]);
    assert_eq!((reply.items[0].why, reply.items[1].why, reply.items[1].size), (None, Some("bytes"), 10));
}

/// Compatibility guard: an early end costs only whole packs their age, so a damaged file is
/// offered again as soon as the folder can be read.
#[test]
fn s6_early_the_clean_up_still_moves_files_after_an_early_end() {
    let world = folder_two();
    let bucket = world.path(&ObjName::Pack(id('b')));
    let bytes = fs::read(&bucket).unwrap();
    let gone = bucket.clone();
    at_the_view(move || fs::remove_file(&gone).unwrap());
    let reply = list_at(&world, day(8));
    no_more_hooks();
    assert_eq!((reply.stop, reply.items.len()), (Some("vanished"), 0));
    fs::write(&bucket, bytes).unwrap();
    let reply = list_at(&world, day(8));
    assert_eq!(kinds(&reply), [("index", index_name('r').as_str()), ("root", root_name('o').as_str())]);
    assert_eq!(apply_at(&world, &choose(&reply.items), day(8)).moved, 2);
}

/// A root this build refuses for its body is offered, says why, and moves.
#[test]
fn s6_clean_a_rejected_root_is_offered_and_moved() {
    let world = World::new();
    let mut body = world.body('o', &['h'], &[], world.tree);
    body.as_object_mut().unwrap().remove("writer");
    world.put_root('o', &body);
    world.sync(day(0));
    world.sync(day(7));
    let reply = list_at(&world, day(8));
    assert_eq!(kinds(&reply), [("root", root_name('o').as_str())]);
    assert_eq!(reply.items[0].why, Some("body"));
    assert_eq!(apply_at(&world, &choose(&reply.items), day(8)).moved, 1);
    assert!(aside(&world, &root_name('o')).exists());
}

#[test]
fn s6_wait_the_clean_up_offers_only_what_an_earlier_sync_found_a_day_ago() {
    let (world, _) = folder_one();
    let early = list_at(&world, day(7) + 23 * HOUR);
    assert_eq!((early.stop, early.items.len()), (None, 0));
    assert_eq!(early.waiting.unwrap().count, 6);
    assert_eq!(list_at(&world, day(8)).items.len(), 6);
}

#[test]
fn s6_clean_a_root_this_pc_still_names_is_never_offered() {
    for row in ["none", "base", "pending push", "choice snap", "choice kept", "pull target"] {
        let world = World::new();
        world.root('h', &['o'], &[], world.tree);
        put(world.path(&ObjName::Root(id('o'))), b"not a root");
        world.sync(day(0));
        world.sync(day(7));
        world.plant_record(|file| {
            let other = |member: &str| Some(json!({ member: id('o').as_str() }));
            match row {
                "base" => file.base.as_mut().unwrap().snap_id = id('o').as_str().to_owned(),
                "pending push" => file.begin_push(&id('o'), None, 1),
                "choice snap" => file.begin_push(&id('g'), other("snapId"), 1),
                "choice kept" => file.begin_push(&id('g'), other("kept"), 1),
                "pull target" => {
                    let target = super::base::PullTarget { state: "st-t".to_owned(), manifest_oid: "m-t".to_owned() };
                    let pre = super::base::PullPre {
                        state: "st-r".to_owned(),
                        manifest_oid: "m-r".to_owned(),
                        base_seq: 1,
                        sides: Default::default(),
                        omitted: Vec::new(),
                    };
                    file.begin_pull(&id('o'), target, pre, &|_| false, 1).expect("a pull pending");
                }
                _ => {}
            }
        });
        let reply = list_at(&world, day(8));
        let listed = reply.items.iter().any(|item| item.kind == "root");
        assert_eq!(listed, row == "none", "{row}: {:?}", reply.stop);
    }
}

#[test]
fn s6_clean_the_index_of_a_pending_pack_is_not_offered() {
    for pending in [false, true] {
        let world = World::new();
        damaged_index(&world, 'r');
        world.sync(day(0));
        world.sync(day(7));
        if pending {
            world.plant_record(|file| {
                file.begin_push(&id('g'), None, 1);
                file.pending.as_mut().unwrap().packs.push(id('r').as_str().to_owned());
            });
        }
        let reply = list_at(&world, day(8));
        let listed = reply.items.iter().any(|item| item.kind == "index");
        assert_eq!(listed, !pending);
    }
}

/// Every row closes the whole list, the moves of a damaged root and index included.
#[test]
fn s6_clean_a_view_that_would_not_count_offers_nothing() {
    let rows = [
        "clock", "io", "vanished", "no-head", "delete-rules", "absence", "record missing", "record damaged",
        "record unreadable",
    ];
    for row in rows {
        let world = folder_two();
        let mut now = day(8);
        match row {
            "clock" => {
                let mut body = world.body('i', &['h'], &[], world.tree);
                body["createdAt"] = json!(day(40));
                world.put_root('i', &body);
            }
            "delete-rules" => {
                let mut body = world.body('i', &['h'], &[], world.tree);
                body["max"]["deleteRules"] = json!(2);
                world.put_root('i', &body);
            }
            "no-head" => world.plant_record(|file| file.base = None),
            "absence" => now = day(16),
            "record missing" => fs::remove_file(world.rig.base_path()).unwrap(),
            "record damaged" => fs::write(world.rig.base_path(), b"x").unwrap(),
            _ => {}
        }
        let mut lease = session(&world);
        let bucket = world.path(&ObjName::Pack(id('b')));
        match row {
            "vanished" => at_the_view(move || {
                let _ = fs::remove_file(&bucket);
            }),
            "io" => at_the_view(move || {
                let _ = fs::remove_file(&bucket);
                let _ = fs::create_dir(&bucket);
            }),
            _ => {}
        }
        let ops = FaultOps::new();
        if row == "record unreadable" {
            ops.fail_reads(std::io::ErrorKind::PermissionDenied);
        }
        let reply = run_list(&mut lease, &ops, now).expect("list");
        no_more_hooks();
        let stop = if row.starts_with("record") { "record" } else { row };
        assert_eq!(reply.stop, Some(stop), "{row}");
        assert!(reply.items.is_empty() && reply.waiting.is_none(), "{row}");
        let by = reply.by.map(|by| by.snap_id);
        let named = matches!(row, "clock" | "delete-rules").then(|| id('i').as_str().to_owned());
        assert_eq!(by, named, "{row}");
    }
}

// ---------------------------------------------------------------- S6-CLEAN-ALLROOTS

#[test]
fn s6_clean_allroots_a_pack_only_an_old_root_names_is_not_offered() {
    let world = World::new();
    world.root('d', &[], &[], world.tree_p);
    world.root('c', &['d'], &[], world.tree);
    world.root('a', &['c', 'd'], &[], world.tree);
    world.root('h', &['a', 'c', 'd'], &[], world.tree);
    world.ripen(NOW, &['p', 'e']);
    let reply = list_at(&world, NOW);
    assert_eq!(reply.stop, None);
    assert!(lists_pack(&reply, 'e'), "the control row");
    assert!(!lists_pack(&reply, 'p'));
}

// ---------------------------------------------------------------- S6-CLEAN-APPLY

#[test]
fn s6_clean_apply_does_what_was_listed_and_chosen_and_the_record_stays() {
    let (world, others) = folder_one();
    let listed = list_at(&world, day(8));
    let chosen: Vec<Chosen> =
        choose(&listed.items).into_iter().filter(|item| item.name != pack_name('s')).collect();
    let before = fs::read(world.rig.base_path()).unwrap();
    let [rtp_e, rti_e] = world.sizes('e');
    let [rtp_p, rti_p] = world.sizes('p');
    let unlinks = watch(Vec::new());
    let reply = apply_at(&world, &chosen, day(8));
    assert_eq!((reply.stop, reply.deleted, reply.moved, reply.failed, reply.skipped), (None, 5, 0, 0, 0));
    assert_eq!(reply.freed_bytes, 4 + 4 + 12 + rtp_e + rti_e + rtp_p + rti_p);
    assert_eq!(
        *unlinks.borrow(),
        [
            ObjName::Pack(id('r')),
            ObjName::Temp(Tag8::parse("abcdefgh").unwrap(), id('m')),
            ObjName::PackIndex(id('e')),
            ObjName::Pack(id('e')),
            ObjName::PackIndex(id('p')),
            ObjName::Pack(id('p')),
        ]
    );
    assert!(others.iter().all(|path| !path.exists()));
    assert_eq!(world.pack_there('e'), (false, false));
    assert_eq!(world.pack_there('p'), (false, false));
    assert_eq!(world.pack_there('s'), (true, true), "not chosen");
    assert_eq!(fs::read(world.rig.base_path()).unwrap(), before);
}

#[test]
fn s6_clean_apply_skips_what_is_not_in_the_new_list_exactly_once() {
    let (world, _) = folder_one();
    // Two strays that the page cannot tell apart.
    let twins = [stray(&world, "tmp", "twin", b"one"), stray(&world, "snapshots", "twin", b"two")];
    world.sync(day(1));
    world.sync(day(8));
    let listed = list_at(&world, day(9));
    assert_eq!(listed.items.iter().filter(|item| item.name == "twin").count(), 2);
    let [rtp_p, _] = world.sizes('p');
    let [rtp_e, _] = world.sizes('e');
    let [rtp_k, _] = world.sizes('k');
    let chosen = [
        pick("stray", "twin", 3),
        pick("pack", &pack_name('k'), rtp_k),
        pick("pack", &pack_name('p'), rtp_p + 1),
        pick("half", &pack_name('e'), rtp_e),
        pick("root", &root_name('h'), 1),
    ];
    let reply = apply_at(&world, &chosen, day(9));
    assert_eq!((reply.deleted, reply.moved, reply.skipped), (0, 0, 5));
    assert!(twins.iter().all(|path| path.exists()));
    assert_eq!(world.pack_there('k'), (true, true));
    assert_eq!(world.pack_there('p'), (true, true));
    assert_eq!(world.pack_there('e'), (true, true));

    // A file that changed after the list.
    let chosen = [pick("pack", &pack_name('p'), rtp_p)];
    let path = world.path(&ObjName::Pack(id('p')));
    let mut bytes = fs::read(&path).unwrap();
    bytes.push(0);
    fs::write(&path, bytes).unwrap();
    assert_eq!(apply_at(&world, &chosen, day(9)).skipped, 1);
    assert_eq!(world.pack_there('p'), (true, true));
}

#[test]
fn s6_clean_apply_counts_a_delete_that_fails_and_keeps_the_rtp() {
    let world = World::new();
    world.ripen(NOW, &['p', 'e']);
    let listed = list_at(&world, NOW);
    watch(vec![ObjName::PackIndex(id('e'))]);
    let reply = apply_at(&world, &choose(&listed.items), NOW);
    assert_eq!((reply.deleted, reply.failed), (1, 1));
    assert_eq!(world.pack_there('e'), (true, true));
    assert_eq!(world.pack_there('p'), (false, false));
}

/// A root that names a ripe pack arrives before the list, or between the list and the apply.
/// Exactly that age goes, and nothing else of the record changes.
#[test]
fn s6_clean_apply_a_root_that_names_a_listed_pack_takes_its_age_and_nothing_else() {
    for before_the_list in [true, false] {
        let world = World::new();
        let oid = world.tree.to_text();
        world.plant_record(|file| {
            file.begin_push(&id('g'), Some(json!({ "snapId": id('i').as_str() })), 1);
            file.seen.insert("rts:g".to_owned(), json!({ "firstSeen": 1, "sightings": 2 }));
            file.bad.insert(id('j').as_str().to_owned(), json!([oid]));
        });
        world.ripen(NOW, &['p', 'e']);
        let bytes = world.sealed('o', &world.body('o', &['h'], &[], world.tree_p));
        let root = world.path(&ObjName::Root(id('o')));
        let listed = if before_the_list {
            fs::write(&root, &bytes).unwrap();
            None
        } else {
            let listed = list_at(&world, NOW);
            fs::write(&root, &bytes).unwrap();
            Some(listed)
        };
        let mut before = world.record();
        let chosen = match &listed {
            Some(listed) => {
                assert!(lists_pack(listed, 'p') && lists_pack(listed, 'e'));
                choose(&listed.items)
            }
            None => {
                let listed = list_at(&world, NOW);
                assert!(lists_pack(&listed, 'e') && !lists_pack(&listed, 'p'));
                assert!(!world.ages().contains_key(&key('p')), "the list takes it");
                Vec::new()
            }
        };
        if !before_the_list {
            let reply = apply_at(&world, &chosen, NOW);
            assert_eq!((reply.deleted, reply.skipped), (1, 1));
            assert_eq!(world.pack_there('e'), (false, false));
        }
        assert_eq!(world.pack_there('p'), (true, true), "before the list: {before_the_list}");
        before.gc.remove(&key('p'));
        assert_eq!(world.record(), before, "before the list: {before_the_list}");
    }
}

#[test]
fn s6_clean_apply_moves_the_damaged_files_with_their_bytes() {
    let world = folder_two();
    let listed = list_at(&world, day(8));
    let index = world.path(&ObjName::PackIndex(id('r')));
    let root = world.path(&ObjName::Root(id('o')));
    let bytes = [fs::read(&index).unwrap(), fs::read(&root).unwrap()];
    let reply = apply_at(&world, &choose(&listed.items), day(8));
    assert_eq!((reply.moved, reply.deleted, reply.skipped, reply.failed, reply.freed_bytes), (2, 0, 0, 0, 0));
    assert!(!index.exists() && !root.exists());
    assert_eq!(fs::read(aside(&world, &index_name('r'))).unwrap(), bytes[0]);
    assert_eq!(fs::read(aside(&world, &root_name('o'))).unwrap(), bytes[1]);
}

/// The file is whole again when it is read directly before the move.
#[test]
fn s6_clean_apply_reads_a_damaged_file_again_before_it_moves_it() {
    // A root.
    let world = World::new();
    let good = world.sealed('o', &world.body('o', &['h'], &[], world.tree));
    let mut bad = good.clone();
    *bad.last_mut().unwrap() ^= 1;
    let path = world.path(&ObjName::Root(id('o')));
    put(path.clone(), &bad);
    world.sync(day(0));
    world.sync(day(7));
    let listed = list_at(&world, day(8));
    assert_eq!(kinds(&listed), [("root", root_name('o').as_str())]);
    let healed = path.clone();
    let bytes = good.clone();
    at_the_view(move || fs::write(&healed, &bytes).unwrap());
    let reply = apply_at(&world, &choose(&listed.items), day(8));
    no_more_hooks();
    assert_eq!((reply.moved, reply.skipped), (0, 1));
    assert_eq!(fs::read(&path).unwrap(), good);

    // An index.
    let world = World::new();
    damaged_index(&world, 'r');
    world.sync(day(0));
    world.sync(day(7));
    let listed = list_at(&world, day(8));
    let chosen: Vec<Chosen> = choose(&listed.items).into_iter().filter(|item| item.kind == "index").collect();
    let path = world.path(&ObjName::PackIndex(id('r')));
    let mut good = fs::read(&path).unwrap();
    *good.last_mut().unwrap() ^= 1;
    let (healed, bytes) = (path.clone(), good.clone());
    at_the_view(move || fs::write(&healed, &bytes).unwrap());
    let reply = apply_at(&world, &chosen, day(8));
    no_more_hooks();
    assert_eq!((reply.moved, reply.skipped), (0, 1));
    assert_eq!(fs::read(&path).unwrap(), good);
}

// ---------------------------------------------------------------- S6-STRAY

#[test]
fn s6_stray_copies_are_offered_and_the_only_copy_of_an_absent_root_is_held() {
    let world = World::new();
    world.root('h', &['n'], &[], world.tree);
    let copy = |c: char| format!("{} (1).rts", id(c).as_str());
    let shouted = format!("{}.RTS", id('m').as_str().to_ascii_uppercase());
    let pack_copy = format!("{} (conflicted copy).rtp", id('p').as_str());
    let offered = [
        stray(&world, "snapshots", &copy('h'), b"a copy of the head"),
        stray(&world, "snapshots", &copy('n'), b"a copy of a pruned root"),
        stray(&world, "packs/pp", &pack_copy, b"a copy of a pack"),
        stray(&world, "packs", "lost", b"a file beside the shards"),
        stray(&world, "tmp", "junk (1).part", b"junk"),
    ];
    let held = [
        stray(&world, "snapshots", &copy('m'), b"the only copy"),
        stray(&world, "snapshots", &shouted, b"another one"),
    ];
    let never = stray(&world, "keys", "slot (1).rtk", b"a password file");
    let directory = world.rig.folder_dir.join("tmp").join("folder");
    fs::create_dir_all(&directory).unwrap();
    world.sync(day(0));
    world.sync(day(7));

    let listed = list_at(&world, day(8));
    let mut names: Vec<&str> = listed.items.iter().filter(|item| item.kind == "stray").map(|item| item.name.as_str()).collect();
    names.sort_unstable();
    let mut wanted: Vec<String> = offered.iter().map(|path| path.file_name().unwrap().to_str().unwrap().to_owned()).collect();
    wanted.sort_unstable();
    assert_eq!(names, wanted);
    let mut kept: Vec<&str> = listed.held.iter().map(|held| held.name.as_str()).collect();
    kept.sort_unstable();
    let mut wanted = vec![copy('m'), shouted.clone()];
    wanted.sort_unstable();
    assert_eq!(kept, wanted);

    // While something is missing no stray is offered.
    missing_asset(&world);
    let gapped = list_at(&world, day(8));
    assert!(gapped.items.iter().all(|item| item.kind != "stray"));
    assert!(!gapped.gaps.is_empty());
    fs::remove_file(world.path(&ObjName::Root(id('o')))).unwrap();

    // Nor while a root cannot be read: a copy may be all that is left of what it names.
    put(world.path(&ObjName::Root(id('o'))), b"not a root");
    let closed = list_at(&world, day(8));
    assert_eq!(closed.stop, Some("damaged-root"));
    assert!(closed.items.iter().all(|item| item.kind != "stray"));
    fs::remove_file(world.path(&ObjName::Root(id('o')))).unwrap();

    let reply = apply_at(&world, &choose(&listed.items), day(8));
    assert_eq!(reply.failed, 0);
    assert!(offered.iter().all(|path| !path.exists()));
    assert!(held.iter().all(|path| path.exists()));
    assert!(never.exists() && directory.exists());
}

// ---------------------------------------------------------------- the clean-up halves

#[test]
fn s6_used_a_root_only_the_clean_list_sees_takes_the_age() {
    for no_head in [false, true] {
        let world = World::new();
        world.ripen(NOW, &['p']);
        let mut body = world.body('o', &['h'], &[], world.tree_p);
        if no_head {
            world.plant_record(|file| file.base.as_mut().unwrap().snap_id = id('m').as_str().to_owned());
        } else {
            body["createdAt"] = json!(NOW + 30 * DAY);
        }
        world.put_root('o', &body);
        let reply = list_at(&world, NOW);
        assert_eq!(reply.stop, Some(if no_head { "no-head" } else { "clock" }));
        assert!(!world.ages().contains_key(&key('p')), "no head: {no_head}");

        fs::remove_file(world.path(&ObjName::Root(id('o')))).unwrap();
        world.plant_record(|_| {});
        assert_eq!(world.sync(NOW + 2 * DAY).packs.deleted, 0);
        assert!(!lists_pack(&list_at(&world, NOW + 2 * DAY), 'p'), "no head: {no_head}");
        world.sync(NOW + 9 * DAY);
        assert_eq!(world.pack_there('p'), (true, true));
        world.sync(NOW + 10 * DAY);
        assert_eq!(world.pack_there('p'), (false, false));
    }
}

#[test]
fn s6_absence_the_clean_up_offers_nothing_until_a_day_after_a_counting_sync() {
    for second in [false, true] {
        let world = if second { folder_two() } else { folder_one().0 };
        let due = if second { 2 } else { 6 };
        let away = list_at(&world, day(21));
        assert_eq!((away.stop, away.items.len()), (Some("absence"), 0), "second: {second}");
        world.sync(day(21));
        let after = list_at(&world, day(21));
        assert_eq!(after.items.len(), 0, "second: {second}");
        assert_eq!(after.waiting.unwrap().count, due, "second: {second}");
        assert_eq!(list_at(&world, day(22)).items.len() as u64, due, "second: {second}");
    }
}

#[test]
fn s6_lastcount_the_clean_list_is_empty_for_a_missing_wrong_future_or_old_one() {
    let rows: [(&str, Option<Value>, bool); 5] = [
        ("missing", None, false),
        ("a text", Some(json!("yesterday")), false),
        ("in the future", Some(json!(NOW + 1)), false),
        ("eight days and a millisecond old", Some(json!(NOW - 8 * DAY - 1)), false),
        ("eight days old", Some(json!(NOW - 8 * DAY)), true),
    ];
    for (row, last, offered) in rows {
        let world = World::new();
        world.ripen(NOW, &['p']);
        world.plant_record(|file| {
            match last {
                Some(value) => file.gc.insert("lastCount".to_owned(), value),
                None => file.gc.remove("lastCount"),
            };
        });
        let reply = list_at(&world, NOW);
        assert_eq!(lists_pack(&reply, 'p'), offered, "{row}");
        assert_eq!(reply.stop, (!offered).then_some("absence"), "{row}");
    }
}

#[test]
fn s6_nohead_the_clean_list_is_empty_while_the_folder_lags() {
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
        let reply = list_at(&world, NOW);
        assert_eq!(lists_pack(&reply, 'p'), counts, "{row}");
        if !counts {
            assert_eq!((reply.stop, reply.items.len()), (Some("no-head"), 0), "{row}");
        }
    }
}

#[test]
fn s6_loss_after_a_failed_write_the_clean_up_offers_and_does_nothing() {
    let (world, others) = folder_one();
    let chosen = choose(&list_at(&world, day(8)).items);
    remove_pack(&world, 'e');
    let ops = FaultOps::new();
    let mut lease = session(&world);
    ops.fail_writes();
    let listed = run_list(&mut lease, &ops, day(8)).expect("list");
    assert_eq!((listed.stop, listed.items.len()), (Some("io"), 0));
    assert!(listed.waiting.is_none());
    ops.heal();
    let unlinks = watch(Vec::new());
    let reply = run_apply(&mut lease, &ops, &chosen, day(8)).expect("apply");
    assert_eq!((reply.stop, reply.deleted, reply.moved), (Some("io"), 0, 0));
    assert!(unlinks.borrow().is_empty());
    assert!(others.iter().all(|path| path.exists()));
    assert_eq!(world.pack_there('p'), (true, true));
    world.close(lease);
    assert!(!world.ages().contains_key(&key('e')), "the close wrote the loss");

    // The first write of the apply itself.
    let (world, others) = folder_one();
    let chosen = choose(&list_at(&world, day(8)).items);
    remove_pack(&world, 'e');
    let ops = FaultOps::new();
    let mut lease = session(&world);
    ops.fail_writes();
    let reply = run_apply(&mut lease, &ops, &chosen, day(8)).expect("apply");
    assert_eq!((reply.stop, reply.deleted), (Some("io"), 0));
    assert!(others.iter().all(|path| path.exists()));

    // A write that is no loss failed earlier in the session.
    let (world, _) = folder_one();
    let ops = FaultOps::new();
    let mut lease = session(&world);
    ops.fail_writes();
    assert!(lease.session_mut().edit_base(&ops, |_| {}));
    assert!(lease.session_mut().flush_base(&ops).is_err());
    ops.heal();
    assert_eq!(run_list(&mut lease, &ops, day(8)).expect("list").stop, Some("io"));
}

#[test]
fn s6_rules_the_clean_up_stops_for_a_higher_number_also_in_a_rejected_root() {
    for (number, stops) in [(json!(1), false), (json!(2), true), (json!("two"), true)] {
        let world = World::new();
        world.ripen(NOW, &['p']);
        let mut body = world.body('h', &[], &[], world.tree);
        body["max"]["deleteRules"] = number.clone();
        world.put_root('h', &body);
        let reply = list_at(&world, NOW);
        assert_eq!(reply.stop, stops.then_some("delete-rules"), "{number}");
        assert_eq!(lists_pack(&reply, 'p'), !stops, "{number}");
        assert_eq!(reply.by.map(|by| by.snap_id), stops.then(|| id('h').as_str().to_owned()), "{number}");
    }

    // An age made before the root came is not offered as a move either.
    let world = folder_two();
    let mut body = world.body('i', &['h'], &[], world.tree);
    body["max"]["deleteRules"] = json!(2);
    body.as_object_mut().unwrap().remove("writer");
    world.put_root('i', &body);
    let reply = list_at(&world, day(8));
    assert_eq!((reply.stop, reply.items.len()), (Some("delete-rules"), 0));
}

#[test]
fn s6_leafgap_the_clean_up_offers_whole_packs_and_no_half_file() {
    for unit in [false, true] {
        let world = World::new();
        make_half(&world, 'r', Half::LoneRtp);
        world.sync(day(0));
        world.sync(day(7));
        if unit {
            world.root('o', &['h'], &[], absent_oid());
        } else {
            missing_asset(&world);
        }
        let reply = list_at(&world, day(8));
        assert!(reply.items.iter().all(|item| item.kind == "pack"), "unit: {unit}");
        assert_eq!(reply.items.len(), if unit { 0 } else { 3 }, "unit: {unit}");
        let gaps: Vec<_> = reply.gaps.iter().map(|gap| (gap.snap_id.as_str(), gap.device.as_str(), gap.count)).collect();
        assert_eq!(gaps, [(id('o').as_str(), "PC", 1)], "unit: {unit}");
    }
}

#[test]
fn s6_index_old_after_the_move_a_missing_asset_no_longer_stops() {
    let world = World::new();
    damaged_index(&world, 'r');
    world.sync(day(0));
    world.sync(day(7));
    missing_asset(&world);
    assert_eq!(world.sync(day(8)).stop, Some("damaged-index"));
    let listed = list_at(&world, day(8));
    assert_eq!(listed.stop, Some("damaged-index"));
    assert_eq!(kinds(&listed), [("index", index_name('r').as_str())]);
    assert_eq!(apply_at(&world, &choose(&listed.items), day(8)).moved, 1);
    assert_eq!(world.sync(day(9)).stop, None);
}

#[test]
fn s6_late_newer_the_clean_up_touches_nothing_and_writes_nothing() {
    for (cause, late) in [("max", "newer"), ("req", "newer"), ("copy", "set-up-twice")] {
        let (world, others) = folder_one();
        let chosen = choose(&list_at(&world, day(8)).items);
        let arrived = if cause != "copy" {
            let mut body = world.body('o', &['h'], &[], world.tree);
            if cause == "max" {
                body["max"]["frameFmt"] = json!(9);
            } else {
                body["manifest"]["req"] = json!(["a-later-feature"]);
            }
            world.put_root('o', &body);
            world.path(&ObjName::Root(id('o')))
        } else {
            let path = world.rig.folder_dir.join("risutanium-sync (1).json");
            fs::write(&path, b"{}").unwrap();
            path
        };
        for apply in [false, true] {
            let before = fs::read(world.rig.base_path()).unwrap();
            let mut lease = session(&world);
            // An edit that the close would write.
            assert!(lease.session_mut().edit_base(&RealOps, |file| file.run_seq += 1));
            let unlinks = watch(Vec::new());
            let stop = if apply {
                run_apply(&mut lease, &RealOps, &chosen, day(8)).expect("apply").stop
            } else {
                run_list(&mut lease, &RealOps, day(8)).expect("list").stop
            };
            assert_eq!(stop, Some(late), "apply: {apply}");
            assert!(unlinks.borrow().is_empty());
            world.close(lease);
            assert_eq!(fs::read(world.rig.base_path()).unwrap(), before, "{late}: the close included");
        }
        assert!(others.iter().all(|path| path.exists()));
        assert_eq!(world.pack_there('p'), (true, true));

        // The same session stays stopped after the cause has left.
        let mut lease = session(&world);
        assert_eq!(run_list(&mut lease, &RealOps, day(8)).expect("list").stop, Some(late));
        fs::remove_file(&arrived).unwrap();
        let again = run_apply(&mut lease, &RealOps, &chosen, day(8)).expect("apply");
        assert_eq!((again.stop, again.deleted), (Some("io"), 0));
        assert!(others.iter().all(|path| path.exists()));
    }
}

#[test]
fn s6_mark_fail_a_later_tree_stops_the_clean_up_and_takes_the_age() {
    let world = World::new();
    world.ripen(NOW, &['p']);
    let mut later = frame("{}");
    later[6] = 1;
    let tree = world.add_pack('q', 2, &later);
    world.root('o', &['h'], &[], tree);
    let reply = list_at(&world, NOW);
    assert_eq!((reply.stop, reply.items.len()), (Some("newer"), 0));
    assert!(!world.ages().contains_key(&key('p')));

    // It stops the moves too: the file may be one that the later build reads.
    let world = World::new();
    damaged_index(&world, 'r');
    world.sync(day(0));
    world.sync(day(7));
    assert!(list_at(&world, day(8)).items.iter().any(|item| item.kind == "index"));
    let tree = world.add_pack('q', 2, &later);
    world.root('o', &['h'], &[], tree);
    let reply = list_at(&world, day(8));
    assert_eq!((reply.stop, reply.items.len()), (Some("newer"), 0));
}

#[test]
fn s6_clean_a_place_its_walk_found_failing_is_not_recorded() {
    let world = World::new();
    let tree = world.add_pack('q', 2, &frame(&format!("{{\"a\":\"{}\"}}", "x".repeat(4_000))));
    world.root('o', &['h'], &[], tree);
    let path = world.path(&ObjName::Pack(id('q')));
    let mut bytes = fs::read(&path).unwrap();
    let middle = bytes.len() / 2;
    bytes[middle] ^= 1;
    fs::write(&path, bytes).unwrap();
    let gaps = list_at(&world, NOW).gaps;
    assert!(gaps.iter().any(|gap| gap.snap_id == id('o').as_str()), "the walk met the place: {gaps:?}");
    assert!(world.record().bad.is_empty(), "the clean-up writes no more than the ages that went");
}

#[test]
fn s6_fresh_the_clean_list_reads_every_index_from_disk() {
    let world = World::new();
    world.ripen(NOW, &['p']);
    drop(world.viewed(NOW));
    let path = world.path(&ObjName::PackIndex(id('p')));
    let mut bytes = fs::read(&path).unwrap();
    *bytes.last_mut().unwrap() ^= 1;
    fs::write(&path, bytes).unwrap();
    let reply = list_at(&world, NOW);
    assert_eq!(reply.stop, Some("damaged-index"));
    assert!(!lists_pack(&reply, 'p'));
}

// ---------------------------------------------------------------- S6-LOG

#[test]
fn s6_log_one_line_for_each_delete_and_move_without_a_path() {
    let (world, _) = folder_one();
    let listed = list_at(&world, day(8));
    let reply = apply_at(&world, &choose(&listed.items), day(8));
    assert!(reply.logged);
    let lines = log_lines(&world);
    let told: Vec<(&str, Option<&str>)> =
        lines.iter().map(|line| (line["kind"].as_str().unwrap(), line["name"].as_str())).collect();
    assert_eq!(
        told,
        [
            ("stray", None),
            ("half", Some(pack_name('r').as_str())),
            ("temp", Some(temp_name().as_str())),
            ("pack", Some(index_name('e').as_str())),
            ("pack", Some(pack_name('e').as_str())),
            ("pack", Some(index_name('p').as_str())),
            ("pack", Some(pack_name('p').as_str())),
            ("pack", Some(index_name('s').as_str())),
            ("pack", Some(pack_name('s').as_str())),
        ]
    );
    let first = lines[0].as_object().unwrap();
    assert_eq!(first.len(), 6);
    assert_eq!((&first["at"], &first["by"], &first["act"], &first["size"]), (&json!(day(8)), &json!("clean"), &json!("delete"), &json!(4)));
    assert!(!fs::read_to_string(log_path(&world)).unwrap().contains("junk"));

    let world = folder_two();
    let listed = list_at(&world, day(8));
    apply_at(&world, &choose(&listed.items), day(8));
    let told: Vec<(Value, Value)> = log_lines(&world).iter().map(|line| (line["act"].clone(), line["kind"].clone())).collect();
    assert_eq!(told, [(json!("move"), json!("index")), (json!("move"), json!("root"))]);

    // The sweep writes the same list.
    let world = World::new();
    world.root('a', &[], &[], world.tree);
    world.root('h', &[], &['a'], world.tree);
    world.ripen(NOW, &['p']);
    assert!(world.sync(NOW).logged);
    let told: Vec<(Value, Value)> = log_lines(&world).iter().map(|line| (line["by"].clone(), line["name"].clone())).collect();
    let by = json!("sweep");
    assert_eq!(
        told,
        [(by.clone(), json!(root_name('a'))), (by.clone(), json!(index_name('p'))), (by, json!(pack_name('p')))]
    );
}

#[test]
fn s6_log_the_list_rolls_over_at_its_limit() {
    let world = World::new();
    world.ripen(NOW, &['p']);
    let older = {
        let mut path = log_path(&world).into_os_string();
        path.push(".1");
        PathBuf::from(path)
    };
    fs::write(&older, b"the list before that").unwrap();
    let full = vec![b'x'; LOG_LIMIT as usize - 10];
    fs::write(log_path(&world), &full).unwrap();
    assert!(world.sync(NOW).logged);
    assert_eq!(fs::read(&older).unwrap(), full);
    assert_eq!(log_lines(&world).len(), 2);
}

#[test]
fn s6_log_a_line_that_cannot_be_written_holds_nothing_back() {
    // A directory at the name of the list: no line can be written.
    let world = World::new();
    world.root('a', &[], &[], world.tree);
    world.root('b', &[], &[], world.tree);
    world.root('h', &[], &['a', 'b'], world.tree);
    world.ripen(NOW, &['p', 'e']);
    fs::create_dir_all(log_path(&world)).unwrap();
    let reply = world.sync(NOW);
    assert_eq!((reply.stop, reply.retention.deleted, reply.packs.deleted, reply.logged), (None, 2, 2, false));
    assert_eq!(world.pack_there('p'), (false, false));
    assert_eq!(world.pack_there('e'), (false, false));

    let (world, others) = folder_one();
    let listed = list_at(&world, day(8));
    fs::create_dir_all(log_path(&world)).unwrap();
    let reply = apply_at(&world, &choose(&listed.items), day(8));
    assert_eq!((reply.deleted, reply.failed, reply.logged), (6, 0, false));
    assert!(others.iter().all(|path| !path.exists()));

    // After a failed line the call writes no more.
    let scratch = Scratch::new();
    let dir = scratch.path().join("not yet there");
    let mut removed = Removed::new(&RealOps, &dir, "folder", "sweep", 1);
    removed.note("delete", "root", None, 1);
    assert!(!removed.logged());
    fs::create_dir_all(&dir).unwrap();
    removed.note("delete", "root", None, 1);
    assert_eq!(fs::read_dir(&dir).unwrap().count(), 0);
}
