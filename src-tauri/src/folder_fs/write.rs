//! The write half of the folder commands (#1269, T6-3a): write, move, delete and
//! remove_temp over `FolderWriteFs`, so the fake exercises every step order on any
//! host.
//!
//! Order inside a command, after the platform gate, the token grammar and the write
//! record (which `commands` runs): the allow set and the root check; the remaining
//! argument checks (`invalid`); the floor; the body budget (`too-large`); the
//! existing-target precheck; then the command's own steps. Everything up to the
//! precheck makes no `FolderFs` call below the root.
//!
//! A commit is the one rename (or, for a create without a no-replace rename, the
//! one link) that makes the target name hold the new content; once it returns Ok
//! the command answers success whatever the later flushes do. No handle of this
//! call (precheck, hash or temp) is open at the commit call.

use std::ffi::OsStr;
use std::io;
use std::path::Path;

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use super::arming::ArmingFs;
use super::commands::{addr_of, Addr, Ctx};
use super::grants::{Need, Right};
use super::runnable::runnable_name;
use super::sync_fence::Fence;
use super::walk::{self, Ancestor, DirNode, Session, Want};
use super::write_record::{Fingerprint, WriteReply};
use super::{floor, grammar, is_link_refused, mark_of, Code, FResult, FolderWriteFs, Kind, OsMark};
use crate::durable_write::FileOps;

/// The body budget: the same bound as one file of a read.
pub(crate) const WRITE_MAX: u64 = walk::PER_FILE_MAX;

/// Windows `FILE_ATTRIBUTE_READONLY`.
const ATTR_READONLY: u32 = 0x1;

/// The arguments of `folder_write`, carried in one header next to the raw body.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct WriteArgs {
    /// Exactly one of `root` and `handle` is present; a call that carries only
    /// `root` serializes exactly as it did before handles existed.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) root: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) handle: Option<String>,
    pub(crate) rel: String,
    pub(crate) expect_pre_hash: String,
    pub(crate) tmp: String,
    /// The body length in bytes; a mismatch is a dropped or cut body.
    pub(crate) size: u64,
    #[serde(default)]
    pub(crate) mode: Option<i64>,
    /// An automatic create: a create by handle that spends one count of the grant's
    /// per-run allowance instead of needing a card. Absent from the serialization when
    /// false, so a call without it fingerprints as before.
    #[serde(default, skip_serializing_if = "is_false")]
    pub(crate) auto: bool,
}

fn is_false(value: &bool) -> bool {
    !*value
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct MoveArgs {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) root: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) handle: Option<String>,
    pub(crate) from: String,
    pub(crate) to: String,
    pub(crate) expect_pre_hash: String,
    pub(crate) token: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct DeleteArgs {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) root: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) handle: Option<String>,
    pub(crate) rel: String,
    pub(crate) expect_pre_hash: String,
    pub(crate) token: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct RemoveTempArgs {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) root: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) handle: Option<String>,
    pub(crate) dir: String,
    pub(crate) tmp: String,
    pub(crate) token: String,
}

/// The per-call token a write record keys on.
pub(crate) trait Tokened {
    fn token(&self) -> &str;
}

impl Tokened for WriteArgs {
    fn token(&self) -> &str {
        tmp_digits(&self.tmp).unwrap_or("")
    }
}

impl Tokened for MoveArgs {
    fn token(&self) -> &str {
        &self.token
    }
}

impl Tokened for DeleteArgs {
    fn token(&self) -> &str {
        &self.token
    }
}

impl Tokened for RemoveTempArgs {
    fn token(&self) -> &str {
        &self.token
    }
}

/// How a call names its folder: `(root, handle)`, exactly one of them present.
pub(crate) trait Addressed {
    fn addr(&self) -> (Option<&str>, Option<&str>);
}

impl Addressed for WriteArgs {
    fn addr(&self) -> (Option<&str>, Option<&str>) {
        (self.root.as_deref(), self.handle.as_deref())
    }
}

impl Addressed for MoveArgs {
    fn addr(&self) -> (Option<&str>, Option<&str>) {
        (self.root.as_deref(), self.handle.as_deref())
    }
}

impl Addressed for DeleteArgs {
    fn addr(&self) -> (Option<&str>, Option<&str>) {
        (self.root.as_deref(), self.handle.as_deref())
    }
}

