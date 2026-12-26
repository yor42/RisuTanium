//! The first look and the sweep over a real folder: S6-AGE (one giving a session), S6-GC,
//! S6-PINS, S6-GATE, S6-LOSS, S6-USED, S6-SKIP, S6-RULES-AGE, S6-WAIT, S6-PRESENT, S6-FLAG,
//! S6-FRESH and the sweep half of S6-LATE-NEWER. Packs and roots are written by the real writers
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
use std::sync::Arc;

use serde_json::{json, Map, Value};

use super::{run_sweep, SweepReply, UNLINK_HOOK};
use crate::durable_write::RealOps;
use crate::sync_folder::base::{BaseFile, BaseInfo, BaseState, HeldSide, PullPre, PullTarget};
use crate::sync_folder::envelope::{ObjKeys, KIND_ROOT};
use crate::sync_folder::ids::{oid_of, root_id32, Id32};
use crate::sync_folder::pack::PackWriter;
use crate::sync_folder::push::{run_begin, run_recover_at, run_verify};
use crate::sync_folder::session::Lease;
use crate::sync_folder::sink::ObjName;
use crate::sync_folder::tests_envelope::seal_self;
use crate::sync_folder::tests_pull::{closure_bytes, push_to_root};
use crate::sync_folder::tests_session::{folder, id, Rig};
use crate::sync_folder::test_util::{full_root_body, FaultOps};
use crate::sync_folder::view::run_view;

const NOW: u64 = 1_700_000_000_000;
const DAY: u64 = 24 * 60 * 60 * 1000;
const HOUR: u64 = 60 * 60 * 1000;

/// A unit frame around `body`.
fn frame(body: &str) -> Vec<u8> {
    let mut out = b"RSAL\x01\x00\x00\x00".to_vec();
    out.extend_from_slice(&[0u8; 8]);
    out.extend_from_slice(body.as_bytes());
    out
}

struct World {
    rig: Rig,
    kid: [u8; 32],
    kenc: [u8; 32],
    bucket: Id32,
    tree: Id32,
    /// Another PC's tree, which names the leaf of pack `p`.
    tree_p: Id32,
    leaf_p: Id32,
}

