//! Check and repair of the sync folder (#410), the native half: what a Check reads, and what it
//! finds. The page repairs from the lists this answers.
//!
//! `run_begin` takes a new view with every index read from disk and passes it through the same
//! take as the clean-up: it gives nothing and moves no time of the last counting Sync. It keeps in
//! the session every place of every complete pack whose oid the walk found in use, every place
//! already in `bad`, in use or not, and so every place of a wholly bad pack; an oid in use with no
//! place is kept too. `run_step` reads those places one at a time, a chunk in memory at a time, and
//! rewrites each pack's part of `bad`. It deletes nothing, changes no root and no pending, and is
//! dropped by the next begin of a push, pull or repair and by the close.

use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::sync::atomic::Ordering;

use serde::Serialize;
use tauri::AppHandle;

use super::base::BaseState;
use super::envelope::{Entry, ObjKeys};
use super::gc::{self, Looked, WalkEnd};
use super::ids::Id32;
use super::session::{Lease, SessionCode, SessionState};
use super::sink::{Id26, SyncSink};
use super::stage::StageErr;
use super::view::{now_ms, verified_head, BadSet, ViewData};
use crate::durable_write::FileOps;

/// The envelope bytes one step reads before it answers; a single larger object is read whole.
pub(super) const STEP_BYTES: u64 = 64 * 1024 * 1024;

/// What `check_begin` tells the page. A `stop` comes with nothing to check.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct CheckBeginReply {
    /// `newer` or `set-up-twice`.
    pub(crate) stop: Option<&'static str>,
    /// The oids to check, those with no place included.
    pub(crate) objects: u64,
    /// The envelope bytes of the places to read.
    pub(crate) bytes: u64,
    /// The walk could not name everything in use, so the lists may miss something.
    pub(crate) incomplete: bool,
}

/// What one step did. The three lists are empty until `done`.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct CheckStepReply {
    pub(crate) done: bool,
    /// The envelope bytes of the places this step dealt with, those it skipped included.
    pub(crate) bytes: u64,
    /// The oids whose every place was read, or that have none, over the steps so far.
    pub(crate) checked: u64,
    /// Oids with a place that failed to open and none that read well.
    pub(crate) damaged: Vec<String>,
    /// Oids with no place at all.
    pub(crate) missing: Vec<String>,
    /// Oids with a place that could not be read now; they are in neither list above.
    pub(crate) unchecked: Vec<String>,
}

#[derive(Clone, Copy, Debug)]
struct Place {
    /// An index into `CheckState::packs`, so a place stays small.
    pack: usize,
    entry: Entry,
}

#[derive(Clone, Copy, Debug, Default)]
struct Object {
    /// Places not dealt with yet.
    left: usize,
    good: bool,
    failed: bool,
    unchecked: bool,
}

/// The places a Check still has to read and what it found so far.
pub(crate) struct CheckState {
    /// The packs of `places`, each with whether every place of its index is among them.
    packs: Vec<(Id26, bool)>,
    /// In pack order, each pack's places by offset.
    places: Vec<Place>,
    next: usize,
    objects: HashMap<Id32, Object>,
    checked: u64,
    bytes: u64,
    /// The outcome of the pack in hand.
    good: Vec<Id32>,
    failed: Vec<Id32>,
    /// A place of the pack in hand could not be read, so the rest of it is skipped.
    skip: bool,
}

impl CheckState {
    /// The list of a Check over `view`: the places of `live` and those in `bad`.
    pub(super) fn new(view: &ViewData, live: &HashSet<Id32>, bad: &BadSet) -> CheckState {
        let mut listed: BTreeMap<&Id26, Vec<Entry>> = BTreeMap::new();
        let mut unlisted: BTreeSet<&Id26> = BTreeSet::new();
        for (oid, locs) in &view.locations {
            let used = live.contains(oid);
            for loc in locs {
                if used || bad.contains(&loc.pack, oid) {
                    listed.entry(&loc.pack).or_default().push(loc.entry);
                } else {
                    unlisted.insert(&loc.pack);
                }
            }
        }
        let mut objects: HashMap<Id32, Object> = live.iter().map(|oid| (*oid, Object::default())).collect();
        let (mut packs, mut places, mut bytes) = (Vec::new(), Vec::new(), 0u64);
        for (pack, mut entries) in listed {
            entries.sort_by_key(|entry| entry.offset);
            for entry in entries {
                objects.entry(entry.oid).or_default().left += 1;
                bytes = bytes.saturating_add(entry.len);
                places.push(Place { pack: packs.len(), entry });
            }
            packs.push((pack.clone(), !unlisted.contains(pack)));
        }
        let checked = objects.values().filter(|object| object.left == 0).count() as u64;
        CheckState {
            packs,
            places,
            next: 0,
            objects,
            checked,
            bytes,
            good: Vec::new(),
            failed: Vec::new(),
            skip: false,
        }
    }

