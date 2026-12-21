//! The shared resolver and the read operations over `FolderFs`.
//!
//! A path is walked one component at a time inside a root the caller already
//! checked. Each component is stat'ed without following, opened without a reparse
//! flag, and then proved: where the OS names a handle's final path, that path
//! must lie under the canonical root (else `changed`) and equal root plus the
//! requested names byte for byte (else `not-exact`); where it does not, the name
//! must appear in the listing of the verified parent and the opened identity must
//! equal the stat'ed one. Folds are parameters, never `cfg!`.

use std::collections::HashMap;
use std::ffi::{OsStr, OsString};
use std::io;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use serde::Serialize;
use sha2::{Digest, Sha256};

use super::sync_fence::Fence;
use super::{floor, grammar, is_link_refused, Code, FResult, FolderFs, Kind, Meta};

pub(crate) const PER_FILE_MAX: u64 = 5 * 1024 * 1024;
pub(crate) const TOTAL_MAX: u64 = 32 * 1024 * 1024;
pub(crate) const LARGE_BYTES: u64 = 1024 * 1024;
pub(crate) const MAX_RELS: usize = 256;
pub(crate) const MAX_LIST_CAP: usize = 5000;
pub(crate) const WALK_MAX_FILES: usize = 5000;
pub(crate) const WALK_MAX_BYTES: u64 = 32 * 1024 * 1024;
pub(crate) const WALK_MAX_MS: u64 = 5000;
pub(crate) const READ_CHUNK: usize = 64 * 1024;
pub(crate) const FRAME_VERSION: u8 = 1;

fn is_false(b: &bool) -> bool {
    !*b
}

fn stat_code(e: &io::Error) -> Code {
    if e.kind() == io::ErrorKind::NotFound {
        Code::NotFound
    } else {
        Code::Io
    }
}

fn open_code(e: &io::Error) -> Code {
    if is_link_refused(e) {
        Code::Link
    } else {
        stat_code(e)
    }
}

/// Component-wise prefix test; `fold` ignores letter case (Windows). `root` and
/// `root2` are never nested.
pub(crate) fn starts_with_components(path: &Path, root: &Path, fold: bool) -> bool {
    let same = |a: &OsStr, b: &OsStr| {
        if fold {
            a.to_string_lossy().to_lowercase() == b.to_string_lossy().to_lowercase()
        } else {
            a == b
        }
    };
    let mut have = path.components();
    for want in root.components() {
        match have.next() {
            Some(c) if same(c.as_os_str(), want.as_os_str()) => {}
            _ => return false,
        }
    }
    true
}

/// `.rt-*.tmp`: the write temp of a later stage, hidden from list and walk.
pub(crate) fn is_write_temp(name: &str) -> bool {
    name.starts_with(".rt-") && name.ends_with(".tmp")
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum Want {
    Dir,
    File,
    /// Ancestor mode, used by the write stage.
    Any,
}

/// An open directory and the exact spelling its path must have.
pub(crate) struct DirNode<D> {
    pub(crate) dir: D,
    pub(crate) disk: PathBuf,
}

/// Result of the ancestor mode (a create's path): the deepest existing directory
/// reached and how many segments exist. `resolved == segments.len()` means the
/// whole path exists (a final file leaves `dir` at its parent).
pub(crate) struct Ancestor<D> {
    pub(crate) dir: D,
    pub(crate) disk: PathBuf,
    pub(crate) resolved: usize,
}

pub(crate) struct Session<'a, F: FolderFs> {
    fs: &'a F,
    canon: &'a Path,
    fold: bool,
    /// The code a failing final-path query on the root gives: `unusable` at a
    /// pick, `unverifiable` in every other command.
    root_failure: Code,
    names: HashMap<(u64, u64), Vec<OsString>>,
}

impl<'a, F: FolderFs> Session<'a, F> {
    /// Makes no `FolderFs` call.
    pub(crate) fn new(fs: &'a F, canon: &'a Path, fold: bool, root_failure: Code) -> Self {
        Session { fs, canon, fold, root_failure, names: HashMap::new() }
    }

