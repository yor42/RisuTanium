//! What this PC deleted or moved in the sync folder (#410): one JSON line per file in
//! `sync-base-<folderId>-removed.log` beside the base record. At `LOG_LIMIT` the file becomes
//! `.log.1`, replacing the last one.
//!
//! The list is a note and never a condition: a line that cannot be written is left out, no later
//! line of the same call is tried, and the deletes and moves go on as if it had been written. A
//! line holds a file name without a path, and no name at all for a stray, which a user may have
//! named.
//!
//! - `sync_folder_removed_save()` -> `{empty: true}` | `{cancelled: true}` | `{saved: true}`, or
//!   the code `not-honoured`, `app-data`, `io` or `folder-unsupported`
//!
//! It saves the list of the folder the record names to a file chosen in a save dialog, the
//! `.log.1` part first. It takes nothing from the page and no reply carries the text or a path.
//! With neither file no dialog opens. A target inside an application data directory is refused,
//! by path and by identity; a folder that only contains one is allowed.

use std::fs;
use std::io::{self, Read};
use std::path::{Path, PathBuf};

use serde::Serialize;
use tauri::AppHandle;

use super::base::BASE_PREFIX;
use super::pick::SyncCtx;
#[cfg(desktop)]
use super::pick::run;
use super::record::RecordState;
use super::SyncCode;
use crate::durable_write::{write_durable_with, FileOps};
use crate::folder_fs::ident::{self, GrantClass};
use crate::folder_fs::roots::canonical_with_rest;
use crate::folder_fs::walk::starts_with_components;
use crate::folder_fs::FolderFs;

/// The size at which the list rolls over.
pub(super) const LOG_LIMIT: u64 = 1 << 20;

pub(super) const BY_SWEEP: &str = "sweep";
pub(super) const BY_CLEAN: &str = "clean";

/// The room past `LOG_LIMIT` that the reader allows one file: more than one line takes.
pub(super) const LINE_ROOM: u64 = 4096;

/// The name the save dialog suggests.
#[cfg(desktop)]
const SAVE_FILE_NAME: &str = "sync-folder-deletes.jsonl";

/// The current file of the list of `folder`, as the writer and the reader name it.
fn log_path(dir: &Path, folder: &str) -> PathBuf {
    dir.join(format!("{BASE_PREFIX}{folder}-removed.log"))
}

/// The file that was current before the last roll-over.
fn older_path(current: &Path) -> PathBuf {
    let mut older = current.to_path_buf().into_os_string();
    older.push(".1");
    PathBuf::from(older)
}

#[derive(Serialize)]
struct Line<'a> {
    at: u64,
    by: &'a str,
    act: &'a str,
    kind: &'a str,
    name: Option<&'a str>,
    size: u64,
}

/// The list as one call writes it.
pub(super) struct Removed<'a, O: FileOps> {
    ops: &'a O,
    path: PathBuf,
    by: &'static str,
    at: u64,
    failed: bool,
}

impl<'a, O: FileOps> Removed<'a, O> {
    pub(super) fn new(ops: &'a O, dir: &Path, folder: &str, by: &'static str, at: u64) -> Removed<'a, O> {
        let path = log_path(dir, folder);
        Removed { ops, path, by, at, failed: false }
    }

    /// Whether every line so far was written.
    pub(super) fn logged(&self) -> bool {
        !self.failed
    }

    pub(super) fn note(&mut self, act: &str, kind: &str, name: Option<&str>, size: u64) {
        if self.failed {
            return;
        }
        let line = Line { at: self.at, by: self.by, act, kind, name, size };
        self.failed = self.append(&line).is_err();
    }

    fn append(&self, line: &Line<'_>) -> io::Result<()> {
        let mut bytes = serde_json::to_vec(line)?;
        bytes.push(b'\n');
        let mut len = match fs::metadata(&self.path) {
            Ok(meta) => meta.len(),
            Err(e) if e.kind() == io::ErrorKind::NotFound => {
                self.ops.create_empty(&self.path)?;
                0
            }
            Err(e) => return Err(e),
        };
        if len > 0 && len + bytes.len() as u64 > LOG_LIMIT {
            self.ops.rename(&self.path, &older_path(&self.path))?;
            self.ops.create_empty(&self.path)?;
            len = 0;
        }
        self.ops.append(&self.path, len, &bytes)
    }
}

#[cfg_attr(not(desktop), allow(dead_code))] // the dialog exists on desktop only
#[derive(Debug, PartialEq, Serialize)]
#[serde(untagged)]
pub(crate) enum SaveReply {
    Empty { empty: bool },
    Cancelled { cancelled: bool },
    Saved { saved: bool },
}

/// The bytes of one file of the list, `None` when there is no file.
fn read_part<O: FileOps>(ops: &O, path: &Path) -> Result<Option<Vec<u8>>, SyncCode> {
    let reader = match ops.open_read(path) {
        Ok(reader) => reader,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(_) => return Err(SyncCode::Io),
    };
    let mut bytes = Vec::new();
    reader.take(LOG_LIMIT + LINE_ROOM).read_to_end(&mut bytes).map_err(|_| SyncCode::Io)?;
    Ok(Some(bytes))
}

