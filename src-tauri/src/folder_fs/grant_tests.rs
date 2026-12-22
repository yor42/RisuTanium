//! Host tests for the grant registry (D1-1a). Rows named `folder_grant_*`;
//! `cargo test --lib folder_grant` selects them. All rows run against the fake file
//! system except the Windows real rows, which use a host temp directory and print
//! `SKIPPED <row>: <reason>` where their precondition is missing.
//!
//! Fixtures go through the production paths: a grant is a `grant_pick` followed by a
//! `grant_create`, a settled write is `prepare_write` followed by
//! `WriteRecord::settle`.

use std::cell::RefCell;
use std::ffi::{OsStr, OsString};
use std::fs;
use std::io;
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::path::{Path, PathBuf};
use std::sync::TryLockError;

use tauri::ipc::InvokeBody;

use super::commands::{addr_of, prepare_args, prepare_write, Addr, Ctx, PickReply, ReadOptions, WalkCapsArg};
use super::fake::{logical, Fail, Fake, FinalMode, Hold};
use super::grants_file::Auto;
use super::grants::{
    lock_grants, new_state, Always, AutoArg, CreateArgs, CreateReply, Duration, Grant, GrantPickReply, GrantState, GrantsLock,
    KeptReply, Now, Rights, RunOpenReply, Subject, SubjectArg, SubjectKind, CLAIM_MAX, CLAIM_TTL_MS, OPEN_GRANTS_MAX, RUN_MAX,
};
use super::ident::{chain, classify_canon, DirIdent, DriveType, GrantClass, LocalVolume, NetView, CHAIN_MAX};
use super::roots::{new_state as new_roots, roots_file_path, with_roots, EnvInput, Policy, RawEnv, RootsLock};
use super::sync_fence::SyncSource;
use super::walk::{self, PER_FILE_MAX, TOTAL_MAX, WALK_MAX_BYTES, WALK_MAX_MS};
use super::write::{DeleteArgs, MoveArgs, RemoveTempArgs, WriteArgs};
use super::write_record::{WriteRecord, WriteReply};
use super::{Code, FResult, FolderFs, Meta, OsMark, RealFs};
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

// ---------------------------------------------------------------------------
// Harness
// ---------------------------------------------------------------------------

/// A fake file system, both locks and a real scratch directory for the roots file.
struct Rig {
    fake: Fake,
    lock: RootsLock,
    grants: GrantsLock,
    roots_path: PathBuf,
    env: EnvInput,
    fold: bool,
    /// Dropped last, after the hold on the roots file.
    _scratch: Scratch,
}

/// A grant with one run and one handle in it.
struct Live {
    grant: String,
    run: String,
    handle: String,
}

impl Rig {
    fn new() -> Rig {
        Rig::with_fold(false)
    }

    fn with_fold(fold: bool) -> Rig {
        let fake = Fake::new(FinalMode::Some);
        fake.dir("/work/proj").dir("/work/proj/sub").dir("/work/other").dir("/home/u").dir("/appdata/risu");
        for n in 1..=6 {
            fake.dir(&format!("/work/c{n}"));
        }
        let path = std::env::temp_dir().join(format!("risu-folder-grants-{}", uuid::Uuid::new_v4().simple()));
        fs::create_dir_all(&path).expect("create the scratch directory");
        let roots_path = roots_file_path(&path.join("local"));
        Rig {
            fake,
            lock: new_roots(),
            grants: new_state(),
            roots_path,
            env: Ok(RawEnv {
                app_data: logical("/appdata/risu"),
                app_local_data: logical("/appdata/risu"),
                home: logical("/home/u"),
            }),
            fold,
            _scratch: Scratch(path),
        }
    }

    fn ctx(&self) -> Ctx<'_, Fake, RealOps> {
        Ctx {
            fs: &self.fake,
            ops: &RealOps,
            lock: &self.lock,
            grants: &self.grants,
            roots_path: &self.roots_path,
            env: &self.env,
            policy: Policy { fold: self.fold, mount_check: false },
            sync: SyncSource::Off,
        }
    }

    /// A claim for `dir`, from the same pick the command runs.
    fn claim_at(&self, dir: &str, now: Now) -> String {
        match self.ctx().grant_pick(Some(logical(dir)), now).expect("the grant pick passes") {
            GrantPickReply::Picked { claim, .. } => claim,
            other => panic!("{other:?}"),
        }
    }

    fn claim(&self, dir: &str) -> String {
        self.claim_at(dir, NOW)
    }

    fn try_create(&self, claim: &str, who: &str, rights: &[&str], duration: &str, run: Option<&str>) -> FResult<CreateReply> {
        self.try_create_at(claim, who, rights, duration, run, NOW)
    }

    fn try_create_at(
        &self,
        claim: &str,
        who: &str,
        rights: &[&str],
        duration: &str,
        run: Option<&str>,
        now: Now,
    ) -> FResult<CreateReply> {
        let args = CreateArgs {
            claim: claim.to_owned(),
            subject: sub("assistant", who),
            rights: strs(rights),
            duration: duration.to_owned(),
            run: run.map(str::to_owned),
            name: None,
            auto: None,
        };
        self.ctx().grant_create(&args, now)
    }

    /// A claim for `dir`, then the create.
    fn try_grant(&self, dir: &str, who: &str, rights: &[&str], duration: &str, run: Option<&str>) -> FResult<CreateReply> {
        let claim = self.claim(dir);
        self.try_create(&claim, who, rights, duration, run)
    }

    fn open_run_for(&self, who: &str) -> String {
        self.ctx().run_open(&sub("assistant", who), &[], false).expect("the run opens").run
    }

    fn open_run(&self) -> String {
        self.open_run_for("a1")
    }

    /// A grant of subject `a1` over `dir`, with a handle in a fresh run.
    fn live(&self, dir: &str, rights: &[&str], duration: &str) -> Live {
        let run = self.open_run();
        let reply = self.try_grant(dir, "a1", rights, duration, Some(&run)).expect("the grant is created");
        Live { grant: reply.grant.id, run, handle: reply.handle.expect("a handle is minted in the run") }
    }

    fn open_grants(&self, grants: &[&str], undo: bool) -> RunOpenReply {
        self.ctx().run_open(&sub("assistant", "a1"), &strs(grants), undo).expect("the run opens")
    }

    fn list(&self, handle: &str) -> FResult<()> {
        self.ctx().list_at(&Addr::Handle(handle), "", 10).map(|_| ())
    }

    fn grant_count(&self) -> usize {
        self.ctx().grants_list().grants.len()
    }
}

fn sub(kind: &str, id: &str) -> SubjectArg {
    SubjectArg { kind: kind.into(), id: id.into() }
}

fn strs(items: &[&str]) -> Vec<String> {
    items.iter().map(|item| (*item).to_owned()).collect()
}

fn root_text() -> String {
    logical("/work/proj").to_string_lossy().into_owned()
}

fn pick_code(ctx: &Ctx<'_, Fake, RealOps>, dir: &str) -> Option<Code> {
    ctx.pick(Some(logical(dir)), AT).err()
}

fn tmp(n: u64) -> String {
    format!(".rt-{n:016x}.tmp")
}

fn tok(n: u64) -> String {
    format!("{n:016x}")
}

fn sha_abc() -> String {
    walk::sha256_hex(b"abc")
}

fn write_args(handle: &str, rel: &str, n: u64) -> WriteArgs {
    WriteArgs {
        root: None,
        handle: Some(handle.into()),
        rel: rel.into(),
        expect_pre_hash: "absent".into(),
        tmp: tmp(n),
        size: 3,
        mode: None,
        auto: false,
    }
}

fn modify_args(handle: &str, rel: &str, hash: &str, n: u64) -> WriteArgs {
    WriteArgs { expect_pre_hash: hash.into(), ..write_args(handle, rel, n) }
}

fn mv_args(handle: &str, from: &str, to: &str, hash: &str, n: u64) -> MoveArgs {
    MoveArgs {
        root: None,
        handle: Some(handle.into()),
        from: from.into(),
        to: to.into(),
        expect_pre_hash: hash.into(),
        token: tok(n),
    }
}

fn del_args(handle: &str, rel: &str, hash: &str, n: u64) -> DeleteArgs {
    DeleteArgs { root: None, handle: Some(handle.into()), rel: rel.into(), expect_pre_hash: hash.into(), token: tok(n) }
}

fn rt_args(handle: &str, n: u64) -> RemoveTempArgs {
    RemoveTempArgs { root: None, handle: Some(handle.into()), dir: String::new(), tmp: tmp(9), token: tok(n) }
}

/// One write through the same steps the command runs: prepare, then the record.
fn settled_write(
    ctx: &Ctx<'_, Fake, RealOps>,
    rec: &WriteRecord,
    args: &WriteArgs,
    body: &[u8],
) -> Result<WriteReply, String> {
    let header = serde_json::to_string(args).unwrap();
    let call = prepare_write(true, Some(&header), &InvokeBody::Raw(body.to_vec()))?;
    rec.settle(&call.token, call.fp, || ctx.write(&call.args, &call.body))
}

fn flushed() -> Result<WriteReply, String> {
    Ok(WriteReply::Flushed { flushed: true })
}

fn caps() -> WalkCapsArg {
    WalkCapsArg { max_files: 100, max_bytes: WALK_MAX_BYTES, ms: WALK_MAX_MS }
}

fn read_options() -> ReadOptions {
    ReadOptions { per_file: PER_FILE_MAX, total: TOTAL_MAX }
}

const FORGED: &str = "0123456789abcdef0123456789abcdef";

// ---------------------------------------------------------------------------
// N1: the rights matrix
// ---------------------------------------------------------------------------

#[derive(Clone, Copy, Debug)]
enum Cmd {
    Check,
    List,
    Walk,
    ReadMany,
    Hash,
    Create,
    Modify,
    Move,
    Delete,
    RemoveTemp,
}

const CMDS: [Cmd; 10] = [
    Cmd::Check,
    Cmd::List,
    Cmd::Walk,
    Cmd::ReadMany,
    Cmd::Hash,
    Cmd::Create,
    Cmd::Modify,
    Cmd::Move,
    Cmd::Delete,
    Cmd::RemoveTemp,
];

const RIGHT_SETS: [&[&str]; 6] =
    [&["discover"], &["read"], &["read", "create"], &["read", "modify"], &["read", "move"], &["read", "delete"]];

fn permitted(cmd: Cmd, rights: &[&str]) -> bool {
    let has = |name: &str| rights.contains(&name);
    match cmd {
        Cmd::Check => true,
        Cmd::List | Cmd::Walk => has("discover"),
        Cmd::ReadMany | Cmd::Hash => has("read"),
        Cmd::Create => has("create"),
        Cmd::Modify => has("modify"),
        Cmd::Move => has("move"),
        Cmd::Delete => has("delete"),
        Cmd::RemoveTemp => has("create") || has("modify") || has("move") || has("delete"),
    }
}

/// One command over a handle, with a fixture that lets it succeed when it is allowed.
fn drive(rig: &Rig, cmd: Cmd, handle: &str, n: u64) -> FResult<()> {
    let ctx = rig.ctx();
    let addr = Addr::Handle(handle);
    let hash = sha_abc();
    match cmd {
        Cmd::Check => ctx.check_root_at(&addr).map(|_| ()),
        Cmd::List => ctx.list_at(&addr, "", 10).map(|_| ()),
        Cmd::Walk => ctx.walk_at(&addr, "", &caps()).map(|_| ()),
        Cmd::ReadMany => ctx.read_many_at(&addr, &["f.txt".to_owned()], &read_options()).map(|_| ()),
        Cmd::Hash => ctx.hash_at(&addr, "f.txt").map(|_| ()),
        Cmd::Create => ctx.write(&write_args(handle, &format!("n{n}.txt"), n), b"abc").map(|_| ()),
        Cmd::Modify => {
            let rel = format!("m{n}.txt");
            rig.fake.file(&format!("/work/proj/{rel}"), b"abc");
            ctx.write(&modify_args(handle, &rel, &hash, n), b"xyz").map(|_| ())
        }
        Cmd::Move => {
            let (from, to) = (format!("s{n}.txt"), format!("t{n}.txt"));
            rig.fake.file(&format!("/work/proj/{from}"), b"abc");
            ctx.mv(&mv_args(handle, &from, &to, &hash, n)).map(|_| ())
        }
        Cmd::Delete => {
            let rel = format!("d{n}.txt");
            rig.fake.file(&format!("/work/proj/{rel}"), b"abc");
            ctx.delete(&del_args(handle, &rel, &hash, n)).map(|_| ())
        }
        Cmd::RemoveTemp => ctx.remove_temp(&rt_args(handle, n)).map(|_| ()),
    }
}

#[test]
fn folder_grant_n1_rights_matrix_refuses_every_command_without_its_right() {
    for rights in RIGHT_SETS {
        let rig = Rig::new();
        rig.fake.file("/work/proj/f.txt", b"abc");
        let live = rig.live("/work/proj", rights, "session");
        for (at, cmd) in CMDS.iter().enumerate() {
            let want = if permitted(*cmd, rights) { Ok(()) } else { Err(Code::NoRight) };
            assert_eq!(drive(&rig, *cmd, &live.handle, at as u64 + 1), want, "{cmd:?} with {rights:?}");
        }
    }
}

// ---------------------------------------------------------------------------
// N2, N3, N4: runs, handles and the address shape
// ---------------------------------------------------------------------------

#[test]
fn folder_grant_n2_handle_of_closed_run_is_bad_handle() {
    let rig = Rig::new();
    let live = rig.live("/work/proj", &["discover"], "session");
    assert_eq!(rig.list(&live.handle), Ok(()));
    rig.ctx().run_close(&live.run);
    assert_eq!(rig.list(&live.handle), Err(Code::BadHandle));
}

#[test]
fn folder_grant_n2_foreign_subject_grant_refused_at_open() {
    let rig = Rig::new();
    let live = rig.live("/work/proj", &["discover"], "session");
    for undo in [false, true] {
        let reply = rig.ctx().run_open(&sub("assistant", "a2"), &[live.grant.clone()], undo).expect("the run opens");
        assert!(reply.handles.is_empty(), "undo {undo}");
        let refused: Vec<(&str, &str)> = reply.refused.iter().map(|r| (r.grant.as_str(), r.code)).collect();
        assert_eq!(refused, vec![(live.grant.as_str(), "bad-handle")], "undo {undo}");
    }
}

#[test]
fn folder_grant_n3_token_reused_with_another_handle_is_invalid() {
    let rig = Rig::new();
    let run = rig.open_run();
    let first = rig.try_grant("/work/proj", "a1", &["discover", "read", "create"], "session", Some(&run)).unwrap();
    let second = rig.try_grant("/work/other", "a1", &["discover", "read", "create"], "session", Some(&run)).unwrap();
    let (h1, h2) = (first.handle.unwrap(), second.handle.unwrap());
    let rec = WriteRecord::with_capacity(256);
    let ctx = rig.ctx();
    assert_eq!(settled_write(&ctx, &rec, &write_args(&h1, "a.txt", 1), b"abc"), flushed());
    // The same token over another handle is another call: no run, no change.
    let calls = rig.fake.total_calls();
    assert_eq!(settled_write(&ctx, &rec, &write_args(&h2, "a.txt", 1), b"abc"), Err("invalid".to_owned()));
    assert_eq!(rig.fake.total_calls(), calls);
    assert!(!rig.fake.exists("/work/other/a.txt"));
    // The same call again is a re-send and answers its first reply.
    assert_eq!(settled_write(&ctx, &rec, &write_args(&h1, "a.txt", 1), b"abc"), flushed());
}

#[test]
fn folder_grant_n4_forged_and_malformed_handles_are_bad_handle() {
    let rig = Rig::new();
    let ctx = rig.ctx();
    let hash = sha_abc();
    for handle in ["zz", "","0123456789ABCDEF0123456789ABCDEF", "0123456789abcdef0123456789abcde"] {
        assert_eq!(addr_of(None, Some(handle)).err(), Some(Code::BadHandle), "{handle:?}");
        assert_eq!(ctx.write(&write_args(handle, "a.txt", 1), b"abc").err(), Some(Code::BadHandle), "write {handle:?}");
        assert_eq!(ctx.mv(&mv_args(handle, "a.txt", "b.txt", &hash, 2)).err(), Some(Code::BadHandle), "move {handle:?}");
        assert_eq!(ctx.delete(&del_args(handle, "a.txt", &hash, 3)).err(), Some(Code::BadHandle), "delete {handle:?}");
        assert_eq!(ctx.remove_temp(&rt_args(handle, 4)).err(), Some(Code::BadHandle), "remove_temp {handle:?}");
    }
    // A well-formed handle nobody minted is refused by the read commands too.
    let forged = Addr::Handle(FORGED);
    assert_eq!(ctx.check_root_at(&forged).err(), Some(Code::BadHandle));
    assert_eq!(ctx.list_at(&forged, "", 10).err(), Some(Code::BadHandle));
    assert_eq!(ctx.walk_at(&forged, "", &caps()).err(), Some(Code::BadHandle));
    assert_eq!(ctx.read_many_at(&forged, &[], &read_options()).err(), Some(Code::BadHandle));
    assert_eq!(ctx.hash_at(&forged, "f.txt").err(), Some(Code::BadHandle));
}

#[test]
fn folder_grant_n4_root_and_handle_together_or_neither_is_invalid() {
    let rig = Rig::new();
    let ctx = rig.ctx();
    let hash = sha_abc();
    let root = || Some(root_text());
    let handle = || Some(FORGED.to_owned());
    assert_eq!(addr_of(Some("r"), Some(FORGED)).err(), Some(Code::Invalid));
    assert_eq!(addr_of(None, None).err(), Some(Code::Invalid));
    for (root, handle) in [(root(), handle()), (None, None)] {
        let args = WriteArgs { root: root.clone(), handle: handle.clone(), ..write_args(FORGED, "a.txt", 1) };
        assert_eq!(ctx.write(&args, b"abc").err(), Some(Code::Invalid));
        let args = MoveArgs { root: root.clone(), handle: handle.clone(), ..mv_args(FORGED, "a", "b", &hash, 2) };
        assert_eq!(ctx.mv(&args).err(), Some(Code::Invalid));
        let args = DeleteArgs { root: root.clone(), handle: handle.clone(), ..del_args(FORGED, "a", &hash, 3) };
        assert_eq!(ctx.delete(&args).err(), Some(Code::Invalid));
        let args = RemoveTempArgs { root: root.clone(), handle: handle.clone(), ..rt_args(FORGED, 4) };
        assert_eq!(ctx.remove_temp(&args).err(), Some(Code::Invalid));
        // The prepare step answers the same before any file-system call.
        let wargs = WriteArgs { root: root.clone(), handle: handle.clone(), ..write_args(FORGED, "a.txt", 1) };
        let header = serde_json::to_string(&wargs).unwrap();
        assert_eq!(
            prepare_write(true, Some(&header), &InvokeBody::Raw(b"abc".to_vec())).err(),
            Some("invalid".to_owned())
        );
        let margs = MoveArgs { root, handle, ..mv_args(FORGED, "a", "b", &hash, 2) };
        assert_eq!(prepare_args(true, "folder_move", margs).err(), Some("invalid".to_owned()));
    }
    assert_eq!(rig.fake.total_calls(), 0);
}

// ---------------------------------------------------------------------------
// N5, N6, N7: narrowing, revoking and settled retries
// ---------------------------------------------------------------------------

