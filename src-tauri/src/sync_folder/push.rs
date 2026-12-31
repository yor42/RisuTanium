//! The object-writing half of a push (#410): the state machine of one push and the commands
//! that put objects into packs.
//!
//! - State machine: Idle -> Begun -> Packs -> Prepared -> Published -> Verified -> Advanced,
//!   and Repair -> Idle. A step out of order answers `order`; `Failed` is sticky until the
//!   next `push_begin`. `push_prepare` flushes the open pack and commits the table, then
//!   names it in one record write (the commit point); `push_publish_root` seals and
//!   publishes the root last; `push_verify` re-opens the root and checks the run;
//!   `push_advance` moves the base. A crash is adopted by `recover` at the start of the
//!   next run, and an own-tip repair writes packs with no pending push.
//! - `push_begin` makes `pending` durable before the first pack, over an existing push
//!   pending it carries the prior packs forward. With `over` it replaces, in that one write,
//!   the pull pending it names (which needs a choice) or a damaged record (#410 S5).
//! - Objects arrive as raw frames (`put_objects`), streamed (`obj_open`, `obj_write`,
//!   `obj_close`) or as asset keys Rust reads itself (`hash_assets`, `put_assets`). Each is
//!   sealed straight into the open pack; the sealer hashes the plaintext as it goes, so a
//!   source that changed since the oid was computed is cut back out and answered by status,
//!   never stored under the wrong oid.
//! - Packs share the writer policy: a class never mixes, an over-target object is alone, and
//!   classes arrive leaf, side, asset, then tree (out of order is `order`). A pack closes
//!   when the next object does not fit it or `flush_pack` runs; per pair the `.rtp` is synced
//!   and published, then the `.rti`, and only then is the pack id appended durably to
//!   `pending.packs`.
//!
//! Format code reaches storage only through `SyncSink`. Every error is a static code; a
//! reload that revokes the session ends a call at its next object boundary.

// The page-facing callers of the later stages come with them.
#![cfg_attr(not(test), allow(dead_code))]

use std::collections::{BTreeMap, BTreeSet};
use std::fs::File;
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;
use std::sync::Arc;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::AppHandle;

use super::base::{cleanup_own_temps, held_valid, is_token, BaseFile, BaseState, BaseStore, HeldSides, Over, TableState, LINEAGE_CAP, SUPERSEDES_CAP};
use super::envelope::{chunk_count, damaged, obj_len, open_pack_chunk, pack_chunk_span, Entry, IdSpec, SALT_LEN, ObjKeys, SealErr, SealSpec, Sealer, KIND_ROOT, OBJ_LEN_CAP, ROOT_PLAIN_CAP, WRITE_CHUNK};
use super::folder_sink::FolderSink;
use super::gc::{adopt_view, first_look};
use super::ids::{root_id32, Id32, OidHasher, ID32_LEN};
use super::pack::{classify_pair, read_object, AddErr, Cause, Done, FinishErr, PackWriter, Pair, ReadErr, MAX_ENTRIES};
use super::policy::{plan, Item, PackClass, PlanErr, PACK_CAP};
use super::session::{usable_base, Lease, SessionCode, SessionState};
use super::sink::{put_file, Id26, ObjName, OwnDir, SinkCode, SinkError, SyncSink};
use super::stage::{cleanup_other_stages, cleanup_stages, remove_stage};
use super::view::{build_view, good_location, now_ms, token_of, BadSet, RootState, ViewCache, ViewData, MAX_REQUEST_OIDS};
use crate::asset_batch::{addressable_violation, guarded_asset_path};
use crate::durable_write::FileOps;

/// The kind of an asset object.
const KIND_ASSET: u8 = 3;
/// The most a key of an asset request may be long.
pub(crate) const KEY_CAP: usize = 4096;

pub(crate) const PUT_OK: u8 = 0;
/// The plaintext does not hash to the declared oid: the source changed since it was hashed.
pub(crate) const PUT_MISMATCH: u8 = 1;
/// A page-built object that does not hash to its oid, or a frame the writer cannot take.
pub(crate) const PUT_INTERNAL: u8 = 2;
pub(crate) const PUT_TOO_LARGE: u8 = 3;
pub(crate) const PUT_UNREADABLE: u8 = 4;
/// A source that changed under the second seal too.
pub(crate) const PUT_CHANGED: u8 = 5;
/// The oid was in a pack that had to be abandoned: send it again.
pub(crate) const PUT_RETURNED: u8 = 6;

// ---------------------------------------------------------------- the state machine

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Phase {
    Idle,
    Begun,
    Packs,
    Prepared,
    Published,
    Verified,
    Advanced,
    Repair,
    Failed,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Cmd {
    Begin,
    /// A read-only hash pass.
    Hash,
    /// Any call that puts an object: frames, a streamed object, assets.
    Put,
    Prepare,
    Publish,
    Verify,
    Advance,
    RepairBegin,
    RepairEnd,
}

/// The phase a command leaves the machine in, or `order`. Failed answers `Begin`, `RepairBegin` and the read-only
/// hash pass, which leaves it failed.
pub(crate) fn next_phase(phase: Phase, cmd: Cmd) -> Result<Phase, SessionCode> {
    use Phase::{Advanced, Begun, Failed, Idle, Packs, Prepared, Published, Repair, Verified};
    match (cmd, phase) {
        (Cmd::Begin, Idle | Begun | Packs | Advanced | Failed) => Ok(Begun),
        (Cmd::Hash, Idle | Begun | Packs | Advanced | Repair | Failed) => Ok(phase),
        (Cmd::Put, Begun | Packs) => Ok(Packs),
        (Cmd::Put, Repair) => Ok(Repair),
        // A prepare may be asked again until the root is published.
        (Cmd::Prepare, Begun | Packs | Prepared) => Ok(Prepared),
        (Cmd::Publish, Prepared) => Ok(Published),
        (Cmd::Verify, Published) => Ok(Verified),
        (Cmd::Advance, Verified) => Ok(Advanced),
        (Cmd::RepairBegin, Idle | Advanced | Failed) => Ok(Repair),
        (Cmd::RepairEnd, Repair) => Ok(Idle),
        _ => Err(SessionCode::Order),
    }
}

fn rank_of(class: PackClass) -> u8 {
    match class {
        PackClass::Leaf => 0,
        PackClass::Side => 1,
        PackClass::Asset => 2,
        PackClass::Tree => 3,
    }
}

/// What a begin records besides the snapId. `over` is checked by the caller before the machine runs.
#[derive(Clone, Debug, Default)]
pub(crate) struct BeginSpec {
    pub(crate) choice: Option<Value>,
    pub(crate) over: Option<Over>,
    /// Replaces `heldSides` when given.
    pub(crate) held: Option<HeldSides>,
    /// The pending push's store stamp; a begin without one records none.
    pub(crate) mark: Option<String>,
    /// The packs whose index the run's view found damaged: the new pending does not carry them,
    /// so their objects are uploaded again. Nothing is deleted.
    pub(crate) damaged: Vec<Id26>,
}

impl From<Option<Value>> for BeginSpec {
    fn from(choice: Option<Value>) -> BeginSpec {
        BeginSpec { choice, ..BeginSpec::default() }
    }
}

/// How a push makes its pending state durable. Both calls return only once it is.
pub(crate) trait PendingLog {
    /// Starts the pending push of `snap`; answers how many packs of a prior push it carries.
    fn begin(&mut self, snap: &Id26, spec: BeginSpec, started_at: u64) -> Result<usize, SessionCode>;
    /// Names a published pack.
    fn add_pack(&mut self, pack: &Id26) -> Result<(), SessionCode>;

    /// The commit point (D4.8): the table file durable, then one record write naming its
    /// fresh generation, its check and the state the push will adopt (`None` keeps the
    /// recorded one). Answers the generation.
    fn prepare(&mut self, _table: &[u8], _base_state: Option<&str>) -> Result<u64, SessionCode> {
        Err(SessionCode::Internal)
    }

    /// The roots this PC found failing verification.
    fn verify_failed(&mut self) -> Result<Vec<String>, SessionCode> {
        Ok(Vec::new())
    }

    /// The base advance: one record write.
    fn advance(&mut self, _snap: &Id26, _links: &RootLinks) -> Result<(), SessionCode> {
        Err(SessionCode::Internal)
    }

    /// Records `snap` as failed verification; the base and the pending push stay.
    fn fail_verify(&mut self, _snap: &Id26) -> Result<(), SessionCode> {
        Err(SessionCode::Internal)
    }

    /// An own-tip repair's table: durable first, then one record write naming it.
    fn repair_table(&mut self, _table: &[u8]) -> Result<(), SessionCode> {
        Err(SessionCode::Internal)
    }
}

/// What a command borrows together.
pub(crate) struct PushCtx<'a, S: SyncSink> {
    pub(crate) sink: &'a Arc<S>,
    pub(crate) keys: ObjKeys<'a>,
    pub(crate) log: &'a mut dyn PendingLog,
    pub(crate) revoked: &'a dyn Fn() -> bool,
}

/// A writer that keeps its sink: it lives between the page's calls.
type Writer<S> = PackWriter<'static, S, Arc<S>>;

/// One pack under construction.
struct OpenPack<S: SyncSink> {
    writer: Option<Writer<S>>,
    class: PackClass,
    first_kind: u8,
}

impl<S: SyncSink> OpenPack<S> {
    fn new(sink: &Arc<S>, class: PackClass, first_kind: u8) -> Result<OpenPack<S>, SinkError> {
        let writer = PackWriter::with_handle(Arc::clone(sink))?;
        Ok(OpenPack { writer: Some(writer), class, first_kind })
    }

    fn writer(&mut self) -> Result<&mut Writer<S>, SessionCode> {
        self.writer.as_mut().ok_or(SessionCode::Internal)
    }

    fn count(&self) -> usize {
        self.writer.as_ref().map_or(0, PackWriter::count)
    }

    fn len(&self) -> u64 {
        self.writer.as_ref().map_or(0, PackWriter::len)
    }

    /// Whether an object of `kind` and sealed length `len` joins this pack: same class, room
    /// for another index entry, and the writer policy keeps both in one pack.
    fn fits(&self, class: PackClass, kind: u8, len: u64) -> bool {
        self.class == class
            && self.count() < MAX_ENTRIES
            && matches!(
                plan(&[Item { kind: self.first_kind, len: self.len() }, Item { kind, len }]),
                Ok(packs) if packs.len() == 1
            )
    }

    fn finish(mut self, keys: &ObjKeys, pack: &Id26) -> Result<Done, FinishErr> {
        let writer = self.writer.take().ok_or(FinishErr::Dead)?;
        writer.finish(keys, pack)
    }
}

/// A streamed object between `obj_open` and `obj_close`.
#[derive(Clone, Copy)]
struct Streaming {
    kind: u8,
    oid: Id32,
}

/// One answer per object.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct PutResult {
    pub(crate) status: u8,
    pub(crate) oid: Id32,
}

fn result(status: u8, oid: Id32) -> PutResult {
    PutResult { status, oid }
}

/// The owner of an answer that belongs to no request of the call: an object an earlier
/// request sealed into a pack that was abandoned since.
pub(crate) const HELD_OWNER: u32 = u32::MAX;

/// One answer of `put_assets`: the ordinal of the request it answers, or `HELD_OWNER` for an
/// object handed back from an abandoned pack. A request is answered by exactly one answer
/// that names it, so the page assigns an oid to an asset only from the answer of that asset.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct AssetPut {
    pub(crate) owner: u32,
    pub(crate) result: PutResult,
}

fn returned_results(oids: Vec<Id32>) -> Vec<PutResult> {
    oids.into_iter().map(|oid| result(PUT_RETURNED, oid)).collect()
}

enum Opened {
    Ready,
    /// The object was not opened; this is the whole answer for it.
    Refused(Vec<PutResult>),
}

enum Settled {
    Status(u8),
    Returned(Vec<Id32>),
}

/// The status of a source that changed under the seal: a page-built tree kind has no
/// source to change.
fn mismatch_status(kind: u8) -> u8 {
    match kind {
        1 | 3 | 4 | 5 => PUT_MISMATCH,
        _ => PUT_INTERNAL,
    }
}

