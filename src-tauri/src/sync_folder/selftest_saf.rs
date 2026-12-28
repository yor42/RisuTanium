//! The measurement self-test of the sink over Android's folder access
//! (`sync_folder_saf_selftest`, measurement builds on Android only).
//!
//! The command takes only the canon of a folder the page already holds, an action name and a
//! duration. It refuses, with no changing call, any tree that is not the dedicated scratch
//! tree and any tree whose top level holds a name the sink does not make. Every name and byte
//! is made here. A reply holds step verdicts and numbers, never a listing, a path or provider
//! text.
//!
//! Every file the self-test makes under a final name is recognisable by its name alone: the id
//! is the shard, then `selftest`, then the length in base32, then random characters. The bytes
//! follow from the whole file name, so a later check can tell a complete file from a short or
//! a wrong one.

// The command is registered on Android only; the host builds run the script in tests.
#![cfg_attr(not(target_os = "android"), allow(dead_code))]

use std::collections::BTreeMap;
use std::sync::Arc;
use std::time::{Duration, Instant};

use serde_json::{json, Map, Value};

use super::envelope::WRITE_CHUNK;
use super::sink::{
    put_file, Capability, Deleted, Id26, ObjName, OwnDir, Published, Shard2, SinkCode, SinkError, SyncSink, Tag8,
    MARKER_FILE,
};
use super::sink_saf::SafSink;
use crate::folder_fs::outstanding::Outstanding;
use crate::saf_tree::plugin::{AndroidTreeIo, Link, Transport, CALL_WAIT};
use crate::saf_tree::tree_io::{TreeErr, TreeIo, WriteMode};

/// The only tree the self-test runs on: the last component of its document id.
pub(crate) const SELFTEST_TREE: &str = "adbg-synth-syncsaf";

/// The word in every id the self-test makes, and the tag of its own temps.
const WORD: &str = "selftest";
const OWN_TAG: &str = "selftest";
/// The tag of the planted temp of "another device".
const FOREIGN_TAG: &str = "foreign0";
const STRAY: &str = "selftest-stray.txt";
const MARKER_BYTES: &[u8] = b"{\"selftest\":\"adbg-synth-syncsaf\"}";
/// The shard that is made in another letter case, so no other id may use it.
const CASE_SHARD: &str = "vv";
const ALPHABET: &[u8; 32] = b"0123456789abcdefghijklmnopqrstuv";

/// The sizes and waits of a run; the tests use smaller ones.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Sizes {
    pub(crate) shards: usize,
    pub(crate) big: u64,
    pub(crate) reads: usize,
    pub(crate) loop_time: Duration,
    /// Stops a loop that runs long, so that the writes of all loops stay bounded.
    pub(crate) loop_bytes: u64,
    pub(crate) release_wait: Duration,
    pub(crate) release_poll: Duration,
}

