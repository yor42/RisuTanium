//! The folder commands (#1269): pick, the allow-set edits and the read side.
//!
//! JS argument objects (Tauri turns the Rust names into camelCase) and replies.
//! An error is always a bare code string from `Code::as_str`; no reply carries an
//! absolute path except `canon` of a pick.
//!
//! - `folder_pick()` -> `{canon, label, kept}` | `{cancelled: true}`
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
//!   `encodeURIComponent(JSON {root, rel, expectPreHash, tmp, size, mode?})`;
//!   `expectPreHash` is 64 lower-case hex (a replace) or `"absent"` (a create),
//!   `tmp` is `.rt-<token>.tmp` (its digits are the token), `size` is the body
//!   length in bytes, `mode` an integer 0 to 0o777 and only with `"absent"`;
//!   the body is at most 5 MiB -> `{flushed}`
//! - `folder_move({root, from, to, expectPreHash, token})` -> `{flushed}`
//! - `folder_delete({root, rel, expectPreHash, token})` -> `{flushed}`
//! - `folder_remove_temp({root, dir, tmp, token})` -> `{removed, flushed}`; a
//!   missing temp or directory is `{removed: false, flushed: true}`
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
//! After the commit call returns Ok a write command answers success, and so does
//! every re-send of its token within the process. A call whose outcome the page
//! cannot know (the blocking task panicked) answers the non-code
//! `outcome-unknown`; the page reads it as unknown. A re-send that is itself lost
//! leaves the call unsettled on the page.

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::ipc::{InvokeBody, Request};
use tauri::path::PathResolver;
use tauri::{AppHandle, Manager, Runtime};

use super::roots::{
    check_pick, check_root, roots_file_path, with_roots_ops, EnvInput, Policy, RawEnv, RootsLock,
};
use super::walk::{self, HashReply, ListReply, ReadBudget, WalkCaps, WalkReply};
use super::write::{
    fingerprint, tmp_digits, valid_token, DeleteArgs, MoveArgs, RemoveTempArgs, Tokened, WriteArgs,
};
use super::write_record::{Fingerprint, WriteRecord, WriteReply, OUTCOME_UNKNOWN, WRITE_RECORD};
use super::{platform_gate, Code, FResult, FolderFs, RealFs};
use crate::durable_write::{decode_body, decode_key_header, FileOps, RealOps};

/// The header that carries the arguments of `folder_write`.
pub(crate) const WRITE_ARGS_HEADER: &str = "x-risu-folder-args";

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
    pub(crate) roots_path: &'a Path,
    pub(crate) env: &'a EnvInput,
    pub(crate) policy: Policy,
}

#[cfg_attr(not(desktop), allow(dead_code))] // the dialog exists on desktop only
fn label_of(canon: &Path) -> String {
    canon.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default()
}

impl<F: FolderFs, O: FileOps> Ctx<'_, F, O> {
    #[cfg_attr(not(desktop), allow(dead_code))] // the dialog exists on desktop only
    /// The pick after the dialog: the check, then the add under the lock. `None`
    /// is a cancelled dialog.
    pub(crate) fn pick(&self, chosen: Option<PathBuf>, at: u64) -> FResult<PickReply> {
        let Some(chosen) = chosen else {
            return Ok(PickReply::Cancelled { cancelled: true });
        };
        let (canon, text) = check_pick(self.fs, self.env, &chosen, self.policy)?;
        let kept = with_roots_ops(self.lock, self.roots_path, self.ops, |roots| roots.add(text.clone(), at, self.ops));
        Ok(PickReply::Picked { canon: text, label: label_of(&canon), kept })
    }

    pub(crate) fn retain(&self, keep: &[String]) -> RootsReply {
        let (roots, kept) = with_roots_ops(self.lock, self.roots_path, self.ops, |roots| roots.retain(keep, self.ops));
        RootsReply { roots, kept }
    }

    pub(crate) fn forget(&self, canon: &str) -> RootsReply {
        let (roots, kept) = with_roots_ops(self.lock, self.roots_path, self.ops, |roots| roots.forget(canon, self.ops));
        RootsReply { roots, kept }
    }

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

    pub(crate) fn check_root(&self, root: &str) -> FResult<OkReply> {
        self.allowed(root)?;
        Ok(OkReply { ok: true })
    }

    pub(crate) fn list(&self, root: &str, dir: &str, cap: usize) -> FResult<ListReply> {
        let canon = self.allowed(root)?;
        walk::list(self.fs, &canon, dir, cap, self.policy.fold)
    }

    pub(crate) fn walk(&self, root: &str, prefix: &str, caps: &WalkCapsArg) -> FResult<WalkReply> {
        let canon = self.allowed(root)?;
        let caps = WalkCaps { max_files: caps.max_files, max_bytes: caps.max_bytes, ms: caps.ms };
        walk::walk(self.fs, &canon, prefix, caps, self.policy.fold)
    }

    /// The whole reply frame.
    pub(crate) fn read_many(&self, root: &str, rels: &[String], options: &ReadOptions) -> FResult<Vec<u8>> {
        let canon = self.allowed(root)?;
        let budget = ReadBudget { per_file: options.per_file, total: options.total };
        let reply = walk::read_many(self.fs, &canon, rels, budget, self.policy.fold)?;
        Ok(walk::encode_frame(&reply))
    }

    pub(crate) fn hash(&self, root: &str, rel: &str) -> FResult<HashReply> {
        let canon = self.allowed(root)?;
        walk::hash(self.fs, &canon, rel, self.policy.fold)
    }
}

