//! The key session of a push (#410): the run lock, the folder keys and the sink of the
//! bound folder, held between the page's IPC calls.
//!
//! `SessionState` (managed) holds `Empty | Idle(Session) | Busy{token, revoked}`. The slot
//! mutex is held only to take the session out or put it back, never during work and never
//! while the record lock is taken. A call takes the session out as a `Lease`, works
//! unlocked, checks `revoked` at each boundary and puts the session back on drop; a
//! concurrent call answers `busy`. A page reload revokes: an idle session is wiped and
//! dropped at once, a busy one is flagged and wiped at the in-flight call's next boundary,
//! which answers `session-gone`. Dropping a session releases the run lock it owns.
//!
//! `open` binds before it installs keys: every refusal before `SyncKeys::from_raw` leaves
//! no key installed and no token issued, and the raw body is zeroized on every path. Rust
//! never sees a password. Every error is a static code.

// The run lock is held for its drop; the push stages that read the other members come later.
#![allow(dead_code)]

use std::collections::BTreeSet;
use std::fmt;
use std::path::Path;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};

use serde::Serialize;
use tauri::{AppHandle, Runtime};
use zeroize::{Zeroize, Zeroizing};

use super::base::{BaseErr, BaseFile, BaseState, BaseStore, PullRefusal};
use super::check::CheckState;
use super::envelope::ObjKeys;
use super::folder_sink::{self, FolderSink};
use super::keys::{SyncKeys, RAW_KEYS_LEN};
use super::push::{Phase, PushMachine};
use super::record::{record_file_path, record_path, Bind, OwnedRun, RecordState, RecordV1, SyncState};
use super::sink::{Id26, SinkError, SyncSink, Tag8};
use super::slots::{read_marker, MarkerState};
use super::view::{BadSet, RunView, SeenMap, ViewCache};
use crate::durable_write::FileOps;

/// The request header that carries the folderId of the run next to the raw key body.
pub(crate) const FOLDER_HEADER: &str = "x-risu-folder";

/// Why a session call refused. The strings are the wire codes.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum SessionCode {
    Busy,
    SessionGone,
    Order,
    FolderChanged,
    Newer,
    NotFastForward,
    NeedsChoice,
    StoreDamaged,
    Unstable,
    Moved,
    BaseDamaged,
    VerifyFailed,
    Io,
    Internal,
    /// A pull is pending: a push does not begin and a second pull does not start over it.
    PullPending,
    /// No folder is bound, or the root changed since the run read it.
    NotBound,
    /// The folder has no ok marker.
    MarkerNotOk,
    /// The raw key body is not `K_id || K_enc`.
    BadKeyBody,
    /// A request body or header that is not the shape the command takes.
    BadRequest,
    /// A phone's folder is bound but the app cannot reach it any more.
    AccessLost,
}

impl SessionCode {
    #[cfg(test)]
    pub(crate) const ALL: [SessionCode; 20] = [
        SessionCode::Busy,
        SessionCode::SessionGone,
        SessionCode::Order,
        SessionCode::FolderChanged,
        SessionCode::Newer,
        SessionCode::NotFastForward,
        SessionCode::NeedsChoice,
        SessionCode::StoreDamaged,
        SessionCode::Unstable,
        SessionCode::Moved,
        SessionCode::BaseDamaged,
        SessionCode::VerifyFailed,
        SessionCode::Io,
        SessionCode::Internal,
        SessionCode::PullPending,
        SessionCode::NotBound,
        SessionCode::MarkerNotOk,
        SessionCode::BadKeyBody,
        SessionCode::BadRequest,
        SessionCode::AccessLost,
    ];