/// The sealed length of an object in a pack, or the maximum for one no pack can hold.
fn sealed_len(plain_len: u64) -> u64 {
    if plain_len > OBJ_LEN_CAP as u64 {
        u64::MAX
    } else {
        obj_len(plain_len, WRITE_CHUNK)
    }
}

pub(crate) struct PushMachine<S: SyncSink> {
    phase: Phase,
    snap: Option<Id26>,
    open: Option<OpenPack<S>>,
    stream: Option<Streaming>,
    rank: u8,
    /// The packs this attempt published, in order.
    packs: Vec<Id26>,
    /// The links of the root verify re-opened; the advance takes them from here.
    verified: Option<RootLinks>,
}

impl<S: SyncSink> Default for PushMachine<S> {
    fn default() -> Self {
        PushMachine::new()
    }
}

impl<S: SyncSink> PushMachine<S> {
    pub(crate) fn new() -> PushMachine<S> {
        PushMachine { phase: Phase::Idle, snap: None, open: None, stream: None, rank: 0, packs: Vec::new(), verified: None }
    }

    pub(crate) fn phase(&self) -> Phase {
        self.phase
    }

    pub(crate) fn snap(&self) -> Option<&Id26> {
        self.snap.as_ref()
    }

    /// The packs this attempt has published.
    pub(crate) fn published(&self) -> &[Id26] {
        &self.packs
    }

    /// Whether a pack is open.
    pub(crate) fn pack_open(&self) -> bool {
        self.open.is_some()
    }

    /// Puts the machine in repair mode, where packs are written without a pending push.
    #[cfg(test)]
    pub(crate) fn enter_repair(&mut self) {
        self.phase = Phase::Repair;
    }

    /// The push failed: sticky until the next `begin`.
    fn fail(&mut self) {
        self.phase = Phase::Failed;
        self.open = None;
        self.stream = None;
        self.verified = None;
    }

    /// Recovery found this run's pending root on disk: the machine waits for its verify.
    pub(crate) fn resume_published(&mut self, snap: Id26, packs: Vec<Id26>) {
        self.open = None;
        self.stream = None;
        self.rank = 0;
        self.verified = None;
        self.snap = Some(snap);
        self.packs = packs;
        self.phase = Phase::Published;
    }

    /// Marks the published push verified with `links`, as a passing verify does. Tests only.
    #[cfg(test)]
    pub(crate) fn mark_verified_for_test(&mut self, links: RootLinks) {
        self.mark_verified(links);
    }

    /// `push_prepare`: the open pack is closed and named, then the table is committed and
    /// named in one record write. May be asked again until the root is published.
    pub(crate) fn prepare(&mut self, cx: &mut PushCtx<'_, S>, table: &[u8], base_state: Option<&str>) -> Result<u64, SessionCode> {
        let next = next_phase(self.phase, Cmd::Prepare)?;
        if self.stream.is_some() {
            return Err(SessionCode::Order);
        }
        if base_state.is_some_and(|state| !is_token(state)) {
            return Err(SessionCode::BadRequest);
        }
        self.finish_open(cx)?;
        let gen = cx.log.prepare(table, base_state)?;
        self.phase = next;
        Ok(gen)
    }

    /// `push_publish_root`: refused while a pack is open or the push failed, or when the
    /// root names another snapId or folderId than the pending push, or leaves out a root
    /// this PC found failing verification. The root is sealed, synced, published and its
    /// directory flushed.
    pub(crate) fn publish_root(&mut self, cx: &mut PushCtx<'_, S>, folder: &Id26, body: &[u8]) -> Result<(), SessionCode> {
        let next = next_phase(self.phase, Cmd::Publish)?;
        if self.open.is_some() || self.stream.is_some() {
            return Err(SessionCode::Order);
        }
        let Some(snap) = self.snap.clone() else {
            return Err(SessionCode::Order);
        };
        let RootBody::Links(links) = parse_root_body(body) else {
            return Err(SessionCode::BadRequest);
        };
        if links.snap_id != snap || links.folder_id != *folder {
            return Err(SessionCode::Order);
        }
        if cx.log.verify_failed()?.iter().any(|failed| !links.supersedes.contains(failed)) {
            return Err(SessionCode::Order);
        }
        let bytes = seal_root(&cx.keys, &snap, body)?;
        let published = put_file(&**cx.sink, &ObjName::Root(snap), &[&bytes]).is_ok();
        if !published || cx.sink.sync_dir(&OwnDir::Snapshots).is_err() {
            self.fail();
            return Err(SessionCode::Io);
        }
        self.phase = next;
        Ok(())
    }

    /// `push_verify` step one: the push must be published. Answers its snapId.
    fn begin_verify(&self) -> Result<Id26, SessionCode> {
        next_phase(self.phase, Cmd::Verify)?;
        self.snap.clone().ok_or(SessionCode::Order)
    }

    fn mark_verified(&mut self, links: RootLinks) {
        self.verified = Some(links);
        self.phase = Phase::Verified;
    }

    /// `push_advance`: one record write; the table of the old base goes after it.
    pub(crate) fn advance(&mut self, cx: &mut PushCtx<'_, S>) -> Result<(), SessionCode> {
        let next = next_phase(self.phase, Cmd::Advance)?;
        let (Some(snap), Some(links)) = (self.snap.clone(), self.verified.clone()) else {
            return Err(SessionCode::Order);
        };
        cx.log.advance(&snap, &links)?;
        self.verified = None;
        self.phase = next;
        Ok(())
    }

    /// `repair_begin`: packs are written with no pending push and no root.
    pub(crate) fn repair_begin(&mut self) -> Result<(), SessionCode> {
        let next = next_phase(self.phase, Cmd::RepairBegin)?;
        self.open = None;
        self.stream = None;
        self.rank = 0;
        self.packs.clear();
        self.snap = None;
        self.verified = None;
        self.phase = next;
        Ok(())
    }

    /// `repair_end`: the open pack is published, then a table without the rotted tails is
    /// committed as `push_prepare` does (an empty table changes nothing).
    pub(crate) fn repair_end(&mut self, cx: &mut PushCtx<'_, S>, table: &[u8]) -> Result<(), SessionCode> {
        let next = next_phase(self.phase, Cmd::RepairEnd)?;
        if self.stream.is_some() {
            return Err(SessionCode::Order);
        }
        self.finish_open(cx)?;
        if !table.is_empty() {
            cx.log.repair_table(table)?;
        }
        self.phase = next;
        Ok(())
    }

    /// `push_begin`: pending becomes durable before the first pack. Answers how many packs
    /// of a prior push pending it carries.
    #[cfg(test)]
    pub(crate) fn begin(
        &mut self,
        cx: &mut PushCtx<'_, S>,
        snap: Id26,
        choice: Option<Value>,
        started_at: u64,
    ) -> Result<usize, SessionCode> {
        self.begin_with(cx, snap, choice.into(), started_at)
    }

    /// The begin of a push with everything it can record.
    pub(crate) fn begin_with(
        &mut self,
        cx: &mut PushCtx<'_, S>,
        snap: Id26,
        spec: BeginSpec,
        started_at: u64,
    ) -> Result<usize, SessionCode> {
        let next = next_phase(self.phase, Cmd::Begin)?;
        let carried = cx.log.begin(&snap, spec, started_at)?;
        self.open = None;
        self.stream = None;
        self.rank = 0;
        self.packs.clear();
        self.verified = None;
        self.snap = Some(snap);
        self.phase = next;
        Ok(carried)
    }

    fn writer(&mut self) -> Result<&mut Writer<S>, SessionCode> {
        self.open.as_mut().ok_or(SessionCode::Internal)?.writer()
    }

    /// Maps a failed add: by status, or as the objects of an abandoned pack to send again.
    fn settle(&mut self, err: AddErr, kind: u8) -> Result<Settled, SessionCode> {
        match err {
            AddErr::RolledBack(Cause::Seal(SealErr::Mismatch)) => Ok(Settled::Status(mismatch_status(kind))),
            AddErr::RolledBack(Cause::Seal(SealErr::Overrun | SealErr::Spec)) | AddErr::Sequence | AddErr::Full => {
                Ok(Settled::Status(PUT_INTERNAL))
            }
            AddErr::Duplicate => Ok(Settled::Status(PUT_OK)),
            AddErr::RolledBack(_) => {
                self.fail();
                Err(SessionCode::Io)
            }
            AddErr::Abandoned { returned } => {
                self.open = None;
                self.stream = None;
                Ok(Settled::Returned(returned))
            }
            AddErr::Dead => {
                self.open = None;
                Ok(Settled::Status(PUT_INTERNAL))
            }
        }
    }

    fn results_of(&mut self, err: AddErr, kind: u8, oid: Id32) -> Result<Vec<PutResult>, SessionCode> {
        Ok(match self.settle(err, kind)? {
            Settled::Status(status) => vec![result(status, oid)],
            Settled::Returned(oids) => returned_results(oids),
        })
    }

    /// Publishes the open pack and names it in `pending`. A pack without an object is dropped.
    pub(crate) fn finish_open(&mut self, cx: &mut PushCtx<'_, S>) -> Result<(), SessionCode> {
        let Some(pack) = self.open.take() else {
            return Ok(());
        };
        if pack.count() == 0 {
            return Ok(());
        }
        let Ok(id) = Id26::random() else {
            self.fail();
            return Err(SessionCode::Io);
        };
        if pack.finish(&cx.keys, &id).is_err() {
            self.fail();
            return Err(SessionCode::Io);
        }
        if self.phase != Phase::Repair {
            if let Err(code) = cx.log.add_pack(&id) {
                self.fail();
                return Err(code);
            }
        }
        self.packs.push(id);
        Ok(())
    }

    /// Closes the open pack at the end of a class or of the run.
    pub(crate) fn flush_pack(&mut self, cx: &mut PushCtx<'_, S>) -> Result<(), SessionCode> {
        self.finish_open(cx)
    }

    /// Places the next object: refuses what no pack can hold, closes the open pack when the
    /// object does not join it, and opens the object in the pack.
    fn open_object(&mut self, cx: &mut PushCtx<'_, S>, kind: u8, oid: Id32, plain_len: u64) -> Result<Opened, SessionCode> {
        let Some(class) = PackClass::of_kind(kind) else {
            return Ok(Opened::Refused(vec![result(PUT_INTERNAL, oid)]));
        };
        let len = sealed_len(plain_len);
        match plan(&[Item { kind, len }]) {
            Err(PlanErr::TooLarge(_)) => return Ok(Opened::Refused(vec![result(PUT_TOO_LARGE, oid)])),
            Err(PlanErr::Kind(_)) => return Ok(Opened::Refused(vec![result(PUT_INTERNAL, oid)])),
            Ok(_) => {}
        }
        if rank_of(class) < self.rank {
            return Err(SessionCode::Order);
        }
        let joins = self.open.as_ref().is_some_and(|open| open.fits(class, kind, len));
        if !joins {
            self.finish_open(cx)?;
        }
        if self.open.is_none() {
            match OpenPack::new(cx.sink, class, kind) {
                Ok(pack) => self.open = Some(pack),
                Err(_) => {
                    self.fail();
                    return Err(SessionCode::Io);
                }
            }
        }
        self.rank = rank_of(class);
        let begun = self.writer()?.begin_object(&cx.keys, kind, oid, plain_len, WRITE_CHUNK);
        match begun {
            Ok(()) => Ok(Opened::Ready),
            Err(err) => Ok(Opened::Refused(self.results_of(err, kind, oid)?)),
        }
    }

    /// Seals the last chunk of the open object.
    fn close_object(&mut self, kind: u8, oid: Id32) -> Result<Vec<PutResult>, SessionCode> {
        match self.writer()?.end_object() {
            Ok(_) => Ok(vec![result(PUT_OK, oid)]),
            Err(err) => self.results_of(err, kind, oid),
        }
    }

