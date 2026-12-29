//! The Android folder reads: `walk.rs` over a granted tree.
//!
//! `SafFolderFs` implements the `folder_fs::FolderFs` primitives over a `TreeIo`, so the
//! shared resolver, the floor, the exact-name rules and the walk caps run unchanged on
//! Android. The adapter adds no rule of its own; it carries the sync-folder fence of the
//! check that let the call in, which every operation takes from it.
//!
//! - A directory handle is the list of names below the root. Its identity is synthetic:
//!   `dev` is a constant and `ino` a hash of the names, so the resolver's "the opened
//!   directory is the one that was stat'ed" proof compares what the provider listed.
//! - A listing is read once per call and serves `lstat_at`, `list` and the name proof. A
//!   name is found by exact comparison in it; a provider's answer for a case variant is
//!   never trusted.
//! - The first `Revoked` or `Missing` the tree answers is remembered: the read then answers
//!   that code whatever the resolver made of the failure.
//!
//! `checked_read` is the one entry of a read: the folder is checked before the first tree
//! call and again after the body, and the answer is either the body's complete result or
//! exactly one code. A grant released, a root removed or a row forgotten while the body ran
//! therefore never yields a result presented as complete.

use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::ffi::{OsStr, OsString};
use std::io;
use std::path::{Path, PathBuf};

use super::authority::CheckedTree;
use super::tree_io::{Entry, EntryKind, TreeErr, TreeIo};
use crate::folder_fs::sync_fence::Fence;
use crate::folder_fs::{Code, FResult, FolderFs, Kind, Meta};

/// The one canonical root the adapter accepts. It is never shown to the page and never
/// reaches a provider; only `walk.rs` joins names to it.
const ROOT: &str = "/saf-tree";

/// The `dev` of every synthetic identity.
const DEV: u64 = 0x5af0_7ee1;

/// FNV-1a over the names, each closed by a byte no name can contain.
fn ino_of(path: &[String]) -> u64 {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for name in path {
        for byte in name.bytes().chain(std::iter::once(0xff)) {
            hash ^= u64::from(byte);
            hash = hash.wrapping_mul(0x0100_0000_01b3);
        }
    }
    hash
}

fn dir_meta_of(path: &[String]) -> Meta {
    Meta { kind: Kind::Dir, dev: DEV, ino: ino_of(path), len: 0, attrs: 0, perm: None }
}

fn entry_meta(dir: &[String], entry: &Entry) -> Meta {
    let mut path = dir.to_vec();
    path.push(entry.name.clone());
    match entry.kind {
        EntryKind::Dir => dir_meta_of(&path),
        EntryKind::File => Meta { kind: Kind::File, dev: DEV, ino: ino_of(&path), len: entry.len, attrs: 0, perm: None },
    }
}

/// An open file: the tree's handle, its identity and the offset the next chunk reads at.
pub(crate) struct SafFile<F> {
    file: F,
    meta: Meta,
    offset: u64,
}

pub(crate) struct SafFolderFs<T: TreeIo<Dir = Vec<String>>> {
    tree: T,
    fence: Fence,
    root: PathBuf,
    listings: RefCell<HashMap<Vec<String>, Vec<Entry>>>,
    gone: Cell<Option<Code>>,
}

impl<T: TreeIo<Dir = Vec<String>>> SafFolderFs<T> {
    pub(crate) fn new(tree: T, fence: Fence) -> SafFolderFs<T> {
        SafFolderFs { tree, fence, root: PathBuf::from(ROOT), listings: RefCell::new(HashMap::new()), gone: Cell::new(None) }
    }

    /// What this call must keep out of.
    pub(crate) fn fence(&self) -> &Fence {
        &self.fence
    }

    /// The canonical root to hand to the `walk.rs` operations.
    pub(crate) fn root_path(&self) -> &Path {
        &self.root
    }

    /// The code of the first `Revoked` or `Missing` the tree answered, if any.
    pub(crate) fn gone(&self) -> Option<Code> {
        self.gone.get()
    }

    /// The tree, for the write verbs of `folder_write`.
    pub(crate) fn tree(&self) -> &T {
        &self.tree
    }

    /// Forgets the listing of `dir`: a mutation changed it, so the next lookup or verify
    /// reads it again.
    pub(crate) fn invalidate(&self, dir: &Vec<String>) {
        self.listings.borrow_mut().remove(dir);
    }

    /// Remembers a loss of the grant or the root a write verb reported, as a read does.
    pub(crate) fn note_gone(&self, error: TreeErr) {
        let _ = self.fail(error);
    }