#[test]
fn folder_grant_n5_narrowing_kills_older_handles() {
    let rig = Rig::new();
    rig.fake.file("/work/proj/f.txt", b"abc");
    let live = rig.live("/work/proj", &["discover", "read"], "session");
    assert_eq!(rig.list(&live.handle), Ok(()));
    let reply = rig.ctx().grant_narrow(&live.grant, &strs(&["discover"])).expect("the narrow passes");
    assert_eq!(reply.grant.rights, vec!["discover"]);
    assert!(reply.kept);
    assert_eq!(rig.list(&live.handle), Err(Code::GrantExpired));
    // A handle opened after the narrowing carries the narrowed rights.
    let reopened = rig.open_grants(&[&live.grant], false);
    let fresh = reopened.handles[0].handle.clone();
    assert_eq!(rig.list(&fresh), Ok(()));
    assert_eq!(rig.ctx().hash_at(&Addr::Handle(&fresh), "f.txt").err(), Some(Code::NoRight));
}

#[test]
fn folder_grant_n6_revoked_grant_refuses_live_handle() {
    let rig = Rig::new();
    let live = rig.live("/work/proj", &["discover"], "session");
    assert_eq!(rig.list(&live.handle), Ok(()));
    assert!(rig.ctx().grant_revoke(&live.grant).kept);
    assert_eq!(rig.list(&live.handle), Err(Code::GrantExpired));
    // An unknown grant is already gone.
    assert!(rig.ctx().grant_revoke(FORGED).kept);
}

#[test]
fn folder_grant_n6_revoke_subject_removes_only_that_subject() {
    let rig = Rig::new();
    let one = rig.try_grant("/work/proj", "a1", &["discover"], "session", None).unwrap();
    let two = rig.try_grant("/work/other", "a2", &["discover"], "session", None).unwrap();
    let reply = rig.ctx().grants_revoke_subject(&sub("assistant", "a1")).expect("the revoke passes");
    assert_eq!((reply.revoked, reply.kept), (1, true));
    let left: Vec<String> = rig.ctx().grants_list().grants.into_iter().map(|grant| grant.id).collect();
    assert_eq!(left, vec![two.grant.id]);
    assert_ne!(left[0], one.grant.id);
}

#[test]
fn folder_grant_n6_revoke_all_drops_runs_and_claims() {
    let rig = Rig::new();
    let live = rig.live("/work/proj", &["discover"], "session");
    let pending = rig.claim("/work/other");
    // The default store is not held, so the grants file cannot be replaced: `io`, with
    // everything below already dropped.
    assert_eq!(rig.ctx().grants_revoke_all().err(), Some(Code::Io));
    assert_eq!(rig.grant_count(), 0);
    assert_eq!(rig.list(&live.handle), Err(Code::BadHandle));
    assert_eq!(rig.try_create(&pending, "a1", &["discover"], "session", None).err(), Some(Code::ClaimGone));
    let reopened = rig.open_grants(&[&live.grant], false);
    assert!(reopened.handles.is_empty());
    assert_eq!(reopened.refused[0].code, "grant-expired");
    // The dropped run is gone: a create into it is refused.
    let fresh = rig.claim("/work/other");
    assert_eq!(rig.try_create(&fresh, "a1", &["discover"], "session", Some(&live.run)).err(), Some(Code::BadHandle));
}

#[test]
fn folder_grant_n7_settled_write_retry_after_revoke_returns_first_reply_without_io() {
    let rig = Rig::new();
    let live = rig.live("/work/proj", &["discover", "read", "create"], "session");
    let rec = WriteRecord::with_capacity(256);
    let ctx = rig.ctx();
    let args = write_args(&live.handle, "a.txt", 1);
    assert_eq!(settled_write(&ctx, &rec, &args, b"abc"), flushed());
    assert!(rig.ctx().grant_revoke(&live.grant).kept);
    let calls = rig.fake.total_calls();
    assert_eq!(settled_write(&ctx, &rec, &args, b"abc"), flushed());
    assert_eq!(rig.fake.total_calls(), calls, "the re-send does no file-system call");
    // A new token over the revoked grant is refused.
    assert_eq!(
        settled_write(&ctx, &rec, &write_args(&live.handle, "b.txt", 2), b"abc"),
        Err("grant-expired".to_owned())
    );
}

// ---------------------------------------------------------------------------
// N8: the Once budget
// ---------------------------------------------------------------------------

#[test]
fn folder_grant_n8a_once_allows_one_mutation_then_grant_expired() {
    let rig = Rig::new();
    let live = rig.live("/work/proj", &["discover", "read", "create"], "once");
    let ctx = rig.ctx();
    // Reads never touch the budget.
    assert_eq!(rig.list(&live.handle), Ok(()));
    assert!(ctx.write(&write_args(&live.handle, "a.txt", 1), b"abc").is_ok());
    assert_eq!(ctx.write(&write_args(&live.handle, "b.txt", 2), b"abc").err(), Some(Code::GrantExpired));
    assert_eq!(rig.list(&live.handle), Err(Code::GrantExpired));
    assert_eq!(rig.grant_count(), 0);
    assert!(!rig.fake.exists("/work/proj/b.txt"));
}

#[test]
fn folder_grant_n8b_once_precheck_in_use_keeps_budget() {
    let rig = Rig::new();
    rig.fake.file("/work/proj/a.txt", b"abc").file("/work/proj/b.txt", b"abc");
    rig.fake.hold("/work/proj/a.txt", Hold::Read);
    let live = rig.live("/work/proj", &["discover", "read", "modify"], "once");
    let ctx = rig.ctx();
    let hash = sha_abc();
    assert_eq!(ctx.write(&modify_args(&live.handle, "a.txt", &hash, 1), b"xyz").err(), Some(Code::InUse));
    assert_eq!(rig.grant_count(), 1, "a refusal before any mutating primitive keeps the grant");
    assert!(ctx.write(&modify_args(&live.handle, "b.txt", &hash, 2), b"xyz").is_ok());
    assert_eq!(ctx.write(&modify_args(&live.handle, "b.txt", &hash, 3), b"xyz").err(), Some(Code::GrantExpired));
}

#[test]
fn folder_grant_n8c_once_commit_failure_consumes() {
    let rig = Rig::new();
    rig.fake.file("/work/proj/a.txt", b"abc");
    let live = rig.live("/work/proj", &["discover", "read", "modify"], "once");
    let ctx = rig.ctx();
    let hash = sha_abc();
    rig.fake.fail_next("rename_replace", Fail::Mark(OsMark::InUse));
    assert_eq!(ctx.write(&modify_args(&live.handle, "a.txt", &hash, 1), b"xyz").err(), Some(Code::InUse));
    assert_eq!(ctx.write(&modify_args(&live.handle, "a.txt", &hash, 2), b"xyz").err(), Some(Code::GrantExpired));
}

#[test]
fn folder_grant_n8d_once_concurrent_second_mutation_is_once_used() {
    let rig = Rig::new();
    let live = rig.live("/work/proj", &["discover", "read", "create"], "once");
    let pause = rig.fake.pause_before("create_temp");
    std::thread::scope(|scope| {
        let first = scope.spawn(|| rig.ctx().write(&write_args(&live.handle, "a.txt", 1), b"abc"));
        pause.wait_reached();
        let calls = rig.fake.total_calls();
        assert_eq!(rig.ctx().write(&write_args(&live.handle, "b.txt", 2), b"abc").err(), Some(Code::OnceUsed));
        assert_eq!(rig.fake.total_calls(), calls, "the refusal makes no file-system call");
        pause.release();
        assert!(first.join().expect("the first write finishes").is_ok());
    });
    assert_eq!(rig.list(&live.handle), Err(Code::GrantExpired));
}

#[test]
fn folder_grant_n8e_once_remove_temp_is_not_budgeted() {
    let rig = Rig::new();
    let live = rig.live("/work/proj", &["discover", "read", "create"], "once");
    let ctx = rig.ctx();
    assert!(ctx.remove_temp(&rt_args(&live.handle, 1)).is_ok());
    assert!(ctx.remove_temp(&rt_args(&live.handle, 2)).is_ok());
    assert_eq!(rig.grant_count(), 1);
    assert!(ctx.write(&write_args(&live.handle, "a.txt", 3), b"abc").is_ok());
    assert_eq!(ctx.remove_temp(&rt_args(&live.handle, 4)).err(), Some(Code::GrantExpired));
}

#[test]
fn folder_grant_n8f_once_mutation_without_any_ts_step_is_still_budgeted() {
    let rig = Rig::new();
    let live = rig.live("/work/proj", &["discover", "read", "create"], "once");
    let ctx = rig.ctx();
    // The very first call over the handle is the mutation: no check, no read.
    assert!(ctx.write(&write_args(&live.handle, "a.txt", 1), b"abc").is_ok());
    assert_eq!(ctx.write(&write_args(&live.handle, "b.txt", 2), b"abc").err(), Some(Code::GrantExpired));
}

#[test]
fn folder_grant_n8f_closing_run_deletes_its_once_grants() {
    let rig = Rig::new();
    let once = rig.live("/work/proj", &["discover"], "once");
    let kept = rig.try_grant("/work/other", "a1", &["discover"], "session", None).unwrap();
    assert_eq!(rig.grant_count(), 2);
    rig.ctx().run_close(&once.run);
    let left: Vec<String> = rig.ctx().grants_list().grants.into_iter().map(|grant| grant.id).collect();
    assert_eq!(left, vec![kept.grant.id]);
    assert_eq!(rig.list(&once.handle), Err(Code::BadHandle));
}

#[test]
fn folder_grant_n8g_replace_during_inflight_once_keeps_new_grant() {
    for duration in ["session", "once"] {
        let rig = Rig::new();
        let live = rig.live("/work/proj", &["discover", "read", "create"], "once");
        let run2 = rig.open_run();
        let claim = rig.claim("/work/proj");
        let pause = rig.fake.pause_before("create_temp");
        let replaced = std::thread::scope(|scope| {
            let first = scope.spawn(|| rig.ctx().write(&write_args(&live.handle, "a.txt", 1), b"abc"));
            pause.wait_reached();
            let replaced = rig
                .try_create(&claim, "a1", &["discover", "read", "create"], duration, Some(&run2))
                .expect("the replace passes");
            pause.release();
            assert!(first.join().expect("the first write finishes").is_ok(), "{duration}");
            replaced
        });
        assert_eq!(replaced.grant.id, live.grant, "{duration}");
        let listed = rig.ctx().grants_list().grants;
        assert_eq!(listed.len(), 1, "{duration}: the settle of the old write must not delete the new grant");
        assert_eq!(listed[0].duration, duration);
        // The new grant is whole: its handle still works, and a Once budget is still free.
        let ctx = rig.ctx();
        let fresh = replaced.handle.expect("a handle in the new run");
        assert!(ctx.write(&write_args(&fresh, "b.txt", 2), b"abc").is_ok(), "{duration}");
    }
}

#[test]
fn folder_grant_n8g_stale_settle_leaves_the_new_inflight_budget_alone() {
    let rig = Rig::new();
    let live = rig.live("/work/proj", &["discover", "read", "create"], "once");
    let run2 = rig.open_run();
    let claim = rig.claim("/work/proj");
    let first_pause = rig.fake.pause_before("create_temp");
    std::thread::scope(|scope| {
        let first = scope.spawn(|| rig.ctx().write(&write_args(&live.handle, "a.txt", 1), b"abc"));
        first_pause.wait_reached();
        let replaced = rig
            .try_create(&claim, "a1", &["discover", "read", "create"], "once", Some(&run2))
            .expect("the replace passes");
        let fresh = replaced.handle.expect("a handle in the new run");
        // A write through the new handle takes the new grant's budget in flight.
        let second_pause = rig.fake.pause_before("create_temp");
        let (rig_ref, handle) = (&rig, fresh.clone());
        let second = scope.spawn(move || rig_ref.ctx().write(&write_args(&handle, "b.txt", 2), b"abc"));
        second_pause.wait_reached();
        first_pause.release();
        assert!(first.join().expect("the first write finishes").is_ok());
        // The old write settled nothing: the new budget is still in flight and the grant is listed.
        assert_eq!(rig.grant_count(), 1);
        assert_eq!(rig.ctx().write(&write_args(&fresh, "c.txt", 3), b"abc").err(), Some(Code::OnceUsed));
        second_pause.release();
        assert!(second.join().expect("the second write finishes").is_ok());
        assert_eq!(rig.ctx().write(&write_args(&fresh, "d.txt", 4), b"abc").err(), Some(Code::GrantExpired));
    });
    assert_eq!(rig.grant_count(), 0);
}

#[test]
fn folder_grant_n8g_revoke_during_inflight_once_is_not_reinserted() {
    let rig = Rig::new();
    let live = rig.live("/work/proj", &["discover", "read", "create"], "once");
    let pause = rig.fake.pause_before("create_temp");
    std::thread::scope(|scope| {
        let first = scope.spawn(|| rig.ctx().write(&write_args(&live.handle, "a.txt", 1), b"abc"));
        pause.wait_reached();
        assert!(rig.ctx().grant_revoke(&live.grant).kept);
        pause.release();
        assert!(first.join().expect("the first write finishes").is_ok());
    });
    assert_eq!(rig.grant_count(), 0);
    assert_eq!(rig.list(&live.handle), Err(Code::GrantExpired));
}

#[test]
fn folder_grant_n8h_panicking_once_body_consumes() {
    // `create_temp` is an arming primitive; `open_for_delete` comes first and is not,
    // so only an unwind-aware settle consumes in the second case.
    for op in ["create_temp", "open_for_delete"] {
        let rig = Rig::new();
        rig.fake.file("/work/proj/a.txt", b"abc");
        let live = rig.live("/work/proj", &["discover", "read", "modify"], "once");
        let ctx = rig.ctx();
        let hash = sha_abc();
        rig.fake.panic_before(op);
        let unwound = catch_unwind(AssertUnwindSafe(|| ctx.write(&modify_args(&live.handle, "a.txt", &hash, 1), b"xyz")));
        assert!(unwound.is_err(), "{op}");
        assert_eq!(
            ctx.write(&modify_args(&live.handle, "a.txt", &hash, 2), b"xyz").err(),
            Some(Code::GrantExpired),
            "{op}"
        );
    }
}

#[test]
fn folder_grant_n8i_once_replace_changed_after_staging_consumes() {
    let rig = Rig::new();
    rig.fake.file("/work/proj/a.txt", b"abc");
    let live = rig.live("/work/proj", &["discover", "read", "modify"], "once");
    let ctx = rig.ctx();
    let hash = sha_abc();
    rig.fake.after_sync_temp(|state| state.set_bytes("/work/proj/a.txt", b"zzz"));
    assert_eq!(ctx.write(&modify_args(&live.handle, "a.txt", &hash, 1), b"xyz").err(), Some(Code::Changed));
    assert_eq!(ctx.write(&modify_args(&live.handle, "a.txt", &hash, 2), b"xyz").err(), Some(Code::GrantExpired));
}

#[test]
fn folder_grant_n8i_once_move_changed_without_new_dirs_releases() {
    let rig = Rig::new();
    rig.fake.file("/work/proj/a.txt", b"abc");
    let live = rig.live("/work/proj", &["discover", "read", "move"], "once");
    let ctx = rig.ctx();
    let wrong = walk::sha256_hex(b"other");
    assert_eq!(ctx.mv(&mv_args(&live.handle, "a.txt", "b.txt", &wrong, 1)).err(), Some(Code::Changed));
    assert!(rig.fake.exists("/work/proj/a.txt"));
    assert_eq!(rig.grant_count(), 1, "no mutating primitive was called, so the budget is free");
    assert!(ctx.mv(&mv_args(&live.handle, "a.txt", "b.txt", &sha_abc(), 2)).is_ok());
    assert_eq!(ctx.mv(&mv_args(&live.handle, "b.txt", "c.txt", &sha_abc(), 3)).err(), Some(Code::GrantExpired));
}

#[test]
fn folder_grant_n8i_once_failed_first_primitive_consumes() {
    let rig = Rig::new();
    let live = rig.live("/work/proj", &["discover", "read", "create"], "once");
    let ctx = rig.ctx();
    rig.fake.fail_next("create_temp", Fail::Io);
    assert_eq!(ctx.write(&write_args(&live.handle, "a.txt", 1), b"abc").err(), Some(Code::Io));
    // The failure was one-shot: only a consumed budget refuses the next call.
    assert_eq!(ctx.write(&write_args(&live.handle, "b.txt", 2), b"abc").err(), Some(Code::GrantExpired));
}

// The arming points `rename_replace` and `link_at` only run after an armed `create_temp`,
// so a missing arm there is unobservable; the three below can be the first mutating call.

#[test]
fn folder_grant_n8i_once_failed_unlink_consumes() {
    let rig = Rig::new();
    rig.fake.file("/work/proj/a.txt", b"abc");
    let live = rig.live("/work/proj", &["discover", "read", "delete"], "once");
    let ctx = rig.ctx();
    rig.fake.fail_next("unlink_at", Fail::Mark(OsMark::InUse));
    assert_eq!(ctx.delete(&del_args(&live.handle, "a.txt", &sha_abc(), 1)).err(), Some(Code::InUse));
    assert_eq!(ctx.delete(&del_args(&live.handle, "a.txt", &sha_abc(), 2)).err(), Some(Code::GrantExpired));
    assert!(rig.fake.exists("/work/proj/a.txt"));
}

#[test]
fn folder_grant_n8i_once_failed_rename_noreplace_consumes() {
    for mark in [OsMark::InUse, OsMark::Exists] {
        let rig = Rig::new();
        rig.fake.file("/work/proj/a.txt", b"abc");
        let live = rig.live("/work/proj", &["discover", "read", "move"], "once");
        let ctx = rig.ctx();
        rig.fake.fail_next("rename_noreplace", Fail::Mark(mark));
        assert!(ctx.mv(&mv_args(&live.handle, "a.txt", "b.txt", &sha_abc(), 1)).is_err());
        assert_eq!(ctx.mv(&mv_args(&live.handle, "a.txt", "b.txt", &sha_abc(), 2)).err(), Some(Code::GrantExpired));
    }
}

#[test]
fn folder_grant_n8i_once_move_changed_after_new_dir_consumes() {
    let rig = Rig::new();
    rig.fake.file("/work/proj/a.txt", b"abc");
    let live = rig.live("/work/proj", &["discover", "read", "move"], "once");
    let ctx = rig.ctx();
    let wrong = walk::sha256_hex(b"other");
    assert_eq!(ctx.mv(&mv_args(&live.handle, "a.txt", "newdir/b.txt", &wrong, 1)).err(), Some(Code::Changed));
    assert!(rig.fake.exists("/work/proj/newdir"), "a folder was already created");
    assert_eq!(ctx.mv(&mv_args(&live.handle, "a.txt", "newdir/b.txt", &sha_abc(), 2)).err(), Some(Code::GrantExpired));
    assert!(rig.fake.exists("/work/proj/a.txt"));
}

#[test]
fn folder_grant_n8j_once_root_check_failure_releases_budget() {
    let rig = Rig::new();
    let live = rig.live("/work/proj", &["discover", "read", "create"], "once");
    let ctx = rig.ctx();
    rig.fake.remove("/work/proj");
    assert_eq!(ctx.write(&write_args(&live.handle, "a.txt", 1), b"abc").err(), Some(Code::RootMissing));
    assert_eq!(rig.grant_count(), 1, "a refused root check releases the budget");
    // The restored directory is empty: the retry is a create, so only the budget decides.
    rig.fake.dir("/work/proj");
    assert!(ctx.write(&write_args(&live.handle, "a.txt", 2), b"abc").is_ok());
    assert_eq!(rig.list(&live.handle), Err(Code::GrantExpired));
}

#[test]
fn folder_grant_n8j_once_root_check_panic_consumes() {
    let rig = Rig::new();
    let live = rig.live("/work/proj", &["discover", "read", "create"], "once");
    let ctx = rig.ctx();
    rig.fake.panic_before("canonicalize");
    let unwound = catch_unwind(AssertUnwindSafe(|| ctx.write(&write_args(&live.handle, "a.txt", 1), b"abc")));
    assert!(unwound.is_err());
    assert_eq!(ctx.write(&write_args(&live.handle, "a.txt", 2), b"abc").err(), Some(Code::GrantExpired));
}

