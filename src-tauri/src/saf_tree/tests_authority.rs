//! Guards of the authority over the fake grants. They are new-contract guards: the
//! module has no earlier version to fail against.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use super::authority::{Authority, PickReply, SyncPickError, SyncPicked};
use super::fake::FakeGrants;
use super::key::{canon, derive_key, key_of_canon};
use super::store::{decode, encode, load, Decoded, Load, Row, EMPTY_V1, STORE_FILE_NAME};
use super::tree_io::{Grants, TreeErr};
use super::uri::encode_component;
use super::{EXTERNAL_STORAGE_AUTHORITY, USE_FOLDER, USE_SYNC};
use crate::durable_write::{FileOps, RealOps};
use crate::folder_fs::sync_fence::Fence;
use crate::folder_fs::Code;
use crate::sync_folder::record::{read_record, RecordState, RecordV1, RootRec, SyncState};
use crate::sync_folder::SyncCode;
use serde_json::Value;

const AUTH: &str = EXTERNAL_STORAGE_AUTHORITY;
const PKG: &str = "io.github.yor42.risutanium";
const RW: u32 = 3;
const WAIT: Duration = Duration::from_secs(10);
const SETTLE: Duration = Duration::from_millis(250);

// ---------------------------------------------------------------------------
// Rig
// ---------------------------------------------------------------------------

struct Scratch(PathBuf);

impl Scratch {
    fn new() -> Scratch {
        let dir = std::env::temp_dir().join(format!("risu-saf-auth-{}", uuid::Uuid::new_v4().simple()));
        fs::create_dir_all(&dir).unwrap();
        Scratch(dir)
    }

    fn file(&self) -> PathBuf {
        self.0.join(STORE_FILE_NAME)
    }
}

impl Drop for Scratch {
    fn drop(&mut self) {
        if self.0.starts_with(std::env::temp_dir()) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }
}

/// The real file system, with one switch that fails the publishing step of a write (the
/// durable write then returns `Err` and the file stays as it was) and a log that records
/// each published write as `write`.
#[derive(Clone)]
struct TestOps {
    fail: Arc<AtomicBool>,
    events: Arc<Mutex<Vec<String>>>,
}

impl FileOps for TestOps {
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
        RealOps.rename(from, to)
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
    fn rename_open(&self, file: &fs::File, from: &Path, to: &Path) -> io::Result<()> {
        if self.fail.load(Ordering::SeqCst) {
            return Err(io::Error::new(io::ErrorKind::Other, "disk full"));
        }
        RealOps.rename_open(file, from, to)?;
        self.events.lock().unwrap().push("write".to_owned());
        Ok(())
    }
}

type TestAuthority = Authority<FakeGrants, TestOps>;

struct Rig {
    dir: Scratch,
    auth: Arc<TestAuthority>,
    fail: Arc<AtomicBool>,
}

impl Rig {
    /// A rig with `rows` on disk (none: no store file) and the grants `held` persisted.
    fn new(rows: Option<Vec<Row>>, held: &[&str]) -> Rig {
        let dir = Scratch::new();
        if let Some(rows) = rows {
            fs::write(dir.file(), encode(&rows)).unwrap();
        }
        let grants = FakeGrants::new();
        for uri in held {
            grants.seed(uri);
        }
        let fail = Arc::new(AtomicBool::new(false));
        let ops = TestOps { fail: fail.clone(), events: grants.events() };
        let record = dir.0.join(".sync-folder.json");
        let auth = Arc::new(Authority::new(grants, ops, dir.file(), record, PKG));
        Rig { dir, auth, fail }
    }

    fn grants(&self) -> &FakeGrants {
        self.auth.grants()
    }

    fn rows(&self) -> Vec<Row> {
        match load(&self.dir.file()) {
            Load::Loaded(rows) => rows,
            Load::Missing => Vec::new(),
            other => panic!("the store is not usable: {other:?}"),
        }
    }

    fn bytes(&self) -> Option<Vec<u8>> {
        fs::read(self.dir.file()).ok()
    }

    fn pick(&self, tree_doc_id: &str, replacing: Option<&str>) -> Result<PickReply, Code> {
        self.grants().script_pick(&tree_uri(tree_doc_id), RW);
        self.auth.pick(replacing)
    }

    /// The events of one kind, in order: `write`, `take:`, `release:`.
    fn trail(&self) -> Vec<String> {
        let events = self.grants().events();
        let events = events.lock().unwrap();
        events.iter().filter(|e| *e == "write" || e.starts_with("take:") || e.starts_with("release:")).cloned().collect()
    }
}

fn tree_uri(tree_doc_id: &str) -> String {
    format!("content://{AUTH}/tree/{}", encode_component(tree_doc_id))
}

fn key_of(tree_doc_id: &str) -> String {
    derive_key(AUTH, tree_doc_id).unwrap()
}

fn canon_of(tree_doc_id: &str) -> String {
    canon(&key_of(tree_doc_id))
}

fn row_of(use_: &str, tree_doc_id: &str) -> Row {
    Row { key: key_of(tree_doc_id), use_: use_.into(), authority: AUTH.into(), tree_doc_id: tree_doc_id.into(), at: 1_700_000_000_000 }
}

fn folder(tree_doc_id: &str) -> Row {
    row_of(USE_FOLDER, tree_doc_id)
}

fn ident(tree_doc_id: &str) -> (String, String) {
    (AUTH.to_owned(), tree_doc_id.to_owned())
}

fn row_with_stored_key(key: &str, tree_doc_id: &str) -> Row {
    Row { key: key.into(), ..folder(tree_doc_id) }
}

/// Runs `f` on its own thread and answers its result, or panics after `WAIT`.
fn bounded<T: Send + 'static>(label: &str, f: impl FnOnce() -> T + Send + 'static) -> T {
    let (tx, rx) = mpsc::channel();
    std::thread::spawn(move || {
        let _ = tx.send(f());
    });
    rx.recv_timeout(WAIT).unwrap_or_else(|_| panic!("{label} did not finish: a lock is held across it"))
}

// ---------------------------------------------------------------------------
// Unreadable stores (T-A2, T-A23, advisor A4)
// ---------------------------------------------------------------------------

const UNPARSABLE: &[u8] = br#"{"v":1,"trees":[{"x":1}]}"#;
const NEWER: &[u8] = br#"{"v":2,"trees":[]}"#;

#[test]
fn saf_authority_unreadable_store_kept_byte_equal() {
    for (label, bytes) in [("unparsable", UNPARSABLE), ("newer", NEWER)] {
        let orphan = tree_uri("primary:Orphan");
        let rig = Rig::new(None, &[&orphan]);
        fs::write(rig.dir.file(), bytes).unwrap();
        assert_eq!(rig.auth.forget(&canon_of("primary:Notes")), Err(Code::NotSaved), "{label}");
        assert_eq!(rig.auth.retain(&[]), Err(Code::NotSaved), "{label}");
        // The unreadable store blocks the pick before the picker opens.
        rig.grants().script_pick(&tree_uri("primary:Proj"), RW);
        assert_eq!(rig.auth.pick(None), Err(Code::NotSaved), "{label}");
        assert_eq!(rig.auth.check(&canon_of("primary:Notes")), Err(Code::NotSaved), "{label}");
        assert_eq!(rig.grants().picker_calls(), 0, "{label}");
        assert_eq!(rig.grants().takes().len(), 0, "{label}");
        assert_eq!(rig.grants().releases().len(), 0, "{label}: no sweep on an unreadable store");
        assert_eq!(rig.bytes().unwrap(), bytes, "{label}");
        assert_eq!(fs::read_dir(&rig.dir.0).unwrap().count(), 1, "{label}: no temp left behind");
        // Only forget_all replaces it, and then every tree-form grant goes.
        rig.auth.forget_all().unwrap();
        assert_eq!(rig.bytes().unwrap(), EMPTY_V1, "{label}");
        assert_eq!(rig.grants().releases(), vec![orphan.clone()], "{label}");
    }
}

#[test]
fn saf_authority_read_failure_answers_io_and_writes_nothing() {
    let orphan = tree_uri("primary:Orphan");
    let rig = Rig::new(None, &[&orphan]);
    // A directory where the file belongs: a read error that is not NotFound.
    fs::create_dir(rig.dir.file()).unwrap();
    rig.grants().script_pick(&tree_uri("primary:Proj"), RW);
    assert_eq!(rig.auth.pick(None), Err(Code::Io));
    assert_eq!(rig.auth.forget(&canon_of("primary:Notes")), Err(Code::Io));
    assert_eq!(rig.auth.retain(&[]), Err(Code::Io));
    assert_eq!(rig.auth.forget_all(), Err(Code::Io));
    assert_eq!(rig.auth.check(&canon_of("primary:Notes")), Err(Code::Io));
    assert_eq!(rig.grants().picker_calls(), 0);
    assert_eq!(rig.grants().takes().len(), 0);
    assert_eq!(rig.grants().releases().len(), 0, "no sweep on a read failure");
    assert!(rig.dir.file().is_dir(), "nothing was written over it");
}

