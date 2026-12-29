//! The one sink type over both sinks, and whole sessions over the SAF one. The real
//! `AndroidTreeIo` runs over the fake provider with real descriptors, so every row runs on
//! every host. A desktop folder made by the real writers is copied into the fake, and back,
//! where a row compares the two. Synthetic data only.
//! `cargo test --lib sync_folder::tests_folder_sink` selects them.

use std::collections::BTreeSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use base64::Engine as _;

use serde_json::json;
use tauri::ipc::InvokeBody;

use super::base::{base_file_name, BaseFile, BaseState};
use super::clean::{run_apply, run_list, Chosen, Item};
use super::folder_sink::{open_bound, phone_tree, FolderSink, FolderSynced, FolderTemp};
use super::gc::run_sweep;
use super::gc::tests_sweep::{World, DAY, HOUR, NOW};
use super::gc::tests_sweep_age::{folder_one, folder_two};
use super::ids::{oid_of, Id32};
use super::push::{
    encode_puts, run_advance, run_begin, run_flush_pack, run_obj_close, run_obj_open, run_obj_write, run_put_objects, run_recover_at,
    run_verify, PutResult, PUT_OK,
};
use super::session::{Lease, SessionCode};
use super::sink::{put_file, Id26, ObjName, OwnDir, SinkCode, SinkError, SyncSink, Tag8};
use super::sink_desktop::DesktopSink;
use super::sink_saf::SafSink;
use super::record::RootRec;
use super::slots::{init_begin, init_commit, run_on_bound_sink, run_on_bound_sink_using, slots_list, SlotsCode, TestSlot};
use super::sync_body;
use super::tests_envelope::plain_of;
use super::test_util::{Scratch, AT};
use super::tests_pull::{closure_bytes, push_to_root};
use super::tests_session::{folder, id, raw_keys, Rig};
use super::view::{run_read_objects, run_view, ViewData};
use crate::durable_write::RealOps;
use crate::saf_tree::authority::Authority;
use crate::saf_tree::key::derive_key;
use crate::saf_tree::plugin::test_provider::{Fail, FakeProvider, Fold, Injection, RootRow, AUTH, BASE};
use crate::saf_tree::plugin::{AndroidSaf, Link, SafAuthority, Transport};
use crate::saf_tree::store::STORE_FILE_NAME;

const OTHER_TAG: &str = "vvvvvvvv";

fn tag() -> Tag8 {
    Tag8::parse("0123abcd").expect("a valid tag")
}

fn saf(provider: &Arc<FakeProvider>, tag: Tag8) -> Result<SafSink, SinkError> {
    SafSink::open(Arc::clone(provider) as Arc<dyn Transport>, Duration::from_secs(10), AUTH, BASE, tag)
}

/// The opener a test hands the session in place of the production one.
fn saf_opener(provider: &Arc<FakeProvider>) -> impl FnOnce(&str, Tag8) -> Result<FolderSink, SinkError> + '_ {
    move |_, tag| saf(provider, tag).map(FolderSink::Saf)
}

/// A session over `provider` on the record and the local data of `rig`.
fn saf_lease<'a>(rig: &'a Rig, provider: &Arc<FakeProvider>) -> Lease<'a> {
    rig.sessions.revoke_on_reload();
    let mut raw = raw_keys();
    let token = rig
        .sessions
        .open_using(&rig.state, &RealOps, &rig.local, &mut raw, folder().as_str(), saf_opener(provider))
        .expect("open over the provider")
        .token;
    rig.sessions.lease(token).expect("a lease")
}

fn close(rig: &Rig, lease: Lease<'_>) {
    let token = lease.session().token();
    drop(lease);
    rig.sessions.close(&RealOps, token).expect("close");
}

fn join(rel: &str, name: &str) -> String {
    if rel.is_empty() {
        name.to_owned()
    } else {
        format!("{rel}/{name}")
    }
}

/// Copies the folder on disk into the provider.
fn mirror(dir: &Path, rel: &str, provider: &FakeProvider) {
    for entry in fs::read_dir(dir).unwrap() {
        let entry = entry.unwrap();
        let name = entry.file_name().into_string().expect("a name with text");
        let child = join(rel, &name);
        if entry.file_type().unwrap().is_dir() {
            provider.add_dir(&child);
            mirror(&entry.path(), &child, provider);
        } else {
            provider.add_file_bytes(&child, &fs::read(entry.path()).unwrap());
        }
    }
}

fn mirrored(dir: &Path) -> Arc<FakeProvider> {
    let provider = FakeProvider::with_real_files(Fold::Exact);
    mirror(dir, "", &provider);
    provider
}

/// Copies what the provider holds onto the disk.
fn export(provider: &FakeProvider, rel: &str, dir: &Path) {
    for name in provider.names(rel) {
        let (child, at) = (join(rel, &name), dir.join(&name));
        if provider.is_dir(&child) {
            fs::create_dir_all(&at).unwrap();
            export(provider, &child, &at);
        } else {
            fs::write(at, provider.bytes_of(&child).unwrap_or_default()).unwrap();
        }
    }
}

