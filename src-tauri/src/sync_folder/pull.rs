//! The native half of a pull (#410 S4a): the pending pull in the base record, the stage
//! commands, the free-space answer and the probe of asset keys.
//!
//! - `pull_begin` makes the pending pull one immediate durable record write. The record
//!   refusals come first and write and delete nothing; only then do the stage directories no
//!   pull pending names go, and the record is written once. With `over` it replaces, in that
//!   write, the pull or push pending it names, or a damaged record (#410 S5).
//! - `choice_drop` and `held_side` (#410 S5) are each at most one durable record write after the
//!   same stale-record stop.
//! - `pull_add_replacing` and `pull_drop` stop on a newer record or view before they touch
//!   anything. `pull_drop` writes the cleared record before it deletes the stage.
//! - `pull_committing`, `pull_uncommit`, `pull_landed`, `pull_side_started`, `pull_item_failed` and
//!   `pull_advance` move the pending pull through its commit (#410 S4b): each is at most one durable
//!   record write after the same stale-record stop (`pull_landed` on a pull already landed writes
//!   nothing), and `pull_advance` makes the table file durable first.
//! - `pull_flush` (#410 S4b) flushes the files and the vector tree a pull wrote, and every directory above them up to
//!   the app data directory, and answers per key whether they are durable. It writes no record.
//! - `stage_objects` copies verified envelopes into the stage of one snapshot and
//!   `stage_read` answers one authenticated chunk of a staged copy.
//! - `pull_free` answers the free bytes of the two file systems a pull writes to and of the one
//!   that holds the sync folder.
//! - `pull_probe_keys` answers, per asset key, whether this PC's app data holds a folder, any
//!   other entry, nothing, or no name this PC can store at the key. The page never sees a path.
//!
//! Every error is a static code from `SessionCode`; no reply carries a path or a file system
//! message. The run lock and the session lease are the caller's, as for every sync command.

use std::collections::{HashMap, HashSet};
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::AppHandle;

use super::base::{
    held_valid, ids_valid, is_token, side_id_valid, BaseErr, BaseFile, BaseState, HeldSide, HeldSides, Over, PullPre, PullTarget, RefKind, Replacing,
    LINEAGE_CAP, SUPERSEDES_CAP, TABLE_READ_CAP,
};
use super::envelope::{Entry, ObjKeys};
use super::ids::{Id32, ID32_LEN};
use super::push::{asset_path, over_preconditions, stopped_by, AssetEnv, KEY_CAP};
use super::session::{usable_base, Lease, SessionCode, SessionState};
use super::sink::{Id26, ObjName, SinkCode, SyncSink};
use super::sink_desktop::free_bytes_of;
use super::stage::{cleanup_stages, ensure_stage_dir, remove_stage, snap_stage_dir, stage_envelope, stage_object, stage_plain_len, stage_read_chunk, StageErr, StageReadErr};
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
#[cfg_attr(test, derive(Serialize))]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(super) struct BeginBody {
    pub(super) snap_id: String,
    pub(super) target: PullTarget,
    pub(super) pre: PullPre,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(super) choice: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(super) over: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(super) held: Option<HeldSides>,
}

/// What `pull_begin` tells the page.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PullBeginReply {
    /// The packs of a push pending this pull carries on.
    pub(crate) packs: usize,
}

/// The body of `pull_begin` with its snapId and `over` read: a body that does not parse, a `snapId` that is no id, an
/// `over` that is none of a pull, a push or `"damaged"`, or `held` outside its bounds is `bad-request`.
pub(super) fn parse_pull_begin(body: &[u8]) -> Result<(BeginBody, Id26, Option<Over>), SessionCode> {
    let body: BeginBody = serde_json::from_slice(body).map_err(|_| SessionCode::BadRequest)?;
    let snap = Id26::parse(&body.snap_id).ok_or(SessionCode::BadRequest)?;
    let over = match &body.over {
        None => None,
        Some(value) => Some(Over::parse(value).ok_or(SessionCode::BadRequest)?),
    };
    if !body.held.as_ref().map_or(true, held_valid) {
        return Err(SessionCode::BadRequest);
    }
    Ok((body, snap, over))
}