#[test]
fn saf_authority_pick_refused_before_picker_when_unreadable() {
    for (label, bytes) in [("unparsable", UNPARSABLE), ("newer", NEWER)] {
        let rig = Rig::new(None, &[]);
        fs::write(rig.dir.file(), bytes).unwrap();
        rig.grants().script_pick(&tree_uri("primary:Proj"), RW);
        assert_eq!(rig.auth.pick(None), Err(Code::NotSaved), "{label}");
        assert_eq!((rig.grants().picker_calls(), rig.grants().takes().len()), (0, 0), "{label}");
    }
    // A store that becomes unreadable while the picker is open is refused after it.
    let rig = Rig::new(None, &[]);
    let file = rig.dir.file();
    rig.grants().on_picker(Some(Arc::new(move || fs::write(&file, NEWER).unwrap())));
    assert_eq!(rig.pick("primary:Proj", None), Err(Code::NotSaved));
    assert_eq!(rig.grants().picker_calls(), 1);
    assert_eq!(rig.grants().takes().len(), 0);
    assert_eq!(rig.bytes().unwrap(), NEWER);
}

// ---------------------------------------------------------------------------
// Unknown-use rows and the page boundary (T-A3, T-A4)
// ---------------------------------------------------------------------------

#[test]
fn saf_authority_unknown_use_rows_kept_unhonoured() {
    let notes = tree_uri("primary:Notes");
    let sync = tree_uri("primary:Sync");
    let other = tree_uri("primary:Other");
    let mut foreign = folder("primary:Foreign");
    foreign.authority = "com.example.documents".into();
    let rows = vec![folder("primary:Notes"), row_of("sync", "primary:Sync"), foreign.clone()];
    let rig = Rig::new(Some(rows), &[&notes, &sync, &other]);
    // The unknown-use row is never honoured.
    assert_eq!(rig.auth.check(&canon_of("primary:Sync")), Err(Code::NotConsented));
    // The first section sweeps: only the orphan goes.
    assert_eq!(rig.auth.retain(&[canon_of("primary:Notes")]), Ok(()));
    assert_eq!(rig.grants().releases(), vec![other.clone()]);
    // Retain dropping the folder row leaves the sync row, the non-honoured row and its grant.
    assert_eq!(rig.auth.retain(&[]), Ok(()));
    assert_eq!(rig.rows(), vec![row_of("sync", "primary:Sync"), foreign.clone()]);
    assert_eq!(rig.grants().held(), vec![sync.clone()]);
    // A forget of the sync row's key reaches no row of another use.
    assert_eq!(rig.auth.forget(&canon_of("primary:Sync")), Ok(()));
    assert_eq!(rig.rows().len(), 2);
    // forget_all drops folder rows only.
    rig.auth.forget_all().unwrap();
    assert_eq!(rig.rows(), vec![row_of("sync", "primary:Sync")].into_iter().collect::<Vec<_>>());
    assert_eq!(rig.grants().held(), vec![sync]);
}

#[test]
fn saf_authority_release_waits_for_every_row_that_names_the_tree() {
    let uri = tree_uri("primary:Shared");
    let rows = vec![folder("primary:Shared"), row_of("sync", "primary:Shared")];
    let rig = Rig::new(Some(rows), &[&uri]);
    rig.auth.forget(&canon_of("primary:Shared")).unwrap();
    assert_eq!(rig.rows(), vec![row_of("sync", "primary:Shared")]);
    assert_eq!(rig.grants().releases().len(), 0, "the sync row still names the tree");
    assert_eq!(rig.grants().held(), vec![uri]);
}

#[test]
fn saf_authority_page_root_never_enters_allow_set() {
    let uri = tree_uri("primary:Notes");
    let rig = Rig::new(Some(vec![folder("primary:Notes")]), &[&uri]);
    let key = key_of("primary:Notes");
    assert!(rig.auth.check(&canon(&key)).is_ok());
    let never = format!("saf:{}", "0".repeat(32));
    for text in [
        uri.as_str(),
        "content://com.android.externalstorage.documents/tree/primary%3ANotes/document/primary%3ANotes",
        "primary:Notes",
        key.as_str(),
        never.as_str(),
        &canon(&key).to_uppercase(),
        &format!("saf:{}", key.to_uppercase()),
        "saf:",
        "",
    ] {
        assert_eq!(rig.auth.check(text), Err(Code::NotConsented), "{text}");
    }
    // Retain never adds a row, whatever it is given.
    let before = rig.bytes().unwrap();
    assert_eq!(rig.auth.retain(&[canon(&key), never.clone(), uri.clone()]), Ok(()));
    assert_eq!(rig.bytes().unwrap(), before);
    let empty = Rig::new(None, &[]);
    assert_eq!(empty.auth.retain(&[never.clone(), canon_of("primary:Notes")]), Ok(()));
    assert_eq!(empty.bytes(), None, "retain wrote a store of its own");
    // Also when the same retain does write because it drops another row.
    let mixed = Rig::new(Some(vec![folder("primary:Notes"), folder("primary:B")]), &[&uri, &tree_uri("primary:B")]);
    assert_eq!(mixed.auth.retain(&[canon_of("primary:Notes"), never.clone(), canon_of("primary:Missing")]), Ok(()));
    assert_eq!(mixed.rows(), vec![folder("primary:Notes")]);
    // A forgotten key is no longer honoured.
    rig.auth.forget(&canon(&key)).unwrap();
    assert_eq!(rig.auth.check(&canon(&key)), Err(Code::NotConsented));
}

// ---------------------------------------------------------------------------
// check
// ---------------------------------------------------------------------------

#[test]
fn saf_authority_check_needs_row_grant_with_both_rights_and_root() {
    let uri = tree_uri("primary:Notes");
    let rig = Rig::new(Some(vec![folder("primary:Notes")]), &[&uri]);
    let key = canon_of("primary:Notes");
    let checked = rig.auth.check(&key).unwrap();
    assert_eq!((checked.authority.as_str(), checked.tree_doc_id.as_str()), (AUTH, "primary:Notes"));
    // The root is missing while the grant is held.
    rig.grants().set_root_error(&ident("primary:Notes"), Some(TreeErr::Missing));
    assert_eq!(rig.auth.check(&key), Err(Code::RootMissing));
    rig.grants().set_root_error(&ident("primary:Notes"), Some(TreeErr::Denied));
    assert_eq!(rig.auth.check(&key), Err(Code::Unverifiable));
    rig.grants().set_root_error(&ident("primary:Notes"), None);
    // A grant without both rights is a revoked one.
    let read_only = Rig::new(Some(vec![folder("primary:Notes")]), &[]);
    read_only.grants().seed_flags(&uri, true, false);
    assert_eq!(read_only.auth.check(&key), Err(Code::RootRevoked));
    let gone = Rig::new(Some(vec![folder("primary:Notes")]), &[]);
    assert_eq!(gone.auth.check(&key), Err(Code::RootRevoked));
    assert_eq!(gone.grants().root_queries(), 0, "no root query without the grant");
    // A persisted-list failure goes through the error map.
    rig.grants().fail_persisted(Some(TreeErr::Io));
    assert_eq!(rig.auth.check(&key), Err(Code::Io));
}

#[test]
fn saf_authority_check_queries_the_root_outside_the_lock() {
    let uri = tree_uri("primary:Notes");
    let rig = Rig::new(Some(vec![folder("primary:Notes"), folder("primary:Other")]), &[&uri, &tree_uri("primary:Other")]);
    let auth = rig.auth.clone();
    let other = canon_of("primary:Other");
    rig.grants().on_root(Some(Arc::new(move || {
        // A section started from inside the root query must be able to finish.
        let auth = auth.clone();
        let other = other.clone();
        bounded("forget during the root query", move || auth.forget(&other)).unwrap();
    })));
    assert!(rig.auth.check(&canon_of("primary:Notes")).is_ok());
    assert_eq!(rig.rows(), vec![folder("primary:Notes")]);
}

// ---------------------------------------------------------------------------
// pick: refusals, binding, overlap (T-A5, T-A6)
// ---------------------------------------------------------------------------

