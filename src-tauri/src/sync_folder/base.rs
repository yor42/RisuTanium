//! The base record of the sync folder (#410), device state under `<app_local_data>`:
//! `sync-base-<folderId>.json` and the table files `sync-base-<folderId>-<gen>.table`.
//!
//! `{"v":1,"folderId":...,"base":{snapId,state,manifestOid,lineage,tableGen,tableCheck}|null,
//! "pending":null|{kind,snapId,packs,startedAt,choice?,tableGen?,tableCheck?,baseState?},
//! "verifyFailed":[snapId],"bad":{},"seen":{},"gc":{},"runSeq":n}`. `choice` and every
//! unknown member of a push `pending` is carried verbatim; `bad`, `seen` and `gc` are objects
//! whose members a later stage defines. There is no `root` member: a root is present by its
//! name.
//!
//! A pull `pending` (`kind` `pull`) holds typed members instead: `target`, `pre`,
//! `replacing`, `committing`, `landed` and `sideStarted`, plus the `packs` a push pending
//! handed on. Their sub-objects refuse unknown members, and a pull pending refuses any other
//! unknown member; a push pending refuses the pull members. A push record is written with
//! none of them, byte for byte as before.
//!
//! The commit of a pull adds `baseState`, `lineage` and `omittedList` (written by
//! `commit_pull`, cleared by `uncommit_pull`), a side id in `sideStarted` and a `failed`
//! count per `replacing` entry. `sideStarted` is `false` while no side is being written (the
//! form S4a wrote and `begin_pull` still writes), absent or `null` read the same, a string is
//! the side's id, and `true` makes the record unparsable. `failed` is absent at zero.
//!
//! The top-level `flushOwed` is `true` from a dropped pull until the next pull advances: the
//! dropped run's files may not be flushed, so the next run flushes the ones it finds equal too.
//! It is absent otherwise, so a record that never owed anything is written as before.
//!
//! Decode order: missing, read failure, unparsable (over the cap, invalid JSON, a top-level
//! value that is not an object, a `v` that is not a positive integer), a newer `v`, then the
//! strict v1 shape, whose violations (a shape violation, another folder's id) are unparsable
//! too, so a `v` above 1 is newer whatever else the record holds. An unparsable or newer
//! record stays byte for byte: nothing here rewrites it, and a cleanup runs only over a
//! parsed v1 record (`BaseState::Ok`) or, for the stage directories, a missing one.
//!
//! The table is opaque bytes from the page; this module hashes it (`tableCheck`, SHA-256
//! as lower-case hex) and never parses it. The commit point of a push is one record write
//! that names the table generation, and it comes after that table file is durable.
//! `verifyFailed` is top-level: `begin_push` never touches it, only the advance of a root
//! that supersedes an entry clears it, and a base never names a `verifyFailed` id. A root's
//! `supersedes` is read at the advance for that clear and is not stored in the record; the
//! next push reads it from the base root, which its preconditions require to be present.
//!
//! Every error is a static code; no reply carries a path or a file system message.

// The first non-test caller of most items is a later stage.
#![cfg_attr(not(test), allow(dead_code))]

use std::collections::BTreeMap;
use std::fmt;
use std::io::Read;
use std::path::{Path, PathBuf};

use ring::digest::{digest, SHA256};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use super::sink::{Deleted, Id26, Listing, ObjName, SyncSink, Tag8};
use crate::durable_write::FileOps;
use crate::folder_fs::held_file::{write_durable, TempNames};

pub(crate) const BASE_PREFIX: &str = "sync-base-";
/// Inside the `sync-base-*` deny glob, disjoint from the record's and the store's temp names.
pub(crate) const BASE_TEMP_PREFIX: &str = "sync-base-tmp-";
const BASE_TEMPS: TempNames = TempNames::new(BASE_TEMP_PREFIX);
const TABLE_SUFFIX: &str = ".table";
/// The largest record the reader accepts, and so the largest the writer produces.
pub(crate) const BASE_READ_CAP: usize = 8 * 1024 * 1024;
/// The largest table file the reader accepts.
pub(crate) const TABLE_READ_CAP: usize = 256 * 1024 * 1024;
pub(crate) const LINEAGE_CAP: usize = 256;
/// The most entries one list of a pull pending (`replacing`, `omitted`, `sides`) may hold.
pub(crate) const PULL_LIST_CAP: usize = 1 << 20;
/// The longest asset `ref` of an entry of a pull pending, in bytes: the key bound of every
/// sync_folder command (`push::KEY_CAP`), so a key those commands take always fits the record.
pub(crate) const ASSET_REF_CAP: usize = 4096;
/// The longest inlay or side `ref`, and the longest `pre.sides` id, in bytes: an inlay id with a
/// meta key and every side id are far shorter.
pub(crate) const REF_CAP: usize = 1024;
pub(crate) const VERIFY_FAILED_CAP: usize = 256;
const TOKEN_CAP: usize = 128;

/// Why a base operation refused. The strings are the wire codes.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum BaseErr {
    Io,
    /// A step out of order, or a snapId in `verifyFailed` offered as the new base.
    Order,
    /// An entry that contradicts the one the record already holds for the same ref.
    Conflict,
}