impl World {
    /// The head `h` and its packs, the unused leaves of `p` and `e`, the tree of `s`.
    fn new() -> World {
        UNLINK_HOOK.with(|hook| *hook.borrow_mut() = None);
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

    /// A complete root body; `supersedes` and `lineage` are given as root letters.
    fn body(&self, c: char, lineage: &[char], supersedes: &[char], manifest: Id32) -> Value {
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

    fn sealed(&self, c: char, body: &Value) -> Vec<u8> {
        let k = ObjKeys { id: &self.kid, enc: &self.kenc };
        seal_self(&k, KIND_ROOT, &serde_json::to_vec(body).unwrap(), 64, 5, root_id32(k.id, &id(c)))
    }

    fn put_root(&self, c: char, body: &Value) {
        let bytes = self.sealed(c, body);
        fs::create_dir_all(self.rig.folder_dir.join("snapshots")).unwrap();
        fs::write(self.path(&ObjName::Root(id(c))), bytes).unwrap();
    }

    fn root(&self, c: char, lineage: &[char], supersedes: &[char], manifest: Id32) {
        self.put_root(c, &self.body(c, lineage, supersedes, manifest));
    }

    fn path(&self, name: &ObjName) -> PathBuf {
        name.components().iter().fold(self.rig.folder_dir.clone(), |path, part| path.join(part))
    }

    fn pack_there(&self, c: char) -> (bool, bool) {
        (self.path(&ObjName::Pack(id(c))).exists(), self.path(&ObjName::PackIndex(id(c))).exists())
    }

    fn sizes(&self, c: char) -> [u64; 2] {
        [ObjName::Pack(id(c)), ObjName::PackIndex(id(c))].map(|name| fs::metadata(self.path(&name)).unwrap().len())
    }

    fn record(&self) -> BaseFile {
        match self.rig.base_store().read(&RealOps) {
            BaseState::Ok(file) => file,
            other => panic!("{other:?}"),
        }
    }

    fn ages(&self) -> Map<String, Value> {
        self.record().gc
    }

    /// Writes the record with the head as its base, keeping the ages it has.
    fn plant_record(&self, edit: impl FnOnce(&mut BaseFile)) {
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
    fn ripen(&self, now: u64, packs: &[char]) {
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
    fn viewed(&self, now: u64) -> Lease<'_> {
        self.rig.sessions.revoke_on_reload();
        let token = self.rig.open().expect("open").token;
        let mut lease = self.rig.sessions.lease(token).unwrap();
        run_view(&mut lease, &RealOps, now).expect("a view");
        lease
    }

    /// A Sync up to its verified push: the first look, then the flag the advance sets.
    fn looked(&self, now: u64) -> Lease<'_> {
        let mut lease = self.viewed(now);
        run_recover_at(&mut lease, &RealOps, now).expect("recover");
        lease.session_mut().set_published(Some(id('h')));
        lease
    }

    fn close(&self, lease: Lease<'_>) {
        let token = lease.session().token();
        drop(lease);
        self.rig.sessions.close(&RealOps, token).expect("close");
    }

    /// A whole publishing Sync at `now`.
    fn sync(&self, now: u64) -> SweepReply {
        let mut lease = self.looked(now);
        let reply = run_sweep(&mut lease, &RealOps, now).expect("sweep");
        self.close(lease);
        reply
    }
}

fn key(c: char) -> String {
    format!("pack:{}", id(c).as_str())
}

fn sweep(lease: &mut Lease<'_>, now: u64) -> SweepReply {
    run_sweep(lease, &RealOps, now).expect("sweep")
}

/// Records every unlink and refuses those of `refused`.
fn watch(refused: Vec<ObjName>) -> Rc<RefCell<Vec<ObjName>>> {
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

#[test]
fn s6_gate_each_stop_keeps_the_files_and_is_reported() {
    let rows: [(&str, fn(&World)); 8] = [
        ("delete-rules", |w| {
            let mut body = w.body('o', &['h'], &[], w.tree);
            body["max"]["deleteRules"] = json!(2);
            w.put_root('o', &body);
        }),
        ("clock", |w| {
            let mut body = w.body('o', &['h'], &[], w.tree);
            body["createdAt"] = json!(NOW + DAY);
            w.put_root('o', &body);
        }),
        ("damaged-root", |w| fs::write(w.path(&ObjName::Root(id('o'))), b"not a root").unwrap()),
        ("blocked", |w| {
            let tmp = w.rig.folder_dir.join("tmp");
            let _ = fs::remove_dir_all(&tmp);
            fs::write(tmp, b"a file").unwrap();
        }),
        ("no-head", |w| fs::remove_file(w.path(&ObjName::Root(id('h')))).unwrap()),
        ("damaged-index", |w| {
            for (from, to) in [(ObjName::Pack(id('k')), ObjName::Pack(id('r'))), (ObjName::PackIndex(id('k')), ObjName::PackIndex(id('r')))] {
                fs::create_dir_all(w.path(&to).parent().unwrap()).unwrap();
                fs::copy(w.path(&from), w.path(&to)).unwrap();
            }
        }),
        ("arriving", |w| {
            let name = ObjName::PackIndex(id('r'));
            fs::create_dir_all(w.path(&name).parent().unwrap()).unwrap();
            fs::write(w.path(&name), b"part of an index").unwrap();
        }),
        ("incomplete", |w| w.root('o', &['h'], &[], oid_of(&[7u8; 32], 2, b"not here"))),
    ];
    for (stop, change) in rows {
        let world = World::new();
        world.ripen(NOW, &['p']);
        let mut lease = world.looked(NOW);
        // The change arrives after the first look of this session.
        change(&world);
        let unlinks = watch(Vec::new());
        let reply = sweep(&mut lease, NOW);
        assert_eq!(reply.stop, Some(stop), "{stop}");
        assert!(unlinks.borrow().iter().all(|name| !matches!(name, ObjName::Pack(_) | ObjName::PackIndex(_))), "{stop}");
        assert_eq!(world.pack_there('p'), (true, true), "{stop}");
        if stop == "clock" || stop == "delete-rules" {
            let by = reply.by.expect("the sync behind the stop");
            assert_eq!((by.snap_id.as_str(), by.device.as_str()), (id('o').as_str(), "PC"), "{stop}");
        }
    }
}

#[test]
fn s6_late_newer_the_sweep_touches_nothing_and_writes_nothing() {
    for late in ["newer", "set-up-twice"] {
        let world = World::new();
        world.ripen(NOW, &['p']);
        let mut lease = world.looked(NOW);
        if late == "newer" {
            let mut body = world.body('o', &['h'], &[], world.tree);
            body["max"]["frameFmt"] = json!(9);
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
fn skipped(reason: Reason, before: impl FnOnce(&World)) -> World {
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
    world
}

const REASONS: [Reason; 4] = [Reason::Clock, Reason::NoHead, Reason::Vanished, Reason::Io];

#[test]
fn s6_skip_nothing_is_given_and_last_count_stays() {
    for reason in REASONS {
        let world = skipped(reason, |_| {});
        assert_eq!(world.ages().len(), 2, "{reason:?}: nothing gained");
        assert_eq!(world.ages()["lastCount"], json!(NOW - DAY), "{reason:?}");
        assert_eq!(world.ages()[&key('p')]["ripeAt"], json!(NOW - DAY), "{reason:?}");
    }
}

#[test]
fn s6_skip_a_pack_in_use_and_a_pack_of_other_sizes_lose_their_age_all_the_same() {
    for reason in REASONS {
        // The head's tree names the leaf of `p`; it is read before the read that fails.
        let world = skipped(reason, |w| w.root('h', &[], &[], w.tree_p));
        assert!(!world.ages().contains_key(&key('p')), "{reason:?}: in use");

        let world = skipped(reason, |w| {
            w.plant_record(|file| file.gc.get_mut(&key('p')).unwrap()["sizes"] = json!([1, 1]));
        });
        assert!(!world.ages().contains_key(&key('p')), "{reason:?}: other sizes");
    }
}

#[test]
fn s6_skip_an_absent_tree_takes_whole_packs_only_and_an_early_end_takes_none_by_itself() {
    let world = World::new();
    world.ripen(NOW, &['p']);
    let half = ObjName::Pack(id('r'));
    fs::create_dir_all(world.path(&half).parent().unwrap()).unwrap();
    fs::write(world.path(&half), b"half").unwrap();
    world.plant_record(|file| {
        file.gc.insert(key('r'), json!({ "firstSeen": NOW - DAY, "sizes": [4, null] }));
    });
    world.root('o', &['h'], &[], oid_of(&[7u8; 32], 2, b"not here"));
    let lease = world.looked(NOW);
    world.close(lease);
    assert!(!world.ages().contains_key(&key('p')));
    assert!(world.ages().contains_key(&key('r')), "a half file does not depend on the trees");

    // The head's own tree is the first read: nothing is learnt, so the age of `p` stays.
    for io in [false, true] {
        let world = World::new();
        world.ripen(NOW, &['p']);
        let mut lease = world.viewed(NOW);
        let tree = world.path(&ObjName::Pack(id('t')));
        fs::remove_file(&tree).unwrap();
        if io {
            fs::create_dir(&tree).unwrap();
        }
        run_recover_at(&mut lease, &RealOps, NOW).expect("recover");
        world.close(lease);
        assert!(world.ages().contains_key(&key('p')), "io: {io}");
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

#[test]
fn s6_used_a_root_seen_under_a_wrong_clock_takes_the_age_before_it_leaves() {
    let world = World::new();
    world.ripen(NOW, &['p']);
    let mut body = world.body('o', &['h'], &[], world.tree_p);
    body["createdAt"] = json!(NOW + 30 * DAY);
    world.put_root('o', &body);
    assert_eq!(world.sync(NOW).packs.deleted, 0);
    assert!(!world.ages().contains_key(&key('p')));
    fs::remove_file(world.path(&ObjName::Root(id('o')))).unwrap();
    for day in [2, 9] {
        world.sync(NOW + day * DAY);
        assert_eq!(world.pack_there('p'), (true, true), "day {day}");
    }
    world.sync(NOW + 10 * DAY);
    assert_eq!(world.pack_there('p'), (false, false));
}

#[test]
fn s6_used_the_first_view_of_the_sweep_takes_before_retention_removes_the_root() {
    let world = World::new();
    world.root('o', &[], &[], world.tree_p);
    world.root('h', &[], &['o'], world.tree);
    world.ripen(NOW, &['p']);
    let mut lease = world.viewed(NOW);
    // The head's tree is away at the walk of the first look, which ends before the tree of `o`.
    let tree = world.path(&ObjName::Pack(id('t')));
    let bytes = fs::read(&tree).unwrap();
    fs::remove_file(&tree).unwrap();
    run_recover_at(&mut lease, &RealOps, NOW).expect("recover");
    fs::write(&tree, bytes).unwrap();
    lease.session_mut().set_published(Some(id('h')));
    let reply = sweep(&mut lease, NOW);
    assert_eq!(reply.retention.deleted, 1);
    assert!(!world.ages().contains_key(&key('p')));
    world.close(lease);
    assert_eq!(world.sync(NOW + DAY).packs.deleted, 0);
    assert_eq!(world.pack_there('p'), (true, true));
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

// ---------------------------------------------------------------- S6-LOSS

/// Two ripe unused packs, `p` and `e`, and an old root `a` that retention would delete.
fn two_due() -> World {
    let world = World::new();
    world.root('a', &[], &[], world.tree);
    world.root('h', &[], &['a'], world.tree);
    world.ripen(NOW, &['p', 'e']);
    world
}

/// Takes the pack out of the folder, so the next look takes its age.
fn remove_pack(world: &World, c: char) {
    fs::remove_file(world.path(&ObjName::Pack(id(c)))).unwrap();
    fs::remove_file(world.path(&ObjName::PackIndex(id(c)))).unwrap();
}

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