    pub(crate) const fn as_str(self) -> &'static str {
        match self {
            SessionCode::Busy => "busy",
            SessionCode::SessionGone => "session-gone",
            SessionCode::Order => "order",
            SessionCode::FolderChanged => "folder-changed",
            SessionCode::Newer => "newer",
            SessionCode::NotFastForward => "not-fast-forward",
            SessionCode::NeedsChoice => "needs-choice",
            SessionCode::StoreDamaged => "store-damaged",
            SessionCode::Unstable => "unstable",
            SessionCode::Moved => "moved",
            SessionCode::BaseDamaged => "base-damaged",
            SessionCode::VerifyFailed => "verify-failed",
            SessionCode::Io => "io",
            SessionCode::Internal => "internal",
            SessionCode::PullPending => "pull-pending",
            SessionCode::NotBound => "not-bound",
            SessionCode::MarkerNotOk => "marker-not-ok",
            SessionCode::BadKeyBody => "bad-key-body",
            SessionCode::BadRequest => "bad-request",
            SessionCode::AccessLost => "access-lost",
        }
    }
}

impl fmt::Debug for SessionCode {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

impl From<BaseErr> for SessionCode {
    fn from(err: BaseErr) -> SessionCode {
        match err {
            BaseErr::Io => SessionCode::Io,
            BaseErr::Order => SessionCode::Order,
            BaseErr::Conflict => SessionCode::Internal,
        }
    }
}

impl From<PullRefusal> for SessionCode {
    fn from(refusal: PullRefusal) -> SessionCode {
        match refusal {
            PullRefusal::PullPending => SessionCode::PullPending,
            PullRefusal::NeedsChoice => SessionCode::NeedsChoice,
            PullRefusal::Order => SessionCode::Order,
            PullRefusal::Invalid => SessionCode::BadRequest,
        }
    }
}

/// The `base.rs` state a push may rely on, or the stop it demands: a newer record is
/// `newer`, an unparsable one `base-damaged`, a read failure `io`.
pub(crate) fn usable_base(state: &BaseState) -> Result<(), SessionCode> {
    match state {
        BaseState::Missing | BaseState::Ok(_) => Ok(()),
        BaseState::ReadFailed => Err(SessionCode::Io),
        BaseState::Damaged => Err(SessionCode::BaseDamaged),
        BaseState::Newer => Err(SessionCode::Newer),
    }
}

/// An open run: the run lock, the keys, the sink and the device's base record.
pub(crate) struct Session {
    run: OwnedRun,
    keys: SyncKeys,
    token: u64,
    folder_id: Id26,
    sink: Arc<FolderSink>,
    tag: Tag8,
    store: BaseStore,
    base: Option<BaseState>,
    base_dirty: bool,
    /// Set by a `newer` stop: the close writes no record, so a record a newer build owns is
    /// never created or rewritten by this one.
    stopped: bool,
    run_view: RunView,
    push: PushMachine<FolderSink>,
    /// The root this session's last push verified and advanced to, cleared by a failed verify and
    /// by every begin (push, pull and repair) that its preconditions let through; a refused
    /// one wrote nothing. Only a sweep over this root may delete.
    published: Option<Id26>,
    /// The age keys that were due at this Sync's first look. A sweep deletes nothing else.
    due: BTreeSet<String>,
    /// Whether this session has added to the ages.
    gave: bool,
    /// The roots a whole walk of this session has read, and the roots it published itself;
    /// `None` before the first walk.
    walked: Option<BTreeSet<Id26>>,
    /// The bytes of the files the first look found unused.
    dead_bytes: u64,
    /// The list of the Check in hand. Every begin of a push, pull or repair that clears
    /// `published` drops it, as the close does.
    check: Option<CheckState>,
}

/// What a look at the folder and a sweep borrow together.
pub(crate) struct GcParts<'a> {
    pub(crate) keys: &'a SyncKeys,
    pub(crate) sink: &'a FolderSink,
    pub(crate) run_view: &'a mut RunView,
    pub(crate) store: &'a BaseStore,
    pub(crate) base: &'a mut Option<BaseState>,
    pub(crate) dirty: &'a mut bool,
    pub(crate) stopped: bool,
    pub(crate) tag: &'a Tag8,
    /// The packs the push of this session published.
    pub(crate) pushed: &'a [Id26],
    pub(crate) due: &'a mut BTreeSet<String>,
    pub(crate) gave: &'a mut bool,
    pub(crate) walked: &'a mut Option<BTreeSet<Id26>>,
    pub(crate) dead_bytes: &'a mut u64,
}