impl BaseErr {
    pub(crate) const fn as_str(self) -> &'static str {
        match self {
            BaseErr::Io => "io",
            BaseErr::Order => "order",
            BaseErr::Conflict => "conflict",
        }
    }
}

impl fmt::Debug for BaseErr {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

pub(crate) fn base_file_name(folder: &Id26) -> String {
    format!("{BASE_PREFIX}{}.json", folder.as_str())
}

pub(crate) fn table_file_name(folder: &Id26, gen: u64) -> String {
    format!("{BASE_PREFIX}{}-{gen}{TABLE_SUFFIX}", folder.as_str())
}

/// The generation of a table file name of `folder`, `None` for any other name.
fn table_gen_of(folder: &Id26, name: &str) -> Option<u64> {
    let rest = name.strip_prefix(BASE_PREFIX)?.strip_prefix(folder.as_str())?.strip_prefix('-')?;
    let digits = rest.strip_suffix(TABLE_SUFFIX)?;
    if digits.is_empty() || digits.len() > 20 || !digits.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    digits.parse().ok()
}

/// A token the page minted: state digests, oids and checks, in a bounded alphabet.
pub(crate) fn is_token(text: &str) -> bool {
    !text.is_empty() && text.len() <= TOKEN_CAP && text.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

fn is_id(text: &str) -> bool {
    Id26::parse(text).is_some()
}

fn hex_of(bytes: &[u8]) -> String {
    const DIGITS: &[u8; 16] = b"0123456789abcdef";
    let mut out = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        out.push(DIGITS[usize::from(byte >> 4)] as char);
        out.push(DIGITS[usize::from(byte & 15)] as char);
    }
    out
}

/// `tableCheck`: SHA-256 of the table bytes as lower-case hex.
pub(crate) fn table_check_of(bytes: &[u8]) -> String {
    hex_of(digest(&SHA256, bytes).as_ref())
}

/// The root this PC last agreed with.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(crate) struct BaseInfo {
    pub(crate) snap_id: String,
    pub(crate) state: String,
    pub(crate) manifest_oid: String,
    pub(crate) lineage: Vec<String>,
    pub(crate) table_gen: u64,
    pub(crate) table_check: String,
}

/// What a ref of a pull names: a store asset key, an inlay id or a side id.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum RefKind {
    Asset,
    Inlay,
    Side,
}

/// The root a pull fetches.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(crate) struct PullTarget {
    pub(crate) state: String,
    pub(crate) manifest_oid: String,
}

/// What the target left out, and this PC's value for it when the pull decided.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(crate) struct OmittedRef {
    pub(crate) kind: RefKind,
    #[serde(rename = "ref")]
    pub(crate) reference: String,
    pub(crate) oid: Option<String>,
}

/// This PC as the pull decided: its state, its manifest, the store sequence the decision
/// read, its side oids (`unreadable` for a side it could not read) and the omitted refs.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(crate) struct PullPre {
    pub(crate) state: String,
    pub(crate) manifest_oid: String,
    pub(crate) base_seq: u64,
    pub(crate) sides: BTreeMap<String, String>,
    pub(crate) omitted: Vec<OmittedRef>,
}

/// An item this PC holds that the pull will replace after its commit.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(crate) struct Replacing {
    #[serde(rename = "ref")]
    pub(crate) reference: String,
    pub(crate) kind: RefKind,
    pub(crate) pre_oid: Option<String>,
    pub(crate) target_oid: String,
    /// How many times a write of this item failed in a recovery run; absent at zero.
    #[serde(default, skip_serializing_if = "is_zero")]
    pub(crate) failed: u32,
}

fn is_zero(count: &u32) -> bool {
    *count == 0
}

/// `pending.sideStarted` of a pull: `false` while no side is being written, otherwise the id of the side whose
/// write began. Absent and `null` read as `false` (the `Option` around it); `true` and any other type do not parse.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum SideMark {
    Idle,
    Side(String),
}

impl Serialize for SideMark {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        match self {
            SideMark::Idle => serializer.serialize_bool(false),
            SideMark::Side(id) => serializer.serialize_str(id),
        }
    }
}

impl<'de> Deserialize<'de> for SideMark {
    fn deserialize<D: serde::Deserializer<'de>>(deserializer: D) -> Result<SideMark, D::Error> {
        match Value::deserialize(deserializer)? {
            Value::Bool(false) => Ok(SideMark::Idle),
            Value::String(id) => Ok(SideMark::Side(id)),
            _ => Err(serde::de::Error::custom("sideStarted is false or a side id")),
        }
    }
}

/// Why a pull cannot begin over the record. The page-facing codes are `session.rs`'s.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum PullRefusal {
    /// A pull pending is already there.
    PullPending,
    /// A push pending that carries a `choice`.
    NeedsChoice,
    /// A push pending whose root is in the folder and has not failed verification.
    Order,
    /// A body that could not be read back from the record.
    Invalid,
}