/// `pull_begin`: the pending pull is durable when it answers. A body that does not parse, an `over` that is none of
/// a pull, a push or `"damaged"`, or `held` outside its bounds is `bad-request`. Without `over`, in order: a record or
/// view that stops (`newer`, `base-damaged`, `io`), a pull pending, a push pending with a `choice`, a push pending
/// whose root is in the view and has not failed verification. With `over`: see `over_preconditions`; a push `over`
/// whose root is in the view and has not failed verification is `order`. Each refusal writes and deletes nothing.
/// Then the stage directories no pull pending names go, and one record write carries the prior packs on and records
/// `choice` and `held`. The stage of a pull `over` is deleted after the write, and only under another snapId.
/// The body's `snapId` is not looked up in the view: the page sends only a target it found.
pub(crate) fn run_pull_begin<O: FileOps>(lease: &mut Lease<'_>, ops: &O, body: &[u8], now: u64) -> Result<PullBeginReply, SessionCode> {
    lease.checkpoint()?;
    // Every begin ends the right of a sweep to delete.
    lease.session_mut().set_published(None);
    let (body, snap, over) = parse_pull_begin(body)?;
    let found = match &over {
        None => stop_stale(lease, ops)?.map_or(BaseState::Missing, BaseState::Ok),
        Some(over) => {
            let state = lease.session_mut().load_base(ops).clone();
            let checked = match lease.session().run_view().data() {
                None => Err(SessionCode::Order),
                Some(view) => over_preconditions(view, &state, over),
            };
            if let Err(code) = checked {
                return Err(stopped_by(lease, code));
            }
            state
        }
    };
    let mut next = match &found {
        BaseState::Ok(file) => file.clone(),
        _ => BaseFile::fresh(lease.session().folder_id()),
    };
    let damaged = over == Some(Over::Damaged);
    let packs = {
        let Some(view) = lease.session().run_view().data() else {
            return Err(SessionCode::Order);
        };
        let matched = over.as_ref().filter(|_| !damaged);
        next.begin_pull_over(&snap, body.target, body.pre, body.choice, matched, &|root| root_in_view(view, root), now)
            .map_err(SessionCode::from)?
    };
    if let Some(held) = body.held {
        next.held_sides = held;
    }
    // The refusals passed: only now may anything be deleted. The record the command found is
    // the one the stage cleanup reads.
    {
        let session = lease.session();
        cleanup_stages(session.store().dir(), session.folder_id(), &found);
    }
    if damaged {
        let parts = lease.session_mut().push_parts();
        parts.store.replace_damaged(ops, &next).map_err(SessionCode::from)?;
        *parts.base = Some(BaseState::Ok(next));
        *parts.dirty = false;
    } else {
        write_record(lease, ops, next)?;
    }
    if let Some(Over::Pull { snap: replaced, .. }) = over {
        if replaced != snap {
            let session = lease.session();
            remove_stage(session.store().dir(), session.folder_id(), &replaced);
        }
    }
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

// ---------------------------------------------------------------- the commit commands (S4b)

/// Edits the stored record and writes it durably when `edit` answers that it changed something: the edit of the pull
/// pending, of a push pending's `choice` or of a held side.
/// A record or view that stops comes first and writes nothing; no record at all is `order`.
fn edit_pull<O: FileOps>(lease: &mut Lease<'_>, ops: &O, edit: impl FnOnce(&mut BaseFile) -> Result<bool, BaseErr>) -> Result<(), SessionCode> {
    let Some(file) = stop_stale(lease, ops)? else {
        return Err(SessionCode::Order);
    };
    let mut next = file;
    if edit(&mut next).map_err(SessionCode::from)? {
        write_record(lease, ops, next)?;
    }
    Ok(())
}

#[derive(Debug, Deserialize)]
#[cfg_attr(test, derive(Serialize))]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(super) struct CommittingBody {
    pub(super) base_state: String,
    pub(super) lineage: Vec<String>,
    pub(super) omitted_list: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(super) supersedes: Option<Vec<String>>,
}

/// The body of `pull_committing` inside its bounds: a body not JSON, a `baseState` that is no token, a lineage over
/// `LINEAGE_CAP` or with a bad id, a `supersedes` over `SUPERSEDES_CAP` or with a bad id, an `omittedList` that is
/// neither null nor a token, or any unknown member is `bad-request`.
pub(super) fn parse_committing(body: &[u8]) -> Result<CommittingBody, SessionCode> {
    let body: CommittingBody = serde_json::from_slice(body).map_err(|_| SessionCode::BadRequest)?;
    if !is_token(&body.base_state)
        || !ids_valid(&body.lineage, LINEAGE_CAP)
        || !ids_valid(body.supersedes.as_deref().unwrap_or_default(), SUPERSEDES_CAP)
        || !body.omitted_list.as_deref().map_or(true, is_token)
    {
        return Err(SessionCode::BadRequest);
    }
    Ok(body)
}

/// `pull_committing` (N16): one durable write sets `committing` and the members the base advance adopts, the
/// state digest, the lineage, the staged omitted-units list (`null`: none) and the ids the root superseded (absent:
/// none). Body not JSON, a `baseState` that is no token, a lineage over `LINEAGE_CAP` or with a bad id, a
/// `supersedes` over `SUPERSEDES_CAP` or with a bad id, an `omittedList` that is neither null nor a token, or any
/// unknown member: `bad-request`, nothing written. A record or view that stops comes next; then no pull pending, a
/// committing one and a landed one are `order`.
pub(crate) fn run_pull_committing<O: FileOps>(lease: &mut Lease<'_>, ops: &O, body: &[u8]) -> Result<(), SessionCode> {
    lease.checkpoint()?;
    let body = parse_committing(body)?;
    let supersedes = body.supersedes.unwrap_or_default();
    edit_pull(lease, ops, |file| {
        file.commit_pull(&body.base_state, &body.lineage, body.omitted_list.as_deref(), &supersedes).map(|()| true)
    })
}

/// `pull_uncommit` (N17): a commit that did not happen is undone in one durable write, the members cleared.
/// Not committing, landed, or no pull pending: `order`.
pub(crate) fn run_pull_uncommit<O: FileOps>(lease: &mut Lease<'_>, ops: &O) -> Result<(), SessionCode> {
    lease.checkpoint()?;
    edit_pull(lease, ops, |file| file.uncommit_pull().map(|()| true))
}

/// The body of `pull_landed`.
#[derive(Debug, Deserialize)]
#[cfg_attr(test, derive(Serialize))]
#[serde(deny_unknown_fields)]
pub(super) struct LandedBody {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(super) mark: Option<String>,
}

