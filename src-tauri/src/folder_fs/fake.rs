//! A configurable in-memory `FolderFs` for the shared rules. Paths are logical:
//! they start with `/` and are built with `join`, so one spelling is used on every
//! host. The fake models case- and normalization-insensitive lookup, 8.3 aliases,
//! mount devices, links followed or refused by the final-path mode, identity swaps
//! between a stat and the open, a final path that changes after an enumeration,
//! and failing final-path queries. It counts every call and records each open.

use std::collections::BTreeMap;
use std::ffi::{OsStr, OsString};
use std::io;
use std::path::{Path, PathBuf};
use std::sync::{mpsc, Arc, Mutex};

use super::ident::{DirIdent, LocalVolume, NetView};
use super::{
    link_refused, marked, FolderFs, FolderWriteFs, Kind, Meta, OsMark, WINDOWS_DIR_OPEN_FLAGS, WINDOWS_FILE_OPEN_FLAGS,
};

/// The umask the fake models for a temp's birth bits.
const UMASK: u32 = 0o022;

/// `Some` answers a normalized final path and follows a link on open (Windows
/// like); `None` answers no final path and refuses a link on open (Unix like).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum FinalMode {
    Some,
    None,
}

#[derive(Clone, Debug)]
pub(crate) enum NodeKind {
    File(Vec<u8>),
    Dir,
    Link(PathBuf),
    Fifo,
}

#[derive(Clone, Debug)]
pub(crate) struct Entry {
    pub(crate) kind: NodeKind,
    pub(crate) ino: u64,
    pub(crate) dev: u64,
    pub(crate) attrs: u32,
    pub(crate) perm: Option<u32>,
}

impl Entry {
    fn new(kind: NodeKind, ino: u64, dev: u64) -> Entry {
        let perm = Some(if matches!(kind, NodeKind::Dir) { 0o755 } else { 0o644 });
        Entry { kind, ino, dev, attrs: 0, perm }
    }
}

/// One write-side call or handle close, in the order the shared rules made it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum Op {
    CreateTemp { mode: u32 },
    WriteTemp,
    SetMode(u32),
    SyncTemp,
    CloseTemp,
    OpenFile,
    OpenDelete,
    CloseFile,
    RenameReplace,
    RenameNoReplace,
    LinkAt,
    UnlinkAt,
    MkdirAt,
    SyncDir,
}

/// What a held file refuses: `Read` is a writer sharing read only (the probe, the
/// rename and the unlink all refuse); `All` is a writer sharing everything (only
/// the probe refuses).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Hold {
    Read,
    All,
}

/// How a one-shot injected failure answers.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Fail {
    Io,
    Mark(OsMark),
}

