//! The fresh view of the sync folder (#410) and the reads and checks built on it.
//!
//! - `build_view` lists the folder anew on every call, classifies each pack id with
//!   `classify_pair` and opens every root. A `Pair::Short` is a file still arriving: it is
//!   neither a location nor damaged. A complete pair adds one `Location` per entry, so an
//!   oid keeps every complete location it has. Every half pair, temp, stray, blocked
//!   directory, file that vanished between the listing and its read, and authenticated root
//!   whose body the page refuses is kept in the view too; the page's reply does not carry
//!   them. The first view of a run reads the indexes of the record's own pending packs from
//!   disk, never from memory.
//! - `ViewCache` keeps the indexes read so far in memory, keyed by (packId, `.rti` size,
//!   `.rtp` size). An entry is dropped as soon as either file leaves the listing or changes
//!   size, so a pack the folder no longer holds is never offered from memory.
//! - `read_objects` tries every location of an oid, the ones in `bad` last, and records each
//!   location whose bytes fail to open in `bad`. `need` is the dedupe of a push: an oid is
//!   present only in R or in the push's own pending packs, at a complete location of exact
//!   size that is not in `bad`.
//! - `seen` and `bad` are device state of the base record; this module defines their shape
//!   (`{"rts:<snapId>"|"rti:<packId>": {firstSeen, sightings}}` and `{"<packId>":
//!   ["<oid>"]}`) and nothing else reads it. `bad` is bounded: past `BAD_PLACES_CAP` single
//!   places, every pack with an entry is held as wholly bad, written `["*"]`.
//!
//! Format code reaches storage only through `SyncSink`. Every error is a static code; a
//! reload that revokes the session ends a call at its next object boundary.

// The page-facing callers come with the push stages.
#![cfg_attr(not(test), allow(dead_code))]

use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::sync::atomic::Ordering;

use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use ring::aead::{Aad, LessSafeKey, Nonce, UnboundKey, AES_256_GCM};
use serde::Serialize;
use serde_json::{json, Map, Value};
use tauri::AppHandle;
use zeroize::Zeroizing;

use super::envelope::{
    body_len, check_chunk_size, chunk_count, chunk_nonce, open_in_pack, open_self, pack_chunk_span, parse_header, Class, Entry, EnvErr,
    Header, ObjKeys, HEADER_LEN, KIND_ROOT, SALT_LEN,
};
use super::gc::adopt_view;
use super::ids::{root_id32, Id32, OidHasher, ID32_LEN};
use super::keys::hkdf32;
use super::pack::{classify_pair, read_object, PackIndex, Pair, ReadErr};
use super::push::{check_root_body, BodyCheck};
use super::session::{Lease, SessionCode, SessionState};
use super::sink::{Id26, ObjName, OwnDir, SinkCode, SinkError, StrayRef, SyncSink, READ_RANGE_CAP};
use super::stage::StageErr;
use crate::durable_write::FileOps;

/// The largest plaintext `read_objects` returns for one object.
pub(crate) const READ_OBJECT_CAP: u64 = 64 * 1024 * 1024;
/// The plaintext bytes after which `read_objects` defers the rest of a request.
pub(crate) const READ_REPLY_CAP: u64 = 64 * 1024 * 1024;
/// The most oids one `read_objects` or `need` request carries.
pub(crate) const MAX_REQUEST_OIDS: usize = 1 << 16;
/// The request header that carries the session token next to a raw body.
pub(crate) const TOKEN_HEADER: &str = "x-risu-token";
/// The widest gap between two wanted objects of one pack that a coalesced range reads through.
pub(crate) const RANGE_GAP: u64 = 1 << 20;
/// The most bytes one coalesced range covers; an object longer than this is read alone.
pub(crate) const RANGE_MAX: u64 = 16 << 20;
/// The plaintext bytes `leaf_head` answers per object: the frame header the page checks.
pub(crate) const FRAME_HEADER_BYTES: usize = 16;

pub(crate) const STATUS_OK: u8 = 0;
pub(crate) const STATUS_MISSING: u8 = 1;
pub(crate) const STATUS_DAMAGED: u8 = 2;
pub(crate) const STATUS_DEFERRED: u8 = 3;
pub(crate) const STATUS_TOO_LARGE: u8 = 4;

fn read_all<S: SyncSink>(sink: &S, name: &ObjName, len: u64) -> Result<Vec<u8>, SinkError> {
    let mut out = Vec::with_capacity(len.min(READ_RANGE_CAP) as usize);
    let mut at = 0u64;
    while at < len {
        let take = (len - at).min(READ_RANGE_CAP);
        out.extend_from_slice(&sink.read_range(name, at, take)?);
        at += take;
    }
    Ok(out)
}

// ---------------------------------------------------------------- bad and seen

/// The most single places `BadSet` names before it holds whole packs instead.
pub(super) const BAD_PLACES_CAP: usize = 2048;
/// The entry of a wholly bad pack in the record; it is no oid text.
const WHOLLY_BAD: &str = "*";

/// What is known to fail in one pack.
#[derive(Clone, Debug, PartialEq, Eq)]
enum Places {
    Single(HashSet<Id32>),
    /// Every place of the pack.
    Whole,
}

/// The locations this PC found failing to open: pack by pack, the oids that failed there, or the
/// whole pack. Nothing is forgotten to stay small: past the bound, more is called bad. A push
/// then uploads it again, a read tries it last, and a walk counts it as missing, so deletes wait.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub(crate) struct BadSet(BTreeMap<Id26, Places>);

impl BadSet {
    pub(crate) fn contains(&self, pack: &Id26, oid: &Id32) -> bool {
        match self.0.get(pack) {
            Some(Places::Single(oids)) => oids.contains(oid),
            Some(Places::Whole) => true,
            None => false,
        }
    }

    fn singles(&self) -> usize {
        self.0
            .values()
            .map(|places| match places {
                Places::Single(oids) => oids.len(),
                Places::Whole => 0,
            })
            .sum()
    }

    /// Whether the location is new to the set. The add that passes the bound turns every pack
    /// with an entry into a wholly bad one, and the count of single places starts again.
    pub(crate) fn add(&mut self, pack: &Id26, oid: Id32) -> bool {
        let new = match self.0.entry(pack.clone()).or_insert_with(|| Places::Single(HashSet::new())) {
            Places::Single(oids) => oids.insert(oid),
            Places::Whole => false,
        };
        if new && self.singles() > BAD_PLACES_CAP {
            for places in self.0.values_mut() {
                *places = Places::Whole;
            }
        }
        new
    }

    /// The outcome of a Check of one pack: `good` read well and `failed` did not. `every` says
    /// that each place of the pack's index was among them, which alone lifts a whole-pack mark:
    /// a place that was not checked keeps what it had.
    pub(crate) fn checked(&mut self, pack: &Id26, good: &[Id32], failed: &[Id32], every: bool) {
        let empty = match self.0.get_mut(pack) {
            Some(Places::Whole) => every,
            Some(Places::Single(oids)) => {
                for oid in good {
                    oids.remove(oid);
                }
                oids.is_empty()
            }
            None => false,
        };
        if empty {
            self.0.remove(pack);
        }
        for oid in failed {
            self.add(pack, *oid);
        }
    }

