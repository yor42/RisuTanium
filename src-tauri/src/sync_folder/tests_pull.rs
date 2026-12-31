//! Rows of the native half of a pull: S4a-PENDING and S4a-STAGECLEAN at the command level,
//! the stage commands of S4a-STAGE, S4a-PROBE, S4a-FREE and the diagnostic D-PROBECOST. The
//! decision states DS1-DS13 the shared cases name are built here and consumed by
//! `tests_vectors.rs`. `cargo test --lib sync_folder::tests_pull` selects them. The folder is
//! a real scratch directory written by the real push commands; the record is written by the
//! real `BaseFile` writer. Synthetic data only.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde_json::{json, Value};

use super::base::{table_check_of, BaseFile, BaseState, RefKind, Replacing, ASSET_REF_CAP, BASE_READ_CAP, REF_CAP};
use super::envelope::{ObjKeys, KIND_ROOT};
use super::ids::{oid_of, root_id32, Id32};
use super::pack::PackWriter;
use super::push::{
    asset_path, open_asset_file, run_advance, run_begin, run_flush_pack, run_prepare, run_publish_root, run_put_objects,
    run_push_begin, run_recover, run_verify, AssetEnv, KEY_CAP,
};
use super::pull::{
    flush_plan, free_pair, is_device_form, leaf_answer_of, link_answer_of, stage_all, probe_asset_keys, run_probe_keys, run_pull_add_replacing, run_pull_advance, run_pull_begin, run_pull_committing, run_pull_drop, run_pull_flush, run_pull_item_failed, run_pull_landed, run_pull_side_started, run_pull_uncommit, run_stage_objects, run_stage_read, run_choice_drop, run_held_side,
    FlushKey, PullBeginReply, Step, SyncStep, TreeWorld, FLUSH_ABSENT, FLUSH_FAILED, FLUSH_FLUSHED, PROBE_ABSENT, PROBE_BODY_CAP, PROBE_CANNOT, PROBE_FILE, PROBE_FOLDER,
};
use super::session::{Lease, SessionCode};
use super::sink::{Id26, ObjName, SyncSink, Tag8};
use super::sink_desktop::DesktopSink;
use super::test_util::{full_root_body, FaultOps, Scratch};
use super::tests_envelope::{plain_of, seal_self};
use super::tests_session::{id, raw_keys, Rig};
use super::view::{build_view, run_view, BadSet, ViewCache, MAX_REQUEST_OIDS, RANGE_GAP, RANGE_MAX, STATUS_DAMAGED, STATUS_MISSING, STATUS_OK};
use super::test_mem_sink::MemSink;
use super::tests_envelope::{folder_id, keys};
use super::tests_stage::RecOps;
use crate::durable_write::{FileOps, RealOps};
use std::io;

pub(super) fn snap(c: char) -> Id26 {
    id(c)
}

// ---------------------------------------------------------------- fixtures

/// `manifest` when it is an oid text, and otherwise an oid text that stands for it: a root body
/// whose manifest is no oid is refused as damaged and counted in `seen`.
fn manifest_oid_text(manifest: &str) -> String {
    if Id32::parse(manifest).is_some() {
        return manifest.to_owned();
    }
    let hex: String = manifest.bytes().map(|b| format!("{b:02x}")).collect();
    format!("{hex:0<52}")
}

/// A root of `snap` that the page reads as ok, when `parent` agrees with `lineage`.
pub(super) fn rjson(snap: &Id26, parent: Option<&str>, lineage: &[&str], manifest: &str) -> Vec<u8> {
    serde_json::to_vec(&full_root_body(snap.as_str(), id('f').as_str(), parent, lineage, &[], &manifest_oid_text(manifest))).unwrap()
}

pub(super) fn record(rig: &Rig) -> BaseFile {
    match rig.base_store().read(&RealOps) {
        BaseState::Ok(file) => file,
        other => panic!("{other:?}"),
    }
}

pub(super) fn file_of(rig: &Rig, name: &ObjName) -> PathBuf {
    name.components().iter().fold(rig.folder_dir.clone(), |path, part| path.join(part))
}

pub(super) fn flip_file(path: &Path, at: usize) {
    let mut bytes = fs::read(path).unwrap();
    let at = at % bytes.len();
    bytes[at] ^= 0x01;
    fs::write(path, bytes).unwrap();
}

/// A new session over the rig with its view taken.
pub(super) fn viewed(rig: &Rig) -> Lease<'_> {
    rig.sessions.revoke_on_reload();
    let token = rig.open().expect("open").token;
    let mut lease = rig.sessions.lease(token).unwrap();
    run_view(&mut lease, &RealOps, 7).expect("a view");
    lease
}

/// Another PC's root, sealed with this folder's keys.
pub(super) fn plant_root(rig: &Rig, lease: &Lease<'_>, c: char, plain: &[u8]) {
    let k = lease.session().obj_keys().unwrap();
    let dir = rig.folder_dir.join("snapshots");
    fs::create_dir_all(&dir).unwrap();
    fs::write(dir.join(format!("{}.rts", snap(c).as_str())), seal_self(&k, KIND_ROOT, plain, 64, 5, root_id32(k.id, &snap(c)))).unwrap();
}

fn frame(kind: u8, oid: Id32, plain: &[u8]) -> Vec<u8> {
    let mut out = vec![kind];
    out.extend_from_slice(oid.as_bytes());
    out.extend_from_slice(&(plain.len() as u64).to_le_bytes());
    out.extend_from_slice(plain);
    out
}

pub(super) fn put_one(lease: &mut Lease<'_>, kind: u8, plain: &[u8]) -> Id32 {
    let oid = oid_of(lease.session().keys().id().expect("live keys"), kind, plain);
    run_put_objects(lease, &RealOps, &frame(kind, oid, plain)).expect("put");
    oid
}

fn begin_push(lease: &mut Lease<'_>, c: char) {
    run_view(lease, &RealOps, 1).expect("a view");
    run_begin(lease, &RealOps, snap(c).as_str(), None, 5).expect("begin");
}

/// A whole push up to and including its root: a leaf pack, a tree pack, the commit point and
/// the root. The closure comes back.
pub(super) fn push_to_root(lease: &mut Lease<'_>, c: char, seed: u8, state: &str, parent: Option<&str>, lineage: &[&str]) -> Vec<Id32> {
    begin_push(lease, c);
    let leaf = put_one(lease, 1, &plain_of(300, seed));
    let tree = put_one(lease, 2, &plain_of(200, seed.wrapping_add(1)));
    run_prepare(lease, &RealOps, Some(state), format!("table-{c}").as_bytes()).expect("prepare");
    run_publish_root(lease, &RealOps, &rjson(&snap(c), parent, lineage, &tree.to_text())).expect("publish");
    vec![leaf, tree]
}

pub(super) fn closure_bytes(oids: &[Id32]) -> Vec<u8> {
    oids.iter().flat_map(|oid| oid.as_bytes().iter().copied()).collect()
}

/// The first push of a folder, adopted in the run that made it.
pub(super) fn adopt_first(rig: &Rig, c: char, seed: u8, state: &str) -> Vec<Id32> {
    let token = rig.open().unwrap().token;
    let mut lease = rig.sessions.lease(token).unwrap();
    let closure = push_to_root(&mut lease, c, seed, state, None, &[]);
    run_verify(&mut lease, &RealOps, &closure_bytes(&closure)).expect("verified");
    run_advance(&mut lease, &RealOps).expect("adopted");
    closure
}

pub(super) fn begin_body(c: char) -> Vec<u8> {
    serde_json::to_vec(&json!({
        "snapId": snap(c).as_str(),
        "target": { "state": "st-t", "manifestOid": "m-t" },
        "pre": { "state": "st-a", "manifestOid": "m-a", "baseSeq": 4, "sides": {}, "omitted": [] },
    }))
    .unwrap()
}

pub(super) fn replacing_body(reference: &str, pre: Option<&str>, target: &str) -> Vec<u8> {
    serde_json::to_vec(&json!({ "ref": reference, "kind": "asset", "preOid": pre, "targetOid": target })).unwrap()
}

pub(super) fn stage_dirs(rig: &Rig) -> Vec<String> {
    let mut names: Vec<String> = match fs::read_dir(rig.local.join("sync-stage").join(id('f').as_str())) {
        Ok(entries) => entries.map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).collect(),
        Err(_) => Vec::new(),
    };
    names.sort();
    names
}

pub(super) fn mk_stage(rig: &Rig, c: char) {
    let dir = rig.local.join("sync-stage").join(id('f').as_str()).join(snap(c).as_str());
    fs::create_dir_all(&dir).unwrap();
    fs::write(dir.join("x.rss"), b"staged").unwrap();
}

pub(super) fn bytes_and_stages(rig: &Rig) -> (Option<Vec<u8>>, Vec<String>) {
    (fs::read(rig.base_path()).ok(), stage_dirs(rig))
}

pub(super) fn stage_body(c: char, oids: &[Id32]) -> Vec<u8> {
    let mut body = snap(c).as_str().as_bytes().to_vec();
    body.extend(closure_bytes(oids));
    body
}

pub(super) fn read_body(c: char, oid: &Id32, chunk: u32) -> Vec<u8> {
    let mut body = snap(c).as_str().as_bytes().to_vec();
    body.extend_from_slice(oid.as_bytes());
    body.extend_from_slice(&chunk.to_le_bytes());
    body
}

/// The record of A after B pushed T on A's base R: R adopted, T's root in the folder.
fn b_pushed_t_on_a(rig: &Rig) -> Vec<Id32> {
    let closure = adopt_first(rig, 'a', 1, "st-a");
    let lease = viewed(rig);
    plant_root(rig, &lease, 't', &rjson(&snap('t'), Some(snap('a').as_str()), &[snap('a').as_str()], "m-t"));
    closure
}

// ---------------------------------------------------------------- the decision states