    fn put_memory(&mut self, cx: &mut PushCtx<'_, S>, kind: u8, oid: Id32, plain: &[u8]) -> Result<Vec<PutResult>, SessionCode> {
        if let Opened::Refused(answer) = self.open_object(cx, kind, oid, plain.len() as u64)? {
            return Ok(answer);
        }
        for piece in plain.chunks(WRITE_CHUNK as usize) {
            if let Err(err) = self.writer()?.write_part(piece) {
                return self.results_of(err, kind, oid);
            }
        }
        self.close_object(kind, oid)
    }

    /// `put_objects`: the frames, in order, each sealed into the open pack. A revoked
    /// session ends the call before the next frame.
    pub(crate) fn put_objects(&mut self, cx: &mut PushCtx<'_, S>, frames: &[ObjFrame<'_>]) -> Result<Vec<PutResult>, SessionCode> {
        let next = next_phase(self.phase, Cmd::Put)?;
        if self.stream.is_some() {
            return Err(SessionCode::Order);
        }
        self.phase = next;
        let mut out = Vec::with_capacity(frames.len());
        for frame in frames {
            if (cx.revoked)() {
                return Err(SessionCode::SessionGone);
            }
            out.extend(self.put_memory(cx, frame.kind, frame.oid, frame.plain)?);
        }
        Ok(out)
    }

    /// `obj_open`: starts a streamed object of `plain_len` bytes. An empty answer means it
    /// is open; otherwise the answer is the object's whole result.
    pub(crate) fn obj_open(&mut self, cx: &mut PushCtx<'_, S>, kind: u8, oid: Id32, plain_len: u64) -> Result<Vec<PutResult>, SessionCode> {
        let next = next_phase(self.phase, Cmd::Put)?;
        if self.stream.is_some() {
            return Err(SessionCode::Order);
        }
        self.phase = next;
        match self.open_object(cx, kind, oid, plain_len)? {
            Opened::Refused(answer) => Ok(answer),
            Opened::Ready => {
                self.stream = Some(Streaming { kind, oid });
                Ok(Vec::new())
            }
        }
    }

    /// `obj_write`: the next plaintext bytes of the streamed object. Empty answer: taken.
    pub(crate) fn obj_write(&mut self, data: &[u8]) -> Result<Vec<PutResult>, SessionCode> {
        next_phase(self.phase, Cmd::Put)?;
        let Some(Streaming { kind, oid }) = self.stream else {
            return Err(SessionCode::Order);
        };
        match self.writer()?.write_part(data) {
            Ok(()) => Ok(Vec::new()),
            Err(err) => {
                self.stream = None;
                self.results_of(err, kind, oid)
            }
        }
    }

    /// `obj_close`: seals the streamed object. Its hash is checked here.
    pub(crate) fn obj_close(&mut self) -> Result<Vec<PutResult>, SessionCode> {
        next_phase(self.phase, Cmd::Put)?;
        let Some(Streaming { kind, oid }) = self.stream.take() else {
            return Err(SessionCode::Order);
        };
        self.close_object(kind, oid)
    }

    // ------------------------------------------------------------ assets

    /// `hash_assets`: per request, the oid and size of the asset. A hash-named asset keeps
    /// the oid its name stands for and is not read; a literal one is read and hashed.
    pub(crate) fn hash_assets(&mut self, cx: &mut PushCtx<'_, S>, env: &AssetEnv<'_>, reqs: &[AssetReq]) -> Result<Vec<HashResult>, SessionCode> {
        next_phase(self.phase, Cmd::Hash)?;
        let mut out = Vec::with_capacity(reqs.len());
        for req in reqs {
            if (cx.revoked)() {
                return Err(SessionCode::SessionGone);
            }
            if !req.literal {
                out.push(HashResult { status: PUT_OK, oid: req.oid, size: 0 });
                continue;
            }
            out.push(match hash_one(&cx.keys, env, &req.key, cx.revoked)? {
                HashOutcome::Hashed(oid, size) => HashResult { status: PUT_OK, oid, size },
                HashOutcome::Unreadable => HashResult { status: PUT_UNREADABLE, oid: req.oid, size: 0 },
                HashOutcome::TooLarge => HashResult { status: PUT_TOO_LARGE, oid: req.oid, size: 0 },
            });
        }
        Ok(out)
    }

    /// `put_assets`: reads each asset from app data and seals it into the open pack.
    /// Each request's answers end with its own; an abandoned pack's earlier answers name
    /// objects of earlier requests and carry `HELD_OWNER`.
    pub(crate) fn put_assets(&mut self, cx: &mut PushCtx<'_, S>, env: &AssetEnv<'_>, reqs: &[AssetReq]) -> Result<Vec<AssetPut>, SessionCode> {
        let next = next_phase(self.phase, Cmd::Put)?;
        if self.stream.is_some() {
            return Err(SessionCode::Order);
        }
        self.phase = next;
        let mut out = Vec::with_capacity(reqs.len());
        for (ordinal, req) in reqs.iter().enumerate() {
            if (cx.revoked)() {
                return Err(SessionCode::SessionGone);
            }
            let group = self.put_asset(cx, env, req)?;
            let last = group.len().saturating_sub(1);
            let owner = u32::try_from(ordinal).map_err(|_| SessionCode::BadRequest)?;
            out.extend(group.into_iter().enumerate().map(|(at, result)| AssetPut { owner: if at == last { owner } else { HELD_OWNER }, result }));
        }
        Ok(out)
    }

    /// One asset. A source that no longer hashes to its oid is a hash-named asset gone
    /// `unreadable`, or a literal one re-hashed and sealed once more; failing again it is
    /// `changed`.
    fn put_asset(&mut self, cx: &mut PushCtx<'_, S>, env: &AssetEnv<'_>, req: &AssetReq) -> Result<Vec<PutResult>, SessionCode> {
        let status_of = |status: u8| vec![result(status, req.oid)];
        let first = self.seal_asset(cx, env, &req.key, req.oid)?;
        let sealed = match first {
            AssetSeal::Mismatch if req.literal => match hash_one(&cx.keys, env, &req.key, cx.revoked)? {
                HashOutcome::Hashed(oid, _) => match self.seal_asset(cx, env, &req.key, oid)? {
                    AssetSeal::Mismatch => return Ok(status_of(PUT_CHANGED)),
                    other => (other, oid),
                },
                HashOutcome::Unreadable => return Ok(status_of(PUT_UNREADABLE)),
                HashOutcome::TooLarge => return Ok(status_of(PUT_TOO_LARGE)),
            },
            AssetSeal::Mismatch => return Ok(status_of(PUT_UNREADABLE)),
            other => (other, req.oid),
        };
        match sealed {
            (AssetSeal::Sealed, oid) => Ok(vec![result(PUT_OK, oid)]),
            (AssetSeal::Unreadable, _) => Ok(status_of(PUT_UNREADABLE)),
            (AssetSeal::TooLarge, _) => Ok(status_of(PUT_TOO_LARGE)),
            (AssetSeal::Settled(answer), _) => Ok(answer),
            (AssetSeal::Mismatch, _) => Ok(status_of(PUT_CHANGED)),
        }
    }

    /// Reads the asset once into the open pack under `oid`.
    fn seal_asset(&mut self, cx: &mut PushCtx<'_, S>, env: &AssetEnv<'_>, key: &str, oid: Id32) -> Result<AssetSeal, SessionCode> {
        let Some(path) = asset_path(env, key) else {
            return Ok(AssetSeal::Unreadable);
        };
        let Ok((mut reader, len)) = (env.open)(&path) else {
            return Ok(AssetSeal::Unreadable);
        };
        if sealed_len(len) > PACK_CAP {
            return Ok(AssetSeal::TooLarge);
        }
        if let Opened::Refused(answer) = self.open_object(cx, KIND_ASSET, oid, len)? {
            return Ok(AssetSeal::Settled(answer));
        }
        let mut buf = vec![0u8; WRITE_CHUNK as usize];
        let mut remaining = len;
        let mut read_failed = false;
        while remaining > 0 {
            if (cx.revoked)() {
                return Err(SessionCode::SessionGone);
            }
            let take = remaining.min(u64::from(WRITE_CHUNK)) as usize;
            match reader.read(&mut buf[..take]) {
                Ok(0) => break,
                Ok(n) => {
                    if let Err(err) = self.writer()?.write_part(&buf[..n]) {
                        return self.asset_settled(err, oid);
                    }
                    remaining -= n as u64;
                }
                Err(e) if e.kind() == io::ErrorKind::Interrupted => {}
                Err(_) => {
                    read_failed = true;
                    break;
                }
            }
        }
        // A short plaintext fails the seal and cuts the object back out.
        match self.writer()?.end_object() {
            Ok(_) => Ok(AssetSeal::Sealed),
            Err(_) if read_failed => Ok(AssetSeal::Unreadable),
            Err(err) => self.asset_settled(err, oid),
        }
    }

    fn asset_settled(&mut self, err: AddErr, oid: Id32) -> Result<AssetSeal, SessionCode> {
        Ok(match self.settle(err, KIND_ASSET)? {
            Settled::Status(PUT_MISMATCH) => AssetSeal::Mismatch,
            Settled::Status(status) => AssetSeal::Settled(vec![result(status, oid)]),
            Settled::Returned(oids) => AssetSeal::Settled(returned_results(oids)),
        })
    }
}

enum AssetSeal {
    Sealed,
    /// Cut out: the bytes no longer hash to the oid.
    Mismatch,
    Unreadable,
    TooLarge,
    /// A whole answer already: a refusal, or the objects of an abandoned pack.
    Settled(Vec<PutResult>),
}

// ---------------------------------------------------------------- assets from app data

/// How an asset file is opened: the reader and the length it reports.
pub(crate) type AssetOpen<'a> = &'a dyn Fn(&Path) -> io::Result<(Box<dyn Read>, u64)>;

pub(crate) struct AssetEnv<'a> {
    /// The app data directory the asset keys are relative to.
    pub(crate) base: &'a Path,
    pub(crate) open: AssetOpen<'a>,
    pub(crate) windows: bool,
}

/// A regular file of the app data directory.
pub(crate) fn open_asset_file(path: &Path) -> io::Result<(Box<dyn Read>, u64)> {
    let file = File::open(path)?;
    let meta = file.metadata()?;
    if !meta.is_file() {
        return Err(io::Error::from(io::ErrorKind::InvalidInput));
    }
    Ok((Box::new(file), meta.len()))
}

/// The path of an asset key, after the addressable rules and the asset guard; `None` for a
/// key either refuses.
pub(crate) fn asset_path(env: &AssetEnv<'_>, key: &str) -> Option<PathBuf> {
    if addressable_violation(key, env.windows).is_some() {
        return None;
    }
    guarded_asset_path(env.base, key, env.windows).ok()
}

enum HashOutcome {
    Hashed(Id32, u64),
    Unreadable,
    TooLarge,
}

fn hash_one(keys: &ObjKeys, env: &AssetEnv<'_>, key: &str, revoked: &dyn Fn() -> bool) -> Result<HashOutcome, SessionCode> {
    let Some(path) = asset_path(env, key) else {
        return Ok(HashOutcome::Unreadable);
    };
    let Ok((mut reader, len)) = (env.open)(&path) else {
        return Ok(HashOutcome::Unreadable);
    };
    if sealed_len(len) > PACK_CAP {
        return Ok(HashOutcome::TooLarge);
    }
    let mut hasher = OidHasher::new(keys.id, KIND_ASSET);
    let mut buf = vec![0u8; WRITE_CHUNK as usize];
    let mut remaining = len;
    while remaining > 0 {
        if revoked() {
            return Err(SessionCode::SessionGone);
        }
        let take = remaining.min(u64::from(WRITE_CHUNK)) as usize;
        match reader.read(&mut buf[..take]) {
            Ok(0) => return Ok(HashOutcome::Unreadable),
            Ok(n) => {
                hasher.update(&buf[..n]);
                remaining -= n as u64;
            }
            Err(e) if e.kind() == io::ErrorKind::Interrupted => {}
            Err(_) => return Ok(HashOutcome::Unreadable),
        }
    }
    Ok(HashOutcome::Hashed(hasher.finish(), len))
}

