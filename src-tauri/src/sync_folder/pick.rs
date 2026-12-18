//! The pick, forget and status commands of the sync folder.
//!
//! - `sync_folder_pick()` -> `{label, overlap, pageReach, driveRoot}` | `{cancelled: true}`
//! - `sync_folder_forget()` -> `{}`
//! - `sync_folder_status()` -> `{state: "none"|"bound"|"unreadable"|"newer", label:
//!   string|null, driveRoot: boolean, running: boolean}`
//!
//! A pick is refused inside or around the application data directories, by path and
//! by identity (`app-data`, or `profile-root` for a spelling of the profile root the
//! path check missed). Drive roots, mount points and floor directories are allowed.
//! `overlap` (the folder meets the folder-roots allow set or a grant) and `pageReach`
//! (the page's own fs scope reaches the folder) never refuse; they only flag. A
//! drive or mount root replies `label: ""` with `driveRoot: true`, so no drive
//! letter or mount path is ever sent. No reply or error carries `canon`.
//!
//! Page reach is a static rule over the bases of the desktop allow scope in
//! `capabilities/desktop.json`, named by `PAGE_REACH_VARS`. Folders the page grants
//! itself at run time through a dialog are not counted.

use std::path::{Path, PathBuf};

use serde::Serialize;
use tauri::path::PathResolver;
use tauri::{AppHandle, Manager, Runtime};

use super::record::{record_file_path, RecordState, RootRec, SyncState};
use super::SyncCode;
use crate::durable_write::{FileOps, RealOps};
#[cfg(desktop)]
use crate::folder_fs::commands::{now_ms, pick_dialog};
use crate::folder_fs::commands::{label_of, raw_env, roots_path};
use crate::folder_fs::grants::{with_both, GrantsLock};
use crate::folder_fs::ident::GrantClass;
use crate::folder_fs::roots::{
    canonical_with_rest, env_idents, protected_by_identity, EnvInput, EnvMode, Policy, RootsLock,
};
use crate::folder_fs::walk::starts_with_components;
use crate::folder_fs::{ident, platform_gate, FolderFs, Kind, RealFs};

/// The variables of the desktop fs allow scope whose base the page can reach.
pub(crate) const PAGE_REACH_VARS: [&str; 2] = ["$APPDATA", "$DOWNLOAD"];

#[cfg_attr(not(desktop), allow(dead_code))] // the dialog exists on desktop only
#[derive(Debug, PartialEq, Serialize)]
#[serde(untagged, rename_all_fields = "camelCase")]
pub(crate) enum PickReply {
    Picked { label: String, overlap: bool, page_reach: bool, drive_root: bool },
    Cancelled { cancelled: bool },
}

#[derive(Debug, PartialEq, Serialize)]
pub(crate) struct EmptyReply {}

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct StatusReply {
    pub(crate) state: &'static str,
    pub(crate) label: Option<String>,
    pub(crate) drive_root: bool,
    pub(crate) running: bool,
}

/// The command bodies over an OS seam, so a test drives them with a fake.
pub(crate) struct SyncCtx<'a, F: FolderFs, O: FileOps> {
    pub(crate) fs: &'a F,
    pub(crate) ops: &'a O,
    pub(crate) state: &'a SyncState,
    pub(crate) record_path: &'a Path,
    pub(crate) roots_lock: &'a RootsLock,
    pub(crate) roots_path: &'a Path,
    pub(crate) grants: &'a GrantsLock,
    pub(crate) env: &'a EnvInput,
    pub(crate) reach_bases: &'a [PathBuf],
    pub(crate) policy: Policy,
}

pub(crate) fn related(a: &Path, b: &Path, fold: bool) -> bool {
    starts_with_components(a, b, fold) || starts_with_components(b, a, fold)
}