/// DS1 to DS21 of the plan: each state is produced by the commands that make it, over a
/// folder those commands could have met.
pub(super) fn ds(n: u8) -> Rig {
    if (14..=21).contains(&n) {
        return ds_commit(n);
    }
    if (22..=24).contains(&n) {
        return ds_flushowed(n);
    }
    let rig = Rig::new();
    match n {
        1 => {}
        2 | 5 => {
            let lease = viewed(&rig);
            plant_root(&rig, &lease, 't', &rjson(&snap('t'), None, &[], "m-t"));
            drop(lease);
            if n == 5 {
                let mut lease = viewed(&rig);
                run_pull_begin(&mut lease, &RealOps, &begin_body('t'), 6).expect("a join pull pending");
            }
        }
        3 => {
            b_pushed_t_on_a(&rig);
        }
        4 | 6 | 11 | 12 | 13 => {
            let closure = b_pushed_t_on_a(&rig);
            {
                let mut lease = viewed(&rig);
                run_pull_begin(&mut lease, &RealOps, &begin_body('t'), 6).expect("a pull pending");
                let reply = run_stage_objects(&mut lease, &RealOps, &stage_body('t', &closure[..1])).expect("staged");
                assert_eq!(reply[0], STATUS_OK);
            }
            match n {
                6 => fs::remove_file(file_of(&rig, &ObjName::Root(snap('t')))).unwrap(),
                11 => {
                    let lease = viewed(&rig);
                    plant_root(&rig, &lease, 'n', br#"{"rts":2}"#);
                }
                12 => {
                    let mut bytes = fs::read(rig.base_path()).unwrap();
                    bytes.pop();
                    fs::write(rig.base_path(), bytes).unwrap();
                }
                13 => {
                    // `pull_drop` stopped between its record write and the stage delete.
                    let mut file = record(&rig);
                    file.drop_pull().unwrap();
                    rig.base_store().write(&RealOps, &file).unwrap();
                }
                _ => {}
            }
        }
        7..=9 => {
            adopt_first(&rig, 'a', 1, "st-a");
            let closure = {
                let mut lease = viewed(&rig);
                if n == 7 {
                    begin_push(&mut lease, 's');
                    put_one(&mut lease, 1, &plain_of(300, 40));
                    run_flush_pack(&mut lease, &RealOps).expect("a pack flushed");
                    Vec::new()
                } else {
                    push_to_root(&mut lease, 's', 40, "st-s", Some(snap('a').as_str()), &[snap('a').as_str()])
                }
            };
            if n == 9 {
                let packs = record(&rig).pending.unwrap().packs;
                flip_file(&file_of(&rig, &ObjName::Pack(Id26::parse(&packs[0]).unwrap())), 20);
                let mut lease = viewed(&rig);
                assert_eq!(run_recover(&mut lease, &RealOps).unwrap().action, "present");
                assert_eq!(run_verify(&mut lease, &RealOps, &closure_bytes(&closure)), Err(SessionCode::VerifyFailed));
            }
            // B pushed T on R while A's push was in flight.
            let lease = viewed(&rig);
            plant_root(&rig, &lease, 't', &rjson(&snap('t'), Some(snap('a').as_str()), &[snap('a').as_str()], "m-t"));
        }
        10 => {
            b_pushed_t_on_a(&rig);
            let mut lease = viewed(&rig);
            run_begin(&mut lease, &RealOps, snap('s').as_str(), Some(json!({ "kind": "keep" })), 5).expect("begin with a choice");
        }
        other => panic!("no decision state {other}"),
    }
    rig
}

// ---------------------------------------------------------------- S4a-PENDING at the command level

fn begin(rig: &Rig, c: char) -> Result<PullBeginReply, SessionCode> {
    let mut lease = viewed(rig);
    run_pull_begin(&mut lease, &RealOps, &begin_body(c), 9)
}

#[test]
fn s4a_pending_begin_writes_a_pull_pending_over_a_fast_forward_a_join_and_no_record() {
    // DS3: base R, T on R.
    let rig = ds(3);
    assert_eq!(begin(&rig, 't'), Ok(PullBeginReply { packs: 0 }));
    let pending = record(&rig).pending.expect("pending");
    assert_eq!((pending.kind.as_str(), pending.snap_id.as_deref()), ("pull", Some(snap('t').as_str())));
    assert_eq!(pending.committing, Some(false));
    assert_eq!(record(&rig).base.unwrap().snap_id, snap('a').as_str(), "the base is untouched");
    // DS2: no record at all.
    let rig = ds(2);
    assert!(!rig.base_path().exists());
    assert_eq!(begin(&rig, 't'), Ok(PullBeginReply { packs: 0 }));
    assert_eq!(record(&rig).pending.unwrap().kind, "pull");
    // The session's own copy is the one the next command in the run sees.
    let mut lease = viewed(&rig);
    assert_eq!(run_pull_begin(&mut lease, &RealOps, &begin_body('t'), 9), Err(SessionCode::PullPending));
}

#[test]
fn s4a_pending_each_refusal_writes_and_deletes_nothing_and_is_answered_in_order() {
    // A pull pending: DS4.
    let rig = ds(4);
    let before = bytes_and_stages(&rig);
    mk_stage(&rig, 'o');
    let with_orphan = bytes_and_stages(&rig);
    assert_ne!(before, with_orphan);
    assert_eq!(begin(&rig, 'c'), Err(SessionCode::PullPending));
    assert_eq!(bytes_and_stages(&rig), with_orphan, "an orphan stage stays when the begin is refused");
    // A push pending with a choice: DS10.
    let rig = ds(10);
    mk_stage(&rig, 'o');
    let before = bytes_and_stages(&rig);
    assert_eq!(begin(&rig, 't'), Err(SessionCode::NeedsChoice));
    assert_eq!(bytes_and_stages(&rig), before);
    // A present, not verify-failed push pending: DS8.
    let rig = ds(8);
    mk_stage(&rig, 'o');
    let before = bytes_and_stages(&rig);
    assert_eq!(begin(&rig, 't'), Err(SessionCode::Order));
    assert_eq!(bytes_and_stages(&rig), before);
}

#[test]
fn s4a_pending_a_push_pending_whose_root_is_absent_or_failed_verification_hands_its_packs_on() {
    for n in [7u8, 9] {
        let rig = ds(n);
        let pushed = record(&rig).pending.unwrap().packs;
        assert!(!pushed.is_empty());
        assert_eq!(begin(&rig, 't'), Ok(PullBeginReply { packs: pushed.len() }), "DS{n}");
        let pending = record(&rig).pending.unwrap();
        assert_eq!((pending.kind.as_str(), pending.packs), ("pull", pushed), "DS{n}");
    }
}

#[test]
fn s4a_pending_a_damaged_record_is_base_damaged_and_kept_and_a_newer_view_is_newer_and_writes_nothing() {
    // DS12: the record's last byte is cut; the stage it names stays.
    let rig = ds(12);
    let before = bytes_and_stages(&rig);
    assert_eq!(begin(&rig, 't'), Err(SessionCode::BaseDamaged));
    assert_eq!(bytes_and_stages(&rig), before, "the record and every stage are kept");
    // DS11: a root a later version wrote; the session's writes stop.
    let rig = ds(11);
    let before = bytes_and_stages(&rig);
    let mut lease = viewed(&rig);
    assert_eq!(run_pull_begin(&mut lease, &RealOps, &begin_body('t'), 9), Err(SessionCode::Newer));
    assert!(lease.session().writes_stopped());
    drop(lease);
    assert_eq!(bytes_and_stages(&rig), before);
    // A record a later version wrote.
    let rig = ds(3);
    let mut value: Value = serde_json::from_slice(&fs::read(rig.base_path()).unwrap()).unwrap();
    value["v"] = json!(2);
    fs::write(rig.base_path(), serde_json::to_vec(&value).unwrap()).unwrap();
    let before = bytes_and_stages(&rig);
    assert_eq!(begin(&rig, 't'), Err(SessionCode::Newer));
    assert_eq!(bytes_and_stages(&rig), before);
}

#[test]
fn s4a_pending_begin_needs_a_view_and_a_readable_body_and_an_unreadable_one_writes_nothing() {
    let rig = ds(3);
    let before = bytes_and_stages(&rig);
    rig.sessions.revoke_on_reload();
    let token = rig.open().unwrap().token;
    let mut lease = rig.sessions.lease(token).unwrap();
    assert_eq!(run_pull_begin(&mut lease, &RealOps, &begin_body('t'), 9), Err(SessionCode::Order), "no view yet");
    run_view(&mut lease, &RealOps, 7).unwrap();
    for body in [
        b"not json".to_vec(),
        serde_json::to_vec(&json!({ "snapId": "short", "target": { "state": "a", "manifestOid": "b" }, "pre": {} })).unwrap(),
        serde_json::to_vec(&json!({ "snapId": snap('t').as_str(), "target": { "state": "a b", "manifestOid": "b" },
            "pre": { "state": "a", "manifestOid": "b", "baseSeq": 1, "sides": {}, "omitted": [] } })).unwrap(),
        serde_json::to_vec(&json!({ "snapId": snap('t').as_str(), "extra": 1, "target": { "state": "a", "manifestOid": "b" },
            "pre": { "state": "a", "manifestOid": "b", "baseSeq": 1, "sides": {}, "omitted": [] } })).unwrap(),
    ] {
        assert_eq!(run_pull_begin(&mut lease, &RealOps, &body, 9), Err(SessionCode::BadRequest), "{}", String::from_utf8_lossy(&body));
    }
    drop(lease);
    assert_eq!(bytes_and_stages(&rig), before);
}

#[test]
fn s4a_pending_a_pull_pending_beyond_the_record_bound_stops_io_and_writes_nothing() {
    let rig = ds(3);
    let before = bytes_and_stages(&rig);
    let omitted: Vec<Value> = (0..9_000).map(|i| json!({ "kind": "asset", "ref": format!("assets/{i:0>1000}"), "oid": null })).collect();
    let body = serde_json::to_vec(&json!({
        "snapId": snap('t').as_str(),
        "target": { "state": "st-t", "manifestOid": "m-t" },
        "pre": { "state": "st-a", "manifestOid": "m-a", "baseSeq": 4, "sides": {}, "omitted": omitted },
    }))
    .unwrap();
    assert!(body.len() > BASE_READ_CAP);
    let mut lease = viewed(&rig);
    assert_eq!(run_pull_begin(&mut lease, &RealOps, &body, 9), Err(SessionCode::Io));
    drop(lease);
    assert_eq!(bytes_and_stages(&rig), before);
}

// ---------------------------------------------------------------- N4

#[test]
fn s4a_pending_add_replacing_appends_once_per_ref_and_refuses_a_different_entry() {
    let rig = ds(4);
    let mut lease = viewed(&rig);
    let first = replacing_body("assets/a.png", Some("pre-1"), "tgt-1");
    run_pull_add_replacing(&mut lease, &RealOps, &first).expect("a new entry");
    let after_first = fs::read(rig.base_path()).unwrap();
    let list = record(&rig).pending.unwrap().replacing.unwrap();
    assert_eq!(list, vec![Replacing { reference: "assets/a.png".into(), kind: RefKind::Asset, pre_oid: Some("pre-1".into()), target_oid: "tgt-1".into(), failed: 0 }]);
    run_pull_add_replacing(&mut lease, &RealOps, &first).expect("an identical entry succeeds");
    assert_eq!(fs::read(rig.base_path()).unwrap(), after_first, "an identical entry writes nothing");
    let different = replacing_body("assets/a.png", Some("pre-2"), "tgt-1");
    assert_eq!(run_pull_add_replacing(&mut lease, &RealOps, &different), Err(SessionCode::Internal));
    assert_eq!(fs::read(rig.base_path()).unwrap(), after_first, "a different entry writes nothing");
    run_pull_add_replacing(&mut lease, &RealOps, &replacing_body("assets/b.png", None, "tgt-2")).expect("another ref");
    assert_eq!(record(&rig).pending.unwrap().replacing.unwrap().len(), 2);
    assert_eq!(run_pull_add_replacing(&mut lease, &RealOps, b"{}"), Err(SessionCode::BadRequest));
}

#[test]
fn s4a_pending_an_asset_ref_of_any_length_rule_1_admits_is_recorded_and_one_byte_more_is_refused() {
    // The record's ref bound is the key bound of every sync_folder command, so a key the page's
    // step 1.6a admits always fits `replacing` and `pre.omitted`.
    assert!(ASSET_REF_CAP >= KEY_CAP);
    let at_cap = format!("assets/{}", "k".repeat(KEY_CAP - "assets/".len()));
    let over = format!("{at_cap}k");
    assert_eq!((at_cap.len(), over.len()), (KEY_CAP, KEY_CAP + 1));
    let rig = ds(4);
    let mut lease = viewed(&rig);
    run_pull_add_replacing(&mut lease, &RealOps, &replacing_body(&at_cap, Some("pre-1"), "tgt-1")).expect("a key at KEY_CAP");
    drop(lease);
    assert_eq!(record(&rig).pending.unwrap().replacing.unwrap()[0].reference, at_cap, "it reads back");
    let mut lease = viewed(&rig);
    assert_eq!(run_pull_add_replacing(&mut lease, &RealOps, &replacing_body(&over, None, "tgt-2")), Err(SessionCode::Io));
    drop(lease);
    let rig = ds(3);
    let omitted = |reference: &str| {
        serde_json::to_vec(&json!({
            "snapId": snap('t').as_str(),
            "target": { "state": "st-t", "manifestOid": "m-t" },
            "pre": { "state": "st-a", "manifestOid": "m-a", "baseSeq": 4, "sides": {},
                     "omitted": [{ "kind": "asset", "ref": reference, "oid": null }] },
        }))
        .unwrap()
    };
    let mut lease = viewed(&rig);
    assert_eq!(run_pull_begin(&mut lease, &RealOps, &omitted(&over), 9), Err(SessionCode::BadRequest));
    drop(lease);
    let mut lease = viewed(&rig);
    run_pull_begin(&mut lease, &RealOps, &omitted(&at_cap), 9).expect("an omitted ref at KEY_CAP");
    drop(lease);
    assert_eq!(record(&rig).pending.unwrap().pre.unwrap().omitted[0].reference, at_cap);
}

#[test]
fn s4a_pending_an_inlay_ref_and_a_side_id_keep_the_smaller_bound() {
    let at_cap = "i".repeat(REF_CAP);
    let over = "i".repeat(REF_CAP + 1);
    assert!(REF_CAP < ASSET_REF_CAP);
    let inlay = |reference: &str| {
        serde_json::to_vec(&json!({ "ref": reference, "kind": "inlay", "preOid": null, "targetOid": "tgt-1" })).unwrap()
    };
    let rig = ds(4);
    let mut lease = viewed(&rig);
    run_pull_add_replacing(&mut lease, &RealOps, &inlay(&at_cap)).expect("an inlay ref at its bound");
    drop(lease);
    let held = record(&rig);
    assert_eq!(held.pending.unwrap().replacing.unwrap()[0].reference, at_cap, "it reads back");
    let before = fs::read(rig.base_path()).unwrap();
    let mut lease = viewed(&rig);
    assert_eq!(run_pull_add_replacing(&mut lease, &RealOps, &inlay(&over)), Err(SessionCode::Io));
    drop(lease);
    assert_eq!(fs::read(rig.base_path()).unwrap(), before, "a refused entry writes nothing");
    let begin = |sides: serde_json::Value, omitted: serde_json::Value| {
        serde_json::to_vec(&json!({
            "snapId": snap('t').as_str(),
            "target": { "state": "st-t", "manifestOid": "m-t" },
            "pre": { "state": "st-a", "manifestOid": "m-a", "baseSeq": 4, "sides": sides, "omitted": omitted },
        }))
        .unwrap()
    };
    let rig = ds(3);
    for (label, body) in [
        ("a side id over the bound", begin(json!({ over.clone(): "oid-a" }), json!([]))),
        ("an inlay omitted ref over the bound", begin(json!({}), json!([{ "kind": "inlay", "ref": over, "oid": null }]))),
        ("a side omitted ref over the bound", begin(json!({}), json!([{ "kind": "side", "ref": over, "oid": null }]))),
    ] {
        let mut lease = viewed(&rig);
        assert_eq!(run_pull_begin(&mut lease, &RealOps, &body, 9), Err(SessionCode::BadRequest), "{label}");
    }
    let mut lease = viewed(&rig);
    run_pull_begin(
        &mut lease,
        &RealOps,
        &begin(json!({ at_cap.clone(): "oid-a" }), json!([{ "kind": "inlay", "ref": at_cap, "oid": null }])),
        9,
    )
    .expect("a side id and an inlay ref at the bound");
}

#[test]
fn s4a_pending_add_replacing_without_a_pull_pending_is_order_and_over_the_bound_is_io() {
    // No record at all, a push pending, no pending.
    let rig = ds(1);
    let mut lease = viewed(&rig);
    assert_eq!(run_pull_add_replacing(&mut lease, &RealOps, &replacing_body("assets/a", None, "t")), Err(SessionCode::Order));
    drop(lease);
    assert!(!rig.base_path().exists(), "nothing was created");
    for n in [3u8, 7] {
        let rig = ds(n);
        let before = bytes_and_stages(&rig);
        let mut lease = viewed(&rig);
        assert_eq!(run_pull_add_replacing(&mut lease, &RealOps, &replacing_body("assets/a", None, "t")), Err(SessionCode::Order), "DS{n}");
        drop(lease);
        assert_eq!(bytes_and_stages(&rig), before);
    }
    // A record close to the 8 MiB bound: the append that would cross it is `io`.
    let rig = ds(4);
    let mut file = record(&rig);
    let entry_len = serde_json::to_vec(&Replacing { reference: format!("assets/{:0>1000}", 0), kind: RefKind::Asset, pre_oid: None, target_oid: "tgt".into(), failed: 0 })
        .unwrap()
        .len()
        + 1;
    let room = BASE_READ_CAP - serde_json::to_vec(&file).unwrap().len() - 2_000;
    for index in 0..room / entry_len {
        let reference = format!("assets/{index:0>1000}");
        file.add_replacing(Replacing { reference, kind: RefKind::Asset, pre_oid: None, target_oid: "tgt".into(), failed: 0 }).unwrap();
    }
    assert!(serde_json::to_vec(&file).unwrap().len() <= BASE_READ_CAP);
    rig.base_store().write(&RealOps, &file).unwrap();
    let before = bytes_and_stages(&rig);
    let mut lease = viewed(&rig);
    let mut refused = None;
    for i in 0..3 {
        let body = replacing_body(&format!("assets/z{i:0>1000}"), None, "tgt");
        if let Err(code) = run_pull_add_replacing(&mut lease, &RealOps, &body) {
            refused = Some(code);
            break;
        }
    }
    assert_eq!(refused, Some(SessionCode::Io));
    drop(lease);
    assert!(fs::read(rig.base_path()).unwrap().len() <= BASE_READ_CAP);
    assert_ne!(bytes_and_stages(&rig), before, "the entries that fit were written");
}

#[test]
fn s4a_pending_add_replacing_and_drop_stop_on_a_newer_view_or_a_damaged_record_before_writing() {
    for (n, want) in [(11u8, SessionCode::Newer), (12, SessionCode::BaseDamaged)] {
        let rig = ds(n);
        let before = bytes_and_stages(&rig);
        let mut lease = viewed(&rig);
        assert_eq!(run_pull_add_replacing(&mut lease, &RealOps, &replacing_body("assets/a", None, "t")), Err(want), "DS{n} add");
        assert_eq!(run_pull_drop(&mut lease, &RealOps), Err(want), "DS{n} drop");
        assert_eq!(lease.session().writes_stopped(), want == SessionCode::Newer);
        drop(lease);
        assert_eq!(bytes_and_stages(&rig), before, "DS{n}");
    }
}

// ---------------------------------------------------------------- N5 and the stage cleanup

#[test]
fn s4a_stageclean_drop_clears_the_pending_then_deletes_the_stage_and_refuses_while_committing() {
    let rig = ds(4);
    assert_eq!(stage_dirs(&rig), vec![snap('t').as_str().to_owned()]);
    let mut lease = viewed(&rig);
    run_pull_drop(&mut lease, &RealOps).expect("dropped");
    assert!(record(&rig).pending.is_none());
    assert!(stage_dirs(&rig).is_empty(), "the stage went with the pending pull");
    assert_eq!(run_pull_drop(&mut lease, &RealOps), Err(SessionCode::Order), "no pull pending left");
    drop(lease);
    // A join pull pending has no stage directory to delete.
    let rig = ds(5);
    let mut lease = viewed(&rig);
    run_pull_drop(&mut lease, &RealOps).expect("dropped");
    drop(lease);
    assert!(record(&rig).pending.is_none());
    // Committing: nothing is written or deleted.
    let rig = ds(4);
    let mut file = record(&rig);
    file.pending.as_mut().unwrap().committing = Some(true);
    rig.base_store().write(&RealOps, &file).unwrap();
    let before = bytes_and_stages(&rig);
    let mut lease = viewed(&rig);
    assert_eq!(run_pull_drop(&mut lease, &RealOps), Err(SessionCode::Order));
    drop(lease);
    assert_eq!(bytes_and_stages(&rig), before);
    // A push pending, and no pending: order.
    for n in [3u8, 7] {
        let rig = ds(n);
        let before = bytes_and_stages(&rig);
        let mut lease = viewed(&rig);
        assert_eq!(run_pull_drop(&mut lease, &RealOps), Err(SessionCode::Order), "DS{n}");
        drop(lease);
        assert_eq!(bytes_and_stages(&rig), before);
    }
}

#[test]
fn s4a_stageclean_begin_deletes_orphan_stages_after_its_refusals_and_before_its_write() {
    // DS13: the drop stopped after its record write; stage T is an orphan the begin deletes.
    let rig = ds(13);
    assert_eq!(stage_dirs(&rig), vec![snap('t').as_str().to_owned()]);
    mk_stage(&rig, 'o');
    assert_eq!(begin(&rig, 't'), Ok(PullBeginReply { packs: 0 }));
    assert!(stage_dirs(&rig).is_empty(), "every orphan went, the target's own too: step 3 restages it");
    assert_eq!(record(&rig).pending.unwrap().kind, "pull");
    // A missing record: the orphans of a folder with no record go as well.
    let rig = ds(2);
    mk_stage(&rig, 'o');
    assert_eq!(begin(&rig, 't'), Ok(PullBeginReply { packs: 0 }));
    assert!(stage_dirs(&rig).is_empty());
}

// ---------------------------------------------------------------- the stage commands

/// A pack of multi-chunk objects (chunk 64) planted in the folder.
pub(super) fn plant_pack(rig: &Rig, pack: &Id26, objects: &[(u8, Vec<u8>)]) -> Vec<Id32> {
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

pub(super) fn statuses(reply: &[u8]) -> Vec<(u8, Vec<u8>)> {
    reply.chunks_exact(33).map(|c| (c[0], c[1..].to_vec())).collect()
}

#[test]
fn s4a_stage_objects_stages_each_oid_and_stage_read_opens_its_chunks() {
    let rig = Rig::new();
    let (a, b) = (plain_of(300, 1), plain_of(70, 2));
    let oids = plant_pack(&rig, &Id26::parse(&"a".repeat(26)).unwrap(), &[(3, a.clone()), (4, b.clone())]);
    let unknown = Id32([9; 32]);
    let mut lease = viewed(&rig);
    let reply = run_stage_objects(&mut lease, &RealOps, &stage_body('t', &[oids[1], unknown, oids[0]])).unwrap();
    assert_eq!(
        statuses(&reply),
        vec![(STATUS_OK, oids[1].as_bytes().to_vec()), (STATUS_MISSING, unknown.as_bytes().to_vec()), (STATUS_OK, oids[0].as_bytes().to_vec())]
    );
    let dir = rig.local.join("sync-stage").join(id('f').as_str()).join(snap('t').as_str());
    let mut names: Vec<String> = fs::read_dir(&dir).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).collect();
    names.sort();
    let mut want = vec![format!("{}.rss", oids[0].to_text()), format!("{}.rss", oids[1].to_text())];
    want.sort();
    assert_eq!(names, want, "no temp is left and the missing oid has no file");
    let mut plain = Vec::new();
    for chunk in 0..5u32 {
        let got = run_stage_read(&mut lease, &read_body('t', &oids[0], chunk)).unwrap();
        assert_eq!(got[0], STATUS_OK);
        plain.extend_from_slice(&got[1..]);
    }
    assert_eq!(plain, a);
    assert_eq!(run_stage_read(&mut lease, &read_body('t', &oids[0], 5)).unwrap(), vec![STATUS_DAMAGED], "a chunk past the last");
    // A second staging replaces the file with an equal one.
    let again = run_stage_objects(&mut lease, &RealOps, &stage_body('t', &oids[..1])).unwrap();
    assert_eq!(statuses(&again)[0].0, STATUS_OK);
    assert_eq!(run_stage_read(&mut lease, &read_body('t', &oids[0], 0)).unwrap()[0], STATUS_OK);
}

#[test]
fn s4a_stage_objects_answers_damaged_for_a_flipped_object_and_keeps_the_failing_location_in_the_record() {
    let rig = Rig::new();
    let pack = Id26::parse(&"a".repeat(26)).unwrap();
    let oids = plant_pack(&rig, &pack, &[(3, plain_of(300, 1)), (4, plain_of(300, 2))]);
    flip_file(&file_of(&rig, &ObjName::Pack(pack.clone())), 30);
    let token = rig.open().unwrap().token;
    {
        let mut lease = rig.sessions.lease(token).unwrap();
        run_view(&mut lease, &RealOps, 7).unwrap();
        let reply = run_stage_objects(&mut lease, &RealOps, &stage_body('t', &oids)).unwrap();
        let answers = statuses(&reply);
        assert_eq!(answers[0].0, STATUS_DAMAGED);
        assert_eq!(answers[1].0, STATUS_OK, "the neighbour is staged");
        assert!(lease.session().run_view().bad().contains(&pack, &oids[0]));
        let dir = rig.local.join("sync-stage").join(id('f').as_str()).join(snap('t').as_str());
        assert!(!dir.join(format!("{}.rss", oids[0].to_text())).exists(), "a damaged object leaves no final file");
    }
    rig.sessions.close(&RealOps, token).unwrap();
    assert!(record(&rig).bad.contains_key(pack.as_str()), "the failing location is in the base record after the close");
}

#[test]
fn s4a_stage_objects_refuses_a_request_over_the_oid_cap_before_staging_and_a_bad_snap_id() {
    let rig = Rig::new();
    let oids = plant_pack(&rig, &Id26::parse(&"a".repeat(26)).unwrap(), &[(3, plain_of(100, 1))]);
    let mut lease = viewed(&rig);
    let mut over = snap('t').as_str().as_bytes().to_vec();
    over.extend(vec![7u8; (MAX_REQUEST_OIDS + 1) * 32]);
    assert_eq!(run_stage_objects(&mut lease, &RealOps, &over), Err(SessionCode::BadRequest));
    assert_eq!(run_stage_objects(&mut lease, &RealOps, b"short"), Err(SessionCode::BadRequest));
    let mut upper = b"T".repeat(26);
    upper.extend_from_slice(oids[0].as_bytes());
    assert_eq!(run_stage_objects(&mut lease, &RealOps, &upper), Err(SessionCode::BadRequest));
    let mut ragged = stage_body('t', &oids);
    ragged.push(0);
    assert_eq!(run_stage_objects(&mut lease, &RealOps, &ragged), Err(SessionCode::BadRequest));
    drop(lease);
    assert!(stage_dirs(&rig).is_empty(), "nothing was staged");
    // No view: order.
    rig.sessions.revoke_on_reload();
    let token = rig.open().unwrap().token;
    let mut lease = rig.sessions.lease(token).unwrap();
    assert_eq!(run_stage_objects(&mut lease, &RealOps, &stage_body('t', &oids)), Err(SessionCode::Order));
}

#[test]
fn s4a_stage_read_answers_missing_and_damaged_without_touching_bad() {
    let rig = Rig::new();
    let pack = Id26::parse(&"a".repeat(26)).unwrap();
    let oids = plant_pack(&rig, &pack, &[(3, plain_of(300, 1))]);
    let mut lease = viewed(&rig);
    run_stage_objects(&mut lease, &RealOps, &stage_body('t', &oids)).unwrap();
    let file = rig.local.join("sync-stage").join(id('f').as_str()).join(snap('t').as_str()).join(format!("{}.rss", oids[0].to_text()));
    let good = fs::read(&file).unwrap();
    let before_bad = lease.session().run_view().bad().clone();
    let read = |lease: &mut Lease<'_>, chunk: u32| run_stage_read(lease, &read_body('t', &oids[0], chunk)).unwrap();
    assert_eq!(read(&mut lease, 0)[0], STATUS_OK);
    // A header with v 2 and a removed file: missing.
    let mut v2 = good.clone();
    v2[4] = 2;
    fs::write(&file, &v2).unwrap();
    assert_eq!(read(&mut lease, 0), vec![STATUS_MISSING]);
    fs::remove_file(&file).unwrap();
    assert_eq!(read(&mut lease, 0), vec![STATUS_MISSING]);
    // A flipped byte in chunk 1 and a file cut inside chunk 1: chunk 0 still opens, chunk 1 is damaged.
    let chunk1 = 32 + 16 + 64 + 16;
    let mut flipped = good.clone();
    flipped[chunk1 + 3] ^= 1;
    fs::write(&file, &flipped).unwrap();
    assert_eq!(read(&mut lease, 0)[0], STATUS_OK);
    assert_eq!(read(&mut lease, 1), vec![STATUS_DAMAGED]);
    fs::write(&file, &good[..chunk1 + 10]).unwrap();
    assert_eq!(read(&mut lease, 0)[0], STATUS_OK);
    assert_eq!(read(&mut lease, 1), vec![STATUS_DAMAGED]);
    assert_eq!(lease.session().run_view().bad(), &before_bad, "a stage file is no folder location");
    // A request that is not snapId, oid and chunk.
    assert_eq!(run_stage_read(&mut lease, &read_body('t', &oids[0], 0)[..60]), Err(SessionCode::BadRequest));
}

/// The length request of `stage_read` (chunk `u32::MAX`) answers the staged object's plaintext
/// length from the stage file alone, so recovery needs no folder index.
#[test]
fn s4b_stage_read_length_request_answers_the_plain_length_from_the_stage_file() {
    let rig = Rig::new();
    let pack = Id26::parse(&"a".repeat(26)).unwrap();
    let oids = plant_pack(&rig, &pack, &[(3, plain_of(300, 1)), (4, plain_of(70, 2))]);
    let mut lease = viewed(&rig);
    run_stage_objects(&mut lease, &RealOps, &stage_body('t', &oids)).unwrap();
    let length = |lease: &mut Lease<'_>, oid: &Id32| run_stage_read(lease, &read_body('t', oid, u32::MAX));
    let mut want = vec![STATUS_OK];
    want.extend_from_slice(&300u64.to_le_bytes());
    assert_eq!(length(&mut lease, &oids[0]).unwrap(), want);
    let mut want = vec![STATUS_OK];
    want.extend_from_slice(&70u64.to_le_bytes());
    assert_eq!(length(&mut lease, &oids[1]).unwrap(), want, "per object");
    // A chunk past the last stays damaged: only the maximum index is the length request.
    assert_eq!(run_stage_read(&mut lease, &read_body('t', &oids[0], u32::MAX - 1)).unwrap(), vec![STATUS_DAMAGED]);
    // A flipped chunk does not hide the length; no file or no v1 header is missing.
    let file = rig.local.join("sync-stage").join(id('f').as_str()).join(snap('t').as_str()).join(format!("{}.rss", oids[0].to_text()));
    let good = fs::read(&file).unwrap();
    let mut flipped = good.clone();
    flipped[32 + 16 + 3] ^= 1;
    fs::write(&file, &flipped).unwrap();
    assert_eq!(length(&mut lease, &oids[0]).unwrap()[0], STATUS_OK);
    let mut v2 = good.clone();
    v2[4] = 2;
    fs::write(&file, &v2).unwrap();
    assert_eq!(length(&mut lease, &oids[0]).unwrap(), vec![STATUS_MISSING]);
    fs::remove_file(&file).unwrap();
    assert_eq!(length(&mut lease, &oids[0]).unwrap(), vec![STATUS_MISSING]);
}

/// The stage's directory chain is made, then flushed from the folder directory up, before the
/// first object's temp is created; a refused flush stops nothing.
#[test]
fn s4af_stage_objects_makes_the_snap_directory_then_flushes_its_three_ancestors_before_the_first_temp() {
    let rig = Rig::new();
    let oids = plant_pack(&rig, &Id26::parse(&"a".repeat(26)).unwrap(), &[(3, plain_of(300, 1))]);
    let mut lease = viewed(&rig);
    let ops = RecOps::new();
    run_stage_objects(&mut lease, &ops, &stage_body('t', &oids)).unwrap();
    let stage_root = rig.local.join("sync-stage");
    let folder_dir = stage_root.join(id('f').as_str());
    let snap_dir = folder_dir.join(snap('t').as_str());
    let events = ops.events();
    let at = |event: String| events.iter().position(|e| *e == event).unwrap_or_else(|| panic!("{event} missing in {events:?}"));
    let made = at(format!("create_dir_all:{}", snap_dir.display()));
    let flushes = [folder_dir, stage_root, rig.local.clone()].map(|dir| at(format!("sync_dir:{}", dir.display())));
    let first_temp = at("create:temp".to_owned());
    assert!(
        made < flushes[0] && flushes[0] < flushes[1] && flushes[1] < flushes[2] && flushes[2] < first_temp,
        "create, then flush folder dir, sync-stage, local, then the first temp: {events:?}"
    );
}

#[test]
fn s4af_stage_objects_a_refused_ancestor_flush_does_not_stop_the_staging() {
    let rig = Rig::new();
    let oids = plant_pack(&rig, &Id26::parse(&"a".repeat(26)).unwrap(), &[(3, plain_of(300, 1))]);
    let mut lease = viewed(&rig);
    let ops = RecOps::new();
    *ops.refuse_sync_dir.lock().unwrap() = true;
    let reply = run_stage_objects(&mut lease, &ops, &stage_body('t', &oids)).expect("a failed flush never fails the request");
    assert_eq!(statuses(&reply)[0].0, STATUS_OK);
    assert!(ops.events().iter().any(|e| e.starts_with("sync_dir:")), "the flushes were tried");
}

/// `stage_all` stops between two ranges once the session is revoked, and reads no more.
#[test]
fn s4af_stage_all_a_revoked_session_stops_before_the_next_range_is_read() {
    let ks = keys();
    let k = ks.obj();
    let sink = MemSink::new();
    let far = (4u8, plain_of((RANGE_GAP as usize) + 4_000, 8), 65_536u32);
    let oids = mem_pack(&sink, 'a', &[(3, plain_of(300, 1), 64), far, (3, plain_of(300, 2), 64)]);
    let view = mem_view(&sink);
    let pack = ObjName::Pack(id('a'));
    let before = sink.read_ranges(&pack).len();
    // The checks are one before each range and one per chunk of a staged object: the first
    // object has five chunks, so the seventh check is the one before the second range.
    let checks = std::cell::Cell::new(0usize);
    let revoked = || {
        checks.set(checks.get() + 1);
        checks.get() >= 7
    };
    let scratch = Scratch::new();
    let mut bad = BadSet::default();
    let wanted = [oids[0], oids[2]];
    assert_eq!(stage_all(&sink, &RealOps, &k, &view, &mut bad, scratch.path(), &wanted, &revoked), Err(SessionCode::SessionGone));
    assert_eq!(sink.read_ranges(&pack)[before..].len(), 1, "the second range is never read");
}

// ---------------------------------------------------------------- S4a-FREE

#[test]
fn s4a_free_answers_numbers_for_both_directories_and_the_nearest_ancestor_of_a_missing_one() {
    let scratch = Scratch::new();
    let reply = free_pair(scratch.path(), &scratch.path().join("not").join("yet"), Some(u64::MAX));
    // Diagnostic: the values are host-dependent; only their presence is asserted.
    eprintln!("pull_free on this host: {reply:?}");
    assert!(reply.app_data.is_some() && reply.stage.is_some());
    assert!(reply.app_data.unwrap() <= (1u64 << 53) - 1);
    assert_eq!(reply.folder, Some((1u64 << 53) - 1), "the folder's answer is clamped as the others are");
    let none = free_pair(Path::new(""), Path::new(""), None);
    assert_eq!((none.app_data, none.folder), (None, None), "a path with no existing ancestor, and a folder that cannot say, are unknown");
}

// ---------------------------------------------------------------- S4a-PROBE

pub(super) fn env_of(base: &Path) -> AssetEnv<'_> {
    AssetEnv { base, open: &open_asset_file, windows: cfg!(windows) }
}

