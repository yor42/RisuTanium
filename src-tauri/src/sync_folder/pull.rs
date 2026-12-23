//! The native half of a pull (#410 S4a): the pending pull in the base record, the stage
//! commands, the free-space answer and the probe of asset keys.
//!
//! - `pull_begin` makes the pending pull one immediate durable record write. The record
//!   refusals come first and write and delete nothing; only then do the stage directories no
//!   pull pending names go, and the record is written once.
//! - `pull_add_replacing` and `pull_drop` stop on a newer record or view before they touch
//!   anything. `pull_drop` writes the cleared record before it deletes the stage.
//! - `stage_objects` copies verified envelopes into the stage of one snapshot and
//!   `stage_read` answers one authenticated chunk of a staged copy.
//! - `pull_free` answers the free bytes of the two file systems a pull writes to.
//! - `pull_probe_keys` answers, per asset key, whether this PC's app data holds a folder, any
//!   other entry, nothing, or no name this PC can store at the key. The page never sees a path.
//!
//! Every error is a static code from `SessionCode`; no reply carries a path or a file system
//! message. The run lock and the session lease are the caller's, as for every sync command.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;

use serde::{Deserialize, Serialize};
use tauri::AppHandle;

use super::base::{BaseFile, BaseState, PullPre, PullTarget, Replacing};
use super::envelope::{Entry, ObjKeys};
use super::ids::{Id32, ID32_LEN};
use super::push::{asset_path, AssetEnv, KEY_CAP};
use super::session::{usable_base, Lease, SessionCode, SessionState};
use super::sink::{Id26, ObjName, SinkCode, SyncSink};
use super::sink_desktop::free_bytes_of;
use super::stage::{cleanup_stages, remove_stage, snap_stage_dir, stage_envelope, stage_object, stage_read_chunk, StageErr, StageReadErr};
use super::view::{
    now_ms, plan_ranges, read_at, read_order, token_of, tried_order, BadSet, Span, ViewData, MAX_REQUEST_OIDS, RANGE_MAX, STATUS_DAMAGED,
    STATUS_MISSING, STATUS_OK,
};
use crate::durable_write::FileOps;

/// The largest body `pull_probe_keys` takes.
pub(crate) const PROBE_BODY_CAP: usize = 4 << 20;
/// The probe answers for a key: nothing there, any entry that is not a folder, a folder, a path the host cannot name.
pub(crate) const PROBE_ABSENT: u8 = 0;
pub(crate) const PROBE_FILE: u8 = 1;
pub(crate) const PROBE_FOLDER: u8 = 2;
/// A key whose path this host cannot name (a name or a path over its limit): no entry can exist
/// at it and none can be created, so the key is one this PC cannot store.
pub(crate) const PROBE_CANNOT: u8 = 3;
/// `stage_objects` answers per oid.
pub(crate) const STAGED: u8 = STATUS_OK;
/// The largest byte count a JavaScript number holds exactly (2^53 - 1).
const MAX_JS_SAFE_BYTES: u64 = (1 << 53) - 1;

// ---------------------------------------------------------------- the record

/// Precondition 1 for a pull command: a record this build cannot use, or a view holding
/// anything a newer build wrote, stops the call before it writes or deletes anything. A
/// `newer` answer also ends the session's writes. Answers the parsed record, `None` when
/// there is none.
fn stop_stale(lease: &mut Lease<'_>, ops: &impl FileOps) -> Result<Option<BaseFile>, SessionCode> {
    let state = lease.session_mut().load_base(ops).clone();
    let checked = match (lease.session().run_view().data(), &state) {
        (None, _) => Err(SessionCode::Order),
        (Some(_), BaseState::Ok(_) | BaseState::Missing) if lease.session().run_view().newer() => Err(SessionCode::Newer),
        (Some(_), BaseState::Ok(_) | BaseState::Missing) => Ok(()),
        (Some(_), other) => Err(usable_base(other).err().unwrap_or(SessionCode::Internal)),
    };
    if let Err(code) = checked {
        if code == SessionCode::Newer {
            lease.session_mut().stop_writes();
        }
        return Err(code);
    }
    Ok(match state {
        BaseState::Ok(file) => Some(file),
        _ => None,
    })
}

/// Writes `next` as the record durably and makes it the session's copy. A failed write leaves
/// both as they were.
fn write_record<O: FileOps>(lease: &mut Lease<'_>, ops: &O, next: BaseFile) -> Result<(), SessionCode> {
    let parts = lease.session_mut().push_parts();
    parts.store.write(ops, &next).map_err(SessionCode::from)?;
    *parts.base = Some(BaseState::Ok(next));
    *parts.dirty = false;
    Ok(())
}

