//! The Android folder writes: `folder_write`, `folder_move`, `folder_delete` and
//! `folder_remove_temp` over a granted document tree.
//!
//! A write has two phases, and the types keep them apart (rule W: after a file-mutating
//! verb returned Ok the answer is success or `verified:false`; after `Unknown` it is an
//! unknown outcome; a definite code is only answered where the target is proven to be at its
//! pre state).
//!
//! - The pre phase resolves, checks and hashes, and creates missing directories. It answers
//!   any `Code`, because no file verb has run and a directory create leaves the target file
//!   untouched.
//! - The commit phase starts at the first file-mutating verb. It has no `Code` channel: it
//!   answers a `Settled`. `Settled::Unchanged` carries a `Proven` code, which only the verb
//!   wrapper (`verbs::MutVerbs`) can build, from a non-`Unknown` error of the verb (a refusal
//!   or a permission failure before the provider call, or a confirmed rollback).
//!
//! `checked_write` is the one entry: the folder is checked before the first tree call and
//! again after the body, as `checked_read` does, and a loss of the grant or the root outranks
//! a pre-phase code. A `Written` answer that was verified is downgraded to `verified:false`
//! when the grant is gone or the recheck fails; every other settled answer is final.
//!
//! A directory created for a missing parent stays, as on desktop. A stray directory the
//! provider made under another name is never deleted (a directory never reaches
//! `deleteDocument`).

use std::ffi::OsStr;

use super::authority::CheckedTree;
use super::folder_fs::SafFolderFs;
use super::tree_io::{tree_err_code, TreeErr, TreeIo};
use crate::folder_fs::sync_fence::Fence;
use crate::folder_fs::walk::{self, Session};
use crate::folder_fs::write::{
    changed_if_missing, file_leaf, is_hash, tmp_digits, DeleteArgs, MoveArgs, RemoveTempArgs, WriteArgs, WRITE_MAX,
};
use crate::folder_fs::write_record::{WriteFail, WriteReply};
use crate::folder_fs::{floor, grammar, Code, FResult, FolderFs};
use verbs::{MutVerbs, Proven, VerbFail};

/// What a commit phase made of the call. It has no code of its own: `Unchanged` carries one
/// only as a `Proven`.
pub(crate) enum Settled {
    /// A file was opened for writing. `verified` is true only when every write, the sync and
    /// the read-back matched.
    Written { flushed: bool, verified: bool },
    /// A move or a delete completed.
    Applied,
    /// There was nothing to remove (Android makes no write temps).
    NothingToRemove,
    /// A file verb ran and its outcome is not known.
    Unknown,
    /// A file verb answered a definite refusal; the target is at its pre state.
    Unchanged(Proven),
}

mod verbs {
    use super::*;

    /// A code that is proven definite. The field is private and `classify` is the only
    /// constructor, so no other code path can claim a pre state.
    pub(crate) struct Proven(Code);

    impl Proven {
        pub(crate) fn code(&self) -> Code {
            self.0
        }
    }

    pub(crate) enum VerbFail {
        Unknown,
        Proven(Proven),
    }

    /// `Unknown` is the only answer that is not a code. The match is exhaustive on purpose:
    /// a new `TreeErr` must be classified here.
    fn classify(error: TreeErr) -> VerbFail {
        match error {
            TreeErr::Unknown => VerbFail::Unknown,
            TreeErr::NotFound
            | TreeErr::Exists
            | TreeErr::Changed
            | TreeErr::IsDir
            | TreeErr::Revoked
            | TreeErr::Missing
            | TreeErr::Denied
            | TreeErr::Unsupported
            | TreeErr::Io => VerbFail::Proven(Proven(tree_err_code(error))),
        }
    }

