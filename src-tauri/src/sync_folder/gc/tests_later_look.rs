//! S6-LATER and S6-EARLY: a view after the first one that lists a root no whole walk of the
//! session has read, and a walk that ended early or never saw a listed root. Both cost every
//! whole pack its age and nothing else. Folders are made as in `tests_sweep`; the clock is an
//! argument. Synthetic data only.
//! `cargo test --lib sync_folder::gc::tests_later_look` selects them.
//!
//! `o` is another PC's root, `p` and `e` are unused packs that are due, `r` is a half file with an
//! age.

use std::collections::BTreeSet;
use std::fs;

use serde_json::json;

use super::tests_sweep::{key, sweep, watch, World, DAY, NOW};
use super::tests_sweep_age::put;
use super::{root_gone, run_sweep, unread};
use crate::durable_write::RealOps;
use crate::sync_folder::push::{run_advance, run_begin, run_prepare, run_publish_root, run_recover_at, run_verify};
use crate::sync_folder::session::Lease;
use crate::sync_folder::sink::{Id26, ObjName};
use crate::sync_folder::test_util::FaultOps;
use crate::sync_folder::tests_pull::closure_bytes;
use crate::sync_folder::tests_session::id;
use crate::sync_folder::view::{run_view, RootState, RootView, ViewData};

/// `p` and `e` due, and the half file `r`.
fn world() -> World {
    let world = World::new();
    world.ripen(NOW, &['p', 'e']);
    put(world.path(&ObjName::Pack(id('r'))), b"half");
    world.plant_record(|file| {
        file.gc.insert(key('r'), json!({ "firstSeen": NOW - DAY, "sizes": [4, null] }));
    });
    world
}

fn remove_root(world: &World, c: char) {
    fs::remove_file(world.path(&ObjName::Root(id(c)))).unwrap();
}

/// Which of `p`, `e` and `r` have an age on disk.
fn aged(world: &World) -> Vec<char> {
    let ages = world.ages();
    ['p', 'e', 'r'].into_iter().filter(|c| ages.contains_key(&key(*c))).collect()
}

fn walked(lease: &mut Lease<'_>) -> Option<BTreeSet<Id26>> {
    lease.session_mut().gc_parts().walked.clone()
}

/// A push of `j` after the head, up to its root in the folder.
fn push_j(world: &World, lease: &mut Lease<'_>) {
    run_begin(lease, &RealOps, id('j').as_str(), None, NOW).expect("a begin");
    run_prepare(lease, &RealOps, Some("st-j"), b"table-j").expect("prepare");
    let body = serde_json::to_vec(&world.body('j', &['h'], &[], world.tree)).unwrap();
    run_publish_root(lease, &RealOps, &body).expect("publish");
}

// ---------------------------------------------------------------- S6-LATER

#[test]
fn s6_later_a_new_root_takes_every_whole_age_on_disk_and_leaves_a_half_file() {
    let world = world();
    let mut lease = world.looked(NOW);
    // It names neither pack: nobody has read what it names.
    world.root('o', &['h'], &[], world.tree);
    run_view(&mut lease, &RealOps, NOW).expect("a second look");
    assert_eq!(aged(&world), ['r'], "while the session is still open");
    assert!(world.ages().contains_key("lastCount"));

    remove_root(&world, 'o');
    assert_eq!(sweep(&mut lease, NOW).packs.deleted, 0);
    world.close(lease);
    assert_eq!(world.sync(NOW + DAY).packs.deleted, 0);
    assert_eq!((world.pack_there('p'), world.pack_there('e')), ((true, true), (true, true)));
}

/// Compatibility guard.
#[test]
fn s6_later_a_root_the_first_walk_read_takes_nothing() {
    let world = world();
    world.root('o', &['h'], &[], world.tree);
    let ops = FaultOps::new();
    let mut lease = world.looked(NOW);
    let before = ops.renames();
    run_view(&mut lease, &ops, NOW).expect("a second look");
    assert_eq!(ops.renames(), before, "nothing is written");
    assert_eq!(aged(&world), ['p', 'e', 'r']);
    assert_eq!(sweep(&mut lease, NOW).packs.deleted, 2);
}