/// Whether the view holds a root file named `snap`, in any state.
fn root_in_view(view: &ViewData, snap: &Id26) -> bool {
    view.roots.iter().any(|root| root.snap == *snap)
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct BeginBody {
    snap_id: String,
    target: PullTarget,
    pre: PullPre,
}

/// What `pull_begin` tells the page.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PullBeginReply {
    /// The packs of a push pending this pull carries on.
    pub(crate) packs: usize,
}

/// `pull_begin`: the pending pull is durable when it answers. In order: a record or view that
/// stops (`newer`, `base-damaged`, `io`), a pull pending, a push pending with a `choice`, a
/// push pending whose root is in the view and has not failed verification; each refusal writes
/// and deletes nothing. Then the stage directories no pull pending names go, and one record
/// write carries a push pending's packs on when its root is absent or failed verification.
/// The body's `snapId` is not looked up in the view: the page sends only a target it found.
pub(crate) fn run_pull_begin<O: FileOps>(lease: &mut Lease<'_>, ops: &O, body: &[u8], now: u64) -> Result<PullBeginReply, SessionCode> {
    lease.checkpoint()?;
    let body: BeginBody = serde_json::from_slice(body).map_err(|_| SessionCode::BadRequest)?;
    let snap = Id26::parse(&body.snap_id).ok_or(SessionCode::BadRequest)?;
    let file = stop_stale(lease, ops)?;
    let mut next = file.clone().unwrap_or_else(|| BaseFile::fresh(lease.session().folder_id()));
    let packs = {
        let Some(view) = lease.session().run_view().data() else {
            return Err(SessionCode::Order);
        };
        next.begin_pull(&snap, body.target, body.pre, &|root| root_in_view(view, root), now).map_err(SessionCode::from)?
    };
    // The refusals passed: only now may anything be deleted. The record the command found is
    // the one the stage cleanup reads.
    {
        let session = lease.session();
        let state = file.map_or(BaseState::Missing, BaseState::Ok);
        cleanup_stages(session.store().dir(), session.folder_id(), &state);
    }
    write_record(lease, ops, next)?;
    Ok(PullBeginReply { packs })
}

/// `pull_add_replacing`: names an item the pull will replace, once per (kind, ref), in one
/// durable write. An identical entry already there is a success that writes nothing; a
/// different one is `internal`; a list that no longer fits the record, or a ref over its kind's bound (`ASSET_REF_CAP`, `REF_CAP`),
/// is `io`; without a pull pending the call is `order`.
pub(crate) fn run_pull_add_replacing<O: FileOps>(lease: &mut Lease<'_>, ops: &O, body: &[u8]) -> Result<(), SessionCode> {
    lease.checkpoint()?;
    let entry: Replacing = serde_json::from_slice(body).map_err(|_| SessionCode::BadRequest)?;
    let Some(file) = stop_stale(lease, ops)? else {
        return Err(SessionCode::Order);
    };
    let mut next = file;
    if next.add_replacing(entry).map_err(SessionCode::from)? {
        write_record(lease, ops, next)?;
    }
    Ok(())
}

/// `pull_drop`: clears a pull pending that has not started to commit in one durable write,
/// then deletes its stage. A crash between the two leaves an orphan stage the next run removes.
pub(crate) fn run_pull_drop<O: FileOps>(lease: &mut Lease<'_>, ops: &O) -> Result<(), SessionCode> {
    lease.checkpoint()?;
    let Some(file) = stop_stale(lease, ops)? else {
        return Err(SessionCode::Order);
    };
    let mut next = file;
    let snap = next.drop_pull().map_err(SessionCode::from)?;
    write_record(lease, ops, next)?;
    if let Some(snap) = snap {
        let session = lease.session();
        remove_stage(session.store().dir(), session.folder_id(), &snap);
    }
    Ok(())
}

// ---------------------------------------------------------------- the stage commands

/// A body of an id and the oids, or an id, an oid and a chunk number.
fn snap_of(body: &[u8]) -> Result<(Id26, &[u8]), SessionCode> {
    let (text, rest) = body.split_at_checked(26).ok_or(SessionCode::BadRequest)?;
    let snap = std::str::from_utf8(text).ok().and_then(Id26::parse).ok_or(SessionCode::BadRequest)?;
    Ok((snap, rest))
}

