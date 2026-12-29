//! Guards of the Android folder reads: `walk.rs` over a tree through `SafFolderFs`, and
//! `checked_read` around it. They are new-contract guards: the module has no earlier
//! version to fail against.

use std::cell::{Cell, RefCell};

use super::authority::CheckedTree;
use super::fake::{dir_entry, file_entry, Change, FakeTree, FakeWrite};
use super::folder_fs::{checked_read, SafFolderFs};
use super::key::derive_key;
use super::tree_io::{Caps, Entry, TreeIo, TreeResult, WriteMode};
use super::EXTERNAL_STORAGE_AUTHORITY;
use crate::folder_fs::sync_fence::{fence_of_tree, Fence};
use crate::folder_fs::walk::{self, Outcome, ReadBudget, WalkCaps};
use crate::folder_fs::{Code, FResult, FolderFs};

const AUTH: &str = EXTERNAL_STORAGE_AUTHORITY;
const TREE_ID: &str = "primary:Notes";

/// A borrowed fake: `checked_read` owns its tree, and the test keeps the fake to move its world.
struct Lent<'a>(&'a FakeTree);

impl TreeIo for Lent<'_> {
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

/// A fake tree and the three facts the authority's `check` reads: the store row, the
/// persisted grant and the root.
struct World {
    tree: FakeTree,
    row: Cell<bool>,
    checks: Cell<usize>,
}

impl World {
    fn new() -> World {
        let tree = FakeTree::new(AUTH, TREE_ID);
        tree.add_dir(
            &[],
            vec![
                file_entry("a.txt", 5),
                file_entry("Foo", 3),
                file_entry("foo", 3),
                file_entry(".env", 4),
                dir_entry(".ssh"),
                dir_entry("sub"),
            ],
        );
        tree.add_dir(&[".ssh"], vec![file_entry("x", 1)]);
        tree.add_dir(&["sub"], vec![file_entry("b.md", 6)]);
        tree.add_file(&["a.txt"], b"hello");
        tree.add_file(&["Foo"], b"BIG");
        tree.add_file(&["foo"], b"low");
        tree.add_file(&[".env"], b"key=");
        tree.add_file(&[".ssh", "x"], b"s");
        tree.add_file(&["sub", "b.md"], b"needle");
        World { tree, row: Cell::new(true), checks: Cell::new(0) }
    }

    /// What `Authority::check` answers from the same three facts.
    fn check(&self) -> FResult<CheckedTree> {
        self.checks.set(self.checks.get() + 1);
        if !self.row.get() {
            return Err(Code::NotConsented);
        }
        if !self.tree.holds_grant() {
            return Err(Code::RootRevoked);
        }
        if !self.tree.root_present() {
            return Err(Code::RootMissing);
        }
        Ok(CheckedTree { authority: AUTH.to_owned(), tree_doc_id: TREE_ID.to_owned(), fence: Fence::Open })
    }

