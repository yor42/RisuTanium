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
//! - `folder_hash({root, rel: string})` -> `{hash, size}`
//!
//! Order in every command but pick, retain, forget and forget_all: the platform
//! gate, the allow set (byte-exact, before any `FolderFs` call), the root check,
//! then the operation (grammar, floor, resolver).

use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::path::PathResolver;
use tauri::{AppHandle, Manager, Runtime};

use super::roots::{
    check_pick, check_root, roots_file_path, with_roots_ops, EnvInput, Policy, RawEnv, RootsLock,
};
use super::walk::{self, HashReply, ListReply, ReadBudget, WalkCaps, WalkReply};
use super::{platform_gate, Code, FResult, FolderFs, RealFs};
use crate::durable_write::{FileOps, RealOps};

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
    fn allowed(&self, root: &str) -> FResult<PathBuf> {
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
