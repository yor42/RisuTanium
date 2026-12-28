//! Rows of the key session: S3-BIND, S3-FORGET, S3-RELOAD, S3-SESSION and the Rust side of
//! S3-KEYS. `cargo test --lib sync_folder::tests_session` selects them. The folder is a real
//! scratch directory with a real marker, the record and the base files live beside it, and
//! the sink is the desktop sink. Synthetic data only.

use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Arc, Barrier};
use std::time::Duration;

use serde_json::json;

use super::base::{base_file_name, table_file_name, BaseFile, BaseState, BaseStore};
use super::keys::RAW_KEYS_LEN;
use super::record::{record_file_path, Bind, RecordState, RootRec, SyncState};
use super::session::{usable_base, OpenReply, SessionCode, SessionState};
use super::sink::Id26;
use super::slots::build_marker_at;
use super::test_util::{is_code_text, FaultOps, Scratch, AT};
use crate::durable_write::RealOps;

pub(super) fn id(c: char) -> Id26 {
    Id26::parse(&c.to_string().repeat(26)).expect("a valid id")
}

pub(super) fn folder() -> Id26 {
    id('f')
}

pub(super) fn raw_keys() -> Vec<u8> {
    (1..=RAW_KEYS_LEN as u8).collect()
}

pub(super) fn is_zero(bytes: &[u8]) -> bool {
    bytes.iter().all(|b| *b == 0)
}

pub(super) struct Rig {
    _scratch: Scratch,
    pub(super) local: PathBuf,
    pub(super) folder_dir: PathBuf,
    pub(super) state: SyncState,
    pub(super) sessions: Arc<SessionState>,
}

impl Rig {
    pub(super) fn new() -> Rig {
        Rig::with(Arc::new(SessionState::new()), |_| SyncState::new())
    }

    /// `make_state` builds the record state, which may close over the sessions.
    fn with(sessions: Arc<SessionState>, make_state: impl FnOnce(&Arc<SessionState>) -> SyncState) -> Rig {
        let scratch = Scratch::new();
        let local = scratch.path().join("local");
        let folder_dir = scratch.path().join("folder");
        fs::create_dir_all(&local).unwrap();
        fs::create_dir_all(&folder_dir).unwrap();
        let folder_dir = fs::canonicalize(&folder_dir).unwrap();
        fs::write(folder_dir.join("risutanium-sync.json"), build_marker_at(&folder(), 1_000)).unwrap();
        let state = make_state(&sessions);
        let rig = Rig { _scratch: scratch, local, folder_dir, state, sessions };
        rig.pick();
        rig
    }

    pub(super) fn record_path(&self) -> PathBuf {
        record_file_path(&self.local)
    }

    fn pick(&self) {
        let canon = self.folder_dir.to_str().unwrap().to_owned();
        self.state.pick_root(&RealOps, &self.record_path(), RootRec::path(canon, "Leaf".into(), AT)).expect("pick");
    }

    fn record_bytes(&self) -> Vec<u8> {
        fs::read(self.record_path()).unwrap()
    }

    fn open_with(&self, raw: &mut [u8], header: &str) -> Result<OpenReply, SessionCode> {
        self.sessions.open(&self.state, &RealOps, &self.local, raw, header)
    }

    pub(super) fn open(&self) -> Result<OpenReply, SessionCode> {
        let mut raw = raw_keys();
        self.open_with(&mut raw, folder().as_str())
    }

    fn folders(&self) -> serde_json::Value {
        match self.state.observe(&RealOps, &self.record_path()).0 {
            RecordState::Ok(record) => serde_json::Value::Object(record.folders),
            other => panic!("{other:?}"),
        }
    }

    pub(super) fn base_store(&self) -> BaseStore {
        BaseStore::new(&self.local, &folder())
    }

    pub(super) fn base_path(&self) -> PathBuf {
        self.local.join(base_file_name(&folder()))
    }
}

// ---------------------------------------------------------------- S3-BIND