fn oids_of(raw: &[u8]) -> Result<Vec<Id32>, SessionCode> {
    if raw.len() % ID32_LEN != 0 || raw.len() / ID32_LEN > MAX_REQUEST_OIDS {
        return Err(SessionCode::BadRequest);
    }
    Ok(raw
        .chunks_exact(ID32_LEN)
        .map(|chunk| {
            let mut oid = [0u8; ID32_LEN];
            oid.copy_from_slice(chunk);
            Id32(oid)
        })
        .collect())
}

/// Stages each oid of `oids` under `dir` from its locations, those in `bad` last; a location
/// that fails to open is added to `bad`. Answers one status per oid in request order: staged,
/// missing (no location left) or damaged (none opened). The first location not in `bad` of
/// each oid is read coalesced per pack, as `read_objects` does, and each member envelope is
/// authenticated chunk by chunk out of the range, so memory stays at one range plus one chunk.
/// An oid whose range failed, or whose bytes did not stage, and every oid above `RANGE_MAX`,
/// is staged again alone from every location in folder order; a range failure marks nothing
/// in `bad` by itself.
pub(crate) fn stage_all<S: SyncSink, O: FileOps>(
    sink: &S,
    ops: &O,
    keys: &ObjKeys,
    view: &ViewData,
    bad: &mut BadSet,
    dir: &Path,
    oids: &[Id32],
    revoked: &dyn Fn() -> bool,
) -> Result<Vec<u8>, SessionCode> {
    let mut out = vec![STATUS_MISSING; oids.len()];
    let mut spans: Vec<Span> = Vec::new();
    let mut span_oid: Vec<usize> = Vec::new();
    let mut entries: Vec<Entry> = Vec::new();
    let mut again = vec![false; oids.len()];
    for (i, oid) in oids.iter().enumerate() {
        let Some(locs) = view.locations.get(oid) else {
            continue;
        };
        match locs.iter().find(|loc| !bad.contains(&loc.pack, oid) && loc.entry.validate().is_ok()) {
            Some(loc) => {
                spans.push(Span { pack: loc.pack.clone(), offset: loc.entry.offset, len: loc.entry.len });
                span_oid.push(i);
                entries.push(loc.entry);
            }
            None => again[i] = true,
        }
    }
    for range in plan_ranges(&spans) {
        if revoked() {
            return Err(SessionCode::SessionGone);
        }
        let members: Vec<usize> = range.members.iter().map(|m| span_oid[*m]).collect();
        if range.end - range.start > RANGE_MAX {
            members.iter().for_each(|i| again[*i] = true);
            continue;
        }
        let bytes = match read_at(sink, &ObjName::Pack(range.pack.clone()), range.start, range.end - range.start) {
            Ok(bytes) => bytes,
            Err(e) if matches!(e.code(), SinkCode::NotFound | SinkCode::PastEof) => {
                members.iter().for_each(|i| again[*i] = true);
                continue;
            }
            Err(_) => return Err(SessionCode::Io),
        };
        for &member in &range.members {
            let (entry, i) = (&entries[member], span_oid[member]);
            let base = entry.offset - range.start;
            let mut slice = |at: u64, len: u64| {
                let from = usize::try_from(base + at).map_err(|_| StageErr::Damaged)?;
                let to = from.checked_add(usize::try_from(len).map_err(|_| StageErr::Damaged)?).ok_or(StageErr::Damaged)?;
                bytes.get(from..to).map(<[u8]>::to_vec).ok_or(StageErr::Damaged)
            };
            match stage_envelope(ops, keys, dir, entry, revoked, &mut slice) {
                Ok(()) => out[i] = STAGED,
                Err(StageErr::Damaged | StageErr::Missing) => again[i] = true,
                Err(StageErr::Revoked) => return Err(SessionCode::SessionGone),
                Err(StageErr::Io) => return Err(SessionCode::Io),
            }
        }
    }
    for i in read_order(view, bad, oids).into_iter().filter(|i| again[*i]) {
        let oid = &oids[i];
        let Some(locs) = view.locations.get(oid) else {
            continue;
        };
        let mut damaged = false;
        let mut staged = false;
        for loc in tried_order(locs, oid, bad) {
            match stage_object(sink, ops, keys, dir, &loc.pack, &loc.entry, revoked) {
                Ok(()) => {
                    staged = true;
                    break;
                }
                Err(StageErr::Damaged) => {
                    bad.add(&loc.pack, *oid);
                    damaged = true;
                }
                Err(StageErr::Missing) => {}
                Err(StageErr::Revoked) => return Err(SessionCode::SessionGone),
                Err(StageErr::Io) => return Err(SessionCode::Io),
            }
        }
        out[i] = if staged {
            STAGED
        } else if damaged {
            STATUS_DAMAGED
        } else {
            STATUS_MISSING
        };
    }
    Ok(out.iter().zip(oids).flat_map(|(status, oid)| std::iter::once(*status).chain(oid.as_bytes().iter().copied())).collect())
}

