//! S6-MARK, the `Mark` half of S6-MARK-FAIL, and S6-KNOWN. The trees are `ts.s6.tree`, built
//! by the page's own writers, one per module layout, sealed into real packs and a real root on
//! the in-memory sink. The walk reads only unit bodies and buckets, so every other oid gets a
//! made-up location. `cargo test --lib sync_folder::gc::tests_mark` selects them.

use std::cell::Cell;
use std::collections::{BTreeMap, BTreeSet};

use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use serde_json::{json, Value};

use super::mark::{mark, Mark};
use super::WalkEnd;
use crate::sync_folder::envelope::{Entry, KIND_ROOT, ObjKeys};
use crate::sync_folder::ids::{oid_of, root_id32, Id32};
use crate::sync_folder::pack::PackWriter;
use crate::sync_folder::sink::{Capability, Deleted, Id26, Listing, ObjName, OwnDir, Published, SetAside, SinkCode, SinkError, StrayRef, SyncSink};
use crate::sync_folder::test_mem_sink::{MemSink, MemSynced, MemTemp};
use crate::sync_folder::tests_envelope::{seal_self, Keys};
use crate::sync_folder::tests_session::id;
use crate::sync_folder::tests_vectors::ts_s6_tree;
use crate::sync_folder::view::{build_view, BadSet, Location, ViewCache, ViewData};

/// The unit bodies and buckets of the vector, by oid.
type Pool = BTreeMap<Id32, (u8, Vec<u8>)>;

struct Vector {
    section: Value,
    folder: Id26,
    keys: Keys,
    snap: Id26,
    pool: Pool,
}

fn oid(text: &str) -> Id32 {
    Id32::parse(text).expect("an oid")
}

impl Vector {
    fn read() -> Vector {
        let (section, folder, keys) = ts_s6_tree();
        let snap = Id26::parse(section["snapId"].as_str().unwrap()).unwrap();
        let pool = section["objects"]
            .as_array()
            .unwrap()
            .iter()
            .map(|row| {
                let plain = STANDARD.decode(row[2].as_str().unwrap()).unwrap();
                (oid(row[1].as_str().unwrap()), (row[0].as_u64().unwrap() as u8, plain))
            })
            .collect();
        Vector { section, folder, keys, snap, pool }
    }

    /// The root body of a tree as the writer made it, its bucket lists filled out.
    fn root(&self, stored: &Value) -> Value {
        let mut root = stored.clone();
        for list in ["assets", "inlays"] {
            let held = &stored[list];
            let mut full = vec![held["fill"].clone(); held["len"].as_u64().unwrap() as usize];
            for (at, item) in held["set"].as_object().unwrap() {
                full[at.parse::<usize>().unwrap()] = item.clone();
            }
            root[list] = Value::Array(full);
        }
        root
    }

    /// Every oid the page's walk reaches in tree `at`.
    fn closure(&self, at: usize) -> BTreeSet<Id32> {
        self.section["trees"][at]["closure"].as_str().unwrap().split(' ').map(oid).collect()
    }

    /// The oids of a closure that are no unit body and no bucket.
    fn leaves(&self, closure: &BTreeSet<Id32>) -> Vec<Id32> {
        closure.iter().filter(|oid| !self.pool.contains_key(*oid)).copied().collect()
    }

    fn tree_root(&self, at: usize) -> Value {
        self.root(&self.section["trees"][at]["root"])
    }
}

fn write_pack(sink: &MemSink, keys: &ObjKeys, pack: &Id26, objects: &[(Id32, u8, Vec<u8>)]) {
    let mut writer = PackWriter::new(sink).unwrap();
    for (oid, kind, plain) in objects {
        writer.add_object(keys, *kind, *oid, plain, 64).unwrap();
    }
    writer.finish(keys, pack).unwrap();
}

fn put_root(sink: &MemSink, keys: &ObjKeys, snap: &Id26, body: &Value) {
    let plain = serde_json::to_vec(body).unwrap();
    sink.put_raw(ObjName::Root(snap.clone()), &seal_self(keys, KIND_ROOT, &plain, 64, 5, root_id32(keys.id, snap)));
}

/// A location for an object no walk reads.
fn add_leaf(view: &mut ViewData, leaf: Id32) {
    let entry = Entry { oid: leaf, offset: 0, len: 1, plain_len: 0, chunk_size: 64, kind: 1 };
    view.locations.insert(leaf, vec![Location { pack: id('v'), entry, rtp_size: 1, pack_len: 1 }]);
}

