//! Host tests for the grants file and the remembered grants (D1-1b). Rows named
//! `folder_grant_*` or `folder_grants_*`; `cargo test --lib folder_grant` selects them.
//! The registry runs against the fake file system and a real scratch directory for the
//! two files; the Windows rows print `SKIPPED <row>: <reason>` elsewhere.
//!
//! Fixtures are the writer's: files come from `encode`, from a real Remember or from
//! `serde_json::Value` edits of writer output; no file is typed by hand.

use std::cell::{Cell, RefCell};
use std::collections::BTreeSet;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::TryLockError;

use serde_json::{json, Value};

use super::commands::{Addr, Ctx};
use super::fake::{logical, Fake, FinalMode};
use super::grants::{
    lock_grants, new_state, Always, AutoArg, CreateArgs, CreateReply, Duration, Grant, GrantPickReply, GrantState, GrantsLock,
    KeptReply, Now, Rights, Subject, SubjectArg, SubjectKind,
};
use super::grants_file::{
    decode, encode, exit_attempt, grants_file_path, install, Auto, Pending, AUTO_CREATE_MAX, EMPTY_V2,
    GRANTS_FILE_NAME, GRANTS_TEMPS,
};
use super::ident::DirIdent;
use super::roots::{is_roots_temp_name, new_state as new_roots, roots_file_path, roots_temp_name, EnvInput, Policy, RawEnv, RootsLock};
use super::sync_fence::SyncSource;
use super::write::WriteArgs;
use super::{Code, FResult};
#[cfg(windows)]
use super::RealFs;
use crate::durable_write::{FileOps, RealOps};

const AT: u64 = 1_700_000_000_000;
const NOW: Now = Now { wall: AT, mono: 1_000 };

fn skipped(row: &str, reason: &str) {
    println!("SKIPPED {row}: {reason}");
}

struct Scratch(PathBuf);

impl Drop for Scratch {
    fn drop(&mut self) {
        if self.0.starts_with(std::env::temp_dir()) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }
}

fn strs(items: &[&str]) -> Vec<String> {
    items.iter().map(|item| (*item).to_owned()).collect()
}

fn sub(who: &str) -> SubjectArg {
    SubjectArg { kind: "assistant".into(), id: who.into() }
}

fn canon_of(path: &str) -> String {
    logical(path).to_string_lossy().into_owned()
}

// ---------------------------------------------------------------------------
// Harness
// ---------------------------------------------------------------------------

/// Fails chosen `rename_open` calls (counted from 1 since the last reset), or all of
/// them; every other operation is the real one. A failure is not a retryable error, so
/// each failing call is one attempt.
struct FaultOps {
    calls: Cell<usize>,
    fail_calls: RefCell<Vec<usize>>,
    fail_all: Cell<bool>,
}

impl FaultOps {
    fn new() -> FaultOps {
        FaultOps { calls: Cell::new(0), fail_calls: RefCell::new(Vec::new()), fail_all: Cell::new(false) }
    }

    fn failing_all() -> FaultOps {
        let ops = FaultOps::new();
        ops.fail_all.set(true);
        ops
    }

    fn failing(calls: &[usize]) -> FaultOps {
        let ops = FaultOps::new();
        *ops.fail_calls.borrow_mut() = calls.to_vec();
        ops
    }
}

impl FileOps for FaultOps {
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
    fn rename_open(&self, file: &fs::File, from: &Path, to: &Path) -> io::Result<()> {
        let call = self.calls.get() + 1;
        self.calls.set(call);
        if self.fail_all.get() || self.fail_calls.borrow().contains(&call) {
            return Err(io::Error::new(io::ErrorKind::Other, "rename refused"));
        }
        RealOps.rename_open(file, from, to)
    }
    fn sync_dir(&self, dir: &Path) -> io::Result<()> {
        RealOps.sync_dir(dir)
    }
    fn remove(&self, path: &Path) -> io::Result<()> {
        RealOps.remove(path)
    }
    fn sleep_ms(&self, ms: u64) {
        RealOps.sleep_ms(ms)
    }
    fn temp_name(&self) -> String {
        RealOps.temp_name()
    }
    fn create_dir_all(&self, dir: &Path) -> io::Result<()> {
        fs::create_dir_all(dir)
    }
}

/// Records, at each commit rename, whether `GrantsLock` and `RootsLock` are held.
struct LockOps<'a> {
    grants: &'a GrantsLock,
    roots: &'a RootsLock,
    seen: RefCell<Vec<(bool, bool)>>,
}

impl LockOps<'_> {
    fn note(&self) {
        let grants = matches!(self.grants.try_lock(), Err(TryLockError::WouldBlock));
        let roots = matches!(self.roots.try_lock(), Err(TryLockError::WouldBlock));
        self.seen.borrow_mut().push((grants, roots));
    }
}

impl FileOps for LockOps<'_> {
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
    fn rename_open(&self, file: &fs::File, from: &Path, to: &Path) -> io::Result<()> {
        self.note();
        RealOps.rename_open(file, from, to)
    }
    fn sync_dir(&self, dir: &Path) -> io::Result<()> {
        RealOps.sync_dir(dir)
    }
    fn remove(&self, path: &Path) -> io::Result<()> {
        RealOps.remove(path)
    }
    fn sleep_ms(&self, ms: u64) {
        RealOps.sleep_ms(ms)
    }
    fn temp_name(&self) -> String {
        RealOps.temp_name()
    }
    fn create_dir_all(&self, dir: &Path) -> io::Result<()> {
        fs::create_dir_all(dir)
    }
}

/// A fake file system, both locks, the two real files in a scratch directory.
struct FRig {
    fake: Fake,
    lock: RootsLock,
    grants: GrantsLock,
    roots_path: PathBuf,
    grants_path: PathBuf,
    env: EnvInput,
    /// Dropped last, after both holds.
    _scratch: Scratch,
}

impl FRig {
    /// The registry as the managed default: the grants store is not held.
    fn bare() -> FRig {
        let fake = Fake::new(FinalMode::Some);
        fake.dir("/work/proj").dir("/work/proj/sub").dir("/work/other").dir("/home/u").dir("/appdata/risu");
        for n in 1..=6 {
            fake.dir(&format!("/work/c{n}"));
        }
        let path = std::env::temp_dir().join(format!("risu-folder-grants-{}", uuid::Uuid::new_v4().simple()));
        fs::create_dir_all(&path).expect("create the scratch directory");
        let local = path.join("local");
        FRig {
            fake,
            lock: new_roots(),
            grants: new_state(),
            roots_path: roots_file_path(&local),
            grants_path: grants_file_path(&local),
            env: Ok(RawEnv {
                app_data: logical("/appdata/risu"),
                app_local_data: logical("/appdata/risu"),
                home: logical("/home/u"),
            }),
            _scratch: Scratch(path),
        }
    }

    /// The registry with the grants store installed over the (possibly missing) file.
    fn new() -> FRig {
        let rig = FRig::bare();
        rig.install();
        rig
    }

    fn install(&self) {
        install(&self.grants, &self.grants_path, &RealOps);
    }

    /// A process restart: the hold is released and a new registry reads the file.
    fn restart(&mut self) {
        exit_attempt(&self.grants, &RealOps);
        self.grants = new_state();
        self.install();
    }

    fn ctx_with<'a, O: FileOps>(&'a self, ops: &'a O) -> Ctx<'a, Fake, O> {
        Ctx {
            fs: &self.fake,
            ops,
            lock: &self.lock,
            grants: &self.grants,
            roots_path: &self.roots_path,
            env: &self.env,
            policy: Policy { fold: false, mount_check: false },
            sync: SyncSource::Off,
        }
    }

    fn ctx(&self) -> Ctx<'_, Fake, RealOps> {
        self.ctx_with(&RealOps)
    }

    fn write_file(&self, bytes: &[u8]) {
        fs::create_dir_all(self.grants_path.parent().unwrap()).expect("create the directory");
        fs::write(&self.grants_path, bytes).expect("write the grants file");
    }

    /// The file's bytes: by name, or through the hold where Windows refuses a second open.
    fn bytes(&self) -> Option<Vec<u8>> {
        fs::read(&self.grants_path).ok().or_else(|| lock_grants(&self.grants).store.read_back())
    }

    fn rows(&self) -> Vec<Value> {
        let bytes = self.bytes().expect("the grants file exists");
        let value: Value = serde_json::from_slice(&bytes).expect("the grants file is JSON");
        value["grants"].as_array().expect("grants is an array").clone()
    }

    fn claim_with<O: FileOps>(&self, ctx: &Ctx<'_, Fake, O>, dir: &str) -> String {
        match ctx.grant_pick(Some(logical(dir)), NOW).expect("the grant pick passes") {
            GrantPickReply::Picked { claim, .. } => claim,
            other => panic!("{other:?}"),
        }
    }

    fn claim(&self, dir: &str) -> String {
        self.claim_with(&self.ctx(), dir)
    }

    fn create_with<O: FileOps>(
        &self,
        ctx: &Ctx<'_, Fake, O>,
        claim: &str,
        who: &str,
        rights: &[&str],
        duration: &str,
    ) -> FResult<CreateReply> {
        let args = CreateArgs {
            claim: claim.to_owned(),
            subject: sub(who),
            rights: strs(rights),
            duration: duration.to_owned(),
            run: None,
            name: None,
            auto: None,
        };
        ctx.grant_create(&args, NOW)
    }

    fn create(&self, claim: &str, who: &str, rights: &[&str], duration: &str) -> FResult<CreateReply> {
        self.create_with(&self.ctx(), claim, who, rights, duration)
    }

    fn remember(&self, dir: &str, who: &str, rights: &[&str]) -> FResult<CreateReply> {
        let claim = self.claim(dir);
        self.create(&claim, who, rights, "remembered")
    }

    fn session(&self, dir: &str, who: &str, rights: &[&str]) -> CreateReply {
        let claim = self.claim(dir);
        self.create(&claim, who, rights, "session").expect("the session grant is created")
    }

    fn label(&self) -> &'static str {
        self.ctx().grants_list().store
    }

    fn grant_count(&self) -> usize {
        self.ctx().grants_list().grants.len()
    }

    fn pending(&self) -> Pending {
        lock_grants(&self.grants).store.pending()
    }

    /// The seam identity the fake answers for `path`.
    fn ident(&self, path: &str) -> DirIdent {
        let (vol, file) = self.fake.natural_ident(path);
        DirIdent { vol, file: Some(file) }
    }
}

