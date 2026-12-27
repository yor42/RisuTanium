//! What the sync folder's clean-up knows about unused files (#410). An **age** is a claim that
//! this PC has seen a file unused since `firstSeen` and found it so for `GRACE_MS` at `ripeAt`.
//! Two kinds of evidence touch it:
//!
//! - Evidence **against** a delete is always used. `take` removes ages after every walk, also
//!   one that ended early, lagged or was timed by a wrong clock, and it asks nobody. A walk that
//!   ended early did not see everything in use, so it costs every whole pack its age. So does a
//!   later view without a walk that lists a root no whole walk of the session has read.
//! - Evidence **for** a delete is used only when `may_count` answers `Count`: `give` adds ages
//!   once a Sync, after `take`, and nothing else creates an entry, sets `ripeAt` or moves
//!   `lastCount`.
//!
//! So a wrong take costs that entry `GRACE_MS` and `SETTLE_MS`, while a take that was left out
//! deletes data. The functions work on plain values: no view, sink, session or record type goes
//! into them. The ages live in the record's free `gc` map, as `{firstSeen, ripeAt?, sizes}` under
//! keys that hold a colon, beside one `lastCount` number, the time of the last counting Sync.
//!
//! The walk of the trees has one caller, `look_and_take`, so no view can walk the folder and keep
//! an age the walk speaks against. The run's views are taken through `adopt_view` alone, so after
//! the first walk none can show a new root and keep the ages that root may speak against, unless a
//! newer format or a second marker forbids to write. `first_look` (in `recover`) is the one place
//! that gives. The sweep lets go of roots first, then of the files that were due at the first look
//! of this Sync and are still unused in a view taken after it. Every unlink goes through `unlink`, that of
//! a stray through `unlink_stray`. After a record write of the session failed, nothing is
//! unlinked: the loss of an age may be missing on disk. The clean-up (`clean`) looks,
//! gates and unlinks through the same functions; a Check (`check`) looks through them too.

use std::collections::{BTreeMap, BTreeSet, HashSet};
use std::sync::atomic::Ordering;

use ring::digest::{digest, SHA256};
use serde::Serialize;
use serde_json::{Map, Value};
use tauri::AppHandle;

use self::mark::{mark, Mark};
use super::base::{BaseFile, BaseState, BaseStore};
use super::envelope::ObjKeys;
use super::ids::Id32;
use super::push::{parse_root_body, RootBody};
use super::removed::{Removed, BY_SWEEP};
use super::retention::{self, Retention, RootFact};
use super::session::{flush_record, Lease, SessionCode, SessionState};
use super::sink::{Deleted, EntryKind, Id26, ObjName, OwnDir, SinkError, StrayRef, SyncSink, Tag8};
use super::view::{build_view, now_ms, BadSet, RootState, ViewCache, ViewData};
use crate::durable_write::FileOps;

mod mark;

#[cfg(test)]
mod tests_age_seq;
#[cfg(test)]
mod tests_later_look;
#[cfg(test)]
mod tests_mark;
#[cfg(test)]
pub(super) mod tests_sweep;
#[cfg(test)]
pub(super) mod tests_sweep_age;
#[cfg(test)]
mod tests_timing;

const DAY_MS: u64 = 24 * 60 * 60 * 1000;
/// How long a file has to be seen unused before a Sync finds it so.
pub(super) const GRACE_MS: u64 = 7 * DAY_MS;
/// How long that finding has to stand before the file may go.
pub(super) const SETTLE_MS: u64 = DAY_MS;
/// A gap of more than this since the last counting Sync makes every finding be made again. It
/// lies above `GRACE_MS`, or a PC that syncs once a week would start again every time.
pub(super) const ABSENCE_MS: u64 = 8 * DAY_MS;
/// The delete rules this build knows. A root with a higher or malformed number stops every
/// delete and move, and empties the ages.
pub(super) const DELETE_RULES: u64 = 1;

/// The key of the time of the last counting Sync; every other key holds a colon.
const LAST_COUNT: &str = "lastCount";

/// The sizes of a candidate's files, `[.rtp, .rti]` for a pack id; a single file keeps its size
/// first.
pub(super) type Sizes = [Option<u64>; 2];

/// One age.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) struct AgeEntry {
    pub(super) first_seen: u64,
    pub(super) ripe_at: Option<u64>,
    pub(super) sizes: Sizes,
}

impl AgeEntry {
    /// `None` for any value that is not exactly the written shape.
    fn from_value(value: &Value) -> Option<AgeEntry> {
        let object = value.as_object()?;
        let first_seen = object.get("firstSeen")?.as_u64()?;
        let ripe_at = match object.get("ripeAt") {
            None => None,
            Some(at) => Some(at.as_u64()?),
        };
        let listed = object.get("sizes")?.as_array()?;
        if listed.len() != 2 || object.len() != 2 + usize::from(ripe_at.is_some()) {
            return None;
        }
        let mut sizes: Sizes = [None, None];
        for (slot, size) in sizes.iter_mut().zip(listed) {
            if !size.is_null() {
                *slot = Some(size.as_u64()?);
            }
        }
        Some(AgeEntry { first_seen, ripe_at, sizes })
    }

    fn to_value(self) -> Value {
        let mut out = Map::new();
        out.insert("firstSeen".to_owned(), Value::from(self.first_seen));
        if let Some(at) = self.ripe_at {
            out.insert("ripeAt".to_owned(), Value::from(at));
        }
        let sizes = self.sizes.iter().map(|size| size.map_or(Value::Null, Value::from)).collect();
        out.insert("sizes".to_owned(), Value::Array(sizes));
        Value::Object(out)
    }
}

/// The ages of one record and the time of its last counting Sync.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub(super) struct Ages {
    pub(super) entries: BTreeMap<String, AgeEntry>,
    pub(super) last_count: Option<u64>,
}