/// `stage_objects`: the body is the snapId (26 ASCII bytes) and the oids back to back; the
/// reply is `status u8 | oid[32]` per oid in request order, the status 0 (staged), 1 (missing)
/// or 2 (damaged). More than `MAX_REQUEST_OIDS` oids refuse the whole request before anything
/// is staged. The failing locations found before an answer or a stop are kept.
pub(crate) fn run_stage_objects<O: FileOps>(lease: &mut Lease<'_>, ops: &O, body: &[u8]) -> Result<Vec<u8>, SessionCode> {
    lease.checkpoint()?;
    let (snap, raw) = snap_of(body)?;
    let oids = oids_of(raw)?;
    let flag = lease.revoked_flag();
    let revoked = move || flag.load(Ordering::SeqCst);
    let dir = {
        let session = lease.session();
        snap_stage_dir(session.store().dir(), session.folder_id(), &snap)
    };
    let (result, changed) = {
        let parts = lease.session_mut().parts();
        let obj = match (parts.keys.id(), parts.keys.enc()) {
            (Some(id), Some(enc)) => ObjKeys { id, enc },
            _ => return Err(SessionCode::SessionGone),
        };
        let Some((view, bad)) = parts.run_view.split() else {
            return Err(SessionCode::Order);
        };
        let before = bad.clone();
        let result = stage_all(parts.sink, ops, &obj, view, bad, &dir, &oids, &revoked);
        (result, *bad != before)
    };
    if changed {
        lease.session_mut().persist_view_state(ops);
    }
    match result {
        Ok(reply) => Ok(reply),
        Err(code) => {
            if code == SessionCode::SessionGone {
                let _ = lease.checkpoint();
            }
            Err(code)
        }
    }
}

/// `stage_read`: the body is the snapId (26 ASCII bytes), the oid (32 bytes) and the chunk
/// number (`u32le`); the reply is `status u8` and, for status 0, the chunk's plaintext. Status
/// 1 is a stage file that is absent or has no v1 header, status 2 a chunk that does not open,
/// a file that ends inside it or a chunk past the last. Any other read failure is `io`.
/// Nothing is recorded in `bad`: a stage file is no folder location.
pub(crate) fn run_stage_read(lease: &mut Lease<'_>, body: &[u8]) -> Result<Vec<u8>, SessionCode> {
    lease.checkpoint()?;
    let (snap, rest) = snap_of(body)?;
    if rest.len() != ID32_LEN + 4 {
        return Err(SessionCode::BadRequest);
    }
    let mut oid = [0u8; ID32_LEN];
    oid.copy_from_slice(&rest[..ID32_LEN]);
    let chunk = u32::from_le_bytes(rest[ID32_LEN..].try_into().map_err(|_| SessionCode::BadRequest)?);
    let session = lease.session();
    let dir = snap_stage_dir(session.store().dir(), session.folder_id(), &snap);
    let keys = session.obj_keys()?;
    match stage_read_chunk(&keys, &dir, &Id32(oid), u64::from(chunk)) {
        Ok(plain) => {
            let mut out = Vec::with_capacity(1 + plain.len());
            out.push(STATUS_OK);
            out.extend_from_slice(&plain);
            Ok(out)
        }
        Err(StageReadErr::Missing) => Ok(vec![STATUS_MISSING]),
        Err(StageReadErr::Damaged) => Ok(vec![STATUS_DAMAGED]),
        Err(StageReadErr::Io) => Err(SessionCode::Io),
    }
}

// ---------------------------------------------------------------- free space

/// The free bytes of the file system under the app data directory (asset and inlay writes)
/// and under the app local data directory (the stage); `None` for one that cannot be read.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct FreeReply {
    pub(crate) app_data: Option<u64>,
    pub(crate) stage: Option<u64>,
}