#[test]
fn saf_authority_pick_refusals_take_and_release_nothing() {
    let other_authority = "content://com.android.providers.downloads.documents/tree/primary%3ADocs";
    let cases: Vec<(String, u32, Code)> = vec![
        (other_authority.into(), RW, Code::ProviderUnsupported),
        (tree_uri("home:Docs"), RW, Code::ProviderUnsupported),
        (tree_uri("abc:Docs"), RW, Code::ProviderUnsupported),
        (tree_uri("primary:"), RW, Code::DriveRoot),
        (tree_uri("1A2B-3C4D:"), RW, Code::DriveRoot),
        (tree_uri("primary:Docs/.ssh"), RW, Code::FloorDir),
        (tree_uri(&format!("primary:Android/data/{PKG}")), RW, Code::AppData),
        (tree_uri("primary:Docs"), 1, Code::Unverifiable),
        (tree_uri("primary:Docs"), 2, Code::Unverifiable),
        (format!("content://{AUTH}/document/primary%3ADocs"), RW, Code::Invalid),
    ];
    for (uri, flags, code) in cases {
        let rig = Rig::new(Some(vec![folder("primary:Held")]), &[&tree_uri("primary:Held")]);
        let before = rig.bytes();
        rig.grants().script_pick(&uri, flags);
        assert_eq!(rig.auth.pick(None), Err(code), "{uri} {flags}");
        assert_eq!(rig.grants().takes().len(), 0, "{uri}: a refusal takes nothing");
        assert_eq!(rig.grants().releases().len(), 0, "{uri}: a refusal releases nothing");
        assert_eq!(rig.bytes(), before, "{uri}: a refusal writes nothing");
        assert_eq!(rig.grants().held(), vec![tree_uri("primary:Held")], "{uri}");
    }
    // The positive case binds with exactly one take.
    let rig = Rig::new(None, &[]);
    let reply = rig.pick("primary:Download/Proj", None).unwrap();
    assert_eq!(reply, PickReply::Picked { canon: canon_of("primary:Download/Proj"), label: "Proj".into() });
    assert_eq!(rig.grants().takes(), vec![tree_uri("primary:Download/Proj")]);
    assert_eq!(rig.grants().releases().len(), 0);
    assert_eq!(rig.rows(), vec![Row { at: rig.rows()[0].at, ..folder("primary:Download/Proj") }]);
    assert!(rig.rows()[0].at > 0);
    assert!(rig.grants().holds(&ident("primary:Download/Proj")));
}

#[test]
fn saf_authority_pick_cancel_and_take_failure_write_nothing() {
    let rig = Rig::new(None, &[]);
    rig.grants().script_cancel();
    assert_eq!(rig.auth.pick(None), Ok(PickReply::Cancelled));
    assert_eq!(rig.bytes(), None);
    rig.grants().fail_take(Some(TreeErr::Io));
    assert_eq!(rig.pick("primary:Proj", None), Err(Code::Unverifiable));
    assert_eq!(rig.bytes(), None, "a failed take writes nothing");
    assert_eq!(rig.grants().releases().len(), 0);
}

#[test]
fn saf_authority_overlap_folded_nested_and_replacing() {
    let r = "primary:Notes/Deep";
    let rig = Rig::new(Some(vec![folder(r)]), &[&tree_uri(r)]);
    for tree in ["primary:notes/deep/sub", "primary:NOTES/DEEP", "primary:Notes", "primary:Notes/Deep"] {
        assert_eq!(rig.pick(tree, None), Err(Code::Overlap), "{tree}");
        assert_eq!(rig.grants().releases().len(), 0, "{tree}: an overlap refusal releases nothing");
        assert_eq!(rig.grants().takes().len(), 0, "{tree}");
        assert_eq!(rig.rows(), vec![folder(r)], "{tree}");
        assert!(rig.auth.check(&canon_of(r)).is_ok(), "{tree}: the held row keeps its grant");
    }
    // A sibling and another volume do not overlap.
    assert!(rig.pick("primary:Notes/Other", None).is_ok());
    assert!(rig.pick("1A2B-3C4D:Notes/Deep", None).is_ok());
    // An unknown-use row on the tree overlaps too.
    let rig = Rig::new(Some(vec![row_of("other", "primary:Sync")]), &[]);
    assert_eq!(rig.pick("primary:sync/inner", None), Err(Code::Overlap));
    // `replacing` leaves out its own row only.
    let rig = Rig::new(Some(vec![folder("primary:Notes"), folder("primary:Docs")]), &[&tree_uri("primary:Notes"), &tree_uri("primary:Docs")]);
    assert_eq!(rig.pick("primary:Docs/sub", Some(&canon_of("primary:Notes"))), Err(Code::Overlap), "another row still overlaps");
    assert_eq!(rig.pick("primary:Notes/sub", Some(&canon_of("primary:Notes"))).is_ok(), true);
}

#[test]
fn saf_authority_case_renamed_repick_updates_the_tree_doc_id() {
    let old = tree_uri("primary:Notes");
    let rig = Rig::new(Some(vec![folder("primary:Notes")]), &[&old]);
    let k = canon_of("primary:Notes");
    let reply = rig.pick("primary:notes", Some(&k)).unwrap();
    // Same fold: the same key, so the undo history comes back.
    assert_eq!(reply, PickReply::Picked { canon: k.clone(), label: "notes".into() });
    let rows = rig.rows();
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0].tree_doc_id, "primary:notes");
    assert_eq!(rows[0].key, key_of("primary:Notes"));
    assert_eq!(rig.grants().takes(), vec![tree_uri("primary:notes")]);
    assert_eq!(rig.grants().releases(), vec![old], "the old spelling is released after the write");
    assert_eq!(rig.trail(), vec![format!("take:{}", tree_uri("primary:notes")), "write".to_owned(), format!("release:{}", tree_uri("primary:Notes"))]);
    assert!(rig.grants().holds(&ident("primary:notes")));
    assert!(!rig.grants().holds(&ident("primary:Notes")));
}

#[test]
fn saf_authority_repick_reuses_the_stored_key_and_takes_nothing_when_held() {
    let uri = tree_uri("primary:Proj");
    let stored = "0123456789abcdef0123456789abcdef";
    let rig = Rig::new(Some(vec![row_with_stored_key(stored, "primary:Proj")]), &[&uri]);
    let reply = rig.pick("primary:Proj", Some(&canon(stored))).unwrap();
    assert_eq!(reply, PickReply::Picked { canon: canon(stored), label: "Proj".into() });
    assert_eq!(rig.grants().takes().len(), 0, "the grant was held with both rights");
    assert_eq!(rig.rows().len(), 1);
    assert_eq!(rig.rows()[0].key, stored);
    // Without the right to write the grant is taken again.
    let rig = Rig::new(Some(vec![row_with_stored_key(stored, "primary:Proj")]), &[]);
    rig.grants().seed_flags(&uri, true, false);
    rig.pick("primary:Proj", Some(&canon(stored))).unwrap();
    assert_eq!(rig.grants().takes(), vec![uri]);
}

#[test]
fn saf_authority_grants_are_identity_based() {
    // The OS holds the tree under a spelling Rust's encoder would not produce.
    let spelled = format!("content://{AUTH}/tree/primary:Proj");
    let rig = Rig::new(Some(vec![folder("primary:Proj")]), &[&spelled]);
    assert!(rig.auth.check(&canon_of("primary:Proj")).is_ok(), "persisted is compared by decoded identity");
    // A pick of the same tree under yet another spelling takes nothing.
    rig.grants().script_pick(&format!("content://{AUTH}/tree/primary%3AProj"), RW);
    rig.auth.pick(Some(&canon_of("primary:Proj"))).unwrap();
    assert_eq!(rig.grants().takes().len(), 0);
    // A new tree is taken with the picker's own string.
    let picked = format!("content://{AUTH}/tree/primary:Other%2FSub");
    rig.grants().script_pick(&picked, RW);
    rig.auth.pick(None).unwrap();
    assert_eq!(rig.grants().takes(), vec![picked.clone()]);
    // A release names the exact persisted entries, never a rebuilt string.
    rig.auth.forget(&canon_of("primary:Proj")).unwrap();
    assert_eq!(rig.grants().releases(), vec![spelled]);
    assert_eq!(rig.grants().held(), vec![picked]);
    // A second entry of the same tree, in another spelling, goes with it.
    let a = format!("content://{AUTH}/tree/primary%3AX");
    let b = format!("content://{AUTH}/tree/primary:X");
    let rig = Rig::new(Some(vec![folder("primary:X")]), &[&a, &b]);
    rig.auth.forget(&canon_of("primary:X")).unwrap();
    assert_eq!(rig.grants().releases(), vec![a, b]);
}

