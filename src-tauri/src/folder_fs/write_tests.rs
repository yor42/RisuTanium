//! Host tests for the write commands (#1269 T6-3a). Rows named `folder_*`;
//! `cargo test --lib folder` selects them. A row whose precondition is missing
//! prints `SKIPPED <row>: <reason>`. "fake" rows run on any host; "real" rows use a
//! host temp directory.
//!
//! The shared fixture `tests/fixtures/folder-write-scenarios.json` is run here
//! against the fake (both final-path modes) and, where tagged, against the host
//! file system; the same file runs in Vitest against the TypeScript wire fake.

use std::collections::{BTreeMap, BTreeSet};
use std::ffi::OsStr;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::mpsc;
use std::sync::Arc;
use std::time::{Duration, Instant};

use serde::Deserialize;
use serde_json::{json, Value};
use tauri::ipc::InvokeBody;

use super::commands::{prepare_args, prepare_write, settle_write, Ctx, PickReply, WriteCall};
use super::fake::{logical, Calls, Fail, Fake, FinalMode, Hold, NodeKind, Op};
use super::grants::{new_state as new_grants, GrantsLock};
use super::roots::{new_state, roots_file_path, EnvInput, Policy, RawEnv, RootsLock};
use super::sync_fence::SyncSource;
use super::walk;
use super::write::{DeleteArgs, MoveArgs, RemoveTempArgs, WriteArgs, WRITE_MAX};
use super::write_record::{WriteRecord, WriteReply, OUTCOME_UNKNOWN};
use super::{mark_of, FolderFs, FolderWriteFs, OsMark, RealFs};
use crate::durable_write::RealOps;

const BOTH: [FinalMode; 2] = [FinalMode::Some, FinalMode::None];
const AT: u64 = 1_700_000_000_000;
const ROOT: &str = "/work/proj";

fn skipped(row: &str, reason: &str) {
    println!("SKIPPED {row}: {reason}");
}

// ---------------------------------------------------------------------------
// Harness
// ---------------------------------------------------------------------------

struct Scratch(PathBuf);

impl Scratch {
    fn new() -> Scratch {
        let path = std::env::temp_dir().join(format!("risu-folder-write-{}", uuid::Uuid::new_v4().simple()));
        fs::create_dir_all(&path).expect("create the scratch directory");
        Scratch(path)
    }

    fn path(&self) -> &Path {
        &self.0
    }
}

impl Drop for Scratch {
    fn drop(&mut self) {
        if self.0.starts_with(std::env::temp_dir()) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }
}

/// A file system, the allow set with one consented root, and a write record.
struct Rig<F: FolderWriteFs> {
    fs: F,
    lock: RootsLock,
    grants: GrantsLock,
    roots_path: PathBuf,
    env: EnvInput,
    policy: Policy,
    root: String,
    rec: WriteRecord,
    /// The folder of a real rig; empty for a fake.
    dir: PathBuf,
    /// Dropped last, after the hold on the roots file.
    _scratch: Vec<Scratch>,
}

impl<F: FolderWriteFs> Rig<F> {
    fn ctx(&self) -> Ctx<'_, F, RealOps> {
        Ctx {
            fs: &self.fs,
            ops: &RealOps,
            lock: &self.lock,
            grants: &self.grants,
            roots_path: &self.roots_path,
            env: &self.env,
            policy: self.policy,
            sync: SyncSource::Off,
        }
    }

    fn go(&self, call: &Call) -> Result<WriteReply, String> {
        exec(&self.ctx(), &self.rec, &self.root, call)
    }
}

fn fake_rig(mode: FinalMode) -> Rig<Fake> {
    fake_rig_with(Fake::new(mode))
}

fn fake_rig_with(fake: Fake) -> Rig<Fake> {
    fake.dir(ROOT).dir("/home/u").dir("/appdata/risu");
    let scratch = Scratch::new();
    let mut rig = Rig {
        fs: fake,
        lock: new_state(),
        grants: new_grants(),
        roots_path: roots_file_path(&scratch.path().join("local")),
        env: Ok(RawEnv {
            app_data: logical("/appdata/risu"),
            app_local_data: logical("/appdata/risu"),
            home: logical("/home/u"),
        }),
        policy: Policy { fold: false, mount_check: false },
        root: String::new(),
        rec: WriteRecord::with_capacity(256),
        dir: PathBuf::new(),
        _scratch: vec![scratch],
    };
    let picked = rig.ctx().pick(Some(logical(ROOT)), AT).expect("the pick passes");
    rig.root = match picked {
        PickReply::Picked { canon, .. } => canon,
        other => panic!("{other:?}"),
    };
    rig
}

fn real_rig() -> Rig<RealFs> {
    let dirs = Scratch::new();
    let folder = Scratch::new();
    let canon = fs::canonicalize(folder.path()).unwrap();
    let mut rig = Rig {
        fs: RealFs,
        lock: new_state(),
        grants: new_grants(),
        roots_path: roots_file_path(&dirs.path().join("local")),
        env: Ok(RawEnv {
            app_data: dirs.path().join("roaming"),
            app_local_data: dirs.path().join("local"),
            home: dirs.path().join("no-home"),
        }),
        policy: Policy::host(),
        root: String::new(),
        rec: WriteRecord::with_capacity(256),
        dir: canon.clone(),
        _scratch: vec![folder, dirs],
    };
    let picked = rig.ctx().pick(Some(canon), AT).expect("the pick passes");
    rig.root = match picked {
        PickReply::Picked { canon, .. } => canon,
        other => panic!("{other:?}"),
    };
    rig
}

fn sha(text: &str) -> String {
    walk::sha256_hex(text.as_bytes())
}

fn tmp(n: u64) -> String {
    format!(".rt-{n:016x}.tmp")
}

fn tok(n: u64) -> String {
    format!("{n:016x}")
}

#[derive(Clone, Debug)]
enum Call {
    Write { rel: String, expect: String, tmp: String, body: Vec<u8>, mode: Option<i64> },
    Move { from: String, to: String, expect: String, token: String },
    Delete { rel: String, expect: String, token: String },
    RemoveTemp { dir: String, tmp: String, token: String },
    Forget,
}

fn wr(rel: &str, expect: &str, n: u64, body: &str) -> Call {
    Call::Write { rel: rel.into(), expect: expect.into(), tmp: tmp(n), body: body.as_bytes().to_vec(), mode: None }
}

fn wr_mode(rel: &str, n: u64, body: &str, mode: i64) -> Call {
    Call::Write { rel: rel.into(), expect: "absent".into(), tmp: tmp(n), body: body.as_bytes().to_vec(), mode: Some(mode) }
}

fn mv(from: &str, to: &str, expect: &str, n: u64) -> Call {
    Call::Move { from: from.into(), to: to.into(), expect: expect.into(), token: tok(n) }
}

fn del(rel: &str, expect: &str, n: u64) -> Call {
    Call::Delete { rel: rel.into(), expect: expect.into(), token: tok(n) }
}

fn rt(dir: &str, temp: &str, n: u64) -> Call {
    Call::RemoveTemp { dir: dir.into(), tmp: temp.into(), token: tok(n) }
}

/// One call through the same steps the command runs: prepare, then the record.
fn exec<F: FolderWriteFs>(ctx: &Ctx<'_, F, RealOps>, rec: &WriteRecord, root: &str, call: &Call) -> Result<WriteReply, String> {
    match call {
        Call::Write { rel, expect, tmp, body, mode } => {
            let args = WriteArgs {
                root: Some(root.into()),
                handle: None,
                rel: rel.clone(),
                expect_pre_hash: expect.clone(),
                tmp: tmp.clone(),
                size: body.len() as u64,
                mode: *mode,
                auto: false,
            };
            let header = serde_json::to_string(&args).unwrap();
            let c = prepare_write(true, Some(&header), &InvokeBody::Raw(body.clone()))?;
            rec.settle(&c.token, c.fp, || ctx.write(&c.args, &c.body))
        }
        Call::Move { from, to, expect, token } => {
            let args = MoveArgs { root: Some(root.into()), handle: None, from: from.clone(), to: to.clone(), expect_pre_hash: expect.clone(), token: token.clone() };
            let c = prepare_args(true, "folder_move", args)?;
            rec.settle(&c.token, c.fp, || ctx.mv(&c.args))
        }
        Call::Delete { rel, expect, token } => {
            let args = DeleteArgs { root: Some(root.into()), handle: None, rel: rel.clone(), expect_pre_hash: expect.clone(), token: token.clone() };
            let c = prepare_args(true, "folder_delete", args)?;
            rec.settle(&c.token, c.fp, || ctx.delete(&c.args))
        }
        Call::RemoveTemp { dir, tmp, token } => {
            let args = RemoveTempArgs { root: Some(root.into()), handle: None, dir: dir.clone(), tmp: tmp.clone(), token: token.clone() };
            let c = prepare_args(true, "folder_remove_temp", args)?;
            rec.settle(&c.token, c.fp, || ctx.remove_temp(&c.args))
        }
        Call::Forget => {
            ctx.forget(root);
            Ok(WriteReply::Flushed { flushed: true })
        }
    }
}

fn ok() -> Result<WriteReply, String> {
    Ok(WriteReply::Flushed { flushed: true })
}

fn err(code: &str) -> Result<WriteReply, String> {
    Err(code.to_owned())
}

fn abs(rel: &str) -> String {
    format!("{ROOT}/{rel}")
}

fn count(ops: &[Op], wanted: &Op) -> usize {
    ops.iter().filter(|op| *op == wanted).count()
}

/// Since `before`, no call reached below the root: no lstat of a name, listing,
/// read or write-side call (the root check itself opens the root).
fn nothing_below_root(fake: &Fake, before: Calls) {
    let calls = fake.calls();
    assert_eq!(
        (calls.lstat_at - before.lstat_at, calls.list - before.list, calls.read - before.read, calls.write - before.write),
        (0, 0, 0, 0),
        "{calls:?}"
    );
}

