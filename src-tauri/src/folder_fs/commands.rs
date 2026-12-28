//! The folder commands (#1269): pick, the allow-set edits and the read side.
//!
//! JS argument objects (Tauri turns the Rust names into camelCase) and replies.
//! An error is always a bare code string from `Code::as_str`; no reply carries an
//! absolute path except `canon` of a pick.
//!
//! - `folder_pick({replacing?: string})` -> `{canon, label, kept}` | `{cancelled: true}`;
//!   `replacing` is the canon of a bound Android folder the pick re-binds, ignored on desktop
//! - `folder_retain({keep: string[]})` -> `{roots: number, kept: boolean}`
//! - `folder_forget({canon: string})` -> `{roots: number, kept: boolean}`
//! - `folder_forget_all()` -> `{}`; an `io` error when the write failed (the
//!   in-memory set is empty anyway)
//! - `folder_check_root({root: string})` -> `{ok: true}`
//! - `folder_list({root, dir: string, cap: number})` -> `{entries: [{name,
//!   kind: "file"|"dir", size, link?, unaddressable?, large?}], truncated}`;
//!   `cap` at most 5000
//! - `folder_walk({root, prefix: string, caps: {maxFiles, maxBytes, ms}})` ->
//!   `{files: [{rel, size, large?}], truncated}`; caps at most 5000, 32 MiB, 5000
//! - `folder_read_many({root, rels: string[], options: {perFile, total}})` -> raw
//!   bytes, `[u32 LE header length][UTF-8 JSON header][byte section]`; at most 256
//!   rels, `perFile` at most 5 MiB, `total` at most 32 MiB
//! - `folder_hash({root, rel: string})` -> `{hash, size, mode: number | null}`;
//!   `mode` is the Unix permission bits (`& 0o777`), `null` on Windows
//!
//! Order in every command but pick, retain, forget and forget_all, and the write
//! commands: the platform gate, the allow set (byte-exact, before any `FolderFs`
//! call), the root check, then the operation (grammar, floor, resolver).
//!
//! The write commands (T6-3a) answer `folder-unsupported` off desktop and are inert
//! until a caller sends them. Every call carries a 16 lower-case hex digit token
//! chosen by the page.
//!
//! - `folder_write(raw body)` with the header `x-risu-folder-args` =
//!   `encodeURIComponent(JSON {root, rel, expectPreHash, tmp, size, mode?, auto?})`;
//!   `expectPreHash` is 64 lower-case hex (a replace) or `"absent"` (a create),
//!   `tmp` is `.rt-<token>.tmp` (its digits are the token), `size` is the body
//!   length in bytes, `mode` an integer 0 to 0o777 and only with `"absent"`;
//!   `auto: true` is an automatic create: by handle only, with `"absent"`, no `mode`
//!   and a leaf that is not a runnable name, else `invalid` before step 4; step 4
//!   then spends one count of the handle's allowance (see `folder_run_open`);
//!   the body is at most 5 MiB -> `{flushed}`
//! - `folder_move({root, from, to, expectPreHash, token})` -> `{flushed}`
//! - `folder_delete({root, rel, expectPreHash, token})` -> `{flushed}`
//! - `folder_remove_temp({root, dir, tmp, token})` -> `{removed, flushed}`; a
//!   missing temp or directory is `{removed: false, flushed: true}`
//! - `folder_writes_outstanding()` -> `{outstanding: number}`
//!
//! On Android the body of `folder_write` may instead be the object `{bodyBase64}` (one
//! standard base64 string); an Android write may also answer `{flushed, verified}`, and
//! `verified: false` means the file verb succeeded but the bytes could not be confirmed.
//!
//! Order in a write command: the platform gate; for `folder_write` the header and
//! body decode with `size` equal to the body length; the token grammar; the write
//! record (a settled repeat answers its first reply, a repeat of a running call
//! waits for it, a token reused with other arguments is `invalid`); then the allow
//! set and root check; the remaining argument checks; the floor; the body budget
//! (`too-large`); the precheck; the command's own steps. Every step before the
//! precheck makes no `FolderFs` call below the root, and the gate, token and record
//! steps make none at all; they come before the allow set on purpose, as pure
//! argument and record checks with no I/O.
//!
//! Every command above that names a folder takes exactly one of `root` (the allow set,
//! unchanged) and `handle` (a grant capability); both or neither is `invalid`, and a
//! handle that is not 32 lower-case hex digits is `bad-handle`. By handle, the gate
//! and the token and record steps come first as for a root; then, inside the record's
//! body where the allow set sits for a root, step 4 under the grants lock alone
//! (handle known, grant at the handle's revision, the right, the Once budget) and the
//! root check outside every lock. A Once budget taken at step 4 is settled by the
//! `OnceArm` that step builds: it lives until the command scope ends, so a refusal at
//! the root check or in the arguments releases the budget, a body that called a
//! mutating primitive or unwound consumes it. The grant commands:
//!
//! - `folder_grant_pick()` -> `{claim, canon, label}` | `{cancelled: true}`
//! - `folder_grant_create({claim, subject, rights, duration, run?, name?, auto?})` ->
//!   `{grant, kept, handle?}`; a refusal leaves the claim, only success consumes it;
//!   `auto` is `{create: 1..=50}` and needs Create and a duration other than Once
//! - `folder_grant_narrow({grant, rights, auto?})` -> `{grant, kept}`; `auto` lowers
//!   the allowance (0 removes it) and is never a raise
//! - `folder_grant_revoke({grant})` -> `{kept}`
//! - `folder_grants_revoke_subject({subject})` -> `{revoked, kept}`
//! - `folder_grants_revoke_all()` -> `{}`; an `io` error when the grants file could not
//!   be replaced or is not held (the in-memory grants are gone anyway)
//! - `folder_grants_list()` -> `{grants, store}`; no I/O
//! - `folder_run_open({subject, grants, undo?})` -> `{run, handles, refused}`; each
//!   handle carries `auto`, the count it was armed with or `null` (undo handles and
//!   repeated ids are unarmed; a handle made by a create is never armed)
//! - `folder_run_close({run})` and `folder_page_reset()` -> `{}`
//!
//! Replies carry `canon` only for the two picks and the grant views.
//!
//! After the commit call returns Ok a write command answers success, and so does
//! every re-send of its token within the process. A call whose outcome the page
//! cannot know (the blocking task panicked) answers the non-code
//! `outcome-unknown`; the page reads it as unknown. A re-send that is itself lost
//! leaves the call unsettled on the page.