    /// The file-mutating verbs of a tree. Each one forgets the listings of the directories it
    /// may have changed, whatever it answers, and remembers a lost grant or root.
    pub(crate) struct MutVerbs<'a, T: TreeIo<Dir = Vec<String>>> {
        fs: &'a SafFolderFs<T>,
    }

    impl<'a, T: TreeIo<Dir = Vec<String>>> MutVerbs<'a, T> {
        pub(crate) fn new(fs: &'a SafFolderFs<T>) -> MutVerbs<'a, T> {
            MutVerbs { fs }
        }

        fn settle<R>(&self, dirs: &[&Vec<String>], result: Result<R, TreeErr>) -> Result<R, VerbFail> {
            for dir in dirs {
                self.fs.invalidate(dir);
            }
            result.map_err(|error| {
                self.fs.note_gone(error);
                classify(error)
            })
        }

        pub(crate) fn create_file(&self, dir: &Vec<String>, name: &str) -> Result<T::WFile, VerbFail> {
            self.settle(&[dir], self.fs.tree().create_exact(dir, name))
        }

        pub(crate) fn open_replace(&self, dir: &Vec<String>, name: &str) -> Result<T::WFile, VerbFail> {
            self.settle(&[dir], self.fs.tree().open_replace(dir, name))
        }

        pub(crate) fn rename(&self, dir: &Vec<String>, from: &str, to: &str) -> Result<(), VerbFail> {
            self.settle(&[dir], self.fs.tree().rename_exact(dir, from, to))
        }

        pub(crate) fn move_into(&self, from: &Vec<String>, name: &str, to: &Vec<String>) -> Result<(), VerbFail> {
            self.settle(&[from, to], self.fs.tree().move_into(from, name, to))
        }

        pub(crate) fn delete_file(&self, dir: &Vec<String>, name: &str, expect_len: Option<u64>) -> Result<(), VerbFail> {
            self.settle(&[dir], self.fs.tree().delete_file(dir, name, expect_len))
        }
    }
}

/// One write of a folder: `check` first, then `op` over a fresh adapter, then `check` again.
/// `op` is the whole operation (pre phase then commit phase). A pre-phase code is answered
/// only when the folder passed the recheck and the tree never reported its grant or root
/// gone; a settled commit is final except that a verified write is downgraded when the grant
/// or the root was lost.
pub(crate) fn checked_write<T>(
    check: impl Fn() -> FResult<CheckedTree>,
    make: impl FnOnce(&CheckedTree) -> T,
    op: impl FnOnce(&SafFolderFs<T>) -> FResult<Settled>,
) -> Result<WriteReply, WriteFail>
where
    T: TreeIo<Dir = Vec<String>>,
{
    let checked = check().map_err(WriteFail::Code)?;
    let fs = SafFolderFs::new(make(&checked), checked.fence.clone());
    let settled = match op(&fs) {
        Ok(settled) => settled,
        Err(code) => {
            if let Some(gone) = fs.gone() {
                return Err(WriteFail::Code(gone));
            }
            check().map_err(WriteFail::Code)?;
            return Err(WriteFail::Code(code));
        }
    };
    match settled {
        Settled::Written { flushed, verified } => {
            let verified = verified && fs.gone().is_none() && check().is_ok();
            Ok(if verified {
                WriteReply::Flushed { flushed: true }
            } else {
                WriteReply::Written { flushed, verified: false }
            })
        }
        Settled::Applied => Ok(WriteReply::Flushed { flushed: true }),
        Settled::NothingToRemove => Ok(WriteReply::Removed { removed: false, flushed: true }),
        Settled::Unknown => Err(WriteFail::Unknown),
        Settled::Unchanged(proven) => Err(WriteFail::Code(proven.code())),
    }
}

// ---------------------------------------------------------------------------
// The shared pre-phase steps
// ---------------------------------------------------------------------------

/// The segments of a file path after the argument rules every write shares: grammar, not a
/// write temp, the write floor and the sync-folder fence.
fn target<'a>(rel: &'a str, fold: bool, fence: &Fence) -> FResult<Vec<&'a str>> {
    let segments = grammar::parse_rel(rel)?;
    file_leaf(&segments)?;
    if floor::write_floor(&segments) {
        return Err(Code::Floor);
    }
    if fence.covers(&segments, fold) {
        return Err(Code::SyncFolder);
    }
    Ok(segments)
}

fn dir_of(segments: &[&str]) -> Vec<String> {
    segments[..segments.len() - 1].iter().map(|segment| (*segment).to_owned()).collect()
}