/// The calls that change something in the folder.
fn mutations(provider: &FakeProvider) -> usize {
    ["createDir", "createFile", "openWrite", "rename", "move", "deleteFile"].iter().map(|verb| provider.count(verb)).sum()
}

// ---------------------------------------------------------------------------
// The one type
// ---------------------------------------------------------------------------

/// Every method of the trait in turn, and what each one answered.
fn drive<S: SyncSink>(sink: &S) -> Vec<String> {
    let pack = ObjName::Pack(id('a'));
    let root = ObjName::Root(id('r'));
    let mut log = vec![
        format!("capability {:?}", sink.capability()),
        format!("leaves {}", sink.leaves_old_files_to_pcs()),
        format!("free {}", sink.free_bytes().is_some()),
        format!("sync_dir {:?}", sink.sync_dir(&OwnDir::Root)),
        format!("sync_dir_soft {}", sink.sync_dir_soft(&OwnDir::Root)),
    ];
    let mut temp = sink.create_temp().expect("a temp");
    log.push(format!("append {:?}", sink.append(&mut temp, b"0123456789")));
    log.push(format!("truncate {:?}", sink.truncate(&mut temp, 4)));
    log.push(format!("append {:?}", sink.append(&mut temp, b"abc")));
    log.push(format!("truncate too long {:?}", sink.truncate(&mut temp, 99)));
    let synced = sink.sync_all(temp).expect("synced");
    log.push(format!("publish {:?}", sink.publish(synced, &pack)));
    log.push(format!("put {:?}", put_file(sink, &root, &[b"root"])));
    log.push(format!("create {:?}", sink.create_exclusive(&ObjName::Marker, b"marker")));
    log.push(format!("create again {:?}", sink.create_exclusive(&ObjName::Marker, b"other")));
    log.push(format!("read {:?}", sink.read_range(&pack, 0, 7)));
    log.push(format!("read past {:?}", sink.read_range(&pack, 0, 8)));
    let listing = sink.list().expect("a listing");
    let stray = listing.strays.first().expect("the planted stray").clone();
    log.push(format!("list {listing:?}"));
    log.push(format!("delete wrong size {:?}", sink.delete_if_size(&pack, 1)));
    log.push(format!("delete {:?}", sink.delete_if_size(&pack, 7)));
    log.push(format!("delete stray {:?}", sink.delete_stray_if_size(&stray, stray.size)));
    log.push(format!("set aside {:?}", sink.set_aside(&root, 4)));
    log.push(format!("after {:?}", sink.list().expect("a listing")));
    log
}

fn desktop_folder() -> (Scratch, PathBuf) {
    let scratch = Scratch::new();
    let root = fs::canonicalize(scratch.path()).unwrap();
    fs::create_dir(root.join("tmp")).unwrap();
    fs::write(root.join("tmp").join("junk.txt"), b"junk").unwrap();
    (scratch, root)
}

fn saf_folder() -> Arc<FakeProvider> {
    let provider = FakeProvider::with_real_files(Fold::Exact);
    provider.add_dir("tmp");
    provider.add_file_bytes("tmp/junk.txt", b"junk");
    provider
}

#[test]
fn the_one_type_answers_every_method_as_the_sink_inside_it_does() {
    let (_a, bare_root) = desktop_folder();
    let (_b, wrapped_root) = desktop_folder();
    let bare = drive(&DesktopSink::open(&bare_root, tag()).unwrap());
    let wrapped = drive(&FolderSink::Desktop(DesktopSink::open(&wrapped_root, tag()).unwrap()));
    assert_eq!(bare, wrapped);
    assert!(bare.contains(&"leaves false".to_owned()), "{bare:?}");

    let (first, second) = (saf_folder(), saf_folder());
    let bare = drive(&saf(&first, tag()).unwrap());
    let wrapped = drive(&FolderSink::Saf(saf(&second, tag()).unwrap()));
    assert_eq!(bare, wrapped);
    assert!(bare.contains(&"leaves true".to_owned()), "{bare:?}");
    assert_eq!(mutations(&first), mutations(&second));
    assert_eq!(format!("{:?}", FolderSink::Saf(saf(&first, tag()).unwrap())), "SafSink");
}

#[test]
fn a_temp_of_the_other_variant_is_io_and_nothing_changes() {
    let (_scratch, root) = desktop_folder();
    let provider = saf_folder();
    let desktop = FolderSink::Desktop(DesktopSink::open(&root, tag()).unwrap());
    let android = FolderSink::Saf(saf(&provider, tag()).unwrap());
    let io = Err(SinkError(SinkCode::Io));
    let synced = |sink: &FolderSink| -> FolderSynced {
        let mut temp = sink.create_temp().unwrap();
        sink.append(&mut temp, b"bytes").unwrap();
        sink.sync_all(temp).unwrap()
    };
    for (own, other) in [(&desktop, &android), (&android, &desktop)] {
        let mut temp: FolderTemp = own.create_temp().unwrap();
        let ready = synced(own);
        let before = mutations(&provider);
        assert_eq!(other.append(&mut temp, b"x").map(drop), io);
        assert_eq!(other.truncate(&mut temp, 0), io);
        assert_eq!(other.sync_all(temp).map(drop), io);
        assert_eq!(other.publish(ready, &ObjName::Pack(id('a'))).map(drop), io);
        assert_eq!(mutations(&provider), before);
    }
}