/// Compatibility guard: an uploading Sync still frees what is due.
#[test]
fn s6_later_the_root_of_this_push_takes_nothing() {
    let world = world();
    let mut lease = world.looked(NOW);
    push_j(&world, &mut lease);
    run_verify(&mut lease, &RealOps, &closure_bytes(&[world.tree])).expect("verified");
    assert_eq!(aged(&world), ['p', 'e', 'r'], "after the verify");
    run_view(&mut lease, &RealOps, NOW).expect("a look after the verify");
    assert_eq!(aged(&world), ['p', 'e', 'r'], "after a later look");
    run_advance(&mut lease, &RealOps).expect("adopted");
    let reply = sweep(&mut lease, NOW);
    assert_eq!((reply.stop, reply.packs.deleted), (None, 2));
}

#[test]
fn s6_later_a_root_first_listed_by_the_verify_takes_the_ages() {
    let world = world();
    let mut lease = world.looked(NOW);
    push_j(&world, &mut lease);
    world.root('o', &['h'], &[], world.tree);
    run_verify(&mut lease, &RealOps, &closure_bytes(&[world.tree])).expect("verified");
    // It leaves before any other view, so the verify is the only one that listed it.
    remove_root(&world, 'o');
    assert_eq!(aged(&world), ['r']);
    run_view(&mut lease, &RealOps, NOW).expect("a look after the verify");
    run_advance(&mut lease, &RealOps).expect("adopted");
    assert_eq!(sweep(&mut lease, NOW).packs.deleted, 0);
    assert_eq!(world.pack_there('p'), (true, true));
}

#[test]
fn s6_later_a_failed_write_lets_the_sync_go_on_and_deletes_nothing() {
    let world = world();
    let ops = FaultOps::new();
    let mut lease = world.looked(NOW);
    world.root('o', &['h'], &[], world.tree);
    ops.fail_writes();
    run_view(&mut lease, &ops, NOW).expect("the Sync goes on");
    ops.heal();
    remove_root(&world, 'o');
    let unlinks = watch(Vec::new());
    let reply = run_sweep(&mut lease, &ops, NOW).expect("sweep");
    assert_eq!((reply.stop, reply.retention.stop), (Some("io"), Some("io")));
    assert!(unlinks.borrow().is_empty());
    world.close(lease);
    assert_eq!(aged(&world), ['r'], "the close wrote the loss");
}

/// Compatibility guard.
#[test]
fn s6_later_something_newer_or_a_second_marker_takes_and_writes_nothing() {
    for newer in [true, false] {
        let world = world();
        let mut lease = world.looked(NOW);
        let mut body = world.body('o', &['h'], &[], world.tree);
        if newer {
            body["max"]["frameFmt"] = json!(9);
        } else {
            fs::write(world.rig.folder_dir.join("risutanium-sync (1).json"), b"{}").unwrap();
        }
        world.put_root('o', &body);
        let before = fs::read(world.rig.base_path()).unwrap();
        run_view(&mut lease, &RealOps, NOW).expect("a second look");
        assert_eq!(fs::read(world.rig.base_path()).unwrap(), before, "newer: {newer}");
    }
}

#[test]
fn s6_later_higher_delete_rules_empty_the_ages() {
    let world = world();
    let mut lease = world.looked(NOW);
    let mut body = world.body('o', &['h'], &[], world.tree);
    body["max"]["deleteRules"] = json!(2);
    world.put_root('o', &body);
    run_view(&mut lease, &RealOps, NOW).expect("a second look");
    assert!(world.ages().is_empty(), "{:?}", world.ages());
}