// ---------------------------------------------------------------------------
// Replace and create (fake)
// ---------------------------------------------------------------------------

#[test]
fn folder_r13a_a_replace_commits_in_the_documented_order_with_no_handle_open_at_the_rename() {
    for mode in BOTH {
        let rig = fake_rig(mode);
        rig.fs.file(&abs("a.txt"), b"old");
        rig.fs.clear_ops();
        assert_eq!(rig.go(&wr("a.txt", &sha("old"), 1, "new")), ok(), "{mode:?}");
        assert_eq!(rig.fs.bytes_of(&abs("a.txt")), Some(b"new".to_vec()));
        assert!(rig.fs.temps_in(ROOT).is_empty(), "no .rt- name is left");
        let opened = if mode == FinalMode::Some { Op::OpenDelete } else { Op::OpenFile };
        assert_eq!(
            rig.fs.ops(),
            vec![
                opened,
                Op::CloseFile,
                Op::CreateTemp { mode: 0o644 },
                Op::WriteTemp,
                Op::SetMode(0o644),
                Op::SyncTemp,
                Op::CloseTemp,
                Op::OpenFile,
                Op::CloseFile,
                Op::RenameReplace,
                Op::SyncDir,
            ],
            "{mode:?}"
        );
        assert_eq!(rig.fs.open_handles(), 0);
    }
}

#[test]
fn folder_r13b_a_hash_mismatch_is_changed_and_unlinks_the_temp() {
    for mode in BOTH {
        let rig = fake_rig(mode);
        rig.fs.file(&abs("a.txt"), b"old");
        assert_eq!(rig.go(&wr("a.txt", &sha("keep"), 1, "new")), err("changed"), "{mode:?}");
        assert_eq!(rig.fs.bytes_of(&abs("a.txt")), Some(b"old".to_vec()));
        assert!(rig.fs.temps_in(ROOT).is_empty());
        assert_eq!(count(&rig.fs.ops(), &Op::UnlinkAt), 1);
    }
}

#[test]
fn folder_r13c_a_target_swapped_to_a_new_identity_after_the_precheck_is_changed() {
    for mode in BOTH {
        let rig = fake_rig(mode);
        rig.fs.file(&abs("a.txt"), b"old");
        rig.fs.after_sync_temp(|s| s.replace(&abs("a.txt"), NodeKind::File(b"swapped".to_vec())));
        assert_eq!(rig.go(&wr("a.txt", &sha("old"), 1, "new")), err("changed"), "{mode:?}");
        assert_eq!(rig.fs.bytes_of(&abs("a.txt")), Some(b"swapped".to_vec()));
        assert!(rig.fs.temps_in(ROOT).is_empty());
    }
}

#[test]
fn folder_r13d_a_target_changed_during_the_temp_write_is_changed() {
    for mode in BOTH {
        let rig = fake_rig(mode);
        rig.fs.file(&abs("a.txt"), b"old");
        rig.fs.after_sync_temp(|s| s.set_bytes(&abs("a.txt"), b"edited"));
        assert_eq!(rig.go(&wr("a.txt", &sha("old"), 1, "new")), err("changed"), "{mode:?}");
        assert_eq!(rig.fs.bytes_of(&abs("a.txt")), Some(b"edited".to_vec()));
        assert!(rig.fs.temps_in(ROOT).is_empty());
    }
}

#[test]
fn folder_r13e_a_file_appearing_inside_the_rename_call_is_changed_and_stays_intact() {
    for mode in BOTH {
        let rig = fake_rig(mode);
        rig.fs.before_rename(|s| s.put(&abs("n.txt"), NodeKind::File(b"theirs".to_vec())));
        assert_eq!(rig.go(&wr("n.txt", "absent", 1, "mine")), err("changed"), "{mode:?}");
        assert_eq!(rig.fs.bytes_of(&abs("n.txt")), Some(b"theirs".to_vec()));
        assert!(rig.fs.temps_in(ROOT).is_empty());
    }
}

#[test]
fn folder_r13f_a_create_without_no_replace_links_and_without_links_is_unsupported() {
    let rig = fake_rig(FinalMode::None);
    rig.fs.no_replace(true);
    assert_eq!(rig.go(&wr("n.txt", "absent", 1, "mine")), ok());
    assert_eq!(rig.fs.bytes_of(&abs("n.txt")), Some(b"mine".to_vec()));
    assert!(rig.fs.temps_in(ROOT).is_empty(), "the temp is unlinked after the link");
    let ops = rig.fs.ops();
    assert_eq!((count(&ops, &Op::LinkAt), count(&ops, &Op::UnlinkAt)), (1, 1));

    let none = fake_rig(FinalMode::None);
    none.fs.no_replace(true);
    none.fs.no_link(true);
    assert_eq!(none.go(&wr("n.txt", "absent", 1, "mine")), err("unsupported-fs"));
    assert!(!none.fs.exists(&abs("n.txt")), "nothing is written");
    assert!(none.fs.temps_in(ROOT).is_empty(), "no temp is left");
}

#[test]
fn folder_r13h_a_create_makes_missing_levels_and_refuses_what_exists() {
    for mode in BOTH {
        let rig = fake_rig(mode);
        rig.fs.clear_ops();
        assert_eq!(rig.go(&wr("p/q/n.txt", "absent", 1, "mine")), ok(), "{mode:?}");
        assert_eq!(rig.fs.bytes_of(&abs("p/q/n.txt")), Some(b"mine".to_vec()));
        assert_eq!(count(&rig.fs.ops(), &Op::MkdirAt), 2);
        // The root and both new levels changed their entry lists, so each is flushed.
        assert_eq!(count(&rig.fs.ops(), &Op::SyncDir), 3, "{mode:?}");

        rig.fs.file(&abs("a.txt"), b"old").dir(&abs("d"));
        assert_eq!(rig.go(&wr("a.txt", "absent", 2, "x")), err("changed"));
        assert_eq!(rig.go(&wr("d", "absent", 3, "x")), err("changed"));
        assert_eq!(rig.go(&wr("a.txt/x.txt", "absent", 4, "x")), err("invalid"), "a file mid-path");
        rig.fs.link(&abs("l.txt"), &abs("a.txt"));
        assert_eq!(rig.go(&wr("l.txt", "absent", 5, "x")), err("link"));
        assert!(rig.fs.temps_in(ROOT).is_empty());
    }
    let insensitive = fake_rig_with(Fake::new(FinalMode::Some).insensitive());
    insensitive.fs.file(&abs("a.txt"), b"old");
    assert_eq!(insensitive.go(&wr("A.txt", "absent", 1, "x")), err("not-exact"));
}

#[test]
fn folder_r13i_a_name_already_at_tmp_is_io_and_survives() {
    for mode in BOTH {
        let rig = fake_rig(mode);
        rig.fs.file(&abs("a.txt"), b"old").file(&abs(&tmp(1)), b"someone else's");
        assert_eq!(rig.go(&wr("a.txt", &sha("old"), 1, "new")), err("io"), "{mode:?}");
        assert_eq!(rig.fs.bytes_of(&abs(&tmp(1))), Some(b"someone else's".to_vec()));
        assert_eq!(rig.go(&wr("n.txt", "absent", 1, "new")), err("invalid"), "the token is spent on another call");
        assert_eq!(rig.go(&wr("n.txt", "absent", 2, "new")), ok());
        rig.fs.file(&abs(&tmp(3)), b"kept");
        assert_eq!(rig.go(&wr("m.txt", "absent", 3, "new")), err("io"));
        assert_eq!(rig.fs.bytes_of(&abs(&tmp(3))), Some(b"kept".to_vec()));
        assert_eq!(count(&rig.fs.ops(), &Op::UnlinkAt), 0, "a pre-existing temp is never unlinked");
    }
}

#[test]
fn folder_r13m_a_create_whose_commit_is_held_is_in_use_and_writes_nothing() {
    for mode in BOTH {
        let rig = fake_rig(mode);
        // The writer holds the temp at the commit; the temp's own unlink is refused too, so it stays.
        rig.fs.hold(&abs(&tmp(1)), Hold::Read);
        assert_eq!(rig.go(&wr("n.txt", "absent", 1, "mine")), err("in-use"), "{mode:?}");
        assert!(!rig.fs.exists(&abs("n.txt")), "{mode:?}");
    }
}

#[test]
fn folder_r13j_the_body_budget_is_five_mib_and_refuses_before_any_op() {
    let rig = fake_rig(FinalMode::None);
    let exactly = "a".repeat(walk::PER_FILE_MAX as usize);
    assert_eq!(rig.go(&wr("big.txt", "absent", 1, &exactly)), ok());
    assert_eq!(rig.fs.bytes_of(&abs("big.txt")).map(|b| b.len()), Some(walk::PER_FILE_MAX as usize));
    let over = fake_rig(FinalMode::None);
    let before = over.fs.calls();
    assert_eq!(over.go(&wr("big.txt", "absent", 1, &"a".repeat(walk::PER_FILE_MAX as usize + 1))), err("too-large"));
    assert_eq!(over.fs.calls().lstat_at, before.lstat_at);
    nothing_below_root(&over.fs, before);
}

#[test]
fn folder_r13k_a_failed_directory_flush_still_commits() {
    for mode in BOTH {
        let rig = fake_rig(mode);
        rig.fs.file(&abs("a.txt"), b"old");
        rig.fs.fail_next("sync_dir", Fail::Io);
        assert_eq!(rig.go(&wr("a.txt", &sha("old"), 1, "new")), Ok(WriteReply::Flushed { flushed: false }), "{mode:?}");
        assert_eq!(rig.fs.bytes_of(&abs("a.txt")), Some(b"new".to_vec()));
    }
}

// ---------------------------------------------------------------------------
// Move, delete, remove_temp (fake)
// ---------------------------------------------------------------------------

