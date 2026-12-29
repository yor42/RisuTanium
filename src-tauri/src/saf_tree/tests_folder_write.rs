//! Guards of the Android folder writes (`folder_write.rs`): the commit order, the outcome
//! table (rule W), the verb wrapper, the outstanding count and the write record's handling
//! of an unknown outcome. They are new-contract guards: the module has no earlier version
//! to fail against. Rows over `FakeProvider` that open a descriptor are `cfg(unix)`.

use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use serde_json::json;

use super::authority::CheckedTree;
use super::fake::{dir_entry, file_entry, Change, FakeTree, FakeWrite, Tamper};
use super::fake_provider::{FakeProvider, Fold, AUTH as PROVIDER_AUTH, BASE as PROVIDER_BASE};
use super::folder_fs::SafFolderFs;
use super::folder_write::{checked_write, delete_op, move_op, remove_temp_op, write_op, Settled};
use super::key::derive_key;
use super::plugin::{write_reply, AndroidTreeIo, Link, Transport};
use super::tree_io::{Caps, Entry, TreeErr, TreeIo, TreeResult, WriteMode};
use super::EXTERNAL_STORAGE_AUTHORITY;
use crate::folder_fs::commands::{settle_write_with, WriteCall};
use crate::folder_fs::outstanding::{outstanding_reply, Outstanding};
use crate::folder_fs::sync_fence::{fence_of_tree, Fence};
use crate::folder_fs::walk::sha256_hex;
use crate::folder_fs::write::{fingerprint, DeleteArgs, MoveArgs, RemoveTempArgs, WriteArgs};
use crate::folder_fs::write_record::{WriteFail, WriteRecord, WriteReply};
use crate::folder_fs::{Code, FResult};

const AUTH: &str = EXTERNAL_STORAGE_AUTHORITY;
const TREE_ID: &str = "primary:Notes";
const SHORT: Duration = Duration::from_millis(300);
const TOKEN: &str = "0123456789abcdef";

/// An owned fake: the write path builds its tree inside a closure that must be `'static`.
struct Shared(Arc<FakeTree>);

impl TreeIo for Shared {
    type Dir = Vec<String>;
    type File = Vec<String>;
    type WFile = FakeWrite;

    fn root(&self) -> TreeResult<Vec<String>> {
        self.0.root()
    }
    fn child_dir(&self, dir: &Vec<String>, name: &str) -> TreeResult<Vec<String>> {
        self.0.child_dir(dir, name)
    }
    fn list(&self, dir: &Vec<String>) -> TreeResult<Vec<Entry>> {
        self.0.list(dir)
    }
    fn stat(&self, dir: &Vec<String>, name: &str) -> TreeResult<Entry> {
        self.0.stat(dir, name)
    }
    fn open_read(&self, dir: &Vec<String>, name: &str) -> TreeResult<Vec<String>> {
        self.0.open_read(dir, name)
    }
    fn read_at(&self, file: &Vec<String>, offset: u64, buf: &mut [u8]) -> TreeResult<usize> {
        self.0.read_at(file, offset, buf)
    }
    fn caps(&self) -> Caps {
        self.0.caps()
    }
    fn create_exact(&self, dir: &Vec<String>, name: &str) -> TreeResult<FakeWrite> {
        self.0.create_exact(dir, name)
    }
    fn create_dir_exact(&self, dir: &Vec<String>, name: &str) -> TreeResult<()> {
        self.0.create_dir_exact(dir, name)
    }
    fn open_write(&self, dir: &Vec<String>, name: &str, mode: WriteMode) -> TreeResult<FakeWrite> {
        self.0.open_write(dir, name, mode)
    }
    fn write_all(&self, file: &FakeWrite, bytes: &[u8]) -> TreeResult<()> {
        self.0.write_all(file, bytes)
    }
    fn sync(&self, file: &FakeWrite) -> TreeResult<()> {
        self.0.sync(file)
    }
    fn set_len(&self, file: &FakeWrite, len: u64) -> TreeResult<()> {
        self.0.set_len(file, len)
    }
    fn sync_dir(&self, dir: &Vec<String>) -> TreeResult<()> {
        self.0.sync_dir(dir)
    }
    fn rename_exact(&self, dir: &Vec<String>, from: &str, to: &str) -> TreeResult<()> {
        self.0.rename_exact(dir, from, to)
    }
    fn move_into(&self, from_dir: &Vec<String>, name: &str, to_dir: &Vec<String>) -> TreeResult<()> {
        self.0.move_into(from_dir, name, to_dir)
    }
    fn delete_file(&self, dir: &Vec<String>, name: &str, expect_len: Option<u64>) -> TreeResult<()> {
        self.0.delete_file(dir, name, expect_len)
    }
    fn free_bytes(&self) -> Option<u64> {
        self.0.free_bytes()
    }
}

/// What `Authority::check` answers from the facts a write reads: the store row, the
/// persisted grant and the root.
fn check_of(tree: &FakeTree, row: &AtomicBool) -> FResult<CheckedTree> {
    if !row.load(Ordering::SeqCst) {
        return Err(Code::NotConsented);
    }
    if !tree.holds_grant() {
        return Err(Code::RootRevoked);
    }
    if !tree.root_present() {
        return Err(Code::RootMissing);
    }
    Ok(CheckedTree { authority: AUTH.to_owned(), tree_doc_id: TREE_ID.to_owned(), fence: Fence::Open })
}

struct World {
    tree: Arc<FakeTree>,
    row: Arc<AtomicBool>,
}