fn session_of<T: TreeIo<Dir = Vec<String>>>(fs: &SafFolderFs<T>, fold: bool) -> Session<'_, SafFolderFs<T>> {
    Session::new(fs, fs.root_path(), fold, Code::Unverifiable)
}

/// A fresh read of the file's bytes: its hash and length. `NotFound` is `changed`.
fn fresh_hash<T: TreeIo<Dir = Vec<String>>>(
    fs: &SafFolderFs<T>,
    session: &mut Session<'_, SafFolderFs<T>>,
    segments: &[&str],
) -> FResult<(String, u64)> {
    let (mut file, _) = session.resolve_file(segments).map_err(changed_if_missing)?;
    walk::hash_stream(fs, &mut file)
}

/// Whether `dir` lists a name that differs from `name` only by letter case. The provider's
/// own equality is not known; a stray it makes is handled where it shows.
fn folded_clash<T: TreeIo<Dir = Vec<String>>>(fs: &SafFolderFs<T>, dir: &Vec<String>, name: &str) -> FResult<()> {
    let folded = name.to_lowercase();
    let listed = FolderFs::list(fs, dir).map_err(|_| Code::Io)?;
    let clash = listed.iter().any(|(listed, _)| {
        let listed = listed.to_string_lossy();
        listed != name && listed.to_lowercase() == folded
    });
    if clash {
        Err(Code::NotExact)
    } else {
        Ok(())
    }
}

/// The code of a failed directory create. A stray (`Exists`) is a definite `not-exact`; an
/// unknown answer is `io`, because the target file is untouched either way.
fn dir_code(error: TreeErr) -> Code {
    match error {
        TreeErr::Exists => Code::NotExact,
        TreeErr::Unknown => Code::Io,
        other => tree_err_code(other),
    }
}

/// Creates the missing directories `missing` below `base`, one level at a time, and answers
/// the deepest one. The first name created (a directory, or `leaf` when none is missing) is
/// checked for a case-only clash first, with zero tree writes.
fn make_dirs<T: TreeIo<Dir = Vec<String>>>(
    fs: &SafFolderFs<T>,
    base: Vec<String>,
    missing: &[&str],
    leaf: &str,
) -> FResult<Vec<String>> {
    folded_clash(fs, &base, missing.first().copied().unwrap_or(leaf))?;
    let mut current = base;
    for name in missing {
        let made = fs.tree().create_dir_exact(&current, name);
        fs.invalidate(&current);
        made.map_err(|error| {
            fs.note_gone(error);
            dir_code(error)
        })?;
        current.push((*name).to_owned());
    }
    Ok(current)
}

// ---------------------------------------------------------------------------
// The tail every file write shares
// ---------------------------------------------------------------------------

/// Whether the file `leaf` of `dir` now holds exactly `body`, read back fresh.
fn verified_body<T: TreeIo<Dir = Vec<String>>>(fs: &SafFolderFs<T>, dir: &Vec<String>, leaf: &str, body: &[u8]) -> bool {
    let Ok(mut file) = fs.open_file_at(dir, OsStr::new(leaf)) else {
        return false;
    };
    let Ok(meta) = fs.file_meta(&file) else {
        return false;
    };
    if meta.len != body.len() as u64 {
        return false;
    }
    match walk::hash_stream(fs, &mut file) {
        Ok((hash, size)) => size == body.len() as u64 && hash == walk::sha256_hex(body),
        Err(_) => false,
    }
}

/// Writes the body to the open file, syncs, closes and reads it back. It has no error type:
/// once the open returned Ok every later failure is `verified:false`, and the entry keeps its
/// copy (rule W).
fn finish<T: TreeIo<Dir = Vec<String>>>(
    fs: &SafFolderFs<T>,
    dir: &Vec<String>,
    leaf: &str,
    file: T::WFile,
    body: &[u8],
) -> Settled {
    let tree = fs.tree();
    #[cfg(feature = "measure")]
    let written = match super::measure_hold::take(super::measure_hold::Phase::AfterHalf) {
        Some(pause) => {
            let (first, rest) = body.split_at(body.len() / 2);
            let half = tree.write_all(&file, first);
            std::thread::sleep(pause);
            half.and_then(|()| tree.write_all(&file, rest))
        }
        None => tree.write_all(&file, body),
    };
    #[cfg(not(feature = "measure"))]
    let written = tree.write_all(&file, body);
    let synced = tree.sync(&file);
    drop(file);
    fs.invalidate(dir);
    if let Err(error) = written {
        fs.note_gone(error);
    }
    if let Err(error) = synced {
        fs.note_gone(error);
    }
    let flushed = synced.is_ok();
    let verified = written.is_ok() && flushed && verified_body(fs, dir, leaf, body);
    Settled::Written { flushed, verified }
}

