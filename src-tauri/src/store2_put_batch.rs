//! `put_store2_units_b64`: writes many framed store2 units in one call.
//!
//! Every unit goes through the single-file durable routine `write_durable_with`,
//! one after the other: temp file written and flushed, rename, directory flush
//! and the flush of a directory the write created. Each of those finishes before
//! the next unit starts and before the reply. A fail-closed present check runs
//! before each unit, and the loop stops at the first unit that is not written and
//! flushed, so the units on disk are always an in-order prefix of the batch.
//! Nothing here batches a flush across units.
//!
//! The body is the standard base64 of the `put_assets_batch` frames:
//! `[u32 LE keyLen][key][u32 LE dataLen][data]`. A refusal of the whole call
//! (bad base64, a body above the cap, malformed frames, too many frames, a key
//! outside `store2/`, a refused or repeated key) happens before any disk access.
//!
//! The reply is an array with one object per frame: `{k:"ok",flushed}`,
//! `{k:"exists"}`, `{k:"error",message}` or `{k:"skipped"}`. It stays under
//! Tauri's 8192-byte JSON eval threshold, which keeps it deliverable to a hidden
//! Android page: at the page's cap of 64 units it is about 2 KB, and the ceiling
//! of 256 units with one error message stays below the threshold. The page cap is
//! the operative bound.

use crate::asset_batch::{decode_b64_body, parse_frames};
use crate::durable_write::{resolve_key, FileOps, RealOps};
use serde_json::{json, Value};
use std::collections::HashSet;
use std::path::Path;

/// The most units one call carries; a transport ceiling above the page's own cap.
pub(crate) const STORE2_PUT_BATCH_MAX_UNITS: usize = 256;

const STORE2_PREFIX: &str = "store2/";

/// What happened to one unit of a batch.
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum UnitOutcome {
    /// Written. The flag is whether every directory flush after the rename succeeded.
    Written(bool),
    /// A file already stands at the key; nothing was written.
    Exists,
    /// The unit could not be checked or written.
    Failed(String),
    /// Never started: an earlier unit did not finish written and flushed.
    Skipped,
}

impl UnitOutcome {
    fn to_json(&self) -> Value {
        match self {
            UnitOutcome::Written(flushed) => json!({ "k": "ok", "flushed": flushed }),
            UnitOutcome::Exists => json!({ "k": "exists" }),
            UnitOutcome::Failed(message) => json!({ "k": "error", "message": message }),
            UnitOutcome::Skipped => json!({ "k": "skipped" }),
        }
    }
}

/// `isStore2Key`: `store2/` and at least one more character, case-sensitive.
fn is_store2_key(key: &str) -> bool {
    key.len() > STORE2_PREFIX.len() && key.starts_with(STORE2_PREFIX)
}

/// The whole job of a batch: decode, validate every key, then write the units in
/// frame order through `write_item`, one at a time. `write_item` receives the
/// resolved target and the unit bytes and answers like `write_durable_with`. The
/// key rules, the present check, the stop rule and the outcome list live only
/// here, so a timed write cannot skip them.
pub(crate) fn put_store2_units_core<O: FileOps>(
    ops: &O,
    base: &Path,
    body: &str,
    mut write_item: impl FnMut(&O, &Path, &[u8]) -> Result<bool, String>,
) -> Result<Vec<UnitOutcome>, String> {
    let bytes = decode_b64_body(body)?;
    let frames = parse_frames(&bytes)?;
    if frames.len() > STORE2_PUT_BATCH_MAX_UNITS {
        return Err(format!("the batch holds more than {} units", STORE2_PUT_BATCH_MAX_UNITS));
    }
    let mut seen: HashSet<&str> = HashSet::with_capacity(frames.len());
    let mut targets = Vec::with_capacity(frames.len());
    for frame in &frames {
        if !is_store2_key(&frame.key) {
            return Err("refused key: a batch writes store2 units only".to_string());
        }
        if let Some(reason) = crate::store2_gate::ungated_write_refusal(&frame.key) {
            return Err(reason.to_string());
        }
        targets.push(resolve_key(base, &frame.key)?);
        if !seen.insert(frame.key.as_str()) {
            return Err("refused key: a key is repeated in the batch".to_string());
        }
    }

    let mut outcomes = Vec::with_capacity(frames.len());
    let mut stopped = false;
    for (frame, target) in frames.iter().zip(&targets) {
        if stopped {
            outcomes.push(UnitOutcome::Skipped);
            continue;
        }
        let outcome = match ops.is_file(target) {
            Ok(true) => UnitOutcome::Exists,
            Err(error) => UnitOutcome::Failed(format!("failed to check {}: {}", frame.key, error)),
            Ok(false) => match write_item(ops, target, &bytes[frame.start..frame.end]) {
                Ok(flushed) => UnitOutcome::Written(flushed),
                Err(message) => UnitOutcome::Failed(message),
            },
        };
        stopped = !matches!(outcome, UnitOutcome::Written(true));
        outcomes.push(outcome);
    }
    Ok(outcomes)
}