impl Fail {
    fn error(self) -> io::Error {
        match self {
            Fail::Io => io::Error::from(io::ErrorKind::Other),
            Fail::Mark(mark) => marked(mark),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct OpenRecord {
    pub(crate) path: PathBuf,
    pub(crate) dir: bool,
    pub(crate) flags: u32,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub(crate) struct Calls {
    pub(crate) canonicalize: usize,
    pub(crate) lstat: usize,
    pub(crate) lstat_at: usize,
    pub(crate) open: usize,
    pub(crate) meta: usize,
    pub(crate) final_path: usize,
    pub(crate) list: usize,
    pub(crate) read: usize,
    /// Every `FolderWriteFs` call.
    pub(crate) write: usize,
    /// Every `host_names` read.
    pub(crate) host_names: usize,
    /// Every `local_volumes` read.
    pub(crate) local_volumes: usize,
}

type Hook = Box<dyn FnOnce(&mut State) + Send>;

pub(crate) struct State {
    pub(crate) entries: BTreeMap<PathBuf, Entry>,
    aliases: Vec<(String, String)>,
    before_open: Vec<(PathBuf, Hook)>,
    after_list: Vec<(PathBuf, Hook)>,
    moved: Vec<(PathBuf, PathBuf)>,
    fail_final: Vec<PathBuf>,
    pub(crate) calls: Calls,
    pub(crate) opens: Vec<OpenRecord>,
    pub(crate) max_read_buf: usize,
    next_ino: u64,
    log: Vec<Op>,
    /// Open file and temp handles by on-disk path.
    open_counts: BTreeMap<PathBuf, usize>,
    held: Vec<(PathBuf, Hold)>,
    fail_next: Vec<(&'static str, Fail)>,
    after_sync_temp: Option<Hook>,
    before_rename: Option<Hook>,
    temp_final: Option<PathBuf>,
    no_replace: bool,
    no_link: bool,
    /// Identity overrides by on-disk path: `Some((vol, file))` answers that identity,
    /// `None` makes the read fail.
    ident_overrides: BTreeMap<PathBuf, Option<(u64, Option<u128>)>>,
    /// Every path `dir_ident` was asked for, as spelled by the caller.
    ident_reads: Vec<PathBuf>,
    /// Paths whose next `canonicalize` fails with an error other than NotFound.
    fail_canon: Vec<PathBuf>,
}

impl State {
    /// The next `canonicalize` of exactly `path` fails once with an error other than
    /// NotFound. A hook can arm it after an earlier step has read the same path.
    pub(crate) fn fail_canonicalize_once(&mut self, path: &str) {
        self.fail_canon.push(logical(path));
    }

    pub(crate) fn fresh_ino(&mut self) -> u64 {
        self.next_ino += 1;
        self.next_ino
    }

    pub(crate) fn put(&mut self, path: &str, kind: NodeKind) {
        self.put_path(logical(path), kind);
    }

    pub(crate) fn put_path(&mut self, path: PathBuf, kind: NodeKind) {
        let mut parent = path.parent().map(Path::to_path_buf);
        while let Some(p) = parent {
            if !self.entries.contains_key(&p) {
                let ino = self.fresh_ino();
                self.entries.insert(p.clone(), Entry::new(NodeKind::Dir, ino, 1));
            }
            parent = p.parent().map(Path::to_path_buf);
        }
        let ino = self.fresh_ino();
        self.entries.insert(path, Entry::new(kind, ino, 1));
    }

    /// Replace the entry at `path` by a new identity (a swap).
    pub(crate) fn replace(&mut self, path: &str, kind: NodeKind) {
        let path = logical(path);
        let ino = self.fresh_ino();
        let dev = self.entries.get(&path).map_or(1, |e| e.dev);
        self.entries.insert(path, Entry::new(kind, ino, dev));
    }

    /// Rewrites the bytes of a file in place (the identity stays).
    pub(crate) fn set_bytes(&mut self, path: &str, bytes: &[u8]) {
        if let Some(entry) = self.entries.get_mut(&logical(path)) {
            entry.kind = NodeKind::File(bytes.to_vec());
        }
    }

    fn take_fail(&mut self, op: &'static str) -> Option<io::Error> {
        let at = self.fail_next.iter().position(|(name, _)| *name == op)?;
        Some(self.fail_next.remove(at).1.error())
    }

    fn open_count(&self, path: &Path) -> usize {
        self.open_counts.get(path).copied().unwrap_or(0)
    }

    fn held_at(&self, path: &Path) -> Option<Hold> {
        self.held.iter().find(|(p, _)| p == path).map(|(_, hold)| *hold)
    }

    pub(crate) fn move_final(&mut self, from: &str, to: &str) {
        self.moved.push((logical(from), logical(to)));
    }
}

pub(crate) fn logical(path: &str) -> PathBuf {
    let mut out = PathBuf::from("/");
    for part in path.split('/').filter(|p| !p.is_empty()) {
        out = out.join(part);
    }
    out
}

fn fold_name(name: &OsStr) -> String {
    name.to_string_lossy().to_lowercase().replace("e\u{301}", "\u{e9}")
}

/// One-shot knobs checked at the entry of every `FolderFs` and `FolderWriteFs` call,
/// before the state lock, so a paused or panicking call never holds or poisons the
/// fake's state.
#[derive(Default)]
struct Knobs {
    pauses: Vec<(&'static str, mpsc::Sender<()>, mpsc::Receiver<()>)>,
    panics: Vec<&'static str>,
    unusable: Vec<PathBuf>,
    network: Vec<PathBuf>,
    host_names: Vec<String>,
    /// `None` answers no volumes; `Some(Err(()))` fails the enumeration.
    local_volumes: Option<Result<Vec<LocalVolume>, ()>>,
}

/// The test side of a `pause_before` knob.
pub(crate) struct Pause {
    reached: mpsc::Receiver<()>,
    release: mpsc::Sender<()>,
}

impl Pause {
    /// Blocks until the paused call has arrived.
    pub(crate) fn wait_reached(&self) {
        self.reached.recv().expect("the paused call arrives");
    }

    /// Lets the paused call go on.
    pub(crate) fn release(self) {
        let _ = self.release.send(());
    }
}

pub(crate) struct Fake {
    insensitive: bool,
    pub(crate) mode: FinalMode,
    state: Arc<Mutex<State>>,
    knobs: Mutex<Knobs>,
}

pub(crate) struct FakeDir {
    path: PathBuf,
}

/// A handle counts as open on its on-disk path until it drops; the drop is logged.
/// A handle is never dropped while the state lock is held.
pub(crate) struct FakeFile {
    path: PathBuf,
    data: Vec<u8>,
    pos: usize,
    meta: Meta,
    state: Arc<Mutex<State>>,
}

pub(crate) struct FakeTemp {
    path: PathBuf,
    state: Arc<Mutex<State>>,
}

fn close_handle(state: &Mutex<State>, path: &Path, op: Op) {
    let mut s = state.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    if let Some(count) = s.open_counts.get_mut(path) {
        *count = count.saturating_sub(1);
    }
    s.log.push(op);
}

impl Drop for FakeFile {
    fn drop(&mut self) {
        close_handle(&self.state, &self.path, Op::CloseFile);
    }
}

impl Drop for FakeTemp {
    fn drop(&mut self) {
        close_handle(&self.state, &self.path, Op::CloseTemp);
    }
}

impl Fake {
    pub(crate) fn new(mode: FinalMode) -> Fake {
        let mut entries = BTreeMap::new();
        entries.insert(PathBuf::from("/"), Entry::new(NodeKind::Dir, 1, 1));
        Fake {
            insensitive: false,
            mode,
            state: Arc::new(Mutex::new(State {
                entries,
                aliases: Vec::new(),
                before_open: Vec::new(),
                after_list: Vec::new(),
                moved: Vec::new(),
                fail_final: Vec::new(),
                calls: Calls::default(),
                opens: Vec::new(),
                max_read_buf: 0,
                next_ino: 1,
                log: Vec::new(),
                open_counts: BTreeMap::new(),
                held: Vec::new(),
                fail_next: Vec::new(),
                after_sync_temp: None,
                before_rename: None,
                temp_final: None,
                no_replace: false,
                no_link: false,
                ident_overrides: BTreeMap::new(),
                ident_reads: Vec::new(),
                fail_canon: Vec::new(),
            })),
            knobs: Mutex::new(Knobs::default()),
        }
    }

    fn knobs(&self) -> std::sync::MutexGuard<'_, Knobs> {
        self.knobs.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    /// The next call of `op` (a trait method name) blocks until the returned `Pause`
    /// is released.
    pub(crate) fn pause_before(&self, op: &'static str) -> Pause {
        let (reached_tx, reached_rx) = mpsc::channel();
        let (release_tx, release_rx) = mpsc::channel();
        self.knobs().pauses.push((op, reached_tx, release_rx));
        Pause { reached: reached_rx, release: release_tx }
    }

    /// The next call of `op` panics.
    pub(crate) fn panic_before(&self, op: &'static str) {
        self.knobs().panics.push(op);
    }

    /// A grant root at or under `path` classifies as `Unusable`.
    pub(crate) fn set_unusable(&self, path: &str) {
        self.knobs().unusable.push(logical(path));
    }

    /// A grant root at or under `path` classifies as `Network`: `path` is a share, and
    /// its first component is the server.
    pub(crate) fn set_network(&self, path: &str) {
        self.knobs().network.push(logical(path));
    }

    /// This PC's computer names (default none).
    pub(crate) fn set_host_names(&self, names: &[&str]) {
        self.knobs().host_names = names.iter().map(|name| (*name).to_owned()).collect();
    }

    /// What the mounted local volumes read as: `Ok` the list (default empty), `Err`
    /// a failed enumeration.
    pub(crate) fn set_local_volumes(&self, volumes: Result<Vec<LocalVolume>, ()>) {
        self.knobs().local_volumes = Some(volumes);
    }

    /// The identity of the directory at `path` (an existing path; its on-disk entry is
    /// the key): `Some((vol, file))` answers that identity, `None` makes the read fail.
    pub(crate) fn set_ident(&self, path: &str, ident: Option<(u64, Option<u128>)>) {
        let at = self.with(|s| self.locate(s, &logical(path), true).map(|(p, _)| p)).expect("the path exists");
        self.with(|s| s.ident_overrides.insert(at, ident));
    }

    /// The identity the fake answers for `path` with no override.
    pub(crate) fn natural_ident(&self, path: &str) -> (u64, u128) {
        self.with(|s| {
            let (_, entry) = self.locate(s, &logical(path), true).expect("the path exists");
            (entry.dev, u128::from(entry.ino))
        })
    }

    /// Every path `dir_ident` was asked for so far.
    pub(crate) fn ident_reads(&self) -> Vec<PathBuf> {
        self.with(|s| s.ident_reads.clone())
    }

    pub(crate) fn clear_ident_reads(&self) {
        self.with(|s| s.ident_reads.clear());
    }

    /// The knob check of one call, before the state lock is taken.
    fn knob(&self, op: &'static str) {
        let (pause, panics) = {
            let mut knobs = self.knobs();
            let pause = knobs.pauses.iter().position(|(name, ..)| *name == op).map(|at| knobs.pauses.remove(at));
            let panics = knobs.panics.iter().position(|name| *name == op).map(|at| knobs.panics.remove(at)).is_some();
            (pause, panics)
        };
        if let Some((_, reached, release)) = pause {
            let _ = reached.send(());
            let _ = release.recv();
        }
        if panics {
            panic!("the fake panics before {op}");
        }
    }

    pub(crate) fn insensitive(mut self) -> Fake {
        self.insensitive = true;
        self
    }

    pub(crate) fn with<R>(&self, f: impl FnOnce(&mut State) -> R) -> R {
        f(&mut self.state.lock().unwrap())
    }

    pub(crate) fn dir(&self, path: &str) -> &Fake {
        self.with(|s| s.put(path, NodeKind::Dir));
        self
    }

    pub(crate) fn file(&self, path: &str, data: &[u8]) -> &Fake {
        self.with(|s| s.put(path, NodeKind::File(data.to_vec())));
        self
    }

    /// A file whose name is an arbitrary `OsString` (for example not valid text).
    pub(crate) fn file_named(&self, dir: &str, name: OsString, data: &[u8]) -> &Fake {
        self.with(|s| s.put_path(logical(dir).join(name), NodeKind::File(data.to_vec())));
        self
    }

    pub(crate) fn link(&self, path: &str, target: &str) -> &Fake {
        let target = logical(target);
        self.with(|s| s.put(path, NodeKind::Link(target)));
        self
    }

    pub(crate) fn fifo(&self, path: &str) -> &Fake {
        self.with(|s| s.put(path, NodeKind::Fifo));
        self
    }

    pub(crate) fn alias(&self, alias: &str, real: &str) -> &Fake {
        self.with(|s| s.aliases.push((alias.to_lowercase(), real.to_owned())));
        self
    }

    pub(crate) fn set_dev(&self, path: &str, dev: u64) -> &Fake {
        self.with(|s| {
            if let Some(e) = s.entries.get_mut(&logical(path)) {
                e.dev = dev;
            }
        });
        self
    }

    pub(crate) fn set_attrs(&self, path: &str, attrs: u32) -> &Fake {
        self.with(|s| {
            if let Some(e) = s.entries.get_mut(&logical(path)) {
                e.attrs = attrs;
            }
        });
        self
    }

    pub(crate) fn remove(&self, path: &str) {
        self.with(|s| {
            let at = logical(path);
            s.entries.retain(|p, _| !p.starts_with(&at));
        });
    }

    /// Renames one entry (and what is below it) to another spelling.
    pub(crate) fn rename(&self, from: &str, to: &str) {
        self.with(|s| {
            let from = logical(from);
            let to = logical(to);
            let moved: Vec<(PathBuf, Entry)> = s
                .entries
                .iter()
                .filter(|(p, _)| p.starts_with(&from))
                .map(|(p, e)| (p.clone(), e.clone()))
                .collect();
            for (p, _) in &moved {
                s.entries.remove(p);
            }
            for (p, e) in moved {
                let rest = p.strip_prefix(&from).unwrap().to_path_buf();
                s.entries.insert(to.join(rest), e);
            }
        });
    }

    pub(crate) fn before_open(&self, path: &str, hook: impl FnOnce(&mut State) + Send + 'static) {
        self.with(|s| s.before_open.push((logical(path), Box::new(hook))));
    }

    pub(crate) fn after_list(&self, path: &str, hook: impl FnOnce(&mut State) + Send + 'static) {
        self.with(|s| s.after_list.push((logical(path), Box::new(hook))));
    }

    pub(crate) fn fail_final(&self, path: &str) {
        self.with(|s| s.fail_final.push(logical(path)));
    }

    pub(crate) fn calls(&self) -> Calls {
        self.with(|s| s.calls)
    }

    pub(crate) fn total_calls(&self) -> usize {
        let c = self.calls();
        c.canonicalize + c.lstat + c.lstat_at + c.open + c.meta + c.final_path + c.list + c.read + c.write
    }

    /// Every write-side call and handle close so far, in order.
    pub(crate) fn ops(&self) -> Vec<Op> {
        self.with(|s| s.log.clone())
    }

    pub(crate) fn clear_ops(&self) {
        self.with(|s| s.log.clear());
    }

    /// Handles (files and temps) open right now.
    pub(crate) fn open_handles(&self) -> usize {
        self.with(|s| s.open_counts.values().sum())
    }

    pub(crate) fn bytes_of(&self, path: &str) -> Option<Vec<u8>> {
        self.with(|s| match s.entries.get(&logical(path)).map(|e| &e.kind) {
            Some(NodeKind::File(data)) => Some(data.clone()),
            _ => None,
        })
    }

    pub(crate) fn perm_of(&self, path: &str) -> Option<u32> {
        self.with(|s| s.entries.get(&logical(path)).and_then(|e| e.perm))
    }

    pub(crate) fn set_perm(&self, path: &str, perm: Option<u32>) -> &Fake {
        self.with(|s| {
            if let Some(e) = s.entries.get_mut(&logical(path)) {
                e.perm = perm;
            }
        });
        self
    }

    pub(crate) fn exists(&self, path: &str) -> bool {
        self.with(|s| s.entries.contains_key(&logical(path)))
    }

    /// Every `.rt-*.tmp` name left under `dir` (an on-disk spelling).
    pub(crate) fn temps_in(&self, dir: &str) -> Vec<String> {
        self.with(|s| {
            let at = logical(dir);
            s.entries
                .keys()
                .filter(|p| p.parent() == Some(at.as_path()))
                .filter_map(|p| p.file_name().and_then(|n| n.to_str()).map(str::to_owned))
                .filter(|n| super::walk::is_write_temp(n))
                .collect()
        })
    }

    /// The next call of write-side op `op` (its trait method name) fails once.
    pub(crate) fn fail_next(&self, op: &'static str, fail: Fail) {
        self.with(|s| s.fail_next.push((op, fail)));
    }

    pub(crate) fn hold(&self, path: &str, hold: Hold) {
        self.with(|s| s.held.push((logical(path), hold)));
    }

    pub(crate) fn no_replace(&self, on: bool) {
        self.with(|s| s.no_replace = on);
    }

    pub(crate) fn no_link(&self, on: bool) {
        self.with(|s| s.no_link = on);
    }

    /// Runs once, right after the temp's `sync_temp` returns.
    pub(crate) fn after_sync_temp(&self, hook: impl FnOnce(&mut State) + Send + 'static) {
        self.with(|s| s.after_sync_temp = Some(Box::new(hook)));
    }

    /// Runs once inside the next rename call, after its lookups and immediately
    /// before the atomic check and commit.
    pub(crate) fn before_rename(&self, hook: impl FnOnce(&mut State) + Send + 'static) {
        self.with(|s| s.before_rename = Some(Box::new(hook)));
    }

    /// The temp's final path answers `path` instead of its own.
    pub(crate) fn redirect_temp_final(&self, path: &str) {
        self.with(|s| s.temp_final = Some(logical(path)));
    }

    pub(crate) fn opens(&self) -> Vec<OpenRecord> {
        self.with(|s| s.opens.clone())
    }

    pub(crate) fn max_read_buf(&self) -> usize {
        self.with(|s| s.max_read_buf)
    }

    fn follows(&self) -> bool {
        self.mode == FinalMode::Some
    }

    /// The on-disk path of child `name` under `parent`, with its entry.
    fn child(&self, s: &State, parent: &Path, name: &OsStr) -> Option<(PathBuf, Entry)> {
        let alias = s
            .aliases
            .iter()
            .find(|(a, _)| a.eq_ignore_ascii_case(&name.to_string_lossy()))
            .map(|(_, real)| OsString::from(real));
        let wanted = alias.as_deref().unwrap_or(name);
        s.entries
            .iter()
            .find(|(p, _)| {
                p.parent() == Some(parent)
                    && p.file_name().map_or(false, |n| {
                        if self.insensitive || alias.is_some() {
                            fold_name(n) == fold_name(wanted)
                        } else {
                            n == wanted
                        }
                    })
            })
            .map(|(p, e)| (p.clone(), e.clone()))
    }

    fn meta_of(entry: &Entry) -> Meta {
        let (kind, len) = match &entry.kind {
            NodeKind::File(d) => (Kind::File, d.len() as u64),
            NodeKind::Dir => (Kind::Dir, 0),
            NodeKind::Link(_) => (Kind::Link, 0),
            NodeKind::Fifo => (Kind::Other, 0),
        };
        Meta { kind, dev: entry.dev, ino: entry.ino, len, attrs: entry.attrs, perm: entry.perm }
    }

    /// Resolve a whole path to its on-disk spelling, following links in the
    /// middle and, when asked, at the end.
    fn locate(&self, s: &State, path: &Path, follow_last: bool) -> Option<(PathBuf, Entry)> {
        let mut cur = PathBuf::from("/");
        let mut entry = s.entries.get(&cur)?.clone();
        let parts: Vec<&OsStr> = path
            .components()
            .filter_map(|c| match c {
                std::path::Component::Normal(n) => Some(n),
                _ => None,
            })
            .collect();
        for (i, part) in parts.iter().enumerate() {
            let (p, e) = self.child(s, &cur, part)?;
            let last = i + 1 == parts.len();
            if let NodeKind::Link(target) = &e.kind {
                if !last || follow_last {
                    let (tp, te) = self.locate(s, target, true)?;
                    cur = tp;
                    entry = te;
                    continue;
                }
            }
            cur = p;
            entry = e;
        }
        Some((cur, entry))
    }

    fn not_found() -> io::Error {
        io::Error::from(io::ErrorKind::NotFound)
    }

    /// The open of a file, shared by the read open and the delete probe. The handle
    /// counts as open from here and is logged as `op`.
    fn open_file_inner(&self, s: &mut State, dir: &FakeDir, name: &OsStr, op: Op) -> io::Result<FakeFile> {
        s.calls.open += 1;
        let (child_path, _) = self.child(s, &dir.path, name).ok_or_else(Fake::not_found)?;
        if let Some(at) = s.before_open.iter().position(|(p, _)| *p == child_path) {
            let (_, hook) = s.before_open.remove(at);
            hook(s);
        }
        let (path, entry) = self.child(s, &dir.path, name).ok_or_else(Fake::not_found)?;
        let (path, entry) = match &entry.kind {
            NodeKind::Link(target) => {
                if !self.follows() {
                    return Err(link_refused());
                }
                self.locate(s, &target.clone(), true).ok_or_else(Fake::not_found)?
            }
            _ => (path, entry),
        };
        s.opens.push(OpenRecord { path: path.clone(), dir: false, flags: WINDOWS_FILE_OPEN_FLAGS });
        s.log.push(op);
        *s.open_counts.entry(path.clone()).or_insert(0) += 1;
        let data = match &entry.kind {
            NodeKind::File(d) => d.clone(),
            _ => Vec::new(),
        };
        Ok(FakeFile { path, data, pos: 0, meta: Fake::meta_of(&entry), state: Arc::clone(&self.state) })
    }

    /// On-disk path of `name` under `dir`, or `NotFound`.
    fn on_disk(&self, s: &State, dir: &FakeDir, name: &OsStr) -> io::Result<(PathBuf, Entry)> {
        self.child(s, &dir.path, name).ok_or_else(Fake::not_found)
    }

    /// A commit call refuses with `InUse` while a handle is open on either path or
    /// a writer holds one of them with read sharing only.
    fn in_use(s: &State, paths: &[&Path]) -> Option<io::Error> {
        let busy = paths.iter().any(|p| s.open_count(p) > 0 || s.held_at(p) == Some(Hold::Read));
        busy.then(|| marked(OsMark::InUse))
    }

    fn move_entry(s: &mut State, from: &Path, to: PathBuf) {
        if let Some(entry) = s.entries.remove(from) {
            s.entries.insert(to, entry);
        }
    }
}

impl FolderFs for Fake {
    type Dir = FakeDir;
    type File = FakeFile;

    fn canonicalize(&self, path: &Path) -> io::Result<PathBuf> {
        self.knob("canonicalize");
        self.with(|s| {
            s.calls.canonicalize += 1;
            if let Some(at) = s.fail_canon.iter().position(|bad| bad == path) {
                s.fail_canon.remove(at);
                return Err(io::Error::from(io::ErrorKind::PermissionDenied));
            }
            self.locate(s, path, true).map(|(p, _)| p).ok_or_else(Fake::not_found)
        })
    }

    fn lstat(&self, path: &Path) -> io::Result<Meta> {
        self.knob("lstat");
        self.with(|s| {
            s.calls.lstat += 1;
            self.locate(s, path, false).map(|(_, e)| Fake::meta_of(&e)).ok_or_else(Fake::not_found)
        })
    }

    fn open_root(&self, canon: &Path) -> io::Result<FakeDir> {
        self.knob("open_root");
        self.with(|s| {
            s.calls.open += 1;
            if let Some(at) = s.before_open.iter().position(|(p, _)| *p == canon) {
                let (_, hook) = s.before_open.remove(at);
                hook(s);
            }
            let (path, entry) = self.locate(s, canon, false).ok_or_else(Fake::not_found)?;
            if !matches!(entry.kind, NodeKind::Dir) {
                return Err(link_refused());
            }
            s.opens.push(OpenRecord { path: path.clone(), dir: true, flags: WINDOWS_DIR_OPEN_FLAGS });
            Ok(FakeDir { path })
        })
    }

    fn lstat_at(&self, dir: &FakeDir, name: &OsStr) -> io::Result<Meta> {
        self.knob("lstat_at");
        self.with(|s| {
            s.calls.lstat_at += 1;
            let (_, e) = self.child(s, &dir.path, name).ok_or_else(Fake::not_found)?;
            Ok(Fake::meta_of(&e))
        })
    }

    fn open_dir_at(&self, dir: &FakeDir, name: &OsStr) -> io::Result<FakeDir> {
        self.knob("open_dir_at");
        self.with(|s| {
            s.calls.open += 1;
            let (child_path, _) = self.child(s, &dir.path, name).ok_or_else(Fake::not_found)?;
            if let Some(at) = s.before_open.iter().position(|(p, _)| *p == child_path) {
                let (_, hook) = s.before_open.remove(at);
                hook(s);
            }
            let (path, entry) = self.child(s, &dir.path, name).ok_or_else(Fake::not_found)?;
            let (path, entry) = match &entry.kind {
                NodeKind::Link(target) => {
                    if !self.follows() {
                        return Err(link_refused());
                    }
                    self.locate(s, &target.clone(), true).ok_or_else(Fake::not_found)?
                }
                _ => (path, entry),
            };
            if !matches!(entry.kind, NodeKind::Dir) {
                return if self.follows() { Err(io::Error::from(io::ErrorKind::Other)) } else { Err(link_refused()) };
            }
            s.opens.push(OpenRecord { path: path.clone(), dir: true, flags: WINDOWS_DIR_OPEN_FLAGS });
            Ok(FakeDir { path })
        })
    }

    fn open_file_at(&self, dir: &FakeDir, name: &OsStr) -> io::Result<FakeFile> {
        self.knob("open_file_at");
        self.with(|s| self.open_file_inner(s, dir, name, Op::OpenFile))
    }

    fn dir_meta(&self, dir: &FakeDir) -> io::Result<Meta> {
        self.knob("dir_meta");
        self.with(|s| {
            s.calls.meta += 1;
            s.entries.get(&dir.path).map(Fake::meta_of).ok_or_else(Fake::not_found)
        })
    }

    fn file_meta(&self, file: &FakeFile) -> io::Result<Meta> {
        self.knob("file_meta");
        self.with(|s| {
            s.calls.meta += 1;
            Ok(file.meta)
        })
    }

    fn final_path_dir(&self, dir: &FakeDir) -> Option<io::Result<PathBuf>> {
        self.knob("final_path_dir");
        self.final_of(&dir.path)
    }

    fn final_path_file(&self, file: &FakeFile) -> Option<io::Result<PathBuf>> {
        self.knob("final_path_file");
        self.final_of(&file.path)
    }

    fn list(&self, dir: &FakeDir) -> io::Result<Vec<(OsString, Meta)>> {
        self.knob("list");
        self.with(|s| {
            s.calls.list += 1;
            let listed: Vec<(OsString, Meta)> = s
                .entries
                .iter()
                .filter(|(p, _)| p.parent() == Some(dir.path.as_path()) && **p != dir.path)
                .map(|(p, e)| (p.file_name().unwrap_or_default().to_owned(), Fake::meta_of(e)))
                .collect();
            if let Some(at) = s.after_list.iter().position(|(p, _)| *p == dir.path) {
                let (_, hook) = s.after_list.remove(at);
                hook(s);
            }
            Ok(listed)
        })
    }

    fn read_into(&self, file: &mut FakeFile, buf: &mut [u8]) -> io::Result<usize> {
        self.knob("read_into");
        self.with(|s| {
            s.calls.read += 1;
            s.max_read_buf = s.max_read_buf.max(buf.len());
        });
        let n = buf.len().min(file.data.len() - file.pos);
        buf[..n].copy_from_slice(&file.data[file.pos..file.pos + n]);
        file.pos += n;
        Ok(n)
    }

    /// Reads no counter and logs nothing, so call-count assertions of the existing rows
    /// stay valid; the knob and the read recorder are its only side effects.
    fn dir_ident(&self, path: &Path) -> io::Result<DirIdent> {
        self.knob("dir_ident");
        self.with(|s| {
            s.ident_reads.push(path.to_path_buf());
            let (at, entry) = self.locate(s, path, true).ok_or_else(Fake::not_found)?;
            if !matches!(entry.kind, NodeKind::Dir) {
                return Err(io::Error::from(io::ErrorKind::InvalidInput));
            }
            match s.ident_overrides.get(&at) {
                Some(Some((vol, file))) => Ok(DirIdent { vol: *vol, file: *file }),
                Some(None) => Err(io::Error::from(io::ErrorKind::Other)),
                None => Ok(DirIdent { vol: entry.dev, file: Some(u128::from(entry.ino)) }),
            }
        })
    }

    fn net_view(&self) -> NetView {
        let knobs = self.knobs();
        NetView::listed(knobs.network.clone(), knobs.unusable.clone())
    }

    fn host_names(&self) -> Vec<String> {
        self.with(|s| s.calls.host_names += 1);
        self.knobs().host_names.clone()
    }

    fn local_volumes(&self) -> io::Result<Vec<LocalVolume>> {
        self.with(|s| s.calls.local_volumes += 1);
        match self.knobs().local_volumes.clone() {
            None => Ok(Vec::new()),
            Some(Ok(volumes)) => Ok(volumes),
            Some(Err(())) => Err(io::Error::from(io::ErrorKind::Other)),
        }
    }
}

impl Fake {
    fn final_of(&self, path: &Path) -> Option<io::Result<PathBuf>> {
        self.with(|s| {
            s.calls.final_path += 1;
            if self.mode == FinalMode::None {
                return None;
            }
            if s.fail_final.iter().any(|p| p == path) {
                return Some(Err(io::Error::from(io::ErrorKind::Other)));
            }
            let reported = s.moved.iter().find(|(from, _)| from == path).map_or_else(|| path.to_path_buf(), |(_, to)| to.clone());
            Some(Ok(reported))
        })
    }
}

impl FolderWriteFs for Fake {
    type Temp = FakeTemp;

    fn create_temp(&self, dir: &FakeDir, name: &OsStr, mode: u32) -> io::Result<FakeTemp> {
        self.knob("create_temp");
        let path = self.with(|s| {
            s.calls.write += 1;
            s.log.push(Op::CreateTemp { mode });
            if let Some(error) = s.take_fail("create_temp") {
                return Err(error);
            }
            if self.child(s, &dir.path, name).is_some() {
                return Err(io::Error::from(io::ErrorKind::AlreadyExists));
            }
            let path = dir.path.join(name);
            let ino = s.fresh_ino();
            let mut entry = Entry::new(NodeKind::File(Vec::new()), ino, 1);
            entry.perm = Some(mode & 0o777 & !UMASK);
            s.entries.insert(path.clone(), entry);
            *s.open_counts.entry(path.clone()).or_insert(0) += 1;
            Ok(path)
        })?;
        Ok(FakeTemp { path, state: Arc::clone(&self.state) })
    }

    fn write_temp(&self, temp: &mut FakeTemp, bytes: &[u8]) -> io::Result<()> {
        self.knob("write_temp");
        self.with(|s| {
            s.calls.write += 1;
            s.log.push(Op::WriteTemp);
            if let Some(error) = s.take_fail("write_temp") {
                return Err(error);
            }
            if let Some(Entry { kind: NodeKind::File(data), .. }) = s.entries.get_mut(&temp.path) {
                data.extend_from_slice(bytes);
            }
            Ok(())
        })
    }

    fn sync_temp(&self, temp: &mut FakeTemp) -> io::Result<()> {
        self.knob("sync_temp");
        let _ = &temp;
        self.with(|s| {
            s.calls.write += 1;
            s.log.push(Op::SyncTemp);
            if let Some(error) = s.take_fail("sync_temp") {
                return Err(error);
            }
            if let Some(hook) = s.after_sync_temp.take() {
                hook(s);
            }
            Ok(())
        })
    }

    fn set_mode(&self, temp: &mut FakeTemp, bits: u32) -> io::Result<()> {
        self.knob("set_mode");
        self.with(|s| {
            s.calls.write += 1;
            s.log.push(Op::SetMode(bits & 0o777));
            if let Some(error) = s.take_fail("set_mode") {
                return Err(error);
            }
            if let Some(entry) = s.entries.get_mut(&temp.path) {
                entry.perm = Some(bits & 0o777);
            }
            Ok(())
        })
    }

    fn final_path_temp(&self, temp: &FakeTemp) -> Option<io::Result<PathBuf>> {
        self.knob("final_path_temp");
        self.with(|s| {
            s.calls.write += 1;
            if self.mode == FinalMode::None {
                return None;
            }
            Some(Ok(s.temp_final.clone().unwrap_or_else(|| temp.path.clone())))
        })
    }

    fn open_for_delete(&self, dir: &FakeDir, name: &OsStr) -> Option<io::Result<FakeFile>> {
        self.knob("open_for_delete");
        if self.mode == FinalMode::None {
            return None;
        }
        Some(self.with(|s| {
            s.calls.write += 1;
            if let Some(error) = s.take_fail("open_for_delete") {
                return Err(error);
            }
            let (path, _) = self.on_disk(s, dir, name)?;
            if s.held_at(&path).is_some() {
                s.log.push(Op::OpenDelete);
                return Err(marked(OsMark::InUse));
            }
            self.open_file_inner(s, dir, name, Op::OpenDelete)
        }))
    }

    fn rename_replace(&self, dir: &FakeDir, from: &OsStr, to: &OsStr) -> io::Result<()> {
        self.knob("rename_replace");
        self.with(|s| {
            s.calls.write += 1;
            s.log.push(Op::RenameReplace);
            if let Some(error) = s.take_fail("rename_replace") {
                return Err(error);
            }
            let (src, _) = self.on_disk(s, dir, from)?;
            if let Some(hook) = s.before_rename.take() {
                hook(s);
            }
            let dst = self.child(s, &dir.path, to).map(|(p, _)| p);
            let mut paths: Vec<&Path> = vec![src.as_path()];
            if let Some(dst) = &dst {
                paths.push(dst.as_path());
            }
            if let Some(error) = Fake::in_use(s, &paths) {
                return Err(error);
            }
            if let Some(dst) = dst {
                s.entries.remove(&dst);
            }
            Fake::move_entry(s, &src, dir.path.join(to));
            Ok(())
        })
    }

    fn rename_noreplace(&self, from_dir: &FakeDir, from: &OsStr, to_dir: &FakeDir, to: &OsStr) -> io::Result<()> {
        self.knob("rename_noreplace");
        self.with(|s| {
            s.calls.write += 1;
            s.log.push(Op::RenameNoReplace);
            if let Some(error) = s.take_fail("rename_noreplace") {
                return Err(error);
            }
            if s.no_replace {
                return Err(marked(OsMark::NoReplaceUnsupported));
            }
            let (src, _) = self.on_disk(s, from_dir, from)?;
            if let Some(hook) = s.before_rename.take() {
                hook(s);
            }
            let dst = self.child(s, &to_dir.path, to).map(|(p, _)| p);
            let mut paths: Vec<&Path> = vec![src.as_path()];
            if let Some(dst) = &dst {
                paths.push(dst.as_path());
            }
            if let Some(error) = Fake::in_use(s, &paths) {
                return Err(error);
            }
            if dst.is_some() {
                return Err(marked(OsMark::Exists));
            }
            Fake::move_entry(s, &src, to_dir.path.join(to));
            Ok(())
        })
    }

    fn link_at(&self, dir: &FakeDir, from: &OsStr, to: &OsStr) -> io::Result<()> {
        self.knob("link_at");
        self.with(|s| {
            s.calls.write += 1;
            s.log.push(Op::LinkAt);
            if let Some(error) = s.take_fail("link_at") {
                return Err(error);
            }
            if s.no_link {
                return Err(marked(OsMark::LinkUnsupported));
            }
            let (_, entry) = self.on_disk(s, dir, from)?;
            if self.child(s, &dir.path, to).is_some() {
                return Err(marked(OsMark::Exists));
            }
            s.entries.insert(dir.path.join(to), entry);
            Ok(())
        })
    }

    fn unlink_at(&self, dir: &FakeDir, name: &OsStr) -> io::Result<()> {
        self.knob("unlink_at");
        self.with(|s| {
            s.calls.write += 1;
            s.log.push(Op::UnlinkAt);
            if let Some(error) = s.take_fail("unlink_at") {
                return Err(error);
            }
            let (path, entry) = self.on_disk(s, dir, name)?;
            if matches!(entry.kind, NodeKind::Dir) {
                return Err(io::Error::from(io::ErrorKind::Other));
            }
            if let Some(error) = Fake::in_use(s, &[path.as_path()]) {
                return Err(error);
            }
            s.entries.remove(&path);
            Ok(())
        })
    }

    fn mkdir_at(&self, dir: &FakeDir, name: &OsStr) -> io::Result<()> {
        self.knob("mkdir_at");
        self.with(|s| {
            s.calls.write += 1;
            s.log.push(Op::MkdirAt);
            if let Some(error) = s.take_fail("mkdir_at") {
                return Err(error);
            }
            if self.child(s, &dir.path, name).is_some() {
                return Err(io::Error::from(io::ErrorKind::AlreadyExists));
            }
            let ino = s.fresh_ino();
            s.entries.insert(dir.path.join(name), Entry::new(NodeKind::Dir, ino, 1));
            Ok(())
        })
    }

    fn sync_dir(&self, _dir: &FakeDir) -> io::Result<()> {
        self.knob("sync_dir");
        self.with(|s| {
            s.calls.write += 1;
            s.log.push(Op::SyncDir);
            match s.take_fail("sync_dir") {
                Some(error) => Err(error),
                None => Ok(()),
            }
        })
    }
}
