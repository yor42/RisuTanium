//! The root allow set and the root check.
//!
//! The allow set lives in `<app_local_data_dir>/.folder-roots.json`,
//! `{"v":1,"roots":[{"canon":"...","at":<unix ms>}]}`, a place the page's fs scope
//! never reaches. Only `folder_pick` adds a root; every other mutation narrows.
//! On Windows the process holds the file open with no sharing from before the first
//! webview exists until exit (`hold_plugin`): it creates the empty v1 file when it
//! is missing, reads it only through that handle, and replaces it by renaming the
//! held old file aside and the held temp into its place, both through their
//! handles, so the name is never held by anyone else. A crash between the two
//! renames loses the saved roots. When the hold cannot be taken (`NotHeld`) nothing
//! further is read from or written to the file for the rest of the session; memory
//! keeps what was already consented. The target being
//! either the old bytes or absent assumes one process writes: a second launch that
//! single-instance let through inside that gap can put its own empty file there, and
//! the saved roots are lost (the user picks again).
//! A file that cannot be read, or that a newer build wrote, is never honoured and
//! never rewritten except by `forget_all`: its bytes stay, and roots picked in the
//! meantime are held in memory only.
//!
//! Every mutation takes `&mut FolderRoots` from the held guard and writes the file
//! while that guard is held, so two mutations cannot interleave their writes.

use std::collections::BTreeMap;
use std::fs;
use std::io;
#[cfg(all(test, windows))]
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};

use super::floor;
#[cfg(windows)]
use super::held_file::{open_or_create_held, Held};
use super::held_file::{write_durable, TempNames};
use super::ident::{self, nets_conflict, same_dir, DirIdent, NetRoot, NetView};
use super::walk::{starts_with_components, Session};
use super::{Code, FResult, FolderFs, Kind};
use crate::durable_write::{FileOps, RealOps};

pub(crate) const ROOTS_FILE_NAME: &str = ".folder-roots.json";
pub(crate) const ROOTS_TEMP_PREFIX: &str = ".folder-roots-";
const ROOTS_TEMPS: TempNames = TempNames::new(ROOTS_TEMP_PREFIX);
/// The bytes of a file with no roots, written when the file is missing at start.
#[cfg(windows)]
const EMPTY_V1: &[u8] = br#"{"v":1,"roots":[]}"#;

/// The managed state. On Windows the hold plugin fills it at build; elsewhere it is
/// `None` until the first folder command loads the file.
pub(crate) type RootsLock = Mutex<Option<FolderRoots>>;

pub(crate) fn new_state() -> RootsLock {
    Mutex::new(None)
}

pub(crate) fn roots_file_path(app_local_data_dir: &Path) -> PathBuf {
    app_local_data_dir.join(ROOTS_FILE_NAME)
}

/// `.folder-roots-` plus 16 lowercase hex digits plus `.tmp`, as `RealOps::temp_name`
/// builds its name. The store's sweeps never match it.
#[cfg_attr(not(test), allow(dead_code))] // the tests build and match roots temp names
pub(crate) fn roots_temp_name() -> String {
    ROOTS_TEMPS.name()
}