// ---------------------------------------------------------------------------
// Sessions over SAF
// ---------------------------------------------------------------------------

/// What a view holds that the folder decides.
fn shape(view: &ViewData) -> impl PartialEq + std::fmt::Debug {
    (
        view.roots.clone(),
        view.locations.iter().map(|(oid, at)| (*oid, at.clone())).collect::<std::collections::BTreeMap<_, _>>(),
        view.complete_packs,
        view.listed_packs.clone(),
        view.pairs.clone(),
        view.strays.len(),
        view.blocked.clone(),
    )
}

#[test]
fn a_session_over_saf_sets_up_pushes_and_views_what_a_desktop_session_then_views() {
    let rig = Rig::new();
    let provider = FakeProvider::with_real_files(Fold::Exact);
    let slot = TestSlot { folder: folder(), id: id('s'), replaces: None, created: 1 }.bytes();
    let made = run_on_bound_sink_using(&rig.state, &rig.record_path(), saf_opener(&provider), |sink| {
        assert_eq!(init_begin(sink)?.state, "fresh");
        init_commit(sink, &slot, &folder(), &id('s'))
    })
    .expect("set up");
    assert_eq!(made.state, "created");

    let mut lease = saf_lease(&rig, &provider);
    let closure = push_to_root(&mut lease, 'a', 1, "st", None, &[]);
    run_verify(&mut lease, &RealOps, &closure_bytes(&closure)).expect("verified");
    run_advance(&mut lease, &RealOps).expect("adopted");
    close(&rig, lease);

    let mut lease = saf_lease(&rig, &provider);
    run_view(&mut lease, &RealOps, 7).expect("a view over the provider");
    let over_saf = lease.session().run_view().data().expect("a view").clone();
    close(&rig, lease);
    assert_eq!(over_saf.roots.len(), 1);
    assert!(closure.iter().all(|oid| over_saf.locations.contains_key(oid)));
    assert!(provider.names("tmp").is_empty());

    let desk = Rig::new();
    export(&provider, "", &desk.folder_dir);
    let token = desk.open().expect("open on the desktop").token;
    let mut lease = desk.sessions.lease(token).unwrap();
    run_view(&mut lease, &RealOps, 7).expect("a view from the disk");
    let from_disk = lease.session().run_view().data().expect("a view").clone();
    close(&desk, lease);
    assert_eq!(shape(&over_saf), shape(&from_disk));
}

#[test]
fn recovery_over_saf_removes_own_temps_and_leaves_foreign_ones() {
    let rig = Rig::new();
    rig.base_store().write(&RealOps, &BaseFile::fresh(&folder())).unwrap();
    let provider = mirrored(&rig.folder_dir);
    let mut lease = saf_lease(&rig, &provider);
    let own = ObjName::Temp(lease.session().tag().clone(), id('o')).file_name();
    let foreign = ObjName::Temp(Tag8::parse(OTHER_TAG).unwrap(), id('p')).file_name();
    provider.add_dir("tmp");
    provider.add_file_bytes(&join("tmp", &own), b"own");
    provider.add_file_bytes(&join("tmp", &foreign), b"foreign");
    run_view(&mut lease, &RealOps, 1).expect("a view");
    let reply = run_recover_at(&mut lease, &RealOps, NOW).expect("recover");
    assert_eq!(reply.temps_removed, 1);
    assert_eq!(provider.names("tmp"), vec![foreign]);
}

// ---------------------------------------------------------------------------
// Objects in pieces
// ---------------------------------------------------------------------------

/// A phone folder that is set up, over the record of `rig`.
fn set_up_phone(rig: &Rig, provider: &Arc<FakeProvider>) {
    let slot = TestSlot { folder: folder(), id: id('s'), replaces: None, created: 1 }.bytes();
    run_on_bound_sink_using(&rig.state, &rig.record_path(), saf_opener(provider), |sink| {
        assert_eq!(init_begin(sink)?.state, "fresh");
        init_commit(sink, &slot, &folder(), &id('s'))
    })
    .expect("set up");
}

/// A session over `provider` that has begun a push.
fn pushing<'a>(rig: &'a Rig, provider: &Arc<FakeProvider>, snap: char) -> Lease<'a> {
    let mut lease = saf_lease(rig, provider);
    run_view(&mut lease, &RealOps, 1).expect("a view");
    run_begin(&mut lease, &RealOps, id(snap).as_str(), None, 1).expect("begin");
    lease
}