impl World {
    /// Root: `a.txt` ("hello"), `Docs/`, `sub/` with `b.txt` ("needle"), `to/`, `A.TXT`-free.
    fn new() -> World {
        let tree = FakeTree::new(AUTH, TREE_ID);
        tree.add_dir(&[], vec![file_entry("a.txt", 5), dir_entry("Docs"), dir_entry("sub"), dir_entry("to")]);
        tree.add_dir(&["Docs"], vec![]);
        tree.add_dir(&["sub"], vec![file_entry("b.txt", 6)]);
        tree.add_dir(&["to"], vec![]);
        tree.add_file(&["a.txt"], b"hello");
        tree.add_file(&["sub", "b.txt"], b"needle");
        World { tree: Arc::new(tree), row: Arc::new(AtomicBool::new(true)) }
    }

    fn run(&self, op: impl FnOnce(&SafFolderFs<Shared>) -> FResult<Settled>) -> Result<WriteReply, WriteFail> {
        let tree = Arc::clone(&self.tree);
        let (check_tree, row) = (Arc::clone(&self.tree), Arc::clone(&self.row));
        checked_write(move || check_of(&check_tree, &row), move |_| Shared(tree), op)
    }

    fn replace(&self, rel: &str, expect_bytes: &[u8], body: &[u8]) -> Result<WriteReply, WriteFail> {
        let args = write_args(rel, &sha256_hex(expect_bytes), body.len());
        self.run(|fs| write_op(fs, false, &Fence::Open, &args, body))
    }

    fn create(&self, rel: &str, body: &[u8]) -> Result<WriteReply, WriteFail> {
        let args = write_args(rel, "absent", body.len());
        self.run(|fs| write_op(fs, false, &Fence::Open, &args, body))
    }

    fn mv(&self, from: &str, to: &str, expect_bytes: &[u8]) -> Result<WriteReply, WriteFail> {
        let args = MoveArgs {
            root: Some("saf:x".to_owned()),
            handle: None,
            from: from.to_owned(),
            to: to.to_owned(),
            expect_pre_hash: sha256_hex(expect_bytes),
            token: TOKEN.to_owned(),
        };
        self.run(|fs| move_op(fs, false, &Fence::Open, &args))
    }

    fn delete(&self, rel: &str, expect_bytes: &[u8]) -> Result<WriteReply, WriteFail> {
        let args = DeleteArgs {
            root: Some("saf:x".to_owned()),
            handle: None,
            rel: rel.to_owned(),
            expect_pre_hash: sha256_hex(expect_bytes),
            token: TOKEN.to_owned(),
        };
        self.run(|fs| delete_op(fs, false, &Fence::Open, &args))
    }
}

fn write_args(rel: &str, expect: &str, size: usize) -> WriteArgs {
    WriteArgs {
        root: Some("saf:x".to_owned()),
        handle: None,
        rel: rel.to_owned(),
        expect_pre_hash: expect.to_owned(),
        tmp: format!(".rt-{TOKEN}.tmp"),
        size: size as u64,
        mode: None,
        auto: false,
    }
}

fn call_of(args: WriteArgs, body: &[u8]) -> WriteCall<WriteArgs> {
    let fp = fingerprint("folder_write", &args, body);
    WriteCall { token: TOKEN.to_owned(), fp, args, body: body.to_vec() }
}

/// The position of the `nth` call whose text starts with `prefix`.
fn at(calls: &[String], prefix: &str, nth: usize) -> usize {
    calls.iter().enumerate().filter(|(_, call)| call.starts_with(prefix)).nth(nth).unwrap_or_else(|| panic!("{prefix} #{nth} in {calls:?}")).0
}

fn code(code: Code) -> Result<WriteReply, WriteFail> {
    Err(WriteFail::Code(code))
}

const FLUSHED: Result<WriteReply, WriteFail> = Ok(WriteReply::Flushed { flushed: true });

// ---------------------------------------------------------------------------
// replace
// ---------------------------------------------------------------------------

#[test]
fn t_s3_r1_replace_runs_in_commit_order_and_replies_after_the_verify() {
    let w = World::new();
    assert_eq!(w.replace("a.txt", b"hello", b"new body"), FLUSHED);
    assert_eq!(w.tree.bytes_of(&["a.txt"]).unwrap(), b"new body");
    let calls = w.tree.calls();
    assert_eq!(w.tree.count("open_write"), 1, "{calls:?}");
    let hash_read = at(&calls, "open_read:a.txt", 0);
    let open = at(&calls, "open_write:a.txt:wt", 0);
    let write = at(&calls, "write_all", 0);
    let sync = at(&calls, "sync", 0);
    let verify_read = at(&calls, "open_read:a.txt", 1);
    assert!(hash_read < open && open < write && write < sync && sync < verify_read, "{calls:?}");
}

#[test]
fn t_s3_r1_a_hash_mismatch_is_changed_with_no_open() {
    let w = World::new();
    assert_eq!(w.replace("a.txt", b"other", b"new body"), code(Code::Changed));
    assert_eq!(w.tree.count("open_write"), 0);
    assert_eq!(w.tree.bytes_of(&["a.txt"]).unwrap(), b"hello");
}

#[test]
fn t_s3_r8_the_verify_reads_the_listing_after_the_write() {
    // A listing cached before the write would still say 5 bytes and fail the size check.
    let w = World::new();
    assert_eq!(w.replace("a.txt", b"hello", b"a much longer body"), FLUSHED);
}

#[test]
fn t_s3_r2_an_automatic_create_is_invalid_with_no_tree_call() {
    let w = World::new();
    let args = WriteArgs { auto: true, ..write_args("new.txt", "absent", 1) };
    assert_eq!(w.run(|fs| write_op(fs, false, &Fence::Open, &args, b"x")), code(Code::Invalid));
    assert!(w.tree.calls().is_empty(), "an automatic create makes no tree call");
}