/// The one write of a dirty record, shared by the close and by a look that lost an age. The
/// record stays dirty until a write succeeds.
pub(crate) fn flush_record<O: FileOps>(
    store: &BaseStore,
    ops: &O,
    base: &Option<BaseState>,
    dirty: &mut bool,
    stopped: bool,
) -> Result<(), SessionCode> {
    if !*dirty || stopped {
        return Ok(());
    }
    if let Some(BaseState::Ok(file)) = base {
        store.write(ops, file).map_err(SessionCode::from)?;
    }
    *dirty = false;
    Ok(())
}

/// The members a push call borrows together: the keys, the sink handle, the machine and the
/// base record state its log writes.
pub(crate) struct PushParts<'a> {
    pub(crate) keys: &'a SyncKeys,
    pub(crate) sink: &'a Arc<FolderSink>,
    pub(crate) machine: &'a mut PushMachine<FolderSink>,
    pub(crate) store: &'a BaseStore,
    pub(crate) folder: &'a Id26,
    pub(crate) base: &'a mut Option<BaseState>,
    pub(crate) dirty: &'a mut bool,
}

/// The members of a session a view call borrows together: the held keys and sink read,
/// the run's view state written.
pub(crate) struct SessionParts<'a> {
    pub(crate) keys: &'a SyncKeys,
    pub(crate) sink: &'a FolderSink,
    pub(crate) run_view: &'a mut RunView,
}