// ---------------------------------------------------------------------------
// forget, retain, forget_all (T-A7, I-15)
// ---------------------------------------------------------------------------

#[test]
fn saf_authority_every_forget_path_writes_then_releases() {
    let a = tree_uri("primary:A");
    let b = tree_uri("primary:B");
    let rows = || Some(vec![folder("primary:A"), folder("primary:B")]);
    let write_then = |uri: &str| vec!["write".to_owned(), format!("release:{uri}")];

    let rig = Rig::new(rows(), &[&a, &b]);
    rig.auth.forget(&canon_of("primary:A")).unwrap();
    assert_eq!(rig.trail(), write_then(&a));
    assert_eq!(rig.rows(), vec![folder("primary:B")]);

    let rig = Rig::new(rows(), &[&a, &b]);
    rig.auth.retain(&[canon_of("primary:B")]).unwrap();
    assert_eq!(rig.trail(), write_then(&a));
    assert_eq!(rig.rows(), vec![folder("primary:B")]);

    let rig = Rig::new(rows(), &[&a, &b]);
    rig.auth.forget_all().unwrap();
    assert_eq!(rig.trail(), vec!["write".to_owned(), format!("release:{a}"), format!("release:{b}")]);
    assert_eq!(rig.bytes().unwrap(), EMPTY_V1);
    assert!(rig.grants().held().is_empty());

    // A forget of a key with no row writes and releases nothing.
    let rig = Rig::new(rows(), &[&a, &b]);
    rig.auth.forget(&canon_of("primary:Nope")).unwrap();
    assert!(rig.trail().is_empty());
}

#[test]
fn saf_authority_failed_store_write_releases_nothing_in_forget_retain_forget_all() {
    let a = tree_uri("primary:A");
    let b = tree_uri("primary:B");
    let ops: [(&str, Box<dyn Fn(&TestAuthority) -> Result<(), Code>>); 3] = [
        ("forget", Box::new(|auth| auth.forget(&canon_of("primary:A")))),
        ("retain", Box::new(|auth| auth.retain(&[canon_of("primary:B")]))),
        ("forget_all", Box::new(|auth| auth.forget_all())),
    ];
    for (label, run) in ops {
        let rig = Rig::new(Some(vec![folder("primary:A"), folder("primary:B")]), &[&a, &b]);
        let before = rig.bytes();
        rig.fail.store(true, Ordering::SeqCst);
        assert_eq!(run(&rig.auth), Err(Code::Io), "{label}");
        assert_eq!(rig.grants().releases().len(), 0, "{label}: nothing is released after a failed write");
        assert_eq!(rig.bytes(), before, "{label}: the file is as it was");
        assert_eq!(rig.grants().held(), vec![a.clone(), b.clone()], "{label}");
        // Row and grant still agree.
        assert!(rig.auth.check(&canon_of("primary:A")).is_ok(), "{label}");
        // And once the disk recovers the same call goes through.
        rig.fail.store(false, Ordering::SeqCst);
        assert_eq!(run(&rig.auth), Ok(()), "{label}");
        assert!(!rig.grants().holds(&ident("primary:A")), "{label}");
    }
}

// ---------------------------------------------------------------------------
// sweep (T-A8)
// ---------------------------------------------------------------------------

#[test]
fn saf_authority_sweep_by_store_state() {
    let row_grant = tree_uri("primary:Row");
    let sync_grant = tree_uri("primary:Sync");
    let orphan = tree_uri("primary:Orphan");
    let doc = format!("content://{AUTH}/tree/primary%3ARow/document/primary%3ARow%2Fa.txt");
    let held = [row_grant.as_str(), sync_grant.as_str(), orphan.as_str()];
    let trigger = |rig: &Rig| {
        let _ = rig.auth.check(&canon_of("primary:Probe"));
    };

    // Loaded: only the orphan goes; the row's grant, the unknown-use row's grant and a
    // grant that is not tree-form stay.
    let rig = Rig::new(Some(vec![folder("primary:Row"), row_of("sync", "primary:Sync")]), &held);
    rig.grants().seed_document(&doc);
    trigger(&rig);
    assert_eq!(rig.grants().releases(), vec![orphan.clone()]);
    assert!(rig.grants().held().contains(&doc));
    // Once per process: a later orphan is not swept by a later section.
    rig.grants().seed(&orphan);
    trigger(&rig);
    assert_eq!(rig.grants().releases().len(), 1);

    // Missing, after a restore: no grants, nothing to release; an orphan goes.
    let rig = Rig::new(None, &[]);
    trigger(&rig);
    assert_eq!(rig.grants().releases().len(), 0);
    let rig = Rig::new(None, &held);
    trigger(&rig);
    assert_eq!(rig.grants().releases().len(), 3);

    // Unreadable or failed to read: nothing is released, and the sweep is not spent.
    for bytes in [UNPARSABLE, NEWER] {
        let rig = Rig::new(None, &held);
        fs::write(rig.dir.file(), bytes).unwrap();
        trigger(&rig);
        assert_eq!(rig.grants().releases().len(), 0);
    }
    let rig = Rig::new(None, &held);
    fs::create_dir(rig.dir.file()).unwrap();
    trigger(&rig);
    assert_eq!(rig.grants().releases().len(), 0, "a non-NotFound read error is not Missing");
    fs::remove_dir(rig.dir.file()).unwrap();
    trigger(&rig);
    assert_eq!(rig.grants().releases().len(), 3, "the sweep waits for a usable store");

    // Every kind of first section sweeps.
    let rig = Rig::new(Some(vec![folder("primary:Row")]), &held);
    rig.auth.retain(&[canon_of("primary:Row")]).unwrap();
    assert_eq!(rig.grants().releases().len(), 2);
}

// ---------------------------------------------------------------------------
// pick: a failed store write (T-A27)
// ---------------------------------------------------------------------------

#[test]
fn saf_authority_pick_store_write_failure_refuses() {
    // (a) A fresh tree: one take, one release of the picked URI, no row, the refusal code.
    let rig = Rig::new(None, &[]);
    rig.fail.store(true, Ordering::SeqCst);
    let uri = tree_uri("primary:Proj");
    assert_eq!(rig.pick("primary:Proj", None), Err(Code::StoreWriteFailed));
    assert_eq!(rig.grants().takes(), vec![uri.clone()]);
    assert_eq!(rig.grants().releases(), vec![uri]);
    assert_eq!(rig.bytes(), None);
    assert!(rig.grants().held().is_empty());

    // (b) A re-pick of a held row: no take, no release, the row and its grant stay.
    let held = tree_uri("primary:Proj");
    let rig = Rig::new(Some(vec![folder("primary:Proj")]), &[&held]);
    let before = rig.bytes();
    rig.fail.store(true, Ordering::SeqCst);
    assert_eq!(rig.pick("primary:Proj", Some(&canon_of("primary:Proj"))), Err(Code::StoreWriteFailed));
    assert_eq!(rig.grants().takes().len(), 0);
    assert_eq!(rig.grants().releases().len(), 0, "a grant that was already held is not released");
    assert_eq!(rig.bytes(), before);
    rig.fail.store(false, Ordering::SeqCst);
    assert!(rig.auth.check(&canon_of("primary:Proj")).is_ok());

    // (c) A case-renamed re-pick: the new spelling is released, the old row and grant stay.
    let old = tree_uri("primary:Notes");
    let rig = Rig::new(Some(vec![folder("primary:Notes")]), &[&old]);
    let before = rig.bytes();
    rig.fail.store(true, Ordering::SeqCst);
    assert_eq!(rig.pick("primary:notes", Some(&canon_of("primary:Notes"))), Err(Code::StoreWriteFailed));
    assert_eq!(rig.grants().takes(), vec![tree_uri("primary:notes")]);
    assert_eq!(rig.grants().releases(), vec![tree_uri("primary:notes")]);
    assert_eq!(rig.bytes(), before);
    assert_eq!(rig.grants().held(), vec![old]);
}

// ---------------------------------------------------------------------------
// The lock (T-A24)
// ---------------------------------------------------------------------------

/// Runs `f` on a thread, waits `SETTLE` and reports whether it finished. The thread is
/// not joined by the caller; its result arrives on the returned channel.
fn start<T: Send + 'static>(f: impl FnOnce() -> T + Send + 'static) -> mpsc::Receiver<T> {
    let (tx, rx) = mpsc::channel();
    std::thread::spawn(move || {
        let _ = tx.send(f());
    });
    rx
}

fn once(flag: &Arc<AtomicBool>) -> bool {
    !flag.swap(true, Ordering::SeqCst)
}

