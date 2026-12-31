//! Rows of the object-writing half of a push: S3-ORDER (pack part), S3-HASH, S3-RESUME,
//! the Rust re-seal of S3-HASHALL and S3-RESEAL1, S3-POLICY at the push level and the asset
//! reads that refuse unsafe paths. `cargo test --lib sync_folder::tests_push` selects them.
//! The generic rows run on `MemSink` with a recording pending log; the session rows run on a
//! real folder through the desktop sink and the base record. Synthetic data only.

use std::cell::{Cell, RefCell};
use std::fs;
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::sync::Arc;

use base64::Engine as _;
use serde_json::json;
use tauri::ipc::InvokeBody;

use super::base::{base_file_name, table_check_of, table_file_name, BaseFile, BaseState, PullPre, PullTarget};
use super::envelope::{Entry, ObjKeys, KIND_ROOT, WRITE_CHUNK};
use super::ids::{oid_of, root_id32, Id32};
use super::pack::{open_index, read_object, PackWriter};
use super::policy::{PackClass, PACK_CAP};
use super::push::{
    encode_puts, next_phase, run_base_read, BASE_READ_DAMAGED, BASE_READ_MISSING, BASE_READ_OK, open_asset_file, parse_asset_reqs, parse_object_frames, parse_root_body, preconditions, run_advance,
    run_begin, run_flush_pack, run_hash_assets, run_obj_close, run_obj_open, run_obj_write, run_prepare, run_publish_root,
    run_push_begin, run_put_assets, run_put_objects, run_recover, run_repair_begin, run_repair_end, run_verify, run_verify_with, spread,
    verify_run, AssetEnv, AssetReq, BaseLog, BeginReply, BeginSpec, Cmd, ObjFrame, PendingLog, Phase, PushCtx, PushMachine, RootBody,
    RootLinks, VerifyOutcome, PUT_CHANGED, PUT_INTERNAL, PUT_MISMATCH, PUT_OK, PUT_RETURNED, PUT_TOO_LARGE, PUT_UNREADABLE,
    VERIFY_FULL_LIMIT, WHOLE_OPEN_LIMIT,
};
use super::session::{Lease, SessionCode, SessionState};
use super::sink::{Id26, ObjName, SyncSink, Tag8};
use super::sink_desktop::DesktopSink;
use super::sync_body;
use super::test_mem_sink::MemSink;
use super::test_util::{full_root_body, Scratch};
use super::tests_envelope::{folder_id, keys, plain_of, seal_self, Keys};
use super::tests_pull::{make_link, over_pull, pulled_over_part, push_body, viewed};
use super::tests_session::{id, Rig};
use super::view::{build_view, run_need, run_view, BadSet, RootState, ViewCache};
use crate::durable_write::RealOps;

fn snap(c: char) -> Id26 {
    id(c)
}

fn begin_run(lease: &mut Lease<'_>, snap: &str, now: u64) -> BeginReply {
    run_view(lease, &RealOps, 1).expect("a view");
    run_begin(lease, &RealOps, snap, None, now).expect("begin")
}

// ---------------------------------------------------------------- the generic harness

/// A pending log that records what the sink held when each call came.
struct Log {
    sink: Arc<MemSink>,
    ops: Vec<String>,
    packs: Vec<Id26>,
    fail_add: bool,
    /// The roots this PC found failing verification.
    failed: Vec<String>,
}

impl Log {
    fn roots(&self) -> usize {
        self.sink.names().iter().filter(|name| matches!(name, ObjName::Root(_))).count()
    }
}

impl PendingLog for Log {
    fn begin(&mut self, snap: &Id26, _spec: BeginSpec, _started_at: u64) -> Result<usize, SessionCode> {
        self.ops.push(format!("begin:{}:files={}", snap.as_str(), self.sink.names().len()));
        Ok(self.packs.len())
    }

    fn add_pack(&mut self, pack: &Id26) -> Result<(), SessionCode> {
        if self.fail_add {
            return Err(SessionCode::Io);
        }
        let rtp = self.sink.get(&ObjName::Pack(pack.clone())).is_some();
        let rti = self.sink.get(&ObjName::PackIndex(pack.clone())).is_some();
        self.ops.push(format!("pack:rtp={rtp}:rti={rti}"));
        self.packs.push(pack.clone());
        Ok(())
    }

    fn prepare(&mut self, _table: &[u8], _base_state: Option<&str>) -> Result<u64, SessionCode> {
        self.ops.push(format!("prepare:packs={}:roots={}", self.packs.len(), self.roots()));
        Ok(1)
    }

    fn verify_failed(&mut self) -> Result<Vec<String>, SessionCode> {
        Ok(self.failed.clone())
    }

    fn advance(&mut self, _snap: &Id26, _links: &RootLinks) -> Result<(), SessionCode> {
        self.ops.push(format!("advance:roots={}", self.roots()));
        Ok(())
    }

    fn repair_table(&mut self, table: &[u8]) -> Result<(), SessionCode> {
        self.ops.push(format!("repair-table:{}", table.len()));
        Ok(())
    }
}

struct Harness {
    sink: Arc<MemSink>,
    ks: Keys,
    log: Log,
    machine: PushMachine<MemSink>,
    revoked: Cell<bool>,
}

impl Harness {
    fn new() -> Harness {
        let sink = Arc::new(MemSink::new());
        Harness {
            log: Log { sink: Arc::clone(&sink), ops: Vec::new(), packs: Vec::new(), fail_add: false, failed: Vec::new() },
            sink,
            ks: keys(),
            machine: PushMachine::new(),
            revoked: Cell::new(false),
        }
    }

    fn oid(&self, kind: u8, plain: &[u8]) -> Id32 {
        oid_of(self.ks.obj().id, kind, plain)
    }

    fn with<R>(&mut self, work: impl FnOnce(&mut PushMachine<MemSink>, &mut PushCtx<'_, MemSink>) -> R) -> R {
        let Harness { sink, ks, log, machine, revoked } = self;
        let flag = || revoked.get();
        let mut cx = PushCtx { sink, keys: ks.obj(), log, revoked: &flag };
        work(machine, &mut cx)
    }

    fn begin(&mut self, c: char) {
        self.with(|m, cx| m.begin(cx, snap(c), None, 1)).expect("begin");
    }

    fn put(&mut self, kind: u8, plain: &[u8]) -> Result<Vec<(u8, Id32)>, SessionCode> {
        let oid = self.oid(kind, plain);
        self.put_declared(kind, oid, plain)
    }

    fn put_declared(&mut self, kind: u8, oid: Id32, plain: &[u8]) -> Result<Vec<(u8, Id32)>, SessionCode> {
        let frames = [ObjFrame { kind, oid, plain }];
        let results = self.with(|m, cx| m.put_objects(cx, &frames))?;
        Ok(results.into_iter().map(|r| (r.status, r.oid)).collect())
    }

    fn flush(&mut self) -> Result<(), SessionCode> {
        self.with(|m, cx| m.flush_pack(cx))
    }

    /// The entries of every published pack, in publish order.
    fn published(&self) -> Vec<Vec<(u8, Id32)>> {
        let k = self.ks.obj();
        self.machine
            .published()
            .iter()
            .map(|pack| {
                let bytes = self.sink.get(&ObjName::PackIndex(pack.clone())).expect("the index");
                let index = open_index(&k, pack, &bytes).expect("a complete pair");
                index.entries.iter().map(|e| (e.kind, e.oid)).collect()
            })
            .collect()
    }
}

fn ok_of(oid: Id32) -> Vec<(u8, Id32)> {
    vec![(PUT_OK, oid)]
}

// ---------------------------------------------------------------- the state machine

#[test]
fn the_phase_table_answers_order_for_everything_out_of_sequence() {
    use Phase::*;
    let all = [Idle, Begun, Packs, Prepared, Published, Verified, Advanced, Repair, Failed];
    for phase in all {
        let begin_ok = matches!(phase, Idle | Begun | Packs | Advanced | Failed);
        assert_eq!(next_phase(phase, Cmd::Begin), if begin_ok { Ok(Begun) } else { Err(SessionCode::Order) }, "{phase:?}");
        let put = next_phase(phase, Cmd::Put);
        match phase {
            Begun | Packs => assert_eq!(put, Ok(Packs)),
            Repair => assert_eq!(put, Ok(Repair)),
            _ => assert_eq!(put, Err(SessionCode::Order), "put in {phase:?}"),
        }
        let hash_ok = matches!(phase, Idle | Begun | Packs | Advanced | Repair | Failed);
        assert_eq!(next_phase(phase, Cmd::Hash).is_ok(), hash_ok, "hash in {phase:?}");
        let expected = |cmd: Cmd| match (cmd, phase) {
            (Cmd::Prepare, Begun | Packs | Prepared) => Ok(Prepared),
            (Cmd::Publish, Prepared) => Ok(Published),
            (Cmd::Verify, Published) => Ok(Verified),
            (Cmd::Advance, Verified) => Ok(Advanced),
            (Cmd::RepairBegin, Idle | Advanced | Failed) => Ok(Repair),
            (Cmd::RepairEnd, Repair) => Ok(Idle),
            _ => Err(SessionCode::Order),
        };
        for later in [Cmd::Prepare, Cmd::Publish, Cmd::Verify, Cmd::Advance, Cmd::RepairBegin, Cmd::RepairEnd] {
            assert_eq!(next_phase(phase, later), expected(later), "{later:?} in {phase:?}");
        }
    }
}

#[test]
fn a_put_before_begin_and_a_stray_stream_step_are_order() {
    let mut h = Harness::new();
    assert_eq!(h.put(1, b"x"), Err(SessionCode::Order));
    h.begin('a');
    assert_eq!(h.with(|m, _| m.obj_write(b"x")), Err(SessionCode::Order));
    assert_eq!(h.with(|m, _| m.obj_close()), Err(SessionCode::Order));
    assert!(h.sink.log().is_empty(), "nothing was written");
}

#[test]
fn a_failed_push_is_sticky_until_the_next_begin() {
    let mut h = Harness::new();
    h.begin('a');
    h.log.fail_add = true;
    h.put(1, &plain_of(10, 1)).unwrap();
    // The class change closes the leaf pack; naming it fails.
    assert_eq!(h.put(3, &plain_of(10, 2)), Err(SessionCode::Io));
    assert_eq!(h.machine.phase(), Phase::Failed);
    assert!(!h.machine.pack_open());
    assert_eq!(h.put(1, b"y"), Err(SessionCode::Order));
    assert_eq!(h.flush(), Ok(()));
    h.log.fail_add = false;
    h.begin('b');
    assert_eq!(h.machine.phase(), Phase::Begun);
    assert_eq!(h.put(1, &plain_of(10, 3)).unwrap().len(), 1);
}

#[test]
fn classes_arrive_leaf_side_asset_tree_and_a_lower_class_after_a_higher_is_order() {
    let mut h = Harness::new();
    h.begin('a');
    for kind in [1u8, 5, 3, 2] {
        assert_eq!(h.put(kind, &plain_of(10, kind)).unwrap()[0].0, PUT_OK, "kind {kind}");
    }
    h.flush().unwrap();
    assert_eq!(h.machine.published().len(), 4, "a pack per class");
    assert_eq!(h.put(1, &plain_of(10, 9)), Err(SessionCode::Order));
    assert_eq!(h.put(4, &plain_of(10, 9)), Err(SessionCode::Order), "an inlay is asset class");
    assert_eq!(PackClass::of_kind(4), Some(PackClass::Asset));
}

// ---------------------------------------------------------------- S3-ORDER (pack part)

#[test]
fn s3_order_pending_is_durable_before_the_first_pack_and_the_pack_id_follows_the_pair() {
    let mut h = Harness::new();
    h.begin('a');
    h.put(1, &plain_of(10, 1)).unwrap();
    h.put(3, &plain_of(10, 2)).unwrap();
    h.flush().unwrap();
    assert_eq!(
        h.log.ops,
        vec![
            "begin:aaaaaaaaaaaaaaaaaaaaaaaaaa:files=0".to_owned(),
            "pack:rtp=true:rti=true".to_owned(),
            "pack:rtp=true:rti=true".to_owned(),
        ],
        "pending first, then each pack id only after its `.rtp` and `.rti` exist"
    );
    // Per pair two publishes (the `.rtp`, then the `.rti`); the next pack starts after both.
    let log = h.sink.log();
    let at = |what: &str| -> Vec<usize> { log.iter().enumerate().filter(|(_, l)| *l == what).map(|(i, _)| i).collect() };
    let (publishes, creates) = (at("publish"), at("create"));
    assert_eq!(publishes.len(), 4, "{log:?}");
    assert!(creates[2] > publishes[1], "the next pack waits for the first pair: {log:?}");
}

#[test]
fn a_begin_that_cannot_write_pending_leaves_the_machine_where_it_was() {
    struct Refuse;
    impl PendingLog for Refuse {
        fn begin(&mut self, _: &Id26, _: BeginSpec, _: u64) -> Result<usize, SessionCode> {
            Err(SessionCode::Io)
        }
        fn add_pack(&mut self, _: &Id26) -> Result<(), SessionCode> {
            Ok(())
        }
    }
    let sink = Arc::new(MemSink::new());
    let ks = keys();
    let mut machine = PushMachine::<MemSink>::new();
    let mut log = Refuse;
    let mut cx = PushCtx { sink: &sink, keys: ks.obj(), log: &mut log, revoked: &|| false };
    assert_eq!(machine.begin(&mut cx, snap('a'), None, 1), Err(SessionCode::Io));
    assert_eq!(machine.phase(), Phase::Idle);
    assert!(machine.snap().is_none());
}

// ---------------------------------------------------------------- S3-HASH

#[test]
fn s3_hash_a_leaf_whose_plaintext_does_not_match_its_oid_is_cut_out_and_answered() {
    let mut h = Harness::new();
    h.begin('a');
    let good = plain_of(100, 1);
    let bad = plain_of(100, 2);
    // The pack takes what is right and cuts out what is not, in class order.
    assert_eq!(h.put(1, &good).unwrap(), ok_of(h.oid(1, &good)));
    let wrong = h.oid(1, &bad);
    assert_eq!(h.put_declared(1, wrong, &good).unwrap(), vec![(PUT_MISMATCH, wrong)], "a leaf: the page rebuilds it");
    let side_wrong = h.oid(5, &bad);
    assert_eq!(h.put_declared(5, side_wrong, &good).unwrap(), vec![(PUT_MISMATCH, side_wrong)]);
    let tree_wrong = h.oid(2, &bad);
    assert_eq!(h.put_declared(2, tree_wrong, &good).unwrap(), vec![(PUT_INTERNAL, tree_wrong)], "an in-memory kind: a bug");
    h.flush().unwrap();
    let packs = h.published();
    let leaf_pack: Vec<Id32> = packs.iter().flatten().filter(|(k, _)| *k == 1).map(|(_, oid)| *oid).collect();
    assert_eq!(leaf_pack, vec![h.oid(1, &good)], "only the matching object is stored");
    assert!(!packs.iter().flatten().any(|(_, oid)| *oid == wrong || *oid == tree_wrong || *oid == side_wrong));
}

#[test]
fn a_stored_object_reads_back_to_the_bytes_that_were_put() {
    let mut h = Harness::new();
    h.begin('a');
    let plain = plain_of(2 * WRITE_CHUNK as usize + 17, 4);
    h.put(1, &plain).unwrap();
    h.flush().unwrap();
    let pack = h.machine.published()[0].clone();
    let k = h.ks.obj();
    let bytes = h.sink.get(&ObjName::PackIndex(pack.clone())).unwrap();
    let index = open_index(&k, &pack, &bytes).unwrap();
    let opened = read_object(&*h.sink, &k, &pack, &index.entries[0]).unwrap();
    assert_eq!(opened.as_slice(), plain.as_slice());
}

// ---------------------------------------------------------------- the writer policy

#[test]
fn an_over_target_object_is_alone_in_its_pack_and_small_ones_never_join_it() {
    let mut h = Harness::new();
    h.begin('a');
    let small = |seed| plain_of(100, seed);
    let big = plain_of(16 * 1024 * 1024 + 1, 7);
    h.put(1, &small(1)).unwrap();
    h.put(1, &small(2)).unwrap();
    h.put(1, &big).unwrap();
    h.put(1, &small(3)).unwrap();
    h.flush().unwrap();
    let sizes: Vec<usize> = h.published().iter().map(Vec::len).collect();
    assert_eq!(sizes, vec![2, 1, 1], "two small, the big one alone, the last small one in a pack of its own");
}

#[test]
fn an_object_no_pack_can_hold_is_too_large_and_opens_nothing() {
    let mut h = Harness::new();
    h.begin('a');
    let oid = h.oid(3, b"x");
    let answer = h.with(|m, cx| m.obj_open(cx, 3, oid, PACK_CAP)).unwrap();
    assert_eq!(answer.iter().map(|r| r.status).collect::<Vec<_>>(), vec![PUT_TOO_LARGE]);
    assert!(!h.machine.pack_open());
    assert!(h.sink.log().is_empty(), "no temp was created");
}

// ---------------------------------------------------------------- abandoned packs

#[test]
fn an_abandoned_pack_returns_its_objects_to_be_sent_again() {
    let mut h = Harness::new();
    h.begin('a');
    let (a, b) = (plain_of(100, 1), plain_of(100, 2));
    h.put(1, &a).unwrap();
    h.sink.refuse_truncate(true);
    h.sink.fail_append_in(1);
    let answer = h.put(1, &b).unwrap();
    let (oa, ob) = (h.oid(1, &a), h.oid(1, &b));
    assert_eq!(answer, vec![(PUT_RETURNED, oa), (PUT_RETURNED, ob)], "every object the temp held, the failed one included");
    assert!(!h.machine.pack_open());
    h.sink.refuse_truncate(false);
    assert_eq!(h.put(1, &a).unwrap(), ok_of(oa));
    assert_eq!(h.put(1, &b).unwrap(), ok_of(ob));
    h.flush().unwrap();
    let packs = h.published();
    assert_eq!(packs.len(), 1);
    assert_eq!(packs[0].iter().map(|(_, o)| *o).collect::<Vec<_>>(), vec![oa, ob]);
}

#[test]
fn a_write_the_sink_refuses_but_can_cut_back_fails_the_push() {
    let mut h = Harness::new();
    h.begin('a');
    h.sink.fail_append_in(1);
    assert_eq!(h.put(1, &plain_of(10, 1)), Err(SessionCode::Io));
    assert_eq!(h.machine.phase(), Phase::Failed);
}

// ---------------------------------------------------------------- streamed objects

#[test]
fn a_streamed_object_equals_the_whole_buffer_object() {
    let mut h = Harness::new();
    h.begin('a');
    let plain = plain_of(3 * WRITE_CHUNK as usize + 11, 6);
    let oid = h.oid(1, &plain);
    assert_eq!(h.with(|m, cx| m.obj_open(cx, 1, oid, plain.len() as u64)).unwrap(), vec![]);
    for piece in plain.chunks(300_000) {
        assert_eq!(h.with(|m, _| m.obj_write(piece)).unwrap(), vec![]);
    }
    let closed = h.with(|m, _| m.obj_close()).unwrap();
    assert_eq!(closed.iter().map(|r| (r.status, r.oid)).collect::<Vec<_>>(), ok_of(oid));
    h.flush().unwrap();
    let pack = h.machine.published()[0].clone();
    let k = h.ks.obj();
    let index = open_index(&k, &pack, &h.sink.get(&ObjName::PackIndex(pack.clone())).unwrap()).unwrap();
    assert_eq!(index.entries[0].plain_len, plain.len() as u64);
    let opened = read_object(&*h.sink, &k, &pack, &index.entries[0]).unwrap();
    assert_eq!(opened.as_slice(), plain.as_slice());
}

#[test]
fn a_streamed_object_that_does_not_hash_to_its_oid_is_answered_at_close_and_the_pack_goes_on() {
    let mut h = Harness::new();
    h.begin('a');
    let plain = plain_of(2000, 1);
    let wrong = h.oid(1, &plain_of(2000, 2));
    h.with(|m, cx| m.obj_open(cx, 1, wrong, plain.len() as u64)).unwrap();
    h.with(|m, _| m.obj_write(&plain)).unwrap();
    let closed = h.with(|m, _| m.obj_close()).unwrap();
    assert_eq!(closed.iter().map(|r| (r.status, r.oid)).collect::<Vec<_>>(), vec![(PUT_MISMATCH, wrong)]);
    assert_eq!(h.put(1, &plain).unwrap(), ok_of(h.oid(1, &plain)));
    // Another object while one is open is out of order.
    let oid = h.oid(1, b"s");
    h.with(|m, cx| m.obj_open(cx, 1, oid, 1)).unwrap();
    assert_eq!(h.put(1, b"q"), Err(SessionCode::Order));
    assert_eq!(h.with(|m, cx| m.obj_open(cx, 1, oid, 1)), Err(SessionCode::Order));
}

#[test]
fn a_revoked_session_ends_a_call_before_the_next_object() {
    let mut h = Harness::new();
    h.begin('a');
    h.revoked.set(true);
    assert_eq!(h.put(1, &plain_of(10, 1)), Err(SessionCode::SessionGone));
    assert!(h.sink.log().is_empty(), "no object was sealed after the reload");
}

#[test]
fn a_pack_written_in_repair_mode_is_not_named_in_pending() {
    let mut h = Harness::new();
    h.machine.enter_repair();
    h.put(1, &plain_of(10, 1)).unwrap();
    h.flush().unwrap();
    assert_eq!(h.machine.published().len(), 1);
    assert!(h.log.ops.is_empty() && h.log.packs.is_empty(), "repair keeps no pending state");
    assert_eq!(h.machine.phase(), Phase::Repair);
}

// ---------------------------------------------------------------- the wire

#[test]
fn a_malformed_body_is_refused_whole() {
    let mut frame = vec![1u8];
    frame.extend_from_slice(&[7u8; 32]);
    frame.extend_from_slice(&3u64.to_le_bytes());
    frame.extend_from_slice(b"abc");
    assert_eq!(parse_object_frames(&frame).unwrap().len(), 1);
    assert_eq!(parse_object_frames(&frame[..frame.len() - 1]).err(), Some(SessionCode::BadRequest), "a short plaintext");
    let mut extra = frame.clone();
    extra.push(0);
    assert_eq!(parse_object_frames(&extra).err(), Some(SessionCode::BadRequest), "a trailing byte");
    let mut kind = frame.clone();
    kind[0] = 0;
    assert_eq!(parse_object_frames(&kind).err(), Some(SessionCode::BadRequest), "a kind no pack holds");
    kind[0] = 9;
    assert_eq!(parse_object_frames(&kind).err(), Some(SessionCode::BadRequest), "the index kind is not an object");
    let mut huge = frame.clone();
    huge[33..41].copy_from_slice(&u64::MAX.to_le_bytes());
    assert_eq!(parse_object_frames(&huge).err(), Some(SessionCode::BadRequest));
    assert_eq!(parse_asset_reqs(&[2u8; 40]).err(), Some(SessionCode::BadRequest), "an unknown mode");
    assert_eq!(parse_asset_reqs(&[0u8; 5]).err(), Some(SessionCode::BadRequest), "a short head");
    assert_eq!(encode_puts(&[]), Vec::<u8>::new());
}

// ---------------------------------------------------------------- assets from app data

/// An app data directory with `assets/` and the counters of every open.
struct AssetRig {
    _scratch: Scratch,
    base: PathBuf,
    opens: RefCell<Vec<PathBuf>>,
    /// The 1-based open that changes the file first, and every later one when `always`.
    change_at: Cell<usize>,
    always: Cell<bool>,
    changed: Cell<u8>,
}

impl AssetRig {
    fn new() -> AssetRig {
        let scratch = Scratch::new();
        let base = scratch.path().join("data");
        fs::create_dir_all(base.join("assets")).unwrap();
        AssetRig {
            _scratch: scratch,
            base,
            opens: RefCell::new(Vec::new()),
            change_at: Cell::new(usize::MAX),
            always: Cell::new(false),
            changed: Cell::new(0),
        }
    }