impl Session {
    /// The derived keys as the envelope layer borrows them; `session-gone` once wiped.
    pub(crate) fn obj_keys(&self) -> Result<ObjKeys<'_>, SessionCode> {
        match (self.keys.id(), self.keys.enc()) {
            (Some(id), Some(enc)) => Ok(ObjKeys { id, enc }),
            _ => Err(SessionCode::SessionGone),
        }
    }

    pub(crate) fn parts(&mut self) -> SessionParts<'_> {
        SessionParts { keys: &self.keys, sink: &self.sink, run_view: &mut self.run_view }
    }

    pub(crate) fn push_parts(&mut self) -> PushParts<'_> {
        PushParts {
            keys: &self.keys,
            sink: &self.sink,
            machine: &mut self.push,
            store: &self.store,
            folder: &self.folder_id,
            base: &mut self.base,
            dirty: &mut self.base_dirty,
        }
    }

    pub(crate) fn gc_parts(&mut self) -> GcParts<'_> {
        GcParts {
            keys: &self.keys,
            sink: &self.sink,
            run_view: &mut self.run_view,
            store: &self.store,
            base: &mut self.base,
            dirty: &mut self.base_dirty,
            stopped: self.stopped,
            tag: &self.tag,
            pushed: self.push.published(),
            due: &mut self.due,
            gave: &mut self.gave,
            walked: &mut self.walked,
            dead_bytes: &mut self.dead_bytes,
        }
    }

    pub(crate) fn published(&self) -> Option<&Id26> {
        self.published.as_ref()
    }

    /// Clearing it also drops a Check's list: what is in the folder is about to change.
    pub(crate) fn set_published(&mut self, snap: Option<Id26>) {
        if snap.is_none() {
            self.check = None;
        }
        self.published = snap;
    }

    pub(crate) fn set_check(&mut self, check: Option<CheckState>) {
        self.check = check;
    }

    pub(crate) fn take_check(&mut self) -> Option<CheckState> {
        self.check.take()
    }

    pub(crate) fn push_phase(&self) -> Phase {
        self.push.phase()
    }

    pub(crate) fn run_view(&self) -> &RunView {
        &self.run_view
    }

    pub(crate) fn run_view_mut(&mut self) -> &mut RunView {
        &mut self.run_view
    }

    /// Loads `bad` and `seen` from the base record once per session; a record that is not
    /// a parsed v1 one starts them empty.
    pub(crate) fn load_view_state<O: FileOps>(&mut self, ops: &O) {
        if self.run_view.loaded() {
            return;
        }
        let (bad, seen) = match self.load_base(ops) {
            BaseState::Ok(file) => (BadSet::from_map(&file.bad), SeenMap::from_map(&file.seen)),
            _ => (BadSet::default(), SeenMap::default()),
        };
        self.run_view.load(bad, seen);
    }

    /// Carries the run's `bad` and `seen` into the in-memory base record, which the next
    /// record write or the session close writes. A newer view, and any record that is not a
    /// parsed v1 one, is left alone; a missing record is created only for non-empty state.
    pub(crate) fn persist_view_state<O: FileOps>(&mut self, ops: &O) {
        if self.run_view.newer() {
            return;
        }
        let (bad, seen) = (self.run_view.bad().to_map(), self.run_view.seen().to_map());
        if matches!(self.load_base(ops), BaseState::Missing) && !(bad.is_empty() && seen.is_empty()) {
            self.base = Some(BaseState::Ok(BaseFile::fresh(&self.folder_id)));
        }
        let changed = matches!(&self.base, Some(BaseState::Ok(file)) if file.bad != bad || file.seen != seen);
        if changed {
            self.edit_base(ops, |file| {
                file.bad = bad;
                file.seen = seen;
            });
        }
    }

    /// The packs the pending push of the base record names, for dedupe.
    pub(crate) fn pending_packs<O: FileOps>(&mut self, ops: &O) -> std::collections::BTreeSet<Id26> {
        match self.load_base(ops) {
            BaseState::Ok(file) => file
                .pending
                .iter()
                .filter(|pending| pending.kind == "push")
                .flat_map(|pending| pending.packs.iter())
                .filter_map(|pack| Id26::parse(pack))
                .collect(),
            _ => std::collections::BTreeSet::new(),
        }
    }

    /// Every pack the pending of the base record names, whatever its kind.
    pub(crate) fn recorded_packs<O: FileOps>(&mut self, ops: &O) -> std::collections::BTreeSet<Id26> {
        match self.load_base(ops) {
            BaseState::Ok(file) => file.pending.iter().flat_map(|pending| pending.packs.iter()).filter_map(|pack| Id26::parse(pack)).collect(),
            _ => std::collections::BTreeSet::new(),
        }
    }

    pub(crate) fn token(&self) -> u64 {
        self.token
    }

    pub(crate) fn keys(&self) -> &SyncKeys {
        &self.keys
    }

    pub(crate) fn sink(&self) -> &FolderSink {
        &self.sink
    }

    /// The sink as a counted handle, for a writer that outlives one call.
    pub(crate) fn sink_handle(&self) -> &Arc<FolderSink> {
        &self.sink
    }

    pub(crate) fn folder_id(&self) -> &Id26 {
        &self.folder_id
    }

    pub(crate) fn tag(&self) -> &Tag8 {
        &self.tag
    }

    pub(crate) fn store(&self) -> &BaseStore {
        &self.store
    }

    /// The base record, read once per session.
    pub(crate) fn load_base<O: FileOps>(&mut self, ops: &O) -> &BaseState {
        let store = &self.store;
        self.base.get_or_insert_with(|| store.read(ops))
    }

    /// Edits a parsed v1 record in memory and marks it dirty for the write at the next
    /// record write or at session close. Any other state is left alone and answers false.
    pub(crate) fn edit_base<O: FileOps>(&mut self, ops: &O, edit: impl FnOnce(&mut BaseFile)) -> bool {
        self.load_base(ops);
        match &mut self.base {
            Some(BaseState::Ok(file)) => {
                edit(file);
                self.base_dirty = true;
                true
            }
            _ => false,
        }
    }

    /// A `newer` answer ends every later write of this session, the close included.
    pub(crate) fn stop_writes(&mut self) {
        self.stopped = true;
    }

    /// Whether a `newer` stop ended this session's writes. Nothing can be stored after one, so
    /// nothing may be unlinked either.
    pub(crate) fn writes_stopped(&self) -> bool {
        self.stopped
    }

    /// Writes the record when an edit left it dirty. A newer, unparsable or unreadable
    /// record is never written. The record stays dirty until a write succeeds, so a write that
    /// failed is carried by the next record write or by the close.
    pub(crate) fn flush_base<O: FileOps>(&mut self, ops: &O) -> Result<(), SessionCode> {
        flush_record(&self.store, ops, &self.base, &mut self.base_dirty, self.stopped)
    }
}