use std::path::{Path, PathBuf};
use std::sync::{Arc, LazyLock};
use std::time::{Instant, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::ipc::{InvokeBody, Request};
use tauri::path::PathResolver;
use tauri::{AppHandle, Manager, Runtime};

use super::arming::OnceArm;
use super::grants::{
    self, with_both_then, AutoArg, CreateArgs, CreateReply, GrantPickReply, GrantsLock, KeptReply, ListReply as GrantsListReply,
    NarrowReply, Need, Now, Right, RevokedReply, RunOpenReply, SubjectArg,
};
use super::grants_file::grants_file_path;
use super::ident::{self, GrantClass};
use super::roots::{
    check_pick, check_root, env_idents, env_net_keys, env_share_conflict, protected_by_identity, roots_file_path,
    with_roots_ops, EnvInput, EnvMode, Policy, RawEnv, RootsLock,
};
use super::sync_fence::{fence_for, relation_at_pick, Fence, SyncSource};
use super::outstanding::{outstanding_reply, Held, OUTSTANDING};
use super::walk::{self, HashReply, ListReply, ReadBudget, WalkCaps, WalkReply};
use super::write::{
    fingerprint, tmp_digits, valid_token, Addressed, DeleteArgs, MoveArgs, RemoveTempArgs, Tokened, WriteArgs,
};
use super::write_record::{Fingerprint, WriteFail, WriteRecord, WriteReply, OUTCOME_UNKNOWN, WRITE_RECORD};
use super::{platform_gate, Code, FResult, FolderFs, RealFs};
#[cfg(target_os = "android")]
use crate::saf_tree::folder_write as saf_write;
#[cfg(target_os = "android")]
use crate::saf_tree::plugin as saf;
use crate::saf_tree::authority::PickReply as SafPickReply;
use crate::durable_write::{decode_body, decode_key_header, FileOps, RealOps};
use crate::sync_folder::record::{record_file_path, SyncState};

/// The header that carries the arguments of `folder_write`.
pub(crate) const WRITE_ARGS_HEADER: &str = "x-risu-folder-args";

/// The one field of the object body an Android page sends instead of the raw bytes: the
/// whole body as one standard padded base64 string. The page names the same string.
pub(crate) const WRITE_BODY_FIELD: &str = "bodyBase64";

/// The platforms whose write commands run: desktop, and Android over a document tree. A
/// plain web page and the Node server keep `folder-unsupported`.
const WRITE_PLATFORM: bool = cfg!(desktop) || cfg!(target_os = "android");

#[cfg_attr(not(desktop), allow(dead_code))] // the dialog exists on desktop only
#[derive(Debug, PartialEq, Serialize)]
#[serde(untagged)]
pub(crate) enum PickReply {
    Picked { canon: String, label: String, kept: bool },
    Cancelled { cancelled: bool },
}

#[derive(Debug, PartialEq, Serialize)]
pub(crate) struct RootsReply {
    pub(crate) roots: usize,
    pub(crate) kept: bool,
}

#[derive(Debug, PartialEq, Serialize)]
pub(crate) struct OkReply {
    pub(crate) ok: bool,
}

#[derive(Debug, PartialEq, Serialize)]
pub(crate) struct EmptyReply {}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct WalkCapsArg {
    pub(crate) max_files: usize,
    pub(crate) max_bytes: u64,
    pub(crate) ms: u64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ReadOptions {
    pub(crate) per_file: u64,
    pub(crate) total: u64,
}

/// The command bodies, over an OS seam, so a test drives them with a fake. Each
/// body takes the allow-set lock and the roots path, loading the file on first
/// use.
pub(crate) struct Ctx<'a, F: FolderFs, O: FileOps> {
    pub(crate) fs: &'a F,
    pub(crate) ops: &'a O,
    pub(crate) lock: &'a RootsLock,
    pub(crate) grants: &'a GrantsLock,
    pub(crate) roots_path: &'a Path,
    pub(crate) env: &'a EnvInput,
    pub(crate) policy: Policy,
    /// The sync record every call reads again, so no folder command reaches into the
    /// bound sync folder.
    pub(crate) sync: SyncSource<'a>,
}

#[cfg_attr(not(desktop), allow(dead_code))] // the dialog exists on desktop only
pub(crate) fn label_of(canon: &Path) -> String {
    canon.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default()
}

/// How a call names its folder: an allow-set root string or a grant handle.
pub(crate) enum Addr<'a> {
    Root(&'a str),
    Handle(&'a str),
}

/// Exactly one of `root` and `handle` is present, else `invalid`; a handle is 32
/// lower-case hex digits, else `bad-handle`.
pub(crate) fn addr_of<'a>(root: Option<&'a str>, handle: Option<&'a str>) -> FResult<Addr<'a>> {
    match (root, handle) {
        (Some(root), None) => Ok(Addr::Root(root)),
        (None, Some(handle)) if grants::is_id(handle) => Ok(Addr::Handle(handle)),
        (None, Some(_)) => Err(Code::BadHandle),
        _ => Err(Code::Invalid),
    }
}

/// A resolved call target: the checked canonical root, the sync-folder fence its
/// paths respect and, for a budgeted handle call on a Once grant, the arm that
/// settles the budget when it drops.
pub(crate) struct Target<'a> {
    pub(crate) canon: PathBuf,
    pub(crate) fence: Fence,
    pub(crate) arm: Option<OnceArm<'a>>,
}

impl<'a, F: FolderFs, O: FileOps> Ctx<'a, F, O> {
    #[cfg_attr(not(desktop), allow(dead_code))] // the dialog exists on desktop only
    /// The pick after the dialog: the check, the class, the identity reads outside
    /// every lock, then the add under the lock. `None` is a cancelled dialog. An
    /// unusable class is refused. A root that equals, lies inside or contains a grant
    /// root, by path or by identity, is `overlap`; a local root that is the profile root
    /// or an application directory by identity is refused. A local root's unreadable
    /// identity adds no refusal here. A network root is refused when it is a spelling
    /// of this PC or a WSL folder, when its identity or the local volumes cannot be
    /// read, when an environment directory lives on another share (`profile-share`),
    /// and, after the overlap test, when another counted share is in use
    /// (`other-share`). The roots write runs under `RootsLock` alone.
    pub(crate) fn pick(&self, chosen: Option<PathBuf>, at: u64) -> FResult<PickReply> {
        let Some(chosen) = chosen else {
            return Ok(PickReply::Cancelled { cancelled: true });
        };
        let (canon, text) = check_pick(self.fs, self.env, &chosen, self.policy)?;
        self.refuse_in_sync_folder(&canon)?;
        let view = self.fs.net_view();
        let class = view.class(&canon);
        if class == GrantClass::Unusable {
            return Err(Code::Unusable);
        }
        let cid = self.fs.dir_ident(&canon).ok();
        let (own, share) = if class == GrantClass::Network {
            let own = self.fs.host_names();
            let key = ident::network_candidate(self.fs, &view, &canon, cid.as_ref(), &own)?;
            env_share_conflict(&key, &env_net_keys(self.fs, self.env, &view)?, &own)?;
            (own, Some(key))
        } else {
            (Vec::new(), None)
        };
        let cchain = cid.map(|_| ident::chain(self.fs, &canon)).unwrap_or_default();
        if let (GrantClass::Local, Some(cid)) = (class, &cid) {
            let env = env_idents(self.fs, self.env, EnvMode::Lenient)?;
            protected_by_identity(&env, cid, &cchain)?;
        }
        let fold = self.policy.fold;
        let kept = with_both_then(
            self.lock,
            self.roots_path,
            self.ops,
            self.grants,
            |roots, registry| {
                if registry.overlaps_any(&canon, fold) || registry.overlaps_ident(cid.as_ref(), &cchain) {
                    return Err(Code::Overlap);
                }
                let held = roots.canons().chain(registry.grants.values().map(|grant| grant.canon.as_str()));
                match &share {
                    Some(key) if ident::share_conflict(key, held, &view, &own) => Err(Code::OtherShare),
                    _ => Ok(()),
                }
            },
            |roots| roots.add(text.clone(), at, self.ops),
        )?;
        Ok(PickReply::Picked { canon: text, label: label_of(&canon), kept })
    }

    /// The same context over another file-system seam (the arming wrapper).
    pub(super) fn sibling<'b, G: FolderFs>(&'b self, fs: &'b G) -> Ctx<'b, G, O> {
        Ctx {
            fs,
            ops: self.ops,
            lock: self.lock,
            grants: self.grants,
            roots_path: self.roots_path,
            env: self.env,
            policy: self.policy,
            sync: self.sync,
        }
    }

    /// Steps two to five of a call: by root, the allow set and the root check; by
    /// handle, step 4 under `GrantsLock` alone, then the root check outside every
    /// lock with the Once arm alive, so a refusal settles the budget by its flag and
    /// an unwind consumes it. Last comes the sync-folder fence of the checked root: a
    /// refusal there returns before a `Target` exists, so a Once arm drops unused.
    pub(super) fn address(&self, addr: &Addr<'_>, need: Need, token: Option<&str>) -> FResult<Target<'a>> {
        match addr {
            Addr::Root(root) => {
                let canon = self.allowed(root)?;
                let fence = self.fence_of(&canon)?;
                Ok(Target { canon, fence, arm: None })
            }
            Addr::Handle(handle) => {
                let (text, arm) = grants::step4(self.grants, handle, need, token)?;
                let canon = check_root(self.fs, self.env, &text, self.policy)?;
                let fence = self.fence_of(&canon)?;
                Ok(Target { canon, fence, arm })
            }
        }
    }

    fn fence_of(&self, canon: &Path) -> FResult<Fence> {
        fence_for(self.fs, self.ops, self.sync, canon, self.policy.fold)
    }

    /// A pick of the sync folder or a folder inside it is refused; a folder around it
    /// is allowed. Outside every lock.
    pub(super) fn refuse_in_sync_folder(&self, canon: &Path) -> FResult<()> {
        relation_at_pick(self.fs, self.ops, self.sync, canon, self.policy.fold)
    }

    #[cfg_attr(target_os = "android", allow(dead_code))] // Android answers these through the saf authority
    pub(crate) fn retain(&self, keep: &[String]) -> RootsReply {
        let (roots, kept) = with_roots_ops(self.lock, self.roots_path, self.ops, |roots| roots.retain(keep, self.ops));
        RootsReply { roots, kept }
    }

    #[cfg_attr(target_os = "android", allow(dead_code))] // Android answers these through the saf authority
    pub(crate) fn forget(&self, canon: &str) -> RootsReply {
        let (roots, kept) = with_roots_ops(self.lock, self.roots_path, self.ops, |roots| roots.forget(canon, self.ops));
        RootsReply { roots, kept }
    }

    #[cfg_attr(target_os = "android", allow(dead_code))] // Android answers these through the saf authority
    pub(crate) fn forget_all(&self) -> FResult<EmptyReply> {
        with_roots_ops(self.lock, self.roots_path, self.ops, |roots| roots.forget_all(self.ops))?;
        Ok(EmptyReply {})
    }

    /// Steps two and three: the allow set, then the root check.
    pub(super) fn allowed(&self, root: &str) -> FResult<PathBuf> {
        let consented = with_roots_ops(self.lock, self.roots_path, self.ops, |roots| roots.contains(root));
        if !consented {
            return Err(Code::NotConsented);
        }
        check_root(self.fs, self.env, root, self.policy)
    }

    #[cfg_attr(not(test), allow(dead_code))] // the commands call `check_root_at`
    pub(crate) fn check_root(&self, root: &str) -> FResult<OkReply> {
        self.check_root_at(&Addr::Root(root))
    }

    #[cfg_attr(not(test), allow(dead_code))] // the commands call `list_at`
    pub(crate) fn list(&self, root: &str, dir: &str, cap: usize) -> FResult<ListReply> {
        self.list_at(&Addr::Root(root), dir, cap)
    }

    #[cfg_attr(not(test), allow(dead_code))] // the commands call `walk_at`
    pub(crate) fn walk(&self, root: &str, prefix: &str, caps: &WalkCapsArg) -> FResult<WalkReply> {
        self.walk_at(&Addr::Root(root), prefix, caps)
    }

    /// The whole reply frame.
    #[cfg_attr(not(test), allow(dead_code))] // the commands call `read_many_at`
    pub(crate) fn read_many(&self, root: &str, rels: &[String], options: &ReadOptions) -> FResult<Vec<u8>> {
        self.read_many_at(&Addr::Root(root), rels, options)
    }

    #[cfg_attr(not(test), allow(dead_code))] // the commands call `hash_at`
    pub(crate) fn hash(&self, root: &str, rel: &str) -> FResult<HashReply> {
        self.hash_at(&Addr::Root(root), rel)
    }

    pub(crate) fn check_root_at(&self, addr: &Addr<'_>) -> FResult<OkReply> {
        self.address(addr, Need::Any, None)?;
        Ok(OkReply { ok: true })
    }

    pub(crate) fn list_at(&self, addr: &Addr<'_>, dir: &str, cap: usize) -> FResult<ListReply> {
        let target = self.address(addr, Need::One(Right::Discover), None)?;
        walk::list_fenced(self.fs, &target.canon, dir, cap, self.policy.fold, &target.fence)
    }

    pub(crate) fn walk_at(&self, addr: &Addr<'_>, prefix: &str, caps: &WalkCapsArg) -> FResult<WalkReply> {
        let target = self.address(addr, Need::One(Right::Discover), None)?;
        let caps = WalkCaps { max_files: caps.max_files, max_bytes: caps.max_bytes, ms: caps.ms };
        walk::walk_fenced(self.fs, &target.canon, prefix, caps, self.policy.fold, &target.fence)
    }

    pub(crate) fn read_many_at(&self, addr: &Addr<'_>, rels: &[String], options: &ReadOptions) -> FResult<Vec<u8>> {
        let target = self.address(addr, Need::One(Right::Read), None)?;
        let budget = ReadBudget { per_file: options.per_file, total: options.total };
        let reply = walk::read_many_fenced(self.fs, &target.canon, rels, budget, self.policy.fold, &target.fence)?;
        Ok(walk::encode_frame(&reply))
    }

    pub(crate) fn hash_at(&self, addr: &Addr<'_>, rel: &str) -> FResult<HashReply> {
        let target = self.address(addr, Need::One(Right::Read), None)?;
        walk::hash_fenced(self.fs, &target.canon, rel, self.policy.fold, &target.fence)
    }
}

// ---------------------------------------------------------------------------
// The Tauri layer
// ---------------------------------------------------------------------------

fn code_text(code: Code) -> String {
    code.as_str().to_owned()
}

#[cfg_attr(not(desktop), allow(dead_code))] // the dialog exists on desktop only
pub(crate) fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64)
}