/// The free bytes under `dir`, read at its nearest existing ancestor when `dir` itself is not
/// there yet, clamped to what a JavaScript number holds exactly.
fn free_under(dir: &Path) -> Option<u64> {
    let mut at: Option<&Path> = Some(dir);
    while let Some(path) = at {
        if path.exists() {
            return free_bytes_of(path).map(|free| free.min(MAX_JS_SAFE_BYTES));
        }
        at = path.parent();
    }
    None
}

pub(crate) fn free_pair(app_data: &Path, app_local: &Path) -> FreeReply {
    FreeReply { app_data: free_under(app_data), stage: free_under(app_local) }
}

// ---------------------------------------------------------------- the probe of asset keys

fn parse_probe_keys(body: &[u8]) -> Result<Vec<&str>, SessionCode> {
    if body.len() > PROBE_BODY_CAP {
        return Err(SessionCode::BadRequest);
    }
    let mut keys = Vec::new();
    let mut rest = body;
    while !rest.is_empty() {
        let (head, tail) = rest.split_at_checked(4).ok_or(SessionCode::BadRequest)?;
        let len = u32::from_le_bytes(head.try_into().map_err(|_| SessionCode::BadRequest)?) as usize;
        if len > KEY_CAP || keys.len() >= MAX_REQUEST_OIDS {
            return Err(SessionCode::BadRequest);
        }
        let (raw, tail) = tail.split_at_checked(len).ok_or(SessionCode::BadRequest)?;
        keys.push(std::str::from_utf8(raw).map_err(|_| SessionCode::BadRequest)?);
        rest = tail;
    }
    Ok(keys)
}

fn probe_of(path: &PathBuf) -> Result<u8, SessionCode> {
    match fs::symlink_metadata(path) {
        Ok(meta) if meta.is_dir() => Ok(PROBE_FOLDER),
        Ok(_) => Ok(PROBE_FILE),
        Err(e) if matches!(e.kind(), io::ErrorKind::NotFound | io::ErrorKind::NotADirectory) => Ok(PROBE_ABSENT),
        Err(e) if e.kind() == io::ErrorKind::InvalidFilename => Ok(PROBE_CANNOT),
        Err(_) => Err(SessionCode::Io),
    }
}

/// N11: per key one byte, in request order. The body is, per key, a `u32le` byte length and the
/// key's UTF-8 bytes. A key the asset guard refuses, one over `KEY_CAP`, one that is not UTF-8,
/// a body over `PROBE_BODY_CAP` and more than `MAX_REQUEST_OIDS` keys refuse the whole request
/// with `bad-request` before any file is looked at. A key is looked up with `symlink_metadata`:
/// a link is never followed, so a link to a folder is a file here. A key whose ancestor is not
/// a folder is absent; a key whose path the host refuses as too long is `cannot-hold`, for that key
/// alone; any other failure is `io` for the request.
pub(crate) fn probe_asset_keys(env: &AssetEnv<'_>, body: &[u8]) -> Result<Vec<u8>, SessionCode> {
    let keys = parse_probe_keys(body)?;
    let paths: Vec<PathBuf> = keys.iter().map(|key| asset_path(env, key).ok_or(SessionCode::BadRequest)).collect::<Result<_, _>>()?;
    paths.iter().map(probe_of).collect()
}

pub(crate) fn run_probe_keys(lease: &mut Lease<'_>, env: &AssetEnv<'_>, body: &[u8]) -> Result<Vec<u8>, SessionCode> {
    lease.checkpoint()?;
    probe_asset_keys(env, body)
}

// ---------------------------------------------------------------- commands

fn gate() -> Result<(), String> {
    crate::folder_fs::platform_gate(cfg!(desktop)).map_err(|code| super::SyncCode::from(code).as_str().to_owned())
}

fn failed(code: SessionCode) -> String {
    code.as_str().to_owned()
}

fn raw_of(request: &tauri::ipc::Request<'_>) -> Result<Vec<u8>, String> {
    crate::asset_batch::raw_body(request.body()).map(<[u8]>::to_vec).map_err(|_| failed(SessionCode::BadRequest))
}