    /// Opens the root and proves it is still the directory picked.
    pub(crate) fn root(&self) -> FResult<DirNode<F::Dir>> {
        let canon = self.canon;
        match self.fs.canonicalize(canon) {
            Ok(p) if p.as_os_str() == canon.as_os_str() => {}
            _ => return Err(Code::RootMissing),
        }
        let by_path = self.fs.lstat(canon).map_err(|_| Code::RootMissing)?;
        if by_path.kind != Kind::Dir {
            return Err(Code::RootMissing);
        }
        let dir = self.fs.open_root(canon).map_err(|_| Code::RootMissing)?;
        let opened = self.fs.dir_meta(&dir).map_err(|_| Code::RootMissing)?;
        if opened.kind != Kind::Dir {
            return Err(Code::RootMissing);
        }
        match self.fs.final_path_dir(&dir) {
            Some(Ok(p)) => {
                if p.as_os_str() != canon.as_os_str() {
                    return Err(Code::RootMissing);
                }
            }
            Some(Err(_)) => return Err(self.root_failure),
            None => {
                if (opened.dev, opened.ino) != (by_path.dev, by_path.ino) {
                    return Err(Code::RootMissing);
                }
            }
        }
        Ok(DirNode { dir, disk: canon.to_path_buf() })
    }

    pub(super) fn probe(&self, parent: &F::Dir, name: &OsStr, want: Want) -> FResult<Meta> {
        let meta = self.fs.lstat_at(parent, name).map_err(|e| stat_code(&e))?;
        match meta.kind {
            Kind::Link => Err(Code::Link),
            Kind::Other => Err(Code::Invalid),
            Kind::Dir if want == Want::File => Err(Code::NotFound),
            Kind::File if want == Want::Dir => Err(Code::NotFound),
            _ => Ok(meta),
        }
    }

    fn has_name(&mut self, dir: &F::Dir, name: &OsStr) -> FResult<bool> {
        let meta = self.fs.dir_meta(dir).map_err(|_| Code::Io)?;
        let key = (meta.dev, meta.ino);
        if !self.names.contains_key(&key) {
            let listed = self.fs.list(dir).map_err(|_| Code::Io)?;
            self.names.insert(key, listed.into_iter().map(|(n, _)| n).collect());
        }
        Ok(self.names[&key].iter().any(|n| n.as_os_str() == name))
    }

    /// A directory this session changed is listed again on the next proof.
    pub(super) fn forget_listing(&mut self, dir: &F::Dir) {
        if let Ok(meta) = self.fs.dir_meta(dir) {
            self.names.remove(&(meta.dev, meta.ino));
        }
    }

    pub(super) fn verify(
        &mut self,
        parent: &F::Dir,
        expected: &Path,
        name: &OsStr,
        probed: &Meta,
        opened: &Meta,
        final_path: Option<io::Result<PathBuf>>,
    ) -> FResult<()> {
        match final_path {
            Some(Err(_)) => Err(Code::Unverifiable),
            Some(Ok(p)) => {
                if !starts_with_components(&p, self.canon, self.fold) {
                    Err(Code::Changed)
                } else if p.as_os_str() != expected.as_os_str() {
                    Err(Code::NotExact)
                } else {
                    Ok(())
                }
            }
            None => {
                if (opened.dev, opened.ino) != (probed.dev, probed.ino) {
                    return Err(Code::Changed);
                }
                if !self.has_name(parent, name)? {
                    return Err(Code::NotExact);
                }
                Ok(())
            }
        }
    }

    pub(super) fn step_dir(&mut self, parent: &DirNode<F::Dir>, name: &OsStr) -> FResult<DirNode<F::Dir>> {
        let probed = self.probe(&parent.dir, name, Want::Dir)?;
        let dir = self.fs.open_dir_at(&parent.dir, name).map_err(|e| open_code(&e))?;
        let opened = self.fs.dir_meta(&dir).map_err(|_| Code::Io)?;
        if opened.kind != Kind::Dir {
            return Err(Code::Changed);
        }
        let final_path = self.fs.final_path_dir(&dir);
        let disk = parent.disk.join(name);
        self.verify(&parent.dir, &disk, name, &probed, &opened, final_path)?;
        Ok(DirNode { dir, disk })
    }