/// One asset of a request: `mode u8 (0 literal, 1 hash-named) | oid[32] | keyLen u32le | key`.
/// A literal asset's oid is the one its hash pass answered; a hash-named asset's is the one
/// its name stands for.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct AssetReq {
    pub(crate) literal: bool,
    pub(crate) oid: Id32,
    pub(crate) key: String,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct HashResult {
    pub(crate) status: u8,
    pub(crate) oid: Id32,
    pub(crate) size: u64,
}

// ---------------------------------------------------------------- the wire

/// One object of a `put_objects` body: `kind u8 | oid[32] | plainLen u64le | plaintext`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct ObjFrame<'a> {
    pub(crate) kind: u8,
    pub(crate) oid: Id32,
    pub(crate) plain: &'a [u8],
}

const FRAME_HEAD: usize = 1 + ID32_LEN + 8;

fn oid_at(bytes: &[u8]) -> Id32 {
    let mut oid = [0u8; ID32_LEN];
    oid.copy_from_slice(&bytes[..ID32_LEN]);
    Id32(oid)
}

/// Parses a whole body with exact consumption: a short head, a length past the body, a kind
/// no pack holds or leftover bytes refuse the call before anything is written.
pub(crate) fn parse_object_frames(body: &[u8]) -> Result<Vec<ObjFrame<'_>>, SessionCode> {
    let mut out = Vec::new();
    let mut at = 0usize;
    while at < body.len() {
        if out.len() >= MAX_REQUEST_OIDS || body.len() - at < FRAME_HEAD {
            return Err(SessionCode::BadRequest);
        }
        let kind = body[at];
        if PackClass::of_kind(kind).is_none() {
            return Err(SessionCode::BadRequest);
        }
        let oid = oid_at(&body[at + 1..]);
        let len = u64::from_le_bytes(body[at + 1 + ID32_LEN..at + FRAME_HEAD].try_into().expect("8 bytes"));
        let start = at + FRAME_HEAD;
        let len = usize::try_from(len).map_err(|_| SessionCode::BadRequest)?;
        let end = start.checked_add(len).filter(|end| *end <= body.len()).ok_or(SessionCode::BadRequest)?;
        out.push(ObjFrame { kind, oid, plain: &body[start..end] });
        at = end;
    }
    Ok(out)
}

pub(crate) fn parse_asset_reqs(body: &[u8]) -> Result<Vec<AssetReq>, SessionCode> {
    const HEAD: usize = 1 + ID32_LEN + 4;
    let mut out = Vec::new();
    let mut at = 0usize;
    while at < body.len() {
        if out.len() >= MAX_REQUEST_OIDS || body.len() - at < HEAD {
            return Err(SessionCode::BadRequest);
        }
        let literal = match body[at] {
            0 => true,
            1 => false,
            _ => return Err(SessionCode::BadRequest),
        };
        let oid = oid_at(&body[at + 1..]);
        let key_len = u32::from_le_bytes(body[at + 1 + ID32_LEN..at + HEAD].try_into().expect("4 bytes")) as usize;
        let start = at + HEAD;
        let end = start.checked_add(key_len).filter(|end| *end <= body.len() && key_len <= KEY_CAP);
        let end = end.ok_or(SessionCode::BadRequest)?;
        let key = std::str::from_utf8(&body[start..end]).map_err(|_| SessionCode::BadRequest)?.to_owned();
        out.push(AssetReq { literal, oid, key });
        at = end;
    }
    Ok(out)
}

/// The reply of a put call: `status u8 | oid[32]` per entry.
pub(crate) fn encode_puts(results: &[PutResult]) -> Vec<u8> {
    let mut out = Vec::with_capacity(results.len() * (1 + ID32_LEN));
    for r in results {
        out.push(r.status);
        out.extend_from_slice(r.oid.as_bytes());
    }
    out
}

/// The reply of `put_assets`: `owner u32le | status u8 | oid[32]` per answer.
pub(crate) fn encode_asset_puts(results: &[AssetPut]) -> Vec<u8> {
    let mut out = Vec::with_capacity(results.len() * (4 + 1 + ID32_LEN));
    for r in results {
        out.extend_from_slice(&r.owner.to_le_bytes());
        out.push(r.result.status);
        out.extend_from_slice(r.result.oid.as_bytes());
    }
    out
}

/// The reply of `hash_assets`: `status u8 | oid[32] | size u64le` per request.
pub(crate) fn encode_hashes(results: &[HashResult]) -> Vec<u8> {
    let mut out = Vec::with_capacity(results.len() * (1 + ID32_LEN + 8));
    for r in results {
        out.push(r.status);
        out.extend_from_slice(r.oid.as_bytes());
        out.extend_from_slice(&r.size.to_le_bytes());
    }
    out
}

// ---------------------------------------------------------------- the base record log

/// The pending state of a push in the device's base record. Every call writes the record
/// whole and durably and changes the in-memory record only when the write succeeded.
pub(crate) struct BaseLog<'a, O: FileOps> {
    pub(crate) store: &'a BaseStore,
    pub(crate) folder: &'a Id26,
    pub(crate) base: &'a mut Option<BaseState>,
    pub(crate) dirty: &'a mut bool,
    pub(crate) ops: &'a O,
}

impl<O: FileOps> BaseLog<'_, O> {
    /// The parsed v1 record, a fresh one when there is none; any other state is the stop it
    /// demands (`newer`, `base-damaged`, `io`).
    fn parsed(&mut self) -> Result<&mut BaseFile, SessionCode> {
        if self.base.is_none() {
            *self.base = Some(self.store.read(self.ops));
        }
        if matches!(self.base, Some(BaseState::Missing)) {
            *self.base = Some(BaseState::Ok(BaseFile::fresh(self.folder)));
        }
        match self.base {
            Some(BaseState::Ok(file)) => Ok(file),
            Some(other) => Err(usable_base(other).err().unwrap_or(SessionCode::Internal)),
            None => Err(SessionCode::Internal),
        }
    }

    fn commit(&mut self, edit: impl FnOnce(&mut BaseFile) -> Result<(), SessionCode>) -> Result<(), SessionCode> {
        let mut next = self.parsed()?.clone();
        edit(&mut next)?;
        self.store.write(self.ops, &next).map_err(SessionCode::from)?;
        *self.parsed()? = next;
        *self.dirty = false;
        Ok(())
    }
}

impl<O: FileOps> PendingLog for BaseLog<'_, O> {
    fn begin(&mut self, snap: &Id26, spec: BeginSpec, started_at: u64) -> Result<usize, SessionCode> {
        /// The record change of a begin; answers the packs it carries.
        fn apply(file: &mut BaseFile, snap: &Id26, spec: BeginSpec, started_at: u64) -> usize {
            file.begin_push(snap, spec.choice, started_at);
            if let Some(held) = spec.held {
                file.held_sides = held;
            }
            if let Some(pending) = &mut file.pending {
                pending.mark = spec.mark;
                pending.packs.retain(|pack| !spec.damaged.iter().any(|damaged| damaged.as_str() == pack.as_str()));
            }
            file.pending.as_ref().map_or(0, |pending| pending.packs.len())
        }
        if spec.over == Some(Over::Damaged) {
            let mut next = BaseFile::fresh(self.folder);
            let carried = apply(&mut next, snap, spec, started_at);
            self.store.replace_damaged(self.ops, &next).map_err(SessionCode::from)?;
            *self.base = Some(BaseState::Ok(next));
            *self.dirty = false;
            return Ok(carried);
        }
        let mut carried = 0;
        self.commit(|file| {
            carried = apply(file, snap, spec, started_at);
            Ok(())
        })?;
        Ok(carried)
    }

    fn add_pack(&mut self, pack: &Id26) -> Result<(), SessionCode> {
        self.commit(|file| file.add_pack(pack).map_err(SessionCode::from))
    }

    fn prepare(&mut self, table: &[u8], base_state: Option<&str>) -> Result<u64, SessionCode> {
        let (store, ops) = (self.store, self.ops);
        let file = self.parsed()?;
        let gen = store.next_table_gen(file);
        store.commit_prepare(ops, file, gen, table, base_state).map_err(SessionCode::from)?;
        *self.dirty = false;
        Ok(gen)
    }

    fn verify_failed(&mut self) -> Result<Vec<String>, SessionCode> {
        Ok(self.parsed()?.verify_failed.clone())
    }

    fn advance(&mut self, snap: &Id26, links: &RootLinks) -> Result<(), SessionCode> {
        let (store, ops) = (self.store, self.ops);
        let file = self.parsed()?;
        store
            .commit_advance(ops, file, snap, &links.manifest_oid, &links.lineage, &links.supersedes)
            .map_err(SessionCode::from)?;
        *self.dirty = false;
        Ok(())
    }

    fn fail_verify(&mut self, snap: &Id26) -> Result<(), SessionCode> {
        self.commit(|file| {
            file.mark_verify_failed(snap);
            Ok(())
        })
    }

    fn repair_table(&mut self, table: &[u8]) -> Result<(), SessionCode> {
        let (store, ops) = (self.store, self.ops);
        let file = self.parsed()?;
        let gen = store.next_table_gen(file);
        store.commit_repair_table(ops, file, gen, table).map_err(SessionCode::from)?;
        *self.dirty = false;
        Ok(())
    }
}

// ---------------------------------------------------------------- the calls

/// Runs one push call over the leased session: the boundary check first, the machine, the
/// keys and the record log borrowed together. A revoked session is wiped before the answer.
fn with_push<O: FileOps, R>(
    lease: &mut Lease<'_>,
    ops: &O,
    work: impl FnOnce(&mut PushMachine<FolderSink>, &mut PushCtx<'_, FolderSink>) -> Result<R, SessionCode>,
) -> Result<R, SessionCode> {
    lease.checkpoint()?;
    let flag = lease.revoked_flag();
    let revoked = move || flag.load(Ordering::SeqCst);
    let result = {
        let parts = lease.session_mut().push_parts();
        match (parts.keys.id(), parts.keys.enc()) {
            (Some(id), Some(enc)) => {
                let mut log = BaseLog { store: parts.store, folder: parts.folder, base: parts.base, dirty: parts.dirty, ops };
                let mut cx = PushCtx { sink: parts.sink, keys: ObjKeys { id, enc }, log: &mut log, revoked: &revoked };
                work(parts.machine, &mut cx)
            }
            _ => Err(SessionCode::SessionGone),
        }
    };
    if matches!(result, Err(SessionCode::SessionGone)) {
        let _ = lease.checkpoint();
    }
    result
}

/// A `newer` answer ends the session's writes, the close included; any other code passes.
pub(super) fn stopped_by(lease: &mut Lease<'_>, code: SessionCode) -> SessionCode {
    if code == SessionCode::Newer {
        lease.session_mut().stop_writes();
    }
    code
}

/// What `push_begin` tells the page.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct BeginReply {
    /// The packs of a prior attempt this push carries.
    pub(crate) carried: usize,
}

/// `push_begin` with only a snapId and a choice: a newer view stops it; otherwise pending is durable when it answers.
#[cfg(test)]
pub(crate) fn run_begin<O: FileOps>(
    lease: &mut Lease<'_>,
    ops: &O,
    snap: &str,
    choice: Option<Value>,
    now: u64,
) -> Result<BeginReply, SessionCode> {
    lease.checkpoint()?;
    let snap = Id26::parse(snap).ok_or(SessionCode::BadRequest)?;
    begin_checked(lease, ops, snap, choice.into(), now)
}

/// The body of `push_begin`.
#[derive(Debug, Deserialize)]
#[cfg_attr(test, derive(Serialize))]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(super) struct PushBeginBody {
    pub(super) snap_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(super) choice: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(super) over: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(super) held: Option<HeldSides>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(super) mark: Option<String>,
}