/// An in-flight push or pull. The members of a pull are typed; any other member of a push
/// rides in `rest`.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Pending {
    pub(crate) kind: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) snap_id: Option<String>,
    #[serde(default)]
    pub(crate) packs: Vec<String>,
    #[serde(default)]
    pub(crate) started_at: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) choice: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) table_gen: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) table_check: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) base_state: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) target: Option<PullTarget>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) pre: Option<PullPre>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) replacing: Option<Vec<Replacing>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) committing: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) landed: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) side_started: Option<SideMark>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) lineage: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) omitted_list: Option<String>,
    #[serde(flatten)]
    pub(crate) rest: Map<String, Value>,
}

fn ref_valid(kind: RefKind, text: &str) -> bool {
    let cap = if kind == RefKind::Asset { ASSET_REF_CAP } else { REF_CAP };
    !text.is_empty() && text.len() <= cap
}

pub(crate) fn side_id_valid(text: &str) -> bool {
    !text.is_empty() && text.len() <= REF_CAP
}

fn oid_valid(oid: &Option<String>) -> bool {
    oid.as_deref().map_or(true, is_token)
}

impl Pending {
    fn pull_members(&self) -> bool {
        self.target.is_some()
            || self.pre.is_some()
            || self.replacing.is_some()
            || self.committing.is_some()
            || self.landed.is_some()
            || self.side_started.is_some()
            || self.lineage.is_some()
            || self.omitted_list.is_some()
    }

    /// The side whose write began, `None` while none did.
    pub(crate) fn side_started_id(&self) -> Option<&str> {
        match &self.side_started {
            Some(SideMark::Side(id)) => Some(id),
            _ => None,
        }
    }

    /// The shape rules of a pending record: a push pending carries no pull member, a pull
    /// pending carries no unknown member and its typed members meet their caps.
    fn valid(&self) -> bool {
        let common = !self.kind.is_empty()
            && self.kind.len() <= 16
            && self.kind.bytes().all(|b| b.is_ascii_lowercase())
            && self.snap_id.as_deref().map_or(true, is_id)
            && ids_valid(&self.packs, usize::MAX)
            && self.table_check.as_deref().map_or(true, is_token)
            && self.base_state.as_deref().map_or(true, is_token);
        if !common {
            return false;
        }
        if self.kind != "pull" {
            return !self.pull_members();
        }
        if !self.rest.is_empty() {
            return false;
        }
        let target = self.target.as_ref().map_or(true, |t| is_token(&t.state) && is_token(&t.manifest_oid));
        let pre = self.pre.as_ref().map_or(true, |pre| {
            is_token(&pre.state)
                && is_token(&pre.manifest_oid)
                && pre.sides.len() <= PULL_LIST_CAP
                && pre.sides.iter().all(|(id, oid)| side_id_valid(id) && is_token(oid))
                && pre.omitted.len() <= PULL_LIST_CAP
                && pre.omitted.iter().all(|o| ref_valid(o.kind, &o.reference) && oid_valid(&o.oid))
        });
        let replacing = self.replacing.as_ref().map_or(true, |list| {
            list.len() <= PULL_LIST_CAP
                && list.iter().all(|r| ref_valid(r.kind, &r.reference) && oid_valid(&r.pre_oid) && is_token(&r.target_oid))
        });
        let commit = self.lineage.as_ref().map_or(true, |lineage| ids_valid(lineage, LINEAGE_CAP))
            && self.omitted_list.as_deref().map_or(true, is_token)
            && match &self.side_started {
                Some(SideMark::Side(id)) => side_id_valid(id),
                _ => true,
            };
        target && pre && replacing && commit
    }
}

/// A strict v1 base record. The field order is the written key order.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(crate) struct BaseFile {
    pub(crate) v: u8,
    pub(crate) folder_id: String,
    pub(crate) base: Option<BaseInfo>,
    pub(crate) pending: Option<Pending>,
    pub(crate) verify_failed: Vec<String>,
    pub(crate) bad: Map<String, Value>,
    pub(crate) seen: Map<String, Value>,
    pub(crate) gc: Map<String, Value>,
    pub(crate) run_seq: u64,
    /// Set by `drop_pull`, cleared by `advance_pull`: files an earlier pull run wrote may not be flushed yet, so the
    /// next pull flushes the ones it finds already equal as well. Absent when nothing is owed.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) flush_owed: Option<bool>,
}

pub(crate) fn ids_valid(ids: &[String], cap: usize) -> bool {
    ids.len() <= cap && ids.iter().all(|id| is_id(id))
}

impl BaseFile {
    /// A new v1 record: no base, nothing pending.
    pub(crate) fn fresh(folder: &Id26) -> BaseFile {
        BaseFile {
            v: 1,
            folder_id: folder.as_str().to_owned(),
            base: None,
            pending: None,
            verify_failed: Vec::new(),
            bad: Map::new(),
            seen: Map::new(),
            gc: Map::new(),
            run_seq: 0,
            flush_owed: None,
        }
    }

    /// The shape rules a decoded record must meet for `folder`.
    pub(crate) fn valid_for(&self, folder: &Id26) -> bool {
        if self.v != 1 || self.folder_id != folder.as_str() || !ids_valid(&self.verify_failed, VERIFY_FAILED_CAP) {
            return false;
        }
        if let Some(base) = &self.base {
            let ok = is_id(&base.snap_id)
                && is_token(&base.state)
                && is_token(&base.manifest_oid)
                && is_token(&base.table_check)
                && ids_valid(&base.lineage, LINEAGE_CAP)
                && !self.verify_failed.contains(&base.snap_id);
            if !ok {
                return false;
            }
        }
        if let Some(pending) = &self.pending {
            if !pending.valid() {
                return false;
            }
        }
        true
    }