/// The label and the drive-root flag of a folder. A drive root is a path with no
/// parent (`E:\`, a UNC share root, `/`) or, where `mount_check` holds, a folder on a
/// device other than its parent's; it sends the empty label, never the drive letter
/// or the mount path.
pub(crate) fn root_shape(canon: &Path, own_dev: u64, parent_dev: u64, mount_check: bool) -> (String, bool) {
    let drive_root = canon.parent().is_none() || (mount_check && own_dev != parent_dev);
    let label = if drive_root { String::new() } else { label_of(canon) };
    (label, drive_root)
}

impl<'a, F: FolderFs, O: FileOps> SyncCtx<'a, F, O> {
    /// `root_shape` over the real devices. A stat failure counts as no mount root.
    fn shape_of(&self, canon: &Path) -> (String, bool) {
        let own = self.fs.lstat(canon).ok().map(|m| m.dev);
        let parent = canon.parent().and_then(|p| self.fs.lstat(p).ok()).map(|m| m.dev);
        let (own, parent) = match (own, parent) {
            (Some(own), Some(parent)) => (own, parent),
            _ => (0, 0),
        };
        root_shape(canon, own, parent, self.policy.mount_check)
    }

    /// The pick after the dialog. `None` is a cancelled dialog. Steps: the chosen
    /// folder, the application data refusal by path, then by identity, the root
    /// shape, the page reach, the overlap, and last the record write under the sync
    /// lock (`busy` during a run, `io` over an unreadable record).
    #[cfg_attr(not(desktop), allow(dead_code))] // the dialog exists on desktop only
    pub(crate) fn pick(&self, chosen: Option<PathBuf>, at: u64) -> Result<PickReply, SyncCode> {
        let Some(chosen) = chosen else {
            return Ok(PickReply::Cancelled { cancelled: true });
        };
        let canon = self.fs.canonicalize(&chosen).map_err(|_| SyncCode::Unusable)?;
        let text = canon.to_str().ok_or(SyncCode::Unusable)?.to_owned();
        match self.fs.lstat(&canon) {
            Ok(meta) if meta.kind == Kind::Dir => {}
            _ => return Err(SyncCode::RootMissing),
        }
        let fold = self.policy.fold;
        let env = self.env.as_ref().map_err(|_| SyncCode::Unusable)?;
        for dir in [&env.app_data, &env.app_local_data] {
            let dir = canonical_with_rest(self.fs, dir).map_err(SyncCode::from)?;
            if related(&canon, &dir, fold) {
                return Err(SyncCode::AppData);
            }
        }
        let class = self.fs.grant_class(&canon);
        let cid = self.fs.dir_ident(&canon).ok();
        let cchain = cid.map(|_| ident::chain(self.fs, &canon)).unwrap_or_default();
        if let (GrantClass::Local, Some(cid)) = (class, &cid) {
            let idents = env_idents(self.fs, self.env, EnvMode::Lenient).map_err(SyncCode::from)?;
            protected_by_identity(&idents, cid, &cchain).map_err(SyncCode::from)?;
        }
        let (label, drive_root) = self.shape_of(&canon);
        let page_reach = self.reach_bases.iter().any(|base| match canonical_with_rest(self.fs, base) {
            Ok(base) => related(&canon, &base, fold),
            Err(_) => false,
        });
        let overlap = with_both(self.roots_lock, self.roots_path, self.ops, self.grants, |roots, registry| {
            roots.canons().any(|root| related(&canon, Path::new(root), fold))
                || registry.overlaps_any(&canon, fold)
                || registry.overlaps_ident(cid.as_ref(), &cchain)
        });
        let root = RootRec::path(text, label_of(&canon), at);
        self.state.pick_root(self.ops, self.record_path, root)?;
        Ok(PickReply::Picked { label, overlap, page_reach, drive_root })
    }

    pub(crate) fn forget(&self) -> Result<EmptyReply, SyncCode> {
        self.state.forget(self.ops, self.record_path)?;
        Ok(EmptyReply {})
    }

