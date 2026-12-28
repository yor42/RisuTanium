//! The sync folder (#410): the record of the picked folder, the pick, forget and
//! status commands, and the run lock. Its commands answer on PCs and on Android
//! (the clean-up and the saved list of deletes on PCs only). Everything here is
//! device-local: no value of this module is part of a `.bin`, `.rtb` or store
//! export.
//!
//! - `record`: `.sync-folder.json`, in `<app_local_data>` on a PC and in the no-backup
//!   folder on Android, its decode states and the process-wide lock every
//!   read-modify-write takes.
//! - `pick`: the pick checks, the command bodies and the Tauri layer.
//! - `sink` and `sink_desktop`: the portable `SyncSink` trait, the names and the pure
//!   listing classification, and the sink over a local folder.
//! - `sink_saf`: the sink over a folder reached through Android's folder access.
//! - `folder_sink`: the one type over both sinks, and the opener of a bound folder.
//! - `selftest_saf` (measurement builds): the device self-test of `sink_saf` on a scratch tree.
//! - `slots`: the marker, the slot files, init, publish and prune of a sealed folder,
//!   and their test-only commands.
//! - `keys`: the key schedule and the wiped holder of the folder's derived keys.
//! - `session`: the key session of a push, its run lock and its reload revoke.
//! - `base`: the device's base record and table files.
//! - `gc`: the evidence about unused files and the ages, with the walk of the trees below it,
//!   and the sweep.
//! - `retention`: which roots the sweep lets go.
//! - `clean`: the confirmed clean-up: the list of damaged and unused files, and what the user
//!   chose from it.
//! - `removed`: the local list of what this PC deleted or moved in the folder, and the
//!   command that saves it to a chosen file.
//! - `check`: the native half of Check and repair: what to read, and what failed.
//! - `view`: the fresh view of the folder, the index cache, locations, `read_objects`
//!   and `need`.
//! - `push`: the state machine of a push and the commands that put objects into packs.
//! - `pull`: the pending pull, the stage commands, the free-space answer and the probe of asset
//!   keys.
//! - `stage`: the pull's stage under `<app_local_data>/sync-stage`: verified copies of folder
//!   envelopes, their reader and the cleanup of orphan stage directories.
//!
//! Every error a command sends to the page is a bare code from `SyncCode::as_str`;
//! no reply carries an absolute path, and the only path component it ever sends is
//! the final one, as `label`.

use std::fmt;

use base64::Engine as _;
use tauri::ipc::InvokeBody;

use crate::folder_fs::commands::WRITE_BODY_FIELD;
use crate::folder_fs::Code;

pub(crate) mod base;
pub(crate) mod check;
pub(crate) mod clean;
pub(crate) mod envelope;
pub(crate) mod folder_sink;
pub(crate) mod gc;
pub(crate) mod ids;
pub(crate) mod keys;
pub(crate) mod pack;
pub(crate) mod pick;
pub(crate) mod policy;
pub(crate) mod pull;
pub(crate) mod push;
pub(crate) mod record;
pub(crate) mod removed;
mod retention;
#[cfg(any(test, feature = "measure"))]
pub(crate) mod selftest_saf;
pub(crate) mod session;
pub(crate) mod sink;
pub(crate) mod sink_desktop;
pub(crate) mod sink_saf;
pub(crate) mod slots;
pub(crate) mod stage;
pub(crate) mod view;

