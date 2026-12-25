//! The walk of the tree below the roots, for the delete decisions. It reads the bytes of each
//! tree object and never parses them, so no body the page accepts can be refused.
//!
//! `live` holds every canonical oid that stands as a whole quoted text, which is at least every
//! object any parent names. A **named** oid is one in a place that names an object: a root
//! position, a Ref tuple `["ID",<digits>,<digits>` of a unit body, or a bucket row
//! `,"ID",<digits>]`. A real reference always has one of these spellings, so text cannot hide
//! one. An array in an unknown field of a workspace can imitate a Ref tuple, which only keeps
//! more.
//!
//! The walk hands back what it found however it ended: `live` only grows and `unknown` only turns
//! from false to true while it reads.
//!
//! `unknown` is set when something in use may not be named: a root that is damaged, rejected or
//! newer, a blocked own directory, a tree object that opens nowhere, or a named oid without a
//! good location anywhere except a bucket row or the root's `side` map. Only those two places can
//! name no tree object: they name raw bytes and lists of records, and neither writer puts an oid
//! into such a body. An absent child of a unit body is NOT taken for a leaf, whatever today's
//! writers allow: a later build can give an existing unit type a reference row, and then what
//! the unread child names would look unused.

// The first non-test caller is the next stage, through `look_and_take`.
#![cfg_attr(not(test), allow(dead_code))]

use std::collections::{BTreeMap, HashMap, HashSet, VecDeque};

use serde_json::Value;

use super::WalkEnd;
use crate::sync_folder::envelope::{Class, ObjKeys};
use crate::sync_folder::ids::{Id32, OID_TEXT_LEN};
use crate::sync_folder::pack::{read_object, ReadErr};
use crate::sync_folder::push::{check_root_body, BodyCheck, MAX_CODEC, MAX_FRAME_FMT};
use crate::sync_folder::sink::{Id26, SinkCode, SyncSink};
use crate::sync_folder::view::{good_location, tried_order, BadSet, RootState, RootView, ViewData, FRAME_HEADER_BYTES};

/// A unit body, framed: its references are Ref tuples.
const KIND_PARENT: u8 = 2;
/// A bucket of asset or inlay rows.
const KIND_BUCKET: u8 = 6;

/// What one walk found.
#[derive(Debug)]
pub(super) struct Mark {
    pub(super) live: HashSet<Id32>,
    pub(super) unknown: bool,
    /// Something a later build wrote that only the walk can see.
    pub(super) newer: bool,
    /// Per walked root, how many of the oids it names, bucket rows and sides included, have no
    /// good location.
    pub(super) gaps: BTreeMap<Id26, u64>,
    pub(super) end: WalkEnd,
}

impl Mark {
    /// Everything in use was named.
    pub(super) fn known(&self) -> bool {
        self.end == WalkEnd::Whole && !self.unknown
    }
}

/// A named oid and whether it stands at a place that cannot name a tree object.
type Named = (Id32, bool);

/// Why a unit frame cannot be scanned.
enum Frame {
    Damaged,
    Newer,
}

/// The payload of a unit frame behind its header. Only the header is checked: the object was
/// authenticated under its content id.
fn frame_body(plain: &[u8]) -> Result<&[u8], Frame> {
    if plain.len() < FRAME_HEADER_BYTES || plain[..4] != *b"RSAL" || plain[4] == 0 {
        return Err(Frame::Damaged);
    }
    if u64::from(plain[4]) > MAX_FRAME_FMT || u64::from(plain[6]) > MAX_CODEC || plain[7] != 0 {
        return Err(Frame::Newer);
    }
    Ok(&plain[FRAME_HEADER_BYTES..])
}

/// The oid of a `"<52 characters>"` that starts at `at`.
fn quoted_oid(body: &[u8], at: usize) -> Option<Id32> {
    if body.get(at) != Some(&b'"') || body.get(at + 1 + OID_TEXT_LEN) != Some(&b'"') {
        return None;
    }
    let text = body.get(at + 1..at + 1 + OID_TEXT_LEN)?;
    Id32::parse(std::str::from_utf8(text).ok()?)
}