enum Slot {
    Empty,
    Idle(Session),
    Busy { token: u64, revoked: Arc<AtomicBool> },
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// The managed state: one instance per process.
pub(crate) struct SessionState {
    slot: Mutex<Slot>,
    next_token: AtomicU64,
    /// Counts reloads; an open that started before one never installs its session.
    epoch: AtomicU64,
    /// The pack indexes read so far, kept across runs of one process.
    cache: Mutex<ViewCache>,
    /// The keys of every retired session, read after the wipe.
    #[cfg(test)]
    retired: Mutex<Vec<[u8; RAW_KEYS_LEN]>>,
    /// How many times keys were installed from a raw body.
    #[cfg(test)]
    installs: AtomicU64,
}

/// What a successful open tells the page.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct OpenReply {
    pub(crate) token: u64,
    pub(crate) newly_bound: bool,
}

impl SessionState {
    pub(crate) fn new() -> SessionState {
        SessionState {
            slot: Mutex::new(Slot::Empty),
            next_token: AtomicU64::new(1),
            epoch: AtomicU64::new(0),
            cache: Mutex::new(ViewCache::default()),
            #[cfg(test)]
            retired: Mutex::new(Vec::new()),
            #[cfg(test)]
            installs: AtomicU64::new(0),
        }
    }

    #[cfg(test)]
    pub(crate) fn issued(&self) -> u64 {
        self.next_token.load(Ordering::SeqCst) - 1
    }

    #[cfg(test)]
    pub(crate) fn key_installs(&self) -> u64 {
        self.installs.load(Ordering::SeqCst)
    }

    #[cfg(test)]
    pub(crate) fn retired_keys(&self) -> Vec<[u8; RAW_KEYS_LEN]> {
        lock(&self.retired).clone()
    }

    /// Whether any session or in-flight call exists.
    #[cfg(test)]
    pub(crate) fn is_empty(&self) -> bool {
        matches!(*lock(&self.slot), Slot::Empty)
    }

    /// Wipes the keys, then drops the session, which releases its run. Called with the
    /// slot mutex not held: dropping the run takes the record lock.
    fn retire(&self, mut session: Session) {
        session.keys.clear();
        #[cfg(test)]
        lock(&self.retired).push(session.keys.probe());
        drop(session);
    }

    /// Opens a session on the bound folder. Order: the key body length, the run lock
    /// (`busy`), the record (canon, `at`, tag), the sink, the marker against the header
    /// folderId (`folder-changed`), the bind, and only then the keys and a token. The raw
    /// body is zeroized on every path.
    pub(crate) fn open<O: FileOps>(
        &self,
        state: &SyncState,
        ops: &O,
        local_dir: &Path,
        raw: &mut [u8],
        header_folder: &str,
    ) -> Result<OpenReply, SessionCode> {
        self.open_using(state, ops, local_dir, raw, header_folder, folder_sink::open_bound)
    }