impl Ages {
    /// Reads the record's `gc` map. A member this build cannot read is left out, which only makes
    /// its age start again; it is never an error.
    pub(super) fn from_map(map: &Map<String, Value>) -> Ages {
        let mut out = Ages::default();
        for (key, value) in map {
            if key == LAST_COUNT {
                out.last_count = value.as_u64();
            } else if key.contains(':') {
                if let Some(entry) = AgeEntry::from_value(value) {
                    out.entries.insert(key.clone(), entry);
                }
            }
        }
        out
    }

    pub(super) fn to_map(&self) -> Map<String, Value> {
        let mut out = Map::new();
        for (key, entry) in &self.entries {
            out.insert(key.clone(), entry.to_value());
        }
        if let Some(at) = self.last_count {
            out.insert(LAST_COUNT.to_owned(), Value::from(at));
        }
        out
    }
}

/// One file or pack that could age.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) struct Candidate {
    pub(super) sizes: Sizes,
    /// A complete pack pair. A walk that shows one of its oids in use, cannot name everything in
    /// use or ended early takes its age; a half file, temp, stray or damaged file does not depend
    /// on that.
    pub(super) whole: bool,
}

/// How the walk ended.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum WalkEnd {
    Whole,
    /// A read failed.
    Io,
    /// A listed file was gone at the read.
    Vanished,
    /// The page reloaded.
    Reload,
}

/// What one look at the folder saw, as plain values.
#[derive(Clone, Debug)]
pub(super) struct Facts {
    /// A present root, a rejected one included, carries a higher or malformed delete-rules number.
    pub(super) delete_rules: bool,
    /// Per candidate key, from the listing and the pins alone.
    pub(super) candidates: BTreeMap<String, Candidate>,
    /// The `createdAt` of the newest present root.
    pub(super) newest: Option<u64>,
    /// Whether the folder shows this PC's last sync, as its root or in a lineage.
    pub(super) head_named: bool,
    /// Whether the view met a file that was listed and gone.
    pub(super) vanished: bool,
    /// Whether one of those files was a root that no whole walk of this session has read: nobody
    /// knows what it named. A vanished index hides nothing: what it held is then missing at the
    /// walk, or is a leaf, which names nothing.
    pub(super) root_gone: bool,
    pub(super) end: WalkEnd,
    /// Whether something in use could not be named.
    pub(super) unknown: bool,
    /// The keys of the packs that hold an oid the walk found in use.
    pub(super) live_packs: BTreeSet<String>,
}

/// Why a view must not add to any age.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Skip {
    Io,
    Vanished,
    /// This PC's clock is before the newest present sync.
    Clock,
    /// The folder lags behind this PC's own last sync, or none is recorded.
    NoHead,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Answer {
    /// The delete rules of a newer build are present: nothing ages and nothing goes.
    Drop,
    Skip(Skip),
    /// `known`: everything in use was named. `gap`: the last counting Sync is missing, later than
    /// now or older than `ABSENCE_MS`.
    Count { known: bool, gap: bool },
}

/// Removes every age the facts speak against, and answers whether it removed anything. It reads
/// neither `may_count`, nor `gap`, nor `lastCount`.
pub(super) fn take(ages: &mut Ages, facts: &Facts, now: u64) -> bool {
    // A higher number: a root may need a pack through a reference this build cannot see, so every
    // age is worthless, those found before included.
    if facts.delete_rules {
        let had = !ages.entries.is_empty() || ages.last_count.is_some();
        ages.entries.clear();
        ages.last_count = None;
        return had;
    }
    let all_named = !facts.unknown && !facts.root_gone && facts.end == WalkEnd::Whole;
    let before = ages.entries.len();
    ages.entries.retain(|key, entry| {
        let Some(candidate) = facts.candidates.get(key) else {
            return false;
        };
        let same = candidate.sizes == entry.sizes && entry.first_seen <= now && entry.ripe_at.map_or(true, |at| at <= now);
        let used = candidate.whole && (!all_named || facts.live_packs.contains(key));
        same && !used
    });
    ages.entries.len() != before
}

/// Whether a view may add to the ages, judged in the order of the answers below.
pub(super) fn may_count(facts: &Facts, last_count: Option<u64>, now: u64) -> Answer {
    if facts.delete_rules {
        return Answer::Drop;
    }
    if matches!(facts.end, WalkEnd::Io | WalkEnd::Reload) {
        return Answer::Skip(Skip::Io);
    }
    if facts.vanished || facts.end == WalkEnd::Vanished {
        return Answer::Skip(Skip::Vanished);
    }
    if facts.newest.is_some_and(|newest| now < newest) {
        return Answer::Skip(Skip::Clock);
    }
    if !facts.head_named {
        return Answer::Skip(Skip::NoHead);
    }
    let gap = last_count.map_or(true, |at| at > now || now - at > ABSENCE_MS);
    Answer::Count { known: !facts.unknown, gap }
}

/// Adds to the ages under a `Count` answer, after `take`, once a session, and answers the keys that
/// are due: those whose finding stood before this call, no gap in between, for `SETTLE_MS`. So no
/// Sync completes its own wait.
pub(super) fn give(ages: &mut Ages, facts: &Facts, answer: Answer, now: u64) -> BTreeSet<String> {
    let mut due = BTreeSet::new();
    let Answer::Count { known, gap } = answer else {
        return due;
    };
    for (key, candidate) in &facts.candidates {
        if candidate.whole && facts.live_packs.contains(key) {
            continue;
        }
        match ages.entries.get_mut(key) {
            None => {
                // A whole pack is first seen unused only when everything in use was named.
                if !candidate.whole || known {
                    ages.entries.insert(key.clone(), AgeEntry { first_seen: now, ripe_at: None, sizes: candidate.sizes });
                }
            }
            Some(entry) => {
                let had = entry.ripe_at;
                match had {
                    None if now.saturating_sub(entry.first_seen) >= GRACE_MS => entry.ripe_at = Some(now),
                    Some(_) if gap => entry.ripe_at = Some(now),
                    _ => {}
                }
                if had.is_some_and(|at| !gap && now.saturating_sub(at) >= SETTLE_MS) {
                    due.insert(key.clone());
                }
            }
        }
    }
    ages.last_count = Some(now);
    due
}