    /// Starts a push of `snap`: pending becomes durable state before the first pack. An
    /// existing push pending hands only its packs on, and `choice` is what the caller
    /// gives now; the table generation, its check and the base state are cleared, so a
    /// later prepare names a fresh generation. `verifyFailed` and `base` are untouched.
    pub(crate) fn begin_push(&mut self, snap: &Id26, choice: Option<Value>, started_at: u64) {
        let packs = match &self.pending {
            Some(prior) if prior.kind == "push" => prior.packs.clone(),
            _ => Vec::new(),
        };
        self.pending = Some(Pending {
            kind: "push".to_owned(),
            snap_id: Some(snap.as_str().to_owned()),
            packs,
            started_at,
            choice,
            table_gen: None,
            table_check: None,
            base_state: None,
            target: None,
            pre: None,
            replacing: None,
            committing: None,
            landed: None,
            side_started: None,
            lineage: None,
            omitted_list: None,
            rest: Map::new(),
        });
    }

    /// Why a pull cannot begin over this record, in the order the page is told: a pull
    /// pending, a push pending with a `choice`, a push pending whose root `root_present`
    /// finds in the folder and that has not failed verification.
    pub(crate) fn pull_refusal(&self, root_present: &dyn Fn(&Id26) -> bool) -> Option<PullRefusal> {
        let pending = self.pending.as_ref()?;
        if pending.kind == "pull" {
            return Some(PullRefusal::PullPending);
        }
        if pending.kind != "push" {
            return None;
        }
        if pending.choice.is_some() {
            return Some(PullRefusal::NeedsChoice);
        }
        let live = pending.snap_id.as_deref().and_then(Id26::parse).is_some_and(|snap| root_present(&snap) && !self.is_verify_failed(&snap));
        live.then_some(PullRefusal::Order)
    }

    /// Starts the pull of `snap`: pending becomes durable state before the first local
    /// write. A push pending whose root is absent or failed verification hands its packs on;
    /// every refusal changes nothing. Answers the packs handed on. `base`, `verifyFailed`
    /// and the rest of the record are untouched.
    pub(crate) fn begin_pull(
        &mut self,
        snap: &Id26,
        target: PullTarget,
        pre: PullPre,
        root_present: &dyn Fn(&Id26) -> bool,
        started_at: u64,
    ) -> Result<usize, PullRefusal> {
        if let Some(refusal) = self.pull_refusal(root_present) {
            return Err(refusal);
        }
        let packs = self.pending.iter().filter(|prior| prior.kind == "push").flat_map(|prior| prior.packs.clone()).collect::<Vec<_>>();
        let pending = Pending {
            kind: "pull".to_owned(),
            snap_id: Some(snap.as_str().to_owned()),
            packs,
            started_at,
            choice: None,
            table_gen: None,
            table_check: None,
            base_state: None,
            target: Some(target),
            pre: Some(pre),
            replacing: Some(Vec::new()),
            committing: Some(false),
            landed: Some(false),
            side_started: Some(SideMark::Idle),
            lineage: None,
            omitted_list: None,
            rest: Map::new(),
        };
        if !pending.valid() {
            return Err(PullRefusal::Invalid);
        }
        let carried = pending.packs.len();
        self.pending = Some(pending);
        Ok(carried)
    }

    /// The snapId a pull pending of this record names.
    pub(crate) fn pull_snap(&self) -> Option<Id26> {
        let pending = self.pending.as_ref().filter(|pending| pending.kind == "pull")?;
        pending.snap_id.as_deref().and_then(Id26::parse)
    }

    /// Names an item the pull will replace, once per (kind, ref). Answers whether the entry
    /// was added: an identical entry is already there (nothing to write); a different one
    /// for the same (kind, ref) is a conflict; a list at its cap, or an entry whose ref or oid breaks
    /// the record's bounds (`ASSET_REF_CAP`, `REF_CAP`), is `io`; without a pull pending the call is `order`.
    pub(crate) fn add_replacing(&mut self, entry: Replacing) -> Result<bool, BaseErr> {
        let Some(pending) = self.pending.as_mut().filter(|pending| pending.kind == "pull") else {
            return Err(BaseErr::Order);
        };
        let list = pending.replacing.get_or_insert_with(Vec::new);
        if let Some(held) = list.iter().find(|held| held.kind == entry.kind && held.reference == entry.reference) {
            // A retried entry is the same item whatever the recovery counted since: `failed` is not compared.
            return if held.pre_oid == entry.pre_oid && held.target_oid == entry.target_oid { Ok(false) } else { Err(BaseErr::Conflict) };
        }
        if list.len() >= PULL_LIST_CAP || !ref_valid(entry.kind, &entry.reference) || !oid_valid(&entry.pre_oid) || !is_token(&entry.target_oid) {
            return Err(BaseErr::Io);
        }
        // The count is the record's own: the page cannot name one.
        list.push(Replacing { failed: 0, ..entry });
        Ok(true)
    }