    pub(super) fn objects(&self) -> u64 {
        self.objects.len() as u64
    }

    pub(super) fn bytes(&self) -> u64 {
        self.bytes
    }

    /// Reads places until the next one would pass `limit` envelope bytes, at least one. A place
    /// that fails to open goes into `bad` at once; a pack read to its end has its part of `bad`
    /// replaced by what was found. A place that cannot be read now leaves the rest of its pack
    /// unchecked, and the folder that cannot be listed then answers `io`.
    pub(super) fn step<S: SyncSink>(
        &mut self,
        sink: &S,
        keys: &ObjKeys,
        bad: &mut BadSet,
        limit: u64,
        revoked: &dyn Fn() -> bool,
    ) -> Result<CheckStepReply, SessionCode> {
        let from = self.next;
        let mut done_bytes = 0u64;
        while let Some(Place { pack: at, entry }) = self.places.get(self.next).copied() {
            if self.next > from && done_bytes.saturating_add(entry.len) > limit {
                break;
            }
            if revoked() {
                return Err(SessionCode::SessionGone);
            }
            let oid = entry.oid;
            let mut unread = self.skip;
            if !unread {
                match verified_head(sink, keys, &self.packs[at].0, &entry, revoked) {
                    Ok(_) => {
                        self.good.push(oid);
                        self.object(&oid).good = true;
                    }
                    Err(StageErr::Damaged) => {
                        bad.add(&self.packs[at].0, oid);
                        self.failed.push(oid);
                        self.object(&oid).failed = true;
                    }
                    Err(StageErr::Missing | StageErr::Io) => {
                        sink.list().map_err(|_| SessionCode::Io)?;
                        self.skip = true;
                        unread = true;
                    }
                    Err(StageErr::Revoked) => return Err(SessionCode::SessionGone),
                }
            }
            let object = self.object(&oid);
            object.unchecked |= unread;
            object.left = object.left.saturating_sub(1);
            if object.left == 0 && !object.unchecked {
                self.checked += 1;
            }
            done_bytes = done_bytes.saturating_add(entry.len);
            self.next += 1;
            if self.places.get(self.next).map_or(true, |next| next.pack != at) {
                let (pack, every) = &self.packs[at];
                if !self.skip {
                    bad.checked(pack, &self.good, &self.failed, *every);
                }
                self.good.clear();
                self.failed.clear();
                self.skip = false;
            }
        }
        let done = self.next >= self.places.len();
        let mut reply = CheckStepReply { done, bytes: done_bytes, checked: self.checked, ..CheckStepReply::default() };
        if done {
            for (oid, object) in &self.objects {
                let list = if object.unchecked {
                    &mut reply.unchecked
                } else if object.good {
                    continue;
                } else if object.failed {
                    &mut reply.damaged
                } else {
                    &mut reply.missing
                };
                list.push(oid.to_text());
            }
            reply.damaged.sort_unstable();
            reply.missing.sort_unstable();
            reply.unchecked.sort_unstable();
        }
        Ok(reply)
    }

    fn object(&mut self, oid: &Id32) -> &mut Object {
        self.objects.entry(*oid).or_default()
    }
}

/// A begin that met something newer or a second marker: nothing more is written, the close
/// included.
fn stopped(lease: &mut Lease<'_>, stop: &'static str) -> CheckBeginReply {
    lease.session_mut().stop_writes();
    CheckBeginReply { stop: Some(stop), ..CheckBeginReply::default() }
}