    /// The OS error of a failed tree call; remembers the first loss of the grant or the root.
    fn fail(&self, error: TreeErr) -> io::Error {
        match error {
            TreeErr::Revoked => {
                self.gone.set(self.gone.get().or(Some(Code::RootRevoked)));
                io::Error::from(io::ErrorKind::PermissionDenied)
            }
            TreeErr::Missing => {
                self.gone.set(self.gone.get().or(Some(Code::RootMissing)));
                io::Error::from(io::ErrorKind::NotFound)
            }
            TreeErr::NotFound => io::Error::from(io::ErrorKind::NotFound),
            _ => io::Error::from(io::ErrorKind::Other),
        }
    }

    /// Runs `read` over the listing of `dir`, listing it first when this call has not.
    fn with_listing<R>(&self, dir: &Vec<String>, read: impl FnOnce(&[Entry]) -> R) -> io::Result<R> {
        if !self.listings.borrow().contains_key(dir) {
            let entries = self.tree.list(dir).map_err(|error| self.fail(error))?;
            self.listings.borrow_mut().insert(dir.clone(), entries);
        }
        Ok(read(&self.listings.borrow()[dir]))
    }
}

fn not_found() -> io::Error {
    io::Error::from(io::ErrorKind::NotFound)
}

impl<T: TreeIo<Dir = Vec<String>>> FolderFs for SafFolderFs<T> {
    type Dir = Vec<String>;
    type File = SafFile<T::File>;

    fn canonicalize(&self, path: &Path) -> io::Result<PathBuf> {
        if path == self.root {
            Ok(self.root.clone())
        } else {
            Err(not_found())
        }
    }

    fn lstat(&self, path: &Path) -> io::Result<Meta> {
        if path == self.root {
            Ok(dir_meta_of(&[]))
        } else {
            Err(not_found())
        }
    }

    fn open_root(&self, canon: &Path) -> io::Result<Vec<String>> {
        if canon != self.root {
            return Err(not_found());
        }
        self.tree.root().map_err(|error| self.fail(error))
    }

    fn lstat_at(&self, dir: &Vec<String>, name: &OsStr) -> io::Result<Meta> {
        let name = name.to_str().ok_or_else(not_found)?;
        self.with_listing(dir, |entries| {
            entries.iter().find(|entry| entry.name == name).map(|entry| entry_meta(dir, entry))
        })?
        .ok_or_else(not_found)
    }

    fn open_dir_at(&self, dir: &Vec<String>, name: &OsStr) -> io::Result<Vec<String>> {
        let name = name.to_str().ok_or_else(not_found)?;
        self.tree.child_dir(dir, name).map_err(|error| self.fail(error))
    }

    fn open_file_at(&self, dir: &Vec<String>, name: &OsStr) -> io::Result<SafFile<T::File>> {
        let meta = self.lstat_at(dir, name)?;
        let name = name.to_str().ok_or_else(not_found)?;
        let file = self.tree.open_read(dir, name).map_err(|error| self.fail(error))?;
        Ok(SafFile { file, meta, offset: 0 })
    }

    fn dir_meta(&self, dir: &Vec<String>) -> io::Result<Meta> {
        Ok(dir_meta_of(dir))
    }

    fn file_meta(&self, file: &SafFile<T::File>) -> io::Result<Meta> {
        Ok(file.meta)
    }

    fn final_path_dir(&self, _dir: &Vec<String>) -> Option<io::Result<PathBuf>> {
        None
    }

    fn final_path_file(&self, _file: &SafFile<T::File>) -> Option<io::Result<PathBuf>> {
        None
    }

    fn list(&self, dir: &Vec<String>) -> io::Result<Vec<(OsString, Meta)>> {
        self.with_listing(dir, |entries| {
            entries.iter().map(|entry| (OsString::from(&entry.name), entry_meta(dir, entry))).collect()
        })
    }

    fn read_into(&self, file: &mut SafFile<T::File>, buf: &mut [u8]) -> io::Result<usize> {
        let read = self.tree.read_at(&file.file, file.offset, buf).map_err(|error| self.fail(error))?;
        file.offset += read as u64;
        Ok(read)
    }
}

/// One read of a folder: `check` first, then `body` over a fresh adapter, then `check`
/// again. The answer is the body's result only when the folder passed both checks and the
/// tree never reported its grant or root gone; else it is exactly one code. A failed first
/// check answers before any tree call. `make` builds the tree from the checked folder and
/// cannot fail: anything fallible is resolved before the call.
pub(crate) fn checked_read<T, R>(
    check: impl Fn() -> FResult<CheckedTree>,
    make: impl FnOnce(&CheckedTree) -> T,
    body: impl FnOnce(&SafFolderFs<T>) -> FResult<R>,
) -> FResult<R>
where
    T: TreeIo<Dir = Vec<String>>,
{
    let checked = check()?;
    let fs = SafFolderFs::new(make(&checked), checked.fence.clone());
    let result = body(&fs);
    // A loss the tree reported, and a loss only the recheck can see (a release the provider
    // still answers through), both outrank whatever the body made of the call.
    if let Some(code) = fs.gone() {
        return Err(code);
    }
    check()?;
    result
}