/// Diagnostic of the helper and of the session's memory.
#[test]
fn s6_later_which_roots_are_unread() {
    let read = BTreeSet::from([id('h')]);
    let root = |c: char| RootView { snap: id(c), size: 1, state: RootState::Damaged("auth") };
    let gone = |name: ObjName| ViewData { roots: vec![root('h')], vanished: vec![name], ..ViewData::default() };
    let present = |c: char| ViewData { roots: vec![root(c)], ..ViewData::default() };
    // The view, whether it lists an unread root, and whether that root is gone.
    let rows = [
        ("nothing", ViewData::default(), false, false),
        ("a root that was read", present('h'), false, false),
        ("a new root", present('o'), true, false),
        ("a gone root that was read", gone(ObjName::Root(id('h'))), false, false),
        ("a gone root nobody read", gone(ObjName::Root(id('o'))), true, true),
        ("a gone index", gone(ObjName::PackIndex(id('o'))), false, false),
    ];
    for (row, view, new, left) in rows {
        assert_eq!((unread(&view, &read), root_gone(&view, &read)), (new, left), "{row}");
    }

    let world = world();
    let mut lease = world.viewed(NOW);
    assert_eq!(walked(&mut lease), None, "before any walk");
    let tree = world.path(&ObjName::Pack(id('t')));
    let bytes = fs::read(&tree).unwrap();
    fs::remove_file(&tree).unwrap();
    run_recover_at(&mut lease, &RealOps, NOW).expect("recover");
    assert_eq!(walked(&mut lease), Some(BTreeSet::new()), "a walk that ended early read nothing for sure");
    fs::write(&tree, bytes).unwrap();
    run_recover_at(&mut lease, &RealOps, NOW).expect("recover again");
    assert_eq!(walked(&mut lease), Some(read));
}

// ---------------------------------------------------------------- S6-EARLY

#[test]
fn s6_early_a_root_the_walk_never_read_keeps_its_pack() {
    let world = world();
    world.root('o', &['h'], &[], world.tree_p);
    let mut lease = world.viewed(NOW);
    // The head's tree is read first and is gone, so the walk ends before the tree of `o`.
    let tree = world.path(&ObjName::Pack(id('t')));
    let bytes = fs::read(&tree).unwrap();
    fs::remove_file(&tree).unwrap();
    run_recover_at(&mut lease, &RealOps, NOW).expect("recover");
    world.close(lease);
    fs::write(&tree, bytes).unwrap();
    remove_root(&world, 'o');
    assert_eq!(world.sync(NOW).packs.deleted, 0);
    assert_eq!(world.pack_there('p'), (true, true));
}

/// The rows of a root nobody read are the reproducer; the others are compatibility guards.
#[test]
fn s6_early_a_root_gone_at_the_read_takes_and_a_gone_index_does_not() {
    /// Looks again at the session's view, with `name` listed and gone.
    fn look_without(lease: &mut Lease<'_>, name: ObjName) {
        let mut view = lease.session().run_view().data().expect("a view").clone();
        view.roots.retain(|root| ObjName::Root(root.snap.clone()) != name);
        view.vanished.push(name);
        lease.session_mut().run_view_mut().adopt(view, NOW);
        run_recover_at(lease, &RealOps, NOW).expect("recover");
    }

    for (name, left) in [(ObjName::Root(id('o')), vec!['r']), (ObjName::PackIndex(id('m')), vec!['p', 'e', 'r'])] {
        let world = world();
        let mut lease = world.viewed(NOW);
        look_without(&mut lease, name.clone());
        world.close(lease);
        assert_eq!(aged(&world), left, "{name:?}");
    }

    // An earlier whole walk of the session read the root before it left.
    let world = world();
    world.root('o', &['h'], &[], world.tree);
    let mut lease = world.looked(NOW);
    look_without(&mut lease, ObjName::Root(id('o')));
    world.close(lease);
    assert_eq!(aged(&world), ['p', 'e', 'r']);
}