/// Where a `,<digits>` that starts at `at` ends.
fn comma_number(body: &[u8], at: usize) -> Option<usize> {
    if body.get(at) != Some(&b',') {
        return None;
    }
    let digits = body.get(at + 1..)?.iter().take_while(|byte| byte.is_ascii_digit()).count();
    (digits > 0).then_some(at + 1 + digits)
}

/// Whether the oid at `at`, whose closing quote ends before `after`, stands in a naming place of
/// a body of this kind.
fn is_named(kind: u8, body: &[u8], at: usize, after: usize) -> bool {
    let before = at.checked_sub(1).and_then(|i| body.get(i));
    if kind == KIND_PARENT {
        before == Some(&b'[')
            && comma_number(body, after)
                .and_then(|end| comma_number(body, end))
                .is_some_and(|end| matches!(body.get(end), Some(b',' | b']')))
    } else {
        before == Some(&b',') && comma_number(body, after).is_some_and(|end| body.get(end) == Some(&b']'))
    }
}

/// The positions a root body of format v1 names, `None` when one of them is no oid.
fn root_positions(plain: &[u8]) -> Option<Vec<Named>> {
    let body: Value = serde_json::from_slice(plain).ok()?;
    let oid = |value: &Value| value.as_str().and_then(Id32::parse);
    let mut out: Vec<Named> = vec![(oid(body.get("manifest")?.get("oid")?)?, false)];
    for list in ["assets", "inlays"] {
        for item in body.get(list)?.as_array()? {
            out.push((oid(item)?, false));
        }
    }
    let omitted = body.get("omitted")?.get("list")?;
    if !omitted.is_null() {
        out.push((oid(omitted)?, false));
    }
    for item in body.get("side")?.as_object()?.values() {
        out.push((oid(item)?, true));
    }
    Some(out)
}

struct Walk<'a> {
    view: &'a ViewData,
    bad: &'a mut BadSet,
    live: HashSet<Id32>,
    unknown: bool,
    newer: bool,
    /// Every oid of `live` once, in the order found.
    queue: VecDeque<Id32>,
    /// The named oids of each tree object read.
    children: HashMap<Id32, Vec<Named>>,
}

