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
use std::sync::Mutex;

use super::{link_refused, FolderFs, Kind, Meta, WINDOWS_DIR_OPEN_FLAGS, WINDOWS_FILE_OPEN_FLAGS};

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
}

impl State {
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
                self.entries.insert(p.clone(), Entry { kind: NodeKind::Dir, ino, dev: 1, attrs: 0 });
            }
            parent = p.parent().map(Path::to_path_buf);
        }
        let ino = self.fresh_ino();
        self.entries.insert(path, Entry { kind, ino, dev: 1, attrs: 0 });
    }

    /// Replace the entry at `path` by a new identity (a swap).
    pub(crate) fn replace(&mut self, path: &str, kind: NodeKind) {
        let path = logical(path);
        let ino = self.fresh_ino();
        let dev = self.entries.get(&path).map_or(1, |e| e.dev);
        self.entries.insert(path, Entry { kind, ino, dev, attrs: 0 });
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

pub(crate) struct Fake {
    insensitive: bool,
    pub(crate) mode: FinalMode,
    state: Mutex<State>,
}

pub(crate) struct FakeDir {
    path: PathBuf,
}

pub(crate) struct FakeFile {
    path: PathBuf,
    data: Vec<u8>,
    pos: usize,
    meta: Meta,
}

impl Fake {
    pub(crate) fn new(mode: FinalMode) -> Fake {
        let mut entries = BTreeMap::new();
        entries.insert(PathBuf::from("/"), Entry { kind: NodeKind::Dir, ino: 1, dev: 1, attrs: 0 });
        Fake {
            insensitive: false,
            mode,
            state: Mutex::new(State {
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
            }),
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
        c.canonicalize + c.lstat + c.lstat_at + c.open + c.meta + c.final_path + c.list + c.read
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
        Meta { kind, dev: entry.dev, ino: entry.ino, len, attrs: entry.attrs }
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
}

impl FolderFs for Fake {
    type Dir = FakeDir;
    type File = FakeFile;

    fn canonicalize(&self, path: &Path) -> io::Result<PathBuf> {
        self.with(|s| {
            s.calls.canonicalize += 1;
            self.locate(s, path, true).map(|(p, _)| p).ok_or_else(Fake::not_found)
        })
    }

    fn lstat(&self, path: &Path) -> io::Result<Meta> {
        self.with(|s| {
            s.calls.lstat += 1;
            self.locate(s, path, false).map(|(_, e)| Fake::meta_of(&e)).ok_or_else(Fake::not_found)
        })
    }

    fn open_root(&self, canon: &Path) -> io::Result<FakeDir> {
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
        self.with(|s| {
            s.calls.lstat_at += 1;
            let (_, e) = self.child(s, &dir.path, name).ok_or_else(Fake::not_found)?;
            Ok(Fake::meta_of(&e))
        })
    }

    fn open_dir_at(&self, dir: &FakeDir, name: &OsStr) -> io::Result<FakeDir> {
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
            s.opens.push(OpenRecord { path: path.clone(), dir: false, flags: WINDOWS_FILE_OPEN_FLAGS });
            let data = match &entry.kind {
                NodeKind::File(d) => d.clone(),
                _ => Vec::new(),
            };
            Ok(FakeFile { path, data, pos: 0, meta: Fake::meta_of(&entry) })
        })
    }

    fn dir_meta(&self, dir: &FakeDir) -> io::Result<Meta> {
        self.with(|s| {
            s.calls.meta += 1;
            s.entries.get(&dir.path).map(Fake::meta_of).ok_or_else(Fake::not_found)
        })
    }

    fn file_meta(&self, file: &FakeFile) -> io::Result<Meta> {
        self.with(|s| {
            s.calls.meta += 1;
            Ok(file.meta)
        })
    }

    fn final_path_dir(&self, dir: &FakeDir) -> Option<io::Result<PathBuf>> {
        self.final_of(&dir.path)
    }

    fn final_path_file(&self, file: &FakeFile) -> Option<io::Result<PathBuf>> {
        self.final_of(&file.path)
    }

    fn list(&self, dir: &FakeDir) -> io::Result<Vec<(OsString, Meta)>> {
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
        self.with(|s| {
            s.calls.read += 1;
            s.max_read_buf = s.max_read_buf.max(buf.len());
        });
        let n = buf.len().min(file.data.len() - file.pos);
        buf[..n].copy_from_slice(&file.data[file.pos..file.pos + n]);
        file.pos += n;
        Ok(n)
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