fn leaf_oid(lease: &Lease<'_>, plain: &[u8]) -> Id32 {
    oid_of(lease.session().keys().id().expect("live keys"), 1, plain)
}

/// The body as the page of a phone sends it.
fn as_text(bytes: &[u8]) -> Vec<u8> {
    let text = base64::engine::general_purpose::STANDARD.encode(bytes);
    sync_body(&InvokeBody::Json(json!({ "bodyBase64": text })), true).expect("the text form")
}

fn open_head(oid: Id32, len: usize) -> Vec<u8> {
    let mut head = vec![1u8];
    head.extend_from_slice(oid.as_bytes());
    head.extend_from_slice(&(len as u64).to_le_bytes());
    head
}

fn stored(oid: Id32) -> Vec<u8> {
    encode_puts(&[PutResult { status: PUT_OK, oid }])
}

const PIECE: usize = 8 * 1024 * 1024;

/// Sends `plain` in pieces, each as text.
fn stream(lease: &mut Lease<'_>, plain: &[u8]) -> Id32 {
    let oid = leaf_oid(lease, plain);
    assert!(run_obj_open(lease, &RealOps, &as_text(&open_head(oid, plain.len()))).unwrap().is_empty());
    for piece in plain.chunks(PIECE) {
        assert!(run_obj_write(lease, &RealOps, &as_text(piece)).unwrap().is_empty());
    }
    assert_eq!(run_obj_close(lease, &RealOps).unwrap(), stored(oid));
    oid
}

#[test]
fn a_session_dropped_between_the_open_and_the_close_leaves_a_temp_the_next_one_deletes() {
    let rig = Rig::new();
    let provider = FakeProvider::with_real_files(Fold::Exact);
    set_up_phone(&rig, &provider);
    let plain = plain_of(PIECE + 1, 3);

    let mut lease = pushing(&rig, &provider, 'a');
    let oid = leaf_oid(&lease, &plain);
    run_obj_open(&mut lease, &RealOps, &open_head(oid, plain.len())).unwrap();
    run_obj_write(&mut lease, &RealOps, &plain[..PIECE]).unwrap();
    drop(lease);
    rig.sessions.revoke_on_reload();
    assert_eq!(provider.names("tmp").len(), 1, "the unfinished file stays");

    let mut lease = saf_lease(&rig, &provider);
    run_view(&mut lease, &RealOps, 1).expect("a view");
    assert_eq!(run_recover_at(&mut lease, &RealOps, NOW).expect("recover").temps_removed, 1);
    assert!(provider.names("tmp").is_empty());
    run_begin(&mut lease, &RealOps, id('b').as_str(), None, 2).expect("begin");
    stream(&mut lease, &plain);
    run_flush_pack(&mut lease, &RealOps).expect("the pack is published");
    close(&rig, lease);
    assert!(provider.names("tmp").is_empty());
}

/// What a PC reads for `oid` from a copy of the folder.
fn read_on_a_pc(provider: &FakeProvider, oid: Id32) -> Vec<u8> {
    let desk = Rig::new();
    export(provider, "", &desk.folder_dir);
    let token = desk.open().expect("open on the desktop").token;
    let mut lease = desk.sessions.lease(token).unwrap();
    run_view(&mut lease, &RealOps, 7).expect("a view from the disk");
    let read = run_read_objects(&mut lease, &RealOps, oid.as_bytes()).expect("read");
    close(&desk, lease);
    read
}

#[test]
fn pieces_sent_as_text_give_a_pc_what_one_call_gives() {
    let plain = plain_of(PIECE + 1024 * 1024 + 11, 5);
    let mut read = Vec::new();
    for in_pieces in [true, false] {
        let rig = Rig::new();
        let provider = FakeProvider::with_real_files(Fold::Exact);
        set_up_phone(&rig, &provider);
        let mut lease = pushing(&rig, &provider, 'a');
        let oid = if in_pieces {
            stream(&mut lease, &plain)
        } else {
            let oid = leaf_oid(&lease, &plain);
            let mut frame = open_head(oid, plain.len());
            frame.extend_from_slice(&plain);
            assert_eq!(run_put_objects(&mut lease, &RealOps, &frame).unwrap(), stored(oid));
            oid
        };
        run_flush_pack(&mut lease, &RealOps).expect("the pack is published");
        close(&rig, lease);
        read.push(read_on_a_pc(&provider, oid));
    }
    // status, oid, kind, plain length, plaintext.
    assert_eq!(read[0].len(), 1 + 32 + 1 + 8 + plain.len());
    assert!(read[0].ends_with(&plain));
    assert!(read[0] == read[1], "both ways read the same");
}

/// Over SAF: the root the record names, the age evidence a desktop session wrote, and the
/// view and recovery of a Sync, so only the sweep is left.
fn saf_looked<'a>(world: &'a World, provider: &Arc<FakeProvider>, now: u64) -> Lease<'a> {
    let mut lease = saf_lease(&world.rig, provider);
    run_view(&mut lease, &RealOps, now).expect("a view");
    run_recover_at(&mut lease, &RealOps, now).expect("recover");
    let head = world.record().base.expect("a base").snap_id;
    lease.session_mut().set_published(Id26::parse(&head));
    lease
}