    pub(super) fn step_file(&mut self, parent: &DirNode<F::Dir>, name: &OsStr) -> FResult<(F::File, Meta)> {
        let probed = self.probe(&parent.dir, name, Want::File)?;
        let file = self.fs.open_file_at(&parent.dir, name).map_err(|e| open_code(&e))?;
        let opened = self.fs.file_meta(&file).map_err(|_| Code::Io)?;
        if opened.kind != Kind::File {
            return Err(Code::Invalid);
        }
        let final_path = self.fs.final_path_file(&file);
        let expected = parent.disk.join(name);
        self.verify(&parent.dir, &expected, name, &probed, &opened, final_path)?;
        Ok((file, opened))
    }

    pub(crate) fn resolve_dir(&mut self, segments: &[&str]) -> FResult<DirNode<F::Dir>> {
        let mut cur = self.root()?;
        for segment in segments {
            cur = self.step_dir(&cur, OsStr::new(segment))?;
        }
        Ok(cur)
    }

    pub(crate) fn resolve_file(&mut self, segments: &[&str]) -> FResult<(F::File, Meta)> {
        let (last, parents) = segments.split_last().ok_or(Code::Invalid)?;
        let dir = self.resolve_dir(parents)?;
        self.step_file(&dir, OsStr::new(last))
    }

    /// Ancestor mode, for a path that may not exist yet: descends while each
    /// segment exists (each proved like any other), and stops at the first one
    /// that does not. A segment that exists under another spelling is
    /// `not-exact`; an existing file in the middle of the path is `invalid`.
    pub(crate) fn resolve_ancestor(&mut self, segments: &[&str]) -> FResult<Ancestor<F::Dir>> {
        let mut cur = self.root()?;
        for (i, segment) in segments.iter().enumerate() {
            let name = OsStr::new(segment);
            match self.probe(&cur.dir, name, Want::Any) {
                Err(Code::NotFound) => {
                    return Ok(Ancestor { dir: cur.dir, disk: cur.disk, resolved: i });
                }
                Err(e) => return Err(e),
                Ok(meta) if meta.kind == Kind::Dir => {
                    cur = self.step_dir(&cur, name)?;
                }
                Ok(_) if i + 1 == segments.len() => {
                    self.step_file(&cur, name)?;
                    return Ok(Ancestor { dir: cur.dir, disk: cur.disk, resolved: segments.len() });
                }
                Ok(_) => return Err(Code::Invalid),
            }
        }
        Ok(Ancestor { dir: cur.dir, disk: cur.disk, resolved: segments.len() })
    }

    /// Entries of a verified directory, sorted by name. Where the OS names final
    /// paths, the directory's final path is proved again after the enumeration;
    /// elsewhere its identity must not have changed.
    fn list_verified(&self, node: &DirNode<F::Dir>) -> FResult<Vec<(OsString, Meta)>> {
        let before = self.fs.dir_meta(&node.dir).map_err(|_| Code::Io)?;
        let mut entries = self.fs.list(&node.dir).map_err(|_| Code::Io)?;
        match self.fs.final_path_dir(&node.dir) {
            Some(Ok(p)) => {
                if p.as_os_str() != node.disk.as_os_str() {
                    return Err(Code::Changed);
                }
            }
            Some(Err(_)) => return Err(Code::Unverifiable),
            None => {
                let after = self.fs.dir_meta(&node.dir).map_err(|_| Code::Io)?;
                if (after.dev, after.ino) != (before.dev, before.ino) {
                    return Err(Code::Changed);
                }
            }
        }
        entries.sort_by(|a, b| a.0.cmp(&b.0));
        Ok(entries)
    }
}

fn read_chunks<F: FolderFs>(
    fs: &F,
    file: &mut F::File,
    mut sink: impl FnMut(&[u8]) -> Result<(), Code>,
) -> Result<(), Code> {
    let mut buf = vec![0u8; READ_CHUNK];
    loop {
        let n = fs.read_into(file, &mut buf).map_err(|_| Code::Io)?;
        if n == 0 {
            return Ok(());
        }
        sink(&buf[..n])?;
    }
}