    fn pull_pending_mut(&mut self) -> Result<&mut Pending, BaseErr> {
        self.pending.as_mut().filter(|pending| pending.kind == "pull").ok_or(BaseErr::Order)
    }

    /// N16: the pull starts to commit, with what its base will adopt (`baseState`, `lineage`, the staged
    /// omitted-units list or `None`). A pull pending that is already committing or landed, and any other
    /// record state, is `order`; members that would make the record unparsable are `io`. Nothing changes on an error.
    pub(crate) fn commit_pull(&mut self, base_state: &str, lineage: &[String], omitted_list: Option<&str>) -> Result<(), BaseErr> {
        let pending = self.pull_pending_mut()?;
        if pending.committing == Some(true) || pending.landed == Some(true) {
            return Err(BaseErr::Order);
        }
        if !is_token(base_state) || !ids_valid(lineage, LINEAGE_CAP) || !omitted_list.map_or(true, is_token) {
            return Err(BaseErr::Io);
        }
        pending.committing = Some(true);
        pending.base_state = Some(base_state.to_owned());
        pending.lineage = Some(lineage.to_vec());
        pending.omitted_list = omitted_list.map(str::to_owned);
        Ok(())
    }

    /// N17: a commit that did not happen is undone, the members N16 wrote cleared. Not committing, or landed: `order`.
    pub(crate) fn uncommit_pull(&mut self) -> Result<(), BaseErr> {
        let pending = self.pull_pending_mut()?;
        if pending.committing != Some(true) || pending.landed == Some(true) {
            return Err(BaseErr::Order);
        }
        pending.committing = Some(false);
        pending.base_state = None;
        pending.lineage = None;
        pending.omitted_list = None;
        Ok(())
    }

    /// N18: the commit is durable. Answers whether the record changed: a pull already landed is `Ok(false)`, a pull
    /// that is not committing is `order`.
    pub(crate) fn land_pull(&mut self) -> Result<bool, BaseErr> {
        let pending = self.pull_pending_mut()?;
        if pending.landed == Some(true) {
            return Ok(false);
        }
        if pending.committing != Some(true) {
            return Err(BaseErr::Order);
        }
        pending.landed = Some(true);
        Ok(true)
    }

    /// N19: the side whose write begins, durable before it does. A pull that is not landed is `order`.
    pub(crate) fn start_side(&mut self, side: &str) -> Result<(), BaseErr> {
        let pending = self.pull_pending_mut()?;
        if pending.landed != Some(true) {
            return Err(BaseErr::Order);
        }
        if !side_id_valid(side) {
            return Err(BaseErr::Io);
        }
        pending.side_started = Some(SideMark::Side(side.to_owned()));
        Ok(())
    }

    /// N20: one more failed write of an item the pull names. A pull that is not landed is `order`; an item the
    /// record does not name is a `conflict`, and no entry is made for it.
    pub(crate) fn fail_item(&mut self, kind: RefKind, reference: &str) -> Result<(), BaseErr> {
        let pending = self.pull_pending_mut()?;
        if pending.landed != Some(true) {
            return Err(BaseErr::Order);
        }
        let entry = pending
            .replacing
            .as_mut()
            .and_then(|list| list.iter_mut().find(|held| held.kind == kind && held.reference == reference))
            .ok_or(BaseErr::Conflict)?;
        entry.failed = entry.failed.saturating_add(1);
        Ok(())
    }

    /// What N21 adopts, checked: the pull's snapId and the `state`, manifest oid and lineage its base takes. A pull
    /// that is not landed, a snapId in `verifyFailed` (a base never names one) or no pull pending is `order`; a landed
    /// pull without its `baseState` or `lineage` is a `conflict`.
    fn pull_adoption(&self) -> Result<(Id26, String, String, Vec<String>), BaseErr> {
        let pending = self.pending.as_ref().filter(|pending| pending.kind == "pull").ok_or(BaseErr::Order)?;
        if pending.landed != Some(true) {
            return Err(BaseErr::Order);
        }
        let snap = pending.snap_id.as_deref().and_then(Id26::parse).ok_or(BaseErr::Conflict)?;
        if self.is_verify_failed(&snap) {
            return Err(BaseErr::Order);
        }
        match (&pending.base_state, &pending.lineage, &pending.target) {
            (Some(state), Some(lineage), Some(target)) => Ok((snap, state.clone(), target.manifest_oid.clone(), lineage.clone())),
            _ => Err(BaseErr::Conflict),
        }
    }

    /// N21: the landed pull becomes the base, with table generation `gen` named by `check`; pending clears. Answers
    /// the generation the old base named when it is no longer the base's.
    pub(crate) fn advance_pull(&mut self, gen: u64, check: &str) -> Result<Option<u64>, BaseErr> {
        let (snap, state, manifest_oid, lineage) = self.pull_adoption()?;
        let old_gen = self.base.as_ref().map(|base| base.table_gen).filter(|old| *old != gen);
        self.base = Some(BaseInfo { snap_id: snap.as_str().to_owned(), state, manifest_oid, lineage, table_gen: gen, table_check: check.to_owned() });
        self.pending = None;
        // The run that advances flushed what it wrote and what it found equal while `flush_owed` was set.
        self.flush_owed = None;
        Ok(old_gen)
    }