// ---------------------------------------------------------------------------
// N9, N22: reset and claims
// ---------------------------------------------------------------------------

#[test]
fn folder_grant_n9_page_reset_drops_session_once_and_claims() {
    let rig = Rig::new();
    let once = rig.live("/work/proj", &["discover"], "once");
    let session = rig.live("/work/other", &["discover"], "session");
    let pending = rig.claim("/work/c1");
    rig.ctx().page_reset();
    assert_eq!(rig.grant_count(), 0);
    assert_eq!(rig.list(&once.handle), Err(Code::BadHandle));
    assert_eq!(rig.list(&session.handle), Err(Code::BadHandle));
    assert_eq!(rig.try_create(&pending, "a1", &["discover"], "session", None).err(), Some(Code::ClaimGone));
    // Every run slot is free again.
    for _ in 0..RUN_MAX {
        rig.open_run();
    }
}

#[test]
fn folder_grant_n9r_remembered_answers_not_saved_and_keeps_claim() {
    let rig = Rig::new();
    let claim = rig.claim("/work/proj");
    assert_eq!(rig.try_create(&claim, "a1", &["discover"], "remembered", None).err(), Some(Code::NotSaved));
    assert_eq!(rig.grant_count(), 0);
    assert!(rig.try_create(&claim, "a1", &["discover"], "session", None).is_ok());
    assert_eq!(rig.try_create(&claim, "a1", &["discover"], "session", None).err(), Some(Code::ClaimGone));
    assert_eq!(rig.grant_count(), 1);
}

#[test]
fn folder_grant_n9r_overlap_refusal_keeps_claim() {
    let rig = Rig::new();
    let ctx = rig.ctx();
    let bound = match ctx.pick(Some(logical("/work/proj")), AT).expect("the workspace pick passes") {
        PickReply::Picked { canon, .. } => canon,
        other => panic!("{other:?}"),
    };
    let claim = rig.claim("/work/proj/sub");
    assert_eq!(rig.try_create(&claim, "a1", &["discover"], "session", None).err(), Some(Code::Overlap));
    ctx.forget(&bound);
    assert!(rig.try_create(&claim, "a1", &["discover"], "session", None).is_ok());
}

#[test]
fn folder_grant_n22_revoke_all_between_pick_and_create_is_claim_gone() {
    let rig = Rig::new();
    let claim = rig.claim("/work/proj");
    assert_eq!(rig.ctx().grants_revoke_all().err(), Some(Code::Io), "the default store is not held");
    assert_eq!(rig.try_create(&claim, "a1", &["discover"], "session", None).err(), Some(Code::ClaimGone));
    assert_eq!(rig.grant_count(), 0);
}

#[test]
fn folder_grant_n22_page_reset_between_pick_and_create_is_claim_gone() {
    let rig = Rig::new();
    let claim = rig.claim("/work/proj");
    rig.ctx().page_reset();
    assert_eq!(rig.try_create(&claim, "a1", &["discover"], "session", None).err(), Some(Code::ClaimGone));
    assert_eq!(rig.grant_count(), 0);
}

// ---------------------------------------------------------------------------
// N11, N12a: overlap
// ---------------------------------------------------------------------------

#[test]
fn folder_grant_n11_grant_inside_bound_workspace_refused() {
    let rig = Rig::new();
    assert_eq!(pick_code(&rig.ctx(), "/work/proj"), None);
    for dir in ["/work/proj/sub", "/work", "/work/proj"] {
        assert_eq!(rig.try_grant(dir, "a1", &["discover"], "session", None).err(), Some(Code::Overlap), "{dir}");
    }
    assert_eq!(rig.grant_count(), 0);
    // A folder beside the workspace is fine.
    assert!(rig.try_grant("/work/other", "a1", &["discover"], "session", None).is_ok());
}

#[test]
fn folder_grant_n11_workspace_pick_over_grant_refused() {
    let rig = Rig::new();
    rig.try_grant("/work/proj", "a1", &["discover"], "session", None).unwrap();
    let ctx = rig.ctx();
    for dir in ["/work/proj", "/work/proj/sub", "/work"] {
        assert_eq!(pick_code(&ctx, dir), Some(Code::Overlap), "{dir}");
    }
    assert_eq!(pick_code(&ctx, "/work/other"), None);
}

#[test]
fn folder_grant_n11_grant_overlapping_other_subject_refused() {
    let rig = Rig::new();
    rig.try_grant("/work/proj", "a1", &["discover"], "session", None).unwrap();
    for dir in ["/work/proj/sub", "/work", "/work/proj"] {
        assert_eq!(rig.try_grant(dir, "a2", &["discover"], "session", None).err(), Some(Code::Overlap), "{dir}");
    }
    assert_eq!(rig.grant_count(), 1);
}

#[test]
fn folder_grant_n11_nested_same_subject_refused() {
    let rig = Rig::new();
    rig.try_grant("/work/proj", "a1", &["discover"], "session", None).unwrap();
    for dir in ["/work/proj/sub", "/work"] {
        assert_eq!(rig.try_grant(dir, "a1", &["discover"], "session", None).err(), Some(Code::Overlap), "{dir}");
    }
    assert_eq!(rig.grant_count(), 1);
}

#[test]
fn folder_grant_n11_same_subject_same_root_replaces() {
    let rig = Rig::new();
    let first = rig.live("/work/proj", &["discover", "read"], "session");
    let run2 = rig.open_run();
    let second = rig.try_grant("/work/proj", "a1", &["discover"], "session", Some(&run2)).expect("the replace passes");
    assert_eq!(second.grant.id, first.grant);
    assert_eq!(second.grant.rights, vec!["discover"]);
    assert_eq!(rig.grant_count(), 1);
    assert_eq!(rig.list(&first.handle), Err(Code::GrantExpired), "the old handle is of an older revision");
    assert_eq!(rig.list(&second.handle.expect("a handle in the new run")), Ok(()));
}

#[test]
fn folder_grant_n11_shorter_duration_replace_refused() {
    let rig = Rig::new();
    rig.try_grant("/work/proj", "a1", &["discover"], "session", None).unwrap();
    let run = rig.open_run();
    assert_eq!(rig.try_grant("/work/proj", "a1", &["discover"], "once", Some(&run)).err(), Some(Code::Overlap));
    assert_eq!(rig.ctx().grants_list().grants[0].duration, "session");
    // A longer duration replaces a shorter one.
    let other = rig.try_grant("/work/other", "a1", &["discover"], "once", Some(&run)).unwrap();
    let upgraded = rig.try_grant("/work/other", "a1", &["discover"], "session", None).unwrap();
    assert_eq!(upgraded.grant.id, other.grant.id);
    assert_eq!(upgraded.grant.duration, "session");
}

#[test]
fn folder_grant_n12a_overlap_case_folded() {
    let rig = Rig::with_fold(true);
    rig.fake.dir("/WORK/proj/sub");
    rig.try_grant("/work/proj", "a1", &["discover"], "session", None).unwrap();
    assert_eq!(
        rig.try_grant("/WORK/proj/sub", "a2", &["discover"], "session", None).err(),
        Some(Code::Overlap),
        "another spelling inside the grant"
    );
    // The same subject over a folded-equal spelling is an overlap, never a replace.
    assert_eq!(
        rig.try_grant("/WORK/proj", "a1", &["discover"], "session", None).err(),
        Some(Code::Overlap),
        "a folded-equal root"
    );
    assert_eq!(pick_code(&rig.ctx(), "/WORK/proj/sub"), Some(Code::Overlap), "a workspace over a folded spelling");
    assert_eq!(rig.grant_count(), 1);
}

#[test]
fn folder_grant_n12a_control_without_fold_the_spellings_are_apart() {
    let rig = Rig::with_fold(false);
    rig.fake.dir("/WORK/proj/sub");
    rig.try_grant("/work/proj", "a1", &["discover"], "session", None).unwrap();
    assert!(rig.try_grant("/WORK/proj/sub", "a2", &["discover"], "session", None).is_ok());
    assert_eq!(pick_code(&rig.ctx(), "/WORK/proj/sub"), Some(Code::Overlap), "now over the second grant");
}

// ---------------------------------------------------------------------------
// N13: inv. 1
// ---------------------------------------------------------------------------

#[test]
fn folder_grant_n13_grant_root_not_consented_on_root_string_path() {
    let rig = Rig::new();
    rig.fake.file("/work/proj/f.txt", b"abc");
    let live = rig.live("/work/proj", &["discover", "read", "create", "modify", "move", "delete"], "session");
    assert_eq!(rig.list(&live.handle), Ok(()));
    let ctx = rig.ctx();
    let root = root_text();
    let hash = sha_abc();
    assert_eq!(ctx.check_root(&root).err(), Some(Code::NotConsented));
    assert_eq!(ctx.list(&root, "", 10).err(), Some(Code::NotConsented));
    assert_eq!(ctx.walk(&root, "", &caps()).err(), Some(Code::NotConsented));
    assert_eq!(ctx.read_many(&root, &["f.txt".to_owned()], &read_options()).err(), Some(Code::NotConsented));
    assert_eq!(ctx.hash(&root, "f.txt").err(), Some(Code::NotConsented));
    let args = WriteArgs { root: Some(root.clone()), handle: None, ..write_args(FORGED, "a.txt", 1) };
    assert_eq!(ctx.write(&args, b"abc").err(), Some(Code::NotConsented));
    let args = MoveArgs { root: Some(root.clone()), handle: None, ..mv_args(FORGED, "f.txt", "g.txt", &hash, 2) };
    assert_eq!(ctx.mv(&args).err(), Some(Code::NotConsented));
    let args = DeleteArgs { root: Some(root.clone()), handle: None, ..del_args(FORGED, "f.txt", &hash, 3) };
    assert_eq!(ctx.delete(&args).err(), Some(Code::NotConsented));
    let args = RemoveTempArgs { root: Some(root), handle: None, ..rt_args(FORGED, 4) };
    assert_eq!(ctx.remove_temp(&args).err(), Some(Code::NotConsented));
    assert!(rig.fake.exists("/work/proj/f.txt"));
    assert!(!rig.fake.exists("/work/proj/a.txt"));
}

// ---------------------------------------------------------------------------
// N14: claims and runs
// ---------------------------------------------------------------------------

#[test]
fn folder_grant_n14_claim_single_use() {
    let rig = Rig::new();
    let claim = rig.claim("/work/proj");
    assert!(rig.try_create(&claim, "a1", &["discover"], "session", None).is_ok());
    assert_eq!(rig.try_create(&claim, "a1", &["discover"], "session", None).err(), Some(Code::ClaimGone));
    assert_eq!(rig.try_create(FORGED, "a1", &["discover"], "session", None).err(), Some(Code::ClaimGone));
    assert_eq!(rig.try_create("nope", "a1", &["discover"], "session", None).err(), Some(Code::Invalid));
}

#[test]
fn folder_grant_n14_expired_claim_is_claim_gone() {
    let rig = Rig::new();
    let live = rig.claim("/work/c1");
    let late = rig.claim("/work/c2");
    let at_limit = Now { wall: AT, mono: NOW.mono + CLAIM_TTL_MS };
    let past = Now { wall: AT, mono: NOW.mono + CLAIM_TTL_MS + 1 };
    assert!(rig.try_create_at(&live, "a1", &["discover"], "session", None, at_limit).is_ok());
    assert_eq!(rig.try_create_at(&late, "a1", &["discover"], "session", None, past).err(), Some(Code::ClaimGone));
    // The wall clock plays no part: a wall clock far in the future keeps a young claim.
    let young = rig.claim("/work/c3");
    let jumped = Now { wall: AT * 2, mono: NOW.mono };
    assert!(rig.try_create_at(&young, "a1", &["discover"], "session", None, jumped).is_ok());
}

#[test]
fn folder_grant_n14_claim_overflow_evicts_oldest() {
    let rig = Rig::new();
    let claims: Vec<String> = (1..=CLAIM_MAX + 1).map(|n| rig.claim(&format!("/work/c{n}"))).collect();
    assert_eq!(rig.try_create(&claims[0], "a1", &["discover"], "session", None).err(), Some(Code::ClaimGone));
    for claim in &claims[1..] {
        assert!(rig.try_create(claim, "a1", &["discover"], "session", None).is_ok());
    }
}

#[test]
fn folder_grant_n14_earlier_now_does_not_panic() {
    let rig = Rig::new();
    let claim = rig.claim_at("/work/proj", Now { wall: AT, mono: 5_000 });
    let earlier = Now { wall: AT, mono: 100 };
    assert!(rig.try_create_at(&claim, "a1", &["discover"], "session", None, earlier).is_ok());
}

#[test]
fn folder_grant_n14_run_open_over_limit_is_run_limit() {
    let rig = Rig::new();
    let runs: Vec<String> = (0..RUN_MAX).map(|_| rig.open_run()).collect();
    assert_eq!(rig.ctx().run_open(&sub("assistant", "a1"), &[], false).err(), Some(Code::RunLimit));
    rig.ctx().run_close(&runs[0]);
    rig.open_run();
    assert_eq!(rig.ctx().run_open(&sub("assistant", "a1"), &[], false).err(), Some(Code::RunLimit));
    // Too many grants in one open is a shape error, with no run opened.
    let many = vec![FORGED.to_owned(); OPEN_GRANTS_MAX + 1];
    let other = Rig::new();
    assert_eq!(other.ctx().run_open(&sub("assistant", "a1"), &many, false).err(), Some(Code::Invalid));
}

// ---------------------------------------------------------------------------
// N16: shape of a create and a narrow
// ---------------------------------------------------------------------------

#[test]
fn folder_grant_n16_write_rights_require_read() {
    let rig = Rig::new();
    let claim = rig.claim("/work/proj");
    for rights in [&["create"][..], &["modify"], &["move"], &["delete"], &["discover", "create"], &[]] {
        assert_eq!(rig.try_create(&claim, "a1", rights, "session", None).err(), Some(Code::Invalid), "{rights:?}");
    }
    // Every refusal above left the claim alone.
    let made = rig.try_create(&claim, "a1", &["discover", "read", "create"], "session", None).expect("the claim is intact");
    for rights in [&["create"][..], &["discover", "create"]] {
        assert_eq!(rig.ctx().grant_narrow(&made.grant.id, &strs(rights)).err(), Some(Code::Invalid), "{rights:?}");
    }
}

#[test]
fn folder_grant_n16_remember_only_for_assistant() {
    let rig = Rig::new();
    let claim = rig.claim("/work/proj");
    let args = |kind: &str| CreateArgs {
        claim: claim.clone(),
        subject: sub(kind, "t1"),
        rights: strs(&["discover"]),
        duration: "remembered".into(),
        run: None,
        name: None,
        auto: None,
    };
    assert_eq!(rig.ctx().grant_create(&args("utility-task"), NOW).err(), Some(Code::Invalid));
    assert_eq!(rig.ctx().grant_create(&args("assistant"), NOW).err(), Some(Code::NotSaved));
    assert_eq!(rig.ctx().grant_create(&args("robot"), NOW).err(), Some(Code::Invalid));
    // The claim survived all three.
    assert!(rig.try_create(&claim, "t1", &["discover"], "session", None).is_ok());
}

#[test]
fn folder_grant_n16_narrow_is_subset_only() {
    let rig = Rig::new();
    let made = rig.try_grant("/work/proj", "a1", &["discover", "read"], "session", None).unwrap();
    let ctx = rig.ctx();
    assert_eq!(ctx.grant_narrow(&made.grant.id, &strs(&["discover", "read", "create"])).err(), Some(Code::Invalid));
    assert_eq!(ctx.grant_narrow(&made.grant.id, &strs(&[])).err(), Some(Code::Invalid));
    assert_eq!(ctx.grant_narrow(&made.grant.id, &strs(&["fly"])).err(), Some(Code::Invalid));
    assert_eq!(ctx.grant_narrow(FORGED, &strs(&["discover"])).err(), Some(Code::GrantExpired));
    let narrowed = ctx.grant_narrow(&made.grant.id, &strs(&["read"])).expect("a subset narrows");
    assert_eq!(narrowed.grant.rights, vec!["read"]);
    assert!(ctx.grant_narrow(&made.grant.id, &strs(&["discover"])).is_err(), "no way back up");
}

#[test]
fn folder_grant_n16_once_create_requires_run() {
    let rig = Rig::new();
    let claim = rig.claim("/work/proj");
    assert_eq!(rig.try_create(&claim, "a1", &["discover"], "once", None).err(), Some(Code::Invalid));
    assert_eq!(rig.try_create(&claim, "a1", &["discover"], "once", Some(FORGED)).err(), Some(Code::BadHandle));
    assert_eq!(rig.try_create(&claim, "a1", &["discover"], "forever", None).err(), Some(Code::Invalid));
    let run = rig.open_run();
    assert!(rig.try_create(&claim, "a1", &["discover"], "once", Some(&run)).is_ok());
}

#[test]
fn folder_grant_list_reports_views_and_the_default_store() {
    let rig = Rig::new();
    let made = rig.try_grant("/work/proj", "a1", &["discover", "read"], "session", None).unwrap();
    let listed = rig.ctx().grants_list();
    assert_eq!(listed.store, "not-held");
    assert_eq!(listed.grants.len(), 1);
    let view = &listed.grants[0];
    assert_eq!(view.id, made.grant.id);
    assert_eq!(view.label, "proj");
    assert_eq!(view.rights, vec!["discover", "read"]);
    assert_eq!(view.duration, "session");
    assert_eq!(view.at, AT);
}

// ---------------------------------------------------------------------------
// N17a, N17b: no lock across I/O
// ---------------------------------------------------------------------------

/// Forwards to the fake and records, at every call, whether either lock is held.
struct LockProbe<'a> {
    inner: &'a Fake,
    roots: &'a RootsLock,
    grants: &'a GrantsLock,
    /// `(roots held, grants held)` per call.
    seen: RefCell<Vec<(bool, bool)>>,
}

impl LockProbe<'_> {
    fn note(&self) {
        let roots = matches!(self.roots.try_lock(), Err(TryLockError::WouldBlock));
        let grants = matches!(self.grants.try_lock(), Err(TryLockError::WouldBlock));
        self.seen.borrow_mut().push((roots, grants));
    }
}

impl FolderFs for LockProbe<'_> {
    type Dir = <Fake as FolderFs>::Dir;
    type File = <Fake as FolderFs>::File;

    fn canonicalize(&self, path: &Path) -> io::Result<PathBuf> {
        self.note();
        self.inner.canonicalize(path)
    }
    fn lstat(&self, path: &Path) -> io::Result<Meta> {
        self.note();
        self.inner.lstat(path)
    }
    fn open_root(&self, canon: &Path) -> io::Result<Self::Dir> {
        self.note();
        self.inner.open_root(canon)
    }
    fn lstat_at(&self, dir: &Self::Dir, name: &OsStr) -> io::Result<Meta> {
        self.note();
        self.inner.lstat_at(dir, name)
    }
    fn open_dir_at(&self, dir: &Self::Dir, name: &OsStr) -> io::Result<Self::Dir> {
        self.note();
        self.inner.open_dir_at(dir, name)
    }
    fn open_file_at(&self, dir: &Self::Dir, name: &OsStr) -> io::Result<Self::File> {
        self.note();
        self.inner.open_file_at(dir, name)
    }
    fn dir_meta(&self, dir: &Self::Dir) -> io::Result<Meta> {
        self.note();
        self.inner.dir_meta(dir)
    }
    fn file_meta(&self, file: &Self::File) -> io::Result<Meta> {
        self.note();
        self.inner.file_meta(file)
    }
    fn final_path_dir(&self, dir: &Self::Dir) -> Option<io::Result<PathBuf>> {
        self.note();
        self.inner.final_path_dir(dir)
    }
    fn final_path_file(&self, file: &Self::File) -> Option<io::Result<PathBuf>> {
        self.note();
        self.inner.final_path_file(file)
    }
    fn list(&self, dir: &Self::Dir) -> io::Result<Vec<(OsString, Meta)>> {
        self.note();
        self.inner.list(dir)
    }
    fn read_into(&self, file: &mut Self::File, buf: &mut [u8]) -> io::Result<usize> {
        self.note();
        self.inner.read_into(file, buf)
    }
    fn dir_ident(&self, path: &Path) -> io::Result<DirIdent> {
        self.note();
        self.inner.dir_ident(path)
    }
    fn drive_type(&self, letter: u8) -> DriveType {
        self.note();
        self.inner.drive_type(letter)
    }
    fn net_view(&self) -> NetView {
        self.note();
        self.inner.net_view()
    }
    fn host_names(&self) -> Vec<String> {
        self.note();
        self.inner.host_names()
    }
    fn local_volumes(&self) -> io::Result<Vec<LocalVolume>> {
        self.note();
        self.inner.local_volumes()
    }
    fn grant_class(&self, canon: &Path) -> GrantClass {
        self.note();
        self.inner.grant_class(canon)
    }
}