#[test]
fn t_s3_r2_pre_phase_failures_answer_their_code_with_no_file_verb() {
    let w = World::new();
    w.row.store(false, Ordering::SeqCst);
    assert_eq!(w.replace("a.txt", b"hello", b"x"), code(Code::NotConsented));
    assert!(w.tree.calls().is_empty(), "a failed check makes no tree call");

    let w = World::new();
    assert_eq!(w.replace("a.txt", b"hello", &vec![0u8; 5 * 1024 * 1024 + 1]), code(Code::TooLarge));
    assert_eq!(w.replace("missing.txt", b"hello", b"x"), code(Code::Changed));
    assert_eq!(w.replace(".env", b"hello", b"x"), code(Code::Floor));
    assert_eq!(w.tree.count("open_write"), 0);
}

#[test]
fn t_s3_r2_a_definite_refusal_of_the_open_is_its_code() {
    for (error, wanted) in [
        (TreeErr::NotFound, Code::NotFound),
        (TreeErr::Revoked, Code::RootRevoked),
        (TreeErr::IsDir, Code::Invalid),
        (TreeErr::Denied, Code::Unverifiable),
    ] {
        let w = World::new();
        w.tree.fail_next("open_write", error);
        assert_eq!(w.replace("a.txt", b"hello", b"x"), code(wanted), "{error:?}");
        assert_eq!(w.tree.bytes_of(&["a.txt"]).unwrap(), b"hello");
    }
}

#[test]
fn t_s3_r2_an_unknown_open_is_an_unknown_outcome_never_a_code() {
    let w = World::new();
    w.tree.fail_next("open_write", TreeErr::Unknown);
    assert_eq!(w.replace("a.txt", b"hello", b"x"), Err(WriteFail::Unknown));
}

#[test]
fn t_s3_r2_failures_after_the_open_are_unverified_never_a_code() {
    let write_error = World::new();
    write_error.tree.fail_next("write_all", TreeErr::Io);
    assert_eq!(write_error.replace("a.txt", b"hello", b"abc"), Ok(WriteReply::Written { flushed: true, verified: false }));

    let sync_error = World::new();
    sync_error.tree.fail_next("sync", TreeErr::Io);
    assert_eq!(sync_error.replace("a.txt", b"hello", b"abc"), Ok(WriteReply::Written { flushed: false, verified: false }));

    for tamper in [Tamper::Short, Tamper::Flip] {
        let w = World::new();
        w.tree.tamper_writes(tamper);
        assert_eq!(w.replace("a.txt", b"hello", b"abcdef"), Ok(WriteReply::Written { flushed: true, verified: false }), "{tamper:?}");
    }

    // The verify read is the second open of the file: its loss of the grant is not a code.
    let verify_read = World::new();
    verify_read.tree.fail_nth("open_read", 1, TreeErr::Revoked);
    assert_eq!(verify_read.replace("a.txt", b"hello", b"abc"), Ok(WriteReply::Written { flushed: true, verified: false }));
}

#[test]
fn t_s3_r2_a_write_error_whose_bytes_landed_is_still_unverified() {
    // An empty body leaves nothing for the write to apply: the truncating open already made
    // the file equal the body, so the read-back matches and only the write error says no.
    let w = World::new();
    w.tree.fail_next("write_all", TreeErr::Io);
    assert_eq!(w.replace("a.txt", b"hello", b""), Ok(WriteReply::Written { flushed: true, verified: false }));
    assert_eq!(w.tree.bytes_of(&["a.txt"]).unwrap(), b"");
}

#[test]
fn t_s3_r2_a_failed_read_after_the_verify_open_is_unverified() {
    // The last read of a clean run belongs to the verify: its open succeeds, its read fails.
    let baseline = World::new();
    assert_eq!(baseline.replace("a.txt", b"hello", b"abc"), FLUSHED);
    let reads = baseline.tree.count("read_at");
    let w = World::new();
    w.tree.fail_nth("read_at", reads - 1, TreeErr::Io);
    assert_eq!(w.replace("a.txt", b"hello", b"abc"), Ok(WriteReply::Written { flushed: true, verified: false }));
}

#[test]
fn t_s3_r9_a_revoke_at_every_step_is_a_code_before_the_open_and_unverified_after_it() {
    let baseline = World::new();
    assert_eq!(baseline.replace("a.txt", b"hello", b"abc"), FLUSHED);
    let calls = baseline.tree.calls();
    let open = at(&calls, "open_write", 0);
    // A revoke after the last tree call is seen only by the recheck.
    let w = World::new();
    let checks = AtomicUsize::new(0);
    let args = write_args("a.txt", &sha256_hex(b"hello"), 3);
    let tree = Arc::clone(&w.tree);
    let reply = checked_write(
        || {
            if checks.fetch_add(1, Ordering::SeqCst) == 0 {
                Ok(CheckedTree { authority: AUTH.to_owned(), tree_doc_id: TREE_ID.to_owned(), fence: Fence::Open })
            } else {
                Err(Code::RootRevoked)
            }
        },
        move |_| Shared(tree),
        |fs| write_op(fs, false, &Fence::Open, &args, b"abc"),
    );
    assert!(matches!(reply, Ok(WriteReply::Written { verified: false, .. })), "recheck failure answered {reply:?}");
    for after in 0..calls.len() {
        let w = World::new();
        w.tree.after_calls(after, Change::Release);
        let reply = w.replace("a.txt", b"hello", b"abc");
        if after <= open {
            assert_eq!(reply, code(Code::RootRevoked), "revoked after {after} calls: {calls:?}");
            if after < open {
                assert_eq!(w.tree.count("open_write"), 0, "no open once the grant is gone ({after})");
            }
        } else {
            assert!(
                matches!(reply, Ok(WriteReply::Written { verified: false, .. })),
                "revoked after {after} calls ({calls:?}) answered {reply:?}"
            );
        }
    }
}

// ---------------------------------------------------------------------------
// create
// ---------------------------------------------------------------------------