/// Whether one entry, for a file of these sizes, may be offered to the clean-up. The clean-up also
/// asks `may_count` for a `Count` answer without a gap.
pub(super) fn is_due(entry: &AgeEntry, sizes: Sizes, now: u64) -> bool {
    entry.sizes == sizes && entry.first_seen <= now && entry.ripe_at.is_some_and(|at| at <= now && now - at >= SETTLE_MS)
}

/// One view of a session: `take`; what went leaves `due`; `write` runs if anything went, and a
/// failed write empties `due`. Answers `may_count`, and whether the write failed. The write is an
/// argument so that a loss reaches the record before the caller goes on.
pub(super) fn step(
    ages: &mut Ages,
    due: &mut BTreeSet<String>,
    facts: &Facts,
    now: u64,
    write: impl FnOnce(&Ages) -> bool,
) -> (Answer, bool) {
    let mut failed = false;
    if take(ages, facts, now) {
        due.retain(|key| ages.entries.contains_key(key));
        failed = !write(ages);
        if failed {
            due.clear();
        }
    }
    (may_count(facts, ages.last_count, now), failed)
}

// ---------------------------------------------------------------- facts from a view

fn pack_key(pack: &Id26) -> String {
    format!("pack:{}", pack.as_str())
}

pub(super) fn index_key(pack: &Id26) -> String {
    format!("rti:{}", pack.as_str())
}

/// A stray is named by a hash, so no file name of the user's reaches the record.
pub(super) fn stray_key(stray: &StrayRef) -> String {
    let mut name = stray.dir.components().join("/").into_bytes();
    name.push(b'/');
    name.extend_from_slice(stray.name.as_encoded_bytes());
    let hex: String = digest(&SHA256, &name).as_ref()[..16].iter().map(|byte| format!("{byte:02x}")).collect();
    format!("stray:{hex}")
}

/// Whether a present root asks for delete rules above the ones this build knows, or for something
/// this build cannot read as a number. A root without the member asks for the first rules.
pub(super) fn higher_rules(plain: &[u8]) -> bool {
    let Ok(body) = serde_json::from_slice::<Value>(plain) else {
        return false;
    };
    let Some(number) = body.get("max").and_then(|max| max.get("deleteRules")) else {
        return false;
    };
    !number.as_f64().is_some_and(|n| n >= 0.0 && n.fract() == 0.0 && n <= DELETE_RULES as f64)
}

/// The packs no look may age: those the record's pending names, those that hold the target of a
/// held store, and those the push of this session published.
fn pins(record: Option<&BaseFile>, view: &ViewData, pushed: &[Id26]) -> BTreeSet<Id26> {
    let mut out: BTreeSet<Id26> = pushed.iter().cloned().collect();
    if let Some(file) = record {
        out.extend(file.pending.iter().flat_map(|pending| pending.packs.iter()).filter_map(|pack| Id26::parse(pack)));
        for held in file.held_sides.values() {
            if let Some(oid) = Id32::parse(&held.target) {
                out.extend(view.locations.get(&oid).into_iter().flatten().map(|loc| loc.pack.clone()));
            }
        }
    }
    out
}

/// Everything of the view that could age, from the listing and the pins alone.
fn candidates(view: &ViewData, pins: &BTreeSet<Id26>, tag: &Tag8) -> BTreeMap<String, Candidate> {
    let mut out = BTreeMap::new();
    let complete: BTreeSet<&Id26> = view.locations.values().flatten().map(|loc| &loc.pack).collect();
    for pack in complete.into_iter().filter(|pack| !pins.contains(*pack)) {
        if let Some((rtp, rti)) = view.pairs.get(pack) {
            out.insert(pack_key(pack), Candidate { sizes: [*rtp, *rti], whole: true });
        }
    }
    for half in view.halves.iter().filter(|half| !pins.contains(&half.pack)) {
        out.insert(pack_key(&half.pack), Candidate { sizes: [half.rtp, half.rti], whole: false });
    }
    for (pack, _) in &view.damaged_indexes {
        if let Some((_, rti)) = view.pairs.get(pack) {
            out.insert(index_key(pack), Candidate { sizes: [*rti, None], whole: false });
        }
    }
    for (name, size) in &view.temps {
        // This PC's own temps go by their own rule.
        if let ObjName::Temp(owner, id) = name {
            if owner != tag {
                out.insert(format!("tmp:{}-{}", owner.as_str(), id.as_str()), Candidate { sizes: [Some(*size), None], whole: false });
            }
        }
    }
    for stray in &view.strays {
        if stray.kind == EntryKind::File && !matches!(stray.dir, OwnDir::Root | OwnDir::Keys) {
            out.insert(stray_key(stray), Candidate { sizes: [Some(stray.size), None], whole: false });
        }
    }
    for root in &view.roots {
        if matches!(root.state, RootState::Damaged(_)) || view.rejected.contains(&root.snap) {
            out.insert(format!("rts:{}", root.snap.as_str()), Candidate { sizes: [Some(root.size), None], whole: false });
        }
    }
    out
}

/// Whether the folder shows this PC's last sync: its root is present and readable, or a readable
/// root names it as an ancestor or as superseded.
pub(super) fn head_named(view: &ViewData, base: &str) -> bool {
    view.roots.iter().filter(|root| !view.rejected.contains(&root.snap)).any(|root| {
        let RootState::Ok(plain) = &root.state else {
            return false;
        };
        root.snap.as_str() == base
            || matches!(parse_root_body(plain), RootBody::Links(links) if links.lineage.iter().chain(&links.supersedes).any(|id| *id == base))
    })
}

// ---------------------------------------------------------------- the one walk