#[test]
fn the_sweep_over_saf_stops_before_it_lists_moves_or_deletes() {
    let world = World::new();
    let foreign = world.rig.folder_dir.join("tmp").join(ObjName::Temp(Tag8::parse(OTHER_TAG).unwrap(), id('m')).file_name());
    fs::create_dir_all(foreign.parent().unwrap()).unwrap();
    fs::write(&foreign, b"another PC's temp").unwrap();
    for now in [NOW, NOW + 7 * DAY, NOW + 7 * DAY + 23 * HOUR] {
        world.sync(now);
    }
    // An old sync that retention would let go at once: the head's lineage names three.
    world.root('a', &[], &[], world.tree);
    world.root('c', &['a'], &[], world.tree);
    world.root('d', &['c', 'a'], &[], world.tree);
    world.root('h', &['d', 'c', 'a'], &[], world.tree);
    let now = NOW + 8 * DAY;

    let provider = mirrored(&world.rig.folder_dir);
    let mut lease = saf_looked(&world, &provider, now);
    let before = provider.call_count();
    let reply = run_sweep(&mut lease, &RealOps, now).expect("sweep");
    assert_eq!(reply.stop, Some("phone"));
    assert_eq!((reply.retention.deleted, reply.packs.deleted, reply.temps.deleted), (0, 0, 0));
    assert_eq!(provider.call_count(), before, "no list, move or delete");
    close(&world.rig, lease);

    // The same files are due for a PC, so the stop is what held them.
    let desktop = world.sync(now);
    assert_eq!(desktop.stop, None);
    assert_eq!(desktop.retention.deleted, 1);
    assert!(desktop.packs.deleted >= 1, "{desktop:?}");
    assert_eq!(desktop.temps.deleted, 1, "{desktop:?}");
}

fn choose(items: &[Item]) -> Vec<Chosen> {
    items.iter().map(|item| Chosen { kind: item.kind.to_owned(), name: item.name.clone(), size: item.size }).collect()
}

#[test]
fn the_clean_up_over_saf_lists_and_applies_nothing() {
    let now = NOW + 8 * DAY;
    for world in [folder_one().0, folder_two()] {
        let provider = mirrored(&world.rig.folder_dir);
        let mut lease = saf_lease(&world.rig, &provider);
        let listed = run_list(&mut lease, &RealOps, now).expect("list");
        assert!(!listed.items.is_empty(), "{listed:?}");
        let before = provider.call_count();
        let reply = run_apply(&mut lease, &RealOps, &choose(&listed.items), now).expect("apply");
        assert_eq!(reply.stop, Some("phone"));
        assert_eq!((reply.moved, reply.deleted, reply.failed, reply.skipped), (0, 0, 0, 0));
        assert!(reply.logged);
        assert_eq!(provider.call_count(), before, "no list, move or delete");
        close(&world.rig, lease);
    }
}

#[test]
fn a_revoked_session_is_gone_before_the_apply_answers_for_the_phone() {
    let rig = Rig::new();
    let provider = mirrored(&rig.folder_dir);
    let mut lease = saf_lease(&rig, &provider);
    rig.sessions.revoke_on_reload();
    assert_eq!(run_apply(&mut lease, &RealOps, &[], NOW).err(), Some(SessionCode::SessionGone));
}

#[test]
fn a_publish_stopped_between_its_steps_is_offered_by_a_pc_and_not_held() {
    let world = World::new();
    let leftover = ObjName::Root(id('u'));
    let bytes = world.sealed('u', &world.body('u', &['h'], &[], world.tree));
    let provider = mirrored(&world.rig.folder_dir);
    // The move's reply is lost and nothing was moved: the file stays under its final name in `tmp/`.
    provider.script("move", vec![Injection::new(Fail::Timeout, false)]);
    let phone = saf(&provider, tag()).unwrap();
    assert_eq!(put_file(&phone, &leftover, &[&bytes]).map(drop), Err(SinkError(SinkCode::Io)));
    assert_eq!(provider.names("tmp"), vec![leftover.file_name()]);
    export(&provider, "tmp", &{
        let tmp = world.rig.folder_dir.join("tmp");
        fs::create_dir_all(&tmp).unwrap();
        tmp
    });

    world.sync(NOW);
    world.sync(NOW + 7 * DAY);
    let token = {
        world.rig.sessions.revoke_on_reload();
        world.rig.open().expect("open").token
    };
    let mut lease = world.rig.sessions.lease(token).unwrap();
    let listed = run_list(&mut lease, &RealOps, NOW + 8 * DAY).expect("list");
    close(&world.rig, lease);
    assert!(listed.held.is_empty(), "{listed:?}");
    let offered: BTreeSet<(&str, &str)> = listed.items.iter().map(|item| (item.kind, item.name.as_str())).collect();
    assert!(offered.contains(&("stray", leftover.file_name().as_str())), "{listed:?}");
    assert!(matches!(world.rig.base_store().read(&RealOps), BaseState::Ok(_)));
}