/// `pull_landed` (N18): the commit is durable, and the same write sets the record's `mark` to the body's, or removes
/// it when the body names none. An already landed pull answers ok and writes nothing; a pull that is not committing,
/// or no pull pending, is `order`. A body that does not parse or a `mark` that is no token is `bad-request`.
pub(crate) fn run_pull_landed<O: FileOps>(lease: &mut Lease<'_>, ops: &O, body: &[u8]) -> Result<(), SessionCode> {
    lease.checkpoint()?;
    let body: LandedBody = serde_json::from_slice(body).map_err(|_| SessionCode::BadRequest)?;
    if !body.mark.as_deref().map_or(true, is_token) {
        return Err(SessionCode::BadRequest);
    }
    edit_pull(lease, ops, |file| file.land_pull(body.mark.as_deref()))
}

/// `choice_drop` (N27): the push pending loses its `choice` in one durable write, and its `mark` becomes the record's
/// when the record has none. No push pending with a `choice` is `order`.
pub(crate) fn run_choice_drop<O: FileOps>(lease: &mut Lease<'_>, ops: &O) -> Result<(), SessionCode> {
    lease.checkpoint()?;
    edit_pull(lease, ops, |file| file.drop_choice().map(|()| true))
}

/// The body of `held_side`. `entry` is required; `null` removes the entry.
#[derive(Debug, Deserialize)]
#[cfg_attr(test, derive(Serialize))]
#[serde(deny_unknown_fields)]
pub(super) struct HeldBody {
    pub(super) id: String,
    pub(super) entry: Value,
}

/// The id and entry of a `held_side` body: anything but a side id and either `null` or an entry inside its bounds is
/// `bad-request`.
pub(super) fn parse_held_body(body: &[u8]) -> Result<(String, Option<HeldSide>), SessionCode> {
    let body: HeldBody = serde_json::from_slice(body).map_err(|_| SessionCode::BadRequest)?;
    let entry: Option<HeldSide> = serde_json::from_value(body.entry).map_err(|_| SessionCode::BadRequest)?;
    let probe: HeldSides = entry.iter().map(|entry| (body.id.clone(), entry.clone())).collect();
    if !side_id_valid(&body.id) || !held_valid(&probe) {
        return Err(SessionCode::BadRequest);
    }
    Ok((body.id, entry))
}