#[test]
fn folder_r14a_a_move_never_replaces() {
    for mode in BOTH {
        let rig = fake_rig(mode);
        rig.fs.file(&abs("a.txt"), b"old").file(&abs("b.txt"), b"keep");
        assert_eq!(rig.go(&mv("a.txt", "b.txt", &sha("old"), 1)), err("changed"), "{mode:?}");
        assert_eq!(rig.fs.bytes_of(&abs("a.txt")), Some(b"old".to_vec()));
        assert_eq!(rig.fs.bytes_of(&abs("b.txt")), Some(b"keep".to_vec()));
        rig.fs.before_rename(|s| s.put(&abs("c.txt"), NodeKind::File(b"theirs".to_vec())));
        assert_eq!(rig.go(&mv("a.txt", "c.txt", &sha("old"), 2)), err("changed"));
        assert_eq!(rig.fs.bytes_of(&abs("a.txt")), Some(b"old".to_vec()));
        assert_eq!(rig.fs.bytes_of(&abs("c.txt")), Some(b"theirs".to_vec()));
    }
}

#[test]
fn folder_r14b_a_move_checks_the_source_and_creates_levels() {
    for mode in BOTH {
        let rig = fake_rig(mode);
        rig.fs.file(&abs("a.txt"), b"old");
        assert_eq!(rig.go(&mv("a.txt", "b.txt", &sha("keep"), 1)), err("changed"), "{mode:?}");
        assert_eq!(rig.go(&mv("a.txt", "a.txt", &sha("old"), 2)), err("invalid"));
        assert_eq!(rig.go(&mv("a.txt", "p/q/b.txt", &sha("old"), 3)), ok(), "{mode:?}");
        assert_eq!(rig.fs.bytes_of(&abs("p/q/b.txt")), Some(b"old".to_vec()));
        assert!(!rig.fs.exists(&abs("a.txt")));
        assert_eq!(rig.fs.open_handles(), 0);
    }
}

#[test]
fn folder_r14h_a_move_flushes_both_parents_and_every_new_level() {
    for mode in BOTH {
        let rig = fake_rig(mode);
        rig.fs.file(&abs("s/a.txt"), b"old");
        rig.fs.clear_ops();
        assert_eq!(rig.go(&mv("s/a.txt", "t/u/b.txt", &sha("old"), 1)), ok(), "{mode:?}");
        // The root, both new levels and the source's parent.
        assert_eq!(count(&rig.fs.ops(), &Op::SyncDir), 4, "{mode:?}");
    }
}

#[test]
fn folder_r14c_a_delete_removes_a_file_only() {
    for mode in BOTH {
        let rig = fake_rig(mode);
        rig.fs.file(&abs("a.txt"), b"old").dir(&abs("d")).file(&abs("target.txt"), b"t");
        rig.fs.link(&abs("l.txt"), &abs("target.txt"));
        assert_eq!(rig.go(&del("d", &sha("old"), 1)), err("changed"), "{mode:?}");
        assert!(rig.fs.exists(&abs("d")));
        assert_eq!(rig.go(&del("l.txt", &sha("t"), 2)), err("link"));
        assert!(rig.fs.exists(&abs("l.txt")) && rig.fs.exists(&abs("target.txt")));
        assert_eq!(rig.go(&del("a.txt", &sha("keep"), 3)), err("changed"));
        assert!(rig.fs.exists(&abs("a.txt")));
        rig.fs.clear_ops();
        assert_eq!(rig.go(&del("a.txt", &sha("old"), 4)), ok());
        assert!(!rig.fs.exists(&abs("a.txt")));
        let ops = rig.fs.ops();
        let unlink = ops.iter().position(|op| *op == Op::UnlinkAt).unwrap();
        let closes = ops[..unlink].iter().filter(|op| **op == Op::CloseFile).count();
        let opens = ops[..unlink].iter().filter(|op| matches!(op, Op::OpenFile | Op::OpenDelete)).count();
        assert_eq!((opens, closes), (2, 2), "every handle is closed before the unlink: {ops:?}");
    }
}

#[test]
fn folder_r14g_a_delete_target_swapped_to_a_directory_before_the_delete_open_is_invalid_and_kept() {
    // Only the final-path mode opens the target with delete access.
    let rig = fake_rig(FinalMode::Some);
    rig.fs.file(&abs("a.txt"), b"old");
    rig.fs.before_open(&abs("a.txt"), |s| s.replace(&abs("a.txt"), NodeKind::Dir));
    assert_eq!(rig.go(&del("a.txt", &sha("old"), 1)), err("invalid"));
    assert_eq!(count(&rig.fs.ops(), &Op::UnlinkAt), 0, "nothing was unlinked");
    assert!(rig.fs.exists(&abs("a.txt")));
    assert_eq!(rig.fs.open_handles(), 0);
}

#[test]
fn folder_r19x_the_floor_beats_the_body_budget() {
    for mode in BOTH {
        let rig = fake_rig(mode);
        let before = rig.fs.calls();
        let body = "a".repeat(WRITE_MAX as usize + 1);
        assert_eq!(rig.go(&wr(".git/config", "absent", 1, &body)), err("floor"), "{mode:?}");
        nothing_below_root(&rig.fs, before);
    }
}

#[test]
fn folder_r14d_remove_temp_is_idempotent_and_refuses_what_is_not_a_temp() {
    for mode in BOTH {
        let rig = fake_rig(mode);
        rig.fs.file(&abs(&tmp(9)), b"x").dir(&abs("x.pem")).file(&abs(&format!("x.pem/{}", tmp(9))), b"y");
        rig.fs.file(&abs("target.txt"), b"t").link(&abs(&tmp(8)), &abs("target.txt"));
        let gone = Ok(WriteReply::Removed { removed: false, flushed: true });
        assert_eq!(rig.go(&rt("", &tmp(9), 1)), Ok(WriteReply::Removed { removed: true, flushed: true }), "{mode:?}");
        assert!(!rig.fs.exists(&abs(&tmp(9))));
        assert_eq!(rig.go(&rt("", &tmp(9), 2)), gone);
        assert_eq!(rig.go(&rt("nope", &tmp(9), 3)), gone, "a missing directory");
        assert_eq!(rig.go(&rt("", &tmp(8), 4)), err("link"));
        assert!(rig.fs.exists(&abs(&tmp(8))) && rig.fs.exists(&abs("target.txt")));
        assert_eq!(rig.go(&rt("", "a.txt", 5)), err("invalid"));
        assert_eq!(rig.go(&rt("x.pem", &tmp(9), 6)), Ok(WriteReply::Removed { removed: true, flushed: true }));
    }
}

#[test]
fn folder_r14e_a_move_without_no_replace_is_unsupported_and_never_links() {
    let rig = fake_rig(FinalMode::None);
    rig.fs.file(&abs("a.txt"), b"old");
    rig.fs.no_replace(true);
    assert_eq!(rig.go(&mv("a.txt", "b.txt", &sha("old"), 1)), err("unsupported-fs"));
    assert_eq!(rig.fs.bytes_of(&abs("a.txt")), Some(b"old".to_vec()));
    assert!(!rig.fs.exists(&abs("b.txt")));
    assert_eq!(count(&rig.fs.ops(), &Op::LinkAt), 0);
}

#[test]
fn folder_r14f_a_case_only_move_is_not_exact() {
    for mode in BOTH {
        let rig = fake_rig_with(Fake::new(mode).insensitive());
        rig.fs.file(&abs("a.txt"), b"old");
        assert_eq!(rig.go(&mv("a.txt", "A.txt", &sha("old"), 1)), err("not-exact"), "{mode:?}");
        assert_eq!(rig.fs.bytes_of(&abs("a.txt")), Some(b"old".to_vec()));
    }
}

// ---------------------------------------------------------------------------
// In use, read-only, mode, temp placement (fake)
// ---------------------------------------------------------------------------

#[test]
fn folder_r16a_a_writer_sharing_read_only_is_in_use() {
    // A probing volume refuses at the probe, before any temp exists.
    let rig = fake_rig(FinalMode::Some);
    rig.fs.file(&abs("a.txt"), b"old");
    rig.fs.hold(&abs("a.txt"), Hold::Read);
    for call in [wr("a.txt", &sha("old"), 1, "new"), del("a.txt", &sha("old"), 2), mv("a.txt", "b.txt", &sha("old"), 3)] {
        assert_eq!(rig.go(&call), err("in-use"), "{call:?}");
    }
    assert_eq!(rig.fs.bytes_of(&abs("a.txt")), Some(b"old".to_vec()));
    assert_eq!(count(&rig.fs.ops(), &Op::CreateTemp { mode: 0o644 }), 0);
    // A volume without a probe refuses the commit; the temp is removed.
    let late = fake_rig(FinalMode::None);
    late.fs.file(&abs("a.txt"), b"old");
    late.fs.hold(&abs("a.txt"), Hold::Read);
    assert_eq!(late.go(&wr("a.txt", &sha("old"), 1, "new")), err("in-use"));
    assert!(late.fs.temps_in(ROOT).is_empty());
    assert_eq!(late.go(&del("a.txt", &sha("old"), 2)), err("in-use"));
    assert_eq!(late.go(&mv("a.txt", "b.txt", &sha("old"), 3)), err("in-use"));
    assert_eq!(late.fs.bytes_of(&abs("a.txt")), Some(b"old".to_vec()));
}

#[test]
fn folder_r16b_a_writer_sharing_everything_is_in_use_at_the_probe() {
    let rig = fake_rig(FinalMode::Some);
    rig.fs.file(&abs("a.txt"), b"old");
    rig.fs.hold(&abs("a.txt"), Hold::All);
    for call in [wr("a.txt", &sha("old"), 1, "new"), del("a.txt", &sha("old"), 2), mv("a.txt", "b.txt", &sha("old"), 3)] {
        assert_eq!(rig.go(&call), err("in-use"), "{call:?}");
    }
    assert_eq!(rig.fs.bytes_of(&abs("a.txt")), Some(b"old".to_vec()));
    assert!(rig.fs.ops().iter().all(|op| !matches!(op, Op::CreateTemp { .. })), "no create_temp in the log");
    assert!(rig.fs.temps_in(ROOT).is_empty());
}