/// The list to save, the older part first, or `None` when this PC has neither file. The
/// folder id comes from the record only: no entry, or more than one, is `not-honoured`.
#[cfg_attr(not(desktop), allow(dead_code))] // the dialog exists on desktop only
pub(super) fn collect<F: FolderFs, O: FileOps>(ctx: &SyncCtx<'_, F, O>) -> Result<Option<Vec<u8>>, SyncCode> {
    let record = match ctx.state.observe(ctx.ops, ctx.record_path).0 {
        RecordState::Ok(record) => record,
        RecordState::ReadFailed => return Err(SyncCode::Io),
        _ => return Err(SyncCode::NotHonoured),
    };
    let mut ids = record.folders.keys();
    let folder = match (ids.next(), ids.next()) {
        (Some(folder), None) => folder,
        _ => return Err(SyncCode::NotHonoured),
    };
    // On a PC the record and the list lie in the same directory. A phone keeps its record
    // elsewhere, so this placement holds for a PC only.
    let dir = ctx.record_path.parent().ok_or(SyncCode::Io)?;
    let current = log_path(dir, folder);
    let older = read_part(ctx.ops, &older_path(&current))?;
    let newer = read_part(ctx.ops, &current)?;
    Ok(match (older, newer) {
        (None, None) => None,
        (older, newer) => {
            let mut list = older.unwrap_or_default();
            list.extend(newer.unwrap_or_default());
            Some(list)
        }
    })
}

/// Whether the canonical directory `parent` is an application data directory or lies inside
/// one, by path and then, for a local directory, by identity. A directory that only contains
/// one does not count.
#[cfg_attr(not(desktop), allow(dead_code))] // the dialog exists on desktop only
pub(super) fn in_app_data<F: FolderFs, O: FileOps>(ctx: &SyncCtx<'_, F, O>, parent: &Path) -> Result<bool, SyncCode> {
    let env = ctx.env.as_ref().map_err(|_| SyncCode::Io)?;
    let mut dirs = Vec::new();
    for dir in [&env.app_data, &env.app_local_data] {
        dirs.push(canonical_with_rest(ctx.fs, dir).map_err(|_| SyncCode::Io)?);
    }
    if dirs.iter().any(|dir| starts_with_components(parent, dir, ctx.policy.fold)) {
        return Ok(true);
    }
    if ctx.fs.grant_class(parent) != GrantClass::Local {
        return Ok(false);
    }
    let chain = ident::chain(ctx.fs, parent);
    Ok(dirs.iter().any(|dir| match ctx.fs.dir_ident(dir) {
        Ok(app) => chain.iter().any(|step| ident::same_dir(&app, step)),
        Err(_) => false,
    }))
}

/// The save after the dialog. `None` is a cancelled dialog. An existing file of the chosen
/// name is replaced whole, or left as it was.
#[cfg_attr(not(desktop), allow(dead_code))] // the dialog exists on desktop only
pub(super) fn save<F: FolderFs, O: FileOps>(
    ctx: &SyncCtx<'_, F, O>,
    chosen: Option<PathBuf>,
    list: &[u8],
) -> Result<SaveReply, SyncCode> {
    let Some(chosen) = chosen else {
        return Ok(SaveReply::Cancelled { cancelled: true });
    };
    let name = chosen.file_name().ok_or(SyncCode::Io)?;
    let parent = chosen.parent().ok_or(SyncCode::Io)?;
    let parent = ctx.fs.canonicalize(parent).map_err(|_| SyncCode::Io)?;
    if in_app_data(ctx, &parent)? {
        return Err(SyncCode::AppData);
    }
    // A failed directory flush is `Ok(false)`: the file is written.
    write_durable_with(ctx.ops, &parent.join(name), list).map_err(|_| SyncCode::Io)?;
    Ok(SaveReply::Saved { saved: true })
}

/// The native save dialog; `None` is a cancel.
#[cfg(desktop)]
async fn save_dialog(app: &AppHandle) -> Result<Option<PathBuf>, String> {
    use tauri_plugin_dialog::DialogExt;
    let failed = || SyncCode::Io.as_str().to_owned();
    let (sender, receiver) = futures::channel::oneshot::channel();
    app.dialog().file().set_file_name(SAVE_FILE_NAME).save_file(move |picked| {
        let _ = sender.send(picked);
    });
    match receiver.await.map_err(|_| failed())? {
        Some(path) => Ok(Some(path.into_path().map_err(|_| failed())?)),
        None => Ok(None),
    }
}

/// PCs only: phones never get this list (MC-17363).
fn gate() -> Result<(), String> {
    crate::folder_fs::platform_gate(cfg!(desktop)).map_err(|code| SyncCode::from(code).as_str().to_owned())
}

#[tauri::command]
pub(crate) async fn sync_folder_removed_save(app: AppHandle) -> Result<SaveReply, String> {
    gate()?;
    #[cfg(desktop)]
    {
        let Some(list) = run(app.clone(), |ctx| collect(ctx)).await? else {
            return Ok(SaveReply::Empty { empty: true });
        };
        let chosen = save_dialog(&app).await?;
        run(app, move |ctx| save(ctx, chosen, &list)).await
    }
    #[cfg(not(desktop))]
    {
        let _ = app;
        Err(SyncCode::FolderUnsupported.as_str().to_owned())
    }
}