#[test]
fn s3_bind_the_first_open_writes_the_folder_id_and_a_later_one_writes_nothing() {
    let rig = Rig::new();
    assert_eq!(rig.folders(), json!({}));
    let reply = rig.open().expect("open");
    assert!(reply.newly_bound);
    assert_eq!(rig.folders(), json!({ folder().as_str(): {} }));
    rig.sessions.close(&RealOps, reply.token).unwrap();
    // Re-spell the record so a rewrite shows: the same content, other bytes.
    let pretty = serde_json::to_vec_pretty(&serde_json::from_slice::<serde_json::Value>(&rig.record_bytes()).unwrap()).unwrap();
    fs::write(rig.record_path(), &pretty).unwrap();
    let again = rig.open().expect("open again");
    assert!(!again.newly_bound);
    assert_eq!(rig.record_bytes(), pretty, "Bound writes nothing");
}

#[test]
fn s3_bind_another_folder_id_writes_nothing_and_installs_no_key_and_issues_no_token() {
    let rig = Rig::new();
    rig.state.update(&RealOps, &rig.record_path(), |folders| drop(folders.insert(id('g').as_str().to_owned(), json!({})))).unwrap();
    let before = rig.record_bytes();
    let mut raw = raw_keys();
    assert_eq!(rig.open_with(&mut raw, folder().as_str()), Err(SessionCode::FolderChanged));
    assert_eq!(rig.record_bytes(), before, "FolderChanged writes nothing");
    assert!(is_zero(&raw), "the raw body is zero");
    assert_eq!(rig.sessions.key_installs(), 0, "no key before the bind decision");
    assert_eq!(rig.sessions.issued(), 0, "no token");
    assert!(!rig.state.running() && rig.sessions.is_empty());
}

#[test]
fn s3_bind_a_header_that_differs_from_the_marker_is_folder_changed_before_any_key() {
    let rig = Rig::new();
    let before = rig.record_bytes();
    let mut raw = raw_keys();
    assert_eq!(rig.open_with(&mut raw, id('h').as_str()), Err(SessionCode::FolderChanged));
    let mut raw = raw_keys();
    assert_eq!(rig.open_with(&mut raw, "not-an-id"), Err(SessionCode::FolderChanged));
    assert!(is_zero(&raw));
    assert_eq!(rig.record_bytes(), before);
    assert_eq!((rig.sessions.key_installs(), rig.sessions.issued()), (0, 0));
    assert!(!rig.state.running());
}

#[test]
fn s3_bind_a_changed_root_at_is_refused_and_writes_nothing() {
    let rig = Rig::new();
    let before = rig.record_bytes();
    assert_eq!(rig.state.bind(&RealOps, &rig.record_path(), folder().as_str(), AT + 1), Ok(Bind::RootChanged));
    assert_eq!(rig.record_bytes(), before);
    assert_eq!(rig.state.bind(&RealOps, &rig.record_path(), folder().as_str(), AT), Ok(Bind::NewlyBound));
    assert_eq!(rig.state.bind(&RealOps, &rig.record_path(), folder().as_str(), AT), Ok(Bind::Bound));
    assert_eq!(rig.state.bind(&RealOps, &rig.record_path(), id('g').as_str(), AT), Ok(Bind::FolderChanged));
}

