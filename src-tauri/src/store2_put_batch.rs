//! `put_store2_units_b64`: writes many framed store2 units in one call.
//!
//! On Linux and Android the release routine is the held-temp routine
//! (`commit_held`): every temp is written unflushed and kept open, each gets a
//! writeback kick, every file is flushed (one checked fsync per file, concurrently),
//! and only then do the renames run, each behind a second present check, followed
//! by the directory flushes. A failure before the first rename answers `Failed`
//! for every unit, with the cause of the lowest failing unit, and leaves no
//! rename and no temp. A kick that reports itself unavailable switches this and
//! every later batch to the Step 2 routine below. Windows and macOS always run
//! Step 2.
//!
//! The batch routine (Step 2) stages the units one after the other: a fail-closed
//! present check, the missing directories, a temp file written and flushed
//! (`create_synced`), and the rename. The loop stops at the first unit that does
//! not rename, so the renamed units are always an in-order prefix of the batch.
//! Only the file flush stays per unit. After the loop, whether it ran to the end
//! or stopped, the directory flushes the batch owes run once each: one per
//! distinct directory that received a rename, in order of first rename, then the
//! flush of the parent of every directory this batch created, outermost first.
//! The reply is built only after all of them returned, and every owed flush is
//! attempted even after one failed. A failed directory flush marks every unit
//! renamed into that directory unflushed; a failed parent flush marks every unit
//! renamed at or below the created directory unflushed. A unit is therefore
//! `Written(true)` only when its file flush and every directory flush covering
//! its name succeeded.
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

use crate::asset_batch::{decode_b64_body, parse_frames, Frame};
use crate::durable_write::{rename_with_retry, resolve_key, FileOps};
use crate::writeback::{kick_is_unavailable, HeldTemp};
use serde_json::{json, Value};
use std::collections::HashSet;
use std::io;
use std::path::{Path, PathBuf};

/// The most units one call carries; a transport ceiling above the page's own cap.
pub(crate) const STORE2_PUT_BATCH_MAX_UNITS: usize = 256;

const STORE2_PREFIX: &str = "store2/";

/// What happened to one unit of a batch.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum UnitOutcome {
    /// Written. The flag is whether every directory flush after the rename succeeded.
    Written(bool),
    /// A file already stands at the key; nothing was written.
    Exists,
    /// The unit could not be checked or written.
    Failed(String),
    /// Never started: an earlier unit was `Exists` or `Failed` (the held routine
    /// answers `Failed` for those instead). An unflushed unit does
    /// not stop the batch in the Step 2 routine; only the measurement reference routine
    /// stops there.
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

/// How far one unit got.
enum Staged {
    /// Renamed to its final name; the directory flushes it owes are still to run.
    Renamed,
    Exists,
    Failed(String),
}

/// The directories among `dir` and its ancestors that do not exist yet,
/// outermost first.
fn missing_ancestors(dir: &Path) -> Vec<PathBuf> {
    let mut missing: Vec<PathBuf> = Vec::new();
    for ancestor in dir.ancestors() {
        if ancestor.as_os_str().is_empty() || ancestor.exists() {
            break;
        }
        missing.push(ancestor.to_path_buf());
    }
    missing.reverse();
    missing
}

/// Creates the parent directory of `target` and any missing ancestor, noting in
/// `created` the directories this batch brought into being (outermost first, each
/// once). A directory counts as created when it exists now and did not before,
/// even if the call failed part-way.
fn make_directory<'t, O: FileOps>(ops: &O, target: &'t Path, created: &mut Vec<PathBuf>) -> Result<&'t Path, String> {
    let Some(directory) = target.parent() else {
        return Err("the target has no parent directory".to_string());
    };
    let missing = missing_ancestors(directory);
    let made = ops.create_dir_all(directory);
    for dir in missing {
        if dir.exists() && !created.contains(&dir) {
            created.push(dir);
        }
    }
    match made {
        Ok(()) => Ok(directory),
        Err(error) => Err(format!("failed to create {}: {}", directory.display(), error)),
    }
}

/// One unit up to its rename: present check, directories, temp written and
/// flushed, rename. No directory flush happens here. `created` collects the
/// directories this batch brought into being, outermost first and each once.
fn stage_unit<O: FileOps>(
    ops: &O,
    key: &str,
    target: &Path,
    bytes: &[u8],
    created: &mut Vec<PathBuf>,
    rename_dir: &mut PathBuf,
) -> Staged {
    match ops.is_file(target) {
        Ok(true) => return Staged::Exists,
        Err(error) => return Staged::Failed(format!("failed to check {}: {}", key, error)),
        Ok(false) => {}
    }
    let directory = match make_directory(ops, target, created) {
        Ok(directory) => directory,
        Err(message) => return Staged::Failed(message),
    };
    let temp = directory.join(ops.temp_name());
    if let Err(error) = ops.create_synced(&temp, bytes) {
        // An existing temp is not this call's file and is left alone.
        if error.kind() != io::ErrorKind::AlreadyExists {
            let _ = ops.remove(&temp);
        }
        return Staged::Failed(format!("failed to write {}: {}", temp.display(), error));
    }
    if let Err(error) = rename_with_retry(ops, &temp, target) {
        let _ = ops.remove(&temp);
        return Staged::Failed(format!("failed to rename {} to {}: {}", temp.display(), target.display(), error));
    }
    *rename_dir = directory.to_path_buf();
    Staged::Renamed
}

/// A decoded batch whose every key passed the key rules, with the target path of
/// each frame under the data root.
struct Batch {
    bytes: Vec<u8>,
    frames: Vec<Frame>,
    targets: Vec<PathBuf>,
}

/// Validates every key of the frame `bytes` before any disk access. Shared by the
/// batch routine and the measurement build's per-file reference routine, and by the
/// base64 and the staged entries, so all refuse exactly the same calls.
fn prepare_batch_bytes(base: &Path, bytes: Vec<u8>) -> Result<Batch, String> {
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
    Ok(Batch { bytes, frames, targets })
}

/// Decodes the base64 body, then runs `put_store2_units_core_bytes`.
pub(crate) fn put_store2_units_core<O: FileOps>(ops: &O, base: &Path, body: &str) -> Result<Vec<UnitOutcome>, String> {
    put_store2_units_core_bytes(ops, base, decode_b64_body(body)?)
}

/// The whole job of a batch, on the frame bytes: validate every key, stage the units
/// in frame order on `ops`, then run the directory flushes the batch owes before the
/// outcome list is returned. The key rules, the present check, the stop rule, the
/// flush order and the outcome list live only here, so a timed run (the same
/// routine on timed operations) cannot skip them. The base64 command runs it after
/// its decode and the staged command on the bytes it took from the stage, so both
/// reach disk through this one routine.
pub(crate) fn put_store2_units_core_bytes<O: FileOps>(ops: &O, base: &Path, bytes: Vec<u8>) -> Result<Vec<UnitOutcome>, String> {
    let batch = prepare_batch_bytes(base, bytes)?;
    if ops.writeback_kicks() {
        return Ok(commit_held(ops, &batch));
    }
    let Batch { bytes, frames, targets } = batch;
    let mut outcomes: Vec<UnitOutcome> = Vec::with_capacity(frames.len());
    // The renamed units (index into `outcomes`) with the directory each went into.
    let mut renamed: Vec<(usize, PathBuf)> = Vec::new();
    let mut created: Vec<PathBuf> = Vec::new();
    let mut stopped = false;
    for (frame, target) in frames.iter().zip(&targets) {
        if stopped {
            outcomes.push(UnitOutcome::Skipped);
            continue;
        }
        let mut rename_dir = PathBuf::new();
        let outcome = match stage_unit(ops, &frame.key, target, &bytes[frame.start..frame.end], &mut created, &mut rename_dir) {
            Staged::Renamed => {
                renamed.push((outcomes.len(), rename_dir));
                UnitOutcome::Written(true)
            }
            Staged::Exists => UnitOutcome::Exists,
            Staged::Failed(message) => UnitOutcome::Failed(message),
        };
        stopped = !matches!(outcome, UnitOutcome::Written(_));
        outcomes.push(outcome);
    }

    flush_owed(ops, &renamed, &created, &mut outcomes);
    Ok(outcomes)
}

/// The directory flushes a batch owes after its renames. Nothing renamed means no
/// name to make durable. Otherwise every owed flush runs, in order, even after one
/// failed, and only then the outcomes are settled: a renamed unit is `Written(true)`
/// only when every flush covering its name succeeded.
fn flush_owed<O: FileOps>(ops: &O, renamed: &[(usize, PathBuf)], created: &[PathBuf], outcomes: &mut [UnitOutcome]) {
    if !renamed.is_empty() {
        let mut unflushed = vec![false; outcomes.len()];
        let mut directories: Vec<&PathBuf> = Vec::new();
        for (_, directory) in renamed {
            if !directories.contains(&directory) {
                directories.push(directory);
            }
        }
        for directory in directories {
            if let Err(error) = ops.sync_dir(directory) {
                eprintln!("directory flush after rename failed for {}: {}", directory.display(), error);
                for (unit, unit_dir) in renamed {
                    if unit_dir == directory {
                        unflushed[*unit] = true;
                    }
                }
            }
        }
        for dir in created {
            if let Some(parent) = dir.parent() {
                if let Err(error) = ops.sync_dir(parent) {
                    eprintln!("directory flush for a new directory failed for {}: {}", parent.display(), error);
                    for (unit, unit_dir) in renamed {
                        if unit_dir.starts_with(dir) {
                            unflushed[*unit] = true;
                        }
                    }
                }
            }
        }
        for (unit, _) in renamed {
            outcomes[*unit] = UnitOutcome::Written(!unflushed[*unit]);
        }
    }
}