impl Addressed for RemoveTempArgs {
    fn addr(&self) -> (Option<&str>, Option<&str>) {
        (self.root.as_deref(), self.handle.as_deref())
    }
}

fn lower_hex(text: &str, len: usize) -> bool {
    text.len() == len && text.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

/// `^[0-9a-f]{16}$`.
pub(crate) fn valid_token(token: &str) -> bool {
    lower_hex(token, 16)
}

/// The 16 hex digits of a write temp name `^\.rt-[0-9a-f]{16}\.tmp$`.
pub(crate) fn tmp_digits(tmp: &str) -> Option<&str> {
    let digits = tmp.strip_prefix(".rt-")?.strip_suffix(".tmp")?;
    valid_token(digits).then_some(digits)
}

/// 64 lower-case hex digits.
pub(crate) fn is_hash(text: &str) -> bool {
    lower_hex(text, 64)
}

/// The fingerprint of one call: sha256 over the command name, the serialized
/// arguments (field order is fixed by the struct) and the body bytes.
pub(crate) fn fingerprint<A: Serialize>(op: &str, args: &A, body: &[u8]) -> Fingerprint {
    let json = serde_json::to_vec(args).unwrap_or_default();
    let mut hasher = Sha256::new();
    hasher.update(op.as_bytes());
    hasher.update([0u8]);
    hasher.update(&json);
    hasher.update([0u8]);
    hasher.update(body);
    let mut out = [0u8; 32];
    out.copy_from_slice(hasher.finalize().as_slice());
    out
}

pub(crate) fn changed_if_missing(code: Code) -> Code {
    if code == Code::NotFound {
        Code::Changed
    } else {
        code
    }
}

/// What a commit call's error means: a held file is `in-use`, anything else `io`.
fn commit_code(error: &io::Error) -> Code {
    if mark_of(error) == Some(OsMark::InUse) {
        Code::InUse
    } else {
        Code::Io
    }
}

/// What the precheck read from the target's own handle.
struct Pre {
    perm: Option<u32>,
}

/// The existing-target precheck of replace, delete and the move source. It returns
/// values only and drops every handle it opened before returning. The read-only
/// refusal reads the target's own attribute or mode, never a directory's, and only
/// where the caller asks (a move source is never refused as read-only). On Windows
/// the open asks for delete access with a share mode that denies write, so a writer
/// that holds the file is `in-use` before any temp exists.
fn pre<F: FolderWriteFs>(
    fs: &F,
    session: &mut Session<'_, F>,
    parent: &DirNode<F::Dir>,
    leaf: &OsStr,
    check_read_only: bool,
) -> FResult<Pre> {
    let probed = session.probe(&parent.dir, leaf, Want::File).map_err(changed_if_missing)?;
    let opened = match fs.open_for_delete(&parent.dir, leaf) {
        Some(Err(e)) => {
            return Err(if mark_of(&e) == Some(OsMark::InUse) {
                Code::InUse
            } else if is_link_refused(&e) {
                Code::Link
            } else if e.kind() == io::ErrorKind::NotFound {
                Code::Changed
            } else {
                Code::Io
            });
        }
        Some(Ok(file)) => {
            let opened = fs.file_meta(&file).map_err(|_| Code::Io)?;
            if opened.kind != Kind::File {
                return Err(Code::Invalid);
            }
            let final_path = fs.final_path_file(&file);
            let expected = parent.disk.join(leaf);
            session.verify(&parent.dir, &expected, leaf, &probed, &opened, final_path)?;
            opened
        }
        None => session.step_file(parent, leaf).map_err(changed_if_missing)?.1,
    };
    if check_read_only && (opened.attrs & ATTR_READONLY != 0 || opened.perm.map_or(false, |perm| perm & 0o200 == 0)) {
        return Err(Code::ReadOnly);
    }
    Ok(Pre { perm: opened.perm })
}

/// A fresh verified open of `leaf` whose streamed sha256 must equal `expect`; the
/// handle is closed before this returns.
fn fresh_hash<F: FolderWriteFs>(
    fs: &F,
    session: &mut Session<'_, F>,
    parent: &DirNode<F::Dir>,
    leaf: &OsStr,
    expect: &str,
) -> FResult<()> {
    let (mut file, _) = session.step_file(parent, leaf).map_err(changed_if_missing)?;
    let (hash, _) = walk::hash_stream(fs, &mut file)?;
    drop(file);
    if hash == expect {
        Ok(())
    } else {
        Err(Code::Changed)
    }
}

/// Creates the temp, proves where it really is, writes, sets the exact mode, syncs
/// and closes it. Every failure after the temp exists unlinks this call's temp; a
/// name that already existed at `tmp` is `io` and is never removed.
fn stage<F: FolderWriteFs>(
    fs: &F,
    parent: &DirNode<F::Dir>,
    tmp: &OsStr,
    create_mode: u32,
    set_mode: Option<u32>,
    body: &[u8],
) -> FResult<()> {
    let mut temp = fs.create_temp(&parent.dir, tmp, create_mode).map_err(|_| Code::Io)?;
    let staged = fill(fs, parent, tmp, &mut temp, set_mode, body);
    drop(temp);
    cleanup_on_err(fs, parent, tmp, staged)
}

fn fill<F: FolderWriteFs>(
    fs: &F,
    parent: &DirNode<F::Dir>,
    tmp: &OsStr,
    temp: &mut F::Temp,
    set_mode: Option<u32>,
    body: &[u8],
) -> FResult<()> {
    if let Some(found) = fs.final_path_temp(temp) {
        match found {
            Ok(path) if path.as_os_str() == parent.disk.join(tmp).as_os_str() => {}
            Ok(_) => return Err(Code::Changed),
            Err(_) => return Err(Code::Unverifiable),
        }
    }
    fs.write_temp(temp, body).map_err(|_| Code::Io)?;
    if let Some(bits) = set_mode {
        fs.set_mode(temp, bits & 0o777).map_err(|_| Code::Io)?;
    }
    fs.sync_temp(temp).map_err(|_| Code::Io)
}

/// On an error, unlinks this call's temp (best effort) and passes the first code on.
fn cleanup_on_err<F: FolderWriteFs, T>(fs: &F, parent: &DirNode<F::Dir>, tmp: &OsStr, result: FResult<T>) -> FResult<T> {
    if result.is_err() {
        let _ = fs.unlink_at(&parent.dir, tmp);
    }
    result
}

/// Creates the missing levels of a path below the deepest existing directory,
/// verifying each one. Returns the final parent and every directory whose entry
/// list changed above it. Created directories stay.
fn make_levels<F: FolderWriteFs>(
    fs: &F,
    session: &mut Session<'_, F>,
    ancestor: Ancestor<F::Dir>,
    segments: &[&str],
) -> FResult<(DirNode<F::Dir>, Vec<DirNode<F::Dir>>)> {
    let resolved = ancestor.resolved;
    let mut cur = DirNode { dir: ancestor.dir, disk: ancestor.disk };
    let mut upper = Vec::new();
    for segment in &segments[resolved..segments.len() - 1] {
        let name = OsStr::new(segment);
        match fs.mkdir_at(&cur.dir, name) {
            Ok(()) => {}
            Err(e) if e.kind() == io::ErrorKind::AlreadyExists => return Err(Code::Changed),
            Err(_) => return Err(Code::Io),
        }
        session.forget_listing(&cur.dir);
        let next = session.step_dir(&cur, name).map_err(changed_if_missing)?;
        upper.push(std::mem::replace(&mut cur, next));
    }
    Ok((cur, upper))
}

/// Flushes every directory; one failure makes the whole answer `false`.
fn flush_all<F: FolderWriteFs>(fs: &F, dirs: &[&DirNode<F::Dir>]) -> bool {
    let mut flushed = true;
    for dir in dirs {
        flushed &= fs.sync_dir(&dir.dir).is_ok();
    }
    flushed
}

pub(crate) fn file_leaf<'a>(segments: &[&'a str]) -> FResult<&'a str> {
    let leaf = *segments.last().ok_or(Code::Invalid)?;
    if walk::is_write_temp(leaf) {
        return Err(Code::Invalid);
    }
    Ok(leaf)
}