/// At most `max` bytes; one more byte answers `too-large`.
pub(crate) fn read_limited<F: FolderFs>(fs: &F, file: &mut F::File, hint: u64, max: u64) -> Result<Vec<u8>, Code> {
    if hint > max {
        return Err(Code::TooLarge);
    }
    let mut out: Vec<u8> = Vec::with_capacity(hint.min(max) as usize);
    read_chunks(fs, file, |chunk| {
        if out.len() as u64 + chunk.len() as u64 > max {
            return Err(Code::TooLarge);
        }
        out.extend_from_slice(chunk);
        Ok(())
    })?;
    Ok(out)
}

fn hex(bytes: &[u8]) -> String {
    const DIGITS: &[u8; 16] = b"0123456789abcdef";
    let mut out = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        out.push(DIGITS[(byte >> 4) as usize] as char);
        out.push(DIGITS[(byte & 0x0f) as usize] as char);
    }
    out
}

pub(crate) fn sha256_hex(bytes: &[u8]) -> String {
    hex(Sha256::digest(bytes).as_slice())
}

// ---------------------------------------------------------------------------
// list
// ---------------------------------------------------------------------------

#[derive(Debug, PartialEq, Serialize)]
pub(crate) struct ListEntry {
    pub(crate) name: String,
    pub(crate) kind: &'static str,
    pub(crate) size: u64,
    #[serde(skip_serializing_if = "is_false")]
    pub(crate) link: bool,
    #[serde(skip_serializing_if = "is_false")]
    pub(crate) unaddressable: bool,
    #[serde(skip_serializing_if = "is_false")]
    pub(crate) large: bool,
}

#[derive(Debug, PartialEq, Serialize)]
pub(crate) struct ListReply {
    pub(crate) entries: Vec<ListEntry>,
    pub(crate) truncated: bool,
}

/// `list_fenced` over a root with no sync folder below it.
#[cfg(test)]
pub(crate) fn list<F: FolderFs>(fs: &F, canon: &Path, dir: &str, cap: usize, fold: bool) -> FResult<ListReply> {
    list_fenced(fs, canon, dir, cap, fold, &Fence::Open)
}

/// A `dir` the fence covers is `sync-folder`, and a covered child is left out of the
/// listing; both are judged on the requested names before the resolver opens anything.
pub(crate) fn list_fenced<F: FolderFs>(
    fs: &F,
    canon: &Path,
    dir: &str,
    cap: usize,
    fold: bool,
    fence: &Fence,
) -> FResult<ListReply> {
    if cap == 0 || cap > MAX_LIST_CAP {
        return Err(Code::Invalid);
    }
    let segments = grammar::parse_dir(dir)?;
    if floor::dir_listing_floor(&segments) {
        return Err(Code::Floor);
    }
    if fence.covers(&segments, fold) {
        return Err(Code::SyncFolder);
    }
    let mut session = Session::new(fs, canon, fold, Code::Unverifiable);
    let node = session.resolve_dir(&segments)?;
    let entries = session.list_verified(&node)?;
    let mut reply = ListReply { entries: Vec::new(), truncated: false };
    for (name, meta) in entries {
        let Some(text) = name.to_str() else {
            // A name that is not text cannot be asked for again, but the floor still
            // applies to it: the replacement character keeps every ASCII floor pattern.
            let lossy = name.to_string_lossy();
            let mut child = segments.clone();
            child.push(&lossy);
            // The fence names text only, so a name that is not text is never covered.
            if floor::read_floor(&child) {
                continue;
            }
            if let Some(entry) = list_entry(&name, lossy.clone().into_owned(), &meta, true) {
                if !push_capped(&mut reply, entry, cap) {
                    break;
                }
            }
            continue;
        };
        if is_write_temp(text) {
            continue;
        }
        let mut child = segments.clone();
        child.push(text);
        if floor::read_floor(&child) || fence.covers(&child, fold) {
            continue;
        }
        // A name the grammar refuses cannot be asked for again either.
        if let Some(entry) = list_entry(&name, text.to_owned(), &meta, !grammar::valid_segment(text)) {
            if !push_capped(&mut reply, entry, cap) {
                break;
            }
        }
    }
    Ok(reply)
}

fn push_capped(reply: &mut ListReply, entry: ListEntry, cap: usize) -> bool {
    if reply.entries.len() >= cap {
        reply.truncated = true;
        return false;
    }
    reply.entries.push(entry);
    true
}