#[test]
fn folder_grant_n17a_grant_root_check_runs_outside_both_locks() {
    let rig = Rig::new();
    let live = rig.live("/work/proj", &["discover", "read"], "session");
    let probe = LockProbe { inner: &rig.fake, roots: &rig.lock, grants: &rig.grants, seen: RefCell::new(Vec::new()) };
    let ctx = Ctx {
        fs: &probe,
        ops: &RealOps,
        lock: &rig.lock,
        grants: &rig.grants,
        roots_path: &rig.roots_path,
        env: &rig.env,
        policy: Policy { fold: false, mount_check: false },
        sync: SyncSource::Off,
    };
    assert!(ctx.check_root_at(&Addr::Handle(&live.handle)).is_ok());
    assert!(ctx.list_at(&Addr::Handle(&live.handle), "", 10).is_ok());
    assert!(ctx.grant_pick(Some(logical("/work/other")), NOW).is_ok());
    let seen = probe.seen.borrow();
    assert!(seen.len() > 10, "the probe saw the calls: {}", seen.len());
    assert!(seen.iter().all(|held| *held == (false, false)), "a lock was held across a file-system call");
}

#[test]
fn folder_grant_n17a_the_probe_sees_a_held_lock() {
    let rig = Rig::new();
    let probe = LockProbe { inner: &rig.fake, roots: &rig.lock, grants: &rig.grants, seen: RefCell::new(Vec::new()) };
    {
        let _grants = rig.grants.lock().unwrap();
        probe.note();
    }
    {
        let _roots = rig.lock.lock().unwrap();
        probe.note();
    }
    probe.note();
    assert_eq!(*probe.seen.borrow(), vec![(false, true), (true, false), (false, false)]);
}

/// The real file operations, recording whether `GrantsLock` is held at each one.
struct GrantsProbe<'a> {
    grants: &'a GrantsLock,
    seen: RefCell<Vec<(&'static str, bool)>>,
}

impl GrantsProbe<'_> {
    fn note(&self, op: &'static str) {
        let held = matches!(self.grants.try_lock(), Err(TryLockError::WouldBlock));
        self.seen.borrow_mut().push((op, held));
    }
}

impl FileOps for GrantsProbe<'_> {
    fn create_synced(&self, temp: &Path, bytes: &[u8]) -> io::Result<()> {
        self.note("create_synced");
        RealOps.create_synced(temp, bytes)
    }
    fn create_empty(&self, temp: &Path) -> io::Result<()> {
        self.note("create_empty");
        RealOps.create_empty(temp)
    }
    fn append(&self, temp: &Path, offset: u64, bytes: &[u8]) -> io::Result<()> {
        self.note("append");
        RealOps.append(temp, offset, bytes)
    }
    fn sync_file(&self, path: &Path) -> io::Result<()> {
        self.note("sync_file");
        RealOps.sync_file(path)
    }
    fn rename(&self, from: &Path, to: &Path) -> io::Result<()> {
        self.note("rename");
        RealOps.rename(from, to)
    }
    fn rename_open(&self, file: &fs::File, from: &Path, to: &Path) -> io::Result<()> {
        self.note("rename_open");
        RealOps.rename_open(file, from, to)
    }
    fn sync_dir(&self, dir: &Path) -> io::Result<()> {
        self.note("sync_dir");
        RealOps.sync_dir(dir)
    }
    fn remove(&self, path: &Path) -> io::Result<()> {
        self.note("remove");
        RealOps.remove(path)
    }
    fn sleep_ms(&self, ms: u64) {
        RealOps.sleep_ms(ms)
    }
    fn temp_name(&self) -> String {
        RealOps.temp_name()
    }
    fn create_dir_all(&self, dir: &Path) -> io::Result<()> {
        self.note("create_dir_all");
        fs::create_dir_all(dir)
    }
}

#[test]
fn folder_grant_n17b_workspace_pick_writes_roots_without_grants_lock() {
    let rig = Rig::new();
    let probe = GrantsProbe { grants: &rig.grants, seen: RefCell::new(Vec::new()) };
    let ctx = Ctx {
        fs: &rig.fake,
        ops: &probe,
        lock: &rig.lock,
        grants: &rig.grants,
        roots_path: &rig.roots_path,
        env: &rig.env,
        policy: Policy { fold: false, mount_check: false },
        sync: SyncSource::Off,
    };
    assert!(matches!(ctx.pick(Some(logical("/work/proj")), AT), Ok(PickReply::Picked { kept: true, .. })));
    let seen = probe.seen.borrow();
    // The durable write commits by a rename of the staged file over the roots file.
    assert!(seen.iter().any(|(op, _)| matches!(*op, "rename" | "rename_open")), "the roots write happened: {seen:?}");
    assert!(seen.iter().all(|(_, held)| !held), "GrantsLock was held during {seen:?}");
}

// ---------------------------------------------------------------------------
// N18a, N20, N21, N23: root check, platform gate, undo, foreign runs
// ---------------------------------------------------------------------------

#[test]
fn folder_grant_n18a_grant_path_checks_its_root_every_call() {
    let rig = Rig::new();
    let live = rig.live("/work/proj", &["discover", "read"], "session");
    assert_eq!(rig.list(&live.handle), Ok(()));
    rig.fake.remove("/work/proj");
    assert_eq!(rig.list(&live.handle), Err(Code::RootMissing));
    assert_eq!(rig.ctx().check_root_at(&Addr::Handle(&live.handle)).err(), Some(Code::RootMissing));
    rig.fake.dir("/work/proj");
    assert_eq!(rig.list(&live.handle), Ok(()));
}

#[test]
fn folder_grant_n20_handle_calls_are_folder_unsupported_off_desktop() {
    let hash = sha_abc();
    let unsupported = Some("folder-unsupported".to_owned());
    let root = || Some(root_text());
    let handle = || Some(FORGED.to_owned());
    // A well-formed call: a header whose size matches the body, so the only difference
    // between the gate answering first and the shape answering first is the code.
    for (root, handle) in [(None, handle()), (root(), handle())] {
        let args = WriteArgs { root: root.clone(), handle: handle.clone(), ..write_args(FORGED, "a.txt", 1) };
        let header = serde_json::to_string(&args).unwrap();
        let body = InvokeBody::Raw(b"abc".to_vec());
        assert_eq!(prepare_write(false, Some(&header), &body).err(), unsupported, "write {root:?}");
        let margs = MoveArgs { root: root.clone(), handle: handle.clone(), ..mv_args(FORGED, "a", "b", &hash, 2) };
        assert_eq!(prepare_args(false, "folder_move", margs).err(), unsupported, "move {root:?}");
        let dargs = DeleteArgs { root: root.clone(), handle: handle.clone(), ..del_args(FORGED, "a", &hash, 3) };
        assert_eq!(prepare_args(false, "folder_delete", dargs).err(), unsupported, "delete {root:?}");
        let rargs = RemoveTempArgs { root: root.clone(), handle: handle.clone(), ..rt_args(FORGED, 4) };
        assert_eq!(prepare_args(false, "folder_remove_temp", rargs).err(), unsupported, "remove_temp {root:?}");
    }
    // On desktop the same both-present call reaches the shape check.
    let args = WriteArgs { root: root(), handle: handle(), ..write_args(FORGED, "a.txt", 1) };
    let header = serde_json::to_string(&args).unwrap();
    let body = InvokeBody::Raw(b"abc".to_vec());
    assert_eq!(prepare_write(true, Some(&header), &body).err(), Some("invalid".to_owned()));
}

#[test]
fn folder_grant_n21_undo_handle_skips_right_check_and_budget() {
    let rig = Rig::new();
    // No write right at all: the undo handle writes anyway.
    let bare = rig.live("/work/proj", &["discover", "read"], "once");
    let undo = rig.open_grants(&[&bare.grant], true);
    let undo_handle = undo.handles[0].handle.clone();
    let ctx = rig.ctx();
    assert!(ctx.write(&write_args(&undo_handle, "a.txt", 1), b"abc").is_ok());
    assert!(ctx.write(&write_args(&undo_handle, "b.txt", 2), b"abc").is_ok(), "no budget on an undo handle");
    assert_eq!(rig.grant_count(), 1, "an undo mutation never consumes the grant");
    // A Once grant with the right: the undo mutation leaves its budget free.
    let owner = rig.live("/work/other", &["discover", "read", "create"], "once");
    let undo = rig.open_grants(&[&owner.grant], true);
    assert!(ctx.write(&write_args(&undo.handles[0].handle, "a.txt", 3), b"abc").is_ok());
    assert!(ctx.write(&write_args(&owner.handle, "b.txt", 4), b"abc").is_ok(), "the owner's one mutation is still there");
    assert_eq!(ctx.write(&write_args(&owner.handle, "c.txt", 5), b"abc").err(), Some(Code::GrantExpired));
}

#[test]
fn folder_grant_n21_undo_run_takes_one_grant() {
    let rig = Rig::new();
    let one = rig.try_grant("/work/proj", "a1", &["discover"], "session", None).unwrap();
    let two = rig.try_grant("/work/other", "a1", &["discover"], "session", None).unwrap();
    let ctx = rig.ctx();
    let a1 = sub("assistant", "a1");
    assert_eq!(ctx.run_open(&a1, &[], true).err(), Some(Code::Invalid));
    assert_eq!(ctx.run_open(&a1, &[one.grant.id.clone(), two.grant.id.clone()], true).err(), Some(Code::Invalid));
    assert_eq!(ctx.run_open(&a1, &[one.grant.id], true).expect("one grant opens").handles.len(), 1);
}

#[test]
fn folder_grant_n21_grant_create_into_undo_run_is_bad_handle() {
    let rig = Rig::new();
    let owner = rig.try_grant("/work/proj", "a1", &["discover"], "session", None).unwrap();
    let undo = rig.open_grants(&[&owner.grant.id], true);
    let claim = rig.claim("/work/other");
    for duration in ["session", "once"] {
        assert_eq!(
            rig.try_create(&claim, "a1", &["discover"], duration, Some(&undo.run)).err(),
            Some(Code::BadHandle),
            "{duration}"
        );
    }
    assert_eq!(rig.grant_count(), 1);
    // The refused claim is still good for an ordinary run.
    let run = rig.open_run();
    assert!(rig.try_create(&claim, "a1", &["discover"], "session", Some(&run)).is_ok());
}

#[test]
fn folder_grant_n23_run_open_refuses_once_grant_of_another_run() {
    let rig = Rig::new();
    let owner = rig.live("/work/proj", &["discover"], "once");
    let second = rig.open_grants(&[&owner.grant], false);
    assert!(second.handles.is_empty());
    assert_eq!(second.refused.len(), 1);
    assert_eq!((second.refused[0].grant.as_str(), second.refused[0].code), (owner.grant.as_str(), "bad-handle"));
    assert_eq!(rig.list(&owner.handle), Ok(()), "the owner's handle is untouched");
}

#[test]
fn folder_grant_n23_grant_create_refuses_run_of_another_subject() {
    let rig = Rig::new();
    let foreign = rig.open_run_for("a2");
    let claim = rig.claim("/work/proj");
    assert_eq!(rig.try_create(&claim, "a1", &["discover"], "session", Some(&foreign)).err(), Some(Code::BadHandle));
    assert_eq!(rig.try_create(&claim, "a1", &["discover"], "once", Some(&foreign)).err(), Some(Code::BadHandle));
    assert_eq!(rig.grant_count(), 0);
    assert!(rig.try_create(&claim, "a2", &["discover"], "session", Some(&foreign)).is_ok());
}

// ---------------------------------------------------------------------------
// N28: the grant class
// ---------------------------------------------------------------------------

#[test]
fn folder_grant_n28f_grant_pick_refuses_non_local_class() {
    let rig = Rig::new();
    rig.fake.set_unusable("/work/proj");
    assert_eq!(rig.ctx().grant_pick(Some(logical("/work/proj")), NOW).err(), Some(Code::Unusable));
    assert_eq!(rig.ctx().grant_pick(Some(logical("/work/proj/sub")), NOW).err(), Some(Code::Unusable));
    // A folder of the local class still gets its claim.
    assert!(rig.ctx().grant_pick(Some(logical("/work/other")), NOW).is_ok());
    // A cancelled dialog is not a claim.
    assert_eq!(rig.ctx().grant_pick(None, NOW).ok(), Some(GrantPickReply::Cancelled { cancelled: true }));
}

#[test]
fn folder_grant_n28a_classify_canon_windows_drive_types() {
    if !cfg!(windows) {
        return skipped("folder_grant_n28a_classify_canon_windows_drive_types", "Windows path syntax");
    }
    let by = |canon: &str, drive: DriveType| classify_canon(Path::new(canon), move |_| drive);
    for drive in [DriveType::Fixed, DriveType::Removable, DriveType::CdRom, DriveType::RamDisk] {
        assert_eq!(by(r"\\?\C:\x", drive), GrantClass::Local, "{drive:?}");
    }
    assert_eq!(by(r"\\?\C:\x", DriveType::Remote), GrantClass::Network);
    for drive in [DriveType::Unknown, DriveType::NoRoot] {
        assert_eq!(by(r"\\?\C:\x", drive), GrantClass::Unusable, "{drive:?}");
    }
    // A verbatim UNC path is Network whatever the drive closure says; the other forms
    // are Unusable.
    assert_eq!(by(r"\\?\UNC\s\h\x", DriveType::Fixed), GrantClass::Network);
    for canon in [r"\\?\Volume{01234567-89ab-cdef-0123-456789abcdef}\x", r"C:\x", r"\\s\h\x", r"\\.\C:\x"] {
        assert_eq!(by(canon, DriveType::Fixed), GrantClass::Unusable, "{canon}");
    }
    // The letter reaches the closure in upper case.
    let seen = std::cell::Cell::new(0u8);
    let _ = classify_canon(Path::new(r"\\?\d:\x"), |letter| {
        seen.set(letter);
        DriveType::Fixed
    });
    assert_eq!(seen.get(), b'D');
}

#[test]
fn folder_grant_n28u_classify_canon_unix_is_local() {
    if cfg!(windows) {
        return skipped("folder_grant_n28u_classify_canon_unix_is_local", "Unix path rule");
    }
    for canon in ["/home/u/proj", "/mnt/nfs/share/x", "/media/usb/x"] {
        assert_eq!(classify_canon(Path::new(canon), |_| DriveType::Unknown), GrantClass::Local, "{canon}");
    }
    let temp = fs::canonicalize(std::env::temp_dir()).expect("the temp directory canonicalizes");
    assert_eq!(RealFs.grant_class(&temp), GrantClass::Local);
}

// ---------------------------------------------------------------------------
// N12b: Windows real rows (8.3 names and junctions)
// ---------------------------------------------------------------------------

#[test]
fn folder_grant_n12b_overlap_real_8dot3_and_junction() {
    #[cfg(windows)]
    windows_real::overlap_real_8dot3_and_junction();
    #[cfg(not(windows))]
    skipped("folder_grant_n12b_overlap_real_8dot3_and_junction", "Windows 8.3 names and junctions");
}

#[cfg(windows)]
mod windows_real {
    use std::os::windows::ffi::{OsStrExt, OsStringExt};
    use std::process::Command;

    use super::*;

    /// The 8.3 name of an existing path, or `None` when the call fails.
    fn short_name(path: &Path) -> Option<PathBuf> {
        #[link(name = "kernel32")]
        extern "system" {
            fn GetShortPathNameW(long: *const u16, short: *mut u16, len: u32) -> u32;
        }

        let wide: Vec<u16> = path.as_os_str().encode_wide().chain(Some(0)).collect();
        let mut buffer = vec![0u16; 1024];
        // SAFETY: `wide` is NUL terminated and `buffer` holds `len` units.
        let written = unsafe { GetShortPathNameW(wide.as_ptr(), buffer.as_mut_ptr(), buffer.len() as u32) };
        if written == 0 || written as usize >= buffer.len() {
            return None;
        }
        buffer.truncate(written as usize);
        Some(PathBuf::from(OsString::from_wide(&buffer)))
    }

    fn junction(link: &Path, target: &Path) -> bool {
        Command::new("cmd")
            .args(["/C", "mklink", "/J"])
            .arg(link)
            .arg(target)
            .output()
            .map(|o| o.status.success())
            .unwrap_or(false)
    }

    fn create_over(ctx: &Ctx<'_, RealFs, RealOps>, spelling: &Path) -> FResult<CreateReply> {
        let claim = match ctx.grant_pick(Some(spelling.to_path_buf()), NOW)? {
            GrantPickReply::Picked { claim, .. } => claim,
            other => panic!("{other:?}"),
        };
        let args = CreateArgs {
            claim,
            subject: sub("assistant", "a1"),
            rights: strs(&["discover"]),
            duration: "session".into(),
            run: None,
            name: None,
            auto: None,
        };
        ctx.grant_create(&args, NOW)
    }

    pub(super) fn overlap_real_8dot3_and_junction() {
        const ROW: &str = "folder_grant_n12b_overlap_real_8dot3_and_junction";
        let state = Scratch(std::env::temp_dir().join(format!("risu-folder-grants-{}", uuid::Uuid::new_v4().simple())));
        let base = Scratch(std::env::temp_dir().join(format!("risu-folder-grants-{}", uuid::Uuid::new_v4().simple())));
        fs::create_dir_all(&state.0).unwrap();
        fs::create_dir_all(base.0.join("proj")).unwrap();
        let canon = fs::canonicalize(base.0.join("proj")).unwrap();
        let roots_path = roots_file_path(&state.0.join("local"));
        let env: EnvInput = Ok(RawEnv {
            app_data: state.0.join("roaming"),
            app_local_data: state.0.join("local"),
            home: state.0.join("no-home"),
        });
        let lock = new_roots();
        let grants = new_state();
        let ctx = Ctx {
            fs: &RealFs,
            ops: &RealOps,
            lock: &lock,
            grants: &grants,
            roots_path: &roots_path,
            env: &env,
            policy: Policy::host(),
            sync: SyncSource::Off,
        };
        // A canonical temp path is a verbatim disk path unless the temp directory is remote.
        if RealFs.grant_class(&canon) != GrantClass::Local {
            return skipped(ROW, "the temp directory is not on a verbatim disk path");
        }
        assert_eq!(classify_canon(&canon, |letter| RealFs.drive_type(letter)), GrantClass::Local);
        let alias = short_name(&base.0.join("proj")).filter(|short| *short != base.0.join("proj"));
        let link = base.0.join("lnk");
        let linked = junction(&link, &base.0.join("proj"));
        if alias.is_none() {
            skipped(ROW, "no 8.3 names on this volume (junction part still runs)");
        }
        if !linked {
            skipped(ROW, "junction creation failed (8.3 part still runs)");
        }

        // A grant, then a workspace pick through each spelling of the same folder.
        create_over(&ctx, &canon).expect("the grant is created");
        let mut spellings: Vec<PathBuf> = Vec::new();
        spellings.extend(alias.clone());
        if linked {
            spellings.push(link.clone());
        }
        for spelling in &spellings {
            assert_eq!(ctx.pick(Some(spelling.clone()), AT).err(), Some(Code::Overlap), "{spelling:?}");
        }

        // A workspace, then a grant through each spelling.
        // The default store is not held: `io`, with the memory set empty all the same.
        assert_eq!(ctx.grants_revoke_all().err(), Some(Code::Io));
        assert!(ctx.pick(Some(canon.clone()), AT).is_ok());
        for spelling in &spellings {
            assert_eq!(create_over(&ctx, spelling).err(), Some(Code::Overlap), "{spelling:?}");
        }
        assert_eq!(ctx.grants_list().grants.len(), 0);
        if linked {
            let _ = fs::remove_dir(&link);
        }
    }

