//! Marker and slots of the sealed sync folder (#410): the marker file, the 220-byte slot
//! `keys/<slotId>.rtk`, the classification of every slot, and the folder-side rules of
//! init, publish and prune. The password side (Argon2id, unwrap, rewrap, the unlock
//! result) is the page's; this module never sees a password or a folder key.
//!
//! Slot v1 (little-endian): `magic "RTSK\r\n\x1a\n"(8) | v u16=1 | kdfId u8=1 | 0 | p u16
//! | 0 u16 | m u32 KiB | t u32 | salt[16] | folderId[26] | slotId[26] | replaces[26] | 0
//! u16 | created u64 | wrapNonce[12] | GCM(KEK, AAD = bytes 0..140, FK)[48] |
//! keyCommit[32]`. The order of slots is (`created`, `slotId`); a slot is deleted only
//! downward in it, or when the deleter names the victim in `replaces` (MC-14747), and the
//! prune guard here enforces that no matter what the page asks.
//!
//! Every error is a static code; no reply carries a path or a file system message.

// The first non-test caller of most items is a later stage.
#![cfg_attr(not(test), allow(dead_code))]

use std::fmt;

use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use serde::Serialize;
use serde_json::Value;
use tauri::AppHandle;

use super::folder_sink::{self, FolderSink};
use super::sink::{Deleted, Id26, Listing, ObjName, SinkCode, SinkError, SyncSink, Tag8};

pub(crate) const SLOT_LEN: usize = 220;
pub(crate) const SLOT_VERSION: u16 = 1;
/// More slots than this in `keys/` is `tooMany`; none of them is read.
pub(crate) const MAX_SLOTS: usize = 256;
/// The largest marker the reader accepts.
pub(crate) const MARKER_CAP: u64 = 4096;

const MAGIC: &[u8; 8] = b"RTSK\r\n\x1a\n";
/// Magic and version: enough to tell a newer slot of any length.
const HEAD_LEN: usize = 10;
/// Reader ceilings, equal to the sealed `.rtb` envelope's (P-3, P-4, lanes).
const MAX_M_KIB: u32 = 1_048_576;
const WORK_CAP: u64 = 4_194_304;
const MAX_LANES: u16 = 8;

const AT_KDF: usize = 10;
const AT_RESERVED_A: usize = 11;
const AT_LANES: usize = 12;
const AT_RESERVED_B: usize = 14;
const AT_MEM: usize = 16;
const AT_PASSES: usize = 20;
const AT_FOLDER: usize = 40;
const AT_SLOT: usize = 66;
const AT_REPLACES: usize = 92;
const AT_RESERVED_C: usize = 118;
const AT_CREATED: usize = 120;
const ID_BYTES: usize = 26;

pub(crate) const MARKER_FORMAT: &str = "risutanium-sync";

/// Why a slots command refused. The strings are the wire codes.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum SlotsCode {
    Io,
    Busy,
    NotBound,
    MarkerNotOk,
    NewerSlot,
    TooMany,
    SlotInvalid,
    SlotExists,
    ReplacesOrder,
    KeepNotCandidate,
    KeepNamed,
    /// A phone's folder is bound but the app cannot reach it any more.
    AccessLost,
}

impl SlotsCode {
    pub(crate) const fn as_str(self) -> &'static str {
        match self {
            SlotsCode::Io => "io",
            SlotsCode::Busy => "busy",
            SlotsCode::NotBound => "not-bound",
            SlotsCode::MarkerNotOk => "marker-not-ok",
            SlotsCode::NewerSlot => "newer-slot",
            SlotsCode::TooMany => "too-many",
            SlotsCode::SlotInvalid => "slot-invalid",
            SlotsCode::SlotExists => "slot-exists",
            SlotsCode::ReplacesOrder => "replaces-order",
            SlotsCode::KeepNotCandidate => "keep-not-candidate",
            SlotsCode::KeepNamed => "keep-named",
            SlotsCode::AccessLost => "access-lost",
        }
    }
}