#[test]
fn folder_r19t_remove_temp_runs_in_odd_names_and_stops_at_the_floor() {
    let rig = fake_rig(FinalMode::None);
    rig.fs.file(&abs(&format!("x.pem/{}", tmp(1))), b"y").file(&abs(&format!("id_rsa_old/{}", tmp(1))), b"y");
    assert_eq!(rig.go(&rt("x.pem", &tmp(1), 1)), Ok(WriteReply::Removed { removed: true, flushed: true }));
    assert_eq!(rig.go(&rt("id_rsa_old", &tmp(1), 2)), Ok(WriteReply::Removed { removed: true, flushed: true }));
    for (i, dir) in [".git", ".ssh", "a/.git/b"].into_iter().enumerate() {
        let before = rig.fs.calls().lstat_at;
        assert_eq!(rig.go(&rt(dir, &tmp(1), 3 + i as u64)), err("floor"), "{dir}");
        assert_eq!(rig.fs.calls().lstat_at, before);
    }
}

#[test]
fn folder_r22_a_read_only_target_refuses_replace_and_delete_before_any_temp() {
    for mode in BOTH {
        let rig = fake_rig(mode);
        rig.fs.file(&abs("a.txt"), b"old").file(&abs("b.txt"), b"old");
        rig.fs.set_attrs(&abs("a.txt"), 1);
        rig.fs.set_perm(&abs("b.txt"), Some(0o444));
        for (n, rel) in [(1, "a.txt"), (3, "b.txt")] {
            assert_eq!(rig.go(&wr(rel, &sha("old"), n, "new")), err("read-only"), "{mode:?} {rel}");
            assert_eq!(rig.go(&del(rel, &sha("old"), n + 1)), err("read-only"), "{mode:?} {rel}");
        }
        assert!(rig.fs.ops().iter().all(|op| !matches!(op, Op::CreateTemp { .. })));
        assert_eq!(rig.fs.bytes_of(&abs("a.txt")), Some(b"old".to_vec()));
        // The attribute of a directory is never read (OneDrive marks its directories).
        rig.fs.file(&abs("d/x.txt"), b"old");
        rig.fs.set_attrs(&abs("d"), 1);
        rig.fs.set_perm(&abs("d"), Some(0o555));
        assert_eq!(rig.go(&wr("d/x.txt", &sha("old"), 5, "new")), ok());
        assert_eq!(rig.go(&wr("d/n.txt", "absent", 6, "new")), ok());
    }
}

#[test]
fn folder_r22m_a_read_only_source_moves() {
    for mode in BOTH {
        let rig = fake_rig(mode);
        rig.fs.file(&abs("a.txt"), b"old").file(&abs("b.txt"), b"old");
        rig.fs.set_attrs(&abs("a.txt"), 1);
        rig.fs.set_perm(&abs("b.txt"), Some(0o444));
        assert_eq!(rig.go(&mv("a.txt", "c.txt", &sha("old"), 1)), ok(), "{mode:?}");
        assert_eq!(rig.go(&mv("b.txt", "d.txt", &sha("old"), 2)), ok());
        assert_eq!(rig.fs.bytes_of(&abs("c.txt")), Some(b"old".to_vec()));
        assert_eq!(rig.fs.perm_of(&abs("d.txt")), Some(0o444));
    }
}

#[test]
fn folder_r23_the_end_bits_are_the_targets_or_the_requested_mode() {
    for mode in BOTH {
        let rig = fake_rig(mode);
        rig.fs.file(&abs("a.txt"), b"old").set_perm(&abs("a.txt"), Some(0o775));
        assert_eq!(rig.go(&wr("a.txt", &sha("old"), 1, "new")), ok(), "{mode:?}");
        assert_eq!(rig.fs.perm_of(&abs("a.txt")), Some(0o775));
        assert_eq!(rig.go(&wr_mode("b.txt", 2, "x", 0o664)), ok());
        assert_eq!(rig.fs.perm_of(&abs("b.txt")), Some(0o664));
        assert_eq!(rig.go(&wr("c.txt", "absent", 3, "x")), ok());
        assert_eq!(rig.fs.perm_of(&abs("c.txt")), Some(0o644));
        let with_hash = Call::Write { rel: "a.txt".into(), expect: sha("new"), tmp: tmp(4), body: b"x".to_vec(), mode: Some(0o600) };
        assert_eq!(rig.go(&with_hash), err("invalid"), "a mode goes only with absent");
        assert_eq!(rig.go(&wr_mode("e.txt", 5, "x", 0o1000)), err("invalid"));
        assert_eq!(rig.go(&wr_mode("e.txt", 6, "x", -1)), err("invalid"));
    }
}

#[test]
fn folder_r23p_the_temp_is_born_with_no_wider_bits_than_the_target() {
    let rig = fake_rig(FinalMode::None);
    rig.fs.file(&abs("a.txt"), b"old").set_perm(&abs("a.txt"), Some(0o600));
    assert_eq!(rig.go(&wr("a.txt", &sha("old"), 1, "new")), ok());
    assert_eq!(count(&rig.fs.ops(), &Op::CreateTemp { mode: 0o600 }), 1);
    assert_eq!(rig.go(&wr_mode("b.txt", 2, "x", 0o600)), ok());
    assert_eq!(count(&rig.fs.ops(), &Op::CreateTemp { mode: 0o600 }), 2);
    assert_eq!(rig.go(&wr("c.txt", "absent", 3, "x")), ok());
    assert_eq!(count(&rig.fs.ops(), &Op::CreateTemp { mode: 0o666 }), 1);
    // Directly: the fake's temp starts at the requested bits narrowed by its umask.
    let dir = rig.fs.open_root(&logical(ROOT)).unwrap();
    let _held = rig.fs.create_temp(&dir, OsStr::new("probe.tmp"), 0o600).unwrap();
    assert!(rig.fs.perm_of(&abs("probe.tmp")).unwrap() & !0o600 == 0);
}

#[test]
fn folder_r23h_the_hash_reply_carries_the_permission_bits_without_the_special_ones() {
    let rig = fake_rig(FinalMode::None);
    rig.fs.file(&abs("a.txt"), b"old").set_perm(&abs("a.txt"), Some(0o2755));
    let reply = walk::hash(&rig.fs, &logical(ROOT), "a.txt", false).unwrap();
    assert_eq!(reply.mode, Some(0o755));
    rig.fs.set_perm(&abs("a.txt"), None);
    assert_eq!(walk::hash(&rig.fs, &logical(ROOT), "a.txt", false).unwrap().mode, None);
}

#[test]
fn folder_r24_the_tmp_grammar_a_long_leaf_and_an_escaped_temp() {
    let rig = fake_rig(FinalMode::Some);
    for bad in [
        "a.txt",
        ".rt-.tmp",
        ".rt-0123456789abcde.tmp",
        ".rt-0123456789abcdef0.tmp",
        ".rt-0123456789ABCDEF.tmp",
        ".rt-0123456789abcdeg.tmp",
        "x.rt-0123456789abcdef.tmp",
        ".rt-0123456789abcdef.tmp ",
        ".rt-0123456789abcdef.TMP",
    ] {
        let call = Call::Write { rel: "n.txt".into(), expect: "absent".into(), tmp: bad.into(), body: Vec::new(), mode: None };
        assert_eq!(rig.go(&call), err("invalid"), "{bad:?}");
    }
    let long = "l".repeat(250);
    assert_eq!(rig.go(&wr(&long, "absent", 1, "x")), ok());
    // The temp's final path leaves the folder: changed, temp unlinked, no rename.
    rig.fs.redirect_temp_final("/elsewhere/x");
    assert_eq!(rig.go(&wr("n.txt", "absent", 2, "x")), err("changed"));
    assert!(rig.fs.temps_in(ROOT).is_empty());
    assert_eq!(count(&rig.fs.ops(), &Op::RenameNoReplace), 1, "only the long-leaf create renamed");
}

#[test]
fn folder_r19w_every_floor_row_gives_the_fixture_verdict_before_any_op() {
    #[derive(Deserialize)]
    struct Rows {
        ops: Vec<Row>,
    }
    #[derive(Deserialize)]
    struct Row {
        op: String,
        path: String,
        to: Option<String>,
        verdict: String,
    }
    let rows: Rows = serde_json::from_str(include_str!("../../tests/fixtures/folder-floor-cases.json")).unwrap();
    let held = sha("held");
    let mut seen = 0;
    for row in rows.ops.iter().filter(|r| matches!(r.op.as_str(), "write" | "delete" | "move")) {
        seen += 1;
        for mode in BOTH {
            let rig = fake_rig(mode);
            // A move is tried as the source and as the destination.
            let calls = match row.op.as_str() {
                "write" => vec![wr(&row.path, "absent", 1, "x")],
                "delete" => vec![del(&row.path, &held, 1)],
                _ => vec![mv(&row.path, row.to.as_deref().unwrap(), &held, 1)],
            };
            for call in calls {
                let before = rig.fs.calls();
                let reply = rig.go(&call);
                if row.verdict == "floor" {
                    assert_eq!(reply, err("floor"), "{row:?} {mode:?}", row = (&row.op, &row.path, &row.to));
                    nothing_below_root(&rig.fs, before);
                } else {
                    assert_ne!(reply, err("floor"), "{row:?}", row = (&row.op, &row.path, &row.to));
                }
            }
        }
    }
    assert!(seen >= 20, "{seen}");
}

// ---------------------------------------------------------------------------
// The write record (rec) and the sync seams
// ---------------------------------------------------------------------------

fn fp(n: u8) -> [u8; 32] {
    [n; 32]
}

fn flushed() -> WriteReply {
    WriteReply::Flushed { flushed: true }
}