/// The outcome list for a failure before any rename: unit `k` gets `own`, every
/// other unit `Failed` with the same cause, because no unit of this call is on
/// disk under its final name and the page's first-outcome scan must carry unit
/// `k`'s cause.
fn failed_before_renames(count: usize, k: usize, own: UnitOutcome, cause: &str) -> Vec<UnitOutcome> {
    let mut outcomes: Vec<UnitOutcome> = (0..count).map(|_| UnitOutcome::Failed(cause.to_string())).collect();
    outcomes[k] = own;
    outcomes
}

/// Closes every held descriptor, then removes every temp from `from` on.
fn drop_temps<O: FileOps>(ops: &O, temps: &mut Vec<HeldTemp>, from: usize) {
    let paths: Vec<PathBuf> = temps[from..].iter().map(|held| held.temp.clone()).collect();
    temps.truncate(from);
    for path in paths {
        let _ = ops.remove(&path);
    }
}

/// The held-temp routine (every caller where the kick is usable). Per batch:
/// 1. every unit in order: present check, directories, temp written without a
///    flush and kept open;
/// 2. a writeback kick on each held file, result checked (`ENOSYS`, `EPERM` or an
///    unresolved symbol ends the kicks of this batch and every later batch runs
///    the plain routine; any other kick error fails the batch);
/// 3. one flush per held file, every result checked (the set may run
///    concurrently, `FileOps::sync_held`);
/// 4. only then the renames, each behind a second present check, and the
///    directory flushes the batch owes.
/// A name is therefore never made before every file of the batch is flushed, and a
/// failure before step 4 leaves no final name and no temp. A failure at unit k
/// during the renames keeps the renamed prefix, as the plain routine does.
fn commit_held<O: FileOps>(ops: &O, batch: &Batch) -> Vec<UnitOutcome> {
    let Batch { bytes, frames, targets } = batch;
    let count = frames.len();
    let mut temps: Vec<HeldTemp> = Vec::with_capacity(count);
    let mut created: Vec<PathBuf> = Vec::new();

    // 1. Stage.
    for (at, (frame, target)) in frames.iter().zip(targets).enumerate() {
        match ops.is_file(target) {
            Ok(true) => {
                let cause = format!("{} already exists", frame.key);
                drop_temps(ops, &mut temps, 0);
                return failed_before_renames(count, at, UnitOutcome::Exists, &cause);
            }
            Err(error) => {
                let cause = format!("failed to check {}: {}", frame.key, error);
                drop_temps(ops, &mut temps, 0);
                return failed_before_renames(count, at, UnitOutcome::Failed(cause.clone()), &cause);
            }
            Ok(false) => {}
        }
        let directory = match make_directory(ops, target, &mut created) {
            Ok(directory) => directory,
            Err(cause) => {
                drop_temps(ops, &mut temps, 0);
                return failed_before_renames(count, at, UnitOutcome::Failed(cause.clone()), &cause);
            }
        };
        let temp = directory.join(ops.temp_name());
        match ops.create_held(&temp, &bytes[frame.start..frame.end]) {
            Ok(file) => temps.push(HeldTemp { temp, file }),
            Err(error) => {
                // An existing temp is not this call's file and is left alone.
                if error.kind() != io::ErrorKind::AlreadyExists {
                    let _ = ops.remove(&temp);
                }
                let cause = format!("failed to write {}: {}", temp.display(), error);
                drop_temps(ops, &mut temps, 0);
                return failed_before_renames(count, at, UnitOutcome::Failed(cause.clone()), &cause);
            }
        }
    }

    // 2. Kick.
    for (at, held) in temps.iter().enumerate() {
        match ops.kick_writeback(&held.file, &held.temp) {
            Ok(()) => {}
            Err(error) if kick_is_unavailable(&error) => {
                ops.disable_writeback_kicks();
                break;
            }
            Err(error) => {
                let cause = format!("writeback kick of {} failed: {}", held.temp.display(), error);
                drop_temps(ops, &mut temps, 0);
                return failed_before_renames(count, at, UnitOutcome::Failed(cause.clone()), &cause);
            }
        }
    }

    // 3. Flush every file; every result is checked, the lowest failing index names the cause.
    let results = ops.sync_held(&temps);
    if results.len() != temps.len() {
        let cause = format!("the sync set returned {} results for {} files", results.len(), temps.len());
        drop_temps(ops, &mut temps, 0);
        return failed_before_renames(count, 0, UnitOutcome::Failed(cause.clone()), &cause);
    }
    if let Some((at, error)) = results.iter().enumerate().find_map(|(at, result)| result.as_ref().err().map(|error| (at, error))) {
        let cause = format!("failed to flush {}: {}", temps[at].temp.display(), error);
        drop_temps(ops, &mut temps, 0);
        return failed_before_renames(count, at, UnitOutcome::Failed(cause.clone()), &cause);
    }

    // 4. Renames. The descriptors are closed first.
    let named: Vec<PathBuf> = temps.iter().map(|held| held.temp.clone()).collect();
    temps.clear();
    let mut outcomes: Vec<UnitOutcome> = Vec::with_capacity(count);
    let mut renamed: Vec<(usize, PathBuf)> = Vec::new();
    let mut stopped_at: Option<usize> = None;
    for (at, (frame, target)) in frames.iter().zip(targets).enumerate() {
        let temp = &named[at];
        let outcome = match ops.is_file(target) {
            Ok(true) => UnitOutcome::Exists,
            Err(error) => UnitOutcome::Failed(format!("failed to check {}: {}", frame.key, error)),
            Ok(false) => match rename_with_retry(ops, temp, target) {
                Ok(()) => {
                    renamed.push((at, target.parent().map(Path::to_path_buf).unwrap_or_default()));
                    UnitOutcome::Written(true)
                }
                Err(error) => UnitOutcome::Failed(format!("failed to rename {} to {}: {}", temp.display(), target.display(), error)),
            },
        };
        let stop = !matches!(outcome, UnitOutcome::Written(_));
        outcomes.push(outcome);
        if stop {
            stopped_at = Some(at);
            break;
        }
    }
    if let Some(at) = stopped_at {
        // This unit's temp and every later one are still unrenamed temps.
        for temp in &named[at..] {
            let _ = ops.remove(temp);
        }
        while outcomes.len() < count {
            outcomes.push(UnitOutcome::Failed("not renamed".to_string()));
        }
    }
    flush_owed(ops, &renamed, &created, &mut outcomes);
    outcomes
}

/// The Step 1 routine, kept in measurement builds as the reference the Step 2
/// routine is compared with: after the same key rules, each unit goes through the
/// present check and `write_durable_with` (create the directories, temp written
/// and flushed, rename, the flush of its own directory and of the parents of the
/// directories it created), and the loop stops at the first unit that is not
/// written and flushed. Never compiled into a release build.
#[cfg(feature = "measure")]
pub(crate) fn put_store2_units_per_file<O: FileOps>(ops: &O, base: &Path, body: &str) -> Result<Vec<UnitOutcome>, String> {
    put_store2_units_per_file_bytes(ops, base, decode_b64_body(body)?)
}