    pub(crate) fn is_empty(&self) -> bool {
        self.0.is_empty()
    }

    /// Drops every pack for which `listed` answers false.
    pub(crate) fn prune(&mut self, listed: impl Fn(&Id26) -> bool) {
        self.0.retain(|pack, _| listed(pack));
    }

    /// Reads the record's map as it stands: a record with more single places than the bound
    /// keeps them, and the next add applies the bound.
    pub(crate) fn from_map(map: &Map<String, Value>) -> BadSet {
        let mut out = BadSet::default();
        for (pack, listed) in map {
            let (Some(pack), Some(listed)) = (Id26::parse(pack), listed.as_array()) else {
                continue;
            };
            if listed.iter().any(|place| place.as_str() == Some(WHOLLY_BAD)) {
                out.0.insert(pack, Places::Whole);
                continue;
            }
            let oids: HashSet<Id32> = listed.iter().filter_map(Value::as_str).filter_map(Id32::parse).collect();
            if !oids.is_empty() {
                out.0.insert(pack, Places::Single(oids));
            }
        }
        out
    }

    pub(crate) fn to_map(&self) -> Map<String, Value> {
        let mut out = Map::new();
        for (pack, places) in &self.0 {
            let texts: Vec<String> = match places {
                Places::Single(oids) => {
                    let mut texts: Vec<String> = oids.iter().map(|oid| oid.to_text()).collect();
                    texts.sort_unstable();
                    texts
                }
                Places::Whole => vec![WHOLLY_BAD.to_owned()],
            };
            out.insert(pack.as_str().to_owned(), json!(texts));
        }
        out
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct SeenEntry {
    first_seen: u64,
    sightings: u64,
}

/// How long a damaged root or index has been seen: the "still arriving" label and the
/// cleanup offer read it, nothing else.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub(crate) struct SeenMap(BTreeMap<String, SeenEntry>);

impl SeenMap {
    pub(crate) fn from_map(map: &Map<String, Value>) -> SeenMap {
        let mut out = SeenMap::default();
        for (key, value) in map {
            let first = value.get("firstSeen").and_then(Value::as_u64);
            let count = value.get("sightings").and_then(Value::as_u64);
            if let (Some(first_seen), Some(sightings)) = (first, count) {
                out.0.insert(key.clone(), SeenEntry { first_seen, sightings });
            }
        }
        out
    }

    pub(crate) fn to_map(&self) -> Map<String, Value> {
        self.0
            .iter()
            .map(|(key, e)| (key.clone(), json!({ "firstSeen": e.first_seen, "sightings": e.sightings })))
            .collect()
    }

    pub(crate) fn sightings(&self, key: &str) -> Option<u64> {
        self.0.get(key).map(|e| e.sightings)
    }

    /// When the damaged file was first seen, in ms.
    pub(crate) fn first_seen(&self, key: &str) -> Option<u64> {
        self.0.get(key).map(|e| e.first_seen)
    }

    pub(crate) fn is_empty(&self) -> bool {
        self.0.is_empty()
    }

    /// Entries of files that are no longer damaged go; a damaged file new to the map, or one
    /// whose entry is from a time still to come, is first seen `now`; `count` adds one sighting
    /// to each that stays.
    fn update(&mut self, damaged: &BTreeSet<String>, now: u64, count: bool) {
        self.0.retain(|key, _| damaged.contains(key));
        for key in damaged {
            match self.0.get_mut(key) {
                Some(entry) if entry.first_seen <= now => {
                    if count {
                        entry.sightings = entry.sightings.saturating_add(1);
                    }
                }
                _ => {
                    self.0.insert(key.clone(), SeenEntry { first_seen: now, sightings: 1 });
                }
            }
        }
    }
}

pub(crate) fn root_seen_key(snap: &Id26) -> String {
    format!("rts:{}", snap.as_str())
}

pub(crate) fn index_seen_key(pack: &Id26) -> String {
    format!("rti:{}", pack.as_str())
}

// ---------------------------------------------------------------- the view

/// How one root file read.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum RootState {
    /// Authenticated under the id its name implies: the plaintext, unparsed.
    Ok(Vec<u8>),
    /// Short, over-long, or failing authentication or the id check.
    Damaged(&'static str),
    /// A header or envelope a later version writes.
    Newer(&'static str),
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct RootView {
    pub(crate) snap: Id26,
    pub(crate) size: u64,
    pub(crate) state: RootState,
}

/// One complete place an oid can be read from.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Location {
    pub(crate) pack: Id26,
    pub(crate) entry: Entry,
    /// The `.rtp` size the listing gave.
    pub(crate) rtp_size: u64,
    /// The size the sealed index says the pack has.
    pub(crate) pack_len: u64,
}

/// A pack id that is not a pair to read: one file alone, sizes that disagree or a short index.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct HalfPair {
    pub(crate) pack: Id26,
    pub(crate) rtp: Option<u64>,
    pub(crate) rti: Option<u64>,
}

/// The present ok root with the latest `createdAt`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Newest {
    pub(crate) snap: Id26,
    pub(crate) device: String,
    pub(crate) created_at: u64,
}

#[derive(Clone, Debug, Default)]
pub(crate) struct ViewData {
    pub(crate) roots: Vec<RootView>,
    pub(crate) locations: HashMap<Id32, Vec<Location>>,
    pub(crate) damaged_indexes: Vec<(Id26, &'static str)>,
    pub(crate) newer_indexes: Vec<(Id26, &'static str)>,
    /// Indexes still arriving: not complete, not damaged.
    pub(crate) short_indexes: Vec<Id26>,
    pub(crate) complete_packs: usize,
    /// Every pack id with an `.rtp` in the listing.
    pub(crate) listed_packs: BTreeSet<Id26>,
    pub(crate) blocked: Vec<OwnDir>,
    /// Stray copies of the marker in the folder's top level.
    pub(crate) marker_copies: usize,
    pub(crate) halves: Vec<HalfPair>,
    pub(crate) temps: Vec<(ObjName, u64)>,
    /// Entries of own directories that match no name pattern.
    pub(crate) strays: Vec<StrayRef>,
    /// Roots and indexes that were listed and gone at the read.
    pub(crate) vanished: Vec<ObjName>,
    /// Authenticated roots whose body the page refuses as damaged. Their `state` stays `Ok`.
    pub(crate) rejected: Vec<Id26>,
    /// The listed (`.rtp`, `.rti`) sizes of every pack id, whatever its class.
    pub(crate) pairs: BTreeMap<Id26, (Option<u64>, Option<u64>)>,
}

impl ViewData {
    /// Any newer root or index, or an authenticated root whose body a later version wrote:
    /// every write stops.
    pub(crate) fn newer(&self) -> bool {
        !self.newer_indexes.is_empty()
            || self.roots.iter().any(|r| match &r.state {
                RootState::Newer(_) => true,
                RootState::Ok(plain) => check_root_body(plain, None) == BodyCheck::Newer,
                RootState::Damaged(_) => false,
            })
    }

    /// The ok root written last, with its device. A rejected body names no time to trust.
    pub(crate) fn newest(&self) -> Option<Newest> {
        self.roots
            .iter()
            .filter(|root| !self.rejected.contains(&root.snap))
            .filter_map(|root| {
                let RootState::Ok(plain) = &root.state else {
                    return None;
                };
                let body: Value = serde_json::from_slice(plain).ok()?;
                let created_at = body.get("createdAt")?.as_f64()? as u64;
                let device = body.get("device")?.get("label")?.as_str()?.to_owned();
                Some(Newest { snap: root.snap.clone(), device, created_at })
            })
            .max_by_key(|newest| newest.created_at)
    }

    /// The `seen` keys of every damaged or rejected root and every damaged index.
    fn damaged_keys(&self) -> BTreeSet<String> {
        let roots = self.roots.iter().filter(|r| matches!(r.state, RootState::Damaged(_))).map(|r| root_seen_key(&r.snap));
        let rejected = self.rejected.iter().map(root_seen_key);
        let indexes = self.damaged_indexes.iter().map(|(pack, _)| index_seen_key(pack));
        roots.chain(rejected).chain(indexes).collect()
    }
}

struct CachedPack {
    rtp: u64,
    rti: u64,
    index: PackIndex,
}

/// The pack indexes read so far. Keys are (packId, `.rti` size, `.rtp` size); the cache
/// serves a pack only while the listing still shows both files at those sizes.
#[derive(Default)]
pub(crate) struct ViewCache {
    folder: Option<Id26>,
    packs: BTreeMap<Id26, CachedPack>,
}

impl ViewCache {
    fn bind(&mut self, folder: &Id26) {
        if self.folder.as_ref() != Some(folder) {
            self.packs.clear();
            self.folder = Some(folder.clone());
        }
    }

    /// Drops what is remembered of these packs, so the next view reads their indexes from disk.
    fn forget(&mut self, packs: &BTreeSet<Id26>) {
        self.packs.retain(|id, _| !packs.contains(id));
    }

    #[cfg(test)]
    pub(crate) fn len(&self) -> usize {
        self.packs.len()
    }
}

fn state_of(err: EnvErr) -> RootState {
    match err.class {
        Class::Newer => RootState::Newer(err.row),
        Class::Damaged | Class::Short => RootState::Damaged(err.row),
    }
}

/// Reads and opens one root. A file that vanished mid-read is `None`.
pub(super) fn open_root<S: SyncSink>(
    sink: &S,
    keys: &ObjKeys,
    snap: &Id26,
    size: u64,
) -> Result<Option<RootState>, SinkError> {
    let name = ObjName::Root(snap.clone());
    let read = |len: u64| match read_all(sink, &name, len) {
        Ok(bytes) => Ok(Ok(bytes)),
        Err(e) if e.code() == SinkCode::NotFound => Ok(Err(None)),
        Err(e) if e.code() == SinkCode::PastEof => Ok(Err(Some(RootState::Damaged("length")))),
        Err(e) => Err(e),
    };
    let head = match read(size.min(HEADER_LEN as u64))? {
        Ok(head) => head,
        Err(gone) => return Ok(gone),
    };
    let header = match parse_header(&head, KIND_ROOT) {
        Ok(header) => header,
        Err(e) => return Ok(Some(state_of(e))),
    };
    let total = HEADER_LEN as u64 + body_len(header.plain_len, header.chunk_size);
    if size != total {
        return Ok(Some(RootState::Damaged("length")));
    }
    let bytes = match read(total)? {
        Ok(bytes) => bytes,
        Err(gone) => return Ok(gone),
    };
    Ok(Some(match open_self(keys, KIND_ROOT, &root_id32(keys.id, snap), &bytes) {
        Ok(plain) => RootState::Ok(plain.into_vec()),
        Err(e) => state_of(e),
    }))
}

/// Lists the folder anew and builds the view. `revoked` is polled at every pack and root;
/// a revoked session answers `session-gone`.
pub(crate) fn build_view<S: SyncSink>(
    sink: &S,
    keys: &ObjKeys,
    cache: &mut ViewCache,
    folder: &Id26,
    revoked: &dyn Fn() -> bool,
) -> Result<ViewData, SessionCode> {
    let listing = sink.list().map_err(|_| SessionCode::Io)?;
    cache.bind(folder);
    let mut packs: BTreeMap<Id26, (Option<u64>, Option<u64>)> = BTreeMap::new();
    let mut roots: Vec<(Id26, u64)> = Vec::new();
    let mut temps: Vec<(ObjName, u64)> = Vec::new();
    for (name, size) in &listing.valid {
        match name {
            ObjName::Pack(id) => packs.entry(id.clone()).or_default().0 = Some(*size),
            ObjName::PackIndex(id) => packs.entry(id.clone()).or_default().1 = Some(*size),
            ObjName::Root(id) => roots.push((id.clone(), *size)),
            ObjName::Temp(..) => temps.push((name.clone(), *size)),
            _ => {}
        }
    }
    // An entry stays only while both of its files are listed at the sizes it was read at.
    cache.packs.retain(|id, cached| packs.get(id) == Some(&(Some(cached.rtp), Some(cached.rti))));
    let mut view = ViewData {
        blocked: listing.blocked.clone(),
        marker_copies: listing.marker_copies.len(),
        temps,
        strays: listing.strays.clone(),
        ..ViewData::default()
    };
    for (id, (rtp, rti)) in &packs {
        if revoked() {
            return Err(SessionCode::SessionGone);
        }
        if rtp.is_some() {
            view.listed_packs.insert(id.clone());
        }
        let (Some(rtp_size), Some(rti_size)) = (*rtp, *rti) else {
            view.halves.push(HalfPair { pack: id.clone(), rtp: *rtp, rti: *rti });
            continue;
        };
        if !cache.packs.contains_key(id) {
            match classify_pair(sink, keys, id, *rtp, *rti).map_err(|_| SessionCode::Io)? {
                Pair::Complete(index) => {
                    cache.packs.insert(id.clone(), CachedPack { rtp: rtp_size, rti: rti_size, index });
                }
                Pair::Short => {
                    view.short_indexes.push(id.clone());
                    view.halves.push(HalfPair { pack: id.clone(), rtp: *rtp, rti: *rti });
                }
                Pair::Damaged(row) => view.damaged_indexes.push((id.clone(), row)),
                Pair::Newer(row) => view.newer_indexes.push((id.clone(), row)),
                Pair::Absent => view.halves.push(HalfPair { pack: id.clone(), rtp: *rtp, rti: *rti }),
                Pair::Vanished => view.vanished.push(ObjName::PackIndex(id.clone())),
                Pair::Invisible => {}
            }
        }
        if let Some(cached) = cache.packs.get(id) {
            view.complete_packs += 1;
            for entry in &cached.index.entries {
                view.locations.entry(entry.oid).or_default().push(Location {
                    pack: id.clone(),
                    entry: *entry,
                    rtp_size,
                    pack_len: cached.index.pack_len,
                });
            }
        }
    }
    for (snap, size) in roots {
        if revoked() {
            return Err(SessionCode::SessionGone);
        }
        let Some(state) = open_root(sink, keys, &snap, size).map_err(|_| SessionCode::Io)? else {
            view.vanished.push(ObjName::Root(snap));
            continue;
        };
        if matches!(&state, RootState::Ok(plain) if check_root_body(plain, Some((&snap, folder))) == BodyCheck::Rejected) {
            view.rejected.push(snap.clone());
        }
        view.roots.push(RootView { snap, size, state });
    }
    view.pairs = packs;
    Ok(view)
}

// ---------------------------------------------------------------- per-run state

/// The view a run took and the `bad` and `seen` state it carries.
#[derive(Default)]
pub(crate) struct RunView {
    data: Option<ViewData>,
    bad: BadSet,
    seen: SeenMap,
    loaded: bool,
    counted: bool,
}

impl RunView {
    pub(crate) fn loaded(&self) -> bool {
        self.loaded
    }

    pub(crate) fn load(&mut self, bad: BadSet, seen: SeenMap) {
        self.bad = bad;
        self.seen = seen;
        self.loaded = true;
    }

    pub(crate) fn bad(&self) -> &BadSet {
        &self.bad
    }

    pub(crate) fn seen(&self) -> &SeenMap {
        &self.seen
    }

    /// Takes over the `bad` set a verify extended.
    pub(crate) fn replace_bad(&mut self, bad: BadSet) {
        self.bad = bad;
    }

    pub(crate) fn data(&self) -> Option<&ViewData> {
        self.data.as_ref()
    }

    /// The view and the `bad` set together, the second writable. `None` before a view.
    pub(crate) fn split(&mut self) -> Option<(&ViewData, &mut BadSet)> {
        let RunView { data, bad, .. } = self;
        data.as_ref().map(|data| (data, bad))
    }

    /// Whether the view this run took holds a newer root or index.
    pub(crate) fn newer(&self) -> bool {
        self.data.as_ref().is_some_and(ViewData::newer)
    }

    /// Whether this run has taken a view.
    pub(crate) fn viewed(&self) -> bool {
        self.counted
    }

    /// Takes a view: `bad` loses the packs that left the listing and `seen` follows the
    /// damaged files. Only the first view of a run counts a sighting.
    pub(crate) fn adopt(&mut self, data: ViewData, now_ms: u64) {
        self.bad.prune(|pack| data.listed_packs.contains(pack));
        self.seen.update(&data.damaged_keys(), now_ms, !self.counted);
        self.counted = true;
        self.data = Some(data);
    }
}

// ---------------------------------------------------------------- need

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct NeedItem {
    pub(crate) oid: Id32,
    /// Whether the page's walk of R reached the oid.
    pub(crate) in_r: bool,
}

pub(crate) fn good_location(loc: &Location, oid: &Id32, bad: &BadSet) -> bool {
    loc.rtp_size == loc.pack_len && !bad.contains(&loc.pack, oid)
}

/// Per item, whether it must be uploaded. Present means: in R with a complete location of
/// exact size not in `bad`, or at such a location in one of the push's own pending packs.
pub(crate) fn need(view: &ViewData, bad: &BadSet, pending: &BTreeSet<Id26>, items: &[NeedItem]) -> Vec<bool> {
    items
        .iter()
        .map(|item| {
            let present = view.locations.get(&item.oid).is_some_and(|locs| {
                (item.in_r && locs.iter().any(|loc| good_location(loc, &item.oid, bad)))
                    || locs.iter().any(|loc| pending.contains(&loc.pack) && good_location(loc, &item.oid, bad))
            });
            !present
        })
        .collect()
}

// ---------------------------------------------------------------- read_objects

#[derive(Debug, PartialEq, Eq)]
pub(crate) enum ObjRead {
    Ok { oid: Id32, kind: u8, plain: Vec<u8> },
    /// No complete location.
    Missing(Id32),
    /// Every location failed to open.
    Damaged(Id32),
    /// Left for another request: the reply is full.
    Deferred(Id32),
    /// Above `READ_OBJECT_CAP`; not read.
    TooLarge(Id32),
}

/// Reads each oid from its locations: the ones not in `bad` first, then those in `bad`. A
/// location whose bytes fail to open is added to `bad`; a pack that vanished is skipped.
pub(crate) fn read_objects<S: SyncSink>(
    sink: &S,
    keys: &ObjKeys,
    view: &ViewData,
    bad: &mut BadSet,
    oids: &[Id32],
    revoked: &dyn Fn() -> bool,
) -> Result<Vec<ObjRead>, SessionCode> {
    read_objects_within(sink, keys, view, bad, oids, READ_REPLY_CAP, revoked)
}

/// One object's place in a pack, for the range planner.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Span {
    pub(crate) pack: Id26,
    pub(crate) offset: u64,
    pub(crate) len: u64,
}

/// One read of a pack and the spans it serves, as indexes into the planner's input.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct RangePlan {
    pub(crate) pack: Id26,
    pub(crate) start: u64,
    pub(crate) end: u64,
    pub(crate) members: Vec<usize>,
}

/// Groups spans by pack, sorts them by offset and merges neighbours into ranges: a gap of at
/// most `RANGE_GAP` is read through, a range never grows past `RANGE_MAX`, and an object
/// longer than `RANGE_MAX` is a range of its own.
pub(crate) fn plan_ranges(spans: &[Span]) -> Vec<RangePlan> {
    let mut order: Vec<usize> = (0..spans.len()).collect();
    order.sort_by(|a, b| (&spans[*a].pack, spans[*a].offset, *a).cmp(&(&spans[*b].pack, spans[*b].offset, *b)));
    let mut out: Vec<RangePlan> = Vec::new();
    for index in order {
        let span = &spans[index];
        let end = span.offset.saturating_add(span.len);
        if let Some(current) = out.last_mut() {
            let reach = current.end.max(end);
            if current.pack == span.pack && span.offset <= current.end.saturating_add(RANGE_GAP) && reach - current.start <= RANGE_MAX {
                current.end = reach;
                current.members.push(index);
                continue;
            }
        }
        out.push(RangePlan { pack: span.pack.clone(), start: span.offset, end, members: vec![index] });
    }
    out
}

/// The locations of `oid` in the order a read tries them: those not in `bad`, then those in it.
pub(crate) fn tried_order<'a>(locs: &'a [Location], oid: &Id32, bad: &BadSet) -> Vec<&'a Location> {
    let (fine, failing): (Vec<&Location>, Vec<&Location>) = locs.iter().partition(|loc| !bad.contains(&loc.pack, oid));
    fine.into_iter().chain(failing).collect()
}