/// A remembered grant as the writer takes it.
fn row(digit: char, who: &str, path: &str, rights: &[&str], ident: Option<DirIdent>, auto: Option<Auto>) -> Grant {
    Grant {
        id: digit.to_string().repeat(32),
        subject: Subject { kind: SubjectKind::Assistant, id: who.to_owned() },
        canon: canon_of(path),
        rights: Rights::parse(&strs(rights)).expect("the rights are valid"),
        duration: Duration::Remembered,
        at: AT,
        rev: 1,
        state: GrantState::Unchecked,
        ident,
        chain: None,
        auto,
        name: None,
        always: Default::default(),
    }
}

fn baseline() -> Grant {
    row(
        'a',
        "a1",
        "/work/proj",
        &["discover", "read", "create"],
        Some(DirIdent { vol: 0x11, file: Some(0xabcdef_u128) }),
        Some(Auto { create: 5 }),
    )
}

/// The writer's output for `baseline`, edited as a JSON value.
fn edited(edit: impl FnOnce(&mut Value)) -> Vec<u8> {
    let mut value: Value = serde_json::from_slice(&encode([&baseline()])).expect("the writer wrote JSON");
    edit(&mut value);
    serde_json::to_vec(&value).expect("the edit serializes")
}

/// What a newer writer would leave: `v` 3, one added row key and one added top key.
fn newer_bytes() -> Vec<u8> {
    edited(|value| {
        value["v"] = json!(3);
        value["extra"] = json!(true);
        value["grants"][0]["note"] = json!("x");
    })
}

// ---------------------------------------------------------------------------
// The codec
// ---------------------------------------------------------------------------

#[test]
fn folder_grants_n15m_every_malformed_v1_variant_is_unreadable() {
    assert_eq!(decode(&encode([&baseline()])).map(|grants| grants.len()), Some(1), "the baseline reads");
    let variants: Vec<(&str, Vec<u8>)> = vec![
        ("unknown top key", edited(|v| v["x"] = json!(1))),
        ("unknown row key", edited(|v| v["grants"][0]["x"] = json!(1))),
        ("unknown subject key", edited(|v| v["grants"][0]["subject"]["x"] = json!(1))),
        ("unknown ident key", edited(|v| v["grants"][0]["ident"]["x"] = json!(1))),
        ("unknown right", edited(|v| v["grants"][0]["rights"] = json!(["read", "fly"]))),
        ("unknown kind", edited(|v| v["grants"][0]["subject"]["kind"] = json!("robot"))),
        ("utility-task kind", edited(|v| v["grants"][0]["subject"]["kind"] = json!("utility-task"))),
        (
            "duplicate id",
            edited(|v| {
                let first = v["grants"][0].clone();
                v["grants"].as_array_mut().unwrap().push(first);
            }),
        ),
        ("upper-case id", edited(|v| v["grants"][0]["id"] = json!("A".repeat(32)))),
        ("short id", edited(|v| v["grants"][0]["id"] = json!("a".repeat(31)))),
        ("short vol", edited(|v| v["grants"][0]["ident"]["vol"] = json!("00ab"))),
        ("upper-case vol", edited(|v| v["grants"][0]["ident"]["vol"] = json!("00000000000000AB"))),
        ("upper-case file", edited(|v| v["grants"][0]["ident"]["file"] = json!(format!("{:032X}", 0xabcdef_u128)))),
        ("short file", edited(|v| v["grants"][0]["ident"]["file"] = json!("abcdef"))),
        ("missing file key", edited(|v| drop(v["grants"][0]["ident"].as_object_mut().unwrap().remove("file")))),
        ("missing ident key", edited(|v| drop(v["grants"][0].as_object_mut().unwrap().remove("ident")))),
        ("missing v", edited(|v| drop(v.as_object_mut().unwrap().remove("v")))),
        ("v is a string", edited(|v| v["v"] = json!("1"))),
        (
            "Modify without Read",
            edited(|v| {
                v["grants"][0]["rights"] = json!(["discover", "modify"]);
                drop(v["grants"][0].as_object_mut().unwrap().remove("auto"));
            }),
        ),
        ("no rights", edited(|v| v["grants"][0]["rights"] = json!([]))),
        ("empty canon", edited(|v| v["grants"][0]["canon"] = json!(""))),
        ("empty subject id", edited(|v| v["grants"][0]["subject"]["id"] = json!(""))),
        ("long subject id", edited(|v| v["grants"][0]["subject"]["id"] = json!("x".repeat(129)))),
        ("negative at", edited(|v| v["grants"][0]["at"] = json!(-1))),
        ("truncated", {
            let mut bytes = encode([&baseline()]);
            bytes.pop();
            bytes
        }),
        ("not json", b"not json".to_vec()),
    ];
    for (name, bytes) in &variants {
        assert!(decode(bytes).is_none(), "{name} must be unreadable");
    }
    assert!(decode(&newer_bytes()).is_none(), "a newer version is unreadable");
}

#[test]
fn folder_grants_n15k_rows_have_exactly_the_v1_keys() {
    fn keys(value: &Value) -> BTreeSet<String> {
        value.as_object().expect("an object").keys().cloned().collect()
    }
    let set = |names: &[&str]| names.iter().map(|name| (*name).to_owned()).collect::<BTreeSet<String>>();
    let with_auto: Value = serde_json::from_slice(&encode([&baseline()])).unwrap();
    assert_eq!(keys(&with_auto), set(&["v", "grants"]));
    let first = &with_auto["grants"][0];
    assert_eq!(keys(first), set(&["id", "subject", "canon", "ident", "rights", "at", "auto"]));
    assert_eq!(keys(&first["subject"]), set(&["kind", "id"]));
    assert_eq!(keys(&first["ident"]), set(&["vol", "file"]));
    assert_eq!(keys(&first["auto"]), set(&["create"]));
    // Without `auto` there is no `auto` key, and an absent file id is a `null`, not a missing key.
    let plain = row('b', "a1", "/work/proj", &["read"], Some(DirIdent { vol: 1, file: None }), None);
    let without: Value = serde_json::from_slice(&encode([&plain])).unwrap();
    let first = &without["grants"][0];
    assert_eq!(keys(first), set(&["id", "subject", "canon", "ident", "rights", "at"]));
    assert_eq!(first["ident"]["file"], Value::Null);
    assert!(first["ident"].as_object().unwrap().contains_key("file"));
}

#[test]
fn folder_grants_n15k_null_ident_row_survives_rewrite() {
    let nameless = row('c', "a1", "/work/proj", &["read"], None, None);
    let written = encode([&nameless]);
    let value: Value = serde_json::from_slice(&written).unwrap();
    assert_eq!(value["grants"][0]["ident"], Value::Null);
    let loaded = decode(&written).expect("a null-ident row reads");
    assert_eq!(loaded.len(), 1);
    assert!(loaded[0].ident.is_none());
    assert_eq!(encode(&loaded), written, "the row is written back as it was read");
}

#[test]
fn folder_grants_a1_auto_round_trip() {
    for create in [1u32, 5, 50] {
        let grant = row('d', "a1", "/work/proj", &["read", "create"], Some(DirIdent { vol: 3, file: Some(9) }), Some(Auto { create }));
        let bytes = encode([&grant]);
        let loaded = decode(&bytes).expect("the writer's file reads");
        assert_eq!(loaded[0].auto, Some(Auto { create }));
        assert_eq!(encode(&loaded), bytes, "n = {create}");
    }
    let plain = row('d', "a1", "/work/proj", &["read", "create"], None, None);
    let bytes = encode([&plain]);
    assert_eq!(decode(&bytes).unwrap()[0].auto, None);
    assert_eq!(encode(&decode(&bytes).unwrap()), bytes);
    assert_eq!(AUTO_CREATE_MAX, 50);
}

fn auto_variants() -> Vec<(&'static str, Vec<u8>)> {
    vec![
        ("create 0", edited(|v| v["grants"][0]["auto"] = json!({"create": 0}))),
        ("create above the maximum", edited(|v| v["grants"][0]["auto"] = json!({"create": AUTO_CREATE_MAX + 1}))),
        ("another key inside auto", edited(|v| v["grants"][0]["auto"] = json!({"create": 5, "x": 1}))),
        ("auto without create", edited(|v| v["grants"][0]["auto"] = json!({}))),
        (
            "auto on a row without the Create right",
            edited(|v| v["grants"][0]["rights"] = json!(["discover", "read"])),
        ),
    ]
}