/// `held_side` (N30): sets or removes one held entry in one durable write; removing an absent one writes nothing. A
/// record or view that stops comes first; no record, or a pull pending, is `order`. An entry that does not fit the
/// record is `io`.
pub(crate) fn run_held_side<O: FileOps>(lease: &mut Lease<'_>, ops: &O, body: &[u8]) -> Result<(), SessionCode> {
    lease.checkpoint()?;
    let (id, entry) = parse_held_body(body)?;
    edit_pull(lease, ops, |file| file.set_held(&id, entry))
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct SideBody {
    id: String,
}

/// `pull_side_started` (N19): `sideStarted` names the side about to be written, durably. An id that is empty or over
/// `REF_CAP` is `bad-request`; a pull that is not landed is `order`.
pub(crate) fn run_pull_side_started<O: FileOps>(lease: &mut Lease<'_>, ops: &O, body: &[u8]) -> Result<(), SessionCode> {
    lease.checkpoint()?;
    let body: SideBody = serde_json::from_slice(body).map_err(|_| SessionCode::BadRequest)?;
    if !side_id_valid(&body.id) {
        return Err(SessionCode::BadRequest);
    }
    edit_pull(lease, ops, |file| file.start_side(&body.id).map(|()| true))
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct ItemBody {
    kind: RefKind,
    #[serde(rename = "ref")]
    reference: String,
}

/// `pull_item_failed` (N20): one more failure counted on the `replacing` entry of (kind, ref), saturating. A pull that
/// is not landed is `order`; an entry the record does not hold is `internal`, and none is made.
pub(crate) fn run_pull_item_failed<O: FileOps>(lease: &mut Lease<'_>, ops: &O, body: &[u8]) -> Result<(), SessionCode> {
    lease.checkpoint()?;
    let body: ItemBody = serde_json::from_slice(body).map_err(|_| SessionCode::BadRequest)?;
    edit_pull(lease, ops, |file| file.fail_item(body.kind, &body.reference).map(|()| true))
}

/// `pull_advance` (N21): the body is the table bytes. A landed pull becomes the base: the table file (the next
/// generation) is durable first, then one record write names it with the state, manifest and lineage the pending
/// holds and with the pending `supersedes`, then the stage goes and the old generation with it. The pending is cleared,
/// or, when `choice` names a `snapId`, replaced by the push pending of that snapId with the `choice` and no pack. Each
/// held side a `replacing` entry names is released. An empty table or one over `TABLE_READ_CAP` is `bad-request`. A pull
/// that is not landed (or a verify-failed snapId) is `order`; a landed pull with no `baseState` or `lineage`, or with a
/// `choice` of another shape, is `internal`; both write nothing, not even a table file.
pub(crate) fn run_pull_advance<O: FileOps>(lease: &mut Lease<'_>, ops: &O, table: &[u8]) -> Result<(), SessionCode> {
    lease.checkpoint()?;
    if table.is_empty() || table.len() > TABLE_READ_CAP {
        return Err(SessionCode::BadRequest);
    }
    let Some(file) = stop_stale(lease, ops)? else {
        return Err(SessionCode::Order);
    };
    let mut next = file;
    let snap = {
        let parts = lease.session_mut().push_parts();
        let snap = parts.store.commit_pull_advance(ops, &mut next, table).map_err(SessionCode::from)?;
        *parts.base = Some(BaseState::Ok(next));
        *parts.dirty = false;
        snap
    };
    let session = lease.session();
    remove_stage(session.store().dir(), session.folder_id(), &snap);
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
/// is staged. Once the key and order checks pass, the snapshot's stage directory is made and the
/// directories above it are flushed, before the first object is staged. The failing locations
/// found before an answer or a stop are kept.
pub(crate) fn run_stage_objects<O: FileOps>(lease: &mut Lease<'_>, ops: &O, body: &[u8]) -> Result<Vec<u8>, SessionCode> {
    lease.checkpoint()?;
    let (snap, raw) = snap_of(body)?;
    let oids = oids_of(raw)?;
    let flag = lease.revoked_flag();
    let revoked = move || flag.load(Ordering::SeqCst);
    let (dir, local, folder) = {
        let session = lease.session();
        (snap_stage_dir(session.store().dir(), session.folder_id(), &snap), session.store().dir().to_path_buf(), session.folder_id().clone())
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
        // The key and order checks passed: only now may the stage's directories be made.
        ensure_stage_dir(ops, &local, &folder, &snap).map_err(|_| SessionCode::Io)?;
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

/// The chunk number of a `stage_read` that asks for the object's plaintext length.
pub(crate) const STAGE_LEN_CHUNK: u32 = u32::MAX;

/// `stage_read`: the body is the snapId (26 ASCII bytes), the oid (32 bytes) and the chunk
/// number (`u32le`); the reply is `status u8` and, for status 0, the chunk's plaintext. Status
/// 1 is a stage file that is absent or has no v1 header, status 2 a chunk that does not open,
/// a file that ends inside it or a chunk past the last. Any other read failure is `io`.
/// Nothing is recorded in `bad`: a stage file is no folder location.
///
/// The chunk number `STAGE_LEN_CHUNK` is the length request: status 0 and the object's plaintext
/// length (`u64le`) from the stage header, status 1 as above. It is no chunk index: that chunk
/// is past the last of every object.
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
    if chunk == STAGE_LEN_CHUNK {
        return match stage_plain_len(&dir, &Id32(oid)) {
            Ok(len) => {
                let mut out = vec![STATUS_OK];
                out.extend_from_slice(&len.to_le_bytes());
                Ok(out)
            }
            Err(StageReadErr::Missing) => Ok(vec![STATUS_MISSING]),
            Err(StageReadErr::Damaged) => Ok(vec![STATUS_DAMAGED]),
            Err(StageReadErr::Io) => Err(SessionCode::Io),
        };
    }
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

/// The free bytes of the file system under the app data directory (asset and inlay writes),
/// under the app local data directory (the stage) and of the sync folder; `None` for one that
/// cannot be read.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct FreeReply {
    pub(crate) app_data: Option<u64>,
    pub(crate) stage: Option<u64>,
    pub(crate) folder: Option<u64>,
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

/// `folder` is what the sink of the folder answers, clamped like the other two.
pub(crate) fn free_pair(app_data: &Path, app_local: &Path, folder: Option<u64>) -> FreeReply {
    FreeReply { app_data: free_under(app_data), stage: free_under(app_local), folder: folder.map(|free| free.min(MAX_JS_SAFE_BYTES)) }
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

/// What one failed `symlink_metadata` means for the probe.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Step {
    /// The path cannot be stored: no entry can exist at it and none can be created.
    Cannot,
    /// Nothing is at the path (or a folder above it is missing); the answer comes from what is above.
    Continue,
    /// A failure the probe does not interpret: `io` for the request.
    Io,
}

/// The meaning of a failed `symlink_metadata` of the key or of one of its ancestors.
pub(crate) fn leaf_answer_of(kind: io::ErrorKind) -> Step {
    match kind {
        io::ErrorKind::InvalidFilename => Step::Cannot,
        io::ErrorKind::NotFound | io::ErrorKind::NotADirectory => Step::Continue,
        _ => Step::Io,
    }
}

/// The meaning of a failed `metadata` of a link that `symlink_metadata` found: a link that leads
/// nowhere cannot be walked through; any other failure is not interpreted.
pub(crate) fn link_answer_of(kind: io::ErrorKind) -> Step {
    match kind {
        io::ErrorKind::NotFound | io::ErrorKind::NotADirectory => Step::Cannot,
        _ => Step::Io,
    }
}

/// Whether a path in the host's absolute form is a Win32 device path (`\\.\name`), which no
/// folder entry can be created under.
pub(crate) fn is_device_form(path: &std::ffi::OsStr) -> bool {
    path.to_string_lossy().starts_with(r"\\.\")
}

/// Whether this Windows host turns `path` into a device path (`nul` and its spellings). Elsewhere
/// no path does.
fn names_a_device(path: &Path) -> Result<bool, SessionCode> {
    if !cfg!(windows) {
        return Ok(false);
    }
    let absolute = std::path::absolute(path).map_err(|_| SessionCode::Io)?;
    Ok(is_device_form(absolute.as_os_str()))
}

/// The answer a missing key gets from the folder above it, or `None` when that folder is missing
/// too and the walk goes on. A folder, or a link that leads to one, is `absent`; a file, a link
/// that leads nowhere or to a file, and a device are `cannot-hold`.
fn ancestor_step(path: &Path) -> Result<Option<u8>, SessionCode> {
    if names_a_device(path)? {
        return Ok(Some(PROBE_CANNOT));
    }
    match fs::symlink_metadata(path) {
        Ok(meta) if meta.is_dir() => Ok(Some(PROBE_ABSENT)),
        Ok(meta) if meta.file_type().is_symlink() => match fs::metadata(path) {
            Ok(target) if target.is_dir() => Ok(Some(PROBE_ABSENT)),
            Ok(_) => Ok(Some(PROBE_CANNOT)),
            Err(e) => match link_answer_of(e.kind()) {
                Step::Cannot => Ok(Some(PROBE_CANNOT)),
                _ => Err(SessionCode::Io),
            },
        },
        Ok(_) => Ok(Some(PROBE_CANNOT)),
        Err(e) => match leaf_answer_of(e.kind()) {
            Step::Cannot => Ok(Some(PROBE_CANNOT)),
            Step::Continue => Ok(None),
            Step::Io => Err(SessionCode::Io),
        },
    }
}

/// The answer for a key that is not there: the nearest ancestor below `base` that is there
/// decides, and `base` itself is a folder. The verdicts are memoised per request by ancestor.
fn walk_answer(base: &Path, path: &Path, memo: &mut HashMap<PathBuf, u8>) -> Result<u8, SessionCode> {
    let mut seen: Vec<PathBuf> = Vec::new();
    let mut answer = PROBE_ABSENT;
    for ancestor in path.ancestors().skip(1) {
        if ancestor == base || !ancestor.starts_with(base) {
            break;
        }
        if let Some(known) = memo.get(ancestor) {
            answer = *known;
            break;
        }
        seen.push(ancestor.to_path_buf());
        if let Some(found) = ancestor_step(ancestor)? {
            answer = found;
            break;
        }
    }
    for ancestor in seen {
        memo.insert(ancestor, answer);
    }
    Ok(answer)
}

fn probe_of(base: &Path, path: &Path, memo: &mut HashMap<PathBuf, u8>) -> Result<u8, SessionCode> {
    if names_a_device(path)? {
        return Ok(PROBE_CANNOT);
    }
    match fs::symlink_metadata(path) {
        Ok(meta) if meta.is_dir() => Ok(PROBE_FOLDER),
        Ok(meta) if meta.file_type().is_symlink() => Ok(PROBE_CANNOT),
        Ok(_) => Ok(PROBE_FILE),
        Err(e) => match leaf_answer_of(e.kind()) {
            Step::Cannot => Ok(PROBE_CANNOT),
            Step::Continue => walk_answer(base, path, memo),
            Step::Io => Err(SessionCode::Io),
        },
    }
}

/// N11: per key one byte, in request order. The body is, per key, a `u32le` byte length and the
/// key's UTF-8 bytes. A key the asset guard refuses, one over `KEY_CAP`, one that is not UTF-8,
/// a body over `PROBE_BODY_CAP` and more than `MAX_REQUEST_OIDS` keys refuse the whole request
/// with `bad-request` before any file is looked at. A key is looked up with `symlink_metadata`:
/// a link is never followed. A link at the key is `cannot-hold` (a listed key is never probed, so
/// only a link this PC's store does not list reaches it). A missing key is answered by its
/// nearest ancestor that is there: a folder, or a link to one, leaves it `absent`; a file, a link
/// to nothing or to a file, or (on Windows) a path the host maps to a device is `cannot-hold`;
/// a missing `assets` folder is simply missing. A key whose path the host refuses as too long is
/// `cannot-hold` too, for that key alone; any other failure is `io` for the request.
pub(crate) fn probe_asset_keys(env: &AssetEnv<'_>, body: &[u8]) -> Result<Vec<u8>, SessionCode> {
    let keys = parse_probe_keys(body)?;
    let paths: Vec<PathBuf> = keys.iter().map(|key| asset_path(env, key).ok_or(SessionCode::BadRequest)).collect::<Result<_, _>>()?;
    let mut memo: HashMap<PathBuf, u8> = HashMap::new();
    paths.iter().map(|path| probe_of(env.base, path, &mut memo)).collect()
}

pub(crate) fn run_probe_keys(lease: &mut Lease<'_>, env: &AssetEnv<'_>, body: &[u8]) -> Result<Vec<u8>, SessionCode> {
    lease.checkpoint()?;
    probe_asset_keys(env, body)
}

// ---------------------------------------------------------------- the flush of a pull's writes (S4b)

/// `pull_flush` answers per entry: its data and every directory above it are flushed, nothing is at the key, or a
/// flush did not succeed.
pub(crate) const FLUSH_FLUSHED: u8 = 0;
pub(crate) const FLUSH_ABSENT: u8 = 1;
pub(crate) const FLUSH_FAILED: u8 = 2;

/// The folder of the ChroMemory vectors, the one tree an entry may name (with a trailing `/`).
const VECTOR_TREE: &str = "derived/chromemory-vectors";
/// What a file key starts with: assets, inlay metas, inlay bodies, vector files.
const FLUSH_PREFIXES: [&str; 4] = ["assets/", "inlays/m-", "inlays/b-", "derived/chromemory-vectors/"];

/// One request entry: a file by its key, or the whole vector tree.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum FlushKey {
    File(String),
    Tree,
}

/// One flush of a plan; a directory key is relative to the app data directory, which is `""`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum SyncStep {
    File(String),
    Dir(String),
}

/// What a vector tree holds, as keys: its directories (the tree itself and `derived` when they exist) and its files.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub(crate) struct TreeWorld {
    pub(crate) dirs: Vec<String>,
    pub(crate) files: Vec<String>,
}

/// `key`'s directories from its parent up to and including the app data directory.
fn ancestor_steps(key: &str) -> Vec<SyncStep> {
    let mut steps = Vec::new();
    let mut at = key;
    while let Some(cut) = at.rfind('/') {
        at = &at[..cut];
        steps.push(SyncStep::Dir(at.to_owned()));
    }
    steps.push(SyncStep::Dir(String::new()));
    steps
}

/// The flushes that make the vector tree durable: every file, every folder deepest first, the tree itself, `derived` and
/// the app data directory. A tree that is not there is durable once the nearest folder above it that is there is.
fn tree_steps(world: &TreeWorld) -> Vec<SyncStep> {
    let there = |key: &str| world.dirs.iter().any(|dir| dir == key);
    let mut steps = Vec::new();
    if !there(VECTOR_TREE) {
        if there("derived") {
            steps.push(SyncStep::Dir("derived".to_owned()));
        }
        steps.push(SyncStep::Dir(String::new()));
        return steps;
    }
    let mut files: Vec<&String> = world.files.iter().collect();
    files.sort();
    steps.extend(files.into_iter().map(|key| SyncStep::File(key.clone())));
    let mut inner: Vec<&String> = world.dirs.iter().filter(|dir| dir.strip_prefix(VECTOR_TREE).is_some_and(|rest| rest.starts_with('/'))).collect();
    inner.sort_by(|a, b| b.matches('/').count().cmp(&a.matches('/').count()).then_with(|| a.cmp(b)));
    steps.extend(inner.into_iter().map(|key| SyncStep::Dir(key.clone())));
    steps.push(SyncStep::Dir(VECTOR_TREE.to_owned()));
    steps.extend(ancestor_steps(VECTOR_TREE));
    steps
}

/// The flushes of each entry, in the order they are made: a file, then its directories up to the app data directory; a
/// tree as `tree_steps` says. A directory a call syncs for one entry is not synced again for the next.
pub(crate) fn flush_plan(entries: &[FlushKey], world: &TreeWorld) -> Vec<Vec<SyncStep>> {
    entries
        .iter()
        .map(|entry| match entry {
            FlushKey::File(key) => std::iter::once(SyncStep::File(key.clone())).chain(ancestor_steps(key)).collect(),
            FlushKey::Tree => tree_steps(world),
        })
        .collect()
}

fn key_path(base: &Path, key: &str) -> PathBuf {
    key.split('/').filter(|segment| !segment.is_empty()).fold(base.to_path_buf(), |path, segment| path.join(segment))
}

/// What a request entry names, after the key rules: the vector tree, or a file key and the path it resolves to.
fn flush_entry(env: &AssetEnv<'_>, key: &str) -> Result<(FlushKey, Option<PathBuf>), SessionCode> {
    if key.strip_suffix('/') == Some(VECTOR_TREE) {
        return Ok((FlushKey::Tree, None));
    }
    if key.contains('\\') || !FLUSH_PREFIXES.iter().any(|prefix| key.starts_with(prefix)) {
        return Err(SessionCode::BadRequest);
    }
    let path = if key.starts_with("assets/") { asset_path(env, key) } else { crate::chunked_io::resolve_addressable(env.base, key).ok() };
    Ok((FlushKey::File(key.to_owned()), Some(path.ok_or(SessionCode::BadRequest)?)))
}

fn flush_entries(env: &AssetEnv<'_>, body: &[u8]) -> Result<Vec<(FlushKey, Option<PathBuf>)>, SessionCode> {
    parse_probe_keys(body)?.into_iter().map(|key| flush_entry(env, key)).collect()
}

fn is_absent(kind: io::ErrorKind) -> bool {
    matches!(kind, io::ErrorKind::NotFound | io::ErrorKind::NotADirectory)
}

/// The vector tree as it is on disk. Links are listed nowhere: they are neither followed nor synced. A tree that is not a
/// folder, or any entry that cannot be read, is an error.
fn list_tree(base: &Path) -> io::Result<TreeWorld> {
    fn walk(dir: &Path, key: &str, world: &mut TreeWorld) -> io::Result<()> {
        world.dirs.push(key.to_owned());
        for entry in fs::read_dir(dir)? {
            let entry = entry?;
            let name = entry.file_name().into_string().map_err(|_| io::Error::from(io::ErrorKind::InvalidData))?;
            let child = format!("{key}/{name}");
            let kind = entry.file_type()?;
            if kind.is_dir() {
                walk(&entry.path(), &child, world)?;
            } else if kind.is_file() {
                world.files.push(child);
            }
        }
        Ok(())
    }
    let mut world = TreeWorld::default();
    match fs::symlink_metadata(base.join("derived")) {
        Ok(_) => world.dirs.push("derived".to_owned()),
        Err(e) if is_absent(e.kind()) => return Ok(world),
        Err(e) => return Err(e),
    }
    let root = key_path(base, VECTOR_TREE);
    match fs::symlink_metadata(&root) {
        Ok(meta) if meta.is_dir() => walk(&root, VECTOR_TREE, &mut world)?,
        Ok(_) => return Err(io::Error::from(io::ErrorKind::InvalidInput)),
        Err(e) if is_absent(e.kind()) => {}
        Err(e) => return Err(e),
    }
    Ok(world)
}

/// Makes the steps of one entry; `false` at the first that fails. A file step reads the result of the call's file flush
/// (`files`; a file with none counts as failed). A directory is synced once per call and a failed one stays failed for
/// every entry under it.
fn run_steps<O: FileOps>(ops: &O, base: &Path, steps: &[SyncStep], files: &HashMap<String, bool>, done: &mut HashMap<String, bool>) -> bool {
    steps.iter().all(|step| match step {
        SyncStep::File(key) => files.get(key).copied().unwrap_or(false),
        SyncStep::Dir(key) => *done.entry(key.clone()).or_insert_with(|| ops.sync_dir(&key_path(base, key)).is_ok()),
    })
}

/// N24: one status per entry in request order. A file key is `absent` when nothing is at it (nothing is synced), `failed`
/// when what is there is not a regular file; the tree is `failed` when it cannot be listed. The files of the rest are
/// flushed first, each once, by one `sync_files` call; then each entry's folders, as `flush_plan` orders. An entry whose
/// flush fails is `failed`, never `flushed`. Where `sync_files` shares a drive flush between files, no key is answered as
/// flushed before a successful drive flush that began after every file of the call was handed to the drive.
fn pull_flush<O: FileOps>(ops: &O, base: &Path, entries: &[(FlushKey, Option<PathBuf>)]) -> Vec<u8> {
    let mut replies = vec![FLUSH_FAILED; entries.len()];
    let mut planned: Vec<FlushKey> = Vec::new();
    let mut at: Vec<usize> = Vec::new();
    let mut world: Option<Option<TreeWorld>> = None;
    for (i, (key, path)) in entries.iter().enumerate() {
        let syncable = match path {
            Some(path) => match fs::symlink_metadata(path) {
                Ok(meta) => meta.is_file(),
                Err(e) if is_absent(e.kind()) => {
                    replies[i] = FLUSH_ABSENT;
                    false
                }
                Err(_) => false,
            },
            None => world.get_or_insert_with(|| list_tree(base).ok()).is_some(),
        };
        if syncable {
            planned.push(key.clone());
            at.push(i);
        }
    }
    let world = world.flatten().unwrap_or_default();
    let plans = flush_plan(&planned, &world);
    let mut seen = HashSet::new();
    let keys: Vec<&String> = plans
        .iter()
        .flatten()
        .filter_map(|step| match step {
            SyncStep::File(key) if seen.insert(key) => Some(key),
            _ => None,
        })
        .collect();
    let paths: Vec<PathBuf> = keys.iter().map(|key| key_path(base, key)).collect();
    let files: HashMap<String, bool> = keys.into_iter().cloned().zip(ops.sync_files(&paths).iter().map(|result| result.is_ok())).collect();
    let mut done: HashMap<String, bool> = HashMap::new();
    for (steps, i) in plans.iter().zip(at) {
        if run_steps(ops, base, steps, &files, &mut done) {
            replies[i] = FLUSH_FLUSHED;
        }
    }
    replies
}

/// `pull_flush` (N24): the body is the probe's (per key a `u32le` byte length and the UTF-8 key); the reply is one status
/// byte per key in request order. A key is a file under `assets/`, `inlays/m-`, `inlays/b-` or `derived/chromemory-vectors/`,
/// or exactly `derived/chromemory-vectors/` for the whole tree. A body over `PROBE_BODY_CAP`, more than `MAX_REQUEST_OIDS`
/// keys, a key over `KEY_CAP` or not UTF-8, any other key and a key the addressable or asset rules refuse are `bad-request`
/// before anything is flushed; a record or view that stops comes next, then no pull pending (any phase) and no held side
/// is `order`. Writes no record.
pub(crate) fn run_pull_flush<O: FileOps>(lease: &mut Lease<'_>, ops: &O, env: &AssetEnv<'_>, body: &[u8]) -> Result<Vec<u8>, SessionCode> {
    lease.checkpoint()?;
    let entries = flush_entries(env, body)?;
    let allowed = stop_stale(lease, ops)?
        .is_some_and(|file| !file.held_sides.is_empty() || file.pending.is_some_and(|pending| pending.kind == "pull"));
    if !allowed {
        return Err(SessionCode::Order);
    }
    Ok(pull_flush(ops, env.base, &entries))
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

/// Starts the commit of a pull: `committing` and the members the base advance adopts, in one record write.
#[tauri::command]
pub(crate) async fn sync_folder_pull_committing(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<(), String> {
    use tauri::Manager;

    gate()?;
    let token = token_of(&request).map_err(failed)?;
    let body = raw_of(&request)?;
    tauri::async_runtime::spawn_blocking(move || {
        let sessions = app.state::<SessionState>();
        let mut lease = sessions.lease(token)?;
        run_pull_committing(&mut lease, &crate::durable_write::RealOps, &body)
    })
    .await
    .map_err(|_| failed(SessionCode::Io))?
    .map_err(failed)
}

/// Undoes a commit that did not happen.
#[tauri::command]
pub(crate) async fn sync_folder_pull_uncommit(app: AppHandle, token: u64) -> Result<(), String> {
    use tauri::Manager;

    gate()?;
    tauri::async_runtime::spawn_blocking(move || {
        let sessions = app.state::<SessionState>();
        let mut lease = sessions.lease(token)?;
        run_pull_uncommit(&mut lease, &crate::durable_write::RealOps)
    })
    .await
    .map_err(|_| failed(SessionCode::Io))?
    .map_err(failed)
}

/// Marks the commit durable and records the body's `mark`.
#[tauri::command]
pub(crate) async fn sync_folder_pull_landed(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<(), String> {
    use tauri::Manager;

    gate()?;
    let token = token_of(&request).map_err(failed)?;
    let body = raw_of(&request)?;
    tauri::async_runtime::spawn_blocking(move || {
        let sessions = app.state::<SessionState>();
        let mut lease = sessions.lease(token)?;
        run_pull_landed(&mut lease, &crate::durable_write::RealOps, &body)
    })
    .await
    .map_err(|_| failed(SessionCode::Io))?
    .map_err(failed)
}

/// Removes the `choice` of the push pending.
#[tauri::command]
pub(crate) async fn sync_folder_choice_drop(app: AppHandle, token: u64) -> Result<(), String> {
    use tauri::Manager;

    gate()?;
    tauri::async_runtime::spawn_blocking(move || {
        let sessions = app.state::<SessionState>();
        let mut lease = sessions.lease(token)?;
        run_choice_drop(&mut lease, &crate::durable_write::RealOps)
    })
    .await
    .map_err(|_| failed(SessionCode::Io))?
    .map_err(failed)
}

/// Sets or removes one held side.
#[tauri::command]
pub(crate) async fn sync_folder_held_side(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<(), String> {
    use tauri::Manager;

    gate()?;
    let token = token_of(&request).map_err(failed)?;
    let body = raw_of(&request)?;
    tauri::async_runtime::spawn_blocking(move || {
        let sessions = app.state::<SessionState>();
        let mut lease = sessions.lease(token)?;
        run_held_side(&mut lease, &crate::durable_write::RealOps, &body)
    })
    .await
    .map_err(|_| failed(SessionCode::Io))?
    .map_err(failed)
}

/// Names the side about to be written.
#[tauri::command]
pub(crate) async fn sync_folder_pull_side_started(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<(), String> {
    use tauri::Manager;

    gate()?;
    let token = token_of(&request).map_err(failed)?;
    let body = raw_of(&request)?;
    tauri::async_runtime::spawn_blocking(move || {
        let sessions = app.state::<SessionState>();
        let mut lease = sessions.lease(token)?;
        run_pull_side_started(&mut lease, &crate::durable_write::RealOps, &body)
    })
    .await
    .map_err(|_| failed(SessionCode::Io))?
    .map_err(failed)
}

/// Counts one failed write of a replacing item.
#[tauri::command]
pub(crate) async fn sync_folder_pull_item_failed(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<(), String> {
    use tauri::Manager;

    gate()?;
    let token = token_of(&request).map_err(failed)?;
    let body = raw_of(&request)?;
    tauri::async_runtime::spawn_blocking(move || {
        let sessions = app.state::<SessionState>();
        let mut lease = sessions.lease(token)?;
        run_pull_item_failed(&mut lease, &crate::durable_write::RealOps, &body)
    })
    .await
    .map_err(|_| failed(SessionCode::Io))?
    .map_err(failed)
}

/// Adopts the landed pull as the base: the body is the table bytes.
#[tauri::command]
pub(crate) async fn sync_folder_pull_advance(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<(), String> {
    use tauri::Manager;

    gate()?;
    let token = token_of(&request).map_err(failed)?;
    let body = raw_of(&request)?;
    tauri::async_runtime::spawn_blocking(move || {
        let sessions = app.state::<SessionState>();
        let mut lease = sessions.lease(token)?;
        run_pull_advance(&mut lease, &crate::durable_write::RealOps, &body)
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

/// The free bytes under the app data and app local data directories and of the sync folder.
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
        let folder = lease.session().sink().free_bytes();
        Ok::<FreeReply, SessionCode>(free_pair(&app_data, &app_local, folder))
    })
    .await
    .map_err(|_| failed(SessionCode::Io))?
    .map_err(failed)
}

/// Flushes the files, folders and vector tree a pull wrote, and answers per key whether they are durable.
#[tauri::command]
pub(crate) async fn sync_folder_pull_flush(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<tauri::ipc::Response, String> {
    use tauri::Manager;

    gate()?;
    let token = token_of(&request).map_err(failed)?;
    let body = raw_of(&request)?;
    tauri::async_runtime::spawn_blocking(move || {
        let base = app.path().app_data_dir().map_err(|_| SessionCode::Io)?;
        let sessions = app.state::<SessionState>();
        let mut lease = sessions.lease(token)?;
        let env = AssetEnv { base: &base, open: &super::push::open_asset_file, windows: cfg!(windows) };
        run_pull_flush(&mut lease, &crate::durable_write::RealOps, &env, &body)
    })
    .await
    .map_err(|_| failed(SessionCode::Io))?
    .map(tauri::ipc::Response::new)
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