    fn write(&self, name: &str, bytes: &[u8]) {
        fs::write(self.base.join("assets").join(name), bytes).unwrap();
    }

    fn open(&self, path: &Path) -> io::Result<(Box<dyn Read>, u64)> {
        let n = self.opens.borrow().len() + 1;
        self.opens.borrow_mut().push(path.to_path_buf());
        if n == self.change_at.get() || (self.always.get() && n >= self.change_at.get()) {
            let seed = self.changed.get().wrapping_add(100);
            self.changed.set(seed.wrapping_add(1));
            fs::write(path, plain_of(500, seed)).unwrap();
        }
        open_asset_file(path)
    }

    fn opens(&self) -> usize {
        self.opens.borrow().len()
    }
}

fn req(literal: bool, oid: Id32, key: &str) -> AssetReq {
    AssetReq { literal, oid, key: key.to_owned() }
}

impl Harness {
    fn put_assets(&mut self, rig: &AssetRig, reqs: &[AssetReq]) -> Result<Vec<(u8, Id32)>, SessionCode> {
        let open = |p: &Path| rig.open(p);
        let env = AssetEnv { base: &rig.base, open: &open, windows: false };
        let out = self.with(|m, cx| m.put_assets(cx, &env, reqs))?;
        Ok(out.into_iter().map(|r| (r.result.status, r.result.oid)).collect())
    }

    /// The answers of a put with the request each one names.
    fn put_assets_owned(&mut self, rig: &AssetRig, reqs: &[AssetReq]) -> Result<Vec<(u32, u8, Id32)>, SessionCode> {
        let open = |p: &Path| rig.open(p);
        let env = AssetEnv { base: &rig.base, open: &open, windows: false };
        let out = self.with(|m, cx| m.put_assets(cx, &env, reqs))?;
        Ok(out.into_iter().map(|r| (r.owner, r.result.status, r.result.oid)).collect())
    }