#[test]
fn folder_grants_a2_auto_out_of_range_other_key_or_without_create_is_unreadable_and_kept() {
    for (name, bytes) in auto_variants() {
        assert!(decode(&bytes).is_none(), "{name}");
        assert_file_kept(&bytes, name);
    }
}

#[test]
fn folder_grants_a3_file_without_auto_loads_as_off() {
    let plain = edited(|v| drop(v["grants"][0].as_object_mut().unwrap().remove("auto")));
    assert_eq!(decode(&plain).expect("the row reads")[0].auto, None);
    // `"auto": null` is read as off and written back without the key.
    let null_auto = edited(|v| v["grants"][0]["auto"] = Value::Null);
    let loaded = decode(&null_auto).expect("a null auto reads as off");
    assert_eq!(loaded[0].auto, None);
    let mut expected = baseline();
    expected.auto = None;
    assert_eq!(encode(&loaded), encode([&expected]));
    assert_eq!(encode(&decode(&plain).unwrap()), encode([&expected]));
}

/// Bytes the v1 writer of the base build produced (generated before the v2 change).
const V1_ROWS: &[u8] = include_bytes!("../../tests/fixtures/grants-v1-rows.json");
const V1_EMPTY: &[u8] = include_bytes!("../../tests/fixtures/grants-v1-empty.json");

#[test]
fn folder_grants_c1_v1_file_from_main_writer_loads_and_saves_v2() {
    assert!(!V1_ROWS.contains(&b'\\') && !V1_EMPTY.contains(&b'\\'), "the fixtures hold no platform path separator");
    assert_eq!(V1_EMPTY, br#"{"v":1,"grants":[]}"#.as_slice());
    assert!(V1_ROWS.starts_with(br#"{"v":1,"#));
    let loaded = decode(V1_ROWS).expect("a v1 file reads");
    assert_eq!(loaded.len(), 3);
    assert_eq!(loaded[0].id, "a".repeat(32));
    assert_eq!((loaded[0].subject.id.as_str(), loaded[0].canon.as_str()), ("a1", "/proj"));
    assert_eq!(loaded[0].rights.names(), vec!["discover", "read", "create"]);
    assert_eq!(loaded[0].ident.map(|i| (i.vol, i.file)), Some((0x11, Some(0xabcdef_u128))));
    assert_eq!(loaded[0].auto, Some(Auto { create: 5 }));
    assert_eq!((loaded[1].subject.id.as_str(), loaded[1].canon.as_str()), ("a2", "/data"));
    assert_eq!(loaded[1].ident.map(|i| (i.vol, i.file)), Some((0x22, None)));
    assert_eq!(loaded[1].auto, None);
    assert_eq!((loaded[2].subject.id.as_str(), loaded[2].canon.as_str()), ("a1", "/n"));
    assert!(loaded[2].ident.is_none());
    assert!(loaded.iter().all(|grant| grant.name.is_none() && grant.always.is_empty() && grant.at == AT));

    let mut rig = FRig::bare();
    rig.write_file(V1_ROWS);
    rig.install();
    assert_eq!(rig.label(), "loaded");
    assert_eq!(rig.grant_count(), 3);
    let made = rig.remember("/work/other", "a1", &["discover"]).expect("a Remember beside the v1 rows");
    assert!(rig.ctx().grant_revoke(&made.grant.id).kept);
    let mut expected = br#"{"v":2,"#.to_vec();
    expected.extend_from_slice(&V1_ROWS[br#"{"v":1,"#.len()..]);
    assert_eq!(rig.bytes(), Some(expected), "the save wrote the same rows as v2");
    rig.restart();
    assert_eq!(rig.grant_count(), 3);
}

// ---------------------------------------------------------------------------
// The kept bytes
// ---------------------------------------------------------------------------

/// An unreadable file is honoured for nothing and no operation touches its bytes: a
/// Remember is refused with the claim kept, and a create, narrow, revoke,
/// revoke-by-subject, page reset and the exit attempt leave the bytes as they were.
fn assert_file_kept(bytes: &[u8], what: &str) {
    let rig = FRig::bare();
    rig.write_file(bytes);
    rig.install();
    assert_eq!(rig.label(), "unreadable", "{what}");
    assert_eq!(rig.grant_count(), 0, "{what}");
    let claim = rig.claim("/work/proj");
    assert_eq!(rig.create(&claim, "a1", &["discover", "read"], "remembered").err(), Some(Code::NotSaved), "{what}");
    let made = rig.create(&claim, "a1", &["discover", "read"], "session").expect("the claim was kept");
    let ctx = rig.ctx();
    assert!(ctx.grant_narrow(&made.grant.id, &strs(&["read"])).expect("narrow").kept, "{what}");
    assert!(ctx.grant_revoke(&made.grant.id).kept, "{what}");
    let again = rig.session("/work/other", "a1", &["discover"]);
    assert_eq!(ctx.grants_revoke_subject(&sub("a1")).expect("revoke by subject").revoked, 1, "{what}");
    let _ = again;
    // The "always" commands leave an unreadable store alone: a Session slot is memory
    // only, and a clear writes only when a Remembered grant changed.
    let (session, handle) = {
        let claim = rig.claim("/work/c1");
        let made = rig.create(&claim, "a1", &["discover", "read", "create", "delete"], "session").expect("a Session grant");
        let opened = ctx.run_open(&sub("a1"), &[made.grant.id.clone()], false).expect("the run opens");
        (made.grant.id, opened.handles[0].handle.clone())
    };
    assert!(ctx.grant_always_set(&handle, "changes", None).expect("a Session slot is set").kept, "{what}");
    assert!(ctx.grant_always_set(&handle, "delete", Some(&"a".repeat(32))).expect("a Session slot is set").kept, "{what}");
    assert!(ctx.grant_always_clear(&session, None).expect("clear").kept, "{what}");
    assert!(ctx.grants_clear_delete_always().kept, "{what}");
    ctx.page_reset();
    exit_attempt(&rig.grants, &RealOps);
    assert_eq!(rig.bytes().as_deref(), Some(bytes), "{what}: the bytes are kept");
}

#[test]
fn folder_grants_n15_unreadable_grants_file_honours_nothing_and_is_kept_byte_for_byte() {
    assert_file_kept(&newer_bytes(), "a newer file");
    assert_file_kept(b"{\"v\":1,\"grants\":[", "a truncated file");
}

#[test]
fn folder_grants_p1_persist_on_unreadable_store_refuses_and_keeps_bytes() {
    let rig = FRig::bare();
    let bytes = newer_bytes();
    rig.write_file(&bytes);
    rig.install();
    let grant = baseline();
    let written = lock_grants(&rig.grants).store.persist([&grant], &RealOps);
    assert!(!written, "an unreadable store is not written by a persist");
    assert_eq!(rig.bytes(), Some(bytes));
}

#[test]
fn folder_grants_n15_revoke_all_replaces_unreadable_file() {
    let rig = FRig::bare();
    rig.write_file(&newer_bytes());
    rig.install();
    assert_eq!(rig.ctx().grants_revoke_all().ok(), Some(super::commands::EmptyReply {}));
    assert_eq!(rig.bytes(), Some(EMPTY_V2.to_vec()));
    assert_eq!(rig.label(), "loaded");
    assert_eq!(rig.pending(), Pending::No);
}

#[test]
fn folder_grants_n15_not_held_refuses_remember_and_revoke_all_is_io() {
    let rig = FRig::bare();
    assert_eq!(rig.label(), "not-held");
    let claim = rig.claim("/work/proj");
    assert_eq!(rig.create(&claim, "a1", &["discover"], "remembered").err(), Some(Code::NotSaved));
    assert!(rig.create(&claim, "a1", &["discover"], "session").is_ok(), "the claim was kept");
    assert_eq!(rig.ctx().grants_revoke_all().err(), Some(Code::Io));
    assert_eq!(rig.grant_count(), 0, "memory is empty whatever the write did");
    assert_eq!(rig.pending(), Pending::Clear);
    assert_eq!(rig.bytes(), None, "nothing was written");
}

#[test]
fn folder_grants_n15o_revoke_all_on_writable_store_is_ok() {
    // A store with no file (Missing on Unix, created on Windows) and a store holding a grant.
    let missing = FRig::new();
    assert!(missing.ctx().grants_revoke_all().is_ok());
    assert_eq!(missing.bytes(), Some(EMPTY_V2.to_vec()));
    assert_eq!(missing.pending(), Pending::No);

    let loaded = FRig::new();
    loaded.remember("/work/proj", "a1", &["discover"]).expect("the grant is remembered");
    assert_eq!(loaded.rows().len(), 1);
    assert!(loaded.ctx().grants_revoke_all().is_ok());
    assert_eq!(loaded.bytes(), Some(EMPTY_V2.to_vec()));
    assert_eq!(loaded.pending(), Pending::No);
    assert_eq!(loaded.grant_count(), 0);
}

#[test]
fn folder_grants_n15_failed_revoke_write_is_retried_at_exit() {
    let rig = FRig::new();
    let one = rig.remember("/work/proj", "a1", &["discover"]).expect("remembered");
    let two = rig.remember("/work/other", "a1", &["discover"]).expect("remembered");
    assert_eq!(rig.rows().len(), 2);
    let faults = FaultOps::failing_all();
    let reply = rig.ctx_with(&faults).grant_revoke(&one.grant.id);
    assert!(!reply.kept, "the write failed");
    assert_eq!(rig.pending(), Pending::Rewrite);
    assert_eq!(rig.grant_count(), 1, "the grant is gone from memory");
    assert_eq!(rig.rows().len(), 2, "the file still holds both");
    exit_attempt(&rig.grants, &RealOps);
    let rows = rig.rows();
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0]["id"], json!(two.grant.id));
}

#[test]
fn folder_grants_n15_failed_narrow_and_revoke_subject_write_are_retried_at_exit() {
    let rig = FRig::new();
    let one = rig.remember("/work/proj", "a1", &["discover", "read"]).expect("remembered");
    rig.remember("/work/other", "a2", &["discover"]).expect("remembered");
    let faults = FaultOps::failing_all();
    let narrowed = rig.ctx_with(&faults).grant_narrow(&one.grant.id, &strs(&["read"])).expect("the narrow applies in memory");
    assert!(!narrowed.kept);
    assert_eq!(rig.pending(), Pending::Rewrite);
    let revoked = rig.ctx_with(&faults).grants_revoke_subject(&sub("a2")).expect("the revoke applies in memory");
    assert_eq!((revoked.revoked, revoked.kept), (1, false));
    exit_attempt(&rig.grants, &RealOps);
    let rows = rig.rows();
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0]["rights"], json!(["read"]));
}

#[test]
fn folder_grants_n15_revoke_subject_removes_rows_on_disk() {
    let mut rig = FRig::new();
    let one = rig.remember("/work/proj", "a1", &["discover"]).expect("remembered");
    let two = rig.remember("/work/other", "a2", &["discover"]).expect("remembered");
    assert_eq!(rig.rows().len(), 2);
    let revoked = rig.ctx().grants_revoke_subject(&sub("a1")).expect("the revoke applies");
    assert_eq!((revoked.revoked, revoked.kept), (1, true));
    assert_eq!(rig.pending(), Pending::No);
    let rows = rig.rows();
    assert_eq!(rows.len(), 1, "the file holds only the other subject before any exit write");
    assert_eq!(rows[0]["id"], json!(two.grant.id));
    rig.restart();
    let registry = lock_grants(&rig.grants);
    assert!(registry.grants.get(&one.grant.id).is_none(), "the revoked grant does not reload");
    assert!(registry.grants.get(&two.grant.id).is_some());
    assert_eq!(registry.grants.len(), 1);
}

#[test]
fn folder_grants_n15_failed_revoke_all_on_unreadable_is_retried_at_exit() {
    let rig = FRig::bare();
    let bytes = newer_bytes();
    rig.write_file(&bytes);
    rig.install();
    let faults = FaultOps::failing_all();
    assert_eq!(rig.ctx_with(&faults).grants_revoke_all().err(), Some(Code::Io));
    assert_eq!(rig.pending(), Pending::Clear);
    assert_eq!(rig.bytes(), Some(bytes), "the unreadable file is kept until the retry");
    exit_attempt(&rig.grants, &RealOps);
    assert_eq!(rig.bytes(), Some(EMPTY_V2.to_vec()), "the retry replaces it");
}

#[test]
fn folder_grants_n15_revoke_all_write_failure_is_io_and_memory_empty() {
    let rig = FRig::new();
    rig.remember("/work/proj", "a1", &["discover"]).expect("remembered");
    let faults = FaultOps::failing_all();
    assert_eq!(rig.ctx_with(&faults).grants_revoke_all().err(), Some(Code::Io));
    assert_eq!(rig.grant_count(), 0);
    assert_eq!(rig.pending(), Pending::Clear);
    assert_eq!(rig.rows().len(), 1, "the file still holds the grant");
    exit_attempt(&rig.grants, &RealOps);
    assert_eq!(rig.bytes(), Some(EMPTY_V2.to_vec()));
}

#[test]
fn folder_grants_n15n_remember_write_failure_is_not_saved_and_inserts_nothing() {
    let rig = FRig::new();
    // The first command opens the roots file (Windows creates it) with real operations,
    // so the refusal below comes from the failed grants write and not from a roots file
    // that is not held.
    assert!(rig.ctx().grant_revoke(&"0".repeat(32)).kept);
    let claim = rig.claim("/work/proj");
    let before = rig.bytes();
    let faults = FaultOps::failing_all();
    let ctx = rig.ctx_with(&faults);
    assert_eq!(rig.create_with(&ctx, &claim, "a1", &["discover"], "remembered").err(), Some(Code::NotSaved));
    assert!(faults.calls.get() > 0, "the grants write was attempted");
    assert_eq!(rig.grant_count(), 0, "nothing was inserted");
    assert_eq!(rig.bytes(), before);
    assert!(rig.create_with(&ctx, &claim, "a1", &["discover"], "session").is_ok(), "the claim was kept");
}

#[test]
fn folder_grants_n15s_list_store_reports_each_state() {
    assert_eq!(FRig::bare().label(), "not-held");
    let fresh = FRig::new();
    assert_eq!(fresh.label(), if cfg!(windows) { "loaded" } else { "missing" });
    let seeded = FRig::bare();
    seeded.write_file(EMPTY_V2);
    seeded.install();
    assert_eq!(seeded.label(), "loaded");
    let newer = FRig::bare();
    newer.write_file(&newer_bytes());
    newer.install();
    assert_eq!(newer.label(), "unreadable");
    exit_attempt(&seeded.grants, &RealOps);
    assert_eq!(seeded.label(), "not-held", "the exit release leaves the store not held");
}

// ---------------------------------------------------------------------------
// Remembered grants
// ---------------------------------------------------------------------------

#[test]
fn folder_grants_n9_session_and_once_never_reach_the_file() {
    let rig = FRig::new();
    let kept = rig.remember("/work/proj", "a1", &["discover"]).expect("remembered");
    rig.session("/work/other", "a1", &["discover"]);
    let run = rig.ctx().run_open(&sub("a1"), &[], false).expect("the run opens").run;
    let claim = rig.claim("/work/c1");
    let args = CreateArgs {
        claim,
        subject: sub("a1"),
        rights: strs(&["discover"]),
        duration: "once".into(),
        run: Some(run),
        name: None,
        auto: None,
    };
    rig.ctx().grant_create(&args, NOW).expect("the once grant is created");
    assert_eq!(rig.grant_count(), 3);
    let rows = rig.rows();
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0]["id"], json!(kept.grant.id));
}