    /// Clears a pull pending that has not started to commit and records that its writes may be unflushed
    /// (`flush_owed`). Answers the snapId it named. No pull pending, or one that is committing: `order`, nothing changed.
    pub(crate) fn drop_pull(&mut self) -> Result<Option<Id26>, BaseErr> {
        let snap = match &self.pending {
            Some(pending) if pending.kind == "pull" && pending.committing != Some(true) => self.pull_snap(),
            _ => return Err(BaseErr::Order),
        };
        self.pending = None;
        self.flush_owed = Some(true);
        Ok(snap)
    }

    /// Names a pack of the pending push, once. Without a pending push: `order`.
    pub(crate) fn add_pack(&mut self, pack: &Id26) -> Result<(), BaseErr> {
        match &mut self.pending {
            Some(pending) if pending.kind == "push" => {
                if !pending.packs.iter().any(|p| p == pack.as_str()) {
                    pending.packs.push(pack.as_str().to_owned());
                }
                Ok(())
            }
            _ => Err(BaseErr::Order),
        }
    }

    /// Names the table generation of the pending push and the `base.state` it will adopt;
    /// `base_state: None` keeps the value already recorded (a root-only publish).
    pub(crate) fn prepare(&mut self, gen: u64, check: &str, base_state: Option<&str>) -> Result<(), BaseErr> {
        match &mut self.pending {
            Some(pending) if pending.kind == "push" => {
                // Keeping needs a recorded value: a prepare that names no state could
                // never be adopted.
                if base_state.is_none() && pending.base_state.is_none() {
                    return Err(BaseErr::Order);
                }
                pending.table_gen = Some(gen);
                pending.table_check = Some(check.to_owned());
                if let Some(state) = base_state {
                    pending.base_state = Some(state.to_owned());
                }
                Ok(())
            }
            _ => Err(BaseErr::Order),
        }
    }

    /// Replaces the table of the base (an own-tip repair that dropped a rotted entry); the
    /// base is otherwise unchanged. Answers the generation the base named before, when it
    /// is no longer the base's. Without a base: `order`.
    pub(crate) fn set_base_table(&mut self, gen: u64, check: &str) -> Result<Option<u64>, BaseErr> {
        let Some(base) = &mut self.base else {
            return Err(BaseErr::Order);
        };
        let old = Some(base.table_gen).filter(|old| *old != gen);
        base.table_gen = gen;
        base.table_check = check.to_owned();
        Ok(old)
    }

    /// Records a root that failed verification. The base and the pending push stay.
    pub(crate) fn mark_verify_failed(&mut self, snap: &Id26) {
        if !self.verify_failed.iter().any(|id| id == snap.as_str()) {
            self.verify_failed.push(snap.as_str().to_owned());
            if self.verify_failed.len() > VERIFY_FAILED_CAP {
                self.verify_failed.remove(0);
            }
        }
    }

    /// Whether `snap` is a root this PC found failing verification.
    pub(crate) fn is_verify_failed(&self, snap: &Id26) -> bool {
        self.verify_failed.iter().any(|id| id == snap.as_str())
    }

    /// The base advance: `snap` becomes the base with the pending push's state, table and
    /// check; `verifyFailed` loses what the root supersedes; pending clears. A snapId in
    /// `verifyFailed`, no pending push, another pending snapId or an unprepared pending
    /// is `order` and changes nothing. Answers the table generation the old base named
    /// when it is no longer the base's.
    pub(crate) fn advance(
        &mut self,
        snap: &Id26,
        manifest_oid: &str,
        lineage: &[String],
        supersedes: &[String],
    ) -> Result<Option<u64>, BaseErr> {
        if self.is_verify_failed(snap) {
            return Err(BaseErr::Order);
        }
        let Some(pending) = &self.pending else {
            return Err(BaseErr::Order);
        };
        if pending.kind != "push" || pending.snap_id.as_deref() != Some(snap.as_str()) {
            return Err(BaseErr::Order);
        }
        let (Some(gen), Some(check), Some(state)) =
            (pending.table_gen, pending.table_check.clone(), pending.base_state.clone())
        else {
            return Err(BaseErr::Order);
        };
        if !is_token(manifest_oid) || !ids_valid(lineage, LINEAGE_CAP) || !ids_valid(supersedes, usize::MAX) {
            return Err(BaseErr::Order);
        }
        let old_gen = self.base.as_ref().map(|base| base.table_gen).filter(|old| *old != gen);
        self.base = Some(BaseInfo {
            snap_id: snap.as_str().to_owned(),
            state,
            manifest_oid: manifest_oid.to_owned(),
            lineage: lineage.to_vec(),
            table_gen: gen,
            table_check: check,
        });
        self.verify_failed.retain(|id| !supersedes.contains(id));
        self.pending = None;
        Ok(old_gen)
    }
}