/// A new view, the take, and the list of what to check. A walk that ended early answers `io`, as
/// does a loss that could not be written; what was taken stays taken.
pub(crate) fn run_begin<O: FileOps>(lease: &mut Lease<'_>, ops: &O, now: u64) -> Result<CheckBeginReply, SessionCode> {
    lease.checkpoint()?;
    lease.session_mut().set_check(None);
    if lease.session().writes_stopped() || matches!(lease.session_mut().load_base(ops), BaseState::ReadFailed) {
        return Err(SessionCode::Io);
    }
    // The walk and the list must know the places that failed before.
    lease.session_mut().load_view_state(ops);
    let view = gc::fresh_view(lease)?;
    let look = match gc::look_only(lease, ops, &view, now)? {
        Looked::Walked(look) => look,
        Looked::Newer => return Ok(stopped(lease, "newer")),
        Looked::SetUpTwice => return Ok(stopped(lease, "set-up-twice")),
    };
    if look.newer() {
        return Ok(stopped(lease, "newer"));
    }
    if look.failed || look.facts.end != WalkEnd::Whole {
        return Err(SessionCode::Io);
    }
    let state = CheckState::new(&view, look.live(), lease.session().run_view().bad());
    let reply = CheckBeginReply { stop: None, objects: state.objects(), bytes: state.bytes(), incomplete: look.facts.unknown };
    lease.session_mut().set_check(Some(state));
    Ok(reply)
}

/// One step of the session's Check within `limit` bytes; `order` without one. What the step found
/// failing is kept, however it ended.
pub(super) fn run_step_within<O: FileOps>(lease: &mut Lease<'_>, ops: &O, limit: u64) -> Result<CheckStepReply, SessionCode> {
    lease.checkpoint()?;
    let Some(mut state) = lease.session_mut().take_check() else {
        return Err(SessionCode::Order);
    };
    let flag = lease.revoked_flag();
    let revoked = move || flag.load(Ordering::SeqCst);
    let before = lease.session().run_view().bad().clone();
    let mut bad = before.clone();
    let result = {
        let session = lease.session();
        session.obj_keys().and_then(|keys| state.step(session.sink(), &keys, &mut bad, limit, &revoked))
    };
    if bad != before {
        let session = lease.session_mut();
        session.run_view_mut().replace_bad(bad);
        session.persist_view_state(ops);
    }
    lease.checkpoint()?;
    let reply = result?;
    if !reply.done {
        lease.session_mut().set_check(Some(state));
    }
    Ok(reply)
}

pub(crate) fn run_step<O: FileOps>(lease: &mut Lease<'_>, ops: &O) -> Result<CheckStepReply, SessionCode> {
    run_step_within(lease, ops, STEP_BYTES)
}

fn platform() -> Result<(), String> {
    crate::folder_fs::platform_gate(cfg!(desktop)).map_err(|code| super::SyncCode::from(code).as_str().to_owned())
}

/// Lists what a Check will read.
#[tauri::command]
pub(crate) async fn sync_folder_check_begin(app: AppHandle, token: u64) -> Result<CheckBeginReply, String> {
    use tauri::Manager;

    platform()?;
    tauri::async_runtime::spawn_blocking(move || {
        let sessions = app.state::<SessionState>();
        let mut lease = sessions.lease(token)?;
        run_begin(&mut lease, &crate::durable_write::RealOps, now_ms())
    })
    .await
    .map_err(|_| SessionCode::Io.as_str().to_owned())?
    .map_err(|code| code.as_str().to_owned())
}

/// Reads the next places of the session's Check.
#[tauri::command]
pub(crate) async fn sync_folder_check_step(app: AppHandle, token: u64) -> Result<CheckStepReply, String> {
    use tauri::Manager;

    platform()?;
    tauri::async_runtime::spawn_blocking(move || {
        let sessions = app.state::<SessionState>();
        let mut lease = sessions.lease(token)?;
        run_step(&mut lease, &crate::durable_write::RealOps)
    })
    .await
    .map_err(|_| SessionCode::Io.as_str().to_owned())?
    .map_err(|code| code.as_str().to_owned())
}