    /// `open`, with the opener of the sink: it gets the bound root and the device tag.
    pub(crate) fn open_using<O: FileOps>(
        &self,
        state: &SyncState,
        ops: &O,
        local_dir: &Path,
        raw: &mut [u8],
        header_folder: &str,
        opener: impl FnOnce(&str, Tag8) -> Result<FolderSink, SinkError>,
    ) -> Result<OpenReply, SessionCode> {
        self.open_at(state, ops, &record_file_path(local_dir), local_dir, raw, header_folder, opener)
    }

    /// `open_using`, for a record that does not lie in the data directory. The base files are
    /// placed from `local_dir`, never beside the record.
    #[allow(clippy::too_many_arguments)]
    pub(crate) fn open_at<O: FileOps>(
        &self,
        state: &SyncState,
        ops: &O,
        record_path: &Path,
        local_dir: &Path,
        raw: &mut [u8],
        header_folder: &str,
        opener: impl FnOnce(&str, Tag8) -> Result<FolderSink, SinkError>,
    ) -> Result<OpenReply, SessionCode> {
        let result = self.open_inner(state, ops, record_path, local_dir, raw, header_folder, opener);
        raw.zeroize();
        result
    }

    #[allow(clippy::too_many_arguments)]
    fn open_inner<O: FileOps>(
        &self,
        state: &SyncState,
        ops: &O,
        record_path: &Path,
        local_dir: &Path,
        raw: &mut [u8],
        header_folder: &str,
        opener: impl FnOnce(&str, Tag8) -> Result<FolderSink, SinkError>,
    ) -> Result<OpenReply, SessionCode> {
        let epoch = self.epoch.load(Ordering::SeqCst);
        if raw.len() != RAW_KEYS_LEN {
            return Err(SessionCode::BadKeyBody);
        }
        let header = Id26::parse(header_folder).ok_or(SessionCode::FolderChanged)?;
        let run = state.begin_owned_run().map_err(|_| SessionCode::Busy)?;
        let (root, tag) = match state.observe(ops, record_path).0 {
            RecordState::Ok(RecordV1 { root: Some(root), device_tag, .. }) => (root, device_tag),
            RecordState::ReadFailed => return Err(SessionCode::Io),
            _ => return Err(SessionCode::NotBound),
        };
        let tag = Tag8::parse(&tag).ok_or(SessionCode::Io)?;
        let sink = opener(&root.canon, tag.clone()).map_err(|error| {
            if folder_sink::access_lost(&root.canon, error) {
                SessionCode::AccessLost
            } else {
                SessionCode::Io
            }
        })?;
        let listing = sink.list().map_err(|_| SessionCode::Io)?;
        match read_marker(&sink, &listing).map_err(|_| SessionCode::Io)? {
            MarkerState::Ok { folder_id, .. } if folder_id == header => {}
            MarkerState::Ok { .. } => return Err(SessionCode::FolderChanged),
            _ => return Err(SessionCode::MarkerNotOk),
        }
        let bound = state.bind(ops, record_path, header.as_str(), root.at).map_err(|_| SessionCode::Io)?;
        match bound {
            Bind::FolderChanged => return Err(SessionCode::FolderChanged),
            Bind::RootChanged => return Err(SessionCode::NotBound),
            Bind::NewlyBound | Bind::Bound => {}
        }
        let keys = SyncKeys::from_raw(raw).map_err(|_| SessionCode::BadKeyBody)?;
        #[cfg(test)]
        self.installs.fetch_add(1, Ordering::SeqCst);
        let token = self.next_token.fetch_add(1, Ordering::SeqCst);
        let session = Session {
            run,
            keys,
            token,
            folder_id: header.clone(),
            sink: Arc::new(sink),
            tag,
            store: BaseStore::new(local_dir, &header),
            base: None,
            base_dirty: false,
            stopped: false,
            run_view: RunView::default(),
            push: PushMachine::new(),
            published: None,
            due: BTreeSet::new(),
            gave: false,
            walked: None,
            dead_bytes: 0,
            check: None,
        };
        let mut slot = lock(&self.slot);
        if self.epoch.load(Ordering::SeqCst) != epoch {
            drop(slot);
            self.retire(session);
            return Err(SessionCode::SessionGone);
        }
        if !matches!(*slot, Slot::Empty) {
            drop(slot);
            self.retire(session);
            return Err(SessionCode::Busy);
        }
        *slot = Slot::Idle(session);
        Ok(OpenReply { token, newly_bound: bound == Bind::NewlyBound })
    }