#[test]
fn folder_r25a_a_resent_write_returns_the_first_reply_and_touches_the_disk_once() {
    for mode in BOTH {
        let rig = fake_rig(mode);
        rig.fs.file(&abs("a.txt"), b"old");
        let replace = wr("a.txt", &sha("old"), 1, "new");
        assert_eq!(rig.go(&replace), ok(), "{mode:?}");
        assert_eq!(rig.go(&replace), ok(), "the re-send");
        let create = wr("n.txt", "absent", 2, "mine");
        assert_eq!(rig.go(&create), ok());
        assert_eq!(rig.go(&create), ok());
        let ops = rig.fs.ops();
        assert_eq!(ops.iter().filter(|op| matches!(op, Op::CreateTemp { .. })).count(), 2);
        assert_eq!((count(&ops, &Op::RenameReplace), count(&ops, &Op::RenameNoReplace)), (1, 1));
        assert_eq!(rig.fs.bytes_of(&abs("a.txt")), Some(b"new".to_vec()));
        assert_eq!(rig.fs.bytes_of(&abs("n.txt")), Some(b"mine".to_vec()));
    }
}

#[test]
fn folder_r25b_c_d_a_resent_move_delete_and_remove_temp_run_once() {
    for mode in BOTH {
        let rig = fake_rig(mode);
        rig.fs.file(&abs("a.txt"), b"old").file(&abs("z.txt"), b"zed").file(&abs(&tmp(9)), b"x");
        let moved = mv("a.txt", "b.txt", &sha("old"), 1);
        assert_eq!((rig.go(&moved), rig.go(&moved)), (ok(), ok()), "{mode:?}");
        assert_eq!(count(&rig.fs.ops(), &Op::RenameNoReplace), 1);
        assert_eq!(rig.fs.bytes_of(&abs("b.txt")), Some(b"old".to_vec()));
        rig.fs.clear_ops();
        let deleted = del("z.txt", &sha("zed"), 2);
        assert_eq!((rig.go(&deleted), rig.go(&deleted)), (ok(), ok()));
        assert_eq!(count(&rig.fs.ops(), &Op::UnlinkAt), 1);
        rig.fs.clear_ops();
        let removed = rt("", &tmp(9), 3);
        let done = Ok(WriteReply::Removed { removed: true, flushed: true });
        assert_eq!((rig.go(&removed), rig.go(&removed)), (done.clone(), done));
        assert_eq!(count(&rig.fs.ops(), &Op::UnlinkAt), 1);
    }
}

#[test]
fn folder_r25e_a_token_reused_with_other_arguments_is_invalid_with_no_io() {
    let rig = fake_rig(FinalMode::None);
    rig.fs.file(&abs("a.txt"), b"old").file(&abs("b.txt"), b"old");
    let first = wr("a.txt", &sha("old"), 1, "new");
    assert_eq!(rig.go(&first), ok());
    let ops = rig.fs.ops().len();
    let calls = rig.fs.calls();
    assert_eq!(rig.go(&wr("b.txt", &sha("old"), 1, "new")), err("invalid"), "another rel");
    assert_eq!(rig.go(&del("a.txt", &sha("new"), 1)), err("invalid"), "another command");
    assert_eq!(rig.go(&wr("a.txt", &sha("old"), 1, "other body")), err("invalid"), "another body");
    assert_eq!(rig.fs.ops().len(), ops);
    assert_eq!(rig.fs.calls(), calls);
    assert_eq!(rig.fs.bytes_of(&abs("a.txt")), Some(b"new".to_vec()));
    assert_eq!(rig.fs.bytes_of(&abs("b.txt")), Some(b"old".to_vec()));
    assert_eq!(rig.go(&first), ok(), "the original arguments still get the first reply");
}

fn wait_until(what: &str, mut condition: impl FnMut() -> bool) {
    let deadline = Instant::now() + Duration::from_secs(5);
    while !condition() {
        assert!(Instant::now() < deadline, "timed out waiting for {what}");
        std::thread::sleep(Duration::from_millis(5));
    }
}

#[test]
fn folder_r25f_a_repeat_of_a_running_call_waits_and_gets_the_true_outcome() {
    let rec = Arc::new(WriteRecord::with_capacity(8));
    let runs = Arc::new(AtomicUsize::new(0));
    let (release, gate) = mpsc::channel::<()>();
    let first = {
        let (rec, runs) = (Arc::clone(&rec), Arc::clone(&runs));
        std::thread::spawn(move || {
            rec.settle("0000000000000001", fp(1), || {
                runs.fetch_add(1, Ordering::SeqCst);
                gate.recv().unwrap();
                Ok(flushed())
            })
        })
    };
    wait_until("the first call to claim its token", || rec.len() == 1);
    let (sent, received) = mpsc::channel();
    let second = {
        let (rec, runs) = (Arc::clone(&rec), Arc::clone(&runs));
        std::thread::spawn(move || {
            let reply = rec.settle("0000000000000001", fp(1), || {
                runs.fetch_add(10, Ordering::SeqCst);
                Ok(WriteReply::Flushed { flushed: false })
            });
            sent.send(()).unwrap();
            reply
        })
    };
    assert!(received.recv_timeout(Duration::from_millis(200)).is_err(), "the re-send waits");
    assert_eq!(runs.load(Ordering::SeqCst), 1);
    release.send(()).unwrap();
    let (a, b) = (first.join().unwrap(), second.join().unwrap());
    assert_eq!((a.clone(), b), (Ok(flushed()), Ok(flushed())));
    assert_eq!(runs.load(Ordering::SeqCst), 1, "the body ran once");
}

#[test]
fn folder_r25f_a_waiter_of_a_panicking_call_gets_outcome_unknown_without_hanging() {
    let rec = Arc::new(WriteRecord::with_capacity(8));
    let (release, gate) = mpsc::channel::<()>();
    let first = {
        let rec = Arc::clone(&rec);
        std::thread::spawn(move || {
            rec.settle("0000000000000002", fp(2), || {
                gate.recv().unwrap();
                panic!("the body panics");
            })
        })
    };
    wait_until("the first call to claim its token", || rec.len() == 1);
    let (sent, received) = mpsc::channel();
    let second = {
        let rec = Arc::clone(&rec);
        std::thread::spawn(move || {
            sent.send(rec.settle("0000000000000002", fp(2), || Ok(flushed()))).unwrap();
        })
    };
    std::thread::sleep(Duration::from_millis(100));
    release.send(()).unwrap();
    let reply = received.recv_timeout(Duration::from_secs(5)).expect("the waiter is woken");
    assert_eq!(reply, Err(OUTCOME_UNKNOWN.to_owned()));
    assert!(first.join().is_err(), "the first thread panicked");
    second.join().unwrap();
    let again = rec.settle("0000000000000002", fp(2), || Ok(flushed()));
    assert_eq!(again, Err(OUTCOME_UNKNOWN.to_owned()), "a later repeat answers without running");
}

#[test]
fn folder_r25g_the_oldest_settled_entry_is_evicted() {
    let rec = WriteRecord::with_capacity(2);
    let runs = AtomicUsize::new(0);
    let run = |token: &str, n: u8| {
        rec.settle(token, fp(n), || {
            runs.fetch_add(1, Ordering::SeqCst);
            Ok(flushed())
        })
    };
    for (token, n) in [("0000000000000001", 1), ("0000000000000002", 2), ("0000000000000003", 3)] {
        assert_eq!(run(token, n), Ok(flushed()));
    }
    assert_eq!((rec.settled_len(), rec.len()), (2, 2));
    assert_eq!(run("0000000000000001", 1), Ok(flushed()));
    assert_eq!(runs.load(Ordering::SeqCst), 4, "the evicted token ran again");
    assert_eq!(run("0000000000000003", 3), Ok(flushed()));
    assert_eq!(runs.load(Ordering::SeqCst), 4, "a kept token did not");
    assert!(rec.len() <= 2);
}

#[test]
fn folder_r25h_an_in_flight_entry_is_never_evicted() {
    let rec = Arc::new(WriteRecord::with_capacity(1));
    let runs = Arc::new(AtomicUsize::new(0));
    let (release, gate) = mpsc::channel::<()>();
    let a = {
        let (rec, runs) = (Arc::clone(&rec), Arc::clone(&runs));
        std::thread::spawn(move || {
            rec.settle("00000000000000aa", fp(1), || {
                runs.fetch_add(1, Ordering::SeqCst);
                gate.recv().unwrap();
                Ok(flushed())
            })
        })
    };
    wait_until("A to claim its token", || rec.len() == 1);
    for (token, n) in [("00000000000000bb", 2), ("00000000000000cc", 3)] {
        assert_eq!(rec.settle(token, fp(n), || Ok(flushed())), Ok(flushed()));
    }
    release.send(()).unwrap();
    assert_eq!(a.join().unwrap(), Ok(flushed()));
    let again = rec.settle("00000000000000aa", fp(1), || {
        runs.fetch_add(100, Ordering::SeqCst);
        Ok(WriteReply::Flushed { flushed: false })
    });
    assert_eq!(again, Ok(flushed()), "A's reply was kept");
    assert_eq!(runs.load(Ordering::SeqCst), 1);
}

#[test]
fn folder_r25k_a_same_token_call_with_other_arguments_while_running_is_invalid_at_once() {
    let rec = Arc::new(WriteRecord::with_capacity(8));
    let runs = Arc::new(AtomicUsize::new(0));
    let (release, gate) = mpsc::channel::<()>();
    let first = {
        let (rec, runs) = (Arc::clone(&rec), Arc::clone(&runs));
        std::thread::spawn(move || {
            rec.settle("00000000000000aa", fp(1), || {
                runs.fetch_add(1, Ordering::SeqCst);
                gate.recv().unwrap();
                Ok(flushed())
            })
        })
    };
    wait_until("the first call to claim its token", || rec.len() == 1);
    let (sent, received) = mpsc::channel();
    let other = {
        let (rec, runs) = (Arc::clone(&rec), Arc::clone(&runs));
        std::thread::spawn(move || {
            let reply = rec.settle("00000000000000aa", fp(2), || {
                runs.fetch_add(100, Ordering::SeqCst);
                Ok(flushed())
            });
            sent.send(reply).unwrap();
        })
    };
    let reply = received.recv_timeout(Duration::from_secs(2)).expect("another fingerprint is refused without waiting");
    assert_eq!(reply, err("invalid"));
    assert_eq!(runs.load(Ordering::SeqCst), 1, "the refused call did not run");
    release.send(()).unwrap();
    assert_eq!(first.join().unwrap(), Ok(flushed()));
    other.join().unwrap();
    assert_eq!(runs.load(Ordering::SeqCst), 1);
}