#[test]
fn s3_bind_a_record_that_is_not_honoured_is_not_bound_over() {
    let rig = Rig::new();
    fs::write(rig.record_path(), br#"{"v":2}"#).unwrap();
    let mut raw = raw_keys();
    assert_eq!(rig.open_with(&mut raw, folder().as_str()), Err(SessionCode::NotBound));
    assert!(is_zero(&raw));
    assert_eq!(rig.record_bytes(), br#"{"v":2}"#);
    assert!(!rig.state.running());
}

#[test]
fn s3_bind_two_racing_binds_of_different_ids_leave_exactly_one_winner() {
    let rig = Arc::new(Rig::new());
    let barrier = Arc::new(Barrier::new(2));
    let spawn = |c: char| {
        let (rig, barrier) = (Arc::clone(&rig), Arc::clone(&barrier));
        std::thread::spawn(move || {
            barrier.wait();
            rig.state.bind(&RealOps, &rig.record_path(), id(c).as_str(), AT)
        })
    };
    let (a, b) = (spawn('a'), spawn('b'));
    let mut outcomes = vec![a.join().unwrap().unwrap(), b.join().unwrap().unwrap()];
    outcomes.sort_by_key(|o| format!("{o:?}"));
    assert_eq!(outcomes, vec![Bind::FolderChanged, Bind::NewlyBound]);
    assert_eq!(rig.folders().as_object().unwrap().len(), 1);
}

// ---------------------------------------------------------------- S3-FORGET

#[test]
fn s3_forget_a_re_pick_of_the_same_folder_is_newly_bound_over_the_old_base_files() {
    let rig = Rig::new();
    let first = rig.open().unwrap();
    rig.sessions.close(&RealOps, first.token).unwrap();
    let store = rig.base_store();
    let mut file = BaseFile::fresh(&folder());
    file.begin_push(&id('a'), None, 1);
    store.commit_prepare(&RealOps, &mut file, 1, b"table", Some("st")).unwrap();
    store.commit_advance(&RealOps, &mut file, &id('a'), "man", &[], &[]).unwrap();
    let record_before = fs::read(rig.base_path()).unwrap();
    let table_path = rig.local.join(table_file_name(&folder(), 1));
    let table_before = fs::read(&table_path).unwrap();
    rig.state.forget(&RealOps, &rig.record_path()).unwrap();
    assert_eq!(rig.folders(), json!({}));
    rig.pick();
    let again = rig.open().unwrap();
    assert!(again.newly_bound, "a re-pick binds again");
    assert_eq!(fs::read(rig.base_path()).unwrap(), record_before, "forget keeps the base record");
    assert_eq!(fs::read(&table_path).unwrap(), table_before, "forget keeps the table");
    assert!(matches!(store.read(&RealOps), BaseState::Ok(back) if back.base.is_some()));
}

// ---------------------------------------------------------------- S3-RELOAD

#[test]
fn s3_reload_an_idle_session_is_wiped_released_and_gone() {
    let rig = Rig::new();
    let reply = rig.open().unwrap();
    {
        let lease = rig.sessions.lease(reply.token).unwrap();
        assert_eq!(&lease.session().keys().probe()[..], &raw_keys()[..], "the keys were installed");
    }
    assert!(rig.state.running());
    rig.sessions.revoke_on_reload();
    assert!(!rig.state.running(), "the run is released");
    assert!(rig.sessions.is_empty());
    let retired = rig.sessions.retired_keys();
    assert_eq!(retired.len(), 1);
    assert!(is_zero(&retired[0]), "the keys probe zero");
    assert_eq!(rig.sessions.lease(reply.token).err(), Some(SessionCode::SessionGone));
    assert_eq!(rig.sessions.close(&RealOps, reply.token), Err(SessionCode::SessionGone));
}

#[test]
fn s3_reload_during_an_in_flight_call_ends_at_the_next_boundary() {
    let rig = Rig::new();
    let reply = rig.open().unwrap();
    let mut lease = rig.sessions.lease(reply.token).unwrap();
    assert_eq!(lease.checkpoint(), Ok(()));
    rig.sessions.revoke_on_reload();
    assert!(rig.state.running(), "the in-flight call still owns the run");
    assert_eq!(lease.checkpoint(), Err(SessionCode::SessionGone));
    assert!(is_zero(&lease.session().keys().probe()), "the keys are wiped at the boundary");
    drop(lease);
    assert!(!rig.state.running(), "the run is released when the call ends");
    assert!(rig.sessions.is_empty());
    assert!(rig.sessions.retired_keys().iter().all(|keys| is_zero(keys)));
    assert_eq!(rig.sessions.lease(reply.token).err(), Some(SessionCode::SessionGone));
}

#[test]
fn s3_reload_without_a_session_changes_nothing() {
    let rig = Rig::new();
    rig.sessions.revoke_on_reload();
    assert!(rig.sessions.is_empty() && !rig.state.running());
    assert!(rig.open().is_ok(), "the next page opens normally");
}

#[test]
fn s3_reload_during_an_open_never_installs_its_session() {
    let sessions = Arc::new(SessionState::new());
    let armed = Arc::new(AtomicBool::new(false));
    let rig = Rig::with(Arc::clone(&sessions), |sessions| {
        let (sessions, armed) = (Arc::clone(sessions), Arc::clone(&armed));
        SyncState::with_hook(Arc::new(move || {
            if armed.load(Ordering::SeqCst) {
                sessions.revoke_on_reload();
            }
        }))
    });
    armed.store(true, Ordering::SeqCst);
    let mut raw = raw_keys();
    assert_eq!(rig.open_with(&mut raw, folder().as_str()), Err(SessionCode::SessionGone));
    assert!(is_zero(&raw));
    assert!(!rig.state.running() && rig.sessions.is_empty());
    assert!(rig.sessions.retired_keys().iter().all(|keys| is_zero(keys)));
}

// ---------------------------------------------------------------- S3-SESSION

#[test]
fn s3_session_a_concurrent_call_answers_busy_and_does_not_block() {
    let rig = Arc::new(Rig::new());
    let reply = rig.open().unwrap();
    let lease = rig.sessions.lease(reply.token).unwrap();
    assert_eq!(rig.sessions.lease(reply.token).err(), Some(SessionCode::Busy));
    assert_eq!(rig.sessions.close(&RealOps, reply.token), Err(SessionCode::Busy));
    let (tx, rx) = mpsc::channel();
    let other = Arc::clone(&rig);
    let token = reply.token;
    let worker = std::thread::spawn(move || {
        let _ = tx.send(other.sessions.lease(token).err());
    });
    let answer = rx.recv_timeout(Duration::from_secs(2)).expect("the second call answers at once");
    assert_eq!(answer, Some(SessionCode::Busy));
    worker.join().unwrap();
    drop(lease);
    assert!(rig.sessions.lease(reply.token).is_ok(), "the session is back after the call");
}

#[test]
fn s3_session_the_run_lock_refuses_pick_forget_a_second_open_and_slot_commands() {
    let rig = Rig::new();
    let reply = rig.open().unwrap();
    assert!(rig.state.running());
    assert_eq!(
        rig.state.pick_root(&RealOps, &rig.record_path(), RootRec::path("x".into(), "x".into(), AT)),
        Err(super::SyncCode::Busy)
    );
    assert_eq!(rig.state.forget(&RealOps, &rig.record_path()), Err(super::SyncCode::Busy));
    let mut raw = raw_keys();
    assert_eq!(rig.open_with(&mut raw, folder().as_str()), Err(SessionCode::Busy));
    assert!(is_zero(&raw));
    assert!(rig.sessions.lease(reply.token).is_ok(), "the refused open did not disturb the session");
    assert_eq!(
        super::slots::run_on_bound_sink(&rig.state, &rig.record_path(), |sink| super::slots::slots_list(sink)).err(),
        Some(super::slots::SlotsCode::Busy)
    );
    rig.sessions.close(&RealOps, reply.token).unwrap();
    assert!(!rig.state.running());
    rig.pick();
}

// ---------------------------------------------------------------- S3-KEYS (Rust side)

#[test]
fn s3_keys_the_raw_body_is_zero_after_every_outcome() {
    let rig = Rig::new();
    let mut ok = raw_keys();
    let reply = rig.open_with(&mut ok, folder().as_str()).unwrap();
    assert!(is_zero(&ok), "after success");
    rig.sessions.close(&RealOps, reply.token).unwrap();
    let mut short = vec![7u8; RAW_KEYS_LEN - 1];
    assert_eq!(rig.open_with(&mut short, folder().as_str()), Err(SessionCode::BadKeyBody));
    assert!(is_zero(&short), "after a body of the wrong length");
    fs::remove_file(rig.folder_dir.join("risutanium-sync.json")).unwrap();
    let mut no_marker = raw_keys();
    assert_eq!(rig.open_with(&mut no_marker, folder().as_str()), Err(SessionCode::MarkerNotOk));
    assert!(is_zero(&no_marker), "after a folder without a marker");
    assert!(!rig.state.running());
}

#[test]
fn s3_keys_close_wipes_the_keys_and_releases_the_run() {
    let rig = Rig::new();
    let reply = rig.open().unwrap();
    rig.sessions.close(&RealOps, reply.token).unwrap();
    assert!(!rig.state.running() && rig.sessions.is_empty());
    let retired = rig.sessions.retired_keys();
    assert_eq!(retired.len(), 1);
    assert!(is_zero(&retired[0]));
    assert_eq!(rig.sessions.close(&RealOps, reply.token), Err(SessionCode::SessionGone), "a second close is gone");
}

#[test]
fn a_wrong_token_is_session_gone_and_the_session_stays() {
    let rig = Rig::new();
    let reply = rig.open().unwrap();
    assert_eq!(rig.sessions.lease(reply.token + 1).err(), Some(SessionCode::SessionGone));
    assert_eq!(rig.sessions.close(&RealOps, reply.token + 1), Err(SessionCode::SessionGone));
    assert!(rig.state.running());
    assert!(rig.sessions.lease(reply.token).is_ok());
}

// ---------------------------------------------------------------- base record at close

#[test]
fn a_dirty_base_record_is_written_once_at_close() {
    let rig = Rig::new();
    let store = rig.base_store();
    store.write(&RealOps, &BaseFile::fresh(&folder())).unwrap();
    let reply = rig.open().unwrap();
    {
        let mut lease = rig.sessions.lease(reply.token).unwrap();
        let changed = lease.session_mut().edit_base(&RealOps, |file| drop(file.seen.insert("r".into(), json!({"n": 1}))));
        assert!(changed);
    }
    match store.read(&RealOps) {
        BaseState::Ok(file) => assert!(file.seen.is_empty(), "nothing is written before the close"),
        other => panic!("{other:?}"),
    }
    rig.sessions.close(&RealOps, reply.token).unwrap();
    match store.read(&RealOps) {
        BaseState::Ok(file) => assert_eq!(file.seen.get("r"), Some(&json!({"n": 1}))),
        other => panic!("{other:?}"),
    }
}

#[test]
fn a_record_write_that_failed_stays_dirty_is_remembered_and_is_carried_by_the_close() {
    let rig = Rig::new();
    let store = rig.base_store();
    store.write(&RealOps, &BaseFile::fresh(&folder())).unwrap();
    let reply = rig.open().unwrap();
    let ops = FaultOps::new();
    {
        let mut lease = rig.sessions.lease(reply.token).unwrap();
        let session = lease.session_mut();
        assert!(session.edit_base(&ops, |file| drop(file.seen.insert("r".into(), json!({"n": 1})))));
        assert!(!session.store().write_failed());
        ops.fail_writes();
        assert_eq!(session.flush_base(&ops), Err(SessionCode::Io));
        ops.heal();
        assert!(session.store().write_failed());
    }
    rig.sessions.close(&ops, reply.token).unwrap();
    match store.read(&RealOps) {
        BaseState::Ok(file) => assert_eq!(file.seen.get("r"), Some(&json!({"n": 1})), "the close wrote what the failed write held"),
        other => panic!("{other:?}"),
    }
}

#[test]
fn a_later_record_write_that_succeeds_does_not_clear_the_remembered_failure() {
    let rig = Rig::new();
    let reply = rig.open().unwrap();
    let ops = FaultOps::new();
    let mut lease = rig.sessions.lease(reply.token).unwrap();
    let session = lease.session_mut();
    ops.fail_writes();
    assert!(session.store().write(&ops, &BaseFile::fresh(&folder())).is_err());
    ops.heal();
    session.store().write(&ops, &BaseFile::fresh(&folder())).unwrap();
    assert!(session.store().write_failed());
}

#[test]
fn s4bd_flushowed_a_close_that_writes_dirty_view_state_keeps_the_member() {
    let rig = Rig::new();
    let store = rig.base_store();
    let mut owing = BaseFile::fresh(&folder());
    owing.flush_owed = Some(true);
    store.write(&RealOps, &owing).unwrap();
    let reply = rig.open().unwrap();
    {
        let mut lease = rig.sessions.lease(reply.token).unwrap();
        assert!(lease.session_mut().edit_base(&RealOps, |file| drop(file.seen.insert("r".into(), json!({"n": 1})))));
    }
    rig.sessions.close(&RealOps, reply.token).unwrap();
    match store.read(&RealOps) {
        BaseState::Ok(file) => {
            assert_eq!(file.seen.get("r"), Some(&json!({"n": 1})), "the close wrote the dirty record");
            assert_eq!(file.flush_owed, Some(true), "and carried what the dropped pull owes");
        }
        other => panic!("{other:?}"),
    }
}

#[test]
fn a_newer_or_unparsable_base_record_is_never_edited_or_written_at_close() {
    for planted in [&br#"{"v":2,"x":1}"#[..], &b"{ torn"[..]] {
        let rig = Rig::new();
        fs::write(rig.base_path(), planted).unwrap();
        let reply = rig.open().unwrap();
        {
            let mut lease = rig.sessions.lease(reply.token).unwrap();
            assert!(!lease.session_mut().edit_base(&RealOps, |file| file.run_seq = 5));
        }
        rig.sessions.close(&RealOps, reply.token).unwrap();
        assert_eq!(fs::read(rig.base_path()).unwrap(), planted);
    }
}

fn plant_snapshot(rig: &Rig, c: char, bytes: &[u8]) {
    let dir = rig.folder_dir.join("snapshots");
    fs::create_dir_all(&dir).unwrap();
    fs::write(dir.join(format!("{}.rts", id(c).as_str())), bytes).unwrap();
}

fn plant_sealed_root(rig: &Rig, lease: &super::session::Lease<'_>, c: char, plain: &[u8], envelope_version: u8) {
    let k = lease.session().obj_keys().unwrap();
    let mut bytes = super::tests_envelope::seal_self(
        &k,
        super::envelope::KIND_ROOT,
        plain,
        64,
        5,
        super::ids::root_id32(k.id, &id(c)),
    );
    bytes[4] = envelope_version;
    plant_snapshot(rig, c, &bytes);
}

/// A damaged root makes the view's `seen` state worth a record, so a close that writes it
/// would create one.
fn view_with_a_damaged_root(rig: &Rig, lease: &mut super::session::Lease<'_>) {
    plant_snapshot(rig, 'd', &[7u8; 120]);
    super::view::run_view(lease, &RealOps, 1).unwrap();
}

#[test]
fn a_newer_root_body_stop_then_close_creates_no_record() {
    let rig = Rig::new();
    let token = rig.open().unwrap().token;
    {
        let mut lease = rig.sessions.lease(token).unwrap();
        plant_sealed_root(&rig, &lease, 't', br#"{"rts":2}"#, 1);
        view_with_a_damaged_root(&rig, &mut lease);
        assert_eq!(super::push::run_begin(&mut lease, &RealOps, id('c').as_str(), None, 5), Err(SessionCode::Newer));
    }
    assert!(!rig.base_path().exists(), "nothing is written before the close");
    rig.sessions.close(&RealOps, token).unwrap();
    assert!(!rig.base_path().exists(), "a newer stop leaves the record absent after the close");
}

#[test]
fn a_view_with_a_newer_root_body_persists_no_state_even_before_any_begin() {
    let rig = Rig::new();
    let token = rig.open().unwrap().token;
    {
        let mut lease = rig.sessions.lease(token).unwrap();
        plant_sealed_root(&rig, &lease, 't', br#"{"rts":2}"#, 1);
        view_with_a_damaged_root(&rig, &mut lease);
        assert!(lease.session().run_view().newer(), "an ok root with a later body counts as newer");
    }
    rig.sessions.close(&RealOps, token).unwrap();
    assert!(!rig.base_path().exists());
}

#[test]
fn a_newer_root_envelope_stop_then_close_keeps_a_dirty_record_unwritten() {
    let rig = Rig::new();
    rig.base_store().write(&RealOps, &BaseFile::fresh(&folder())).unwrap();
    let before = fs::read(rig.base_path()).unwrap();
    let token = rig.open().unwrap().token;
    {
        let mut lease = rig.sessions.lease(token).unwrap();
        plant_sealed_root(&rig, &lease, 't', b"{}", 2);
        view_with_a_damaged_root(&rig, &mut lease);
        assert!(lease.session_mut().edit_base(&RealOps, |file| file.run_seq = 9));
        assert_eq!(super::push::run_begin(&mut lease, &RealOps, id('c').as_str(), None, 5), Err(SessionCode::Newer));
    }
    rig.sessions.close(&RealOps, token).unwrap();
    assert_eq!(fs::read(rig.base_path()).unwrap(), before, "the Rust newer stop drops the dirty edit");
}

#[test]
fn a_page_decided_stop_closes_with_discard_and_creates_no_record() {
    let rig = Rig::new();
    let token = rig.open().unwrap().token;
    {
        let mut lease = rig.sessions.lease(token).unwrap();
        view_with_a_damaged_root(&rig, &mut lease);
    }
    rig.sessions.close_with(&RealOps, token, true).unwrap();
    assert!(!rig.base_path().exists(), "discard writes nothing");

    let rig = Rig::new();
    let token = rig.open().unwrap().token;
    {
        let mut lease = rig.sessions.lease(token).unwrap();
        view_with_a_damaged_root(&rig, &mut lease);
    }
    rig.sessions.close(&RealOps, token).unwrap();
    assert!(rig.base_path().exists(), "an ordinary close still writes the seen state");
}

#[test]
fn usable_base_maps_each_state_to_its_stop() {
    assert_eq!(usable_base(&BaseState::Missing), Ok(()));
    assert_eq!(usable_base(&BaseState::Ok(BaseFile::fresh(&folder()))), Ok(()));
    assert_eq!(usable_base(&BaseState::Newer), Err(SessionCode::Newer));
    assert_eq!(usable_base(&BaseState::Damaged), Err(SessionCode::BaseDamaged));
    assert_eq!(usable_base(&BaseState::ReadFailed), Err(SessionCode::Io));
}

#[test]
fn every_session_code_is_a_bare_wire_code() {
    for code in SessionCode::ALL {
        assert!(is_code_text(code.as_str()), "{code:?}");
    }
    let mut texts: Vec<&str> = SessionCode::ALL.iter().map(|c| c.as_str()).collect();
    texts.sort_unstable();
    texts.dedup();
    assert_eq!(texts.len(), SessionCode::ALL.len());
    for text in ["busy", "session-gone", "order", "folder-changed", "newer", "not-fast-forward", "needs-choice", "store-damaged", "unstable", "moved", "base-damaged", "verify-failed", "io", "internal", "pull-pending"] {
        assert!(texts.contains(&text), "{text}");
    }
}

// ---------------------------------------------------------------- the folder that is gone

#[test]
fn a_missing_pc_folder_is_io_for_the_session_and_the_slots() {
    let rig = Rig::new();
    fs::remove_dir_all(&rig.folder_dir).unwrap();
    assert_eq!(rig.open(), Err(SessionCode::Io));
    let listed = super::slots::run_on_bound_sink(&rig.state, &rig.record_path(), |sink| super::slots::slots_list(sink).map(drop));
    assert_eq!(listed, Err(super::slots::SlotsCode::Io));
    assert!(!rig.state.running());
}

// ---------------------------------------------------------------- the reload hook of Android

#[test]
fn android_revokes_the_session_when_the_main_window_starts_to_load() {
    let lib = fs::read_to_string(std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("src/lib.rs")).unwrap().replace("\r\n", "\n");
    let at = lib
        .find("if cfg!(target_os = \"android\") {\n        builder = builder.on_page_load(")
        .expect("the page load hook of Android");
    let hook = &lib[at..at + lib[at..].find("\n    }\n").expect("the block ends")];
    assert!(hook.contains("webview.label() == \"main\""), "{hook}");
    assert!(hook.contains("payload.event() == tauri::webview::PageLoadEvent::Started"), "{hook}");
    assert!(hook.contains("sync_folder::session::revoke_on_reload(webview.app_handle());"), "{hook}");
}