    /// The pick of a scratch folder through `\\localhost\<drive>$\...`: the canonical
    /// text is `\\?\UNC\localhost\...` and no rule of the base reads it as this PC.
    pub(super) fn workspace_pick_refuses_loopback_unc_spelling() -> Option<Option<Code>> {
        const ROW: &str = "folder_rr4_workspace_pick_refuses_loopback_unc_spelling";
        let state = Scratch(std::env::temp_dir().join(format!("risu-folder-grants-{}", uuid::Uuid::new_v4().simple())));
        let base = Scratch(std::env::temp_dir().join(format!("risu-folder-grants-{}", uuid::Uuid::new_v4().simple())));
        fs::create_dir_all(&state.0).unwrap();
        fs::create_dir_all(base.0.join("proj")).unwrap();
        let canon = fs::canonicalize(base.0.join("proj")).unwrap();
        let text = canon.to_string_lossy().into_owned();
        let Some(rest) = text.strip_prefix(r"\\?\") else {
            skipped(ROW, "the temp directory is not a verbatim path");
            return None;
        };
        let mut parts = rest.splitn(2, ':');
        let (Some(drive), Some(tail)) = (parts.next(), parts.next()) else {
            skipped(ROW, "the temp directory is not on a drive letter");
            return None;
        };
        let spelling = PathBuf::from(format!(r"\\localhost\{drive}${tail}"));
        match fs::canonicalize(&spelling) {
            Ok(canonical) if canonical.to_string_lossy().starts_with(r"\\?\UNC\") => {}
            _ => {
                skipped(ROW, r"\\localhost\<drive>$ does not canonicalize on this PC");
                return None;
            }
        }
        let roots_path = roots_file_path(&state.0.join("local"));
        let env: EnvInput = Ok(RawEnv {
            app_data: state.0.join("roaming"),
            app_local_data: state.0.join("local"),
            home: state.0.join("no-home"),
        });
        let lock = new_roots();
        let grants = new_state();
        let ctx = Ctx {
            fs: &RealFs,
            ops: &RealOps,
            lock: &lock,
            grants: &grants,
            roots_path: &roots_path,
            env: &env,
            policy: Policy::host(),
            sync: SyncSource::Off,
        };
        Some(ctx.pick(Some(spelling), AT).err())
    }
}

#[test]
fn folder_rr4_workspace_pick_refuses_loopback_unc_spelling() {
    #[cfg(windows)]
    {
        if let Some(outcome) = windows_real::workspace_pick_refuses_loopback_unc_spelling() {
            assert_eq!(outcome, Some(Code::ThisPc), "the pick of a loopback spelling of this PC is refused as this-pc");
        }
    }
    #[cfg(not(windows))]
    skipped("folder_rr4_workspace_pick_refuses_loopback_unc_spelling", "Windows UNC paths");
}

// ---------------------------------------------------------------------------
// Identity (D1-1b): chains, aliases, the protected-root bonus, run-open revalidation
// ---------------------------------------------------------------------------

/// The identity the fake answers for `path` with no override, as a `set_ident` value.
fn ident_at(rig: &Rig, path: &str) -> (u64, Option<u128>) {
    let (vol, file) = rig.fake.natural_ident(path);
    (vol, Some(file))
}

/// `alias` is a directory the fake reports with the identity of `of`: a second name of
/// the same folder.
fn alias_of(rig: &Rig, alias: &str, of: &str) {
    rig.fake.dir(alias);
    rig.fake.set_ident(alias, Some(ident_at(rig, of)));
}

fn state_of(rig: &Rig, id: &str) -> GrantState {
    rig.ctx().grants_list().grants.into_iter().find(|grant| grant.id == id).expect("the grant exists").state
}

#[test]
fn folder_grant_i3_chain_stops_at_64_and_at_first_unreadable() {
    let fake = Fake::new(FinalMode::Some);
    let deep: String = (0..70).map(|n| format!("/d{n}")).collect();
    fake.dir(&deep);
    assert_eq!(chain(&fake, &logical(&deep)).len(), CHAIN_MAX);
    fake.dir("/a/b/c/d/e");
    fake.set_ident("/a/b/c", None);
    assert_eq!(chain(&fake, &logical("/a/b/c/d/e")).len(), 2, "e and d, then the unreadable c ends the chain");
    assert!(chain(&fake, &logical("/nowhere")).is_empty());
}

#[test]
fn folder_grant_n28f_network_grant_candidate_is_allowed() {
    let rig = Rig::new();
    rig.fake.dir("/nas/s/a");
    rig.fake.set_network("/nas/s");
    assert!(rig.ctx().grant_pick(Some(logical("/nas/s/a")), NOW).is_ok());
    assert!(rig.ctx().grant_pick(Some(logical("/work/other")), NOW).is_ok());
    // A workspace pick of a network folder on the only share stays allowed.
    assert!(matches!(rig.ctx().pick(Some(logical("/nas/s/a")), AT), Ok(PickReply::Picked { .. })));
}

#[test]
fn folder_grant_remember_without_volume_identity_refused() {
    let rig = Rig::new();
    rig.fake.set_ident("/work/proj", None);
    assert_eq!(rig.ctx().grant_pick(Some(logical("/work/proj")), NOW).err(), Some(Code::Unusable));
    assert!(rig.ctx().grant_pick(Some(logical("/work/other")), NOW).is_ok());
}

#[test]
fn folder_grant_n12a_overlap_by_identity_alias() {
    // Equal and inside: the candidate's own identity or an ancestor's is the grant root's.
    let rig = Rig::new();
    rig.try_grant("/work/proj", "a2", &["discover"], "session", None).expect("the grant is created");
    alias_of(&rig, "/work/alias", "/work/proj");
    rig.fake.dir("/work/alias/x");
    for dir in ["/work/alias", "/work/alias/x"] {
        let claim = rig.claim(dir);
        assert_eq!(rig.try_create(&claim, "a1", &["discover"], "session", None).err(), Some(Code::Overlap), "{dir}");
    }
    // Around: the candidate's identity is in the grant root's chain, kept in memory.
    let around = Rig::new();
    around.try_grant("/work/proj/sub", "a2", &["discover"], "session", None).expect("the grant is created");
    alias_of(&around, "/work/alias", "/work/proj");
    let claim = around.claim("/work/alias");
    assert_eq!(around.try_create(&claim, "a1", &["discover"], "session", None).err(), Some(Code::Overlap));
    assert_eq!(around.grant_count(), 1);
}

#[test]
fn folder_grant_workspace_pick_identity_alias_of_grant_refused() {
    let rig = Rig::new();
    rig.try_grant("/work/proj", "a2", &["discover"], "session", None).expect("the grant is created");
    alias_of(&rig, "/work/alias", "/work/proj");
    rig.fake.dir("/work/alias/x");
    assert_eq!(pick_code(&rig.ctx(), "/work/alias"), Some(Code::Overlap));
    assert_eq!(pick_code(&rig.ctx(), "/work/alias/x"), Some(Code::Overlap));
    let around = Rig::new();
    around.try_grant("/work/proj/sub", "a2", &["discover"], "session", None).expect("the grant is created");
    alias_of(&around, "/work/alias", "/work/proj");
    assert_eq!(pick_code(&around.ctx(), "/work/alias"), Some(Code::Overlap));
}

#[test]
fn folder_grant_n27a_identity_mismatch_with_disjoint_paths_is_allowed() {
    let rig = Rig::new();
    rig.try_grant("/work/proj", "a2", &["discover"], "session", None).expect("the first grant");
    rig.try_grant("/work/other", "a1", &["discover"], "session", None).expect("a disjoint folder is allowed");
    assert_eq!(pick_code(&rig.ctx(), "/work/c1"), None);
}

#[test]
fn folder_grant_n27e_path_hit_with_different_idents_is_overlap() {
    let rig = Rig::new();
    rig.try_grant("/work/proj", "a2", &["discover"], "session", None).expect("the grant is created");
    rig.fake.set_ident("/work/proj/sub", Some((9, Some(9))));
    let claim = rig.claim("/work/proj/sub");
    assert_eq!(rig.try_create(&claim, "a1", &["discover"], "session", None).err(), Some(Code::Overlap));
    assert_eq!(pick_code(&rig.ctx(), "/work/proj/sub"), Some(Code::Overlap));
}

#[test]
fn folder_grant_n27n_disjoint_paths_same_vol_without_file_ids_allowed() {
    let rig = Rig::new();
    rig.fake.set_ident("/work/proj", Some((1, None)));
    rig.fake.set_ident("/work/other", Some((1, None)));
    rig.try_grant("/work/proj", "a2", &["discover"], "session", None).expect("the first grant");
    rig.try_grant("/work/other", "a1", &["discover"], "session", None).expect("two missing file ids are no overlap");
    assert_eq!(pick_code(&rig.ctx(), "/work/c1"), None);
}

#[test]
fn folder_grant_n26b_local_alias_of_home_by_identity_is_profile_root() {
    let rig = Rig::new();
    alias_of(&rig, "/work/homealias", "/home/u");
    assert_eq!(rig.ctx().grant_pick(Some(logical("/work/homealias")), NOW).err(), Some(Code::ProfileRoot));
    assert_eq!(pick_code(&rig.ctx(), "/work/homealias"), Some(Code::ProfileRoot));
    // Run open: the folder is unchanged, but the profile root now has its identity.
    let made = rig.try_grant("/work/other", "a1", &["discover"], "session", None).expect("the grant is created");
    rig.fake.set_ident("/home/u", Some(ident_at(&rig, "/work/other")));
    let opened = rig.open_grants(&[&made.grant.id], false);
    assert!(opened.handles.is_empty());
    assert_eq!(opened.refused[0].code, "profile-root");
    assert_eq!(state_of(&rig, &made.grant.id), GrantState::Protected);
}

#[test]
fn folder_grant_n26b_app_data_alias_inside_and_around_is_app_data() {
    let rig = Rig::new();
    alias_of(&rig, "/work/inside", "/appdata/risu");
    rig.fake.dir("/work/inside/x");
    alias_of(&rig, "/work/around", "/appdata");
    for dir in ["/work/inside", "/work/inside/x", "/work/around"] {
        assert_eq!(rig.ctx().grant_pick(Some(logical(dir)), NOW).err(), Some(Code::AppData), "grant pick {dir}");
        assert_eq!(pick_code(&rig.ctx(), dir), Some(Code::AppData), "workspace pick {dir}");
    }
    let made = rig.try_grant("/work/other", "a1", &["discover"], "session", None).expect("the grant is created");
    rig.fake.set_ident("/appdata/risu", Some(ident_at(&rig, "/work/other")));
    let opened = rig.open_grants(&[&made.grant.id], false);
    assert!(opened.handles.is_empty());
    assert_eq!(opened.refused[0].code, "app-data");
    assert_eq!(state_of(&rig, &made.grant.id), GrantState::Protected);
}

#[test]
fn folder_grant_n26b_missing_app_data_uses_deepest_existing_ancestor() {
    let mut rig = Rig::new();
    rig.env = Ok(RawEnv {
        app_data: logical("/work/gone/risu"),
        app_local_data: logical("/work/gone/risu"),
        home: logical("/home/u"),
    });
    // A missing application directory refuses nothing else.
    assert!(rig.ctx().grant_pick(Some(logical("/work/proj")), NOW).is_ok());
    assert!(rig.ctx().grant_pick(Some(logical("/work/c1")), NOW).is_ok());
    // A folder around it (its deepest existing ancestor by identity) is refused.
    alias_of(&rig, "/elsewhere", "/work");
    assert_eq!(rig.ctx().grant_pick(Some(logical("/elsewhere")), NOW).err(), Some(Code::AppData));
    assert_eq!(pick_code(&rig.ctx(), "/elsewhere"), Some(Code::AppData));
}

#[test]
fn folder_grant_n26b_unreadable_env_ident_refuses_grant_pick_and_run_open() {
    let rig = Rig::new();
    let made = rig.try_grant("/work/proj", "a1", &["discover"], "session", None).expect("the grant is created");
    rig.fake.set_ident("/home/u", None);
    assert_eq!(rig.ctx().grant_pick(Some(logical("/work/other")), NOW).err(), Some(Code::Unusable));
    let opened = rig.open_grants(&[&made.grant.id], false);
    assert!(opened.handles.is_empty());
    assert_eq!(opened.refused[0].code, "unusable");
    assert_eq!(state_of(&rig, &made.grant.id), GrantState::Unverifiable);
}

#[test]
fn folder_grant_n26b_unreadable_env_ident_skips_bonus_at_workspace_pick() {
    let rig = Rig::new();
    rig.fake.set_ident("/home/u", None);
    rig.fake.set_ident("/appdata/risu", None);
    assert!(matches!(rig.ctx().pick(Some(logical("/work/proj")), AT), Ok(PickReply::Picked { .. })));
}

#[test]
fn folder_grant_n26b_unreadable_candidate_ident_skips_bonus_at_workspace_pick() {
    let rig = Rig::new();
    rig.fake.set_ident("/work/proj", None);
    assert!(matches!(rig.ctx().pick(Some(logical("/work/proj")), AT), Ok(PickReply::Picked { .. })));
    assert_eq!(rig.ctx().grant_pick(Some(logical("/work/proj")), NOW).err(), Some(Code::Unusable));
}

#[test]
fn folder_grant_n10a_missing_root_grant_mints_no_handle() {
    let rig = Rig::new();
    let live = rig.live("/work/proj", &["discover"], "session");
    rig.fake.remove("/work/proj");
    let opened = rig.open_grants(&[&live.grant], false);
    assert!(opened.handles.is_empty());
    assert_eq!(opened.refused[0].code, "root-missing");
    assert_eq!(state_of(&rig, &live.grant), GrantState::RootMissing);
}

#[test]
fn folder_grant_n10a_identity_changed_grant_refused_at_open() {
    let rig = Rig::new();
    let live = rig.live("/work/proj", &["discover"], "session");
    rig.fake.remove("/work/proj");
    rig.fake.dir("/work/proj");
    let opened = rig.open_grants(&[&live.grant], false);
    assert!(opened.handles.is_empty());
    assert_eq!(opened.refused[0].code, "identity-changed");
    assert_eq!(state_of(&rig, &live.grant), GrantState::IdentityChanged);
}

#[test]
fn folder_grant_n10b_revalidation_identity_rules() {
    // A different volume serial.
    let rig = Rig::new();
    let made = rig.try_grant("/work/proj", "a1", &["discover"], "session", None).unwrap();
    let (_, file) = ident_at(&rig, "/work/proj");
    rig.fake.set_ident("/work/proj", Some((77, file)));
    assert_eq!(rig.open_grants(&[&made.grant.id], false).refused[0].code, "identity-changed");

    // A stored file id that is now absent.
    let rig = Rig::new();
    let made = rig.try_grant("/work/proj", "a1", &["discover"], "session", None).unwrap();
    let (vol, _) = ident_at(&rig, "/work/proj");
    rig.fake.set_ident("/work/proj", Some((vol, None)));
    assert_eq!(rig.open_grants(&[&made.grant.id], false).refused[0].code, "identity-changed");

    // No stored file id and an equal volume: honoured, whatever the file id now is.
    let rig = Rig::new();
    let (vol, file) = ident_at(&rig, "/work/proj");
    rig.fake.set_ident("/work/proj", Some((vol, None)));
    let made = rig.try_grant("/work/proj", "a1", &["discover"], "session", None).unwrap();
    assert_eq!(rig.open_grants(&[&made.grant.id], false).handles.len(), 1);
    rig.fake.set_ident("/work/proj", Some((vol, file)));
    assert_eq!(rig.open_grants(&[&made.grant.id], false).handles.len(), 1);

    // An identity that cannot be read now.
    let rig = Rig::new();
    let made = rig.try_grant("/work/proj", "a1", &["discover"], "session", None).unwrap();
    rig.fake.set_ident("/work/proj", None);
    let opened = rig.open_grants(&[&made.grant.id], false);
    assert_eq!(opened.refused[0].code, "unverifiable");
    assert_eq!(state_of(&rig, &made.grant.id), GrantState::Unverifiable);

    // A grant with no stored identity at all is never honoured.
    let rig = Rig::new();
    let made = rig.try_grant("/work/proj", "a1", &["discover"], "session", None).unwrap();
    lock_grants(&rig.grants).grants.get_mut(&made.grant.id).unwrap().ident = None;
    assert_eq!(rig.open_grants(&[&made.grant.id], false).refused[0].code, "unverifiable");
}

#[test]
fn folder_grant_n10b_check_root_unusable_refused_with_unusable_state_unverifiable() {
    let mut rig = Rig::new();
    let made = rig.try_grant("/work/proj", "a1", &["discover"], "session", None).unwrap();
    rig.env = Err(Code::Unusable);
    let opened = rig.open_grants(&[&made.grant.id], false);
    assert!(opened.handles.is_empty());
    assert_eq!(opened.refused[0].code, "unusable");
    assert_eq!(state_of(&rig, &made.grant.id), GrantState::Unverifiable);
}

#[test]
fn folder_grant_n10c_revalidation_rev_moved_is_grant_expired() {
    let rig = Rig::new();
    let live = rig.live("/work/proj", &["discover"], "session");
    let pause = rig.fake.pause_before("dir_ident");
    std::thread::scope(|scope| {
        let open = scope.spawn(|| rig.open_grants(&[&live.grant], false));
        pause.wait_reached();
        // Between the snapshot and the record: the folder changes and the grant narrows.
        rig.fake.set_ident("/work/proj", Some((9, Some(9))));
        rig.ctx().grant_narrow(&live.grant, &strs(&["discover"])).expect("the narrow passes");
        pause.release();
        let opened = open.join().expect("the open finishes");
        assert!(opened.handles.is_empty());
        assert_eq!(opened.refused[0].code, "grant-expired");
    });
    assert_eq!(state_of(&rig, &live.grant), GrantState::Ok, "a moved revision records no state");
}

#[test]
fn folder_grant_n10c_successful_revalidation_stores_chain() {
    let rig = Rig::new();
    let made = rig.try_grant("/work/proj", "a1", &["discover"], "session", None).unwrap();
    lock_grants(&rig.grants).grants.get_mut(&made.grant.id).unwrap().chain = None;
    assert_eq!(rig.open_grants(&[&made.grant.id], false).handles.len(), 1);
    let stored = lock_grants(&rig.grants).grants.get(&made.grant.id).unwrap().chain.clone();
    assert_eq!(stored.map(|chain| chain.len()), Some(3), "proj, work and the root");
}

#[test]
fn folder_grant_n10e_run_open_reads_env_idents_once() {
    let rig = Rig::new();
    let ids: Vec<String> = ["/work/c1", "/work/c2", "/work/c3"]
        .iter()
        .map(|dir| rig.try_grant(dir, "a1", &["discover"], "session", None).unwrap().grant.id)
        .collect();
    rig.fake.clear_ident_reads();
    let refs: Vec<&str> = ids.iter().map(String::as_str).collect();
    assert_eq!(rig.open_grants(&refs, false).handles.len(), 3);
    let home = logical("/home/u");
    let reads = rig.fake.ident_reads();
    assert_eq!(reads.iter().filter(|path| **path == home).count(), 1, "{reads:?}");
}

#[test]
fn folder_grant_n17_run_open_reads_only_listed_grant_roots() {
    let rig = Rig::new();
    let one = rig.try_grant("/work/c1", "a1", &["discover"], "session", None).unwrap();
    rig.try_grant("/work/c2", "a1", &["discover"], "session", None).unwrap();
    rig.fake.clear_ident_reads();
    assert_eq!(rig.open_grants(&[&one.grant.id], false).handles.len(), 1);
    assert!(!rig.fake.ident_reads().contains(&logical("/work/c2")));
}

#[test]
fn folder_grant_n17_pick_reads_existing_root_only_inside_chain_of_c() {
    let rig = Rig::new();
    rig.try_grant("/work/proj", "a2", &["discover"], "session", None).unwrap();
    assert!(matches!(rig.ctx().pick(Some(logical("/work/other")), AT), Ok(PickReply::Picked { .. })));
    rig.fake.clear_ident_reads();
    assert!(rig.ctx().grant_pick(Some(logical("/work/proj/sub")), NOW).is_ok());
    assert_eq!(pick_code(&rig.ctx(), "/work/proj/sub"), Some(Code::Overlap));
    let allowed: Vec<PathBuf> = ["/work/proj/sub", "/home/u", "/appdata/risu"]
        .iter()
        .flat_map(|dir| logical(dir).ancestors().map(Path::to_path_buf).collect::<Vec<_>>())
        .collect();
    let reads = rig.fake.ident_reads();
    assert!(!reads.is_empty());
    for read in &reads {
        assert!(allowed.contains(read), "{read:?} is neither in the chain of C nor an environment directory");
    }
    assert!(!reads.contains(&logical("/work/other")), "an unrelated allow-set root is never read");
}

#[test]
fn folder_grant_n17_no_probe_under_locks() {
    let rig = Rig::new();
    let live = rig.live("/work/proj", &["discover", "read"], "session");
    let probe = LockProbe { inner: &rig.fake, roots: &rig.lock, grants: &rig.grants, seen: RefCell::new(Vec::new()) };
    let ctx = Ctx {
        fs: &probe,
        ops: &RealOps,
        lock: &rig.lock,
        grants: &rig.grants,
        roots_path: &rig.roots_path,
        env: &rig.env,
        policy: Policy { fold: false, mount_check: false },
        sync: SyncSource::Off,
    };
    assert!(ctx.grant_pick(Some(logical("/work/other")), NOW).is_ok());
    assert!(matches!(ctx.pick(Some(logical("/work/c1")), AT), Ok(PickReply::Picked { .. })));
    assert_eq!(ctx.run_open(&sub("assistant", "a1"), &[live.grant.clone()], false).expect("run opens").handles.len(), 1);
    assert_eq!(ctx.run_open(&sub("assistant", "a1"), &[live.grant.clone()], true).expect("undo run opens").handles.len(), 1);
    let seen = probe.seen.borrow();
    assert!(seen.len() > 20, "the probe saw the calls: {}", seen.len());
    assert!(seen.iter().all(|held| *held == (false, false)), "a lock was held across a file-system call");
}

/// Covers calls that carry no `auto: true`: a grant's `auto` changes none of their
/// outcomes. The automatic create itself is the `folder_grant_e1_*` rows.
#[test]
fn folder_grant_a8_auto_changes_no_native_outcome() {
    for auto in [None, Some(Auto { create: 50 })] {
        let rig = Rig::new();
        rig.fake.file("/work/proj/f.txt", b"abc");
        let live = rig.live("/work/proj", &["read", "create"], "session");
        if auto.is_some() {
            lock_grants(&rig.grants).grants.get_mut(&live.grant).expect("the grant exists").auto = auto;
        }
        for (at, cmd) in CMDS.iter().enumerate() {
            let want = if permitted(*cmd, &["read", "create"]) { Ok(()) } else { Err(Code::NoRight) };
            assert_eq!(drive(&rig, *cmd, &live.handle, at as u64 + 1), want, "{cmd:?} with auto {auto:?}");
        }
        assert_eq!(rig.open_grants(&[&live.grant], false).handles.len(), 1, "auto {auto:?}");
    }
}

// ---------------------------------------------------------------------------
// E1: the per-run auto-create counter
// ---------------------------------------------------------------------------

const CREATE_RIGHTS: [&str; 3] = ["discover", "read", "create"];

fn auto_write(handle: &str, rel: &str, n: u64) -> WriteArgs {
    WriteArgs { auto: true, ..write_args(handle, rel, n) }
}

impl Rig {
    /// A create with an optional `auto` allowance over a claim.
    fn create_auto(&self, claim: &str, rights: &[&str], duration: &str, run: Option<&str>, auto: Option<u64>) -> FResult<CreateReply> {
        let args = CreateArgs {
            claim: claim.to_owned(),
            subject: sub("assistant", "a1"),
            rights: strs(rights),
            duration: duration.to_owned(),
            run: run.map(str::to_owned),
            name: None,
            auto: auto.map(|create| AutoArg { create }),
        };
        self.ctx().grant_create(&args, NOW)
    }

