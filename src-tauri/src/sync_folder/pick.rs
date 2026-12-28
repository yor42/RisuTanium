//! The pick, forget, status and set-name commands of the sync folder.
//!
//! - `sync_folder_pick()` -> `{label, overlap, pageReach, driveRoot}` | `{cancelled: true}`
//! - `sync_folder_forget()` -> `{}`
//! - `sync_folder_status()` -> `{state: "none"|"bound"|"unreadable"|"newer", label:
//!   string|null, driveRoot: boolean, running: boolean, paired: boolean, name:
//!   string|null, hostName: string|null, tag: string|null}`
//! - `sync_folder_set_name(name)` -> `{saved: boolean}`, or the code `bad-name`
//!
//! `paired` says that the record of a bound folder has a folder entry, which the first
//! session writes. `name` is this PC's name in that entry. `set_name` saves nothing
//! (`saved: false`) while there is no entry. `tag` is the install tag of a readable
//! record and null otherwise: status writes nothing, so there is none before the first
//! pick. `name` and `hostName` follow the rule of `clean_name`.
//!
//! A pick is refused inside or around the application data directories, by path and
//! by identity (`app-data`, or `profile-root` for a spelling of the profile root the
//! path check missed). Drive roots, mount points and floor directories are allowed.
//! `overlap` (the folder meets the folder-roots allow set or a grant) and `pageReach`
//! (the page's own fs scope reaches the folder) never refuse; they only flag. A
//! drive or mount root replies `label: ""` with `driveRoot: true`, so no drive
//! letter or mount path is ever sent. No reply or error carries `canon`.
//!
//! On Android the folder is a document tree (`phone_pick`, `phone_forget`): the reply has
//! the same shape with every flag false, the refusals are `PhonePickCode`, and `status`
//! takes the label from the record without looking at the folder.
//!
//! Page reach is a static rule over the bases of the desktop allow scope in
//! `capabilities/desktop.json`, named by `PAGE_REACH_VARS`. Folders the page grants
//! itself at run time through a dialog are not counted.

use std::path::{Path, PathBuf};

use serde::Serialize;
use serde_json::{Map, Value};
use tauri::path::PathResolver;
use tauri::{AppHandle, Manager, Runtime};

use super::record::{record_path, RecordState, RootRec, SyncState};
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
use crate::folder_fs::{ident, Code, FolderFs, Kind, RealFs};
use crate::saf_tree::authority::{PickReply as SafPickReply, SyncPickError};
use crate::saf_tree::plugin as saf;
use crate::saf_tree::refuse::PickRefusal;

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
    pub(crate) paired: bool,
    pub(crate) name: Option<String>,
    pub(crate) host_name: Option<String>,
    pub(crate) tag: Option<String>,
}

impl StatusReply {
    /// The reply with the computer name, under the same rule as a typed name. A name
    /// that could not be read or breaks the rule is null.
    pub(crate) fn with_host(mut self, raw: Option<String>) -> StatusReply {
        self.host_name = raw.and_then(|raw| clean_name(&raw).map(str::to_owned));
        self
    }
}

#[derive(Debug, PartialEq, Serialize)]
pub(crate) struct SetNameReply {
    pub(crate) saved: bool,
}

/// Why `sync_folder_set_name` refused. The strings are the wire codes.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum SetNameCode {
    /// The name breaks the rule of `clean_name`.
    BadName,
    Sync(SyncCode),
}

impl SetNameCode {
    pub(crate) const fn as_str(self) -> &'static str {
        match self {
            SetNameCode::BadName => "bad-name",
            SetNameCode::Sync(code) => code.as_str(),
        }
    }
}

/// Why a pick on a phone did not bind. The strings are the wire codes.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum PhonePickCode {
    /// The folder overlaps a workspace folder.
    Overlap,
    /// A place a phone cannot sync to: another provider, or a whole card, drive or storage
    /// (MC-17364).
    PickPlace,
    Sync(SyncCode),
}

impl PhonePickCode {
    pub(crate) const fn as_str(self) -> &'static str {
        match self {
            PhonePickCode::Overlap => "overlap",
            PhonePickCode::PickPlace => "pick-place",
            PhonePickCode::Sync(code) => code.as_str(),
        }
    }
}

fn phone_code(error: SyncPickError<SyncCode>) -> PhonePickCode {
    let code = match error {
        SyncPickError::Refused(PickRefusal::Overlap) => return PhonePickCode::Overlap,
        SyncPickError::Refused(PickRefusal::ProviderUnsupported | PickRefusal::DriveRoot) => {
            return PhonePickCode::PickPlace
        }
        SyncPickError::Refused(PickRefusal::AppData) => SyncCode::AppData,
        SyncPickError::Refused(PickRefusal::Invalid | PickRefusal::FloorDir | PickRefusal::Unverifiable) => {
            SyncCode::Unusable
        }
        // A grant that could not be taken.
        SyncPickError::Failed(Code::Unverifiable) => SyncCode::Unusable,
        SyncPickError::Failed(Code::FolderUnsupported) => SyncCode::FolderUnsupported,
        SyncPickError::Failed(_) => SyncCode::Io,
        SyncPickError::Sync(code) => code,
    };
    PhonePickCode::Sync(code)
}

/// The pick of a phone, in place of the folder dialog and `SyncCtx::pick`.
pub(crate) async fn phone_pick<R: Runtime>(app: AppHandle<R>) -> Result<PickReply, PhonePickCode> {
    match saf::pick_sync(app).await.map_err(phone_code)? {
        SafPickReply::Cancelled => Ok(PickReply::Cancelled { cancelled: true }),
        SafPickReply::Picked { label, .. } => {
            Ok(PickReply::Picked { label, overlap: false, page_reach: false, drive_root: false })
        }
    }
}