/// A folder holding one root and the objects of `packs`, with the view of it and the leaves of
/// `closure` added.
fn folder(vector: &Vector, root: &Value, packs: &[(Id26, Vec<(Id32, u8, Vec<u8>)>)], closure: &BTreeSet<Id32>) -> (MemSink, ViewData) {
    let sink = MemSink::new();
    let keys = vector.keys.obj();
    for (pack, objects) in packs {
        write_pack(&sink, &keys, pack, objects);
    }
    put_root(&sink, &keys, &vector.snap, root);
    let mut view = build_view(&sink, &keys, &mut ViewCache::default(), &vector.folder, &|| false).expect("a view");
    assert!(view.rejected.is_empty(), "the root of the vector is one the page reads");
    for leaf in vector.leaves(closure) {
        add_leaf(&mut view, leaf);
    }
    (sink, view)
}

fn pooled(vector: &Vector) -> Vec<(Id32, u8, Vec<u8>)> {
    vector.pool.iter().map(|(oid, (kind, plain))| (*oid, *kind, plain.clone())).collect()
}

/// The folder of tree `at` with every object and leaf in it.
fn whole_tree(vector: &Vector, at: usize) -> (MemSink, ViewData) {
    folder(vector, &vector.tree_root(at), &[(id('p'), pooled(vector))], &vector.closure(at))
}

fn walk<S: SyncSink>(sink: &S, vector: &Vector, view: &ViewData, bad: &mut BadSet) -> Mark {
    mark(sink, &vector.keys.obj(), view, bad, &view.roots, &|| false)
}

/// The oids that stand directly after the two bytes `open` in a body: `["` before a Ref, `,"`
/// before the oid of a bucket row.
fn oids_after(plain: &[u8], open: &[u8; 2]) -> Vec<Id32> {
    plain
        .windows(55)
        .filter(|window| window[..2] == open[..] && window[54] == b'"')
        .filter_map(|window| std::str::from_utf8(&window[2..54]).ok().and_then(Id32::parse))
        .collect()
}

#[test]
fn s6_mark_live_holds_the_page_walk_and_the_named_oids_are_its_children() {
    let vector = Vector::read();
    for at in 0..2 {
        let closure = vector.closure(at);
        let (sink, view) = whole_tree(&vector, at);
        let found = walk(&sink, &vector, &view, &mut BadSet::default());
        assert_eq!((found.end, found.unknown, found.newer), (WalkEnd::Whole, false, false), "tree {at}");
        assert_eq!(found.gaps, BTreeMap::from([(vector.snap.clone(), 0)]), "tree {at}: nothing is named beside the closure");
        assert!(found.known());
        assert!(closure.iter().all(|oid| found.live.contains(oid)), "tree {at}: live misses nothing");

        // Without the made-up locations, the gaps count exactly the named leaves.
        let mut bare = view.clone();
        let leaves = vector.leaves(&closure);
        for leaf in &leaves {
            bare.locations.remove(leaf);
        }
        let found = walk(&sink, &vector, &bare, &mut BadSet::default());
        assert_eq!(found.gaps[&vector.snap], leaves.len() as u64, "tree {at}");
        assert!(!found.known());
        assert!(closure.iter().all(|oid| found.live.contains(oid)));
    }
}

#[test]
fn s6_mark_an_unknown_workspace_field_that_spells_a_ref_is_a_gap_and_live_misses_nothing() {
    let vector = Vector::read();
    let closure = vector.closure(1);
    let imitated = oid(vector.section["named"].as_str().unwrap());
    let root = vector.root(&vector.section["workspaceExtra"]);
    let (sink, mut view) = folder(&vector, &root, &[(id('p'), pooled(&vector))], &closure);
    let found = walk(&sink, &vector, &view, &mut BadSet::default());
    assert_eq!(found.gaps[&vector.snap], 1);
    assert!(found.unknown, "a named oid without a location at a reference position");
    assert!(found.live.contains(&imitated));
    assert!(vector.leaves(&closure).iter().all(|oid| found.live.contains(oid)));

    add_leaf(&mut view, imitated);
    let found = walk(&sink, &vector, &view, &mut BadSet::default());
    assert_eq!(found.gaps[&vector.snap], 0);
    assert!(found.known());
}