/// Starts the pull of the body's snapId; the pending pull is durable before it answers.
#[tauri::command]
pub(crate) async fn sync_folder_pull_begin(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<PullBeginReply, String> {
    use tauri::Manager;

    gate()?;
    let token = token_of(&request).map_err(failed)?;
    let body = raw_of(&request)?;
    tauri::async_runtime::spawn_blocking(move || {
        let sessions = app.state::<SessionState>();
        let mut lease = sessions.lease(token)?;
        run_pull_begin(&mut lease, &crate::durable_write::RealOps, &body, now_ms())
    })
    .await
    .map_err(|_| failed(SessionCode::Io))?
    .map_err(failed)
}

/// Names an item the pull will replace.
#[tauri::command]
pub(crate) async fn sync_folder_pull_add_replacing(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<(), String> {
    use tauri::Manager;

    gate()?;
    let token = token_of(&request).map_err(failed)?;
    let body = raw_of(&request)?;
    tauri::async_runtime::spawn_blocking(move || {
        let sessions = app.state::<SessionState>();
        let mut lease = sessions.lease(token)?;
        run_pull_add_replacing(&mut lease, &crate::durable_write::RealOps, &body)
    })
    .await
    .map_err(|_| failed(SessionCode::Io))?
    .map_err(failed)
}

/// Drops a pull that has not started to commit and deletes its stage.
#[tauri::command]
pub(crate) async fn sync_folder_pull_drop(app: AppHandle, token: u64) -> Result<(), String> {
    use tauri::Manager;

    gate()?;
    tauri::async_runtime::spawn_blocking(move || {
        let sessions = app.state::<SessionState>();
        let mut lease = sessions.lease(token)?;
        run_pull_drop(&mut lease, &crate::durable_write::RealOps)
    })
    .await
    .map_err(|_| failed(SessionCode::Io))?
    .map_err(failed)
}

/// Copies verified folder envelopes into the stage of a snapshot.
#[tauri::command]
pub(crate) async fn sync_folder_stage_objects(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<tauri::ipc::Response, String> {
    use tauri::Manager;

    gate()?;
    let token = token_of(&request).map_err(failed)?;
    let body = raw_of(&request)?;
    tauri::async_runtime::spawn_blocking(move || {
        let sessions = app.state::<SessionState>();
        let mut lease = sessions.lease(token)?;
        run_stage_objects(&mut lease, &crate::durable_write::RealOps, &body)
    })
    .await
    .map_err(|_| failed(SessionCode::Io))?
    .map(tauri::ipc::Response::new)
    .map_err(failed)
}

/// One authenticated chunk of a staged copy.
#[tauri::command]
pub(crate) async fn sync_folder_stage_read(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<tauri::ipc::Response, String> {
    use tauri::Manager;

    gate()?;
    let token = token_of(&request).map_err(failed)?;
    let body = raw_of(&request)?;
    tauri::async_runtime::spawn_blocking(move || {
        let sessions = app.state::<SessionState>();
        let mut lease = sessions.lease(token)?;
        run_stage_read(&mut lease, &body)
    })
    .await
    .map_err(|_| failed(SessionCode::Io))?
    .map(tauri::ipc::Response::new)
    .map_err(failed)
}

/// The free bytes under the app data and app local data directories.
#[tauri::command]
pub(crate) async fn sync_folder_pull_free(app: AppHandle, token: u64) -> Result<FreeReply, String> {
    use tauri::Manager;

    gate()?;
    tauri::async_runtime::spawn_blocking(move || {
        let app_data = app.path().app_data_dir().map_err(|_| SessionCode::Io)?;
        let app_local = app.path().app_local_data_dir().map_err(|_| SessionCode::Io)?;
        let sessions = app.state::<SessionState>();
        let mut lease = sessions.lease(token)?;
        lease.checkpoint()?;
        Ok::<FreeReply, SessionCode>(free_pair(&app_data, &app_local))
    })
    .await
    .map_err(|_| failed(SessionCode::Io))?
    .map_err(failed)
}

/// Which asset keys hold a folder, a file or nothing in app data.
#[tauri::command]
pub(crate) async fn sync_folder_pull_probe_keys(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<tauri::ipc::Response, String> {
    use tauri::Manager;

    gate()?;
    let token = token_of(&request).map_err(failed)?;
    let body = raw_of(&request)?;
    tauri::async_runtime::spawn_blocking(move || {
        let base = app.path().app_data_dir().map_err(|_| SessionCode::Io)?;
        let sessions = app.state::<SessionState>();
        let mut lease = sessions.lease(token)?;
        let env = AssetEnv { base: &base, open: &super::push::open_asset_file, windows: cfg!(windows) };
        run_probe_keys(&mut lease, &env, &body)
    })
    .await
    .map_err(|_| failed(SessionCode::Io))?
    .map(tauri::ipc::Response::new)
    .map_err(failed)
}