#[test]
fn t_s3_r4_create_makes_missing_parents_in_order_then_the_file() {
    let w = World::new();
    assert_eq!(w.create("new/sub/c.txt", b"data"), FLUSHED);
    let calls = w.tree.calls();
    let first = at(&calls, "create_dir_exact:new", 0);
    let second = at(&calls, "create_dir_exact:sub", 0);
    let file = at(&calls, "create_exact:c.txt", 0);
    assert!(first < second && second < file, "{calls:?}");
    assert_eq!(w.tree.bytes_of(&["new", "sub", "c.txt"]).unwrap(), b"data");
}

#[test]
fn t_s3_r4_a_stray_directory_is_not_exact_and_nothing_is_deleted() {
    let w = World::new();
    w.tree.fail_next("create_dir_exact", TreeErr::Exists);
    assert_eq!(w.create("new/c.txt", b"data"), code(Code::NotExact));
    assert_eq!(w.tree.count("delete_file"), 0);
    assert_eq!(w.tree.count("create_exact"), 0);
}

#[test]
fn t_s3_r4_an_unknown_directory_create_is_io_and_makes_no_file() {
    let w = World::new();
    w.tree.fail_next("create_dir_exact", TreeErr::Unknown);
    assert_eq!(w.create("new/c.txt", b"data"), code(Code::Io));
    assert_eq!(w.tree.count("create_exact"), 0);
}

#[test]
fn t_s3_r4_a_case_variant_is_not_exact_before_any_create() {
    let w = World::new();
    assert_eq!(w.create("docs/x.txt", b"data"), code(Code::NotExact));
    assert_eq!(w.tree.count("create_dir_exact"), 0);
    let w = World::new();
    assert_eq!(w.create("A.TXT", b"data"), code(Code::NotExact));
    assert_eq!(w.tree.count("create_exact"), 0);
}

#[test]
fn t_s3_r4_a_present_target_is_changed() {
    let w = World::new();
    assert_eq!(w.create("a.txt", b"data"), code(Code::Changed));
    assert_eq!(w.tree.count("create_exact"), 0);
}

#[test]
fn t_s3_r4_file_create_outcomes() {
    let stray = World::new();
    stray.tree.fail_next("create_exact", TreeErr::Exists);
    assert_eq!(stray.create("c.txt", b"x"), code(Code::Changed));

    let open_failed = World::new();
    open_failed.tree.fail_next("create_exact", TreeErr::Io);
    assert_eq!(open_failed.create("c.txt", b"x"), code(Code::Io));

    let refused = World::new();
    refused.tree.fail_next("create_exact", TreeErr::NotFound);
    assert_eq!(refused.create("c.txt", b"x"), code(Code::NotFound));

    let unknown = World::new();
    unknown.tree.fail_next("create_exact", TreeErr::Unknown);
    assert_eq!(unknown.create("c.txt", b"x"), Err(WriteFail::Unknown));

    let after_ok = World::new();
    after_ok.tree.fail_next("write_all", TreeErr::Io);
    assert_eq!(after_ok.create("c.txt", b"x"), Ok(WriteReply::Written { flushed: true, verified: false }));
}

// ---------------------------------------------------------------------------
// move
// ---------------------------------------------------------------------------

#[test]
fn t_s3_r5_a_move_runs_each_step_only_when_it_is_needed() {
    let across = World::new();
    assert_eq!(across.mv("a.txt", "to/a.txt", b"hello"), FLUSHED);
    assert_eq!((across.tree.count("move_into"), across.tree.count("rename_exact")), (1, 0));
    assert_eq!(across.tree.bytes_of(&["to", "a.txt"]).unwrap(), b"hello");

    let rename = World::new();
    assert_eq!(rename.mv("a.txt", "c.txt", b"hello"), FLUSHED);
    assert_eq!((rename.tree.count("move_into"), rename.tree.count("rename_exact")), (0, 1));

    let both = World::new();
    assert_eq!(both.mv("a.txt", "to/z.txt", b"hello"), FLUSHED);
    let calls = both.tree.calls();
    assert!(at(&calls, "move_into", 0) < at(&calls, "rename_exact", 0), "{calls:?}");

    let new_dir = World::new();
    assert_eq!(new_dir.mv("a.txt", "fresh/a.txt", b"hello"), FLUSHED);
    let calls = new_dir.tree.calls();
    assert!(at(&calls, "create_dir_exact:fresh", 0) < at(&calls, "move_into", 0), "{calls:?}");
}

#[test]
fn t_s3_r5_a_source_hash_mismatch_is_changed_with_no_move() {
    let w = World::new();
    assert_eq!(w.mv("a.txt", "to/a.txt", b"other"), code(Code::Changed));
    assert_eq!((w.tree.count("move_into"), w.tree.count("rename_exact"), w.tree.count("create_dir_exact")), (0, 0, 0));
}

#[test]
fn t_s3_r5_step_one_answers() {
    let proven = World::new();
    proven.tree.fail_next("move_into", TreeErr::NotFound);
    assert_eq!(proven.mv("a.txt", "to/a.txt", b"hello"), code(Code::NotFound));

    let unknown = World::new();
    unknown.tree.fail_next("move_into", TreeErr::Unknown);
    assert_eq!(unknown.mv("a.txt", "to/z.txt", b"hello"), Err(WriteFail::Unknown));
    assert_eq!(unknown.tree.count("move_into"), 1, "no rollback after an unknown step 1");
}