#[test]
fn folder_grants_a7_session_grant_auto_is_never_written() {
    let rig = FRig::new();
    let session = rig.session("/work/other", "a1", &["discover", "read", "create"]);
    lock_grants(&rig.grants).grants.get_mut(&session.grant.id).expect("the grant exists").auto = Some(Auto { create: 5 });
    rig.remember("/work/proj", "a1", &["discover"]).expect("remembered");
    let text = String::from_utf8(rig.bytes().expect("the file exists")).unwrap();
    assert!(!text.contains("auto"), "{text}");
    assert_eq!(rig.rows().len(), 1);
}

#[test]
fn folder_grants_n9_remembered_grant_survives_reload() {
    let mut rig = FRig::new();
    let made = rig.remember("/work/proj", "a1", &["discover", "read"]).expect("remembered");
    assert_eq!(made.grant.state, GrantState::Ok);
    rig.restart();
    let listed = rig.ctx().grants_list();
    assert_eq!(listed.grants.len(), 1);
    assert_eq!(listed.grants[0].id, made.grant.id);
    assert_eq!(listed.grants[0].duration, "remembered");
    assert_eq!(listed.grants[0].state, GrantState::Unchecked);
    let opened = rig.ctx().run_open(&sub("a1"), &[made.grant.id.clone()], false).expect("the run opens");
    assert_eq!(opened.handles.len(), 1, "{:?}", opened.refused.iter().map(|r| r.code).collect::<Vec<_>>());
    assert_eq!(rig.ctx().grants_list().grants[0].state, GrantState::Ok);
    assert!(rig.ctx().list_at(&Addr::Handle(&opened.handles[0].handle), "", 10).is_ok());
}

#[test]
fn folder_grants_n9_page_reset_keeps_remembered_grants() {
    let rig = FRig::new();
    let kept = rig.remember("/work/proj", "a1", &["discover"]).expect("remembered");
    rig.session("/work/other", "a1", &["discover"]);
    let before = rig.bytes();
    rig.ctx().page_reset();
    let left: Vec<String> = rig.ctx().grants_list().grants.into_iter().map(|grant| grant.id).collect();
    assert_eq!(left, vec![kept.grant.id]);
    assert_eq!(rig.bytes(), before, "a page reset writes nothing");
}

#[test]
fn folder_grants_n9w_grants_file_is_held_from_open_until_exit_release() {
    if !cfg!(windows) {
        return skipped("folder_grants_n9w_grants_file_is_held_from_open_until_exit_release", "the Windows hold");
    }
    let rig = FRig::new();
    assert!(fs::File::open(&rig.grants_path).is_err(), "a second open by name is refused while held");
    exit_attempt(&rig.grants, &RealOps);
    assert!(fs::File::open(&rig.grants_path).is_ok(), "the exit release frees the name");
}

#[test]
fn folder_grants_n9w_missing_grants_file_is_created_as_empty_v2() {
    if !cfg!(windows) {
        return skipped("folder_grants_n9w_missing_grants_file_is_created_as_empty_v2", "the Windows creation");
    }
    let rig = FRig::new();
    assert_eq!(rig.bytes(), Some(EMPTY_V2.to_vec()));
}

#[test]
fn folder_grants_n9_missing_file_is_not_created_off_windows() {
    if cfg!(windows) {
        return skipped("folder_grants_n9_missing_file_is_not_created_off_windows", "Windows creates it");
    }
    let rig = FRig::new();
    assert_eq!(rig.bytes(), None);
    assert_eq!(rig.label(), "missing");
}