/// The oids of a request in the order their first locations lie in the folder: pack by pack,
/// by offset, so the reads of a pack run forward. Oids with no location keep their place at the end.
pub(crate) fn read_order(view: &ViewData, bad: &BadSet, oids: &[Id32]) -> Vec<usize> {
    let keys: Vec<Option<(Id26, u64)>> = oids
        .iter()
        .map(|oid| {
            let locs = view.locations.get(oid)?;
            tried_order(locs, oid, bad).first().map(|loc| (loc.pack.clone(), loc.entry.offset))
        })
        .collect();
    let mut order: Vec<usize> = (0..oids.len()).collect();
    order.sort_by(|a, b| (keys[*a].is_none(), &keys[*a], *a).cmp(&(keys[*b].is_none(), &keys[*b], *b)));
    order
}

/// How one oid fared across its locations.
enum OneRead {
    Found(u8, Vec<u8>),
    Damaged,
    Missing,
}

/// Reads one oid from every location in turn, the ones not in `bad` first. A location whose
/// bytes fail to open is added to `bad`; a pack that vanished is skipped.
fn read_one<S: SyncSink>(
    sink: &S,
    keys: &ObjKeys,
    locs: &[Location],
    oid: &Id32,
    bad: &mut BadSet,
    revoked: &dyn Fn() -> bool,
) -> Result<OneRead, SessionCode> {
    let mut damaged = false;
    for loc in tried_order(locs, oid, bad) {
        if revoked() {
            return Err(SessionCode::SessionGone);
        }
        match read_object(sink, keys, &loc.pack, &loc.entry) {
            Ok(verified) => return Ok(OneRead::Found(loc.entry.kind, verified.into_vec())),
            Err(ReadErr::Env(_)) => {
                bad.add(&loc.pack, *oid);
                damaged = true;
            }
            Err(ReadErr::Sink(e)) => match e.code() {
                SinkCode::NotFound => {}
                SinkCode::PastEof => {
                    bad.add(&loc.pack, *oid);
                    damaged = true;
                }
                _ => return Err(SessionCode::Io),
            },
        }
    }
    Ok(if damaged { OneRead::Damaged } else { OneRead::Missing })
}