/// The record of a session as a look reads and writes it.
struct AgeRecord<'a, O: FileOps> {
    store: &'a BaseStore,
    ops: &'a O,
    base: &'a mut Option<BaseState>,
    dirty: &'a mut bool,
    stopped: bool,
}

impl<O: FileOps> AgeRecord<'_, O> {
    fn file(&self) -> Option<&BaseFile> {
        match &*self.base {
            Some(BaseState::Ok(file)) => Some(file),
            _ => None,
        }
    }

    /// Puts the ages into the record in memory and marks it for a write.
    fn keep(&mut self, ages: &Ages) {
        if let Some(BaseState::Ok(file)) = &mut *self.base {
            file.gc = ages.to_map();
            *self.dirty = true;
        }
    }

    /// Writes the record now, and answers whether the ages are on disk. A failed write leaves it
    /// dirty for the next one and the close. A session whose writes are stopped writes nothing,
    /// so it answers false.
    fn flush(&mut self) -> bool {
        !self.stopped && flush_record(self.store, self.ops, &*self.base, &mut *self.dirty, self.stopped).is_ok()
    }
}

/// What a look that walked the folder answers.
pub(super) struct Look {
    mark: Mark,
    pub(super) answer: Answer,
    pub(super) facts: Facts,
    /// The ages after the take.
    pub(super) ages: Ages,
    pins: BTreeSet<Id26>,
    /// Whether the write of a loss failed.
    pub(super) failed: bool,
}

impl Look {
    /// Whether the walk met something a later build wrote.
    pub(super) fn newer(&self) -> bool {
        self.mark.newer
    }

    /// Every oid the walk found in use.
    pub(super) fn live(&self) -> &HashSet<Id32> {
        &self.mark.live
    }

    /// Whether something a present sync names is missing.
    pub(super) fn missing(&self) -> bool {
        self.mark.gaps.values().any(|count| *count > 0)
    }

    /// The present syncs that miss something, each with its device and time.
    pub(super) fn gaps(&self, view: &ViewData) -> Vec<Gap> {
        self.mark
            .gaps
            .iter()
            .filter(|(_, count)| **count > 0)
            .map(|(snap, count)| {
                let NamedSync { snap_id, device, created_at } = named(view, snap);
                Gap { snap_id, device, created_at, count: *count }
            })
            .collect()
    }
}

pub(super) enum Looked {
    /// Something a later build wrote: nothing is taken and nothing may be written.
    Newer,
    /// A copy of the marker: the same.
    SetUpTwice,
    Walked(Look),
}

/// Whether something a later build wrote, or a copy of the marker, forbids to take and to write.
fn hands_off(view: &ViewData, base: &Option<BaseState>) -> Option<Looked> {
    if view.newer() || matches!(base, Some(BaseState::Newer)) {
        return Some(Looked::Newer);
    }
    (view.marker_copies > 0).then_some(Looked::SetUpTwice)
}

/// What a view shows before any walk, so with everything possibly in use. A walk fills in the
/// rest.
fn listed_facts(file: Option<&BaseFile>, view: &ViewData, pins: &BTreeSet<Id26>, tag: &Tag8) -> Facts {
    Facts {
        delete_rules: view.roots.iter().any(|root| matches!(&root.state, RootState::Ok(plain) if higher_rules(plain))),
        candidates: candidates(view, pins, tag),
        newest: view.newest().map(|newest| newest.created_at),
        head_named: file.and_then(|file| file.base.as_ref()).is_some_and(|base| head_named(view, &base.snap_id)),
        vanished: !view.vanished.is_empty(),
        root_gone: false,
        end: WalkEnd::Whole,
        unknown: true,
        live_packs: BTreeSet::new(),
    }
}

/// Whether a root was listed and gone at its read, and is not in `walked`.
fn root_gone(view: &ViewData, walked: &BTreeSet<Id26>) -> bool {
    view.vanished.iter().any(|name| matches!(name, ObjName::Root(snap) if !walked.contains(snap)))
}

/// Whether the view lists a root that is not in `walked`, one that was gone at its read included.
fn unread(view: &ViewData, walked: &BTreeSet<Id26>) -> bool {
    view.roots.iter().any(|root| !walked.contains(&root.snap)) || root_gone(view, walked)
}

/// Takes a view for the run's later calls; the only production caller of `RunView::adopt`. A view
/// that lists a root no whole walk of this session has read costs every whole pack its age, on
/// disk before this answers: the root may leave again before anyone reads it. A failed write
/// leaves nothing due, and the call goes on.
///
/// The first view of a session comes before any walk and takes nothing here: `recover` walks that
/// same view next. With a damaged record `recover` does not run; then there are no ages, and
/// nothing is due.
///
/// `own` is the root this session has just published. It is no evidence, now or later: it names
/// what a root read before it names, or packs of its own push, which are pinned.
pub(super) fn adopt_view<O: FileOps>(lease: &mut Lease<'_>, ops: &O, view: ViewData, now: u64, own: Option<&Id26>) {
    let session = lease.session_mut();
    session.load_base(ops);
    let parts = session.gc_parts();
    parts.run_view.adopt(view, now);
    let (Some(walked), Some(view)) = (parts.walked.as_mut(), parts.run_view.data()) else {
        return;
    };
    walked.extend(own.cloned());
    if hands_off(view, &*parts.base).is_some() || !unread(view, walked) {
        return;
    }
    let mut record = AgeRecord { store: parts.store, ops, base: parts.base, dirty: parts.dirty, stopped: parts.stopped };
    let file = record.file();
    let facts = listed_facts(file, view, &pins(file, view, parts.pushed), parts.tag);
    let mut ages = file.map_or_else(Ages::default, |file| Ages::from_map(&file.gc));
    step(&mut ages, parts.due, &facts, now, |ages| {
        record.keep(ages);
        record.flush()
    });
}