/// Pauses at the start of a commit when a measurement run asked for it.
fn pause_before_open() {
    #[cfg(feature = "measure")]
    if let Some(pause) = super::measure_hold::take(super::measure_hold::Phase::BeforeOpen) {
        std::thread::sleep(pause);
    }
}

// ---------------------------------------------------------------------------
// write: replace and create
// ---------------------------------------------------------------------------

/// `folder_write`: a replace when `expect_pre_hash` is a hash, a create when it is `"absent"`.
pub(crate) fn write_op<T: TreeIo<Dir = Vec<String>>>(
    fs: &SafFolderFs<T>,
    fold: bool,
    fence: &Fence,
    args: &WriteArgs,
    body: &[u8],
) -> FResult<Settled> {
    // Android has no grant that carries an allowance, so an automatic create is never honoured.
    if args.auto {
        return Err(Code::Invalid);
    }
    let create = args.expect_pre_hash == "absent";
    if !create && !is_hash(&args.expect_pre_hash) {
        return Err(Code::Invalid);
    }
    match args.mode {
        None => {}
        Some(_) if !create => return Err(Code::Invalid),
        Some(mode) if (0..=0o777).contains(&mode) => {}
        Some(_) => return Err(Code::Invalid),
    }
    if tmp_digits(&args.tmp).is_none() {
        return Err(Code::Invalid);
    }
    let segments = target(&args.rel, fold, fence)?;
    if body.len() as u64 > WRITE_MAX {
        return Err(Code::TooLarge);
    }
    let leaf = segments[segments.len() - 1];
    let mut session = session_of(fs, fold);
    if create {
        let ancestor = session.resolve_ancestor(&segments).map_err(changed_if_missing)?;
        if ancestor.resolved == segments.len() {
            return Err(Code::Changed);
        }
        let missing = &segments[ancestor.resolved..segments.len() - 1];
        let dir = make_dirs(fs, ancestor.dir, missing, leaf)?;
        pause_before_open();
        Ok(match MutVerbs::new(fs).create_file(&dir, leaf) {
            Ok(file) => finish(fs, &dir, leaf, file, body),
            Err(VerbFail::Unknown) => Settled::Unknown,
            Err(VerbFail::Proven(proven)) => Settled::Unchanged(proven),
        })
    } else {
        let (hash, _) = fresh_hash(fs, &mut session, &segments)?;
        if hash != args.expect_pre_hash {
            return Err(Code::Changed);
        }
        let dir = dir_of(&segments);
        pause_before_open();
        Ok(match MutVerbs::new(fs).open_replace(&dir, leaf) {
            Ok(file) => finish(fs, &dir, leaf, file, body),
            Err(VerbFail::Unknown) => Settled::Unknown,
            Err(VerbFail::Proven(proven)) => Settled::Unchanged(proven),
        })
    }
}

// ---------------------------------------------------------------------------
// move
// ---------------------------------------------------------------------------