#[test]
fn saf_authority_forget_during_the_picker_is_not_lost_and_pick_decides_afresh() {
    // (a) The row's tree is forgotten while its re-pick waits in the picker.
    let uri = tree_uri("primary:Proj");
    let rig = Rig::new(Some(vec![folder("primary:Proj")]), &[&uri]);
    let auth = rig.auth.clone();
    let k = canon_of("primary:Proj");
    let k2 = k.clone();
    rig.grants().on_picker(Some(Arc::new(move || {
        let (auth, k) = (auth.clone(), k2.clone());
        bounded("forget during the picker", move || auth.forget(&k)).unwrap();
    })));
    let reply = rig.pick("primary:Proj", Some(&k)).unwrap();
    assert!(matches!(reply, PickReply::Picked { .. }));
    assert_eq!(rig.rows(), vec![Row { at: rig.rows()[0].at, ..folder("primary:Proj") }]);
    assert!(rig.grants().holds(&ident("primary:Proj")), "row and grant agree");
    assert_eq!(rig.grants().takes(), vec![uri], "the stale held decision was not reused");
}

#[test]
fn saf_authority_retain_during_the_picker_is_not_lost() {
    // (d) A retain that drops a row while the picker is open is not undone by pick's write.
    let a = tree_uri("primary:A");
    let rig = Rig::new(Some(vec![folder("primary:A")]), &[&a]);
    let auth = rig.auth.clone();
    rig.grants().on_picker(Some(Arc::new(move || {
        let auth = auth.clone();
        bounded("retain during the picker", move || auth.retain(&[])).unwrap();
    })));
    rig.pick("primary:B", None).unwrap();
    assert_eq!(rig.rows().iter().map(|r| r.tree_doc_id.as_str()).collect::<Vec<_>>(), vec!["primary:B"]);
    assert!(!rig.grants().holds(&ident("primary:A")));
    assert!(rig.grants().holds(&ident("primary:B")));
}

#[test]
fn saf_authority_serializes_pick_forget_sweep() {
    // (b) A competing pick started from inside forget's release cannot take or write
    // between forget's write and its release.
    let a = tree_uri("primary:A");
    let rig = Rig::new(Some(vec![folder("primary:A")]), &[&a]);
    let auth = rig.auth.clone();
    let first = Arc::new(AtomicBool::new(false));
    let early = Arc::new(AtomicBool::new(false));
    let competitor: Arc<Mutex<Option<mpsc::Receiver<Result<PickReply, Code>>>>> = Arc::new(Mutex::new(None));
    let (c2, early2) = (competitor.clone(), early.clone());
    rig.grants().on_release(Some(Arc::new(move || {
        if !once(&first) {
            return;
        }
        let auth = auth.clone();
        let rx = start(move || auth.pick(None));
        // It must still be waiting for the lock.
        early2.store(rx.recv_timeout(SETTLE).is_ok(), Ordering::SeqCst);
        if !early2.load(Ordering::SeqCst) {
            *c2.lock().unwrap() = Some(rx);
        }
    })));
    rig.grants().script_pick(&tree_uri("primary:T"), RW);
    rig.auth.forget(&canon_of("primary:A")).unwrap();
    assert!(!early.load(Ordering::SeqCst), "the competing pick ran inside forget's section");
    let rx = competitor.lock().unwrap().take().expect("hook ran");
    rx.recv_timeout(WAIT).expect("the competing pick finishes once forget is done").unwrap();
    assert_eq!(rig.trail(), vec!["write".to_owned(), format!("release:{a}"), format!("take:{}", tree_uri("primary:T")), "write".to_owned()]);

    // (c) A sweep started from inside pick's take cannot release the grant just taken.
    let rig = Rig::new(None, &[]);
    let auth = rig.auth.clone();
    let first = Arc::new(AtomicBool::new(false));
    let early = Arc::new(AtomicBool::new(false));
    let competitor: Arc<Mutex<Option<mpsc::Receiver<Result<(), Code>>>>> = Arc::new(Mutex::new(None));
    let (c2, early2) = (competitor.clone(), early.clone());
    rig.grants().on_take(Some(Arc::new(move || {
        if !once(&first) {
            return;
        }
        let auth = auth.clone();
        let rx = start(move || auth.sweep_now());
        early2.store(rx.recv_timeout(SETTLE).is_ok(), Ordering::SeqCst);
        if !early2.load(Ordering::SeqCst) {
            *c2.lock().unwrap() = Some(rx);
        }
    })));
    rig.pick("primary:T", None).unwrap();
    assert!(!early.load(Ordering::SeqCst), "the sweep ran inside pick's section");
    competitor.lock().unwrap().take().expect("hook ran").recv_timeout(WAIT).unwrap().unwrap();
    assert_eq!(rig.grants().releases().len(), 0, "the sweep released the grant just taken");
    assert!(rig.grants().holds(&ident("primary:T")));
    assert_eq!(rig.rows().len(), 1);
}

#[test]
fn saf_authority_state_lives_in_the_instance_not_a_static() {
    // Two authorities sweep independently; a static swept flag would let the second skip it.
    let orphan = tree_uri("primary:Orphan");
    for _ in 0..2 {
        let rig = Rig::new(None, &[&orphan]);
        rig.auth.retain(&[]).unwrap();
        assert_eq!(rig.grants().releases(), vec![orphan.clone()]);
    }
}

#[test]
fn saf_authority_store_bytes_stay_decodable_after_every_operation() {
    let rig = Rig::new(None, &[]);
    rig.pick("primary:A", None).unwrap();
    rig.pick("primary:B/c", None).unwrap();
    assert!(matches!(decode(&rig.bytes().unwrap()), Decoded::Rows(rows) if rows.len() == 2));
    rig.auth.retain(&[canon_of("primary:A")]).unwrap();
    assert!(matches!(decode(&rig.bytes().unwrap()), Decoded::Rows(rows) if rows.len() == 1));
}

// ---------------------------------------------------------------------------
// The sync folder's rows
// ---------------------------------------------------------------------------

const OLD: &str = "primary:Old";
const NEW: &str = "primary:RisuSync";
const SPELLED: &str = "primary:risusync";
const FOLDER_ID: &str = "0123456789abcdefghijklmnop";

fn sync_row(tree_doc_id: &str) -> Row {
    row_of(USE_SYNC, tree_doc_id)
}

/// The rows as `(use, tree id)`.
fn shape(rows: &[Row]) -> Vec<(String, String)> {
    rows.iter().map(|row| (row.use_.clone(), row.tree_doc_id.clone())).collect()
}

fn pair(use_: &str, tree_doc_id: &str) -> (String, String) {
    (use_.to_owned(), tree_doc_id.to_owned())
}

/// The sync record beside the rig's store, with the real state that writes it.
struct SyncRecord {
    state: SyncState,
    path: PathBuf,
}

impl SyncRecord {
    fn of(rig: &Rig) -> SyncRecord {
        SyncRecord { state: SyncState::new(), path: rig.dir.0.join(".sync-folder.json") }
    }

    /// A record bound to `tree_doc_id` with one folder entry.
    fn bound(rig: &Rig, tree_doc_id: &str) -> SyncRecord {
        let record = SyncRecord::of(rig);
        record.write(&canon_of(tree_doc_id), "Old", 7).unwrap();
        record.state.bind(&RealOps, &record.path, FOLDER_ID, 7).unwrap();
        record
    }

    fn write(&self, canon_key: &str, label: &str, at: u64) -> Result<(), SyncCode> {
        let root = RootRec::saf(canon_key.to_owned(), label.to_owned(), at);
        self.state.pick_root(&RealOps, &self.path, root)
    }

    fn read(&self) -> RecordV1 {
        match read_record(&RealOps, &self.path) {
            RecordState::Ok(record) => record,
            other => panic!("expected an Ok record, got {other:?}"),
        }
    }

    fn key(&self) -> String {
        key_of_canon(&self.read().root.expect("a root").canon).expect("a canon").to_owned()
    }

    fn bytes(&self) -> Vec<u8> {
        fs::read(&self.path).unwrap()
    }
}

/// A pick of the sync folder whose record step succeeds.
fn pick_sync(rig: &Rig, tree_doc_id: &str) -> Result<SyncPicked, SyncPickError<()>> {
    rig.grants().script_pick(&tree_uri(tree_doc_id), RW);
    rig.auth.pick_sync(|_, _, _| Ok(()))
}