fn read_of(oid: &Id32, one: OneRead) -> ObjRead {
    match one {
        OneRead::Found(kind, plain) => ObjRead::Ok { oid: *oid, kind, plain },
        OneRead::Damaged => ObjRead::Damaged(*oid),
        OneRead::Missing => ObjRead::Missing(*oid),
    }
}

/// `len` bytes of a pack at `off`, in reads the sink accepts.
pub(crate) fn read_at<S: SyncSink>(sink: &S, name: &ObjName, off: u64, len: u64) -> Result<Vec<u8>, SinkError> {
    let mut out = Vec::with_capacity(len.min(RANGE_MAX) as usize);
    let mut at = 0u64;
    while at < len {
        let take = (len - at).min(READ_RANGE_CAP);
        out.extend_from_slice(&sink.read_range(name, off + at, take)?);
        at += take;
    }
    Ok(out)
}

/// As `read_objects`, deferring the rest of a request once `reply_cap` plaintext bytes are
/// out. Which oids are deferred is decided first, in request order, from the sizes the index
/// records. The rest are read from their first location not in `bad`, coalesced per pack; an
/// oid whose range failed, or whose bytes did not open, is read again alone from every
/// location, so a range failure marks nothing in `bad` by itself.
pub(crate) fn read_objects_within<S: SyncSink>(
    sink: &S,
    keys: &ObjKeys,
    view: &ViewData,
    bad: &mut BadSet,
    oids: &[Id32],
    reply_cap: u64,
    revoked: &dyn Fn() -> bool,
) -> Result<Vec<ObjRead>, SessionCode> {
    let mut out: Vec<Option<ObjRead>> = oids.iter().map(|_| None).collect();
    let mut admitted: Vec<usize> = Vec::new();
    let mut produced = 0u64;
    for (i, oid) in oids.iter().enumerate() {
        if revoked() {
            return Err(SessionCode::SessionGone);
        }
        let Some(locs) = view.locations.get(oid) else {
            out[i] = Some(ObjRead::Missing(*oid));
            continue;
        };
        let plain_len = locs[0].entry.plain_len;
        if plain_len > READ_OBJECT_CAP {
            out[i] = Some(ObjRead::TooLarge(*oid));
            continue;
        }
        if produced > 0 && produced + plain_len > reply_cap {
            out[i] = Some(ObjRead::Deferred(*oid));
            continue;
        }
        produced += plain_len;
        admitted.push(i);
    }
    // The first location not in `bad` of each admitted oid; an oid with none goes to the loop below.
    let mut spans: Vec<Span> = Vec::new();
    let mut span_oid: Vec<usize> = Vec::new();
    let mut again: Vec<usize> = Vec::new();
    let mut entries: Vec<Entry> = Vec::new();
    for &i in &admitted {
        let oid = &oids[i];
        let first = view.locations[oid].iter().find(|loc| !bad.contains(&loc.pack, oid) && loc.entry.validate().is_ok());
        match first {
            Some(loc) => {
                spans.push(Span { pack: loc.pack.clone(), offset: loc.entry.offset, len: loc.entry.len });
                span_oid.push(i);
                entries.push(loc.entry);
            }
            None => again.push(i),
        }
    }
    for range in plan_ranges(&spans) {
        if revoked() {
            return Err(SessionCode::SessionGone);
        }
        let bytes = match read_at(sink, &ObjName::Pack(range.pack.clone()), range.start, range.end - range.start) {
            Ok(bytes) => bytes,
            Err(e) if matches!(e.code(), SinkCode::NotFound | SinkCode::PastEof) => {
                again.extend(range.members.iter().map(|m| span_oid[*m]));
                continue;
            }
            Err(_) => return Err(SessionCode::Io),
        };
        for &member in &range.members {
            let (entry, i) = (&entries[member], span_oid[member]);
            let from = (spans[member].offset - range.start) as usize;
            match open_in_pack(keys, entry, &bytes[from..from + entry.len as usize]) {
                Ok(verified) => out[i] = Some(ObjRead::Ok { oid: oids[i], kind: entry.kind, plain: verified.into_vec() }),
                Err(_) => again.push(i),
            }
        }
    }
    again.sort_unstable();
    for i in again {
        let oid = &oids[i];
        let one = read_one(sink, keys, &view.locations[oid], oid, bad, revoked)?;
        out[i] = Some(read_of(oid, one));
    }
    Ok(out.into_iter().map(|read| read.expect("every oid has an answer")).collect())
}