#[test]
fn s6_known_an_absent_object_is_judged_by_the_place_that_names_it() {
    let vector = Vector::read();
    let root = vector.tree_root(0);
    let manifest = oid(root["manifest"]["oid"].as_str().unwrap());
    let children = oids_after(&vector.pool[&manifest].1, b"[\"");
    let shard = children
        .iter()
        .find(|child| vector.pool.get(*child).is_some_and(|(_, plain)| !oids_after(plain, b"[\"").is_empty()))
        .expect("a unit body below the manifest with references");
    let grandchild = oids_after(&vector.pool[shard].1, b"[\"")[0];
    let (bucket, item) = root["assets"]
        .as_array()
        .unwrap()
        .iter()
        .map(|value| oid(value.as_str().unwrap()))
        .find_map(|bucket| oids_after(&vector.pool[&bucket].1, b",\"").first().map(|item| (bucket, *item)))
        .expect("a bucket with a row");
    let omitted = oid(root["omitted"]["list"].as_str().unwrap());
    let side = oid(root["side"]["side.iris"].as_str().unwrap());

    let cases = [
        ("the manifest", manifest, false),
        ("a bucket", bucket, false),
        ("the omitted list", omitted, false),
        ("a child of the manifest", children[0], false),
        ("a child of a unit body below it", grandchild, false),
        ("a bucket row", item, true),
        ("a side", side, true),
    ];
    for (name, absent, known) in cases {
        let (sink, mut view) = whole_tree(&vector, 0);
        assert!(view.locations.remove(&absent).is_some(), "{name}: it was there");
        let found = walk(&sink, &vector, &view, &mut BadSet::default());
        assert_eq!(found.known(), known, "{name}");
        assert!(found.gaps[&vector.snap] >= 1, "{name}");
        if known {
            assert_eq!(found.gaps[&vector.snap], 1, "{name}");
        }
    }
}

#[test]
fn s6_mark_a_location_in_bad_is_no_good_location() {
    let vector = Vector::read();
    let (sink, view) = whole_tree(&vector, 0);
    let root = vector.tree_root(0);
    let side = oid(root["side"]["side.iris"].as_str().unwrap());
    let mut bad = BadSet::default();
    bad.add(&id('v'), side);
    let found = walk(&sink, &vector, &view, &mut bad);
    assert_eq!(found.gaps[&vector.snap], 1);
    assert!(found.known(), "a side cannot name a unit body");
}

#[test]
fn s6_mark_fail_a_unit_body_that_opens_nowhere_is_unknown() {
    let vector = Vector::read();
    let (sink, view) = whole_tree(&vector, 0);
    let manifest = oid(vector.tree_root(0)["manifest"]["oid"].as_str().unwrap());
    let place = &view.locations[&manifest][0];
    let name = ObjName::Pack(place.pack.clone());
    let mut bytes = sink.get(&name).unwrap();
    bytes[place.entry.offset as usize + 20] ^= 1;
    sink.put_raw(name, &bytes);
    let mut bad = BadSet::default();
    let found = walk(&sink, &vector, &view, &mut bad);
    assert_eq!((found.end, found.unknown, found.newer), (WalkEnd::Whole, true, false));
    assert!(bad.contains(&id('p'), &manifest));
}

#[test]
fn s6_mark_fail_something_a_later_build_wrote_is_unknown_and_newer() {
    let vector = Vector::read();
    let keys = vector.keys.obj();
    let root = vector.tree_root(0);
    let manifest = oid(root["manifest"]["oid"].as_str().unwrap());
    let closure = vector.closure(0);

    for (name, at, value) in [("a later frame format", 4usize, 2u8), ("a later codec", 6, 1)] {
        let mut frame = vector.pool[&manifest].1.clone();
        frame[at] = value;
        let later = oid_of(keys.id, 2, &frame);
        let mut body = root.clone();
        body["manifest"]["oid"] = json!(later.to_text());
        let (sink, view) = folder(&vector, &body, &[(id('p'), pooled(&vector)), (id('q'), vec![(later, 2, frame)])], &closure);
        let found = walk(&sink, &vector, &view, &mut BadSet::default());
        assert_eq!((found.end, found.unknown, found.newer), (WalkEnd::Whole, true, true), "{name}");
    }

    let (sink, mut view) = whole_tree(&vector, 0);
    view.locations.get_mut(&manifest).unwrap()[0].entry.kind = 8;
    let found = walk(&sink, &vector, &view, &mut BadSet::default());
    assert_eq!((found.end, found.unknown, found.newer), (WalkEnd::Whole, true, true), "another kind");
}

