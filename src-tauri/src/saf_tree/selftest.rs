//! The measurement self-test of the write verbs (`saf_selftest`, measurement builds only).
//!
//! The command takes only the canon of a folder the page already holds. It refuses, with no
//! mutating call, any tree that is not the dedicated scratch tree, then runs a fixed script
//! of the write verbs against it and answers one ASCII reply. No page-supplied name or byte
//! reaches a provider call: every name is built here from a per-run prefix.
//!
//! The script is generic over `TreeIo`, so the same steps run on the host against a fake
//! and on the device against the real tree. The one step that is not a `TreeIo` verb, the raw
//! Kotlin `deleteFile` on a directory, goes through `RawVerbs`, the seam that also counts the
//! provider calls a step made. The verdict is a pure function of the recorded steps.

// The command and its rig are registered on Android only; the host builds run the script in tests.
#![cfg_attr(not(target_os = "android"), allow(dead_code))]

use std::sync::{Arc, Mutex};

use serde_json::{json, Value};
use tauri::{AppHandle, Runtime};

use super::plugin::{self, AndroidTreeIo, Link, PickFuture, Transport, CALL_WAIT};
use super::tree_io::{Caps, EntryKind, Identity, KotlinKind, TreeErr, TreeIo, TreeResult};
use super::wire::{self, CallError};

/// The only tree the self-test runs on: the last component of its document id.
pub(crate) const SELFTEST_TREE: &str = "RisuSafSelftest";

const DIR_A: &str = "a";
const DIR_B: &str = "b";

/// The verbs that change the tree.
const MUTATING_VERBS: [&str; 5] =
    [wire::VERB_CREATE_FILE, wire::VERB_OPEN_WRITE, wire::VERB_RENAME, wire::VERB_MOVE, wire::VERB_DELETE_FILE];

// ---------------------------------------------------------------------------
// The raw-verb seam and the counting transport
// ---------------------------------------------------------------------------

/// What the raw `deleteFile` verb answered for a directory.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum RawDelete {
    /// The provider deleted the document.
    Done,
    /// Kotlin refused before any provider call: the document is a directory.
    IsDirectory,
    Failed,
}

/// The parts of the script that are not `TreeIo` verbs: the raw directory delete, and what
/// the transport saw.
pub(crate) trait RawVerbs {
    /// The Kotlin `deleteFile` verb on the child directory `name` of the root, bypassing the
    /// Rust directory refusal.
    fn delete_dir_raw(&self, name: &str) -> RawDelete;
    /// How many times `verb` reached the provider.
    fn count(&self, verb: &str) -> usize;
    /// How many mutating verbs reached the provider.
    fn mutating_calls(&self) -> usize;
    /// Every mode an `openWrite` asked for.
    fn modes(&self) -> Vec<String>;
}

/// A transport that records every verb (and the mode of an `openWrite`) and forwards it.
pub(crate) struct CountingTransport {
    inner: Arc<dyn Transport>,
    seen: Mutex<Vec<(String, Option<String>)>>,
}