/// Exactly the names `roots_temp_name` builds, mirroring `is_temp_name`.
#[cfg_attr(not(test), allow(dead_code))] // the tests build and match roots temp names
pub(crate) fn is_roots_temp_name(name: &str) -> bool {
    ROOTS_TEMPS.matches(name)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum FileState {
    /// No file (only a NotFound read counts as missing). Windows production never
    /// reports it: a missing file is created at start.
    #[cfg_attr(all(windows, not(test)), allow(dead_code))]
    Missing,
    Loaded,
    /// Unreadable, unparsable, the wrong shape or a newer version.
    Unreadable,
    /// Windows: the hold could not be taken or was lost. Nothing further is read from
    /// or written to the file, `forget_all` included, so the saved bytes stay as they
    /// were; memory keeps what was already consented.
    #[cfg_attr(not(windows), allow(dead_code))]
    NotHeld,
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
    /// Windows: the roots file, open with no sharing. While it is `None` the only
    /// write is the creation inside `open`; every other write refuses first.
    #[cfg(windows)]
    held: Option<fs::File>,
}

impl FolderRoots {
    fn bare(path: &Path, file: FileState) -> FolderRoots {
        FolderRoots {
            roots: BTreeMap::new(),
            file,
            path: path.to_path_buf(),
            #[cfg(windows)]
            held: None,
        }
    }

    /// The start-up state. Windows takes the hold and creates a missing file
    /// (`open_held`); elsewhere it is `load`, which never writes.
    #[cfg(windows)]
    pub(crate) fn open<O: FileOps>(path: &Path, ops: &O) -> FolderRoots {
        FolderRoots::open_held(path, ops)
    }

    #[cfg(not(windows))]
    pub(crate) fn open<O: FileOps>(path: &Path, _ops: &O) -> FolderRoots {
        FolderRoots::load(path)
    }

    /// Windows: opens the existing file by its long name for read, write and
    /// DELETE with no sharing, and reads it through that handle. A sharing
    /// violation is retried on the rename ladder. NotFound creates the empty v1
    /// through the durable path, whose temp is the hold from birth. Any other
    /// failure, or a failed creation at any step, is `NotHeld`.
    #[cfg(windows)]
    fn open_held<O: FileOps>(path: &Path, ops: &O) -> FolderRoots {
        let mut state = FolderRoots::bare(path, FileState::NotHeld);
        match open_or_create_held(path, ROOTS_TEMPS, EMPTY_V1, "roots", ops) {
            Held::Opened { file, bytes } => {
                match bytes.ok().and_then(|bytes| parse(&bytes)) {
                    Some(roots) => {
                        state.roots = roots;
                        state.file = FileState::Loaded;
                    }
                    None => state.file = FileState::Unreadable,
                }
                state.held = Some(file);
            }
            Held::Created(held) => {
                state.file = FileState::Loaded;
                state.held = held;
            }
            Held::NotHeld => {}
        }
        state
    }

    /// Reads the roots file once by name. Never writes. On Windows this is for
    /// tests only: production reads through the hold.
    #[cfg(any(test, not(windows)))]
    pub(crate) fn load(path: &Path) -> FolderRoots {
        let mut state = FolderRoots::bare(path, FileState::Missing);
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

    /// Every allow-set root, for the overlap check against grants.
    pub(crate) fn canons(&self) -> impl Iterator<Item = &str> {
        self.roots.keys().map(String::as_str)
    }

    #[cfg(test)]
    pub(crate) fn len(&self) -> usize {
        self.roots.len()
    }

    /// The state of the roots file; a Remember refuses to persist while it is
    /// `NotHeld` (a grant overlapping an on-disk root could not be seen).
    pub(crate) fn file_state(&self) -> FileState {
        self.file
    }

    /// The bytes of the file read through the hold; `None` when nothing is held.
    /// A read error on an existing hold is an `Err`, never a fallback.
    #[cfg(all(test, windows))]
    pub(crate) fn held_bytes(&self) -> Option<io::Result<Vec<u8>>> {
        let mut file = self.held.as_ref()?;
        let mut bytes = Vec::new();
        Some(file.seek(SeekFrom::Start(0)).and_then(|_| file.read_to_end(&mut bytes)).map(|_| bytes))
    }

    #[cfg(all(test, not(windows)))]
    pub(crate) fn held_bytes(&self) -> Option<io::Result<Vec<u8>>> {
        None
    }

    /// The raw value of the hold's handle.
    #[cfg(all(test, windows))]
    pub(crate) fn held_raw(&self) -> Option<usize> {
        use std::os::windows::io::AsRawHandle;
        self.held.as_ref().map(|file| file.as_raw_handle() as usize)
    }

    fn writable(&self) -> bool {
        !matches!(self.file, FileState::Unreadable | FileState::NotHeld)
    }

    /// Writes the whole set. The writer creates the directories and flushes them;
    /// leftovers of an earlier crashed write are removed first. On Windows a write
    /// with no hold refuses before it touches the disk: the creation inside `open`
    /// is the only write that has none.
    fn write<O: FileOps>(&mut self, ops: &O) -> bool {
        #[cfg(windows)]
        if self.held.is_none() {
            return false;
        }
        let rows: Vec<RootRow> = self.roots.iter().map(|(canon, at)| RootRow { canon: canon.clone(), at: *at }).collect();
        let Ok(bytes) = serde_json::to_vec(&RootsOut { v: 1, roots: &rows }) else {
            return false;
        };
        #[cfg(windows)]
        let written = write_durable(ops, &self.path, &bytes, ROOTS_TEMPS, "roots", &mut self.held);
        #[cfg(not(windows))]
        let written = write_durable(ops, &self.path, &bytes, ROOTS_TEMPS, "roots");
        match written {
            Ok(_) => {
                self.file = FileState::Loaded;
                true
            }
            Err(_) => {
                // A failed rollback gave up the hold: nothing is honoured or written
                // from here on, and the next start opens the file again.
                #[cfg(windows)]
                if self.held.is_none() {
                    self.file = FileState::NotHeld;
                }
                false
            }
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
    /// v1. A failed write still leaves memory empty. `NotHeld` never writes.
    pub(crate) fn forget_all<O: FileOps>(&mut self, ops: &O) -> FResult<()> {
        self.roots.clear();
        if self.file == FileState::NotHeld {
            return Err(Code::Io);
        }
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

/// Runs `f` on the loaded set while the guard is held; opens on first use with
/// the real file system.
#[cfg_attr(not(test), allow(dead_code))] // the commands pass their own `FileOps` through `with_roots_ops`
pub(crate) fn with_roots<T>(lock: &RootsLock, path: &Path, f: impl FnOnce(&mut FolderRoots) -> T) -> T {
    with_roots_ops(lock, path, &RealOps, f)
}

/// `with_roots` with the `FileOps` the first-use open (the creation of a missing
/// file included) runs on.
pub(crate) fn with_roots_ops<O: FileOps, T>(
    lock: &RootsLock,
    path: &Path,
    ops: &O,
    f: impl FnOnce(&mut FolderRoots) -> T,
) -> T {
    let mut guard = lock.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let roots = guard.get_or_insert_with(|| FolderRoots::open(path, ops));
    f(roots)
}

/// Windows: the exit release. The hold is dropped so a restart child can take it,
/// and the state stays `NotHeld`, never empty, so a command already dispatched
/// cannot reopen the file and create it.
#[cfg(windows)]
pub(crate) fn release_for_exit(lock: &RootsLock) {
    let mut guard = lock.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    match guard.as_mut() {
        Some(roots) => {
            roots.file = FileState::NotHeld;
            roots.held = None;
        }
        None => *guard = Some(FolderRoots::bare(Path::new(""), FileState::NotHeld)),
    }
}

/// Windows: the plugin whose setup takes the hold. Plugin setups run inside
/// `Builder::build`, before any webview exists, so the file is held before the
/// page can reach it. It has no commands. The setup always succeeds: a failed
/// path resolution leaves the state empty, and every command resolves the same
/// path and fails before it reaches the state.
#[cfg(windows)]
pub(crate) fn hold_plugin<R: tauri::Runtime>() -> tauri::plugin::TauriPlugin<R> {
    use tauri::Manager;

    tauri::plugin::Builder::<R>::new("risu-roots-hold")
        .setup(|app, _api| {
            let Some(state) = app.try_state::<RootsLock>() else {
                eprintln!("the roots state is not managed; the roots file is not held");
                return Ok(());
            };
            match super::commands::roots_path(app.path()) {
                Ok(path) => {
                    let opened = FolderRoots::open(&path, &RealOps);
                    if opened.file == FileState::NotHeld {
                        eprintln!("the roots file is not held; roots are not honoured this session");
                    }
                    *state.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) = Some(opened);
                }
                Err(code) => eprintln!("the roots path did not resolve at start: {}", code.as_str()),
            }
            Ok(())
        })
        .build()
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
pub(crate) fn canonical_with_rest<F: FolderFs>(fs: &F, path: &Path) -> FResult<PathBuf> {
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

// ---------------------------------------------------------------------------
// The environment share (a redirected profile or app data folder)
// ---------------------------------------------------------------------------

/// The shares the profile root and the two application directories live on, from their
/// canonical form, outside every lock. A directory that is not on a share contributes
/// nothing. A directory that cannot be canonicalized is `unusable`: the rule must not
/// lapse because one read failed.
pub(crate) fn env_net_keys<F: FolderFs>(fs: &F, env: &EnvInput, view: &NetView) -> FResult<Vec<NetRoot>> {
    let env = env.as_ref().map_err(|code| *code)?;
    let mut out = Vec::new();
    for dir in [&env.home, &env.app_data, &env.app_local_data] {
        let canon = canonical_with_rest(fs, dir)?;
        out.extend(view.net_root(&canon));
    }
    Ok(out)
}

/// A Network candidate on another share than one an environment directory lives on is
/// `profile-share`. An environment directory on this PC or in WSL is not a share in use.
pub(crate) fn env_share_conflict(key: &str, env_roots: &[NetRoot], own_names: &[String]) -> FResult<()> {
    if nets_conflict(key, env_roots, own_names) {
        Err(Code::ProfileShare)
    } else {
        Ok(())
    }
}

// ---------------------------------------------------------------------------
// The protected-root identity bonus (design 6.7, Local candidates)
// ---------------------------------------------------------------------------

/// How a pick treats an environment directory whose identity cannot be read.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum EnvMode {
    /// The pick or open is refused (`unusable`): a grant is not honoured against an
    /// environment it cannot check.
    Strict,
    /// That directory adds no bonus check: the workspace pick gains no new refusal.
    Lenient,
}

/// An application directory: whether it exists (`rest_empty`) and the chain of the
/// directory itself, or of its deepest existing ancestor when it does not.
struct AppDir {
    rest_empty: bool,
    chain: Vec<DirIdent>,
}

/// The identities the protected-root bonus compares a candidate with.
pub(crate) struct EnvIdents {
    home: Option<DirIdent>,
    app_dirs: Vec<AppDir>,
}

/// The deepest existing ancestor of `path` canonicalized, and whether `path` itself
/// exists (nothing left over). A canonicalize failure other than NotFound is `unusable`.
fn canonical_existing<F: FolderFs>(fs: &F, path: &Path) -> FResult<(PathBuf, bool)> {
    let mut rest_empty = true;
    let mut cur = path.to_path_buf();
    loop {
        match fs.canonicalize(&cur) {
            Ok(canon) => return Ok((canon, rest_empty)),
            Err(e) if e.kind() == io::ErrorKind::NotFound => {
                rest_empty = false;
                cur = cur.parent().map(Path::to_path_buf).ok_or(Code::Unusable)?;
            }
            Err(_) => return Err(Code::Unusable),
        }
    }
}

/// Reads the identities of the profile root and the two application directories,
/// once, outside every lock. A directory that does not exist contributes the chain of
/// its deepest existing ancestor. An existing directory whose identity cannot be read
/// is `unusable` in `Strict` mode and skipped in `Lenient`.
pub(crate) fn env_idents<F: FolderFs>(fs: &F, env: &EnvInput, mode: EnvMode) -> FResult<EnvIdents> {
    let mut out = EnvIdents { home: None, app_dirs: Vec::new() };
    let env = match env {
        Ok(env) => env,
        Err(code) if mode == EnvMode::Strict => return Err(*code),
        Err(_) => return Ok(out),
    };
    let mut part = |dir: &Path, home: bool| -> FResult<()> {
        let (existing, rest_empty) = match canonical_existing(fs, dir) {
            Ok(found) => found,
            Err(_) if mode == EnvMode::Lenient => return Ok(()),
            Err(code) => return Err(code),
        };
        if home && !rest_empty {
            return Ok(());
        }
        let chain = ident::chain(fs, &existing);
        if chain.is_empty() {
            return if mode == EnvMode::Strict { Err(Code::Unusable) } else { Ok(()) };
        }
        if home {
            out.home = chain.first().copied();
        } else {
            out.app_dirs.push(AppDir { rest_empty, chain });
        }
        Ok(())
    };
    part(&env.home, true)?;
    part(&env.app_data, false)?;
    part(&env.app_local_data, false)?;
    Ok(out)
}

/// The candidate `c` (identity and chain) against the protected roots by identity:
/// the profile root itself, or an application directory it equals, lies inside or
/// contains. A directory that does not exist is only caught through its deepest
/// existing ancestor: the candidate must contain it.
pub(crate) fn protected_by_identity(env: &EnvIdents, c: &DirIdent, c_chain: &[DirIdent]) -> FResult<()> {
    if env.home.as_ref().is_some_and(|home| same_dir(c, home)) {
        return Err(Code::ProfileRoot);
    }
    for dir in &env.app_dirs {
        let inside = dir.rest_empty
            && dir.chain.first().is_some_and(|d| c_chain.iter().any(|x| same_dir(d, x)));
        let around = dir.chain.iter().any(|x| same_dir(c, x));
        if inside || around {
            return Err(Code::AppData);
        }
    }
    Ok(())
}

#[cfg(test)]
mod name_tests {
    use super::{is_roots_temp_name, roots_temp_name};
    use crate::durable_write::is_temp_name;

    #[test]
    fn roots_temp_names_match_the_roots_rule_and_never_the_store_rule() {
        for _ in 0..50 {
            let name = roots_temp_name();
            assert!(is_roots_temp_name(&name), "{name}");
            assert!(!is_temp_name(&name), "{name}");
            assert!(name.starts_with(".folder-roots-") && name.ends_with(".tmp"), "{name}");
        }
    }

    #[test]
    fn the_roots_rule_is_exact() {
        assert!(is_roots_temp_name(".folder-roots-0123456789abcdef.tmp"));
        for name in [
            ".folder-roots-0123456789ABCDEF.tmp",
            ".folder-roots-0123456789abcde.tmp",
            ".folder-roots-0123456789abcdef0.tmp",
            ".folder-roots-0123456789abcdef.tmp.bak",
            "x.folder-roots-0123456789abcdef.tmp",
            ".folder-roots-0123456789abcdeg.tmp",
            "risu-write-0123456789abcdef.tmp",
            ".folder-roots.json",
            ".folder-roots",
            "",
        ] {
            assert!(!is_roots_temp_name(name), "{name:?}");
        }
    }
}