impl Sizes {
    /// The device sizes; `ms` is the duration of a loop or the wait for a released grant.
    pub(crate) fn device(ms: Option<u64>) -> Sizes {
        Sizes {
            shards: 256,
            big: 32 * 1024 * 1024,
            reads: 64,
            loop_time: Duration::from_millis(ms.unwrap_or(30_000).min(60_000)),
            loop_bytes: 15 * 1024 * 1024,
            release_wait: Duration::from_millis(ms.unwrap_or(60_000).min(120_000)),
            release_poll: Duration::from_millis(500),
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Action {
    Rows,
    Loop,
    LoopCheck,
    Revoked,
    Times,
    Fd,
    Clean,
}

impl Action {
    pub(crate) fn parse(text: &str) -> Option<Action> {
        Some(match text {
            "rows" => Action::Rows,
            "loop" => Action::Loop,
            "loop-check" => Action::LoopCheck,
            "revoked" => Action::Revoked,
            "times" => Action::Times,
            "fd" => Action::Fd,
            "clean" => Action::Clean,
            _ => return None,
        })
    }

    fn name(self) -> &'static str {
        match self {
            Action::Rows => "rows",
            Action::Loop => "loop",
            Action::LoopCheck => "loop-check",
            Action::Revoked => "revoked",
            Action::Times => "times",
            Action::Fd => "fd",
            Action::Clean => "clean",
        }
    }
}

pub(crate) fn tree_name_of(tree_doc_id: &str) -> &str {
    tree_doc_id.rsplit(['/', ':']).next().unwrap_or("")
}

/// The reply of a run that changed nothing because it did not start.
pub(crate) fn refused(reason: &'static str) -> Value {
    json!({ "ok": false, "invalid": true, "reason": reason })
}

// ---------------------------------------------------------------------------
// Names and bytes
// ---------------------------------------------------------------------------

fn base32(mut value: u64, width: usize) -> String {
    let mut out = vec![b'0'; width];
    for slot in out.iter_mut().rev() {
        *slot = ALPHABET[(value % 32) as usize];
        value /= 32;
    }
    out.into_iter().map(char::from).collect()
}

/// A new self-test id in `shard` (any shard but the case one when `None`) for a file of
/// `len` bytes.
pub(crate) fn test_id(shard: Option<&str>, len: u64) -> Result<Id26, SinkError> {
    let random = Id26::random()?;
    let random = random.as_str();
    let shard = shard.unwrap_or(if &random[10..12] == CASE_SHARD { "00" } else { &random[10..12] });
    let text = format!("{shard}{WORD}{}{}", base32(len, 6), &random[..10]);
    Id26::parse(&text).ok_or(SinkError(SinkCode::Io))
}

/// The length a self-test id says its file has; `None` for any other id.
pub(crate) fn len_of(id: &str) -> Option<u64> {
    Id26::parse(id)?;
    if &id[2..10] != WORD {
        return None;
    }
    id[10..16].bytes().try_fold(0u64, |sum, byte| {
        let digit = ALPHABET.iter().position(|c| *c == byte)?;
        Some(sum * 32 + digit as u64)
    })
}

/// The bytes a file of this name holds.
pub(crate) fn content(file_name: &str, len: u64) -> Vec<u8> {
    let mut state = file_name.bytes().fold(0xcbf2_9ce4_8422_2325u64, |hash, byte| {
        (hash ^ u64::from(byte)).wrapping_mul(0x0100_0000_01b3)
    }) | 1;
    let mut out = Vec::with_capacity(len as usize);
    while (out.len() as u64) < len {
        state ^= state << 13;
        state ^= state >> 7;
        state ^= state << 17;
        let take = (len as usize - out.len()).min(8);
        out.extend_from_slice(&state.to_le_bytes()[..take]);
    }
    out
}

/// The id and extension of a self-test file name.
fn test_name(name: &str) -> Option<(&str, &str)> {
    let (stem, ext) = name.rsplit_once('.')?;
    len_of(stem)?;
    matches!(ext, "rtk" | "rtp" | "rti" | "rts").then_some((stem, ext))
}

fn final_name(stem: &str, ext: &str) -> Option<ObjName> {
    let id = Id26::parse(stem)?;
    Some(match ext {
        "rtk" => ObjName::Slot(id),
        "rtp" => ObjName::Pack(id),
        "rti" => ObjName::PackIndex(id),
        "rts" => ObjName::Root(id),
        _ => return None,
    })
}

/// A temp name of the tag `tag`, whatever its id.
fn is_temp_of(name: &str, tag: &str) -> bool {
    name.strip_prefix(tag)
        .and_then(|rest| rest.strip_prefix('-'))
        .and_then(|rest| rest.strip_suffix(".part"))
        .is_some_and(|id| Id26::parse(id).is_some())
}

// ---------------------------------------------------------------------------
// The tree
// ---------------------------------------------------------------------------

struct Found {
    path: Vec<String>,
    dir: bool,
    size: Option<u64>,
}

/// Everything below the root, down to the files in the shards, and how many rows had no name.
fn walk(io: &AndroidTreeIo) -> Result<(Vec<Found>, usize), TreeErr> {
    let mut found = Vec::new();
    let mut textless = 0;
    let mut todo: Vec<Vec<String>> = vec![Vec::new()];
    while let Some(dir) = todo.pop() {
        let listing = io.list_strict(&dir)?;
        textless += usize::from(listing.skipped);
        for row in listing.rows {
            let mut path = dir.clone();
            path.push(row.name.clone());
            let is_dir = row.is_dir();
            if is_dir && path.len() < 3 {
                todo.push(path.clone());
            }
            found.push(Found { path, dir: is_dir, size: row.size });
        }
    }
    Ok((found, textless))
}

/// The whole of a file, by its path.
fn read_file(io: &AndroidTreeIo, path: &[String]) -> Option<Vec<u8>> {
    let file = io.open_read_by_id(path).ok()?;
    let mut out = Vec::new();
    let mut buf = [0u8; 4096];
    loop {
        match io.read_at(&file, out.len() as u64, &mut buf).ok()? {
            0 => return Some(out),
            read => out.extend_from_slice(&buf[..read]),
        }
    }
}

/// The reason the tree is not a scratch tree the self-test may change. Read calls only.
fn guard(io: &AndroidTreeIo, tree_name: &str) -> Result<(), &'static str> {
    if tree_name != SELFTEST_TREE {
        return Err("tree-name");
    }
    io.root().map_err(|_| "root")?;
    let top = io.list_strict(&[]).map_err(|_| "list")?;
    if top.skipped {
        return Err("layout");
    }
    for row in &top.rows {
        let own = match row.name.as_str() {
            MARKER_FILE => !row.is_dir(),
            "keys" | "packs" | "snapshots" | "tmp" => row.is_dir(),
            _ => false,
        };
        if !own {
            return Err("layout");
        }
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// Steps
// ---------------------------------------------------------------------------

struct Step {
    id: &'static str,
    expected: String,
    got: String,
    /// Only records what happened.
    diag: bool,
}

#[derive(Default)]
struct Report {
    steps: Vec<Step>,
    numbers: Map<String, Value>,
}

impl Report {
    fn step(&mut self, id: &'static str, expected: &str, got: impl Into<String>) -> bool {
        let got = got.into();
        let matches = got == expected;
        self.steps.push(Step { id, expected: expected.to_owned(), got, diag: false });
        matches
    }

    fn record(&mut self, id: &'static str, got: impl Into<String>) {
        self.steps.push(Step { id, expected: "recorded".to_owned(), got: got.into(), diag: true });
    }

    fn number(&mut self, key: &str, value: u64) {
        self.numbers.insert(key.to_owned(), Value::from(value));
    }

    fn reply(self, action: Action) -> Value {
        let ok = self.steps.iter().all(|step| step.diag || step.got == step.expected);
        let steps: Vec<Value> = self
            .steps
            .iter()
            .map(|step| {
                json!({
                    "id": step.id,
                    "expected": step.expected,
                    "got": step.got,
                    "match": step.diag || step.got == step.expected,
                })
            })
            .collect();
        let mut reply = self.numbers;
        reply.insert("ok".to_owned(), Value::Bool(ok));
        reply.insert("action".to_owned(), Value::from(action.name()));
        reply.insert("steps".to_owned(), Value::Array(steps));
        Value::Object(reply)
    }
}

fn published(result: Result<Published, SinkError>) -> String {
    match result {
        Ok(Published { via: Capability::Plain, flushed: false }) => "published".to_owned(),
        Ok(_) => "published-as-flushed".to_owned(),
        Err(error) => error.code().as_str().to_owned(),
    }
}

fn outcome<T>(result: Result<T, SinkError>) -> String {
    match result {
        Ok(_) => "ok".to_owned(),
        Err(error) => error.code().as_str().to_owned(),
    }
}

fn deleted(result: Result<Deleted, SinkError>) -> String {
    match result {
        Ok(Deleted::Deleted) => "deleted".to_owned(),
        Ok(Deleted::Absent) => "absent".to_owned(),
        Ok(Deleted::SizeChanged) => "size-changed".to_owned(),
        Err(error) => error.code().as_str().to_owned(),
    }
}

fn ms(since: Instant) -> u64 {
    since.elapsed().as_millis() as u64
}

/// Writes `bytes` as `name`, in the engine's write chunks.
fn publish_bytes(sink: &SafSink, name: &ObjName, bytes: &[u8]) -> Result<Published, SinkError> {
    let parts: Vec<&[u8]> = bytes.chunks(WRITE_CHUNK as usize).collect();
    put_file(sink, name, &parts)
}

// ---------------------------------------------------------------------------
// The rows
// ---------------------------------------------------------------------------

/// The folder as the rows so far should have left it: a path, and the size of a file.
#[derive(Default)]
struct Expected(BTreeMap<String, Option<u64>>);

impl Expected {
    fn file(&mut self, path: &[String], size: u64) {
        for len in 1..path.len() {
            self.0.insert(path[..len].join("/"), None);
        }
        self.0.insert(path.join("/"), Some(size));
    }

    fn dir(&mut self, path: &str) {
        self.0.insert(path.to_owned(), None);
    }

    fn gone(&mut self, path: &[String]) {
        self.0.remove(&path.join("/"));
    }

    /// `exact` when the folder holds exactly these names, kinds and file sizes.
    fn compare(&self, io: &AndroidTreeIo) -> String {
        let Ok((found, textless)) = walk(io) else { return "unread".to_owned() };
        let held: BTreeMap<String, Option<u64>> = found
            .iter()
            .map(|entry| (entry.path.join("/"), if entry.dir { None } else { Some(entry.size.unwrap_or(u64::MAX)) }))
            .collect();
        if textless == 0 && held == self.0 { "exact" } else { "differs" }.to_owned()
    }
}

/// The temps of this self-test now in `tmp/`.
fn own_temps(io: &AndroidTreeIo) -> Vec<String> {
    let Ok(listing) = io.list_strict(&OwnDir::Tmp.components()) else { return Vec::new() };
    listing.rows.into_iter().map(|row| row.name).filter(|name| is_temp_of(name, OWN_TAG)).collect()
}

fn temp_name(file_name: &str) -> Option<ObjName> {
    let id = file_name.strip_suffix(".part")?.split_once('-')?.1;
    Some(ObjName::Temp(Tag8::parse(OWN_TAG)?, Id26::parse(id)?))
}

/// Writes a file in `tmp/` through the tree verbs, past the sink.
fn plant(io: &AndroidTreeIo, name: &str, bytes: &[u8]) -> bool {
    let tmp = OwnDir::Tmp.components();
    io.create_exact_in(&tmp, name, WriteMode::InPlace)
        .and_then(|file| io.write_all(&file, bytes).and_then(|()| io.sync(&file)))
        .is_ok()
}

fn rows(io: &AndroidTreeIo, sink: &SafSink, report: &mut Report) -> Result<(), SinkError> {
    let mut expected = Expected::default();

    // G1
    let queried = [MARKER_FILE, "keys", "packs", "snapshots", "tmp"]
        .iter()
        .all(|name| matches!(io.query_by_id(&[(*name).to_owned()]), Err(TreeErr::NotFound)));
    let listed = match sink.list() {
        Ok(l) if l.marker.is_none() && l.valid.is_empty() && l.strays.is_empty() && l.marker_copies.is_empty() && l.blocked.is_empty() => {
            "empty".to_owned()
        }
        Ok(_) => "not-empty".to_owned(),
        Err(error) => error.code().as_str().to_owned(),
    };
    let empty = report.step("G1-list", "empty", listed)
        & report.step("G1-queries", "not-found", if queried { "not-found" } else { "other" })
        & report.step("G1-state", "exact", expected.compare(io));
    // The later rows are about an empty folder.
    if !empty {
        return Ok(());
    }

    // G2
    let pack_len = 70_000u64;
    let pack = ObjName::Pack(test_id(None, pack_len)?);
    let pack_bytes = content(&pack.file_name(), pack_len);
    let index = ObjName::PackIndex(test_id(None, 300)?);
    let index_bytes = content(&index.file_name(), 300);
    let root = ObjName::Root(test_id(None, 500)?);
    let root_bytes = content(&root.file_name(), 500);

    let mut temp = sink.create_temp()?;
    sink.append(&mut temp, &pack_bytes[..30_000])?;
    sink.append(&mut temp, &[0xEE; 5_000])?;
    sink.truncate(&mut temp, 30_000)?;
    sink.append(&mut temp, &pack_bytes[30_000..])?;
    let synced = sink.sync_all(temp)?;
    report.step("G2-pack", "published", published(sink.publish(synced, &pack)));
    report.step("G2-index", "published", published(publish_bytes(sink, &index, &index_bytes)));
    report.step("G2-sync", "published", published(publish_bytes(sink, &root, &root_bytes)));
    let written = [(&pack, &pack_bytes), (&index, &index_bytes), (&root, &root_bytes)];
    for (name, bytes) in written {
        expected.file(&name.components(), bytes.len() as u64);
    }
    expected.dir("tmp");
    report.step("G2-state", "exact", expected.compare(io));
    let same = written
        .iter()
        .all(|(name, bytes)| sink.read_range(name, 0, bytes.len() as u64).is_ok_and(|read| read == **bytes));
    report.step("G2-bytes", "same", if same { "same" } else { "differs" });

    // G3
    let slot = ObjName::Slot(test_id(None, 200)?);
    let slot_bytes = content(&slot.file_name(), 200);
    report.step("G3-marker", "published", published(sink.create_exclusive(&ObjName::Marker, MARKER_BYTES)));
    report.step("G3-key", "published", published(sink.create_exclusive(&slot, &slot_bytes)));
    report.step("G3-marker-again", "exists", outcome(sink.create_exclusive(&ObjName::Marker, b"other")));
    report.step("G3-key-again", "exists", outcome(sink.create_exclusive(&slot, b"other")));
    expected.file(&ObjName::Marker.components(), MARKER_BYTES.len() as u64);
    expected.file(&slot.components(), 200);
    report.step("G3-state", "exact", expected.compare(io));
    let same = sink.read_range(&ObjName::Marker, 0, MARKER_BYTES.len() as u64).is_ok_and(|read| read == MARKER_BYTES)
        && sink.read_range(&slot, 0, 200).is_ok_and(|read| read == slot_bytes);
    report.step("G3-bytes", "same", if same { "same" } else { "differs" });

    // G4
    let other = vec![0x5A; 1_234];
    let mut temp = sink.create_temp()?;
    sink.append(&mut temp, &other)?;
    let synced = sink.sync_all(temp)?;
    report.step("G4-publish", "exists", published(sink.publish(synced, &pack)));
    let same = sink.read_range(&pack, 0, pack_len).is_ok_and(|read| read == pack_bytes);
    report.step("G4-first", "same", if same { "same" } else { "differs" });
    let temps = own_temps(io);
    let mut own = None;
    if let [leaf] = temps.as_slice() {
        own = temp_name(leaf);
    }
    let restored = own.as_ref().is_some_and(|name| read_file(io, &name.components()).is_some_and(|read| read == other));
    report.step("G4-temp", "restored", if restored { "restored" } else { "not-restored" });
    if let Some(name) = &own {
        expected.file(&name.components(), other.len() as u64);
    }
    report.step("G4-state", "exact", expected.compare(io));

    // G5
    let foreign = ObjName::Temp(Tag8::parse(FOREIGN_TAG).ok_or(SinkError(SinkCode::Io))?, test_id(None, 40)?);
    let stray = vec!["tmp".to_owned(), STRAY.to_owned()];
    let planted = plant(io, &foreign.file_name(), &[1; 40]) && plant(io, STRAY, &[2; 25]);
    report.step("G5-plant", "ok", if planted { "ok" } else { "failed" });
    expected.file(&foreign.components(), 40);
    expected.file(&stray, 25);
    let stray_ref = sink.list()?.strays.into_iter().find(|found| found.name == STRAY);
    let refusals = [
        deleted(sink.delete_if_size(&pack, pack_len)),
        deleted(sink.delete_if_size(&index, 300)),
        deleted(sink.delete_if_size(&root, 500)),
        deleted(sink.delete_if_size(&ObjName::Marker, MARKER_BYTES.len() as u64)),
        deleted(sink.delete_if_size(&foreign, 40)),
        stray_ref.map_or("not-listed".to_owned(), |found| deleted(sink.delete_stray_if_size(&found, 25))),
    ];
    report.step("G5-refused", "io,io,io,io,io,io", refusals.join(","));
    report.step("G5-kept", "exact", expected.compare(io));
    let own_gone = [
        own.as_ref().map_or("no-temp".to_owned(), |name| deleted(sink.delete_if_size(name, other.len() as u64))),
        deleted(sink.delete_if_size(&slot, 200)),
    ];
    report.step("G5-own", "deleted,deleted", own_gone.join(","));
    if let Some(name) = &own {
        expected.gone(&name.components());
    }
    expected.gone(&slot.components());
    report.step("G5-gone", "exact", expected.compare(io));
    // A later loop check would take the planted files for foreign leftovers.
    let tmp = OwnDir::Tmp.components();
    let tidied = io.delete_file(&tmp, &foreign.file_name(), None).is_ok() && io.delete_file(&tmp, STRAY, None).is_ok();
    report.step("G5-tidy", "ok", if tidied { "ok" } else { "failed" });
    expected.gone(&foreign.components());
    expected.gone(&stray);
    report.step("G5-state", "exact", expected.compare(io));

    // G6
    let packs = OwnDir::Packs.components();
    let upper = CASE_SHARD.to_ascii_uppercase();
    let made = io.create_dir_exact(&packs, &upper).is_ok();
    report.step("G6-folder", "ok", if made { "ok" } else { "failed" });
    expected.dir(&format!("packs/{upper}"));
    let blocked = ObjName::Pack(test_id(Some(CASE_SHARD), 100)?);
    let blocked_bytes = content(&blocked.file_name(), 100);
    report.step("G6-publish", "blocked-dir", published(publish_bytes(sink, &blocked, &blocked_bytes)));
    let leftover = own_temps(io);
    let mut left = None;
    if let [leaf] = leftover.as_slice() {
        left = temp_name(leaf);
    }
    if let Some(name) = &left {
        expected.file(&name.components(), 100);
    }
    report.step("G6-state", "exact", expected.compare(io));
    let cleared = left.as_ref().map_or("no-temp".to_owned(), |name| deleted(sink.delete_if_size(name, 100)));
    report.step("G6-temp", "deleted", cleared);
    if let Some(name) = &left {
        expected.gone(&name.components());
    }
    report.step("G6-after", "exact", expected.compare(io));
    Ok(())
}

// ---------------------------------------------------------------------------
// The other actions
// ---------------------------------------------------------------------------

/// Publishes packs one after another until the time or the byte limit is reached.
fn publish_loop(sink: &SafSink, sizes: &Sizes, report: &mut Report) -> Result<(), SinkError> {
    let start = Instant::now();
    let (mut count, mut bytes) = (0u64, 0u64);
    let mut failed = "none".to_owned();
    while start.elapsed() < sizes.loop_time && bytes < sizes.loop_bytes {
        let pick = Id26::random()?;
        let len = 200_000 + pick.as_str().bytes().fold(0u64, |sum, byte| sum.wrapping_mul(31).wrapping_add(u64::from(byte))) % 200_000;
        let name = ObjName::Pack(test_id(None, len)?);
        if let Err(error) = publish_bytes(sink, &name, &content(&name.file_name(), len)) {
            failed = error.code().as_str().to_owned();
            break;
        }
        count += 1;
        bytes += len;
    }
    report.step("G7-publish", "none", failed);
    report.number("published", count);
    report.number("bytes", bytes);
    report.number("ms", ms(start));
    Ok(())
}

/// Whether the listed file of `name` has the length and the bytes its name says.
fn is_complete(sink: &SafSink, name: &str, size: Option<u64>) -> bool {
    let Some((stem, ext)) = test_name(name) else { return false };
    let (Some(len), Some(object)) = (len_of(stem), final_name(stem, ext)) else { return false };
    size == Some(len) && sink.read_range(&object, 0, len).is_ok_and(|read| read == content(name, len))
}

/// What a stopped publish loop may leave: complete packs, own temps in `tmp/` and final names
/// in `tmp/`. Anything else is counted as broken or foreign.
fn loop_check(io: &AndroidTreeIo, sink: &SafSink, report: &mut Report) -> Result<(), SinkError> {
    let Ok((found, textless)) = walk(io) else {
        report.step("G7-walk", "read", "unread");
        return Ok(());
    };
    let (mut complete, mut broken, mut temps, mut in_tmp) = (0u64, 0u64, 0u64, 0u64);
    let mut foreign = textless as u64;
    for entry in &found {
        let path: Vec<&str> = entry.path.iter().map(String::as_str).collect();
        let ext = |name: &str| test_name(name).map(|(_, ext)| ext.to_owned());
        match (path.as_slice(), entry.dir) {
            ([MARKER_FILE], false) | ([_], true) => {}
            // A folder in another letter case is left as it is; a file in it is not.
            (["packs", _], true) => {}
            (["packs", shard, name], false) if Shard2::parse(shard).is_some() => {
                if !matches!(ext(name).as_deref(), Some("rtp" | "rti")) || !name.starts_with(shard) {
                    foreign += 1;
                } else if is_complete(sink, name, entry.size) {
                    complete += 1;
                } else {
                    broken += 1;
                }
            }
            (["keys", name], false) if ext(name).as_deref() == Some("rtk") => {}
            (["snapshots", name], false) if ext(name).as_deref() == Some("rts") => {}
            (["tmp", name], false) if is_temp_of(name, OWN_TAG) => temps += 1,
            (["tmp", name], false) if matches!(ext(name).as_deref(), Some("rtp" | "rti" | "rts")) => in_tmp += 1,
            _ => foreign += 1,
        }
    }
    report.step("G7-broken", "0", broken.to_string());
    report.step("G7-foreign", "0", foreign.to_string());
    report.number("complete", complete);
    report.number("temps", temps);
    report.number("finals_in_tmp", in_tmp);
    Ok(())
}

/// Waits for the grant of the open sink's folder to be released, then uses it.
fn revoked(
    open: impl Fn() -> Result<SafSink, SinkError>,
    held: &SafSink,
    sizes: &Sizes,
    report: &mut Report,
) -> Result<(), SinkError> {
    let start = Instant::now();
    let opening = loop {
        match open() {
            Err(error) => break error.code().as_str(),
            Ok(_) if start.elapsed() >= sizes.release_wait => break "not-released",
            Ok(_) => std::thread::sleep(sizes.release_poll),
        }
    };
    if report.step("G8-open", "root-missing", opening) {
        report.step("G8-list", "root-missing", outcome(held.list()));
        report.step("G8-temp", "root-missing", outcome(held.create_temp()));
    }
    Ok(())
}

fn times(sink: &SafSink, sizes: &Sizes, report: &mut Report) -> Result<(), SinkError> {
    let start = Instant::now();
    let mut filled = "published".to_owned();
    for at in 0..sizes.shards {
        let shard = base32(at as u64, 2);
        let name = ObjName::Pack(test_id(Some(&shard), 1024)?);
        let got = published(publish_bytes(sink, &name, &content(&name.file_name(), 1024)));
        if got != "published" {
            filled = got;
            break;
        }
    }
    report.step("G9-fill", "published", filled);
    report.number("fill_ms", ms(start));

    let mut listings = Vec::new();
    let mut listed = "listed".to_owned();
    for _ in 0..3 {
        let start = Instant::now();
        if let Err(error) = sink.list() {
            listed = error.code().as_str().to_owned();
        }
        listings.push(ms(start));
    }
    listings.sort_unstable();
    report.step("G9-list", "listed", listed);
    report.number("list_ms", listings[1]);

    let name = ObjName::Pack(test_id(None, sizes.big)?);
    let bytes = content(&name.file_name(), sizes.big);
    let start = Instant::now();
    let got = published(publish_bytes(sink, &name, &bytes));
    report.number("publish_ms", ms(start));
    report.step("G9-publish", "published", got);

    let last = sizes.big - 4096;
    let steps = (sizes.reads.max(2) - 1) as u64;
    let start = Instant::now();
    let mut same = true;
    for at in 0..sizes.reads as u64 {
        let off = last * at / steps;
        let from = off as usize;
        same &= sink.read_range(&name, off, 4096).is_ok_and(|read| read == bytes[from..from + 4096]);
    }
    report.number("reads_ms", ms(start));
    report.step("G9-reads", "same", if same { "same" } else { "differs" });
    Ok(())
}

/// What opening a folder's descriptor answers.
fn descriptor(io: &AndroidTreeIo, path: &[String]) -> String {
    match io.open_read_by_id(path) {
        Ok(file) => match file.metadata() {
            Ok(meta) if meta.is_dir() => "ok-folder",
            Ok(_) => "ok-file",
            Err(_) => "ok-unreadable",
        }
        .to_owned(),
        Err(TreeErr::NotFound) => "not-found".to_owned(),
        Err(TreeErr::Revoked) => "revoked".to_owned(),
        Err(TreeErr::Denied) => "denied".to_owned(),
        Err(TreeErr::Unknown) => "unknown".to_owned(),
        Err(TreeErr::Io) => "io".to_owned(),
        Err(_) => "other".to_owned(),
    }
}

/// Whether this self-test made the file at `path`.
fn is_ours(io: &AndroidTreeIo, path: &[String]) -> bool {
    let parts: Vec<&str> = path.iter().map(String::as_str).collect();
    let ext = |name: &str| test_name(name).map(|(_, ext)| ext.to_owned());
    match parts.as_slice() {
        [MARKER_FILE] => read_file(io, path).is_some_and(|read| read == MARKER_BYTES),
        ["keys", name] => ext(name).as_deref() == Some("rtk"),
        ["snapshots", name] => ext(name).as_deref() == Some("rts"),
        ["packs", _, name] => matches!(ext(name).as_deref(), Some("rtp" | "rti")),
        ["tmp", name] => {
            *name == STRAY || is_temp_of(name, OWN_TAG) || is_temp_of(name, FOREIGN_TAG) || test_name(name).is_some()
        }
        _ => false,
    }
}

fn clean(io: &AndroidTreeIo, report: &mut Report) -> Result<(), SinkError> {
    let Ok((found, _)) = walk(io) else {
        report.step("clean-walk", "read", "unread");
        return Ok(());
    };
    let (mut removed, mut failed) = (0u64, 0u64);
    for entry in found.iter().filter(|entry| !entry.dir) {
        if !is_ours(io, &entry.path) {
            continue;
        }
        let Some((leaf, dir)) = entry.path.split_last() else { continue };
        match io.delete_file(&dir.to_vec(), leaf, None) {
            Ok(()) => removed += 1,
            Err(_) => failed += 1,
        }
    }
    let stayed = walk(io).map(|(found, textless)| found.iter().filter(|entry| !entry.dir).count() + textless);
    report.step("clean-remove", "0", failed.to_string());
    report.step("clean-walk", "read", if stayed.is_ok() { "read" } else { "unread" });
    report.number("removed", removed);
    report.number("stayed", stayed.unwrap_or(0) as u64);
    Ok(())
}

// ---------------------------------------------------------------------------
// The run
// ---------------------------------------------------------------------------

/// Runs `action` on the tree, after its guard. A refusal makes no changing call.
pub(crate) fn execute(
    transport: Arc<dyn Transport>,
    authority: &str,
    tree_doc_id: &str,
    tree_name: &str,
    action: Action,
    sizes: Sizes,
) -> Value {
    // Its own counter: the process one holds up an assistant's undo.
    let link = Link::with_outstanding(Arc::clone(&transport), CALL_WAIT, Outstanding::new());
    let io = AndroidTreeIo::new(link, authority, tree_doc_id);
    if let Err(reason) = guard(&io, tree_name) {
        return refused(reason);
    }
    let Some(tag) = Tag8::parse(OWN_TAG) else { return refused("tag") };
    let open = || SafSink::open(Arc::clone(&transport), CALL_WAIT, authority, tree_doc_id, tag.clone());
    let Ok(sink) = open() else { return refused("open") };
    let mut report = Report::default();
    let done = match action {
        Action::Rows => rows(&io, &sink, &mut report),
        Action::Loop => publish_loop(&sink, &sizes, &mut report),
        Action::LoopCheck => loop_check(&io, &sink, &mut report),
        Action::Revoked => revoked(open, &sink, &sizes, &mut report),
        Action::Times => times(&sink, &sizes, &mut report),
        Action::Fd => {
            report.record("G10-root", descriptor(&io, &[]));
            report.record("G10-packs", descriptor(&io, &OwnDir::Packs.components()));
            Ok(())
        }
        Action::Clean => clean(&io, &mut report),
    };
    // A call whose failure ends an action is a step of its own, so the reply is not `ok`.
    if let Err(error) = done {
        report.step("stopped", "none", error.code().as_str());
    }
    report.reply(action)
}

/// `sync_folder_saf_selftest`: runs one action on the folder `canon` names, when it is the
/// scratch tree. `ms` is the duration of `loop` and the longest wait of `revoked`.
#[cfg(feature = "measure")]
#[tauri::command]
pub async fn sync_folder_saf_selftest<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    canon: String,
    action: String,
    ms: Option<u64>,
) -> Result<Value, String> {
    crate::folder_fs::platform_gate(cfg!(target_os = "android")).map_err(|code| code.as_str().to_owned())?;
    let Some(action) = Action::parse(&action) else { return Ok(refused("action")) };
    let Ok(checked) = crate::saf_tree::plugin::check(app.clone(), canon).await else {
        return Ok(refused("check"));
    };
    let Ok(transport) = crate::saf_tree::plugin::transport_of(&app) else {
        return Ok(refused("transport"));
    };
    let sizes = Sizes::device(ms);
    tauri::async_runtime::spawn_blocking(move || {
        let name = tree_name_of(&checked.tree_doc_id);
        execute(transport, &checked.authority, &checked.tree_doc_id, name, action, sizes)
    })
    .await
    .map_err(|_| "the self-test task failed".to_owned())
}