/// The only way to the walk. It builds the facts of the view, walks the trees, takes every age
/// the view speaks against and writes a loss before it answers. It reads no answer of
/// `may_count` to decide whether to take. It gives nothing.
#[allow(clippy::too_many_arguments)]
fn look_and_take<S: SyncSink, O: FileOps>(
    sink: &S,
    keys: &ObjKeys,
    view: &ViewData,
    bad: &mut BadSet,
    record: &mut AgeRecord<'_, O>,
    due: &mut BTreeSet<String>,
    walked: &mut Option<BTreeSet<Id26>>,
    tag: &Tag8,
    pushed: &[Id26],
    now: u64,
    revoked: &dyn Fn() -> bool,
) -> Looked {
    if let Some(stop) = hands_off(view, &*record.base) {
        return stop;
    }
    let file = record.file();
    let pins = pins(file, view, pushed);
    let mut facts = listed_facts(file, view, &pins, tag);
    let mut ages = file.map_or_else(Ages::default, |file| Ages::from_map(&file.gc));
    let mark = mark(sink, keys, view, bad, &view.roots, revoked);
    facts.end = mark.end;
    facts.unknown = mark.unknown;
    facts.live_packs = mark.live.iter().filter_map(|oid| view.locations.get(oid)).flatten().map(|loc| pack_key(&loc.pack)).collect();
    let walked = walked.get_or_insert_with(BTreeSet::new);
    facts.root_gone = root_gone(view, walked);
    // Only a whole walk has read every root of the view.
    if mark.end == WalkEnd::Whole {
        walked.extend(view.roots.iter().map(|root| root.snap.clone()));
    }
    let (answer, failed) = step(&mut ages, due, &facts, now, |ages| {
        record.keep(ages);
        record.flush()
    });
    Looked::Walked(Look { mark, answer, facts, ages, pins, failed })
}

/// The bytes of the files a look found unused.
fn dead_bytes(look: &Look) -> u64 {
    look.facts
        .candidates
        .iter()
        .filter(|(key, candidate)| {
            key.starts_with("tmp:")
                || (key.starts_with("pack:") && (!candidate.whole || (look.mark.known() && !look.facts.live_packs.contains(*key))))
        })
        .flat_map(|(_, candidate)| candidate.sizes.iter().flatten())
        .sum()
}

/// The first look of a Sync, on the run's view: the take, then the one giving of the session. The
/// keys that are due are fixed here. What was given reaches disk with the next record write.
pub(super) fn first_look<O: FileOps>(lease: &mut Lease<'_>, ops: &O, now: u64) -> Result<(), SessionCode> {
    let flag = lease.revoked_flag();
    let revoked = move || flag.load(Ordering::SeqCst);
    let session = lease.session_mut();
    session.load_base(ops);
    let changed = {
        let parts = session.gc_parts();
        let (Some(id), Some(enc)) = (parts.keys.id(), parts.keys.enc()) else {
            return Err(SessionCode::SessionGone);
        };
        let keys = ObjKeys { id, enc };
        let Some((view, bad)) = parts.run_view.split() else {
            return Err(SessionCode::Order);
        };
        let before = bad.clone();
        let mut record = AgeRecord { store: parts.store, ops, base: parts.base, dirty: parts.dirty, stopped: parts.stopped };
        let looked =
            look_and_take(parts.sink, &keys, view, bad, &mut record, &mut *parts.due, parts.walked, parts.tag, parts.pushed, now, &revoked);
        if let Looked::Walked(mut look) = looked {
            if !*parts.gave && matches!(look.answer, Answer::Count { .. }) {
                *parts.gave = true;
                let mut due = give(&mut look.ages, &look.facts, look.answer, now);
                if look.failed {
                    due.clear();
                }
                *parts.due = due;
                record.keep(&look.ages);
            }
            *parts.dead_bytes = dead_bytes(&look);
        }
        *bad != before
    };
    if changed {
        session.persist_view_state(ops);
    }
    lease.checkpoint()
}

// ---------------------------------------------------------------- the sweep

#[cfg(test)]
pub(super) type UnlinkHook = Box<dyn FnMut(&ObjName) -> bool>;

#[cfg(test)]
thread_local! {
    /// Sees each unlink of the sweep before it happens; `false` refuses it.
    pub(super) static UNLINK_HOOK: std::cell::RefCell<Option<UnlinkHook>> = std::cell::RefCell::new(None);
}

#[cfg(test)]
thread_local! {
    /// Runs after each fresh view of the sweep and before anything is read from it, so a test can
    /// change the folder between the listing and the reads.
    pub(super) static VIEW_HOOK: std::cell::RefCell<Option<Box<dyn FnMut()>>> = std::cell::RefCell::new(None);
}

/// The one unlink of a file with an object name; a stray goes through `unlink_stray`.
fn unlink<S: SyncSink>(sink: &S, name: &ObjName, size: u64) -> Result<Deleted, SinkError> {
    #[cfg(test)]
    if UNLINK_HOOK.with(|hook| hook.borrow_mut().as_mut().is_some_and(|hook| !hook(name))) {
        return Err(SinkError(super::sink::SinkCode::Io));
    }
    sink.delete_if_size(name, size)
}

/// The unlink of a stray, which has no object name.
pub(super) fn unlink_stray<S: SyncSink>(sink: &S, stray: &StrayRef, size: u64) -> Result<Deleted, SinkError> {
    sink.delete_stray_if_size(stray, size)
}

/// What became of the files of one key.
pub(super) struct Unlinked {
    pub(super) deleted: bool,
    pub(super) failed: bool,
}