#[test]
fn saf_sync_pick_writes_the_row_then_the_record_then_drops_the_old_row_and_releases_it() {
    let rig = Rig::new(Some(vec![sync_row(OLD)]), &[&tree_uri(OLD)]);
    rig.grants().script_pick(&tree_uri(NEW), RW);
    let events = rig.grants().events();
    let reply = rig.auth.pick_sync(|canon_key, label, _| {
        events.lock().unwrap().push(format!("record:{canon_key}:{label}"));
        Ok::<(), ()>(())
    });
    assert_eq!(reply, Ok(SyncPicked::Picked { canon: canon_of(NEW), label: "RisuSync".into(), overlap: false }));
    let trail: Vec<String> = events.lock().unwrap().iter().filter(|event| *event != "pick").cloned().collect();
    assert_eq!(
        trail,
        [
            format!("take:{}", tree_uri(NEW)),
            "write".to_owned(),
            format!("record:{}:RisuSync", canon_of(NEW)),
            "write".to_owned(),
            format!("release:{}", tree_uri(OLD)),
        ]
    );
    assert_eq!(shape(&rig.rows()), [pair(USE_SYNC, NEW)]);
    assert_eq!(rig.grants().held(), [tree_uri(NEW)]);
}

#[test]
fn saf_sync_pick_that_cannot_write_the_row_keeps_the_old_folder_and_gives_back_its_grant() {
    let rig = Rig::new(Some(vec![sync_row(OLD)]), &[&tree_uri(OLD)]);
    let before = rig.bytes();
    rig.fail.store(true, Ordering::SeqCst);
    rig.grants().script_pick(&tree_uri(NEW), RW);
    let reply = rig.auth.pick_sync(|_, _, _| -> Result<(), ()> { panic!("no record without a row") });
    assert_eq!(reply, Err(SyncPickError::Failed(Code::StoreWriteFailed)));
    assert_eq!(rig.bytes(), before);
    assert_eq!(rig.grants().releases(), [tree_uri(NEW)]);
    assert_eq!(rig.grants().held(), [tree_uri(OLD)]);
}

#[test]
fn saf_sync_pick_whose_record_fails_writes_the_rows_back_and_releases_only_the_new_grant() {
    let rig = Rig::new(Some(vec![folder("primary:Work"), sync_row(OLD)]), &[&tree_uri("primary:Work"), &tree_uri(OLD)]);
    rig.grants().script_pick(&tree_uri(NEW), RW);
    let reply = rig.auth.pick_sync(|_, _, _| Err(SyncCode::Io));
    assert_eq!(reply, Err(SyncPickError::Sync(SyncCode::Io)));
    assert_eq!(shape(&rig.rows()), [pair(USE_FOLDER, "primary:Work"), pair(USE_SYNC, OLD)]);
    assert_eq!(rig.grants().releases(), [tree_uri(NEW)]);
    assert_eq!(rig.grants().held(), [tree_uri("primary:Work"), tree_uri(OLD)]);
}

#[test]
fn saf_sync_pick_during_a_run_leaves_row_grant_and_record() {
    let rig = Rig::new(Some(vec![sync_row(OLD)]), &[&tree_uri(OLD)]);
    let record = SyncRecord::bound(&rig, OLD);
    let (rows, bytes) = (rig.rows(), record.bytes());
    let _run = record.state.begin_run().unwrap();
    rig.grants().script_pick(&tree_uri(NEW), RW);
    let reply = rig.auth.pick_sync(|canon_key, label, at| record.write(canon_key, label, at));
    assert_eq!(reply, Err(SyncPickError::Sync(SyncCode::Busy)));
    assert_eq!(rig.rows(), rows);
    assert_eq!(record.bytes(), bytes);
    assert_eq!(rig.grants().releases(), [tree_uri(NEW)]);
    assert_eq!(rig.grants().held(), [tree_uri(OLD)]);
}

#[test]
fn saf_sync_pick_releases_nothing_when_the_write_back_fails_too() {
    let rig = Rig::new(Some(vec![sync_row(OLD)]), &[&tree_uri(OLD)]);
    rig.grants().script_pick(&tree_uri(NEW), RW);
    let fail = rig.fail.clone();
    let reply = rig.auth.pick_sync(|_, _, _| {
        fail.store(true, Ordering::SeqCst);
        Err(SyncCode::Io)
    });
    assert_eq!(reply, Err(SyncPickError::Sync(SyncCode::Io)));
    assert_eq!(shape(&rig.rows()), [pair(USE_SYNC, OLD), pair(USE_SYNC, NEW)], "the added row stays as a spare");
    assert_eq!(rig.grants().releases().len(), 0);
    assert_eq!(rig.grants().held(), [tree_uri(OLD), tree_uri(NEW)]);
}

#[test]
fn saf_sync_pick_of_the_same_folder_keeps_the_grant_it_already_holds() {
    let rig = Rig::new(Some(vec![sync_row(NEW)]), &[&tree_uri(NEW)]);
    rig.fail.store(true, Ordering::SeqCst);
    assert_eq!(pick_sync(&rig, NEW), Err(SyncPickError::Failed(Code::StoreWriteFailed)));
    assert_eq!(rig.grants().held(), [tree_uri(NEW)], "the folder still opens");
    assert_eq!((rig.grants().takes().len(), rig.grants().releases().len()), (0, 0));
    assert_eq!(rig.auth.tree_of_key(&key_of(NEW)), Ok(Some(ident(NEW))));

    rig.fail.store(false, Ordering::SeqCst);
    assert!(pick_sync(&rig, NEW).is_ok());
    assert_eq!((rig.grants().takes().len(), rig.grants().releases().len()), (0, 0));
    assert_eq!(shape(&rig.rows()), [pair(USE_SYNC, NEW)]);
}

/// What a process stopped at one point leaves behind.
struct Stop {
    point: &'static str,
    store: Vec<u8>,
    held: Vec<String>,
    record_key: String,
}

/// The states between each pair of writes of a pick that replaces the folder `old` with
/// `new`.
fn stops_of_a_pick(old: &str, new: &str) -> Vec<Stop> {
    let rig = Rig::new(Some(vec![sync_row(old)]), &[&tree_uri(old)]);
    let record = Arc::new(SyncRecord::bound(&rig, old));
    let stops = Arc::new(Mutex::new(Vec::new()));
    let keep: Arc<dyn Fn(&'static str) + Send + Sync> = {
        let (auth, record, stops, file) = (rig.auth.clone(), record.clone(), stops.clone(), rig.dir.file());
        Arc::new(move |point| {
            let stop = Stop { point, store: fs::read(&file).unwrap(), held: auth.grants().held(), record_key: record.key() };
            stops.lock().unwrap().push(stop);
        })
    };
    let at_take = keep.clone();
    rig.grants().on_take(Some(Arc::new(move || at_take("grant taken"))));
    let at_release = keep.clone();
    rig.grants().on_release(Some(Arc::new(move || at_release("rows final"))));
    rig.grants().script_pick(&tree_uri(new), RW);
    rig.auth
        .pick_sync(|canon_key, label, at| {
            keep("row written");
            record.write(canon_key, label, at)?;
            keep("record written");
            Ok::<(), SyncCode>(())
        })
        .unwrap();
    keep("done");
    rig.grants().on_take(None);
    rig.grants().on_release(None);
    let stops = std::mem::take(&mut *stops.lock().unwrap());
    stops
}

#[test]
fn saf_sync_pick_stopped_between_any_two_writes_still_opens_the_records_folder() {
    for (old, new) in [(OLD, NEW), (NEW, SPELLED)] {
        let stops = stops_of_a_pick(old, new);
        let points: Vec<&str> = stops.iter().map(|stop| stop.point).collect();
        assert_eq!(points, ["grant taken", "row written", "record written", "rows final", "done"], "{old} to {new}");
        for stop in stops {
            let held: Vec<&str> = stop.held.iter().map(String::as_str).collect();
            let rig = Rig::new(None, &held);
            fs::write(rig.dir.file(), &stop.store).unwrap();
            let label = format!("{old} to {new}, {}", stop.point);
            rig.auth.sweep_now().unwrap_or_else(|code| panic!("{label}: {code:?}"));
            let tree = rig.auth.tree_of_key(&stop.record_key).unwrap().unwrap_or_else(|| panic!("{label}: no tree"));
            assert_eq!(derive_key(&tree.0, &tree.1).unwrap(), stop.record_key, "{label}");
            assert!(rig.grants().holds(&tree), "{label}: the sweep kept the grant");
        }
    }
}