#[test]
fn folder_grants_h2_failed_rollback_leaves_store_not_held() {
    if !cfg!(windows) {
        return skipped("folder_grants_h2_failed_rollback_leaves_store_not_held", "the Windows hold");
    }
    let rig = FRig::new();
    let made = rig.remember("/work/proj", "a1", &["discover", "read"]).expect("remembered");
    // The write renames the held old file aside (call 1), then the temp into its place
    // (call 2, failed) and the old file back (call 3, failed): the hold is lost.
    let faults = FaultOps::failing(&[2, 3]);
    let narrowed = rig.ctx_with(&faults).grant_narrow(&made.grant.id, &strs(&["read"])).expect("applied in memory");
    assert!(!narrowed.kept);
    assert_eq!(rig.label(), "not-held");
    let listing = |dir: &Path| {
        let mut entries: Vec<(String, Vec<u8>)> = fs::read_dir(dir)
            .unwrap()
            .map(|entry| {
                let path = entry.unwrap().path();
                (path.file_name().unwrap().to_string_lossy().into_owned(), fs::read(&path).unwrap_or_default())
            })
            .collect();
        entries.sort();
        entries
    };
    let dir = rig.grants_path.parent().unwrap();
    let before = listing(dir);
    assert!(rig.ctx().grant_revoke(&made.grant.id).kept == false, "a revoke reports the write as not kept");
    exit_attempt(&rig.grants, &RealOps);
    assert_eq!(listing(dir), before, "neither the revoke nor the exit attempt touched the directory");
    let claim = rig.claim("/work/other");
    assert_eq!(rig.create(&claim, "a1", &["discover"], "remembered").err(), Some(Code::NotSaved));
}

#[test]
fn folder_grants_q4_remember_with_roots_not_held_is_not_saved() {
    if !cfg!(windows) {
        return skipped("folder_grants_q4_remember_with_roots_not_held_is_not_saved", "the roots hold is Windows only");
    }
    // The grants store is writable, so only the roots state can refuse.
    let refused = FRig::new();
    refused.remember("/work/other", "a1", &["discover"]).expect("the roots file is loaded: Remember works");
    #[cfg(windows)]
    super::roots::release_for_exit(&refused.lock);
    let before = refused.bytes();
    let claim = refused.claim("/work/proj");
    assert_eq!(refused.create(&claim, "a1", &["discover"], "remembered").err(), Some(Code::NotSaved));
    assert_eq!(refused.grant_count(), 1, "no grant was inserted");
    assert_eq!(refused.bytes(), before, "the grants file is unchanged");
    assert!(refused.create(&claim, "a1", &["discover"], "session").is_ok(), "the claim was kept");
    // Control: the same create with the roots state Loaded keeps the grant.
    let control = FRig::new();
    let reply = control.remember("/work/proj", "a1", &["discover"]).expect("the control is remembered");
    assert!(reply.kept);
}

#[test]
fn folder_grants_n17_grants_write_holds_grants_lock_roots_write_does_not() {
    let rig = FRig::new();
    // The first command opens the roots file (Windows creates it): not what is probed.
    assert!(rig.ctx().grant_revoke(&"0".repeat(32)).kept);
    let probe = LockOps { grants: &rig.grants, roots: &rig.lock, seen: RefCell::new(Vec::new()) };
    let ctx = rig.ctx_with(&probe);
    let claim = rig.claim_with(&ctx, "/work/proj");
    let made = rig.create_with(&ctx, &claim, "a1", &["discover", "read"], "remembered").expect("remembered");
    assert!(ctx.grant_narrow(&made.grant.id, &strs(&["read"])).expect("narrow").kept);
    assert!(ctx.grant_revoke(&made.grant.id).kept);
    {
        let seen = probe.seen.borrow();
        assert!(seen.len() >= 3, "each remembered write reached the commit rename: {seen:?}");
        assert!(seen.iter().all(|held| *held == (true, true)), "a grants write holds both locks: {seen:?}");
    }
    probe.seen.borrow_mut().clear();
    assert!(matches!(ctx.pick(Some(logical("/work/other")), AT), Ok(super::commands::PickReply::Picked { kept: true, .. })));
    let seen = probe.seen.borrow();
    assert!(!seen.is_empty(), "the roots write reached the commit rename");
    assert!(seen.iter().all(|held| !held.0), "the roots write never holds GrantsLock: {seen:?}");
}

// ---------------------------------------------------------------------------
// auto: stored, armed at run open and spent by automatic creates
// ---------------------------------------------------------------------------

/// A remembered grant of `a1` over `dir` created with an `auto` allowance, then a run
/// that opens it: the grant id and the armed handle.
fn remember_with_auto(rig: &FRig, dir: &str, auto: u64) -> (String, String) {
    let claim = rig.claim(dir);
    let args = CreateArgs {
        claim,
        subject: sub("a1"),
        rights: strs(&["discover", "read", "create"]),
        duration: "remembered".into(),
        run: None,
        name: None,
        auto: Some(AutoArg { create: auto }),
    };
    let grant = rig.ctx().grant_create(&args, NOW).expect("the remembered grant is created").grant.id;
    let opened = rig.ctx().run_open(&sub("a1"), &[grant.clone()], false).expect("the run opens");
    assert_eq!(opened.handles[0].auto, u32::try_from(auto).ok());
    (grant, opened.handles[0].handle.clone())
}

fn auto_write(handle: &str, rel: &str, n: u64) -> WriteArgs {
    WriteArgs {
        root: None,
        handle: Some(handle.to_owned()),
        rel: rel.to_owned(),
        expect_pre_hash: "absent".to_owned(),
        tmp: format!(".rt-{n:016x}.tmp"),
        size: 3,
        mode: None,
        auto: true,
    }
}

#[test]
fn folder_grants_e1_remembered_auto_counter_bounds_creates_per_run_grant() {
    let rig = FRig::new();
    let (_, handle) = remember_with_auto(&rig, "/work/proj", 2);
    let ctx = rig.ctx();
    assert!(ctx.write(&auto_write(&handle, "a.txt", 1), b"abc").is_ok());
    assert!(ctx.write(&auto_write(&handle, "b.txt", 2), b"abc").is_ok());
    let calls = rig.fake.total_calls();
    assert_eq!(ctx.write(&auto_write(&handle, "c.txt", 3), b"abc").err(), Some(Code::Invalid));
    assert_eq!(rig.fake.total_calls(), calls);
    assert_eq!(lock_grants(&rig.grants).handle_counter(&handle), Some((0, 2)));
}

#[test]
fn folder_grants_e1_auto_narrow_remembered_is_written_and_keeps_rev() {
    let mut rig = FRig::new();
    let (grant, handle) = remember_with_auto(&rig, "/work/proj", 20);
    let rights = strs(&["discover", "read", "create"]);
    let lowered = rig.ctx().grant_narrow_with(&grant, &rights, Some(5)).expect("the allowance lowers");
    assert!(lowered.kept);
    assert_eq!(rig.rows()[0]["auto"], json!({"create": 5}), "the file row is lowered");
    assert!(rig.ctx().list_at(&Addr::Handle(&handle), "", 10).is_ok(), "the revision did not move");
    let removed = rig.ctx().grant_narrow_with(&grant, &rights, Some(0)).expect("the allowance is removed");
    assert!(removed.kept);
    assert!(rig.rows()[0].get("auto").is_none(), "{:?}", rig.rows()[0]);
    rig.restart();
    assert_eq!(lock_grants(&rig.grants).grants.get(&grant).expect("the grant loaded").auto, None);
}

#[test]
fn folder_grants_e1_auto_lower_with_failed_write_keeps_the_lower_in_memory() {
    let rig = FRig::new();
    let (grant, handle) = remember_with_auto(&rig, "/work/proj", 20);
    let faults = FaultOps::failing_all();
    let lowered = rig
        .ctx_with(&faults)
        .grant_narrow_with(&grant, &strs(&["discover", "read", "create"]), Some(4))
        .expect("the lower applies in memory");
    assert!(!lowered.kept);
    assert_eq!(lock_grants(&rig.grants).handle_counter(&handle), Some((4, 0)));
    assert_eq!(lock_grants(&rig.grants).grants.get(&grant).unwrap().auto, Some(Auto { create: 4 }));
}

/// A store seeded with `grants` through the writer, as a start would load it.
fn seeded(grants: &[&Grant]) -> FRig {
    let rig = FRig::bare();
    rig.write_file(&encode(grants.iter().copied()));
    rig.install();
    rig
}

#[test]
fn folder_grants_a4_narrow_removing_create_drops_auto_bumps_rev_and_rewrites() {
    let rig = FRig::bare();
    let ident = rig.ident("/work/proj");
    let grant = row('a', "a1", "/work/proj", &["discover", "read", "create"], Some(ident), Some(Auto { create: 50 }));
    let mut rig = seeded(&[&grant]);
    let ctx = rig.ctx();
    let opened = ctx.run_open(&sub("a1"), &[grant.id.clone()], false).expect("the run opens");
    let handle = opened.handles[0].handle.clone();
    assert!(ctx.list_at(&Addr::Handle(&handle), "", 10).is_ok());
    let narrowed = ctx.grant_narrow(&grant.id, &strs(&["discover", "read"])).expect("a subset narrows");
    assert!(narrowed.kept);
    assert_eq!(ctx.list_at(&Addr::Handle(&handle), "", 10).err(), Some(Code::GrantExpired), "the old handle is stale");
    let text = String::from_utf8(rig.bytes().unwrap()).unwrap();
    assert!(!text.contains("auto"), "{text}");
    rig.restart();
    let loaded = lock_grants(&rig.grants).grants.get(&grant.id).expect("the grant loaded").clone();
    assert_eq!(loaded.auto, None);
    assert_eq!(loaded.rights.names(), vec!["discover", "read"]);
}