/// Unlinks the files of one key in their order and stops at the first that cannot go, so an
/// `.rtp` stays when its `.rti` does. `gone` hears each file that left.
pub(super) fn unlink_files<S: SyncSink>(sink: &S, files: &[(ObjName, u64)], mut gone: impl FnMut(&ObjName, u64)) -> Unlinked {
    let mut out = Unlinked { deleted: false, failed: false };
    for (name, size) in files {
        match unlink(sink, name, *size) {
            Ok(Deleted::Deleted) => {
                out.deleted = true;
                gone(name, *size);
            }
            Ok(Deleted::Absent) => {}
            Ok(Deleted::SizeChanged) | Err(_) => {
                out.failed = true;
                break;
            }
        }
    }
    out
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
pub(crate) struct Tally {
    pub(crate) deleted: u64,
    pub(crate) failed: u64,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
pub(crate) struct RetentionReply {
    pub(crate) stop: Option<&'static str>,
    pub(crate) deleted: u64,
    pub(crate) failed: u64,
}

/// The files that have an age and stayed.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
pub(crate) struct Waiting {
    pub(crate) count: u64,
    pub(crate) bytes: u64,
}

/// A sync the reply names, as its root body says.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct NamedSync {
    pub(crate) snap_id: String,
    pub(crate) device: String,
    pub(crate) created_at: u64,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Gap {
    pub(crate) snap_id: String,
    pub(crate) device: String,
    pub(crate) created_at: u64,
    pub(crate) count: u64,
}

/// What a sweep did. `stop` is why the files stayed; retention has its own.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SweepReply {
    pub(crate) stop: Option<&'static str>,
    pub(crate) retention: RetentionReply,
    pub(crate) packs: Tally,
    pub(crate) halves: Tally,
    pub(crate) temps: Tally,
    pub(crate) freed_bytes: u64,
    pub(crate) dead_bytes: u64,
    pub(crate) waiting: Waiting,
    pub(crate) by: Option<NamedSync>,
    pub(crate) gaps: Vec<Gap>,
    /// Whether the local list took a line for every delete, or none was needed.
    pub(crate) logged: bool,
}

impl SweepReply {
    fn stopped(stop: &'static str) -> SweepReply {
        SweepReply {
            stop: Some(stop),
            retention: RetentionReply { stop: Some(stop), ..RetentionReply::default() },
            logged: true,
            ..SweepReply::default()
        }
    }
}

/// A view of the folder as it is now, every index read from disk.
pub(super) fn fresh_view(lease: &mut Lease<'_>) -> Result<ViewData, SessionCode> {
    let flag = lease.revoked_flag();
    let revoked = move || flag.load(Ordering::SeqCst);
    let built = {
        let session = lease.session();
        session
            .obj_keys()
            .and_then(|keys| build_view(session.sink(), &keys, &mut ViewCache::default(), session.folder_id(), &revoked))
    };
    if built.is_err() {
        // A revoked session answers as such, whatever the read said.
        lease.checkpoint()?;
    }
    #[cfg(test)]
    if built.is_ok() {
        VIEW_HOOK.with(|hook| {
            if let Some(hook) = hook.borrow_mut().as_mut() {
                hook();
            }
        });
    }
    built
}

/// A look over the parts of a session. It gives nothing, and the places the walk finds failing
/// go into `bad`.
fn look_with<O: FileOps>(
    lease: &mut Lease<'_>,
    ops: &O,
    view: &ViewData,
    bad: &mut BadSet,
    now: u64,
) -> Result<Looked, SessionCode> {
    let flag = lease.revoked_flag();
    let revoked = move || flag.load(Ordering::SeqCst);
    let parts = lease.session_mut().gc_parts();
    let (Some(id), Some(enc)) = (parts.keys.id(), parts.keys.enc()) else {
        return Err(SessionCode::SessionGone);
    };
    let keys = ObjKeys { id, enc };
    let mut record = AgeRecord { store: parts.store, ops, base: parts.base, dirty: parts.dirty, stopped: parts.stopped };
    Ok(look_and_take(parts.sink, &keys, view, bad, &mut record, parts.due, parts.walked, parts.tag, parts.pushed, now, &revoked))
}

/// A later look of a session: it takes and gives nothing.
fn look_again<O: FileOps>(lease: &mut Lease<'_>, ops: &O, view: &ViewData, now: u64) -> Result<Looked, SessionCode> {
    let before = lease.session().run_view().bad().clone();
    let mut bad = before.clone();
    let looked = look_with(lease, ops, view, &mut bad, now)?;
    if matches!(looked, Looked::Walked(_)) && bad != before {
        let session = lease.session_mut();
        session.run_view_mut().replace_bad(bad);
        session.persist_view_state(ops);
    }
    lease.checkpoint()?;
    Ok(looked)
}

/// The look of the clean-up and of a Check: ages may go, and nothing else of the record changes.
pub(super) fn look_only<O: FileOps>(lease: &mut Lease<'_>, ops: &O, view: &ViewData, now: u64) -> Result<Looked, SessionCode> {
    let mut bad = lease.session().run_view().bad().clone();
    let looked = look_with(lease, ops, view, &mut bad, now)?;
    lease.checkpoint()?;
    Ok(looked)
}

/// The roots the record's pending and its choice name.
pub(super) fn recorded_roots(file: &BaseFile) -> BTreeSet<String> {
    let mut out = BTreeSet::new();
    if let Some(pending) = &file.pending {
        out.extend(pending.snap_id.clone());
        if let Some(choice) = &pending.choice {
            out.extend(["snapId", "kept"].iter().filter_map(|key| choice.get(key).and_then(Value::as_str)).map(str::to_owned));
        }
    }
    out
}

fn retention_facts(view: &ViewData, look: &Look, head: &Id26, recorded: BTreeSet<String>) -> Retention {
    let roots = view
        .roots
        .iter()
        .map(|root| {
            let links = match &root.state {
                RootState::Ok(plain) if !view.rejected.contains(&root.snap) => match parse_root_body(plain) {
                    RootBody::Links(links) => Some(links),
                    _ => None,
                },
                _ => None,
            };
            let ok = links.is_some();
            let (lineage, supersedes) = links.map_or_else(Default::default, |links| (links.lineage, links.supersedes));
            RootFact {
                snap: root.snap.as_str().to_owned(),
                ok,
                complete: look.mark.known() && look.mark.gaps.get(&root.snap) == Some(&0),
                lineage,
                supersedes,
            }
        })
        .collect();
    Retention {
        newer: look.mark.newer,
        set_up_twice: false,
        delete_rules: look.facts.delete_rules,
        io: matches!(look.mark.end, WalkEnd::Io | WalkEnd::Reload),
        blocked: !view.blocked.is_empty(),
        vanished: !view.vanished.is_empty() || look.mark.end == WalkEnd::Vanished,
        roots,
        head: head.as_str().to_owned(),
        recorded,
    }
}

/// Why no file may go, the first that holds, judged from this look alone.
pub(super) fn gate(view: &ViewData, look: &Look) -> Option<&'static str> {
    if look.mark.newer {
        return Some("newer");
    }
    match look.answer {
        Answer::Drop => return Some("delete-rules"),
        Answer::Skip(Skip::Clock) => return Some("clock"),
        Answer::Skip(Skip::Io) => return Some("io"),
        _ => {}
    }
    if !view.blocked.is_empty() {
        return Some("blocked");
    }
    match look.answer {
        Answer::Skip(Skip::Vanished) => return Some("vanished"),
        Answer::Skip(Skip::NoHead) => return Some("no-head"),
        Answer::Count { gap: true, .. } => return Some("absence"),
        _ => {}
    }
    if view.roots.iter().any(|root| matches!(root.state, RootState::Damaged(_))) || !view.rejected.is_empty() {
        return Some("damaged-root");
    }
    let ripe = |key: &str| look.ages.entries.get(key).is_some_and(|entry| entry.ripe_at.is_some());
    let gaps = look.mark.gaps.values().any(|count| *count > 0);
    if view.damaged_indexes.iter().any(|(pack, _)| gaps || !ripe(&index_key(pack))) {
        return Some("damaged-index");
    }
    // A lone `.rtp` stops nothing: a push that failed between the two files leaves one.
    let half = view.halves.iter().any(|half| half.rti.is_some() && !look.pins.contains(&half.pack) && !ripe(&pack_key(&half.pack)));
    let temp = look.facts.candidates.keys().any(|key| key.starts_with("tmp:") && !ripe(key));
    if half || temp {
        return Some("arriving");
    }
    (!look.mark.known()).then_some("incomplete")
}