// ---------------------------------------------------------------------------
// The command gates and the only opener
// ---------------------------------------------------------------------------

fn source_root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("src")
}

/// Every Rust file below `dir` that is not a test file, with its text in one line ending.
fn production_sources(dir: &Path, out: &mut Vec<(String, String)>) {
    for entry in fs::read_dir(dir).unwrap() {
        let path = entry.unwrap().path();
        let name = path.file_name().unwrap().to_string_lossy().into_owned();
        if path.is_dir() {
            production_sources(&path, out);
        } else if name.ends_with(".rs") && !name.starts_with("tests_") && !name.starts_with("test_") {
            out.push((name, fs::read_to_string(path).unwrap().replace("\r\n", "\n")));
        }
    }
}

/// The body of the function whose signature starts at `from`.
fn body_at(text: &str, from: usize) -> &str {
    let rest = &text[from..];
    &rest[..rest.find("\n}\n").expect("the function ends") + 3]
}

const GATES: [&str; 3] = ["gate()?", "platform()?", "platform_gate("];
/// What reaches the record, a session or the sink.
const USES: [&str; 8] = [
    "spawn_blocking", "app.state", "with_bound_sink", "with_sync_ctx", "pick_dialog", "save_dialog", "phone_pick(", "phone_forget(",
];

fn first(body: &str, needles: &[&str]) -> Option<usize> {
    needles.iter().filter_map(|needle| body.find(needle)).min()
}

fn gated_before_use(body: &str) -> bool {
    match (first(body, &GATES), first(body, &USES)) {
        (Some(gate), Some(used)) => gate < used,
        (Some(_), None) => true,
        (None, _) => false,
    }
}

#[test]
fn every_sync_folder_command_is_gated_before_it_reaches_the_record_or_the_sink() {
    let mut files = Vec::new();
    production_sources(&source_root().join("sync_folder"), &mut files);
    let mut commands = BTreeSet::new();
    for (file, text) in &files {
        for (at, _) in text.match_indices("\n#[tauri::command]\n") {
            let signature = at + 1 + "#[tauri::command]\n".len();
            let line = text[signature..].lines().next().unwrap();
            let name = line.split("fn ").nth(1).and_then(|rest| rest.split(['(', '<']).next()).expect("a name");
            let body = body_at(text, signature);
            let gated = if first(body, &GATES).is_none() && first(body, &USES).is_none() && body.contains("run(app") {
                // The gate is the first thing of the file's `run`.
                let helper = text.find("async fn run<").or_else(|| text.find("async fn run(")).expect("a run helper");
                gated_before_use(body_at(text, helper))
            } else {
                gated_before_use(body)
            };
            assert!(gated, "{file}: {name}");
            assert!(commands.insert(name.to_owned()), "{name} twice");
        }
    }
    let lib = fs::read_to_string(source_root().join("lib.rs")).unwrap();
    let registered: BTreeSet<String> = lib
        .lines()
        .filter_map(|line| line.trim().strip_suffix(',')?.strip_prefix("sync_folder::"))
        .filter_map(|path| path.rsplit("::").next().map(str::to_owned))
        .collect();
    assert!(!registered.is_empty());
    assert_eq!(commands, registered);
}

/// What a command's gate lets through.
#[derive(Clone, Copy, Debug, PartialEq)]
enum Gate {
    /// PCs and phones.
    Both,
    /// PCs only.
    Pc,
    /// Android only: the self-test of a measurement build.
    Android,
}

/// The gate of a command's body in the file `text`: the one it names itself, else the one of the
/// local helper it calls (`platform`, `gate`, or the file's `run`).
fn gate_of(text: &str, body: &str) -> Gate {
    if body.contains("phone_gate()") {
        return Gate::Both;
    }
    if body.contains("platform_gate(cfg!(desktop))") {
        return Gate::Pc;
    }
    if body.contains("platform_gate(cfg!(target_os = \"android\"))") {
        return Gate::Android;
    }
    let helper = if body.contains("platform()?") {
        "fn platform() ->"
    } else if body.contains("gate()?") {
        "fn gate() ->"
    } else {
        assert!(body.contains("run(app"), "no gate in {body}");
        if text.contains("async fn run<") { "async fn run<" } else { "async fn run(" }
    };
    gate_of(text, body_at(text, text.find(helper).expect("the gate helper")))
}