    /// A grant over `dir` created with `auto`, then a fresh run that opens it: the handle
    /// is armed by `run_open`, and the second value is the count its view reports.
    fn armed(&self, dir: &str, rights: &[&str], duration: &str, auto: u64) -> (Live, Option<u32>) {
        let claim = self.claim(dir);
        let grant = self.create_auto(&claim, rights, duration, None, Some(auto)).expect("the grant is created").grant.id;
        let opened = self.open_grants(&[&grant], false);
        let shown = opened.handles[0].auto;
        let live = Live { grant, run: opened.run.clone(), handle: opened.handles[0].handle.clone() };
        (live, shown)
    }

    fn counter(&self, handle: &str) -> Option<(u32, u32)> {
        lock_grants(&self.grants).handle_counter(handle)
    }
}

#[test]
fn folder_grant_e1_auto_counter_bounds_creates_per_run_grant() {
    let rig = Rig::new();
    let (live, shown) = rig.armed("/work/proj", &CREATE_RIGHTS, "session", 3);
    assert_eq!(shown, Some(3));
    let ctx = rig.ctx();
    for (n, rel) in ["a.txt", "b.txt", "c.txt"].iter().enumerate() {
        assert!(ctx.write(&auto_write(&live.handle, rel, n as u64 + 1), b"abc").is_ok(), "{rel}");
    }
    assert_eq!(rig.counter(&live.handle), Some((0, 3)));
    let calls = rig.fake.total_calls();
    assert_eq!(ctx.write(&auto_write(&live.handle, "d.txt", 4), b"abc").err(), Some(Code::Invalid));
    assert_eq!(rig.fake.total_calls(), calls, "the spent counter refuses before any file-system call");
    assert!(!rig.fake.exists("/work/proj/d.txt"));
}

#[test]
fn folder_grant_e1_run_open_duplicate_grant_arms_once() {
    let rig = Rig::new();
    let claim = rig.claim("/work/proj");
    let grant = rig.create_auto(&claim, &CREATE_RIGHTS, "session", None, Some(2)).expect("created").grant.id;
    let opened = rig.open_grants(&[&grant, &grant], false);
    assert_eq!(opened.handles.len(), 2);
    assert_eq!((opened.handles[0].auto, opened.handles[1].auto), (Some(2), None));
    let (first, second) = (&opened.handles[0].handle, &opened.handles[1].handle);
    assert_eq!((rig.counter(first), rig.counter(second)), (Some((2, 0)), Some((0, 0))));
    let ctx = rig.ctx();
    assert_eq!(ctx.write(&auto_write(second, "x.txt", 1), b"abc").err(), Some(Code::Invalid));
    assert!(ctx.write(&auto_write(first, "a.txt", 2), b"abc").is_ok());
    assert!(ctx.write(&auto_write(first, "b.txt", 3), b"abc").is_ok());
    assert_eq!(ctx.write(&auto_write(first, "c.txt", 4), b"abc").err(), Some(Code::Invalid));
}

#[test]
fn folder_grant_e1_carded_create_does_not_spend_auto() {
    let rig = Rig::new();
    let (live, _) = rig.armed("/work/proj", &CREATE_RIGHTS, "session", 2);
    let ctx = rig.ctx();
    assert!(ctx.write(&write_args(&live.handle, "card.txt", 1), b"abc").is_ok());
    assert_eq!(rig.counter(&live.handle), Some((2, 0)));
    assert!(ctx.write(&auto_write(&live.handle, "a.txt", 2), b"abc").is_ok());
    assert!(ctx.write(&auto_write(&live.handle, "b.txt", 3), b"abc").is_ok());
    assert_eq!(ctx.write(&auto_write(&live.handle, "c.txt", 4), b"abc").err(), Some(Code::Invalid));
}

#[test]
fn folder_grant_e1_auto_spent_before_io_and_never_refunded() {
    let rig = Rig::new();
    let (live, _) = rig.armed("/work/proj", &CREATE_RIGHTS, "session", 1);
    let pause = rig.fake.pause_before("create_temp");
    std::thread::scope(|scope| {
        let first = scope.spawn(|| rig.ctx().write(&auto_write(&live.handle, "a.txt", 1), b"abc"));
        pause.wait_reached();
        assert_eq!(rig.counter(&live.handle), Some((0, 1)), "the count is spent before the first file-system write");
        let calls = rig.fake.total_calls();
        assert_eq!(rig.ctx().write(&auto_write(&live.handle, "b.txt", 2), b"abc").err(), Some(Code::Invalid));
        assert_eq!(rig.fake.total_calls(), calls, "the refusal makes no file-system call");
        pause.release();
        assert!(first.join().expect("the first write finishes").is_ok());
    });
    let rig = Rig::new();
    rig.fake.file("/work/proj/e.txt", b"old");
    let (live, _) = rig.armed("/work/proj", &CREATE_RIGHTS, "session", 1);
    let ctx = rig.ctx();
    assert_eq!(ctx.write(&auto_write(&live.handle, "e.txt", 1), b"abc").err(), Some(Code::Changed));
    assert_eq!(rig.counter(&live.handle), Some((0, 1)), "a failed create keeps its count spent");
    assert_eq!(ctx.write(&auto_write(&live.handle, "f.txt", 2), b"abc").err(), Some(Code::Invalid));
}

#[test]
fn folder_grant_e1_auto_resend_same_token_spends_once() {
    let rig = Rig::new();
    let (live, _) = rig.armed("/work/proj", &CREATE_RIGHTS, "session", 3);
    let rec = WriteRecord::with_capacity(256);
    let ctx = rig.ctx();
    assert_eq!(settled_write(&ctx, &rec, &auto_write(&live.handle, "a.txt", 1), b"abc"), flushed());
    assert_eq!(settled_write(&ctx, &rec, &auto_write(&live.handle, "a.txt", 1), b"abc"), flushed());
    assert_eq!(rig.counter(&live.handle), Some((2, 1)), "a re-send answers the record and spends nothing");
}

#[test]
fn folder_grant_e1_auto_flag_is_in_the_fingerprint() {
    let rig = Rig::new();
    let (live, _) = rig.armed("/work/proj", &CREATE_RIGHTS, "session", 3);
    let rec = WriteRecord::with_capacity(256);
    let ctx = rig.ctx();
    assert_eq!(settled_write(&ctx, &rec, &write_args(&live.handle, "a.txt", 1), b"abc"), flushed());
    let calls = rig.fake.total_calls();
    assert_eq!(settled_write(&ctx, &rec, &auto_write(&live.handle, "a.txt", 1), b"abc"), Err("invalid".to_owned()));
    assert_eq!(rig.fake.total_calls(), calls);
    assert_eq!(rig.counter(&live.handle), Some((3, 0)));
    let plain = serde_json::to_string(&write_args(&live.handle, "a.txt", 1)).unwrap();
    assert!(!plain.contains("auto"), "a call without auto serializes as before: {plain}");
}

#[test]
fn folder_grant_e1_auto_refused_for_modify_root_mode_and_runnable_names() {
    let rig = Rig::new();
    rig.fake.file("/work/proj/m.txt", b"abc");
    rig.fake.dir("/work/other");
    assert!(rig.ctx().pick(Some(logical("/work/other")), AT).is_ok(), "the root is in the allow set");
    let root = logical("/work/other").to_string_lossy().into_owned();
    let (live, _) = rig.armed("/work/proj", &["discover", "read", "create", "modify"], "session", 5);
    let ctx = rig.ctx();
    let calls = rig.fake.total_calls();
    let refused = |args: WriteArgs, what: &str| {
        assert_eq!(ctx.write(&args, b"abc").err(), Some(Code::Invalid), "{what}");
    };
    refused(WriteArgs { auto: true, ..modify_args(&live.handle, "m.txt", &sha_abc(), 1) }, "a modify");
    refused(WriteArgs { root: Some(root), handle: None, auto: true, ..write_args(FORGED, "a.txt", 2) }, "a root address");
    refused(WriteArgs { mode: Some(0o644), ..auto_write(&live.handle, "a.txt", 3) }, "a mode");
    for (n, name) in ["x.ps1", "x.LNK", "x.exe", "a.\u{212A}sh", "a:b.txt"].iter().enumerate() {
        refused(auto_write(&live.handle, name, 10 + n as u64), name);
    }
    assert_eq!(rig.fake.total_calls(), calls, "no refusal makes a file-system call");
    assert_eq!(rig.counter(&live.handle), Some((5, 0)), "no refusal spends a count");
    assert!(!rig.fake.exists("/work/other/a.txt") && !rig.fake.exists("/work/proj/x.ps1"));
    assert!(ctx.write(&auto_write(&live.handle, "ok.txt", 20), b"abc").is_ok(), "a plain name still passes");
}

#[test]
fn folder_grant_e1_auto_refused_on_undo_handle_and_unarmed_handle() {
    let rig = Rig::new();
    let claim = rig.claim("/work/proj");
    let grant = rig.create_auto(&claim, &CREATE_RIGHTS, "session", None, Some(5)).expect("created").grant.id;
    let opened = rig.ctx().run_open(&sub("assistant", "a1"), &[grant], true).expect("the undo run opens");
    assert_eq!(opened.handles[0].auto, None, "an undo handle is never armed");
    let handle = opened.handles[0].handle.clone();
    assert_eq!(rig.counter(&handle), Some((0, 0)));
    let ctx = rig.ctx();
    let calls = rig.fake.total_calls();
    assert_eq!(ctx.write(&auto_write(&handle, "a.txt", 1), b"abc").err(), Some(Code::Invalid));
    lock_grants(&rig.grants).set_handle_counter(&handle, 5);
    assert_eq!(ctx.write(&auto_write(&handle, "a.txt", 2), b"abc").err(), Some(Code::Invalid), "an undo handle is refused even with a count");
    assert_eq!(rig.fake.total_calls(), calls);
    assert_eq!(rig.counter(&handle), Some((5, 0)));
}

#[test]
fn folder_grant_e1_auto_refused_on_once_and_unset_even_with_counter() {
    let rig = Rig::new();
    let run = rig.open_run();
    let claim = rig.claim("/work/proj");
    let once = rig.create_auto(&claim, &CREATE_RIGHTS, "once", Some(&run), None).expect("the once grant is created");
    let handle = once.handle.expect("a handle is minted in the run");
    {
        let mut registry = lock_grants(&rig.grants);
        registry.grants.get_mut(&once.grant.id).expect("the grant exists").auto = Some(Auto { create: 5 });
        registry.set_handle_counter(&handle, 5);
    }
    let ctx = rig.ctx();
    let calls = rig.fake.total_calls();
    assert_eq!(ctx.write(&auto_write(&handle, "a.txt", 1), b"abc").err(), Some(Code::Invalid), "a Once grant is refused");
    assert_eq!(rig.fake.total_calls(), calls);
    assert_eq!(rig.counter(&handle), Some((5, 0)));

    let (live, _) = rig.armed("/work/other", &CREATE_RIGHTS, "session", 3);
    lock_grants(&rig.grants).grants.get_mut(&live.grant).expect("the grant exists").auto = None;
    assert_eq!(ctx.write(&auto_write(&live.handle, "a.txt", 2), b"abc").err(), Some(Code::Invalid), "no allowance is refused");
    assert_eq!(rig.counter(&live.handle), Some((3, 0)));
}

#[test]
fn folder_grant_e1_auto_create_right_checked_at_step_four() {
    let rig = Rig::new();
    let (live, _) = rig.armed("/work/proj", &CREATE_RIGHTS, "session", 3);
    lock_grants(&rig.grants).grants.get_mut(&live.grant).expect("the grant exists").rights =
        Rights::parse(&strs(&["read"])).expect("rights parse");
    let calls = rig.fake.total_calls();
    assert_eq!(rig.ctx().write(&auto_write(&live.handle, "a.txt", 1), b"abc").err(), Some(Code::NoRight));
    assert_eq!(rig.fake.total_calls(), calls);
    assert_eq!(rig.counter(&live.handle), Some((3, 0)));
}

#[test]
fn folder_grant_e1_create_auto_range_create_right_and_once() {
    let rig = Rig::new();
    let run = rig.open_run();
    let claim = rig.claim("/work/proj");
    for (what, rights, duration, run, auto) in [
        ("zero", &CREATE_RIGHTS[..], "session", None, 0),
        ("above the maximum", &CREATE_RIGHTS[..], "session", None, 51),
        ("without Create", &["discover", "read"][..], "session", None, 5),
        ("on a Once grant", &CREATE_RIGHTS[..], "once", Some(run.as_str()), 5),
    ] {
        assert_eq!(rig.create_auto(&claim, rights, duration, run, Some(auto)).err(), Some(Code::Invalid), "{what}");
    }
    let made = rig.create_auto(&claim, &CREATE_RIGHTS, "session", None, Some(50)).expect("the claim survived every refusal");
    assert_eq!(made.grant.auto, Some(Auto { create: 50 }));
    let again = rig.claim("/work/proj");
    let replaced = rig.create_auto(&again, &CREATE_RIGHTS, "session", None, None).expect("a replace");
    assert_eq!(replaced.grant.id, made.grant.id);
    assert_eq!(replaced.grant.auto, None, "a replace takes the auto the call sends");
}

#[test]
fn folder_grant_e1_repick_mid_run_does_not_rearm() {
    let rig = Rig::new();
    let (live, _) = rig.armed("/work/proj", &CREATE_RIGHTS, "session", 2);
    let claim = rig.claim("/work/proj");
    let repick = rig.create_auto(&claim, &CREATE_RIGHTS, "session", Some(&live.run), Some(2)).expect("the re-pick replaces");
    assert_eq!(repick.grant.id, live.grant);
    let fresh = repick.handle.expect("a handle is minted in the run");
    assert_eq!(rig.counter(&fresh), Some((0, 0)), "only run_open arms");
    let ctx = rig.ctx();
    assert_eq!(ctx.write(&auto_write(&fresh, "a.txt", 1), b"abc").err(), Some(Code::Invalid));
    assert_eq!(ctx.write(&auto_write(&live.handle, "a.txt", 2), b"abc").err(), Some(Code::GrantExpired));
}

#[test]
fn folder_grant_e1_auto_narrow_lowers_remaining_by_used_keeps_rev_and_always() {
    let rig = Rig::new();
    let (live, _) = rig.armed("/work/proj", &CREATE_RIGHTS, "session", 20);
    let ctx = rig.ctx();
    for n in 0..3 {
        assert!(ctx.write(&auto_write(&live.handle, &format!("u{n}.txt"), n + 1), b"abc").is_ok());
    }
    assert!(ctx.grant_always_set(&live.handle, "changes", None).is_ok());
    let narrowed = ctx.grant_narrow_with(&live.grant, &strs(&CREATE_RIGHTS), Some(5)).expect("the allowance lowers");
    assert_eq!(narrowed.grant.auto, Some(Auto { create: 5 }));
    assert!(narrowed.grant.always.changes, "always stays");
    assert_eq!(rig.counter(&live.handle), Some((2, 3)));
    assert!(rig.list(&live.handle).is_ok(), "the revision did not move: the live handle works");
    assert!(ctx.write(&auto_write(&live.handle, "a.txt", 10), b"abc").is_ok());
    assert!(ctx.write(&auto_write(&live.handle, "b.txt", 11), b"abc").is_ok());
    assert_eq!(ctx.write(&auto_write(&live.handle, "c.txt", 12), b"abc").err(), Some(Code::Invalid));

    let (low, _) = rig.armed("/work/other", &CREATE_RIGHTS, "session", 10);
    for n in 0..4 {
        assert!(ctx.write(&auto_write(&low.handle, &format!("l{n}.txt"), 20 + n), b"abc").is_ok());
    }
    ctx.grant_narrow_with(&low.grant, &strs(&CREATE_RIGHTS), Some(2)).expect("lowered below what is spent");
    assert_eq!(rig.counter(&low.handle), Some((0, 4)));
    assert_eq!(ctx.write(&auto_write(&low.handle, "l9.txt", 30), b"abc").err(), Some(Code::Invalid));
}

#[test]
fn folder_grant_e1_auto_remove_zeroes_remaining() {
    let rig = Rig::new();
    let (live, _) = rig.armed("/work/proj", &CREATE_RIGHTS, "session", 5);
    let ctx = rig.ctx();
    let removed = ctx.grant_narrow_with(&live.grant, &strs(&CREATE_RIGHTS), Some(0)).expect("the allowance is removed");
    assert_eq!(removed.grant.auto, None);
    assert_eq!(rig.counter(&live.handle).map(|(remaining, _)| remaining), Some(0));
    assert_eq!(ctx.write(&auto_write(&live.handle, "a.txt", 1), b"abc").err(), Some(Code::Invalid));
    assert!(rig.list(&live.handle).is_ok(), "an auto-only change keeps the handle");
}

#[test]
fn folder_grant_e1_auto_narrow_cannot_raise_or_add_and_never_blocks_a_removal() {
    let rig = Rig::new();
    let (live, _) = rig.armed("/work/proj", &CREATE_RIGHTS, "session", 5);
    let ctx = rig.ctx();
    assert_eq!(ctx.grant_narrow_with(&live.grant, &strs(&CREATE_RIGHTS), Some(6)).err(), Some(Code::Invalid), "a raise");
    assert_eq!(ctx.grant_narrow_with(&live.grant, &strs(&CREATE_RIGHTS), Some(51)).err(), Some(Code::Invalid), "above the maximum");
    assert_eq!(
        ctx.grant_narrow_with(&live.grant, &strs(&["read", "create"]), Some(9)).err(),
        Some(Code::Invalid),
        "a raise sent with a rights narrow"
    );
    assert_eq!(rig.counter(&live.handle), Some((5, 0)), "a refusal changes nothing");
    let bare = rig.try_grant("/work/other", "a1", &CREATE_RIGHTS, "session", None).expect("created");
    assert_eq!(ctx.grant_narrow_with(&bare.grant.id, &strs(&CREATE_RIGHTS), Some(3)).err(), Some(Code::Invalid), "no allowance to lower");
    for ignored in [9, 51] {
        let rig = Rig::new();
        let (live, _) = rig.armed("/work/proj", &CREATE_RIGHTS, "session", 5);
        let dropped = rig
            .ctx()
            .grant_narrow_with(&live.grant, &strs(&["discover", "read"]), Some(ignored))
            .expect("a removal of Create is never refused for its auto");
        assert_eq!(dropped.grant.auto, None, "auto {ignored}");
        assert_eq!(dropped.grant.rights, vec!["discover", "read"], "auto {ignored}");
        assert_eq!(rig.list(&live.handle), Err(Code::GrantExpired), "a rights narrow moves the revision");
    }
}

#[test]
fn folder_grant_e1_rights_narrow_keeping_create_applies_the_lower_auto_and_moves_the_revision() {
    for (sent, armed_after) in [(2, Some(2)), (0, None)] {
        let rig = Rig::new();
        let (live, _) = rig.armed("/work/proj", &["discover", "read", "create", "modify"], "session", 5);
        let ctx = rig.ctx();
        assert!(ctx.grant_always_set(&live.handle, "changes", None).is_ok());
        let narrowed = ctx.grant_narrow_with(&live.grant, &strs(&CREATE_RIGHTS), Some(sent)).expect("a rights narrow with a lower auto");
        assert_eq!(narrowed.grant.rights, vec!["discover", "read", "create"], "auto {sent}");
        assert_eq!(narrowed.grant.auto, armed_after.map(|create| Auto { create }), "auto {sent}");
        assert!(!narrowed.grant.always.changes, "always is cleared by a rights narrow");
        assert_eq!(rig.list(&live.handle), Err(Code::GrantExpired), "the revision moves, so the live handle expires");
        let reopened = rig.open_grants(&[&live.grant], false);
        assert_eq!(reopened.handles[0].auto, armed_after, "the next run is armed with the lower count");
        assert_eq!(reopened.handles[0].rights, vec!["discover", "read", "create"]);
    }
}

#[test]
fn folder_grant_e1_lowering_one_grant_leaves_another_grants_counter() {
    let rig = Rig::new();
    let (lowered, _) = rig.armed("/work/proj", &CREATE_RIGHTS, "session", 5);
    let (other, _) = rig.armed("/work/other", &CREATE_RIGHTS, "session", 5);
    rig.ctx().grant_narrow_with(&lowered.grant, &strs(&CREATE_RIGHTS), Some(1)).expect("lowered");
    assert_eq!(rig.counter(&lowered.handle), Some((1, 0)));
    assert_eq!(rig.counter(&other.handle), Some((5, 0)), "another grant's handle keeps its count");
}

#[test]
fn folder_grant_e1_run_open_reply_carries_auto() {
    let rig = Rig::new();
    let claim = rig.claim("/work/proj");
    let grant = rig.create_auto(&claim, &CREATE_RIGHTS, "session", None, Some(3)).expect("created").grant.id;
    let plain = rig.try_grant("/work/other", "a1", &CREATE_RIGHTS, "session", None).expect("created").grant.id;
    let opened = rig.open_grants(&[&grant, &plain], false);
    let value = serde_json::to_value(&opened).expect("the reply serializes");
    assert_eq!(value["handles"][0]["auto"], serde_json::json!(3));
    assert_eq!(value["handles"][1]["auto"], serde_json::Value::Null);
    let undo = rig.ctx().run_open(&sub("assistant", "a1"), &[grant], true).expect("the undo run opens");
    assert_eq!(serde_json::to_value(&undo).expect("serializes")["handles"][0]["auto"], serde_json::Value::Null);
}

// ---------------------------------------------------------------------------
// D1-1c: the share rule, the this-PC and WSL rules and the class at the picks
// ---------------------------------------------------------------------------

#[test]
fn folder_grant_n24_workspace_pick_on_other_share_refused() {
    let rig = Rig::new();
    rig.fake.dir("/nas/home/a").dir("/nas/homes/b");
    rig.fake.set_network("/nas/home");
    rig.fake.set_network("/nas/homes");
    assert!(rig.ctx().pick(Some(logical("/nas/home/a")), AT).is_ok());
    assert!(rig.ctx().pick(Some(logical("/nas/homes/b")), AT).is_err(), "a second share is refused");
}

#[test]
fn folder_grant_n26_workspace_pick_of_loopback_name_refused() {
    let rig = Rig::new();
    rig.fake.dir("/localhost/c$/x");
    rig.fake.set_network("/localhost/c$");
    assert!(rig.ctx().pick(Some(logical("/localhost/c$/x")), AT).is_err(), "a loopback spelling of this PC is refused");
}

#[test]
fn folder_grant_n26_workspace_pick_of_wsl_refused() {
    let rig = Rig::new();
    rig.fake.dir("/wsl.localhost/Ubuntu/tmp").dir("/wsl$/Ubuntu/tmp");
    rig.fake.set_network("/wsl.localhost/Ubuntu");
    rig.fake.set_network("/wsl$/Ubuntu");
    assert!(rig.ctx().pick(Some(logical("/wsl.localhost/Ubuntu/tmp")), AT).is_err());
    assert!(rig.ctx().pick(Some(logical("/wsl$/Ubuntu/tmp")), AT).is_err());
}

#[test]
fn folder_grant_n28_workspace_pick_of_unusable_class_refused() {
    let rig = Rig::new();
    rig.fake.set_unusable("/work/proj");
    assert!(rig.ctx().pick(Some(logical("/work/proj")), AT).is_err());
    assert!(rig.ctx().pick(Some(logical("/work/other")), AT).is_ok());
}

#[test]
fn folder_grant_n26e_workspace_pick_off_the_profile_share_refused() {
    let mut rig = Rig::new();
    rig.fake.dir("/corp/u/proj").dir("/nas/s/a");
    rig.fake.set_network("/corp/u");
    rig.fake.set_network("/nas/s");
    rig.env = Ok(RawEnv {
        app_data: logical("/appdata/risu"),
        app_local_data: logical("/appdata/risu"),
        home: logical("/corp/u"),
    });
    assert!(rig.ctx().pick(Some(logical("/nas/s/a")), AT).is_err(), "another share than the profile's is refused");
}

/// A fake with five shares (`/nas/home`, `/nas/homes`, `/nas/s`, `/192.168.0.5/s`,
/// `/nas2/t`) and a folder or two on each.
fn net_rig() -> Rig {
    let rig = Rig::new();
    rig.fake
        .dir("/nas/home/a")
        .dir("/nas/home/c")
        .dir("/nas/homes/b")
        .dir("/192.168.0.5/s/z")
        .dir("/nas/s/a/sub")
        .dir("/nas/s/c")
        .dir("/nas/s/off")
        .dir("/nas/s/g/inner")
        .dir("/nas2/t/z");
    for share in ["/nas/home", "/nas/homes", "/nas/s", "/192.168.0.5/s", "/nas2/t"] {
        rig.fake.set_network(share);
    }
    rig
}

/// A root in the allow set that no pick checked: the state an older build left.
fn add_root(rig: &Rig, dir: &str) {
    let text = logical(dir).to_string_lossy().into_owned();
    with_roots(&rig.lock, &rig.roots_path, |roots| roots.add(text, AT, &RealOps));
}

fn gpick_code(rig: &Rig, dir: &str) -> Option<Code> {
    rig.ctx().grant_pick(Some(logical(dir)), NOW).err()
}

/// The create of a claim at `dir`; the claim itself passed the grant pick.
fn create_code(rig: &Rig, dir: &str, who: &str) -> Option<Code> {
    let claim = rig.claim(dir);
    rig.try_create(&claim, who, &["discover"], "session", None).err()
}

/// A workspace pick that is expected to pass.
fn picked(rig: &Rig, dir: &str) {
    assert!(matches!(rig.ctx().pick(Some(logical(dir)), AT), Ok(PickReply::Picked { .. })), "{dir}");
}

#[test]
fn folder_grant_n24_network_pair_on_other_share_is_refused() {
    // An allow-set root against a workspace pick and a create, by name and by IP,
    // whatever the identities say.
    for (first, second) in [("/nas/home/a", "/nas/homes/b"), ("/nas/s/a", "/192.168.0.5/s/z")] {
        for same_ident in [false, true] {
            let rig = net_rig();
            if same_ident {
                rig.fake.set_ident(second, Some(ident_at(&rig, first)));
            }
            picked(&rig, first);
            assert_eq!(pick_code(&rig.ctx(), second), Some(Code::OtherShare), "{first} {second} {same_ident}");
            assert_eq!(gpick_code(&rig, second), None, "the claim is issued; the create refuses");
            assert_eq!(create_code(&rig, second, "a1"), Some(Code::OtherShare), "{first} {second} {same_ident}");
            assert_eq!(rig.grant_count(), 0);
        }
    }
    // A grant against a workspace pick and another grant.
    let rig = net_rig();
    rig.try_grant("/nas/home/a", "a1", &["discover"], "session", None).expect("the first share is free");
    assert_eq!(pick_code(&rig.ctx(), "/nas/homes/b"), Some(Code::OtherShare));
    assert_eq!(create_code(&rig, "/nas/homes/b", "a2"), Some(Code::OtherShare));
    assert_eq!(rig.grant_count(), 1);
    // Overlap keeps its code when a share rule would also refuse: a root of another
    // share is in use, and the candidate lies inside a grant of its own share.
    let rig = net_rig();
    rig.try_grant("/nas/s/a", "a1", &["discover"], "session", None).expect("the share is free");
    add_root(&rig, "/nas2/t/z");
    assert_eq!(pick_code(&rig.ctx(), "/nas/s/a/sub"), Some(Code::Overlap));
    assert_eq!(create_code(&rig, "/nas/s/a/sub", "a2"), Some(Code::Overlap));
}

#[test]
fn folder_grant_n24b_same_share_disjoint_paths_allowed_without_file_ids() {
    let rig = net_rig();
    for dir in ["/nas/s/a", "/nas/s/c", "/nas/s/off"] {
        rig.fake.set_ident(dir, Some((5, None)));
    }
    picked(&rig, "/nas/s/a");
    picked(&rig, "/nas/s/c");
    rig.try_grant("/nas/s/off", "a1", &["discover"], "session", None).expect("a grant beside roots of its share");
    rig.try_grant("/nas/s/g", "a2", &["discover"], "session", None).expect("a second grant on the same share");
}

#[test]
fn folder_grant_n24b_same_share_nested_is_overlap() {
    let rig = net_rig();
    rig.try_grant("/nas/s/a", "a1", &["discover"], "session", None).expect("the grant is created");
    assert_eq!(pick_code(&rig.ctx(), "/nas/s/a/sub"), Some(Code::Overlap));
    assert_eq!(create_code(&rig, "/nas/s/a/sub", "a2"), Some(Code::Overlap));
}

#[test]
fn folder_grant_n24b_share_key_is_case_folded() {
    let rig = Rig::new();
    rig.fake.dir("/NAS/s/a").dir("/nas/S/b");
    rig.fake.set_network("/NAS/s");
    rig.fake.set_network("/nas/S");
    picked(&rig, "/NAS/s/a");
    rig.try_grant("/nas/S/b", "a1", &["discover"], "session", None).expect("one share by two spellings of its case");
    picked(&rig, "/NAS/s/a");
}

#[test]
fn folder_grant_n24x_this_pc_and_wsl_roots_do_not_count_as_share_in_use() {
    let rig = net_rig();
    rig.fake.dir("/localhost/c$/x").dir("/wsl.localhost/Ubuntu/y").dir("/ownpc/s/w");
    for share in ["/localhost/c$", "/wsl.localhost/Ubuntu", "/ownpc/s"] {
        rig.fake.set_network(share);
    }
    rig.fake.set_host_names(&["OWNPC"]);
    for legacy in ["/localhost/c$/x", "/wsl.localhost/Ubuntu/y", "/ownpc/s/w"] {
        add_root(&rig, legacy);
    }
    picked(&rig, "/nas/s/a");
    rig.try_grant("/nas/s/c", "a1", &["discover"], "session", None).expect("a share is free beside legacy roots");
    // A root of a real share still counts.
    let control = net_rig();
    add_root(&control, "/nas2/t/z");
    assert_eq!(pick_code(&control.ctx(), "/nas/s/a"), Some(Code::OtherShare));
    assert_eq!(create_code(&control, "/nas/s/a", "a1"), Some(Code::OtherShare));
    // With no own names known, a root on an own name counts: the rule fails closed.
    let unknown = net_rig();
    unknown.fake.dir("/ownpc/s/w");
    unknown.fake.set_network("/ownpc/s");
    add_root(&unknown, "/ownpc/s/w");
    assert_eq!(pick_code(&unknown.ctx(), "/nas/s/a"), Some(Code::OtherShare));
}

#[test]
fn folder_grant_n25_offline_network_root_costs_no_io_and_adds_no_refusal_beyond_the_path_and_share_rules() {
    let rig = net_rig();
    rig.try_grant("/nas/s/g", "a2", &["discover"], "session", None).expect("the grant is created");
    add_root(&rig, "/nas/s/off");
    rig.fake.set_ident("/nas/s/g", None);
    rig.fake.set_ident("/nas/s/off", None);
    rig.fake.clear_ident_reads();
    picked(&rig, "/work/other");
    picked(&rig, "/nas/s/c");
    assert!(rig.ctx().grant_pick(Some(logical("/nas/s/a")), NOW).is_ok());
    assert_eq!(pick_code(&rig.ctx(), "/nas/s/g/inner"), Some(Code::Overlap));
    // An offline root is still the share in use.
    assert_eq!(pick_code(&rig.ctx(), "/nas2/t/z"), Some(Code::OtherShare));
    let candidates = ["/work/other", "/nas/s/c", "/nas/s/a", "/nas/s/g/inner", "/nas2/t/z", "/home/u", "/appdata/risu"];
    let allowed: Vec<PathBuf> =
        candidates.iter().flat_map(|dir| logical(dir).ancestors().map(Path::to_path_buf).collect::<Vec<_>>()).collect();
    let reads = rig.fake.ident_reads();
    assert!(!reads.is_empty());
    for read in &reads {
        assert!(allowed.contains(read), "{read:?} is neither in the chain of a candidate nor an environment directory");
    }
    assert!(!reads.contains(&logical("/nas/s/off")), "an offline allow-set root is never read");
}

#[test]
fn folder_grant_n26_this_pc_by_host_name_at_both_picks() {
    let rig = net_rig();
    let prefixes = ["/localhost/c$", "/LocalHost/c$", "/127.0.0.1/c$", "/[::1]/c$", "/ownpc/s", "/OwnPC.corp.local/s"];
    for prefix in prefixes {
        rig.fake.dir(&format!("{prefix}/x"));
        rig.fake.set_network(prefix);
    }
    rig.fake.set_host_names(&["OWNPC", "ownpc.CORP.local"]);
    for prefix in prefixes {
        let dir = format!("{prefix}/x");
        assert_eq!(pick_code(&rig.ctx(), &dir), Some(Code::ThisPc), "{dir}");
        assert_eq!(gpick_code(&rig, &dir), Some(Code::ThisPc), "{dir}");
    }
    assert_eq!(rig.ctx().grants_list().grants.len(), 0);
}

#[test]
fn folder_grant_n26_this_pc_by_serial_at_both_picks() {
    let rig = net_rig();
    rig.fake.set_ident("/nas/s/a", Some((77, Some(5))));
    rig.fake.set_local_volumes(Ok(vec![LocalVolume::Serial(3), LocalVolume::NoMedia, LocalVolume::Serial(77)]));
    assert_eq!(pick_code(&rig.ctx(), "/nas/s/a"), Some(Code::ThisPc));
    assert_eq!(gpick_code(&rig, "/nas/s/a"), Some(Code::ThisPc));
    // A volume that is not the candidate's changes nothing.
    rig.fake.set_local_volumes(Ok(vec![LocalVolume::Serial(78)]));
    picked(&rig, "/nas/s/a");
    assert!(rig.ctx().grant_pick(Some(logical("/nas/s/c")), NOW).is_ok());
}

#[test]
fn folder_grant_n26_serial_unreadable_is_unverifiable_at_both_picks() {
    let rig = net_rig();
    rig.fake.set_ident("/nas/s/a", None);
    assert_eq!(pick_code(&rig.ctx(), "/nas/s/a"), Some(Code::Unverifiable));
    assert_eq!(gpick_code(&rig, "/nas/s/a"), Some(Code::Unverifiable));
    // A Local folder keeps its own rule: the workspace pick adds no refusal, the grant pick is unusable.
    rig.fake.set_ident("/work/other", None);
    picked(&rig, "/work/other");
    assert_eq!(gpick_code(&rig, "/work/other"), Some(Code::Unusable));
}

#[test]
fn folder_grant_n26_wsl_is_refused_at_both_picks() {
    let rig = net_rig();
    for prefix in ["/wsl.localhost/Ubuntu", "/WSL$/Ubuntu", "/wsl$/Debian"] {
        rig.fake.dir(&format!("{prefix}/tmp"));
        rig.fake.set_network(prefix);
        let dir = format!("{prefix}/tmp");
        assert_eq!(pick_code(&rig.ctx(), &dir), Some(Code::WslFolder), "{dir}");
        assert_eq!(gpick_code(&rig, &dir), Some(Code::WslFolder), "{dir}");
    }
}

#[test]
fn folder_grant_n26_the_host_rule_comes_before_the_volume_read() {
    let rig = net_rig();
    rig.fake.dir("/localhost/c$/x");
    rig.fake.set_network("/localhost/c$");
    rig.fake.set_local_volumes(Err(()));
    assert_eq!(pick_code(&rig.ctx(), "/localhost/c$/x"), Some(Code::ThisPc), "a failed enumeration does not hide a name");
    assert_eq!(rig.fake.calls().local_volumes, 0);
}

#[test]
fn folder_grant_n26v_volume_without_media_is_skipped() {
    let rig = net_rig();
    rig.fake.set_ident("/nas/s/a", Some((77, Some(5))));
    rig.fake.set_local_volumes(Ok(vec![LocalVolume::NoMedia, LocalVolume::Serial(3), LocalVolume::NoMedia]));
    picked(&rig, "/nas/s/a");
    assert!(rig.ctx().grant_pick(Some(logical("/nas/s/c")), NOW).is_ok());
}

#[test]
fn folder_grant_n26v_unreadable_mounted_volume_is_unverifiable() {
    let rig = net_rig();
    rig.fake.set_ident("/nas/s/a", Some((77, Some(5))));
    rig.fake.set_local_volumes(Ok(vec![LocalVolume::Serial(3), LocalVolume::Unreadable]));
    assert_eq!(pick_code(&rig.ctx(), "/nas/s/a"), Some(Code::Unverifiable));
    assert_eq!(gpick_code(&rig, "/nas/s/a"), Some(Code::Unverifiable));
    // A match is still this-pc, whatever else could not be read.
    rig.fake.set_local_volumes(Ok(vec![LocalVolume::Unreadable, LocalVolume::Serial(77)]));
    assert_eq!(pick_code(&rig.ctx(), "/nas/s/a"), Some(Code::ThisPc));
}

#[test]
fn folder_grant_n26v_volume_enumeration_failure_is_unverifiable() {
    let rig = net_rig();
    rig.fake.set_local_volumes(Err(()));
    assert_eq!(pick_code(&rig.ctx(), "/nas/s/a"), Some(Code::Unverifiable));
    assert_eq!(gpick_code(&rig, "/nas/s/a"), Some(Code::Unverifiable));
}

#[test]
fn folder_grant_n26v_a_seam_without_a_volume_source_is_unverifiable() {
    // The default `local_volumes` of the trait fails closed.
    struct NoVolumes<'a>(&'a Fake);
    impl FolderFs for NoVolumes<'_> {
        type Dir = <Fake as FolderFs>::Dir;
        type File = <Fake as FolderFs>::File;
        fn canonicalize(&self, path: &Path) -> io::Result<PathBuf> {
            self.0.canonicalize(path)
        }
        fn lstat(&self, path: &Path) -> io::Result<Meta> {
            self.0.lstat(path)
        }
        fn open_root(&self, canon: &Path) -> io::Result<Self::Dir> {
            self.0.open_root(canon)
        }
        fn lstat_at(&self, dir: &Self::Dir, name: &OsStr) -> io::Result<Meta> {
            self.0.lstat_at(dir, name)
        }
        fn open_dir_at(&self, dir: &Self::Dir, name: &OsStr) -> io::Result<Self::Dir> {
            self.0.open_dir_at(dir, name)
        }
        fn open_file_at(&self, dir: &Self::Dir, name: &OsStr) -> io::Result<Self::File> {
            self.0.open_file_at(dir, name)
        }
        fn dir_meta(&self, dir: &Self::Dir) -> io::Result<Meta> {
            self.0.dir_meta(dir)
        }
        fn file_meta(&self, file: &Self::File) -> io::Result<Meta> {
            self.0.file_meta(file)
        }
        fn final_path_dir(&self, dir: &Self::Dir) -> Option<io::Result<PathBuf>> {
            self.0.final_path_dir(dir)
        }
        fn final_path_file(&self, file: &Self::File) -> Option<io::Result<PathBuf>> {
            self.0.final_path_file(file)
        }
        fn list(&self, dir: &Self::Dir) -> io::Result<Vec<(OsString, Meta)>> {
            self.0.list(dir)
        }
        fn read_into(&self, file: &mut Self::File, buf: &mut [u8]) -> io::Result<usize> {
            self.0.read_into(file, buf)
        }
        fn dir_ident(&self, path: &Path) -> io::Result<DirIdent> {
            self.0.dir_ident(path)
        }
        fn net_view(&self) -> NetView {
            self.0.net_view()
        }
    }
    let rig = net_rig();
    let wrapped = NoVolumes(&rig.fake);
    let ctx = Ctx {
        fs: &wrapped,
        ops: &RealOps,
        lock: &rig.lock,
        grants: &rig.grants,
        roots_path: &rig.roots_path,
        env: &rig.env,
        policy: Policy { fold: false, mount_check: false },
        sync: SyncSource::Off,
    };
    assert_eq!(ctx.pick(Some(logical("/nas/s/a")), AT).err(), Some(Code::Unverifiable));
    assert!(ctx.pick(Some(logical("/work/other")), AT).is_ok());
}

