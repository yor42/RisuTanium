//! The first look and the sweep over a real folder: S6-AGE (one giving a session), S6-GC,
//! S6-PINS, S6-GATE, S6-USED, S6-SKIP, S6-WAIT, S6-PRESENT, S6-FLAG, S6-FRESH and the
//! sweep half of S6-LATE-NEWER; the other rows are in `tests_sweep_age`, which shares this
//! world. Packs and roots are written by the real writers
//! on the real desktop sink; the clock is an argument. Synthetic data only.
//! `cargo test --lib sync_folder::gc::tests_sweep` selects them.
//!
//! Roots: `h` is the head, `a` an older one, `o` another PC's. Packs: `t` the head's tree, `b`
//! the empty bucket, `k` the leaf in use, `p` and `e` unused leaves, `s` another PC's tree that
//! names the leaf of `p`.

use std::cell::RefCell;
use std::fs;
use std::path::PathBuf;
use std::rc::Rc;

use serde_json::{json, Map, Value};

use super::{run_sweep, SweepReply, UNLINK_HOOK, VIEW_HOOK};
use crate::durable_write::RealOps;
use crate::sync_folder::base::{BaseFile, BaseInfo, BaseState, HeldSide, PullPre, PullTarget};
use crate::sync_folder::envelope::{ObjKeys, KIND_ROOT};
use crate::sync_folder::ids::{oid_of, root_id32, Id32};
use crate::sync_folder::pack::PackWriter;
use crate::sync_folder::push::{run_begin, run_recover_at, run_verify};
use crate::sync_folder::session::Lease;
use crate::sync_folder::sink::{Id26, ObjName};
use crate::sync_folder::tests_envelope::seal_self;
use crate::sync_folder::pull::run_pull_begin;
use crate::sync_folder::tests_pull::{begin_body, closure_bytes, push_to_root};
use crate::sync_folder::tests_session::{folder, id, Rig};
use crate::sync_folder::test_util::full_root_body;
use crate::sync_folder::view::run_view;

pub(in crate::sync_folder) const NOW: u64 = 1_700_000_000_000;
pub(in crate::sync_folder) const DAY: u64 = 24 * 60 * 60 * 1000;
pub(in crate::sync_folder) const HOUR: u64 = 60 * 60 * 1000;

/// A unit frame around `body`.
pub(in crate::sync_folder) fn frame(body: &str) -> Vec<u8> {
    let mut out = b"RSAL\x01\x00\x00\x00".to_vec();
    out.extend_from_slice(&[0u8; 8]);
    out.extend_from_slice(body.as_bytes());
    out
}

pub(in crate::sync_folder) struct World {
    pub(in crate::sync_folder) rig: Rig,
    kid: [u8; 32],
    kenc: [u8; 32],
    bucket: Id32,
    pub(in crate::sync_folder) tree: Id32,
    /// Another PC's tree, which names the leaf of pack `p`.
    pub(in crate::sync_folder) tree_p: Id32,
    leaf_p: Id32,
}

