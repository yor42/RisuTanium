//! The base record of the sync folder (#410), device state under `<app_local_data>`:
//! `sync-base-<folderId>.json` and the table files `sync-base-<folderId>-<gen>.table`.
//!
//! `{"v":1,"folderId":...,"base":{snapId,state,manifestOid,lineage,tableGen,tableCheck}|null,
//! "pending":null|{kind,snapId,packs,startedAt,choice?,tableGen?,tableCheck?,baseState?},
//! "verifyFailed":[snapId],"bad":{},"seen":{},"gc":{},"runSeq":n}`. `choice` and every
//! unknown `pending` member is carried verbatim; `bad`, `seen` and `gc` are objects whose
//! members a later stage defines. There is no `root` member: a root is present by its name.
//!
//! Decode order: missing, read failure, unparsable (over the cap, invalid JSON, a `v` that
//! is not a positive integer, a shape violation, another folder's id), a newer `v`, the
//! strict v1 shape. An unparsable or newer record stays byte for byte: nothing here
//! rewrites it, and a cleanup runs only over a parsed v1 record (`BaseState::Ok`).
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
pub(crate) const VERIFY_FAILED_CAP: usize = 256;
const TOKEN_CAP: usize = 128;

/// Why a base operation refused. The strings are the wire codes.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum BaseErr {
    Io,
    /// A step out of order, or a snapId in `verifyFailed` offered as the new base.
    Order,
}

impl BaseErr {
    pub(crate) const fn as_str(self) -> &'static str {
        match self {
            BaseErr::Io => "io",
            BaseErr::Order => "order",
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

/// An in-flight push. Members of another kind (a later stage's pull) ride in `rest`.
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
    #[serde(flatten)]
    pub(crate) rest: Map<String, Value>,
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
}

fn ids_valid(ids: &[String], cap: usize) -> bool {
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
        }
    }

    /// The shape rules a decoded record must meet for `folder`.
    fn valid_for(&self, folder: &Id26) -> bool {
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
            let ok = !pending.kind.is_empty()
                && pending.kind.len() <= 16
                && pending.kind.bytes().all(|b| b.is_ascii_lowercase())
                && pending.snap_id.as_deref().map_or(true, is_id)
                && ids_valid(&pending.packs, usize::MAX)
                && pending.table_check.as_deref().map_or(true, is_token)
                && pending.base_state.as_deref().map_or(true, is_token);
            if !ok {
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
            rest: Map::new(),
        });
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