/// `MemSink` with every read of one file failing as a device error.
struct FailingReads<'a> {
    inner: &'a MemSink,
    name: ObjName,
}

impl SyncSink for FailingReads<'_> {
    type Temp = MemTemp;
    type Synced = MemSynced;

    fn list(&self) -> Result<Listing, SinkError> {
        self.inner.list()
    }
    fn create_temp(&self) -> Result<Self::Temp, SinkError> {
        self.inner.create_temp()
    }
    fn append(&self, temp: &mut Self::Temp, bytes: &[u8]) -> Result<u64, SinkError> {
        self.inner.append(temp, bytes)
    }
    fn truncate(&self, temp: &mut Self::Temp, len: u64) -> Result<(), SinkError> {
        self.inner.truncate(temp, len)
    }
    fn sync_all(&self, temp: Self::Temp) -> Result<Self::Synced, SinkError> {
        self.inner.sync_all(temp)
    }
    fn publish(&self, synced: Self::Synced, to: &ObjName) -> Result<Published, SinkError> {
        self.inner.publish(synced, to)
    }
    fn create_exclusive(&self, to: &ObjName, bytes: &[u8]) -> Result<Published, SinkError> {
        self.inner.create_exclusive(to, bytes)
    }
    fn read_range(&self, name: &ObjName, off: u64, len: u64) -> Result<Vec<u8>, SinkError> {
        if *name == self.name {
            return Err(SinkError(SinkCode::Io));
        }
        self.inner.read_range(name, off, len)
    }
    fn delete_if_size(&self, name: &ObjName, size: u64) -> Result<Deleted, SinkError> {
        self.inner.delete_if_size(name, size)
    }
    fn delete_stray_if_size(&self, stray: &StrayRef, size: u64) -> Result<Deleted, SinkError> {
        self.inner.delete_stray_if_size(stray, size)
    }
    fn set_aside(&self, name: &ObjName, size: u64) -> Result<SetAside, SinkError> {
        self.inner.set_aside(name, size)
    }
    fn sync_dir(&self, dir: &OwnDir) -> Result<(), SinkError> {
        self.inner.sync_dir(dir)
    }
    fn free_bytes(&self) -> Option<u64> {
        self.inner.free_bytes()
    }
    fn capability(&self) -> Capability {
        self.inner.capability()
    }
}

#[test]
fn s6_mark_fail_an_early_end_keeps_what_was_read_and_says_why() {
    let vector = Vector::read();
    let root = vector.tree_root(0);
    let manifest = oid(root["manifest"]["oid"].as_str().unwrap());
    let closure = vector.closure(0);
    // The manifest is read first; every other object lies in a second pack.
    let (first, rest): (Vec<_>, Vec<_>) = pooled(&vector).into_iter().partition(|(oid, _, _)| *oid == manifest);
    let children = oids_after(&vector.pool[&manifest].1, b"[\"");
    let packs = [(id('p'), first), (id('q'), rest)];
    let second = ObjName::Pack(id('q'));
    let kept = |found: &Mark| !children.is_empty() && children.iter().all(|child| found.live.contains(child));

    let (sink, view) = folder(&vector, &root, &packs, &closure);
    let mut bad = BadSet::default();
    let failing = FailingReads { inner: &sink, name: second.clone() };
    let found = walk(&failing, &vector, &view, &mut bad);
    assert_eq!((found.end, found.unknown), (WalkEnd::Io, false));
    assert!(kept(&found) && bad.is_empty());

    let size = sink.get(&second).unwrap().len() as u64;
    sink.delete_if_size(&second, size).unwrap();
    let found = walk(&sink, &vector, &view, &mut bad);
    assert_eq!((found.end, found.unknown), (WalkEnd::Vanished, false));
    assert!(kept(&found) && bad.is_empty());

    let (sink, view) = folder(&vector, &root, &packs, &closure);
    let polls = Cell::new(0u32);
    let reloaded = || {
        polls.set(polls.get() + 1);
        polls.get() > 1
    };
    let found = mark(&sink, &vector.keys.obj(), &view, &mut bad, &view.roots, &reloaded);
    assert_eq!(found.end, WalkEnd::Reload);
    assert!(kept(&found));
}