impl fmt::Debug for SlotsCode {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

impl From<SinkError> for SlotsCode {
    fn from(_: SinkError) -> SlotsCode {
        SlotsCode::Io
    }
}

// ---------------------------------------------------------------- marker

/// What the marker file says.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum MarkerState {
    /// No marker; `copies` says a sync client's copy of one is present.
    Absent { copies: bool },
    Ok { folder_id: Id26, created: u64 },
    Newer,
    Damaged,
}

impl MarkerState {
    pub(crate) fn name(&self) -> &'static str {
        match self {
            MarkerState::Absent { .. } => "absent",
            MarkerState::Ok { .. } => "ok",
            MarkerState::Newer => "newer",
            MarkerState::Damaged => "damaged",
        }
    }
}

/// The marker's bytes.
pub(crate) fn build_marker_at(folder_id: &Id26, created: u64) -> Vec<u8> {
    format!(r#"{{"format":"{MARKER_FORMAT}","v":1,"folderId":"{}","created":{created}}}"#, folder_id.as_str()).into_bytes()
}

/// Unreadable, not JSON or a bad `v`: damaged; `v` above 1: newer; exactly the four typed
/// keys in any order: ok; anything else: damaged.
pub(crate) fn parse_marker(bytes: &[u8]) -> MarkerState {
    let Ok(Value::Object(map)) = serde_json::from_slice::<Value>(bytes) else {
        return MarkerState::Damaged;
    };
    match map.get("v").and_then(Value::as_u64) {
        None | Some(0) => return MarkerState::Damaged,
        Some(1) => {}
        Some(_) => return MarkerState::Newer,
    }
    let format_ok = map.get("format").and_then(Value::as_str) == Some(MARKER_FORMAT);
    let folder = map.get("folderId").and_then(Value::as_str).and_then(Id26::parse);
    let created = map.get("created").and_then(Value::as_u64);
    match (map.len() == 4 && format_ok, folder, created) {
        (true, Some(folder_id), Some(created)) => MarkerState::Ok { folder_id, created },
        _ => MarkerState::Damaged,
    }
}

pub(crate) fn read_marker<S: SyncSink>(sink: &S, listing: &Listing) -> Result<MarkerState, SlotsCode> {
    let Some(size) = listing.marker else {
        return Ok(MarkerState::Absent { copies: !listing.marker_copies.is_empty() });
    };
    if size > MARKER_CAP {
        return Ok(MarkerState::Damaged);
    }
    match sink.read_range(&ObjName::Marker, 0, size) {
        Ok(bytes) => Ok(parse_marker(&bytes)),
        Err(SinkError(SinkCode::NotFound)) => Ok(MarkerState::Absent { copies: !listing.marker_copies.is_empty() }),
        Err(_) => Err(SlotsCode::Io),
    }
}

// ---------------------------------------------------------------- slots

/// What a candidate slot says about itself.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct SlotInfo {
    pub(crate) slot_id: Id26,
    pub(crate) created: u64,
    pub(crate) replaces: Option<Id26>,
    pub(crate) size: u64,
}

impl SlotInfo {
    fn order_key(&self) -> (u64, &str) {
        (self.created, self.slot_id.as_str())
    }