/// The snapId and spec of a `push_begin` body. Its shape is judged here, before the record is looked at: an unknown
/// member, a `snapId` that is no id, a `mark` that is no token, `held` outside its bounds, an `over` other than a
/// pull or `"damaged"`, or an `over` without a choice is `bad-request`.
pub(super) fn parse_push_begin(body: &[u8]) -> Result<(Id26, BeginSpec), SessionCode> {
    let body: PushBeginBody = serde_json::from_slice(body).map_err(|_| SessionCode::BadRequest)?;
    let snap = Id26::parse(&body.snap_id).ok_or(SessionCode::BadRequest)?;
    let over = match &body.over {
        None => None,
        Some(value) => match Over::parse(value) {
            Some(Over::Push { .. }) | None => return Err(SessionCode::BadRequest),
            over => over,
        },
    };
    if (over.is_some() && body.choice.is_none())
        || !body.held.as_ref().map_or(true, held_valid)
        || !body.mark.as_deref().map_or(true, is_token)
    {
        return Err(SessionCode::BadRequest);
    }
    Ok((snap, BeginSpec { choice: body.choice, over, held: body.held, mark: body.mark, damaged: Vec::new() }))
}

/// `push_begin`: see `parse_push_begin` and `begin_checked`.
pub(crate) fn run_push_begin<O: FileOps>(lease: &mut Lease<'_>, ops: &O, body: &[u8], now: u64) -> Result<BeginReply, SessionCode> {
    lease.checkpoint()?;
    let (snap, spec) = parse_push_begin(body)?;
    begin_checked(lease, ops, snap, spec, now)
}

/// The record and view checks of a begin, then the begin. A pull it replaced has its stage deleted after the
/// write; a delete that fails is left for the next cleanup.
fn begin_checked<O: FileOps>(lease: &mut Lease<'_>, ops: &O, snap: Id26, mut spec: BeginSpec, now: u64) -> Result<BeginReply, SessionCode> {
    let state = lease.session_mut().load_base(ops).clone();
    let stop = {
        let session = lease.session();
        let Some(view) = session.run_view().data() else {
            return Err(SessionCode::Order);
        };
        match &spec.over {
            Some(over) => over_preconditions(view, &state, over),
            None => preconditions(view, &state, session.folder_id(), spec.choice.is_some()),
        }
    };
    if let Err(code) = stop {
        return Err(stopped_by(lease, code));
    }
    if let Some(view) = lease.session().run_view().data() {
        spec.damaged = view.damaged_indexes.iter().map(|(pack, _)| pack.clone()).collect();
    }
    let replaced = match &spec.over {
        Some(Over::Pull { snap, .. }) => Some(snap.clone()),
        _ => None,
    };
    lease.session_mut().set_published(None);
    let reply = with_push(lease, ops, |machine, cx| machine.begin_with(cx, snap, spec, now).map(|carried| BeginReply { carried }))?;
    if let Some(replaced) = replaced {
        let session = lease.session();
        remove_stage(session.store().dir(), session.folder_id(), &replaced);
    }
    Ok(reply)
}

pub(crate) fn run_put_objects<O: FileOps>(lease: &mut Lease<'_>, ops: &O, body: &[u8]) -> Result<Vec<u8>, SessionCode> {
    let frames = parse_object_frames(body)?;
    with_push(lease, ops, |machine, cx| machine.put_objects(cx, &frames).map(|r| encode_puts(&r)))
}

pub(crate) fn run_obj_open<O: FileOps>(lease: &mut Lease<'_>, ops: &O, body: &[u8]) -> Result<Vec<u8>, SessionCode> {
    if body.len() != FRAME_HEAD || PackClass::of_kind(body[0]).is_none() {
        return Err(SessionCode::BadRequest);
    }
    let kind = body[0];
    let oid = oid_at(&body[1..]);
    let len = u64::from_le_bytes(body[1 + ID32_LEN..].try_into().expect("8 bytes"));
    with_push(lease, ops, |machine, cx| machine.obj_open(cx, kind, oid, len).map(|r| encode_puts(&r)))
}

pub(crate) fn run_obj_write<O: FileOps>(lease: &mut Lease<'_>, ops: &O, body: &[u8]) -> Result<Vec<u8>, SessionCode> {
    with_push(lease, ops, |machine, _| machine.obj_write(body).map(|r| encode_puts(&r)))
}

pub(crate) fn run_obj_close<O: FileOps>(lease: &mut Lease<'_>, ops: &O) -> Result<Vec<u8>, SessionCode> {
    with_push(lease, ops, |machine, _| machine.obj_close().map(|r| encode_puts(&r)))
}

/// Closes the open pack, naming it in `pending`.
pub(crate) fn run_flush_pack<O: FileOps>(lease: &mut Lease<'_>, ops: &O) -> Result<(), SessionCode> {
    with_push(lease, ops, |machine, cx| machine.flush_pack(cx))
}

pub(crate) fn run_hash_assets<O: FileOps>(lease: &mut Lease<'_>, ops: &O, env: &AssetEnv<'_>, body: &[u8]) -> Result<Vec<u8>, SessionCode> {
    let reqs = parse_asset_reqs(body)?;
    with_push(lease, ops, |machine, cx| machine.hash_assets(cx, env, &reqs).map(|r| encode_hashes(&r)))
}

pub(crate) fn run_put_assets<O: FileOps>(lease: &mut Lease<'_>, ops: &O, env: &AssetEnv<'_>, body: &[u8]) -> Result<Vec<u8>, SessionCode> {
    let reqs = parse_asset_reqs(body)?;
    with_push(lease, ops, |machine, cx| machine.put_assets(cx, env, &reqs).map(|r| encode_asset_puts(&r)))
}

// ---------------------------------------------------------------- root bodies

/// The members of a root body Rust reads: the ids that place it in the history and the
/// manifest oid a base names. Everything else in the body is the page's.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct RootLinks {
    pub(crate) snap_id: Id26,
    pub(crate) folder_id: Id26,
    pub(crate) lineage: Vec<String>,
    pub(crate) supersedes: Vec<String>,
    pub(crate) manifest_oid: String,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum RootBody {
    /// `rts` above the version this build writes.
    Newer,
    Links(RootLinks),
    /// Authenticated, but not a root body of this version.
    Unreadable,
}

fn id_list(value: Option<&Value>, cap: usize) -> Option<Vec<String>> {
    let items = value?.as_array()?;
    if items.len() > cap {
        return None;
    }
    items.iter().map(|item| item.as_str().filter(|text| Id26::parse(text).is_some()).map(str::to_owned)).collect()
}

pub(crate) fn parse_root_body(plain: &[u8]) -> RootBody {
    let Ok(Value::Object(top)) = serde_json::from_slice::<Value>(plain) else {
        return RootBody::Unreadable;
    };
    match top.get("rts").and_then(Value::as_u64) {
        Some(1) => {}
        Some(version) if version > 1 => return RootBody::Newer,
        _ => return RootBody::Unreadable,
    }
    let id_of = |key: &str| top.get(key).and_then(Value::as_str).and_then(Id26::parse);
    let (Some(snap_id), Some(folder_id)) = (id_of("snapId"), id_of("folderId")) else {
        return RootBody::Unreadable;
    };
    let (Some(lineage), Some(supersedes)) =
        (id_list(top.get("lineage"), LINEAGE_CAP), id_list(top.get("supersedes"), SUPERSEDES_CAP))
    else {
        return RootBody::Unreadable;
    };
    let manifest = top.get("manifest").and_then(|m| m.get("oid")).and_then(Value::as_str).filter(|oid| is_token(oid));
    match manifest {
        Some(oid) => RootBody::Links(RootLinks { snap_id, folder_id, lineage, supersedes, manifest_oid: oid.to_owned() }),
        None => RootBody::Unreadable,
    }
}

// ---------------------------------------------------------------- the whole root body

/// The frame format, codec, unit types, side row version and feature names this build reads, and
/// the bucket counts of a root. The page holds the same values; the shared vector binds both.
pub(crate) const MAX_FRAME_FMT: u64 = 1;
pub(crate) const MAX_CODEC: u64 = 0;
pub(crate) const MAX_SIDE_VERSION: u64 = 1;
pub(crate) const KNOWN_UNIT_TYPES: std::ops::RangeInclusive<u64> = 1..=33;
/// The feature names of `manifest.req` this build reads, sorted: the page's `KNOWN_REQ`.
pub(crate) const KNOWN_REQ: [&str; 9] = [
    "chat-alt", "chat-alt-shared", "chat-drafts", "mcp-servers", "module-buckets", "skill-library", "task-presets",
    "utility-conversations", "utility-workspaces",
];
const ASSET_BUCKETS: usize = 256;
const INLAY_BUCKETS: usize = 64;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum BodyCheck {
    Ok,
    /// A later root version, a `max` above what this build reads, or a feature it does not know.
    Newer,
    /// Authenticated, but the page refuses it as damaged.
    Rejected,
}

/// A JSON number the page calls a count: a safe non-negative integer, `1.0` included.
fn count_of(value: &Value) -> Option<u64> {
    let n = value.as_f64()?;
    (n >= 0.0 && n <= 9_007_199_254_740_991.0 && n.fract() == 0.0).then_some(n as u64)
}

/// Whether any member of `max` that can be read is above what this build reads.
fn max_is_newer(max: Option<&Value>) -> bool {
    let Some(max) = max.and_then(Value::as_object) else {
        return false;
    };
    let above = |key: &str, known: u64| max.get(key).and_then(count_of).is_some_and(|value| value > known);
    let unit = max.get("unitTypes").and_then(Value::as_array);
    let side = max.get("sideV").and_then(Value::as_object);
    above("frameFmt", MAX_FRAME_FMT)
        || above("codec", MAX_CODEC)
        || unit.is_some_and(|types| types.iter().filter_map(count_of).any(|t| !KNOWN_UNIT_TYPES.contains(&t)))
        || side.is_some_and(|sides| sides.values().filter_map(count_of).any(|v| v > MAX_SIDE_VERSION))
}

/// Whether `manifest.req` holds a feature name this build does not know. A list that holds
/// anything but texts is broken, not newer.
fn req_is_newer(manifest: Option<&Value>) -> bool {
    manifest.and_then(|m| m.get("req")).and_then(Value::as_array).is_some_and(|req| {
        req.iter().all(Value::is_string) && req.iter().filter_map(Value::as_str).any(|name| !KNOWN_REQ.contains(&name))
    })
}

fn is_oid_value(value: &Value) -> bool {
    value.as_str().is_some_and(|text| Id32::parse(text).is_some())
}

fn oid_list_of(value: Option<&Value>, len: usize) -> bool {
    value.and_then(Value::as_array).is_some_and(|items| items.len() == len && items.iter().all(is_oid_value))
}

fn is_count_member(value: Option<&Value>) -> bool {
    value.and_then(count_of).is_some()
}

fn is_text_member(value: Option<&Value>) -> bool {
    value.is_some_and(Value::is_string)
}

/// The shape rules of the page's `classifyRoot` below the version, `max` and `req`. `expected` is the
/// snapId of the file name and the folderId of the marker; without it the two ids are not
/// compared.
fn body_has_the_shape(top: &serde_json::Map<String, Value>, expected: Option<(&Id26, &Id26)>) -> bool {
    let named = |key: &str, id: &Id26| top.get(key).and_then(Value::as_str) == Some(id.as_str());
    if expected.is_some_and(|(snap, folder)| !named("snapId", snap) || !named("folderId", folder)) {
        return false;
    }
    let (Some(lineage), Some(_)) = (id_list(top.get("lineage"), LINEAGE_CAP), id_list(top.get("supersedes"), SUPERSEDES_CAP))
    else {
        return false;
    };
    let parent_agrees = match top.get("parent") {
        Some(Value::Null) => lineage.is_empty(),
        Some(Value::String(parent)) => Id26::parse(parent).is_some() && lineage.first() == Some(parent),
        _ => false,
    };
    let device = top.get("device").and_then(Value::as_object);
    let device_ok = device.is_some_and(|d| ["label", "platform", "tag"].iter().all(|key| is_text_member(d.get(*key))));
    let manifest_ok = top.get("manifest").and_then(Value::as_object).is_some_and(|m| {
        m.get("oid").is_some_and(is_oid_value)
            && m.get("req").and_then(Value::as_array).is_some_and(|req| req.iter().all(Value::is_string))
    });
    let max_ok = top.get("max").and_then(Value::as_object).is_some_and(|max| {
        is_count_member(max.get("frameFmt"))
            && is_count_member(max.get("codec"))
            && max.get("unitTypes").and_then(Value::as_array).is_some_and(|types| types.iter().all(|t| count_of(t).is_some()))
            && max.get("sideV").and_then(Value::as_object).is_some_and(|sides| sides.values().all(|v| count_of(v).is_some()))
    });
    let omitted_ok = top.get("omitted").and_then(Value::as_object).is_some_and(|omitted| {
        omitted.get("list").is_some_and(|list| list.is_null() || is_oid_value(list))
            && omitted.get("counts").and_then(Value::as_array).is_some_and(|rows| rows.iter().all(omitted_row_ok))
    });
    let counts_ok = top
        .get("counts")
        .and_then(Value::as_object)
        .is_some_and(|counts| is_count_member(counts.get("objects")) && is_count_member(counts.get("bytes")));
    parent_agrees
        && device_ok
        && is_text_member(top.get("writer"))
        && is_count_member(top.get("createdAt"))
        && is_count_member(top.get("committedAt"))
        && top.get("state").is_some_and(is_oid_value)
        && manifest_ok
        && max_ok
        && oid_list_of(top.get("assets"), ASSET_BUCKETS)
        && oid_list_of(top.get("inlays"), INLAY_BUCKETS)
        && top.get("side").and_then(Value::as_object).is_some_and(|side| side.values().all(is_oid_value))
        && omitted_ok
        && counts_ok
}

