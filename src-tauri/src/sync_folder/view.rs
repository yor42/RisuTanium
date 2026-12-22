//! The fresh view of the sync folder (#410) and the reads and checks built on it.
//!
//! - `build_view` lists the folder anew on every call, classifies each pack id with
//!   `classify_pair` and opens every root. A `Pair::Short` is a file still arriving: it is
//!   neither a location nor damaged. A complete pair adds one `Location` per entry, so an
//!   oid keeps every complete location it has.
//! - `ViewCache` keeps the indexes read so far in memory, keyed by (packId, `.rti` size,
//!   `.rtp` size). An entry is dropped as soon as either file leaves the listing or changes
//!   size, so a pack the folder no longer holds is never offered from memory.
//! - `read_objects` tries every location of an oid, the ones in `bad` last, and records each
//!   location whose bytes fail to open in `bad`. `need` is the dedupe of a push: an oid is
//!   present only in R or in the push's own pending packs, at a complete location of exact
//!   size that is not in `bad`.
//! - `seen` and `bad` are device state of the base record; this module defines their shape
//!   (`{"rts:<snapId>"|"rti:<packId>": {firstSeen, sightings}}` and `{"<packId>":
//!   ["<oid>"]}`) and nothing else reads it.
//!
//! Format code reaches storage only through `SyncSink`. Every error is a static code; a
//! reload that revokes the session ends a call at its next object boundary.

// The page-facing callers come with the push stages.
#![cfg_attr(not(test), allow(dead_code))]

use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::sync::atomic::Ordering;

use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use serde::Serialize;
use serde_json::{json, Map, Value};
use tauri::AppHandle;

use super::envelope::{body_len, open_self, parse_header, Class, Entry, EnvErr, ObjKeys, HEADER_LEN, KIND_ROOT};
use super::ids::{root_id32, Id32, ID32_LEN};
use super::pack::{classify_pair, read_object, PackIndex, Pair, ReadErr};
use super::push::{parse_root_body, RootBody};
use super::session::{Lease, SessionCode, SessionState};
use super::sink::{Id26, ObjName, SinkCode, SinkError, SyncSink, READ_RANGE_CAP};
use crate::durable_write::FileOps;

/// The largest plaintext `read_objects` returns for one object.
pub(crate) const READ_OBJECT_CAP: u64 = 64 * 1024 * 1024;
/// The plaintext bytes after which `read_objects` defers the rest of a request.
pub(crate) const READ_REPLY_CAP: u64 = 64 * 1024 * 1024;
/// The most oids one `read_objects` or `need` request carries.
pub(crate) const MAX_REQUEST_OIDS: usize = 1 << 16;
/// The request header that carries the session token next to a raw body.
pub(crate) const TOKEN_HEADER: &str = "x-risu-token";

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

/// The locations this PC found failing to open: pack by pack, the oids that failed there.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub(crate) struct BadSet(BTreeMap<Id26, HashSet<Id32>>);

impl BadSet {
    pub(crate) fn contains(&self, pack: &Id26, oid: &Id32) -> bool {
        self.0.get(pack).is_some_and(|oids| oids.contains(oid))
    }

    /// Whether the location is new to the set.
    pub(crate) fn add(&mut self, pack: &Id26, oid: Id32) -> bool {
        self.0.entry(pack.clone()).or_default().insert(oid)
    }

    pub(crate) fn is_empty(&self) -> bool {
        self.0.is_empty()
    }

    /// Drops every pack for which `listed` answers false.
    pub(crate) fn prune(&mut self, listed: impl Fn(&Id26) -> bool) {
        self.0.retain(|pack, _| listed(pack));
    }

    pub(crate) fn from_map(map: &Map<String, Value>) -> BadSet {
        let mut out = BadSet::default();
        for (pack, oids) in map {
            let (Some(pack), Some(oids)) = (Id26::parse(pack), oids.as_array()) else {
                continue;
            };
            for oid in oids.iter().filter_map(Value::as_str).filter_map(Id32::parse) {
                out.add(&pack, oid);
            }
        }
        out
    }