/// `put_store2_units_per_file` on the frame bytes themselves.
#[cfg(feature = "measure")]
pub(crate) fn put_store2_units_per_file_bytes<O: FileOps>(ops: &O, base: &Path, bytes: Vec<u8>) -> Result<Vec<UnitOutcome>, String> {
    let Batch { bytes, frames, targets } = prepare_batch_bytes(base, bytes)?;
    let mut outcomes: Vec<UnitOutcome> = Vec::with_capacity(frames.len());
    let mut stopped = false;
    for (frame, target) in frames.iter().zip(&targets) {
        if stopped {
            outcomes.push(UnitOutcome::Skipped);
            continue;
        }
        let outcome = match ops.is_file(target) {
            Ok(true) => UnitOutcome::Exists,
            Err(error) => UnitOutcome::Failed(format!("failed to check {}: {}", frame.key, error)),
            Ok(false) => match crate::durable_write::write_durable_with(ops, target, &bytes[frame.start..frame.end]) {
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
/// on the real file system, as the JSON reply. A measurement build runs the same
/// core on timed operations.
pub(crate) fn run_put_batch(base: &Path, body: &str) -> Result<Value, String> {
    #[cfg(feature = "measure")]
    {
        let outcomes = crate::native_measure::put_batch(base, body)?;
        Ok(Value::Array(outcomes.iter().map(UnitOutcome::to_json).collect()))
    }
    #[cfg(not(feature = "measure"))]
    {
        run_put_batch_on(&crate::durable_write::RealOps, base, body)
    }
}

/// The release command's work on any file operations: the batch core (held on Linux and Android, else Step 2) and the JSON
/// reply. `run_put_batch` calls it with the real file system in a release build, so
/// a test on injected operations covers the routine the command runs.
#[cfg(any(not(feature = "measure"), test))]
pub(crate) fn run_put_batch_on<O: FileOps>(ops: &O, base: &Path, body: &str) -> Result<Value, String> {
    let outcomes = put_store2_units_core(ops, base, body)?;
    Ok(Value::Array(outcomes.iter().map(UnitOutcome::to_json).collect()))
}

/// The staged store2 batch (#1709): the frame body the page staged at (`id`, 0) is
/// taken first and consumed whatever follows, then the length the page named, the
/// batch size cap and the data directory lookup are checked, all before any disk
/// step, so no answer leaves an entry behind. The write is `write` on the taken
/// bytes (the release command passes `put_store2_units_core_bytes`), and the reply
/// is the outcome list of the base64 command. The three stage faults are the texts
/// of `take_checked`; no later refusal uses one of them.
pub(crate) fn put_staged_store2_units_with(
    stage: &crate::chunk_stage::Stage,
    base: impl FnOnce() -> Result<PathBuf, String>,
    id: &str,
    length: u64,
    write: impl FnOnce(&Path, Vec<u8>) -> Result<Vec<UnitOutcome>, String>,
) -> Result<Value, String> {
    let bytes = crate::chunk_stage::take_checked(stage, id, 0, length)?;
    if bytes.len() > crate::asset_batch::MAX_B64_BODY_BYTES {
        return Err("the batch is larger than a batch may be".to_string());
    }
    let base = base()?;
    let outcomes = write(&base, bytes)?;
    Ok(Value::Array(outcomes.iter().map(UnitOutcome::to_json).collect()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::durable_write::{write_durable_with, RealOps};
    use crate::writeback::HeldTemp;
    use base64::{engine::general_purpose, Engine};
    use std::cell::{Cell, RefCell};
    use std::fs;
    use std::io;
    use std::path::PathBuf;

    const CASES: &str = include_str!("../../src/ts/storage/tests/store2PutBatchCases.json");
    const HELD_CASES: &str = include_str!("../../src/ts/storage/tests/store2PutBatchHeldCases.json");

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
    /// occurrence of it fails, counting from 1, or a directory whose every flush
    /// fails) and a record of every step, with the path each step names.
    struct Faulty {
        fail: Option<(&'static str, usize)>,
        fail_dir: Option<PathBuf>,
        steps: RefCell<Vec<&'static str>>,
        paths: RefCell<Vec<PathBuf>>,
        /// Runs the held routine (`writeback_kicks` is true) until a kick says it
        /// is unavailable.
        held: bool,
        kicks_off: Cell<bool>,
        /// The errno an injected kick fault returns; 0 returns `ErrorKind::Unsupported`
        /// (the kick symbol is missing).
        kick_errno: i32,
        /// Which file of the set the injected `sync_held` fault fails (the last
        /// when `None`).
        sync_fail_at: Option<usize>,
        /// Further indices the injected `sync_held` fault also fails.
        sync_fail_more: Vec<usize>,
        /// Plants this file at the target of the nth `is_file` (counting from 1)
        /// right before answering, as a writer racing the batch would.
        plant_at_is_file: Option<(usize, PathBuf)>,
        /// A `sync_held` that returns one result too few.
        short_sync_set: bool,
    }

    impl Faulty {
        fn new() -> Self {
            Faulty {
                fail: None,
                fail_dir: None,
                steps: RefCell::new(Vec::new()),
                paths: RefCell::new(Vec::new()),
                held: false,
                kicks_off: Cell::new(false),
                kick_errno: 5,
                sync_fail_at: None,
                sync_fail_more: Vec::new(),
                plant_at_is_file: None,
                short_sync_set: false,
            }
        }
        /// The held routine, with one injected fault.
        fn held_failing(step: &'static str, nth: usize) -> Self {
            Faulty { fail: Some((step, nth)), held: true, ..Faulty::new() }
        }
        fn held() -> Self {
            Faulty { held: true, ..Faulty::new() }
        }
        fn failing(step: &'static str, nth: usize) -> Self {
            Faulty { fail: Some((step, nth)), ..Faulty::new() }
        }
        /// Every `sync_dir` of exactly `dir` fails.
        fn failing_dir(dir: PathBuf) -> Self {
            Faulty { fail_dir: Some(dir), ..Faulty::new() }
        }
        /// The temp paths `create_held` was given, in creation (and so set) order.
        fn temps_named(&self) -> Vec<String> {
            self.paths
                .borrow()
                .iter()
                .zip(self.steps.borrow().iter())
                .filter(|(_, step)| **step == "create_held")
                .map(|(path, _)| path.display().to_string())
                .collect()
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
            if self.hit("sync_dir", dir) || self.fail_dir.as_deref() == Some(dir) {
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
            if let Some((nth, planted)) = &self.plant_at_is_file {
                if self.count("is_file") == *nth {
                    fs::write(planted, b"PLANTED").unwrap();
                }
            }
            RealOps.is_file(path)
        }
        fn writeback_kicks(&self) -> bool {
            self.held && !self.kicks_off.get()
        }
        fn disable_writeback_kicks(&self) {
            self.kicks_off.set(true);
        }
        fn create_held(&self, temp: &Path, bytes: &[u8]) -> io::Result<fs::File> {
            if self.hit("create_held", temp) {
                // A cut temp file is left behind, as a full disk leaves one.
                let _ = crate::writeback::create_held(temp, &bytes[..bytes.len() / 2]);
                return Err(Self::fault());
            }
            crate::writeback::create_held(temp, bytes)
        }
        fn kick_writeback(&self, _file: &fs::File, path: &Path) -> io::Result<()> {
            if self.hit("kick", path) {
                if self.kick_errno == 0 {
                    return Err(io::Error::from(io::ErrorKind::Unsupported));
                }
                return Err(io::Error::from_raw_os_error(self.kick_errno));
            }
            Ok(())
        }
        fn sync_held(&self, files: &[HeldTemp]) -> Vec<io::Result<()>> {
            let failing = self.hit("sync_held", files.first().map(|held| held.temp.as_path()).unwrap_or(Path::new("")));
            let at = self.sync_fail_at.unwrap_or(files.len().saturating_sub(1));
            let mut targets: Vec<PathBuf> = files.get(at).map(|held| held.temp.clone()).into_iter().collect();
            targets.extend(self.sync_fail_more.iter().filter_map(|more| files.get(*more)).map(|held| held.temp.clone()));
            let mut results = crate::writeback::sync_concurrently(files, |held| {
                if failing && targets.contains(&held.temp) {
                    Err(Self::fault())
                } else {
                    held.file.sync_all()
                }
            });
            if self.short_sync_set {
                results.pop();
            }
            results
        }
    }

    fn run(ops: &Faulty, base: &Path, units: &[(&str, &[u8])]) -> Result<Vec<UnitOutcome>, String> {
        put_store2_units_core(ops, base, &body_of(units))
    }

    /// The Step 1 routine, kept as the reference of the `perFile` fixture entries:
    /// each unit through `write_durable_with` (temp, rename, its own directory
    /// flushes) behind the same present check, the loop stopping at the first unit
    /// that is not written and flushed.
    fn run_per_file(ops: &Faulty, base: &Path, units: &[(&str, &[u8])]) -> Vec<UnitOutcome> {
        let mut outcomes = Vec::new();
        let mut stopped = false;
        for (key, data) in units {
            if stopped {
                outcomes.push(UnitOutcome::Skipped);
                continue;
            }
            let target = resolve_key(base, key).unwrap();
            let outcome = match ops.is_file(&target) {
                Ok(true) => UnitOutcome::Exists,
                Err(error) => UnitOutcome::Failed(format!("failed to check {}: {}", key, error)),
                Ok(false) => match write_durable_with(ops, &target, data) {
                    Ok(flushed) => UnitOutcome::Written(flushed),
                    Err(message) => UnitOutcome::Failed(message),
                },
            };
            stopped = !matches!(outcome, UnitOutcome::Written(true));
            outcomes.push(outcome);
        }
        outcomes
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
        // Per unit the present check, the flushed temp and the rename; then one
        // directory flush for the whole batch.
        let steps = ops.recorded();
        let mut expected: Vec<&str> = Vec::new();
        for _ in 0..3 {
            expected.extend(["is_file", "create_synced", "rename"]);
        }
        expected.push("sync_dir");
        assert_eq!(steps, expected, "{steps:?}");
        assert_eq!(ops.count("create_unflushed"), 0);
        assert_eq!(fs::read(base.join("store2/c")).unwrap(), b"CCC");
        assert_eq!(names_in(&base.join("store2")), vec!["a", "b", "c"]);
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn store2_put_batch_r2_a_failed_directory_flush_leaves_every_unit_of_the_batch_unflushed() {
        let base = with_store2("r2");
        let ops = Faulty::failing("sync_dir", 1);
        let outcomes = run(&ops, &base, &THREE).unwrap();
        assert_eq!(outcomes, vec![UnitOutcome::Written(false), UnitOutcome::Written(false), UnitOutcome::Written(false)]);
        assert_eq!(names_in(&base.join("store2")), vec!["a", "b", "c"]);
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
        // The earlier rename is still flushed before the reply.
        assert_eq!(ops.recorded().last(), Some(&"sync_dir"));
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
        assert_eq!(ops.recorded().last(), Some(&"sync_dir"));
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
        // The unit renamed before the existing target is flushed before the reply.
        assert_eq!(ops.recorded().last(), Some(&"sync_dir"));
        let _ = fs::remove_dir_all(&base);
    }

    #[cfg(feature = "measure")]
    #[test]
    fn store2_put_batch_r5m_the_measured_path_keeps_the_present_check() {
        let _guard = crate::native_measure::TEST_LOCK.lock().unwrap_or_else(|p| p.into_inner());
        let base = with_store2("r5m");
        fs::write(base.join("store2/b"), b"OLD").unwrap();
        crate::native_measure::put_reset();
        // The default measured routine is the held one on Linux and Android; this
        // test is about the Step 2 reply shape, so it selects Step 2 explicitly.
        crate::native_measure::put_step2_set(true);
        let reply = run_put_batch(&base, &body_of(&THREE));
        crate::native_measure::put_step2_set(false);
        let reply = reply.unwrap();
        assert_eq!(
            reply,
            json!([{ "k": "ok", "flushed": true }, { "k": "exists" }, { "k": "skipped" }])
        );
        assert_eq!(fs::read(base.join("store2/b")).unwrap(), b"OLD");
        assert!(!base.join("store2/c").exists());
        let status = crate::native_measure::put_status();
        assert_eq!(status["files"], json!(1), "{status}");
        // One call row: one unit written, its file flush, the one directory flush.
        let rows = status["batches"]["rows"].as_array().unwrap();
        assert_eq!(rows.len(), 1, "{status}");
        assert_eq!(rows[0]["units"], json!(1), "{status}");
        assert_eq!(rows[0]["fileSyncs"], json!(1), "{status}");
        assert_eq!(rows[0]["dirSyncs"], json!(1), "{status}");
        assert_eq!(rows[0]["renames"], json!(1), "{status}");
        let _ = fs::remove_dir_all(&base);
    }

    #[cfg(feature = "measure")]
    #[test]
    fn store2_put_batch_m_s2_7_the_measured_path_runs_the_same_routine_as_the_release_path() {
        use crate::native_measure::{put_batch_into, BatchRows, Timing, WINDOW};
        use std::sync::Mutex;
        let scenarios: [(&str, Vec<(&str, &[u8])>, Option<&str>, bool); 4] = [
            ("fresh", THREE.to_vec(), None, true),
            ("existing", THREE.to_vec(), Some("store2/b"), false),
            ("two dirs", vec![("store2/a", b"AAA" as &[u8]), ("store2/sub/b", b"BBB" as &[u8])], None, false),
            ("two dirs, fresh", vec![("store2/a", b"AAA" as &[u8]), ("store2/sub/b", b"BBB" as &[u8])], None, true),
        ];
        for (name, units, existing, fresh) in scenarios {
            let prepare = |tag: &str| {
                let base = scratch(tag);
                if !fresh {
                    fs::create_dir_all(base.join("store2")).unwrap();
                }
                if let Some(key) = existing {
                    fs::create_dir_all(base.join("store2")).unwrap();
                    fs::write(base.join(key), b"OLD").unwrap();
                }
                base
            };
            let release_base = prepare("m-s2-7-release");
            let release = Faulty::new();
            let release_outcomes = run(&release, &release_base, &units).unwrap();

            let measured_base = prepare("m-s2-7-measured");
            let timing = Timing::new(WINDOW);
            let batches = Mutex::new(BatchRows::default());
            let measured = put_batch_into(&timing, &batches, &measured_base, &body_of(&units), true).unwrap();
            assert_eq!(measured.outcomes, release_outcomes, "{name}");
            let measured_steps: Vec<(&str, PathBuf)> = measured.steps;
            let normalised: Vec<(String, String)> = {
                let faulty = Faulty::new();
                for (step, path) in &measured_steps {
                    faulty.note(step, path);
                }
                faulty.recorded_trace(&measured_base)
            };
            assert_eq!(normalised, release.recorded_trace(&release_base), "{name}");
            let _ = fs::remove_dir_all(&release_base);
            let _ = fs::remove_dir_all(&measured_base);
        }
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
        let core = |body: &str| put_store2_units_core(&ops, &base, body);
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
            let result = put_store2_units_core(&ops, &base, body);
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

    /// A fixture entry as a trace: (op, path) pairs.
    fn entry_steps(entry: &Value) -> Vec<(String, String)> {
        entry["steps"]
            .as_array()
            .unwrap()
            .iter()
            .map(|step| (step["op"].as_str().unwrap().to_string(), step["path"].as_str().unwrap().to_string()))
            .collect()
    }

    /// Runs every fixture entry of `mode` on `routine` (the per-file reference or
    /// the batch core), checks its outcomes and trace against the entry, and
    /// hands each entry with its recorded trace to `inspect`. Returns how many ran.
    fn check_fixture_mode(
        mode: &str,
        per_file: bool,
        inspect: impl FnMut(&Value, &[(String, String)], &[UnitOutcome]),
    ) -> usize {
        check_fixture_with(
            mode,
            |ops, base, units| {
                if per_file {
                    run_per_file(ops, base, units)
                } else {
                    run(ops, base, units).unwrap_or_else(|e| panic!("the fixture batch was refused: {e}"))
                }
            },
            inspect,
        )
    }

    /// As `check_fixture_mode`, with the routine under test given as `routine`.
    fn check_fixture_with(
        mode: &str,
        routine: impl Fn(&Faulty, &Path, &[(&str, &[u8])]) -> Vec<UnitOutcome>,
        inspect: impl FnMut(&Value, &[(String, String)], &[UnitOutcome]),
    ) -> usize {
        check_fixture_in(CASES, mode, routine, inspect)
    }

    /// As `check_fixture_with`, reading the entries from the fixture text `text`.
    fn check_fixture_in(
        text: &str,
        mode: &str,
        routine: impl Fn(&Faulty, &Path, &[(&str, &[u8])]) -> Vec<UnitOutcome>,
        mut inspect: impl FnMut(&Value, &[(String, String)], &[UnitOutcome]),
    ) -> usize {
        let fixture: Value = serde_json::from_str(text).expect("the shared cases are JSON");
        let entries = fixture["stepTraces"]["entries"].as_array().expect("a stepTraces entries list");
        let mut checked = 0;
        for entry in entries.iter().filter(|entry| entry["mode"] == mode) {
            let name = entry["name"].as_str().unwrap();
            assert_eq!(entry["verifiedBy"], "rust", "{name}");
            let base = scratch("fixture");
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
                        "create_held" => "create_held",
                        "kick" => "kick",
                        "sync_held" => "sync_held",
                        other => panic!("{name}: no fault step {other}"),
                    };
                    let mut ops = if mode == "held" {
                        Faulty::held_failing(step, fault["nth"].as_u64().unwrap() as usize)
                    } else {
                        Faulty::failing(step, fault["nth"].as_u64().unwrap() as usize)
                    };
                    if let Some(errno) = fault.get("errno").and_then(Value::as_i64) {
                        ops.kick_errno = errno as i32;
                    }
                    ops.sync_fail_at = fault.get("index").and_then(Value::as_u64).map(|at| at as usize);
                    ops
                }
                None if mode == "held" => Faulty::held(),
                None => Faulty::new(),
            };
            let units: Vec<(&str, &[u8])> = entry["units"]
                .as_array()
                .unwrap()
                .iter()
                .map(|key| (key.as_str().unwrap(), b"DATA" as &[u8]))
                .collect();
            let outcomes = routine(&ops, &base, &units);

            // An error reply is compared by its kind alone.
            let reply: Vec<Value> = outcomes
                .iter()
                .map(|outcome| match outcome {
                    UnitOutcome::Failed(_) => json!({ "k": "error" }),
                    other => other.to_json(),
                })
                .collect();
            assert_eq!(Value::Array(reply), entry["outcomes"], "{name}");

            let trace = ops.recorded_trace(&base);
            assert_eq!(trace, entry_steps(entry), "{name}");
            inspect(entry, &trace, &outcomes);
            let _ = fs::remove_dir_all(&base);
            checked += 1;
        }
        checked
    }

    #[test]
    fn store2_put_batch_r14_the_per_file_trace_equals_the_shared_fixture() {
        let checked = check_fixture_mode("perFile", true, |_, _, _| {});
        assert!(checked >= 8, "the fixture lists the per-file cases: {checked}");
    }

    #[cfg(feature = "measure")]
    #[test]
    fn store2_put_batch_m_step1_the_measure_per_file_routine_equals_every_per_file_fixture_entry() {
        let checked = check_fixture_with(
            "perFile",
            |ops, base, units| {
                put_store2_units_per_file(ops, base, &body_of(units)).unwrap_or_else(|e| panic!("the fixture batch was refused: {e}"))
            },
            |_, _, _| {},
        );
        assert!(checked >= 8, "the fixture lists the per-file cases: {checked}");
    }

    #[cfg(feature = "measure")]
    #[test]
    fn store2_put_batch_m_step1_the_measure_per_file_routine_refuses_what_the_batch_routine_refuses() {
        for bad in ["assets/x", "store2/../x", "store2/", "Store2/x"] {
            let base = scratch("m-step1-refuse");
            let ops = Faulty::new();
            let body = body_of(&[("store2/a", b"AAA"), (bad, b"X")]);
            assert!(put_store2_units_per_file(&ops, &base, &body).is_err(), "{bad}");
            assert!(ops.recorded().is_empty(), "{bad}");
            let _ = fs::remove_dir_all(&base);
        }
    }

    #[test]
    fn store2_put_batch_r15_the_step2_trace_equals_the_shared_fixture() {
        let checked = check_fixture_mode("step2", false, |_, _, _| {});
        assert!(checked >= 7, "the fixture lists the step2 cases: {checked}");
    }

    #[test]
    fn store2_put_batch_r16_the_release_entry_runs_the_batch_routine_on_the_given_operations() {
        let checked = check_fixture_with(
            "step2",
            |ops, base, units| {
                let reply = run_put_batch_on(ops, base, &body_of(units)).unwrap_or_else(|e| panic!("the fixture batch was refused: {e}"));
                reply
                    .as_array()
                    .unwrap()
                    .iter()
                    .map(|item| match item["k"].as_str().unwrap() {
                        "ok" => UnitOutcome::Written(item["flushed"] == true),
                        "exists" => UnitOutcome::Exists,
                        "error" => UnitOutcome::Failed(item["message"].as_str().unwrap().to_string()),
                        "skipped" => UnitOutcome::Skipped,
                        other => panic!("an unknown reply kind {other}"),
                    })
                    .collect()
            },
            |_, _, _| {},
        );
        assert!(checked >= 7, "the fixture lists the step2 cases: {checked}");
    }

    #[test]
    fn store2_put_batch_r17_a_failed_parent_flush_marks_a_unit_in_a_nested_new_directory() {
        // `store2` is new and only its parent (the data root) fails to flush: a unit
        // directly in it and a unit two levels below both sit at or below it.
        let base = scratch("r17-nested");
        let ops = Faulty::failing_dir(base.clone());
        let outcomes = run(&ops, &base, &[("store2/sub/b", b"BBB")]).unwrap();
        assert_eq!(outcomes, vec![UnitOutcome::Written(false)]);
        let _ = fs::remove_dir_all(&base);

        // `store2` and `store2/sub` are created together: the flush of the data root
        // covers the unit two levels below as well as the one directly inside.
        let base = scratch("r17-both-new");
        let ops = Faulty::failing_dir(base.clone());
        let outcomes = run(&ops, &base, &[("store2/sub/b", b"BBB"), ("store2/c", b"CCC")]).unwrap();
        assert_eq!(outcomes, vec![UnitOutcome::Written(false), UnitOutcome::Written(false)]);
        let _ = fs::remove_dir_all(&base);
    }

    /// The directories an entry's batch creates: `store2` when it starts absent,
    /// and any nested directory of a unit key (the fixture never pre-creates one).
    fn created_dirs(entry: &Value) -> Vec<String> {
        let mut created: Vec<String> = Vec::new();
        if entry["freshStore2"] == true {
            created.push("store2".to_string());
        }
        for key in entry["units"].as_array().unwrap() {
            let key = key.as_str().unwrap();
            let dir = key.rsplit_once('/').unwrap().0.to_string();
            if dir != "store2" && !created.contains(&dir) {
                created.push(dir);
            }
        }
        created
    }

    fn parent_of(dir: &str) -> String {
        dir.rsplit_once('/').map(|(parent, _)| parent.to_string()).unwrap_or_else(|| ".".to_string())
    }

    fn dir_of(path: &str) -> String {
        path.rsplit_once('/').map(|(dir, _)| dir.to_string()).unwrap_or_else(|| ".".to_string())
    }

    /// Crash-state enumeration over one recorded trace (R-CS). Coverage: a
    /// completed `create_synced` makes that temp's data durable; a `rename` makes
    /// a name in the page cache only; a `sync_dir` makes durable the entries of
    /// that directory only. For every prefix of the trace, every final name that
    /// may exist after a crash there must hold data a completed `create_synced`
    /// covered (a name not yet covered by a later `sync_dir` may be lost, which
    /// leaves its temp and is safe). The whole trace is the moment of the reply:
    /// every rename must have a later `sync_dir` of its directory, and every
    /// created directory with a rename at or below it a later `sync_dir` of its
    /// parent, so no reply is possible before the owed syncs.
    fn assert_crash_states_safe(name: &str, trace: &[(String, String)], created: &[String]) {
        for end in 0..=trace.len() {
            let prefix = &trace[..end];
            // Whether the most recent temp's data was flushed by a completed file
            // sync and not since discarded by `remove`.
            let mut temp_durable = false;
            for (op, path) in prefix {
                match op.as_str() {
                    "create_synced" => temp_durable = true,
                    "remove" => temp_durable = false,
                    "rename" => {
                        assert!(temp_durable, "{name}: a final name {path} appears without a covering fsync of its data");
                        temp_durable = false;
                    }
                    _ => {}
                }
            }
        }
        assert_names_synced(name, trace, created);
    }

    /// The reply-side half of R-CS: every rename has a later `sync_dir` of its
    /// directory, and every created directory with a rename at or below it a later
    /// `sync_dir` of its parent.
    fn assert_names_synced(name: &str, trace: &[(String, String)], created: &[String]) {
        for (at, (op, path)) in trace.iter().enumerate() {
            if op != "rename" {
                continue;
            }
            let dir = dir_of(path);
            assert!(
                trace[at + 1..].iter().any(|(later, target)| later == "sync_dir" && *target == dir),
                "{name}: the rename of {path} is never followed by a sync of {dir}"
            );
            for made in created.iter().filter(|made| dir == **made || dir.starts_with(&format!("{made}/"))) {
                // The new directory's entry in its parent is owed once, after the
                // first rename at or below it.
                let first = trace.iter().position(|(op, target)| {
                    op == "rename" && (dir_of(target) == *made || dir_of(target).starts_with(&format!("{made}/")))
                });
                if first != Some(at) {
                    continue;
                }
                let parent = parent_of(made);
                assert!(
                    trace[at + 1..].iter().any(|(later, target)| later == "sync_dir" && *target == parent),
                    "{name}: the new directory {made} is never synced in {parent} after the rename of {path}"
                );
            }
        }
    }

    #[test]
    fn store2_put_batch_r_cs_no_prefix_of_a_trace_names_a_unit_without_its_data_and_the_reply_follows_the_syncs() {
        let mut seen = 0;
        for (mode, per_file) in [("perFile", true), ("step2", false)] {
            seen += check_fixture_mode(mode, per_file, |entry, trace, _| {
                assert_crash_states_safe(entry["name"].as_str().unwrap(), trace, &created_dirs(entry));
            });
        }
        assert!(seen >= 15, "{seen}");
    }

    /// Crash-state enumeration over one trace of the held routine (R-CS for the
    /// shipped routine). A kick covers nothing; `sync_held` makes durable the data
    /// of every temp created before it. For every prefix, a final name exists only
    /// after a rename, so a rename must come after a `sync_held` that follows every
    /// `create_held` before the rename; the reply half is `assert_names_synced`.
    fn assert_held_crash_states_safe(name: &str, trace: &[(String, String)], created: &[String]) {
        let mut created_temps = 0;
        let mut covered = 0;
        for (op, path) in trace {
            match op.as_str() {
                "create_held" => created_temps += 1,
                "sync_held" => covered = created_temps,
                "rename" => assert!(
                    created_temps > 0 && covered == created_temps,
                    "{name}: the name {path} appears while {} of {created_temps} held temps are not covered by a flush",
                    created_temps - covered
                ),
                _ => {}
            }
        }
        assert_names_synced(name, trace, created);
    }

    #[test]
    fn store2_put_batch_r_s3_the_held_trace_equals_the_fixture_and_every_failure_leaves_the_disk_as_the_plan_says() {
        let checked = check_fixture_in(
            HELD_CASES,
            "held",
            |ops, base, units| run(ops, base, units).unwrap_or_else(|e| panic!("the fixture batch was refused: {e}")),
            |entry, trace, _| assert_held_crash_states_safe(entry["name"].as_str().unwrap(), trace, &created_dirs(entry)),
        );
        assert!(checked >= 11, "the held fixture lists its cases: {checked}");
    }

    #[test]
    fn store2_put_batch_r_s3_a_held_batch_leaves_no_temp_and_no_final_name_unless_it_renamed() {
        let committed = |fault: Option<(&'static str, usize)>| {
            let base = with_store2("s3-disk");
            let ops = match fault {
                Some((step, nth)) => Faulty::held_failing(step, nth),
                None => Faulty::held(),
            };
            let outcomes = run(&ops, &base, &THREE).unwrap();
            let names = names_in(&base.join("store2"));
            let _ = fs::remove_dir_all(&base);
            (outcomes, names)
        };
        let (all, names) = committed(None);
        assert_eq!(all, vec![UnitOutcome::Written(true); 3]);
        assert_eq!(names, vec!["a", "b", "c"]);
        for (step, nth) in [("create_held", 1), ("create_held", 3), ("kick", 1), ("kick", 3), ("sync_held", 1)] {
            let (outcomes, names) = committed(Some((step, nth)));
            assert!(outcomes.iter().all(is_error), "{step} {nth}: {outcomes:?}");
            assert!(names.is_empty(), "{step} {nth}: {names:?}");
        }
        // A rename that fails at unit 2 keeps unit 1 and leaves no temp.
        let (outcomes, names) = committed(Some(("rename", 2)));
        assert_eq!(outcomes[0], UnitOutcome::Written(true));
        assert!(is_error(&outcomes[1]) && is_error(&outcomes[2]), "{outcomes:?}");
        assert_eq!(names, vec!["a"]);
    }

    #[test]
    fn store2_put_batch_r_s3_every_failure_before_a_rename_carries_the_cause_of_the_lowest_failing_unit() {
        let base = with_store2("s3-cause");
        let mut ops = Faulty::held_failing("sync_held", 1);
        ops.sync_fail_at = Some(2);
        ops.sync_fail_more = vec![1];
        let outcomes = run(&ops, &base, &THREE).unwrap();
        let messages: Vec<&str> = outcomes
            .iter()
            .map(|outcome| match outcome {
                UnitOutcome::Failed(message) => message.as_str(),
                other => panic!("{other:?}"),
            })
            .collect();
        assert!(messages[0].contains("injected fault") && messages.iter().all(|m| *m == messages[0]), "{messages:?}");
        // The cause names the lowest failing file (index 1), not the highest (index 2).
        assert!(messages[0].contains(&ops.temps_named()[1]), "{messages:?}");
        let _ = fs::remove_dir_all(&base);

        let base = with_store2("s3-exists");
        fs::write(base.join("store2/b"), b"OLD").unwrap();
        let outcomes = run(&Faulty::held(), &base, &THREE).unwrap();
        assert!(is_error(&outcomes[0]) && outcomes[1] == UnitOutcome::Exists && is_error(&outcomes[2]), "{outcomes:?}");
        assert_eq!(fs::read(base.join("store2/b")).unwrap(), b"OLD");
        assert_eq!(names_in(&base.join("store2")), vec!["b"]);
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn store2_put_batch_r_s3_a_short_sync_set_fails_the_batch_before_any_rename() {
        let base = with_store2("s3-short");
        let mut ops = Faulty::held();
        ops.short_sync_set = true;
        let outcomes = run(&ops, &base, &THREE).unwrap();
        assert!(outcomes.iter().all(is_error), "{outcomes:?}");
        assert!(names_in(&base.join("store2")).is_empty());
        assert_eq!(ops.count("rename"), 0);
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn store2_put_batch_r_s3_a_kick_that_is_not_available_commits_this_batch_and_later_batches_run_the_plain_routine() {
        // errno 0 stands for a kick symbol that does not resolve (`Unsupported`).
        for (errno, nth) in [(38, 1), (1, 1), (0, 1), (38, 2), (1, 3), (0, 2)] {
            let base = with_store2("s3-fallback");
            let mut ops = Faulty::held_failing("kick", nth);
            ops.kick_errno = errno;
            let first = run(&ops, &base, &THREE).unwrap();
            assert_eq!(first, vec![UnitOutcome::Written(true); 3], "errno {errno} kick {nth}");
            assert_eq!(names_in(&base.join("store2")), vec!["a", "b", "c"], "errno {errno} kick {nth}");
            assert_eq!(ops.count("sync_held"), 1, "the batch kept its per-file flushes");
            assert_eq!(ops.count("kick"), nth, "the rest of the kicks were skipped");
            let before = ops.recorded().len();
            let second = run(&ops, &base, &[("store2/d", b"D"), ("store2/e", b"E")]).unwrap();
            assert_eq!(second, vec![UnitOutcome::Written(true); 2]);
            let later: Vec<&str> = ops.recorded()[before..].to_vec();
            assert_eq!(later, vec!["is_file", "create_synced", "rename", "is_file", "create_synced", "rename", "sync_dir"], "errno {errno} kick {nth}");
            let _ = fs::remove_dir_all(&base);
        }
    }

    #[test]
    fn store2_put_batch_r_s3_a_target_that_appears_before_its_rename_is_never_overwritten() {
        // The second present check of unit b (the 5th is_file: 3 staging checks, then
        // a, b) finds a file a racing writer planted there.
        let base = with_store2("s3-second-check");
        let mut ops = Faulty::held();
        ops.plant_at_is_file = Some((5, base.join("store2/b")));
        let outcomes = run(&ops, &base, &THREE).unwrap();
        assert_eq!(outcomes[0], UnitOutcome::Written(true), "{outcomes:?}");
        assert_eq!(outcomes[1], UnitOutcome::Exists, "{outcomes:?}");
        assert!(matches!(&outcomes[2], UnitOutcome::Failed(message) if message == "not renamed"), "{outcomes:?}");
        assert_eq!(fs::read(base.join("store2/b")).unwrap(), b"PLANTED");
        assert_eq!(names_in(&base.join("store2")), vec!["a", "b"]);
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn store2_put_batch_r_s3_units_in_two_directories_are_flushed_once_each_after_the_last_rename() {
        let base = with_store2("s3-dirs");
        fs::create_dir_all(base.join("store2/sub")).unwrap();
        let ops = Faulty::held();
        let outcomes = run(&ops, &base, &[("store2/a", b"A"), ("store2/sub/b", b"B"), ("store2/c", b"C")]).unwrap();
        assert_eq!(outcomes, vec![UnitOutcome::Written(true); 3]);
        let trace = ops.recorded_trace(&base);
        let dirs: Vec<&str> = trace.iter().filter(|(op, _)| op == "sync_dir").map(|(_, path)| path.as_str()).collect();
        assert_eq!(dirs, vec!["store2", "store2/sub"]);
        let last_rename = trace.iter().rposition(|(op, _)| op == "rename").unwrap();
        let first_dir = trace.iter().position(|(op, _)| op == "sync_dir").unwrap();
        assert!(first_dir > last_rename);
        let _ = fs::remove_dir_all(&base);

        // A failed flush of the new directory's parent marks every unit at or below it.
        let base = scratch("s3-fresh-parent");
        let ops = Faulty { held: true, ..Faulty::failing_dir(base.clone()) };
        let outcomes = run(&ops, &base, &[("store2/a", b"A"), ("store2/sub/b", b"B")]).unwrap();
        assert_eq!(outcomes, vec![UnitOutcome::Written(false); 2]);
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn store2_put_batch_r_s3_the_real_ops_run_the_held_routine_only_where_the_kick_exists() {
        assert_eq!(RealOps.writeback_kicks(), cfg!(any(target_os = "linux", target_os = "android")));
        // A substitute that does not model the held routine keeps the plain one.
        assert!(!Faulty::new().writeback_kicks());
    }

    #[test]
    fn store2_put_batch_r_cs_the_held_checker_rejects_traces_that_break_the_order() {
        let step = |op: &str, path: &str| (op.to_string(), path.to_string());
        let rename_before_flush = vec![
            step("create_held", "store2/<tmp>"),
            step("kick", "store2/<tmp>"),
            step("rename", "store2/a"),
            step("sync_held", "store2/<tmp>"),
            step("sync_dir", "store2"),
        ];
        let kick_only = vec![step("create_held", "store2/<tmp>"), step("kick", "store2/<tmp>"), step("rename", "store2/a"), step("sync_dir", "store2")];
        let late_temp = vec![
            step("create_held", "store2/<tmp>"),
            step("sync_held", "store2/<tmp>"),
            step("create_held", "store2/<tmp>"),
            step("rename", "store2/a"),
            step("sync_dir", "store2"),
        ];
        let no_dir_sync = vec![step("create_held", "store2/<tmp>"), step("sync_held", "store2/<tmp>"), step("rename", "store2/a")];
        for (name, trace) in [("rename before the flush", &rename_before_flush), ("kick only", &kick_only), ("temp after the flush", &late_temp), ("no directory flush", &no_dir_sync)] {
            let broken = std::panic::catch_unwind(|| assert_held_crash_states_safe(name, trace, &[]));
            assert!(broken.is_err(), "{name} must be rejected");
        }
    }

    #[test]
    fn store2_put_batch_r_cs_the_checker_rejects_traces_that_break_the_order() {
        let step = |op: &str, path: &str| (op.to_string(), path.to_string());
        let reply_early = vec![step("is_file", "store2/a"), step("create_synced", "store2/<tmp>"), step("rename", "store2/a")];
        let rename_first = vec![step("is_file", "store2/a"), step("rename", "store2/a"), step("create_synced", "store2/<tmp>"), step("sync_dir", "store2")];
        let parent_missing = vec![
            step("is_file", "store2/a"),
            step("create_synced", "store2/<tmp>"),
            step("rename", "store2/a"),
            step("sync_dir", "store2"),
        ];
        let created = vec!["store2".to_string()];
        for (name, trace, made) in [("reply early", &reply_early, vec![]), ("rename first", &rename_first, vec![]), ("parent missing", &parent_missing, created)] {
            let broken = std::panic::catch_unwind(|| assert_crash_states_safe(name, trace, &made));
            assert!(broken.is_err(), "{name} must be rejected");
        }
    }

    #[test]
    fn store2_put_batch_a_final_unit_name_is_never_renamed_before_its_create_synced() {
        for (mode, per_file) in [("perFile", true), ("step2", false)] {
            check_fixture_mode(mode, per_file, |entry, trace, _| {
                let name = entry["name"].as_str().unwrap();
                let mut flushed_temps = 0;
                for (at, (op, _)) in trace.iter().enumerate() {
                    match op.as_str() {
                        "create_synced" => flushed_temps += 1,
                        "remove" => flushed_temps -= 1,
                        "rename" => {
                            assert!(flushed_temps > 0, "{name}: a rename before its create_synced");
                            assert_eq!(trace[at - 1].0, "create_synced", "{name}: the rename follows its own temp");
                            flushed_temps -= 1;
                        }
                        _ => {}
                    }
                }
            });
        }
    }

    #[test]
    fn store2_put_batch_s2b_a_failed_directory_flush_marks_only_the_units_renamed_into_it() {
        let base = with_store2("s2b");
        let ops = Faulty::failing_dir(base.join("store2/sub"));
        let units: &[(&str, &[u8])] = &[
            ("store2/a", b"A"),
            ("store2/sub/b", b"B"),
            ("store2/sub/c", b"C"),
            ("store2/sub/d", b"D"),
        ];
        fs::create_dir_all(base.join("store2/sub")).unwrap();
        fs::write(base.join("store2/sub/d"), b"OLD").unwrap();
        let outcomes = run(&ops, &base, &units).unwrap();
        assert_eq!(
            outcomes,
            vec![UnitOutcome::Written(true), UnitOutcome::Written(false), UnitOutcome::Written(false), UnitOutcome::Exists]
        );
        // The directory flushes ran after the stop and before the reply.
        assert_eq!(ops.recorded().last(), Some(&"sync_dir"));
        let _ = fs::remove_dir_all(&base);

        let base = with_store2("s2b-skip");
        let ops = Faulty::failing_dir(base.join("store2/sub"));
        fs::create_dir_all(base.join("store2/sub")).unwrap();
        fs::write(base.join("store2/sub/c"), b"OLD").unwrap();
        let units: &[(&str, &[u8])] = &[("store2/a", b"A"), ("store2/sub/b", b"B"), ("store2/sub/c", b"C"), ("store2/d", b"D")];
        let outcomes = run(&ops, &base, &units).unwrap();
        assert_eq!(
            outcomes,
            vec![UnitOutcome::Written(true), UnitOutcome::Written(false), UnitOutcome::Exists, UnitOutcome::Skipped]
        );
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn store2_put_batch_s2e_one_directory_flush_per_distinct_rename_directory() {
        let units: &[(&str, &[u8])] = &[("store2/a", b"A"), ("store2/sub/b", b"B"), ("store2/c", b"C"), ("store2/sub/d", b"D")];
        // The nested directory already exists: exactly one flush per directory.
        let base = with_store2("s2e");
        fs::create_dir_all(base.join("store2/sub")).unwrap();
        let ops = Faulty::new();
        run(&ops, &base, &units).unwrap();
        let syncs: Vec<(String, String)> = ops.recorded_trace(&base).into_iter().filter(|(op, _)| op == "sync_dir").collect();
        let expected = |paths: &[&str]| -> Vec<(String, String)> {
            paths.iter().map(|path| ("sync_dir".to_string(), path.to_string())).collect()
        };
        assert_eq!(syncs, expected(&["store2", "store2/sub"]));
        let _ = fs::remove_dir_all(&base);

        // The nested directory is new: its parent is flushed once more, after.
        let base = with_store2("s2e-new");
        let ops = Faulty::new();
        run(&ops, &base, &units).unwrap();
        let syncs: Vec<(String, String)> = ops.recorded_trace(&base).into_iter().filter(|(op, _)| op == "sync_dir").collect();
        assert_eq!(syncs, expected(&["store2", "store2/sub", "store2"]));
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn store2_put_batch_s2f_a_failed_parent_flush_of_a_created_directory_marks_every_unit_at_or_below_it() {
        // A fresh store2: the data root flush fails, every unit is below it.
        let base = scratch("s2f-fresh");
        let ops = Faulty::failing_dir(base.clone());
        let outcomes = run(&ops, &base, &THREE).unwrap();
        assert_eq!(outcomes, vec![UnitOutcome::Written(false), UnitOutcome::Written(false), UnitOutcome::Written(false)]);
        assert_eq!(ops.recorded_trace(&base).last(), Some(&("sync_dir".to_string(), ".".to_string())));
        let _ = fs::remove_dir_all(&base);

        // A created store2/sub: its parent flush (the third flush) fails; the unit
        // in store2 itself is not below it and stays flushed.
        let base = with_store2("s2f-sub");
        let ops = Faulty::failing("sync_dir", 3);
        let units: &[(&str, &[u8])] = &[("store2/a", b"A"), ("store2/sub/b", b"B"), ("store2/sub/c", b"C")];
        let outcomes = run(&ops, &base, &units).unwrap();
        assert_eq!(outcomes, vec![UnitOutcome::Written(true), UnitOutcome::Written(false), UnitOutcome::Written(false)]);
        assert_eq!(ops.count("sync_dir"), 3);
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn store2_put_batch_s2c_every_owed_sync_runs_even_after_one_failed() {
        // store2/sub is new and the store2 flush fails; the sub flush and the
        // parent flush of sub still run.
        let base = with_store2("s2c-all");
        let ops = Faulty::failing("sync_dir", 1);
        let units: &[(&str, &[u8])] = &[("store2/a", b"A"), ("store2/sub/b", b"B")];
        let outcomes = run(&ops, &base, &units).unwrap();
        assert_eq!(ops.count("sync_dir"), 3);
        // a was renamed into store2 (flush failed, and the parent flush of sub in
        // store2 succeeded); b is below the created sub and sub's flush succeeded.
        assert_eq!(outcomes, vec![UnitOutcome::Written(false), UnitOutcome::Written(true)]);
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn store2_put_batch_r11_a_new_store2_directory_is_flushed_in_its_parent_after_the_rename() {
        let base = scratch("r11");
        let ops = Faulty::new();
        let outcomes = run(&ops, &base, &THREE).unwrap();
        assert_eq!(outcomes, vec![UnitOutcome::Written(true), UnitOutcome::Written(true), UnitOutcome::Written(true)]);
        let steps = ops.recorded();
        // After the last rename: the directory's flush, then the new directory's
        // flush in its parent, once for the whole batch.
        assert_eq!(&steps[steps.len() - 2..], ["sync_dir", "sync_dir"], "{steps:?}");
        assert_eq!(ops.count("sync_dir"), 2, "{steps:?}");
        let trace = ops.recorded_trace(&base);
        assert_eq!(&trace[trace.len() - 2..], [("sync_dir".to_string(), "store2".to_string()), ("sync_dir".to_string(), ".".to_string())]);
        assert_eq!(steps.iter().rposition(|s| *s == "rename"), Some(steps.len() - 3), "{steps:?}");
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

    // ----- staged entry (#1709) ---------------------------------------------------

    const STAGE_ID: &str = "0123456789abcdef";
    const STAGE_ID_BYTES: [u8; 8] = [0x01, 0x23, 0x45, 0x67, 0x89, 0xab, 0xcd, 0xef];

    /// The frames of `units` as the page encodes them, undecorated.
    fn raw_of(units: &[(&str, &[u8])]) -> Vec<u8> {
        general_purpose::STANDARD.decode(body_of(units)).unwrap()
    }

    /// Stages `raw` at (`STAGE_ID`, 0) from a frame laid out as the page's `encodeStageFrame` does, and asserts the ack is 0.
    fn stage_raw(stage: &crate::chunk_stage::Stage, raw: &[u8]) {
        let mut frame = Vec::with_capacity(crate::chunk_stage::HEADER_BYTES + raw.len());
        frame.extend_from_slice(b"RSTG");
        frame.extend_from_slice(&[1, 0, 0, 0]);
        frame.extend_from_slice(&STAGE_ID_BYTES);
        frame.extend_from_slice(&0u64.to_le_bytes());
        frame.extend_from_slice(&(raw.len() as u32).to_le_bytes());
        frame.extend_from_slice(&7u32.to_le_bytes());
        frame.extend_from_slice(raw);
        let packed = crate::chunk_stage::stage_frame_with(stage, std::time::Instant::now(), frame.len(), |start, buf| {
            buf.copy_from_slice(&frame[start..start + buf.len()]);
            Ok(())
        });
        assert_eq!(packed, crate::chunk_stage::pack_result(7, crate::chunk_stage::STATUS_OK));
    }

    /// Every entry under `dir`, directories with a trailing slash, by relative path.
    fn tree(dir: &Path) -> Vec<String> {
        fn walk(dir: &Path, prefix: &str, out: &mut Vec<String>) {
            let Ok(entries) = fs::read_dir(dir) else { return };
            for entry in entries {
                let entry = entry.unwrap();
                let name = entry.file_name().to_string_lossy().into_owned();
                let rel = if prefix.is_empty() { name } else { format!("{}/{}", prefix, name) };
                if entry.file_type().unwrap().is_dir() {
                    out.push(format!("{}/", rel));
                    walk(&entry.path(), &rel, out);
                } else {
                    out.push(rel);
                }
            }
        }
        let mut out = Vec::new();
        walk(dir, "", &mut out);
        out.sort();
        out
    }

    /// Every file under `dir` with its bytes, by relative path.
    fn files(dir: &Path) -> std::collections::BTreeMap<String, Vec<u8>> {
        tree(dir)
            .into_iter()
            .filter(|path| !path.ends_with('/'))
            .map(|path| {
                let bytes = fs::read(dir.join(&path)).unwrap();
                (path, bytes)
            })
            .collect()
    }

    fn patterned(len: usize) -> Vec<u8> {
        (0..len).map(|i| (i * 7 % 251) as u8).collect()
    }

    /// The outcome list a reply array carries.
    fn outcomes_of_reply(reply: &Value) -> Vec<UnitOutcome> {
        reply
            .as_array()
            .unwrap()
            .iter()
            .map(|item| match item["k"].as_str().unwrap() {
                "ok" => UnitOutcome::Written(item["flushed"] == true),
                "exists" => UnitOutcome::Exists,
                "error" => UnitOutcome::Failed(item["message"].as_str().unwrap().to_string()),
                "skipped" => UnitOutcome::Skipped,
                other => panic!("an unknown reply kind {other}"),
            })
            .collect()
    }

    /// Runs `units` through the staged entry on `staged_ops` and, on a second root,
    /// through the base64 entry on `b64_ops`, with `plant` written first into both
    /// roots. Returns both replies, both roots and the stage.
    fn both_routes<O: FileOps>(
        staged_ops: &O,
        b64_ops: &O,
        units: &[(&str, &[u8])],
        plant: Option<(&str, &[u8])>,
    ) -> (Result<Value, String>, Result<Value, String>, PathBuf, PathBuf, crate::chunk_stage::Stage) {
        let staged_root = scratch("s5-staged");
        let b64_root = scratch("s5-b64");
        if let Some((key, bytes)) = plant {
            for root in [&staged_root, &b64_root] {
                let target = root.join(key);
                fs::create_dir_all(target.parent().unwrap()).unwrap();
                fs::write(target, bytes).unwrap();
            }
        }
        let raw = raw_of(units);
        let stage = crate::chunk_stage::Stage::new();
        stage_raw(&stage, &raw);
        let staged = put_staged_store2_units_with(
            &stage,
            || Ok(staged_root.clone()),
            STAGE_ID,
            raw.len() as u64,
            |base, bytes| put_store2_units_core_bytes(staged_ops, base, bytes),
        );
        let encoded = run_put_batch_on(b64_ops, &b64_root, &body_of(units));
        (staged, encoded, staged_root, b64_root, stage)
    }

    #[test]
    fn store2_put_batch_s5_1_every_refused_staged_commit_consumes_the_entry_and_writes_nothing() {
        use crate::chunk_stage::{FrameHeader, Stage, FAULT_LENGTH, FAULT_MISSING, FAULT_UNAVAILABLE};
        let base = scratch("s5-1");
        let writes = Cell::new(0usize);
        let write = |base: &Path, bytes: Vec<u8>| {
            writes.set(writes.get() + 1);
            put_store2_units_core_bytes(&Faulty::new(), base, bytes)
        };
        let good = raw_of(&[("store2/a", b"abc")]);
        let data_dir = || Ok(base.clone());

        // Stage faults come first and each is its own text; none is a later refusal's.
        let stage = Stage::new();
        assert_eq!(put_staged_store2_units_with(&stage, data_dir, STAGE_ID, 3, &write).unwrap_err(), FAULT_MISSING);
        stage_raw(&stage, &good);
        assert_eq!(put_staged_store2_units_with(&stage, data_dir, STAGE_ID, good.len() as u64 + 1, &write).unwrap_err(), FAULT_LENGTH);
        assert_eq!(stage.take(STAGE_ID, 0), Ok(None));
        let poisoned = Stage::new();
        let header = FrameHeader { id: STAGE_ID.to_string(), offset: 0, length: 1, seq: 0 };
        let joined = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            let _ = poisoned.put_with(&header, std::time::Instant::now(), |_| panic!("poison the stage lock"));
        }));
        assert!(joined.is_err());
        assert_eq!(put_staged_store2_units_with(&poisoned, data_dir, STAGE_ID, 1, &write).unwrap_err(), FAULT_UNAVAILABLE);

        // A body above the batch cap: the base64 command's text, the entry taken. Only `put_with` can stage it.
        let over = FrameHeader { id: STAGE_ID.to_string(), offset: 0, length: crate::asset_batch::MAX_B64_BODY_BYTES + 1, seq: 0 };
        stage.put_with(&over, std::time::Instant::now(), |_| Ok(())).unwrap();
        let oversize = put_staged_store2_units_with(&stage, data_dir, STAGE_ID, over.length as u64, &write).unwrap_err();
        let by_b64 = run_put_batch_on(&Faulty::new(), &base, &general_purpose::STANDARD.encode(vec![0u8; over.length])).unwrap_err();
        assert_eq!(oversize, by_b64);
        assert_eq!(stage.take(STAGE_ID, 0), Ok(None));

        // A failing data directory lookup: its error, the entry taken.
        stage_raw(&stage, &good);
        let lookup = put_staged_store2_units_with(&stage, || Err("no data directory".to_string()), STAGE_ID, good.len() as u64, &write);
        assert_eq!(lookup.unwrap_err(), "no data directory");
        assert_eq!(stage.take(STAGE_ID, 0), Ok(None));
        assert_eq!(writes.get(), 0, "no write runs before the base lookup");

        // The refusals of the shared key and frame rules answer the base64 command's text.
        let mut cut = raw_of(&[("store2/a", b"abc"), ("store2/b", b"abcdef")]);
        cut.truncate(cut.len() - 2);
        let keys: Vec<String> = (0..STORE2_PUT_BATCH_MAX_UNITS + 1).map(|n| format!("store2/k{n:04}")).collect();
        let too_many: Vec<(&str, &[u8])> = keys.iter().map(|key| (key.as_str(), b"x" as &[u8])).collect();
        let mut cases: Vec<(String, Vec<u8>)> = ["assets/x", "store2-commit", "store2-fence", "native-reply/x", "Store2/x", "store2/", "store2/../x"]
            .iter()
            .map(|bad| (bad.to_string(), raw_of(&[("store2/a", b"AAA"), (bad, b"X")])))
            .collect();
        cases.push(("a repeated key".to_string(), raw_of(&[("store2/a", b"AAA"), ("store2/b", b"BBB"), ("store2/a", b"AAA")])));
        cases.push(("257 units".to_string(), raw_of(&too_many)));
        cases.push(("malformed frames".to_string(), cut));
        for (name, raw) in &cases {
            stage_raw(&stage, raw);
            let staged = put_staged_store2_units_with(&stage, data_dir, STAGE_ID, raw.len() as u64, &write).unwrap_err();
            let shared = run_put_batch_on(&Faulty::new(), &base, &general_purpose::STANDARD.encode(raw)).unwrap_err();
            assert_eq!(staged, shared, "{name}");
            assert!(![FAULT_MISSING, FAULT_LENGTH, FAULT_UNAVAILABLE].contains(&staged.as_str()), "{name}");
            assert_eq!(stage.take(STAGE_ID, 0), Ok(None), "{name}");
        }
        assert!(tree(&base).is_empty(), "{:?}", tree(&base));
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn store2_put_batch_s5_2_the_staged_entry_equals_the_shared_fixture_on_both_routines() {
        for (text, mode) in [(CASES, "step2"), (HELD_CASES, "held")] {
            let checked = check_fixture_in(
                text,
                mode,
                |ops, base, units| {
                    let raw = raw_of(units);
                    let stage = crate::chunk_stage::Stage::new();
                    stage_raw(&stage, &raw);
                    let reply = put_staged_store2_units_with(
                        &stage,
                        || Ok(base.to_path_buf()),
                        STAGE_ID,
                        raw.len() as u64,
                        |base, bytes| put_store2_units_core_bytes(ops, base, bytes),
                    )
                    .unwrap_or_else(|e| panic!("the fixture batch was refused: {e}"));
                    assert_eq!(stage.status(), Ok((0, 0)));
                    outcomes_of_reply(&reply)
                },
                |_, _, _| {},
            );
            assert!(checked >= 7, "the {mode} fixture lists its cases: {checked}");
        }
    }

    #[test]
    fn store2_put_batch_s5_2b_a_clean_staged_batch_writes_the_bytes_of_the_base64_batch() {
        let mid = patterned(64 * 1024 + 3);
        let large = patterned(1024 * 1024);
        let units: [(&str, &[u8]); 4] = [("store2/a", b"one"), ("store2/d/e/b", b"two"), ("store2/mid", &mid), ("store2/large", &large)];
        let expected: std::collections::BTreeMap<String, Vec<u8>> = [
            ("store2/a".to_string(), b"one".to_vec()),
            ("store2/d/e/b".to_string(), b"two".to_vec()),
            ("store2/mid".to_string(), mid.clone()),
            ("store2/large".to_string(), large.clone()),
        ]
        .into_iter()
        .collect();
        let all_ok = json!([{"k": "ok", "flushed": true}, {"k": "ok", "flushed": true}, {"k": "ok", "flushed": true}, {"k": "ok", "flushed": true}]);
        let (held_staged, held_b64, step2_staged, step2_b64) = (Faulty::held(), Faulty::held(), Faulty::new(), Faulty::new());
        let variants: [(&str, (Result<Value, String>, Result<Value, String>, PathBuf, PathBuf, crate::chunk_stage::Stage)); 3] = [
            ("real", both_routes(&RealOps, &RealOps, &units, None)),
            ("held", both_routes(&held_staged, &held_b64, &units, None)),
            ("step2", both_routes(&step2_staged, &step2_b64, &units, None)),
        ];
        // Each variant ran the routine it names, on both routes: the held routine creates held temps, Step 2 flushed temps.
        for ops in [&held_staged, &held_b64] {
            assert_eq!((ops.count("create_held"), ops.count("create_synced")), (4, 0));
        }
        for ops in [&step2_staged, &step2_b64] {
            assert_eq!((ops.count("create_held"), ops.count("create_synced")), (0, 4));
        }
        for (name, (staged, encoded, staged_root, b64_root, stage)) in variants {
            assert_eq!(staged.unwrap(), all_ok, "{name}");
            assert_eq!(encoded.unwrap(), all_ok, "{name}");
            assert_eq!(files(&staged_root), expected, "{name}");
            assert_eq!(files(&b64_root), expected, "{name}");
            assert_eq!(stage.status(), Ok((0, 0)), "{name}");
            let _ = fs::remove_dir_all(&staged_root);
            let _ = fs::remove_dir_all(&b64_root);
        }
    }

    #[test]
    fn store2_put_batch_s5_2c_a_planted_key_gives_the_base64_replies_on_both_routines() {
        let mid = patterned(64 * 1024 + 3);
        let units: [(&str, &[u8]); 5] =
            [("store2/a", b"one"), ("store2/d/e/b", b"two"), ("store2/mid", &mid), ("store2/pre", b"NEW"), ("store2/after", b"late")];
        let plant = Some(("store2/pre", b"OLD" as &[u8]));
        let ok = json!({"k": "ok", "flushed": true});
        let held_error = json!({"k": "error", "message": "store2/pre already exists"});

        let (staged, encoded, staged_root, b64_root, stage) = both_routes(&Faulty::new(), &Faulty::new(), &units, plant);
        let step2 = json!([ok, ok, ok, {"k": "exists"}, {"k": "skipped"}]);
        assert_eq!(staged.unwrap(), step2);
        assert_eq!(encoded.unwrap(), step2);
        let kept: std::collections::BTreeMap<String, Vec<u8>> = [
            ("store2/a".to_string(), b"one".to_vec()),
            ("store2/d/e/b".to_string(), b"two".to_vec()),
            ("store2/mid".to_string(), mid.clone()),
            ("store2/pre".to_string(), b"OLD".to_vec()),
        ]
        .into_iter()
        .collect();
        assert_eq!(files(&staged_root), kept);
        assert_eq!(files(&b64_root), kept);
        assert_eq!(tree(&staged_root), tree(&b64_root));
        assert_eq!(stage.status(), Ok((0, 0)));
        let _ = fs::remove_dir_all(&staged_root);
        let _ = fs::remove_dir_all(&b64_root);

        let (staged, encoded, staged_root, b64_root, stage) = both_routes(&Faulty::held(), &Faulty::held(), &units, plant);
        let held = json!([held_error, held_error, held_error, {"k": "exists"}, held_error]);
        assert_eq!(staged.unwrap(), held);
        assert_eq!(encoded.unwrap(), held);
        let only_pre: std::collections::BTreeMap<String, Vec<u8>> = [("store2/pre".to_string(), b"OLD".to_vec())].into_iter().collect();
        assert_eq!(files(&staged_root), only_pre);
        assert_eq!(files(&b64_root), only_pre);
        assert_eq!(tree(&staged_root), tree(&b64_root));
        assert_eq!(stage.status(), Ok((0, 0)));
        let _ = fs::remove_dir_all(&staged_root);
        let _ = fs::remove_dir_all(&b64_root);
    }
}