/// The origin of the process-monotonic clock a claim's age is measured on.
static MONO_ORIGIN: LazyLock<Instant> = LazyLock::new(Instant::now);

fn clock() -> Now {
    Now { wall: now_ms(), mono: MONO_ORIGIN.elapsed().as_millis() as u64 }
}

/// The resolver's directories; a failure is `unusable` when the root check needs
/// them.
pub(crate) fn raw_env<R: Runtime>(resolver: &PathResolver<R>) -> EnvInput {
    match (resolver.app_data_dir(), resolver.app_local_data_dir(), resolver.home_dir()) {
        (Ok(app_data), Ok(app_local_data), Ok(home)) => Ok(RawEnv { app_data, app_local_data, home }),
        _ => Err(Code::Unusable),
    }
}

/// Where the allow-set file lives: under the local app data directory, which the
/// page's fs scope denies, never under the roaming app data directory it allows.
pub(crate) fn roots_path<R: Runtime>(resolver: &PathResolver<R>) -> FResult<PathBuf> {
    resolver.app_local_data_dir().map(|dir| roots_file_path(&dir)).map_err(|_| Code::Io)
}

/// Where the grants file lives, beside the allow-set file. The page's fs scope denies
/// both through the `**/.folder-roots*` glob.
#[cfg_attr(not(desktop), allow(dead_code))] // the grants file plugin exists on desktop only
pub(crate) fn grants_path<R: Runtime>(resolver: &PathResolver<R>) -> FResult<PathBuf> {
    resolver.app_local_data_dir().map(|dir| grants_file_path(&dir)).map_err(|_| Code::Io)
}