#[test]
fn folder_grant_n26v_local_candidate_never_enumerates() {
    let rig = net_rig();
    rig.fake.set_local_volumes(Ok(vec![LocalVolume::Unreadable]));
    rig.fake.set_host_names(&["OWNPC"]);
    picked(&rig, "/work/other");
    let claim = rig.claim("/work/proj");
    rig.try_create(&claim, "a1", &["discover"], "session", None).expect("a local grant is created");
    let calls = rig.fake.calls();
    assert_eq!((calls.host_names, calls.local_volumes), (0, 0), "a Local pick reads neither the names nor the volumes");
    // The counters count: a Network pick reads both.
    assert_eq!(pick_code(&rig.ctx(), "/nas/s/a"), Some(Code::Unverifiable));
    let calls = rig.fake.calls();
    assert_eq!((calls.host_names, calls.local_volumes), (1, 1));
}

/// The environment with one directory on the share `/corp/u`; `which` is 0 for the
/// profile root, 1 for the roaming and 2 for the local application data directory.
fn profile_rig(which: usize) -> Rig {
    let mut rig = net_rig();
    rig.fake.dir("/corp/u/proj");
    rig.fake.set_network("/corp/u");
    let mut env = (logical("/home/u"), logical("/appdata/risu"), logical("/appdata/risu"));
    match which {
        0 => env.0 = logical("/corp/u"),
        1 => env.1 = logical("/corp/u"),
        _ => env.2 = logical("/corp/u"),
    }
    rig.env = Ok(RawEnv { home: env.0, app_data: env.1, app_local_data: env.2 });
    rig
}