    fn hash_assets(&mut self, rig: &AssetRig, reqs: &[AssetReq]) -> Result<Vec<(u8, Id32, u64)>, SessionCode> {
        let open = |p: &Path| rig.open(p);
        let env = AssetEnv { base: &rig.base, open: &open, windows: false };
        let out = self.with(|m, cx| m.hash_assets(cx, &env, reqs))?;
        Ok(out.into_iter().map(|r| (r.status, r.oid, r.size)).collect())
    }
}

#[test]
fn a_hash_named_asset_is_not_read_to_hash_and_a_literal_one_is() {
    let rig = AssetRig::new();
    rig.write("lit.bin", &plain_of(300, 1));
    let mut h = Harness::new();
    let named = h.oid(3, b"the-name");
    let out = h.hash_assets(&rig, &[req(false, named, "assets/named.png"), req(true, Id32([0; 32]), "assets/lit.bin")]).unwrap();
    assert_eq!(out[0], (PUT_OK, named, 0));
    assert_eq!(out[1], (PUT_OK, h.oid(3, &plain_of(300, 1)), 300));
    assert_eq!(rig.opens(), 1, "only the literal asset was opened");
    let gone = h.hash_assets(&rig, &[req(true, Id32([0; 32]), "assets/absent.bin")]).unwrap();
    assert_eq!(gone[0].0, PUT_UNREADABLE);
}

#[test]
fn s3_hash_a_hash_named_asset_whose_bytes_do_not_match_its_name_is_unreadable_and_not_stored() {
    let rig = AssetRig::new();
    let bytes = plain_of(400, 1);
    rig.write("named.png", &bytes);
    let mut h = Harness::new();
    h.begin('a');
    let rightful = h.oid(3, &bytes);
    let corrupt = h.oid(3, &plain_of(400, 2));
    assert_eq!(h.put_assets(&rig, &[req(false, corrupt, "assets/named.png")]).unwrap(), vec![(PUT_UNREADABLE, corrupt)]);
    assert_eq!(rig.opens(), 1, "no re-seal for a hash-named asset");
    assert_eq!(h.put_assets(&rig, &[req(false, rightful, "assets/named.png")]).unwrap(), ok_of(rightful));
    h.flush().unwrap();
    let stored: Vec<Id32> = h.published().iter().flatten().map(|(_, o)| *o).collect();
    assert_eq!(stored, vec![rightful]);
}

#[test]
fn asset_reads_refuse_unsafe_paths_without_opening_anything() {
    let rig = AssetRig::new();
    let mut h = Harness::new();
    h.begin('a');
    let oid = h.oid(3, b"x");
    let keys = [
        "",
        "/etc/passwd",
        "C:/x",
        "assets/../secret",
        "assets/a/../../secret",
        "assets/./a",
        "assets//a",
        "assets/..",
        "assets/...",
        "assets/ ",
        "blocks/a",
        "assets",
        "assets/a\0b",
    ];
    for key in keys {
        let one = [req(true, oid, key)];
        assert_eq!(h.put_assets(&rig, &one).unwrap(), vec![(PUT_UNREADABLE, oid)], "put {key:?}");
        assert_eq!(h.hash_assets(&rig, &one).unwrap()[0].0, PUT_UNREADABLE, "hash {key:?}");
    }
    assert_eq!(rig.opens(), 0, "an unsafe key never reaches the file system");
    // Where `\` is a separator it climbs out like `/` does.
    let open = |p: &Path| rig.open(p);
    let env = AssetEnv { base: &rig.base, open: &open, windows: true };
    let out = h.with(|m, cx| m.put_assets(cx, &env, &[req(true, oid, "assets\\..\\x"), req(true, oid, "assets/a:b")])).unwrap();
    assert!(out.iter().all(|r| r.result.status == PUT_UNREADABLE));
    assert_eq!(rig.opens(), 0);
}

#[test]
fn a_directory_or_a_missing_file_is_unreadable() {
    let rig = AssetRig::new();
    fs::create_dir_all(rig.base.join("assets").join("dir")).unwrap();
    let mut h = Harness::new();
    h.begin('a');
    let oid = h.oid(3, b"x");
    let out = h.put_assets(&rig, &[req(true, oid, "assets/dir"), req(true, oid, "assets/none")]).unwrap();
    assert!(out.iter().all(|(s, _)| *s == PUT_UNREADABLE));
}

#[test]
fn s3_hashall_a_literal_asset_changed_once_between_hash_and_seal_is_resealed_under_its_new_oid() {
    let rig = AssetRig::new();
    rig.write("lit.bin", &plain_of(300, 1));
    let mut h = Harness::new();
    h.begin('a');
    let hashed = h.hash_assets(&rig, &[req(true, Id32([0; 32]), "assets/lit.bin")]).unwrap()[0].1;
    assert_eq!(rig.opens(), 1);
    rig.change_at.set(2);
    let out = h.put_assets(&rig, &[req(true, hashed, "assets/lit.bin")]).unwrap();
    let now = fs::read(rig.base.join("assets").join("lit.bin")).unwrap();
    assert_eq!(out, ok_of(h.oid(3, &now)), "the answer names the oid that was sealed");
    assert_ne!(out[0].1, hashed);
    assert_eq!(rig.opens(), 1 + 3, "seal, hash, seal");
    h.flush().unwrap();
    let stored: Vec<Id32> = h.published().iter().flatten().map(|(_, o)| *o).collect();
    assert_eq!(stored, vec![out[0].1], "only the new oid is stored");
}

#[test]
fn s3_reseal1_a_source_that_changes_on_every_read_is_sealed_exactly_twice_then_changed() {
    let rig = AssetRig::new();
    rig.write("lit.bin", &plain_of(300, 1));
    let mut h = Harness::new();
    h.begin('a');
    let hashed = h.hash_assets(&rig, &[req(true, Id32([0; 32]), "assets/lit.bin")]).unwrap()[0].1;
    let before = rig.opens();
    rig.change_at.set(before + 1);
    rig.always.set(true);
    let out = h.put_assets(&rig, &[req(true, hashed, "assets/lit.bin")]).unwrap();
    assert_eq!(out, vec![(PUT_CHANGED, hashed)]);
    assert_eq!(rig.opens() - before, 3, "seal, hash, seal and then stop");
    h.flush().unwrap();
    assert!(h.machine.published().is_empty(), "nothing of the asset was stored");
    assert!(h.sink.names().iter().all(|n| !matches!(n, ObjName::Pack(_))));
}

#[test]
fn s3_owner_an_abandoned_pack_answers_its_held_objects_unowned_and_the_request_itself_last() {
    let rig = AssetRig::new();
    let mut h = Harness::new();
    h.begin('a');
    let mut reqs = Vec::new();
    for (name, seed) in [("a.bin", 1u8), ("b.bin", 2), ("c.bin", 3), ("d.bin", 4)] {
        let bytes = plain_of(300, seed);
        rig.write(name, &bytes);
        reqs.push(req(false, h.oid(3, &bytes), &format!("assets/{name}")));
    }
    let (oa, ob, oc, od) = (reqs[0].oid, reqs[1].oid, reqs[2].oid, reqs[3].oid);
    let held = u32::MAX;
    assert_eq!(h.put_assets_owned(&rig, &reqs[..2]).unwrap(), vec![(0, PUT_OK, oa), (1, PUT_OK, ob)]);
    h.sink.refuse_truncate(true);
    h.sink.fail_append_in(1);
    let out = h.put_assets_owned(&rig, &reqs[2..]).unwrap();
    assert_eq!(
        out,
        vec![(held, PUT_RETURNED, oa), (held, PUT_RETURNED, ob), (0, PUT_RETURNED, oc), (1, PUT_OK, od)],
        "the held objects name no request, the failed request names itself last, the next request is answered after it"
    );
}

#[test]
fn s3_owner_every_request_of_a_call_is_named_by_exactly_one_answer() {
    let rig = AssetRig::new();
    rig.write("lit.bin", &plain_of(300, 1));
    let mut h = Harness::new();
    h.begin('a');
    let hashed = h.hash_assets(&rig, &[req(true, Id32([0; 32]), "assets/lit.bin")]).unwrap()[0].1;
    rig.change_at.set(rig.opens() + 1);
    let named = plain_of(200, 9);
    rig.write("n.bin", &named);
    let reqs = [req(true, hashed, "assets/lit.bin"), req(false, h.oid(3, &named), "assets/n.bin")];
    let owners: Vec<u32> = h.put_assets_owned(&rig, &reqs).unwrap().into_iter().map(|(owner, _, _)| owner).collect();
    assert_eq!(owners, vec![0, 1]);
}

#[test]
fn s3_ref_a_second_request_for_an_oid_the_open_pack_holds_answers_ok_under_it_without_its_bytes_being_checked() {
    let rig = AssetRig::new();
    let first = plain_of(300, 1);
    rig.write("a.bin", &first);
    // A literal file whose bytes are not those of the oid it is asked under.
    rig.write("b.bin", &plain_of(300, 2));
    let mut h = Harness::new();
    h.begin('a');
    let oid = h.oid(3, &first);
    let out = h.put_assets_owned(&rig, &[req(false, oid, "assets/a.bin"), req(true, oid, "assets/b.bin")]).unwrap();
    assert_eq!(out, vec![(0, PUT_OK, oid), (1, PUT_OK, oid)], "a repeated oid is content the pack already holds: ok, owner-tagged, never a mismatch");
    h.flush().unwrap();
    let stored: Vec<Id32> = h.published().iter().flatten().map(|(_, o)| *o).collect();
    assert_eq!(stored, vec![oid], "the pack holds the oid once");
}

// ---------------------------------------------------------------- the session

fn frame(kind: u8, oid: Id32, plain: &[u8]) -> Vec<u8> {
    let mut out = vec![kind];
    out.extend_from_slice(oid.as_bytes());
    out.extend_from_slice(&(plain.len() as u64).to_le_bytes());
    out.extend_from_slice(plain);
    out
}

fn session_oid(lease: &super::session::Lease<'_>, kind: u8, plain: &[u8]) -> Id32 {
    let keys = lease.session().keys();
    oid_of(keys.id().expect("live keys"), kind, plain)
}

fn put_one(lease: &mut super::session::Lease<'_>, kind: u8, plain: &[u8]) -> Result<Vec<u8>, SessionCode> {
    let oid = session_oid(lease, kind, plain);
    run_put_objects(lease, &RealOps, &frame(kind, oid, plain))
}

fn pending_of(rig: &Rig) -> (String, Vec<String>) {
    match rig.base_store().read(&RealOps) {
        BaseState::Ok(file) => {
            let pending = file.pending.expect("a pending push");
            (pending.snap_id.unwrap_or_default(), pending.packs)
        }
        other => panic!("{other:?}"),
    }
}

fn listed_packs(rig: &Rig) -> usize {
    let sink = super::sink_desktop::DesktopSink::open(&rig.folder_dir, super::sink::Tag8::parse("0123abcd").unwrap()).unwrap();
    let listing = sink.list().unwrap();
    listing.valid.iter().filter(|(name, _)| matches!(name, ObjName::Pack(_))).count()
}

#[test]
fn the_session_begin_writes_pending_before_any_pack_exists() {
    let rig = Rig::new();
    let token = rig.open().unwrap().token;
    let mut lease = rig.sessions.lease(token).unwrap();
    assert_eq!(begin_run(&mut lease, snap('a').as_str(), 5).carried, 0);
    assert_eq!(pending_of(&rig), (snap('a').as_str().to_owned(), Vec::new()));
    assert_eq!(listed_packs(&rig), 0);
    assert_eq!(run_begin(&mut lease, &RealOps, "not-an-id", None, 5), Err(SessionCode::BadRequest));
}

#[test]
fn s3_resume_a_second_begin_carries_the_first_attempts_packs() {
    let rig = Rig::new();
    let token = rig.open().unwrap().token;
    {
        let mut lease = rig.sessions.lease(token).unwrap();
        begin_run(&mut lease, snap('a').as_str(), 5);
        // Leaf, then asset, then tree: two pairs are published, the tree pack is still open.
        put_one(&mut lease, 1, &plain_of(50, 1)).unwrap();
        put_one(&mut lease, 3, &plain_of(50, 2)).unwrap();
        put_one(&mut lease, 2, &plain_of(50, 3)).unwrap();
    }
    let (_, first) = pending_of(&rig);
    assert_eq!(first.len(), 2, "each closed pack is named durably as it is published");
    assert_eq!(listed_packs(&rig), 2);
    // The process dies here: the session is gone, the record and the packs stay.
    rig.sessions.revoke_on_reload();
    let token = rig.open().unwrap().token;
    let mut lease = rig.sessions.lease(token).unwrap();
    let reply = begin_run(&mut lease, snap('b').as_str(), 6);
    assert_eq!(reply.carried, 2);
    let (snap_id, carried) = pending_of(&rig);
    assert_eq!(snap_id, snap('b').as_str());
    assert_eq!(carried, first, "the new attempt counts the old packs");
    put_one(&mut lease, 1, &plain_of(50, 4)).unwrap();
    run_flush_pack(&mut lease, &RealOps).unwrap();
    let (_, after) = pending_of(&rig);
    assert_eq!(after.len(), 3);
    assert_eq!(&after[..2], &first[..]);
}

#[test]
fn the_session_calls_stream_hash_and_refuse_out_of_order() {
    let rig = Rig::new();
    let token = rig.open().unwrap().token;
    let mut lease = rig.sessions.lease(token).unwrap();
    assert_eq!(put_one(&mut lease, 1, b"x"), Err(SessionCode::Order), "before begin");
    begin_run(&mut lease, snap('a').as_str(), 1);
    let plain = plain_of(5000, 3);
    let oid = session_oid(&lease, 1, &plain);
    let mut head = vec![1u8];
    head.extend_from_slice(oid.as_bytes());
    head.extend_from_slice(&(plain.len() as u64).to_le_bytes());
    assert_eq!(run_obj_open(&mut lease, &RealOps, &head).unwrap(), Vec::<u8>::new());
    assert_eq!(run_obj_write(&mut lease, &RealOps, &plain).unwrap(), Vec::<u8>::new());
    assert_eq!(run_obj_close(&mut lease, &RealOps).unwrap(), encode_puts(&[super::push::PutResult { status: PUT_OK, oid }]));
    assert_eq!(run_obj_close(&mut lease, &RealOps), Err(SessionCode::Order));
    assert_eq!(run_obj_open(&mut lease, &RealOps, &head[..10]), Err(SessionCode::BadRequest));
    run_flush_pack(&mut lease, &RealOps).unwrap();
    assert_eq!(pending_of(&rig).1.len(), 1);
    assert_eq!(listed_packs(&rig), 1);
}

#[test]
fn the_session_reads_assets_from_app_data_and_refuses_what_the_guard_refuses() {
    let rig = Rig::new();
    let data = AssetRig::new();
    data.write("a.bin", &plain_of(700, 8));
    let token = rig.open().unwrap().token;
    let mut lease = rig.sessions.lease(token).unwrap();
    let open = |p: &Path| open_asset_file(p);
    let env = AssetEnv { base: &data.base, open: &open, windows: false };
    let mut body = vec![0u8];
    body.extend_from_slice(&[0u8; 32]);
    body.extend_from_slice(&("assets/a.bin".len() as u32).to_le_bytes());
    body.extend_from_slice(b"assets/a.bin");
    let hashed = run_hash_assets(&mut lease, &RealOps, &env, &body).unwrap();
    assert_eq!(hashed[0], PUT_OK);
    let oid = session_oid(&lease, 3, &plain_of(700, 8));
    assert_eq!(&hashed[1..33], oid.as_bytes());
    assert_eq!(u64::from_le_bytes(hashed[33..41].try_into().unwrap()), 700);
    begin_run(&mut lease, snap('a').as_str(), 1);
    let mut put = vec![0u8];
    put.extend_from_slice(oid.as_bytes());
    put.extend_from_slice(&("assets/a.bin".len() as u32).to_le_bytes());
    put.extend_from_slice(b"assets/a.bin");
    let answer = run_put_assets(&mut lease, &RealOps, &env, &put).unwrap();
    assert_eq!(answer.len(), 4 + 1 + 32, "one answer: owner, status, oid");
    assert_eq!(u32::from_le_bytes(answer[..4].try_into().unwrap()), 0, "it names request 0");
    assert_eq!(answer[4], PUT_OK);
    let mut bad = vec![0u8];
    bad.extend_from_slice(oid.as_bytes());
    bad.extend_from_slice(&("assets/../x".len() as u32).to_le_bytes());
    bad.extend_from_slice(b"assets/../x");
    assert_eq!(run_put_assets(&mut lease, &RealOps, &env, &bad).unwrap()[4], PUT_UNREADABLE);
}

#[test]
fn a_reload_during_a_call_answers_session_gone_wipes_the_keys_and_releases_the_run() {
    let rig = Rig::new();
    let token = rig.open().unwrap().token;
    let mut lease = rig.sessions.lease(token).unwrap();
    begin_run(&mut lease, snap('a').as_str(), 1);
    rig.sessions.revoke_on_reload();
    assert_eq!(put_one(&mut lease, 1, b"x"), Err(SessionCode::SessionGone));
    assert!(super::tests_session::is_zero(&lease.session().keys().probe()), "the keys are wiped at the boundary");
    drop(lease);
    assert!(!rig.state.running());
    assert_eq!(rig.sessions.lease(token).err(), Some(SessionCode::SessionGone));
}

#[test]
fn a_leaf_object_seals_with_the_session_keys_and_opens_with_them() {
    let rig = Rig::new();
    let token = rig.open().unwrap().token;
    let mut lease = rig.sessions.lease(token).unwrap();
    begin_run(&mut lease, snap('a').as_str(), 1);
    let plain = plain_of(777, 5);
    let oid = session_oid(&lease, 1, &plain);
    let answer = put_one(&mut lease, 1, &plain).unwrap();
    assert_eq!(&answer[1..], oid.as_bytes());
    run_flush_pack(&mut lease, &RealOps).unwrap();
    let (_, packs) = pending_of(&rig);
    let pack = Id26::parse(&packs[0]).unwrap();
    let keys = lease.session().obj_keys().unwrap();
    let ObjKeys { id, enc } = keys;
    let k = ObjKeys { id, enc };
    let sink = lease.session().sink();
    let size = sink.list().unwrap().valid.iter().find_map(|(n, s)| (*n == ObjName::PackIndex(pack.clone())).then_some(*s)).unwrap();
    let bytes = sink.read_range(&ObjName::PackIndex(pack.clone()), 0, size).unwrap();
    let index = open_index(&k, &pack, &bytes).unwrap();
    assert_eq!(index.entries[0].oid, oid);
    let opened = read_object(sink, &k, &pack, &index.entries[0]).unwrap();
    assert_eq!(opened.as_slice(), plain.as_slice());
}

// ================================================================ root, verify, adoption, repair

fn rjson(snap: &Id26, parent: Option<&str>, lineage: &[&str], supersedes: &[&str], manifest: &str) -> Vec<u8> {
    serde_json::to_vec(&full_root_body(snap.as_str(), id('f').as_str(), parent, lineage, supersedes, manifest)).unwrap()
}

/// A first root of this version that needs a feature this build does not know.
fn later_feature_root(c: char) -> Vec<u8> {
    let mut body = full_root_body(snap(c).as_str(), id('f').as_str(), None, &[], &[], &"0".repeat(52));
    body["manifest"]["req"] = json!(["chat-alt", "a-later-feature"]);
    serde_json::to_vec(&body).unwrap()
}

fn closure_bytes(oids: &[Id32]) -> Vec<u8> {
    oids.iter().flat_map(|oid| oid.as_bytes().iter().copied()).collect()
}

fn record(rig: &Rig) -> BaseFile {
    match rig.base_store().read(&RealOps) {
        BaseState::Ok(file) => file,
        other => panic!("{other:?}"),
    }
}

fn file_of(rig: &Rig, name: &ObjName) -> PathBuf {
    name.components().iter().fold(rig.folder_dir.clone(), |path, part| path.join(part))
}

fn flip_file(path: &Path, at: usize) {
    let mut bytes = fs::read(path).unwrap();
    let at = at % bytes.len();
    bytes[at] ^= 0x01;
    fs::write(path, bytes).unwrap();
}

fn reopen(rig: &Rig) -> u64 {
    rig.sessions.revoke_on_reload();
    rig.open().expect("open").token
}

/// A whole push up to and including its root: a leaf pack, a tree pack, the commit point
/// and the root. The closure comes back.
fn push_to_root(
    lease: &mut Lease<'_>,
    c: char,
    seed: u8,
    state: &str,
    parent: Option<&str>,
    lineage: &[&str],
    supersedes: &[&str],
) -> Vec<Id32> {
    begin_run(lease, snap(c).as_str(), 5);
    let (leaf, tree) = (plain_of(300, seed), plain_of(200, seed.wrapping_add(1)));
    put_one(lease, 1, &leaf).unwrap();
    put_one(lease, 2, &tree).unwrap();
    let (leaf_oid, tree_oid) = (session_oid(lease, 1, &leaf), session_oid(lease, 2, &tree));
    run_prepare(lease, &RealOps, Some(state), format!("table-{c}").as_bytes()).expect("prepare");
    run_publish_root(lease, &RealOps, &rjson(&snap(c), parent, lineage, supersedes, &tree_oid.to_text())).expect("publish");
    vec![leaf_oid, tree_oid]
}

fn finish(lease: &mut Lease<'_>, closure: &[Id32]) -> Result<(), SessionCode> {
    run_verify(lease, &RealOps, &closure_bytes(closure))?;
    run_advance(lease, &RealOps)
}

/// The first push of a folder, adopted in the run that made it.
fn adopt_first(rig: &Rig, c: char, seed: u8, state: &str) -> Vec<Id32> {
    let token = rig.open().unwrap().token;
    let mut lease = rig.sessions.lease(token).unwrap();
    let closure = push_to_root(&mut lease, c, seed, state, None, &[], &[]);
    finish(&mut lease, &closure).expect("adopted");
    closure
}

fn listing_of(rig: &Rig) -> Vec<(ObjName, u64)> {
    let sink = DesktopSink::open(&rig.folder_dir, Tag8::parse("0123abcd").unwrap()).unwrap();
    let mut valid = sink.list().unwrap().valid;
    valid.sort();
    valid
}

fn plant_bytes(rig: &Rig, c: char, bytes: &[u8]) {
    let dir = rig.folder_dir.join("snapshots");
    fs::create_dir_all(&dir).unwrap();
    fs::write(dir.join(format!("{}.rts", snap(c).as_str())), bytes).unwrap();
}

/// Another PC's root, sealed with this folder's keys.
fn plant_root(rig: &Rig, lease: &Lease<'_>, c: char, plain: &[u8]) {
    let k = lease.session().obj_keys().unwrap();
    plant_bytes(rig, c, &seal_self(&k, KIND_ROOT, plain, 64, 5, root_id32(k.id, &snap(c))));
}

fn plant_tmp(rig: &Rig, owner: &str, c: char) -> PathBuf {
    let dir = rig.folder_dir.join("tmp");
    fs::create_dir_all(&dir).unwrap();
    let path = dir.join(format!("{owner}-{}.part", id(c).as_str()));
    fs::write(&path, b"x").unwrap();
    path
}

// ---------------------------------------------------------------- root bodies

#[test]
fn a_root_body_is_read_for_its_links_only_and_newer_or_odd_ones_are_told_apart() {
    let body = rjson(&snap('a'), Some(snap('b').as_str()), &[snap('b').as_str()], &[snap('c').as_str()], "m-1");
    match parse_root_body(&body) {
        RootBody::Links(links) => {
            assert_eq!((links.snap_id, links.folder_id), (snap('a'), id('f')));
            assert_eq!(links.lineage, vec![snap('b').as_str().to_owned()]);
            assert_eq!(links.supersedes, vec![snap('c').as_str().to_owned()]);
            assert_eq!(links.manifest_oid, "m-1");
        }
        other => panic!("{other:?}"),
    }
    assert_eq!(parse_root_body(br#"{"rts":2}"#), RootBody::Newer);
    for odd in [&b"not json"[..], br#"{"rts":0}"#, br#"{}"#, br#"{"rts":1}"#, br#"{"rts":1,"snapId":"x","folderId":"x"}"#] {
        assert_eq!(parse_root_body(odd), RootBody::Unreadable, "{}", String::from_utf8_lossy(odd));
    }
    let b = snap('b');
    let long: Vec<&str> = vec![b.as_str(); 257];
    assert_eq!(parse_root_body(&rjson(&snap('a'), None, &long, &[], "m")), RootBody::Unreadable, "lineage over its cap");
    assert_eq!(parse_root_body(&rjson(&snap('a'), None, &[], &long, "m")), RootBody::Unreadable, "supersedes over its cap");
    assert_eq!(parse_root_body(&rjson(&snap('a'), None, &[], &[], "no good")), RootBody::Unreadable, "a manifest oid that is no token");
}

// ---------------------------------------------------------------- S3-ORDER: root and base

fn staged() -> Harness {
    let mut h = Harness::new();
    h.begin('a');
    h.put(1, &plain_of(10, 1)).unwrap();
    h.put(2, &plain_of(10, 2)).unwrap();
    h
}

fn publish(h: &mut Harness, body: &[u8]) -> Result<(), SessionCode> {
    h.with(|m, cx| m.publish_root(cx, &id('f'), body))
}

fn good_body(c: char) -> Vec<u8> {
    rjson(&snap(c), None, &[], &[], "m-1")
}

fn roots_in(h: &Harness) -> usize {
    h.sink.names().iter().filter(|n| matches!(n, ObjName::Root(_))).count()
}

#[test]
fn s3_order_the_last_pack_pair_then_the_table_commit_then_the_root_then_the_base() {
    let mut h = staged();
    h.with(|m, cx| m.prepare(cx, b"table", Some("st"))).unwrap();
    publish(&mut h, &good_body('a')).unwrap();
    let links = RootLinks { snap_id: snap('a'), folder_id: id('f'), lineage: vec![], supersedes: vec![], manifest_oid: "m-1".into() };
    h.machine.mark_verified_for_test(links);
    h.with(|m, cx| m.advance(cx)).unwrap();
    assert_eq!(
        h.log.ops,
        vec![
            "begin:aaaaaaaaaaaaaaaaaaaaaaaaaa:files=0".to_owned(),
            "pack:rtp=true:rti=true".to_owned(),
            "pack:rtp=true:rti=true".to_owned(),
            "prepare:packs=2:roots=0".to_owned(),
            "advance:roots=1".to_owned(),
        ],
        "every pack pair is named, then the commit point, then the root exists, then the base"
    );
    let log = h.sink.log();
    let publishes = log.iter().filter(|l| *l == "publish").count();
    assert_eq!(publishes, 5, "two pairs and the root: {log:?}");
    assert_eq!(&log[log.len() - 3..], ["create", "append", "publish"], "the root is the last file the sink saw");
}

#[test]
fn s3_order_a_root_is_refused_before_the_commit_point_and_while_a_pack_is_open() {
    let mut h = staged();
    assert_eq!(h.machine.phase(), Phase::Packs);
    assert!(h.machine.pack_open());
    assert_eq!(publish(&mut h, &good_body('a')), Err(SessionCode::Order), "no commit point yet");
    assert_eq!(roots_in(&h), 0);
    assert!(h.log.ops.iter().all(|op| !op.starts_with("prepare")));
    // The commit point closes the open pack and names it first.
    h.with(|m, cx| m.prepare(cx, b"table", Some("st"))).unwrap();
    assert!(!h.machine.pack_open());
    assert_eq!(h.log.packs.len(), 2);
    assert_eq!(h.machine.phase(), Phase::Prepared);
}

#[test]
fn a_root_for_another_snap_or_folder_or_one_that_leaves_out_a_failed_root_is_refused_and_writes_nothing() {
    let mut h = staged();
    h.with(|m, cx| m.prepare(cx, b"table", Some("st"))).unwrap();
    let before = h.sink.log().len();
    assert_eq!(publish(&mut h, &good_body('b')), Err(SessionCode::Order), "another snapId");
    let other_folder = serde_json::to_vec(&json!({
        "rts": 1, "snapId": snap('a').as_str(), "folderId": id('g').as_str(), "parent": null,
        "lineage": [], "supersedes": [], "manifest": { "oid": "m-1" },
    }))
    .unwrap();
    assert_eq!(publish(&mut h, &other_folder), Err(SessionCode::Order), "another folderId");
    assert_eq!(publish(&mut h, b"nonsense"), Err(SessionCode::BadRequest));
    h.log.failed = vec![snap('c').as_str().to_owned()];
    assert_eq!(publish(&mut h, &good_body('a')), Err(SessionCode::Order), "a failed root must be superseded");
    assert_eq!(h.sink.log().len(), before, "nothing reached the sink");
    assert_eq!(roots_in(&h), 0);
    assert_eq!(h.machine.phase(), Phase::Prepared);
    let supersedes = rjson(&snap('a'), None, &[], &[snap('c').as_str()], "m-1");
    publish(&mut h, &supersedes).unwrap();
    assert_eq!(roots_in(&h), 1);
}

#[test]
fn a_sink_that_fails_the_root_fails_the_push_and_leaves_no_root() {
    let mut h = staged();
    h.with(|m, cx| m.prepare(cx, b"table", Some("st"))).unwrap();
    h.sink.fail_append_in(1);
    assert_eq!(publish(&mut h, &good_body('a')), Err(SessionCode::Io));
    assert_eq!(h.machine.phase(), Phase::Failed);
    assert_eq!(roots_in(&h), 0);
    assert_eq!(publish(&mut h, &good_body('a')), Err(SessionCode::Order), "failed is sticky");
}

#[test]
fn a_prepare_refuses_a_state_that_is_no_token_and_a_stream_in_flight_and_changes_nothing() {
    let mut h = staged();
    assert_eq!(h.with(|m, cx| m.prepare(cx, b"t", Some("no good"))), Err(SessionCode::BadRequest));
    assert!(h.machine.pack_open(), "the pack stays open");
    let oid = h.oid(1, b"s");
    h.with(|m, cx| m.obj_open(cx, 2, oid, 1)).unwrap();
    assert_eq!(h.with(|m, cx| m.prepare(cx, b"t", Some("st"))), Err(SessionCode::Order));
    assert!(h.log.ops.iter().all(|op| !op.starts_with("prepare")));
}

// ---------------------------------------------------------------- S3-VERIFYALL

struct World {
    sink: MemSink,
    ks: Keys,
}

impl World {
    fn new() -> World {
        World { sink: MemSink::new(), ks: keys() }
    }

    fn pack(&self, pack: &Id26, objects: &[(u8, Vec<u8>)]) -> Vec<Entry> {
        let k = self.ks.obj();
        let mut writer = PackWriter::new(&self.sink).unwrap();
        for (kind, plain) in objects {
            writer.add_object(&k, *kind, oid_of(k.id, *kind, plain), plain, 64).unwrap();
        }
        writer.finish(&k, pack).unwrap().index.entries
    }

    fn root(&self, c: char, body: &[u8]) {
        let k = self.ks.obj();
        self.sink.put_raw(ObjName::Root(snap(c)), &seal_self(&k, KIND_ROOT, body, 64, 5, root_id32(k.id, &snap(c))));
    }

    fn oid(&self, kind: u8, plain: &[u8]) -> Id32 {
        oid_of(self.ks.obj().id, kind, plain)
    }

    fn flip_entry(&self, pack: &Id26, entry: &Entry) {
        let name = ObjName::Pack(pack.clone());
        let mut bytes = self.sink.get(&name).unwrap();
        bytes[entry.offset as usize + 20] ^= 0x01;
        self.sink.put_raw(name, &bytes);
    }

    fn verify(&self, cache: &mut ViewCache, packs: &[Id26], closure: &[Id32], bad: BadSet, limit: u64) -> VerifyOutcome {
        let k = self.ks.obj();
        verify_run(&self.sink, &k, cache, &folder_id(), &snap('a'), packs, closure, bad, limit, &|| false).expect("a verdict")
    }
}

fn leaf(seed: u8) -> (u8, Vec<u8>) {
    (1, plain_of(10, seed))
}

fn folder_root(c: char) -> Vec<u8> {
    serde_json::to_vec(&json!({
        "rts": 1, "snapId": snap(c).as_str(), "folderId": folder_id().as_str(), "parent": null,
        "lineage": [], "supersedes": [], "manifest": { "oid": "m-1" },
    }))
    .unwrap()
}

#[test]
fn a_clean_run_verifies_and_hands_back_the_links_of_the_root_it_reopened() {
    let w = World::new();
    let entries = w.pack(&snap('n'), &[leaf(1), (2, plain_of(20, 2))]);
    w.root('a', &folder_root('a'));
    let closure: Vec<Id32> = entries.iter().map(|e| e.oid).collect();
    let out = w.verify(&mut ViewCache::default(), &[snap('n')], &closure, BadSet::default(), VERIFY_FULL_LIMIT);
    assert!(out.ok);
    assert_eq!(out.links.expect("links").manifest_oid, "m-1");
}

#[test]
fn s3_verifyall_a_size_preserving_flip_in_a_new_leaf_envelope_fails_and_lands_in_bad() {
    let w = World::new();
    let objects: Vec<(u8, Vec<u8>)> = (0..100).map(|i| leaf(i as u8 + 1)).collect();
    let entries = w.pack(&snap('n'), &objects);
    w.root('a', &folder_root('a'));
    let closure: Vec<Id32> = entries.iter().map(|e| e.oid).collect();
    // The flipped envelope is one a 64-wide spread would not have opened.
    let picked = spread(100, 64);
    let unsampled = (0..100).find(|i| !picked.contains(i)).expect("an unsampled index");
    w.flip_entry(&snap('n'), &entries[unsampled]);
    let out = w.verify(&mut ViewCache::default(), &[snap('n')], &closure, BadSet::default(), VERIFY_FULL_LIMIT);
    assert!(!out.ok, "a run under the limit decrypts every new envelope");
    assert!(out.bad.contains(&snap('n'), &entries[unsampled].oid));
    // Above the limit the spread is what is opened: the same flip is not found.
    let sampled = w.verify(&mut ViewCache::default(), &[snap('n')], &closure, BadSet::default(), 1);
    assert!(sampled.ok, "an unsampled flip is not found above the limit");
}

#[test]
fn s3_verifyall_a_tree_object_is_always_decrypted_and_a_sampled_leaf_fails_above_the_limit() {
    let w = World::new();
    let entries = w.pack(&snap('n'), &[leaf(1), (2, plain_of(20, 2)), leaf(3)]);
    w.root('a', &folder_root('a'));
    let closure: Vec<Id32> = entries.iter().map(|e| e.oid).collect();
    w.flip_entry(&snap('n'), &entries[1]);
    assert!(!w.verify(&mut ViewCache::default(), &[snap('n')], &closure, BadSet::default(), 1).ok, "tree objects are opened at any size");
    let w = World::new();
    let entries = w.pack(&snap('n'), &[leaf(1), (2, plain_of(20, 2)), leaf(3)]);
    w.root('a', &folder_root('a'));
    let closure: Vec<Id32> = entries.iter().map(|e| e.oid).collect();
    w.flip_entry(&snap('n'), &entries[0]);
    assert!(!w.verify(&mut ViewCache::default(), &[snap('n')], &closure, BadSet::default(), 1).ok, "fewer than 64 leaves are all in the spread");
}

#[test]
fn s3_verifyall_the_limit_and_the_sample_count_this_runs_envelopes_never_the_closure() {
    let w = World::new();
    let old = w.pack(&snap('o'), &[(1, plain_of(20_000, 9))]);
    let new_objects: Vec<(u8, Vec<u8>)> = (0..100).map(|i| leaf(i as u8 + 1)).collect();
    let fresh = w.pack(&snap('n'), &new_objects);
    w.root('a', &folder_root('a'));
    let new_total: u64 = fresh.iter().map(|e| e.len).sum();
    assert!(new_total < 8_000 && new_total + old[0].len > 8_000, "the run is small, the closure is not");
    let closure: Vec<Id32> = old.iter().chain(&fresh).map(|e| e.oid).collect();
    let picked = spread(100, 64);
    let unsampled = (0..100).find(|i| !picked.contains(i)).unwrap();
    w.flip_entry(&snap('n'), &fresh[unsampled]);
    let reads_before = w.sink.read_lens(&ObjName::Pack(snap('o'))).len();
    let out = w.verify(&mut ViewCache::default(), &[snap('n')], &closure, BadSet::default(), 8_000);
    assert!(!out.ok, "every new envelope is opened because this run is under the limit");
    assert_eq!(w.sink.read_lens(&ObjName::Pack(snap('o'))).len(), reads_before, "no old envelope is read");
}

/// A pack with one large leaf envelope (94 chunks of 64 bytes, above `WHOLE_OPEN_LIMIT`).
fn large_leaf_world() -> (World, Entry, Vec<Id32>) {
    let w = World::new();
    let entries = w.pack(&snap('n'), &[(1, plain_of(6000, 1))]);
    w.root('a', &folder_root('a'));
    assert!(entries[0].len > WHOLE_OPEN_LIMIT, "the envelope is large for this build");
    let closure = vec![entries[0].oid];
    (w, entries[0], closure)
}

fn flip_chunk(w: &World, entry: &Entry, index: u64) {
    let name = ObjName::Pack(snap('n'));
    let mut bytes = w.sink.get(&name).unwrap();
    bytes[(entry.offset + 16 + index * 80 + 3) as usize] ^= 0x01;
    w.sink.put_raw(name, &bytes);
}

#[test]
fn s3_verifyall_a_large_sampled_envelope_is_read_in_bounded_chunks_never_whole() {
    let (w, entry, closure) = large_leaf_world();
    let name = ObjName::Pack(snap('n'));
    let before = w.sink.read_lens(&name).len();
    let out = w.verify(&mut ViewCache::default(), &[snap('n')], &closure, BadSet::default(), 1);
    assert!(out.ok);
    let lens = w.sink.read_lens(&name)[before..].to_vec();
    assert!(!lens.is_empty());
    assert!(lens.iter().all(|len| *len <= 64 + 16), "no read is longer than a chunk and its tag: {lens:?}");
    assert!(lens.iter().sum::<u64>() < entry.len / 4, "far less than the envelope is read: {lens:?}");
}

#[test]
fn s3_verifyall_a_flipped_byte_in_a_sampled_chunk_fails_and_lands_in_bad() {
    // Chunks 0, 11, 23 and the last one (93) are among the sampled ones.
    for index in [0u64, 11, 23, 93] {
        let (w, entry, closure) = large_leaf_world();
        flip_chunk(&w, &entry, index);
        let out = w.verify(&mut ViewCache::default(), &[snap('n')], &closure, BadSet::default(), 1);
        assert!(!out.ok, "chunk {index}");
        assert!(out.bad.contains(&snap('n'), &entry.oid), "chunk {index}");
    }
}

#[test]
fn s3_verifyall_an_unsampled_chunk_passes_above_the_limit_and_fails_under_it() {
    let (w, entry, closure) = large_leaf_world();
    flip_chunk(&w, &entry, 1);
    assert!(w.verify(&mut ViewCache::default(), &[snap('n')], &closure, BadSet::default(), 1).ok, "sampling does not open chunk 1");
    assert!(!w.verify(&mut ViewCache::default(), &[snap('n')], &closure, BadSet::default(), VERIFY_FULL_LIMIT).ok, "a run under the limit opens the whole envelope");
}

#[test]
fn verify_rereads_the_index_of_every_new_pack_even_from_a_warm_cache() {
    let w = World::new();
    let entries = w.pack(&snap('n'), &[leaf(1)]);
    w.root('a', &folder_root('a'));
    let mut cache = ViewCache::default();
    build_view(&w.sink, &w.ks.obj(), &mut cache, &folder_id(), &|| false).unwrap();
    let rti = ObjName::PackIndex(snap('n'));
    let warm = w.sink.read_lens(&rti).len();
    w.verify(&mut cache, &[snap('n')], &[entries[0].oid], BadSet::default(), VERIFY_FULL_LIMIT);
    assert!(w.sink.read_lens(&rti).len() > warm, "the index of this run is decrypted again");
    // A size-preserving flip in that index is found though the cache holds the old one.
    let mut bytes = w.sink.get(&rti).unwrap();
    let at = bytes.len() - 3;
    bytes[at] ^= 0x01;
    w.sink.put_raw(rti, &bytes);
    assert!(!w.verify(&mut cache, &[snap('n')], &[entries[0].oid], BadSet::default(), VERIFY_FULL_LIMIT).ok);
}

#[test]
fn the_closure_needs_a_complete_location_of_exact_size_not_in_bad() {
    let w = World::new();
    let entries = w.pack(&snap('n'), &[leaf(1), leaf(2)]);
    w.root('a', &folder_root('a'));
    let (one, two) = (entries[0].oid, entries[1].oid);
    let absent = w.oid(1, b"nowhere");
    assert!(w.verify(&mut ViewCache::default(), &[snap('n')], &[one, two], BadSet::default(), VERIFY_FULL_LIMIT).ok);
    assert!(!w.verify(&mut ViewCache::default(), &[snap('n')], &[one, absent], BadSet::default(), VERIFY_FULL_LIMIT).ok, "no location");
    let mut bad = BadSet::default();
    bad.add(&snap('n'), two);
    assert!(!w.verify(&mut ViewCache::default(), &[snap('n')], &[one, two], bad, VERIFY_FULL_LIMIT).ok, "only a bad location");
    let rtp = ObjName::Pack(snap('n'));
    let mut longer = w.sink.get(&rtp).unwrap();
    longer.push(0);
    w.sink.put_raw(rtp, &longer);
    assert!(!w.verify(&mut ViewCache::default(), &[snap('n')], &[one], BadSet::default(), VERIFY_FULL_LIMIT).ok, "a pack of the wrong size");
}

#[test]
fn a_root_that_is_gone_damaged_or_for_another_snap_fails_the_verify() {
    let w = World::new();
    let entries = w.pack(&snap('n'), &[leaf(1)]);
    let closure = [entries[0].oid];
    assert!(!w.verify(&mut ViewCache::default(), &[snap('n')], &closure, BadSet::default(), VERIFY_FULL_LIMIT).ok, "no root");
    w.root('a', &folder_root('a'));
    assert!(w.verify(&mut ViewCache::default(), &[snap('n')], &closure, BadSet::default(), VERIFY_FULL_LIMIT).ok);
    let name = ObjName::Root(snap('a'));
    let mut bytes = w.sink.get(&name).unwrap();
    let at = bytes.len() - 5;
    bytes[at] ^= 0x01;
    w.sink.put_raw(name, &bytes);
    assert!(!w.verify(&mut ViewCache::default(), &[snap('n')], &closure, BadSet::default(), VERIFY_FULL_LIMIT).ok, "a damaged root");
    w.root('a', &folder_root('b'));
    assert!(!w.verify(&mut ViewCache::default(), &[snap('n')], &closure, BadSet::default(), VERIFY_FULL_LIMIT).ok, "its body names another snap");
}

#[test]
fn a_new_pack_that_left_the_folder_fails_only_what_depended_on_it() {
    let w = World::new();
    let entries = w.pack(&snap('n'), &[leaf(1)]);
    w.root('a', &folder_root('a'));
    let gone = ObjName::Pack(snap('n'));
    let size = w.sink.get(&gone).unwrap().len() as u64;
    w.sink.delete_if_size(&gone, size).unwrap();
    assert!(!w.verify(&mut ViewCache::default(), &[snap('n')], &[entries[0].oid], BadSet::default(), VERIFY_FULL_LIMIT).ok);
    // Another PC delivers the same object in a pack of its own: nothing depends on `n` now.
    w.pack(&snap('m'), &[leaf(1)]);
    assert!(w.verify(&mut ViewCache::default(), &[snap('n')], &[entries[0].oid], BadSet::default(), VERIFY_FULL_LIMIT).ok);
}

// ---------------------------------------------------------------- S3-CRASH

fn crash_then_adopt(state: &str) -> (Rig, BaseFile) {
    let rig = Rig::new();
    let token = rig.open().unwrap().token;
    let closure = {
        let mut lease = rig.sessions.lease(token).unwrap();
        push_to_root(&mut lease, 'a', 1, state, None, &[], &[])
    };
    let before = record(&rig);
    assert!(before.base.is_none() && before.pending.is_some(), "killed after the root, before the base");
    let token = reopen(&rig);
    {
        let mut lease = rig.sessions.lease(token).unwrap();
        run_view(&mut lease, &RealOps, 2).unwrap();
        assert_eq!(run_recover(&mut lease, &RealOps).unwrap().action, "present");
        run_verify(&mut lease, &RealOps, &closure_bytes(&closure)).unwrap();
        run_advance(&mut lease, &RealOps).unwrap();
    }
    let after = record(&rig);
    (rig, after)
}

#[test]
fn s3_crash_a_a_root_published_before_the_base_moved_is_adopted_after_re_verify() {
    let (rig, file) = crash_then_adopt("state-a");
    let base = file.base.expect("adopted");
    assert_eq!(base.snap_id, snap('a').as_str());
    assert_eq!(base.state, "state-a");
    assert!(file.pending.is_none());
    let table = fs::read(rig.local.join(table_file_name(&id('f'), base.table_gen))).expect("the table the base names");
    assert_eq!(table, b"table-a");
    assert_eq!(base.table_check, table_check_of(&table));
}

#[test]
fn s3_crash_b_an_adopted_root_is_followed_by_an_ordinary_fast_forward_push_with_no_stop() {
    let (rig, file) = crash_then_adopt("a-state-the-edit-differs-from");
    assert_eq!(file.base.unwrap().state, "a-state-the-edit-differs-from", "adopted whatever the local state became");
    let token = reopen(&rig);
    let mut lease = rig.sessions.lease(token).unwrap();
    assert_eq!(begin_run(&mut lease, snap('b').as_str(), 9).carried, 0);
}

#[test]
fn s3_crash_c_a_verify_failed_root_is_never_adopted_and_the_next_push_supersedes_it() {
    let rig = Rig::new();
    let token = rig.open().unwrap().token;
    let closure;
    {
        let mut lease = rig.sessions.lease(token).unwrap();
        closure = push_to_root(&mut lease, 'a', 1, "st-a", None, &[], &[]);
        let packs = record(&rig).pending.unwrap().packs;
        flip_file(&file_of(&rig, &ObjName::Pack(Id26::parse(&packs[0]).unwrap())), 20);
        assert_eq!(run_verify(&mut lease, &RealOps, &closure_bytes(&closure)), Err(SessionCode::VerifyFailed));
        assert_eq!(run_advance(&mut lease, &RealOps), Err(SessionCode::Order), "a failed push cannot advance");
    }
    let failed = record(&rig);
    assert_eq!(failed.verify_failed, vec![snap('a').as_str().to_owned()]);
    assert!(failed.base.is_none(), "base unmoved");
    assert_eq!(failed.pending.as_ref().and_then(|p| p.snap_id.clone()), Some(snap('a').as_str().to_owned()), "pending kept");
    assert!(!failed.bad.is_empty(), "the failing location is in bad");
    let token = reopen(&rig);
    let mut lease = rig.sessions.lease(token).unwrap();
    run_view(&mut lease, &RealOps, 3).unwrap();
    let reply = run_recover(&mut lease, &RealOps).unwrap();
    assert_eq!(reply.action, "verify-failed", "treated as root absent, never re-verified");
    assert_eq!(run_verify(&mut lease, &RealOps, &closure_bytes(&closure)), Err(SessionCode::Order));
    assert_eq!(run_advance(&mut lease, &RealOps), Err(SessionCode::Order));
    assert!(record(&rig).base.is_none());
    // The next push supersedes it and is adopted.
    let next = push_to_root(&mut lease, 'b', 5, "st-b", None, &[], &[snap('a').as_str()]);
    finish(&mut lease, &next).unwrap();
    let done = record(&rig);
    assert_eq!(done.base.unwrap().snap_id, snap('b').as_str());
    assert!(done.verify_failed.is_empty(), "cleared at the advance of the root that supersedes it");
}

#[test]
fn s3_crash_d_a_permanent_omission_is_adopted_with_the_state_the_push_recorded() {
    let state = "state-with-the-omission-at-its-local-oid";
    let (_rig, file) = crash_then_adopt(state);
    let base = file.base.unwrap();
    assert_eq!(base.state, state);
    assert_ne!(base.manifest_oid, state);
}

#[test]
fn a_crash_before_the_root_keeps_the_packs_for_dedupe_and_adopts_nothing() {
    let rig = Rig::new();
    let token = rig.open().unwrap().token;
    {
        let mut lease = rig.sessions.lease(token).unwrap();
        begin_run(&mut lease, snap('a').as_str(), 5);
        put_one(&mut lease, 1, &plain_of(100, 1)).unwrap();
        run_prepare(&mut lease, &RealOps, Some("st"), b"table").unwrap();
    }
    let token = reopen(&rig);
    let mut lease = rig.sessions.lease(token).unwrap();
    run_view(&mut lease, &RealOps, 2).unwrap();
    let reply = run_recover(&mut lease, &RealOps).unwrap();
    assert_eq!((reply.action, reply.packs), ("absent", 1));
    assert!(record(&rig).base.is_none());
    assert_eq!(run_verify(&mut lease, &RealOps, &[]), Err(SessionCode::Order));
}

// ---------------------------------------------------------------- S3-VFNOADOPT, S3-VFKEEP, S3-VFNULL

#[test]
fn s3_vfnoadopt_a_root_that_would_now_re_verify_is_still_never_adopted_and_the_next_push_supersedes_it() {
    let rig = Rig::new();
    let token = rig.open().unwrap().token;
    let leaf_plain = plain_of(300, 1);
    let (closure, leaf_oid);
    {
        let mut lease = rig.sessions.lease(token).unwrap();
        closure = push_to_root(&mut lease, 'a', 1, "st-a", None, &[], &[]);
        leaf_oid = closure[0];
        let packs = record(&rig).pending.unwrap().packs;
        fs::remove_file(file_of(&rig, &ObjName::Pack(Id26::parse(&packs[0]).unwrap()))).unwrap();
        assert_eq!(run_verify(&mut lease, &RealOps, &closure_bytes(&closure)), Err(SessionCode::VerifyFailed));
    }
    let token = reopen(&rig);
    let mut lease = rig.sessions.lease(token).unwrap();
    // Another PC delivers the missing object in a pack of its own.
    {
        let k = lease.session().obj_keys().unwrap();
        let mut writer = PackWriter::new(lease.session().sink()).unwrap();
        writer.add_object(&k, 1, leaf_oid, &leaf_plain, 64).unwrap();
        writer.finish(&k, &id('9')).unwrap();
    }
    run_view(&mut lease, &RealOps, 3).unwrap();
    {
        let session = lease.session();
        let k = session.obj_keys().unwrap();
        let packs: Vec<Id26> = record(&rig).pending.unwrap().packs.iter().filter_map(|p| Id26::parse(p)).collect();
        let would = verify_run(
            session.sink(),
            &k,
            &mut ViewCache::default(),
            &id('f'),
            &snap('a'),
            &packs,
            &closure,
            BadSet::default(),
            VERIFY_FULL_LIMIT,
            &|| false,
        )
        .unwrap();
        assert!(would.ok, "a re-verify would pass now");
    }
    let bytes = fs::read(rig.base_path()).unwrap();
    assert_eq!(run_recover(&mut lease, &RealOps).unwrap().action, "verify-failed");
    assert_eq!(run_verify(&mut lease, &RealOps, &closure_bytes(&closure)), Err(SessionCode::Order), "no verify for it");
    assert_eq!(run_advance(&mut lease, &RealOps), Err(SessionCode::Order), "no advance for it");
    assert_eq!(fs::read(rig.base_path()).unwrap(), bytes, "the record is unchanged");
    assert!(record(&rig).base.is_none());
    // The base record itself refuses it too.
    let store = rig.base_store();
    let (mut base, mut dirty) = (None, false);
    let folder = id('f');
    let mut log = BaseLog { store: &store, folder: &folder, base: &mut base, dirty: &mut dirty, ops: &RealOps };
    let links = RootLinks { snap_id: snap('a'), folder_id: id('f'), lineage: vec![], supersedes: vec![], manifest_oid: "m-1".into() };
    assert_eq!(log.advance(&snap('a'), &links), Err(SessionCode::Order));
    assert_eq!(fs::read(rig.base_path()).unwrap(), bytes);
    let next = push_to_root(&mut lease, 'b', 5, "st-b", None, &[], &[snap('a').as_str()]);
    finish(&mut lease, &next).unwrap();
    assert_eq!(record(&rig).base.unwrap().snap_id, snap('b').as_str());
}

#[test]
fn s3_vfkeep_a_failed_root_is_not_a_tip_and_is_cleared_only_at_the_advance_that_supersedes_it() {
    let rig = Rig::new();
    adopt_first(&rig, 'a', 1, "st-a");
    let (a, b) = (snap('a'), snap('b'));
    let token = reopen(&rig);
    {
        let mut lease = rig.sessions.lease(token).unwrap();
        let closure = push_to_root(&mut lease, 'b', 2, "st-b", Some(a.as_str()), &[a.as_str()], &[]);
        let packs = record(&rig).pending.unwrap().packs;
        fs::remove_file(file_of(&rig, &ObjName::Pack(Id26::parse(&packs[0]).unwrap()))).unwrap();
        assert_eq!(run_verify(&mut lease, &RealOps, &closure_bytes(&closure)), Err(SessionCode::VerifyFailed));
        // The next push may begin: b is ignored, so the only tip is the base.
        begin_run(&mut lease, snap('c').as_str(), 6);
    }
    let kept = record(&rig);
    assert_eq!(kept.verify_failed, vec![b.as_str().to_owned()], "push_begin does not touch verifyFailed");
    assert_eq!(kept.base.as_ref().unwrap().snap_id, a.as_str());
    let token = reopen(&rig);
    let mut lease = rig.sessions.lease(token).unwrap();
    run_view(&mut lease, &RealOps, 4).unwrap();
    let reply = run_recover(&mut lease, &RealOps).unwrap();
    assert_eq!((reply.action, reply.packs), ("absent", 2), "c's root never appeared; the packs carried count");
    // A root that leaves the failed one out is refused before it is written.
    begin_run(&mut lease, snap('d').as_str(), 7);
    put_one(&mut lease, 1, &plain_of(100, 40)).unwrap();
    put_one(&mut lease, 2, &plain_of(100, 41)).unwrap();
    run_prepare(&mut lease, &RealOps, Some("st-d"), b"table-d").unwrap();
    let tree_oid = session_oid(&lease, 2, &plain_of(100, 41)).to_text();
    assert_eq!(
        run_publish_root(&mut lease, &RealOps, &rjson(&snap('d'), Some(a.as_str()), &[a.as_str()], &[], &tree_oid)),
        Err(SessionCode::Order)
    );
    let closure = vec![session_oid(&lease, 1, &plain_of(100, 40)), session_oid(&lease, 2, &plain_of(100, 41))];
    run_publish_root(&mut lease, &RealOps, &rjson(&snap('d'), Some(a.as_str()), &[a.as_str()], &[b.as_str()], &tree_oid)).unwrap();
    assert_eq!(record(&rig).verify_failed, vec![b.as_str().to_owned()], "still recorded until the advance");
    finish(&mut lease, &closure).unwrap();
    let done = record(&rig);
    assert!(done.verify_failed.is_empty());
    assert_eq!(done.base.unwrap().snap_id, snap('d').as_str());
}

fn failed_first_push(rig: &Rig, damage_root: bool) -> u64 {
    let token = rig.open().unwrap().token;
    {
        let mut lease = rig.sessions.lease(token).unwrap();
        let closure = push_to_root(&mut lease, 'a', 1, "st-a", None, &[], &[]);
        if damage_root {
            flip_file(&file_of(rig, &ObjName::Root(snap('a'))), 100);
        } else {
            let packs = record(rig).pending.unwrap().packs;
            flip_file(&file_of(rig, &ObjName::Pack(Id26::parse(&packs[0]).unwrap())), 20);
        }
        assert_eq!(run_verify(&mut lease, &RealOps, &closure_bytes(&closure)), Err(SessionCode::VerifyFailed));
    }
    reopen(rig)
}

#[test]
fn s3_vfnull_a_failed_first_push_is_superseded_by_the_next_whether_its_root_is_ok_or_damaged() {
    for damage_root in [false, true] {
        let rig = Rig::new();
        let token = failed_first_push(&rig, damage_root);
        let mut lease = rig.sessions.lease(token).unwrap();
        let next = push_to_root(&mut lease, 'b', 5, "st-b", None, &[], &[snap('a').as_str()]);
        finish(&mut lease, &next).unwrap();
        let done = record(&rig);
        assert_eq!(done.base.unwrap().snap_id, snap('b').as_str(), "damaged root: {damage_root}");
        assert!(done.verify_failed.is_empty());
        // The published root names the failed one.
        run_view(&mut lease, &RealOps, 6).unwrap();
        let view = lease.session().run_view().data().unwrap();
        let root = view.roots.iter().find(|r| r.snap == snap('b')).unwrap();
        let RootState::Ok(plain) = &root.state else { panic!("{:?}", root.state) };
        let RootBody::Links(links) = parse_root_body(plain) else { panic!("links") };
        assert_eq!(links.supersedes, vec![snap('a').as_str().to_owned()]);
        assert!(links.lineage.is_empty());
    }
}

// ---------------------------------------------------------------- S3-PRECOND

fn bytes_and_listing(rig: &Rig) -> (Vec<u8>, Vec<(ObjName, u64)>) {
    (fs::read(rig.base_path()).unwrap_or_default(), listing_of(rig))
}

fn stop_of(lease: &mut Lease<'_>, c: char) -> Result<(), SessionCode> {
    run_view(lease, &RealOps, 1).expect("a view");
    run_begin(lease, &RealOps, snap(c).as_str(), None, 5).map(|_| ())
}

#[test]
fn s3_precond_another_tip_beside_the_base_is_not_fast_forward_and_writes_nothing() {
    let rig = Rig::new();
    adopt_first(&rig, 'a', 1, "st-a");
    let token = reopen(&rig);
    let mut lease = rig.sessions.lease(token).unwrap();
    let t = rjson(&snap('t'), Some(snap('a').as_str()), &[snap('a').as_str()], &[], "m-2");
    plant_root(&rig, &lease, 't', &t);
    run_view(&mut lease, &RealOps, 1).unwrap();
    let before = bytes_and_listing(&rig);
    assert_eq!(run_begin(&mut lease, &RealOps, snap('c').as_str(), None, 5), Err(SessionCode::NotFastForward));
    assert_eq!(bytes_and_listing(&rig), before);
    assert_eq!(record(&rig).base.unwrap().snap_id, snap('a').as_str());
}

#[test]
fn s3_precond_with_no_base_any_other_root_ok_or_damaged_is_not_fast_forward() {
    for damaged in [false, true] {
        let rig = Rig::new();
        let token = rig.open().unwrap().token;
        let mut lease = rig.sessions.lease(token).unwrap();
        if damaged {
            plant_bytes(&rig, 't', &[7u8; 120]);
        } else {
            plant_root(&rig, &lease, 't', &rjson(&snap('t'), None, &[], &[], "m-2"));
        }
        run_view(&mut lease, &RealOps, 1).unwrap();
        let before = bytes_and_listing(&rig);
        assert_eq!(run_begin(&mut lease, &RealOps, snap('c').as_str(), None, 5), Err(SessionCode::NotFastForward), "damaged: {damaged}");
        assert_eq!(bytes_and_listing(&rig), before);
    }
}

#[test]
fn s3_precond_a_newer_root_index_or_body_stops_with_newer_and_the_record_is_byte_identical() {
    for case in ["body", "req", "envelope", "index"] {
        let rig = Rig::new();
        let token = rig.open().unwrap().token;
        let mut lease = rig.sessions.lease(token).unwrap();
        match case {
            "body" => plant_root(&rig, &lease, 't', br#"{"rts":2}"#),
            "req" => plant_root(&rig, &lease, 't', &later_feature_root('t')),
            "envelope" => {
                let k = lease.session().obj_keys().unwrap();
                let mut bytes = seal_self(&k, KIND_ROOT, b"{}", 64, 5, root_id32(k.id, &snap('t')));
                bytes[4] = 2;
                plant_bytes(&rig, 't', &bytes);
            }
            _ => {
                push_to_root(&mut lease, 'a', 1, "st-a", None, &[], &[]);
                let packs = record(&rig).pending.unwrap().packs;
                let rti = file_of(&rig, &ObjName::PackIndex(Id26::parse(&packs[0]).unwrap()));
                let mut bytes = fs::read(&rti).unwrap();
                bytes[4] = 2;
                fs::write(&rti, bytes).unwrap();
            }
        }
        run_view(&mut lease, &RealOps, 1).unwrap();
        let before = bytes_and_listing(&rig);
        assert_eq!(run_begin(&mut lease, &RealOps, snap('c').as_str(), None, 5), Err(SessionCode::Newer), "{case}");
        assert_eq!(bytes_and_listing(&rig), before, "{case}");
        let keep = Some(json!({ "kind": "keep" }));
        assert_eq!(run_begin(&mut lease, &RealOps, snap('c').as_str(), keep, 5), Err(SessionCode::Newer), "{case}: a choice does not lift it");
    }
}

#[test]
fn s3_precond_a_pending_choice_stops_with_needs_choice_and_a_begin_that_carries_one_resumes_it() {
    let rig = Rig::new();
    let token = rig.open().unwrap().token;
    {
        let mut lease = rig.sessions.lease(token).unwrap();
        run_view(&mut lease, &RealOps, 1).unwrap();
        run_begin(&mut lease, &RealOps, snap('a').as_str(), Some(json!({ "kind": "keep" })), 5).unwrap();
    }
    let token = reopen(&rig);
    let mut lease = rig.sessions.lease(token).unwrap();
    assert_eq!(stop_of(&mut lease, 'b'), Err(SessionCode::NeedsChoice));
    run_begin(&mut lease, &RealOps, snap('b').as_str(), Some(json!({ "kind": "keep" })), 6).unwrap();
}

#[test]
fn a_begin_without_a_view_is_order_and_changes_nothing() {
    let rig = Rig::new();
    let token = rig.open().unwrap().token;
    let mut lease = rig.sessions.lease(token).unwrap();
    assert_eq!(run_begin(&mut lease, &RealOps, snap('a').as_str(), None, 5), Err(SessionCode::Order));
    assert!(!rig.base_path().exists());
}

#[test]
fn preconditions_answer_for_a_view_taken_by_hand() {
    let w = World::new();
    w.root('a', &folder_root('a'));
    let view = build_view(&w.sink, &w.ks.obj(), &mut ViewCache::default(), &folder_id(), &|| false).unwrap();
    assert_eq!(preconditions(&view, &BaseState::Missing, &folder_id(), false), Err(SessionCode::NotFastForward));
    assert_eq!(preconditions(&view, &BaseState::Newer, &folder_id(), false), Err(SessionCode::Newer));
    assert_eq!(preconditions(&view, &BaseState::Damaged, &folder_id(), false), Err(SessionCode::BaseDamaged));
    assert_eq!(preconditions(&view, &BaseState::ReadFailed, &folder_id(), false), Err(SessionCode::Io));
    assert_eq!(preconditions(&view, &BaseState::Missing, &folder_id(), true), Ok(()), "a resumed choice skips the tip rule");
}

// ---------------------------------------------------------------- E3-1, S3-TABLEKEEP, S3-OWNTEMP

#[test]
fn s3_owntemp_and_tablekeep_recovery_cleans_only_after_precondition_1_and_only_what_is_stale() {
    let rig = Rig::new();
    let token = rig.open().unwrap().token;
    let closure = {
        let mut lease = rig.sessions.lease(token).unwrap();
        push_to_root(&mut lease, 'a', 1, "st-a", None, &[], &[])
    };
    let token = reopen(&rig);
    let mut lease = rig.sessions.lease(token).unwrap();
    let tag = lease.session().tag().as_str().to_owned();
    let own = plant_tmp(&rig, &tag, '1');
    let other = plant_tmp(&rig, "abcdefgh", '2');
    let stale = rig.local.join(table_file_name(&id('f'), 99));
    fs::write(&stale, b"stale").unwrap();
    let pending_gen = record(&rig).pending.unwrap().table_gen.unwrap();
    plant_root(&rig, &lease, 't', br#"{"rts":2}"#);
    run_view(&mut lease, &RealOps, 2).unwrap();
    let before = fs::read(rig.base_path()).unwrap();
    // A newer root is in the folder: recovery writes and deletes nothing, not even an adoption.
    assert_eq!(run_recover(&mut lease, &RealOps), Err(SessionCode::Newer));
    assert_eq!(fs::read(rig.base_path()).unwrap(), before);
    assert!(own.exists() && other.exists() && stale.exists(), "no cleanup over a newer view");
    // Without it, the stale table and the own temp go; the pending push's table and others' temps stay.
    fs::remove_file(file_of(&rig, &ObjName::Root(snap('t')))).unwrap();
    run_view(&mut lease, &RealOps, 3).unwrap();
    let reply = run_recover(&mut lease, &RealOps).unwrap();
    assert_eq!((reply.action, reply.tables_removed, reply.temps_removed), ("present", 1, 1));
    assert!(!own.exists() && !stale.exists());
    assert!(other.exists(), "another PC's temp is never touched");
    assert!(rig.local.join(table_file_name(&id('f'), pending_gen)).exists(), "the pending push's table stays");
    finish(&mut lease, &closure).unwrap();
    let base = record(&rig).base.unwrap();
    assert_eq!(base.table_gen, pending_gen);
    assert!(rig.local.join(table_file_name(&id('f'), base.table_gen)).exists(), "the adopted base names an existing table");
}

#[test]
fn s3_tablekeep_no_table_or_temp_goes_over_a_record_that_is_not_a_parsed_v1() {
    let rig = Rig::new();
    let token = rig.open().unwrap().token;
    let mut lease = rig.sessions.lease(token).unwrap();
    let tag = lease.session().tag().as_str().to_owned();
    let own = plant_tmp(&rig, &tag, '1');
    let stale = rig.local.join(table_file_name(&id('f'), 99));
    fs::write(&stale, b"stale").unwrap();
    fs::write(rig.base_path(), b"not json").unwrap();
    run_view(&mut lease, &RealOps, 1).unwrap();
    assert_eq!(run_recover(&mut lease, &RealOps), Err(SessionCode::BaseDamaged));
    assert!(own.exists() && stale.exists());
    assert_eq!(fs::read(rig.base_path()).unwrap(), b"not json");
}

// ---------------------------------------------------------------- base_read

fn split_base_read(bytes: &[u8]) -> (u8, serde_json::Value, Vec<u8>) {
    let len = u32::from_le_bytes(bytes[1..5].try_into().unwrap()) as usize;
    let summary = if len == 0 { serde_json::Value::Null } else { serde_json::from_slice(&bytes[5..5 + len]).unwrap() };
    (bytes[0], summary, bytes[5 + len..].to_vec())
}

#[test]
fn base_read_answers_the_summary_and_the_table_bytes_of_the_base_and_writes_nothing() {
    let rig = Rig::new();
    adopt_first(&rig, 'a', 1, "st-a");
    let token = reopen(&rig);
    let mut lease = rig.sessions.lease(token).unwrap();
    let before = fs::read(rig.base_path()).unwrap();
    let (status, summary, table) = split_base_read(&run_base_read(&mut lease, &RealOps).unwrap());
    assert_eq!(status, BASE_READ_OK);
    assert_eq!(summary["base"]["snapId"], snap('a').as_str());
    assert_eq!(summary["base"]["state"], "st-a");
    assert_eq!(summary["table"], "ok");
    assert_eq!(table, b"table-a");
    assert_eq!(fs::read(rig.base_path()).unwrap(), before, "a read writes nothing");
}

#[test]
fn base_read_tells_missing_record_missing_or_damaged_table_and_damaged_record_apart() {
    {
        let rig = Rig::new();
        let token = rig.open().unwrap().token;
        let mut lease = rig.sessions.lease(token).unwrap();
        let (status, summary, table) = split_base_read(&run_base_read(&mut lease, &RealOps).unwrap());
        assert_eq!((status, summary, table.len()), (BASE_READ_MISSING, serde_json::Value::Null, 0));
    }
    let rig = Rig::new();
    adopt_first(&rig, 'a', 1, "st-a");
    let gen = record(&rig).base.unwrap().table_gen;
    let table_path = rig.local.join(table_file_name(&id('f'), gen));
    let token = reopen(&rig);
    let mut lease = rig.sessions.lease(token).unwrap();
    flip_file(&table_path, 0);
    let (status, summary, table) = split_base_read(&run_base_read(&mut lease, &RealOps).unwrap());
    assert_eq!((status, summary["table"].as_str(), table.len()), (BASE_READ_OK, Some("damaged"), 0));
    fs::remove_file(&table_path).unwrap();
    let (_, summary, _) = split_base_read(&run_base_read(&mut lease, &RealOps).unwrap());
    assert_eq!(summary["table"], "missing");
    drop(lease);
    fs::write(rig.base_path(), b"not json").unwrap();
    let token = reopen(&rig);
    let mut lease = rig.sessions.lease(token).unwrap();
    let (status, _, _) = split_base_read(&run_base_read(&mut lease, &RealOps).unwrap());
    assert_eq!(status, BASE_READ_DAMAGED);
    assert_eq!(fs::read(rig.base_path()).unwrap(), b"not json", "kept");
}

#[test]
fn base_read_over_a_newer_record_stops_newer() {
    let rig = Rig::new();
    let token = rig.open().unwrap().token;
    let mut lease = rig.sessions.lease(token).unwrap();
    fs::write(rig.base_path(), br#"{"v":2}"#).unwrap();
    assert_eq!(run_base_read(&mut lease, &RealOps), Err(SessionCode::Newer));
}

#[test]
fn s3_tablekeep_a_new_table_never_takes_a_generation_a_record_or_a_file_already_has() {
    let rig = Rig::new();
    adopt_first(&rig, 'a', 1, "st-a");
    let first_gen = record(&rig).base.unwrap().table_gen;
    let token = reopen(&rig);
    {
        let mut lease = rig.sessions.lease(token).unwrap();
        begin_run(&mut lease, snap('b').as_str(), 5);
        let prepared = run_prepare(&mut lease, &RealOps, Some("st-b"), b"table-b").unwrap();
        assert!(prepared.table_gen > first_gen);
    }
    let crashed = record(&rig).pending.unwrap().table_gen.unwrap();
    let token = reopen(&rig);
    let mut lease = rig.sessions.lease(token).unwrap();
    run_view(&mut lease, &RealOps, 3).unwrap();
    assert_eq!(run_recover(&mut lease, &RealOps).unwrap().tables_removed, 0, "the pending table is kept");
    begin_run(&mut lease, snap('c').as_str(), 6);
    let prepared = run_prepare(&mut lease, &RealOps, Some("st-c"), b"table-c").unwrap();
    assert!(prepared.table_gen > crashed, "begin cleared the pending generation, the file on disk still counts");
    assert_eq!(fs::read(rig.local.join(table_file_name(&id('f'), crashed))).unwrap(), b"table-b");
}

#[test]
fn a_prepare_that_keeps_the_state_needs_one_recorded_and_keeps_it() {
    let rig = Rig::new();
    let token = rig.open().unwrap().token;
    let mut lease = rig.sessions.lease(token).unwrap();
    begin_run(&mut lease, snap('a').as_str(), 5);
    assert_eq!(run_prepare(&mut lease, &RealOps, None, b"t"), Err(SessionCode::Order), "nothing recorded to keep");
    assert_eq!(run_prepare(&mut lease, &RealOps, Some("no good"), b"t"), Err(SessionCode::BadRequest));
    let first = run_prepare(&mut lease, &RealOps, Some("st-1"), b"t1").unwrap();
    let again = run_prepare(&mut lease, &RealOps, None, b"t2").unwrap();
    assert!(again.table_gen > first.table_gen);
    let pending = record(&rig).pending.unwrap();
    assert_eq!((pending.base_state.as_deref(), pending.table_gen), (Some("st-1"), Some(again.table_gen)));
}

// ---------------------------------------------------------------- S3-OWNTIP: repair

#[test]
fn s3_owntip_a_repair_re_uploads_into_new_packs_with_no_pending_push_and_commits_the_trimmed_table() {
    let rig = Rig::new();
    let closure = adopt_first(&rig, 'a', 1, "st-a");
    let adopted = record(&rig).base.unwrap();
    let token = reopen(&rig);
    let mut lease = rig.sessions.lease(token).unwrap();
    // Drop whichever pack holds the leaf.
    {
        let k = lease.session().obj_keys().unwrap();
        for (name, _) in listing_of(&rig) {
            if let ObjName::Pack(pid) = name {
                let idx = fs::read(file_of(&rig, &ObjName::PackIndex(pid.clone()))).unwrap();
                let index = open_index(&k, &pid, &idx).unwrap();
                if index.entries.iter().any(|e| e.oid == closure[0]) {
                    fs::remove_file(file_of(&rig, &ObjName::Pack(pid))).unwrap();
                }
            }
        }
    }
    run_view(&mut lease, &RealOps, 2).unwrap();
    assert_eq!(run_recover(&mut lease, &RealOps).unwrap().action, "none");
    run_repair_begin(&mut lease, &RealOps).unwrap();
    // A trusted leaf that rotted comes back as a mismatch and is not stored.
    let wrong = session_oid(&lease, 1, &plain_of(10, 99));
    assert_eq!(run_put_objects(&mut lease, &RealOps, &frame(1, wrong, &plain_of(300, 1))).unwrap()[0], PUT_MISMATCH);
    assert_eq!(put_one(&mut lease, 1, &plain_of(300, 1)).unwrap()[0], PUT_OK);
    run_repair_end(&mut lease, &RealOps, b"table-a-trimmed").unwrap();
    let after = record(&rig);
    assert!(after.pending.is_none(), "repair keeps no pending state");
    let base = after.base.unwrap();
    assert_eq!((&base.snap_id, &base.state, &base.manifest_oid), (&adopted.snap_id, &adopted.state, &adopted.manifest_oid));
    assert!(base.table_gen > adopted.table_gen);
    assert_eq!(base.table_check, table_check_of(b"table-a-trimmed"));
    assert_eq!(fs::read(rig.local.join(table_file_name(&id('f'), base.table_gen))).unwrap(), b"table-a-trimmed");
    assert!(!rig.local.join(table_file_name(&id('f'), adopted.table_gen)).exists(), "the old table goes");
    {
        let k = lease.session().obj_keys().unwrap();
        let view = build_view(lease.session().sink(), &k, &mut ViewCache::default(), &id('f'), &|| false).unwrap();
        assert!(view.locations.contains_key(&closure[0]), "the object has a complete location again");
    }
    // Back to idle: a push may begin.
    begin_run(&mut lease, snap('b').as_str(), 9);
}

#[test]
fn a_repair_without_a_table_changes_no_record_and_needs_a_view_without_newer() {
    let rig = Rig::new();
    adopt_first(&rig, 'a', 1, "st-a");
    let token = reopen(&rig);
    let mut lease = rig.sessions.lease(token).unwrap();
    assert_eq!(run_repair_begin(&mut lease, &RealOps), Err(SessionCode::Order), "no view yet");
    run_view(&mut lease, &RealOps, 2).unwrap();
    run_repair_begin(&mut lease, &RealOps).unwrap();
    assert_eq!(run_repair_begin(&mut lease, &RealOps), Err(SessionCode::Order), "already repairing");
    let before = fs::read(rig.base_path()).unwrap();
    run_repair_end(&mut lease, &RealOps, b"").unwrap();
    assert_eq!(fs::read(rig.base_path()).unwrap(), before);
    plant_root(&rig, &lease, 't', br#"{"rts":2}"#);
    run_view(&mut lease, &RealOps, 3).unwrap();
    assert_eq!(run_repair_begin(&mut lease, &RealOps), Err(SessionCode::Newer));
}

#[test]
fn a_repair_ends_only_from_repair_and_names_no_pack_in_pending() {
    let mut h = Harness::new();
    assert_eq!(h.with(|m, cx| m.repair_end(cx, b"t")), Err(SessionCode::Order));
    h.machine.repair_begin().unwrap();
    h.put(1, &plain_of(10, 1)).unwrap();
    h.with(|m, cx| m.repair_end(cx, b"t")).unwrap();
    assert_eq!(h.machine.phase(), Phase::Idle);
    assert_eq!(h.machine.published().len(), 1);
    assert_eq!(h.log.ops, vec!["repair-table:1".to_owned()], "no pending push was named");
}

#[test]
fn a_verified_push_cannot_be_verified_twice() {
    let rig = Rig::new();
    let token = rig.open().unwrap().token;
    let mut lease = rig.sessions.lease(token).unwrap();
    let closure = push_to_root(&mut lease, 'a', 1, "st-a", None, &[], &[]);
    assert_eq!(run_verify_with(&mut lease, &RealOps, &closure_bytes(&closure), VERIFY_FULL_LIMIT), Ok(()));
    assert_eq!(run_verify(&mut lease, &RealOps, &[]), Err(SessionCode::Order), "verified once");
}

// ---------------------------------------------------------------- S4a-CLOBBER, S4a-RECOVERPULL, S4a-PUSHREC

fn pull_target() -> PullTarget {
    PullTarget { state: "st-t".to_owned(), manifest_oid: "m-t".to_owned() }
}

fn pull_pre() -> PullPre {
    PullPre { state: "st-a".to_owned(), manifest_oid: "m-a".to_owned(), base_seq: 4, sides: Default::default(), omitted: Vec::new() }
}

/// The state B's push of `t` on A's base leaves: A adopted `a`, B's root `t` is in the folder.
fn b_pushed_t_on_a(rig: &Rig) {
    adopt_first(rig, 'a', 1, "st-a");
    let token = reopen(rig);
    let lease = rig.sessions.lease(token).unwrap();
    plant_root(rig, &lease, 't', &rjson(&snap('t'), Some(snap('a').as_str()), &[snap('a').as_str()], &[], "m-t"));
}

/// The state `pull_begin` of `t` leaves in the record: a pull pending next to the base.
fn pull_pending_of_t(rig: &Rig, stage: bool) {
    let mut file = record(rig);
    let present = |s: &Id26| *s == snap('t');
    file.begin_pull(&snap('t'), pull_target(), pull_pre(), &present, 6).expect("a pull pending");
    rig.base_store().write(&RealOps, &file).unwrap();
    if stage {
        let dir = rig.local.join("sync-stage").join(id('f').as_str()).join(snap('t').as_str());
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("x.rss"), b"staged").unwrap();
    }
}

fn stage_dirs(rig: &Rig) -> Vec<String> {
    let mut names: Vec<String> = match fs::read_dir(rig.local.join("sync-stage").join(id('f').as_str())) {
        Ok(entries) => entries.map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).collect(),
        Err(_) => Vec::new(),
    };
    names.sort();
    names
}

fn ds4() -> Rig {
    let rig = Rig::new();
    b_pushed_t_on_a(&rig);
    pull_pending_of_t(&rig, true);
    rig
}

fn begin_over(rig: &Rig, choice: Option<serde_json::Value>) -> Result<BeginReply, SessionCode> {
    let token = reopen(rig);
    let mut lease = rig.sessions.lease(token).unwrap();
    run_view(&mut lease, &RealOps, 7).expect("a view");
    run_begin(&mut lease, &RealOps, snap('c').as_str(), choice, 8)
}

#[test]
fn s4a_clobber_push_begin_never_replaces_a_pull_pending_with_or_without_a_choice() {
    let keep = Some(json!({ "kind": "keep" }));
    // DS4: the target is a tip beside the base. With a choice only precondition 1 ran before.
    let rig = ds4();
    let before = bytes_and_listing(&rig);
    assert_eq!(begin_over(&rig, keep.clone()), Err(SessionCode::PullPending), "ds4, with a choice");
    assert_eq!(begin_over(&rig, None), Err(SessionCode::PullPending), "ds4, without a choice: not not-fast-forward");
    assert_eq!(bytes_and_listing(&rig), before);
    assert_eq!(stage_dirs(&rig), vec![snap('t').as_str().to_owned()]);
    // DS6: the target's root left the folder; the base is the single tip, so the begin passes
    // precondition 2 and would have replaced the pull pending.
    let rig = ds4();
    fs::remove_file(file_of(&rig, &ObjName::Root(snap('t')))).unwrap();
    let before = bytes_and_listing(&rig);
    assert_eq!(begin_over(&rig, None), Err(SessionCode::PullPending), "ds6, without a choice");
    assert_eq!(begin_over(&rig, keep.clone()), Err(SessionCode::PullPending), "ds6, with a choice");
    assert_eq!(bytes_and_listing(&rig), before);
    assert_eq!(record(&rig).pending.unwrap().kind, "pull");
    // DS5: a join pull pending, no base, the folder holds the target only.
    let rig = Rig::new();
    let token = rig.open().unwrap().token;
    {
        let lease = rig.sessions.lease(token).unwrap();
        plant_root(&rig, &lease, 't', &rjson(&snap('t'), None, &[], &[], "m-t"));
    }
    let mut file = BaseFile::fresh(&id('f'));
    file.begin_pull(&snap('t'), pull_target(), pull_pre(), &|s: &Id26| *s == snap('t'), 6).unwrap();
    rig.base_store().write(&RealOps, &file).unwrap();
    let before = bytes_and_listing(&rig);
    assert_eq!(begin_over(&rig, None), Err(SessionCode::PullPending), "ds5, without a choice");
    assert_eq!(begin_over(&rig, keep), Err(SessionCode::PullPending), "ds5, with a choice");
    assert_eq!(bytes_and_listing(&rig), before);
}

#[test]
fn s4a_clobber_a_newer_view_stops_newer_first_and_ends_the_sessions_writes() {
    let rig = ds4();
    let token = reopen(&rig);
    let mut lease = rig.sessions.lease(token).unwrap();
    plant_root(&rig, &lease, 'n', br#"{"rts":2}"#);
    run_view(&mut lease, &RealOps, 7).unwrap();
    let before = bytes_and_listing(&rig);
    assert_eq!(run_begin(&mut lease, &RealOps, snap('c').as_str(), None, 8), Err(SessionCode::Newer));
    assert!(lease.session().writes_stopped(), "a newer view is not answered pull-pending");
    drop(lease);
    let token = reopen(&rig);
    let mut lease = rig.sessions.lease(token).unwrap();
    run_view(&mut lease, &RealOps, 7).unwrap();
    let keep = Some(json!({ "kind": "keep" }));
    assert_eq!(run_begin(&mut lease, &RealOps, snap('c').as_str(), keep, 8), Err(SessionCode::Newer));
    assert!(lease.session().writes_stopped());
    assert_eq!(bytes_and_listing(&rig), before);
}

#[test]
fn s4a_clobber_preconditions_answer_pull_pending_after_newer_and_before_the_tip_rules() {
    let w = World::new();
    w.root('a', &folder_root('a'));
    let view = build_view(&w.sink, &w.ks.obj(), &mut ViewCache::default(), &folder_id(), &|| false).unwrap();
    let pull_with = |base: Option<char>| {
        let mut file = BaseFile::fresh(&folder_id());
        if let Some(base) = base {
            file.begin_push(&snap(base), None, 1);
            file.prepare(1, &table_check_of(b"t"), Some("st")).unwrap();
            file.advance(&snap(base), "m", &[], &[]).unwrap();
        }
        file.begin_pull(&snap('t'), pull_target(), pull_pre(), &|_| true, 2).unwrap();
        BaseState::Ok(file)
    };
    for with_choice in [false, true] {
        // The target is a tip beside the base (the view holds `a` only; the base is `b`).
        assert_eq!(preconditions(&view, &pull_with(Some('b')), &folder_id(), with_choice), Err(SessionCode::PullPending));
        // The base is the single tip.
        assert_eq!(preconditions(&view, &pull_with(Some('a')), &folder_id(), with_choice), Err(SessionCode::PullPending));
        // No base.
        assert_eq!(preconditions(&view, &pull_with(None), &folder_id(), with_choice), Err(SessionCode::PullPending));
        // Newer comes first.
        assert_eq!(preconditions(&view, &BaseState::Newer, &folder_id(), with_choice), Err(SessionCode::Newer));
    }
    let w = World::new();
    w.root('a', br#"{"rts":2}"#);
    let newer = build_view(&w.sink, &w.ks.obj(), &mut ViewCache::default(), &folder_id(), &|| false).unwrap();
    for with_choice in [false, true] {
        assert_eq!(preconditions(&newer, &pull_with(Some('a')), &folder_id(), with_choice), Err(SessionCode::Newer));
    }
}

#[test]
fn s4a_recoverpull_recovery_over_a_pull_pending_answers_none_and_removes_only_orphan_stages() {
    for target_present in [true, false] {
        let rig = Rig::new();
        b_pushed_t_on_a(&rig);
        pull_pending_of_t(&rig, true);
        let orphan = rig.local.join("sync-stage").join(id('f').as_str()).join(snap('o').as_str());
        fs::create_dir_all(&orphan).unwrap();
        fs::write(orphan.join("x.rss"), b"orphan").unwrap();
        if !target_present {
            fs::remove_file(file_of(&rig, &ObjName::Root(snap('t')))).unwrap();
        }
        let token = reopen(&rig);
        let mut lease = rig.sessions.lease(token).unwrap();
        run_view(&mut lease, &RealOps, 7).unwrap();
        let before = fs::read(rig.base_path()).unwrap();
        let reply = run_recover(&mut lease, &RealOps).unwrap();
        assert_eq!((reply.action, reply.snap_id, reply.packs, reply.stages_removed), ("none", None, 0, 1), "present: {target_present}");
        assert_eq!(fs::read(rig.base_path()).unwrap(), before, "the record keeps its bytes");
        assert_eq!(stage_dirs(&rig), vec![snap('t').as_str().to_owned()], "the named stage stays");
        assert_eq!(lease.session().push_phase(), Phase::Idle);
        assert_eq!(run_verify(&mut lease, &RealOps, &[]), Err(SessionCode::Order), "no push was resumed");
    }
}

#[test]
fn s4a_recoverpull_a_stage_goes_even_over_a_run_that_began_no_pull_and_a_newer_view_deletes_nothing() {
    let rig = Rig::new();
    adopt_first(&rig, 'a', 1, "st-a");
    let orphan = rig.local.join("sync-stage").join(id('f').as_str()).join(snap('o').as_str());
    fs::create_dir_all(&orphan).unwrap();
    fs::write(orphan.join("x.rss"), b"orphan").unwrap();
    let token = reopen(&rig);
    let mut lease = rig.sessions.lease(token).unwrap();
    plant_root(&rig, &lease, 'n', br#"{"rts":2}"#);
    run_view(&mut lease, &RealOps, 7).unwrap();
    assert_eq!(run_recover(&mut lease, &RealOps), Err(SessionCode::Newer));
    assert!(orphan.exists(), "a newer view deletes nothing");
    fs::remove_file(file_of(&rig, &ObjName::Root(snap('n')))).unwrap();
    run_view(&mut lease, &RealOps, 8).unwrap();
    assert_eq!(run_recover(&mut lease, &RealOps).unwrap().stages_removed, 1);
    assert!(!orphan.exists());
    // A record that is not parsable keeps every stage, and the record.
    let orphan2 = rig.local.join("sync-stage").join(id('f').as_str()).join(snap('p').as_str());
    fs::create_dir_all(&orphan2).unwrap();
    fs::write(rig.base_path(), b"not json").unwrap();
    drop(lease);
    let token = reopen(&rig);
    let mut lease = rig.sessions.lease(token).unwrap();
    run_view(&mut lease, &RealOps, 9).unwrap();
    assert_eq!(run_recover(&mut lease, &RealOps), Err(SessionCode::BaseDamaged));
    assert!(orphan2.exists());
    assert_eq!(fs::read(rig.base_path()).unwrap(), b"not json");
}

/// A stage directory `local/sync-stage/<folder>/<snap>` holding one file.
fn plant_stage_of(rig: &Rig, folder: char, snap_char: char) -> PathBuf {
    let dir = rig.local.join("sync-stage").join(id(folder).as_str()).join(snap(snap_char).as_str());
    fs::create_dir_all(&dir).unwrap();
    fs::write(dir.join("x.rss"), b"staged").unwrap();
    dir
}

fn write_record_of(rig: &Rig, folder: char, bytes: &[u8]) {
    fs::write(rig.local.join(base_file_name(&id(folder))), bytes).unwrap();
}

#[test]
fn s4af_recover_reclaims_stages_of_folders_this_pc_no_longer_binds() {
    let rig = Rig::new();
    let stage_root = rig.local.join("sync-stage");
    // g: no record. Two stages go, then the empty folder directory.
    let (g1, g2) = (plant_stage_of(&rig, 'g', 'a'), plant_stage_of(&rig, 'g', 'b'));
    // h: a pull pending names p. Only p stays.
    let (hp, hq) = (plant_stage_of(&rig, 'h', 'p'), plant_stage_of(&rig, 'h', 'q'));
    let mut pulling = BaseFile::fresh(&id('h'));
    pulling.begin_pull(&snap('p'), pull_target(), pull_pre(), &|_| true, 2).unwrap();
    super::base::BaseStore::new(&rig.local, &id('h')).write(&RealOps, &pulling).unwrap();
    // i: a damaged record keeps everything.
    let i1 = plant_stage_of(&rig, 'i', 'a');
    write_record_of(&rig, 'i', b"not json");
    // j: a newer record keeps the stage; k: a newer record keeps an empty folder directory.
    let j1 = plant_stage_of(&rig, 'j', 'a');
    write_record_of(&rig, 'j', br#"{"v":2}"#);
    let k_dir = stage_root.join(id('k').as_str());
    fs::create_dir_all(&k_dir).unwrap();
    write_record_of(&rig, 'k', br#"{"v":2}"#);
    // Entries that are no stage folder.
    fs::write(stage_root.join("notes.txt"), b"x").unwrap();
    let not_an_id = stage_root.join("not-an-id");
    fs::create_dir_all(not_an_id.join("child")).unwrap();
    // The bound folder follows N9.
    let orphan = plant_stage_of(&rig, 'f', 'o');
    let token = rig.open().unwrap().token;
    let mut lease = rig.sessions.lease(token).unwrap();
    run_view(&mut lease, &RealOps, 7).unwrap();
    let reply = run_recover(&mut lease, &RealOps).unwrap();
    assert_eq!(reply.stages_removed, 2 + 1 + 1, "g's two, h's q and the bound folder's orphan");
    assert!(!g1.exists() && !g2.exists() && !stage_root.join(id('g').as_str()).exists(), "an empty folder directory over no record goes");
    assert!(hp.exists() && !hq.exists(), "the stage a pull pending names stays");
    assert!(stage_root.join(id('h').as_str()).exists());
    assert!(i1.exists(), "a damaged record keeps the stage");
    assert!(j1.exists(), "a newer record keeps the stage");
    assert!(k_dir.exists(), "an empty folder directory under a newer record stays");
    assert!(stage_root.join("notes.txt").exists() && not_an_id.join("child").exists(), "stray entries stay");
    assert!(!orphan.exists());
    // A link named like a stage folder is not followed and not removed.
    let outside = Scratch::new();
    let kept = outside.path().join("child");
    fs::create_dir_all(&kept).unwrap();
    let link = stage_root.join(id('m').as_str());
    if make_link(outside.path(), &link, true) {
        assert_eq!(run_recover(&mut lease, &RealOps).unwrap().stages_removed, 0);
        assert!(kept.exists(), "the target of a link is untouched");
        assert!(fs::symlink_metadata(&link).unwrap().file_type().is_symlink(), "the link stays");
    }
}

#[test]
fn a_root_with_an_unknown_feature_name_stops_the_recovery_and_the_repair_and_ends_the_sessions_writes() {
    let rig = Rig::new();
    adopt_first(&rig, 'a', 1, "st-a");
    let other = plant_stage_of(&rig, 'g', 'a');
    let token = reopen(&rig);
    let mut lease = rig.sessions.lease(token).unwrap();
    plant_root(&rig, &lease, 'n', &later_feature_root('n'));
    run_view(&mut lease, &RealOps, 7).unwrap();
    let before = bytes_and_listing(&rig);
    assert_eq!(run_recover(&mut lease, &RealOps), Err(SessionCode::Newer));
    assert_eq!(run_repair_begin(&mut lease, &RealOps), Err(SessionCode::Newer));
    assert!(lease.session().writes_stopped());
    assert!(other.exists());
    drop(lease);
    rig.sessions.close(&RealOps, token).unwrap();
    assert_eq!(bytes_and_listing(&rig), before, "the close included");
}

#[test]
fn s4af_recover_a_newer_view_deletes_no_other_folders_stage() {
    let rig = Rig::new();
    adopt_first(&rig, 'a', 1, "st-a");
    let other = plant_stage_of(&rig, 'g', 'a');
    let token = reopen(&rig);
    let mut lease = rig.sessions.lease(token).unwrap();
    plant_root(&rig, &lease, 'n', br#"{"rts":2}"#);
    run_view(&mut lease, &RealOps, 7).unwrap();
    assert_eq!(run_recover(&mut lease, &RealOps), Err(SessionCode::Newer));
    assert!(other.exists(), "a newer view deletes nothing of another folder");
    fs::remove_file(file_of(&rig, &ObjName::Root(snap('n')))).unwrap();
    run_view(&mut lease, &RealOps, 8).unwrap();
    assert_eq!(run_recover(&mut lease, &RealOps).unwrap().stages_removed, 1);
    assert!(!other.exists());
}

#[test]
fn s4a_pushrec_base_read_shows_a_pull_pending_with_its_members_and_a_push_record_is_unchanged() {
    let rig = ds4();
    let token = reopen(&rig);
    let mut lease = rig.sessions.lease(token).unwrap();
    let (status, summary, _) = split_base_read(&run_base_read(&mut lease, &RealOps).unwrap());
    assert_eq!(status, BASE_READ_OK);
    let pending = &summary["pending"];
    assert_eq!(pending["kind"], "pull");
    assert_eq!(pending["snapId"], snap('t').as_str());
    assert_eq!(pending["target"], json!({"state": "st-t", "manifestOid": "m-t"}));
    assert_eq!(pending["pre"]["baseSeq"], 4);
    assert_eq!((&pending["committing"], &pending["landed"], &pending["sideStarted"]), (&json!(false), &json!(false), &json!(false)));
    assert_eq!(pending["replacing"], json!([]));
    assert_eq!(summary["base"]["snapId"], snap('a').as_str());
    // A push pending shows none of the pull members.
    let rig = Rig::new();
    let token = rig.open().unwrap().token;
    {
        let mut lease = rig.sessions.lease(token).unwrap();
        run_view(&mut lease, &RealOps, 1).unwrap();
        run_begin(&mut lease, &RealOps, snap('a').as_str(), None, 5).unwrap();
    }
    let token = reopen(&rig);
    let mut lease = rig.sessions.lease(token).unwrap();
    let (_, summary, _) = split_base_read(&run_base_read(&mut lease, &RealOps).unwrap());
    let keys: Vec<&String> = summary["pending"].as_object().unwrap().keys().collect();
    assert!(keys.iter().all(|k| !["target", "pre", "replacing", "committing", "landed", "sideStarted"].contains(&k.as_str())), "{keys:?}");
}

// ---------------------------------------------------------------- S5N: the push side of the S5 record changes

/// A whole push of snap `c` up to its root, begun with `mark`, over a base chain `lineage`, the root naming
/// `supersedes`.
fn push_marked(lease: &mut Lease<'_>, c: char, seed: u8, mark: Option<&str>, lineage: &[&str], supersedes: &[&str]) -> Vec<Id32> {
    run_view(lease, &RealOps, 1).expect("a view");
    let mut body = json!({ "snapId": snap(c).as_str() });
    if let Some(mark) = mark {
        body["mark"] = json!(mark);
    }
    run_push_begin(lease, &RealOps, &serde_json::to_vec(&body).unwrap(), 5).expect("begin");
    let (leaf, tree) = (plain_of(300, seed), plain_of(200, seed.wrapping_add(1)));
    put_one(lease, 1, &leaf).unwrap();
    put_one(lease, 2, &tree).unwrap();
    let (leaf_oid, tree_oid) = (session_oid(lease, 1, &leaf), session_oid(lease, 2, &tree));
    run_prepare(lease, &RealOps, Some("st"), format!("table-{c}").as_bytes()).expect("prepare");
    let root = rjson(&snap(c), lineage.last().copied(), lineage, supersedes, &tree_oid.to_text());
    run_publish_root(lease, &RealOps, &root).expect("publish");
    vec![leaf_oid, tree_oid]
}

#[test]
fn s5n_mark_an_advance_copies_the_pending_mark_and_one_without_keeps_the_records() {
    let rig = Rig::new();
    let token = rig.open().unwrap().token;
    let mut lease = rig.sessions.lease(token).unwrap();
    let (a, b) = (snap('a'), snap('b'));
    let closure = push_marked(&mut lease, 'a', 1, Some("p-1"), &[], &[]);
    finish(&mut lease, &closure).expect("adopted");
    assert_eq!(record(&rig).mark.as_deref(), Some("p-1"));

    // The advance that a recovery of a new session finishes copies it too.
    let closure = push_marked(&mut lease, 'b', 3, Some("p-2"), &[a.as_str()], &[]);
    drop(lease);
    let mut lease = viewed(&rig);
    assert_eq!(run_recover(&mut lease, &RealOps).expect("recover").action, "present");
    finish(&mut lease, &closure).expect("adopted");
    assert_eq!(record(&rig).mark.as_deref(), Some("p-2"));

    let closure = push_marked(&mut lease, 'c', 5, None, &[a.as_str(), b.as_str()], &[]);
    finish(&mut lease, &closure).expect("adopted");
    assert_eq!(record(&rig).base.unwrap().snap_id, snap('c').as_str());
    assert_eq!(record(&rig).mark.as_deref(), Some("p-2"), "an advance without a mark leaves it");
}

#[test]
fn s5n_supersedes_a_push_stores_what_the_verified_root_superseded_and_an_empty_list_is_absent() {
    let rig = Rig::new();
    let token = rig.open().unwrap().token;
    let mut lease = rig.sessions.lease(token).unwrap();
    let (a, x, y) = (snap('a'), snap('o'), snap('p'));
    let closure = push_marked(&mut lease, 'a', 1, None, &[], &[x.as_str(), y.as_str()]);
    finish(&mut lease, &closure).expect("adopted");
    assert_eq!(record(&rig).base.unwrap().supersedes, [x.as_str(), y.as_str()]);
    let closure = push_marked(&mut lease, 'b', 3, None, &[a.as_str()], &[]);
    finish(&mut lease, &closure).expect("adopted");
    let file: serde_json::Value = serde_json::from_slice(&fs::read(rig.base_path()).unwrap()).unwrap();
    assert_eq!(file["base"]["snapId"], snap('b').as_str());
    assert!(file["base"].get("supersedes").is_none());
}

#[test]
fn s5n_phase_the_hash_pass_answers_after_a_failed_verify_and_in_no_phase_between_prepare_and_advance() {
    let rig = Rig::new();
    let data = AssetRig::new();
    data.write("a.bin", &plain_of(700, 8));
    let open = |p: &Path| open_asset_file(p);
    let env = AssetEnv { base: &data.base, open: &open, windows: false };
    let mut body = vec![0u8];
    body.extend_from_slice(&[0u8; 32]);
    body.extend_from_slice(&("assets/a.bin".len() as u32).to_le_bytes());
    body.extend_from_slice(b"assets/a.bin");

    let token = rig.open().unwrap().token;
    let mut lease = rig.sessions.lease(token).unwrap();
    let oid = session_oid(&lease, 3, &plain_of(700, 8));
    let hashes = |lease: &mut Lease<'_>| run_hash_assets(lease, &RealOps, &env, &body).map(|reply| reply[..33].to_vec());
    let answer: Vec<u8> = std::iter::once(PUT_OK).chain(oid.as_bytes().iter().copied()).collect();

    begin_run(&mut lease, snap('a').as_str(), 5);
    let (leaf, tree) = (plain_of(300, 1), plain_of(200, 2));
    put_one(&mut lease, 1, &leaf).unwrap();
    put_one(&mut lease, 2, &tree).unwrap();
    let closure = vec![session_oid(&lease, 1, &leaf), session_oid(&lease, 2, &tree)];
    run_prepare(&mut lease, &RealOps, Some("st-a"), b"table-a").expect("prepare");
    assert_eq!(hashes(&mut lease), Err(SessionCode::Order), "prepared");
    run_publish_root(&mut lease, &RealOps, &rjson(&snap('a'), None, &[], &[], &closure[1].to_text())).expect("publish");
    assert_eq!(hashes(&mut lease), Err(SessionCode::Order), "published");
    for pack in record(&rig).pending.unwrap().packs {
        fs::remove_file(file_of(&rig, &ObjName::Pack(Id26::parse(&pack).unwrap()))).unwrap();
    }
    assert_eq!(run_verify(&mut lease, &RealOps, &closure_bytes(&closure)), Err(SessionCode::VerifyFailed));
    assert_eq!(lease.session().push_phase(), Phase::Failed);
    assert_eq!(hashes(&mut lease), Ok(answer.clone()), "failed");
    assert_eq!(lease.session().push_phase(), Phase::Failed, "the hash pass leaves the phase");
    assert_eq!(put_one(&mut lease, 1, &leaf), Err(SessionCode::Order));

    // The next begin works, and a verified push refuses the hash pass again.
    let supersedes = snap('a');
    run_view(&mut lease, &RealOps, 2).expect("a view");
    run_begin(&mut lease, &RealOps, snap('b').as_str(), Some(json!({ "kind": "keep" })), 6).expect("begin");
    let (leaf, tree) = (plain_of(300, 11), plain_of(200, 12));
    put_one(&mut lease, 1, &leaf).unwrap();
    put_one(&mut lease, 2, &tree).unwrap();
    let closure = vec![session_oid(&lease, 1, &leaf), session_oid(&lease, 2, &tree)];
    run_prepare(&mut lease, &RealOps, Some("st-b"), b"table-b").expect("prepare");
    let root = rjson(&snap('b'), None, &[], &[supersedes.as_str()], &closure[1].to_text());
    run_publish_root(&mut lease, &RealOps, &root).expect("publish");
    run_verify(&mut lease, &RealOps, &closure_bytes(&closure)).expect("verified");
    assert_eq!(hashes(&mut lease), Err(SessionCode::Order), "verified");
}

// ================================================================ own pending packs with a damaged index

/// A push of `a` that flushed one pack and was killed before its root. Answers the pack.
fn killed_push(rig: &Rig, seed: u8) -> Id26 {
    let token = rig.open().unwrap().token;
    let mut lease = rig.sessions.lease(token).unwrap();
    begin_run(&mut lease, snap('a').as_str(), 5);
    put_one(&mut lease, 1, &plain_of(300, seed)).unwrap();
    run_flush_pack(&mut lease, &RealOps).unwrap();
    Id26::parse(&pending_of(rig).1[0]).unwrap()
}

fn flip_index(rig: &Rig, pack: &Id26) {
    flip_file(&file_of(rig, &ObjName::PackIndex(pack.clone())), 100);
}

fn both_files(rig: &Rig, pack: &Id26) -> bool {
    file_of(rig, &ObjName::Pack(pack.clone())).exists() && file_of(rig, &ObjName::PackIndex(pack.clone())).exists()
}

/// Two objects, the commit point and the root of `c`, in a lease whose begin is done. The root
/// has to supersede every root of this PC that failed its verify.
fn publish_after_begin(lease: &mut Lease<'_>, c: char, seed: u8, supersedes: &[&str]) -> Vec<Id32> {
    let (leaf, tree) = (plain_of(300, seed), plain_of(200, seed.wrapping_add(1)));
    put_one(lease, 1, &leaf).unwrap();
    put_one(lease, 2, &tree).unwrap();
    let (leaf_oid, tree_oid) = (session_oid(lease, 1, &leaf), session_oid(lease, 2, &tree));
    run_prepare(lease, &RealOps, Some("st-own"), b"table-own").expect("prepare");
    run_publish_root(lease, &RealOps, &rjson(&snap(c), None, &[], supersedes, &tree_oid.to_text())).expect("publish");
    vec![leaf_oid, tree_oid]
}

fn need_of(lease: &mut Lease<'_>, seed: u8) -> Result<Vec<u8>, SessionCode> {
    let oid = session_oid(lease, 1, &plain_of(300, seed));
    let mut item = oid.as_bytes().to_vec();
    item.push(0);
    run_need(lease, &RealOps, &item)
}

#[test]
fn s6_own_a_killed_push_with_a_damaged_index_is_left_out_by_the_next_begin() {
    let rig = Rig::new();
    let pack = killed_push(&rig, 40);
    flip_index(&rig, &pack);
    let token = reopen(&rig);
    let mut lease = rig.sessions.lease(token).unwrap();
    begin_run(&mut lease, snap('b').as_str(), 6);
    let carried = pending_of(&rig).1;
    let closure = publish_after_begin(&mut lease, 'b', 40, &[]);
    assert_eq!(finish(&mut lease, &closure), Ok(()));
    assert!(!carried.contains(&pack.as_str().to_owned()), "the new pending does not name the pack");
    assert!(both_files(&rig, &pack), "nothing is deleted");
}

#[test]
fn s6_own_a_recorded_choice_drops_the_pack_too_with_or_without_the_root_present() {
    for present in [false, true] {
        let rig = Rig::new();
        let pack = if present {
            adopt_first(&rig, 'a', 1, "st-a");
            let token = reopen(&rig);
            let mut lease = rig.sessions.lease(token).unwrap();
            push_to_root(&mut lease, 'b', 40, "st-b", Some(snap('a').as_str()), &[snap('a').as_str()], &[]);
            Id26::parse(&pending_of(&rig).1[0]).unwrap()
        } else {
            killed_push(&rig, 40)
        };
        flip_index(&rig, &pack);
        let token = reopen(&rig);
        let mut lease = rig.sessions.lease(token).unwrap();
        run_view(&mut lease, &RealOps, 1).unwrap();
        run_begin(&mut lease, &RealOps, snap('c').as_str(), Some(json!({ "kind": "keep" })), 6).expect("a begin");
        let closure = publish_after_begin(&mut lease, 'c', 40, &[]);
        assert_eq!(finish(&mut lease, &closure), Ok(()), "present {present}");
        assert!(both_files(&rig, &pack), "present {present}");
    }
}

#[test]
fn s6_own_an_index_damaged_at_the_same_size_is_read_from_disk_by_a_new_session() {
    let rig = Rig::new();
    let pack = killed_push(&rig, 40);
    {
        let token = reopen(&rig);
        let mut lease = rig.sessions.lease(token).unwrap();
        run_view(&mut lease, &RealOps, 1).unwrap();
    }
    flip_index(&rig, &pack);
    let token = reopen(&rig);
    let mut lease = rig.sessions.lease(token).unwrap();
    run_view(&mut lease, &RealOps, 1).unwrap();
    assert_eq!(need_of(&mut lease, 40), Ok(vec![1]), "the lost object is uploaded again");
    run_begin(&mut lease, &RealOps, snap('b').as_str(), None, 6).expect("a begin");
    let closure = publish_after_begin(&mut lease, 'b', 40, &[]);
    assert_eq!(finish(&mut lease, &closure), Ok(()));
}

#[test]
fn s6_own_a_pack_a_pull_took_over_is_left_out_by_keep_mine_cold_and_warm() {
    for warm in [false, true] {
        let mut rig = Rig::new();
        let packs = pulled_over_part(&rig, "pending");
        let pack = Id26::parse(&packs[0]).unwrap();
        flip_index(&rig, &pack);
        if !warm {
            rig.sessions.revoke_on_reload();
            rig.sessions = Arc::new(SessionState::new());
        }
        let token = reopen(&rig);
        let mut lease = rig.sessions.lease(token).unwrap();
        run_view(&mut lease, &RealOps, 1).unwrap();
        let body = push_body('c', json!({ "choice": { "kind": "keep" }, "over": over_pull('t', "pending") }));
        run_push_begin(&mut lease, &RealOps, &body, 9).expect("a push over the pull");
        let closure = publish_after_begin(&mut lease, 'c', 40, &[]);
        assert_eq!(finish(&mut lease, &closure), Ok(()), "warm {warm}");
        assert!(both_files(&rig, &pack), "warm {warm}");
    }
}

#[test]
fn s6_own_damage_after_the_first_view_fails_this_run_and_the_next_one_publishes() {
    let rig = Rig::new();
    let pack = killed_push(&rig, 40);
    {
        let token = reopen(&rig);
        let mut lease = rig.sessions.lease(token).unwrap();
        run_view(&mut lease, &RealOps, 1).unwrap();
        flip_index(&rig, &pack);
        run_begin(&mut lease, &RealOps, snap('b').as_str(), None, 6).expect("a begin");
        let closure = publish_after_begin(&mut lease, 'b', 40, &[]);
        assert_eq!(finish(&mut lease, &closure), Err(SessionCode::VerifyFailed));
    }
    let token = reopen(&rig);
    let mut lease = rig.sessions.lease(token).unwrap();
    begin_run(&mut lease, snap('c').as_str(), 7);
    let closure = publish_after_begin(&mut lease, 'c', 40, &[snap('b').as_str()]);
    assert_eq!(finish(&mut lease, &closure), Ok(()));
}

#[test]
fn s6_own_a_short_index_is_carried_on_and_its_objects_are_uploaded_again() {
    let rig = Rig::new();
    let pack = killed_push(&rig, 40);
    let path = file_of(&rig, &ObjName::PackIndex(pack.clone()));
    let bytes = fs::read(&path).unwrap();
    fs::write(&path, &bytes[..bytes.len() - 5]).unwrap();
    let token = reopen(&rig);
    let mut lease = rig.sessions.lease(token).unwrap();
    run_view(&mut lease, &RealOps, 1).unwrap();
    assert_eq!(need_of(&mut lease, 40), Ok(vec![1]));
    run_begin(&mut lease, &RealOps, snap('b').as_str(), None, 6).expect("a begin");
    assert!(pending_of(&rig).1.contains(&pack.as_str().to_owned()), "a short index is not damaged");
    let closure = publish_after_begin(&mut lease, 'b', 40, &[]);
    assert_eq!(finish(&mut lease, &closure), Ok(()));
}

// ---------------------------------------------------------------- the body of a byte command

/// The text the page sends for `obj_open` of kind 1, the oid bytes 0 to 31 and 3 bytes.
const OPEN_TEXT: &str = "AQABAgMEBQYHCAkKCwwNDg8QERITFBUWFxgZGhscHR4fAwAAAAAAAAA=";

#[test]
fn a_raw_body_passes_on_both_platforms_and_the_text_form_only_on_a_phone() {
    let mut opening = vec![1u8];
    opening.extend(0u8..32);
    opening.extend_from_slice(&3u64.to_le_bytes());
    for allowed in [false, true] {
        assert_eq!(sync_body(&InvokeBody::Raw(opening.clone()), allowed), Some(opening.clone()));
    }
    let text = InvokeBody::Json(json!({ "bodyBase64": OPEN_TEXT }));
    assert_eq!(sync_body(&text, true), Some(opening));
    assert_eq!(sync_body(&text, false), None);
}

#[test]
fn any_other_body_is_refused_and_the_size_is_not_capped() {
    for value in [
        json!({ "other": OPEN_TEXT }),
        json!({ "bodyBase64": OPEN_TEXT, "extra": 1 }),
        json!({ "bodyBase64": "!!!!" }),
        json!({ "bodyBase64": "YQ" }),
        json!({ "bodyBase64": 7 }),
        json!({}),
        json!([1, 2, 3]),
        json!(null),
        json!("YWJj"),
    ] {
        assert_eq!(sync_body(&InvokeBody::Json(value.clone()), true), None, "{value}");
    }
    let large = plain_of(8 * 1024 * 1024 + 3, 4);
    let text = base64::engine::general_purpose::STANDARD.encode(&large);
    assert_eq!(sync_body(&InvokeBody::Json(json!({ "bodyBase64": text })), true), Some(large));
}

/// The text of the function that starts at `from`.
fn function_at(text: &str, from: usize) -> &str {
    let rest = &text[from..];
    &rest[..rest.find("\n}\n").expect("the function ends")]
}

#[test]
fn every_command_that_takes_bytes_reads_them_through_sync_body() {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("src").join("sync_folder");
    let mut readers = Vec::new();
    for entry in fs::read_dir(dir).unwrap() {
        let path = entry.unwrap().path();
        let name = path.file_name().unwrap().to_string_lossy().into_owned();
        if !name.ends_with(".rs") || name.starts_with("tests_") || name.starts_with("test_") {
            continue;
        }
        let text = fs::read_to_string(path).unwrap().replace("\r\n", "\n");
        let raw_calls = text.matches("raw_body(").count();
        assert_eq!(raw_calls, usize::from(name == "mod.rs"), "{name}");
        for (at, _) in text.match_indices("sync_body(request.body()") {
            assert!(text[at..].starts_with("sync_body(request.body(), super::BODY_TEXT_ALLOWED)"), "{name}");
        }
        for (at, _) in text.match_indices("\n#[tauri::command]\n") {
            let body = function_at(&text, at + 1);
            if !body.contains("tauri::ipc::Request") {
                continue;
            }
            let reads = if body.contains("raw_of(&request)") {
                let helper = text.find("\nfn raw_of(").expect("the helper");
                function_at(&text, helper + 1).contains("sync_body(request.body()")
            } else {
                body.contains("sync_body(request.body()")
            };
            assert!(reads, "{name}: {}", body.lines().nth(1).unwrap_or_default());
            readers.push(name.clone());
        }
    }
    assert_eq!(readers.len(), 27);
    let module = include_str!("mod.rs");
    assert!(module.contains("const BODY_TEXT_ALLOWED: bool = cfg!(target_os = \"android\");"));
}