// ---------------------------------------------------------------- locate and leaf_head

/// What the index says about one oid, with nothing opened.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Located {
    /// A location not in `bad`: the first one's kind, plaintext length and envelope length.
    Good { oid: Id32, kind: u8, plain_len: u64, len: u64 },
    /// Every location is in `bad`.
    BadOnly(Id32),
    /// No complete location.
    Missing(Id32),
}

/// N7: per oid, from the index entry of its first location not in `bad`. No envelope is read.
pub(crate) fn locate(view: &ViewData, bad: &BadSet, oids: &[Id32]) -> Vec<Located> {
    oids.iter()
        .map(|oid| match view.locations.get(oid).filter(|locs| !locs.is_empty()) {
            None => Located::Missing(*oid),
            Some(locs) => match locs.iter().find(|loc| !bad.contains(&loc.pack, oid)) {
                Some(loc) => Located::Good { oid: *oid, kind: loc.entry.kind, plain_len: loc.entry.plain_len, len: loc.entry.len },
                None => Located::BadOnly(*oid),
            },
        })
        .collect()
}

/// The reply frames of `locate`, one per oid in request order: `status u8 | oid[32] | kind u8 |
/// plainLen u64le | len u64le`. The status is ok, missing or (every location in `bad`) damaged;
/// only an ok frame has a kind and lengths.
pub(crate) fn encode_locates(located: &[Located]) -> Vec<u8> {
    let mut out = Vec::with_capacity(located.len() * (1 + ID32_LEN + 1 + 16));
    for item in located {
        let (status, oid, kind, plain_len, len) = match item {
            Located::Good { oid, kind, plain_len, len } => (STATUS_OK, oid, *kind, *plain_len, *len),
            Located::BadOnly(oid) => (STATUS_DAMAGED, oid, 0, 0, 0),
            Located::Missing(oid) => (STATUS_MISSING, oid, 0, 0, 0),
        };
        out.push(status);
        out.extend_from_slice(oid.as_bytes());
        out.push(kind);
        out.extend_from_slice(&plain_len.to_le_bytes());
        out.extend_from_slice(&len.to_le_bytes());
    }
    out
}