/// The forget of a phone: the record, then the folder's row and grant.
pub(crate) async fn phone_forget<R: Runtime>(app: AppHandle<R>) -> Result<EmptyReply, SyncCode> {
    saf::forget_sync(app).await?;
    Ok(EmptyReply {})
}

/// The longest PC name, in characters. A character is a Unicode scalar value, what
/// `str::chars` yields, so the page counts `[...name].length` and not `name.length`.
pub(crate) const NAME_MAX_CHARS: usize = 64;

/// The PC name rule: `raw` without the whitespace around it (`str::trim`), when 1 to
/// `NAME_MAX_CHARS` characters are left and none is a control character (Unicode
/// category Cc, `/\p{Cc}/u` on the page). `None` otherwise; a name is never cut.
pub(crate) fn clean_name(raw: &str) -> Option<&str> {
    let name = raw.trim();
    let fits = (1..=NAME_MAX_CHARS).contains(&name.chars().count());
    (fits && !name.chars().any(char::is_control)).then_some(name)
}

/// The name in the record's folder entry. `bind` writes only into an empty map, so a
/// record holds one entry. A value that is no string or is not exactly what
/// `clean_name` answers for it is no name, and the record stays usable.
fn stored_name(folders: &Map<String, Value>) -> Option<String> {
    let name = folders.values().next()?.get("name")?.as_str()?;
    (clean_name(name) == Some(name)).then(|| name.to_owned())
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

    /// The label, `driveRoot`, `paired` and `name` come only from an Ok bound record,
    /// `tag` from any Ok record. Writes nothing. `hostName` is left to `with_host`.
    pub(crate) fn status(&self) -> StatusReply {
        let (record, running) = self.state.observe(self.ops, self.record_path);
        let mut reply = StatusReply {
            state: "none",
            label: None,
            drive_root: false,
            running,
            paired: false,
            name: None,
            host_name: None,
            tag: None,
        };
        match record {
            RecordState::Missing => {}
            RecordState::Ok(record) => {
                reply.tag = Some(record.device_tag);
                if let Some(root) = record.root {
                    // A tree key is no path: its label is the stored one.
                    let (label, drive_root) = if root.is_saf() {
                        (root.label.clone(), false)
                    } else {
                        self.shape_of(Path::new(&root.canon))
                    };
                    reply.state = "bound";
                    reply.label = Some(label);
                    reply.drive_root = drive_root;
                    reply.paired = !record.folders.is_empty();
                    reply.name = stored_name(&record.folders);
                }
            }
            RecordState::ReadFailed | RecordState::Unparsable => reply.state = "unreadable",
            RecordState::Newer | RecordState::UnknownKind => reply.state = "newer",
        }
        reply
    }

    /// Names this PC in the folder entry. While there is no entry `saved` is false and
    /// nothing is written. This never waits on a session: a run is a flag, not a held
    /// lock, and the record lock is held only for one read and write.
    pub(crate) fn set_name(&self, name: &str) -> Result<SetNameReply, SetNameCode> {
        let name = clean_name(name).ok_or(SetNameCode::BadName)?;
        let unpaired = match self.state.observe(self.ops, self.record_path).0 {
            RecordState::Missing => true,
            RecordState::Ok(record) => record.folders.is_empty(),
            // `update` answers the code of an unreadable or newer record.
            _ => false,
        };
        if unpaired {
            return Ok(SetNameReply { saved: false });
        }
        let mut saved = false;
        self.state
            .update(self.ops, self.record_path, |folders| {
                if let Some(Value::Object(entry)) = folders.values_mut().next() {
                    entry.insert("name".to_owned(), Value::String(name.to_owned()));
                    saved = true;
                }
            })
            .map_err(SetNameCode::Sync)?;
        Ok(SetNameReply { saved })
    }
}

// ---------------------------------------------------------------------------
// The Tauri layer
// ---------------------------------------------------------------------------

fn code_text(code: SyncCode) -> String {
    code.as_str().to_owned()
}

pub(super) fn gate() -> Result<(), String> {
    super::phone_gate()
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
    let record_path = record_path(app)?;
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
pub(super) async fn run<T, B>(app: AppHandle, body: B) -> Result<T, String>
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
    // A phone has the system's tree picker in place of the folder dialog.
    if cfg!(target_os = "android") {
        return phone_pick(app).await.map_err(|code| code.as_str().to_owned());
    }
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
    gate()?;
    // A phone's folder has a row and a grant to drop besides the record.
    if cfg!(target_os = "android") {
        return phone_forget(app).await.map_err(code_text);
    }
    run(app, |ctx| ctx.forget()).await
}

/// The computer name of this PC. The read panics when the OS call fails; that is no
/// name, not a failed status. A phone gives none, so the name field starts empty there.
fn read_host() -> Option<String> {
    if cfg!(target_os = "android") {
        return None;
    }
    std::panic::catch_unwind(tauri_plugin_os::hostname).ok()
}

#[tauri::command]
pub(crate) async fn sync_folder_status(app: AppHandle) -> Result<StatusReply, String> {
    run(app, |ctx| Ok(ctx.status().with_host(read_host()))).await
}

#[tauri::command]
pub(crate) async fn sync_folder_set_name(app: AppHandle, name: String) -> Result<SetNameReply, String> {
    run(app, move |ctx| Ok(ctx.set_name(&name)))
        .await?
        .map_err(|code| code.as_str().to_owned())
}