impl CountingTransport {
    pub(crate) fn new(inner: Arc<dyn Transport>) -> CountingTransport {
        CountingTransport { inner, seen: Mutex::new(Vec::new()) }
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, Vec<(String, Option<String>)>> {
        self.seen.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}

impl Transport for CountingTransport {
    fn call(&self, verb: &str, args: Value) -> Result<Value, CallError> {
        let mode = (verb == wire::VERB_OPEN_WRITE).then(|| args["mode"].as_str().unwrap_or("").to_owned());
        self.lock().push((verb.to_owned(), mode));
        self.inner.call(verb, args)
    }

    fn pick(&self) -> PickFuture {
        self.inner.pick()
    }
}

/// `RawVerbs` over the real link and the counting transport beneath it.
pub(crate) struct AndroidRaw {
    link: Link,
    identity: Identity,
    counting: Arc<CountingTransport>,
}

impl RawVerbs for AndroidRaw {
    fn delete_dir_raw(&self, name: &str) -> RawDelete {
        let Ok((_, doc)) = wire::tree_and_document(&self.identity.0, &self.identity.1, &[name]) else {
            return RawDelete::Failed;
        };
        match self.link.call(wire::VERB_DELETE_FILE, wire::args_delete_file(&doc), |reply| wire::decode_empty(&reply)) {
            Ok(()) => RawDelete::Done,
            Err(CallError::Kotlin(KotlinKind::IsDirectory)) => RawDelete::IsDirectory,
            Err(_) => RawDelete::Failed,
        }
    }

    fn count(&self, verb: &str) -> usize {
        self.counting.lock().iter().filter(|(seen, _)| seen == verb).count()
    }

    fn mutating_calls(&self) -> usize {
        self.counting.lock().iter().filter(|(seen, _)| MUTATING_VERBS.contains(&seen.as_str())).count()
    }

    fn modes(&self) -> Vec<String> {
        self.counting.lock().iter().filter_map(|(_, mode)| mode.clone()).collect()
    }
}

/// The tree and the raw seam over one transport, both counting through the same wrapper.
pub(crate) fn rig(transport: Arc<dyn Transport>, authority: &str, tree_doc_id: &str) -> (AndroidTreeIo, AndroidRaw) {
    let counting = Arc::new(CountingTransport::new(transport));
    let link = Link::new(Arc::clone(&counting) as Arc<dyn Transport>, CALL_WAIT);
    let io = AndroidTreeIo::new(link.clone(), authority, tree_doc_id);
    let raw = AndroidRaw { link, identity: (authority.to_owned(), tree_doc_id.to_owned()), counting };
    (io, raw)
}

// ---------------------------------------------------------------------------
// Records and the verdict
// ---------------------------------------------------------------------------

/// One step: what was expected, what happened, and whether it only records a measurement.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Step {
    pub(crate) id: &'static str,
    pub(crate) expect: String,
    pub(crate) got: String,
    pub(crate) diag: bool,
}

impl Step {
    fn matches(&self) -> bool {
        self.diag || self.got == self.expect
    }
}

/// The names, kinds and sizes of the root, `a` and `b`, sorted.
pub(crate) type Census = Vec<(&'static str, String, bool, u64)>;

pub(crate) struct Report {
    pub(crate) ok: bool,
    pub(crate) census_equal: bool,
    pub(crate) steps: Vec<Step>,
    pub(crate) caps: Caps,
    pub(crate) free: Option<u64>,
}

pub(crate) enum Outcome {
    Invalid(&'static str),
    Done(Report),
}

/// Every non-diagnostic step matched, the census is unchanged and no plain `w` open was made.
pub(crate) fn verdict(steps: &[Step], before: &Census, after: &Census, modes: &[String]) -> bool {
    steps.iter().all(Step::matches) && before == after && !modes.iter().any(|mode| mode == "w")
}

/// `^[0-9a-f]{16}-`: a name this self-test may have made.
pub(crate) fn is_run_name(name: &str) -> bool {
    let bytes = name.as_bytes();
    bytes.len() >= 17 && bytes[..16].iter().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(b)) && bytes[16] == b'-'
}

// ---------------------------------------------------------------------------
// The guard
// ---------------------------------------------------------------------------

/// The scratch directories, or the reason the tree is not the scratch tree. Read verbs only.
fn guard<T: TreeIo>(io: &T, tree_name: &str) -> Result<(T::Dir, T::Dir, T::Dir), &'static str> {
    if tree_name != SELFTEST_TREE {
        return Err("tree-name");
    }
    let root = io.root().map_err(|_| "root")?;
    let mut seen_a = false;
    let mut seen_b = false;
    for entry in io.list(&root).map_err(|_| "list")? {
        match (entry.name.as_str(), entry.kind) {
            (DIR_A, EntryKind::Dir) if !seen_a => seen_a = true,
            (DIR_B, EntryKind::Dir) if !seen_b => seen_b = true,
            (_, EntryKind::File) if is_run_name(&entry.name) => {}
            _ => return Err("layout"),
        }
    }
    if !(seen_a && seen_b) {
        return Err("layout");
    }
    let a = io.child_dir(&root, DIR_A).map_err(|_| "layout")?;
    let b = io.child_dir(&root, DIR_B).map_err(|_| "layout")?;
    for dir in [&a, &b] {
        for entry in io.list(dir).map_err(|_| "list")? {
            if entry.kind != EntryKind::File || !is_run_name(&entry.name) {
                return Err("layout");
            }
        }
    }
    Ok((root, a, b))
}

// ---------------------------------------------------------------------------
// The script
// ---------------------------------------------------------------------------

fn code(error: TreeErr) -> &'static str {
    match error {
        TreeErr::NotFound => "not-found",
        TreeErr::Exists => "exists",
        TreeErr::Changed => "changed",
        TreeErr::IsDir => "is-dir",
        TreeErr::Revoked => "revoked",
        TreeErr::Missing => "missing",
        TreeErr::Denied => "denied",
        TreeErr::Unsupported => "unsupported",
        TreeErr::Unknown => "unknown",
        TreeErr::Io => "io",
    }
}