/// The object key of an in-pack envelope, as `envelope.rs` derives it from the rebuilt header.
/// `tests_view.rs` opens a real `PackWriter` envelope through it, so a drift fails there.
fn chunk_key(keys: &ObjKeys, entry: &Entry, salt: &[u8; SALT_LEN]) -> Option<LessSafeKey> {
    check_chunk_size(entry.chunk_size).ok()?;
    let header = Header { kind: entry.kind, chunk_size: entry.chunk_size, plain_len: entry.plain_len, salt: *salt, id32: entry.oid }.encode();
    let k_obj = hkdf32(keys.enc, salt, &[b"RTS v1 obj", &header]);
    UnboundKey::new(&AES_256_GCM, &k_obj[..]).map(LessSafeKey::new).ok()
}

/// The plaintext of sealed chunk `index`, authenticated; `None` when it does not open.
fn open_chunk(key: &LessSafeKey, entry: &Entry, index: u64, sealed: &[u8]) -> Option<Zeroizing<Vec<u8>>> {
    let last = index + 1 == chunk_count(entry.plain_len, entry.chunk_size);
    let mut buf = Zeroizing::new(sealed.to_vec());
    let nonce = Nonce::assume_unique_for_key(chunk_nonce(index, last));
    let opened = key.open_in_place(nonce, Aad::empty(), &mut buf[..]).ok()?.len();
    buf.truncate(opened);
    Some(buf)
}

fn stage_err_of(code: SinkCode) -> StageErr {
    match code {
        SinkCode::NotFound => StageErr::Missing,
        SinkCode::PastEof => StageErr::Damaged,
        _ => StageErr::Io,
    }
}

fn read_whole_range<S: SyncSink>(sink: &S, name: &ObjName, off: u64, len: u64) -> Result<Vec<u8>, StageErr> {
    let bytes = sink.read_range(name, off, len).map_err(|e| stage_err_of(e.code()))?;
    if bytes.len() as u64 == len {
        Ok(bytes)
    } else {
        Err(StageErr::Damaged)
    }
}

/// Opens every chunk of the envelope `entry` of `pack`, one sealed chunk in memory at a time,
/// hashes the plaintext against `entry.oid` and answers its first `FRAME_HEADER_BYTES` bytes
/// only when the whole object matched.
pub(super) fn verified_head<S: SyncSink>(
    sink: &S,
    keys: &ObjKeys,
    pack: &Id26,
    entry: &Entry,
    revoked: &dyn Fn() -> bool,
) -> Result<Vec<u8>, StageErr> {
    entry.validate().map_err(|_| StageErr::Damaged)?;
    let name = ObjName::Pack(pack.clone());
    let salt_bytes = read_whole_range(sink, &name, entry.offset, SALT_LEN as u64)?;
    let mut salt = [0u8; SALT_LEN];
    salt.copy_from_slice(&salt_bytes);
    let key = chunk_key(keys, entry, &salt).ok_or(StageErr::Damaged)?;
    let mut hasher = OidHasher::new(keys.id, entry.kind);
    let mut head: Vec<u8> = Vec::with_capacity(FRAME_HEADER_BYTES);
    for index in 0..chunk_count(entry.plain_len, entry.chunk_size) {
        if revoked() {
            return Err(StageErr::Revoked);
        }
        let (at, len) = pack_chunk_span(entry, index).ok_or(StageErr::Damaged)?;
        let sealed = read_whole_range(sink, &name, entry.offset + at, len)?;
        let plain = open_chunk(&key, entry, index, &sealed).ok_or(StageErr::Damaged)?;
        hasher.update(&plain);
        let want = FRAME_HEADER_BYTES - head.len();
        head.extend_from_slice(&plain[..plain.len().min(want)]);
    }
    let oid = hasher.finish();
    if oid.as_bytes().iter().zip(entry.oid.as_bytes()).fold(0u8, |diff, (a, b)| diff | (a ^ b)) != 0 {
        return Err(StageErr::Damaged);
    }
    Ok(head)
}

