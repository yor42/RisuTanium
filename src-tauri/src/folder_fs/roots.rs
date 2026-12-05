//! The root allow set and the root check.
//!
//! The allow set lives in `<app_local_data_dir>/.folder-roots/roots.json`,
//! `{"v":1,"roots":[{"canon":"...","at":<unix ms>}]}`, a place the page's fs scope
//! never reaches. Only `folder_pick` adds a root; every other mutation narrows.
//! A file that cannot be read, or that a newer build wrote, is never honoured and
//! never rewritten except by `forget_all`: its bytes stay, and roots picked in the
//! meantime are held in memory only.
//!
//! Every mutation takes `&mut FolderRoots` from the held guard and writes the file
//! while that guard is held, so two mutations cannot interleave their writes.

use std::collections::BTreeMap;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};

use super::floor;
use super::walk::{starts_with_components, Session};
use super::{Code, FResult, FolderFs, Kind};
use crate::durable_write::{is_temp_name, write_durable_with, FileOps};

pub(crate) const ROOTS_DIR: &str = ".folder-roots";
pub(crate) const ROOTS_FILE: &str = "roots.json";

/// The managed state: `None` until the first folder command loads the file.
pub(crate) type RootsLock = Mutex<Option<FolderRoots>>;

pub(crate) fn new_state() -> RootsLock {
    Mutex::new(None)
}

pub(crate) fn roots_file_path(app_local_data_dir: &Path) -> PathBuf {
    app_local_data_dir.join(ROOTS_DIR).join(ROOTS_FILE)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum FileState {
    /// No file (only a NotFound read counts as missing).
    Missing,
    Loaded,
    /// Unreadable, unparsable, the wrong shape or a newer version.
    Unreadable,
}

#[derive(Deserialize)]
struct RootsFile {
    roots: Vec<RootRow>,
}

#[derive(Serialize, Deserialize)]
struct RootRow {
    canon: String,
    at: u64,
}

#[derive(Serialize)]
struct RootsOut<'a> {
    v: u8,
    roots: &'a [RootRow],
}

pub(crate) struct FolderRoots {
    roots: BTreeMap<String, u64>,
    file: FileState,
    path: PathBuf,
}

impl FolderRoots {
    /// Reads the roots file once. Never writes.
    pub(crate) fn load(path: &Path) -> FolderRoots {
        let mut state = FolderRoots { roots: BTreeMap::new(), file: FileState::Missing, path: path.to_path_buf() };
        match fs::read(path) {
            Ok(bytes) => match parse(&bytes) {
                Some(roots) => {
                    state.roots = roots;
                    state.file = FileState::Loaded;
                }
                None => state.file = FileState::Unreadable,
            },
            Err(e) if e.kind() == io::ErrorKind::NotFound => {}
            Err(_) => state.file = FileState::Unreadable,
        }
        state
    }

    pub(crate) fn contains(&self, canon: &str) -> bool {
        self.roots.contains_key(canon)
    }

    #[cfg(test)]
    pub(crate) fn len(&self) -> usize {
        self.roots.len()
    }

    #[cfg(test)]
    pub(crate) fn file_state(&self) -> FileState {
        self.file
    }

    fn writable(&self) -> bool {
        self.file != FileState::Unreadable
    }

    /// Writes the whole set. The helper creates the directories and flushes them;
    /// leftovers of an earlier crashed write are removed first.
    fn write<O: FileOps>(&mut self, ops: &O) -> bool {
        if let Some(dir) = self.path.parent() {
            sweep_temps(dir, ops);
        }
        let rows: Vec<RootRow> = self.roots.iter().map(|(canon, at)| RootRow { canon: canon.clone(), at: *at }).collect();
        let Ok(bytes) = serde_json::to_vec(&RootsOut { v: 1, roots: &rows }) else {
            return false;
        };
        match write_durable_with(ops, &self.path, &bytes) {
            Ok(_) => {
                self.file = FileState::Loaded;
                true
            }
            Err(_) => false,
        }
    }

    #[cfg_attr(not(desktop), allow(dead_code))] // the dialog exists on desktop only
    /// Adds a root; `kept` is whether it is on disk. An unreadable file is not
    /// written, so the root lives in memory for this session only.
    pub(crate) fn add<O: FileOps>(&mut self, canon: String, at: u64, ops: &O) -> bool {
        self.roots.entry(canon).or_insert(at);
        self.writable() && self.write(ops)
    }

    /// Keeps only the listed roots; never adds one.
    pub(crate) fn retain<O: FileOps>(&mut self, keep: &[String], ops: &O) -> (usize, bool) {
        self.roots.retain(|canon, _| keep.iter().any(|k| k == canon));
        (self.roots.len(), self.writable() && self.write(ops))
    }

    pub(crate) fn forget<O: FileOps>(&mut self, canon: &str, ops: &O) -> (usize, bool) {
        self.roots.remove(canon);
        (self.roots.len(), self.writable() && self.write(ops))
    }

    /// Empties the set, and replaces an unreadable or newer file with an empty
    /// v1. A failed write still leaves memory empty.
    pub(crate) fn forget_all<O: FileOps>(&mut self, ops: &O) -> FResult<()> {
        self.roots.clear();
        if self.write(ops) {
            Ok(())
        } else {
            Err(Code::Io)
        }
    }
}