#[test]
fn folder_r25l_a_repeat_of_a_running_call_still_waits_after_the_record_passed_its_cap() {
    let rec = Arc::new(WriteRecord::with_capacity(1));
    let runs = Arc::new(AtomicUsize::new(0));
    let (release, gate) = mpsc::channel::<()>();
    let first = {
        let (rec, runs) = (Arc::clone(&rec), Arc::clone(&runs));
        std::thread::spawn(move || {
            rec.settle("00000000000000aa", fp(1), || {
                runs.fetch_add(1, Ordering::SeqCst);
                gate.recv().unwrap();
                Ok(flushed())
            })
        })
    };
    wait_until("A to claim its token", || rec.len() == 1);
    for (token, n) in [("00000000000000bb", 2), ("00000000000000cc", 3)] {
        assert_eq!(rec.settle(token, fp(n), || Ok(flushed())), Ok(flushed()));
    }
    let (sent, received) = mpsc::channel();
    let repeat = {
        let (rec, runs) = (Arc::clone(&rec), Arc::clone(&runs));
        std::thread::spawn(move || {
            let reply = rec.settle("00000000000000aa", fp(1), || {
                runs.fetch_add(100, Ordering::SeqCst);
                Ok(WriteReply::Flushed { flushed: false })
            });
            sent.send(reply).unwrap();
        })
    };
    assert!(received.recv_timeout(Duration::from_millis(200)).is_err(), "the repeat waits for the running call");
    assert_eq!(runs.load(Ordering::SeqCst), 1, "no second body started");
    release.send(()).unwrap();
    assert_eq!(first.join().unwrap(), Ok(flushed()));
    assert_eq!(received.recv_timeout(Duration::from_secs(5)).expect("the waiter is woken"), Ok(flushed()), "the first call's reply");
    repeat.join().unwrap();
    assert_eq!(runs.load(Ordering::SeqCst), 1, "the body ran once");
}

#[test]
fn folder_r25j_a_definite_failure_is_recorded_too() {
    let rig = fake_rig(FinalMode::None);
    rig.fs.file(&abs("a.txt"), b"other");
    let call = wr("a.txt", &sha("old"), 1, "new");
    assert_eq!(rig.go(&call), err("changed"));
    rig.fs.file(&abs("a.txt"), b"old");
    let ops = rig.fs.ops().len();
    assert_eq!(rig.go(&call), err("changed"), "the re-send answers the first reply");
    assert_eq!(rig.fs.ops().len(), ops, "and does not run");
    assert_eq!(rig.fs.bytes_of(&abs("a.txt")), Some(b"old".to_vec()));
}

fn pending(token: &str, n: u8) -> WriteCall<()> {
    WriteCall { token: token.to_owned(), fp: fp(n), args: (), body: Vec::new() }
}

#[test]
fn folder_rw1_a_panicking_body_is_outcome_unknown_and_a_definite_code_is_its_text() {
    let rec = Arc::new(WriteRecord::with_capacity(8));
    let runs = Arc::new(AtomicUsize::new(0));
    let panicking = |runs: Arc<AtomicUsize>| {
        move |_: (), _: Vec<u8>| -> Result<WriteReply, super::Code> {
            runs.fetch_add(1, Ordering::SeqCst);
            panic!("the blocking task panics")
        }
    };
    let first = tauri::async_runtime::block_on(settle_write(rec.clone(), pending("0000000000000001", 1), panicking(runs.clone())));
    assert_eq!(first, Err(OUTCOME_UNKNOWN.to_owned()), "never io");
    let again = tauri::async_runtime::block_on(settle_write(rec.clone(), pending("0000000000000001", 1), panicking(runs.clone())));
    assert_eq!(again, Err(OUTCOME_UNKNOWN.to_owned()));
    assert_eq!(runs.load(Ordering::SeqCst), 1, "the repeat did not run");
    let changed = tauri::async_runtime::block_on(settle_write(rec, pending("0000000000000002", 2), |_, _| Err(super::Code::Changed)));
    assert_eq!(changed, err("changed"));
}

fn write_header(args: &WriteArgs) -> String {
    serde_json::to_string(args).unwrap()
}

fn good_args() -> WriteArgs {
    WriteArgs {
        root: Some("/r".into()),
        handle: None,
        rel: "a.txt".into(),
        expect_pre_hash: "absent".into(),
        tmp: tmp(1),
        size: 3,
        mode: None,
        auto: false,
    }
}