fn omitted_row_ok(row: &Value) -> bool {
    let text = |key: &str| row.get(key).and_then(Value::as_str);
    row.is_object()
        && text("kind").is_some_and(|kind| ["unit", "asset", "inlay", "side"].contains(&kind))
        && text("reason").is_some_and(|reason| ["changed", "unreadable", "too-large"].contains(&reason))
        && is_count_member(row.get("count"))
}

/// Every rule of the page's `classifyRoot`, in its order: JSON, `rts`, `max` where it can be read,
/// `req`, then the shape. A later build that raised any member of `max` or added a feature name is
/// newer, never damaged.
pub(crate) fn check_root_body(plain: &[u8], expected: Option<(&Id26, &Id26)>) -> BodyCheck {
    let Ok(Value::Object(top)) = serde_json::from_slice::<Value>(plain) else {
        return BodyCheck::Rejected;
    };
    let rts = top.get("rts").and_then(Value::as_f64);
    if rts.is_some_and(|version| version.fract() == 0.0 && version > 1.0) {
        return BodyCheck::Newer;
    }
    if rts != Some(1.0) {
        return BodyCheck::Rejected;
    }
    if max_is_newer(top.get("max")) || req_is_newer(top.get("manifest")) {
        return BodyCheck::Newer;
    }
    if body_has_the_shape(&top, expected) {
        BodyCheck::Ok
    } else {
        BodyCheck::Rejected
    }
}

fn seal_root(keys: &ObjKeys, snap: &Id26, plain: &[u8]) -> Result<Vec<u8>, SessionCode> {
    if plain.len() as u64 > ROOT_PLAIN_CAP {
        return Err(SessionCode::BadRequest);
    }
    let spec = SealSpec {
        kind: KIND_ROOT,
        plain_len: plain.len() as u64,
        chunk_size: WRITE_CHUNK,
        id: IdSpec::Fixed(root_id32(keys.id, snap)),
    };
    let mut sealer = Sealer::new(keys, &spec).map_err(|_| SessionCode::Internal)?;
    let mut out = Vec::new();
    sealer.write(plain, &mut out).map_err(|_| SessionCode::Internal)?;
    sealer.finish(&mut out).map_err(|_| SessionCode::Internal)?;
    Ok(out)
}

// ---------------------------------------------------------------- preconditions

/// Precondition 1 (I12): anything a newer build wrote, anywhere in the view, or a base
/// record this build cannot use, stops the run before it writes or deletes anything.
/// Answers the parsed record, `None` when there is none.
fn stop_newer<'a>(view: &ViewData, state: &'a BaseState) -> Result<Option<&'a BaseFile>, SessionCode> {
    let file = match state {
        BaseState::Ok(file) => Some(file),
        BaseState::Missing => None,
        other => return Err(usable_base(other).err().unwrap_or(SessionCode::Internal)),
    };
    if !view.newer_indexes.is_empty() {
        return Err(SessionCode::Newer);
    }
    for root in &view.roots {
        match &root.state {
            RootState::Newer(_) => return Err(SessionCode::Newer),
            RootState::Ok(plain) if check_root_body(plain, None) == BodyCheck::Newer => return Err(SessionCode::Newer),
            _ => {}
        }
    }
    Ok(file)
}

/// The preconditions of a begin that names `over`, push and pull alike. A newer view or record is `newer`, an
/// unreadable record `io`, a damaged one `base-damaged` unless `over` is `damaged`, which asks for a damaged record
/// and nothing else. A pull or push `over` asks for the pending it names, else `order`.
pub(super) fn over_preconditions(view: &ViewData, state: &BaseState, over: &Over) -> Result<(), SessionCode> {
    if view.newer() || matches!(state, BaseState::Newer) {
        return Err(SessionCode::Newer);
    }
    match (state, over) {
        (BaseState::Damaged, Over::Damaged) => Ok(()),
        (BaseState::Ok(file), _) if file.pending_matches(over) => Ok(()),
        _ => usable_base(state).and(Err(SessionCode::Order)),
    }
}

/// The push preconditions that Rust can decide (S6). Precondition 3 (the table and the
/// restore signal) is the page's. This PC's own verify-failed roots are removed from the
/// root set first, by name, whatever their state, for 2(a) and 2(b) alike. A begin that
/// carries a `choice` is the resume of a choice the page validated: only 1 applies. A pull
/// pending refuses every begin, with or without a `choice` and whatever the roots, right
/// after 1: a begin over it would replace the pull pending, which the pull's own steps
/// resume or drop.
pub(crate) fn preconditions(view: &ViewData, state: &BaseState, folder: &Id26, with_choice: bool) -> Result<(), SessionCode> {
    let file = stop_newer(view, state)?;
    if file.and_then(|f| f.pending.as_ref()).is_some_and(|p| p.kind == "pull") {
        return Err(SessionCode::PullPending);
    }
    if with_choice {
        return Ok(());
    }
    let ignored = |snap: &Id26| file.is_some_and(|f| f.is_verify_failed(snap));
    let mut ok: Vec<RootLinks> = Vec::new();
    let mut others = 0usize;
    for root in view.roots.iter().filter(|root| !ignored(&root.snap)) {
        match &root.state {
            RootState::Ok(plain) => match parse_root_body(plain) {
                RootBody::Links(links) if links.snap_id == root.snap && links.folder_id == *folder => ok.push(links),
                _ => others += 1,
            },
            _ => others += 1,
        }
    }
    match file.and_then(|f| f.base.as_ref()) {
        None => {
            if !ok.is_empty() || others > 0 {
                return Err(SessionCode::NotFastForward);
            }
        }
        Some(base) => {
            let named: BTreeSet<&str> =
                ok.iter().flat_map(|links| links.lineage.iter().chain(links.supersedes.iter())).map(String::as_str).collect();
            let mut tips = ok.iter().filter(|links| !named.contains(links.snap_id.as_str()));
            let tip = tips.next();
            if tip.map(|links| links.snap_id.as_str()) != Some(base.snap_id.as_str()) || tips.next().is_some() {
                return Err(SessionCode::NotFastForward);
            }
        }
    }
    let choice_pending = file.and_then(|f| f.pending.as_ref()).is_some_and(|p| p.kind == "push" && p.choice.is_some());
    if choice_pending {
        return Err(SessionCode::NeedsChoice);
    }
    Ok(())
}

// ---------------------------------------------------------------- verify

/// A run that wrote at most this many envelope bytes has every new envelope decrypted.
pub(crate) const VERIFY_FULL_LIMIT: u64 = 256 * 1024 * 1024;
/// Above the limit, about this many new leaf, side and asset envelopes are decrypted.
const VERIFY_SAMPLE: usize = 64;
/// The most oids a verify request carries: the closure of a snapshot.
const MAX_CLOSURE_OIDS: usize = 1 << 22;
/// Above the full limit, a sampled envelope longer than this is checked chunk-wise: the
/// memory of a verify stays bounded by a few chunks whatever the asset size.
#[cfg(not(test))]
pub(crate) const WHOLE_OPEN_LIMIT: u64 = 16 * 1024 * 1024;
#[cfg(test)]
pub(crate) const WHOLE_OPEN_LIMIT: u64 = 4096;
/// About this many chunks of a large sampled envelope are authenticated, besides its first
/// and last.
const CHUNK_SAMPLE: usize = 8;

/// Authenticates the salt, the first and last chunk and a spread of the chunks between, each
/// read by its own bounded range. The oid binding is not checked: it needs the whole
/// plaintext.
fn verify_chunks<S: SyncSink>(sink: &S, keys: &ObjKeys, pack: &Id26, entry: &Entry) -> Result<(), ReadErr> {
    entry.validate()?;
    let name = ObjName::Pack(pack.clone());
    let salt = sink.read_range(&name, entry.offset, SALT_LEN as u64)?;
    let n = chunk_count(entry.plain_len, entry.chunk_size);
    let mut picks: BTreeSet<u64> = BTreeSet::new();
    picks.insert(0);
    picks.insert(n - 1);
    picks.extend(spread(n as usize, CHUNK_SAMPLE).into_iter().map(|i| i as u64));
    for index in picks {
        let Some((at, len)) = pack_chunk_span(entry, index) else {
            return Err(ReadErr::Env(damaged("chunk-index")));
        };
        let sealed = sink.read_range(&name, entry.offset + at, len)?;
        open_pack_chunk(keys, entry, &salt, index, &sealed)?;
    }
    Ok(())
}

/// `count` indexes spread evenly over `n`.
pub(crate) fn spread(n: usize, count: usize) -> Vec<usize> {
    if n <= count {
        return (0..n).collect();
    }
    (0..count).map(|i| i * n / count).collect()
}

/// What a verify found. `ok` false means the root is not adopted.
pub(crate) struct VerifyOutcome {
    pub(crate) view: ViewData,
    pub(crate) bad: BadSet,
    pub(crate) links: Option<RootLinks>,
    pub(crate) ok: bool,
}