impl World {
    /// The head `h` and its packs, the unused leaves of `p` and `e`, the tree of `s`.
    pub(in crate::sync_folder) fn new() -> World {
        UNLINK_HOOK.with(|hook| *hook.borrow_mut() = None);
        VIEW_HOOK.with(|hook| *hook.borrow_mut() = None);
        let rig = Rig::new();
        let token = rig.open().expect("open").token;
        let lease = rig.sessions.lease(token).unwrap();
        let k = lease.session().obj_keys().unwrap();
        let oid = |kind: u8, plain: &[u8]| oid_of(k.id, kind, plain);
        let (live, unused_p, unused_e) = (b"the leaf in use".to_vec(), b"an unused leaf".to_vec(), b"another one".to_vec());
        let absent = oid(1, b"never stored").to_text();
        // The id in `name` is a text and no reference: it must not hold anything back.
        let tree = frame(&format!(r#"{{"name":"{absent}","units":[["{}",1,2]]}}"#, oid(1, &live).to_text()));
        let tree_p = frame(&format!(r#"{{"units":[["{}",1,2]]}}"#, oid(1, &unused_p).to_text()));
        let bucket = b"[]".to_vec();
        let ids = (oid(6, &bucket), oid(2, &tree), oid(2, &tree_p), oid(1, &unused_p));
        for (pack, kind, plain) in [('t', 2u8, &tree), ('b', 6, &bucket), ('k', 1, &live), ('p', 1, &unused_p), ('e', 1, &unused_e), ('s', 2, &tree_p)] {
            let mut writer = PackWriter::new(lease.session().sink()).unwrap();
            writer.add_object(&k, kind, oid(kind, plain), plain, 64).unwrap();
            writer.finish(&k, &id(pack)).unwrap();
        }
        let (kid, kenc) = (*k.id, *k.enc);
        drop(lease);
        let world = World { rig, kid, kenc, bucket: ids.0, tree: ids.1, tree_p: ids.2, leaf_p: ids.3 };
        world.root('h', &[], &[], world.tree);
        world.plant_record(|_| {});
        world
    }

    /// A new pack `c` that holds one object, written by the real writer.
    pub(in crate::sync_folder) fn add_pack(&self, c: char, kind: u8, plain: &[u8]) -> Id32 {
        self.rig.sessions.revoke_on_reload();
        let token = self.rig.open().expect("open").token;
        let lease = self.rig.sessions.lease(token).unwrap();
        let k = lease.session().obj_keys().unwrap();
        let oid = oid_of(k.id, kind, plain);
        let mut writer = PackWriter::new(lease.session().sink()).unwrap();
        writer.add_object(&k, kind, oid, plain, 64).unwrap();
        writer.finish(&k, &id(c)).unwrap();
        oid
    }

    /// A complete root body; `supersedes` and `lineage` are given as root letters.
    pub(in crate::sync_folder) fn body(&self, c: char, lineage: &[char], supersedes: &[char], manifest: Id32) -> Value {
        let texts = |ids: &[char]| ids.iter().map(|c| id(*c).as_str().to_owned()).collect::<Vec<_>>();
        let (lineage, supersedes) = (texts(lineage), texts(supersedes));
        fn refs(ids: &[String]) -> Box<[&str]> {
            ids.iter().map(String::as_str).collect::<Vec<_>>().into_boxed_slice()
        }
        let mut body = full_root_body(
            id(c).as_str(),
            folder().as_str(),
            lineage.first().map(String::as_str),
            &refs(&lineage),
            &refs(&supersedes),
            &manifest.to_text(),
        );
        body["assets"] = json!(vec![self.bucket.to_text(); 256]);
        body["inlays"] = json!(vec![self.bucket.to_text(); 64]);
        body
    }

    pub(in crate::sync_folder) fn sealed(&self, c: char, body: &Value) -> Vec<u8> {
        let k = ObjKeys { id: &self.kid, enc: &self.kenc };
        seal_self(&k, KIND_ROOT, &serde_json::to_vec(body).unwrap(), 64, 5, root_id32(k.id, &id(c)))
    }

    pub(in crate::sync_folder) fn put_root(&self, c: char, body: &Value) {
        let bytes = self.sealed(c, body);
        fs::create_dir_all(self.rig.folder_dir.join("snapshots")).unwrap();
        fs::write(self.path(&ObjName::Root(id(c))), bytes).unwrap();
    }

    pub(in crate::sync_folder) fn root(&self, c: char, lineage: &[char], supersedes: &[char], manifest: Id32) {
        self.put_root(c, &self.body(c, lineage, supersedes, manifest));
    }

    pub(in crate::sync_folder) fn path(&self, name: &ObjName) -> PathBuf {
        name.components().iter().fold(self.rig.folder_dir.clone(), |path, part| path.join(part))
    }

    pub(in crate::sync_folder) fn pack_there(&self, c: char) -> (bool, bool) {
        (self.path(&ObjName::Pack(id(c))).exists(), self.path(&ObjName::PackIndex(id(c))).exists())
    }

    pub(in crate::sync_folder) fn sizes(&self, c: char) -> [u64; 2] {
        [ObjName::Pack(id(c)), ObjName::PackIndex(id(c))].map(|name| fs::metadata(self.path(&name)).unwrap().len())
    }

    pub(in crate::sync_folder) fn record(&self) -> BaseFile {
        match self.rig.base_store().read(&RealOps) {
            BaseState::Ok(file) => file,
            other => panic!("{other:?}"),
        }
    }

    pub(in crate::sync_folder) fn ages(&self) -> Map<String, Value> {
        self.record().gc
    }

    /// Writes the record with the head as its base, keeping the ages it has.
    pub(in crate::sync_folder) fn plant_record(&self, edit: impl FnOnce(&mut BaseFile)) {
        let mut file = match self.rig.base_store().read(&RealOps) {
            BaseState::Ok(file) => file,
            _ => BaseFile::fresh(&folder()),
        };
        file.base = Some(BaseInfo {
            snap_id: id('h').as_str().to_owned(),
            state: "st-h".to_owned(),
            manifest_oid: self.tree.to_text(),
            lineage: Vec::new(),
            table_gen: 1,
            table_check: "check".to_owned(),
            supersedes: Vec::new(),
        });
        edit(&mut file);
        self.rig.base_store().write(&RealOps, &file).expect("the record");
    }

    /// Ages whose finding was made a day before `now`, for the packs named.
    pub(in crate::sync_folder) fn ripen(&self, now: u64, packs: &[char]) {
        let entries: Vec<(String, Value)> = packs
            .iter()
            .map(|c| {
                let sizes = self.sizes(*c);
                (key(*c), json!({ "firstSeen": now - 8 * DAY, "ripeAt": now - DAY, "sizes": sizes }))
            })
            .collect();
        self.plant_record(|file| {
            file.gc.extend(entries);
            file.gc.insert("lastCount".to_owned(), json!(now - DAY));
        });
    }

    /// A new session with its view taken at `now`.
    pub(in crate::sync_folder) fn viewed(&self, now: u64) -> Lease<'_> {
        self.rig.sessions.revoke_on_reload();
        let token = self.rig.open().expect("open").token;
        let mut lease = self.rig.sessions.lease(token).unwrap();
        run_view(&mut lease, &RealOps, now).expect("a view");
        lease
    }

    /// A Sync up to its verified push: the first look, then the flag the advance sets, for the
    /// root the record names as its base.
    pub(in crate::sync_folder) fn looked(&self, now: u64) -> Lease<'_> {
        let mut lease = self.viewed(now);
        run_recover_at(&mut lease, &RealOps, now).expect("recover");
        let head = self.record().base.expect("a base").snap_id;
        lease.session_mut().set_published(Id26::parse(&head));
        lease
    }

    pub(in crate::sync_folder) fn close(&self, lease: Lease<'_>) {
        let token = lease.session().token();
        drop(lease);
        self.rig.sessions.close(&RealOps, token).expect("close");
    }

    /// A whole publishing Sync at `now`.
    pub(in crate::sync_folder) fn sync(&self, now: u64) -> SweepReply {
        let mut lease = self.looked(now);
        let reply = run_sweep(&mut lease, &RealOps, now).expect("sweep");
        self.close(lease);
        reply
    }
}

pub(in crate::sync_folder) fn key(c: char) -> String {
    format!("pack:{}", id(c).as_str())
}

pub(in crate::sync_folder) fn sweep(lease: &mut Lease<'_>, now: u64) -> SweepReply {
    run_sweep(lease, &RealOps, now).expect("sweep")
}

/// Records every unlink and refuses those of `refused`.
pub(in crate::sync_folder) fn watch(refused: Vec<ObjName>) -> Rc<RefCell<Vec<ObjName>>> {
    let seen = Rc::new(RefCell::new(Vec::new()));
    let log = Rc::clone(&seen);
    UNLINK_HOOK.with(|hook| {
        *hook.borrow_mut() = Some(Box::new(move |name: &ObjName| {
            log.borrow_mut().push(name.clone());
            !refused.contains(name)
        }));
    });
    seen
}

// ---------------------------------------------------------------- S6-GC, S6-WAIT, S6-AGE

#[test]
fn s6_gc_a_due_unused_pack_goes_index_first_and_a_used_one_stays() {
    let world = World::new();
    world.ripen(NOW, &['p', 'k']);
    let unlinks = watch(Vec::new());
    let mut lease = world.looked(NOW);
    assert!(!world.ages().contains_key(&key('k')), "the age of a pack in use is off the disk at once");
    let reply = sweep(&mut lease, NOW);
    assert_eq!((reply.stop, reply.retention.stop), (None, None));
    assert_eq!((reply.packs.deleted, reply.packs.failed), (1, 0));
    assert_eq!(*unlinks.borrow(), [ObjName::PackIndex(id('p')), ObjName::Pack(id('p'))]);
    assert_eq!(world.pack_there('p'), (false, false));
    assert_eq!(world.pack_there('k'), (true, true));
    assert_eq!(world.pack_there('e'), (true, true), "unused without an age");
}

#[test]
fn s6_gc_an_rtp_stays_when_its_index_cannot_go_and_a_changed_file_is_not_deleted() {
    let world = World::new();
    world.ripen(NOW, &['p']);
    watch(vec![ObjName::PackIndex(id('p'))]);
    let reply = world.sync(NOW);
    assert_eq!((reply.packs.deleted, reply.packs.failed), (0, 1));
    assert_eq!(world.pack_there('p'), (true, true));

    // The pack grows after the first look: the sweep looks again.
    let world = World::new();
    world.ripen(NOW, &['p']);
    let unlinks = watch(Vec::new());
    let mut lease = world.looked(NOW);
    let path = world.path(&ObjName::Pack(id('p')));
    let mut bytes = fs::read(&path).unwrap();
    bytes.push(0);
    fs::write(&path, bytes).unwrap();
    sweep(&mut lease, NOW);
    assert!(unlinks.borrow().is_empty());
    assert!(!world.ages().contains_key(&key('p')));
}

#[test]
fn s6_wait_only_the_third_sync_deletes_and_a_long_session_is_no_earlier_sync() {
    let world = World::new();
    for now in [NOW, NOW + 7 * DAY, NOW + 7 * DAY + 23 * HOUR] {
        assert_eq!(world.sync(now).packs.deleted, 0, "at {now}");
        assert_eq!(world.pack_there('p'), (true, true));
    }
    // `p`, `e` and the pack of the tree no root names.
    assert_eq!(world.sync(NOW + 8 * DAY).packs.deleted, 3);
    assert_eq!(world.pack_there('p'), (false, false));
    assert_eq!(world.pack_there('k'), (true, true));

    let world = World::new();
    world.sync(NOW);
    let mut lease = world.looked(NOW + 7 * DAY);
    assert_eq!(sweep(&mut lease, NOW + 7 * DAY + 30 * HOUR).packs.deleted, 0);
    assert_eq!(world.pack_there('p'), (true, true));
}

/// A file that is due opens the way to the deletes, but not for a file found unused in this Sync.
#[test]
fn s6_wait_a_due_file_takes_no_file_along_that_this_sync_found() {
    let world = World::new();
    world.ripen(NOW, &['p', 'e']);
    world.plant_record(|file| {
        file.gc.get_mut(&key('e')).unwrap().as_object_mut().unwrap().remove("ripeAt");
    });
    let mut lease = world.looked(NOW);
    // The sweep of a session that stayed open: by its own clock the finding has settled.
    let reply = sweep(&mut lease, NOW + 30 * HOUR);
    assert_eq!((reply.stop, reply.packs.deleted), (None, 1));
    assert_eq!(world.pack_there('p'), (false, false));
    assert_eq!(world.pack_there('e'), (true, true));
}

#[test]
fn s6_age_a_session_gives_once() {
    let world = World::new();
    world.sync(NOW);
    let found = NOW + 7 * DAY;
    let mut lease = world.looked(found);
    run_recover_at(&mut lease, &RealOps, found + DAY).expect("recover again");
    assert_eq!(sweep(&mut lease, found + DAY).packs.deleted, 0);
    world.close(lease);
    assert_eq!(world.ages()[&key('p')]["ripeAt"], json!(found));
    assert_eq!(world.record().gc["lastCount"], json!(found));
}

// ---------------------------------------------------------------- S6-PINS

#[test]
fn s6_pins_pending_packs_and_held_targets_stay() {
    for kind in ["push", "pull", "held"] {
        let world = World::new();
        world.ripen(NOW, &['p', 'e']);
        world.plant_record(|file| {
            if kind == "held" {
                file.held_sides.insert("side.a".to_owned(), HeldSide { target: world.leaf_p.to_text(), at: None });
                return;
            }
            file.begin_push(&id('o'), None, 1);
            file.pending.as_mut().unwrap().packs.push(id('p').as_str().to_owned());
            if kind == "pull" {
                // The pull carries the packs of the push it follows.
                let target = PullTarget { state: "st-t".to_owned(), manifest_oid: "m-t".to_owned() };
                let pre = PullPre {
                    state: "st-r".to_owned(),
                    manifest_oid: "m-r".to_owned(),
                    base_seq: 1,
                    sides: Default::default(),
                    omitted: Vec::new(),
                };
                file.begin_pull(&id('m'), target, pre, &|_| false, 1).expect("a pull pending");
            }
        });
        let reply = world.sync(NOW);
        assert_eq!(reply.packs.deleted, 1, "{kind}: the unpinned pack goes");
        assert_eq!(world.pack_there('p'), (true, true), "{kind}");
        assert!(!world.ages().contains_key(&key('p')), "{kind}");
    }
}

// ---------------------------------------------------------------- S6-GATE, S6-LATE-NEWER

/// Changes the folder before the reads of the sweep's second view.
fn at_the_second_view(change: impl FnOnce() + 'static) {
    let mut views = 0;
    let mut change = Some(change);
    VIEW_HOOK.with(|hook| {
        *hook.borrow_mut() = Some(Box::new(move || {
            views += 1;
            if views == 2 {
                if let Some(change) = change.take() {
                    change();
                }
            }
        }));
    });
}

#[test]
fn s6_gate_each_stop_keeps_the_files_and_is_reported() {
    // The stop, the time of the sweep, and what changes after the first look of the session.
    let rows: [(&str, u64, fn(&World)); 12] = [
        ("delete-rules", NOW, |w| {
            let mut body = w.body('o', &['h'], &[], w.tree);
            body["max"]["deleteRules"] = json!(2);
            w.put_root('o', &body);
        }),
        ("clock", NOW, |w| {
            let mut body = w.body('o', &['h'], &[], w.tree);
            body["createdAt"] = json!(NOW + DAY);
            w.put_root('o', &body);
        }),
        // The folder listed the bucket pack and it is gone at the read.
        ("vanished", NOW, |w| {
            let bucket = w.path(&ObjName::Pack(id('b')));
            at_the_second_view(move || fs::remove_file(bucket).unwrap());
        }),
        ("io", NOW, |w| {
            let bucket = w.path(&ObjName::Pack(id('b')));
            at_the_second_view(move || {
                fs::remove_file(&bucket).unwrap();
                fs::create_dir(&bucket).unwrap();
            });
        }),
        // The sweep comes more than eight days after the first look.
        ("absence", NOW + 9 * DAY, |_| {}),
        ("damaged-root", NOW, |w| fs::write(w.path(&ObjName::Root(id('o'))), b"not a root").unwrap()),
        ("blocked", NOW, |w| {
            let tmp = w.rig.folder_dir.join("tmp");
            let _ = fs::remove_dir_all(&tmp);
            fs::write(tmp, b"a file").unwrap();
        }),
        // An empty `snapshots/`, and a missing one.
        ("no-head", NOW, |w| fs::remove_file(w.path(&ObjName::Root(id('h')))).unwrap()),
        ("no-head", NOW, |w| fs::remove_dir_all(w.rig.folder_dir.join("snapshots")).unwrap()),
        ("damaged-index", NOW, |w| {
            for (from, to) in [(ObjName::Pack(id('k')), ObjName::Pack(id('r'))), (ObjName::PackIndex(id('k')), ObjName::PackIndex(id('r')))] {
                fs::create_dir_all(w.path(&to).parent().unwrap()).unwrap();
                fs::copy(w.path(&from), w.path(&to)).unwrap();
            }
        }),
        ("arriving", NOW, |w| {
            let name = ObjName::PackIndex(id('r'));
            fs::create_dir_all(w.path(&name).parent().unwrap()).unwrap();
            fs::write(w.path(&name), b"part of an index").unwrap();
        }),
        ("incomplete", NOW, |w| w.root('o', &['h'], &[], oid_of(&[7u8; 32], 2, b"not here"))),
    ];
    for (row, (stop, at, change)) in rows.into_iter().enumerate() {
        let world = World::new();
        world.ripen(NOW, &['p']);
        let mut lease = world.looked(NOW);
        change(&world);
        let unlinks = watch(Vec::new());
        let reply = sweep(&mut lease, at);
        assert_eq!(reply.stop, Some(stop), "row {row}: {stop}");
        assert!(unlinks.borrow().iter().all(|name| !matches!(name, ObjName::Pack(_) | ObjName::PackIndex(_))), "row {row}");
        assert_eq!(world.pack_there('p'), (true, true), "row {row}");
        if stop == "clock" || stop == "delete-rules" {
            let by = reply.by.expect("the sync behind the stop");
            let at = if stop == "clock" { NOW + DAY } else { 1 };
            assert_eq!((by.snap_id.as_str(), by.device.as_str(), by.created_at), (id('o').as_str(), "PC", at), "{stop}");
        }
    }
}

#[test]
fn s6_gate_stays_open_for_an_id_text_that_is_no_reference() {
    // The head's tree holds the text of an id that no pack has.
    let world = World::new();
    world.ripen(NOW, &['p']);
    let reply = world.sync(NOW);
    assert_eq!((reply.stop, reply.packs.deleted), (None, 1));
}

#[test]
fn s6_late_newer_the_sweep_touches_nothing_and_writes_nothing() {
    for (cause, late) in [("max", "newer"), ("req", "newer"), ("copy", "set-up-twice")] {
        let world = World::new();
        world.ripen(NOW, &['p']);
        let mut lease = world.looked(NOW);
        if cause != "copy" {
            let mut body = world.body('o', &['h'], &[], world.tree);
            if cause == "max" {
                body["max"]["frameFmt"] = json!(9);
            } else {
                body["manifest"]["req"] = json!(["a-later-feature"]);
            }
            world.put_root('o', &body);
        } else {
            fs::write(world.rig.folder_dir.join("risutanium-sync (1).json"), b"{}").unwrap();
        }
        let before = fs::read(world.rig.base_path()).unwrap();
        let unlinks = watch(Vec::new());
        let reply = sweep(&mut lease, NOW);
        assert_eq!((reply.stop, reply.retention.stop), (Some(late), Some(late)));
        assert!(unlinks.borrow().is_empty(), "{late}");
        world.close(lease);
        assert_eq!(fs::read(world.rig.base_path()).unwrap(), before, "{late}: the close included");
    }
}

// ---------------------------------------------------------------- S6-FLAG, S6-FRESH

#[test]
fn s6_flag_only_a_verified_push_of_this_session_sweeps() {
    let rig = Rig::new();
    let token = rig.open().unwrap().token;
    let mut lease = rig.sessions.lease(token).unwrap();
    assert_eq!(sweep(&mut lease, NOW).stop, Some("not-verified"));

    let closure = push_to_root(&mut lease, 'a', 1, "st-a", None, &[]);
    assert_eq!(sweep(&mut lease, NOW).stop, Some("not-verified"), "published, not verified");
    run_verify(&mut lease, &RealOps, &closure_bytes(&closure)).expect("verified");
    crate::sync_folder::push::run_advance(&mut lease, &RealOps).expect("adopted");
    assert_ne!(sweep(&mut lease, NOW).stop, Some("not-verified"));

    run_view(&mut lease, &RealOps, NOW).unwrap();
    run_begin(&mut lease, &RealOps, id('c').as_str(), None, NOW).expect("a begin");
    assert_eq!(sweep(&mut lease, NOW).stop, Some("not-verified"), "after a later begin");
}

#[test]
fn s6_flag_a_pull_begin_ends_the_right_to_delete() {
    let world = two_due();
    let mut lease = world.looked(NOW);
    run_pull_begin(&mut lease, &RealOps, &begin_body('t'), NOW).expect("a pull begins");
    let unlinks = watch(Vec::new());
    let reply = sweep(&mut lease, NOW);
    assert_eq!((reply.stop, reply.retention.stop), (Some("not-verified"), Some("not-verified")));
    assert!(unlinks.borrow().is_empty());
}

#[test]
fn s6_late_newer_a_later_sweep_of_the_stopped_session_touches_nothing() {
    let world = two_due();
    let mut lease = world.looked(NOW);
    let mut body = world.body('o', &['h'], &[], world.tree);
    body["max"]["frameFmt"] = json!(9);
    world.put_root('o', &body);
    assert_eq!(sweep(&mut lease, NOW).stop, Some("newer"));
    fs::remove_file(world.path(&ObjName::Root(id('o')))).unwrap();
    let unlinks = watch(Vec::new());
    let reply = sweep(&mut lease, NOW);
    assert_eq!((reply.stop, reply.retention.stop), (Some("io"), Some("io")));
    assert!(unlinks.borrow().is_empty());
    assert!(world.path(&ObjName::Root(id('a'))).exists());
    assert_eq!(world.pack_there('p'), (true, true));
}

#[test]
fn s6_late_newer_after_retention_ran_only_the_files_report_the_stop() {
    let world = two_due();
    let mut body = world.body('o', &['h'], &[], world.tree);
    body["max"]["frameFmt"] = json!(9);
    let bytes = world.sealed('o', &body);
    let mut lease = world.looked(NOW);
    let late = world.path(&ObjName::Root(id('o')));
    UNLINK_HOOK.with(|hook| {
        *hook.borrow_mut() = Some(Box::new(move |_: &ObjName| {
            fs::write(&late, &bytes).unwrap();
            true
        }));
    });
    let reply = sweep(&mut lease, NOW);
    assert_eq!((reply.stop, reply.retention.stop, reply.retention.deleted), (Some("newer"), None, 1));
    assert_eq!(world.pack_there('p'), (true, true));
}

#[cfg(unix)]
fn set_mode(path: &std::path::Path, mode: u32) {
    use std::os::unix::fs::PermissionsExt;
    fs::set_permissions(path, fs::Permissions::from_mode(mode)).unwrap();
}

/// A directory that cannot be listed is a real read error of the folder.
#[cfg(unix)]
#[test]
fn s6_gate_a_folder_that_cannot_be_listed_is_the_io_row() {
    // The first view of the sweep: both stops.
    let world = two_due();
    let mut lease = world.looked(NOW);
    let packs = world.rig.folder_dir.join("packs");
    set_mode(&packs, 0o000);
    let unlinks = watch(Vec::new());
    let reply = run_sweep(&mut lease, &RealOps, NOW);
    set_mode(&packs, 0o755);
    let reply = reply.expect("a reply, not an error");
    assert_eq!((reply.stop, reply.retention.stop), (Some("io"), Some("io")));
    assert!(unlinks.borrow().is_empty());

    // The second view: what retention reached stays in the reply.
    let world = two_due();
    let mut lease = world.looked(NOW);
    let tmp = world.rig.folder_dir.join("tmp");
    let locked = tmp.clone();
    UNLINK_HOOK.with(|hook| {
        *hook.borrow_mut() = Some(Box::new(move |_: &ObjName| {
            set_mode(&locked, 0o000);
            true
        }));
    });
    let reply = run_sweep(&mut lease, &RealOps, NOW);
    set_mode(&tmp, 0o755);
    let reply = reply.expect("a reply, not an error");
    assert_eq!((reply.stop, reply.retention.stop, reply.retention.deleted), (Some("io"), None, 1));
    assert_eq!((reply.packs.deleted, world.pack_there('p')), (0, (true, true)));

    // A reload during the same read: the call fails.
    let world = two_due();
    let mut lease = world.looked(NOW);
    let tmp = world.rig.folder_dir.join("tmp");
    let locked = tmp.clone();
    let sessions = std::sync::Arc::clone(&world.rig.sessions);
    UNLINK_HOOK.with(|hook| {
        *hook.borrow_mut() = Some(Box::new(move |_: &ObjName| {
            set_mode(&locked, 0o000);
            sessions.revoke_on_reload();
            true
        }));
    });
    let reply = run_sweep(&mut lease, &RealOps, NOW);
    set_mode(&tmp, 0o755);
    assert_eq!(reply, Err(crate::sync_folder::session::SessionCode::SessionGone));
}

#[test]
fn s6_fresh_the_sweep_reads_every_index_from_disk() {
    let world = World::new();
    world.ripen(NOW, &['p']);
    let mut lease = world.looked(NOW);
    // Same size, other bytes: the cache of the process still holds the index.
    let path = world.path(&ObjName::PackIndex(id('p')));
    let mut bytes = fs::read(&path).unwrap();
    let last = bytes.len() - 1;
    bytes[last] ^= 1;
    fs::write(&path, bytes).unwrap();
    assert_eq!(sweep(&mut lease, NOW).stop, Some("damaged-index"));
    assert_eq!(world.pack_there('p'), (true, true));
}

// ---------------------------------------------------------------- S6-PRESENT

#[test]
fn s6_present_a_root_that_could_not_go_still_holds_its_packs() {
    let world = World::new();
    world.root('a', &[], &[], world.tree_p);
    world.root('c', &['a'], &[], world.tree);
    world.root('d', &['c', 'a'], &[], world.tree);
    world.root('h', &['d', 'c', 'a'], &[], world.tree);
    watch(vec![ObjName::Root(id('a'))]);
    let reply = world.sync(NOW);
    assert_eq!((reply.retention.deleted, reply.retention.failed), (0, 1));
    assert!(!world.ages().contains_key(&key('p')));

    watch(Vec::new());
    assert_eq!(world.sync(NOW + DAY).retention.deleted, 1);
    assert!(!world.path(&ObjName::Root(id('a'))).exists());
    world.sync(NOW + 2 * DAY);
    assert_eq!(world.ages()[&key('p')]["firstSeen"], json!(NOW + 2 * DAY));
}

// ---------------------------------------------------------------- S6-SKIP

/// What a row of S6-SKIP puts in the folder or the record before the first look, and what it
/// breaks between the view and the walk.
#[derive(Clone, Copy, Debug)]
enum Reason {
    Clock,
    NoHead,
    /// The bucket pack is gone at the walk's read, after the trees.
    Vanished,
    /// The bucket pack cannot be read, after the trees.
    Io,
}

/// Runs the first look of a Sync under `reason` and closes. `before` changes the folder first.
/// Also answers the ages as they stood before the look.
fn skipped(reason: Reason, before: impl FnOnce(&World)) -> (World, Map<String, Value>) {
    let world = World::new();
    world.ripen(NOW, &['p']);
    before(&world);
    match reason {
        Reason::Clock => {
            let mut body = world.body('o', &['h'], &[], world.tree);
            body["createdAt"] = json!(NOW + DAY);
            world.put_root('o', &body);
        }
        Reason::NoHead => world.plant_record(|file| file.base.as_mut().unwrap().snap_id = id('m').as_str().to_owned()),
        Reason::Vanished | Reason::Io => {}
    }
    let ages = world.ages();
    let mut lease = world.viewed(NOW);
    let bucket = world.path(&ObjName::Pack(id('b')));
    match reason {
        Reason::Vanished => fs::remove_file(&bucket).unwrap(),
        Reason::Io => {
            fs::remove_file(&bucket).unwrap();
            fs::create_dir(&bucket).unwrap();
        }
        _ => {}
    }
    run_recover_at(&mut lease, &RealOps, NOW).expect("recover");
    world.close(lease);
    (world, ages)
}

const REASONS: [Reason; 4] = [Reason::Clock, Reason::NoHead, Reason::Vanished, Reason::Io];

#[test]
fn s6_skip_nothing_is_given_and_last_count_stays() {
    for reason in REASONS {
        let (world, mut left) = skipped(reason, |_| {});
        // A walk that ended early costs a whole pack its age.
        if matches!(reason, Reason::Vanished | Reason::Io) {
            left.remove(&key('p')).expect("an age before the look");
        }
        assert_eq!(world.ages(), left, "{reason:?}: nothing gained, nothing else lost");
        assert_eq!(world.ages()["lastCount"], json!(NOW - DAY), "{reason:?}");
    }
}

#[test]
fn s6_skip_a_pack_in_use_and_a_pack_of_other_sizes_lose_their_age_all_the_same() {
    // For `Vanished` and `Io` the early end alone takes the age of `p`, so only the half file says
    // something there; `Clock` and `NoHead` bind the three causes.
    for reason in REASONS {
        // The head's tree names the leaf of `p`.
        let (world, _) = skipped(reason, |w| w.root('h', &[], &[], w.tree_p));
        assert!(!world.ages().contains_key(&key('p')), "{reason:?}: in use");

        let (world, _) = skipped(reason, |w| {
            w.plant_record(|file| file.gc.get_mut(&key('p')).unwrap()["sizes"] = json!([1, 1]));
        });
        assert!(!world.ages().contains_key(&key('p')), "{reason:?}: other sizes");

        // A tree nobody can read: whole packs lose their age, a half file keeps it.
        let (world, _) = skipped(reason, |w| {
            let half = w.path(&ObjName::Pack(id('r')));
            fs::create_dir_all(half.parent().unwrap()).unwrap();
            fs::write(half, b"half").unwrap();
            w.plant_record(|file| {
                file.gc.insert(key('r'), json!({ "firstSeen": NOW - DAY, "sizes": [4, null] }));
            });
            w.root('n', &['h'], &[], oid_of(&[7u8; 32], 2, b"not here"));
        });
        assert!(!world.ages().contains_key(&key('p')), "{reason:?}: unknown");
        assert!(world.ages().contains_key(&key('r')), "{reason:?}: a half file");
    }
}

#[test]
fn s6_skip_an_absent_tree_takes_whole_packs_only_and_so_does_an_early_end() {
    let with_half = || {
        let world = World::new();
        world.ripen(NOW, &['p']);
        let half = world.path(&ObjName::Pack(id('r')));
        fs::create_dir_all(half.parent().unwrap()).unwrap();
        fs::write(half, b"half").unwrap();
        world.plant_record(|file| {
            file.gc.insert(key('r'), json!({ "firstSeen": NOW - DAY, "sizes": [4, null] }));
        });
        world
    };
    let world = with_half();
    world.root('o', &['h'], &[], oid_of(&[7u8; 32], 2, b"not here"));
    let lease = world.looked(NOW);
    world.close(lease);
    assert!(!world.ages().contains_key(&key('p')));
    assert!(world.ages().contains_key(&key('r')), "a half file does not depend on the trees");

    // The head's own tree is the first read: nothing is learnt, so `p` may be in use.
    for io in [false, true] {
        let world = with_half();
        let mut lease = world.viewed(NOW);
        let tree = world.path(&ObjName::Pack(id('t')));
        fs::remove_file(&tree).unwrap();
        if io {
            fs::create_dir(&tree).unwrap();
        }
        run_recover_at(&mut lease, &RealOps, NOW).expect("recover");
        world.close(lease);
        assert!(!world.ages().contains_key(&key('p')), "io: {io}");
        assert!(world.ages().contains_key(&key('r')), "io: {io}: a half file");
    }
}

#[test]
fn s6_skip_after_a_week_of_skips_the_first_counting_sync_has_a_gap() {
    let world = World::new();
    world.ripen(NOW, &['p']);
    let mut body = world.body('o', &['h'], &[], world.tree);
    body["createdAt"] = json!(NOW + 8 * DAY);
    world.put_root('o', &body);
    for day in 0..8 {
        assert_eq!(world.sync(NOW + day * DAY).stop, Some("clock"), "day {day}");
    }
    assert_eq!(world.sync(NOW + 8 * DAY).packs.deleted, 0);
    assert_eq!(world.pack_there('p'), (true, true));
}

// ---------------------------------------------------------------- S6-USED

/// This PC's Keep mine over `o`: a new head that supersedes it, adopted by the run.
fn keep_mine_over_o(world: &World, lease: &mut Lease<'_>) {
    world.root('j', &['h'], &['o'], world.tree);
    let head = id('j');
    assert!(lease.session_mut().edit_base(&RealOps, |file| file.base.as_mut().unwrap().snap_id = head.as_str().to_owned()));
    lease.session_mut().set_published(Some(head));
}

/// The Syncs after the age of `p` was taken on day 8: it goes on day 18 at the earliest.
fn the_wait_starts_anew(world: &World) {
    for day in [2, 9] {
        world.sync(NOW + day * DAY);
        assert_eq!(world.pack_there('p'), (true, true), "day {day}");
    }
    world.sync(NOW + 10 * DAY);
    assert_eq!(world.pack_there('p'), (false, false));
}

#[test]
fn s6_used_a_root_seen_while_nothing_counts_takes_the_age_before_keep_mine_removes_it() {
    for no_head in [false, true] {
        let world = World::new();
        world.ripen(NOW, &['p']);
        let mut body = world.body('o', &['h'], &[], world.tree_p);
        if no_head {
            // This PC's last sync is not in the folder, and no root names it.
            world.plant_record(|file| file.base.as_mut().unwrap().snap_id = id('m').as_str().to_owned());
        } else {
            body["createdAt"] = json!(NOW + 30 * DAY);
        }
        world.put_root('o', &body);
        let mut lease = world.viewed(NOW);
        run_recover_at(&mut lease, &RealOps, NOW).expect("recover");
        keep_mine_over_o(&world, &mut lease);
        let reply = sweep(&mut lease, NOW);
        assert_eq!((reply.retention.deleted, reply.packs.deleted), (1, 0), "no head: {no_head}");
        world.close(lease);
        assert!(!world.path(&ObjName::Root(id('o'))).exists());
        assert!(!world.ages().contains_key(&key('p')), "no head: {no_head}");
        the_wait_starts_anew(&world);
    }
}

#[test]
fn s6_used_the_first_view_of_the_sweep_takes_before_retention_removes_the_root() {
    let world = World::new();
    world.root('h', &[], &['o'], world.tree);
    world.ripen(NOW, &['p']);
    let mut lease = world.looked(NOW);
    assert!(world.ages().contains_key(&key('p')), "the first look saw no root that names it");
    // The head supersedes it, so the sweep that sees it first also deletes it.
    world.root('o', &[], &[], world.tree_p);
    let reply = sweep(&mut lease, NOW);
    assert_eq!(reply.retention.deleted, 1);
    assert!(!world.ages().contains_key(&key('p')));
    world.close(lease);
    the_wait_starts_anew(&world);
}

#[test]
fn s6_used_a_root_that_arrives_between_the_looks_takes_the_age() {
    // Between the first look and view 1.
    let world = World::new();
    world.ripen(NOW, &['p']);
    let bytes = world.sealed('o', &world.body('o', &['h'], &[], world.tree_p));
    let mut lease = world.looked(NOW);
    fs::write(world.path(&ObjName::Root(id('o'))), &bytes).unwrap();
    assert_eq!(sweep(&mut lease, NOW).packs.deleted, 0);
    assert!(!world.ages().contains_key(&key('p')));
    assert_eq!(world.pack_there('p'), (true, true));

    // Between view 1 and view 2: it arrives as retention unlinks an old root.
    let world = World::new();
    world.root('a', &[], &[], world.tree);
    world.root('h', &[], &['a'], world.tree);
    world.ripen(NOW, &['p']);
    let bytes = world.sealed('o', &world.body('o', &['h'], &[], world.tree_p));
    let late = world.path(&ObjName::Root(id('o')));
    UNLINK_HOOK.with(|hook| {
        *hook.borrow_mut() = Some(Box::new(move |name: &ObjName| {
            if matches!(name, ObjName::Root(_)) {
                fs::write(&late, &bytes).unwrap();
            }
            true
        }));
    });
    let reply = world.sync(NOW);
    assert_eq!((reply.retention.deleted, reply.packs.deleted), (1, 0));
    assert!(!world.ages().contains_key(&key('p')));
    assert_eq!(world.pack_there('p'), (true, true));
}

// ---------------------------------------------------------------- S6-USED, continued

#[test]
fn s6_used_a_root_that_arrives_without_its_tree_pack_takes_the_age() {
    let world = World::new();
    world.ripen(NOW, &['p']);
    let bytes = world.sealed('o', &world.body('o', &['h'], &[], world.tree_p));
    let mut lease = world.looked(NOW);
    remove_pack(&world, 's');
    fs::write(world.path(&ObjName::Root(id('o'))), bytes).unwrap();
    assert_eq!(sweep(&mut lease, NOW).packs.deleted, 0);
    assert!(!world.ages().contains_key(&key('p')));
    assert_eq!(world.pack_there('p'), (true, true));
}

/// The listing of the cleanups of `recover` fails after the look: the loss is on disk already.
#[cfg(unix)]
#[test]
fn s6_used_the_look_of_recover_comes_before_its_cleanups() {
    let world = World::new();
    world.ripen(NOW, &['p']);
    world.root('o', &['h'], &[], world.tree_p);
    let mut lease = world.viewed(NOW);
    let tmp = world.rig.folder_dir.join("tmp");
    set_mode(&tmp, 0o000);
    let reply = run_recover_at(&mut lease, &RealOps, NOW);
    set_mode(&tmp, 0o755);
    assert_eq!(reply, Err(crate::sync_folder::session::SessionCode::Io));
    assert!(!world.ages().contains_key(&key('p')));
}

/// Two ripe unused packs, `p` and `e`, and an old root `a` that retention would delete.
pub(in crate::sync_folder) fn two_due() -> World {
    let world = World::new();
    world.root('a', &[], &[], world.tree);
    world.root('h', &[], &['a'], world.tree);
    world.ripen(NOW, &['p', 'e']);
    world
}

/// Takes the pack out of the folder, so the next look takes its age.
pub(in crate::sync_folder) fn remove_pack(world: &World, c: char) {
    fs::remove_file(world.path(&ObjName::Pack(id(c)))).unwrap();
    fs::remove_file(world.path(&ObjName::PackIndex(id(c)))).unwrap();
}