/// N8 `leaf_head`: per oid, the first `FRAME_HEADER_BYTES` plaintext bytes once the whole oid
/// matched at a location. Every location is tried, those in `bad` last; each one that fails to
/// open is added to `bad`. No location opened: damaged; none left in the folder: missing. The
/// reads run in folder order; the answers are in request order and use `ObjRead::Ok` frames
/// whose plaintext is the head.
pub(crate) fn leaf_head<S: SyncSink>(
    sink: &S,
    keys: &ObjKeys,
    view: &ViewData,
    bad: &mut BadSet,
    oids: &[Id32],
    revoked: &dyn Fn() -> bool,
) -> Result<Vec<ObjRead>, SessionCode> {
    let mut out: Vec<Option<ObjRead>> = oids.iter().map(|_| None).collect();
    for i in read_order(view, bad, oids) {
        if revoked() {
            return Err(SessionCode::SessionGone);
        }
        let oid = &oids[i];
        let Some(locs) = view.locations.get(oid) else {
            out[i] = Some(ObjRead::Missing(*oid));
            continue;
        };
        let mut damaged = false;
        let mut found = None;
        for loc in tried_order(locs, oid, bad) {
            match verified_head(sink, keys, &loc.pack, &loc.entry, revoked) {
                Ok(head) => {
                    found = Some((loc.entry.kind, head));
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
        out[i] = Some(match found {
            Some((kind, plain)) => ObjRead::Ok { oid: *oid, kind, plain },
            None if damaged => ObjRead::Damaged(*oid),
            None => ObjRead::Missing(*oid),
        });
    }
    Ok(out.into_iter().map(|read| read.expect("every oid has an answer")).collect())
}

/// The reply frames, one per requested oid in request order: `status u8 | oid[32] | kind u8
/// | plainLen u64le | plaintext`; only an ok frame has a kind and a plaintext.
pub(crate) fn encode_reads(reads: &[ObjRead]) -> Vec<u8> {
    let mut out = Vec::new();
    for read in reads {
        let (status, oid, kind, plain): (u8, &Id32, u8, &[u8]) = match read {
            ObjRead::Ok { oid, kind, plain } => (STATUS_OK, oid, *kind, plain),
            ObjRead::Missing(oid) => (STATUS_MISSING, oid, 0, &[]),
            ObjRead::Damaged(oid) => (STATUS_DAMAGED, oid, 0, &[]),
            ObjRead::Deferred(oid) => (STATUS_DEFERRED, oid, 0, &[]),
            ObjRead::TooLarge(oid) => (STATUS_TOO_LARGE, oid, 0, &[]),
        };
        out.push(status);
        out.extend_from_slice(oid.as_bytes());
        out.push(kind);
        out.extend_from_slice(&(plain.len() as u64).to_le_bytes());
        out.extend_from_slice(plain);
    }
    out
}

fn parse_oids(body: &[u8]) -> Result<Vec<Id32>, SessionCode> {
    if body.len() % ID32_LEN != 0 || body.len() / ID32_LEN > MAX_REQUEST_OIDS {
        return Err(SessionCode::BadRequest);
    }
    Ok(body
        .chunks_exact(ID32_LEN)
        .map(|raw| {
            let mut oid = [0u8; ID32_LEN];
            oid.copy_from_slice(raw);
            Id32(oid)
        })
        .collect())
}

fn parse_need_items(body: &[u8]) -> Result<Vec<NeedItem>, SessionCode> {
    const ITEM_LEN: usize = ID32_LEN + 1;
    if body.len() % ITEM_LEN != 0 || body.len() / ITEM_LEN > MAX_REQUEST_OIDS {
        return Err(SessionCode::BadRequest);
    }
    body.chunks_exact(ITEM_LEN)
        .map(|raw| {
            let mut oid = [0u8; ID32_LEN];
            oid.copy_from_slice(&raw[..ID32_LEN]);
            match raw[ID32_LEN] {
                0 | 1 => Ok(NeedItem { oid: Id32(oid), in_r: raw[ID32_LEN] == 1 }),
                _ => Err(SessionCode::BadRequest),
            }
        })
        .collect()
}

// ---------------------------------------------------------------- the calls

/// What `view` tells the page.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ViewReply {
    pub(crate) roots: Vec<RootReply>,
    pub(crate) damaged_indexes: Vec<ProblemReply>,
    pub(crate) newer_indexes: Vec<ProblemReply>,
    pub(crate) short_indexes: Vec<String>,
    pub(crate) complete_packs: usize,
    pub(crate) objects: usize,
    pub(crate) blocked: usize,
    /// Any newer root or index.
    pub(crate) newer: bool,
    pub(crate) marker_copies: usize,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct RootReply {
    pub(crate) snap_id: String,
    /// `ok`, `damaged` or `newer`.
    pub(crate) state: &'static str,
    pub(crate) row: Option<&'static str>,
    pub(crate) size: u64,
    /// The authenticated plaintext, base64, of an ok root.
    pub(crate) plain: Option<String>,
    /// How many runs the damaged root has been seen in.
    pub(crate) sightings: Option<u64>,
    /// When it was first seen, in ms.
    pub(crate) first_seen: Option<u64>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ProblemReply {
    pub(crate) pack: String,
    pub(crate) row: &'static str,
    pub(crate) sightings: Option<u64>,
    pub(crate) first_seen: Option<u64>,
}

fn reply_of(view: &ViewData, seen: &SeenMap) -> ViewReply {
    let roots = view
        .roots
        .iter()
        .map(|root| {
            let (state, row, plain) = match &root.state {
                RootState::Ok(plain) => ("ok", None, Some(STANDARD.encode(plain))),
                RootState::Damaged(row) => ("damaged", Some(*row), None),
                RootState::Newer(row) => ("newer", Some(*row), None),
            };
            RootReply {
                snap_id: root.snap.as_str().to_owned(),
                state,
                row,
                size: root.size,
                plain,
                sightings: seen.sightings(&root_seen_key(&root.snap)),
                first_seen: seen.first_seen(&root_seen_key(&root.snap)),
            }
        })
        .collect();
    let problem = |(pack, row): &(Id26, &'static str)| ProblemReply {
        pack: pack.as_str().to_owned(),
        row: *row,
        sightings: seen.sightings(&index_seen_key(pack)),
        first_seen: seen.first_seen(&index_seen_key(pack)),
    };
    ViewReply {
        roots,
        damaged_indexes: view.damaged_indexes.iter().map(problem).collect(),
        newer_indexes: view.newer_indexes.iter().map(problem).collect(),
        short_indexes: view.short_indexes.iter().map(|p| p.as_str().to_owned()).collect(),
        complete_packs: view.complete_packs,
        objects: view.locations.len(),
        blocked: view.blocked.len(),
        newer: view.newer(),
        marker_copies: view.marker_copies,
    }
}

/// `view`: lists the folder anew, takes the view for the run's later calls and answers its
/// summary. A view after the first one may cost files their age, which writes the base record. A
/// newer view writes nothing to it.
pub(crate) fn run_view<O: FileOps>(lease: &mut Lease<'_>, ops: &O, now_ms: u64) -> Result<ViewReply, SessionCode> {
    lease.checkpoint()?;
    lease.session_mut().load_view_state(ops);
    let flag = lease.revoked_flag();
    let revoked = move || flag.load(Ordering::SeqCst);
    // Memory would serve an own pack whose index was damaged at the same size, and the run would
    // count its objects as present.
    let own = if lease.session().run_view().viewed() { BTreeSet::new() } else { lease.session_mut().recorded_packs(ops) };
    let built = {
        let mut cache = lease.cache();
        cache.forget(&own);
        let session = lease.session();
        session
            .obj_keys()
            .and_then(|keys| build_view(session.sink(), &keys, &mut cache, session.folder_id(), &revoked))
    };
    let data = match built {
        Ok(data) => data,
        Err(code) => {
            if code == SessionCode::SessionGone {
                let _ = lease.checkpoint();
            }
            return Err(code);
        }
    };
    adopt_view(lease, ops, data, now_ms, None);
    let session = lease.session_mut();
    session.persist_view_state(ops);
    let run = session.run_view();
    Ok(reply_of(run.data().expect("the view was just taken"), run.seen()))
}

/// `read_objects`: the frames of `encode_reads` for the oids, from the run's view.
pub(crate) fn run_read_objects<O: FileOps>(lease: &mut Lease<'_>, ops: &O, body: &[u8]) -> Result<Vec<u8>, SessionCode> {
    lease.checkpoint()?;
    let oids = parse_oids(body)?;
    let flag = lease.revoked_flag();
    let revoked = move || flag.load(Ordering::SeqCst);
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
        let result = read_objects(parts.sink, &obj, view, bad, &oids, &revoked);
        let changed = *bad != before;
        (result, changed)
    };
    // The failing locations found before a stop are kept.
    if changed {
        lease.session_mut().persist_view_state(ops);
    }
    match result {
        Ok(reads) => Ok(encode_reads(&reads)),
        Err(code) => {
            if code == SessionCode::SessionGone {
                let _ = lease.checkpoint();
            }
            Err(code)
        }
    }
}

/// `locate`: the frames of `encode_locates` for the oids, from the run's view and `bad`.
pub(crate) fn run_locate(lease: &mut Lease<'_>, body: &[u8]) -> Result<Vec<u8>, SessionCode> {
    lease.checkpoint()?;
    let oids = parse_oids(body)?;
    let run = lease.session().run_view();
    let Some(view) = run.data() else {
        return Err(SessionCode::Order);
    };
    Ok(encode_locates(&locate(view, run.bad(), &oids)))
}

/// `leaf_head`: the frames of `encode_reads` for the oids, each carrying the head of its
/// plaintext. The failing locations found before an answer or a stop are kept.
pub(crate) fn run_leaf_head<O: FileOps>(lease: &mut Lease<'_>, ops: &O, body: &[u8]) -> Result<Vec<u8>, SessionCode> {
    lease.checkpoint()?;
    let oids = parse_oids(body)?;
    let flag = lease.revoked_flag();
    let revoked = move || flag.load(Ordering::SeqCst);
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
        let result = leaf_head(parts.sink, &obj, view, bad, &oids, &revoked);
        let changed = *bad != before;
        (result, changed)
    };
    if changed {
        lease.session_mut().persist_view_state(ops);
    }
    match result {
        Ok(reads) => Ok(encode_reads(&reads)),
        Err(code) => {
            if code == SessionCode::SessionGone {
                let _ = lease.checkpoint();
            }
            Err(code)
        }
    }
}

/// `need`: one byte per item, 1 when the oid must be uploaded.
pub(crate) fn run_need<O: FileOps>(lease: &mut Lease<'_>, ops: &O, body: &[u8]) -> Result<Vec<u8>, SessionCode> {
    lease.checkpoint()?;
    let items = parse_need_items(body)?;
    let pending = lease.session_mut().pending_packs(ops);
    let session = lease.session();
    let run = session.run_view();
    let Some(view) = run.data() else {
        return Err(SessionCode::Order);
    };
    Ok(need(view, run.bad(), &pending, &items).into_iter().map(u8::from).collect())
}

// ---------------------------------------------------------------- commands

fn gate() -> Result<(), String> {
    crate::folder_fs::platform_gate(cfg!(desktop)).map_err(|code| super::SyncCode::from(code).as_str().to_owned())
}

fn failed(code: SessionCode) -> String {
    code.as_str().to_owned()
}

pub(crate) fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |elapsed| u64::try_from(elapsed.as_millis()).unwrap_or(u64::MAX))
}