/// What reading the base record found.
#[derive(Clone, Debug, PartialEq)]
pub(crate) enum BaseState {
    Missing,
    Ok(BaseFile),
    /// The open or the read failed for a reason other than "not found". The bytes may be valid.
    ReadFailed,
    /// Not parsable as a v1 record of this folder: stops with `base-damaged`, kept.
    Damaged,
    /// A `v` above 1: stops with `newer`, kept.
    Newer,
}

/// The state of the bytes of an existing, fully read record of `folder`.
pub(crate) fn decode_base(bytes: &[u8], folder: &Id26) -> BaseState {
    if bytes.len() > BASE_READ_CAP {
        return BaseState::Damaged;
    }
    let Ok(Value::Object(top)) = serde_json::from_slice::<Value>(bytes) else {
        return BaseState::Damaged;
    };
    match top.get("v").and_then(Value::as_u64) {
        Some(1) => {}
        Some(v) if v > 1 => return BaseState::Newer,
        _ => return BaseState::Damaged,
    }
    match serde_json::from_value::<BaseFile>(Value::Object(top)) {
        Ok(file) if file.valid_for(folder) => BaseState::Ok(file),
        _ => BaseState::Damaged,
    }
}

/// A table file read back against its `tableCheck`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum TableState {
    Ok(Vec<u8>),
    Missing,
    /// Unreadable, over the cap or not matching the recorded check.
    Damaged,
}

/// The base record and table files of one folder in the app's local data directory.
pub(crate) struct BaseStore {
    dir: PathBuf,
    folder: Id26,
}

fn read_capped<O: FileOps>(ops: &O, path: &Path, cap: usize) -> Result<Option<Vec<u8>>, ()> {
    let mut reader = match ops.open_read(path) {
        Ok(reader) => reader,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(_) => return Err(()),
    };
    let mut bytes = Vec::new();
    match (&mut reader).take(cap as u64 + 1).read_to_end(&mut bytes) {
        Ok(_) => Ok(Some(bytes)),
        Err(_) => Err(()),
    }
}

fn durable<O: FileOps>(ops: &O, path: &Path, bytes: &[u8]) -> Result<(), BaseErr> {
    #[cfg(windows)]
    let written = write_durable(ops, path, bytes, BASE_TEMPS, "sync base", &mut None);
    #[cfg(not(windows))]
    let written = write_durable(ops, path, bytes, BASE_TEMPS, "sync base");
    // A failed directory flush is `Ok(false)`: the replace happened.
    written.map(|_| ()).map_err(|_| BaseErr::Io)
}

impl BaseStore {
    pub(crate) fn new(dir: &Path, folder: &Id26) -> BaseStore {
        BaseStore { dir: dir.to_path_buf(), folder: folder.clone() }
    }

    /// The directory the record, its tables and the stage root live in.
    pub(crate) fn dir(&self) -> &Path {
        &self.dir
    }

    pub(crate) fn record_path(&self) -> PathBuf {
        self.dir.join(base_file_name(&self.folder))
    }

    pub(crate) fn table_path(&self, gen: u64) -> PathBuf {
        self.dir.join(table_file_name(&self.folder, gen))
    }

    pub(crate) fn read<O: FileOps>(&self, ops: &O) -> BaseState {
        match read_capped(ops, &self.record_path(), BASE_READ_CAP) {
            Ok(None) => BaseState::Missing,
            Ok(Some(bytes)) => decode_base(&bytes, &self.folder),
            Err(()) => BaseState::ReadFailed,
        }
    }

    /// The write: refused above the cap, otherwise a durable whole-file replace. An
    /// error leaves the record as it was.
    pub(crate) fn write<O: FileOps>(&self, ops: &O, file: &BaseFile) -> Result<(), BaseErr> {
        let bytes = serde_json::to_vec(file).map_err(|_| BaseErr::Io)?;
        if bytes.len() > BASE_READ_CAP {
            return Err(BaseErr::Io);
        }
        durable(ops, &self.record_path(), &bytes)
    }

    /// Writes table generation `gen` durably and answers its `tableCheck`.
    pub(crate) fn write_table<O: FileOps>(&self, ops: &O, gen: u64, bytes: &[u8]) -> Result<String, BaseErr> {
        if bytes.len() > TABLE_READ_CAP {
            return Err(BaseErr::Io);
        }
        durable(ops, &self.table_path(gen), bytes)?;
        Ok(table_check_of(bytes))
    }

    /// The generation a new table file takes: above every generation the record names and
    /// every table file of this folder on disk, so it never replaces a file a record names.
    pub(crate) fn next_table_gen(&self, file: &BaseFile) -> u64 {
        let named = file.base.iter().map(|base| base.table_gen).chain(file.pending.iter().filter_map(|p| p.table_gen));
        let on_disk = std::fs::read_dir(&self.dir)
            .into_iter()
            .flatten()
            .flatten()
            .filter_map(|entry| entry.file_name().to_str().and_then(|name| table_gen_of(&self.folder, name)));
        named.chain(on_disk).max().map_or(1, |gen| gen.saturating_add(1))
    }