    /// Whether this slot may delete `other`: it names it in `replaces`, or it orders after
    /// it (MC-14747). Never zero slots holds because `slot_publish` refuses a `replaces`
    /// edge whose `created` is not above a listed target's, and prune refuses a `keep`
    /// that another candidate names.
    pub(crate) fn may_delete(&self, other: &SlotInfo) -> bool {
        self.replaces.as_ref() == Some(&other.slot_id) || self.order_key() > other.order_key()
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum SlotClass {
    Damaged,
    Newer,
    /// A v1 slot of another folder.
    Foreign,
    Candidate(SlotInfo),
}

fn u16_at(bytes: &[u8], at: usize) -> u16 {
    u16::from_le_bytes([bytes[at], bytes[at + 1]])
}

fn u32_at(bytes: &[u8], at: usize) -> u32 {
    u32::from_le_bytes(bytes[at..at + 4].try_into().expect("4 bytes"))
}

fn u64_at(bytes: &[u8], at: usize) -> u64 {
    u64::from_le_bytes(bytes[at..at + 8].try_into().expect("8 bytes"))
}

fn id_at(bytes: &[u8], at: usize) -> Option<Id26> {
    std::str::from_utf8(&bytes[at..at + ID_BYTES]).ok().and_then(Id26::parse)
}

/// Classifies one slot from its listed `size` and the bytes read: all 220 when the size is
/// 220, else the first `min(size, 10)`. No KDF runs here. In order: bad magic or short:
/// damaged; `v` 0: damaged; `v` 2 or more: newer at any length; not 220 bytes: damaged;
/// unknown KDF, parameters over the reader ceilings or a reserved field set: newer;
/// zero or too-small parameters: damaged; name differs from the slotId or a bad
/// `replaces`: damaged; another folder: foreign; else a candidate.
pub(crate) fn classify_slot(name: &Id26, size: u64, bytes: &[u8], folder: &Id26) -> SlotClass {
    if size < HEAD_LEN as u64 || bytes.len() < HEAD_LEN || bytes[..8] != MAGIC[..] {
        return SlotClass::Damaged;
    }
    match u16_at(bytes, 8) {
        0 => return SlotClass::Damaged,
        1 => {}
        _ => return SlotClass::Newer,
    }
    if size != SLOT_LEN as u64 || bytes.len() != SLOT_LEN {
        return SlotClass::Damaged;
    }
    let (p, m, t) = (u16_at(bytes, AT_LANES), u32_at(bytes, AT_MEM), u32_at(bytes, AT_PASSES));
    let reserved = bytes[AT_RESERVED_A] != 0
        || bytes[AT_RESERVED_B..AT_RESERVED_B + 2] != [0, 0]
        || bytes[AT_RESERVED_C..AT_RESERVED_C + 2] != [0, 0];
    if bytes[AT_KDF] >= 2 || m > MAX_M_KIB || u64::from(m) * u64::from(t) > WORK_CAP || p > MAX_LANES || reserved {
        return SlotClass::Newer;
    }
    if bytes[AT_KDF] == 0 || p == 0 || t == 0 || m < 8 * u32::from(p) {
        return SlotClass::Damaged;
    }
    let (Some(folder_id), Some(slot_id)) = (id_at(bytes, AT_FOLDER), id_at(bytes, AT_SLOT)) else {
        return SlotClass::Damaged;
    };
    if slot_id != *name {
        return SlotClass::Damaged;
    }
    let raw_replaces = &bytes[AT_REPLACES..AT_REPLACES + ID_BYTES];
    let replaces = if raw_replaces.iter().all(|b| *b == 0) {
        None
    } else {
        match id_at(bytes, AT_REPLACES) {
            Some(id) => Some(id),
            None => return SlotClass::Damaged,
        }
    };
    if folder_id != *folder {
        return SlotClass::Foreign;
    }
    SlotClass::Candidate(SlotInfo { slot_id, created: u64_at(bytes, AT_CREATED), replaces, size })
}

/// The layout a test mutates: a structurally valid v1 slot whose wrapped key and key
/// commitment are filler, since the folder side never opens them.
#[cfg(test)]
#[derive(Clone)]
pub(super) struct TestSlot {
    pub(super) folder: Id26,
    pub(super) id: Id26,
    pub(super) replaces: Option<Id26>,
    pub(super) created: u64,
}

#[cfg(test)]
impl TestSlot {
    pub(super) fn bytes(&self) -> Vec<u8> {
        let mut out = vec![0u8; SLOT_LEN];
        out[..8].copy_from_slice(MAGIC);
        out[8..10].copy_from_slice(&SLOT_VERSION.to_le_bytes());
        out[AT_KDF] = 1;
        out[AT_LANES..AT_LANES + 2].copy_from_slice(&1u16.to_le_bytes());
        out[AT_MEM..AT_MEM + 4].copy_from_slice(&8u32.to_le_bytes());
        out[AT_PASSES..AT_PASSES + 4].copy_from_slice(&1u32.to_le_bytes());
        out[24..40].fill(0x11);
        out[AT_FOLDER..AT_FOLDER + ID_BYTES].copy_from_slice(self.folder.as_str().as_bytes());
        out[AT_SLOT..AT_SLOT + ID_BYTES].copy_from_slice(self.id.as_str().as_bytes());
        if let Some(replaces) = &self.replaces {
            out[AT_REPLACES..AT_REPLACES + ID_BYTES].copy_from_slice(replaces.as_str().as_bytes());
        }
        out[AT_CREATED..AT_CREATED + 8].copy_from_slice(&self.created.to_le_bytes());
        out[128..140].fill(0x22);
        out[140..188].fill(0x33);
        out[188..220].fill(0x44);
        out
    }
}

#[cfg(test)]
pub(super) const TEST_OFFSETS: [(&str, usize); 10] = [
    ("kdf", AT_KDF),
    ("reservedA", AT_RESERVED_A),
    ("lanes", AT_LANES),
    ("reservedB", AT_RESERVED_B),
    ("mem", AT_MEM),
    ("passes", AT_PASSES),
    ("folder", AT_FOLDER),
    ("slot", AT_SLOT),
    ("replaces", AT_REPLACES),
    ("created", AT_CREATED),
];

/// A candidate with the bytes it was classified from.
#[derive(Clone, Debug)]
pub(crate) struct ScannedSlot {
    pub(crate) info: SlotInfo,
    pub(crate) bytes: Vec<u8>,
}

/// Every `.rtk` of one listing, by class.
#[derive(Clone, Debug, Default)]
pub(crate) struct SlotScan {
    /// Candidates, newest first.
    pub(crate) candidates: Vec<ScannedSlot>,
    pub(crate) newer: bool,
    pub(crate) damaged: bool,
    pub(crate) too_many: bool,
}

impl SlotScan {
    fn find(&self, id: &Id26) -> Option<&SlotInfo> {
        self.candidates.iter().map(|c| &c.info).find(|info| info.slot_id == *id)
    }
}

/// Reads and classifies every slot of `listing` for `folder`. A slot that vanished since
/// the listing is skipped; any other read error is `io`.
pub(crate) fn scan_slots<S: SyncSink>(sink: &S, listing: &Listing, folder: &Id26) -> Result<SlotScan, SlotsCode> {
    let slots: Vec<(&Id26, u64)> = listing
        .valid
        .iter()
        .filter_map(|(name, size)| match name {
            ObjName::Slot(id) => Some((id, *size)),
            _ => None,
        })
        .collect();
    let mut scan = SlotScan::default();
    if slots.len() > MAX_SLOTS {
        scan.too_many = true;
        return Ok(scan);
    }
    for (id, size) in slots {
        let want = if size == SLOT_LEN as u64 { size } else { size.min(HEAD_LEN as u64) };
        let bytes = match sink.read_range(&ObjName::Slot(id.clone()), 0, want) {
            Ok(bytes) => bytes,
            Err(SinkError(SinkCode::NotFound)) => continue,
            Err(_) => return Err(SlotsCode::Io),
        };
        match classify_slot(id, size, &bytes, folder) {
            SlotClass::Damaged => scan.damaged = true,
            SlotClass::Newer => scan.newer = true,
            SlotClass::Foreign => {}
            SlotClass::Candidate(info) => scan.candidates.push(ScannedSlot { info, bytes }),
        }
    }
    scan.candidates.sort_by(|a, b| b.info.order_key().cmp(&a.info.order_key()));
    Ok(scan)
}

// ---------------------------------------------------------------- operations

struct Snapshot {
    listing: Listing,
    marker: MarkerState,
}

fn snapshot<S: SyncSink>(sink: &S) -> Result<Snapshot, SlotsCode> {
    let listing = sink.list()?;
    let marker = read_marker(sink, &listing)?;
    Ok(Snapshot { listing, marker })
}

/// The folder of an ok marker, else `marker-not-ok`.
fn ok_folder(snap: &Snapshot) -> Result<Id26, SlotsCode> {
    match &snap.marker {
        MarkerState::Ok { folder_id, .. } => Ok(folder_id.clone()),
        _ => Err(SlotsCode::MarkerNotOk),
    }
}

/// A scan a write may rely on: not too many slots and none newer.
fn writable_scan<S: SyncSink>(sink: &S, snap: &Snapshot, folder: &Id26) -> Result<SlotScan, SlotsCode> {
    let scan = scan_slots(sink, &snap.listing, folder)?;
    if scan.too_many {
        return Err(SlotsCode::TooMany);
    }
    if scan.newer {
        return Err(SlotsCode::NewerSlot);
    }
    Ok(scan)
}

/// Whether the listing holds any sync data a marker has not claimed: a slot, pack, index,
/// root or a marker copy. Temps and strays do not count.
fn holds_sync_data(listing: &Listing) -> bool {
    !listing.marker_copies.is_empty() || listing.valid.iter().any(|(name, _)| !matches!(name, ObjName::Temp(..)))
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SlotEntry {
    pub(crate) slot_id: String,
    pub(crate) created: u64,
    pub(crate) replaces: Option<String>,
    pub(crate) bytes: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SlotsReply {
    /// `absent`, `ok`, `newer` or `damaged`.
    pub(crate) marker: &'static str,
    pub(crate) copies: bool,
    pub(crate) folder_id: Option<String>,
    pub(crate) created: Option<u64>,
    /// Candidates, newest first; empty unless the marker is ok.
    pub(crate) slots: Vec<SlotEntry>,
    pub(crate) newer_present: bool,
    pub(crate) damaged_present: bool,
    pub(crate) too_many: bool,
    /// The folder's sink leaves old key files to later (`leaves_old_files_to_pcs`), so the
    /// page must not delete one during a password change. A PC's reply has no such member.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub(crate) keeps_old_slots: bool,
}

/// The marker and every candidate slot with its bytes, for the page's unlock.
pub(crate) fn slots_list<S: SyncSink>(sink: &S) -> Result<SlotsReply, SlotsCode> {
    let snap = snapshot(sink)?;
    let mut reply = SlotsReply {
        marker: snap.marker.name(),
        copies: matches!(snap.marker, MarkerState::Absent { copies: true }),
        folder_id: None,
        created: None,
        slots: Vec::new(),
        newer_present: false,
        damaged_present: false,
        too_many: false,
        keeps_old_slots: sink.leaves_old_files_to_pcs(),
    };
    let MarkerState::Ok { folder_id, created } = &snap.marker else {
        return Ok(reply);
    };
    reply.folder_id = Some(folder_id.as_str().to_owned());
    reply.created = Some(*created);
    let scan = scan_slots(sink, &snap.listing, folder_id)?;
    reply.newer_present = scan.newer;
    reply.damaged_present = scan.damaged;
    reply.too_many = scan.too_many;
    reply.slots = scan
        .candidates
        .iter()
        .map(|c| SlotEntry {
            slot_id: c.info.slot_id.as_str().to_owned(),
            created: c.info.created,
            replaces: c.info.replaces.as_ref().map(|id| id.as_str().to_owned()),
            bytes: STANDARD.encode(&c.bytes),
        })
        .collect();
    Ok(reply)
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct InitBeginReply {
    /// `fresh`, `leftoverData`, `markerOk`, `markerNewer` or `markerDamaged`.
    pub(crate) state: &'static str,
    pub(crate) folder_id: Option<String>,
    pub(crate) slot_id: Option<String>,
}

/// The state a marker answers, or fresh ids when the folder holds nothing (MC-14744:
/// a folder with sync data and no marker is refused with no write).
pub(crate) fn init_begin<S: SyncSink>(sink: &S) -> Result<InitBeginReply, SlotsCode> {
    let snap = snapshot(sink)?;
    let state = match snap.marker {
        MarkerState::Ok { .. } => "markerOk",
        MarkerState::Newer => "markerNewer",
        MarkerState::Damaged => "markerDamaged",
        MarkerState::Absent { .. } if holds_sync_data(&snap.listing) => "leftoverData",
        MarkerState::Absent { .. } => {
            return Ok(InitBeginReply {
                state: "fresh",
                folder_id: Some(Id26::random()?.as_str().to_owned()),
                slot_id: Some(Id26::random()?.as_str().to_owned()),
            });
        }
    };
    let folder_id = match &snap.marker {
        MarkerState::Ok { folder_id, .. } => Some(folder_id.as_str().to_owned()),
        _ => None,
    };
    Ok(InitBeginReply { state, folder_id, slot_id: None })
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct InitCommitReply {
    /// `created`, `joinExisting` (a marker exists; this call left no slot of its own),
    /// `leftoverData`, `markerNewer` or `markerDamaged`.
    pub(crate) state: &'static str,
}

/// Writes the slot, then the marker. The begin rule is applied again; the slot must be a
/// v1 candidate of `folder_id` named `slot_id` with no `replaces`. A marker that appeared
/// in between wins: this call removes its own slot and answers `joinExisting` (MC-14740).
pub(crate) fn init_commit<S: SyncSink>(
    sink: &S,
    slot: &[u8],
    folder_id: &Id26,
    slot_id: &Id26,
) -> Result<InitCommitReply, SlotsCode> {
    let info = match classify_slot(slot_id, slot.len() as u64, slot, folder_id) {
        SlotClass::Candidate(info) if info.replaces.is_none() => info,
        _ => return Err(SlotsCode::SlotInvalid),
    };
    let snap = snapshot(sink)?;
    match snap.marker {
        MarkerState::Ok { .. } => return Ok(InitCommitReply { state: "joinExisting" }),
        MarkerState::Newer => return Ok(InitCommitReply { state: "markerNewer" }),
        MarkerState::Damaged => return Ok(InitCommitReply { state: "markerDamaged" }),
        MarkerState::Absent { .. } if holds_sync_data(&snap.listing) => {
            return Ok(InitCommitReply { state: "leftoverData" });
        }
        MarkerState::Absent { .. } => {}
    }
    let slot_name = ObjName::Slot(slot_id.clone());
    match sink.create_exclusive(&slot_name, slot) {
        Ok(_) => {}
        Err(SinkError(SinkCode::Exists)) => return Err(SlotsCode::SlotExists),
        Err(_) => return Err(SlotsCode::Io),
    }
    match sink.create_exclusive(&ObjName::Marker, &build_marker_at(folder_id, info.created)) {
        Ok(_) => Ok(InitCommitReply { state: "created" }),
        Err(SinkError(SinkCode::Exists)) => {
            sink.delete_if_size(&slot_name, SLOT_LEN as u64)?;
            Ok(InitCommitReply { state: "joinExisting" })
        }
        Err(_) => {
            let _ = sink.delete_if_size(&slot_name, SLOT_LEN as u64);
            Err(SlotsCode::Io)
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PublishReply {
    pub(crate) flushed: bool,
}

/// Adds one slot. Refused with zero writes when the marker is not ok, any `.rtk` is
/// newer, too many are listed, the slot is not a v1 candidate of the marker's folder, its
/// slotId is present, or `replaces` names a listed candidate whose `created` is not below
/// the new slot's.
pub(crate) fn slot_publish<S: SyncSink>(sink: &S, slot: &[u8]) -> Result<PublishReply, SlotsCode> {
    let snap = snapshot(sink)?;
    let folder = ok_folder(&snap)?;
    let scan = writable_scan(sink, &snap, &folder)?;
    if slot.len() < AT_SLOT + ID_BYTES {
        return Err(SlotsCode::SlotInvalid);
    }
    let slot_id = id_at(slot, AT_SLOT).ok_or(SlotsCode::SlotInvalid)?;
    let SlotClass::Candidate(info) = classify_slot(&slot_id, slot.len() as u64, slot, &folder) else {
        return Err(SlotsCode::SlotInvalid);
    };
    let name = ObjName::Slot(slot_id);
    if snap.listing.valid.iter().any(|(listed, _)| *listed == name) {
        return Err(SlotsCode::SlotExists);
    }
    if let Some(target) = info.replaces.as_ref().and_then(|id| scan.find(id)) {
        if info.created <= target.created {
            return Err(SlotsCode::ReplacesOrder);
        }
    }
    match sink.create_exclusive(&name, slot) {
        Ok(published) => Ok(PublishReply { flushed: published.flushed }),
        Err(SinkError(SinkCode::Exists)) => Err(SlotsCode::SlotExists),
        Err(_) => Err(SlotsCode::Io),
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PruneReply {
    /// Slots now gone: deleted by this call or already absent.
    pub(crate) deleted: Vec<String>,
    /// Slots whose size changed since the listing and were left.
    pub(crate) size_changed: Vec<String>,
}

/// Deletes the candidates `keep` may delete (MC-14742, MC-14745, MC-14747), after
/// re-listing and re-classifying. Refused unless the marker is ok, no slot is newer, `keep`
/// is a present candidate and no candidate names `keep` in `replaces`. Foreign, newer,
/// damaged and stray files are never touched.
pub(crate) fn slots_prune<S: SyncSink>(sink: &S, keep: &Id26) -> Result<PruneReply, SlotsCode> {
    let snap = snapshot(sink)?;
    let folder = ok_folder(&snap)?;
    let scan = writable_scan(sink, &snap, &folder)?;
    let keeper = scan.find(keep).ok_or(SlotsCode::KeepNotCandidate)?.clone();
    if scan.candidates.iter().any(|c| c.info.replaces.as_ref() == Some(keep)) {
        return Err(SlotsCode::KeepNamed);
    }
    let mut reply = PruneReply { deleted: Vec::new(), size_changed: Vec::new() };
    for victim in scan.candidates.iter().map(|c| &c.info).filter(|info| info.slot_id != *keep) {
        if !keeper.may_delete(victim) {
            continue;
        }
        let id = victim.slot_id.as_str().to_owned();
        match sink.delete_if_size(&ObjName::Slot(victim.slot_id.clone()), victim.size)? {
            Deleted::Deleted | Deleted::Absent => reply.deleted.push(id),
            Deleted::SizeChanged => reply.size_changed.push(id),
        }
    }
    Ok(reply)
}

// ---------------------------------------------------------------- commands
//
// Test-only until the settings screen exists: nothing in the page calls them yet.

fn gate() -> Result<(), String> {
    crate::folder_fs::platform_gate(cfg!(desktop)).map_err(|code| super::SyncCode::from(code).as_str().to_owned())
}

/// The sink over the bound folder, built on a blocking thread.
fn with_bound_sink<T>(
    app: &AppHandle,
    body: impl FnOnce(&FolderSink) -> Result<T, SlotsCode>,
) -> Result<T, SlotsCode> {
    use tauri::Manager;

    use super::record::{record_path, SyncState};

    let record = record_path(app).map_err(|_| SlotsCode::Io)?;
    let state = app.state::<SyncState>();
    let opener = |canon: &str, tag: Tag8| folder_sink::open_bound_in(app, canon, tag);
    run_on_bound_sink_using(&state, &record, opener, body)
}

/// `run_on_bound_sink_using` with the PC's opener. It takes the run lock first and holds it to
/// the end of `body`, so a slot command never overlaps a session's run (`busy`); a session's
/// own unlock calls come before it opens.
pub(crate) fn run_on_bound_sink<T>(
    state: &super::record::SyncState,
    record_path: &std::path::Path,
    body: impl FnOnce(&FolderSink) -> Result<T, SlotsCode>,
) -> Result<T, SlotsCode> {
    run_on_bound_sink_using(state, record_path, folder_sink::open_bound, body)
}

/// Runs `body` on the sink of the bound folder under the run lock. The opener gets the bound
/// root and the device tag.
pub(crate) fn run_on_bound_sink_using<T>(
    state: &super::record::SyncState,
    record_path: &std::path::Path,
    opener: impl FnOnce(&str, Tag8) -> Result<FolderSink, SinkError>,
    body: impl FnOnce(&FolderSink) -> Result<T, SlotsCode>,
) -> Result<T, SlotsCode> {
    use crate::durable_write::RealOps;

    let _run = state.begin_run().map_err(|_| SlotsCode::Busy)?;
    let canon = state.bound_canon(&RealOps, record_path).ok_or(SlotsCode::NotBound)?;
    let tag = state.device_tag(&RealOps, record_path).map_err(|_| SlotsCode::Io)?;
    let tag = Tag8::parse(&tag).ok_or(SlotsCode::Io)?;
    let sink = opener(&canon, tag).map_err(|error| {
        if folder_sink::access_lost(&canon, error) {
            SlotsCode::AccessLost
        } else {
            SlotsCode::Io
        }
    })?;
    body(&sink)
}

async fn run<T, B>(app: AppHandle, body: B) -> Result<T, String>
where
    T: Send + 'static,
    B: FnOnce(&FolderSink) -> Result<T, SlotsCode> + Send + 'static,
{
    gate()?;
    tauri::async_runtime::spawn_blocking(move || with_bound_sink(&app, body))
        .await
        .map_err(|_| SlotsCode::Io.as_str().to_owned())?
        .map_err(|code| code.as_str().to_owned())
}

fn parse_id(text: &str) -> Result<Id26, String> {
    Id26::parse(text).ok_or_else(|| SlotsCode::SlotInvalid.as_str().to_owned())
}

fn parse_slot(text: &str) -> Result<Vec<u8>, String> {
    STANDARD.decode(text).map_err(|_| SlotsCode::SlotInvalid.as_str().to_owned())
}

#[tauri::command]
pub(crate) async fn sync_folder_slots_list(app: AppHandle) -> Result<SlotsReply, String> {
    run(app, |sink| slots_list(sink)).await
}

#[tauri::command]
pub(crate) async fn sync_folder_init_begin(app: AppHandle) -> Result<InitBeginReply, String> {
    run(app, |sink| init_begin(sink)).await
}

#[tauri::command]
pub(crate) async fn sync_folder_init_commit(
    app: AppHandle,
    slot: String,
    folder_id: String,
    slot_id: String,
) -> Result<InitCommitReply, String> {
    let (slot, folder_id, slot_id) = (parse_slot(&slot)?, parse_id(&folder_id)?, parse_id(&slot_id)?);
    run(app, move |sink| init_commit(sink, &slot, &folder_id, &slot_id)).await
}

#[tauri::command]
pub(crate) async fn sync_folder_slot_publish(app: AppHandle, slot: String) -> Result<PublishReply, String> {
    let slot = parse_slot(&slot)?;
    run(app, move |sink| slot_publish(sink, &slot)).await
}

#[tauri::command]
pub(crate) async fn sync_folder_slots_prune(app: AppHandle, keep: String) -> Result<PruneReply, String> {
    let keep = parse_id(&keep)?;
    run(app, move |sink| slots_prune(sink, &keep)).await
}