#[test]
fn folder_rw3_the_sync_seams_refuse_before_any_io() {
    let raw = InvokeBody::Raw(b"abc".to_vec());
    let header = write_header(&good_args());
    let refused = |r: Result<WriteCall<WriteArgs>, String>| r.err();
    // The gate comes first, even with a bad header.
    assert_eq!(refused(prepare_write(false, Some("%zz"), &raw)), Some("folder-unsupported".into()));
    assert_eq!(refused(prepare_write(false, None, &raw)), Some("folder-unsupported".into()));
    assert!(prepare_write(true, Some(&header), &raw).is_ok());
    assert_eq!(refused(prepare_write(true, None, &raw)), Some("invalid".into()));
    assert_eq!(refused(prepare_write(true, Some("%zz"), &raw)), Some("invalid".into()));
    let unknown = header.replacen('{', r#"{"extra":1,"#, 1);
    assert_eq!(refused(prepare_write(true, Some(&unknown), &raw)), Some("invalid".into()));
    assert_eq!(refused(prepare_write(true, Some(&header), &InvokeBody::Json(json!("abc")))), Some("invalid".into()));
    assert_eq!(refused(prepare_write(true, Some(&header), &InvokeBody::Json(json!([1, 300])))), Some("invalid".into()));
    for size in [2, 4] {
        let wrong = write_header(&WriteArgs { size, ..good_args() });
        assert_eq!(refused(prepare_write(true, Some(&wrong), &raw)), Some("invalid".into()), "size {size}");
    }
    let bad_tmp = write_header(&WriteArgs { tmp: "a.txt".into(), ..good_args() });
    assert_eq!(refused(prepare_write(true, Some(&bad_tmp), &raw)), Some("invalid".into()));
    // E13: a raw body and the postMessage array of the same bytes are one call.
    let raw_call = prepare_write(true, Some(&header), &raw).unwrap();
    let array_call = prepare_write(true, Some(&header), &InvokeBody::Json(json!([97, 98, 99]))).unwrap();
    assert_eq!((raw_call.token.clone(), raw_call.fp), (array_call.token.clone(), array_call.fp));
    assert_eq!(raw_call.body, array_call.body);

    let move_args = |token: &str| MoveArgs { root: Some("/r".into()), handle: None, from: "a".into(), to: "b".into(), expect_pre_hash: sha("x"), token: token.into() };
    assert_eq!(prepare_args(false, "folder_move", move_args("zz")).err(), Some("folder-unsupported".into()));
    assert!(prepare_args(true, "folder_move", move_args("0123456789abcdef")).is_ok());
    for bad in ["0123456789abcde", "0123456789abcdef0", "0123456789ABCDEF", ""] {
        assert_eq!(prepare_args(true, "folder_move", move_args(bad)).err(), Some("invalid".into()), "{bad:?}");
        let delete = DeleteArgs { root: Some("/r".into()), handle: None, rel: "a".into(), expect_pre_hash: sha("x"), token: bad.into() };
        assert_eq!(prepare_args(true, "folder_delete", delete).err(), Some("invalid".into()), "{bad:?}");
        let remove = RemoveTempArgs { root: Some("/r".into()), handle: None, dir: "".into(), tmp: tmp(1), token: bad.into() };
        assert_eq!(prepare_args(true, "folder_remove_temp", remove).err(), Some("invalid".into()), "{bad:?}");
    }
}

fn b64_body(bytes: &[u8]) -> InvokeBody {
    use base64::Engine as _;
    InvokeBody::Json(json!({ "bodyBase64": base64::engine::general_purpose::STANDARD.encode(bytes) }))
}

#[test]
fn folder_rw3b_an_android_base64_body_is_the_same_call_as_the_raw_bytes() {
    let header = write_header(&good_args());
    // (i) the same bytes in every encoding are one call: token, fingerprint and decoded body.
    let raw = prepare_write(true, Some(&header), &InvokeBody::Raw(b"abc".to_vec())).unwrap();
    let array = prepare_write(true, Some(&header), &InvokeBody::Json(json!([97, 98, 99]))).unwrap();
    let based = prepare_write(true, Some(&header), &b64_body(b"abc")).unwrap();
    assert_eq!((based.token.clone(), based.fp, based.body.clone()), (raw.token.clone(), raw.fp, raw.body.clone()));
    assert_eq!((based.token.clone(), based.fp), (array.token.clone(), array.fp));
    // (ii) every padding case decodes exactly, with its size matched.
    for bytes in [&b""[..], b"a", b"ab", b"abc", &[0xfb, 0xef, 0xff]] {
        let sized = write_header(&WriteArgs { size: bytes.len() as u64, ..good_args() });
        let call = prepare_write(true, Some(&sized), &b64_body(bytes)).unwrap();
        assert_eq!(call.body, bytes, "{bytes:?}");
    }
    // (iii) the size header is checked against the decoded bytes, not the text.
    for size in [2, 4] {
        let wrong = write_header(&WriteArgs { size, ..good_args() });
        assert_eq!(prepare_write(true, Some(&wrong), &b64_body(b"abc")).err(), Some("invalid".into()), "size {size}");
    }
    // (iv) only canonical standard base64 in an object with exactly the one field.
    let text = |value: serde_json::Value| InvokeBody::Json(value);
    for bad in [
        text(json!({ "bodyBase64": "YWJ" })),
        text(json!({ "bodyBase64": "!!" })),
        text(json!({ "bodyBase64": "-_-_" })),
        text(json!({ "bodyBase64": "YQ" })),
        text(json!({ "bodyBase64": "YWJj", "extra": 1 })),
        text(json!({ "other": "YWJj" })),
        text(json!({ "bodyBase64": 7 })),
        text(json!({})),
    ] {
        assert_eq!(prepare_write(true, Some(&header), &bad).err(), Some("invalid".into()), "{bad:?}");
    }
    let sized = write_header(&WriteArgs { size: 3, ..good_args() });
    let plus_slash = prepare_write(true, Some(&sized), &text(json!({ "bodyBase64": "++//" }))).unwrap();
    assert_eq!(plus_slash.body, vec![0xfb, 0xef, 0xff], "the standard alphabet decodes");
    // (v) an encoded length over the chunk cap is refused.
    let too_long = "A".repeat(crate::chunked_io::MAX_CHUNK_BYTES / 3 * 4 + 5);
    assert_eq!(prepare_write(true, Some(&header), &text(json!({ "bodyBase64": too_long }))).err(), Some("invalid".into()));
}

#[test]
fn folder_rw3c_a_replayed_token_runs_once_whichever_body_encoding_carried_it() {
    let header = write_header(&good_args());
    let rec = Arc::new(WriteRecord::with_capacity(8));
    let owner = super::outstanding::Outstanding::new();
    let runs = Arc::new(AtomicUsize::new(0));
    let body = |runs: Arc<AtomicUsize>| {
        move |_: WriteArgs, _: Vec<u8>| -> Result<WriteReply, super::Code> {
            runs.fetch_add(1, Ordering::SeqCst);
            Ok(WriteReply::Flushed { flushed: true })
        }
    };
    let first = prepare_write(true, Some(&header), &InvokeBody::Raw(b"abc".to_vec())).unwrap();
    let second = prepare_write(true, Some(&header), &b64_body(b"abc")).unwrap();
    let a = tauri::async_runtime::block_on(super::commands::settle_write_with(rec.clone(), first, owner.enter(), body(runs.clone())));
    let b = tauri::async_runtime::block_on(super::commands::settle_write_with(rec, second, owner.enter(), body(runs.clone())));
    assert_eq!((a, b), (Ok(WriteReply::Flushed { flushed: true }), Ok(WriteReply::Flushed { flushed: true })));
    assert_eq!(runs.load(Ordering::SeqCst), 1);
    assert_eq!(owner.count(), 0);
}

// ---------------------------------------------------------------------------
// Real file system rows
// ---------------------------------------------------------------------------

fn real_dir_with(files: &[(&str, &str)]) -> Scratch {
    let dir = Scratch::new();
    for (name, text) in files {
        fs::write(dir.path().join(name), text).unwrap();
    }
    dir
}

#[test]
fn folder_r13g_the_real_no_replace_rename_and_link_never_replace() {
    let dir = real_dir_with(&[("a", "a"), ("b", "b")]);
    let root = RealFs.open_root(dir.path()).unwrap();
    let rename = RealFs.rename_noreplace(&root, OsStr::new("a"), &root, OsStr::new("b"));
    match rename.as_ref().err().and_then(mark_of) {
        Some(OsMark::Exists) => {}
        Some(OsMark::NoReplaceUnsupported) => return skipped("folder_r13g", "this volume has no no-replace rename"),
        other => panic!("{other:?} {rename:?}"),
    }
    assert_eq!(fs::read_to_string(dir.path().join("b")).unwrap(), "b");
    assert!(RealFs.rename_noreplace(&root, OsStr::new("a"), &root, OsStr::new("c")).is_ok());
    assert!(!dir.path().join("a").exists() && dir.path().join("c").exists());
    let link = RealFs.link_at(&root, OsStr::new("c"), OsStr::new("b"));
    if cfg!(windows) {
        assert_eq!(link.as_ref().err().and_then(mark_of), Some(OsMark::LinkUnsupported));
    } else {
        assert_eq!(link.as_ref().err().and_then(mark_of), Some(OsMark::Exists));
        assert!(RealFs.link_at(&root, OsStr::new("c"), OsStr::new("d")).is_ok());
        assert_eq!(fs::read_to_string(dir.path().join("d")).unwrap(), "a");
    }
}

#[cfg(windows)]
#[test]
fn folder_r16_real_a_held_file_is_in_use_with_no_temp_left() {
    use std::os::windows::fs::OpenOptionsExt;
    // 1 = read, 2 = write, 4 = delete.
    for (label, share) in [("read only", 1u32), ("everything", 7u32)] {
        let rig = real_rig();
        fs::write(rig.dir.join("a.txt"), "old").unwrap();
        let held = fs::OpenOptions::new().write(true).share_mode(share).open(rig.dir.join("a.txt")).unwrap();
        for call in [wr("a.txt", &sha("old"), 1, "new"), del("a.txt", &sha("old"), 2), mv("a.txt", "b.txt", &sha("old"), 3)] {
            assert_eq!(rig.go(&call), err("in-use"), "{label} {call:?}");
        }
        drop(held);
        assert_eq!(fs::read_to_string(rig.dir.join("a.txt")).unwrap(), "old");
        let names: Vec<_> = fs::read_dir(&rig.dir).unwrap().map(|e| e.unwrap().file_name()).collect();
        assert_eq!(names.len(), 1, "{label}: no temp and no moved file: {names:?}");
    }
}

#[cfg(unix)]
#[test]
fn folder_r23_real_the_end_bits_follow_the_target_and_the_requested_mode() {
    use std::os::unix::fs::PermissionsExt;
    let rig = real_rig();
    let mode_of = |name: &str| fs::metadata(rig.dir.join(name)).unwrap().permissions().mode() & 0o777;
    fs::write(rig.dir.join("a.txt"), "old").unwrap();
    fs::set_permissions(rig.dir.join("a.txt"), fs::Permissions::from_mode(0o775)).unwrap();
    assert_eq!(rig.go(&wr("a.txt", &sha("old"), 1, "new")), ok());
    assert_eq!(mode_of("a.txt"), 0o775);
    assert_eq!(rig.go(&wr_mode("b.txt", 2, "x", 0o664)), ok());
    assert_eq!(mode_of("b.txt"), 0o664);
    assert_eq!(rig.go(&wr_mode("c.txt", 3, "x", 0o444)), ok());
    assert_eq!(mode_of("c.txt"), 0o444);
    fs::set_permissions(rig.dir.join("a.txt"), fs::Permissions::from_mode(0o755)).unwrap();
    let reply = walk::hash(&RealFs, &rig.dir, "a.txt", false).unwrap();
    assert_eq!(reply.mode, Some(0o755));
}

#[cfg(windows)]
#[test]
fn folder_r23_real_windows_accepts_and_ignores_a_mode() {
    let rig = real_rig();
    assert_eq!(rig.go(&wr_mode("b.txt", 1, "x", 0o600)), ok());
    assert_eq!(fs::read_to_string(rig.dir.join("b.txt")).unwrap(), "x");
    assert_eq!(walk::hash(&RealFs, &rig.dir, "b.txt", true).unwrap().mode, None);
}

#[cfg(unix)]
#[test]
fn folder_r14c_real_a_link_is_refused_and_survives_with_its_target() {
    let rig = real_rig();
    fs::write(rig.dir.join("t.txt"), "t").unwrap();
    std::os::unix::fs::symlink(rig.dir.join("t.txt"), rig.dir.join("l.txt")).unwrap();
    assert_eq!(rig.go(&del("l.txt", &sha("t"), 1)), err("link"));
    assert_eq!(rig.go(&wr("l.txt", &sha("t"), 2, "new")), err("link"));
    assert_eq!(rig.go(&wr("l.txt", "absent", 3, "new")), err("link"));
    assert!(fs::symlink_metadata(rig.dir.join("l.txt")).unwrap().file_type().is_symlink());
    assert_eq!(fs::read_to_string(rig.dir.join("t.txt")).unwrap(), "t");
}

#[test]
fn folder_r24_real_a_temp_is_born_closed_and_no_name_is_left() {
    let rig = real_rig();
    fs::write(rig.dir.join("a.txt"), "old").unwrap();
    assert_eq!(rig.go(&wr("a.txt", &sha("old"), 1, "new")), ok());
    let names: Vec<String> = fs::read_dir(&rig.dir).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).collect();
    assert_eq!(names, vec!["a.txt".to_owned()]);
    // A name already at tmp is io and survives.
    fs::write(rig.dir.join(tmp(2)), "mine").unwrap();
    assert_eq!(rig.go(&wr("b.txt", "absent", 2, "x")), err("io"));
    assert_eq!(fs::read_to_string(rig.dir.join(tmp(2))).unwrap(), "mine");
    assert!(!rig.dir.join("b.txt").exists());
}

// ---------------------------------------------------------------------------
// The shared scenario fixture
// ---------------------------------------------------------------------------