#[test]
fn t_s3_r5_step_two_answers_and_the_rollback_only_after_step_one() {
    let unknown = World::new();
    unknown.tree.fail_next("rename_exact", TreeErr::Unknown);
    assert_eq!(unknown.mv("a.txt", "to/z.txt", b"hello"), Err(WriteFail::Unknown));
    assert_eq!(unknown.tree.count("move_into"), 1, "no rollback after an unknown step 2");

    let in_place = World::new();
    in_place.tree.fail_next("rename_exact", TreeErr::Exists);
    assert_eq!(in_place.mv("a.txt", "c.txt", b"hello"), code(Code::Changed));
    assert_eq!(in_place.tree.count("move_into"), 0, "step 1 did not run, so there is nothing to roll back");

    let rolled_back = World::new();
    rolled_back.tree.fail_next("rename_exact", TreeErr::Io);
    assert_eq!(rolled_back.mv("a.txt", "to/z.txt", b"hello"), code(Code::Io));
    assert_eq!(rolled_back.tree.count("move_into"), 2, "step 1 then the rollback");
    assert_eq!(rolled_back.tree.bytes_of(&["a.txt"]).unwrap(), b"hello", "the file is back at its source");

    let stuck = World::new();
    stuck.tree.fail_next("rename_exact", TreeErr::Io);
    stuck.tree.fail_nth("move_into", 1, TreeErr::Io);
    assert_eq!(stuck.mv("a.txt", "to/z.txt", b"hello"), Err(WriteFail::Unknown), "a failed rollback is unknown");
}

// ---------------------------------------------------------------------------
// delete
// ---------------------------------------------------------------------------

#[test]
fn t_s3_r6_delete_removes_the_file_hashed() {
    let w = World::new();
    assert_eq!(w.delete("a.txt", b"hello"), FLUSHED);
    assert!(w.tree.bytes_of(&["a.txt"]).is_none());
}

#[test]
fn t_s3_r6_delete_names_the_length_of_the_hashed_read() {
    // The listing says 3 bytes, the file holds 5: a delete that passed no length would go through.
    let tree = FakeTree::new(AUTH, TREE_ID);
    tree.add_dir(&[], vec![file_entry("x.txt", 3)]);
    tree.add_file(&["x.txt"], b"hello");
    let w = World { tree: Arc::new(tree), row: Arc::new(AtomicBool::new(true)) };
    assert_eq!(w.delete("x.txt", b"hello"), code(Code::Changed));
    assert!(w.tree.bytes_of(&["x.txt"]).is_some());
}

#[test]
fn t_s3_r6_delete_answers() {
    let proven = World::new();
    proven.tree.fail_next("delete_file", TreeErr::NotFound);
    assert_eq!(proven.delete("a.txt", b"hello"), code(Code::NotFound));

    let dir = World::new();
    dir.tree.fail_next("delete_file", TreeErr::IsDir);
    assert_eq!(dir.delete("a.txt", b"hello"), code(Code::Invalid));

    let unknown = World::new();
    unknown.tree.fail_next("delete_file", TreeErr::Unknown);
    assert_eq!(unknown.delete("a.txt", b"hello"), Err(WriteFail::Unknown));

    let mismatch = World::new();
    assert_eq!(mismatch.delete("a.txt", b"other"), code(Code::Changed));
    assert_eq!(mismatch.tree.count("delete_file"), 0);
}

// ---------------------------------------------------------------------------
// remove_temp
// ---------------------------------------------------------------------------

#[test]
fn t_s3_r7_remove_temp_makes_no_tree_call() {
    let w = World::new();
    let args = RemoveTempArgs {
        root: Some("saf:x".to_owned()),
        handle: None,
        dir: String::new(),
        tmp: format!(".rt-{TOKEN}.tmp"),
        token: TOKEN.to_owned(),
    };
    assert_eq!(w.run(|fs| remove_temp_op(fs, false, &Fence::Open, &args)), Ok(WriteReply::Removed { removed: false, flushed: true }));
    assert!(w.tree.calls().is_empty());
    w.row.store(false, Ordering::SeqCst);
    assert_eq!(w.run(|fs| remove_temp_op(fs, false, &Fence::Open, &args)), code(Code::NotConsented));
}

// ---------------------------------------------------------------------------
// The write record and the outstanding count
// ---------------------------------------------------------------------------

#[test]
fn t_s3_r3_an_unknown_outcome_is_stored_as_outcome_unknown_and_runs_once() {
    let record = WriteRecord::with_capacity(8);
    let runs = AtomicUsize::new(0);
    let fp = [7u8; 32];
    let first = record.settle_with(TOKEN, fp, || {
        runs.fetch_add(1, Ordering::SeqCst);
        Err::<WriteReply, WriteFail>(WriteFail::Unknown)
    });
    assert_eq!(first, Err("outcome-unknown".to_owned()));
    let again = record.settle_with(TOKEN, fp, || {
        runs.fetch_add(1, Ordering::SeqCst);
        Ok::<WriteReply, WriteFail>(WriteReply::Flushed { flushed: true })
    });
    assert_eq!(again, Err("outcome-unknown".to_owned()));
    assert_eq!(runs.load(Ordering::SeqCst), 1);
}

#[test]
fn t_s3_r3_a_written_reply_serializes_with_both_fields() {
    assert_eq!(serde_json::to_value(WriteReply::Written { flushed: false, verified: false }).unwrap(), json!({ "flushed": false, "verified": false }));
    assert_eq!(serde_json::to_value(WriteReply::Flushed { flushed: true }).unwrap(), json!({ "flushed": true }));
}

/// The call of a replace that runs `write_reply` over an owned fake.
fn reply_over(world: &World, record: Arc<WriteRecord>, hold: crate::folder_fs::outstanding::Held) -> Result<WriteReply, String> {
    let body = b"abc";
    let call = call_of(write_args("a.txt", &sha256_hex(b"hello"), body.len()), body);
    let tree = Arc::clone(&world.tree);
    let (check_tree, row) = (Arc::clone(&world.tree), Arc::clone(&world.row));
    tauri::async_runtime::block_on(write_reply(
        record,
        call,
        hold,
        move || {
            Ok((
                move || check_of(&check_tree, &row),
                move |_: &CheckedTree| Shared(tree),
            ))
        },
        |fs: &SafFolderFs<Shared>, args: WriteArgs, bytes: &[u8]| write_op(fs, false, &Fence::Open, &args, bytes),
    ))
}