fn list_entry(_raw: &OsStr, name: String, meta: &Meta, unaddressable: bool) -> Option<ListEntry> {
    let (kind, size, link) = match meta.kind {
        Kind::File => ("file", meta.len, false),
        Kind::Dir => ("dir", 0, false),
        Kind::Link => ("file", 0, true),
        Kind::Other => return None,
    };
    Some(ListEntry { name, kind, size, link, unaddressable, large: kind == "file" && !link && size > LARGE_BYTES })
}

// ---------------------------------------------------------------------------
// walk
// ---------------------------------------------------------------------------

#[derive(Clone, Copy, Debug)]
pub(crate) struct WalkCaps {
    pub(crate) max_files: usize,
    pub(crate) max_bytes: u64,
    pub(crate) ms: u64,
}

#[derive(Debug, PartialEq, Serialize)]
pub(crate) struct WalkFile {
    pub(crate) rel: String,
    pub(crate) size: u64,
    #[serde(skip_serializing_if = "is_false")]
    pub(crate) large: bool,
}

#[derive(Debug, PartialEq, Serialize)]
pub(crate) struct WalkReply {
    pub(crate) files: Vec<WalkFile>,
    pub(crate) truncated: bool,
}

struct WalkState<'a> {
    caps: WalkCaps,
    deadline: Instant,
    files: Vec<WalkFile>,
    bytes: u64,
    truncated: bool,
    fence: &'a Fence,
    fold: bool,
}

/// `walk_fenced` over a root with no sync folder below it.
#[cfg(test)]
pub(crate) fn walk<F: FolderFs>(fs: &F, canon: &Path, prefix: &str, caps: WalkCaps, fold: bool) -> FResult<WalkReply> {
    walk_fenced(fs, canon, prefix, caps, fold, &Fence::Open)
}

/// A prefix the fence covers is `sync-folder`; a covered entry is never entered or
/// listed.
pub(crate) fn walk_fenced<F: FolderFs>(
    fs: &F,
    canon: &Path,
    prefix: &str,
    caps: WalkCaps,
    fold: bool,
    fence: &Fence,
) -> FResult<WalkReply> {
    if caps.max_files > WALK_MAX_FILES || caps.max_bytes > WALK_MAX_BYTES || caps.ms > WALK_MAX_MS {
        return Err(Code::Invalid);
    }
    let segments = grammar::parse_dir(prefix)?;
    if floor::dir_listing_floor(&segments) {
        return Err(Code::Floor);
    }
    if fence.covers(&segments, fold) {
        return Err(Code::SyncFolder);
    }
    let mut session = Session::new(fs, canon, fold, Code::Unverifiable);
    let node = session.resolve_dir(&segments)?;
    let mut state = WalkState {
        caps,
        deadline: Instant::now() + Duration::from_millis(caps.ms),
        files: Vec::new(),
        bytes: 0,
        truncated: false,
        fence,
        fold,
    };
    let mut rel: Vec<String> = segments.iter().map(|s| (*s).to_owned()).collect();
    walk_dir(&mut session, &node, &mut rel, &mut state)?;
    Ok(WalkReply { files: state.files, truncated: state.truncated })
}

fn walk_dir<F: FolderFs>(
    session: &mut Session<'_, F>,
    node: &DirNode<F::Dir>,
    rel: &mut Vec<String>,
    state: &mut WalkState<'_>,
) -> FResult<()> {
    let entries = session.list_verified(node)?;
    for (name, meta) in entries {
        if state.truncated {
            return Ok(());
        }
        if Instant::now() >= state.deadline {
            state.truncated = true;
            return Ok(());
        }
        let Some(text) = name.to_str() else {
            continue;
        };
        if is_write_temp(text) || !grammar::valid_segment(text) {
            continue;
        }
        rel.push(text.to_owned());
        let result = walk_entry(session, node, &name, &meta, rel, state);
        rel.pop();
        result?;
    }
    Ok(())
}