pub(super) fn probe_body(keys: &[&str]) -> Vec<u8> {
    keys.iter().flat_map(|k| (k.len() as u32).to_le_bytes().into_iter().chain(k.bytes())).collect()
}

pub(super) fn write_key(base: &Path, key: &str, id: &str, last: bool) {
    crate::chunked_io::write_chunk_key(base, key, id, 0, "AAAA", last, false, None).expect("write");
}

fn dir_snapshot(base: &Path) -> Vec<String> {
    fn walk(dir: &Path, prefix: &str, out: &mut Vec<String>) {
        if let Ok(entries) = fs::read_dir(dir) {
            for entry in entries.flatten() {
                let name = format!("{prefix}/{}", entry.file_name().to_string_lossy());
                out.push(name.clone());
                if entry.path().is_dir() {
                    walk(&entry.path(), &name, out);
                }
            }
        }
    }
    let mut out = Vec::new();
    walk(base, "", &mut out);
    out.sort();
    out
}

#[test]
fn s4a_probe_answers_folder_file_and_absent_per_key_in_request_order() {
    let scratch = Scratch::new();
    let base = scratch.path();
    // An empty folder: written and removed.
    write_key(base, "assets/p/q.png", "0123456789abcdef", true);
    crate::app_fs::remove_key(base, "assets/p/q.png").unwrap();
    // A folder holding only the temp of a writer that never finished.
    write_key(base, "assets/t/incoming-x", "fedcba9876543210", false);
    // A file; its descendants cannot be held (the ancestor is a file).
    write_key(base, "assets/f.png", "00000000000000aa", true);
    let keys = ["assets/p", "assets/t", "assets/f.png", "assets/n.png", "assets/f.png/x.png", "assets/p/zz.png"];
    let reply = probe_asset_keys(&env_of(base), &probe_body(&keys)).unwrap();
    assert_eq!(reply, vec![PROBE_FOLDER, PROBE_FOLDER, PROBE_FILE, PROBE_ABSENT, PROBE_CANNOT, PROBE_ABSENT]);
    assert_eq!(probe_asset_keys(&env_of(base), &[]).unwrap(), Vec::<u8>::new());
    assert_eq!(probe_asset_keys(&env_of(base), &probe_body(&["assets/n.png", "assets/p"])).unwrap(), vec![PROBE_ABSENT, PROBE_FOLDER], "request order");
}

/// A link at `link` to `target`; `false` (after a diagnostic line) where the host cannot make one.
pub(super) fn make_link(target: &Path, link: &Path, dir: bool) -> bool {
    #[cfg(unix)]
    let made = {
        let _ = dir;
        std::os::unix::fs::symlink(target, link)
    };
    #[cfg(windows)]
    let made = if dir { std::os::windows::fs::symlink_dir(target, link) } else { std::os::windows::fs::symlink_file(target, link) };
    match made {
        Ok(()) => true,
        Err(e) => {
            eprintln!("diagnostic: this host cannot make a link here, the row is not run: {e}");
            false
        }
    }
}

#[test]
fn s4af_probe_a_key_under_a_file_cannot_be_held() {
    let scratch = Scratch::new();
    let base = scratch.path();
    write_key(base, "assets/f.png", "00000000000000aa", true);
    write_key(base, "assets/d/x.png", "00000000000000ab", true);
    let keys = [
        "assets/f.png/x.png",
        "assets/f.png/y/z.png",
        "assets/f.png/y/z/w.png",
        "assets/n/m.png",
        "assets/d/x.png",
        "assets/d/y.png",
        "assets/d/e/y.png",
        "assets/f.png",
    ];
    let reply = probe_asset_keys(&env_of(base), &probe_body(&keys)).unwrap();
    assert_eq!(
        reply,
        vec![PROBE_CANNOT, PROBE_CANNOT, PROBE_CANNOT, PROBE_ABSENT, PROBE_FILE, PROBE_ABSENT, PROBE_ABSENT, PROBE_FILE],
        "under a file at any depth cannot be held; missing or plain folders above a key are absent"
    );
    // A base with no `assets` folder at all: nothing is above the key but missing folders.
    let fresh = Scratch::new();
    assert_eq!(probe_asset_keys(&env_of(fresh.path()), &probe_body(&["assets/a.png", "assets/n/m.png"])).unwrap(), vec![PROBE_ABSENT, PROBE_ABSENT]);
    // `assets` itself a file: the walk reaches it.
    let blocked = Scratch::new();
    fs::write(blocked.path().join("assets"), b"x").unwrap();
    assert_eq!(
        probe_asset_keys(&env_of(blocked.path()), &probe_body(&["assets/x.png", "assets/x/y.png"])).unwrap(),
        vec![PROBE_CANNOT, PROBE_CANNOT]
    );
}

#[test]
fn s4af_probe_a_link_at_the_key_cannot_be_held() {
    let scratch = Scratch::new();
    let base = scratch.path();
    fs::create_dir_all(base.join("assets/real")).unwrap();
    write_key(base, "assets/real.png", "00000000000000aa", true);
    for (name, target, dir) in [("lf", base.join("assets/real"), true), ("lg", base.join("assets/real.png"), false), ("ln", base.join("nothing"), true)] {
        if !make_link(&target, &base.join("assets").join(name), dir) {
            return;
        }
    }
    let reply = probe_asset_keys(&env_of(base), &probe_body(&["assets/lf", "assets/lg", "assets/ln", "assets/real"])).unwrap();
    assert_eq!(reply, vec![PROBE_CANNOT, PROBE_CANNOT, PROBE_CANNOT, PROBE_FOLDER], "a link is never followed and never stored over");
}

#[test]
fn s4af_probe_a_dangling_link_above_a_key_cannot_hold_it_and_a_link_to_a_folder_does_not_stop_it() {
    let scratch = Scratch::new();
    let base = scratch.path();
    fs::create_dir_all(base.join("assets/real")).unwrap();
    fs::write(base.join("assets/real/f.png"), b"x").unwrap();
    fs::write(base.join("assets/plain.png"), b"x").unwrap();
    if !make_link(&base.join("nothing"), &base.join("assets/dl"), true) {
        return;
    }
    assert!(make_link(&base.join("assets/real"), &base.join("assets/ld"), true));
    assert!(make_link(&base.join("assets/plain.png"), &base.join("assets/lp"), false));
    let keys = ["assets/dl/x.png", "assets/dl/a/b.png", "assets/ld/x.png", "assets/ld/f.png", "assets/ld/a/b.png", "assets/lp/x.png"];
    let reply = probe_asset_keys(&env_of(base), &probe_body(&keys)).unwrap();
    assert_eq!(
        reply,
        vec![PROBE_CANNOT, PROBE_CANNOT, PROBE_ABSENT, PROBE_FILE, PROBE_ABSENT, PROBE_CANNOT],
        "a dangling link or a link to a file above the key stops it; a link to a real folder is walked through"
    );
}

/// A key this Windows host maps to a device, or places under one, is named by the answer
/// instead of failing the whole request.
#[cfg(windows)]
#[test]
fn s4af_probe_a_key_this_host_maps_to_a_device_cannot_be_held_and_the_others_still_answer() {
    let scratch = Scratch::new();
    let base = scratch.path();
    let keys = ["assets/nul", "assets/NUL", "assets/nul/x.png", "assets/x.png"];
    let reply = probe_asset_keys(&env_of(base), &probe_body(&keys)).unwrap();
    assert_eq!(reply, vec![PROBE_CANNOT, PROBE_CANNOT, PROBE_CANNOT, PROBE_ABSENT]);
}

/// The classification the key and every ancestor of it go through: only a name the host refuses
/// is `cannot-hold`, only a missing path walks on, and every other failure is `io`.
#[test]
fn s4af_probe_a_failed_metadata_is_classified_by_its_kind() {
    use io::ErrorKind as K;
    assert_eq!(leaf_answer_of(K::InvalidFilename), Step::Cannot);
    assert_eq!(leaf_answer_of(K::NotFound), Step::Continue);
    assert_eq!(leaf_answer_of(K::NotADirectory), Step::Continue);
    for kind in [K::PermissionDenied, K::Other, K::TimedOut, K::InvalidInput] {
        assert_eq!(leaf_answer_of(kind), Step::Io, "{kind:?}");
    }
    // A link that leads nowhere cannot be walked through; any other failure of following it is `io`.
    assert_eq!(link_answer_of(K::NotFound), Step::Cannot);
    assert_eq!(link_answer_of(K::NotADirectory), Step::Cannot);
    for kind in [K::PermissionDenied, K::InvalidFilename, K::Other, K::TimedOut] {
        assert_eq!(link_answer_of(kind), Step::Io, "{kind:?}");
    }
}

#[test]
fn s4af_probe_a_device_form_is_a_path_that_starts_with_backslash_backslash_dot_backslash() {
    use std::ffi::OsStr;
    for (path, device) in [
        (r"\\.\nul", true),
        (r"\\.\C:", true),
        (r"\\?\C:\assets\nul", false),
        (r"C:\data\assets\nul", false),
        (r"\\server\share\nul", false),
        (r"\\.", false),
        ("assets/nul", false),
        ("", false),
    ] {
        assert_eq!(is_device_form(OsStr::new(path)), device, "{path}");
    }
}

#[test]
fn s4a_probe_refuses_the_whole_request_for_an_unsafe_key_a_bad_body_or_a_size_over_a_cap_and_touches_nothing() {
    let scratch = Scratch::new();
    let base = scratch.path();
    write_key(base, "assets/f.png", "00000000000000aa", true);
    let before = dir_snapshot(base);
    let long_key = format!("assets/{}/{}", vec!["a".repeat(240); 16].join("/"), "b".repeat(234));
    assert_eq!(long_key.len(), KEY_CAP + 1);
    let refused: Vec<(&str, Vec<u8>)> = vec![
        ("outside assets", probe_body(&["assets/f.png", "docs/x.png"])),
        ("parent segment", probe_body(&["assets/../x"])),
        ("dot-only segment", probe_body(&["assets/a/.../b"])),
        ("empty key", probe_body(&[""])),
        ("over KEY_CAP", probe_body(&[&long_key])),
        ("not utf-8", [4u32.to_le_bytes().to_vec(), vec![0xff, 0xfe, 0xfd, 0xfc]].concat()),
        ("truncated key", [10u32.to_le_bytes().to_vec(), b"assets".to_vec()].concat()),
        ("truncated length", vec![1, 0]),
    ];
    for (what, body) in refused {
        assert_eq!(probe_asset_keys(&env_of(base), &body), Err(SessionCode::BadRequest), "{what}");
    }
    // Sixteen segments of 240 and one of 233, as a store key within every segment limit.
    let at_cap = format!("assets/{}/{}", vec!["a".repeat(240); 16].join("/"), "b".repeat(233));
    assert_eq!(at_cap.len(), KEY_CAP);
    // The request is accepted; the host may still refuse a path that long when it looks it up.
    assert_ne!(probe_asset_keys(&env_of(base), &probe_body(&[&at_cap])), Err(SessionCode::BadRequest), "a key of exactly KEY_CAP bytes is not refused");
    // Every key is valid and the count is within its cap: only the body size is over.
    let padded: Vec<String> = (0..MAX_REQUEST_OIDS).map(|i| format!("assets/{i:0>57}")).collect();
    let refs: Vec<&str> = padded.iter().map(String::as_str).collect();
    let big = probe_body(&refs);
    assert!(big.len() > PROBE_BODY_CAP && refs.len() <= MAX_REQUEST_OIDS);
    assert_eq!(probe_asset_keys(&env_of(base), &big), Err(SessionCode::BadRequest), "a body over PROBE_BODY_CAP");
    let small = |count: usize| -> Vec<u8> {
        (0..count).flat_map(|_| 8u32.to_le_bytes().into_iter().chain(*b"assets/a")).collect()
    };
    assert_eq!(probe_asset_keys(&env_of(base), &small(MAX_REQUEST_OIDS)).unwrap().len(), MAX_REQUEST_OIDS, "exactly 65,536 keys are probed");
    assert_eq!(probe_asset_keys(&env_of(base), &small(MAX_REQUEST_OIDS + 1)), Err(SessionCode::BadRequest), "more than 65,536 keys");
    assert_eq!(dir_snapshot(base), before, "nothing was created or removed");
    assert!(asset_path(&env_of(base), "assets/a.png").is_some(), "the guard the probe uses admits an ordinary key");
}

/// The cap is a count of UTF-8 bytes, not of characters: a key of multibyte characters is
/// admitted at exactly `KEY_CAP` bytes and refused one byte over.
#[test]
fn s4af_probe_the_key_cap_counts_utf8_bytes_of_multibyte_keys() {
    let scratch = Scratch::new();
    let base = scratch.path();
    let key_of = |tail: &str| format!("assets/{}/{}{}", vec!["\u{e9}".repeat(120); 16].join("/"), "\u{e9}".repeat(116), tail);
    let at_cap = key_of("b");
    let over = key_of("bb");
    assert_eq!((at_cap.len(), over.len()), (KEY_CAP, KEY_CAP + 1));
    assert!(at_cap.chars().count() < KEY_CAP / 2 + 100, "the characters are far fewer than the bytes");
    assert_ne!(probe_asset_keys(&env_of(base), &probe_body(&[&at_cap])), Err(SessionCode::BadRequest), "KEY_CAP bytes are admitted");
    assert_eq!(probe_asset_keys(&env_of(base), &probe_body(&[&over])), Err(SessionCode::BadRequest), "one byte over is refused");
}

/// A key the sync commands carry but this PC's path limit cannot name is answered `cannot-hold` for
/// that key alone; the keys around it are still answered.
#[cfg(target_os = "linux")]
#[test]
fn s4a_probe_a_key_whose_path_this_host_cannot_name_is_answered_cannot_hold_and_the_others_still_answer() {
    let scratch = Scratch::new();
    let base = scratch.path();
    write_key(base, "assets/f.png", "00000000000000aa", true);
    let at_cap = format!("assets/{}/{}", vec!["a".repeat(240); 16].join("/"), "b".repeat(233));
    assert_eq!(at_cap.len(), KEY_CAP);
    let answers = probe_asset_keys(&env_of(base), &probe_body(&["assets/f.png", &at_cap, "assets/none.png"])).unwrap();
    assert_eq!(answers, vec![PROBE_FILE, PROBE_CANNOT, PROBE_ABSENT]);
}

#[test]
fn s4a_probe_a_session_call_needs_a_live_session() {
    let rig = Rig::new();
    let scratch = Scratch::new();
    rig.sessions.revoke_on_reload();
    let token = rig.open().unwrap().token;
    let mut lease = rig.sessions.lease(token).unwrap();
    assert_eq!(run_probe_keys(&mut lease, &env_of(scratch.path()), &probe_body(&["assets/a.png"])).unwrap(), vec![PROBE_ABSENT]);
    rig.sessions.revoke_on_reload();
    assert_eq!(run_probe_keys(&mut lease, &env_of(scratch.path()), &probe_body(&["assets/a.png"])), Err(SessionCode::SessionGone));
}

/// D-PROBECOST: 100k absent keys and 100k present files, probed in one request each. Run by
/// hand: `cargo test --lib --locked sync_folder::tests_pull::d_probecost -- --ignored --nocapture`.
#[test]
#[ignore = "diagnostic: measures the cost of the probe on this host"]
fn d_probecost_a_hundred_thousand_keys_present_and_absent() {
    let scratch = Scratch::new();
    let base = scratch.path();
    fs::create_dir_all(base.join("assets")).unwrap();
    let present: Vec<String> = (0..100_000).map(|i| format!("assets/f{i:06}.bin")).collect();
    for key in &present {
        fs::write(base.join(key), b"x").unwrap();
    }
    let absent: Vec<String> = (0..100_000).map(|i| format!("assets/a{i:06}.bin")).collect();
    for (what, keys, want) in [("present", &present, PROBE_FILE), ("absent", &absent, PROBE_ABSENT)] {
        for batch in keys.chunks(MAX_REQUEST_OIDS) {
            let refs: Vec<&str> = batch.iter().map(String::as_str).collect();
            let body = probe_body(&refs);
            assert!(body.len() <= PROBE_BODY_CAP);
            let started = std::time::Instant::now();
            let reply = probe_asset_keys(&env_of(base), &body).unwrap();
            eprintln!("D-PROBECOST {what}: {} keys in {:?}", batch.len(), started.elapsed());
            assert!(reply.iter().all(|b| *b == want));
        }
    }
}