#[cfg(test)]
mod test_mem_sink;
#[cfg(test)]
mod test_util;
#[cfg(test)]
mod tests_base;
#[cfg(test)]
mod tests_check;
#[cfg(test)]
mod tests_clean;
#[cfg(test)]
mod tests_envelope;
#[cfg(test)]
mod tests_folder_sink;
#[cfg(test)]
mod tests_gc;
#[cfg(test)]
mod tests_pack;
#[cfg(test)]
mod tests_pick;
#[cfg(test)]
mod tests_policy;
#[cfg(test)]
mod tests_pull;
#[cfg(test)]
mod tests_push;
#[cfg(test)]
mod tests_record;
#[cfg(test)]
mod tests_removed;
#[cfg(test)]
mod tests_retention;
#[cfg(test)]
mod tests_keys;
#[cfg(test)]
mod tests_scope;
#[cfg(test)]
mod tests_selftest_saf;
#[cfg(test)]
mod tests_session;
#[cfg(test)]
mod tests_sink;
#[cfg(test)]
mod tests_sink_saf;
#[cfg(test)]
mod tests_slots;
#[cfg(test)]
mod tests_stage;
#[cfg(test)]
mod tests_vectors;
#[cfg(test)]
mod tests_view;

/// The gate of the commands that PCs and phones share. The clean-up and the saved list of
/// deletes are not among them and keep the PC's own gate (MC-17280, MC-17363).
pub(crate) fn phone_gate() -> Result<(), String> {
    crate::folder_fs::platform_gate(cfg!(any(desktop, target_os = "android")))
        .map_err(|code| SyncCode::from(code).as_str().to_owned())
}

/// Whether this build takes a byte body as text. Android's bridge sends every call as JSON and
/// takes no raw body, so there the page sends `{ bodyBase64 }`.
pub(crate) const BODY_TEXT_ALLOWED: bool = cfg!(target_os = "android");

/// The bytes of a command that takes bytes: a raw body or, where `text_allowed`, an object with
/// exactly the field `bodyBase64` holding one standard base64 string. Anything else is none. There
/// is no size cap here: each command keeps its own limits on the decoded bytes and answers its own
/// code.
pub(crate) fn sync_body(body: &InvokeBody, text_allowed: bool) -> Option<Vec<u8>> {
    match body {
        InvokeBody::Json(serde_json::Value::Object(map)) if text_allowed => match (map.len(), map.get(WRITE_BODY_FIELD)) {
            (1, Some(serde_json::Value::String(text))) => base64::engine::general_purpose::STANDARD.decode(text).ok(),
            _ => None,
        },
        other => crate::asset_batch::raw_body(other).ok().map(<[u8]>::to_vec),
    }
}

/// Every refusal a sync-folder command can answer. The strings are the wire codes.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum SyncCode {
    FolderUnsupported,
    Busy,
    AppData,
    ProfileRoot,
    RootMissing,
    Unusable,
    Io,
    NotHonoured,
}

impl SyncCode {
    #[cfg(test)]
    pub(crate) const ALL: [SyncCode; 8] = [
        SyncCode::FolderUnsupported,
        SyncCode::Busy,
        SyncCode::AppData,
        SyncCode::ProfileRoot,
        SyncCode::RootMissing,
        SyncCode::Unusable,
        SyncCode::Io,
        SyncCode::NotHonoured,
    ];

    pub(crate) const fn as_str(self) -> &'static str {
        match self {
            SyncCode::FolderUnsupported => "folder-unsupported",
            SyncCode::Busy => "busy",
            SyncCode::AppData => "app-data",
            SyncCode::ProfileRoot => "profile-root",
            SyncCode::RootMissing => "root-missing",
            SyncCode::Unusable => "unusable",
            SyncCode::Io => "io",
            SyncCode::NotHonoured => "not-honoured",
        }
    }
}

/// The code text only, so no formatting of a code can carry anything else.
impl fmt::Debug for SyncCode {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

impl fmt::Display for SyncCode {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

/// The folder-root codes a sync pick can meet keep their wire text; every other
/// code is `unusable`.
impl From<Code> for SyncCode {
    fn from(code: Code) -> SyncCode {
        match code {
            Code::AppData => SyncCode::AppData,
            Code::ProfileRoot => SyncCode::ProfileRoot,
            Code::RootMissing => SyncCode::RootMissing,
            Code::FolderUnsupported => SyncCode::FolderUnsupported,
            Code::Io => SyncCode::Io,
            _ => SyncCode::Unusable,
        }
    }
}