fn walk_entry<F: FolderFs>(
    session: &mut Session<'_, F>,
    node: &DirNode<F::Dir>,
    name: &OsStr,
    meta: &Meta,
    rel: &mut Vec<String>,
    state: &mut WalkState<'_>,
) -> FResult<()> {
    let segments: Vec<&str> = rel.iter().map(String::as_str).collect();
    if floor::read_floor(&segments) || state.fence.covers(&segments, state.fold) {
        return Ok(());
    }
    match meta.kind {
        Kind::Link | Kind::Other => Ok(()),
        Kind::File => {
            if state.files.len() >= state.caps.max_files || state.bytes + meta.len > state.caps.max_bytes {
                state.truncated = true;
                return Ok(());
            }
            state.bytes += meta.len;
            state.files.push(WalkFile {
                rel: rel.join("/"),
                size: meta.len,
                large: meta.len > LARGE_BYTES,
            });
            Ok(())
        }
        Kind::Dir => {
            let key = floor::fold_key(name.to_str().unwrap_or(""));
            if key == ".git" || key == "node_modules" || segments.len() >= grammar::MAX_DEPTH {
                return Ok(());
            }
            match session.step_dir(node, name) {
                Ok(child) => walk_dir(session, &child, rel, state),
                Err(e @ (Code::Changed | Code::Unverifiable | Code::RootMissing)) => Err(e),
                // A directory that vanished or cannot be opened is left out.
                Err(_) => Ok(()),
            }
        }
    }
}

// ---------------------------------------------------------------------------
// read_many and its frame
// ---------------------------------------------------------------------------

#[derive(Clone, Copy, Debug)]
pub(crate) struct ReadBudget {
    pub(crate) per_file: u64,
    pub(crate) total: u64,
}

#[derive(Debug, PartialEq)]
pub(crate) enum Outcome {
    Bytes { size: u64, sha256: String, offset: u64 },
    Failed(Code),
}

#[derive(Debug, PartialEq)]
pub(crate) struct ReadEntry {
    /// The path actually opened; the page refuses a reply that names another.
    pub(crate) rel: String,
    pub(crate) outcome: Outcome,
}

#[derive(Debug, PartialEq)]
pub(crate) struct ReadMany {
    pub(crate) files: Vec<ReadEntry>,
    pub(crate) bytes: Vec<u8>,
    pub(crate) truncated: bool,
}

/// `read_many_fenced` over a root with no sync folder below it.
#[cfg(test)]
pub(crate) fn read_many<F: FolderFs>(
    fs: &F,
    canon: &Path,
    rels: &[String],
    budget: ReadBudget,
    fold: bool,
) -> FResult<ReadMany> {
    read_many_fenced(fs, canon, rels, budget, fold, &Fence::Open)
}

/// A rel the fence covers answers `sync-folder` for that entry alone.
pub(crate) fn read_many_fenced<F: FolderFs>(
    fs: &F,
    canon: &Path,
    rels: &[String],
    budget: ReadBudget,
    fold: bool,
    fence: &Fence,
) -> FResult<ReadMany> {
    if rels.len() > MAX_RELS || budget.per_file > PER_FILE_MAX || budget.total > TOTAL_MAX {
        return Err(Code::Invalid);
    }
    let mut session = Session::new(fs, canon, fold, Code::Unverifiable);
    let mut reply = ReadMany { files: Vec::with_capacity(rels.len()), bytes: Vec::new(), truncated: false };
    for rel in rels {
        let outcome = if reply.truncated {
            Outcome::Failed(Code::TooLarge)
        } else {
            let remaining = budget.total - reply.bytes.len() as u64;
            match read_one(&mut session, rel, budget.per_file, remaining, fence) {
                Ok(Some(bytes)) => {
                    let offset = reply.bytes.len() as u64;
                    let outcome = Outcome::Bytes { size: bytes.len() as u64, sha256: sha256_hex(&bytes), offset };
                    reply.bytes.extend_from_slice(&bytes);
                    outcome
                }
                // The total ran out: this and every later file answer too-large.
                Ok(None) => {
                    reply.truncated = true;
                    Outcome::Failed(Code::TooLarge)
                }
                Err(Code::RootMissing) => return Err(Code::RootMissing),
                Err(code) => Outcome::Failed(code),
            }
        };
        reply.files.push(ReadEntry { rel: rel.clone(), outcome });
    }
    Ok(reply)
}