pub(crate) fn token_of(request: &tauri::ipc::Request<'_>) -> Result<u64, SessionCode> {
    request
        .headers()
        .get(TOKEN_HEADER)
        .and_then(|value| value.to_str().ok())
        .and_then(|text| text.parse::<u64>().ok())
        .ok_or(SessionCode::BadRequest)
}

/// Takes a fresh view of the bound folder. One session call at a time.
#[tauri::command]
pub(crate) async fn sync_folder_view(app: AppHandle, token: u64) -> Result<ViewReply, String> {
    use tauri::Manager;

    gate()?;
    tauri::async_runtime::spawn_blocking(move || {
        let sessions = app.state::<SessionState>();
        let mut lease = sessions.lease(token)?;
        run_view(&mut lease, &crate::durable_write::RealOps, now_ms())
    })
    .await
    .map_err(|_| failed(SessionCode::Io))?
    .map_err(failed)
}

/// Reads tree objects by oid. The body is the oids back to back, 32 bytes each; the token
/// rides in the `x-risu-token` header.
#[tauri::command]
pub(crate) async fn sync_folder_read_objects(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<tauri::ipc::Response, String> {
    use tauri::Manager;

    gate()?;
    let token = token_of(&request).map_err(failed)?;
    let body = super::sync_body(request.body(), super::BODY_TEXT_ALLOWED).ok_or_else(|| failed(SessionCode::BadRequest))?;
    tauri::async_runtime::spawn_blocking(move || {
        let sessions = app.state::<SessionState>();
        let mut lease = sessions.lease(token)?;
        run_read_objects(&mut lease, &crate::durable_write::RealOps, &body)
    })
    .await
    .map_err(|_| failed(SessionCode::Io))?
    .map(tauri::ipc::Response::new)
    .map_err(failed)
}

/// The dedupe of a push. The body is items of an oid (32 bytes) and a flag byte (1 when R
/// holds it); the reply is one byte per item, 1 when it must be uploaded.
#[tauri::command]
pub(crate) async fn sync_folder_need(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<tauri::ipc::Response, String> {
    use tauri::Manager;

    gate()?;
    let token = token_of(&request).map_err(failed)?;
    let body = super::sync_body(request.body(), super::BODY_TEXT_ALLOWED).ok_or_else(|| failed(SessionCode::BadRequest))?;
    tauri::async_runtime::spawn_blocking(move || {
        let sessions = app.state::<SessionState>();
        let mut lease = sessions.lease(token)?;
        run_need(&mut lease, &crate::durable_write::RealOps, &body)
    })
    .await
    .map_err(|_| failed(SessionCode::Io))?
    .map(tauri::ipc::Response::new)
    .map_err(failed)
}

/// Where each oid lies and how large it is, from the index alone. The body is the oids back
/// to back; the reply is `encode_locates`.
#[tauri::command]
pub(crate) async fn sync_folder_locate(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<tauri::ipc::Response, String> {
    use tauri::Manager;

    gate()?;
    let token = token_of(&request).map_err(failed)?;
    let body = super::sync_body(request.body(), super::BODY_TEXT_ALLOWED).ok_or_else(|| failed(SessionCode::BadRequest))?;
    tauri::async_runtime::spawn_blocking(move || {
        let sessions = app.state::<SessionState>();
        let mut lease = sessions.lease(token)?;
        run_locate(&mut lease, &body)
    })
    .await
    .map_err(|_| failed(SessionCode::Io))?
    .map(tauri::ipc::Response::new)
    .map_err(failed)
}

/// The first bytes of the plaintext of large leaves, after the whole oid matched. The body is
/// the oids back to back; the reply is `encode_reads` with the head as each plaintext.
#[tauri::command]
pub(crate) async fn sync_folder_leaf_head(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<tauri::ipc::Response, String> {
    use tauri::Manager;

    gate()?;
    let token = token_of(&request).map_err(failed)?;
    let body = super::sync_body(request.body(), super::BODY_TEXT_ALLOWED).ok_or_else(|| failed(SessionCode::BadRequest))?;
    tauri::async_runtime::spawn_blocking(move || {
        let sessions = app.state::<SessionState>();
        let mut lease = sessions.lease(token)?;
        run_leaf_head(&mut lease, &crate::durable_write::RealOps, &body)
    })
    .await
    .map_err(|_| failed(SessionCode::Io))?
    .map(tauri::ipc::Response::new)
    .map_err(failed)
}