#[test]
fn t15_each_command_has_the_gate_of_its_platforms() {
    const BOTH: [&str; 50] = [
        "pick", "forget", "status", "set_name",
        "slots_list", "init_begin", "init_commit", "slot_publish", "slots_prune",
        "session_open", "session_close",
        "view", "read_objects", "need", "locate", "leaf_head",
        "push_begin", "put_objects", "obj_open", "obj_write", "obj_close", "hash_assets", "put_assets", "base_read", "recover",
        "push_prepare", "push_publish_root", "push_verify", "push_advance", "repair_begin", "repair_end",
        "pull_begin", "pull_add_replacing", "pull_drop", "pull_committing", "pull_uncommit", "pull_landed", "choice_drop",
        "held_side", "pull_side_started", "pull_item_failed", "pull_advance", "stage_objects", "stage_read", "pull_free",
        "pull_probe_keys", "pull_flush",
        "check_begin", "check_step",
        "sweep",
    ];
    const PC: [&str; 3] = ["clean_list", "clean_apply", "removed_save"];
    const ANDROID: [&str; 1] = ["saf_selftest"];
    let mut expected = std::collections::BTreeMap::new();
    for (gate, names) in [(Gate::Both, &BOTH[..]), (Gate::Pc, &PC[..]), (Gate::Android, &ANDROID[..])] {
        for name in names {
            assert!(expected.insert(format!("sync_folder_{name}"), gate).is_none(), "{name} twice");
        }
    }
    let mut files = Vec::new();
    production_sources(&source_root().join("sync_folder"), &mut files);
    let mut found = std::collections::BTreeMap::new();
    for (_, text) in &files {
        for (at, _) in text.match_indices("\n#[tauri::command]\n") {
            let signature = at + 1 + "#[tauri::command]\n".len();
            let line = text[signature..].lines().next().unwrap();
            let name = line.split("fn ").nth(1).and_then(|rest| rest.split(['(', '<']).next()).expect("a name");
            found.insert(name.to_owned(), gate_of(text, body_at(text, signature)));
        }
    }
    assert_eq!(found, expected);
    let module = &files.iter().find(|(name, _)| name == "mod.rs").expect("mod.rs").1;
    let shared = body_at(module, module.find("fn phone_gate()").expect("the shared gate"));
    assert!(shared.contains("platform_gate(cfg!(any(desktop, target_os = \"android\")))"), "{shared}");
}

#[test]
fn only_the_phone_opener_builds_the_saf_variant_after_asking_for_the_tree() {
    let mut files = Vec::new();
    production_sources(&source_root(), &mut files);
    let mut openers = None;
    for (file, text) in &files {
        if file == "folder_sink.rs" {
            let phone = body_at(text, text.find("fn open_bound_in<").expect("the phone's opener"));
            let pc = body_at(text, text.find("fn open_bound(").expect("the PC's opener"));
            // Outside the phone's opener the variant is only matched: every mention stands left of a `=>`.
            let rest = text.replace(phone, "");
            for line in rest.lines().filter(|line| line.contains("Self::Saf") || line.contains("FolderSink::Saf")) {
                let arrow = line.find("=>").expect("a match arm");
                let last = line.rfind("Self::Saf").or_else(|| line.rfind("FolderSink::Saf")).unwrap();
                assert!(last < arrow, "{line}");
            }
            openers = Some((pc.to_owned(), phone.to_owned()));
        } else {
            assert!(!text.contains("FolderSink::Saf") && !text.contains("FolderSink::*"), "{file}");
        }
    }
    let (pc, phone) = openers.expect("the openers");
    assert!(pc.contains("FolderSink::Desktop") && !pc.contains("Saf"), "{pc}");
    let asked = phone.find("plugin::tree_of_key(").expect("the tree is asked for");
    let built = phone.find("FolderSink::Saf").expect("the variant is built");
    assert!(asked < built && phone.matches("FolderSink::Saf").count() == 1, "{phone}");
    let calls = [("session.rs", "folder_sink::open_bound_in(&app,"), ("slots.rs", "folder_sink::open_bound_in(app,")];
    for (file, call) in calls {
        assert!(files.iter().any(|(name, text)| name == file && text.contains(call)), "{file}");
    }
}

// ---------------------------------------------------------------------------
// A phone's folder through the opener's own decision
// ---------------------------------------------------------------------------

fn phone_canon() -> String {
    format!("saf:{}", derive_key(AUTH, BASE).expect("a key of the fake's tree"))
}

fn phone_authority(rig: &Rig, provider: &Arc<FakeProvider>) -> SafAuthority {
    let link = Link::new(Arc::clone(provider) as Arc<dyn Transport>, Duration::from_secs(10));
    Authority::new(AndroidSaf::new(link), RealOps, rig.local.join(STORE_FILE_NAME), rig.record_path(), "pkg")
}

/// The phone's opener over a real authority: `open_bound_in` with the fake as its transport.
fn phone_opener<'a>(
    authority: &'a SafAuthority,
    provider: &'a Arc<FakeProvider>,
) -> impl FnOnce(&str, Tag8) -> Result<FolderSink, SinkError> + 'a {
    move |canon, tag| {
        let (authority_name, tree_doc_id) = phone_tree(canon, |key| authority.tree_of_key(key))?;
        let transport = Arc::clone(provider) as Arc<dyn Transport>;
        SafSink::open(transport, Duration::from_secs(10), &authority_name, &tree_doc_id, tag).map(FolderSink::Saf)
    }
}