/// A verb's error as the label the step reports.
fn lbl<X>(result: TreeResult<X>) -> Result<X, String> {
    result.map_err(|error| code(error).to_owned())
}

/// The label of a verb's outcome, for a step that expects a particular error.
fn outcome<X>(result: &TreeResult<X>) -> String {
    match result {
        Ok(_) => "ok".to_owned(),
        Err(error) => code(*error).to_owned(),
    }
}

fn need(condition: bool, tag: &str) -> Result<(), String> {
    if condition {
        Ok(())
    } else {
        Err(tag.to_owned())
    }
}

fn collapse(result: Result<String, String>) -> String {
    result.unwrap_or_else(|label| label)
}

fn ok() -> Result<String, String> {
    Ok("ok".to_owned())
}

struct Script<'a, T: TreeIo, R: RawVerbs> {
    io: &'a T,
    raw: &'a R,
    /// The 16 lower-hex digits every name of this run starts with.
    prefix: String,
    root: T::Dir,
    a: T::Dir,
    b: T::Dir,
    steps: Vec<Step>,
}

impl<'a, T: TreeIo, R: RawVerbs> Script<'a, T, R> {
    fn name(&self, tail: &str) -> String {
        format!("{}-{}", self.prefix, tail)
    }

    fn dirs(&self) -> [(&'static str, &T::Dir); 3] {
        [("root", &self.root), (DIR_A, &self.a), (DIR_B, &self.b)]
    }

    fn record(&mut self, id: &'static str, expect: &str, diag: bool, body: impl FnOnce(&Self) -> Result<String, String>) {
        let got = collapse(body(self));
        self.steps.push(Step { id, expect: expect.to_owned(), got, diag });
    }

    /// A new file with `bytes`, synced; the open handle comes back.
    fn create(&self, dir: &T::Dir, name: &str, bytes: &[u8]) -> Result<T::WFile, String> {
        let file = lbl(self.io.create_exact(dir, name))?;
        if !bytes.is_empty() {
            lbl(self.io.write_all(&file, bytes))?;
        }
        lbl(self.io.sync(&file))?;
        Ok(file)
    }

    fn read_all(&self, dir: &T::Dir, name: &str) -> Result<Vec<u8>, String> {
        let file = lbl(self.io.open_read(dir, name))?;
        let mut out = Vec::new();
        let mut buf = [0u8; 4096];
        loop {
            let read = lbl(self.io.read_at(&file, out.len() as u64, &mut buf))?;
            if read == 0 {
                return Ok(out);
            }
            out.extend_from_slice(&buf[..read]);
        }
    }

    /// The listing length and the bytes read back both equal `want`.
    fn check_file(&self, dir: &T::Dir, name: &str, want: &[u8]) -> Result<(), String> {
        let entry = lbl(self.io.stat(dir, name))?;
        need(entry.len == want.len() as u64, "length")?;
        need(self.read_all(dir, name)? == want, "bytes")
    }

    fn present(&self, dir: &T::Dir, name: &str) -> Result<bool, String> {
        match self.io.stat(dir, name) {
            Ok(_) => Ok(true),
            Err(TreeErr::NotFound) => Ok(false),
            Err(error) => Err(code(error).to_owned()),
        }
    }

    /// The names of this run in `dir`, sorted.
    fn run_names(&self, dir: &T::Dir) -> Result<Vec<String>, String> {
        let lead = format!("{}-", self.prefix);
        let mut names: Vec<String> =
            lbl(self.io.list(dir))?.into_iter().filter(|entry| entry.name.starts_with(&lead)).map(|entry| entry.name).collect();
        names.sort();
        Ok(names)
    }

    /// No name of this run anywhere carries a provider-made ` (n)` suffix.
    fn no_stray(&self) -> Result<(), String> {
        for (_, dir) in self.dirs() {
            need(self.run_names(dir)?.iter().all(|name| !name.contains(" (")), "stray")?;
        }
        Ok(())
    }

    fn census(&self) -> TreeResult<Census> {
        let mut census = Vec::new();
        for (label, dir) in self.dirs() {
            for entry in self.io.list(dir)? {
                census.push((label, entry.name, entry.kind == EntryKind::Dir, entry.len));
            }
        }
        census.sort();
        Ok(census)
    }

    fn run(&mut self) -> (Census, Census) {
        self.record("S01", "pass", false, |_| Ok("pass".to_owned()));
        let before = self.census();
        self.record("S02", "recorded", true, |_| Ok(if before.is_ok() { "recorded" } else { "failed" }.to_owned()));
        let Ok(before) = before else {
            self.steps.push(Step { id: "S02-census", expect: "ok".to_owned(), got: "failed".to_owned(), diag: false });
            return (Vec::new(), vec![("root", "unread".to_owned(), false, 0)]);
        };
        self.s03_raw_directory_delete(&before);
        self.s04_rust_directory_refusal();
        self.s05_to_s11_creates();
        self.s12_to_s15_write_modes();
        self.s16_to_s22_rename_move_delete();
        self.s23_s24_diagnostics();
        self.s25_cleanup();
        let after = self.census();
        let equal = after.as_ref().is_ok_and(|after| *after == before);
        self.record("S26", "equal", false, |_| Ok(if equal { "equal" } else { "differs" }.to_owned()));
        (before, after.unwrap_or_else(|_| vec![("root", "unread".to_owned(), false, 0)]))
    }

    /// The raw verb runs first, while `a` holds none of this run's files.
    fn s03_raw_directory_delete(&mut self, before: &Census) {
        self.record("S03", "rejected:is-directory", false, |s| {
            let answer = s.raw.delete_dir_raw(DIR_A);
            let still_dir = s.io.child_dir(&s.root, DIR_A).is_ok();
            let unchanged = s.census().is_ok_and(|now| now == *before);
            match answer {
                RawDelete::IsDirectory if still_dir && unchanged => Ok("rejected:is-directory".to_owned()),
                RawDelete::IsDirectory => Ok("a-changed".to_owned()),
                RawDelete::Done => Ok("deleted".to_owned()),
                RawDelete::Failed => Ok("rejected:other".to_owned()),
            }
        });
    }

    fn s04_rust_directory_refusal(&mut self) {
        self.record("S04", "is-dir", false, |s| {
            let before = s.raw.count(wire::VERB_DELETE_FILE);
            let result = s.io.delete_file(&s.root, DIR_A, None);
            need(s.raw.count(wire::VERB_DELETE_FILE) == before, "provider-called")?;
            Ok(outcome(&result))
        });
    }

    fn s05_to_s11_creates(&mut self) {
        let plain = self.name("plain.dat");
        self.record("S05", "ok", false, |s| {
            s.create(&s.root, &plain, b"hello world")?;
            s.check_file(&s.root, &plain, b"hello world")?;
            ok()
        });
        let mut expected = vec![plain.clone()];
        let tails: [(&'static str, &str, &[u8]); 4] = [
            ("S06", "50%.txt", b"six"),
            ("S07", "#1.txt", b"seven"),
            ("S08", " sp.txt", b"eight"),
            ("S09", "\u{e9}\u{65e5}\u{672c}\u{1f600}.txt", b"nine nine"),
        ];
        for (id, tail, bytes) in tails {
            let name = self.name(tail);
            expected.push(name.clone());
            let mut sorted = expected.clone();
            sorted.sort();
            self.record(id, "ok", false, |s| {
                s.create(&s.root, &name, bytes)?;
                s.check_file(&s.root, &name, bytes)?;
                need(s.run_names(&s.root)? == sorted, "listing")?;
                ok()
            });
        }
        self.record("S10", "exists", false, |s| {
            let result = s.io.create_exact(&s.root, &plain);
            s.no_stray()?;
            s.check_file(&s.root, &plain, b"hello world")?;
            Ok(outcome(&result))
        });
        let (lower, upper) = (self.name("Case.dat"), self.name("CASE.dat"));
        let mut second_outcome = "second:not-reached".to_owned();
        self.record("S11", "no-stray", false, |s| {
            s.create(&s.root, &lower, b"c")?;
            let second = s.io.create_exact(&s.root, &upper);
            s.no_stray()?;
            second_outcome = format!("second:{}", outcome(&second));
            Ok("no-stray".to_owned())
        });
        self.record("S11-diag", "recorded", true, |_| Ok(second_outcome.clone()));
    }

    fn s12_to_s15_write_modes(&mut self) {
        let plain = self.name("plain.dat");
        let empty = self.name("z.dat");
        self.record("S12", "ok", false, |s| {
            s.create(&s.root, &empty, b"zero")?;
            let file = lbl(s.io.open_replace(&s.root, &plain))?;
            lbl(s.io.write_all(&file, b"abcde"))?;
            lbl(s.io.sync(&file))?;
            s.check_file(&s.root, &plain, b"abcde")?;
            let zero = lbl(s.io.open_replace(&s.root, &empty))?;
            lbl(s.io.sync(&zero))?;
            s.check_file(&s.root, &empty, b"")?;
            ok()
        });
        self.record("S13", "ok", false, |s| {
            let file = lbl(s.io.open_append(&s.root, &plain))?;
            lbl(s.io.write_all(&file, b"xyz"))?;
            lbl(s.io.sync(&file))?;
            s.check_file(&s.root, &plain, b"abcdexyz")?;
            ok()
        });
        self.record("S14", "ok", false, |s| {
            let file = lbl(s.io.open_in_place(&s.root, &plain))?;
            lbl(s.io.set_len(&file, 2))?;
            lbl(s.io.set_len(&file, 64))?;
            lbl(s.io.sync(&file))?;
            let bytes = s.read_all(&s.root, &plain)?;
            need(bytes.len() == 64, "length")?;
            need(&bytes[..2] == b"ab", "kept-bytes")?;
            need(bytes[2..].iter().all(|byte| *byte == 0), "zero-fill")?;
            ok()
        });
        let wt = self.name("w.dat");
        self.record("S15", "unsupported", false, |s| {
            let file = s.create(&s.root, &wt, b"abc")?;
            let result = s.io.set_len(&file, 1);
            s.check_file(&s.root, &wt, b"abc")?;
            Ok(outcome(&result))
        });
    }

    fn s16_to_s22_rename_move_delete(&mut self) {
        let plain = self.name("plain.dat");
        let (r1, r2) = (self.name("r1"), self.name("r2"));
        self.record("S16", "ok", false, |s| {
            s.create(&s.root, &r1, b"rrrr")?;
            lbl(s.io.rename_exact(&s.root, &r1, &r2))?;
            s.no_stray()?;
            need(s.present(&s.root, &r2)? && !s.present(&s.root, &r1)?, "listing")?;
            ok()
        });
        self.record("S17", "exists", false, |s| {
            let result = s.io.rename_exact(&s.root, &r2, &plain);
            need(s.present(&s.root, &r2)?, "source-gone")?;
            s.no_stray()?;
            Ok(outcome(&result))
        });
        self.record("S18", "exists", false, |s| {
            let before = s.raw.count(wire::VERB_RENAME);
            let result = s.io.rename_exact(&s.root, &r2, &r2);
            need(s.raw.count(wire::VERB_RENAME) == before, "provider-called")?;
            Ok(outcome(&result))
        });
        let moved = self.name("m.dat");
        self.record("S19", "ok", false, |s| {
            s.create(&s.a, &moved, b"move")?;
            lbl(s.io.move_into(&s.a, &moved, &s.b))?;
            need(s.present(&s.b, &moved)? && !s.present(&s.a, &moved)?, "not-moved")?;
            lbl(s.io.move_into(&s.b, &moved, &s.a))?;
            need(s.present(&s.a, &moved)? && !s.present(&s.b, &moved)?, "not-back")?;
            s.check_file(&s.a, &moved, b"move")?;
            ok()
        });
        self.record("S20", "exists", false, |s| {
            s.create(&s.b, &moved, b"twin")?;
            let before = s.raw.count(wire::VERB_MOVE);
            let result = s.io.move_into(&s.a, &moved, &s.b);
            need(s.raw.count(wire::VERB_MOVE) == before, "provider-called")?;
            need(s.present(&s.a, &moved)? && s.present(&s.b, &moved)?, "twin-gone")?;
            Ok(outcome(&result))
        });
        let doomed = self.name("d.dat");
        self.record("S21", "changed", false, |s| {
            s.create(&s.root, &doomed, b"sixsix")?;
            let result = s.io.delete_file(&s.root, &doomed, Some(7));
            need(s.present(&s.root, &doomed)?, "file-gone")?;
            Ok(outcome(&result))
        });
        self.record("S22", "ok", false, |s| {
            lbl(s.io.delete_file(&s.root, &doomed, Some(6)))?;
            need(!s.present(&s.root, &doomed)?, "file-present")?;
            ok()
        });
    }

    /// P-3 and P-8: recorded, never blocking.
    fn s23_s24_diagnostics(&mut self) {
        let plain = self.name("plain.dat");
        self.record("S23", "recorded", true, |s| {
            let file = lbl(s.io.open_in_place(&s.root, &plain))?;
            Ok(match s.io.free_bytes_at(&file) {
                Some(free) => format!("free:{free}"),
                None => "free:none".to_owned(),
            })
        });
        self.record("S24", "recorded", true, |s| {
            let file = lbl(s.io.open_in_place(&s.root, &plain))?;
            let length = s.io.fstat_len(&file).map_or("none".to_owned(), |len| len.to_string());
            let mut buf = [0u8; 8];
            let read = s.io.pread_write_fd(&file, 0, &mut buf).map_or("none".to_owned(), |read| read.to_string());
            Ok(format!("fstat:{length},pread:{read}"))
        });
    }

    /// Deletes exactly the names of this run, file by file.
    fn s25_cleanup(&mut self) {
        self.record("S25", "ok", false, |s| {
            let mut failed = 0usize;
            for (_, dir) in s.dirs() {
                for name in s.run_names(dir)? {
                    if s.io.delete_file(dir, &name, None).is_err() {
                        failed += 1;
                    }
                }
            }
            if failed == 0 {
                ok()
            } else {
                Ok(format!("failed:{failed}"))
            }
        });
    }
}

/// Runs the guard, then the script. A guard failure makes no mutating call.
pub(crate) fn execute<T: TreeIo, R: RawVerbs>(io: &T, raw: &R, tree_name: &str) -> Outcome {
    let (root, a, b) = match guard(io, tree_name) {
        Ok(dirs) => dirs,
        Err(reason) => return Outcome::Invalid(reason),
    };
    let prefix: String = uuid::Uuid::new_v4().simple().to_string().chars().take(16).collect();
    let mut script = Script { io, raw, prefix, root, a, b, steps: Vec::new() };
    let (before, after) = script.run();
    let ok = verdict(&script.steps, &before, &after, &raw.modes());
    Outcome::Done(Report { ok, census_equal: before == after, steps: script.steps, caps: io.caps(), free: io.free_bytes() })
}

/// The ASCII reply. It names steps and outcomes only, never a listing.
pub(crate) fn reply(outcome: &Outcome) -> Value {
    match outcome {
        Outcome::Invalid(reason) => json!({ "ok": false, "invalid": true, "reason": reason }),
        Outcome::Done(report) => json!({
            "ok": report.ok,
            "census_equal": report.census_equal,
            "steps": report.steps.iter().map(|step| json!({
                "id": step.id,
                "expect": step.expect,
                "got": step.got,
                "match": step.matches(),
                "diag": step.diag,
            })).collect::<Vec<Value>>(),
            "caps": {
                "publish": format!("{:?}", report.caps.publish),
                "sync_dir": report.caps.sync_dir,
                "set_len": report.caps.set_len,
                "read_at": report.caps.read_at,
                "free_bytes": report.caps.free_bytes,
            },
            "free": report.free,
        }),
    }
}

/// `saf_selftest`: runs the script on the folder `canon` names, when it is the scratch tree.
#[tauri::command]
pub async fn saf_selftest<R: Runtime>(app: AppHandle<R>, canon: String) -> Result<Value, String> {
    let Ok(checked) = plugin::check(app.clone(), canon).await else {
        return Ok(reply(&Outcome::Invalid("check")));
    };
    let Ok(transport) = plugin::transport_of(&app) else {
        return Ok(reply(&Outcome::Invalid("transport")));
    };
    let name = checked.tree_doc_id.rsplit(['/', ':']).next().unwrap_or("").to_owned();
    tauri::async_runtime::spawn_blocking(move || {
        let (io, raw) = rig(transport, &checked.authority, &checked.tree_doc_id);
        reply(&execute(&io, &raw, &name))
    })
    .await
    .map_err(|_| "the self-test task failed".to_owned())
}