/// D4.9. Re-lists the folder and re-opens the root from disk; decrypts every index and
/// every tree object of this run's packs; decrypts every new envelope when they total at
/// most `full_limit`, otherwise a spread of about 64 leaf, side and asset envelopes drawn
/// from them only; then checks that every closure oid has a complete location of exact
/// size that is not in `bad`. A failing envelope's location goes into `bad`. Pre-existing
/// envelopes are never opened.
pub(crate) fn verify_run<S: SyncSink>(
    sink: &S,
    keys: &ObjKeys,
    cache: &mut ViewCache,
    folder: &Id26,
    snap: &Id26,
    packs: &[Id26],
    closure: &[Id32],
    mut bad: BadSet,
    full_limit: u64,
    revoked: &dyn Fn() -> bool,
) -> Result<VerifyOutcome, SessionCode> {
    let view = build_view(sink, keys, cache, folder, revoked)?;
    let mut ok = true;
    let links = view.roots.iter().find(|root| root.snap == *snap).and_then(|root| match &root.state {
        RootState::Ok(plain) => match parse_root_body(plain) {
            RootBody::Links(links) if links.snap_id == *snap && links.folder_id == *folder => Some(links),
            _ => None,
        },
        _ => None,
    });
    ok &= links.is_some();

    let listing = sink.list().map_err(|_| SessionCode::Io)?;
    let mut sizes: BTreeMap<&Id26, (Option<u64>, Option<u64>)> = BTreeMap::new();
    for (name, size) in &listing.valid {
        match name {
            ObjName::Pack(id) => sizes.entry(id).or_default().0 = Some(*size),
            ObjName::PackIndex(id) => sizes.entry(id).or_default().1 = Some(*size),
            _ => {}
        }
    }
    let mut envelopes: Vec<(&Id26, Entry)> = Vec::new();
    for pack in packs {
        if revoked() {
            return Err(SessionCode::SessionGone);
        }
        let (rtp, rti) = sizes.get(pack).copied().unwrap_or_default();
        match classify_pair(sink, keys, pack, rtp, rti).map_err(|_| SessionCode::Io)? {
            Pair::Complete(index) => envelopes.extend(index.entries.iter().map(|entry| (pack, *entry))),
            // A pack that left the folder or is still arriving offers no envelope to open;
            // the closure check below decides whether anything still depends on it.
            Pair::Absent | Pair::Vanished | Pair::Invisible | Pair::Short => {}
            Pair::Damaged(_) | Pair::Newer(_) => ok = false,
        }
    }
    let total: u64 = envelopes.iter().map(|(_, entry)| entry.len).sum();
    let tree = |entry: &Entry| matches!(entry.kind, 2 | 6 | 7);
    let leafish: Vec<usize> = (0..envelopes.len()).filter(|i| !tree(&envelopes[*i].1)).collect();
    let mut chosen: BTreeSet<usize> = (0..envelopes.len()).filter(|i| tree(&envelopes[*i].1)).collect();
    let sampled = total > full_limit;
    if sampled {
        chosen.extend(spread(leafish.len(), VERIFY_SAMPLE).into_iter().map(|i| leafish[i]));
    } else {
        chosen.extend(leafish);
    }
    for at in chosen {
        if revoked() {
            return Err(SessionCode::SessionGone);
        }
        let (pack, entry) = &envelopes[at];
        // A location an earlier read already found failing stays in `bad`; whether anything
        // still depends on it is the closure check's question.
        if bad.contains(pack, &entry.oid) {
            continue;
        }
        let opened = if sampled && !tree(entry) && entry.len > WHOLE_OPEN_LIMIT {
            verify_chunks(sink, keys, pack, entry)
        } else {
            read_object(sink, keys, pack, entry).map(|_| ())
        };
        match opened {
            Ok(()) => {}
            Err(ReadErr::Env(_)) => {
                bad.add(pack, entry.oid);
                ok = false;
            }
            Err(ReadErr::Sink(e)) => match e.code() {
                SinkCode::PastEof => {
                    bad.add(pack, entry.oid);
                    ok = false;
                }
                SinkCode::NotFound => ok = false,
                _ => return Err(SessionCode::Io),
            },
        }
    }
    let held = |oid: &Id32| view.locations.get(oid).is_some_and(|locs| locs.iter().any(|loc| good_location(loc, oid, &bad)));
    ok &= closure.iter().all(held);
    Ok(VerifyOutcome { view, bad, links, ok })
}

fn parse_closure(body: &[u8]) -> Result<Vec<Id32>, SessionCode> {
    if body.len() % ID32_LEN != 0 || body.len() / ID32_LEN > MAX_CLOSURE_OIDS {
        return Err(SessionCode::BadRequest);
    }
    Ok(body.chunks_exact(ID32_LEN).map(oid_at).collect())
}

/// `push_verify`. A pass leaves the machine ready for the advance; a failure records the
/// root in `verifyFailed` and its bad locations in `bad`, keeps pending and the base, and
/// answers `verify-failed`.
pub(crate) fn run_verify_with<O: FileOps>(lease: &mut Lease<'_>, ops: &O, body: &[u8], full_limit: u64) -> Result<(), SessionCode> {
    lease.checkpoint()?;
    let closure = parse_closure(body)?;
    let snap = with_push(lease, ops, |machine, _| machine.begin_verify())?;
    let packs: Vec<Id26> = lease.session_mut().pending_packs(ops).into_iter().collect();
    let flag = lease.revoked_flag();
    let revoked = move || flag.load(Ordering::SeqCst);
    let outcome = {
        let mut cache = lease.cache();
        let session = lease.session();
        let bad = session.run_view().bad().clone();
        session.obj_keys().and_then(|keys| {
            verify_run(session.sink(), &keys, &mut cache, session.folder_id(), &snap, &packs, &closure, bad, full_limit, &revoked)
        })
    };
    let outcome = match outcome {
        Ok(outcome) => outcome,
        Err(code) => {
            if code == SessionCode::SessionGone {
                let _ = lease.checkpoint();
            }
            return Err(code);
        }
    };
    let VerifyOutcome { view, bad, links, ok } = outcome;
    adopt_view(lease, ops, view, now_ms(), Some(&snap));
    lease.session_mut().run_view_mut().replace_bad(bad);
    match links.filter(|_| ok) {
        Some(links) => with_push(lease, ops, |machine, _| {
            machine.mark_verified(links);
            Ok(())
        }),
        None => {
            lease.session_mut().set_published(None);
            lease.session_mut().persist_view_state(ops);
            with_push(lease, ops, |machine, cx| {
                machine.fail();
                cx.log.fail_verify(&snap)
            })?;
            Err(SessionCode::VerifyFailed)
        }
    }
}

pub(crate) fn run_verify<O: FileOps>(lease: &mut Lease<'_>, ops: &O, body: &[u8]) -> Result<(), SessionCode> {
    run_verify_with(lease, ops, body, VERIFY_FULL_LIMIT)
}

// ---------------------------------------------------------------- prepare, publish, advance

/// What `push_prepare` tells the page.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PrepareReply {
    pub(crate) table_gen: u64,
}

/// `push_prepare`: `base_state` `None` keeps the state a root-only publish recorded.
pub(crate) fn run_prepare<O: FileOps>(lease: &mut Lease<'_>, ops: &O, base_state: Option<&str>, table: &[u8]) -> Result<PrepareReply, SessionCode> {
    with_push(lease, ops, |machine, cx| machine.prepare(cx, table, base_state).map(|table_gen| PrepareReply { table_gen }))
}

pub(crate) fn run_publish_root<O: FileOps>(lease: &mut Lease<'_>, ops: &O, body: &[u8]) -> Result<(), SessionCode> {
    let folder = lease.session().folder_id().clone();
    with_push(lease, ops, |machine, cx| machine.publish_root(cx, &folder, body))
}

pub(crate) fn run_advance<O: FileOps>(lease: &mut Lease<'_>, ops: &O) -> Result<(), SessionCode> {
    let snap = with_push(lease, ops, |machine, cx| {
        machine.advance(cx)?;
        Ok(machine.snap().cloned())
    })?;
    lease.session_mut().set_published(snap);
    Ok(())
}

// ---------------------------------------------------------------- recovery and repair

/// What `recover` found and did.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct RecoverReply {
    /// `none`, `absent` (root absent: the packs count for dedupe), `verify-failed` (treated
    /// as absent, never re-verified) or `present` (verify, then advance).
    pub(crate) action: &'static str,
    pub(crate) snap_id: Option<String>,
    pub(crate) packs: usize,
    pub(crate) tables_removed: usize,
    pub(crate) temps_removed: usize,
    /// The orphan stage directories of a pull that went (N9).
    pub(crate) stages_removed: usize,
}

/// D4.12, at the start of a run, after the view. Precondition 1 is evaluated on the view
/// first: a `newer` stop writes and deletes nothing. Then stale tables and own temps go
/// (only over a parsed v1 record), the stage directories no pull pending names go (over a
/// missing or parsed v1 record), the other folders' stages go by their own records and a
/// pending push is classified. A pull pending is not a
/// push: it answers `none` and is neither verified nor resumed here.
pub(crate) fn run_recover<O: FileOps>(lease: &mut Lease<'_>, ops: &O) -> Result<RecoverReply, SessionCode> {
    run_recover_at(lease, ops, now_ms())
}

/// `run_recover` with the time the ages are judged by. The look at unused files comes directly
/// after the stops and before the cleanups, whose listing can fail and end the call.
pub(crate) fn run_recover_at<O: FileOps>(lease: &mut Lease<'_>, ops: &O, now: u64) -> Result<RecoverReply, SessionCode> {
    lease.checkpoint()?;
    let state = lease.session_mut().load_base(ops).clone();
    let checked = {
        let session = lease.session();
        let Some(view) = session.run_view().data() else {
            return Err(SessionCode::Order);
        };
        match stop_newer(view, &state) {
            Err(code) => Err(code),
            Ok(_) if !matches!(session.push_phase(), Phase::Idle | Phase::Advanced | Phase::Failed) => Err(SessionCode::Order),
            Ok(_) => Ok(()),
        }
    };
    if let Err(code) = checked {
        return Err(stopped_by(lease, code));
    }
    first_look(lease, ops, now)?;
    let (tables_removed, temps_removed, stages_removed) = {
        let session = lease.session();
        let tables = session.store().cleanup_tables(ops, &state);
        let listing = session.sink().list().map_err(|_| SessionCode::Io)?;
        let temps = cleanup_own_temps(session.sink(), &listing, session.tag(), &state);
        let stages = cleanup_stages(session.store().dir(), session.folder_id(), &state)
            + cleanup_other_stages(ops, session.store().dir(), session.folder_id());
        (tables, temps, stages)
    };
    let reply = |action: &'static str, snap: Option<&Id26>, packs: usize| RecoverReply {
        action,
        snap_id: snap.map(|snap| snap.as_str().to_owned()),
        packs,
        tables_removed,
        temps_removed,
        stages_removed,
    };
    let BaseState::Ok(file) = &state else {
        return Ok(reply("none", None, 0));
    };
    let pending = file.pending.as_ref().filter(|pending| pending.kind == "push");
    let Some((pending, snap)) = pending.and_then(|pending| Some((pending, Id26::parse(pending.snap_id.as_deref()?)?))) else {
        return Ok(reply("none", None, 0));
    };
    let count = pending.packs.len();
    if file.is_verify_failed(&snap) {
        return Ok(reply("verify-failed", Some(&snap), count));
    }
    let present = lease.session().run_view().data().is_some_and(|view| view.roots.iter().any(|root| root.snap == snap));
    if !present {
        return Ok(reply("absent", Some(&snap), count));
    }
    let packs: Vec<Id26> = pending.packs.iter().filter_map(|pack| Id26::parse(pack)).collect();
    with_push(lease, ops, |machine, _| {
        machine.resume_published(snap.clone(), packs);
        Ok(())
    })?;
    Ok(reply("present", Some(&snap), count))
}

/// `base_read` status bytes: a parsed v1 record, no record, an unparsable record.
pub(crate) const BASE_READ_OK: u8 = 0;
pub(crate) const BASE_READ_MISSING: u8 = 1;
pub(crate) const BASE_READ_DAMAGED: u8 = 2;

/// `base_read`: `status u8 | summaryLen u32le | summary JSON | table bytes`. The summary
/// is the base, the pending push or pull, `verifyFailed`, `flushOwed`, `heldSides` and `mark` of
/// a parsed record and the state of the base's table file (`none`, `ok`, `missing`, `damaged`); only an `ok` table has bytes.
/// Missing and damaged records carry no summary. A newer record stops `newer`, an
/// unreadable one `io`. Read-only: no record write, no cleanup.
pub(crate) fn run_base_read<O: FileOps>(lease: &mut Lease<'_>, ops: &O) -> Result<Vec<u8>, SessionCode> {
    lease.checkpoint()?;
    let state = lease.session_mut().load_base(ops).clone();
    let head = |status: u8, summary: &[u8]| {
        let mut out = vec![status];
        out.extend_from_slice(&(summary.len() as u32).to_le_bytes());
        out.extend_from_slice(summary);
        out
    };
    let file = match &state {
        BaseState::Missing => return Ok(head(BASE_READ_MISSING, &[])),
        BaseState::Damaged => return Ok(head(BASE_READ_DAMAGED, &[])),
        BaseState::Ok(file) => file,
        other => return Err(usable_base(other).err().unwrap_or(SessionCode::Internal)),
    };
    let (label, table) = match &file.base {
        None => ("none", Vec::new()),
        Some(base) => match lease.session().store().read_table(ops, base.table_gen, &base.table_check) {
            TableState::Ok(bytes) => ("ok", bytes),
            TableState::Missing => ("missing", Vec::new()),
            TableState::Damaged => ("damaged", Vec::new()),
        },
    };
    let mut summary = serde_json::json!({
        "v": file.v,
        "folderId": file.folder_id,
        "base": file.base,
        "pending": file.pending,
        "verifyFailed": file.verify_failed,
        "table": label,
    });
    // Absent unless the record carries the member, so a record that never owed a flush reads as before.
    if let Some(owed) = file.flush_owed {
        summary["flushOwed"] = serde_json::json!(owed);
    }
    if !file.held_sides.is_empty() {
        summary["heldSides"] = serde_json::json!(file.held_sides);
    }
    if let Some(mark) = &file.mark {
        summary["mark"] = serde_json::json!(mark);
    }
    let summary = serde_json::to_vec(&summary).map_err(|_| SessionCode::Internal)?;
    let mut out = head(BASE_READ_OK, &summary);
    out.extend_from_slice(&table);
    Ok(out)
}