/// A set-up phone folder whose record lies apart from the local data, as on Android.
fn phone_rig() -> (Rig, Arc<FakeProvider>, PathBuf) {
    let rig = Rig::new();
    let provider = FakeProvider::with_real_files(Fold::Exact);
    set_up_phone(&rig, &provider);
    let record = rig.local.join("no_backup").join(".sync-folder.json");
    fs::create_dir_all(record.parent().unwrap()).unwrap();
    rig.state.pick_root(&RealOps, &record, RootRec::saf(phone_canon(), "RisuSync".to_owned(), AT)).unwrap();
    (rig, provider, record)
}

fn open_phone(rig: &Rig, record: &Path, provider: &Arc<FakeProvider>) -> Result<u64, SessionCode> {
    let authority = phone_authority(rig, provider);
    let mut raw = raw_keys();
    let opener = phone_opener(&authority, provider);
    let opened = rig.sessions.open_at(&rig.state, &RealOps, record, &rig.local, &mut raw, folder().as_str(), opener);
    assert!(raw.iter().all(|byte| *byte == 0), "the raw body is wiped");
    opened.map(|reply| reply.token)
}

fn list_phone(rig: &Rig, record: &Path, provider: &Arc<FakeProvider>) -> Result<(), SlotsCode> {
    let authority = phone_authority(rig, provider);
    let opener = phone_opener(&authority, provider);
    run_on_bound_sink_using(&rig.state, record, opener, |sink| slots_list(sink).map(drop))
}

#[test]
fn a_phone_folder_that_cannot_be_reached_is_access_lost_and_the_pending_upload_stays() {
    let (rig, provider, record) = phone_rig();
    let token = open_phone(&rig, &record, &provider).expect("open");
    let mut lease = rig.sessions.lease(token).unwrap();
    push_to_root(&mut lease, 'a', 1, "st", None, &[]);
    close(&rig, lease);
    let pending = fs::read(rig.base_path()).expect("the base record lies in the data directory");
    assert!(!record.parent().unwrap().join(base_file_name(&folder())).exists(), "not beside the sync record");
    assert!(matches!(rig.base_store().read(&RealOps), BaseState::Ok(file) if file.pending.is_some()));

    let lost = |rig: &Rig| {
        assert_eq!(open_phone(rig, &record, &provider), Err(SessionCode::AccessLost));
        assert_eq!(list_phone(rig, &record, &provider), Err(SlotsCode::AccessLost));
        assert!(!rig.state.running() && rig.sessions.is_empty());
        assert_eq!(fs::read(rig.base_path()).unwrap(), pending);
    };
    for root in [RootRow::Missing, RootRow::File] {
        provider.set_root(root);
        lost(&rig);
    }
    // The card is back: the same record opens without a pick.
    provider.set_root(RootRow::Dir);
    assert_eq!(list_phone(&rig, &record, &provider), Ok(()));
    let token = open_phone(&rig, &record, &provider).expect("open again");
    rig.sessions.close(&RealOps, token).expect("close");
    let pending = fs::read(rig.base_path()).unwrap();

    provider.grant_gone();
    assert_eq!(open_phone(&rig, &record, &provider), Err(SessionCode::AccessLost));
    assert_eq!(list_phone(&rig, &record, &provider), Err(SlotsCode::AccessLost));
    assert_eq!(fs::read(rig.base_path()).unwrap(), pending);
}

#[test]
fn the_pc_opener_refuses_a_phone_canon_as_io_and_creates_nothing() {
    let canon = phone_canon();
    assert_eq!(open_bound(&canon, tag()).map(drop), Err(SinkError(SinkCode::Io)));
    assert!(!Path::new(&canon).exists());

    // A hand-copied phone record on a PC is `io`, never the phone's lost access.
    let rig = Rig::new();
    rig.state.pick_root(&RealOps, &rig.record_path(), RootRec::saf(canon, "RisuSync".to_owned(), AT)).unwrap();
    assert_eq!(rig.open(), Err(SessionCode::Io));
    let listed = run_on_bound_sink(&rig.state, &rig.record_path(), |sink| slots_list(sink).map(drop));
    assert_eq!(listed, Err(SlotsCode::Io));
}

#[test]
fn a_reload_while_a_phone_session_is_open_frees_the_run_and_the_next_open_works() {
    let rig = Rig::new();
    let provider = mirrored(&rig.folder_dir);
    let open = || {
        let mut raw = raw_keys();
        rig.sessions.open_using(&rig.state, &RealOps, &rig.local, &mut raw, folder().as_str(), saf_opener(&provider))
    };
    let token = open().expect("open").token;
    assert!(rig.state.running());
    assert_eq!(open().map(drop), Err(SessionCode::Busy));
    rig.sessions.revoke_on_reload();
    assert!(!rig.state.running() && rig.sessions.is_empty());
    assert_eq!(rig.sessions.lease(token).err(), Some(SessionCode::SessionGone));
    open().expect("the next open works");
}