#[test]
fn t_s3_r11_a_panic_in_the_write_body_is_outcome_unknown_and_settles_the_token() {
    let w = World::new();
    w.tree.panic_next("write_all");
    let record = Arc::new(WriteRecord::with_capacity(8));
    let o = Outstanding::new();
    assert_eq!(reply_over(&w, record.clone(), o.enter()), Err("outcome-unknown".to_owned()));
    assert_eq!(o.count(), 0);
    let calls = w.tree.calls().len();
    assert_eq!(reply_over(&w, record, o.enter()), Err("outcome-unknown".to_owned()));
    assert_eq!(w.tree.calls().len(), calls, "the repeat runs nothing");
}

#[test]
fn t_s3_r12_the_command_hold_is_kept_until_the_body_ends_even_when_it_panics() {
    let o = Outstanding::new();
    let seen = Arc::new(AtomicUsize::new(usize::MAX));
    let (inside, counter) = (Arc::clone(&seen), Arc::clone(&o));
    let call = WriteCall { token: TOKEN.to_owned(), fp: [1u8; 32], args: (), body: Vec::new() };
    let record = Arc::new(WriteRecord::with_capacity(8));
    let reply = tauri::async_runtime::block_on(settle_write_with(record.clone(), call, o.enter(), move |_, _| -> Result<WriteReply, Code> {
        inside.store(counter.count(), Ordering::SeqCst);
        panic!("the body panicked");
    }));
    assert_eq!(reply, Err("outcome-unknown".to_owned()));
    assert_eq!(seen.load(Ordering::SeqCst), 1, "the hold is up while the body runs");
    assert_eq!(o.count(), 0, "a panic still ends the hold");

    let (inside, counter) = (Arc::clone(&seen), Arc::clone(&o));
    let call = WriteCall { token: "fedcba9876543210".to_owned(), fp: [2u8; 32], args: (), body: Vec::new() };
    let reply = tauri::async_runtime::block_on(settle_write_with(record, call, o.enter(), move |_, _| -> Result<WriteReply, Code> {
        inside.store(counter.count(), Ordering::SeqCst);
        Ok(WriteReply::Flushed { flushed: true })
    }));
    assert_eq!(reply, Ok(WriteReply::Flushed { flushed: true }));
    assert_eq!(seen.load(Ordering::SeqCst), 1);
    assert_eq!(o.count(), 0);

    let held = o.enter();
    assert_eq!(outstanding_reply(&o), json!({ "outstanding": 1 }));
    drop(held);
    assert_eq!(outstanding_reply(&o), json!({ "outstanding": 0 }));
}

// ---------------------------------------------------------------------------
// A late truncate: a mutating call that outlives its caller's wait stays counted
// ---------------------------------------------------------------------------

fn provider_tree(provider: &Arc<FakeProvider>, link: &Arc<Outstanding>) -> AndroidTreeIo {
    let transport = Arc::clone(provider) as Arc<dyn Transport>;
    AndroidTreeIo::new(Link::with_outstanding(transport, SHORT, Arc::clone(link)), PROVIDER_AUTH, PROVIDER_BASE)
}

fn poll_to(counter: &Outstanding, wanted: usize) {
    let deadline = Instant::now() + Duration::from_secs(5);
    while counter.count() != wanted && Instant::now() < deadline {
        std::thread::sleep(Duration::from_millis(10));
    }
    assert_eq!(counter.count(), wanted);
}

#[test]
fn t_s3_r10_a_create_whose_open_outlives_the_wait_is_unknown_and_stays_counted() {
    let provider = FakeProvider::new(Fold::Exact);
    let gate = provider.gate("openWrite");
    let (cmd, link) = (Outstanding::new(), Outstanding::new());
    let record = Arc::new(WriteRecord::with_capacity(8));
    let body = b"abc";
    let call = call_of(write_args("c.txt", "absent", body.len()), body);
    let (maker, link_for_tree) = (Arc::clone(&provider), Arc::clone(&link));
    let reply = tauri::async_runtime::block_on(write_reply(
        record,
        call,
        cmd.enter(),
        move || {
            Ok((
                || Ok(CheckedTree { authority: PROVIDER_AUTH.to_owned(), tree_doc_id: PROVIDER_BASE.to_owned(), fence: Fence::Open }),
                move |_: &CheckedTree| provider_tree(&maker, &link_for_tree),
            ))
        },
        |fs: &SafFolderFs<AndroidTreeIo>, args: WriteArgs, bytes: &[u8]| write_op(fs, false, &Fence::Open, &args, bytes),
    ));
    assert_eq!(reply, Err("outcome-unknown".to_owned()));
    assert_eq!(cmd.count(), 0, "the command body has ended");
    assert_eq!(link.count(), 1, "the open is still on its worker");
    gate.release();
    poll_to(&link, 0);
    assert!(provider.modes().contains(&"wt".to_owned()), "the late open truncated: {:?}", provider.modes());
}

#[test]
fn t_s3_r10_every_mutating_verb_is_counted_and_a_read_is_not() {
    let root: Vec<String> = Vec::new();
    let d = vec!["d".to_owned()];
    let legs: Vec<(&str, Box<dyn Fn(&AndroidTreeIo) -> bool>)> = vec![
        ("createFile", Box::new({ let root = root.clone(); move |tree| tree.create_exact(&root, "n.txt").is_err() })),
        ("createDir", Box::new({ let root = root.clone(); move |tree| tree.create_dir_exact(&root, "nd").is_err() })),
        ("rename", Box::new({ let root = root.clone(); move |tree| tree.rename_exact(&root, "a.txt", "b.txt").is_err() })),
        ("move", Box::new({ let (root, d) = (root.clone(), d.clone()); move |tree| tree.move_into(&root, "a.txt", &d).is_err() })),
        ("deleteFile", Box::new({ let root = root.clone(); move |tree| tree.delete_file(&root, "a.txt", None).is_err() })),
        ("list", Box::new({ let root = root.clone(); move |tree| tree.list(&root).is_err() })),
    ];
    for (verb, call) in &legs {
        // Each verb runs against its own provider: a late call applies its change.
        let provider = FakeProvider::new(Fold::Exact);
        provider.add_file("a.txt", 3);
        provider.add_dir("d");
        let link = Outstanding::new();
        let tree = provider_tree(&provider, &link);
        let gate = provider.gate(verb);
        assert!(call(&tree), "{verb} timed out");
        let wanted = if *verb == "list" { 0 } else { 1 };
        assert_eq!(link.count(), wanted, "{verb}: a mutating verb stays counted after its caller gave up, a read never is");
        gate.release();
        poll_to(&link, 0);
    }
}