    fn read<R>(&self, body: impl FnOnce(&SafFolderFs<Lent<'_>>) -> FResult<R>) -> FResult<R> {
        checked_read(|| self.check(), |_| Lent(&self.tree), body)
    }
}

#[derive(Clone, Copy, Debug)]
enum Op {
    List,
    Walk,
    ReadMany,
}

const OPS: [Op; 3] = [Op::List, Op::Walk, Op::ReadMany];

/// One read of the root and what it found, as names.
fn run_op<T: TreeIo<Dir = Vec<String>>>(op: Op, fs: &SafFolderFs<T>) -> FResult<Vec<String>> {
    let root = fs.root_path();
    match op {
        Op::List => {
            let reply = walk::list_fenced(fs, root, "", 5000, false, &Fence::Open)?;
            Ok(reply.entries.into_iter().map(|entry| entry.name).collect())
        }
        Op::Walk => {
            let caps = WalkCaps { max_files: 5000, max_bytes: 32 * 1024 * 1024, ms: 5000 };
            let reply = walk::walk_fenced(fs, root, "", caps, false, &Fence::Open)?;
            Ok(reply.files.into_iter().map(|file| file.rel).collect())
        }
        Op::ReadMany => {
            let rels: Vec<String> = ["a.txt", "sub/b.md", "Foo", "foo"].iter().map(|rel| (*rel).to_owned()).collect();
            let budget = ReadBudget { per_file: 1024, total: 4096 };
            let reply = walk::read_many_fenced(fs, root, &rels, budget, false, &Fence::Open)?;
            Ok(reply
                .files
                .into_iter()
                .filter(|entry| matches!(entry.outcome, Outcome::Bytes { .. }))
                .map(|entry| entry.rel)
                .collect())
        }
    }
}

/// How many tree calls a clean read makes.
fn clean_calls(op: Op) -> usize {
    let world = World::new();
    world.read(|fs| run_op(op, fs)).expect("a clean read answers");
    world.tree.calls().len()
}

#[test]
fn saf_folder_fs_reuses_walk_floor_exact() {
    let world = World::new();
    let names = world.read(|fs| run_op(Op::List, fs)).unwrap();
    assert!(names.contains(&"Foo".to_owned()) && names.contains(&"foo".to_owned()), "exact names, both spellings: {names:?}");
    assert!(!names.contains(&".env".to_owned()), "the floor hides .env from the listing: {names:?}");

    let files = world.read(|fs| run_op(Op::Walk, fs)).unwrap();
    assert_eq!(files, ["Foo", "a.txt", "foo", "sub/b.md"], "the walk skips .env and .ssh/x");

    let rels: Vec<String> = [".env", ".ssh/x", "Foo", "foo", "FOO", "sub/b.md"].iter().map(|rel| (*rel).to_owned()).collect();
    let reply = world
        .read(|fs| {
            let budget = ReadBudget { per_file: 1024, total: 4096 };
            walk::read_many_fenced(fs, fs.root_path(), &rels, budget, false, &Fence::Open)
        })
        .unwrap();
    let outcomes: Vec<&Outcome> = reply.files.iter().map(|entry| &entry.outcome).collect();
    assert_eq!(outcomes[0], &Outcome::Failed(Code::Floor));
    assert_eq!(outcomes[1], &Outcome::Failed(Code::Floor));
    assert!(matches!(outcomes[2], Outcome::Bytes { size: 3, .. }));
    assert!(matches!(outcomes[3], Outcome::Bytes { size: 3, .. }));
    assert_eq!(outcomes[4], &Outcome::Failed(Code::NotFound), "a case variant is not a name the listing produced");
    assert!(matches!(outcomes[5], Outcome::Bytes { size: 6, .. }));
    assert_eq!(&reply.bytes, b"BIGlowneedle", "Foo and foo are different files");

    let hashed = world.read(|fs| walk::hash_fenced(fs, fs.root_path(), "sub/b.md", false, &Fence::Open)).unwrap();
    assert_eq!((hashed.size, hashed.mode), (6, None));
}

#[test]
fn saf_folder_fs_identity_is_stable_and_distinct() {
    let world = World::new();
    world
        .read(|fs| {
            let root = fs.open_root(fs.root_path()).unwrap();
            let first = fs.list(&root).unwrap();
            let second = fs.list(&root).unwrap();
            assert_eq!(first, second, "ino is stable across calls");
            let mut inos: Vec<u64> = first.iter().map(|(_, meta)| meta.ino).collect();
            inos.sort_unstable();
            inos.dedup();
            assert_eq!(inos.len(), first.len(), "siblings are distinct");
            let sub = fs.open_dir_at(&root, "sub".as_ref()).unwrap();
            let listed = first.iter().find(|(name, _)| name == "sub").unwrap().1;
            assert_eq!(fs.dir_meta(&sub).unwrap(), listed, "the opened directory has the identity it was listed with");
            assert_eq!(fs.lstat(fs.root_path()).unwrap(), fs.dir_meta(&root).unwrap());
            assert!(fs.canonicalize(std::path::Path::new("/elsewhere")).is_err());
            Ok(())
        })
        .unwrap();
}

#[test]
fn saf_checked_read_happy_path_checks_exactly_twice() {
    let world = World::new();
    let found = world.read(|fs| run_op(Op::Walk, fs)).unwrap();
    assert_eq!(found, ["Foo", "a.txt", "foo", "sub/b.md"]);
    assert_eq!(world.checks.get(), 2, "once before the body and once after");
}

#[test]
fn saf_checked_read_refuses_before_any_tree_call() {
    let world = World::new();
    world.row.set(false);
    for op in OPS {
        assert_eq!(world.read(|fs| run_op(op, fs)), Err(Code::NotConsented), "{op:?}");
    }
    assert!(world.tree.calls().is_empty(), "a folder that fails its check is never reached: {:?}", world.tree.calls());
    assert_eq!(world.checks.get(), 3, "no recheck after a refused first check");
}

#[test]
fn saf_checked_read_grant_released_mid_call_answers_root_revoked() {
    for op in OPS {
        let at = (clean_calls(op) / 2).max(1);
        let world = World::new();
        world.tree.after_calls(at, Change::Release);
        assert_eq!(world.read(|fs| run_op(op, fs)), Err(Code::RootRevoked), "{op:?} released after {at}");
    }
}

#[test]
fn saf_checked_read_transient_grant_is_seen_by_the_recheck_alone() {
    for op in OPS {
        let at = (clean_calls(op) / 2).max(1);
        let world = World::new();
        world.tree.provider_survives_release();
        world.tree.after_calls(at, Change::Release);
        let body = RefCell::new(None);
        let answer = world.read(|fs| {
            let result = run_op(op, fs);
            *body.borrow_mut() = Some(result.clone());
            result
        });
        let body = body.into_inner().expect("the body ran");
        assert!(body.is_ok(), "the provider kept answering, so the body found everything: {op:?} {body:?}");
        assert_eq!(answer, Err(Code::RootRevoked), "{op:?}");
    }
}

#[test]
fn saf_checked_read_root_removed_mid_call_answers_root_missing() {
    for op in OPS {
        let at = (clean_calls(op) / 2).max(1);
        let world = World::new();
        world.tree.after_calls(at, Change::RemoveRoot);
        assert_eq!(world.read(|fs| run_op(op, fs)), Err(Code::RootMissing), "{op:?} removed after {at}");
    }
}

#[test]
fn saf_checked_read_retaking_the_grant_does_not_clear_a_loss_the_body_saw() {
    // `read_many` goes on after one file fails to open, so the grant can be back before the
    // end: the recheck then passes and only the tree's own report says it was lost.
    let clean = World::new();
    clean.read(|fs| run_op(Op::ReadMany, fs)).unwrap();
    let opened = clean.tree.calls().iter().position(|call| call == "open_read:a.txt").expect("a.txt is opened");

    let world = World::new();
    world.tree.after_calls(opened, Change::Release);
    world.tree.after_calls(opened + 1, Change::Retake);
    let mut body = None;
    let answer = world.read(|fs| {
        body = Some(run_op(Op::ReadMany, fs));
        body.clone().unwrap()
    });
    assert!(world.tree.holds_grant(), "the grant was back before the end");
    assert_eq!(body, Some(Ok(vec!["sub/b.md".to_owned(), "Foo".to_owned(), "foo".to_owned()])), "the body went on without a.txt");
    assert_eq!(answer, Err(Code::RootRevoked));
}

#[test]
fn saf_checked_read_row_forgotten_mid_call_answers_not_consented() {
    for op in OPS {
        let world = World::new();
        let answer = world.read(|fs| {
            let result = run_op(op, fs);
            world.row.set(false);
            result
        });
        assert_eq!(answer, Err(Code::NotConsented), "{op:?}");
    }
}

/// A workspace with the sync folder in it: the record's key was made from `Sync` and the
/// folder is listed as `sync`. `Sync2` shares its name's start.
fn around_sync() -> World {
    let tree = FakeTree::new(AUTH, TREE_ID);
    tree.add_dir(&[], vec![file_entry("a.txt", 5), dir_entry("sync"), dir_entry("Sync2")]);
    tree.add_dir(&["sync"], vec![file_entry("s.txt", 6), dir_entry("deep")]);
    tree.add_dir(&["sync", "deep"], vec![file_entry("d.txt", 4)]);
    tree.add_dir(&["Sync2"], vec![file_entry("x.txt", 1)]);
    tree.add_file(&["a.txt"], b"hello");
    tree.add_file(&["sync", "s.txt"], b"secret");
    tree.add_file(&["sync", "deep", "d.txt"], b"deep");
    tree.add_file(&["Sync2", "x.txt"], b"x");
    World { tree, row: Cell::new(true), checks: Cell::new(0) }
}

/// A read whose check answers the fence of the sync folder, as `Authority::check` does.
fn read_around_sync<R>(world: &World, body: impl FnOnce(&SafFolderFs<Lent<'_>>) -> FResult<R>) -> FResult<R> {
    let key = derive_key(AUTH, "primary:Notes/Sync").unwrap();
    let check = || {
        let fence = fence_of_tree(Some(&key), AUTH, TREE_ID)?;
        world.check().map(|checked| CheckedTree { fence, ..checked })
    };
    checked_read(check, |_| Lent(&world.tree), body)
}

#[test]
fn saf_reads_leave_out_the_sync_folder_and_refuse_a_path_in_it() {
    let world = around_sync();
    let mut names = read_around_sync(&world, |fs| {
        let reply = walk::list_fenced(fs, fs.root_path(), "", 5000, false, fs.fence())?;
        Ok(reply.entries.into_iter().map(|entry| entry.name).collect::<Vec<_>>())
    })
    .unwrap();
    names.sort();
    assert_eq!(names, ["Sync2", "a.txt"]);
    let caps = || WalkCaps { max_files: 5000, max_bytes: 32 * 1024 * 1024, ms: 5000 };
    let files = read_around_sync(&world, |fs| {
        let reply = walk::walk_fenced(fs, fs.root_path(), "", caps(), false, fs.fence())?;
        Ok(reply.files.into_iter().map(|file| file.rel).collect::<Vec<_>>())
    });
    assert_eq!(files.unwrap(), ["Sync2/x.txt", "a.txt"]);

    for dir in ["sync", "sync/deep", "SYNC"] {
        let listed = read_around_sync(&world, |fs| {
            walk::list_fenced(fs, fs.root_path(), dir, 5000, false, fs.fence()).map(drop)
        });
        assert_eq!(listed, Err(Code::SyncFolder), "list {dir}");
        let walked = read_around_sync(&world, |fs| {
            walk::walk_fenced(fs, fs.root_path(), dir, caps(), false, fs.fence()).map(drop)
        });
        assert_eq!(walked, Err(Code::SyncFolder), "walk {dir}");
    }

    let inside = ["sync/s.txt", "sync/deep/d.txt", "SYNC/s.txt", "sync"];
    for rel in inside {
        let hashed = read_around_sync(&world, |fs| {
            walk::hash_fenced(fs, fs.root_path(), rel, false, fs.fence()).map(drop)
        });
        assert_eq!(hashed, Err(Code::SyncFolder), "hash {rel}");
    }

    let rels: Vec<String> = inside.iter().chain(&["Sync2/x.txt"]).map(|rel| (*rel).to_owned()).collect();
    let reply = read_around_sync(&world, |fs| {
        let budget = ReadBudget { per_file: 1024, total: 4096 };
        walk::read_many_fenced(fs, fs.root_path(), &rels, budget, false, fs.fence())
    })
    .unwrap();
    for (rel, entry) in inside.iter().zip(&reply.files) {
        assert_eq!(entry.outcome, Outcome::Failed(Code::SyncFolder), "read {rel}");
    }
    assert_eq!(&reply.bytes, b"x", "only the sibling's bytes");
}

#[test]
fn saf_checked_read_sync_folder_chosen_mid_call_gives_no_data() {
    for op in OPS {
        let world = World::new();
        let chosen = Cell::new(false);
        let answer = checked_read(
            || if chosen.get() { Err(Code::SyncFolder) } else { world.check() },
            |_| Lent(&world.tree),
            |fs| {
                let result = run_op(op, fs);
                chosen.set(true);
                result
            },
        );
        assert_eq!(answer, Err(Code::SyncFolder), "{op:?}");
    }
}