/// The device and time of a present root.
fn named(view: &ViewData, snap: &Id26) -> NamedSync {
    let body = view.roots.iter().find(|root| root.snap == *snap).and_then(|root| match &root.state {
        RootState::Ok(plain) => serde_json::from_slice::<Value>(plain).ok(),
        _ => None,
    });
    let device = body.as_ref().and_then(|body| body.get("device")?.get("label")?.as_str()).unwrap_or_default().to_owned();
    let created_at = body.as_ref().and_then(|body| body.get("createdAt")?.as_f64()).map_or(0, |at| at as u64);
    NamedSync { snap_id: snap.as_str().to_owned(), device, created_at }
}

/// The sync behind a `clock` or `delete-rules` stop.
pub(super) fn named_by(view: &ViewData, stop: Option<&'static str>) -> Option<NamedSync> {
    match stop {
        Some("clock") => view.newest().map(|newest| named(view, &newest.snap)),
        Some("delete-rules") => view
            .roots
            .iter()
            .find(|root| matches!(&root.state, RootState::Ok(plain) if higher_rules(plain)))
            .map(|root| named(view, &root.snap)),
        _ => None,
    }
}

/// The files a due key names, the index first, each with the size it must still have. Only packs,
/// half files and other PCs' temps go here.
pub(super) fn files_of(key: &str, sizes: Sizes) -> Vec<(ObjName, u64)> {
    let files = if let Some(id) = key.strip_prefix("pack:").and_then(Id26::parse) {
        vec![(ObjName::PackIndex(id.clone()), sizes[1]), (ObjName::Pack(id), sizes[0])]
    } else if let Some((owner, id)) = key.strip_prefix("tmp:").and_then(|rest| rest.split_once('-')) {
        match (Tag8::parse(owner), Id26::parse(id)) {
            (Some(owner), Some(id)) => vec![(ObjName::Temp(owner, id), sizes[0])],
            _ => Vec::new(),
        }
    } else {
        Vec::new()
    };
    files.into_iter().filter_map(|(name, size)| size.map(|size| (name, size))).collect()
}

/// Deletes what was due at the first look and is, in this look, still the same unused file. While
/// something a present sync names is missing only whole packs go. A file that cannot go keeps the
/// ones after it: an `.rtp` stays when its `.rti` does.
fn delete_due<O: FileOps>(
    lease: &mut Lease<'_>,
    look: &Look,
    reply: &mut SweepReply,
    removed: &mut Removed<'_, O>,
) -> Result<BTreeSet<String>, SessionCode> {
    let due: Vec<String> = lease.session_mut().gc_parts().due.iter().cloned().collect();
    let gaps = look.mark.gaps.values().any(|count| *count > 0);
    let mut gone = BTreeSet::new();
    for key in due {
        let (Some(candidate), Some(entry)) = (look.facts.candidates.get(&key), look.ages.entries.get(&key)) else {
            continue;
        };
        let used = candidate.whole && look.facts.live_packs.contains(&key);
        if used || entry.sizes != candidate.sizes || (gaps && !candidate.whole) {
            continue;
        }
        let files = files_of(&key, candidate.sizes);
        if files.is_empty() {
            continue;
        }
        lease.checkpoint()?;
        let kind = if key.starts_with("tmp:") {
            "temp"
        } else if candidate.whole {
            "pack"
        } else {
            "half"
        };
        let done = unlink_files(lease.session().sink(), &files, |name, size| {
            reply.freed_bytes += size;
            removed.note("delete", kind, Some(&name.file_name()), size);
        });
        let tally = if key.starts_with("tmp:") {
            &mut reply.temps
        } else if candidate.whole {
            &mut reply.packs
        } else {
            &mut reply.halves
        };
        if done.failed {
            tally.failed += 1;
        } else if done.deleted {
            tally.deleted += 1;
            gone.insert(key);
        }
    }
    Ok(gone)
}