#[derive(Deserialize)]
struct Fixture {
    v: u32,
    scenarios: Vec<Scenario>,
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
struct FileSpec {
    text: String,
    perm: Option<u32>,
    read_only: bool,
}

#[derive(Deserialize)]
struct Appear {
    path: String,
    text: String,
}

fn yes() -> bool {
    true
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Scenario {
    name: String,
    #[serde(default)]
    insensitive: bool,
    #[serde(default)]
    real: bool,
    #[serde(default = "yes")]
    consented: bool,
    /// `"some"` and `"none"`: the final-path modes the scenario runs in (both by default).
    #[serde(default)]
    modes: Vec<String>,
    #[serde(default)]
    files: BTreeMap<String, FileSpec>,
    #[serde(default)]
    dirs: Vec<String>,
    #[serde(default)]
    read_only_dirs: Vec<String>,
    #[serde(default)]
    links: BTreeMap<String, String>,
    #[serde(default)]
    no_replace: bool,
    #[serde(default)]
    no_link: bool,
    #[serde(default)]
    held: BTreeMap<String, String>,
    #[serde(default)]
    appear: Option<Appear>,
    calls: Vec<CallRow>,
    end: End,
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
struct CallRow {
    cmd: String,
    rel: String,
    from: String,
    to: String,
    dir: String,
    expect: String,
    expect_text: Option<String>,
    tmp: String,
    token: String,
    text: String,
    repeat: Option<usize>,
    mode: Option<i64>,
    resend: bool,
    reply: Value,
}

#[derive(Deserialize, Default)]
#[serde(default)]
struct End {
    files: BTreeMap<String, EndFile>,
    dirs: Vec<String>,
}

#[derive(Deserialize)]
struct EndFile {
    text: String,
    #[serde(default)]
    perm: Option<u32>,
}

fn fixture() -> Fixture {
    let file: Fixture = serde_json::from_str(include_str!("../../tests/fixtures/folder-write-scenarios.json")).unwrap();
    assert_eq!(file.v, 1);
    file
}

fn to_call(row: &CallRow) -> Call {
    let body = row.text.repeat(row.repeat.unwrap_or(1)).into_bytes();
    match row.cmd.as_str() {
        "write" => Call::Write { rel: row.rel.clone(), expect: row.expect.clone(), tmp: row.tmp.clone(), body, mode: row.mode },
        "move" => Call::Move { from: row.from.clone(), to: row.to.clone(), expect: row.expect.clone(), token: row.token.clone() },
        "delete" => Call::Delete { rel: row.rel.clone(), expect: row.expect.clone(), token: row.token.clone() },
        "removeTemp" => Call::RemoveTemp { dir: row.dir.clone(), tmp: row.tmp.clone(), token: row.token.clone() },
        "forget" => Call::Forget,
        other => panic!("unknown command {other}"),
    }
}

fn reply_json(reply: &Result<WriteReply, String>) -> Value {
    match reply {
        Ok(WriteReply::Flushed { flushed }) => json!({ "flushed": flushed }),
        Ok(WriteReply::Removed { removed, flushed }) => json!({ "removed": removed, "flushed": flushed }),
        Ok(WriteReply::Written { flushed, verified }) => json!({ "flushed": flushed, "verified": verified }),
        Err(code) => json!({ "code": code }),
    }
}

/// What a file system holds under the root: file texts with their bits, directories.
#[derive(Debug, PartialEq)]
struct Dump {
    files: BTreeMap<String, (String, Option<u32>)>,
    dirs: BTreeSet<String>,
}

fn dump_fake(fake: &Fake) -> Dump {
    let root = logical(ROOT);
    let entries = fake.with(|s| s.entries.clone());
    let mut dump = Dump { files: BTreeMap::new(), dirs: BTreeSet::new() };
    for (path, entry) in entries {
        let Ok(rest) = path.strip_prefix(&root) else { continue };
        let rel: Vec<String> = rest.components().map(|c| c.as_os_str().to_string_lossy().into_owned()).collect();
        if rel.is_empty() {
            continue;
        }
        match entry.kind {
            NodeKind::File(data) => {
                dump.files.insert(rel.join("/"), (String::from_utf8_lossy(&data).into_owned(), entry.perm));
            }
            NodeKind::Dir => {
                dump.dirs.insert(rel.join("/"));
            }
            _ => {}
        }
    }
    dump
}

fn dump_real(dir: &Path) -> Dump {
    fn walk_dir(base: &Path, at: &Path, dump: &mut Dump) {
        for entry in fs::read_dir(at).unwrap() {
            let path = entry.unwrap().path();
            let rel = path.strip_prefix(base).unwrap().to_string_lossy().replace('\\', "/");
            if path.is_dir() {
                dump.dirs.insert(rel);
                walk_dir(base, &path, dump);
            } else {
                dump.files.insert(rel, (fs::read_to_string(&path).unwrap(), None));
            }
        }
    }
    let mut dump = Dump { files: BTreeMap::new(), dirs: BTreeSet::new() };
    walk_dir(dir, dir, &mut dump);
    dump
}

fn check_dump(name: &str, dump: &Dump, end: &End, perms: bool) {
    let want_files: BTreeSet<&String> = end.files.keys().collect();
    let have_files: BTreeSet<&String> = dump.files.keys().collect();
    assert_eq!(have_files, want_files, "{name}: files");
    for (rel, want) in &end.files {
        let (text, perm) = &dump.files[rel];
        assert_eq!(text, &want.text, "{name}: {rel}");
        if perms {
            if let Some(bits) = want.perm {
                assert_eq!(*perm, Some(bits), "{name}: bits of {rel}");
            }
        }
    }
    let want_dirs: BTreeSet<String> = end.dirs.iter().cloned().collect();
    assert_eq!(dump.dirs, want_dirs, "{name}: directories");
}

/// The `folder_hash` reply as the wire carries it: the three fields, or the refusal code.
fn hash_json(reply: &Result<walk::HashReply, super::Code>) -> Value {
    match reply {
        Ok(found) => json!({ "hash": found.hash, "size": found.size, "mode": found.mode }),
        Err(code) => json!({ "code": code.as_str() }),
    }
}

/// A `hash` row. `mode` is the permission bits where the file system has them and `null` where it has none (a Windows host),
/// so a run on the host file system compares `hash` and `size` only.
fn run_hash_row<F: FolderWriteFs>(rig: &Rig<F>, sc: &Scenario, row: &CallRow, i: usize, label: &str, compare_mode: bool) {
    let mut got = hash_json(&rig.ctx().hash(&rig.root, &row.rel));
    let mut want = row.reply.clone();
    if !compare_mode {
        for value in [&mut got, &mut want] {
            if let Some(fields) = value.as_object_mut() {
                fields.remove("mode");
            }
        }
    }
    assert_eq!(got, want, "{label} {}: call {i}", sc.name);
}

fn run_calls<F: FolderWriteFs>(rig: &Rig<F>, sc: &Scenario, label: &str, compare_mode: bool) {
    for (i, row) in sc.calls.iter().enumerate() {
        if let Some(text) = &row.expect_text {
            assert_eq!(&sha(text), &row.expect, "{}: call {i} hash literal", sc.name);
        }
        if row.cmd == "hash" {
            run_hash_row(rig, sc, row, i, label, compare_mode);
            continue;
        }
        let call = to_call(row);
        let first = rig.go(&call);
        assert_eq!(reply_json(&first), row.reply, "{label} {}: call {i}", sc.name);
        if row.resend {
            let second = rig.go(&call);
            assert_eq!(reply_json(&second), row.reply, "{label} {}: call {i} re-send", sc.name);
        }
    }
}

fn run_fake_scenario(sc: &Scenario, mode: FinalMode) {
    let fake = if sc.insensitive { Fake::new(mode).insensitive() } else { Fake::new(mode) };
    fake.dir(ROOT);
    for (rel, spec) in &sc.files {
        fake.file(&abs(rel), spec.text.as_bytes());
        if let Some(perm) = spec.perm {
            fake.set_perm(&abs(rel), Some(perm));
        }
        if spec.read_only {
            fake.set_attrs(&abs(rel), 1);
        }
    }
    for dir in &sc.dirs {
        fake.dir(&abs(dir));
    }
    for dir in &sc.read_only_dirs {
        fake.dir(&abs(dir));
        fake.set_attrs(&abs(dir), 1);
    }
    for (link, target) in &sc.links {
        fake.link(&abs(link), &abs(target));
    }
    fake.no_replace(sc.no_replace);
    fake.no_link(sc.no_link);
    for (rel, how) in &sc.held {
        fake.hold(&abs(rel), if how == "all" { Hold::All } else { Hold::Read });
    }
    if let Some(appear) = &sc.appear {
        let (path, text) = (abs(&appear.path), appear.text.clone().into_bytes());
        fake.before_rename(move |s| s.put(&path, NodeKind::File(text)));
    }
    let rig = fake_rig_with(fake);
    if !sc.consented {
        rig.ctx().forget(&rig.root);
    }
    run_calls(&rig, sc, &format!("{mode:?}"), true);
    check_dump(&sc.name, &dump_fake(&rig.fs), &sc.end, true);
}

fn run_real_scenario(sc: &Scenario) {
    let rig = real_rig();
    for dir in &sc.dirs {
        fs::create_dir_all(rig.dir.join(dir)).unwrap();
    }
    for (rel, spec) in &sc.files {
        let path = rig.dir.join(rel);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(&path, &spec.text).unwrap();
        if spec.read_only {
            let mut permissions = fs::metadata(&path).unwrap().permissions();
            permissions.set_readonly(true);
            fs::set_permissions(&path, permissions).unwrap();
        }
    }
    run_calls(&rig, sc, "real", false);
    let dump = dump_real(&rig.dir);
    // A read-only file must be writable again for the scratch directory to go.
    for rel in dump.files.keys() {
        let path = rig.dir.join(rel);
        let mut permissions = fs::metadata(&path).unwrap().permissions();
        #[allow(clippy::permissions_set_readonly_false)]
        permissions.set_readonly(false);
        let _ = fs::set_permissions(&path, permissions);
    }
    check_dump(&sc.name, &dump, &sc.end, false);
}

#[test]
fn folder_ws1_every_scenario_gives_the_literal_replies_and_end_state() {
    let file = fixture();
    assert!(file.scenarios.len() >= 40, "{}", file.scenarios.len());
    let (mut fake_runs, mut real_runs) = (0, 0);
    for sc in &file.scenarios {
        for mode in BOTH {
            let name = if mode == FinalMode::Some { "some" } else { "none" };
            if sc.modes.is_empty() || sc.modes.iter().any(|m| m == name) {
                run_fake_scenario(sc, mode);
                fake_runs += 1;
            }
        }
        if sc.real {
            run_real_scenario(sc);
            real_runs += 1;
        }
    }
    println!("folder_ws1: {fake_runs} fake runs, {real_runs} real runs");
    assert!(real_runs >= 20, "{real_runs}");
}