// ---------------------------------------------------------------- order of effects

/// `RealOps` whose renames fail: a record write cannot land.
struct NoRename;

impl FileOps for NoRename {
    fn create_synced(&self, temp: &Path, bytes: &[u8]) -> io::Result<()> {
        RealOps.create_synced(temp, bytes)
    }
    fn create_empty(&self, temp: &Path) -> io::Result<()> {
        RealOps.create_empty(temp)
    }
    fn append(&self, temp: &Path, offset: u64, bytes: &[u8]) -> io::Result<()> {
        RealOps.append(temp, offset, bytes)
    }
    fn sync_file(&self, path: &Path) -> io::Result<()> {
        RealOps.sync_file(path)
    }
    fn rename(&self, _from: &Path, _to: &Path) -> io::Result<()> {
        Err(io::Error::new(io::ErrorKind::Other, "refused"))
    }
    fn rename_open(&self, _file: &std::fs::File, _from: &Path, _to: &Path) -> io::Result<()> {
        Err(io::Error::new(io::ErrorKind::Other, "refused"))
    }
    fn sync_dir(&self, dir: &Path) -> io::Result<()> {
        RealOps.sync_dir(dir)
    }
    fn remove(&self, path: &Path) -> io::Result<()> {
        RealOps.remove(path)
    }
    fn sleep_ms(&self, _ms: u64) {}
    fn temp_name(&self) -> String {
        RealOps.temp_name()
    }
}

#[test]
fn s4a_stageclean_a_drop_whose_record_write_fails_keeps_the_stage_and_the_pending() {
    let rig = ds(4);
    let before = bytes_and_stages(&rig);
    let mut lease = viewed(&rig);
    assert_eq!(run_pull_drop(&mut lease, &NoRename), Err(SessionCode::Io));
    drop(lease);
    assert_eq!(bytes_and_stages(&rig), before, "the stage is deleted only after the record no longer names it");
    // A begin whose write fails has already deleted the orphans (N9 precedes the write) and wrote nothing.
    let rig = ds(13);
    let mut lease = viewed(&rig);
    let record_before = fs::read(rig.base_path()).unwrap();
    assert_eq!(run_pull_begin(&mut lease, &NoRename, &begin_body('t'), 9), Err(SessionCode::Io));
    drop(lease);
    assert_eq!(fs::read(rig.base_path()).unwrap(), record_before);
}

#[test]
fn s4a_stage_objects_tries_a_location_in_bad_last_and_reads_nothing_of_it_while_another_answers() {
    let ks = keys();
    let k = ks.obj();
    let sink = MemSink::new();
    let objects: Vec<(u8, Vec<u8>)> = vec![(3, plain_of(100, 4))];
    let mut oids = Vec::new();
    for pack in ['a', 'b'] {
        let mut writer = PackWriter::new(&sink).unwrap();
        for (kind, plain) in &objects {
            let oid = oid_of(k.id, *kind, plain);
            writer.add_object(&k, *kind, oid, plain, 64).unwrap();
            oids.push(oid);
        }
        writer.finish(&k, &id(pack)).unwrap();
    }
    let view = build_view(&sink, &k, &mut ViewCache::default(), &folder_id(), &|| false).unwrap();
    let mut bad = BadSet::default();
    bad.add(&id('a'), oids[0]);
    let scratch = Scratch::new();
    let before = sink.read_ranges(&ObjName::Pack(id('a'))).len();
    let reply = stage_all(&sink, &RealOps, &k, &view, &mut bad, scratch.path(), &oids[..1], &|| false).unwrap();
    assert_eq!(reply[0], STATUS_OK);
    assert_eq!(sink.read_ranges(&ObjName::Pack(id('a'))).len(), before, "the location in bad is not read");
    assert!(sink.read_ranges(&ObjName::Pack(id('b'))).len() > 0);
}

/// One pack of `MemSink` holding `objects` as (kind, plaintext, chunk size); the oids and the view.
fn mem_pack(sink: &MemSink, pack: char, objects: &[(u8, Vec<u8>, u32)]) -> Vec<Id32> {
    let ks = keys();
    let k = ks.obj();
    let mut writer = PackWriter::new(sink).unwrap();
    let mut oids = Vec::new();
    for (kind, plain, chunk) in objects {
        let oid = oid_of(k.id, *kind, plain);
        writer.add_object(&k, *kind, oid, plain, *chunk).unwrap();
        oids.push(oid);
    }
    writer.finish(&k, &id(pack)).unwrap();
    oids
}

fn mem_view(sink: &MemSink) -> super::view::ViewData {
    let ks = keys();
    build_view(sink, &ks.obj(), &mut ViewCache::default(), &folder_id(), &|| false).unwrap()
}

#[test]
fn s4a_range_stage_objects_reads_a_packs_neighbours_in_one_range_and_splits_at_the_gap_edge() {
    let ks = keys();
    let k = ks.obj();
    let sink = MemSink::new();
    // Many small multi-chunk objects, a filler of just under RANGE_GAP that merges its neighbours,
    // then a filler of just over RANGE_GAP that splits them.
    let small = |seed: u8| (3u8, plain_of(300, seed), 64u32);
    let near = (4u8, plain_of((RANGE_GAP as usize) - 1_000, 7), 65_536u32);
    let far = (4u8, plain_of((RANGE_GAP as usize) + 4_000, 8), 65_536u32);
    let oids = mem_pack(&sink, 'a', &[small(1), small(2), small(3), near.clone(), small(4), far.clone(), small(5)]);
    let wanted = [oids[0], oids[1], oids[2], oids[4], oids[6]];
    let view = mem_view(&sink);
    let pack = ObjName::Pack(id('a'));
    let before = sink.read_ranges(&pack).len();
    let mut bad = BadSet::default();
    let scratch = Scratch::new();
    let reply = stage_all(&sink, &RealOps, &k, &view, &mut bad, scratch.path(), &wanted, &|| false).unwrap();
    assert!(statuses(&reply).iter().all(|(status, _)| *status == STATUS_OK));
    let reads = sink.read_ranges(&pack)[before..].to_vec();
    // The reads are the three planned ranges of the folder: the gap of just under RANGE_GAP is read
    // through, the one just over is not. A read per object or per chunk shows as many more.
    let at = |oid: &Id32| view.locations[oid][0].entry;
    let end_of = |oid: &Id32| at(oid).offset + at(oid).len;
    assert_eq!(
        reads,
        vec![
            (at(&oids[0]).offset, end_of(&oids[4]) - at(&oids[0]).offset),
            (at(&oids[6]).offset, end_of(&oids[6]) - at(&oids[6]).offset),
        ],
        "one read per coalesced range"
    );
    assert!(bad.is_empty(), "a range read marks nothing in bad");
}

#[test]
fn s4a_range_stage_objects_a_range_that_fails_falls_back_per_oid_and_marks_only_the_failing_location() {
    let ks = keys();
    let k = ks.obj();
    let small = |seed: u8| (3u8, plain_of(300, seed), 64u32);
    // PastEof: the pack is cut inside its last member after the view was built, so the range read
    // fails while the first two members still lie before the cut.
    let sink = MemSink::new();
    let oids = mem_pack(&sink, 'a', &[small(1), small(2), small(3)]);
    let view = mem_view(&sink);
    let pack = ObjName::Pack(id('a'));
    let last = view.locations[&oids[2]][0].entry;
    let whole = sink.get(&pack).unwrap();
    sink.put_raw(pack.clone(), &whole[..(last.offset + 10) as usize]);
    let before = sink.read_ranges(&pack).len();
    let mut bad = BadSet::default();
    let scratch = Scratch::new();
    let reply = stage_all(&sink, &RealOps, &k, &view, &mut bad, scratch.path(), &oids, &|| false).expect("not a request-level failure");
    let answers: Vec<u8> = statuses(&reply).iter().map(|(status, _)| *status).collect();
    assert_eq!(answers, [STATUS_OK, STATUS_OK, STATUS_DAMAGED], "the intact members stage, the cut one is damaged");
    assert!(sink.read_ranges(&pack)[before..].len() > 1, "the failed range was read, then each member alone");
    assert!(!bad.contains(&id('a'), &oids[0]) && !bad.contains(&id('a'), &oids[1]), "an intact member is not marked");
    assert!(bad.contains(&id('a'), &oids[2]), "the failing location is marked");
    // NotFound: the pack of the first location is gone, another location holds every member.
    let sink = MemSink::new();
    let oids = mem_pack(&sink, 'a', &[small(1), small(2)]);
    mem_pack(&sink, 'b', &[small(1), small(2)]);
    let view = mem_view(&sink);
    let gone = ObjName::Pack(id('a'));
    let size = sink.get(&gone).unwrap().len() as u64;
    sink.delete_if_size(&gone, size).unwrap();
    let mut bad = BadSet::default();
    let scratch = Scratch::new();
    let reply = stage_all(&sink, &RealOps, &k, &view, &mut bad, scratch.path(), &oids, &|| false).expect("not a request-level failure");
    assert!(statuses(&reply).iter().all(|(status, _)| *status == STATUS_OK), "every member stages from the other location");
    assert!(!sink.read_ranges(&gone).is_empty(), "the missing pack was tried first");
    assert!(bad.is_empty(), "a missing pack marks nothing in bad");
}

#[test]
fn s4a_range_stage_objects_stages_an_object_above_the_range_cap_chunk_by_chunk() {
    let ks = keys();
    let k = ks.obj();
    let sink = MemSink::new();
    let chunk = 65_536u32;
    let huge = (4u8, plain_of(RANGE_MAX as usize + 1, 9), chunk);
    let oids = mem_pack(&sink, 'a', &[(3, plain_of(300, 1), 64), huge, (3, plain_of(300, 2), 64)]);
    let view = mem_view(&sink);
    let pack = ObjName::Pack(id('a'));
    let before = sink.read_ranges(&pack).len();
    let mut bad = BadSet::default();
    let scratch = Scratch::new();
    let reply = stage_all(&sink, &RealOps, &k, &view, &mut bad, scratch.path(), &oids, &|| false).unwrap();
    assert!(statuses(&reply).iter().all(|(status, _)| *status == STATUS_OK));
    let entry = view.locations[&oids[1]][0].entry;
    let inside: Vec<(u64, u64)> = sink.read_ranges(&pack)[before..]
        .iter()
        .copied()
        .filter(|(off, _)| *off >= entry.offset && *off < entry.offset + entry.len)
        .collect();
    assert!(inside.len() > 100, "the object is read in pieces, not as one range");
    assert!(inside.iter().all(|(_, len)| *len <= u64::from(chunk) + 16), "no read of it is wider than a sealed chunk");
}

// ---------------------------------------------------------------- S4b-1: the commit-side commands, DS14-DS21

pub(super) fn committing_body(state: &str, lineage: &[char], omitted: Option<&str>) -> Vec<u8> {
    let lineage: Vec<String> = lineage.iter().map(|c| id(*c).as_str().to_owned()).collect();
    serde_json::to_vec(&json!({ "baseState": state, "lineage": lineage, "omittedList": omitted })).unwrap()
}

pub(super) fn side_body(side: &str) -> Vec<u8> {
    serde_json::to_vec(&json!({ "id": side })).unwrap()
}

pub(super) fn failed_body(kind: &str, reference: &str) -> Vec<u8> {
    serde_json::to_vec(&json!({ "kind": kind, "ref": reference })).unwrap()
}

pub(super) fn table_bytes() -> Vec<u8> {
    b"table-v2".to_vec()
}