    pub(crate) fn to_map(&self) -> Map<String, Value> {
        let mut out = Map::new();
        for (pack, oids) in &self.0 {
            let mut texts: Vec<String> = oids.iter().map(|oid| oid.to_text()).collect();
            texts.sort_unstable();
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

    pub(crate) fn is_empty(&self) -> bool {
        self.0.is_empty()
    }

    /// Entries of files that are no longer damaged go; a damaged file new to the map is
    /// first seen `now`; `count` adds one sighting to each that stays.
    fn update(&mut self, damaged: &BTreeSet<String>, now: u64, count: bool) {
        self.0.retain(|key, _| damaged.contains(key));
        for key in damaged {
            match self.0.get_mut(key) {
                Some(entry) => {
                    if count {
                        entry.sightings = entry.sightings.saturating_add(1);
                    }
                }
                None => {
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
    pub(crate) blocked: usize,
}

impl ViewData {
    /// Any newer root or index, or an authenticated root whose body a later version wrote:
    /// every write stops.
    pub(crate) fn newer(&self) -> bool {
        !self.newer_indexes.is_empty()
            || self.roots.iter().any(|r| match &r.state {
                RootState::Newer(_) => true,
                RootState::Ok(plain) => parse_root_body(plain) == RootBody::Newer,
                RootState::Damaged(_) => false,
            })
    }

    /// The `seen` keys of every damaged root and index.
    fn damaged_keys(&self) -> BTreeSet<String> {
        let roots = self.roots.iter().filter(|r| matches!(r.state, RootState::Damaged(_))).map(|r| root_seen_key(&r.snap));
        let indexes = self.damaged_indexes.iter().map(|(pack, _)| index_seen_key(pack));
        roots.chain(indexes).collect()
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
fn open_root<S: SyncSink>(sink: &S, keys: &ObjKeys, snap: &Id26, size: u64) -> Result<Option<RootState>, SinkError> {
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
    for (name, size) in &listing.valid {
        match name {
            ObjName::Pack(id) => packs.entry(id.clone()).or_default().0 = Some(*size),
            ObjName::PackIndex(id) => packs.entry(id.clone()).or_default().1 = Some(*size),
            ObjName::Root(id) => roots.push((id.clone(), *size)),
            _ => {}
        }
    }
    // An entry stays only while both of its files are listed at the sizes it was read at.
    cache.packs.retain(|id, cached| packs.get(id) == Some(&(Some(cached.rtp), Some(cached.rti))));
    let mut view = ViewData { blocked: listing.blocked.len(), ..ViewData::default() };
    for (id, (rtp, rti)) in &packs {
        if revoked() {
            return Err(SessionCode::SessionGone);
        }
        if rtp.is_some() {
            view.listed_packs.insert(id.clone());
        }
        let (Some(rtp_size), Some(rti_size)) = (*rtp, *rti) else {
            continue;
        };
        if !cache.packs.contains_key(id) {
            match classify_pair(sink, keys, id, *rtp, *rti).map_err(|_| SessionCode::Io)? {
                Pair::Complete(index) => {
                    cache.packs.insert(id.clone(), CachedPack { rtp: rtp_size, rti: rti_size, index });
                }
                Pair::Short => view.short_indexes.push(id.clone()),
                Pair::Damaged(row) => view.damaged_indexes.push((id.clone(), row)),
                Pair::Newer(row) => view.newer_indexes.push((id.clone(), row)),
                Pair::Absent | Pair::Invisible => {}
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
        if let Some(state) = open_root(sink, keys, &snap, size).map_err(|_| SessionCode::Io)? {
            view.roots.push(RootView { snap, size, state });
        }
    }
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

/// As `read_objects`, deferring the rest of a request once `reply_cap` plaintext bytes are
/// out.
pub(crate) fn read_objects_within<S: SyncSink>(
    sink: &S,
    keys: &ObjKeys,
    view: &ViewData,
    bad: &mut BadSet,
    oids: &[Id32],
    reply_cap: u64,
    revoked: &dyn Fn() -> bool,
) -> Result<Vec<ObjRead>, SessionCode> {
    let mut out = Vec::with_capacity(oids.len());
    let mut produced = 0u64;
    for oid in oids {
        if revoked() {
            return Err(SessionCode::SessionGone);
        }
        let Some(locs) = view.locations.get(oid) else {
            out.push(ObjRead::Missing(*oid));
            continue;
        };
        let plain_len = locs[0].entry.plain_len;
        if plain_len > READ_OBJECT_CAP {
            out.push(ObjRead::TooLarge(*oid));
            continue;
        }
        if produced > 0 && produced + plain_len > reply_cap {
            out.push(ObjRead::Deferred(*oid));
            continue;
        }
        let (fine, failing): (Vec<&Location>, Vec<&Location>) = locs.iter().partition(|loc| !bad.contains(&loc.pack, oid));
        let mut damaged = false;
        let mut found = None;
        for loc in fine.into_iter().chain(failing) {
            if revoked() {
                return Err(SessionCode::SessionGone);
            }
            match read_object(sink, keys, &loc.pack, &loc.entry) {
                Ok(verified) => {
                    found = Some((loc.entry.kind, verified.into_vec()));
                    break;
                }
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
        match found {
            Some((kind, plain)) => {
                produced += plain.len() as u64;
                out.push(ObjRead::Ok { oid: *oid, kind, plain });
            }
            None if damaged => out.push(ObjRead::Damaged(*oid)),
            None => out.push(ObjRead::Missing(*oid)),
        }
    }
    Ok(out)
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
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ProblemReply {
    pub(crate) pack: String,
    pub(crate) row: &'static str,
    pub(crate) sightings: Option<u64>,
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
            }
        })
        .collect();
    let problem = |(pack, row): &(Id26, &'static str)| ProblemReply {
        pack: pack.as_str().to_owned(),
        row: *row,
        sightings: seen.sightings(&index_seen_key(pack)),
    };
    ViewReply {
        roots,
        damaged_indexes: view.damaged_indexes.iter().map(problem).collect(),
        newer_indexes: view.newer_indexes.iter().map(problem).collect(),
        short_indexes: view.short_indexes.iter().map(|p| p.as_str().to_owned()).collect(),
        complete_packs: view.complete_packs,
        objects: view.locations.len(),
        blocked: view.blocked,
        newer: view.newer(),
    }
}

/// `view`: lists the folder anew, takes the view for the run's later calls and answers its
/// summary. A newer view writes nothing to the base record.
pub(crate) fn run_view<O: FileOps>(lease: &mut Lease<'_>, ops: &O, now_ms: u64) -> Result<ViewReply, SessionCode> {
    lease.checkpoint()?;
    lease.session_mut().load_view_state(ops);
    let flag = lease.revoked_flag();
    let revoked = move || flag.load(Ordering::SeqCst);
    let built = {
        let mut cache = lease.cache();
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
    let session = lease.session_mut();
    session.run_view_mut().adopt(data, now_ms);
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
    let body = crate::asset_batch::raw_body(request.body()).map_err(|_| failed(SessionCode::BadRequest))?.to_vec();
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
    let body = crate::asset_batch::raw_body(request.body()).map_err(|_| failed(SessionCode::BadRequest))?.to_vec();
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