/// The pure refusals of an automatic create, run before step 4 so a refused call spends
/// no count and makes no `FolderFs` call: a root address, a replace, a `mode`, a bad
/// path and a runnable name are `invalid` (or the grammar's own code).
fn auto_precheck(addr: &Addr<'_>, args: &WriteArgs) -> FResult<()> {
    if matches!(addr, Addr::Root(_)) || args.expect_pre_hash != "absent" || args.mode.is_some() {
        return Err(Code::Invalid);
    }
    let segments = grammar::parse_rel(&args.rel)?;
    if runnable_name(file_leaf(&segments)?) {
        return Err(Code::Invalid);
    }
    Ok(())
}

impl<F: FolderWriteFs, O: FileOps> Ctx<'_, F, O> {
    /// `folder_write`: a replace when `expect_pre_hash` is a hash, a create when it
    /// is `"absent"`.
    pub(crate) fn write(&self, args: &WriteArgs, body: &[u8]) -> FResult<WriteReply> {
        let (root, handle) = args.addr();
        let right = if args.expect_pre_hash == "absent" { Right::Create } else { Right::Modify };
        let addr = addr_of(root, handle)?;
        let need = if args.auto {
            auto_precheck(&addr, args)?;
            Need::AutoCreate
        } else {
            Need::Budgeted(right)
        };
        let mut target = self.address(&addr, need, Some(args.token()))?;
        let Some(arm) = target.arm.as_mut() else {
            return self.write_in(&target.canon, &target.fence, args, body);
        };
        let result = {
            let fs = ArmingFs::new(self.fs, arm.flag());
            self.sibling(&fs).write_in(&target.canon, &target.fence, args, body)
        };
        arm.finish(result.is_ok());
        result
    }

    fn write_in(&self, canon: &Path, fence: &Fence, args: &WriteArgs, body: &[u8]) -> FResult<WriteReply> {
        let create = args.expect_pre_hash == "absent";
        if !create && !is_hash(&args.expect_pre_hash) {
            return Err(Code::Invalid);
        }
        let mode = match args.mode {
            None => None,
            Some(_) if !create => return Err(Code::Invalid),
            Some(mode) if (0..=0o777).contains(&mode) => Some(mode as u32),
            Some(_) => return Err(Code::Invalid),
        };
        if tmp_digits(&args.tmp).is_none() {
            return Err(Code::Invalid);
        }
        let segments = grammar::parse_rel(&args.rel)?;
        let leaf = file_leaf(&segments)?;
        if floor::write_floor(&segments) {
            return Err(Code::Floor);
        }
        if fence.covers(&segments, self.policy.fold) {
            return Err(Code::SyncFolder);
        }
        if body.len() as u64 > WRITE_MAX {
            return Err(Code::TooLarge);
        }
        let tmp = OsStr::new(&args.tmp);
        let mut session = Session::new(self.fs, canon, self.policy.fold, Code::Unverifiable);
        if create {
            self.create(&mut session, &segments, leaf, tmp, mode, body)
        } else {
            self.replace(&mut session, &segments, leaf, tmp, &args.expect_pre_hash, body)
        }
    }

    fn replace(
        &self,
        session: &mut Session<'_, F>,
        segments: &[&str],
        leaf: &str,
        tmp: &OsStr,
        expect: &str,
        body: &[u8],
    ) -> FResult<WriteReply> {
        let leaf = OsStr::new(leaf);
        let parent = session.resolve_dir(&segments[..segments.len() - 1]).map_err(changed_if_missing)?;
        let found = pre(self.fs, session, &parent, leaf, true)?;
        let exact = found.perm.map(|perm| perm & 0o777);
        stage(self.fs, &parent, tmp, exact.unwrap_or(0o666), exact, body)?;
        let committed = fresh_hash(self.fs, session, &parent, leaf, expect)
            .and_then(|()| self.fs.rename_replace(&parent.dir, tmp, leaf).map_err(|e| commit_code(&e)));
        cleanup_on_err(self.fs, &parent, tmp, committed)?;
        Ok(WriteReply::Flushed { flushed: flush_all(self.fs, &[&parent]) })
    }

    fn create(
        &self,
        session: &mut Session<'_, F>,
        segments: &[&str],
        leaf: &str,
        tmp: &OsStr,
        mode: Option<u32>,
        body: &[u8],
    ) -> FResult<WriteReply> {
        let leaf = OsStr::new(leaf);
        let ancestor = session.resolve_ancestor(segments).map_err(changed_if_missing)?;
        if ancestor.resolved == segments.len() {
            return Err(Code::Changed);
        }
        let (parent, upper) = make_levels(self.fs, session, ancestor, segments)?;
        stage(self.fs, &parent, tmp, mode.unwrap_or(0o666), mode, body)?;
        let committed = self.commit_create(&parent, tmp, leaf);
        cleanup_on_err(self.fs, &parent, tmp, committed)?;
        let mut dirs: Vec<&DirNode<F::Dir>> = upper.iter().collect();
        dirs.push(&parent);
        Ok(WriteReply::Flushed { flushed: flush_all(self.fs, &dirs) })
    }

    /// The target must still be absent; the commit never replaces. Without a
    /// no-replace rename it falls back to a hard link of this call's own temp.
    fn commit_create(&self, parent: &DirNode<F::Dir>, tmp: &OsStr, leaf: &OsStr) -> FResult<()> {
        match self.fs.lstat_at(&parent.dir, leaf) {
            Ok(_) => return Err(Code::Changed),
            Err(e) if e.kind() == io::ErrorKind::NotFound => {}
            Err(_) => return Err(Code::Io),
        }
        let error = match self.fs.rename_noreplace(&parent.dir, tmp, &parent.dir, leaf) {
            Ok(()) => return Ok(()),
            Err(error) => error,
        };
        match mark_of(&error) {
            Some(OsMark::Exists) => Err(Code::Changed),
            Some(OsMark::InUse) => Err(Code::InUse),
            Some(OsMark::NoReplaceUnsupported) => match self.fs.link_at(&parent.dir, tmp, leaf) {
                Ok(()) => {
                    // The link is the commit; a temp that stays is hidden by list and walk.
                    let _ = self.fs.unlink_at(&parent.dir, tmp);
                    Ok(())
                }
                Err(e) => match mark_of(&e) {
                    Some(OsMark::Exists) => Err(Code::Changed),
                    Some(OsMark::LinkUnsupported) => Err(Code::UnsupportedFs),
                    _ => Err(Code::Io),
                },
            },
            _ => Err(Code::Io),
        }
    }

    /// `folder_move`: never replaces and has no link fallback.
    pub(crate) fn mv(&self, args: &MoveArgs) -> FResult<WriteReply> {
        let (root, handle) = args.addr();
        let mut target = self.address(&addr_of(root, handle)?, Need::Budgeted(Right::Move), Some(args.token()))?;
        let Some(arm) = target.arm.as_mut() else {
            return self.mv_in(&target.canon, &target.fence, args);
        };
        let result = {
            let fs = ArmingFs::new(self.fs, arm.flag());
            self.sibling(&fs).mv_in(&target.canon, &target.fence, args)
        };
        arm.finish(result.is_ok());
        result
    }

    fn mv_in(&self, canon: &Path, fence: &Fence, args: &MoveArgs) -> FResult<WriteReply> {
        if !is_hash(&args.expect_pre_hash) {
            return Err(Code::Invalid);
        }
        let from = grammar::parse_rel(&args.from)?;
        let to = grammar::parse_rel(&args.to)?;
        let from_leaf = file_leaf(&from)?;
        let to_leaf = file_leaf(&to)?;
        if from == to {
            return Err(Code::Invalid);
        }
        if floor::write_floor(&from) || floor::write_floor(&to) {
            return Err(Code::Floor);
        }
        if fence.covers(&from, self.policy.fold) || fence.covers(&to, self.policy.fold) {
            return Err(Code::SyncFolder);
        }
        let (from_leaf, to_leaf) = (OsStr::new(from_leaf), OsStr::new(to_leaf));
        let mut session = Session::new(self.fs, canon, self.policy.fold, Code::Unverifiable);
        let from_parent = session.resolve_dir(&from[..from.len() - 1]).map_err(changed_if_missing)?;
        pre(self.fs, &mut session, &from_parent, from_leaf, false)?;
        let ancestor = session.resolve_ancestor(&to).map_err(changed_if_missing)?;
        if ancestor.resolved == to.len() {
            return Err(Code::Changed);
        }
        let (to_parent, upper) = make_levels(self.fs, &mut session, ancestor, &to)?;
        fresh_hash(self.fs, &mut session, &from_parent, from_leaf, &args.expect_pre_hash)?;
        match self.fs.rename_noreplace(&from_parent.dir, from_leaf, &to_parent.dir, to_leaf) {
            Ok(()) => {}
            Err(e) => {
                return Err(match mark_of(&e) {
                    Some(OsMark::Exists) => Code::Changed,
                    Some(OsMark::InUse) => Code::InUse,
                    Some(OsMark::NoReplaceUnsupported) => Code::UnsupportedFs,
                    _ => Code::Io,
                });
            }
        }
        let mut dirs: Vec<&DirNode<F::Dir>> = upper.iter().collect();
        dirs.push(&from_parent);
        dirs.push(&to_parent);
        Ok(WriteReply::Flushed { flushed: flush_all(self.fs, &dirs) })
    }

    /// `folder_delete`: a file only; a directory never gets past the precheck.
    pub(crate) fn delete(&self, args: &DeleteArgs) -> FResult<WriteReply> {
        let (root, handle) = args.addr();
        let mut target = self.address(&addr_of(root, handle)?, Need::Budgeted(Right::Delete), Some(args.token()))?;
        let Some(arm) = target.arm.as_mut() else {
            return self.delete_in(&target.canon, &target.fence, args);
        };
        let result = {
            let fs = ArmingFs::new(self.fs, arm.flag());
            self.sibling(&fs).delete_in(&target.canon, &target.fence, args)
        };
        arm.finish(result.is_ok());
        result
    }

    fn delete_in(&self, canon: &Path, fence: &Fence, args: &DeleteArgs) -> FResult<WriteReply> {
        if !is_hash(&args.expect_pre_hash) {
            return Err(Code::Invalid);
        }
        let segments = grammar::parse_rel(&args.rel)?;
        let leaf = file_leaf(&segments)?;
        if floor::write_floor(&segments) {
            return Err(Code::Floor);
        }
        if fence.covers(&segments, self.policy.fold) {
            return Err(Code::SyncFolder);
        }
        let leaf = OsStr::new(leaf);
        let mut session = Session::new(self.fs, canon, self.policy.fold, Code::Unverifiable);
        let parent = session.resolve_dir(&segments[..segments.len() - 1]).map_err(changed_if_missing)?;
        pre(self.fs, &mut session, &parent, leaf, true)?;
        fresh_hash(self.fs, &mut session, &parent, leaf, &args.expect_pre_hash)?;
        self.fs.unlink_at(&parent.dir, leaf).map_err(|e| commit_code(&e))?;
        Ok(WriteReply::Flushed { flushed: flush_all(self.fs, &[&parent]) })
    }

    /// `folder_remove_temp`: a missing temp or directory is a success, so a caller
    /// that resolves a pending write by state can call it safely.
    pub(crate) fn remove_temp(&self, args: &RemoveTempArgs) -> FResult<WriteReply> {
        let (root, handle) = args.addr();
        let target = self.address(&addr_of(root, handle)?, Need::AnyWrite, None)?;
        let canon = target.canon.as_path();
        if tmp_digits(&args.tmp).is_none() {
            return Err(Code::Invalid);
        }
        let dir = grammar::parse_dir(&args.dir)?;
        let mut whole = dir.clone();
        whole.push(&args.tmp);
        if floor::write_floor(&whole) {
            return Err(Code::Floor);
        }
        if target.fence.covers(&whole, self.policy.fold) {
            return Err(Code::SyncFolder);
        }
        let gone = Ok(WriteReply::Removed { removed: false, flushed: true });
        let tmp = OsStr::new(&args.tmp);
        let mut session = Session::new(self.fs, canon, self.policy.fold, Code::Unverifiable);
        let parent = match session.resolve_dir(&dir) {
            Ok(parent) => parent,
            Err(Code::NotFound) => return gone,
            Err(code) => return Err(code),
        };
        match self.fs.lstat_at(&parent.dir, tmp) {
            Ok(meta) => match meta.kind {
                Kind::File => {}
                Kind::Link => return Err(Code::Link),
                Kind::Dir | Kind::Other => return Err(Code::Invalid),
            },
            Err(e) if e.kind() == io::ErrorKind::NotFound => return gone,
            Err(_) => return Err(Code::Io),
        }
        match session.step_file(&parent, tmp) {
            Ok(_) => {}
            Err(Code::NotFound) => return gone,
            Err(code) => return Err(code),
        }
        match self.fs.unlink_at(&parent.dir, tmp) {
            Ok(()) => {}
            Err(e) if e.kind() == io::ErrorKind::NotFound => return gone,
            Err(e) => return Err(commit_code(&e)),
        }
        Ok(WriteReply::Removed { removed: true, flushed: flush_all(self.fs, &[&parent]) })
    }
}