#[test]
fn folder_grants_a4_narrow_keeping_create_keeps_auto() {
    let probe = FRig::bare();
    let ident = probe.ident("/work/proj");
    let grant = row('a', "a1", "/work/proj", &["discover", "read", "create"], Some(ident), Some(Auto { create: 50 }));
    let mut rig = seeded(&[&grant]);
    let narrowed = rig.ctx().grant_narrow(&grant.id, &strs(&["read", "create"])).expect("a subset narrows");
    assert!(narrowed.kept);
    assert_eq!(rig.rows()[0]["auto"], json!({"create": 50}));
    rig.restart();
    assert_eq!(lock_grants(&rig.grants).grants.get(&grant.id).unwrap().auto, Some(Auto { create: 50 }));
}

#[test]
fn folder_grants_a5_auto_survives_an_unrelated_rewrite() {
    let probe = FRig::bare();
    let with_auto = row('a', "a1", "/work/proj", &["read", "create"], Some(probe.ident("/work/proj")), Some(Auto { create: 7 }));
    let other = row('b', "a1", "/work/other", &["read"], Some(probe.ident("/work/other")), None);
    let rig = seeded(&[&with_auto, &other]);
    assert!(rig.ctx().grant_revoke(&other.id).kept);
    let rows = rig.rows();
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0]["auto"], json!({"create": 7}));
    assert_eq!(rows[0]["id"], json!(with_auto.id));
}

#[test]
fn folder_grants_a6_create_replace_leaves_auto_off() {
    let probe = FRig::bare();
    let grant = row('a', "a1", "/work/proj", &["read", "create"], Some(probe.ident("/work/proj")), Some(Auto { create: 7 }));
    let rig = seeded(&[&grant]);
    let replaced = rig.remember("/work/proj", "a1", &["read", "create"]).expect("the same subject re-picks its folder");
    assert_eq!(replaced.grant.id, grant.id, "a replace keeps the id");
    let rows = rig.rows();
    assert_eq!(rows.len(), 1);
    assert!(rows[0].get("auto").is_none(), "{:?}", rows[0]);
    assert_eq!(lock_grants(&rig.grants).grants.get(&grant.id).unwrap().auto, None);
}

// ---------------------------------------------------------------------------
// Identity of a loaded grant
// ---------------------------------------------------------------------------

#[test]
fn folder_grants_n10b_null_ident_grant_is_not_honoured() {
    let nameless = row('a', "a1", "/work/proj", &["discover"], None, None);
    let rig = seeded(&[&nameless]);
    let opened = rig.ctx().run_open(&sub("a1"), &[nameless.id.clone()], false).expect("the run opens");
    assert!(opened.handles.is_empty());
    assert_eq!(opened.refused[0].code, "unverifiable");
    assert_eq!(rig.ctx().grants_list().grants[0].state, GrantState::Unverifiable);
    // The row is kept as read: another remembered write leaves it on disk.
    rig.remember("/work/other", "a1", &["discover"]).expect("remembered");
    let rows = rig.rows();
    let kept = rows.iter().find(|row| row["id"] == json!(nameless.id)).expect("the null-ident row survives");
    assert_eq!(kept["ident"], Value::Null);
}

// ---------------------------------------------------------------------------
// Grants file v2: name and "always"
// ---------------------------------------------------------------------------

/// The v2 writer's bytes for a named grant with both slots and one with `changes`.
const V2_ROWS: &[u8] = include_bytes!("../../tests/fixtures/grants-v2-rows.json");
const EPOCH_1: &str = "0123456789abcdef0123456789abcdef";
const EPOCH_2: &str = "fedcba9876543210fedcba9876543210";
const CHANGE_RIGHTS: [&str; 4] = ["discover", "read", "create", "delete"];

/// `rename_open` calls of one held write: Windows renames the held file aside, then the
/// temp into its place.
fn write_calls() -> usize {
    if cfg!(windows) {
        2
    } else {
        1
    }
}

fn handle_of(rig: &FRig, grant: &str, who: &str) -> String {
    let opened = rig.ctx().run_open(&sub(who), &[grant.to_owned()], false).expect("the run opens");
    opened.handles.first().expect("a handle is minted").handle.clone()
}

/// A grant of `who` over `dir` with a live handle.
fn live_grant(rig: &FRig, dir: &str, who: &str, duration: &str) -> (String, String) {
    let claim = rig.claim(dir);
    let made = rig.create(&claim, who, &CHANGE_RIGHTS, duration).expect("the grant is created");
    let handle = handle_of(rig, &made.grant.id, who);
    (made.grant.id, handle)
}

fn always_of(rig: &FRig, grant: &str) -> (bool, Option<String>) {
    let listed = rig.ctx().grants_list();
    let view = listed.grants.iter().find(|view| view.id == grant).expect("the grant is listed");
    (view.always.changes, view.always.delete.clone())
}

fn set_changes(rig: &FRig, handle: &str) -> FResult<KeptReply> {
    rig.ctx().grant_always_set(handle, "changes", None)
}

fn set_delete(rig: &FRig, handle: &str, epoch: &str) -> FResult<KeptReply> {
    rig.ctx().grant_always_set(handle, "delete", Some(epoch))
}

fn create_named(rig: &FRig, claim: &str, name: Option<&str>) -> FResult<CreateReply> {
    let args = CreateArgs {
        claim: claim.to_owned(),
        subject: sub("a1"),
        rights: strs(&["discover"]),
        duration: "remembered".into(),
        run: None,
        name: name.map(str::to_owned),
        auto: None,
    };
    rig.ctx().grant_create(&args, NOW)
}