/// The sweep after a verified push: retention over a fresh view, then, when something was due at
/// the start of this Sync, the files over another fresh view. Each step looks, and so writes its
/// losses, before its first unlink.
pub(crate) fn run_sweep<O: FileOps>(lease: &mut Lease<'_>, ops: &O, now: u64) -> Result<SweepReply, SessionCode> {
    lease.checkpoint()?;
    // Old files stay for a PC to remove: the folder is not even listed.
    if lease.session().sink().leaves_old_files_to_pcs() {
        return Ok(SweepReply::stopped("phone"));
    }
    // A loss could not be stored any more, so no file may go.
    if lease.session().writes_stopped() {
        return Ok(SweepReply::stopped("io"));
    }
    let session = lease.session_mut();
    let published = session.published().cloned();
    let recorded = match session.load_base(ops) {
        BaseState::Ok(file)
            if file.base.as_ref().map(|base| base.snap_id.as_str()) == published.as_ref().map(Id26::as_str) =>
        {
            Some(recorded_roots(file))
        }
        _ => None,
    };
    let (Some(head), Some(recorded)) = (published, recorded) else {
        return Ok(SweepReply::stopped("not-verified"));
    };

    // A folder that cannot be read now is the gate row `io`, not a failure of the call. A
    // revoked session stays an error.
    let mut view = match fresh_view(lease) {
        Ok(view) => view,
        Err(SessionCode::Io) => return Ok(SweepReply::stopped("io")),
        Err(code) => return Err(code),
    };
    let mut look = match look_again(lease, ops, &view, now)? {
        Looked::Walked(look) => look,
        Looked::Newer => return Ok(stop_all(lease, "newer", SweepReply::stopped("newer"))),
        Looked::SetUpTwice => return Ok(stop_all(lease, "set-up-twice", SweepReply::stopped("set-up-twice"))),
    };
    let mut reply = SweepReply { logged: true, ..SweepReply::default() };
    let mut removed = {
        let session = lease.session();
        Removed::new(ops, session.store().dir(), session.folder_id().as_str(), BY_SWEEP, now)
    };

    let planned = if lease.session().store().write_failed() {
        Err("io")
    } else {
        retention::plan(&retention_facts(&view, &look, &head, recorded))
    };
    match planned {
        Err(stop) => reply.retention.stop = Some(stop),
        Ok(snaps) => {
            for root in view.roots.iter().filter(|root| snaps.contains(root.snap.as_str())) {
                lease.checkpoint()?;
                let name = ObjName::Root(root.snap.clone());
                match unlink(lease.session().sink(), &name, root.size) {
                    Ok(Deleted::Deleted) => {
                        reply.retention.deleted += 1;
                        reply.freed_bytes += root.size;
                        removed.note("delete", "root", Some(&name.file_name()), root.size);
                        reply.logged = removed.logged();
                    }
                    Ok(Deleted::Absent) => {}
                    Ok(Deleted::SizeChanged) | Err(_) => reply.retention.failed += 1,
                }
            }
        }
    }

    let objects = !lease.session_mut().gc_parts().due.is_empty();
    if objects {
        view = match fresh_view(lease) {
            Ok(view) => view,
            // What retention did stays in the reply.
            Err(SessionCode::Io) => {
                reply.stop = Some("io");
                reply.dead_bytes = *lease.session_mut().gc_parts().dead_bytes;
                return Ok(reply);
            }
            Err(code) => return Err(code),
        };
        look = match look_again(lease, ops, &view, now)? {
            Looked::Walked(look) => look,
            Looked::Newer => return Ok(stop_all(lease, "newer", reply)),
            Looked::SetUpTwice => return Ok(stop_all(lease, "set-up-twice", reply)),
        };
    }
    reply.stop = if lease.session().store().write_failed() { Some("io") } else { gate(&view, &look) };
    let mut gone = BTreeSet::new();
    if objects && reply.stop.is_none() {
        gone = delete_due(lease, &look, &mut reply, &mut removed)?;
        reply.logged = removed.logged();
    }

    for (key, candidate) in &look.facts.candidates {
        if (key.starts_with("pack:") || key.starts_with("tmp:")) && look.ages.entries.contains_key(key) && !gone.contains(key) {
            reply.waiting.count += 1;
            reply.waiting.bytes += candidate.sizes.iter().flatten().sum::<u64>();
        }
    }
    reply.by = named_by(&view, reply.stop);
    reply.gaps = look.gaps(&view);
    reply.dead_bytes = *lease.session_mut().gc_parts().dead_bytes;
    Ok(reply)
}

/// A sweep that met something newer or a second marker: the sweep and the close write nothing more.
/// The page may still write a half-written store back, which writes that store's entry. `reply`
/// holds what retention did; a retention that ran gets no stop.
fn stop_all(lease: &mut Lease<'_>, stop: &'static str, mut reply: SweepReply) -> SweepReply {
    lease.session_mut().stop_writes();
    reply.stop = Some(stop);
    reply
}

/// Cleans the folder after this session's verified push.
#[tauri::command]
pub(crate) async fn sync_folder_sweep(app: AppHandle, token: u64) -> Result<SweepReply, String> {
    use tauri::Manager;

    crate::folder_fs::platform_gate(cfg!(desktop)).map_err(|code| super::SyncCode::from(code).as_str().to_owned())?;
    tauri::async_runtime::spawn_blocking(move || {
        let sessions = app.state::<SessionState>();
        let mut lease = sessions.lease(token)?;
        run_sweep(&mut lease, &crate::durable_write::RealOps, now_ms())
    })
    .await
    .map_err(|_| SessionCode::Io.as_str().to_owned())?
    .map_err(|code| code.as_str().to_owned())
}