/// `repair_begin`: own-tip repair writes packs with no pending push and no root. A newer
/// view writes nothing.
pub(crate) fn run_repair_begin<O: FileOps>(lease: &mut Lease<'_>, ops: &O) -> Result<(), SessionCode> {
    lease.checkpoint()?;
    let state = lease.session_mut().load_base(ops).clone();
    let checked = match lease.session().run_view().data() {
        Some(view) => stop_newer(view, &state).map(|_| ()),
        None => return Err(SessionCode::Order),
    };
    if let Err(code) = checked {
        return Err(stopped_by(lease, code));
    }
    lease.session_mut().set_published(None);
    with_push(lease, ops, |machine, _| machine.repair_begin())
}

pub(crate) fn run_repair_end<O: FileOps>(lease: &mut Lease<'_>, ops: &O, table: &[u8]) -> Result<(), SessionCode> {
    with_push(lease, ops, |machine, cx| machine.repair_end(cx, table))
}

// ---------------------------------------------------------------- commands

fn gate() -> Result<(), String> {
    super::phone_gate()
}

fn failed(code: SessionCode) -> String {
    code.as_str().to_owned()
}

fn raw_of(request: &tauri::ipc::Request<'_>) -> Result<Vec<u8>, String> {
    super::sync_body(request.body(), super::BODY_TEXT_ALLOWED).ok_or_else(|| failed(SessionCode::BadRequest))
}

/// Starts the push of the body's snapId; the pending record is durable before it answers.
#[tauri::command]
pub(crate) async fn sync_folder_push_begin(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<BeginReply, String> {
    use tauri::Manager;

    gate()?;
    let token = token_of(&request).map_err(failed)?;
    let body = raw_of(&request)?;
    tauri::async_runtime::spawn_blocking(move || {
        let sessions = app.state::<SessionState>();
        let mut lease = sessions.lease(token)?;
        run_push_begin(&mut lease, &crate::durable_write::RealOps, &body, now_ms())
    })
    .await
    .map_err(|_| failed(SessionCode::Io))?
    .map_err(failed)
}

/// Seals raw object frames into packs. The token rides in the `x-risu-token` header.
#[tauri::command]
pub(crate) async fn sync_folder_put_objects(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<tauri::ipc::Response, String> {
    use tauri::Manager;

    gate()?;
    let token = token_of(&request).map_err(failed)?;
    let body = raw_of(&request)?;
    tauri::async_runtime::spawn_blocking(move || {
        let sessions = app.state::<SessionState>();
        let mut lease = sessions.lease(token)?;
        run_put_objects(&mut lease, &crate::durable_write::RealOps, &body)
    })
    .await
    .map_err(|_| failed(SessionCode::Io))?
    .map(tauri::ipc::Response::new)
    .map_err(failed)
}

/// Opens a streamed object: `kind u8 | oid[32] | plainLen u64le`.
#[tauri::command]
pub(crate) async fn sync_folder_obj_open(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<tauri::ipc::Response, String> {
    use tauri::Manager;

    gate()?;
    let token = token_of(&request).map_err(failed)?;
    let body = raw_of(&request)?;
    tauri::async_runtime::spawn_blocking(move || {
        let sessions = app.state::<SessionState>();
        let mut lease = sessions.lease(token)?;
        run_obj_open(&mut lease, &crate::durable_write::RealOps, &body)
    })
    .await
    .map_err(|_| failed(SessionCode::Io))?
    .map(tauri::ipc::Response::new)
    .map_err(failed)
}

/// The next plaintext bytes of the streamed object.
#[tauri::command]
pub(crate) async fn sync_folder_obj_write(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<tauri::ipc::Response, String> {
    use tauri::Manager;

    gate()?;
    let token = token_of(&request).map_err(failed)?;
    let body = raw_of(&request)?;
    tauri::async_runtime::spawn_blocking(move || {
        let sessions = app.state::<SessionState>();
        let mut lease = sessions.lease(token)?;
        run_obj_write(&mut lease, &crate::durable_write::RealOps, &body)
    })
    .await
    .map_err(|_| failed(SessionCode::Io))?
    .map(tauri::ipc::Response::new)
    .map_err(failed)
}

/// Seals the streamed object and checks its hash.
#[tauri::command]
pub(crate) async fn sync_folder_obj_close(app: AppHandle, token: u64) -> Result<tauri::ipc::Response, String> {
    use tauri::Manager;

    gate()?;
    tauri::async_runtime::spawn_blocking(move || {
        let sessions = app.state::<SessionState>();
        let mut lease = sessions.lease(token)?;
        run_obj_close(&mut lease, &crate::durable_write::RealOps)
    })
    .await
    .map_err(|_| failed(SessionCode::Io))?
    .map(tauri::ipc::Response::new)
    .map_err(failed)
}

/// Hashes assets read from app data, or keeps the oid of a hash-named one.
#[tauri::command]
pub(crate) async fn sync_folder_hash_assets(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<tauri::ipc::Response, String> {
    use tauri::Manager;

    gate()?;
    let token = token_of(&request).map_err(failed)?;
    let body = raw_of(&request)?;
    tauri::async_runtime::spawn_blocking(move || {
        let base = app.path().app_data_dir().map_err(|_| SessionCode::Io)?;
        let sessions = app.state::<SessionState>();
        let mut lease = sessions.lease(token)?;
        let env = AssetEnv { base: &base, open: &open_asset_file, windows: cfg!(windows) };
        run_hash_assets(&mut lease, &crate::durable_write::RealOps, &env, &body)
    })
    .await
    .map_err(|_| failed(SessionCode::Io))?
    .map(tauri::ipc::Response::new)
    .map_err(failed)
}

/// Reads assets from app data and seals them into packs.
#[tauri::command]
pub(crate) async fn sync_folder_put_assets(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<tauri::ipc::Response, String> {
    use tauri::Manager;

    gate()?;
    let token = token_of(&request).map_err(failed)?;
    let body = raw_of(&request)?;
    tauri::async_runtime::spawn_blocking(move || {
        let base = app.path().app_data_dir().map_err(|_| SessionCode::Io)?;
        let sessions = app.state::<SessionState>();
        let mut lease = sessions.lease(token)?;
        let env = AssetEnv { base: &base, open: &open_asset_file, windows: cfg!(windows) };
        run_put_assets(&mut lease, &crate::durable_write::RealOps, &env, &body)
    })
    .await
    .map_err(|_| failed(SessionCode::Io))?
    .map(tauri::ipc::Response::new)
    .map_err(failed)
}

/// Header that carries the state a prepared push will adopt; absent keeps the recorded one.
pub(crate) const BASE_STATE_HEADER: &str = "x-risu-base-state";

/// Reads the pending push of the previous run: precondition 1 first, then cleanups, then
/// the classification of the pending push.
#[tauri::command]
pub(crate) async fn sync_folder_recover(app: AppHandle, token: u64) -> Result<RecoverReply, String> {
    use tauri::Manager;

    gate()?;
    tauri::async_runtime::spawn_blocking(move || {
        let sessions = app.state::<SessionState>();
        let mut lease = sessions.lease(token)?;
        run_recover(&mut lease, &crate::durable_write::RealOps)
    })
    .await
    .map_err(|_| failed(SessionCode::Io))?
    .map_err(failed)
}

/// The base record's summary and the base's table bytes; see `run_base_read`.
#[tauri::command]
pub(crate) async fn sync_folder_base_read(app: AppHandle, token: u64) -> Result<tauri::ipc::Response, String> {
    use tauri::Manager;

    gate()?;
    tauri::async_runtime::spawn_blocking(move || {
        let sessions = app.state::<SessionState>();
        let mut lease = sessions.lease(token)?;
        run_base_read(&mut lease, &crate::durable_write::RealOps)
    })
    .await
    .map_err(|_| failed(SessionCode::Io))?
    .map(tauri::ipc::Response::new)
    .map_err(failed)
}

/// The commit point: the body is the table file, the header the state to adopt.
#[tauri::command]
pub(crate) async fn sync_folder_push_prepare(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<PrepareReply, String> {
    use tauri::Manager;

    gate()?;
    let token = token_of(&request).map_err(failed)?;
    let base_state = match request.headers().get(BASE_STATE_HEADER) {
        Some(value) => Some(value.to_str().map_err(|_| failed(SessionCode::BadRequest))?.to_owned()),
        None => None,
    };
    let body = raw_of(&request)?;
    tauri::async_runtime::spawn_blocking(move || {
        let sessions = app.state::<SessionState>();
        let mut lease = sessions.lease(token)?;
        run_prepare(&mut lease, &crate::durable_write::RealOps, base_state.as_deref(), &body)
    })
    .await
    .map_err(|_| failed(SessionCode::Io))?
    .map_err(failed)
}

/// Seals and publishes the root, last.
#[tauri::command]
pub(crate) async fn sync_folder_push_publish_root(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<(), String> {
    use tauri::Manager;

    gate()?;
    let token = token_of(&request).map_err(failed)?;
    let body = raw_of(&request)?;
    tauri::async_runtime::spawn_blocking(move || {
        let sessions = app.state::<SessionState>();
        let mut lease = sessions.lease(token)?;
        run_publish_root(&mut lease, &crate::durable_write::RealOps, &body)
    })
    .await
    .map_err(|_| failed(SessionCode::Io))?
    .map_err(failed)
}

/// Verifies the run; the body is the closure's oids, 32 bytes each.
#[tauri::command]
pub(crate) async fn sync_folder_push_verify(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<(), String> {
    use tauri::Manager;

    gate()?;
    let token = token_of(&request).map_err(failed)?;
    let body = raw_of(&request)?;
    tauri::async_runtime::spawn_blocking(move || {
        let sessions = app.state::<SessionState>();
        let mut lease = sessions.lease(token)?;
        run_verify(&mut lease, &crate::durable_write::RealOps, &body)
    })
    .await
    .map_err(|_| failed(SessionCode::Io))?
    .map_err(failed)
}

/// Moves the base to the verified root.
#[tauri::command]
pub(crate) async fn sync_folder_push_advance(app: AppHandle, token: u64) -> Result<(), String> {
    use tauri::Manager;

    gate()?;
    tauri::async_runtime::spawn_blocking(move || {
        let sessions = app.state::<SessionState>();
        let mut lease = sessions.lease(token)?;
        run_advance(&mut lease, &crate::durable_write::RealOps)
    })
    .await
    .map_err(|_| failed(SessionCode::Io))?
    .map_err(failed)
}

/// Starts an own-tip repair: packs with no pending push and no root.
#[tauri::command]
pub(crate) async fn sync_folder_repair_begin(app: AppHandle, token: u64) -> Result<(), String> {
    use tauri::Manager;

    gate()?;
    tauri::async_runtime::spawn_blocking(move || {
        let sessions = app.state::<SessionState>();
        let mut lease = sessions.lease(token)?;
        run_repair_begin(&mut lease, &crate::durable_write::RealOps)
    })
    .await
    .map_err(|_| failed(SessionCode::Io))?
    .map_err(failed)
}

/// Ends the repair; the body is a table without the rotted tails, or empty.
#[tauri::command]
pub(crate) async fn sync_folder_repair_end(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<(), String> {
    use tauri::Manager;

    gate()?;
    let token = token_of(&request).map_err(failed)?;
    let body = raw_of(&request)?;
    tauri::async_runtime::spawn_blocking(move || {
        let sessions = app.state::<SessionState>();
        let mut lease = sessions.lease(token)?;
        run_repair_end(&mut lease, &crate::durable_write::RealOps, &body)
    })
    .await
    .map_err(|_| failed(SessionCode::Io))?
    .map_err(failed)
}