#[test]
fn saf_tree_of_key_answers_the_rows_own_tree_first() {
    let key = key_of(NEW);
    assert_eq!(key, key_of(SPELLED), "two spellings of one folder");
    let both = [tree_uri(NEW), tree_uri(SPELLED)];
    let both: Vec<&str> = both.iter().map(String::as_str).collect();

    // The row's tree, though another spelling is listed before it.
    let rig = Rig::new(Some(vec![sync_row(SPELLED)]), &both);
    assert_eq!(rig.auth.tree_of_key(&key), Ok(Some(ident(SPELLED))));
    // Without a row, with an unreadable store and when the row's tree holds no grant: the
    // grant whose derived key matches.
    let rig = Rig::new(None, &both);
    assert_eq!(rig.auth.tree_of_key(&key), Ok(Some(ident(NEW))));
    fs::write(rig.dir.file(), UNPARSABLE).unwrap();
    assert_eq!(rig.auth.tree_of_key(&key), Ok(Some(ident(NEW))));
    assert_eq!(rig.bytes().unwrap(), UNPARSABLE);
    let rig = Rig::new(Some(vec![sync_row(SPELLED)]), &[&tree_uri(NEW)]);
    assert_eq!(rig.auth.tree_of_key(&key), Ok(Some(ident(NEW))));
    assert_eq!(rig.auth.tree_of_key(&key_of(OLD)), Ok(None));

    // A grant that can only read, or only write, is no tree, by the row or by the search.
    for (read, write) in [(true, false), (false, true)] {
        let rig = Rig::new(Some(vec![sync_row(NEW)]), &[]);
        rig.grants().seed_flags(&tree_uri(NEW), read, write);
        assert_eq!(rig.auth.tree_of_key(&key), Ok(None), "read {read}, write {write}");
    }
    assert_eq!(rig.grants().releases().len(), 0, "a lookup releases nothing");
}

#[test]
fn saf_workspace_sweep_forget_retain_and_forget_all_keep_the_sync_folder() {
    let rows = vec![folder("primary:Work"), sync_row(NEW)];
    let held = [tree_uri("primary:Work"), tree_uri(NEW)];
    let held: Vec<&str> = held.iter().map(String::as_str).collect();
    let rig = Rig::new(Some(rows), &held);
    rig.auth.sweep_now().unwrap();
    rig.auth.forget(&canon_of(NEW)).unwrap();
    assert_eq!(rig.rows().len(), 2, "a workspace forget does not reach the sync row");
    rig.auth.retain(&[]).unwrap();
    assert_eq!(shape(&rig.rows()), [pair(USE_SYNC, NEW)]);
    rig.auth.forget_all().unwrap();
    assert_eq!(shape(&rig.rows()), [pair(USE_SYNC, NEW)]);
    assert_eq!(rig.grants().held(), [tree_uri(NEW)]);
}

#[test]
fn saf_a_workspace_folder_beside_or_around_the_sync_folder_is_picked_and_never_one_in_it() {
    const BASE: &str = "primary:Work/Sync";
    let with_sync = || {
        let rig = Rig::new(Some(vec![sync_row(BASE)]), &[&tree_uri(BASE)]);
        SyncRecord::bound(&rig, BASE);
        rig
    };
    for chosen in [BASE, "primary:Work/Sync/x", "primary:work/SYNC"] {
        let rig = with_sync();
        assert_eq!(rig.pick(chosen, None), Err(Code::SyncFolder), "{chosen}");
        assert_eq!((rig.grants().takes().len(), rig.grants().releases().len()), (0, 0), "{chosen}");
        assert_eq!(shape(&rig.rows()), [pair(USE_SYNC, BASE)], "{chosen}");
    }
    for chosen in ["primary:Work", "primary:Work/Other", "primary:Work/Sync2", "1A2B-3C4D:Work/Sync"] {
        let rig = with_sync();
        assert!(matches!(rig.pick(chosen, None), Ok(PickReply::Picked { .. })), "{chosen}");
        assert_eq!(shape(&rig.rows()), [pair(USE_SYNC, BASE), pair(USE_FOLDER, chosen)], "{chosen}");
    }
    // A folder that meets both answers as a workspace overlap.
    let rows = vec![folder("primary:Work/Notes"), sync_row(BASE)];
    let held = [tree_uri("primary:Work/Notes"), tree_uri(BASE)];
    let held: Vec<&str> = held.iter().map(String::as_str).collect();
    let rig = Rig::new(Some(rows), &held);
    SyncRecord::bound(&rig, BASE);
    assert_eq!(rig.pick("primary:Work", None), Err(Code::Overlap));
}

#[test]
fn saf_a_bound_workspace_in_the_sync_folder_is_refused_at_every_check() {
    const BASE: &str = "primary:Work/Sync";
    for chosen in [BASE, "primary:Work/Sync/x", "primary:Work/Sync/x/y", "primary:work/SYNC"] {
        let mut held = vec![tree_uri(BASE), tree_uri(chosen)];
        held.dedup();
        let held: Vec<&str> = held.iter().map(String::as_str).collect();
        let rig = Rig::new(Some(vec![folder(chosen), sync_row(BASE)]), &held);
        SyncRecord::bound(&rig, BASE);
        assert_eq!(rig.auth.check(&canon_of(chosen)).map(drop), Err(Code::SyncFolder), "{chosen}");
    }
}

#[test]
fn saf_the_same_sync_folder_chosen_again_without_a_grant_replaces_its_row() {
    const WORK: &str = "primary:Work";
    for (chosen, record_fails) in [(NEW, false), (SPELLED, false), (SPELLED, true)] {
        let label = format!("{chosen}, record fails: {record_fails}");
        let rig = Rig::new(Some(vec![folder(WORK), sync_row(NEW)]), &[&tree_uri(WORK)]);
        let record = SyncRecord::bound(&rig, NEW);
        let before = record.read();
        rig.grants().script_pick(&tree_uri(chosen), RW);
        let reply = rig.auth.pick_sync(|canon_key, name, at| {
            if record_fails {
                return Err(SyncCode::Io);
            }
            record.write(canon_key, name, at)
        });
        assert_eq!(rig.grants().takes(), [tree_uri(chosen)], "{label}");
        let row_doc = if record_fails { NEW } else { chosen };
        assert_eq!(shape(&rig.rows()), [pair(USE_FOLDER, WORK), pair(USE_SYNC, row_doc)], "{label}");
        assert!(rig.auth.check(&canon_of(WORK)).is_ok(), "{label}: the workspace folder still answers");
        let after = record.read();
        assert_eq!((after.device_tag, after.folders), (before.device_tag, before.folders), "{label}");
        if record_fails {
            assert_eq!(reply, Err(SyncPickError::Sync(SyncCode::Io)), "{label}");
            assert_eq!(rig.grants().releases(), [tree_uri(chosen)], "{label}");
        } else {
            assert!(reply.is_ok(), "{label}");
            assert_eq!(rig.grants().releases().len(), 0, "{label}");
            assert_eq!(rig.auth.tree_of_key(&record.key()), Ok(Some(ident(chosen))), "{label}");
        }
    }
}

#[test]
fn saf_the_sync_folder_is_forgotten_without_a_grant_a_root_or_a_readable_store() {
    for label in ["no grant", "no root"] {
        let held = if label == "no root" { vec![tree_uri(OLD)] } else { Vec::new() };
        let held: Vec<&str> = held.iter().map(String::as_str).collect();
        let rig = Rig::new(Some(vec![sync_row(OLD)]), &held);
        rig.grants().set_root_error(&ident(OLD), Some(TreeErr::Missing));
        let record = SyncRecord::bound(&rig, OLD);
        let tag = record.read().device_tag;
        assert_eq!(rig.auth.forget_sync(|| record.state.forget(&RealOps, &record.path)), Ok(()), "{label}");
        let after = record.read();
        assert_eq!((after.root.clone(), after.device_tag.clone()), (None, tag), "{label}");
        assert_eq!(rig.rows(), Vec::new(), "{label}");
        assert_eq!(rig.grants().held().len(), 0, "{label}");
        // A different folder can be chosen and bound.
        rig.grants().script_pick(&tree_uri(NEW), RW);
        assert!(rig.auth.pick_sync(|canon_key, name, at| record.write(canon_key, name, at)).is_ok(), "{label}");
        assert_eq!(record.key(), key_of(NEW), "{label}");
    }

    let rig = Rig::new(None, &[]);
    let record = SyncRecord::bound(&rig, OLD);
    fs::write(rig.dir.file(), UNPARSABLE).unwrap();
    assert_eq!(rig.auth.forget_sync(|| record.state.forget(&RealOps, &record.path)), Ok(()));
    assert_eq!(record.read().root, None);
    assert_eq!(rig.bytes().unwrap(), UNPARSABLE);
}