    /// The label and `driveRoot` come only from an Ok bound record.
    pub(crate) fn status(&self) -> StatusReply {
        let (record, running) = self.state.observe(self.ops, self.record_path);
        let (state, label, drive_root) = match record {
            RecordState::Missing => ("none", None, false),
            RecordState::Ok(record) => match record.root {
                None => ("none", None, false),
                Some(root) => {
                    let (label, drive_root) = self.shape_of(Path::new(&root.canon));
                    ("bound", Some(label), drive_root)
                }
            },
            RecordState::ReadFailed | RecordState::Unparsable => ("unreadable", None, false),
            RecordState::Newer | RecordState::UnknownKind => ("newer", None, false),
        };
        StatusReply { state, label, drive_root, running }
    }
}

// ---------------------------------------------------------------------------
// The Tauri layer
// ---------------------------------------------------------------------------

fn code_text(code: SyncCode) -> String {
    code.as_str().to_owned()
}

fn gate() -> Result<(), String> {
    platform_gate(cfg!(desktop)).map_err(|code| code_text(SyncCode::from(code)))
}

/// The bases of the desktop allow scope, as the resolver spells them. A resolver
/// error drops that base: the scope skips an unresolved entry too.
pub(crate) fn reach_bases<R: Runtime>(resolver: &PathResolver<R>) -> Vec<PathBuf> {
    PAGE_REACH_VARS
        .iter()
        .filter_map(|var| match *var {
            "$APPDATA" => resolver.app_data_dir().ok(),
            "$DOWNLOAD" => resolver.download_dir().ok(),
            _ => None,
        })
        .collect()
}

/// The context of the real file system, built on a blocking thread.
fn with_sync_ctx<T>(
    app: &AppHandle,
    body: impl FnOnce(&SyncCtx<'_, RealFs, RealOps>) -> Result<T, SyncCode>,
) -> Result<T, SyncCode> {
    let resolver = app.path();
    let local = resolver.app_local_data_dir().map_err(|_| SyncCode::Io)?;
    let record_path = record_file_path(&local);
    let roots_path = roots_path(resolver).map_err(SyncCode::from)?;
    let env = raw_env(resolver);
    let bases = reach_bases(resolver);
    let state = app.state::<SyncState>();
    let roots_lock = app.state::<RootsLock>();
    let grants = app.state::<GrantsLock>();
    let ctx = SyncCtx {
        fs: &RealFs,
        ops: &RealOps,
        state: &state,
        record_path: &record_path,
        roots_lock: &roots_lock,
        roots_path: &roots_path,
        grants: &grants,
        env: &env,
        reach_bases: &bases,
        policy: Policy::host(),
    };
    body(&ctx)
}

/// Gate, then `body` on a blocking thread. Every error is a static code.
async fn run<T, B>(app: AppHandle, body: B) -> Result<T, String>
where
    T: Send + 'static,
    B: FnOnce(&SyncCtx<'_, RealFs, RealOps>) -> Result<T, SyncCode> + Send + 'static,
{
    gate()?;
    tauri::async_runtime::spawn_blocking(move || with_sync_ctx(&app, body))
        .await
        .map_err(|_| code_text(SyncCode::Io))?
        .map_err(code_text)
}

#[tauri::command]
pub(crate) async fn sync_folder_pick(app: AppHandle) -> Result<PickReply, String> {
    gate()?;
    #[cfg(desktop)]
    {
        // No dialog while a run holds the lock.
        if app.state::<SyncState>().running() {
            return Err(code_text(SyncCode::Busy));
        }
        let chosen = pick_dialog(&app).await?;
        run(app, move |ctx| ctx.pick(chosen, now_ms())).await
    }
    #[cfg(not(desktop))]
    {
        let _ = app;
        Err(code_text(SyncCode::FolderUnsupported))
    }
}

#[tauri::command]
pub(crate) async fn sync_folder_forget(app: AppHandle) -> Result<EmptyReply, String> {
    run(app, |ctx| ctx.forget()).await
}

#[tauri::command]
pub(crate) async fn sync_folder_status(app: AppHandle) -> Result<StatusReply, String> {
    run(app, |ctx| Ok(ctx.status())).await
}