#[test]
fn folder_grants_c2_v2_round_trip_name_auto_always() {
    assert!(!V2_ROWS.contains(&b'\\'), "the golden holds no platform path separator");
    assert!(V2_ROWS.starts_with(br#"{"v":2,"#));
    let loaded = decode(V2_ROWS).expect("a v2 file reads");
    assert_eq!(loaded.len(), 2);
    assert_eq!((loaded[0].canon.as_str(), loaded[0].name.as_deref()), ("/proj", Some("프로젝트 A")));
    assert_eq!(loaded[0].rights.names(), vec!["discover", "read", "create", "delete"]);
    assert_eq!(loaded[0].auto, Some(Auto { create: 5 }));
    assert_eq!(loaded[0].always, Always { changes: true, delete: Some(EPOCH_1.to_owned()) });
    assert_eq!((loaded[1].canon.as_str(), loaded[1].name.as_deref()), ("/data", None));
    assert_eq!(loaded[1].rights.names(), vec!["discover", "read", "modify"]);
    assert_eq!(loaded[1].always, Always { changes: true, delete: None });
    assert_eq!(encode(&loaded), V2_ROWS, "the writer writes the golden back as it read it");
}

#[test]
fn folder_grants_c3_newer_version_unreadable_kept_revoke_all_writes_empty_v2() {
    let bytes = edited(|v| v["v"] = json!(3));
    assert!(decode(&bytes).is_none());
    assert_file_kept(&bytes, "a v3 file");
    let rig = FRig::bare();
    rig.write_file(&bytes);
    rig.install();
    assert_eq!(rig.ctx().grants_revoke_all().ok(), Some(super::commands::EmptyReply {}));
    assert_eq!(rig.bytes(), Some(br#"{"v":2,"grants":[]}"#.to_vec()));
}

#[test]
fn folder_grants_c3b_created_file_is_the_empty_v2_literal() {
    if !cfg!(windows) {
        return skipped("folder_grants_c3b_created_file_is_the_empty_v2_literal", "the Windows creation");
    }
    assert_eq!(FRig::new().bytes(), Some(br#"{"v":2,"grants":[]}"#.to_vec()));
    let missing = FRig::new();
    assert!(missing.ctx().grants_revoke_all().is_ok());
    assert_eq!(missing.bytes(), Some(br#"{"v":2,"grants":[]}"#.to_vec()));
}

#[test]
fn folder_grants_c4_v1_and_v2_shape_variants() {
    // A v1 file must not carry the v2 keys.
    fn v1(edit: impl FnOnce(&mut Value)) -> Vec<u8> {
        edited(|v| {
            v["v"] = json!(1);
            edit(v);
        })
    }
    fn with_delete(edit: impl FnOnce(&mut Value)) -> Vec<u8> {
        edited(|v| {
            v["grants"][0]["rights"] = json!(["discover", "read", "create", "delete"]);
            edit(v);
        })
    }
    let unreadable: Vec<(&str, Vec<u8>)> = vec![
        ("v1 name", v1(|v| v["grants"][0]["name"] = json!("n"))),
        ("v1 always", v1(|v| v["grants"][0]["always"] = json!({"changes": true}))),
        ("v1 name null", v1(|v| v["grants"][0]["name"] = Value::Null)),
        ("v1 always null", v1(|v| v["grants"][0]["always"] = Value::Null)),
        ("v2 name null", edited(|v| v["grants"][0]["name"] = Value::Null)),
        ("v2 always null", edited(|v| v["grants"][0]["always"] = Value::Null)),
        ("changes true, delete null", with_delete(|v| v["grants"][0]["always"] = json!({"changes": true, "delete": null}))),
        ("changes null, delete set", with_delete(|v| v["grants"][0]["always"] = json!({"changes": null, "delete": EPOCH_1}))),
        ("changes false", edited(|v| v["grants"][0]["always"] = json!({"changes": false}))),
        ("changes false, delete set", with_delete(|v| v["grants"][0]["always"] = json!({"changes": false, "delete": EPOCH_1}))),
        ("always empty", edited(|v| v["grants"][0]["always"] = json!({}))),
        ("unknown key in always", edited(|v| v["grants"][0]["always"] = json!({"changes": true, "x": 1}))),
        (
            "changes on a row without a change right",
            edited(|v| {
                v["grants"][0]["rights"] = json!(["discover", "read"]);
                drop(v["grants"][0].as_object_mut().unwrap().remove("auto"));
                v["grants"][0]["always"] = json!({"changes": true});
            }),
        ),
        ("delete without the Delete right", edited(|v| v["grants"][0]["always"] = json!({"delete": EPOCH_1}))),
        ("upper-case epoch", with_delete(|v| v["grants"][0]["always"] = json!({"delete": EPOCH_1.to_uppercase()}))),
        ("short epoch", with_delete(|v| v["grants"][0]["always"] = json!({"delete": &EPOCH_1[..31]}))),
        ("empty name", edited(|v| v["grants"][0]["name"] = json!(""))),
        ("129-byte ASCII name", edited(|v| v["grants"][0]["name"] = json!("a".repeat(129)))),
        ("43 Hangul characters (129 bytes)", edited(|v| v["grants"][0]["name"] = json!("가".repeat(43)))),
        ("NUL in a name", edited(|v| v["grants"][0]["name"] = json!("a\u{0}b"))),
        ("U+0085 in a name", edited(|v| v["grants"][0]["name"] = json!("a\u{85}b"))),
    ];
    for (name, bytes) in &unreadable {
        assert!(decode(bytes).is_none(), "{name} must be unreadable");
        assert_file_kept(bytes, name);
    }
    let accepted: Vec<(&str, Vec<u8>)> = vec![
        ("128-byte ASCII name", edited(|v| v["grants"][0]["name"] = json!("a".repeat(128)))),
        ("42 Hangul characters and 2 ASCII (128 bytes)", edited(|v| v["grants"][0]["name"] = json!(format!("{}ab", "가".repeat(42))))),
        ("v2 auto null", edited(|v| v["grants"][0]["auto"] = Value::Null)),
        ("changes on a Create row", edited(|v| v["grants"][0]["always"] = json!({"changes": true}))),
        ("delete on a Delete row", with_delete(|v| v["grants"][0]["always"] = json!({"delete": EPOCH_1}))),
    ];
    for (name, bytes) in &accepted {
        assert_eq!(decode(bytes).map(|grants| grants.len()), Some(1), "{name} must be readable");
    }
}

#[test]
fn folder_grants_c4b_create_refuses_a_bad_name_before_consuming_the_claim() {
    let rig = FRig::new();
    let claim = rig.claim("/work/proj");
    for bad in ["", "a\u{0}", "a\u{85}b"] {
        assert_eq!(create_named(&rig, &claim, Some(bad)).err(), Some(Code::Invalid), "{bad:?}");
    }
    assert_eq!(create_named(&rig, &claim, Some(&"a".repeat(129))).err(), Some(Code::Invalid));
    assert_eq!(create_named(&rig, &claim, Some(&"가".repeat(43))).err(), Some(Code::Invalid));
    let made = create_named(&rig, &claim, Some("Notes")).expect("the claim was kept");
    assert_eq!(made.grant.name.as_deref(), Some("Notes"));
    assert_eq!(rig.rows()[0]["name"], json!("Notes"));
}

#[test]
fn folder_grants_c5_narrow_clears_always_in_the_same_write() {
    let rig = FRig::new();
    let (id, handle) = live_grant(&rig, "/work/proj", "a1", "remembered");
    set_changes(&rig, &handle).expect("changes is set");
    set_delete(&rig, &handle, EPOCH_1).expect("delete is set");
    assert_eq!(rig.rows()[0]["always"], json!({"changes": true, "delete": EPOCH_1}));
    let faults = FaultOps::new();
    let narrowed = rig.ctx_with(&faults).grant_narrow(&id, &strs(&["discover", "read", "create"])).expect("narrowed");
    assert!(narrowed.kept);
    assert_eq!(faults.calls.get(), write_calls(), "one write carries the narrowed rights and the cleared slots");
    let rows = rig.rows();
    assert_eq!(rows[0]["rights"], json!(["discover", "read", "create"]));
    assert!(rows[0].get("always").is_none(), "{:?}", rows[0]);
    assert_eq!(always_of(&rig, &id), (false, None));
}

#[test]
fn folder_grants_c5_repick_drops_always() {
    let rig = FRig::new();
    let (id, handle) = live_grant(&rig, "/work/proj", "a1", "remembered");
    set_changes(&rig, &handle).expect("changes is set");
    let claim = rig.claim("/work/proj");
    let again = rig.create(&claim, "a1", &CHANGE_RIGHTS, "remembered").expect("a re-pick replaces the grant");
    assert_eq!(again.grant.id, id);
    assert!(rig.rows()[0].get("always").is_none());
    assert_eq!(always_of(&rig, &id), (false, None));
    // A Session grant re-picked as Remembered starts with no slot as well.
    let (session, session_handle) = live_grant(&rig, "/work/other", "a1", "session");
    set_changes(&rig, &session_handle).expect("a Session slot is set in memory");
    let claim = rig.claim("/work/other");
    let promoted = rig.create(&claim, "a1", &CHANGE_RIGHTS, "remembered").expect("the Session grant is promoted");
    assert_eq!(promoted.grant.id, session);
    assert_eq!(always_of(&rig, &session), (false, None));
    assert!(rig.rows().iter().all(|row| row.get("always").is_none()));
}

#[test]
fn folder_grants_c5_revoke_removes_always() {
    let rig = FRig::new();
    let (id, handle) = live_grant(&rig, "/work/proj", "a1", "remembered");
    set_changes(&rig, &handle).expect("changes is set");
    assert!(rig.ctx().grant_revoke(&id).kept);
    assert!(rig.rows().is_empty());
    assert_eq!(rig.ctx().grants_list().grants.len(), 0);
}

#[test]
fn folder_grants_c6c_failed_always_write_is_not_saved_and_memory_unchanged() {
    let rig = FRig::new();
    let (id, handle) = live_grant(&rig, "/work/proj", "a1", "remembered");
    let before = rig.bytes();
    let faults = FaultOps::failing_all();
    assert_eq!(rig.ctx_with(&faults).grant_always_set(&handle, "changes", None).err(), Some(Code::NotSaved));
    assert!(faults.calls.get() > 0, "the write was attempted");
    assert_eq!(always_of(&rig, &id), (false, None), "the slot is not in memory");
    assert_eq!(rig.bytes(), before, "the file is unchanged");
    assert_eq!(rig.pending(), Pending::Rewrite, "the owed rewrite writes the memory set");
    exit_attempt(&rig.grants, &RealOps);
    assert!(rig.rows()[0].get("always").is_none(), "the slot never reached the disk");
}

#[test]
fn folder_grants_c6d_failed_always_write_keeps_the_handle_live() {
    let rig = FRig::new();
    let (id, handle) = live_grant(&rig, "/work/proj", "a1", "remembered");
    let faults = FaultOps::failing_all();
    assert_eq!(rig.ctx_with(&faults).grant_always_set(&handle, "changes", None).err(), Some(Code::NotSaved));
    assert_eq!(set_changes(&rig, &handle).ok(), Some(KeptReply { kept: true }), "no revision moved");
    assert_eq!(always_of(&rig, &id), (true, None));
}

#[test]
fn folder_grants_c8_clear_delete_always_keeps_changes() {
    let rig = FRig::new();
    let (remembered, rh) = live_grant(&rig, "/work/proj", "a1", "remembered");
    let (session, sh) = live_grant(&rig, "/work/other", "a1", "session");
    for handle in [&rh, &sh] {
        set_changes(&rig, handle).expect("changes is set");
        set_delete(&rig, handle, EPOCH_1).expect("delete is set");
    }
    let faults = FaultOps::new();
    assert!(rig.ctx_with(&faults).grants_clear_delete_always().kept);
    assert_eq!(faults.calls.get(), write_calls(), "one write for the Remembered change");
    assert_eq!(always_of(&rig, &remembered), (true, None));
    assert_eq!(always_of(&rig, &session), (true, None));
    assert_eq!(rig.rows()[0]["always"], json!({"changes": true}));
    // Only a Session slot changes: nothing is written.
    set_delete(&rig, &sh, EPOCH_2).expect("a Session delete is set");
    let quiet = FaultOps::new();
    assert!(rig.ctx_with(&quiet).grants_clear_delete_always().kept);
    assert_eq!(quiet.calls.get(), 0);
    assert_eq!(always_of(&rig, &session), (true, None));
}

#[test]
fn folder_grants_c9_session_always_is_never_persisted_and_gone_on_page_reset() {
    let mut rig = FRig::new();
    let (session, handle) = live_grant(&rig, "/work/proj", "a1", "session");
    let before = rig.bytes();
    set_changes(&rig, &handle).expect("a Session slot is set in memory");
    set_delete(&rig, &handle, EPOCH_1).expect("a Session delete slot is set in memory");
    assert_eq!(rig.bytes(), before, "a Session slot writes nothing");
    assert_eq!(always_of(&rig, &session), (true, Some(EPOCH_1.to_owned())));
    // A real Remembered persist after the slot was set.
    let other = rig.remember("/work/other", "a1", &["discover"]).expect("remembered");
    let rows = rig.rows();
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0]["id"], json!(other.grant.id));
    assert!(rows.iter().all(|row| row.get("always").is_none()));
    rig.ctx().page_reset();
    assert!(rig.ctx().grants_list().grants.iter().all(|view| view.id != session));
    rig.restart();
    assert_eq!(rig.grant_count(), 1, "no Session grant comes back");
}

#[test]
fn folder_grants_c12_long_label_remember_stores_no_name() {
    let rig = FRig::new();
    let dir = format!("/{}", "가".repeat(60));
    rig.fake.dir(&dir);
    let made = rig.remember(&dir, "a1", &["discover"]).expect("a long label never makes create fail");
    assert!(made.kept);
    assert_eq!(made.grant.name, None);
    assert_eq!(made.grant.label.len(), 180);
    assert!(rig.rows()[0].get("name").is_none(), "no name is written");
    let mut rig = rig;
    rig.restart();
    assert_eq!(rig.label(), "loaded");
    let listed = rig.ctx().grants_list();
    assert_eq!(listed.grants.len(), 1);
    assert_eq!((listed.grants[0].name.clone(), listed.grants[0].label.len()), (None, 180));
}

#[test]
fn folder_grants_c13_always_set_persists_the_slot_once_without_a_revision_bump() {
    let mut rig = FRig::new();
    let (id, handle) = live_grant(&rig, "/work/proj", "a1", "remembered");
    let faults = FaultOps::new();
    assert_eq!(rig.ctx_with(&faults).grant_always_set(&handle, "changes", None).ok(), Some(KeptReply { kept: true }));
    assert_eq!(faults.calls.get(), write_calls());
    assert_eq!(rig.rows()[0]["always"], json!({"changes": true}));
    set_delete(&rig, &handle, EPOCH_1).expect("the first epoch");
    set_delete(&rig, &handle, EPOCH_2).expect("the same handle still works, and a second epoch replaces the first");
    assert_eq!(rig.rows()[0]["always"], json!({"changes": true, "delete": EPOCH_2}));
    rig.restart();
    assert_eq!(always_of(&rig, &id), (true, Some(EPOCH_2.to_owned())));
}

#[test]
fn folder_grants_c14_always_clear_writes_once_per_change() {
    let mut rig = FRig::new();
    let (id, handle) = live_grant(&rig, "/work/proj", "a1", "remembered");
    set_changes(&rig, &handle).expect("changes");
    set_delete(&rig, &handle, EPOCH_1).expect("delete");
    let both = FaultOps::new();
    assert_eq!(rig.ctx_with(&both).grant_always_clear(&id, None).ok(), Some(KeptReply { kept: true }));
    assert_eq!(both.calls.get(), write_calls());
    assert!(rig.rows()[0].get("always").is_none());
    set_changes(&rig, &handle).expect("changes again");
    set_delete(&rig, &handle, EPOCH_1).expect("delete again");
    let one = FaultOps::new();
    assert!(rig.ctx_with(&one).grant_always_clear(&id, Some("delete")).expect("clears").kept);
    assert_eq!(one.calls.get(), write_calls());
    assert_eq!(rig.rows()[0]["always"], json!({"changes": true}));
    let again = FaultOps::new();
    assert!(rig.ctx_with(&again).grant_always_clear(&id, Some("delete")).expect("clears").kept);
    assert_eq!(again.calls.get(), 0, "nothing changed, nothing written");
    assert_eq!(rig.ctx().grant_always_clear(&id, Some("both")).err(), Some(Code::Invalid));
    rig.restart();
    assert_eq!(always_of(&rig, &id), (true, None));
}

#[test]
fn folder_grants_c15_delete_only_row_is_written_reloads_and_survives_a_changes_clear() {
    let mut rig = FRig::new();
    let (id, handle) = live_grant(&rig, "/work/proj", "a1", "remembered");
    set_delete(&rig, &handle, EPOCH_1).expect("delete alone is set");
    assert_eq!(rig.rows()[0]["always"], json!({"delete": EPOCH_1}));
    rig.restart();
    assert_eq!(rig.label(), "loaded");
    assert_eq!(always_of(&rig, &id), (false, Some(EPOCH_1.to_owned())));
    // Both slots, then only `changes` cleared: the row keeps `delete` and still reads back.
    let handle = handle_of(&rig, &id, "a1");
    set_changes(&rig, &handle).expect("changes is set");
    let faults = FaultOps::new();
    assert_eq!(rig.ctx_with(&faults).grant_always_clear(&id, Some("changes")).ok(), Some(KeptReply { kept: true }));
    assert_eq!(faults.calls.get(), write_calls());
    assert_eq!(rig.rows()[0]["always"], json!({"delete": EPOCH_1}));
    assert_eq!(always_of(&rig, &id), (false, Some(EPOCH_1.to_owned())));
    rig.restart();
    assert_eq!(rig.label(), "loaded");
    assert_eq!(always_of(&rig, &id), (false, Some(EPOCH_1.to_owned())));
}

#[test]
fn folder_grants_c16_changes_slot_is_set_and_reloads_with_modify_only_or_move_only_rights() {
    for right in ["modify", "move"] {
        let mut rig = FRig::new();
        let made = rig.remember("/work/proj", "a1", &["discover", "read", right]).expect("remembered");
        let id = made.grant.id;
        let handle = handle_of(&rig, &id, "a1");
        assert_eq!(set_changes(&rig, &handle).ok(), Some(KeptReply { kept: true }), "{right}");
        assert_eq!(rig.rows()[0]["always"], json!({"changes": true}), "{right}");
        rig.restart();
        assert_eq!(rig.label(), "loaded", "{right}");
        assert_eq!(always_of(&rig, &id), (true, None), "{right}");
    }
}

// ---------------------------------------------------------------------------
// Names
// ---------------------------------------------------------------------------

#[test]
fn folder_grants_n18_names_match_only_their_own_rule() {
    assert_eq!(GRANTS_FILE_NAME, ".folder-roots.grants.json");
    assert_eq!(grants_file_path(Path::new("/x")).file_name().unwrap(), GRANTS_FILE_NAME);
    for _ in 0..64 {
        let name = GRANTS_TEMPS.name();
        assert!(GRANTS_TEMPS.matches(&name), "{name}");
        assert!(!is_roots_temp_name(&name), "{name}");
        assert!(!crate::durable_write::is_temp_name(&name), "{name}");
        let roots = roots_temp_name();
        assert!(!GRANTS_TEMPS.matches(&roots), "{roots}");
    }
    assert!(!GRANTS_TEMPS.matches(GRANTS_FILE_NAME));
}

// ---------------------------------------------------------------------------
// N10w: a recreated folder on the real file system
// ---------------------------------------------------------------------------

#[test]
fn folder_grants_n10w_remembered_folder_recreated_is_identity_changed_real() {
    #[cfg(windows)]
    windows_real::recreated_folder_is_identity_changed();
    #[cfg(not(windows))]
    skipped("folder_grants_n10w_remembered_folder_recreated_is_identity_changed_real", "the Windows file ids");
}

#[cfg(windows)]
mod windows_real {
    use super::super::ident::GrantClass;
    use super::super::FolderFs;
    use super::*;

    pub(super) fn recreated_folder_is_identity_changed() {
        let rig = FRig::new();
        let base = Scratch(std::env::temp_dir().join(format!("risu-folder-grants-{}", uuid::Uuid::new_v4().simple())));
        fs::create_dir_all(base.0.join("proj")).unwrap();
        let canon = fs::canonicalize(base.0.join("proj")).unwrap();
        let env: EnvInput = Ok(RawEnv {
            app_data: base.0.join("roaming"),
            app_local_data: base.0.join("local"),
            home: base.0.join("no-home"),
        });
        let ctx = Ctx {
            fs: &RealFs,
            ops: &RealOps,
            lock: &rig.lock,
            grants: &rig.grants,
            roots_path: &rig.roots_path,
            env: &env,
            policy: Policy::host(),
            sync: SyncSource::Off,
        };
        // A remote temp directory cannot be picked for a grant; any other refusal is a defect.
        if RealFs.grant_class(&canon) != GrantClass::Local {
            return skipped("folder_grants_n10w_remembered_folder_recreated_is_identity_changed_real", "the temp directory is not on a verbatim disk path");
        }
        let claim = match ctx.grant_pick(Some(canon.clone()), NOW).expect("the real folder pick passes") {
            GrantPickReply::Picked { claim, .. } => claim,
            other => panic!("{other:?}"),
        };
        let args = CreateArgs { claim, subject: sub("a1"), rights: strs(&["discover"]), duration: "remembered".into(), run: None, name: None, auto: None };
        let made = ctx.grant_create(&args, NOW).expect("the grant is remembered");
        let open = || ctx.run_open(&sub("a1"), &[made.grant.id.clone()], false).expect("the run opens");
        assert_eq!(open().handles.len(), 1, "the folder is as it was");
        fs::remove_dir(&canon).unwrap();
        assert_eq!(open().refused[0].code, "root-missing");
        fs::create_dir(&canon).unwrap();
        let reopened = open();
        assert!(reopened.handles.is_empty());
        assert_eq!(reopened.refused[0].code, "identity-changed");
        assert_eq!(ctx.grants_list().grants[0].state, GrantState::IdentityChanged);
    }
}