    /// Reads table generation `gen` and compares it with `check`.
    pub(crate) fn read_table<O: FileOps>(&self, ops: &O, gen: u64, check: &str) -> TableState {
        match read_capped(ops, &self.table_path(gen), TABLE_READ_CAP) {
            Ok(None) => TableState::Missing,
            Ok(Some(bytes)) if bytes.len() <= TABLE_READ_CAP && table_check_of(&bytes) == check => TableState::Ok(bytes),
            Ok(Some(_)) | Err(()) => TableState::Damaged,
        }
    }

    /// The commit point of a push (D4.8): the table file is durable first, then one record
    /// write names its generation, its check and the state the push will adopt. `file`
    /// changes only when both succeeded.
    pub(crate) fn commit_prepare<O: FileOps>(
        &self,
        ops: &O,
        file: &mut BaseFile,
        gen: u64,
        table: &[u8],
        base_state: Option<&str>,
    ) -> Result<(), BaseErr> {
        let check = self.write_table(ops, gen, table)?;
        let mut next = file.clone();
        next.prepare(gen, &check, base_state)?;
        self.write(ops, &next)?;
        *file = next;
        Ok(())
    }

    /// The base advance (D4.10): one record write, then the old table file goes. `file`
    /// changes only when the write succeeded; the old table is removed best effort.
    pub(crate) fn commit_advance<O: FileOps>(
        &self,
        ops: &O,
        file: &mut BaseFile,
        snap: &Id26,
        manifest_oid: &str,
        lineage: &[String],
        supersedes: &[String],
    ) -> Result<(), BaseErr> {
        let mut next = file.clone();
        let old_gen = next.advance(snap, manifest_oid, lineage, supersedes)?;
        self.write(ops, &next)?;
        *file = next;
        if let Some(gen) = old_gen {
            let _ = ops.remove(&self.table_path(gen));
        }
        Ok(())
    }

    /// The base advance of a landed pull (N21): what it adopts is checked first, so a refusal writes nothing; then
    /// the table file is durable, then one record write names it, then the old table goes best effort. `file`
    /// changes only when the write succeeded. Answers the snapId the pull named, whose stage the caller removes.
    pub(crate) fn commit_pull_advance<O: FileOps>(&self, ops: &O, file: &mut BaseFile, table: &[u8]) -> Result<Id26, BaseErr> {
        let (snap, ..) = file.pull_adoption()?;
        let gen = self.next_table_gen(file);
        let check = self.write_table(ops, gen, table)?;
        let mut next = file.clone();
        let old_gen = next.advance_pull(gen, &check)?;
        self.write(ops, &next)?;
        *file = next;
        if let Some(old) = old_gen {
            let _ = ops.remove(&self.table_path(old));
        }
        Ok(snap)
    }

    /// An own-tip repair that dropped a rotted entry from the table (D4.13): the new table
    /// is durable first, then one record write names its generation and check; the base
    /// is otherwise unchanged. `file` changes only when both succeeded; the old table
    /// goes best effort unless the pending push names it.
    pub(crate) fn commit_repair_table<O: FileOps>(&self, ops: &O, file: &mut BaseFile, gen: u64, table: &[u8]) -> Result<(), BaseErr> {
        let check = self.write_table(ops, gen, table)?;
        let mut next = file.clone();
        let old_gen = next.set_base_table(gen, &check)?;
        self.write(ops, &next)?;
        let pending_gen = next.pending.as_ref().and_then(|pending| pending.table_gen);
        *file = next;
        if let Some(old) = old_gen.filter(|old| pending_gen != Some(*old)) {
            let _ = ops.remove(&self.table_path(old));
        }
        Ok(())
    }

    /// Deletes this folder's table files other than the base's and the pending push's.
    /// Only a parsed v1 record allows it: every other state deletes nothing. Answers how
    /// many files went.
    pub(crate) fn cleanup_tables<O: FileOps>(&self, ops: &O, state: &BaseState) -> usize {
        let BaseState::Ok(file) = state else {
            return 0;
        };
        let keep: Vec<u64> = file
            .base
            .iter()
            .map(|base| base.table_gen)
            .chain(file.pending.iter().filter_map(|pending| pending.table_gen))
            .collect();
        let Ok(entries) = std::fs::read_dir(&self.dir) else {
            return 0;
        };
        let mut removed = 0;
        for entry in entries.flatten() {
            let Some(gen) = entry.file_name().to_str().and_then(|name| table_gen_of(&self.folder, name)) else {
                continue;
            };
            if !keep.contains(&gen) && ops.remove(&entry.path()).is_ok() {
                removed += 1;
            }
        }
        removed
    }
}

/// Deletes this device's own temps (`tmp/<deviceTag>-*`) named in `listing`. Only a
/// parsed v1 record allows it. Others' temps are never touched. Answers how many went.
pub(crate) fn cleanup_own_temps<S: SyncSink>(sink: &S, listing: &Listing, tag: &Tag8, state: &BaseState) -> usize {
    if !matches!(state, BaseState::Ok(_)) {
        return 0;
    }
    let mut removed = 0;
    for (name, size) in &listing.valid {
        if matches!(name, ObjName::Temp(owner, _) if owner == tag) {
            if let Ok(Deleted::Deleted) = sink.delete_if_size(name, *size) {
                removed += 1;
            }
        }
    }
    removed
}