#[test]
fn saf_the_sync_folder_is_not_forgotten_during_a_run() {
    let rig = Rig::new(Some(vec![sync_row(OLD)]), &[&tree_uri(OLD)]);
    let record = SyncRecord::bound(&rig, OLD);
    let _run = record.state.begin_run().unwrap();
    assert_eq!(rig.auth.forget_sync(|| record.state.forget(&RealOps, &record.path)), Err(SyncCode::Busy));
    assert_eq!(shape(&rig.rows()), [pair(USE_SYNC, OLD)]);
    assert_eq!(rig.grants().held(), [tree_uri(OLD)]);
}

// ---------------------------------------------------------------------------
// The sync-folder fence of a check
// ---------------------------------------------------------------------------

/// The grants of `rig` as another process finds them, over the same store and record.
fn restarted(rig: &Rig) -> TestAuthority {
    let grants = FakeGrants::new();
    for uri in rig.grants().held() {
        grants.seed(&uri);
    }
    let ops = TestOps { fail: Arc::new(AtomicBool::new(false)), events: grants.events() };
    Authority::new(grants, ops, rig.dir.file(), rig.dir.0.join(".sync-folder.json"), PKG)
}

/// Whether the folder of `tree_doc_id` checks out with `name` below it fenced.
fn fences(auth: &TestAuthority, tree_doc_id: &str, name: &str) -> bool {
    auth.check(&canon_of(tree_doc_id)).expect("the folder checks out").fence.covers(&[name], false)
}

/// A pick of the sync folder that writes the record.
fn choose_sync(rig: &Rig, record: &SyncRecord, tree_doc_id: &str) -> SyncPicked {
    rig.grants().script_pick(&tree_uri(tree_doc_id), RW);
    rig.auth.pick_sync(|canon_key, label, at| record.write(canon_key, label, at)).expect("the sync pick binds")
}

#[test]
fn saf_the_fence_follows_the_sync_folder_through_restarts_lost_access_and_new_choices() {
    const WORK: &str = "primary:Work";
    const SYNC: &str = "primary:Work/Sync";
    for sync_first in [true, false] {
        let rig = Rig::new(None, &[]);
        let record = SyncRecord::of(&rig);
        if sync_first {
            choose_sync(&rig, &record, SYNC);
            rig.pick(WORK, None).unwrap();
        } else {
            rig.pick(WORK, None).unwrap();
            choose_sync(&rig, &record, SYNC);
        }
        assert!(fences(&rig.auth, WORK, "Sync"), "sync first: {sync_first}");
        assert!(!fences(&rig.auth, WORK, "Other"), "sync first: {sync_first}");
        assert!(fences(&restarted(&rig), WORK, "Sync"), "after a restart");

        rig.grants().release(&tree_uri(SYNC)).unwrap();
        assert!(fences(&rig.auth, WORK, "Sync"), "without the sync folder's permission");

        choose_sync(&rig, &record, "primary:work/SYNC");
        assert_eq!(record.key(), key_of(SYNC), "another spelling is the same key");
        assert!(fences(&rig.auth, WORK, "Sync"), "chosen again in another spelling");

        rig.auth.forget_sync(|| record.state.forget(&RealOps, &record.path)).unwrap();
        assert!(!fences(&rig.auth, WORK, "Sync"), "forgotten");

        choose_sync(&rig, &record, "primary:Work/Other");
        assert!(fences(&rig.auth, WORK, "Other") && !fences(&rig.auth, WORK, "Sync"), "another sync folder");
    }
}

#[test]
fn saf_the_same_sync_folder_chosen_again_reports_no_overlap() {
    let rig = Rig::new(None, &[]);
    let record = SyncRecord::of(&rig);
    for round in 0..2 {
        let reply = choose_sync(&rig, &record, NEW);
        let expected = SyncPicked::Picked { canon: canon_of(NEW), label: "RisuSync".into(), overlap: false };
        assert_eq!(reply, expected, "round {round}");
    }
}

#[test]
fn saf_a_workspace_folder_and_a_sync_folder_that_are_one_never_take_each_others_permission() {
    const SHARED: &str = "primary:Work";
    let work_only = || {
        let rig = Rig::new(None, &[]);
        rig.pick(SHARED, None).unwrap();
        rig
    };
    let both = || {
        let rig = work_only();
        let record = SyncRecord::of(&rig);
        choose_sync(&rig, &record, SHARED);
        (rig, record)
    };
    // The check of a workspace folder whose permission is gone answers `root-revoked`.
    let opens = |rig: &Rig| rig.auth.check(&canon_of(SHARED)).map(drop);
    let sync_opens = |rig: &Rig| rig.auth.tree_of_key(&key_of(SHARED));

    let rig = work_only();
    rig.fail.store(true, Ordering::SeqCst);
    assert_eq!(pick_sync(&rig, SHARED), Err(SyncPickError::Failed(Code::StoreWriteFailed)));
    assert_eq!(opens(&rig), Ok(()), "failed row write");

    let rig = work_only();
    rig.grants().script_pick(&tree_uri(SHARED), RW);
    assert_eq!(rig.auth.pick_sync(|_, _, _| Err(SyncCode::Io)), Err(SyncPickError::Sync(SyncCode::Io)));
    assert_eq!(opens(&rig), Ok(()), "failed record write");

    let (rig, _) = both();
    rig.auth.forget(&canon_of(SHARED)).unwrap();
    assert_eq!(sync_opens(&rig), Ok(Some(ident(SHARED))), "workspace forget");

    let (rig, _) = both();
    rig.auth.retain(&[]).unwrap();
    assert_eq!(sync_opens(&rig), Ok(Some(ident(SHARED))), "retain");

    let (rig, record) = both();
    rig.auth.forget_sync(|| record.state.forget(&RealOps, &record.path)).unwrap();
    assert_eq!(opens(&rig), Ok(()), "sync forget");

    let (rig, record) = both();
    choose_sync(&rig, &record, NEW);
    assert_eq!(opens(&rig), Ok(()), "another sync folder");

    let (rig, _) = both();
    rig.auth.sweep_now().unwrap();
    assert_eq!(opens(&rig), Err(Code::SyncFolder), "sweep: fenced, not revoked");

    let (rig, _) = both();
    rig.auth.forget_all().unwrap();
    assert_eq!(sync_opens(&rig), Ok(Some(ident(SHARED))), "forget all");
}

/// Every way a record stops naming a sync folder.
const SPOILED: [&str; 6] = ["garbage", "newer", "unknown kind", "null root", "missing", "a directory"];

/// Spoils the record the writer wrote at `path`.
fn spoil(path: &Path, how: &str) {
    let edit = |change: &dyn Fn(&mut Value)| {
        let mut value: Value = serde_json::from_slice(&fs::read(path).unwrap()).unwrap();
        change(&mut value);
        fs::write(path, serde_json::to_vec(&value).unwrap()).unwrap();
    };
    match how {
        "garbage" => fs::write(path, b"not json {").unwrap(),
        "newer" => edit(&|value| value["v"] = Value::from(2)),
        "unknown kind" => edit(&|value| value["root"]["kind"] = Value::from("future")),
        "null root" => edit(&|value| value["root"] = Value::Null),
        "missing" => fs::remove_file(path).unwrap(),
        "a directory" => {
            fs::remove_file(path).unwrap();
            fs::create_dir(path).unwrap();
        }
        other => panic!("{other}"),
    }
}

#[test]
fn saf_a_record_that_names_no_sync_folder_fences_nothing() {
    for how in SPOILED {
        let rig = Rig::new(Some(vec![folder(NEW), sync_row(NEW)]), &[&tree_uri(NEW)]);
        let record = SyncRecord::bound(&rig, NEW);
        assert_eq!(rig.auth.check(&canon_of(NEW)).map(drop), Err(Code::SyncFolder), "{how}: the writer's record fences");
        spoil(&record.path, how);
        assert_eq!(rig.auth.check(&canon_of(NEW)).map(|checked| checked.fence), Ok(Fence::Open), "{how}");
    }
}

#[test]
fn saf_a_record_that_names_no_sync_folder_refuses_no_workspace_pick() {
    for how in SPOILED {
        let rig = Rig::new(Some(vec![sync_row(NEW)]), &[&tree_uri(NEW)]);
        let record = SyncRecord::bound(&rig, NEW);
        spoil(&record.path, how);
        assert!(matches!(rig.pick(NEW, None), Ok(PickReply::Picked { .. })), "{how}");
        assert_eq!(shape(&rig.rows()), [pair(USE_SYNC, NEW), pair(USE_FOLDER, NEW)], "{how}");
    }
}
