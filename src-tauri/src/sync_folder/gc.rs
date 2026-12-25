//! What the sync folder's clean-up knows about unused files (#410). An **age** is a claim that
//! this PC has seen a file unused since `firstSeen` and found it so for `GRACE_MS` at `ripeAt`.
//! Two kinds of evidence touch it:
//!
//! - Evidence **against** a delete is always used. `take` removes ages after every walk, also
//!   one that ended early, lagged or was timed by a wrong clock, and it asks nobody.
//! - Evidence **for** a delete is used only when `may_count` answers `Count`: `give` adds ages
//!   once a Sync, after `take`, and nothing else creates an entry, sets `ripeAt` or moves
//!   `lastCount`.
//!
//! So a wrong take costs that entry `GRACE_MS` and `SETTLE_MS`, while a take that was left out
//! deletes data. The functions work on plain values: no view, sink, session or record type goes
//! into them. The ages live in the record's free `gc` map, as `{firstSeen, ripeAt?, sizes}` under
//! keys that hold a colon, beside one `lastCount` number, the time of the last counting Sync.

// The first non-test caller is the next stage: `recover`, retention and the sweep.
#![cfg_attr(not(test), allow(dead_code))]

use std::collections::{BTreeMap, BTreeSet};

use serde_json::{Map, Value};

mod mark;

#[cfg(test)]
mod tests_age_seq;
#[cfg(test)]
mod tests_mark;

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
    /// A complete pack pair. A walk that shows one of its oids in use, or cannot name everything
    /// in use, takes its age; a half file, temp, stray or damaged file does not depend on that.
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
    let before = ages.entries.len();
    ages.entries.retain(|key, entry| {
        let Some(candidate) = facts.candidates.get(key) else {
            return false;
        };
        let same = candidate.sizes == entry.sizes && entry.first_seen <= now && entry.ripe_at.map_or(true, |at| at <= now);
        let used = candidate.whole && (facts.unknown || facts.live_packs.contains(key));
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