/// Where the sync-folder record lives, beside the allow-set file.
fn sync_record_path<R: Runtime>(resolver: &PathResolver<R>) -> FResult<PathBuf> {
    resolver.app_local_data_dir().map(|dir| record_file_path(&dir)).map_err(|_| Code::Io)
}

/// Gate, then `body` on a blocking thread with the real file system.
async fn run<T, B>(app: AppHandle, body: B) -> Result<T, String>
where
    T: Send + 'static,
    B: FnOnce(&Ctx<'_, RealFs, RealOps>) -> FResult<T> + Send + 'static,
{
    platform_gate(cfg!(desktop)).map_err(code_text)?;
    tauri::async_runtime::spawn_blocking(move || with_ctx(&app, body))
        .await
        .map_err(|_| code_text(Code::Io))?
        .map_err(code_text)
}

/// The native folder dialog; `None` is a cancel. The dialog is over before any lock
/// is taken.
#[cfg(desktop)]
pub(crate) async fn pick_dialog(app: &AppHandle) -> Result<Option<PathBuf>, String> {
    use tauri_plugin_dialog::DialogExt;
    let (sender, receiver) = futures::channel::oneshot::channel();
    app.dialog().file().pick_folder(move |picked| {
        let _ = sender.send(picked);
    });
    let picked = receiver.await.map_err(|_| code_text(Code::Io))?;
    match picked {
        Some(path) => Ok(Some(path.into_path().map_err(|_| code_text(Code::Unusable))?)),
        None => Ok(None),
    }
}

/// What an Android pick answers: the tree is bound and its row is on disk, so the answer
/// is never `kept:false`.
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
pub(crate) fn android_pick_reply(reply: SafPickReply) -> PickReply {
    match reply {
        SafPickReply::Cancelled => PickReply::Cancelled { cancelled: true },
        SafPickReply::Picked { canon, label } => PickReply::Picked { canon, label, kept: true },
    }
}

/// The root of an Android `check_root`. A handle names a desktop grant, which Android
/// does not have: it stays `folder-unsupported`, like every other handle call.
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
pub(crate) fn android_root_of<'a>(root: Option<&'a str>, handle: Option<&'a str>) -> FResult<&'a str> {
    match (root, handle) {
        (_, Some(_)) => Err(Code::FolderUnsupported),
        (Some(root), None) => Ok(root),
        (None, None) => Err(Code::Invalid),
    }
}

/// The sync-folder fence of an Android read: nothing is fenced, because a phone refuses a
/// workspace folder and a sync folder that overlap, at both picks (MC-17360), so no grant
/// here reaches the sync folder. Invariant: before a pick accepts such an overlap (#3110),
/// this must be the fence of the checked folder, or its reads would reach into it.
#[cfg(target_os = "android")]
fn android_fence() -> Fence {
    Fence::Open
}

#[tauri::command]
pub(crate) async fn folder_pick(app: AppHandle, replacing: Option<String>) -> Result<PickReply, String> {
    #[cfg(target_os = "android")]
    {
        saf::pick(app, replacing).await.map(android_pick_reply).map_err(code_text)
    }
    #[cfg(not(target_os = "android"))]
    {
        // Only Android re-binds a folder by its canon; the desktop dialog ignores it.
        let _ = replacing;
        platform_gate(cfg!(desktop)).map_err(code_text)?;
        #[cfg(desktop)]
        {
            let chosen = pick_dialog(&app).await?;
            run(app, move |ctx| ctx.pick(chosen, now_ms())).await
        }
        #[cfg(not(desktop))]
        {
            let _ = app;
            Err(code_text(Code::FolderUnsupported))
        }
    }
}

#[tauri::command]
pub(crate) async fn folder_retain(app: AppHandle, keep: Vec<String>) -> Result<RootsReply, String> {
    #[cfg(target_os = "android")]
    {
        saf::retain(app, keep).await.map(|()| RootsReply { roots: 0, kept: true }).map_err(code_text)
    }
    #[cfg(not(target_os = "android"))]
    {
        run(app, move |ctx| Ok(ctx.retain(&keep))).await
    }
}

#[tauri::command]
pub(crate) async fn folder_forget(app: AppHandle, canon: String) -> Result<RootsReply, String> {
    #[cfg(target_os = "android")]
    {
        saf::forget(app, canon).await.map(|()| RootsReply { roots: 0, kept: true }).map_err(code_text)
    }
    #[cfg(not(target_os = "android"))]
    {
        run(app, move |ctx| Ok(ctx.forget(&canon))).await
    }
}

#[tauri::command]
pub(crate) async fn folder_forget_all(app: AppHandle) -> Result<EmptyReply, String> {
    #[cfg(target_os = "android")]
    {
        saf::forget_all(app).await.map(|()| EmptyReply {}).map_err(code_text)
    }
    #[cfg(not(target_os = "android"))]
    {
        run(app, |ctx| ctx.forget_all()).await
    }
}

#[tauri::command]
pub(crate) async fn folder_check_root(app: AppHandle, root: Option<String>, handle: Option<String>) -> Result<OkReply, String> {
    #[cfg(target_os = "android")]
    {
        let canon = android_root_of(root.as_deref(), handle.as_deref()).map_err(code_text)?.to_owned();
        saf::check(app, canon).await.map(|_| OkReply { ok: true }).map_err(code_text)
    }
    #[cfg(not(target_os = "android"))]
    {
        run(app, move |ctx| ctx.check_root_at(&addr_of(root.as_deref(), handle.as_deref())?)).await
    }
}

#[tauri::command]
pub(crate) async fn folder_list(
    app: AppHandle,
    root: Option<String>,
    handle: Option<String>,
    dir: String,
    cap: usize,
) -> Result<ListReply, String> {
    #[cfg(target_os = "android")]
    {
        let canon = android_root_of(root.as_deref(), handle.as_deref()).map_err(code_text)?.to_owned();
        saf::read(app, canon, move |fs| {
            walk::list_fenced(fs, fs.root_path(), &dir, cap, Policy::host().fold, &android_fence())
        })
        .await
        .map_err(code_text)
    }
    #[cfg(not(target_os = "android"))]
    {
        run(app, move |ctx| ctx.list_at(&addr_of(root.as_deref(), handle.as_deref())?, &dir, cap)).await
    }
}

#[tauri::command]
pub(crate) async fn folder_walk(
    app: AppHandle,
    root: Option<String>,
    handle: Option<String>,
    prefix: String,
    caps: WalkCapsArg,
) -> Result<WalkReply, String> {
    #[cfg(target_os = "android")]
    {
        let canon = android_root_of(root.as_deref(), handle.as_deref()).map_err(code_text)?.to_owned();
        saf::read(app, canon, move |fs| {
            let caps = WalkCaps { max_files: caps.max_files, max_bytes: caps.max_bytes, ms: caps.ms };
            walk::walk_fenced(fs, fs.root_path(), &prefix, caps, Policy::host().fold, &android_fence())
        })
        .await
        .map_err(code_text)
    }
    #[cfg(not(target_os = "android"))]
    {
        run(app, move |ctx| ctx.walk_at(&addr_of(root.as_deref(), handle.as_deref())?, &prefix, &caps)).await
    }
}

#[tauri::command]
pub(crate) async fn folder_read_many(
    app: AppHandle,
    root: Option<String>,
    handle: Option<String>,
    rels: Vec<String>,
    options: ReadOptions,
) -> Result<tauri::ipc::Response, String> {
    #[cfg(target_os = "android")]
    let frame = {
        let canon = android_root_of(root.as_deref(), handle.as_deref()).map_err(code_text)?.to_owned();
        saf::read(app, canon, move |fs| {
            let budget = ReadBudget { per_file: options.per_file, total: options.total };
            let reply = walk::read_many_fenced(fs, fs.root_path(), &rels, budget, Policy::host().fold, &android_fence())?;
            Ok(walk::encode_frame(&reply))
        })
        .await
        .map_err(code_text)?
    };
    #[cfg(not(target_os = "android"))]
    let frame = run(app, move |ctx| ctx.read_many_at(&addr_of(root.as_deref(), handle.as_deref())?, &rels, &options)).await?;
    Ok(tauri::ipc::Response::new(frame))
}

#[tauri::command]
pub(crate) async fn folder_hash(
    app: AppHandle,
    root: Option<String>,
    handle: Option<String>,
    rel: String,
) -> Result<HashReply, String> {
    #[cfg(target_os = "android")]
    {
        let canon = android_root_of(root.as_deref(), handle.as_deref()).map_err(code_text)?.to_owned();
        saf::read(app, canon, move |fs| {
            walk::hash_fenced(fs, fs.root_path(), &rel, Policy::host().fold, &android_fence())
        })
        .await
        .map_err(code_text)
    }
    #[cfg(not(target_os = "android"))]
    {
        run(app, move |ctx| ctx.hash_at(&addr_of(root.as_deref(), handle.as_deref())?, &rel)).await
    }
}

// ---------------------------------------------------------------------------
// The write commands
// ---------------------------------------------------------------------------

/// A write call after the gate, the decode and the token check, as owned values: the
/// blocking task owns everything it needs, so nothing borrowed from the request
/// enters it.
pub(crate) struct WriteCall<A> {
    pub(crate) token: String,
    pub(crate) fp: Fingerprint,
    pub(crate) args: A,
    pub(crate) body: Vec<u8>,
}

/// The bytes of a `folder_write` body: raw bytes or an array of byte values as always, or
/// an object with exactly the field `bodyBase64` holding one standard base64 string (the
/// Android page's form). Any other object is refused. The size check and the fingerprint
/// run on the decoded bytes, so the same bytes are one call whatever carried them.
fn decode_write_body(body: &InvokeBody) -> Result<Vec<u8>, String> {
    match body {
        InvokeBody::Json(serde_json::Value::Object(map)) => match (map.len(), map.get(WRITE_BODY_FIELD)) {
            (1, Some(serde_json::Value::String(text))) => crate::chunked_io::decode_chunk(text),
            _ => Err("the body object must be exactly { bodyBase64: string }".to_owned()),
        },
        other => decode_body(other),
    }
}

/// Steps 1 to 5 of a `folder_write`: the platform gate, the header decode, the body
/// decode with `size` equal to its length, and the tmp grammar (which gives the
/// token). No `FolderFs` call; a refusal is a code text.
pub(crate) fn prepare_write(
    desktop: bool,
    header: Option<&str>,
    body: &InvokeBody,
) -> Result<WriteCall<WriteArgs>, String> {
    platform_gate(desktop).map_err(code_text)?;
    let invalid = || code_text(Code::Invalid);
    let text = decode_key_header(header.ok_or_else(invalid)?).map_err(|_| invalid())?;
    let args: WriteArgs = serde_json::from_str(&text).map_err(|_| invalid())?;
    let bytes = decode_write_body(body).map_err(|_| invalid())?;
    if args.size != bytes.len() as u64 {
        return Err(invalid());
    }
    let (root, handle) = args.addr();
    addr_of(root, handle).map_err(code_text)?;
    let token = tmp_digits(&args.tmp).ok_or_else(invalid)?.to_owned();
    let fp = fingerprint("folder_write", &args, &bytes);
    Ok(WriteCall { token, fp, args, body: bytes })
}

/// The same steps for the three JSON write commands, which carry no body.
pub(crate) fn prepare_args<A: Tokened + Addressed + Serialize>(desktop: bool, op: &str, args: A) -> Result<WriteCall<A>, String> {
    platform_gate(desktop).map_err(code_text)?;
    let (root, handle) = args.addr();
    addr_of(root, handle).map_err(code_text)?;
    if !valid_token(args.token()) {
        return Err(code_text(Code::Invalid));
    }
    let token = args.token().to_owned();
    let fp = fingerprint(op, &args, &[]);
    Ok(WriteCall { token, fp, args, body: Vec::new() })
}

/// Runs `body` once for the call's token on a blocking thread through `record`. A
/// join error (the body panicked) is the non-code `outcome-unknown`, never `io`; the
/// record has already settled that token the same way. `hold` is moved into the blocking
/// task and ends with it, so the process counts this call as outstanding until the body
/// has returned or unwound.
pub(crate) async fn settle_write_with<A, B, E>(
    record: Arc<WriteRecord>,
    call: WriteCall<A>,
    hold: Held,
    body: B,
) -> Result<WriteReply, String>
where
    A: Send + 'static,
    E: Into<WriteFail>,
    B: FnOnce(A, Vec<u8>) -> Result<WriteReply, E> + Send + 'static,
{
    let WriteCall { token, fp, args, body: bytes } = call;
    tauri::async_runtime::spawn_blocking(move || {
        let _hold = hold;
        record.settle_with(&token, fp, || body(args, bytes))
    })
    .await
    .map_err(|_| OUTCOME_UNKNOWN.to_owned())?
}

/// `settle_write_with` for a body that answers a code only, counted on the process instance.
#[cfg_attr(not(test), allow(dead_code))]
pub(crate) async fn settle_write<A, B>(
    record: Arc<WriteRecord>,
    call: WriteCall<A>,
    body: B,
) -> Result<WriteReply, String>
where
    A: Send + 'static,
    B: FnOnce(A, Vec<u8>) -> FResult<WriteReply> + Send + 'static,
{
    settle_write_with(record, call, OUTSTANDING.enter(), body).await
}

/// `folder_writes_outstanding()` -> `{outstanding: number}`: the write bodies running and
/// the mutating provider calls still on a worker. The page resolves no pending undo entry
/// while it is not zero.
#[tauri::command]
pub(crate) fn folder_writes_outstanding() -> serde_json::Value {
    outstanding_reply(&OUTSTANDING)
}

/// The `Ctx` of `run()` without the gate, for a body already on a blocking thread.
fn with_ctx<T>(app: &AppHandle, body: impl FnOnce(&Ctx<'_, RealFs, RealOps>) -> FResult<T>) -> FResult<T> {
    let roots_path = roots_path(app.path())?;
    let record_path = sync_record_path(app.path())?;
    let env = raw_env(app.path());
    let state = app.state::<RootsLock>();
    let grants = app.state::<GrantsLock>();
    let sync_state = app.state::<SyncState>();
    let sync = SyncSource::Record { state: &sync_state, path: &record_path };
    let ctx = Ctx {
        fs: &RealFs,
        ops: &RealOps,
        lock: &state,
        grants: &grants,
        roots_path: &roots_path,
        env: &env,
        policy: Policy::host(),
        sync,
    };
    body(&ctx)
}

#[tauri::command]
pub(crate) async fn folder_write(app: AppHandle, request: Request<'_>) -> Result<WriteReply, String> {
    let hold = OUTSTANDING.enter();
    let header = request.headers().get(WRITE_ARGS_HEADER).and_then(|value| value.to_str().ok());
    let call = prepare_write(WRITE_PLATFORM, header, request.body())?;
    #[cfg(target_os = "android")]
    {
        let (root, handle) = call.args.addr();
        let canon = android_root_of(root, handle).map_err(code_text)?.to_owned();
        let fold = Policy::host().fold;
        saf::write(app, canon, WRITE_RECORD.clone(), call, hold, move |fs, args, bytes| {
            saf_write::write_op(fs, fold, &android_fence(), &args, bytes)
        })
        .await
    }
    #[cfg(not(target_os = "android"))]
    {
        settle_write_with(WRITE_RECORD.clone(), call, hold, move |args, bytes| with_ctx(&app, |ctx| ctx.write(&args, &bytes)))
            .await
    }
}

#[tauri::command]
pub(crate) async fn folder_move(
    app: AppHandle,
    root: Option<String>,
    handle: Option<String>,
    from: String,
    to: String,
    expect_pre_hash: String,
    token: String,
) -> Result<WriteReply, String> {
    let hold = OUTSTANDING.enter();
    let call = prepare_args(WRITE_PLATFORM, "folder_move", MoveArgs { root, handle, from, to, expect_pre_hash, token })?;
    #[cfg(target_os = "android")]
    {
        let (root, handle) = call.args.addr();
        let canon = android_root_of(root, handle).map_err(code_text)?.to_owned();
        let fold = Policy::host().fold;
        saf::write(app, canon, WRITE_RECORD.clone(), call, hold, move |fs, args, _| {
            saf_write::move_op(fs, fold, &android_fence(), &args)
        })
        .await
    }
    #[cfg(not(target_os = "android"))]
    {
        settle_write_with(WRITE_RECORD.clone(), call, hold, move |args, _| with_ctx(&app, |ctx| ctx.mv(&args))).await
    }
}

#[tauri::command]
pub(crate) async fn folder_delete(
    app: AppHandle,
    root: Option<String>,
    handle: Option<String>,
    rel: String,
    expect_pre_hash: String,
    token: String,
) -> Result<WriteReply, String> {
    let hold = OUTSTANDING.enter();
    let call = prepare_args(WRITE_PLATFORM, "folder_delete", DeleteArgs { root, handle, rel, expect_pre_hash, token })?;
    #[cfg(target_os = "android")]
    {
        let (root, handle) = call.args.addr();
        let canon = android_root_of(root, handle).map_err(code_text)?.to_owned();
        let fold = Policy::host().fold;
        saf::write(app, canon, WRITE_RECORD.clone(), call, hold, move |fs, args, _| {
            saf_write::delete_op(fs, fold, &android_fence(), &args)
        })
        .await
    }
    #[cfg(not(target_os = "android"))]
    {
        settle_write_with(WRITE_RECORD.clone(), call, hold, move |args, _| with_ctx(&app, |ctx| ctx.delete(&args))).await
    }
}

#[tauri::command]
pub(crate) async fn folder_remove_temp(
    app: AppHandle,
    root: Option<String>,
    handle: Option<String>,
    dir: String,
    tmp: String,
    token: String,
) -> Result<WriteReply, String> {
    let hold = OUTSTANDING.enter();
    let call = prepare_args(WRITE_PLATFORM, "folder_remove_temp", RemoveTempArgs { root, handle, dir, tmp, token })?;
    #[cfg(target_os = "android")]
    {
        let (root, handle) = call.args.addr();
        let canon = android_root_of(root, handle).map_err(code_text)?.to_owned();
        let fold = Policy::host().fold;
        saf::write(app, canon, WRITE_RECORD.clone(), call, hold, move |fs, args, _| {
            saf_write::remove_temp_op(fs, fold, &android_fence(), &args)
        })
        .await
    }
    #[cfg(not(target_os = "android"))]
    {
        settle_write_with(WRITE_RECORD.clone(), call, hold, move |args, _| with_ctx(&app, |ctx| ctx.remove_temp(&args))).await
    }
}

// ---------------------------------------------------------------------------
// The grant commands
// ---------------------------------------------------------------------------

/// The pick of a folder to grant: the dialog, then a claim for `folder_grant_create`.
/// Nothing is added to the allow set.
#[tauri::command]
pub(crate) async fn folder_grant_pick(app: AppHandle) -> Result<GrantPickReply, String> {
    platform_gate(cfg!(desktop)).map_err(code_text)?;
    #[cfg(desktop)]
    {
        let chosen = pick_dialog(&app).await?;
        run(app, move |ctx| ctx.grant_pick(chosen, clock())).await
    }
    #[cfg(not(desktop))]
    {
        let _ = app;
        Err(code_text(Code::FolderUnsupported))
    }
}

#[tauri::command]
pub(crate) async fn folder_grant_create(
    app: AppHandle,
    claim: String,
    subject: SubjectArg,
    rights: Vec<String>,
    duration: String,
    run: Option<String>,
    name: Option<String>,
    auto: Option<AutoArg>,
) -> Result<CreateReply, String> {
    let args = CreateArgs { claim, subject, rights, duration, run, name, auto };
    self::run(app, move |ctx| ctx.grant_create(&args, clock())).await
}

#[tauri::command]
pub(crate) async fn folder_grant_narrow(
    app: AppHandle,
    grant: String,
    rights: Vec<String>,
    auto: Option<u64>,
) -> Result<NarrowReply, String> {
    run(app, move |ctx| ctx.grant_narrow_with(&grant, &rights, auto)).await
}

/// Sets one "always" slot of a grant through a live handle.
#[tauri::command]
pub(crate) async fn folder_grant_always_set(
    app: AppHandle,
    handle: String,
    slot: String,
    epoch: Option<String>,
) -> Result<KeptReply, String> {
    run(app, move |ctx| ctx.grant_always_set(&handle, &slot, epoch.as_deref())).await
}

/// Clears one "always" slot of a grant, or both when `slot` is absent.
#[tauri::command]
pub(crate) async fn folder_grant_always_clear(
    app: AppHandle,
    grant: String,
    slot: Option<String>,
) -> Result<KeptReply, String> {
    run(app, move |ctx| ctx.grant_always_clear(&grant, slot.as_deref())).await
}

/// Clears the `delete` "always" slot of every grant.
#[tauri::command]
pub(crate) async fn folder_grants_clear_delete_always(app: AppHandle) -> Result<KeptReply, String> {
    run(app, |ctx| Ok(ctx.grants_clear_delete_always())).await
}

#[tauri::command]
pub(crate) async fn folder_grant_revoke(app: AppHandle, grant: String) -> Result<KeptReply, String> {
    run(app, move |ctx| Ok(ctx.grant_revoke(&grant))).await
}

#[tauri::command]
pub(crate) async fn folder_grants_revoke_subject(app: AppHandle, subject: SubjectArg) -> Result<RevokedReply, String> {
    run(app, move |ctx| ctx.grants_revoke_subject(&subject)).await
}

#[tauri::command]
pub(crate) async fn folder_grants_revoke_all(app: AppHandle) -> Result<EmptyReply, String> {
    run(app, |ctx| ctx.grants_revoke_all()).await
}

#[tauri::command]
pub(crate) async fn folder_grants_list(app: AppHandle) -> Result<GrantsListReply, String> {
    run(app, |ctx| Ok(ctx.grants_list())).await
}

#[tauri::command]
pub(crate) async fn folder_run_open(
    app: AppHandle,
    subject: SubjectArg,
    grants: Vec<String>,
    undo: Option<bool>,
) -> Result<RunOpenReply, String> {
    run(app, move |ctx| ctx.run_open(&subject, &grants, undo.unwrap_or(false))).await
}

#[tauri::command]
pub(crate) async fn folder_run_close(app: AppHandle, run: String) -> Result<EmptyReply, String> {
    self::run(app, move |ctx| Ok(ctx.run_close(&run))).await
}

#[tauri::command]
pub(crate) async fn folder_page_reset(app: AppHandle) -> Result<EmptyReply, String> {
    run(app, |ctx| Ok(ctx.page_reset())).await
}