impl Walk<'_> {
    fn has_good_location(&self, oid: &Id32) -> bool {
        self.view.locations.get(oid).is_some_and(|locs| locs.iter().any(|loc| good_location(loc, oid, self.bad)))
    }

    fn found(&mut self, oid: Id32) {
        if self.live.insert(oid) {
            self.queue.push_back(oid);
        }
    }

    fn name(&mut self, (oid, exempt): Named) {
        if !exempt && !self.has_good_location(&oid) {
            self.unknown = true;
        }
    }

    fn scan(&mut self, oid: Id32, kind: u8, plain: &[u8]) {
        let body = if kind == KIND_PARENT {
            match frame_body(plain) {
                Ok(body) => body,
                Err(fault) => {
                    self.unknown = true;
                    self.newer |= matches!(fault, Frame::Newer);
                    return;
                }
            }
        } else {
            plain
        };
        let mut named = Vec::new();
        for at in 0..body.len() {
            let Some(child) = quoted_oid(body, at) else {
                continue;
            };
            self.found(child);
            if is_named(kind, body, at, at + OID_TEXT_LEN + 2) {
                let child = (child, kind == KIND_BUCKET);
                self.name(child);
                named.push(child);
            }
        }
        self.children.insert(oid, named);
    }

    /// The plaintext of a tree object from the first location that opens, `None` when none does.
    fn read<S: SyncSink>(&mut self, sink: &S, keys: &ObjKeys, oid: &Id32, revoked: &dyn Fn() -> bool) -> Result<Option<Vec<u8>>, WalkEnd> {
        let view = self.view;
        let Some(locs) = view.locations.get(oid) else {
            return Ok(None);
        };
        for loc in tried_order(locs, oid, self.bad) {
            if revoked() {
                return Err(WalkEnd::Reload);
            }
            match read_object(sink, keys, &loc.pack, &loc.entry) {
                Ok(verified) => return Ok(Some(verified.into_vec())),
                Err(ReadErr::Env(e)) if e.class == Class::Newer => self.newer = true,
                Err(ReadErr::Env(_)) => {
                    self.bad.add(&loc.pack, *oid);
                }
                Err(ReadErr::Sink(e)) => match e.code() {
                    SinkCode::NotFound => return Err(WalkEnd::Vanished),
                    SinkCode::PastEof => {
                        self.bad.add(&loc.pack, *oid);
                    }
                    _ => return Err(WalkEnd::Io),
                },
            }
        }
        Ok(None)
    }

    /// Reads the tree objects one by one, so a failed read keeps what was read before it.
    fn run<S: SyncSink>(&mut self, sink: &S, keys: &ObjKeys, revoked: &dyn Fn() -> bool) -> WalkEnd {
        while let Some(oid) = self.queue.pop_front() {
            let view = self.view;
            // An absent object has no kind; the place that names it has judged it already.
            let Some(kind) = view.locations.get(&oid).and_then(|locs| locs.first()).map(|loc| loc.entry.kind) else {
                continue;
            };
            match kind {
                KIND_PARENT | KIND_BUCKET => {}
                1 | 3 | 4 | 5 | 7 => continue,
                _ => {
                    self.unknown = true;
                    self.newer = true;
                    continue;
                }
            }
            match self.read(sink, keys, &oid, revoked) {
                Ok(Some(plain)) => self.scan(oid, kind, &plain),
                Ok(None) => self.unknown = true,
                Err(end) => return end,
            }
        }
        WalkEnd::Whole
    }

    fn gaps_below(&self, positions: &[Named]) -> u64 {
        let mut seen: HashSet<Id32> = HashSet::new();
        let mut stack: Vec<Id32> = positions.iter().map(|(oid, _)| *oid).collect();
        let mut gaps = 0;
        while let Some(oid) = stack.pop() {
            if !seen.insert(oid) {
                continue;
            }
            if !self.has_good_location(&oid) {
                gaps += 1;
            }
            if let Some(named) = self.children.get(&oid) {
                stack.extend(named.iter().map(|(child, _)| *child));
            }
        }
        gaps
    }
}

/// Walks the tree below `roots`, the root bodies first: they are in memory, so no read stands
/// before what they name. Every location found failing is added to `bad`.
pub(super) fn mark<S: SyncSink>(
    sink: &S,
    keys: &ObjKeys,
    view: &ViewData,
    bad: &mut BadSet,
    roots: &[RootView],
    revoked: &dyn Fn() -> bool,
) -> Mark {
    let mut walk = Walk {
        view,
        bad,
        live: HashSet::new(),
        unknown: !view.blocked.is_empty(),
        newer: false,
        queue: VecDeque::new(),
        children: HashMap::new(),
    };
    let mut walked: Vec<(Id26, Vec<Named>)> = Vec::new();
    for root in roots {
        let mut positions = None;
        match &root.state {
            RootState::Ok(plain) => {
                if check_root_body(plain, None) == BodyCheck::Newer {
                    walk.newer = true;
                } else if !view.rejected.contains(&root.snap) {
                    positions = root_positions(plain);
                }
            }
            RootState::Newer(_) => walk.newer = true,
            RootState::Damaged(_) => {}
        }
        let Some(positions) = positions else {
            walk.unknown = true;
            walked.push((root.snap.clone(), Vec::new()));
            continue;
        };
        for &named in &positions {
            walk.found(named.0);
            walk.name(named);
        }
        walked.push((root.snap.clone(), positions));
    }
    let end = walk.run(sink, keys, revoked);
    let gaps: BTreeMap<Id26, u64> = walked.into_iter().map(|(snap, positions)| (snap, walk.gaps_below(&positions))).collect();
    Mark { live: walk.live, unknown: walk.unknown, newer: walk.newer, gaps, end }
}