/// The command's work apart from reading the arguments: the batch under `base`
/// on the real file system, as the JSON reply. A measurement build times each
/// unit's write; the core, and with it every rule, is the same.
pub(crate) fn run_put_batch(base: &Path, body: &str) -> Result<Value, String> {
    #[cfg(feature = "measure")]
    let outcomes = put_store2_units_core(&RealOps, base, body, |_ops, target, bytes| {
        crate::native_measure::put_target(target, bytes)
    })?;
    #[cfg(not(feature = "measure"))]
    let outcomes = put_store2_units_core(&RealOps, base, body, |ops, target, bytes| {
        crate::durable_write::write_durable_with(ops, target, bytes)
    })?;
    Ok(Value::Array(outcomes.iter().map(UnitOutcome::to_json).collect()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::durable_write::write_durable_with;
    use base64::{engine::general_purpose, Engine};
    use std::cell::RefCell;
    use std::fs;
    use std::io;
    use std::path::PathBuf;

    const CASES: &str = include_str!("../../src/ts/storage/tests/store2PutBatchCases.json");

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("risu-store2-batch-{}-{}", name, uuid::Uuid::new_v4().simple()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    /// The frames of `units`, as the page encodes them, in standard base64.
    fn body_of(units: &[(&str, &[u8])]) -> String {
        let mut raw = Vec::new();
        for (key, data) in units {
            raw.extend_from_slice(&(key.len() as u32).to_le_bytes());
            raw.extend_from_slice(key.as_bytes());
            raw.extend_from_slice(&(data.len() as u32).to_le_bytes());
            raw.extend_from_slice(data);
        }
        general_purpose::STANDARD.encode(raw)
    }

    /// The real file system with one injected fault (a step name and which
    /// occurrence of it fails, counting from 1) and a record of every step, with
    /// the path each step names.
    struct Faulty {
        fail: Option<(&'static str, usize)>,
        steps: RefCell<Vec<&'static str>>,
        paths: RefCell<Vec<PathBuf>>,
    }

    impl Faulty {
        fn new() -> Self {
            Faulty { fail: None, steps: RefCell::new(Vec::new()), paths: RefCell::new(Vec::new()) }
        }
        fn failing(step: &'static str, nth: usize) -> Self {
            Faulty { fail: Some((step, nth)), steps: RefCell::new(Vec::new()), paths: RefCell::new(Vec::new()) }
        }
        fn note(&self, step: &'static str, path: &Path) {
            self.steps.borrow_mut().push(step);
            self.paths.borrow_mut().push(path.to_path_buf());
        }
        /// Records `step` and says whether this occurrence is the injected fault.
        fn hit(&self, step: &'static str, path: &Path) -> bool {
            self.note(step, path);
            match self.fail {
                Some((name, nth)) => name == step && self.steps.borrow().iter().filter(|s| **s == step).count() == nth,
                None => false,
            }
        }
        fn count(&self, step: &str) -> usize {
            self.steps.borrow().iter().filter(|s| **s == step).count()
        }
        fn recorded(&self) -> Vec<&'static str> {
            self.steps.borrow().clone()
        }
        /// Every step with its path, as the shared fixture writes it: relative to
        /// `base` with forward slashes, the root as ".", and a temp name as "<tmp>".
        fn recorded_trace(&self, base: &Path) -> Vec<(String, String)> {
            let steps = self.steps.borrow();
            let paths = self.paths.borrow();
            steps
                .iter()
                .zip(paths.iter())
                .map(|(step, path)| {
                    let relative = path.strip_prefix(base).expect("a step stays under the data root");
                    let mut parts: Vec<String> = relative
                        .components()
                        .map(|part| part.as_os_str().to_string_lossy().into_owned())
                        .collect();
                    if let Some(last) = parts.last_mut() {
                        if last.starts_with("risu-write-") && last.ends_with(".tmp") {
                            *last = "<tmp>".to_string();
                        }
                    }
                    let text = if parts.is_empty() { ".".to_string() } else { parts.join("/") };
                    (step.to_string(), text)
                })
                .collect()
        }
        fn fault() -> io::Error {
            io::Error::new(io::ErrorKind::Other, "injected fault")
        }
    }

    impl FileOps for Faulty {
        fn create_synced(&self, temp: &Path, bytes: &[u8]) -> io::Result<()> {
            if self.hit("create_synced", temp) {
                // A cut temp file is left behind, as a full disk leaves one.
                let _ = RealOps.create_unflushed(temp, &bytes[..bytes.len() / 2]);
                return Err(Self::fault());
            }
            RealOps.create_synced(temp, bytes)
        }
        fn create_unflushed(&self, temp: &Path, bytes: &[u8]) -> io::Result<()> {
            self.note("create_unflushed", temp);
            RealOps.create_synced(temp, bytes)
        }
        fn create_empty(&self, temp: &Path) -> io::Result<()> {
            RealOps.create_empty(temp)
        }
        fn append(&self, temp: &Path, offset: u64, bytes: &[u8]) -> io::Result<()> {
            RealOps.append(temp, offset, bytes)
        }
        fn sync_file(&self, path: &Path) -> io::Result<()> {
            RealOps.sync_file(path)
        }
        fn rename(&self, from: &Path, to: &Path) -> io::Result<()> {
            if self.hit("rename", to) {
                return Err(io::Error::from_raw_os_error(1));
            }
            RealOps.rename(from, to)
        }
        fn sync_dir(&self, dir: &Path) -> io::Result<()> {
            if self.hit("sync_dir", dir) {
                return Err(Self::fault());
            }
            RealOps.sync_dir(dir)
        }
        fn remove(&self, path: &Path) -> io::Result<()> {
            self.note("remove", path);
            RealOps.remove(path)
        }
        fn sleep_ms(&self, _ms: u64) {}
        fn temp_name(&self) -> String {
            RealOps.temp_name()
        }
        fn is_file(&self, path: &Path) -> io::Result<bool> {
            if self.hit("is_file", path) {
                return Err(io::Error::new(io::ErrorKind::PermissionDenied, "metadata refused"));
            }
            RealOps.is_file(path)
        }
    }

    fn run(ops: &Faulty, base: &Path, units: &[(&str, &[u8])]) -> Result<Vec<UnitOutcome>, String> {
        put_store2_units_core(ops, base, &body_of(units), |o, target, bytes| write_durable_with(o, target, bytes))
    }

    fn names_in(dir: &Path) -> Vec<String> {
        let mut names: Vec<String> = fs::read_dir(dir)
            .unwrap()
            .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        names.sort();
        names
    }

    const THREE: [(&str, &[u8]); 3] = [("store2/a", b"AAA"), ("store2/b", b"BBB"), ("store2/c", b"CCC")];

    fn with_store2(name: &str) -> PathBuf {
        let base = scratch(name);
        fs::create_dir_all(base.join("store2")).unwrap();
        base
    }

    fn is_error(outcome: &UnitOutcome) -> bool {
        matches!(outcome, UnitOutcome::Failed(_))
    }

    #[test]
    fn store2_put_batch_r1_each_unit_runs_every_durable_step_in_order() {
        let base = with_store2("r1");
        let ops = Faulty::new();
        let outcomes = run(&ops, &base, &THREE).unwrap();
        assert_eq!(outcomes, vec![UnitOutcome::Written(true), UnitOutcome::Written(true), UnitOutcome::Written(true)]);
        let expected = ["is_file", "create_synced", "rename", "sync_dir"];
        let steps = ops.recorded();
        assert_eq!(steps.len(), expected.len() * 3, "{steps:?}");
        for unit in steps.chunks(expected.len()) {
            assert_eq!(unit, expected, "{steps:?}");
        }
        assert_eq!(ops.count("create_unflushed"), 0);
        assert_eq!(fs::read(base.join("store2/c")).unwrap(), b"CCC");
        assert_eq!(names_in(&base.join("store2")), vec!["a", "b", "c"]);
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn store2_put_batch_r2_an_unflushed_unit_stops_the_batch() {
        let base = with_store2("r2");
        let ops = Faulty::failing("sync_dir", 2);
        let outcomes = run(&ops, &base, &THREE).unwrap();
        assert_eq!(outcomes, vec![UnitOutcome::Written(true), UnitOutcome::Written(false), UnitOutcome::Skipped]);
        assert!(base.join("store2/b").is_file());
        assert!(!base.join("store2/c").exists());
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn store2_put_batch_r3_a_failed_temp_write_stops_the_batch_and_leaves_no_temp() {
        let base = with_store2("r3");
        let ops = Faulty::failing("create_synced", 2);
        let outcomes = run(&ops, &base, &THREE).unwrap();
        assert_eq!(outcomes[0], UnitOutcome::Written(true));
        assert!(is_error(&outcomes[1]), "{outcomes:?}");
        assert_eq!(outcomes[2], UnitOutcome::Skipped);
        assert_eq!(names_in(&base.join("store2")), vec!["a"]);
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn store2_put_batch_r4_a_failed_rename_stops_the_batch_and_leaves_no_temp() {
        let base = with_store2("r4");
        let ops = Faulty::failing("rename", 2);
        let outcomes = run(&ops, &base, &THREE).unwrap();
        assert_eq!(outcomes[0], UnitOutcome::Written(true));
        assert!(is_error(&outcomes[1]), "{outcomes:?}");
        assert_eq!(outcomes[2], UnitOutcome::Skipped);
        assert_eq!(names_in(&base.join("store2")), vec!["a"]);
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn store2_put_batch_r5_an_existing_file_is_kept_and_stops_the_batch() {
        let base = with_store2("r5");
        fs::write(base.join("store2/b"), b"OLD").unwrap();
        let ops = Faulty::new();
        let outcomes = run(&ops, &base, &THREE).unwrap();
        assert_eq!(outcomes, vec![UnitOutcome::Written(true), UnitOutcome::Exists, UnitOutcome::Skipped]);
        assert_eq!(fs::read(base.join("store2/b")).unwrap(), b"OLD");
        assert!(!base.join("store2/c").exists());
        assert_eq!(ops.count("create_synced"), 1);
        let _ = fs::remove_dir_all(&base);
    }

    #[cfg(feature = "measure")]
    #[test]
    fn store2_put_batch_r5m_the_measured_path_keeps_the_present_check() {
        let base = with_store2("r5m");
        fs::write(base.join("store2/b"), b"OLD").unwrap();
        crate::native_measure::put_reset();
        let reply = run_put_batch(&base, &body_of(&THREE)).unwrap();
        assert_eq!(
            reply,
            json!([{ "k": "ok", "flushed": true }, { "k": "exists" }, { "k": "skipped" }])
        );
        assert_eq!(fs::read(base.join("store2/b")).unwrap(), b"OLD");
        assert!(!base.join("store2/c").exists());
        let status = crate::native_measure::put_status();
        assert_eq!(status["files"], json!(1), "{status}");
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn store2_put_batch_r6_a_directory_at_the_key_is_an_error_not_exists() {
        let base = with_store2("r6");
        fs::create_dir_all(base.join("store2/b")).unwrap();
        let ops = Faulty::new();
        let outcomes = run(&ops, &base, &THREE).unwrap();
        assert_eq!(outcomes[0], UnitOutcome::Written(true));
        assert!(is_error(&outcomes[1]), "{outcomes:?}");
        assert_eq!(outcomes[2], UnitOutcome::Skipped);
        assert!(base.join("store2/b").is_dir());
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn store2_put_batch_r7_a_refused_key_refuses_the_whole_call_before_any_write() {
        for bad in ["assets/x", "store2-commit", "store2/risu-write-0123456789abcdef.tmp", "store2/../x", "store2/", "Store2/x"] {
            let base = scratch("r7");
            let ops = Faulty::new();
            let result = run(&ops, &base, &[("store2/a", b"AAA"), ("store2/b", b"BBB"), (bad, b"X")]);
            assert!(result.is_err(), "{bad}: {result:?}");
            assert!(ops.recorded().is_empty(), "{bad}: {:?}", ops.recorded());
            assert!(names_in(&base).is_empty(), "{bad}: {:?}", names_in(&base));
            let _ = fs::remove_dir_all(&base);
        }
    }

    #[test]
    fn store2_put_batch_r8_a_repeated_key_refuses_the_whole_call() {
        let base = scratch("r8");
        let ops = Faulty::new();
        let result = run(&ops, &base, &[("store2/a", b"AAA"), ("store2/b", b"BBB"), ("store2/a", b"AAA")]);
        assert!(result.is_err(), "{result:?}");
        assert!(names_in(&base).is_empty());
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn store2_put_batch_r9_an_unusable_body_refuses_the_whole_call() {
        let base = scratch("r9");
        let ops = Faulty::new();
        let keys: Vec<String> = (0..STORE2_PUT_BATCH_MAX_UNITS + 1).map(|n| format!("store2/k{n:04}")).collect();
        let too_many: Vec<(&str, &[u8])> = keys.iter().map(|key| (key.as_str(), b"x" as &[u8])).collect();
        let at_cap: Vec<(&str, &[u8])> = too_many[..STORE2_PUT_BATCH_MAX_UNITS].to_vec();
        assert!(run(&ops, &base, &too_many).is_err());

        // A frame cut short, and bytes left over after the last frame.
        let whole = general_purpose::STANDARD.decode(body_of(&[("store2/a", b"AAA")])).unwrap();
        let cut = general_purpose::STANDARD.encode(&whole[..whole.len() - 1]);
        let extra = general_purpose::STANDARD.encode([whole.clone(), vec![1, 2]].concat());
        let core = |body: &str| put_store2_units_core(&ops, &base, body, |o, t, d| write_durable_with(o, t, d));
        assert!(core(&cut).is_err());
        assert!(core(&extra).is_err());
        assert!(core("***not base64***").is_err());
        // Above the encoded-size guard, and within it but above the decoded cap.
        assert!(core(&"A".repeat(12_000_000)).is_err());
        let decoded_over = general_purpose::STANDARD.encode(vec![0u8; crate::asset_batch::MAX_B64_BODY_BYTES + 1]);
        assert!(core(&decoded_over).is_err());

        assert!(ops.recorded().is_empty(), "{:?}", ops.recorded());
        assert!(names_in(&base).is_empty());
        // The cap itself is allowed.
        assert_eq!(run(&ops, &base, &at_cap).unwrap().len(), STORE2_PUT_BATCH_MAX_UNITS);
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn store2_put_batch_r10_the_shared_cases_parse_and_answer_alike() {
        let cases: Value = serde_json::from_str(CASES).expect("the shared cases are JSON");
        let cases = cases["cases"].as_array().expect("a cases list");
        assert!(!cases.is_empty());
        for case in cases {
            let name = case["name"].as_str().unwrap();
            let body = case["body"].as_str().unwrap();
            let base = scratch("r10");
            if let Some(existing) = case["existing"].as_array() {
                for entry in existing {
                    let target = base.join(entry["key"].as_str().unwrap());
                    fs::create_dir_all(target.parent().unwrap()).unwrap();
                    fs::write(target, hex(entry["dataHex"].as_str().unwrap())).unwrap();
                }
            }
            if let Some(units) = case["units"].as_array() {
                let frames = parse_frames(&decode_b64_body(body).unwrap()).unwrap();
                let raw = decode_b64_body(body).unwrap();
                assert_eq!(frames.len(), units.len(), "{name}");
                for (frame, unit) in frames.iter().zip(units) {
                    assert_eq!(frame.key, unit["key"].as_str().unwrap(), "{name}");
                    assert_eq!(&raw[frame.start..frame.end], hex(unit["dataHex"].as_str().unwrap()).as_slice(), "{name}");
                }
            }
            let ops = Faulty::new();
            let result = put_store2_units_core(&ops, &base, body, |o, t, d| write_durable_with(o, t, d));
            match case["refused"].as_str() {
                Some(_) => {
                    assert!(result.is_err(), "{name}: {result:?}");
                    assert!(ops.recorded().is_empty(), "{name}");
                }
                None => {
                    let outcomes = result.unwrap_or_else(|e| panic!("{name}: {e}"));
                    let reply = Value::Array(outcomes.iter().map(UnitOutcome::to_json).collect());
                    assert_eq!(reply, case["outcomes"], "{name}");
                    if let Some(units) = case["units"].as_array() {
                        for (unit, outcome) in units.iter().zip(&outcomes) {
                            if *outcome == UnitOutcome::Written(true) {
                                let on_disk = fs::read(base.join(unit["key"].as_str().unwrap())).unwrap();
                                assert_eq!(on_disk, hex(unit["dataHex"].as_str().unwrap()), "{name}");
                            }
                        }
                    }
                }
            }
            let _ = fs::remove_dir_all(&base);
        }
    }

    fn hex(text: &str) -> Vec<u8> {
        (0..text.len() / 2).map(|n| u8::from_str_radix(&text[n * 2..n * 2 + 2], 16).unwrap()).collect()
    }

    #[test]
    fn store2_put_batch_r14_the_per_file_trace_equals_the_shared_fixture() {
        let fixture: Value = serde_json::from_str(CASES).expect("the shared cases are JSON");
        let entries = fixture["stepTraces"]["entries"].as_array().expect("a stepTraces entries list");
        let mut checked = 0;
        for entry in entries.iter().filter(|entry| entry["mode"] == "perFile") {
            let name = entry["name"].as_str().unwrap();
            assert_eq!(entry["verifiedBy"], "rust", "{name}");
            let base = scratch("r14");
            if entry["freshStore2"] != true {
                fs::create_dir_all(base.join("store2")).unwrap();
            }
            for key in entry["existing"].as_array().into_iter().flatten() {
                let target = base.join(key.as_str().unwrap());
                fs::create_dir_all(target.parent().unwrap()).unwrap();
                fs::write(target, b"OLD").unwrap();
            }
            let ops = match entry["fault"].as_object() {
                Some(fault) => {
                    let step = match fault["step"].as_str().unwrap() {
                        "create_synced" => "create_synced",
                        "sync_dir" => "sync_dir",
                        "rename" => "rename",
                        "is_file" => "is_file",
                        other => panic!("{name}: no fault step {other}"),
                    };
                    Faulty::failing(step, fault["nth"].as_u64().unwrap() as usize)
                }
                None => Faulty::new(),
            };
            let units: Vec<(&str, &[u8])> = entry["units"]
                .as_array()
                .unwrap()
                .iter()
                .map(|key| (key.as_str().unwrap(), b"DATA" as &[u8]))
                .collect();
            let outcomes = run(&ops, &base, &units).unwrap_or_else(|e| panic!("{name}: {e}"));

            // An error reply is compared by its kind alone.
            let reply: Vec<Value> = outcomes
                .iter()
                .map(|outcome| match outcome {
                    UnitOutcome::Failed(_) => json!({ "k": "error" }),
                    other => other.to_json(),
                })
                .collect();
            assert_eq!(Value::Array(reply), entry["outcomes"], "{name}");

            let expected: Vec<(String, String)> = entry["steps"]
                .as_array()
                .unwrap()
                .iter()
                .map(|step| (step["op"].as_str().unwrap().to_string(), step["path"].as_str().unwrap().to_string()))
                .collect();
            assert_eq!(ops.recorded_trace(&base), expected, "{name}");
            let _ = fs::remove_dir_all(&base);
            checked += 1;
        }
        assert!(checked >= 7, "the fixture lists the per-file cases: {checked}");
    }

    #[test]
    fn store2_put_batch_r11_a_new_store2_directory_is_flushed_in_its_parent_after_the_rename() {
        let base = scratch("r11");
        let ops = Faulty::new();
        let outcomes = run(&ops, &base, &THREE).unwrap();
        assert_eq!(outcomes, vec![UnitOutcome::Written(true), UnitOutcome::Written(true), UnitOutcome::Written(true)]);
        let steps = ops.recorded();
        // First unit: the entry flush, then the new directory's flush in its parent.
        assert_eq!(
            &steps[..5],
            ["is_file", "create_synced", "rename", "sync_dir", "sync_dir"],
            "{steps:?}"
        );
        assert_eq!(ops.count("sync_dir"), 4, "{steps:?}");
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn store2_put_batch_r12_a_present_check_error_writes_nothing_for_that_unit() {
        let base = with_store2("r12");
        let ops = Faulty::failing("is_file", 2);
        let outcomes = run(&ops, &base, &THREE).unwrap();
        assert_eq!(outcomes[0], UnitOutcome::Written(true));
        match &outcomes[1] {
            UnitOutcome::Failed(message) => assert!(message.contains("metadata refused"), "{message}"),
            other => panic!("{other:?}"),
        }
        assert_eq!(outcomes[2], UnitOutcome::Skipped);
        assert_eq!(ops.count("create_synced"), 1);
        assert_eq!(names_in(&base.join("store2")), vec!["a"]);
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn store2_put_batch_r13_the_largest_reply_stays_under_the_eval_threshold() {
        let mut outcomes: Vec<UnitOutcome> = (0..STORE2_PUT_BATCH_MAX_UNITS - 1).map(|_| UnitOutcome::Written(true)).collect();
        outcomes.push(UnitOutcome::Failed("m".repeat(512)));
        let reply = Value::Array(outcomes.iter().map(UnitOutcome::to_json).collect());
        let text = serde_json::to_string(&reply).unwrap();
        assert!(text.len() < 8192, "{}", text.len());
    }
}