/// DS14 to DS21 minus DS19 (a frozen record, not a state): each is DS4 plus the real commands that make it.
/// DS14 N16; DS15 N16, N17; DS16 N16, N18, N19 `side.iris`; DS17 DS16, one replacing entry, N20 twice; DS18 DS16, N21;
/// DS20 DS16 with its last byte cut; DS21 DS16 with a hand-made `sideStarted: true`.
fn ds_commit(n: u8) -> Rig {
    let rig = ds(4);
    let mut lease = viewed(&rig);
    run_pull_committing(&mut lease, &RealOps, &committing_body("st-after", &['a', 'b'], Some("om-1"))).expect("N16");
    match n {
        14 => {}
        15 => run_pull_uncommit(&mut lease, &RealOps).expect("N17"),
        16 | 17 | 18 | 20 | 21 => {
            run_pull_landed(&mut lease, &RealOps, b"{}").expect("N18");
            run_pull_side_started(&mut lease, &RealOps, &side_body("side.iris")).expect("N19");
            if n == 17 {
                run_pull_add_replacing(&mut lease, &RealOps, &replacing_body("assets/a.png", Some("pre-1"), "tgt-1")).expect("N4");
                for _ in 0..2 {
                    run_pull_item_failed(&mut lease, &RealOps, &failed_body("asset", "assets/a.png")).expect("N20");
                }
            }
            if n == 18 {
                run_pull_advance(&mut lease, &RealOps, &table_bytes()).expect("N21");
            }
        }
        other => panic!("no decision state {other}"),
    }
    drop(lease);
    match n {
        20 => {
            let mut bytes = fs::read(rig.base_path()).unwrap();
            bytes.pop();
            fs::write(rig.base_path(), bytes).unwrap();
        }
        21 => {
            let text = fs::read_to_string(rig.base_path()).unwrap();
            assert!(text.contains(r#""sideStarted":"side.iris""#));
            fs::write(rig.base_path(), text.replace(r#""sideStarted":"side.iris""#, r#""sideStarted":true"#)).unwrap();
        }
        _ => {}
    }
    rig
}

/// The states of a dropped pull, numbered 22 to 24 in code and named DS22, DS22b and DS23 in the plan. DS22 is DS4 and
/// `pull_drop`; DS22b is DS22, a fresh `pull_begin` and one `pull_add_replacing`; DS23 is DS22b, N16, N18 and N21.
fn ds_flushowed(n: u8) -> Rig {
    let rig = ds(4);
    let mut lease = viewed(&rig);
    run_pull_drop(&mut lease, &RealOps).expect("DS22");
    if n >= 23 {
        run_pull_begin(&mut lease, &RealOps, &begin_body('t'), 6).expect("a fresh pull");
        run_pull_add_replacing(&mut lease, &RealOps, &replacing_body("assets/a.png", Some("pre-1"), "tgt-1")).expect("N4");
    }
    if n == 24 {
        run_pull_committing(&mut lease, &RealOps, &committing_body("st-after", &['a', 'b'], Some("om-1"))).expect("N16");
        run_pull_landed(&mut lease, &RealOps, b"{}").expect("N18");
        run_pull_advance(&mut lease, &RealOps, &table_bytes()).expect("N21");
    }
    drop(lease);
    rig
}

fn record_json(rig: &Rig) -> Value {
    serde_json::from_slice(&fs::read(rig.base_path()).unwrap()).unwrap()
}

fn local_names(rig: &Rig) -> Vec<String> {
    let mut names: Vec<String> = fs::read_dir(rig.base_store().dir()).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).collect();
    names.sort();
    names
}

/// Everything a refused command may not touch: the record bytes, the stage directories and the local files.
fn untouched(rig: &Rig) -> (Option<Vec<u8>>, Vec<String>, Vec<String>) {
    let (bytes, stages) = bytes_and_stages(rig);
    (bytes, stages, local_names(rig))
}

#[test]
fn s4b_committing_writes_the_flag_and_the_three_members_in_one_record_write() {
    let rig = ds(4);
    let before = record_json(&rig);
    let stages = stage_dirs(&rig);
    let mut lease = viewed(&rig);
    assert_eq!(run_pull_committing(&mut lease, &RealOps, &committing_body("st-after", &['a', 'b'], Some("om-1"))), Ok(()));
    drop(lease);
    let mut want = before;
    want["pending"]["committing"] = json!(true);
    want["pending"]["baseState"] = json!("st-after");
    want["pending"]["lineage"] = json!([id('a').as_str(), id('b').as_str()]);
    want["pending"]["omittedList"] = json!("om-1");
    assert_eq!(record_json(&rig), want, "the flag and the three members, nothing else");
    assert_eq!(stage_dirs(&rig), stages, "the stage stays");
    let pending = record(&rig).pending.unwrap();
    assert_eq!((pending.committing, pending.landed), (Some(true), Some(false)));
    // A new session reads the record from disk: the three members are durable, not only cached.
    let mut lease = viewed(&rig);
    assert_eq!(run_pull_committing(&mut lease, &RealOps, &committing_body("st-after", &[], None)), Err(SessionCode::Order));
}

#[test]
fn s4b_committing_a_null_omitted_list_and_an_empty_lineage_are_taken() {
    let rig = ds(4);
    let mut lease = viewed(&rig);
    assert_eq!(run_pull_committing(&mut lease, &RealOps, &committing_body("st-after", &[], None)), Ok(()));
    drop(lease);
    let pending = record_json(&rig)["pending"].clone();
    assert!(pending.get("omittedList").is_none(), "null is no member");
    assert_eq!(pending["lineage"], json!([]));
    let rig = ds(4);
    let mut lease = viewed(&rig);
    let at_cap: Vec<char> = vec!['a'; 256];
    assert_eq!(run_pull_committing(&mut lease, &RealOps, &committing_body("st-after", &at_cap, None)), Ok(()), "a lineage at the cap");
}

#[test]
fn s4b_committing_refuses_out_of_order_calls_and_bad_bodies_and_writes_nothing() {
    for (n, label) in [(3u8, "no pending"), (7, "a push pending"), (14, "committing"), (16, "landed")] {
        let rig = ds(n);
        let before = untouched(&rig);
        let mut lease = viewed(&rig);
        assert_eq!(run_pull_committing(&mut lease, &RealOps, &committing_body("st-x", &['a'], None)), Err(SessionCode::Order), "{label}");
        drop(lease);
        assert_eq!(untouched(&rig), before, "{label}");
    }
    // A hand-made record that is landed without committing is refused too: each flag is checked on its own.
    let rig = ds(4);
    let text = fs::read_to_string(rig.base_path()).unwrap();
    assert!(text.contains(r#""landed":false"#));
    fs::write(rig.base_path(), text.replace(r#""landed":false"#, r#""landed":true"#)).unwrap();
    let before = untouched(&rig);
    let mut lease = viewed(&rig);
    assert_eq!(run_pull_committing(&mut lease, &RealOps, &committing_body("st-x", &['a'], None)), Err(SessionCode::Order), "landed only");
    drop(lease);
    assert_eq!(untouched(&rig), before);
    let over: Vec<char> = vec!['a'; 257];
    let long = "x".repeat(129);
    let id26 = id('a');
    let bodies: Vec<(&str, Vec<u8>)> = vec![
        ("not json", b"nope".to_vec()),
        ("empty", Vec::new()),
        ("state not a token", committing_body("a b", &['a'], None)),
        ("state empty", committing_body("", &['a'], None)),
        ("state over the token cap", committing_body(&long, &['a'], None)),
        ("lineage over the cap", committing_body("st-x", &over, None)),
        ("lineage id invalid", serde_json::to_vec(&json!({ "baseState": "st-x", "lineage": ["short"], "omittedList": null })).unwrap()),
        ("omittedList not a token", committing_body("st-x", &['a'], Some("a b"))),
        ("omittedList empty", committing_body("st-x", &['a'], Some(""))),
        ("omittedList a number", serde_json::to_vec(&json!({ "baseState": "st-x", "lineage": [id26.as_str()], "omittedList": 5 })).unwrap()),
        ("unknown member", serde_json::to_vec(&json!({ "baseState": "st-x", "lineage": [], "omittedList": null, "extra": 1 })).unwrap()),
        ("baseState missing", serde_json::to_vec(&json!({ "lineage": [], "omittedList": null })).unwrap()),
        ("lineage missing", serde_json::to_vec(&json!({ "baseState": "st-x", "omittedList": null })).unwrap()),
    ];
    for (label, body) in bodies {
        let rig = ds(4);
        let before = untouched(&rig);
        let mut lease = viewed(&rig);
        assert_eq!(run_pull_committing(&mut lease, &RealOps, &body), Err(SessionCode::BadRequest), "{label}");
        drop(lease);
        assert_eq!(untouched(&rig), before, "{label}");
    }
}

#[test]
fn s4b_every_commit_command_stops_on_a_newer_view_or_a_damaged_record_before_writing() {
    for (n, want) in [(11u8, SessionCode::Newer), (12, SessionCode::BaseDamaged), (20, SessionCode::BaseDamaged), (21, SessionCode::BaseDamaged)] {
        let rig = ds(n);
        let before = untouched(&rig);
        let mut lease = viewed(&rig);
        let answers = vec![
            run_pull_committing(&mut lease, &RealOps, &committing_body("st-x", &['a'], None)),
            run_pull_uncommit(&mut lease, &RealOps),
            run_pull_landed(&mut lease, &RealOps, b"{}"),
            run_pull_side_started(&mut lease, &RealOps, &side_body("side.iris")),
            run_pull_item_failed(&mut lease, &RealOps, &failed_body("asset", "assets/a.png")),
            run_pull_advance(&mut lease, &RealOps, &table_bytes()),
        ];
        assert!(answers.iter().all(|a| *a == Err(want)), "DS{n}: {answers:?}");
        assert_eq!(lease.session().writes_stopped(), want == SessionCode::Newer);
        drop(lease);
        assert_eq!(untouched(&rig), before, "DS{n}: a record this build cannot read is kept");
    }
}

#[test]
fn s4b_uncommit_clears_the_flag_and_the_members_back_to_the_record_it_found() {
    let rig = ds(14);
    let mut lease = viewed(&rig);
    assert_eq!(run_pull_uncommit(&mut lease, &RealOps), Ok(()));
    drop(lease);
    assert_eq!(record_json(&rig), record_json(&ds(4)), "N16 then N17 leaves the record as DS4");
    assert_eq!(stage_dirs(&rig), vec![snap('t').as_str().to_owned()]);
    for (n, label) in [(3u8, "no pending"), (4, "not committing"), (7, "a push pending"), (15, "uncommitted again"), (16, "landed")] {
        let rig = ds(n);
        let before = untouched(&rig);
        let mut lease = viewed(&rig);
        assert_eq!(run_pull_uncommit(&mut lease, &RealOps), Err(SessionCode::Order), "{label}");
        drop(lease);
        assert_eq!(untouched(&rig), before, "{label}");
    }
}

#[test]
fn s4b_landed_marks_a_committing_pull_and_an_already_landed_one_writes_nothing() {
    let rig = ds(14);
    let before = record_json(&rig);
    let mut lease = viewed(&rig);
    assert_eq!(run_pull_landed(&mut lease, &RealOps, b"{}"), Ok(()));
    drop(lease);
    let mut want = before;
    want["pending"]["landed"] = json!(true);
    assert_eq!(record_json(&rig), want, "only landed changes");
    let bytes = untouched(&rig);
    // A write cannot land through NoRename: an answer of ok proves none was tried.
    let mut lease = viewed(&rig);
    assert_eq!(run_pull_landed(&mut lease, &NoRename, b"{}"), Ok(()));
    drop(lease);
    assert_eq!(untouched(&rig), bytes);
    for (n, label) in [(3u8, "no pending"), (4, "not committing"), (7, "a push pending"), (15, "uncommitted")] {
        let rig = ds(n);
        let before = untouched(&rig);
        let mut lease = viewed(&rig);
        assert_eq!(run_pull_landed(&mut lease, &RealOps, b"{}"), Err(SessionCode::Order), "{label}");
        drop(lease);
        assert_eq!(untouched(&rig), before, "{label}");
    }
}

#[test]
fn s4b_sidestarted_names_one_side_at_a_time_and_only_in_a_landed_pull() {
    let rig = ds(16);
    assert_eq!(record_json(&rig)["pending"]["sideStarted"], json!("side.iris"));
    let mut lease = viewed(&rig);
    assert_eq!(run_pull_side_started(&mut lease, &RealOps, &side_body("side.hypa-vector")), Ok(()));
    drop(lease);
    assert_eq!(record_json(&rig)["pending"]["sideStarted"], json!("side.hypa-vector"), "the next side replaces the mark");
    let mut lease = viewed(&rig);
    assert_eq!(run_pull_side_started(&mut lease, &RealOps, &side_body(&"s".repeat(REF_CAP))), Ok(()), "an id at the cap");
    drop(lease);
    for (n, label) in [(3u8, "no pending"), (4, "not committing"), (7, "a push pending"), (14, "committing, not landed")] {
        let rig = ds(n);
        let before = untouched(&rig);
        let mut lease = viewed(&rig);
        assert_eq!(run_pull_side_started(&mut lease, &RealOps, &side_body("side.iris")), Err(SessionCode::Order), "{label}");
        drop(lease);
        assert_eq!(untouched(&rig), before, "{label}");
    }
    let bodies: Vec<(&str, Vec<u8>)> = vec![
        ("not json", b"side.iris".to_vec()),
        ("empty id", side_body("")),
        ("id over the cap", side_body(&"s".repeat(REF_CAP + 1))),
        ("id not a string", serde_json::to_vec(&json!({ "id": 5 })).unwrap()),
        ("unknown member", serde_json::to_vec(&json!({ "id": "side.iris", "x": 1 })).unwrap()),
        ("no id", b"{}".to_vec()),
    ];
    for (label, body) in bodies {
        let rig = ds(16);
        let before = untouched(&rig);
        let mut lease = viewed(&rig);
        assert_eq!(run_pull_side_started(&mut lease, &RealOps, &body), Err(SessionCode::BadRequest), "{label}");
        drop(lease);
        assert_eq!(untouched(&rig), before, "{label}");
    }
}

#[test]
fn s4b_failed_counts_one_existing_entry_and_creates_no_other() {
    let rig = ds(17);
    assert_eq!(record_json(&rig)["pending"]["replacing"][0]["failed"], json!(2), "N20 twice");
    // Two entries: only the named (kind, ref) is counted.
    let rig = ds(16);
    let mut lease = viewed(&rig);
    run_pull_add_replacing(&mut lease, &RealOps, &replacing_body("assets/a.png", Some("pre-1"), "tgt-1")).unwrap();
    run_pull_add_replacing(&mut lease, &RealOps, &serde_json::to_vec(&json!({ "ref": "assets/a.png", "kind": "inlay", "preOid": null, "targetOid": "tgt-2" })).unwrap()).unwrap();
    run_pull_add_replacing(&mut lease, &RealOps, &replacing_body("assets/b.png", None, "tgt-3")).unwrap();
    assert_eq!(run_pull_item_failed(&mut lease, &RealOps, &failed_body("inlay", "assets/a.png")), Ok(()));
    drop(lease);
    let list = record_json(&rig)["pending"]["replacing"].clone();
    let counts: Vec<Value> = list.as_array().unwrap().iter().map(|e| e.get("failed").cloned().unwrap_or(json!(0))).collect();
    assert_eq!(counts, vec![json!(0), json!(1), json!(0)], "the inlay entry only");
    assert_eq!(list.as_array().unwrap().len(), 3, "no entry is created");
    // No entry: internal, nothing written.
    for (kind, reference) in [("asset", "assets/none.png"), ("inlay", "assets/b.png"), ("side", "assets/a.png")] {
        let before = untouched(&rig);
        let mut lease = viewed(&rig);
        assert_eq!(run_pull_item_failed(&mut lease, &RealOps, &failed_body(kind, reference)), Err(SessionCode::Internal), "{kind} {reference}");
        drop(lease);
        assert_eq!(untouched(&rig), before);
    }
    let rig = ds(16);
    let before = untouched(&rig);
    let mut lease = viewed(&rig);
    assert_eq!(run_pull_item_failed(&mut lease, &RealOps, &failed_body("asset", "assets/a.png")), Err(SessionCode::Internal), "an empty list");
    drop(lease);
    assert_eq!(untouched(&rig), before);
}

#[test]
fn s4b_failed_needs_a_landed_pull_and_a_readable_body_and_saturates() {
    for (n, label) in [(3u8, "no pending"), (4, "not committing"), (7, "a push pending"), (14, "committing, not landed")] {
        let rig = ds(n);
        let before = untouched(&rig);
        let mut lease = viewed(&rig);
        assert_eq!(run_pull_item_failed(&mut lease, &RealOps, &failed_body("asset", "assets/a.png")), Err(SessionCode::Order), "{label}");
        drop(lease);
        assert_eq!(untouched(&rig), before, "{label}");
    }
    let bodies: Vec<(&str, Vec<u8>)> = vec![
        ("not json", b"x".to_vec()),
        ("bad kind", failed_body("unit", "assets/a.png")),
        ("no ref", serde_json::to_vec(&json!({ "kind": "asset" })).unwrap()),
        ("unknown member", serde_json::to_vec(&json!({ "kind": "asset", "ref": "a", "n": 1 })).unwrap()),
    ];
    for (label, body) in bodies {
        let rig = ds(17);
        let before = untouched(&rig);
        let mut lease = viewed(&rig);
        assert_eq!(run_pull_item_failed(&mut lease, &RealOps, &body), Err(SessionCode::BadRequest), "{label}");
        drop(lease);
        assert_eq!(untouched(&rig), before, "{label}");
    }
    let rig = ds(17);
    let text = fs::read_to_string(rig.base_path()).unwrap();
    fs::write(rig.base_path(), text.replace(r#""failed":2"#, r#""failed":4294967295"#)).unwrap();
    let mut lease = viewed(&rig);
    assert_eq!(run_pull_item_failed(&mut lease, &RealOps, &failed_body("asset", "assets/a.png")), Ok(()));
    drop(lease);
    assert_eq!(record_json(&rig)["pending"]["replacing"][0]["failed"], json!(4_294_967_295u64), "saturating, not wrapping");
}

#[test]
fn s4b_advance_adopts_the_pending_as_the_base_and_cleans_up_after_its_one_record_write() {
    let rig = ds(16);
    let stage = stage_dirs(&rig);
    assert_eq!(stage, vec![snap('t').as_str().to_owned()]);
    assert!(rig.base_store().table_path(1).exists());
    let mut lease = viewed(&rig);
    assert_eq!(run_pull_advance(&mut lease, &RealOps, &table_bytes()), Ok(()));
    drop(lease);
    let record = record_json(&rig);
    assert_eq!(
        record["base"],
        json!({
            "snapId": snap('t').as_str(),
            "state": "st-after",
            "manifestOid": "m-t",
            "lineage": [id('a').as_str(), id('b').as_str()],
            "tableGen": 2,
            "tableCheck": table_check_of(&table_bytes()),
        }),
        "state and lineage from the pending, the manifest from its target, the next table generation"
    );
    assert_eq!(record["pending"], Value::Null);
    assert_eq!(record["verifyFailed"], json!([]));
    assert_eq!(fs::read(rig.base_store().table_path(2)).unwrap(), table_bytes());
    assert!(!rig.base_store().table_path(1).exists(), "the old generation goes");
    assert!(stage_dirs(&rig).is_empty(), "the stage goes");
    // A new session reads the record from disk: no pending is left there. The session's own
    // copy is pinned by the same-lease rows below.
    let mut lease = viewed(&rig);
    assert_eq!(run_pull_advance(&mut lease, &RealOps, &table_bytes()), Err(SessionCode::Order));
}

/// S4b-ADVANCE: the session's own copy of the record is the advanced one, so the
/// next command of the same lease neither re-adopts nor sees a pull pending.
#[test]
fn s4b_advance_the_next_command_of_the_same_lease_sees_the_advanced_record() {
    let rig = ds(16);
    let mut lease = viewed(&rig);
    assert_eq!(run_pull_advance(&mut lease, &RealOps, &table_bytes()), Ok(()));
    assert_eq!(run_pull_advance(&mut lease, &RealOps, &table_bytes()), Err(SessionCode::Order), "no pending is left in the session");
    assert!(run_begin(&mut lease, &RealOps, snap('c').as_str(), None, 8).is_ok(), "a push begin is not a pull-pending refusal");
}

/// S4b-ADVANCE: a dirty edit and the session close write the advanced record, not
/// the pre-advance one, and its table generation is the one on disk.
#[test]
fn s4b_advance_then_a_dirty_edit_and_close_keep_the_advanced_record() {
    let rig = ds(16);
    let mut lease = viewed(&rig);
    let token = lease.session().token();
    assert_eq!(run_pull_advance(&mut lease, &RealOps, &table_bytes()), Ok(()));
    assert!(lease.session_mut().edit_base(&RealOps, |file| file.run_seq += 1));
    drop(lease);
    rig.sessions.close(&RealOps, token).unwrap();
    let record = record_json(&rig);
    assert_eq!(record["pending"], Value::Null, "the advanced record, not the pre-advance one");
    assert_eq!(record["base"]["tableGen"], json!(2));
    assert!(rig.base_store().table_path(2).exists(), "the table the record names is there");
}

#[test]
fn s4b_advance_refuses_what_it_cannot_adopt_and_writes_no_table_file() {
    for (n, label) in [(3u8, "no pending"), (4, "not committing"), (7, "a push pending"), (14, "committing, not landed"), (18, "already advanced")] {
        let rig = ds(n);
        let before = untouched(&rig);
        let mut lease = viewed(&rig);
        assert_eq!(run_pull_advance(&mut lease, &RealOps, &table_bytes()), Err(SessionCode::Order), "{label}");
        drop(lease);
        assert_eq!(untouched(&rig), before, "{label}");
    }
    let rig = ds(16);
    let text = fs::read_to_string(rig.base_path()).unwrap();
    assert!(text.contains(r#""baseState":"st-after","#));
    fs::write(rig.base_path(), text.replace(r#""baseState":"st-after","#, "")).unwrap();
    let before = untouched(&rig);
    let mut lease = viewed(&rig);
    assert_eq!(run_pull_advance(&mut lease, &RealOps, &table_bytes()), Err(SessionCode::Internal), "a landed record with no baseState");
    drop(lease);
    assert_eq!(untouched(&rig), before);
    let rig = ds(16);
    let before = untouched(&rig);
    let mut lease = viewed(&rig);
    assert_eq!(run_pull_advance(&mut lease, &RealOps, &[]), Err(SessionCode::BadRequest), "an empty table");
    drop(lease);
    assert_eq!(untouched(&rig), before);
}

/// `RealOps` whose durable renames onto a name ending in `suffix` fail.
struct FailTarget(&'static str);

impl FailTarget {
    fn refuses(&self, to: &Path) -> bool {
        to.file_name().is_some_and(|name| name.to_string_lossy().ends_with(self.0))
    }
}

impl FileOps for FailTarget {
    fn create_synced(&self, temp: &Path, bytes: &[u8]) -> io::Result<()> {
        RealOps.create_synced(temp, bytes)
    }
    fn create_empty(&self, temp: &Path) -> io::Result<()> {
        RealOps.create_empty(temp)
    }
    fn append(&self, temp: &Path, offset: u64, bytes: &[u8]) -> io::Result<()> {
        RealOps.append(temp, offset, bytes)
    }
    fn sync_file(&self, path: &Path) -> io::Result<()> {
        RealOps.sync_file(path)
    }
    fn rename(&self, from: &Path, to: &Path) -> io::Result<()> {
        if self.refuses(to) {
            return Err(io::Error::new(io::ErrorKind::Other, "refused"));
        }
        RealOps.rename(from, to)
    }
    fn rename_open(&self, file: &std::fs::File, from: &Path, to: &Path) -> io::Result<()> {
        if self.refuses(to) {
            return Err(io::Error::new(io::ErrorKind::Other, "refused"));
        }
        RealOps.rename_open(file, from, to)
    }
    fn sync_dir(&self, dir: &Path) -> io::Result<()> {
        RealOps.sync_dir(dir)
    }
    fn remove(&self, path: &Path) -> io::Result<()> {
        RealOps.remove(path)
    }
    fn sleep_ms(&self, _ms: u64) {}
    fn temp_name(&self) -> String {
        RealOps.temp_name()
    }
}

#[test]
fn s4b_advance_makes_the_table_durable_before_the_record_and_deletes_the_stage_after_it() {
    // The record cannot land: the pending, the old table and the stage stay; the new table is already durable.
    let rig = ds(16);
    let record_before = fs::read(rig.base_path()).unwrap();
    let mut lease = viewed(&rig);
    assert_eq!(run_pull_advance(&mut lease, &FailTarget(".json"), &table_bytes()), Err(SessionCode::Io));
    drop(lease);
    assert_eq!(fs::read(rig.base_path()).unwrap(), record_before, "the record is unchanged");
    assert_eq!(stage_dirs(&rig), vec![snap('t').as_str().to_owned()], "no stage delete before the record names the advance");
    assert!(rig.base_store().table_path(1).exists(), "the old generation stays until the record names the new one");
    assert!(rig.base_store().table_path(2).exists(), "the table is durable before the record write is tried");
    // The table cannot land: no record write was tried.
    let rig = ds(16);
    let record_before = fs::read(rig.base_path()).unwrap();
    let mut lease = viewed(&rig);
    assert_eq!(run_pull_advance(&mut lease, &FailTarget(".table"), &table_bytes()), Err(SessionCode::Io));
    drop(lease);
    assert_eq!(fs::read(rig.base_path()).unwrap(), record_before);
    assert_eq!(stage_dirs(&rig), vec![snap('t').as_str().to_owned()]);
    assert!(!rig.base_store().table_path(2).exists());
}

#[test]
fn s4b_pushgate_a_pull_pending_in_any_commit_phase_stops_push_and_pull_begin_and_recover_keeps_it() {
    for n in [14u8, 16, 17] {
        let rig = ds(n);
        let before = untouched(&rig);
        let mut lease = viewed(&rig);
        assert_eq!(run_begin(&mut lease, &RealOps, snap('c').as_str(), None, 8), Err(SessionCode::PullPending), "DS{n} push begin");
        assert_eq!(run_pull_begin(&mut lease, &RealOps, &begin_body('c'), 9), Err(SessionCode::PullPending), "DS{n} pull begin");
        let reply = run_recover(&mut lease, &RealOps).expect("recover");
        assert_eq!(reply.action, "none", "DS{n}");
        drop(lease);
        assert_eq!(untouched(&rig), before, "DS{n}: recover keeps the record, the stage and the tables");
    }
}

#[test]
fn s4b_lenient_a_record_cut_short_and_a_hand_made_side_started_true_stay_base_damaged() {
    for n in [20u8, 21] {
        let rig = ds(n);
        let before = untouched(&rig);
        let mut lease = viewed(&rig);
        assert_eq!(run_pull_drop(&mut lease, &RealOps), Err(SessionCode::BaseDamaged), "DS{n} drop");
        assert_eq!(run_recover(&mut lease, &RealOps), Err(SessionCode::BaseDamaged), "DS{n} recover");
        drop(lease);
        assert_eq!(untouched(&rig), before, "DS{n}: kept");
    }
}

// ---------------------------------------------------------------- S4b-FLUSH-* (N24, the Rust half)

/// `FileOps` for N24: every flush is logged as `f:<key>` or `d:<key>` (the app data root is `d:`), really done, and the
/// ones named in `fail` are refused instead.
struct FlushOps {
    base: PathBuf,
    log: Mutex<Vec<String>>,
    fail: Vec<String>,
    /// `sync_files` runs `sync_batch`: a `c:` event per commit, an `f:` event per full flush. Otherwise each file is
    /// flushed in turn.
    batched: bool,
}

impl FlushOps {
    fn new(base: &Path) -> FlushOps {
        FlushOps::failing(base, &[])
    }

    fn failing(base: &Path, fail: &[&str]) -> FlushOps {
        FlushOps { base: base.to_path_buf(), log: Mutex::new(Vec::new()), fail: fail.iter().map(|event| (*event).to_owned()).collect(), batched: false }
    }

    fn batched(base: &Path, fail: &[&str]) -> FlushOps {
        FlushOps { batched: true, ..FlushOps::failing(base, fail) }
    }

    fn log(&self) -> Vec<String> {
        self.log.lock().unwrap().clone()
    }

    fn step(&self, tag: char, path: &Path) -> io::Result<()> {
        let rel: Vec<String> = path.strip_prefix(&self.base).expect("under the app data").components().map(|c| c.as_os_str().to_string_lossy().into_owned()).collect();
        let event = format!("{tag}:{}", rel.join("/"));
        self.log.lock().unwrap().push(event.clone());
        if self.fail.contains(&event) {
            return Err(io::Error::new(io::ErrorKind::Other, "refused"));
        }
        match tag {
            'c' => Ok(()),
            'f' => RealOps.sync_file(path),
            _ => RealOps.sync_dir(path),
        }
    }

    /// The log with the commit events, which several workers write, sorted.
    fn sorted_log(&self) -> Vec<String> {
        let mut log = self.log();
        let commits = log.iter().take_while(|event| event.starts_with("c:")).count();
        log[..commits].sort();
        log
    }
}

impl FileOps for FlushOps {
    fn create_synced(&self, temp: &Path, bytes: &[u8]) -> io::Result<()> {
        RealOps.create_synced(temp, bytes)
    }
    fn create_empty(&self, temp: &Path) -> io::Result<()> {
        RealOps.create_empty(temp)
    }
    fn append(&self, temp: &Path, offset: u64, bytes: &[u8]) -> io::Result<()> {
        RealOps.append(temp, offset, bytes)
    }
    fn sync_file(&self, path: &Path) -> io::Result<()> {
        self.step('f', path)
    }
    fn sync_files(&self, paths: &[PathBuf]) -> Vec<io::Result<()>> {
        if self.batched {
            crate::writeback::sync_batch(paths, |path| self.step('c', path), |path| self.step('f', path))
        } else {
            paths.iter().map(|path| self.sync_file(path)).collect()
        }
    }
    fn rename(&self, from: &Path, to: &Path) -> io::Result<()> {
        RealOps.rename(from, to)
    }
    fn sync_dir(&self, dir: &Path) -> io::Result<()> {
        self.step('d', dir)
    }
    fn remove(&self, path: &Path) -> io::Result<()> {
        RealOps.remove(path)
    }
    fn sleep_ms(&self, _ms: u64) {}
    fn temp_name(&self) -> String {
        RealOps.temp_name()
    }
}

const VECTOR_TREE: &str = "derived/chromemory-vectors/";

fn put_file(base: &Path, key: &str) {
    let path = key.split('/').fold(base.to_path_buf(), |path, part| path.join(part));
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(path, b"x").unwrap();
}

fn put_dir(base: &Path, key: &str) {
    fs::create_dir_all(key.split('/').fold(base.to_path_buf(), |path, part| path.join(part))).unwrap();
}

fn flush_over(rig: &Rig, ops: &impl FileOps, base: &Path, keys: &[&str]) -> Result<Vec<u8>, SessionCode> {
    let mut lease = viewed(rig);
    run_pull_flush(&mut lease, ops, &env_of(base), &probe_body(keys))
}

fn flush_raw(rig: &Rig, ops: &impl FileOps, base: &Path, body: &[u8]) -> Result<Vec<u8>, SessionCode> {
    let mut lease = viewed(rig);
    run_pull_flush(&mut lease, ops, &env_of(base), body)
}

#[test]
fn s4bd_flush_without_a_pull_pending_in_any_phase_is_order_and_a_push_pending_too() {
    let app = Scratch::new();
    put_file(app.path(), "assets/a.png");
    let key = ["assets/a.png"];
    let adopted = Rig::new();
    adopt_first(&adopted, 'a', 1, "st-a");
    for (label, rig) in [("no record", ds(1)), ("a base and no pending", adopted)] {
        let ops = FlushOps::new(app.path());
        assert_eq!(flush_over(&rig, &ops, app.path(), &key), Err(SessionCode::Order), "{label}");
        assert!(ops.log().is_empty(), "{label}: nothing flushed");
    }
    let rig = Rig::new();
    let mut lease = viewed(&rig);
    begin_push(&mut lease, 'c');
    let ops = FlushOps::new(app.path());
    assert_eq!(run_pull_flush(&mut lease, &ops, &env_of(app.path()), &probe_body(&key)), Err(SessionCode::Order), "a push pending");
    assert!(ops.log().is_empty());
    drop(lease);
    for n in [4u8, 14, 16] {
        let rig = ds(n);
        let ops = FlushOps::new(app.path());
        assert_eq!(flush_over(&rig, &ops, app.path(), &key), Ok(vec![FLUSH_FLUSHED]), "DS{n}: a pull pending in any phase");
    }
}

#[test]
fn s4bd_flush_a_newer_or_unparsable_record_stops_with_nothing_flushed() {
    let app = Scratch::new();
    put_file(app.path(), "assets/a.png");
    for (n, code) in [(11u8, SessionCode::Newer), (12, SessionCode::BaseDamaged)] {
        let rig = ds(n);
        let ops = FlushOps::new(app.path());
        assert_eq!(flush_over(&rig, &ops, app.path(), &["assets/a.png"]), Err(code), "DS{n}");
        assert!(ops.log().is_empty());
    }
}

/// Keys each under `KEY_CAP` and fewer than `MAX_REQUEST_OIDS`, so only the byte cap of the body refuses it.
pub(super) fn over_cap_body() -> Vec<u8> {
    let key = format!("assets/{}", "a".repeat(100));
    let body = probe_body(&vec![key.as_str(); 40_000]);
    assert!(body.len() > PROBE_BODY_CAP && 40_000 < MAX_REQUEST_OIDS);
    body
}

#[test]
fn s4bd_flush_a_body_over_the_cap_too_many_entries_a_long_or_non_utf8_key_is_bad_request_and_touches_nothing() {
    let app = Scratch::new();
    put_file(app.path(), "assets/a.png");
    let rig = ds(4);
    let valid = probe_body(&["assets/a.png"]);
    let long_key = format!("assets/{}", "a".repeat(KEY_CAP));
    let many = vec!["assets/a.png"; MAX_REQUEST_OIDS + 1];
    let cases: Vec<(&str, Vec<u8>)> = vec![
        ("over the body cap", over_cap_body()),
        ("more entries than MAX_REQUEST_OIDS", [valid.clone(), probe_body(&many)].concat()),
        ("a key over KEY_CAP", [valid.clone(), probe_body(&[long_key.as_str()])].concat()),
        ("a key that is not UTF-8", [valid.clone(), vec![2, 0, 0, 0, 0xff, 0xfe]].concat()),
        ("a key cut short", [valid.clone(), vec![9, 0, 0, 0, b'a']].concat()),
        ("a length header cut short", [valid.clone(), vec![9, 0]].concat()),
    ];
    for (label, body) in cases {
        let ops = FlushOps::new(app.path());
        assert_eq!(flush_raw(&rig, &ops, app.path(), &body), Err(SessionCode::BadRequest), "{label}");
        assert!(ops.log().is_empty(), "{label}: the valid entry before it was not flushed either");
    }
    let ops = FlushOps::new(app.path());
    assert_eq!(flush_raw(&rig, &ops, app.path(), &[]), Ok(Vec::new()), "an empty request is an empty reply");
}

#[test]
fn s4bd_flush_a_key_outside_the_four_prefixes_another_tree_or_a_non_addressable_key_is_bad_request() {
    let app = Scratch::new();
    put_file(app.path(), "assets/a.png");
    let rig = ds(4);
    let refused = [
        "docs/x.png",
        "inlays/x-1",
        "inlays/m",
        "derived/chromemory-vectors",
        "derived/chromemory-vectorsX/f",
        "derived/other/x",
        "derived/other/",
        "assets/",
        "assets/../x",
        "assets//x",
        "assets/x/./y",
        "assets/ . /x",
        "inlays/m-1/../x",
        "inlays/b-1//x",
        "assets\\a.png",
        "assets/a\\b.png",
        "inlays/m-1\\x",
        "derived/chromemory-vectors/a\\b.bin",
    ];
    for key in refused {
        let ops = FlushOps::new(app.path());
        assert_eq!(flush_over(&rig, &ops, app.path(), &["assets/a.png", key]), Err(SessionCode::BadRequest), "{key:?}");
        assert!(ops.log().is_empty(), "{key:?}: the valid entry before it was not flushed either");
    }
    let ops = FlushOps::new(app.path());
    let reply = flush_over(&rig, &ops, app.path(), &["assets/n.png", "inlays/m-abc", "inlays/b-abc", "derived/chromemory-vectors/x.bin", VECTOR_TREE]).unwrap();
    assert_eq!(reply, vec![FLUSH_ABSENT, FLUSH_ABSENT, FLUSH_ABSENT, FLUSH_ABSENT, FLUSH_FLUSHED], "each prefix is taken; an absent tree is durable once its parent is");
}

#[test]
fn s4bd_flush_a_file_key_is_absent_failed_or_flushed_by_its_final_component() {
    let app = Scratch::new();
    let base = app.path();
    put_file(base, "assets/f.png");
    put_dir(base, "assets/dir");
    let rig = ds(4);
    let ops = FlushOps::new(base);
    let reply = flush_over(&rig, &ops, base, &["assets/f.png", "assets/n.png", "assets/dir"]).unwrap();
    assert_eq!(reply, vec![FLUSH_FLUSHED, FLUSH_ABSENT, FLUSH_FAILED], "a folder is not a file");
    assert_eq!(ops.log(), ["f:assets/f.png", "d:assets", "d:"], "an absent or non-file key syncs nothing");
    let ops = FlushOps::failing(base, &["f:assets/f.png"]);
    assert_eq!(flush_over(&rig, &ops, base, &["assets/f.png"]).unwrap(), vec![FLUSH_FAILED], "a file that cannot be flushed");
    assert_eq!(ops.log(), ["f:assets/f.png"], "no directory is vouched for after it");
    if make_link(&base.join("assets/f.png"), &base.join("assets/l.png"), false) {
        let ops = FlushOps::new(base);
        assert_eq!(flush_over(&rig, &ops, base, &["assets/l.png"]).unwrap(), vec![FLUSH_FAILED], "a link at the key");
        assert!(ops.log().is_empty());
    }
}

#[test]
fn s4bd_flush_a_file_key_syncs_its_parent_and_every_directory_above_it_once_per_call_in_order() {
    let app = Scratch::new();
    let base = app.path();
    put_file(base, "assets/p/q/a.png");
    put_file(base, "assets/p/b.png");
    put_file(base, "inlays/m-1");
    let rig = ds(4);
    let ops = FlushOps::new(base);
    assert_eq!(flush_over(&rig, &ops, base, &["assets/p/q/a.png"]).unwrap(), vec![FLUSH_FLUSHED]);
    assert_eq!(ops.log(), ["f:assets/p/q/a.png", "d:assets/p/q", "d:assets/p", "d:assets", "d:"], "the parent, then each level up to and including the root");
    let ops = FlushOps::new(base);
    assert_eq!(flush_over(&rig, &ops, base, &["assets/p/q/a.png", "assets/p/b.png", "inlays/m-1"]).unwrap(), vec![FLUSH_FLUSHED; 3]);
    assert_eq!(
        ops.log(),
        ["f:assets/p/q/a.png", "f:assets/p/b.png", "f:inlays/m-1", "d:assets/p/q", "d:assets/p", "d:assets", "d:", "d:inlays"],
        "every file first, then each folder; a directory already synced in the call is not synced again"
    );
}

const BATCH_KEYS: [&str; 4] = ["assets/a.png", "assets/b.png", "assets/c.png", "inlays/m-1"];

#[test]
fn s4bd_flush_batched_files_take_one_drive_flush_per_folder_after_every_commit() {
    let app = Scratch::new();
    let base = app.path();
    BATCH_KEYS.iter().for_each(|key| put_file(base, key));
    let rig = ds(4);
    let ops = FlushOps::batched(base, &[]);
    assert_eq!(flush_over(&rig, &ops, base, &BATCH_KEYS).unwrap(), vec![FLUSH_FLUSHED; 4]);
    assert_eq!(
        ops.sorted_log(),
        ["c:assets/a.png", "c:assets/b.png", "c:assets/c.png", "c:inlays/m-1", "f:assets/a.png", "f:inlays/m-1", "d:assets", "d:", "d:inlays"]
    );
}

#[test]
fn s4bd_flush_batched_a_failed_drive_flush_fails_every_key_of_the_call() {
    let app = Scratch::new();
    let base = app.path();
    BATCH_KEYS.iter().for_each(|key| put_file(base, key));
    let rig = ds(4);
    let ops = FlushOps::batched(base, &["f:assets/a.png"]);
    assert_eq!(flush_over(&rig, &ops, base, &BATCH_KEYS).unwrap(), vec![FLUSH_FAILED; 4], "the other folder's writes are not vouched for either");
    assert_eq!(
        ops.sorted_log(),
        ["c:assets/a.png", "c:assets/b.png", "c:assets/c.png", "c:inlays/m-1", "f:assets/a.png"],
        "no second drive flush, and no folder flush for files that failed"
    );
}

#[test]
fn s4bd_flush_an_error_at_the_parent_or_any_level_above_fails_the_key_and_every_key_under_that_directory() {
    let app = Scratch::new();
    let base = app.path();
    put_file(base, "assets/p/a.png");
    put_file(base, "assets/p/b.png");
    put_file(base, "assets/c.png");
    let rig = ds(4);
    let ops = FlushOps::failing(base, &["d:assets/p"]);
    let reply = flush_over(&rig, &ops, base, &["assets/p/a.png", "assets/p/b.png", "assets/c.png"]).unwrap();
    assert_eq!(reply, vec![FLUSH_FAILED, FLUSH_FAILED, FLUSH_FLUSHED], "the parent failed; a key elsewhere is unaffected");
    assert_eq!(ops.log(), ["f:assets/p/a.png", "f:assets/p/b.png", "f:assets/c.png", "d:assets/p", "d:assets", "d:"], "the failed directory is not tried again");
    let ops = FlushOps::failing(base, &["d:assets"]);
    let reply = flush_over(&rig, &ops, base, &["assets/p/a.png", "assets/c.png"]).unwrap();
    assert_eq!(reply, vec![FLUSH_FAILED, FLUSH_FAILED], "an error above the parent fails the key, and the next key under it");
    assert_eq!(ops.log(), ["f:assets/p/a.png", "f:assets/c.png", "d:assets/p", "d:assets"]);
    let ops = FlushOps::failing(base, &["d:"]);
    assert_eq!(flush_over(&rig, &ops, base, &["assets/c.png"]).unwrap(), vec![FLUSH_FAILED], "the root itself");
}

/// A vector tree of three files, nested and empty folders, and where the host allows it a link inside.
fn make_vector_tree(base: &Path) -> bool {
    put_file(base, "derived/chromemory-vectors/a/f1.bin");
    put_file(base, "derived/chromemory-vectors/b/c/f2.bin");
    put_file(base, "derived/chromemory-vectors/top.bin");
    put_dir(base, "derived/chromemory-vectors/d");
    put_file(base, "outside/o.bin");
    make_link(&base.join("outside"), &base.join("derived/chromemory-vectors/lnk"), true)
}

const TREE_LOG: [&str; 10] = [
    "f:derived/chromemory-vectors/a/f1.bin",
    "f:derived/chromemory-vectors/b/c/f2.bin",
    "f:derived/chromemory-vectors/top.bin",
    "d:derived/chromemory-vectors/b/c",
    "d:derived/chromemory-vectors/a",
    "d:derived/chromemory-vectors/b",
    "d:derived/chromemory-vectors/d",
    "d:derived/chromemory-vectors",
    "d:derived",
    "d:",
];

#[test]
fn s4bd_flush_a_tree_syncs_every_file_every_folder_bottom_up_then_the_root_and_never_follows_a_link() {
    let app = Scratch::new();
    let base = app.path();
    let linked = make_vector_tree(base);
    let rig = ds(4);
    let ops = FlushOps::new(base);
    assert_eq!(flush_over(&rig, &ops, base, &[VECTOR_TREE]).unwrap(), vec![FLUSH_FLUSHED]);
    assert_eq!(ops.log(), TREE_LOG, "{}", if linked { "a link inside is neither followed nor synced" } else { "no link on this host" });
}

#[test]
fn s4bd_flush_a_tree_with_an_inner_error_or_a_root_that_is_no_folder_fails() {
    let app = Scratch::new();
    let base = app.path();
    make_vector_tree(base);
    let rig = ds(4);
    for event in ["f:derived/chromemory-vectors/b/c/f2.bin", "d:derived/chromemory-vectors/a", "d:derived/chromemory-vectors/b/c", "d:derived/chromemory-vectors", "d:derived", "d:"] {
        let ops = FlushOps::failing(base, &[event]);
        assert_eq!(flush_over(&rig, &ops, base, &[VECTOR_TREE, "assets/n.png"]).unwrap(), vec![FLUSH_FAILED, FLUSH_ABSENT], "{event}");
    }
    let flat = Scratch::new();
    put_file(flat.path(), "derived/chromemory-vectors");
    let ops = FlushOps::new(flat.path());
    assert_eq!(flush_over(&rig, &ops, flat.path(), &[VECTOR_TREE]).unwrap(), vec![FLUSH_FAILED], "a file where the tree is");
}

#[test]
fn s4bd_flush_an_absent_tree_syncs_its_nearest_existing_ancestor_and_every_directory_above() {
    let rig = ds(4);
    let with_derived = Scratch::new();
    put_dir(with_derived.path(), "derived");
    let ops = FlushOps::new(with_derived.path());
    assert_eq!(flush_over(&rig, &ops, with_derived.path(), &[VECTOR_TREE]).unwrap(), vec![FLUSH_FLUSHED]);
    assert_eq!(ops.log(), ["d:derived", "d:"], "a removed tree is durable once its parent is");
    let bare = Scratch::new();
    let ops = FlushOps::new(bare.path());
    assert_eq!(flush_over(&rig, &ops, bare.path(), &[VECTOR_TREE]).unwrap(), vec![FLUSH_FLUSHED]);
    assert_eq!(ops.log(), ["d:"]);
    let ops = FlushOps::failing(with_derived.path(), &["d:derived"]);
    assert_eq!(flush_over(&rig, &ops, with_derived.path(), &[VECTOR_TREE]).unwrap(), vec![FLUSH_FAILED], "the ancestor that could not be synced");
}

#[test]
fn s4bd_flush_answers_in_request_order_and_writes_no_record() {
    let app = Scratch::new();
    let base = app.path();
    put_file(base, "assets/f.png");
    put_dir(base, "assets/dir");
    let rig = ds(4);
    let before = untouched(&rig);
    let ops = FlushOps::new(base);
    let reply = flush_over(&rig, &ops, base, &["assets/n.png", "assets/f.png", "assets/dir", VECTOR_TREE, "assets/n.png"]).unwrap();
    assert_eq!(reply, vec![FLUSH_ABSENT, FLUSH_FLUSHED, FLUSH_FAILED, FLUSH_FLUSHED, FLUSH_ABSENT]);
    assert_eq!(untouched(&rig), before, "no record write, no stage change");
    assert_eq!([FLUSH_FLUSHED, FLUSH_ABSENT, FLUSH_FAILED], [0, 1, 2], "the byte values the page decodes");
}

#[test]
fn s4bd_flush_plan_orders_a_file_then_its_directories_up_to_the_root_for_each_entry() {
    let world = TreeWorld::default();
    let entries = [FlushKey::File("assets/p/q/a.png".into()), FlushKey::File("inlays/m-1".into())];
    let file = |key: &str| SyncStep::File(key.to_owned());
    let dir = |key: &str| SyncStep::Dir(key.to_owned());
    assert_eq!(
        flush_plan(&entries, &world),
        vec![vec![file("assets/p/q/a.png"), dir("assets/p/q"), dir("assets/p"), dir("assets"), dir("")], vec![file("inlays/m-1"), dir("inlays"), dir("")]]
    );
}

#[test]
fn s4bd_flush_plan_orders_a_tree_files_then_folders_deepest_first_then_the_root_and_its_ancestors() {
    let key = |name: &str| format!("derived/chromemory-vectors/{name}");
    let world = TreeWorld {
        dirs: vec!["derived".into(), "derived/chromemory-vectors".into(), key("d"), key("a"), key("b/c"), key("b")],
        files: vec![key("top.bin"), key("b/c/f2.bin"), key("a/f1.bin")],
    };
    let plan = flush_plan(&[FlushKey::Tree], &world);
    let events: Vec<String> = plan[0].iter().map(|step| match step { SyncStep::File(key) => format!("f:{key}"), SyncStep::Dir(key) => format!("d:{key}") }).collect();
    assert_eq!(events, TREE_LOG, "files by name, folders by depth then name, the tree root, derived, the app data root");
    let bare = flush_plan(&[FlushKey::Tree], &TreeWorld { dirs: vec!["derived".into()], files: Vec::new() });
    assert_eq!(bare, vec![vec![SyncStep::Dir("derived".into()), SyncStep::Dir(String::new())]], "an absent tree: the nearest existing ancestor and above");
    assert_eq!(flush_plan(&[FlushKey::Tree], &TreeWorld::default()), vec![vec![SyncStep::Dir(String::new())]]);
}

// ---------------------------------------------------------------- S4b-FLUSHOWED-R (the command half)

fn owed(rig: &Rig) -> Option<bool> {
    record(rig).flush_owed
}

#[test]
fn s4bd_flushowed_pull_drop_writes_it_and_a_fresh_pull_and_every_commit_command_keep_it_until_the_advance() {
    let rig = ds(4);
    assert_eq!(owed(&rig), None);
    let mut lease = viewed(&rig);
    run_pull_drop(&mut lease, &RealOps).expect("DS22");
    drop(lease);
    assert_eq!(owed(&rig), Some(true), "DS22: set in the drop's one record write");
    let mut lease = viewed(&rig);
    run_pull_begin(&mut lease, &RealOps, &begin_body('t'), 6).expect("a fresh pull");
    drop(lease);
    assert_eq!(owed(&rig), Some(true), "pull_begin keeps it");
    let mut lease = viewed(&rig);
    run_pull_add_replacing(&mut lease, &RealOps, &replacing_body("assets/a.png", Some("pre-1"), "tgt-1")).expect("N4");
    drop(lease);
    assert_eq!(owed(&rig), Some(true), "DS22b: pull_add_replacing keeps it");
    let steps: Vec<(&str, Box<dyn Fn(&mut Lease<'_>) -> Result<(), SessionCode>>)> = vec![
        ("N16", Box::new(|l| run_pull_committing(l, &RealOps, &committing_body("st-after", &['a', 'b'], Some("om-1"))))),
        ("N17", Box::new(|l| run_pull_uncommit(l, &RealOps))),
        ("N16 again", Box::new(|l| run_pull_committing(l, &RealOps, &committing_body("st-after", &['a', 'b'], Some("om-1"))))),
        ("N18", Box::new(|l| run_pull_landed(l, &RealOps, b"{}"))),
        ("N19", Box::new(|l| run_pull_side_started(l, &RealOps, &side_body("side.iris")))),
        ("N20", Box::new(|l| run_pull_item_failed(l, &RealOps, &failed_body("asset", "assets/a.png")))),
    ];
    for (name, step) in steps {
        let mut lease = viewed(&rig);
        step(&mut lease).unwrap_or_else(|code| panic!("{name}: {code:?}"));
        drop(lease);
        assert_eq!(owed(&rig), Some(true), "{name} keeps it");
    }
    let mut lease = viewed(&rig);
    run_pull_advance(&mut lease, &RealOps, &table_bytes()).expect("N21");
    drop(lease);
    assert_eq!(owed(&rig), None, "DS23: the advance clears it in its one record write");
    assert!(record(&rig).pending.is_none() && record(&rig).base.is_some());
}

#[test]
fn s4bd_flushowed_the_decision_states_of_a_dropped_pull_hold_it_until_the_advance() {
    assert_eq!(owed(&ds(22)), Some(true), "DS22");
    assert_eq!(owed(&ds(23)), Some(true), "DS22b: a fresh pull and a replacing entry keep it");
    assert!(record(&ds(23)).pending.is_some());
    assert_eq!(owed(&ds(24)), None, "DS23");
    assert_eq!(owed(&ds(4)), None);
}

#[test]
fn s4bd_flushowed_a_push_after_a_drop_keeps_it_and_a_push_record_that_never_owed_has_no_member() {
    let rig = Rig::new();
    adopt_first(&rig, 'a', 1, "st-a");
    let mut file = record(&rig);
    file.flush_owed = Some(true);
    rig.base_store().write(&RealOps, &file).unwrap();
    let mut lease = viewed(&rig);
    begin_push(&mut lease, 'c');
    drop(lease);
    assert_eq!(owed(&rig), Some(true), "a push begin keeps it");
    assert_eq!(record(&rig).pending.unwrap().kind, "push");
    let plain = Rig::new();
    adopt_first(&plain, 'a', 1, "st-a");
    let mut lease = viewed(&plain);
    begin_push(&mut lease, 'c');
    drop(lease);
    assert!(!String::from_utf8(fs::read(plain.base_path()).unwrap()).unwrap().contains("flushOwed"), "byte for byte as before");
}

// ---------------------------------------------------------------- S5N: the S5 record commands

/// The body of a `push_begin` of snap `c`, with the members of `extra`.
pub(super) fn push_body(c: char, extra: Value) -> Vec<u8> {
    let mut body = json!({ "snapId": snap(c).as_str() });
    body.as_object_mut().unwrap().extend(extra.as_object().unwrap().clone());
    serde_json::to_vec(&body).unwrap()
}

/// The body of a `pull_begin` of snap `c`, with the members of `extra`.
pub(super) fn pull_body(c: char, extra: Value) -> Vec<u8> {
    let mut body: Value = serde_json::from_slice(&begin_body(c)).unwrap();
    body.as_object_mut().unwrap().extend(extra.as_object().unwrap().clone());
    serde_json::to_vec(&body).unwrap()
}

pub(super) fn over_pull(c: char, phase: &str) -> Value {
    json!({ "kind": "pull", "snapId": snap(c).as_str(), "phase": phase })
}

pub(super) fn over_push(c: char) -> Value {
    json!({ "kind": "push", "snapId": snap(c).as_str() })
}

fn landed_body(mark: Option<&str>) -> Vec<u8> {
    match mark {
        Some(mark) => serde_json::to_vec(&json!({ "mark": mark })).unwrap(),
        None => b"{}".to_vec(),
    }
}

pub(super) fn held_body(id: &str, entry: Value) -> Vec<u8> {
    serde_json::to_vec(&json!({ "id": id, "entry": entry })).unwrap()
}

/// Brings the pull pending to `phase`, `pending` leaving it as it is.
fn to_phase(rig: &Rig, phase: &str) {
    if phase == "pending" {
        return;
    }
    let mut lease = viewed(rig);
    run_pull_committing(&mut lease, &RealOps, &committing_body("st-after", &['a'], None)).expect("N16");
    if phase == "landed" {
        run_pull_landed(&mut lease, &RealOps, b"{}").expect("N18");
    }
}

/// A base `a`, a push `s` that flushed a pack and published no root, and another PC's root `t`. The answer is the
/// packs the push pending names.
pub(super) fn pushed_part(rig: &Rig, extra: Value) -> Vec<String> {
    adopt_first(rig, 'a', 1, "st-a");
    let mut lease = viewed(rig);
    run_push_begin(&mut lease, &RealOps, &push_body('s', extra), 5).expect("a push");
    put_one(&mut lease, 1, &plain_of(300, 40));
    run_flush_pack(&mut lease, &RealOps).expect("a pack flushed");
    plant_root(rig, &lease, 't', &rjson(&snap('t'), Some(snap('a').as_str()), &[snap('a').as_str()], "m-t"));
    let packs = record(rig).pending.unwrap().packs;
    assert_eq!(packs.len(), 1, "the fixture flushed one pack");
    packs
}

/// `pushed_part`, then a pull pending `t` in `phase` that inherited the pack, with its stage.
pub(super) fn pulled_over_part(rig: &Rig, phase: &str) -> Vec<String> {
    let packs = pushed_part(rig, json!({}));
    {
        let mut lease = viewed(rig);
        run_pull_begin(&mut lease, &RealOps, &begin_body('t'), 6).expect("a pull pending");
    }
    mk_stage(rig, 't');
    to_phase(rig, phase);
    assert_eq!(record(rig).pending.unwrap().packs, packs);
    packs
}

fn push_over(rig: &Rig, c: char, extra: Value) -> Result<usize, SessionCode> {
    let mut lease = viewed(rig);
    run_push_begin(&mut lease, &RealOps, &push_body(c, extra), 9).map(|reply| reply.carried)
}

fn pull_with(rig: &Rig, c: char, extra: Value) -> Result<usize, SessionCode> {
    let mut lease = viewed(rig);
    run_pull_begin(&mut lease, &RealOps, &pull_body(c, extra), 9).map(|reply| reply.packs)
}

const PHASES: [&str; 3] = ["pending", "committing", "landed"];

#[test]
fn s5n_overpush_replaces_the_named_pull_in_every_phase_with_a_push_that_keeps_its_packs() {
    for phase in PHASES {
        let rig = Rig::new();
        let packs = pulled_over_part(&rig, phase);
        let choice = json!({ "kind": "keep" });
        assert_eq!(
            push_over(&rig, 'n', json!({ "over": over_pull('t', phase), "choice": choice.clone(), "mark": "m-1" })),
            Ok(1),
            "{phase}"
        );
        let file = record(&rig);
        let pending = file.pending.clone().expect("a push pending");
        assert_eq!((pending.kind.as_str(), pending.snap_id.as_deref()), ("push", Some(snap('n').as_str())), "{phase}");
        assert_eq!(pending.packs, packs, "{phase}: the pull's packs");
        assert_eq!(pending.choice, Some(choice), "{phase}");
        assert_eq!(pending.mark.as_deref(), Some("m-1"), "{phase}");
        assert_eq!(file.flush_owed, Some(true), "{phase}");
        assert!(stage_dirs(&rig).is_empty(), "{phase}: the replaced pull's stage went");
    }
}

#[test]
fn s5n_overpush_refusals_write_nothing_and_delete_nothing() {
    for phase in PHASES {
        let rig = Rig::new();
        pulled_over_part(&rig, phase);
        let other = if phase == "pending" { "landed" } else { "pending" };
        let choice = json!({ "kind": "keep" });
        let before = untouched(&rig);
        for (label, extra, code) in [
            ("over without choice", json!({ "over": over_pull('t', phase) }), SessionCode::BadRequest),
            ("another snapId", json!({ "over": over_pull('o', phase), "choice": choice }), SessionCode::Order),
            ("another phase", json!({ "over": over_pull('t', other), "choice": choice }), SessionCode::Order),
            ("over damaged over a sound record", json!({ "over": "damaged", "choice": choice }), SessionCode::Order),
            ("a push over", json!({ "over": over_push('t'), "choice": choice }), SessionCode::BadRequest),
            ("no over", json!({ "choice": choice }), SessionCode::PullPending),
        ] {
            assert_eq!(push_over(&rig, 'n', extra), Err(code), "{phase}: {label}");
            assert_eq!(untouched(&rig), before, "{phase}: {label}");
        }
    }
    let adopted = Rig::new();
    adopt_first(&adopted, 'a', 1, "st-a");
    for (label, rig) in [("no pending", adopted), ("a push pending", ds(7)), ("no record", ds(1))] {
        let before = untouched(&rig);
        let extra = json!({ "over": over_pull('t', "pending"), "choice": { "kind": "keep" } });
        assert_eq!(push_over(&rig, 'n', extra), Err(SessionCode::Order), "{label}");
        assert_eq!(untouched(&rig), before, "{label}");
    }
    let newer = ds(11);
    let before = untouched(&newer);
    let extra = json!({ "over": over_pull('t', "pending"), "choice": { "kind": "keep" } });
    assert_eq!(push_over(&newer, 'n', extra), Err(SessionCode::Newer));
    assert_eq!(untouched(&newer), before);
}

#[test]
fn s5n_overpush_a_stage_left_by_a_crash_after_the_write_goes_at_the_next_cleanup() {
    let rig = Rig::new();
    pulled_over_part(&rig, "pending");
    push_over(&rig, 'n', json!({ "over": over_pull('t', "pending"), "choice": { "kind": "keep" } })).expect("over the pull");
    // The state a process that died between the record write and the delete leaves.
    mk_stage(&rig, 't');
    let mut lease = viewed(&rig);
    assert_eq!(run_recover(&mut lease, &RealOps).expect("recover").stages_removed, 1);
    assert!(stage_dirs(&rig).is_empty());
}

#[test]
fn s5n_overpull_keeps_the_stage_for_the_same_id_and_removes_it_for_another_after_the_write() {
    for phase in PHASES {
        for (next, stages) in [('t', vec![snap('t').as_str().to_owned()]), ('u', Vec::new())] {
            let rig = Rig::new();
            let packs = pulled_over_part(&rig, phase);
            let extra = json!({ "over": over_pull('t', phase), "choice": { "kind": "take" } });
            assert_eq!(pull_with(&rig, next, extra), Ok(1), "{phase}/{next}");
            let file = record(&rig);
            let pending = file.pending.clone().expect("a pull pending");
            assert_eq!((pending.kind.as_str(), pending.snap_id.as_deref()), ("pull", Some(snap(next).as_str())));
            assert_eq!(pending.packs, packs);
            assert_eq!(pending.choice, Some(json!({ "kind": "take" })));
            assert_eq!((pending.committing, pending.landed), (Some(false), Some(false)), "{phase}: a fresh pull");
            assert_eq!(file.flush_owed, Some(true));
            assert_eq!(stage_dirs(&rig), stages, "{phase}/{next}");
        }
    }
}

#[test]
fn s5n_overpull_a_failed_write_keeps_the_record_and_the_stage() {
    let rig = Rig::new();
    pulled_over_part(&rig, "landed");
    let before = bytes_and_stages(&rig);
    let mut lease = viewed(&rig);
    let body = pull_body('u', json!({ "over": over_pull('t', "landed") }));
    assert_eq!(run_pull_begin(&mut lease, &FailTarget(".json"), &body, 9).map(|r| r.packs), Err(SessionCode::Io));
    assert_eq!(bytes_and_stages(&rig), before);
}

#[test]
fn s5n_overpush_a_failed_write_keeps_the_record_and_the_stage() {
    let rig = Rig::new();
    pulled_over_part(&rig, "landed");
    let before = bytes_and_stages(&rig);
    let mut lease = viewed(&rig);
    let body = push_body('n', json!({ "over": over_pull('t', "landed"), "choice": { "kind": "keep" } }));
    assert_eq!(run_push_begin(&mut lease, &FailTarget(".json"), &body, 9).map(|r| r.carried), Err(SessionCode::Io));
    assert_eq!(bytes_and_stages(&rig), before);
}

#[test]
fn s5n_overpull_a_push_over_is_taken_only_when_its_root_is_absent_or_failed_verification() {
    for (label, rig, expected) in [("root absent", ds(7), Ok(())), ("verify-failed", ds(9), Ok(())), ("root present", ds(8), Err(SessionCode::Order))] {
        let before = untouched(&rig);
        let packs = record(&rig).pending.unwrap().packs;
        let got = pull_with(&rig, 't', json!({ "over": over_push('s'), "choice": { "kind": "take" } }));
        assert_eq!(got.map(|_| ()), expected, "{label}");
        if expected.is_ok() {
            let file = record(&rig);
            let pending = file.pending.unwrap();
            assert_eq!((pending.kind.as_str(), pending.packs), ("pull", packs), "{label}");
            assert_eq!(file.flush_owed, None, "{label}: no pull was replaced");
        } else {
            assert_eq!(untouched(&rig), before, "{label}");
        }
    }
    for (label, over) in [("another push", over_push('o')), ("a pull over a push pending", over_pull('s', "pending")), ("damaged", json!("damaged"))] {
        let rig = ds(7);
        let before = untouched(&rig);
        assert_eq!(pull_with(&rig, 't', json!({ "over": over })), Err(SessionCode::Order), "{label}");
        assert_eq!(untouched(&rig), before, "{label}");
    }
    let rig = ds(4);
    let before = untouched(&rig);
    assert_eq!(pull_with(&rig, 't', json!({ "over": over_push('t') })), Err(SessionCode::Order), "a push over a pull pending");
    assert_eq!(pull_with(&rig, 't', json!({ "over": "other" })), Err(SessionCode::BadRequest));
    assert_eq!(untouched(&rig), before);
}

#[test]
fn s5n_choicedrop_removes_only_the_choice_of_a_push_pending() {
    let rig = Rig::new();
    let packs = pushed_part(&rig, json!({ "choice": { "kind": "keep" } }));
    let mut expected = record(&rig);
    let mut lease = viewed(&rig);
    assert_eq!(run_choice_drop(&mut lease, &RealOps), Ok(()));
    expected.pending.as_mut().unwrap().choice = None;
    assert_eq!(record(&rig), expected);
    assert_eq!(record(&rig).pending.unwrap().packs, packs);
    let before = untouched(&rig);
    assert_eq!(run_choice_drop(&mut lease, &RealOps), Err(SessionCode::Order), "no choice left");
    assert_eq!(untouched(&rig), before);
    drop(lease);
    for (label, rig) in [("a pull pending", ds(4)), ("no record", ds(1)), ("a push without a choice", ds(7))] {
        let before = untouched(&rig);
        let mut lease = viewed(&rig);
        assert_eq!(run_choice_drop(&mut lease, &RealOps), Err(SessionCode::Order), "{label}");
        drop(lease);
        assert_eq!(untouched(&rig), before, "{label}");
    }
}

#[test]
fn s5n_mark_a_landing_sets_it_a_repeat_keeps_it_and_a_landing_without_one_removes_it() {
    let rig = ds(14);
    let mut lease = viewed(&rig);
    let before = untouched(&rig);
    for body in [&b"{\"mark\":\"\"}"[..], b"{\"mark\":\"m\",\"x\":1}", b""] {
        assert_eq!(run_pull_landed(&mut lease, &RealOps, body), Err(SessionCode::BadRequest));
    }
    assert_eq!(untouched(&rig), before);
    run_pull_landed(&mut lease, &RealOps, &landed_body(Some("m-1"))).expect("landed");
    assert_eq!(record(&rig).mark.as_deref(), Some("m-1"));
    let landed = untouched(&rig);
    assert_eq!(run_pull_landed(&mut lease, &RealOps, &landed_body(Some("m-2"))), Ok(()), "already landed");
    assert_eq!(untouched(&rig), landed, "the first mark stays");
    run_pull_advance(&mut lease, &RealOps, &table_bytes()).expect("advanced");
    assert_eq!(record(&rig).mark.as_deref(), Some("m-1"), "the advance leaves it");
    run_pull_begin(&mut lease, &RealOps, &begin_body('u'), 8).expect("another pull");
    run_pull_committing(&mut lease, &RealOps, &committing_body("st-2", &['a'], None)).expect("committing");
    assert_eq!(record(&rig).mark.as_deref(), Some("m-1"));
    run_pull_landed(&mut lease, &RealOps, &landed_body(None)).expect("landed");
    assert_eq!(record(&rig).mark, None, "a landing without a mark removes it");
}

#[test]
fn s5n_mark_a_begin_stores_its_own_pending_mark_and_a_pull_pending_may_carry_none() {
    let rig = Rig::new();
    adopt_first(&rig, 'a', 1, "st-a");
    for (c, extra, expected) in [('s', json!({ "mark": "p-1" }), Some("p-1")), ('u', json!({}), None), ('v', json!({ "mark": "p-3" }), Some("p-3"))] {
        push_over(&rig, c, extra).expect("a push");
        let file = record(&rig);
        assert_eq!(file.pending.unwrap().mark.as_deref(), expected, "{c}");
        assert_eq!(file.mark, None);
    }
    let before = untouched(&rig);
    assert_eq!(push_over(&rig, 'o', json!({ "mark": "" })), Err(SessionCode::BadRequest));
    assert_eq!(untouched(&rig), before);
    let rig = ds(4);
    let mut file = record_json(&rig);
    file["pending"]["mark"] = json!("p-1");
    fs::write(rig.base_path(), serde_json::to_vec(&file).unwrap()).unwrap();
    assert_eq!(rig.base_store().read(&RealOps), BaseState::Damaged);
}

/// Pushes and adopts snap `m` over base `a`, begun with `mark`, which the record then holds.
pub(super) fn advance_marked(rig: &Rig, mark: &str) {
    let mut lease = viewed(rig);
    run_push_begin(&mut lease, &RealOps, &push_body('m', json!({ "mark": mark })), 5).expect("a push");
    let leaf = put_one(&mut lease, 1, &plain_of(300, 60));
    let tree = put_one(&mut lease, 2, &plain_of(200, 61));
    run_prepare(&mut lease, &RealOps, Some("st-m"), b"table-m").expect("prepare");
    run_publish_root(&mut lease, &RealOps, &rjson(&snap('m'), Some(snap('a').as_str()), &[snap('a').as_str()], &tree.to_text())).expect("publish");
    run_verify(&mut lease, &RealOps, &closure_bytes(&[leaf, tree])).expect("verified");
    run_advance(&mut lease, &RealOps).expect("adopted");
    drop(lease);
    assert_eq!(record(rig).mark.as_deref(), Some(mark));
}

/// A base `a` and a push `s` with `mark` and, when `record_mark` is given, a record mark an earlier advance stored.
fn marked_push(record_mark: Option<&str>, extra: Value) -> Rig {
    let rig = Rig::new();
    adopt_first(&rig, 'a', 1, "st-a");
    if let Some(mark) = record_mark {
        advance_marked(&rig, mark);
    }
    push_over(&rig, 's', extra).expect("a push");
    rig
}

#[test]
fn s5n_mark_a_replaced_or_dropped_choice_hands_its_mark_to_a_record_that_has_none() {
    let with_choice = json!({ "choice": { "kind": "keep" }, "mark": "p-1" });
    let without_choice = json!({ "mark": "p-1" });
    for (record_mark, expected) in [(None, Some("p-1")), (Some("m-0"), Some("m-0"))] {
        let rig = marked_push(record_mark, with_choice.clone());
        pull_with(&rig, 't', json!({ "over": over_push('s') })).expect("over the push");
        assert_eq!(record(&rig).mark.as_deref(), expected, "over {record_mark:?}");

        let rig = marked_push(record_mark, with_choice.clone());
        let mut lease = viewed(&rig);
        run_choice_drop(&mut lease, &RealOps).expect("dropped");
        assert_eq!(record(&rig).mark.as_deref(), expected, "drop {record_mark:?}");
    }
    let rig = marked_push(None, without_choice);
    pull_with(&rig, 't', json!({ "over": over_push('s') })).expect("over the push");
    assert_eq!(record(&rig).mark, None, "a push without a choice hands nothing on");
}

const HELD_IRIS: &str = "side.iris";

/// A base, a push with a flushed pack, then the pull `t` begun with `choice` and two held sides, staged, committed
/// with `supersedes`, landed, with `side.iris` named as replaced. The answer is the inherited packs.
pub(super) fn landed_with(rig: &Rig, choice: Option<Value>) -> Vec<String> {
    let packs = pushed_part(rig, json!({}));
    let mut extra = json!({ "held": { "side.iris": { "target": "h-1", "at": "o-1" }, "side.other": { "target": "h-2", "at": null } } });
    if let Some(choice) = choice {
        extra["choice"] = choice;
    }
    pull_with(rig, 't', extra).expect("a pull");
    mk_stage(rig, 't');
    let mut lease = viewed(rig);
    run_pull_committing(&mut lease, &RealOps, &committing_body("st-after", &['a'], None)).expect("N16");
    run_pull_landed(&mut lease, &RealOps, &landed_body(Some("m-1"))).expect("N18");
    run_pull_add_replacing(&mut lease, &RealOps, &serde_json::to_vec(&json!({ "ref": HELD_IRIS, "kind": "side", "preOid": "o-1", "targetOid": "h-1" })).unwrap()).expect("N4");
    packs
}

fn advance(rig: &Rig, ops: &impl FileOps) -> Result<(), SessionCode> {
    let mut lease = viewed(rig);
    run_pull_advance(&mut lease, ops, &table_bytes())
}

fn held_ids(rig: &Rig) -> Vec<String> {
    record(rig).held_sides.keys().cloned().collect()
}

#[test]
fn s5n_advances_a_choice_with_a_snapid_leaves_its_push_pending_without_the_packs() {
    let rig = Rig::new();
    landed_with(&rig, Some(json!({ "kind": "keep", "snapId": snap('s').as_str() })));
    let started = record(&rig).pending.unwrap().started_at;
    assert_eq!(advance(&rig, &RealOps), Ok(()));
    let file = record(&rig);
    assert_eq!(file.base.as_ref().unwrap().snap_id, snap('t').as_str());
    let pending = file.pending.clone().expect("the push of the choice");
    assert_eq!((pending.kind.as_str(), pending.snap_id.as_deref()), ("push", Some(snap('s').as_str())));
    assert!(pending.packs.is_empty(), "the inherited packs end here");
    assert_eq!(pending.choice, Some(json!({ "kind": "keep", "snapId": snap('s').as_str() })));
    assert_eq!(pending.started_at, started);
    assert_eq!((pending.table_gen, pending.table_check, pending.base_state, pending.mark), (None, None, None, None));
    assert_eq!(file.flush_owed, None);
    assert_eq!(file.mark.as_deref(), Some("m-1"));
    assert_eq!(held_ids(&rig), ["side.other"], "only the replaced side is whole again");
    assert!(stage_dirs(&rig).is_empty());
}

#[test]
fn s5n_advances_no_choice_or_no_snapid_clears_pending() {
    for choice in [None, Some(json!({ "kind": "take" })), Some(json!({ "kind": "take", "snapId": null }))] {
        let rig = Rig::new();
        landed_with(&rig, choice.clone());
        assert_eq!(advance(&rig, &RealOps), Ok(()), "{choice:?}");
        let file = record(&rig);
        assert_eq!(file.pending, None, "{choice:?}");
        assert_eq!(held_ids(&rig), ["side.other"], "{choice:?}");
    }
}

#[test]
fn s5n_advances_a_choice_of_any_other_shape_is_internal_and_writes_no_table() {
    for choice in [json!("keep"), json!({ "snapId": 5 }), json!({ "snapId": "short" }), json!({ "snapId": snap('t').as_str() })] {
        let rig = Rig::new();
        landed_with(&rig, Some(choice.clone()));
        let before = untouched(&rig);
        assert_eq!(advance(&rig, &RealOps), Err(SessionCode::Internal), "{choice}");
        assert_eq!(untouched(&rig), before, "{choice}");
    }
    let rig = Rig::new();
    landed_with(&rig, Some(json!({ "snapId": snap('o').as_str() })));
    let mut file = record(&rig);
    file.verify_failed = vec![snap('o').as_str().to_owned()];
    rig.base_store().write(&RealOps, &file).unwrap();
    let before = untouched(&rig);
    assert_eq!(advance(&rig, &RealOps), Err(SessionCode::Internal), "a verify-failed snapId");
    assert_eq!(untouched(&rig), before);
}

#[test]
fn s5n_advances_a_record_write_that_fails_after_the_table_keeps_the_old_base_and_pending() {
    let rig = Rig::new();
    landed_with(&rig, Some(json!({ "snapId": snap('s').as_str() })));
    let before = (fs::read(rig.base_path()).unwrap(), stage_dirs(&rig));
    assert_eq!(advance(&rig, &FailTarget(".json")), Err(SessionCode::Io));
    assert_eq!((fs::read(rig.base_path()).unwrap(), stage_dirs(&rig)), before);
}

#[test]
fn s5n_advances_the_pending_push_still_verifies_when_an_inherited_index_is_damaged() {
    let rig = Rig::new();
    let packs = landed_with(&rig, Some(json!({ "snapId": snap('s').as_str() })));
    advance(&rig, &RealOps).expect("advanced");
    flip_file(&file_of(&rig, &ObjName::PackIndex(Id26::parse(&packs[0]).unwrap())), 100);
    let mut lease = viewed(&rig);
    assert_eq!(run_recover(&mut lease, &RealOps).expect("recover").action, "absent");
    run_begin(&mut lease, &RealOps, snap('s').as_str(), Some(json!({ "kind": "keep" })), 5).expect("the push goes on");
    let leaf = put_one(&mut lease, 1, &plain_of(300, 70));
    let tree = put_one(&mut lease, 2, &plain_of(200, 71));
    run_prepare(&mut lease, &RealOps, Some("st-s"), b"table-s").expect("prepare");
    run_publish_root(&mut lease, &RealOps, &rjson(&snap('s'), Some(snap('t').as_str()), &[snap('t').as_str()], &tree.to_text())).expect("publish");
    assert_eq!(run_verify(&mut lease, &RealOps, &closure_bytes(&[leaf, tree])), Ok(()));
}

fn held_set(rig: &Rig, ops: &impl FileOps, id: &str, entry: Value) -> Result<(), SessionCode> {
    let mut lease = viewed(rig);
    run_held_side(&mut lease, ops, &held_body(id, entry))
}

#[test]
fn s5n_held_sets_and_removes_one_entry_with_and_without_a_base() {
    let without_base = Rig::new();
    begin_push(&mut viewed(&without_base), 'c');
    let with_base = Rig::new();
    adopt_first(&with_base, 'a', 1, "st-a");
    for (label, rig) in [("no base", without_base), ("a base", with_base)] {
        for at in [json!("o-1"), json!("unreadable"), json!(null)] {
            held_set(&rig, &RealOps, "side.a", json!({ "target": "h-1", "at": at })).expect("set");
            assert_eq!(record_json(&rig)["heldSides"], json!({ "side.a": { "target": "h-1", "at": at } }), "{label}");
        }
        held_set(&rig, &RealOps, "side.b", json!({ "target": "h-2", "at": null })).expect("set");
        held_set(&rig, &RealOps, "side.a", json!(null)).expect("removed");
        assert_eq!(held_ids(&rig), ["side.b"], "{label}");
        let before = untouched(&rig);
        assert_eq!(held_set(&rig, &NoRename, "side.a", json!(null)), Ok(()), "{label}: an absent entry writes nothing");
        assert_eq!(untouched(&rig), before, "{label}");
        held_set(&rig, &RealOps, "side.b", json!(null)).expect("removed");
        assert!(record_json(&rig).get("heldSides").is_none(), "{label}: an empty map is absent");
    }
}

#[test]
fn s5n_held_refusals_write_nothing() {
    let entry = json!({ "target": "h-1", "at": null });
    for (label, rig, code) in [
        ("no record", ds(1), SessionCode::Order),
        ("a pull pending", ds(4), SessionCode::Order),
        ("a newer root", ds(11), SessionCode::Newer),
        ("a damaged record", ds(12), SessionCode::BaseDamaged),
    ] {
        let before = untouched(&rig);
        assert_eq!(held_set(&rig, &RealOps, "side.a", entry.clone()), Err(code), "{label}");
        assert_eq!(untouched(&rig), before, "{label}");
    }
    let rig = ds(7);
    let before = untouched(&rig);
    let mut lease = viewed(&rig);
    let long = "s".repeat(REF_CAP + 1);
    let bad: [Vec<u8>; 7] = [
        serde_json::to_vec(&json!({ "id": "side.a" })).unwrap(),
        held_body("", entry.clone()),
        held_body(&long, entry.clone()),
        held_body("side.a", json!({ "target": "", "at": null })),
        held_body("side.a", json!({ "target": "h-1", "at": 4 })),
        held_body("side.a", json!({ "target": "h-1", "at": null, "x": 1 })),
        serde_json::to_vec(&json!({ "id": "side.a", "entry": entry, "x": 1 })).unwrap(),
    ];
    for body in bad {
        assert_eq!(run_held_side(&mut lease, &RealOps, &body), Err(SessionCode::BadRequest), "{}", String::from_utf8_lossy(&body));
    }
    drop(lease);
    assert_eq!(untouched(&rig), before);
}

#[test]
fn s5n_held_takes_sixty_four_entries_and_no_more() {
    let held = |count: usize| -> Value {
        Value::Object((0..count).map(|i| (format!("side.{i:02}"), json!({ "target": "h", "at": null }))).collect())
    };
    let rig = Rig::new();
    adopt_first(&rig, 'a', 1, "st-a");
    let before = untouched(&rig);
    assert_eq!(push_over(&rig, 's', json!({ "held": held(65) })), Err(SessionCode::BadRequest));
    assert_eq!(pull_with(&rig, 't', json!({ "held": held(65) })), Err(SessionCode::BadRequest));
    assert_eq!(untouched(&rig), before);
    push_over(&rig, 's', json!({ "held": held(64) })).expect("64 entries");
    assert_eq!(record(&rig).held_sides.len(), 64);
    let before = untouched(&rig);
    assert_eq!(held_set(&rig, &RealOps, "side.zz", json!({ "target": "h", "at": null })), Err(SessionCode::Io));
    assert_eq!(untouched(&rig), before);
    assert_eq!(held_set(&rig, &RealOps, "side.00", json!({ "target": "h-9", "at": null })), Ok(()), "a set entry can change");
    push_over(&rig, 's', json!({})).expect("a begin without held");
    assert_eq!(record(&rig).held_sides.len(), 64, "kept");
    push_over(&rig, 's', json!({ "held": held(1) })).expect("a begin with held");
    assert_eq!(held_ids(&rig), ["side.00"], "replaced");
}

#[test]
fn s5n_held_entries_allow_a_flush_with_no_pull_pending() {
    let app = Scratch::new();
    put_file(app.path(), "assets/a.png");
    let rig = Rig::new();
    adopt_first(&rig, 'a', 1, "st-a");
    held_set(&rig, &RealOps, "side.a", json!({ "target": "h", "at": null })).expect("set");
    let ops = FlushOps::new(app.path());
    assert_eq!(flush_over(&rig, &ops, app.path(), &["assets/a.png"]), Ok(vec![FLUSH_FLUSHED]));
    held_set(&rig, &RealOps, "side.a", json!(null)).expect("removed");
    let ops = FlushOps::new(app.path());
    assert_eq!(flush_over(&rig, &ops, app.path(), &["assets/a.png"]), Err(SessionCode::Order));
    assert!(ops.log().is_empty());
}

fn aside_path(rig: &Rig, n: u32) -> PathBuf {
    rig.base_store().dir().join(format!("sync-base-{}-damaged-{n}.json", id('f').as_str()))
}

/// Cuts the last byte of the record: a file that was read and does not parse.
pub(super) fn damage(rig: &Rig) -> Vec<u8> {
    let mut bytes = fs::read(rig.base_path()).unwrap();
    bytes.pop();
    fs::write(rig.base_path(), &bytes).unwrap();
    assert_eq!(rig.base_store().read(&RealOps), BaseState::Damaged);
    bytes
}

fn over_damaged() -> Value {
    json!({ "over": "damaged", "choice": { "kind": "keep" } })
}

#[test]
fn s5n_damaged_the_record_is_set_aside_whole_and_replaced_by_a_fresh_one() {
    let rig = Rig::new();
    adopt_first(&rig, 'a', 1, "st-a");
    let first = damage(&rig);
    let before = untouched(&rig);
    assert_eq!(push_over(&rig, 's', json!({})), Err(SessionCode::BaseDamaged), "without over");
    assert_eq!(untouched(&rig), before);
    assert_eq!(push_over(&rig, 's', over_damaged()), Ok(0));
    assert_eq!(fs::read(aside_path(&rig, 1)).unwrap(), first);
    let file = record(&rig);
    assert_eq!((file.base, file.mark, file.pending.as_ref().map(|p| p.kind.clone())), (None, None, Some("push".to_owned())));
    let second = damage(&rig);
    mk_stage(&rig, 'q');
    assert_eq!(pull_with(&rig, 't', json!({ "over": "damaged" })), Ok(0));
    assert_eq!(fs::read(aside_path(&rig, 2)).unwrap(), second);
    assert_eq!(fs::read(aside_path(&rig, 1)).unwrap(), first, "the first copy stays");
    assert_eq!(stage_dirs(&rig), [snap('q').as_str().to_owned()], "a damaged record names no stage to delete");
    let file = record(&rig);
    assert_eq!((file.base, file.pending.unwrap().kind), (None, "pull".to_owned()));
    let mut lease = viewed(&rig);
    run_recover(&mut lease, &RealOps).expect("recover");
    assert!(aside_path(&rig, 1).exists() && aside_path(&rig, 2).exists(), "the cleanup keeps the copies");
}

#[test]
fn s5n_damaged_a_record_over_the_read_cap_is_kept_to_its_last_byte() {
    let rig = Rig::new();
    let mut big = vec![b'{'; BASE_READ_CAP + 1024 * 1024 + 7];
    *big.last_mut().unwrap() = b'z';
    fs::write(rig.base_path(), &big).unwrap();
    assert_eq!(push_over(&rig, 's', over_damaged()), Ok(0));
    assert!(fs::read(aside_path(&rig, 1)).unwrap() == big, "every byte");
}

#[test]
fn s5n_damaged_a_newer_an_unreadable_a_sound_or_a_missing_record_is_never_replaced() {
    let newer = Rig::new();
    adopt_first(&newer, 'a', 1, "st-a");
    let mut file = record_json(&newer);
    file["v"] = json!(2);
    fs::write(newer.base_path(), serde_json::to_vec(&file).unwrap()).unwrap();
    let sound = Rig::new();
    adopt_first(&sound, 'a', 1, "st-a");
    for (label, rig, code) in [("newer", newer, SessionCode::Newer), ("sound", sound, SessionCode::Order), ("missing", ds(1), SessionCode::Order)] {
        let before = untouched(&rig);
        assert_eq!(push_over(&rig, 's', over_damaged()), Err(code), "{label}");
        assert_eq!(pull_with(&rig, 't', json!({ "over": "damaged" })), Err(code), "{label}");
        assert_eq!(untouched(&rig), before, "{label}");
    }
    let rig = Rig::new();
    adopt_first(&rig, 'a', 1, "st-a");
    damage(&rig);
    let before = untouched(&rig);
    rig.sessions.revoke_on_reload();
    let token = rig.open().unwrap().token;
    let mut lease = rig.sessions.lease(token).unwrap();
    let faults = FaultOps::new();
    faults.fail_reads(io::ErrorKind::PermissionDenied);
    assert_eq!(*lease.session_mut().load_base(&faults), BaseState::ReadFailed);
    run_view(&mut lease, &RealOps, 7).expect("a view");
    assert_eq!(run_push_begin(&mut lease, &RealOps, &push_body('s', over_damaged()), 9).map(|r| r.carried), Err(SessionCode::Io));
    let body = pull_body('t', json!({ "over": "damaged" }));
    assert_eq!(run_pull_begin(&mut lease, &RealOps, &body, 9).map(|r| r.packs), Err(SessionCode::Io));
    drop(lease);
    assert_eq!(untouched(&rig), before);
}

/// `RealOps` that fails one step of the write of a set-aside copy.
struct FailAside(&'static str);

impl FailAside {
    fn refuses(&self, step: &str, path: &Path) -> io::Result<()> {
        let aside = path.file_name().is_some_and(|name| name.to_string_lossy().contains("-damaged-"));
        if step == self.0 && aside {
            return Err(io::Error::new(io::ErrorKind::Other, "refused"));
        }
        Ok(())
    }
}

impl FileOps for FailAside {
    fn create_synced(&self, temp: &Path, bytes: &[u8]) -> io::Result<()> {
        RealOps.create_synced(temp, bytes)
    }
    fn create_empty(&self, temp: &Path) -> io::Result<()> {
        self.refuses("create", temp)?;
        RealOps.create_empty(temp)
    }
    fn append(&self, temp: &Path, offset: u64, bytes: &[u8]) -> io::Result<()> {
        self.refuses("append", temp)?;
        RealOps.append(temp, offset, bytes)
    }
    fn sync_file(&self, path: &Path) -> io::Result<()> {
        self.refuses("sync", path)?;
        RealOps.sync_file(path)
    }
    fn rename(&self, from: &Path, to: &Path) -> io::Result<()> {
        RealOps.rename(from, to)
    }
    fn rename_open(&self, file: &std::fs::File, from: &Path, to: &Path) -> io::Result<()> {
        RealOps.rename_open(file, from, to)
    }
    fn sync_dir(&self, dir: &Path) -> io::Result<()> {
        RealOps.sync_dir(dir)
    }
    fn remove(&self, path: &Path) -> io::Result<()> {
        RealOps.remove(path)
    }
    fn sleep_ms(&self, _ms: u64) {}
    fn temp_name(&self) -> String {
        RealOps.temp_name()
    }
}

#[test]
fn s5n_damaged_a_copy_that_fails_changes_nothing() {
    for step in ["create", "append", "sync"] {
        let rig = Rig::new();
        adopt_first(&rig, 'a', 1, "st-a");
        damage(&rig);
        let before = untouched(&rig);
        let mut lease = viewed(&rig);
        let body = push_body('s', over_damaged());
        assert_eq!(run_push_begin(&mut lease, &FailAside(step), &body, 9).map(|r| r.carried), Err(SessionCode::Io), "{step}");
        drop(lease);
        assert_eq!(untouched(&rig), before, "{step}");
    }
}

#[test]
fn s5n_supersedes_a_pull_stores_what_its_commit_named_and_an_empty_list_is_absent() {
    let committing = |supersedes: Option<Vec<String>>| {
        let mut body: Value = serde_json::from_slice(&committing_body("st-after", &['a'], None)).unwrap();
        if let Some(list) = supersedes {
            body["supersedes"] = json!(list);
        }
        serde_json::to_vec(&body).unwrap()
    };
    let named = vec![id('o').as_str().to_owned(), id('p').as_str().to_owned()];
    let rig = ds(4);
    let mut lease = viewed(&rig);
    let before = untouched(&rig);
    for bad in [vec![id('o').as_str().to_owned(); 257], vec!["no".to_owned()]] {
        assert_eq!(run_pull_committing(&mut lease, &RealOps, &committing(Some(bad))), Err(SessionCode::BadRequest));
    }
    assert_eq!(untouched(&rig), before);
    run_pull_committing(&mut lease, &RealOps, &committing(None)).expect("N16");
    assert!(record_json(&rig)["pending"].get("supersedes").is_none(), "none named, no member");
    let plain = fs::read(rig.base_path()).unwrap();
    run_pull_uncommit(&mut lease, &RealOps).expect("N17");
    run_pull_committing(&mut lease, &RealOps, &committing(Some(Vec::new()))).expect("N16");
    assert_eq!(fs::read(rig.base_path()).unwrap(), plain, "an empty list is written as no member");
    run_pull_uncommit(&mut lease, &RealOps).expect("N17");
    run_pull_committing(&mut lease, &RealOps, &committing(Some(named.clone()))).expect("N16");
    assert_eq!(record(&rig).pending.unwrap().supersedes, Some(named.clone()));
    run_pull_uncommit(&mut lease, &RealOps).expect("N17");
    assert_eq!(record(&rig).pending.unwrap().supersedes, None, "uncommit clears it");
    run_pull_committing(&mut lease, &RealOps, &committing(Some(named.clone()))).expect("N16");
    run_pull_landed(&mut lease, &RealOps, b"{}").expect("N18");
    run_pull_advance(&mut lease, &RealOps, &table_bytes()).expect("N21");
    assert_eq!(record(&rig).base.unwrap().supersedes, named);

    let rig = ds(18);
    assert!(record_json(&rig)["base"].get("supersedes").is_none(), "none named, no member");
}

#[test]
fn a_pull_begin_beside_a_root_with_an_unknown_feature_name_is_newer_and_writes_nothing() {
    let rig = Rig::new();
    b_pushed_t_on_a(&rig);
    let mut later: Value = serde_json::from_slice(&rjson(&snap('n'), None, &[], "m-n")).unwrap();
    later["manifest"]["req"] = json!(["a-later-feature"]);
    plant_root(&rig, &viewed(&rig), 'n', &serde_json::to_vec(&later).unwrap());
    let before = fs::read(rig.base_path()).unwrap();
    let mut lease = viewed(&rig);
    assert_eq!(run_pull_begin(&mut lease, &RealOps, &begin_body('t'), 6).map(|_| ()), Err(SessionCode::Newer));
    assert!(lease.session().writes_stopped());
    assert_eq!(fs::read(rig.base_path()).unwrap(), before);
}