#[test]
fn folder_grant_n26e_network_env_dir_share_rule() {
    for which in 0..3 {
        let rig = profile_rig(which);
        // Another share is the profile-share refusal, never the other-share one.
        assert_eq!(pick_code(&rig.ctx(), "/nas/s/a"), Some(Code::ProfileShare), "{which}");
        assert_eq!(gpick_code(&rig, "/nas/s/a"), Some(Code::ProfileShare), "{which}");
        let (equal, inside) = if which == 0 {
            (Some(Code::ProfileRoot), None)
        } else {
            (Some(Code::AppData), Some(Code::AppData))
        };
        assert_eq!(pick_code(&rig.ctx(), "/corp/u"), equal, "{which}");
        assert_eq!(gpick_code(&rig, "/corp/u"), equal, "{which}");
        assert_eq!(pick_code(&rig.ctx(), "/corp/u/proj"), inside, "{which}");
        assert_eq!(gpick_code(&rig, "/corp/u/proj"), inside, "{which}");
    }
}

#[test]
fn folder_grant_n26e_a_candidate_on_the_profile_share_is_allowed_and_another_share_is_not() {
    let rig = profile_rig(0);
    rig.fake.dir("/corp/v/d");
    rig.fake.set_network("/corp/v");
    assert_eq!(pick_code(&rig.ctx(), "/corp/v/d"), Some(Code::ProfileShare));
    picked(&rig, "/corp/u/proj");
}

#[test]
fn folder_grant_n26e_environment_on_this_pc_or_wsl_is_not_a_share_in_use() {
    for (home, share) in [("/wsl.localhost/Ubuntu/home/u", "/wsl.localhost/Ubuntu"), ("/localhost/c$/Users/u", "/localhost/c$")] {
        let mut rig = net_rig();
        rig.fake.dir(home);
        rig.fake.set_network(share);
        rig.env = Ok(RawEnv { home: logical(home), app_data: logical("/appdata/risu"), app_local_data: logical("/appdata/risu") });
        picked(&rig, "/nas/s/a");
        assert!(rig.ctx().grant_pick(Some(logical("/nas/s/c")), NOW).is_ok(), "{home}");
    }
}

#[test]
fn folder_grant_n26e_environment_directory_that_fails_to_canonicalize_refuses() {
    for which in 0..3 {
        for grant in [false, true] {
            let rig = profile_rig(which);
            rig.fake.before_open("/nas/s/a", |state| state.fail_canonicalize_once("/corp/u"));
            let code = if grant { gpick_code(&rig, "/nas/s/a") } else { pick_code(&rig.ctx(), "/nas/s/a") };
            assert_eq!(code, Some(Code::Unusable), "{which} {grant}");
        }
    }
}

#[test]
fn folder_grant_n26c_existing_wsl_and_loopback_roots_keep_working() {
    let rig = net_rig();
    rig.fake.dir("/localhost/c$/x").dir("/wsl.localhost/Ubuntu/y");
    rig.fake.set_network("/localhost/c$");
    rig.fake.set_network("/wsl.localhost/Ubuntu");
    for legacy in ["/localhost/c$/x", "/wsl.localhost/Ubuntu/y"] {
        add_root(&rig, legacy);
        let text = logical(legacy).to_string_lossy().into_owned();
        assert!(rig.ctx().check_root(&text).is_ok(), "{legacy}");
        assert!(rig.ctx().list(&text, "", 10).is_ok(), "{legacy}");
    }
}

#[test]
fn folder_grant_n27c_same_share_nested_by_path_is_overlap_whatever_the_identities_say() {
    // The grant's identity has no file id, so identity gives no evidence: the path alone decides.
    let rig = net_rig();
    rig.fake.set_ident("/nas/s/a", Some((1, None)));
    rig.try_grant("/nas/s/a", "a1", &["discover"], "session", None).expect("the grant is created");
    rig.fake.set_ident("/nas/s/a/sub", Some((99, Some(1))));
    assert_eq!(pick_code(&rig.ctx(), "/nas/s/a/sub"), Some(Code::Overlap));
    assert_eq!(create_code(&rig, "/nas/s/a/sub", "a2"), Some(Code::Overlap));
}

#[test]
fn folder_grant_n27d_local_and_network_on_different_volumes_are_allowed() {
    let rig = net_rig();
    rig.fake.set_ident("/nas/s/a", Some((99, Some(1))));
    rig.try_grant("/work/proj", "a1", &["discover"], "session", None).expect("the local grant is created");
    picked(&rig, "/nas/s/a");
    rig.try_grant("/nas/s/c", "a2", &["discover"], "session", None).expect("a network grant beside a local one");
}

#[test]
fn folder_grant_n17_network_picks_and_create_hold_no_lock_across_io() {
    let rig = net_rig();
    rig.try_grant("/nas/s/g", "a2", &["discover"], "session", None).expect("a network grant is in memory");
    add_root(&rig, "/nas/s/off");
    let probe = LockProbe { inner: &rig.fake, roots: &rig.lock, grants: &rig.grants, seen: RefCell::new(Vec::new()) };
    let ctx = Ctx {
        fs: &probe,
        ops: &RealOps,
        lock: &rig.lock,
        grants: &rig.grants,
        roots_path: &rig.roots_path,
        env: &rig.env,
        policy: Policy { fold: false, mount_check: false },
        sync: SyncSource::Off,
    };
    let claim = match ctx.grant_pick(Some(logical("/nas/s/a")), NOW).expect("a network claim") {
        GrantPickReply::Picked { claim, .. } => claim,
        other => panic!("{other:?}"),
    };
    assert!(matches!(ctx.pick(Some(logical("/nas/s/c")), AT), Ok(PickReply::Picked { .. })));
    let args = CreateArgs {
        claim,
        subject: sub("assistant", "a1"),
        rights: strs(&["discover"]),
        duration: "session".into(),
        run: None,
        name: None,
        auto: None,
    };
    ctx.grant_create(&args, NOW).expect("the network grant is created");
    let seen = probe.seen.borrow();
    assert!(seen.len() > 20, "the probe saw the calls: {}", seen.len());
    assert!(seen.iter().all(|held| *held == (false, false)), "a lock was held across a file-system call");
}

// ---------------------------------------------------------------------------
// Stage C: the "always" slots through a handle, and the list view
// ---------------------------------------------------------------------------

const EPOCH: &str = "0123456789abcdef0123456789abcdef";

#[test]
fn folder_grant_c6a_always_set_needs_a_live_handle_at_the_current_revision() {
    let rig = Rig::new();
    let live = rig.live("/work/proj", &["discover", "read", "create"], "session");
    assert_eq!(rig.ctx().grant_always_set(&live.handle, "changes", None).ok(), Some(KeptReply { kept: true }));
    let narrowed = rig.ctx().grant_narrow(&live.grant, &strs(&["discover", "read", "create"])).expect("narrowed");
    assert!(narrowed.kept);
    assert_eq!(narrowed.grant.always.changes, false, "a narrow clears the slots");
    assert_eq!(rig.ctx().grant_always_set(&live.handle, "changes", None).err(), Some(Code::GrantExpired));
    let fresh = rig.live("/work/other", &["discover", "read", "create"], "session");
    rig.ctx().run_close(&fresh.run);
    assert_eq!(rig.ctx().grant_always_set(&fresh.handle, "changes", None).err(), Some(Code::BadHandle));
}

#[test]
fn folder_grant_c6b_always_set_refuses_once_undo_handle_missing_right_and_bad_shapes() {
    let rig = Rig::new();
    let run = rig.open_run();
    let once = rig.try_grant("/work/proj", "a1", &["discover", "read", "create"], "once", Some(&run)).expect("a Once grant");
    let once_handle = once.handle.expect("a handle");
    assert_eq!(rig.ctx().grant_always_set(&once_handle, "changes", None).err(), Some(Code::Invalid), "a Once grant has no slot");

    let session = rig.live("/work/other", &["discover", "read", "create"], "session");
    let undo = rig.open_grants(&[&session.grant], true);
    let undo_handle = undo.handles[0].handle.clone();
    assert_eq!(rig.ctx().grant_always_set(&undo_handle, "changes", None).err(), Some(Code::BadHandle), "an undo handle");

    let read_only = rig.live("/work/c1", &["discover", "read"], "session");
    assert_eq!(rig.ctx().grant_always_set(&read_only.handle, "changes", None).err(), Some(Code::NoRight));
    let no_delete = rig.live("/work/c2", &["discover", "read", "create"], "session");
    assert_eq!(rig.ctx().grant_always_set(&no_delete.handle, "delete", Some(EPOCH)).err(), Some(Code::NoRight));

    let good = rig.live("/work/c3", &["discover", "read", "create", "delete"], "session");
    let set = |slot: &str, epoch: Option<&str>| rig.ctx().grant_always_set(&good.handle, slot, epoch).err();
    assert_eq!(set("changes", Some(EPOCH)), Some(Code::Invalid));
    assert_eq!(set("delete", None), Some(Code::Invalid));
    assert_eq!(set("delete", Some("nope")), Some(Code::Invalid));
    assert_eq!(set("delete", Some(&EPOCH.to_uppercase())), Some(Code::Invalid));
    assert_eq!(set("both", None), Some(Code::Invalid));
    assert_eq!(rig.ctx().grant_always_set("not-a-handle", "changes", None).err(), Some(Code::BadHandle));
    assert_eq!(rig.ctx().grant_always_set(&"f".repeat(32), "changes", None).err(), Some(Code::BadHandle));
    assert_eq!(set("changes", None), None);
    assert_eq!(set("delete", Some(EPOCH)), None);
}

#[test]
fn folder_grant_c6b_always_set_on_a_remembered_grant_of_an_unwritable_store_is_not_saved() {
    let rig = Rig::new();
    let (vol, file) = rig.fake.natural_ident("/work/proj");
    let id = "e".repeat(32);
    let grant = Grant {
        id: id.clone(),
        subject: Subject { kind: SubjectKind::Assistant, id: "a1".to_owned() },
        canon: root_text(),
        rights: Rights::parse(&strs(&["discover", "read", "create"])).expect("valid rights"),
        duration: Duration::Remembered,
        at: AT,
        rev: 1,
        state: GrantState::Ok,
        ident: Some(DirIdent { vol, file: Some(file) }),
        chain: None,
        auto: None,
        name: None,
        always: Always::default(),
    };
    lock_grants(&rig.grants).grants.insert(id.clone(), grant);
    let opened = rig.open_grants(&[&id], false);
    assert_eq!(opened.handles.len(), 1, "{:?}", opened.refused.iter().map(|r| r.code).collect::<Vec<_>>());
    assert_eq!(rig.ctx().grant_always_set(&opened.handles[0].handle, "changes", None).err(), Some(Code::NotSaved));
    assert!(!lock_grants(&rig.grants).grants[&id].always.changes, "memory is unchanged");
}

#[test]
fn folder_grant_c6b_the_clear_commands_need_no_run_and_no_handle() {
    let rig = Rig::new();
    assert_eq!(rig.ctx().grant_always_clear(&"9".repeat(32), None).ok(), Some(KeptReply { kept: true }));
    assert_eq!(rig.ctx().grant_always_clear(&"9".repeat(32), Some("zzz")).err(), Some(Code::Invalid));
    assert_eq!(rig.ctx().grants_clear_delete_always(), KeptReply { kept: true });
    let live = rig.live("/work/proj", &["discover", "read", "create", "delete"], "session");
    rig.ctx().grant_always_set(&live.handle, "delete", Some(EPOCH)).expect("set");
    rig.ctx().run_close(&live.run);
    assert_eq!(rig.ctx().grant_always_clear(&live.grant, Some("delete")).ok(), Some(KeptReply { kept: true }));
    assert_eq!(rig.ctx().grants_list().grants[0].always.delete, None);
}

#[test]
fn folder_grant_c7_list_view_carries_name_auto_always() {
    let rig = Rig::new();
    let live = rig.live("/work/proj", &["discover", "read", "create"], "session");
    let value = serde_json::to_value(rig.ctx().grants_list()).expect("the list serializes");
    let expected = serde_json::json!({
        "grants": [{
            "id": live.grant,
            "subject": {"kind": "assistant", "id": "a1"},
            "label": "proj",
            "canon": root_text(),
            "rights": ["discover", "read", "create"],
            "duration": "session",
            "state": "ok",
            "at": AT,
            "name": null,
            "auto": null,
            "always": {"changes": false, "delete": null}
        }],
        "store": "not-held"
    });
    assert_eq!(value, expected);
}