fn parse(bytes: &[u8]) -> Option<BTreeMap<String, u64>> {
    let value: serde_json::Value = serde_json::from_slice(bytes).ok()?;
    if value.get("v")?.as_u64()? != 1 {
        return None;
    }
    let file: RootsFile = serde_json::from_value(value).ok()?;
    let mut roots = BTreeMap::new();
    for row in file.roots {
        roots.entry(row.canon).or_insert(row.at);
    }
    Some(roots)
}

fn sweep_temps<O: FileOps>(dir: &Path, ops: &O) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name();
        if name.to_str().map_or(false, is_temp_name) {
            let _ = ops.remove(&entry.path());
        }
    }
}

/// Runs `f` on the loaded set while the guard is held; loads on first use.
pub(crate) fn with_roots<T>(lock: &RootsLock, path: &Path, f: impl FnOnce(&mut FolderRoots) -> T) -> T {
    let mut guard = lock.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let roots = guard.get_or_insert_with(|| FolderRoots::load(path));
    f(roots)
}

// ---------------------------------------------------------------------------
// The root check
// ---------------------------------------------------------------------------

/// The directories the check compares a root with, as the resolver spells them.
#[derive(Clone, Debug)]
pub(crate) struct RawEnv {
    pub(crate) app_data: PathBuf,
    pub(crate) app_local_data: PathBuf,
    pub(crate) home: PathBuf,
}

/// A resolver failure is `unusable` when the check needs it.
pub(crate) type EnvInput = FResult<RawEnv>;

/// What differs per OS, as parameters: the case rule for names and whether a
/// mount point (a device differing from the parent's) is a drive root.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Policy {
    pub(crate) fold: bool,
    pub(crate) mount_check: bool,
}

impl Policy {
    pub(crate) const fn host() -> Policy {
        Policy { fold: cfg!(any(windows, target_os = "macos")), mount_check: cfg!(unix) }
    }
}

/// Canonical form of a directory that may not exist yet: the deepest existing
/// ancestor canonicalized, the rest appended as spelled.
fn canonical_with_rest<F: FolderFs>(fs: &F, path: &Path) -> FResult<PathBuf> {
    let mut rest: Vec<std::ffi::OsString> = Vec::new();
    let mut cur = path.to_path_buf();
    loop {
        match fs.canonicalize(&cur) {
            Ok(mut canon) => {
                for part in rest.iter().rev() {
                    canon.push(part);
                }
                return Ok(canon);
            }
            Err(e) if e.kind() == io::ErrorKind::NotFound => {
                let name = cur.file_name().map(|n| n.to_owned()).ok_or(Code::Unusable)?;
                let parent = cur.parent().map(Path::to_path_buf).ok_or(Code::Unusable)?;
                rest.push(name);
                cur = parent;
            }
            Err(_) => return Err(Code::Unusable),
        }
    }
}

fn same_path(a: &Path, b: &Path, fold: bool) -> bool {
    starts_with_components(a, b, fold) && starts_with_components(b, a, fold)
}

/// A2.1 over a canonical root string. Order: root missing, drive root, profile
/// root, app data, floor directory. The environment is canonicalized on every
/// call. Returns the root as a path.
pub(crate) fn check_root<F: FolderFs>(fs: &F, env: &EnvInput, root: &str, policy: Policy) -> FResult<PathBuf> {
    let canon = PathBuf::from(root);
    match fs.canonicalize(&canon) {
        Ok(p) if p.as_os_str() == canon.as_os_str() => {}
        _ => return Err(Code::RootMissing),
    }
    match fs.lstat(&canon) {
        Ok(meta) if meta.kind == Kind::Dir => {}
        _ => return Err(Code::RootMissing),
    }
    match canon.parent() {
        None => return Err(Code::DriveRoot),
        Some(parent) if policy.mount_check => {
            let own = fs.lstat(&canon).map_err(|_| Code::RootMissing)?;
            let above = fs.lstat(parent).map_err(|_| Code::Unusable)?;
            if own.dev != above.dev {
                return Err(Code::DriveRoot);
            }
        }
        Some(_) => {}
    }
    let env = env.as_ref().map_err(|code| *code)?;
    let home = canonical_with_rest(fs, &env.home)?;
    if same_path(&canon, &home, policy.fold) {
        return Err(Code::ProfileRoot);
    }
    for dir in [&env.app_data, &env.app_local_data] {
        let dir = canonical_with_rest(fs, dir)?;
        if starts_with_components(&canon, &dir, policy.fold) || starts_with_components(&dir, &canon, policy.fold) {
            return Err(Code::AppData);
        }
    }
    if floor::floor_dir_path(&canon, policy.fold) {
        return Err(Code::FloorDir);
    }
    Ok(canon)
}

#[cfg_attr(not(desktop), allow(dead_code))] // the dialog exists on desktop only
/// The pick's check: canonicalize the chosen directory, run A2.1 on it, then
/// open it and prove the handle; a failing final-path query is `unusable` here.
pub(crate) fn check_pick<F: FolderFs>(fs: &F, env: &EnvInput, chosen: &Path, policy: Policy) -> FResult<(PathBuf, String)> {
    let canon = fs.canonicalize(chosen).map_err(|_| Code::Unusable)?;
    let text = canon.to_str().ok_or(Code::Unusable)?.to_owned();
    let canon = check_root(fs, env, &text, policy)?;
    Session::new(fs, &canon, policy.fold, Code::Unusable).root()?;
    Ok((canon, text))
}