#[test]
fn t_s3_r4_create_dir_exact_answers_exists_for_a_stray_leaf_and_deletes_nothing() {
    let root: Vec<String> = Vec::new();

    // The provider already holds the name: it makes another leaf, which is a stray directory left alone.
    let provider = FakeProvider::new(Fold::Exact);
    provider.add_dir("nd");
    let tree = provider_tree(&provider, &Outstanding::new());
    assert!(matches!(tree.create_dir_exact(&root, "nd"), Err(TreeErr::Exists)));
    assert!(provider.is_dir("nd"), "the existing directory stays");
    assert!(provider.is_dir("nd (1)"), "the stray directory stays");
    assert_eq!(provider.count("deleteFile"), 0, "a stray directory is never deleted");

    // The provider makes the exact leaf: the directory is created.
    let fresh = FakeProvider::new(Fold::Exact);
    let tree = provider_tree(&fresh, &Outstanding::new());
    assert!(matches!(tree.create_dir_exact(&root, "nd"), Ok(())));
    assert!(fresh.is_dir("nd"));
    assert_eq!(fresh.count("deleteFile"), 0);
}

#[cfg(unix)]
#[test]
fn t_s3_r10_an_open_write_is_counted() {
    let provider = FakeProvider::new(Fold::Exact);
    provider.add_file("a.txt", 3);
    let link = Outstanding::new();
    let tree = provider_tree(&provider, &link);
    let gate = provider.gate("openWrite");
    assert!(tree.open_replace(&Vec::new(), "a.txt").is_err());
    assert_eq!(link.count(), 1);
    gate.release();
    poll_to(&link, 0);
}

// ---------------------------------------------------------------------------
// The verb wrapper over a real tree and the fake provider
// ---------------------------------------------------------------------------

#[cfg(unix)]
mod over_provider {
    use super::*;
    use crate::saf_tree::fake_provider::{self, Injection};
    use crate::saf_tree::tree_io::KotlinKind;

    fn replace_over(provider: &Arc<FakeProvider>) -> Result<WriteReply, WriteFail> {
        let link = Outstanding::new();
        let tree = provider_tree(provider, &link);
        let args = write_args("a.txt", &sha256_hex(b"hello"), 3);
        checked_write(
            || Ok(CheckedTree { authority: PROVIDER_AUTH.to_owned(), tree_doc_id: PROVIDER_BASE.to_owned(), fence: Fence::Open }),
            move |_| tree,
            |fs| write_op(fs, false, &Fence::Open, &args, b"abc"),
        )
    }

    #[test]
    fn a_replace_over_the_provider_lands_the_bytes() {
        let provider = FakeProvider::new(Fold::Exact);
        provider.add_file_bytes("a.txt", b"hello");
        assert_eq!(replace_over(&provider), FLUSHED);
        assert_eq!(provider.bytes_of("a.txt").unwrap(), b"abc");
    }

    #[test]
    fn t_s3_r2_a_timeout_malformed_or_uncertain_open_is_unknown() {
        for injection in [
            Injection::new(fake_provider::Fail::Timeout, false),
            Injection::new(fake_provider::Fail::Malformed, false),
            Injection::reject(KotlinKind::Uncertain, false),
            Injection::reject(KotlinKind::Io, false),
        ] {
            let provider = FakeProvider::new(Fold::Exact);
            provider.add_file_bytes("a.txt", b"hello");
            provider.script("openWrite", vec![injection.clone()]);
            assert_eq!(replace_over(&provider), Err(WriteFail::Unknown), "{injection:?}");
        }
    }

    #[test]
    fn t_s3_r2_a_refused_or_secured_open_is_a_definite_code() {
        for (kind, wanted) in [(KotlinKind::Refused, Code::NotFound), (KotlinKind::IsDirectory, Code::Invalid)] {
            let provider = FakeProvider::new(Fold::Exact);
            provider.add_file_bytes("a.txt", b"hello");
            provider.script("openWrite", vec![Injection::reject(kind, false)]);
            assert_eq!(replace_over(&provider), code(wanted), "{kind:?}");
            assert_eq!(provider.bytes_of("a.txt").unwrap(), b"hello");
        }
    }
}

// ---------------------------------------------------------------------------
// The sync-folder fence
// ---------------------------------------------------------------------------

/// One write whose check answers the fence of the sync folder `sync_doc`, as
/// `Authority::check` does.
fn run_around(w: &World, sync_doc: &str, op: impl FnOnce(&SafFolderFs<Shared>) -> FResult<Settled>) -> Result<WriteReply, WriteFail> {
    let key = derive_key(AUTH, sync_doc).unwrap();
    let tree = Arc::clone(&w.tree);
    let (check_tree, row) = (Arc::clone(&w.tree), Arc::clone(&w.row));
    let check = move || {
        let fence = fence_of_tree(Some(&key), AUTH, TREE_ID)?;
        check_of(&check_tree, &row).map(|checked| CheckedTree { fence, ..checked })
    };
    checked_write(check, move |_| Shared(tree), op)
}