/// `folder_move`: never replaces. Step 1 (`move_into`) runs only across directories and
/// step 2 (`rename`) only when the name differs; a rollback follows a failed step 2 only
/// when step 1 ran.
pub(crate) fn move_op<T: TreeIo<Dir = Vec<String>>>(
    fs: &SafFolderFs<T>,
    fold: bool,
    fence: &Fence,
    args: &MoveArgs,
) -> FResult<Settled> {
    if !is_hash(&args.expect_pre_hash) {
        return Err(Code::Invalid);
    }
    let from = grammar::parse_rel(&args.from)?;
    let to = grammar::parse_rel(&args.to)?;
    file_leaf(&from)?;
    file_leaf(&to)?;
    if from == to {
        return Err(Code::Invalid);
    }
    if floor::write_floor(&from) || floor::write_floor(&to) {
        return Err(Code::Floor);
    }
    if fence.covers(&from, fold) || fence.covers(&to, fold) {
        return Err(Code::SyncFolder);
    }
    let from_leaf = from[from.len() - 1];
    let to_leaf = to[to.len() - 1];
    let mut session = session_of(fs, fold);
    let (hash, _) = fresh_hash(fs, &mut session, &from)?;
    if hash != args.expect_pre_hash {
        return Err(Code::Changed);
    }
    let ancestor = session.resolve_ancestor(&to).map_err(changed_if_missing)?;
    if ancestor.resolved == to.len() {
        return Err(Code::Changed);
    }
    let missing = &to[ancestor.resolved..to.len() - 1];
    let to_dir = make_dirs(fs, ancestor.dir, missing, to_leaf)?;
    let from_dir = dir_of(&from);

    let verbs = MutVerbs::new(fs);
    let crossed = from_dir != to_dir;
    if crossed {
        match verbs.move_into(&from_dir, from_leaf, &to_dir) {
            Ok(()) => {}
            Err(VerbFail::Unknown) => return Ok(Settled::Unknown),
            Err(VerbFail::Proven(proven)) => return Ok(Settled::Unchanged(proven)),
        }
    }
    if from_leaf != to_leaf {
        match verbs.rename(&to_dir, from_leaf, to_leaf) {
            Ok(()) => {}
            Err(VerbFail::Unknown) => return Ok(Settled::Unknown),
            Err(VerbFail::Proven(proven)) if !crossed => return Ok(Settled::Unchanged(proven)),
            Err(VerbFail::Proven(proven)) => {
                // Step 1 ran: the file must be back at its source before a code is answered.
                return Ok(match verbs.move_into(&to_dir, from_leaf, &from_dir) {
                    Ok(()) => Settled::Unchanged(proven),
                    Err(_) => Settled::Unknown,
                });
            }
        }
    }
    Ok(Settled::Applied)
}

// ---------------------------------------------------------------------------
// delete
// ---------------------------------------------------------------------------

/// `folder_delete`: a file only, of the length that was hashed.
pub(crate) fn delete_op<T: TreeIo<Dir = Vec<String>>>(
    fs: &SafFolderFs<T>,
    fold: bool,
    fence: &Fence,
    args: &DeleteArgs,
) -> FResult<Settled> {
    if !is_hash(&args.expect_pre_hash) {
        return Err(Code::Invalid);
    }
    let segments = target(&args.rel, fold, fence)?;
    let leaf = segments[segments.len() - 1];
    let mut session = session_of(fs, fold);
    let (hash, size) = fresh_hash(fs, &mut session, &segments)?;
    if hash != args.expect_pre_hash {
        return Err(Code::Changed);
    }
    let dir = dir_of(&segments);
    Ok(match MutVerbs::new(fs).delete_file(&dir, leaf, Some(size)) {
        Ok(()) => Settled::Applied,
        Err(VerbFail::Unknown) => Settled::Unknown,
        Err(VerbFail::Proven(proven)) => Settled::Unchanged(proven),
    })
}

// ---------------------------------------------------------------------------
// remove_temp
// ---------------------------------------------------------------------------

/// `folder_remove_temp`: a document tree makes no write temps, so there is nothing to
/// remove and no tree call is made after the checks.
pub(crate) fn remove_temp_op<T: TreeIo<Dir = Vec<String>>>(
    _fs: &SafFolderFs<T>,
    fold: bool,
    fence: &Fence,
    args: &RemoveTempArgs,
) -> FResult<Settled> {
    if tmp_digits(&args.tmp).is_none() {
        return Err(Code::Invalid);
    }
    let dir = grammar::parse_dir(&args.dir)?;
    let mut whole = dir.clone();
    whole.push(&args.tmp);
    if floor::write_floor(&whole) {
        return Err(Code::Floor);
    }
    if fence.covers(&whole, fold) {
        return Err(Code::SyncFolder);
    }
    Ok(Settled::NothingToRemove)
}