/// `Ok(None)`: the file is within `per_file` but not within what remains of the
/// total.
fn read_one<F: FolderFs>(
    session: &mut Session<'_, F>,
    rel: &str,
    per_file: u64,
    remaining: u64,
    fence: &Fence,
) -> FResult<Option<Vec<u8>>> {
    let segments = grammar::parse_rel(rel)?;
    if floor::read_floor(&segments) {
        return Err(Code::Floor);
    }
    if fence.covers(&segments, session.fold) {
        return Err(Code::SyncFolder);
    }
    let (mut file, meta) = session.resolve_file(&segments)?;
    if meta.len > per_file {
        return Err(Code::TooLarge);
    }
    if meta.len > remaining {
        return Ok(None);
    }
    let bytes = read_limited(session.fs, &mut file, meta.len, per_file)?;
    if bytes.len() as u64 > remaining {
        return Ok(None);
    }
    Ok(Some(bytes))
}

#[derive(Serialize)]
struct FrameEntry<'a> {
    rel: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    code: Option<&'static str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    size: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    sha256: Option<&'a str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    offset: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    len: Option<u64>,
}

#[derive(Serialize)]
struct FrameHeader<'a> {
    v: u8,
    files: Vec<FrameEntry<'a>>,
    truncated: bool,
}

/// `[u32 LE header length][UTF-8 JSON header][byte section]`. One header entry
/// per requested rel, in request order; `offset` is relative to the byte section
/// and `len == size`.
pub(crate) fn encode_frame(reply: &ReadMany) -> Vec<u8> {
    let files = reply
        .files
        .iter()
        .map(|entry| match &entry.outcome {
            Outcome::Bytes { size, sha256, offset } => FrameEntry {
                rel: &entry.rel,
                code: None,
                size: Some(*size),
                sha256: Some(sha256),
                offset: Some(*offset),
                len: Some(*size),
            },
            Outcome::Failed(code) => FrameEntry {
                rel: &entry.rel,
                code: Some(code.as_str()),
                size: None,
                sha256: None,
                offset: None,
                len: None,
            },
        })
        .collect();
    let header = FrameHeader { v: FRAME_VERSION, files, truncated: reply.truncated };
    let json = serde_json::to_vec(&header).unwrap_or_default();
    let mut frame = Vec::with_capacity(4 + json.len() + reply.bytes.len());
    frame.extend_from_slice(&(json.len() as u32).to_le_bytes());
    frame.extend_from_slice(&json);
    frame.extend_from_slice(&reply.bytes);
    frame
}

// ---------------------------------------------------------------------------
// hash
// ---------------------------------------------------------------------------

#[derive(Debug, PartialEq, Serialize)]
pub(crate) struct HashReply {
    pub(crate) hash: String,
    pub(crate) size: u64,
    /// The Unix permission bits (`perm & 0o777`); `None` where the OS has none.
    pub(crate) mode: Option<u32>,
}

/// Streams an open file in 64 KiB chunks to its sha256 hex and its length.
pub(crate) fn hash_stream<F: FolderFs>(fs: &F, file: &mut F::File) -> FResult<(String, u64)> {
    let mut hasher = Sha256::new();
    let mut size = 0u64;
    read_chunks(fs, file, |chunk| {
        hasher.update(chunk);
        size += chunk.len() as u64;
        Ok(())
    })?;
    Ok((hex(hasher.finalize().as_slice()), size))
}

/// `hash_fenced` over a root with no sync folder below it.
#[cfg(test)]
pub(crate) fn hash<F: FolderFs>(fs: &F, canon: &Path, rel: &str, fold: bool) -> FResult<HashReply> {
    hash_fenced(fs, canon, rel, fold, &Fence::Open)
}

/// Streams the file in 64 KiB chunks; there is no size bound. A rel the fence covers
/// is `sync-folder`.
pub(crate) fn hash_fenced<F: FolderFs>(fs: &F, canon: &Path, rel: &str, fold: bool, fence: &Fence) -> FResult<HashReply> {
    let segments = grammar::parse_rel(rel)?;
    if floor::read_floor(&segments) {
        return Err(Code::Floor);
    }
    if fence.covers(&segments, fold) {
        return Err(Code::SyncFolder);
    }
    let mut session = Session::new(fs, canon, fold, Code::Unverifiable);
    let (mut file, meta) = session.resolve_file(&segments)?;
    let (hash, size) = hash_stream(fs, &mut file)?;
    Ok(HashReply { hash, size, mode: meta.perm.map(|perm| perm & 0o777) })
}