// ---------------------------------------------------------------------------
// The Tauri layer
// ---------------------------------------------------------------------------

fn code_text(code: Code) -> String {
    code.as_str().to_owned()
}

#[cfg_attr(not(desktop), allow(dead_code))] // the dialog exists on desktop only
fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64)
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

/// Gate, then `body` on a blocking thread with the real file system.
async fn run<T, B>(app: AppHandle, body: B) -> Result<T, String>
where
    T: Send + 'static,
    B: FnOnce(&Ctx<'_, RealFs, RealOps>) -> FResult<T> + Send + 'static,
{
    platform_gate(cfg!(desktop)).map_err(code_text)?;
    tauri::async_runtime::spawn_blocking(move || {
        let roots_path = roots_path(app.path())?;
        let env = raw_env(app.path());
        let state = app.state::<RootsLock>();
        let ctx = Ctx { fs: &RealFs, ops: &RealOps, lock: &state, roots_path: &roots_path, env: &env, policy: Policy::host() };
        body(&ctx)
    })
    .await
    .map_err(|_| code_text(Code::Io))?
    .map_err(code_text)
}

#[tauri::command]
pub(crate) async fn folder_pick(app: AppHandle) -> Result<PickReply, String> {
    platform_gate(cfg!(desktop)).map_err(code_text)?;
    #[cfg(desktop)]
    {
        use tauri_plugin_dialog::DialogExt;
        let (sender, receiver) = futures::channel::oneshot::channel();
        app.dialog().file().pick_folder(move |picked| {
            let _ = sender.send(picked);
        });
        // The dialog is over before the allow-set lock is taken.
        let picked = receiver.await.map_err(|_| code_text(Code::Io))?;
        let chosen = match picked {
            Some(path) => Some(path.into_path().map_err(|_| code_text(Code::Unusable))?),
            None => None,
        };
        run(app, move |ctx| ctx.pick(chosen, now_ms())).await
    }
    #[cfg(not(desktop))]
    {
        let _ = app;
        Err(code_text(Code::FolderUnsupported))
    }
}

#[tauri::command]
pub(crate) async fn folder_retain(app: AppHandle, keep: Vec<String>) -> Result<RootsReply, String> {
    run(app, move |ctx| Ok(ctx.retain(&keep))).await
}

#[tauri::command]
pub(crate) async fn folder_forget(app: AppHandle, canon: String) -> Result<RootsReply, String> {
    run(app, move |ctx| Ok(ctx.forget(&canon))).await
}

#[tauri::command]
pub(crate) async fn folder_forget_all(app: AppHandle) -> Result<EmptyReply, String> {
    run(app, |ctx| ctx.forget_all()).await
}

#[tauri::command]
pub(crate) async fn folder_check_root(app: AppHandle, root: String) -> Result<OkReply, String> {
    run(app, move |ctx| ctx.check_root(&root)).await
}

#[tauri::command]
pub(crate) async fn folder_list(app: AppHandle, root: String, dir: String, cap: usize) -> Result<ListReply, String> {
    run(app, move |ctx| ctx.list(&root, &dir, cap)).await
}

#[tauri::command]
pub(crate) async fn folder_walk(app: AppHandle, root: String, prefix: String, caps: WalkCapsArg) -> Result<WalkReply, String> {
    run(app, move |ctx| ctx.walk(&root, &prefix, &caps)).await
}

#[tauri::command]
pub(crate) async fn folder_read_many(
    app: AppHandle,
    root: String,
    rels: Vec<String>,
    options: ReadOptions,
) -> Result<tauri::ipc::Response, String> {
    let frame = run(app, move |ctx| ctx.read_many(&root, &rels, &options)).await?;
    Ok(tauri::ipc::Response::new(frame))
}

#[tauri::command]
pub(crate) async fn folder_hash(app: AppHandle, root: String, rel: String) -> Result<HashReply, String> {
    run(app, move |ctx| ctx.hash(&root, &rel)).await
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
    let bytes = decode_body(body).map_err(|_| invalid())?;
    if args.size != bytes.len() as u64 {
        return Err(invalid());
    }
    let token = tmp_digits(&args.tmp).ok_or_else(invalid)?.to_owned();
    let fp = fingerprint("folder_write", &args, &bytes);
    Ok(WriteCall { token, fp, args, body: bytes })
}

/// The same steps for the three JSON write commands, which carry no body.
pub(crate) fn prepare_args<A: Tokened + Serialize>(desktop: bool, op: &str, args: A) -> Result<WriteCall<A>, String> {
    platform_gate(desktop).map_err(code_text)?;
    if !valid_token(args.token()) {
        return Err(code_text(Code::Invalid));
    }
    let token = args.token().to_owned();
    let fp = fingerprint(op, &args, &[]);
    Ok(WriteCall { token, fp, args, body: Vec::new() })
}

/// Runs `body` once for the call's token on a blocking thread through `record`. A
/// join error (the body panicked) is the non-code `outcome-unknown`, never `io`; the
/// record has already settled that token the same way.
pub(crate) async fn settle_write<A, B>(
    record: Arc<WriteRecord>,
    call: WriteCall<A>,
    body: B,
) -> Result<WriteReply, String>
where
    A: Send + 'static,
    B: FnOnce(A, Vec<u8>) -> FResult<WriteReply> + Send + 'static,
{
    let WriteCall { token, fp, args, body: bytes } = call;
    tauri::async_runtime::spawn_blocking(move || record.settle(&token, fp, || body(args, bytes)))
        .await
        .map_err(|_| OUTCOME_UNKNOWN.to_owned())?
}

/// The `Ctx` of `run()` without the gate, for a body already on a blocking thread.
fn with_ctx<T>(app: &AppHandle, body: impl FnOnce(&Ctx<'_, RealFs, RealOps>) -> FResult<T>) -> FResult<T> {
    let roots_path = roots_path(app.path())?;
    let env = raw_env(app.path());
    let state = app.state::<RootsLock>();
    let ctx = Ctx { fs: &RealFs, ops: &RealOps, lock: &state, roots_path: &roots_path, env: &env, policy: Policy::host() };
    body(&ctx)
}

#[tauri::command]
pub(crate) async fn folder_write(app: AppHandle, request: Request<'_>) -> Result<WriteReply, String> {
    let header = request.headers().get(WRITE_ARGS_HEADER).and_then(|value| value.to_str().ok());
    let call = prepare_write(cfg!(desktop), header, request.body())?;
    settle_write(WRITE_RECORD.clone(), call, move |args, bytes| with_ctx(&app, |ctx| ctx.write(&args, &bytes))).await
}

#[tauri::command]
pub(crate) async fn folder_move(
    app: AppHandle,
    root: String,
    from: String,
    to: String,
    expect_pre_hash: String,
    token: String,
) -> Result<WriteReply, String> {
    let call = prepare_args(cfg!(desktop), "folder_move", MoveArgs { root, from, to, expect_pre_hash, token })?;
    settle_write(WRITE_RECORD.clone(), call, move |args, _| with_ctx(&app, |ctx| ctx.mv(&args))).await
}

#[tauri::command]
pub(crate) async fn folder_delete(
    app: AppHandle,
    root: String,
    rel: String,
    expect_pre_hash: String,
    token: String,
) -> Result<WriteReply, String> {
    let call = prepare_args(cfg!(desktop), "folder_delete", DeleteArgs { root, rel, expect_pre_hash, token })?;
    settle_write(WRITE_RECORD.clone(), call, move |args, _| with_ctx(&app, |ctx| ctx.delete(&args))).await
}

#[tauri::command]
pub(crate) async fn folder_remove_temp(
    app: AppHandle,
    root: String,
    dir: String,
    tmp: String,
    token: String,
) -> Result<WriteReply, String> {
    let call = prepare_args(cfg!(desktop), "folder_remove_temp", RemoveTempArgs { root, dir, tmp, token })?;
    settle_write(WRITE_RECORD.clone(), call, move |args, _| with_ctx(&app, |ctx| ctx.remove_temp(&args))).await
}