    /// Takes the session out for one call. Another call in flight answers `busy`; no
    /// session, or another token, `session-gone`.
    pub(crate) fn lease(&self, token: u64) -> Result<Lease<'_>, SessionCode> {
        let mut slot = lock(&self.slot);
        match &*slot {
            Slot::Idle(session) if session.token == token => {}
            Slot::Busy { token: busy, .. } if *busy == token => return Err(SessionCode::Busy),
            _ => return Err(SessionCode::SessionGone),
        }
        let revoked = Arc::new(AtomicBool::new(false));
        let Slot::Idle(session) = std::mem::replace(&mut *slot, Slot::Busy { token, revoked: Arc::clone(&revoked) }) else {
            return Err(SessionCode::Internal);
        };
        Ok(Lease { owner: self, session: Some(session), revoked })
    }

    /// Ends the session: the dirty base record is written once, the keys are wiped and
    /// the run is released whatever the write answers.
    pub(crate) fn close<O: FileOps>(&self, ops: &O, token: u64) -> Result<(), SessionCode> {
        self.close_with(ops, token, false)
    }

    /// `close`, and with `discard` the page's stop that Rust cannot see (a snapshot or a
    /// local unit newer than this build): the close writes and creates no record. A write made
    /// earlier in the session, such as the loss of an age at a look, stands. A Rust
    /// `newer` stop discards the same way without the page saying so.
    pub(crate) fn close_with<O: FileOps>(&self, ops: &O, token: u64, discard: bool) -> Result<(), SessionCode> {
        let mut session = {
            let mut slot = lock(&self.slot);
            match &*slot {
                Slot::Idle(session) if session.token == token => {}
                Slot::Busy { token: busy, .. } if *busy == token => return Err(SessionCode::Busy),
                _ => return Err(SessionCode::SessionGone),
            }
            let Slot::Idle(session) = std::mem::replace(&mut *slot, Slot::Empty) else {
                return Err(SessionCode::Internal);
            };
            session
        };
        if discard {
            session.stop_writes();
        }
        let flushed = session.flush_base(ops);
        self.retire(session);
        flushed
    }

    /// A page reload: the page that held the keys is gone. An idle session is wiped and
    /// dropped now; a busy one is flagged and ends at its call's next boundary.
    pub(crate) fn revoke_on_reload(&self) {
        self.epoch.fetch_add(1, Ordering::SeqCst);
        let idle = {
            let mut slot = lock(&self.slot);
            match &*slot {
                Slot::Busy { revoked, .. } => {
                    revoked.store(true, Ordering::SeqCst);
                    None
                }
                Slot::Idle(_) => match std::mem::replace(&mut *slot, Slot::Empty) {
                    Slot::Idle(session) => Some(session),
                    _ => None,
                },
                Slot::Empty => None,
            }
        };
        if let Some(session) = idle {
            self.retire(session);
        }
    }
}

/// A session taken out for one call. Dropping it puts the session back, or ends it when a
/// reload revoked it meanwhile.
pub(crate) struct Lease<'a> {
    owner: &'a SessionState,
    session: Option<Session>,
    revoked: Arc<AtomicBool>,
}