fn move_args(from: &str, to: &str, expect_bytes: &[u8]) -> MoveArgs {
    MoveArgs {
        root: Some("saf:x".to_owned()),
        handle: None,
        from: from.to_owned(),
        to: to.to_owned(),
        expect_pre_hash: sha256_hex(expect_bytes),
        token: TOKEN.to_owned(),
    }
}

fn delete_args(rel: &str, expect_bytes: &[u8]) -> DeleteArgs {
    DeleteArgs {
        root: Some("saf:x".to_owned()),
        handle: None,
        rel: rel.to_owned(),
        expect_pre_hash: sha256_hex(expect_bytes),
        token: TOKEN.to_owned(),
    }
}

fn mutations(w: &World) -> usize {
    ["open_write", "create_exact", "create_dir_exact", "delete_file", "rename_exact", "move_into"]
        .iter()
        .map(|verb| w.tree.count(verb))
        .sum()
}

#[test]
fn saf_writes_refuse_every_operation_in_the_sync_folder() {
    const SYNC: &str = "primary:Notes/Sync";
    // The record's key was made from `Sync`; the folder is listed as `sync`.
    let tree = FakeTree::new(AUTH, TREE_ID);
    tree.add_dir(&[], vec![file_entry("a.txt", 5), dir_entry("sync"), dir_entry("Sync2")]);
    tree.add_dir(&["sync"], vec![file_entry("s.txt", 6), dir_entry("deep")]);
    tree.add_dir(&["sync", "deep"], vec![file_entry("d.txt", 4)]);
    tree.add_dir(&["Sync2"], vec![file_entry("x.txt", 1)]);
    tree.add_file(&["a.txt"], b"hello");
    tree.add_file(&["sync", "s.txt"], b"secret");
    tree.add_file(&["sync", "deep", "d.txt"], b"deep");
    tree.add_file(&["Sync2", "x.txt"], b"x");
    let w = World { tree: Arc::new(tree), row: Arc::new(AtomicBool::new(true)) };
    let replace = |rel: &str, old: &[u8]| {
        let args = write_args(rel, &sha256_hex(old), 3);
        run_around(&w, SYNC, |fs| write_op(fs, false, fs.fence(), &args, b"new"))
    };
    let create = |rel: &str| {
        let args = write_args(rel, "absent", 3);
        run_around(&w, SYNC, |fs| write_op(fs, false, fs.fence(), &args, b"new"))
    };
    let mv = |from: &str, to: &str, old: &[u8]| {
        let args = move_args(from, to, old);
        run_around(&w, SYNC, |fs| move_op(fs, false, fs.fence(), &args))
    };
    let delete = |rel: &str, old: &[u8]| {
        let args = delete_args(rel, old);
        run_around(&w, SYNC, |fs| delete_op(fs, false, fs.fence(), &args))
    };
    let remove_temp = |dir: &str| {
        let args = RemoveTempArgs {
            root: Some("saf:x".to_owned()),
            handle: None,
            dir: dir.to_owned(),
            tmp: format!(".rt-{TOKEN}.tmp"),
            token: TOKEN.to_owned(),
        };
        run_around(&w, SYNC, |fs| remove_temp_op(fs, false, fs.fence(), &args))
    };

    for (rel, old) in [("sync/s.txt", &b"secret"[..]), ("sync/deep/d.txt", b"deep"), ("SYNC/s.txt", b"secret"), ("sync", b"")] {
        assert_eq!(replace(rel, old), code(Code::SyncFolder), "replace {rel}");
        assert_eq!(delete(rel, old), code(Code::SyncFolder), "delete {rel}");
        assert_eq!(mv(rel, "out.txt", old), code(Code::SyncFolder), "move out {rel}");
    }
    for rel in ["sync/new.txt", "sync/deep/new.txt", "sync/more/new.txt", "SYNC/new.txt"] {
        assert_eq!(create(rel), code(Code::SyncFolder), "create {rel}");
        assert_eq!(mv("a.txt", rel, b"hello"), code(Code::SyncFolder), "move in {rel}");
    }
    for dir in ["sync", "sync/deep", "SYNC"] {
        assert_eq!(remove_temp(dir), code(Code::SyncFolder), "remove temp {dir}");
    }
    assert_eq!(mutations(&w), 0, "{:?}", w.tree.calls());

    assert_eq!(replace("Sync2/x.txt", b"x"), FLUSHED, "a sibling");
    assert_eq!(mv("a.txt", "Sync2/a.txt", b"hello"), FLUSHED, "a move into a sibling");
}

#[test]
fn saf_a_folder_above_the_sync_folder_is_neither_moved_nor_deleted() {
    const SYNC: &str = "primary:Notes/sub/Sync";
    let w = World::new();
    w.tree.add_dir(&["sub"], vec![file_entry("b.txt", 6), dir_entry("Sync")]);
    w.tree.add_dir(&["sub", "Sync"], vec![]);
    let args = move_args("sub", "to/sub", b"");
    assert!(run_around(&w, SYNC, |fs| move_op(fs, false, fs.fence(), &args)).is_err());
    let args = delete_args("sub", b"");
    assert!(run_around(&w, SYNC, |fs| delete_op(fs, false, fs.fence(), &args)).is_err());
    assert_eq!(mutations(&w), 0, "{:?}", w.tree.calls());
}

#[test]
fn saf_checked_write_sync_folder_chosen_mid_call_is_not_confirmed() {
    let w = World::new();
    let checks = AtomicUsize::new(0);
    let args = write_args("a.txt", &sha256_hex(b"hello"), 3);
    let tree = Arc::clone(&w.tree);
    let reply = checked_write(
        || {
            if checks.fetch_add(1, Ordering::SeqCst) == 0 {
                check_of(&w.tree, &w.row)
            } else {
                Err(Code::SyncFolder)
            }
        },
        move |_| Shared(tree),
        |fs| write_op(fs, false, fs.fence(), &args, b"abc"),
    );
    assert_eq!(reply, Ok(WriteReply::Written { flushed: true, verified: false }));
}