impl Lease<'_> {
    pub(crate) fn session(&self) -> &Session {
        self.session.as_ref().expect("a lease holds its session until dropped")
    }

    pub(crate) fn session_mut(&mut self) -> &mut Session {
        self.session.as_mut().expect("a lease holds its session until dropped")
    }

    /// The flag a reload sets; a long read polls it between objects while the keys stay
    /// borrowed, and the call then answers through `checkpoint`.
    pub(crate) fn revoked_flag(&self) -> Arc<AtomicBool> {
        Arc::clone(&self.revoked)
    }

    /// The process-wide index cache.
    pub(crate) fn cache(&self) -> MutexGuard<'_, ViewCache> {
        lock(&self.owner.cache)
    }

    /// The boundary check between objects and range reads: a revoked session has its keys
    /// wiped here and the call answers `session-gone`.
    pub(crate) fn checkpoint(&mut self) -> Result<(), SessionCode> {
        if self.revoked.load(Ordering::SeqCst) {
            if let Some(session) = self.session.as_mut() {
                session.keys.clear();
            }
            return Err(SessionCode::SessionGone);
        }
        Ok(())
    }
}

impl Drop for Lease<'_> {
    fn drop(&mut self) {
        let Some(session) = self.session.take() else {
            return;
        };
        let mut slot = lock(&self.owner.slot);
        if self.revoked.load(Ordering::SeqCst) {
            *slot = Slot::Empty;
            drop(slot);
            self.owner.retire(session);
        } else {
            *slot = Slot::Idle(session);
        }
    }
}

/// The hook of a document commit of the main window: the keys of the page that is gone
/// are wiped and its run released.
pub(crate) fn revoke_on_reload<R: Runtime>(app: &AppHandle<R>) {
    use tauri::Manager;

    if let Some(sessions) = app.try_state::<SessionState>() {
        sessions.revoke_on_reload();
    }
}

// ---------------------------------------------------------------- commands

fn gate() -> Result<(), String> {
    crate::folder_fs::platform_gate(cfg!(desktop)).map_err(|code| super::SyncCode::from(code).as_str().to_owned())
}

fn failed(code: SessionCode) -> String {
    code.as_str().to_owned()
}

/// Opens the session. The body is the 64 bytes `K_id || K_enc` (see `sync_body`), the folderId
/// rides in the `x-risu-folder` header. The bytes go into wiped storage at once; a body that
/// gives no bytes, or a missing header, is refused before anything else happens.
#[tauri::command]
pub(crate) async fn sync_folder_session_open(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<OpenReply, String> {
    use tauri::Manager;

    gate()?;
    let raw = match super::sync_body(request.body(), super::BODY_TEXT_ALLOWED) {
        Some(bytes) => Zeroizing::new(bytes),
        None => return Err(failed(SessionCode::BadKeyBody)),
    };
    let folder = request
        .headers()
        .get(FOLDER_HEADER)
        .and_then(|value| value.to_str().ok())
        .map(str::to_owned)
        .ok_or_else(|| failed(SessionCode::FolderChanged))?;
    tauri::async_runtime::spawn_blocking(move || {
        let mut raw = raw;
        let local = app.path().app_local_data_dir().map_err(|_| SessionCode::Io)?;
        let record = record_path(&app).map_err(|_| SessionCode::Io)?;
        let state = app.state::<SyncState>();
        let sessions = app.state::<SessionState>();
        let opener = |canon: &str, tag: Tag8| folder_sink::open_bound_in(&app, canon, tag);
        sessions.open_at(&state, &crate::durable_write::RealOps, &record, &local, &mut raw, &folder, opener)
    })
    .await
    .map_err(|_| failed(SessionCode::Io))?
    .map_err(failed)
}

/// Ends the session, writing the dirty base record once unless `discard` is set: the page
/// sets it after a stop only it can decide (a `newer` of its own).
#[tauri::command]
pub(crate) async fn sync_folder_session_close(app: AppHandle, token: u64, discard: Option<bool>) -> Result<(), String> {
    use tauri::Manager;

    gate()?;
    tauri::async_runtime::spawn_blocking(move || {
        let sessions = app.state::<SessionState>();
        sessions.close_with(&crate::durable_write::RealOps, token, discard.unwrap_or(false))
    })
    .await
    .map_err(|_| failed(SessionCode::Io))?
    .map_err(failed)
}
