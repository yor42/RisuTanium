//! Stage timing of the native import copy (#1154, row N1). It exists only in a
//! build made with the `measure` Cargo feature; without the feature every item
//! here is an empty stand-in, the copy runs on `ImportOps` and the status carries
//! no `measure` key.
//!
//! The timing splits one written file into: reading the source, creating the
//! temp file, writing, `sync_all`, `rename`, and the rest (key checks, the
//! status counters, the set bookkeeping); the one directory flush at the end is
//! timed apart. Every stage keeps a count, a total and a maximum, in total and
//! per window of `WINDOW` written files, so a slope with the number of files
//! shows up as a trend across windows and a single slow call as a maximum.

use serde_json::Value;

/// A stage of one file's copy. `Wall` is the whole entry and `Other` is the
/// part of it no other stage covers.
#[derive(Clone, Copy, Debug)]
#[cfg_attr(not(feature = "measure"), allow(dead_code))]
pub(crate) enum Stage {
    SourceRead,
    Create,
    Write,
    Sync,
    Rename,
    DirSync,
    Other,
    Wall,
    /// Base64 decode of one chunk (the put timing of `write_chunk`; the import copy records none).
    Decode,
}

#[cfg(feature = "measure")]
pub(crate) use on::*;
#[cfg(not(feature = "measure"))]
pub(crate) use off::*;

#[cfg(not(feature = "measure"))]
mod off {
    use super::{Stage, Value};

    #[allow(dead_code)]
    pub(crate) const ENABLED: bool = false;

    #[inline(always)]
    pub(crate) fn time<T>(_stage: Stage, run: impl FnOnce() -> T) -> T {
        run()
    }
    #[inline(always)]
    pub(crate) fn entry_begin() {}
    #[inline(always)]
    pub(crate) fn entry_end() {}
    #[inline(always)]
    pub(crate) fn reset() {}
    #[inline(always)]
    pub(crate) fn status() -> Option<Value> {
        None
    }
}

#[cfg(feature = "measure")]
mod on {
    use super::{Stage, Value};
    use crate::asset_batch::{put_batch_with, Outcome};
    use crate::durable_write::{is_temp_name, FileOps, FsCommitFd, RealOps};
    use crate::native_import::ImportOps;
    use crate::store2_put_batch::UnitOutcome;
    use serde::Deserialize;
    use serde_json::json;
    use std::cell::{Cell, RefCell};
    use std::collections::{HashSet, VecDeque};
    use std::fs::OpenOptions;
    use std::io::{self, Write};
    use std::path::{Path, PathBuf};
    use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
    use std::sync::Mutex;
    use std::time::Instant;

    #[allow(dead_code)]
    pub(crate) const ENABLED: bool = true;
    /// Written files per window row.
    pub(crate) const WINDOW: u64 = 1000;
    /// Window rows the status carries; the page keeps the ones it has not seen.
    const ROWS_IN_STATUS: usize = 8;
    const STAGES: usize = 9;
    const NAMES: [&str; STAGES] = ["sourceRead", "create", "write", "sync", "rename", "dirSync", "other", "wall", "decode"];

    fn index(stage: Stage) -> usize {
        match stage {
            Stage::SourceRead => 0,
            Stage::Create => 1,
            Stage::Write => 2,
            Stage::Sync => 3,
            Stage::Rename => 4,
            Stage::DirSync => 5,
            Stage::Other => 6,
            Stage::Wall => 7,
            Stage::Decode => 8,
        }
    }

    /// Count, total and maximum of one stage, in nanoseconds.
    struct Cell3 {
        count: AtomicU64,
        ns: AtomicU64,
        max: AtomicU64,
    }

    impl Cell3 {
        const fn new() -> Cell3 {
            Cell3 { count: AtomicU64::new(0), ns: AtomicU64::new(0), max: AtomicU64::new(0) }
        }
        fn add(&self, ns: u64) {
            self.count.fetch_add(1, Ordering::Relaxed);
            self.ns.fetch_add(ns, Ordering::Relaxed);
            self.max.fetch_max(ns, Ordering::Relaxed);
        }
        fn clear(&self) {
            self.count.store(0, Ordering::Relaxed);
            self.ns.store(0, Ordering::Relaxed);
            self.max.store(0, Ordering::Relaxed);
        }
    }

    #[derive(Clone, Copy, Default)]
    struct Snap {
        count: u64,
        ns: u64,
    }

    struct Rows {
        /// Totals at the end of the previous window.
        last: [Snap; STAGES],
        last_at: Option<Instant>,
        started: Option<Instant>,
        /// One JSON row per closed window.
        rows: Vec<Value>,
    }

    /// The counters of one copy.
    pub(crate) struct Timing {
        window: u64,
        files: AtomicU64,
        totals: [Cell3; STAGES],
        /// Maxima since the previous window closed.
        window_max: [AtomicU64; STAGES],
        rows: Mutex<Rows>,
    }

    fn micros(ns: u64) -> u64 {
        ns / 1000
    }

    impl Timing {
        pub(crate) const fn new(window: u64) -> Timing {
            const C: Cell3 = Cell3::new();
            const M: AtomicU64 = AtomicU64::new(0);
            Timing {
                window,
                files: AtomicU64::new(0),
                totals: [C; STAGES],
                window_max: [M; STAGES],
                rows: Mutex::new(Rows { last: [Snap { count: 0, ns: 0 }; STAGES], last_at: None, started: None, rows: Vec::new() }),
            }
        }

        pub(crate) fn reset(&self) {
            self.files.store(0, Ordering::Relaxed);
            for cell in &self.totals {
                cell.clear();
            }
            for max in &self.window_max {
                max.store(0, Ordering::Relaxed);
            }
            let mut rows = self.rows.lock().unwrap_or_else(|p| p.into_inner());
            let now = Instant::now();
            *rows = Rows { last: [Snap::default(); STAGES], last_at: Some(now), started: Some(now), rows: Vec::new() };
        }

        pub(crate) fn record(&self, stage: Stage, ns: u64) {
            let at = index(stage);
            self.totals[at].add(ns);
            self.window_max[at].fetch_max(ns, Ordering::Relaxed);
        }

        /// One written file is complete: `wall_ns` is the whole entry, `staged_ns`
        /// what the other stages recorded for it.
        pub(crate) fn file_done(&self, wall_ns: u64, staged_ns: u64) {
            self.record(Stage::Other, wall_ns.saturating_sub(staged_ns));
            self.record(Stage::Wall, wall_ns);
            let files = self.files.fetch_add(1, Ordering::SeqCst) + 1;
            if files % self.window == 0 {
                self.close_window(files);
            }
        }

        fn close_window(&self, files: u64) {
            let mut rows = self.rows.lock().unwrap_or_else(|p| p.into_inner());
            let now = Instant::now();
            let began = rows.last_at.unwrap_or(now);
            let mut stages = serde_json::Map::new();
            for at in 0..STAGES {
                let count = self.totals[at].count.load(Ordering::Relaxed);
                let ns = self.totals[at].ns.load(Ordering::Relaxed);
                let max = self.window_max[at].swap(0, Ordering::Relaxed);
                let before = rows.last[at];
                stages.insert(
                    NAMES[at].to_string(),
                    json!({ "n": count.saturating_sub(before.count), "us": micros(ns.saturating_sub(before.ns)), "maxUs": micros(max) }),
                );
                rows.last[at] = Snap { count, ns };
            }
            let index = rows.rows.len();
            let wall_ms = now.duration_since(began).as_millis() as u64;
            rows.last_at = Some(now);
            rows.rows.push(json!({ "w": index, "files": files, "wallMs": wall_ms, "stages": stages }));
        }

        pub(crate) fn status(&self) -> Value {
            let rows = self.rows.lock().unwrap_or_else(|p| p.into_inner());
            let mut totals = serde_json::Map::new();
            for at in 0..STAGES {
                let cell = &self.totals[at];
                totals.insert(
                    NAMES[at].to_string(),
                    json!({
                        "n": cell.count.load(Ordering::Relaxed),
                        "us": micros(cell.ns.load(Ordering::Relaxed)),
                        "maxUs": micros(cell.max.load(Ordering::Relaxed)),
                    }),
                );
            }
            let first = rows.rows.len().saturating_sub(ROWS_IN_STATUS);
            json!({
                "window": self.window,
                "files": self.files.load(Ordering::Relaxed),
                "elapsedMs": rows.started.map(|at| at.elapsed().as_millis() as u64).unwrap_or(0),
                "totals": totals,
                "windows": rows.rows[first..].to_vec(),
                "windowsClosed": rows.rows.len(),
            })
        }
    }

    static TIMING: Timing = Timing::new(WINDOW);

    thread_local! {
        /// Start of the entry this thread is copying, and what its stages recorded so far.
        static ENTRY: Cell<(Option<Instant>, u64)> = const { Cell::new((None, 0)) };
    }

    pub(crate) fn reset() {
        TIMING.reset();
    }

    pub(crate) fn status() -> Option<Value> {
        Some(TIMING.status())
    }

    pub(crate) fn entry_begin() {
        ENTRY.with(|entry| entry.set((Some(Instant::now()), 0)));
    }

    pub(crate) fn entry_end() {
        let (started, staged) = ENTRY.with(|entry| entry.replace((None, 0)));
        if let Some(started) = started {
            TIMING.file_done(started.elapsed().as_nanos() as u64, staged);
        }
    }

    fn record(stage: Stage, ns: u64) {
        TIMING.record(stage, ns);
        if !matches!(stage, Stage::DirSync) {
            ENTRY.with(|entry| {
                let (started, staged) = entry.get();
                entry.set((started, staged.saturating_add(ns)));
            });
        }
    }

    /// Runs `run` and records its time under `stage`.
    pub(crate) fn time<T>(stage: Stage, run: impl FnOnce() -> T) -> T {
        let started = Instant::now();
        let out = run();
        record(stage, started.elapsed().as_nanos() as u64);
        out
    }

    /// Timing of the durable writes of `write_durable`, `write_chunk` and
    /// `put_store2_units_b64`, apart from
    /// the import copy's `TIMING` so the copy's counters stay untouched. One
    /// `write_durable` call or one `write_chunk` call counts as one file; a
    /// `put_store2_units_b64` call counts one file per unit it writes.
    /// `write_chunk_raw` (a desktop body above the chunk limit) is not timed.
    static PUT_TIMING: Timing = Timing::new(WINDOW);
    /// Wall time of a `write_durable`, `write_chunk` or `put_store2_units_b64`
    /// command (one entry per call), from the first
    /// statement of the command body to the reply value: for `write_durable` the key
    /// header and body decode, then in both the app data directory lookup, the
    /// hand-off to the blocking worker, the write and the wake-up. It excludes what
    /// runs before the body: Tauri's request routing and the deserialization of the
    /// arguments (the base64 `data` string of `write_chunk`).
    static PUT_COMMAND: Cell3 = Cell3::new();

    /// `RealOps` with the steps of one durable write timed into `timing`: the open
    /// (`create_synced` or `create_empty`), the write (`create_synced` or `append`),
    /// the flush (`create_synced` or `sync_file`), the rename and the directory
    /// flush. `create_synced` repeats the three calls of `RealOps::create_synced`
    /// one by one so they are timed apart; every other step delegates to `RealOps`
    /// unchanged, so a put behaves exactly as it does without timing. A test
    /// cannot observe a timed step that skips its real call (a directory flush
    /// leaves no trace in the files), so the delegation is kept to one line a step.
    pub(crate) struct PutOps<'a> {
        timing: &'a Timing,
        /// Nanoseconds the timed steps of this put added up to.
        staged: Cell<u64>,
        /// Calls of the file flush (inside `create_synced` and `sync_file`).
        file_syncs: Cell<u64>,
        /// Calls of the directory flush.
        dir_syncs: Cell<u64>,
        renames: Cell<u64>,
        /// Writeback kicks issued by the held routine.
        kicks: Cell<u64>,
        /// Whether the held routine may run (`RealOps` still decides whether the
        /// platform can kick).
        held: bool,
        /// Every step with its path, kept only when a test asks for it.
        trace: Option<RefCell<Vec<(&'static str, PathBuf)>>>,
    }

    impl<'a> PutOps<'a> {
        pub(crate) fn new(timing: &'a Timing) -> PutOps<'a> {
            PutOps {
                timing,
                staged: Cell::new(0),
                file_syncs: Cell::new(0),
                dir_syncs: Cell::new(0),
                renames: Cell::new(0),
                kicks: Cell::new(0),
                held: false,
                trace: None,
            }
        }

        /// As `new`, and every step is recorded for `steps`.
        pub(crate) fn traced(timing: &'a Timing) -> PutOps<'a> {
            PutOps { trace: Some(RefCell::new(Vec::new())), ..PutOps::new(timing) }
        }

        /// Lets the held routine run on this ops (the release routine).
        pub(crate) fn held(mut self) -> PutOps<'a> {
            self.held = true;
            self
        }

        fn note(&self, step: &'static str, path: &Path) {
            if let Some(trace) = &self.trace {
                trace.borrow_mut().push((step, path.to_path_buf()));
            }
        }

        /// The recorded steps, in order; empty unless built with `traced`.
        pub(crate) fn steps(&self) -> Vec<(&'static str, PathBuf)> {
            self.trace.as_ref().map(|trace| trace.borrow().clone()).unwrap_or_default()
        }

        fn timed<T>(&self, stage: Stage, run: impl FnOnce() -> T) -> T {
            let started = Instant::now();
            let out = run();
            let ns = started.elapsed().as_nanos() as u64;
            self.timing.record(stage, ns);
            self.staged.set(self.staged.get().saturating_add(ns));
            out
        }
    }

    impl FileOps for PutOps<'_> {
        fn create_synced(&self, temp: &Path, bytes: &[u8]) -> io::Result<()> {
            self.note("create_synced", temp);
            let mut file = self.timed(Stage::Create, || OpenOptions::new().write(true).create_new(true).open(temp))?;
            self.timed(Stage::Write, || file.write_all(bytes))?;
            self.file_syncs.set(self.file_syncs.get() + 1);
            self.timed(Stage::Sync, || file.sync_all())
        }
        fn create_empty(&self, temp: &Path) -> io::Result<()> {
            self.timed(Stage::Create, || RealOps.create_empty(temp))
        }
        fn append(&self, temp: &Path, offset: u64, bytes: &[u8]) -> io::Result<()> {
            self.timed(Stage::Write, || RealOps.append(temp, offset, bytes))
        }
        fn sync_file(&self, path: &Path) -> io::Result<()> {
            self.file_syncs.set(self.file_syncs.get() + 1);
            self.timed(Stage::Sync, || RealOps.sync_file(path))
        }
        fn rename(&self, from: &Path, to: &Path) -> io::Result<()> {
            self.note("rename", to);
            self.renames.set(self.renames.get() + 1);
            self.timed(Stage::Rename, || RealOps.rename(from, to))
        }
        fn sync_dir(&self, dir: &Path) -> io::Result<()> {
            self.note("sync_dir", dir);
            self.dir_syncs.set(self.dir_syncs.get() + 1);
            self.timed(Stage::DirSync, || RealOps.sync_dir(dir))
        }
        fn remove(&self, path: &Path) -> io::Result<()> {
            self.note("remove", path);
            RealOps.remove(path)
        }
        fn is_file(&self, path: &Path) -> io::Result<bool> {
            self.note("is_file", path);
            RealOps.is_file(path)
        }
        fn sleep_ms(&self, ms: u64) {
            RealOps.sleep_ms(ms)
        }
        fn temp_name(&self) -> String {
            RealOps.temp_name()
        }
        fn writeback_kicks(&self) -> bool {
            self.held && RealOps.writeback_kicks()
        }
        fn disable_writeback_kicks(&self) {
            RealOps.disable_writeback_kicks()
        }
        fn create_held(&self, temp: &Path, bytes: &[u8]) -> io::Result<std::fs::File> {
            self.note("create_held", temp);
            let mut file = self.timed(Stage::Create, || OpenOptions::new().write(true).create_new(true).open(temp))?;
            self.timed(Stage::Write, || file.write_all(bytes))?;
            Ok(file)
        }
        fn kick_writeback(&self, file: &std::fs::File, path: &Path) -> io::Result<()> {
            self.note("kick", path);
            self.kicks.set(self.kicks.get() + 1);
            RealOps.kick_writeback(file, path)
        }
        fn sync_held(&self, files: &[crate::writeback::HeldTemp]) -> Vec<io::Result<()>> {
            if let Some(first) = files.first() {
                self.note("sync_held", &first.temp);
            }
            self.file_syncs.set(self.file_syncs.get() + files.len() as u64);
            self.timed(Stage::Sync, || RealOps.sync_held(files))
        }
    }

    /// One `write_durable` put on timed operations: the same key checks and the
    /// same write as `write_key_durable`, with the closure's wall and its stages
    /// recorded.
    pub(crate) fn put_write_into(timing: &Timing, base: &Path, key: &str, bytes: &[u8]) -> Result<bool, String> {
        let ops = PutOps::new(timing);
        let started = Instant::now();
        let result = crate::durable_write::write_key_durable_with(&ops, base, key, bytes);
        timing.file_done(started.elapsed().as_nanos() as u64, ops.staged.get());
        result
    }

    pub(crate) fn put_write(base: &Path, key: &str, bytes: &[u8]) -> Result<bool, String> {
        put_write_into(&PUT_TIMING, base, key, bytes)
    }

    /// Timing of the `.rtb` restore's asset batches (`put_assets_batch`), apart from the
    /// import copy's `TIMING` and the store2 `PUT_TIMING`. `files` counts the entries a
    /// batch wrote; the per-step stages are summed over all workers, so their total can
    /// exceed the wall time.
    static ASSET_TIMING: Timing = Timing::new(WINDOW);
    /// Wall time of one `put_assets_batch` routine call (the parse and every worker), one entry per batch.
    static ASSET_BATCH: Cell3 = Cell3::new();

    /// `RealOps` with the steps an asset batch performs timed into `ASSET_TIMING`: the
    /// open, the write and the flush of `create_synced` (repeated one by one so they are
    /// timed apart), the rename and the directory flush. Every other step delegates to
    /// `RealOps` unchanged, so a batch behaves exactly as it does without timing. It is
    /// `Sync` because the batch runs its workers on it.
    pub(crate) struct AssetOps;

    impl FileOps for AssetOps {
        fn create_synced(&self, temp: &Path, bytes: &[u8]) -> io::Result<()> {
            let mut file = time_asset(Stage::Create, || OpenOptions::new().write(true).create_new(true).open(temp))?;
            time_asset(Stage::Write, || file.write_all(bytes))?;
            time_asset(Stage::Sync, || file.sync_all())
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
            time_asset(Stage::Rename, || RealOps.rename(from, to))
        }
        fn sync_dir(&self, dir: &Path) -> io::Result<()> {
            time_asset(Stage::DirSync, || RealOps.sync_dir(dir))
        }
        fn remove(&self, path: &Path) -> io::Result<()> {
            RealOps.remove(path)
        }
        fn sleep_ms(&self, ms: u64) {
            RealOps.sleep_ms(ms)
        }
        fn temp_name(&self) -> String {
            RealOps.temp_name()
        }
    }

    fn time_asset<T>(stage: Stage, run: impl FnOnce() -> T) -> T {
        let started = Instant::now();
        let out = run();
        ASSET_TIMING.record(stage, started.elapsed().as_nanos() as u64);
        out
    }

    /// `asset_batch::put_batch_with` on `AssetOps`, with the call's wall time recorded.
    pub(crate) fn put_assets_batch_timed(base: &Path, body: &[u8], workers: usize) -> Result<Vec<Outcome>, String> {
        let started = Instant::now();
        let result = put_batch_with(&AssetOps, base, body, workers);
        ASSET_BATCH.add(started.elapsed().as_nanos() as u64);
        result
    }

    pub(crate) fn asset_reset() {
        ASSET_TIMING.reset();
        ASSET_BATCH.clear();
    }

    pub(crate) fn asset_status() -> Value {
        let mut status = ASSET_TIMING.status();
        status["batch"] = json!({
            "n": ASSET_BATCH.count.load(Ordering::Relaxed),
            "us": micros(ASSET_BATCH.ns.load(Ordering::Relaxed)),
            "maxUs": micros(ASSET_BATCH.max.load(Ordering::Relaxed)),
        });
        status
    }

    /// Call rows the status keeps.
    const BATCH_ROWS: usize = 200;

    /// The last `BATCH_ROWS` store2 batch calls, newest last, and how many ran.
    #[derive(Default)]
    pub(crate) struct BatchRows {
        total: u64,
        rows: VecDeque<Value>,
    }

    static PUT_BATCHES: Mutex<BatchRows> = Mutex::new(BatchRows { total: 0, rows: VecDeque::new() });

    /// What one batch call did, from the same core the release build runs.
    pub(crate) struct BatchRun {
        pub(crate) outcomes: Vec<UnitOutcome>,
        /// The steps of the call, empty unless the run was traced (read by tests).
        #[cfg_attr(not(test), allow(dead_code))]
        pub(crate) steps: Vec<(&'static str, PathBuf)>,
        /// Calls of the file flush, the directory flush and the rename.
        pub(crate) file_syncs: u64,
        pub(crate) dir_syncs: u64,
        pub(crate) renames: u64,
    }

    /// Which routine a batch call runs. `Held` is the release routine (held temps,
    /// kick, one flush per file, one directory flush per batch); `Step2` keeps the
    /// per-file flush with one directory flush per batch; `Step1` also flushes the
    /// directory per unit.
    #[derive(Clone, Copy, Debug, PartialEq, Eq)]
    pub(crate) enum PutRoutine {
        Step1,
        Step2,
        Held,
    }

    /// Whether `put_batch` runs the Step 1 reference routine (one flush of the
    /// directory per unit) instead of the batch routine. Off at start and after
    /// every restart; only `measure_put_step1` changes it.
    static STEP1: AtomicBool = AtomicBool::new(false);
    /// Whether `put_batch` runs the Step 2 routine instead of the held routine, for
    /// an A/B read on the same build. Off at start and after every restart; only
    /// `measure_put_step2` changes it.
    static STEP2: AtomicBool = AtomicBool::new(false);

    pub(crate) fn put_step2_set(enabled: bool) {
        STEP2.store(enabled, Ordering::SeqCst);
    }

    pub(crate) fn put_step2_enabled() -> bool {
        STEP2.load(Ordering::SeqCst)
    }

    fn put_routine() -> PutRoutine {
        if put_step1_enabled() {
            PutRoutine::Step1
        } else if put_step2_enabled() {
            PutRoutine::Step2
        } else {
            PutRoutine::Held
        }
    }

    pub(crate) fn put_step1_set(enabled: bool) {
        STEP1.store(enabled, Ordering::SeqCst);
    }

    pub(crate) fn put_step1_enabled() -> bool {
        STEP1.load(Ordering::SeqCst)
    }

    /// Held by every test that reads or changes the global put state (the Step 1
    /// switch, the call rows), so parallel tests do not see each other's toggles.
    #[cfg(test)]
    pub(crate) static TEST_LOCK: Mutex<()> = Mutex::new(());

    /// One `put_store2_units_b64` call on timed operations: the same core as the
    /// release build (key rules, present check, stop rule, directory flushes and
    /// outcome list), with the call's counts and wall recorded. Per-unit
    /// accounting: each unit that renamed counts one file in `timing`, and the
    /// call's wall and staged time are split evenly across those units, because
    /// the directory flushes belong to the call and not to a unit. A call that
    /// wrote no unit counts no file. The call row keeps the units written, the
    /// file flushes, the directory flushes, the renames and the wall.
    #[cfg_attr(not(test), allow(dead_code))]
    pub(crate) fn put_batch_into(
        timing: &Timing,
        batches: &Mutex<BatchRows>,
        base: &Path,
        body: &str,
        traced: bool,
    ) -> Result<BatchRun, String> {
        put_batch_routine(timing, batches, base, body, traced, PutRoutine::Step2)
    }

    /// As `put_batch_into`; `step1` runs the Step 1 reference routine on the same
    /// timed operations and the same call rows, so both routines are read from the
    /// same counters.
    pub(crate) fn put_batch_routine(
        timing: &Timing,
        batches: &Mutex<BatchRows>,
        base: &Path,
        body: &str,
        traced: bool,
        routine: PutRoutine,
    ) -> Result<BatchRun, String> {
        run_put_batch_rows(timing, batches, base, traced, routine, |ops, base| {
            if routine == PutRoutine::Step1 {
                crate::store2_put_batch::put_store2_units_per_file(ops, base, body)
            } else {
                crate::store2_put_batch::put_store2_units_core(ops, base, body)
            }
        })
    }

    /// `put_batch_routine` for a batch that arrives as frame bytes (the staged
    /// command): the same timed operations, routine choice and call row, with no
    /// base64 decode in the timed wall.
    pub(crate) fn put_batch_routine_bytes(
        timing: &Timing,
        batches: &Mutex<BatchRows>,
        base: &Path,
        bytes: Vec<u8>,
        traced: bool,
        routine: PutRoutine,
    ) -> Result<BatchRun, String> {
        run_put_batch_rows(timing, batches, base, traced, routine, |ops, base| {
            if routine == PutRoutine::Step1 {
                crate::store2_put_batch::put_store2_units_per_file_bytes(ops, base, bytes)
            } else {
                crate::store2_put_batch::put_store2_units_core_bytes(ops, base, bytes)
            }
        })
    }

    /// The timed run both entries share: the ops choice, the wall, the per-unit
    /// file accounting and the call row. `core` is the routine on the timed ops.
    fn run_put_batch_rows(
        timing: &Timing,
        batches: &Mutex<BatchRows>,
        base: &Path,
        traced: bool,
        routine: PutRoutine,
        core: impl FnOnce(&PutOps, &Path) -> Result<Vec<UnitOutcome>, String>,
    ) -> Result<BatchRun, String> {
        let ops = if traced { PutOps::traced(timing) } else { PutOps::new(timing) };
        let ops = if routine == PutRoutine::Held { ops.held() } else { ops };
        let started = Instant::now();
        let outcomes = core(&ops, base)?;
        let wall_ns = started.elapsed().as_nanos() as u64;
        let written = outcomes.iter().filter(|outcome| matches!(outcome, UnitOutcome::Written(_))).count() as u64;
        for _ in 0..written {
            timing.file_done(wall_ns / written, ops.staged.get() / written);
        }
        let mut rows = batches.lock().unwrap_or_else(|p| p.into_inner());
        let index = rows.total;
        rows.total += 1;
        if rows.rows.len() >= BATCH_ROWS {
            rows.rows.pop_front();
        }
        rows.rows.push_back(json!({
            "i": index,
            "units": written,
            "fileSyncs": ops.file_syncs.get(),
            "dirSyncs": ops.dir_syncs.get(),
            "renames": ops.renames.get(),
            "kicks": ops.kicks.get(),
            "wallUs": micros(wall_ns),
        }));
        Ok(BatchRun {
            outcomes,
            steps: ops.steps(),
            file_syncs: ops.file_syncs.get(),
            dir_syncs: ops.dir_syncs.get(),
            renames: ops.renames.get(),
        })
    }

    pub(crate) fn put_batch(base: &Path, body: &str) -> Result<Vec<UnitOutcome>, String> {
        put_batch_routine(&PUT_TIMING, &PUT_BATCHES, base, body, false, put_routine()).map(|run| run.outcomes)
    }

    /// The bytes counterpart of `put_batch`, for the staged command.
    pub(crate) fn put_batch_bytes(base: &Path, bytes: Vec<u8>) -> Result<Vec<UnitOutcome>, String> {
        put_batch_routine_bytes(&PUT_TIMING, &PUT_BATCHES, base, bytes, false, put_routine()).map(|run| run.outcomes)
    }

    /// One `write_chunk` call on timed operations: the same key rules, decode and
    /// write as `write_chunk_key` (shared through `write_chunk_key_with`), with the
    /// base64 decode timed as its own stage and the closure's wall recorded.
    pub(crate) fn put_chunk_into(
        timing: &Timing,
        base: &Path,
        key: &str,
        id: &str,
        offset: u64,
        data: &str,
        last: bool,
        durable: bool,
        final_key: Option<&str>,
    ) -> Result<bool, String> {
        let ops = PutOps::new(timing);
        let started = Instant::now();
        let result = crate::chunked_io::write_chunk_key_with(
            &ops,
            |text| ops.timed(Stage::Decode, || crate::chunked_io::decode_chunk(text)),
            base,
            key,
            id,
            offset,
            data,
            last,
            durable,
            final_key,
        );
        timing.file_done(started.elapsed().as_nanos() as u64, ops.staged.get());
        result
    }

    pub(crate) fn put_chunk(
        base: &Path,
        key: &str,
        id: &str,
        offset: u64,
        data: &str,
        last: bool,
        durable: bool,
        final_key: Option<&str>,
    ) -> Result<bool, String> {
        put_chunk_into(&PUT_TIMING, base, key, id, offset, data, last, durable, final_key)
    }

    /// One `stage_commit_chunk` call on timed operations in a measurement build: the
    /// body the caller already took from the stage goes through the same
    /// `write_chunk_key_with` write as `put_chunk_into`, with no decode stage.
    pub(crate) fn put_staged_chunk(
        base: &Path,
        key: &str,
        id: &str,
        offset: u64,
        bytes: Vec<u8>,
        last: bool,
        durable: bool,
        final_key: Option<&str>,
    ) -> Result<bool, String> {
        let ops = PutOps::new(&PUT_TIMING);
        let started = Instant::now();
        let result = crate::chunked_io::write_chunk_key_with(
            &ops,
            move |_| Ok(bytes),
            base,
            key,
            id,
            offset,
            "",
            last,
            durable,
            final_key,
        );
        PUT_TIMING.file_done(started.elapsed().as_nanos() as u64, ops.staged.get());
        result
    }

    pub(crate) fn put_command_done(ns: u64) {
        PUT_COMMAND.add(ns);
    }

    pub(crate) fn put_reset() {
        PUT_TIMING.reset();
        PUT_COMMAND.clear();
        let mut batches = PUT_BATCHES.lock().unwrap_or_else(|p| p.into_inner());
        batches.total = 0;
        batches.rows.clear();
    }

    pub(crate) fn put_status() -> Value {
        let mut status = PUT_TIMING.status();
        {
            let batches = PUT_BATCHES.lock().unwrap_or_else(|p| p.into_inner());
            status["batches"] = json!({ "total": batches.total, "rows": batches.rows.iter().cloned().collect::<Vec<Value>>() });
        }
        status["step1"] = json!(put_step1_enabled());
        status["step2"] = json!(put_step2_enabled());
        status["command"] = json!({
            "n": PUT_COMMAND.count.load(Ordering::Relaxed),
            "us": micros(PUT_COMMAND.ns.load(Ordering::Relaxed)),
            "maxUs": micros(PUT_COMMAND.max.load(Ordering::Relaxed)),
        });
        status
    }

    /// Name of the directory, beside the target, that holds temp files while the
    /// `temp_subdir` knob is set.
    const TEMP_SUBDIR: &str = "risu-measure-tmp";

    /// Switches of a measurement copy. Every field defaults to off, which is the
    /// durable copy `ImportOps` performs (a batched file system commit where the
    /// platform has one).
    #[derive(Deserialize, Default, Clone, Copy, Debug)]
    #[serde(rename_all = "camelCase", deny_unknown_fields)]
    pub(crate) struct Knobs {
        /// Skips the per-file flush (`sync_all` or `sync_file`) and the batched
        /// file system commit: no flush of any kind happens.
        #[serde(default)]
        pub(crate) no_file_sync: bool,
        /// Creates temp files in `risu-measure-tmp` beside the target and renames
        /// them into the target directory.
        #[serde(default)]
        pub(crate) temp_subdir: bool,
    }

    /// `RealOps` with every step timed. `create_synced` repeats the three calls of
    /// `RealOps::create_synced` one by one so the open, the write and the flush are
    /// timed apart; every other step delegates to `RealOps` unchanged, except for
    /// the two `Knobs`. The batched commit follows the release copy
    /// (`ImportOps`): where it has a file system commit the copy defers renames
    /// behind it, and `sync_fs` is timed under `Stage::Sync`.
    pub(crate) struct MeasuredOps {
        knobs: Knobs,
        /// File flushes performed, which the tests read.
        file_syncs: AtomicU64,
        /// File system commits attempted, which the tests read.
        fs_syncs: AtomicU64,
        /// Temp directories already created.
        made: Mutex<HashSet<PathBuf>>,
    }

    impl MeasuredOps {
        pub(crate) fn new(knobs: Knobs) -> MeasuredOps {
            MeasuredOps { knobs, file_syncs: AtomicU64::new(0), fs_syncs: AtomicU64::new(0), made: Mutex::new(HashSet::new()) }
        }

        /// Where the temp file `path` lives: unchanged, or in `TEMP_SUBDIR` beside
        /// it when `temp_subdir` is set. Targets are never temp-shaped (the key
        /// check refuses it), so only temp files move. The directory is created
        /// once, before any stage is timed.
        fn temp_path(&self, path: &Path) -> io::Result<PathBuf> {
            let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
                return Ok(path.to_path_buf());
            };
            let Some(parent) = path.parent() else {
                return Ok(path.to_path_buf());
            };
            if !self.knobs.temp_subdir || !is_temp_name(name) {
                return Ok(path.to_path_buf());
            }
            let dir = parent.join(TEMP_SUBDIR);
            let mut made = self.made.lock().unwrap_or_else(|p| p.into_inner());
            if !made.contains(&dir) {
                RealOps.create_dir_all(&dir)?;
                made.insert(dir.clone());
            }
            Ok(dir.join(name))
        }
    }

    impl FileOps for MeasuredOps {
        fn create_synced(&self, temp: &Path, bytes: &[u8]) -> io::Result<()> {
            let temp = self.temp_path(temp)?;
            let mut file = time(Stage::Create, || OpenOptions::new().write(true).create_new(true).open(&temp))?;
            time(Stage::Write, || file.write_all(bytes))?;
            if self.knobs.no_file_sync {
                return Ok(());
            }
            self.file_syncs.fetch_add(1, Ordering::Relaxed);
            time(Stage::Sync, || file.sync_all())
        }
        fn create_empty(&self, temp: &Path) -> io::Result<()> {
            let temp = self.temp_path(temp)?;
            time(Stage::Create, || RealOps.create_empty(&temp))
        }
        fn append(&self, temp: &Path, offset: u64, bytes: &[u8]) -> io::Result<()> {
            let temp = self.temp_path(temp)?;
            time(Stage::Write, || RealOps.append(&temp, offset, bytes))
        }
        fn sync_file(&self, path: &Path) -> io::Result<()> {
            if self.knobs.no_file_sync {
                return Ok(());
            }
            let path = self.temp_path(path)?;
            self.file_syncs.fetch_add(1, Ordering::Relaxed);
            time(Stage::Sync, || RealOps.sync_file(&path))
        }
        fn rename(&self, from: &Path, to: &Path) -> io::Result<()> {
            let from = self.temp_path(from)?;
            time(Stage::Rename, || RealOps.rename(&from, to))
        }
        fn sync_dir(&self, dir: &Path) -> io::Result<()> {
            time(Stage::DirSync, || RealOps.sync_dir(dir))
        }
        fn remove(&self, path: &Path) -> io::Result<()> {
            let path = self.temp_path(path)?;
            RealOps.remove(&path)
        }
        fn sleep_ms(&self, ms: u64) {
            RealOps.sleep_ms(ms)
        }
        fn temp_name(&self) -> String {
            RealOps.temp_name()
        }
        fn create_dir_all(&self, dir: &Path) -> io::Result<()> {
            RealOps.create_dir_all(dir)
        }
        fn is_file(&self, path: &Path) -> io::Result<bool> {
            RealOps.is_file(path)
        }
        fn open_read(&self, path: &Path) -> io::Result<Box<dyn io::Read + Send>> {
            RealOps.open_read(path)
        }
        fn create_unflushed(&self, temp: &Path, bytes: &[u8]) -> io::Result<()> {
            let temp = self.temp_path(temp)?;
            let mut file = time(Stage::Create, || OpenOptions::new().write(true).create_new(true).open(&temp))?;
            time(Stage::Write, || file.write_all(bytes))
        }
        fn open_fs_commit(&self, dir: &Path) -> Option<io::Result<FsCommitFd>> {
            if self.knobs.no_file_sync {
                return None;
            }
            ImportOps.open_fs_commit(dir)
        }
        fn sync_fs(&self, fd: &FsCommitFd) -> io::Result<()> {
            self.fs_syncs.fetch_add(1, Ordering::Relaxed);
            time(Stage::Sync, || ImportOps.sync_fs(fd))
        }
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn a_window_closes_every_window_files_and_splits_the_stages() {
            let timing = Timing::new(3);
            timing.reset();
            for file in 0..7u64 {
                timing.record(Stage::Create, 10_000);
                timing.record(Stage::Sync, 20_000 + file * 1000);
                timing.file_done(40_000, 30_000 + file * 1000);
            }
            let status = timing.status();
            assert_eq!(status["files"], 7);
            assert_eq!(status["windowsClosed"], 2);
            assert_eq!(status["totals"]["create"]["n"], 7);
            assert_eq!(status["totals"]["create"]["us"], 70);
            assert_eq!(status["totals"]["wall"]["n"], 7);
            let first = &status["windows"][0];
            assert_eq!(first["files"], 3);
            assert_eq!(first["stages"]["sync"]["n"], 3);
            // 20 + 21 + 22 us in the first window, 23 + 24 + 25 us in the second.
            assert_eq!(first["stages"]["sync"]["us"], 63);
            assert_eq!(first["stages"]["sync"]["maxUs"], 22);
            let second = &status["windows"][1];
            assert_eq!(second["stages"]["sync"]["us"], 72);
            assert_eq!(second["stages"]["sync"]["maxUs"], 25);
            // The part of the wall time no stage covers is the rest.
            assert_eq!(first["stages"]["other"]["us"], 3 * 10 - 3);
        }

        #[test]
        fn the_status_keeps_only_the_latest_rows_and_a_reset_clears_everything() {
            let timing = Timing::new(1);
            timing.reset();
            for _ in 0..20 {
                timing.file_done(1000, 0);
            }
            let status = timing.status();
            assert_eq!(status["windowsClosed"], 20);
            assert_eq!(status["windows"].as_array().unwrap().len(), ROWS_IN_STATUS);
            assert_eq!(status["windows"][0]["w"], 12);
            timing.reset();
            let cleared = timing.status();
            assert_eq!(cleared["files"], 0);
            assert_eq!(cleared["windowsClosed"], 0);
            assert_eq!(cleared["totals"]["wall"]["n"], 0);
        }

        #[test]
        fn measured_ops_times_a_real_streamed_write_stage_by_stage() {
            let dir = std::env::temp_dir().join(format!("risu-measure-{}", uuid::Uuid::new_v4().simple()));
            std::fs::create_dir_all(&dir).unwrap();
            let target = dir.join("one.bin");
            let ops = MeasuredOps::new(Knobs::default());
            let dirs = crate::asset_batch::DirState::new();
            let mut buf = [0u8; 64];
            let mut piece = |_done: u64, out: &mut [u8]| -> Result<usize, String> {
                out[..5].copy_from_slice(b"hello");
                Ok(5)
            };
            // The shared counters are global and other tests may run beside this one, so
            // the thread's own entry accumulator is what proves the stages were timed.
            entry_begin();
            crate::asset_batch::write_one_streamed(&ops, &dirs, &target, 5, &mut buf, &mut piece).unwrap();
            let (started, staged) = ENTRY.with(|entry| entry.get());
            assert!(started.is_some());
            assert!(staged > 0, "create, write, sync and rename each add to the entry");
            entry_end();
            assert_eq!(ENTRY.with(|entry| entry.get().1), 0);
            assert_eq!(std::fs::read(&target).unwrap(), b"hello");
            std::fs::remove_dir_all(&dir).unwrap();
        }

        const PAYLOAD: &[u8] = b"0123456789";

        struct Run {
            ops: MeasuredOps,
            dir: PathBuf,
            target: PathBuf,
            outcome: Result<PathBuf, crate::asset_batch::StreamedFailure>,
        }

        impl Drop for Run {
            fn drop(&mut self) {
                let _ = std::fs::remove_dir_all(&self.dir);
            }
        }

        /// One streamed write of `PAYLOAD`: a single piece, or four-byte pieces
        /// when `multi`. `fail_after_first` makes the piece closure fail from the
        /// second piece on.
        fn run(knobs: Knobs, multi: bool, fail_after_first: bool) -> Run {
            let dir = std::env::temp_dir().join(format!("risu-measure-{}", uuid::Uuid::new_v4().simple()));
            std::fs::create_dir_all(&dir).unwrap();
            let target = dir.join("one.bin");
            let ops = MeasuredOps::new(knobs);
            let dirs = crate::asset_batch::DirState::new();
            let mut buf = vec![0u8; if multi { 4 } else { 64 }];
            let mut piece = |done: u64, out: &mut [u8]| -> Result<usize, String> {
                if fail_after_first && done > 0 {
                    return Err("synthetic piece failure".to_string());
                }
                let length = out.len().min(PAYLOAD.len() - done as usize);
                out[..length].copy_from_slice(&PAYLOAD[done as usize..done as usize + length]);
                Ok(length)
            };
            let outcome = crate::asset_batch::write_one_streamed(&ops, &dirs, &target, PAYLOAD.len() as u64, &mut buf, &mut piece);
            Run { ops, dir, target, outcome }
        }

        fn temp_names_in(dir: &Path) -> Vec<String> {
            std::fs::read_dir(dir)
                .unwrap()
                .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
                .filter(|name| is_temp_name(name))
                .collect()
        }

        fn syncs(run: &Run) -> u64 {
            run.ops.file_syncs.load(Ordering::Relaxed)
        }

        #[test]
        fn default_knobs_flush_each_file_once_and_keep_the_temp_beside_the_target() {
            let single = run(Knobs::default(), false, false);
            single.outcome.as_ref().unwrap();
            assert_eq!(syncs(&single), 1);
            assert_eq!(std::fs::read(&single.target).unwrap(), PAYLOAD);
            assert!(!single.dir.join(TEMP_SUBDIR).exists());
            let multi = run(Knobs::default(), true, false);
            multi.outcome.as_ref().unwrap();
            assert_eq!(syncs(&multi), 1);
            assert_eq!(std::fs::read(&multi.target).unwrap(), PAYLOAD);
            assert!(!multi.dir.join(TEMP_SUBDIR).exists());
            assert!(temp_names_in(&multi.dir).is_empty());
        }

        #[test]
        fn no_file_sync_performs_no_flush_and_still_writes_the_bytes() {
            let knobs = Knobs { no_file_sync: true, ..Knobs::default() };
            for multi in [false, true] {
                let done = run(knobs, multi, false);
                done.outcome.as_ref().unwrap();
                assert_eq!(syncs(&done), 0);
                assert_eq!(std::fs::read(&done.target).unwrap(), PAYLOAD);
                assert!(temp_names_in(&done.dir).is_empty());
            }
        }

        #[test]
        fn temp_subdir_creates_the_temp_in_the_subdirectory_and_renames_into_the_target_directory() {
            let knobs = Knobs { temp_subdir: true, ..Knobs::default() };
            for multi in [false, true] {
                let done = run(knobs, multi, false);
                done.outcome.as_ref().unwrap();
                assert_eq!(std::fs::read(&done.target).unwrap(), PAYLOAD);
                assert_eq!(syncs(&done), 1);
                assert!(temp_names_in(&done.dir).is_empty());
                let sub = done.dir.join(TEMP_SUBDIR);
                assert!(sub.is_dir());
                assert_eq!(std::fs::read_dir(&sub).unwrap().count(), 0);
            }
        }

        #[test]
        fn temp_subdir_removes_the_redirected_temp_when_a_piece_fails() {
            let knobs = Knobs { temp_subdir: true, ..Knobs::default() };
            let failed = run(knobs, true, true);
            assert!(failed.outcome.is_err());
            assert!(!failed.target.exists());
            assert!(temp_names_in(&failed.dir).is_empty());
            let sub = failed.dir.join(TEMP_SUBDIR);
            assert!(sub.is_dir());
            assert_eq!(std::fs::read_dir(&sub).unwrap().count(), 0);
        }

        #[test]
        fn knobs_read_camel_case_default_to_false_and_refuse_unknown_fields() {
            let none: Knobs = serde_json::from_str("{}").unwrap();
            assert!(!none.no_file_sync && !none.temp_subdir);
            let sync: Knobs = serde_json::from_str(r#"{"noFileSync":true}"#).unwrap();
            assert!(sync.no_file_sync && !sync.temp_subdir);
            let temp: Knobs = serde_json::from_str(r#"{"tempSubdir":true}"#).unwrap();
            assert!(!temp.no_file_sync && temp.temp_subdir);
            assert!(serde_json::from_str::<Knobs>(r#"{"x":1}"#).is_err());
        }

        /// One unflushed temp write of `PAYLOAD` (single piece, or four-byte
        /// pieces when `multi`), then the rename into the target.
        fn unflushed_write(knobs: Knobs, multi: bool) -> Run {
            let dir = std::env::temp_dir().join(format!("risu-measure-{}", uuid::Uuid::new_v4().simple()));
            std::fs::create_dir_all(&dir).unwrap();
            let target = dir.join("one.bin");
            let ops = MeasuredOps::new(knobs);
            let dirs = crate::asset_batch::DirState::new();
            let mut buf = vec![0u8; if multi { 4 } else { 64 }];
            let mut piece = |done: u64, out: &mut [u8]| -> Result<usize, String> {
                let length = out.len().min(PAYLOAD.len() - done as usize);
                out[..length].copy_from_slice(&PAYLOAD[done as usize..done as usize + length]);
                Ok(length)
            };
            let written = crate::asset_batch::write_temp_streamed(&ops, &dirs, &target, PAYLOAD.len() as u64, &mut buf, &mut piece, crate::asset_batch::TempFlush::Unflushed);
            let outcome = written.and_then(|(_, temp)| {
                ops.rename(&temp, &target).map_err(|e| crate::asset_batch::StreamedFailure::Write(e.to_string()))?;
                Ok(target.clone())
            });
            Run { ops, dir, target, outcome }
        }

        #[test]
        fn an_unflushed_write_performs_no_flush_and_still_writes_the_bytes() {
            for temp_subdir in [false, true] {
                for multi in [false, true] {
                    let knobs = Knobs { temp_subdir, ..Knobs::default() };
                    let done = unflushed_write(knobs, multi);
                    done.outcome.as_ref().unwrap();
                    assert_eq!(syncs(&done), 0);
                    assert_eq!(std::fs::read(&done.target).unwrap(), PAYLOAD);
                    assert!(temp_names_in(&done.dir).is_empty());
                    assert_eq!(done.dir.join(TEMP_SUBDIR).exists(), temp_subdir);
                }
            }
        }

        #[test]
        fn no_file_sync_opens_no_file_system_commit() {
            // Off Android the release operations have no commit either way, so this
            // holds on the host whether or not the knob is honoured; the Android
            // build is where the knob decides.
            let ops = MeasuredOps::new(Knobs { no_file_sync: true, ..Knobs::default() });
            let dir = std::env::temp_dir();
            assert!(ops.open_fs_commit(&dir).is_none());
        }

        #[test]
        fn a_timed_put_writes_the_same_bytes_and_flush_status_as_the_plain_write() {
            let dir = std::env::temp_dir().join(format!("risu-measure-{}", uuid::Uuid::new_v4().simple()));
            std::fs::create_dir_all(&dir).unwrap();
            let timing = Timing::new(WINDOW);
            timing.reset();
            let plain = crate::durable_write::write_key_durable(&dir, "blocks/gen/plain", PAYLOAD).unwrap();
            let timed = put_write_into(&timing, &dir, "blocks/gen/timed", PAYLOAD).unwrap();
            assert_eq!(plain, timed);
            assert_eq!(std::fs::read(dir.join("blocks").join("gen").join("timed")).unwrap(), PAYLOAD);
            assert_eq!(std::fs::read(dir.join("blocks").join("gen").join("plain")).unwrap(), PAYLOAD);
            let leftovers: Vec<String> = temp_names_in(&dir.join("blocks").join("gen"));
            assert!(leftovers.is_empty());
            std::fs::remove_dir_all(&dir).unwrap();
        }

        #[test]
        fn a_timed_put_records_one_count_per_stage_and_a_reset_clears_them() {
            let dir = std::env::temp_dir().join(format!("risu-measure-{}", uuid::Uuid::new_v4().simple()));
            std::fs::create_dir_all(&dir).unwrap();
            let timing = Timing::new(WINDOW);
            timing.reset();
            put_write_into(&timing, &dir, "blocks/gen/one", PAYLOAD).unwrap();
            put_write_into(&timing, &dir, "blocks/gen/two", PAYLOAD).unwrap();
            let status = timing.status();
            assert_eq!(status["files"], 2);
            for stage in ["create", "write", "sync", "rename", "other", "wall"] {
                assert_eq!(status["totals"][stage]["n"], 2, "stage {}", stage);
            }
            // The first put also flushes the two directories it created.
            assert_eq!(status["totals"]["dirSync"]["n"], 4);
            assert_eq!(status["totals"]["sourceRead"]["n"], 0);
            timing.reset();
            let cleared = timing.status();
            assert_eq!(cleared["files"], 0);
            assert_eq!(cleared["totals"]["sync"]["n"], 0);
            std::fs::remove_dir_all(&dir).unwrap();
        }

        #[test]
        fn a_timed_asset_batch_writes_the_same_files_and_counts_each_step() {
            let _guard = TEST_LOCK.lock().unwrap_or_else(|p| p.into_inner());
            let dir = std::env::temp_dir().join(format!("risu-measure-{}", uuid::Uuid::new_v4().simple()));
            std::fs::create_dir_all(&dir).unwrap();
            let mut body = Vec::new();
            for (key, data) in [("assets/ab/one", &b"first"[..]), ("assets/ab/two", &b"second"[..])] {
                body.extend_from_slice(&(key.len() as u32).to_le_bytes());
                body.extend_from_slice(key.as_bytes());
                body.extend_from_slice(&(data.len() as u32).to_le_bytes());
                body.extend_from_slice(data);
            }
            asset_reset();
            let outcomes = put_assets_batch_timed(&dir, &body, 2).unwrap();
            assert_eq!(outcomes.len(), 2);
            assert_eq!(std::fs::read(dir.join("assets").join("ab").join("one")).unwrap(), b"first");
            assert_eq!(std::fs::read(dir.join("assets").join("ab").join("two")).unwrap(), b"second");
            assert!(temp_names_in(&dir.join("assets").join("ab")).is_empty());
            let status = asset_status();
            for stage in ["create", "write", "sync", "rename"] {
                assert_eq!(status["totals"][stage]["n"], 2, "stage {}", stage);
            }
            assert!(status["totals"]["dirSync"]["n"].as_u64().unwrap() >= 1);
            assert_eq!(status["batch"]["n"], 1);
            asset_reset();
            let cleared = asset_status();
            assert_eq!(cleared["totals"]["rename"]["n"], 0);
            assert_eq!(cleared["batch"]["n"], 0);
            std::fs::remove_dir_all(&dir).unwrap();
        }

        #[test]
        fn a_timed_single_chunk_put_writes_the_same_bytes_and_flush_status_and_times_the_decode() {
            use base64::{engine::general_purpose, Engine as _};
            let dir = std::env::temp_dir().join(format!("risu-measure-{}", uuid::Uuid::new_v4().simple()));
            std::fs::create_dir_all(&dir).unwrap();
            let timing = Timing::new(WINDOW);
            timing.reset();
            let data = general_purpose::STANDARD.encode(PAYLOAD);
            let id = "0123456789abcdef";
            let plain = crate::chunked_io::write_chunk_key(&dir, "store2/plain", id, 0, &data, true, true, None).unwrap();
            let timed = put_chunk_into(&timing, &dir, "store2/timed", id, 0, &data, true, true, None).unwrap();
            assert_eq!(plain, timed);
            assert_eq!(std::fs::read(dir.join("store2").join("timed")).unwrap(), PAYLOAD);
            assert_eq!(std::fs::read(dir.join("store2").join("plain")).unwrap(), PAYLOAD);
            assert!(temp_names_in(&dir.join("store2")).is_empty());
            let status = timing.status();
            assert_eq!(status["files"], 1);
            for stage in ["create", "write", "sync", "rename", "decode", "other", "wall"] {
                assert_eq!(status["totals"][stage]["n"], 1, "stage {}", stage);
            }
            assert!(status["totals"]["dirSync"]["n"].as_u64().unwrap() >= 1);
            assert_eq!(status["totals"]["sourceRead"]["n"], 0);
            std::fs::remove_dir_all(&dir).unwrap();
        }

        #[test]
        fn a_refused_timed_chunk_keeps_its_error_and_writes_nothing() {
            let dir = std::env::temp_dir().join(format!("risu-measure-{}", uuid::Uuid::new_v4().simple()));
            std::fs::create_dir_all(&dir).unwrap();
            let timing = Timing::new(WINDOW);
            let id = "0123456789abcdef";
            let refused = put_chunk_into(&timing, &dir, "a/../b", id, 0, "AAAA", true, true, None);
            assert_eq!(refused, crate::chunked_io::write_chunk_key(&dir, "a/../b", id, 0, "AAAA", true, true, None));
            assert!(refused.is_err());
            let bad = put_chunk_into(&timing, &dir, "store2/x", id, 0, "!!not base64!!", true, true, None);
            assert_eq!(bad, crate::chunked_io::write_chunk_key(&dir, "store2/x", id, 0, "!!not base64!!", true, true, None));
            assert!(bad.is_err());
            assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 0);
            std::fs::remove_dir_all(&dir).unwrap();
        }

        #[test]
        fn a_refused_put_keeps_its_error_and_writes_nothing() {
            let dir = std::env::temp_dir().join(format!("risu-measure-{}", uuid::Uuid::new_v4().simple()));
            std::fs::create_dir_all(&dir).unwrap();
            let timing = Timing::new(WINDOW);
            let refused = put_write_into(&timing, &dir, "a/../b", PAYLOAD);
            assert_eq!(refused, crate::durable_write::write_key_durable(&dir, "a/../b", PAYLOAD));
            assert!(refused.is_err());
            assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 0);
            std::fs::remove_dir_all(&dir).unwrap();
        }

        #[test]
        fn the_put_status_carries_the_command_wall_and_a_reset_clears_it() {
            let _guard = TEST_LOCK.lock().unwrap_or_else(|p| p.into_inner());
            put_reset();
            put_command_done(5_000);
            put_command_done(9_000);
            let status = put_status();
            assert_eq!(status["command"]["n"], 2);
            assert_eq!(status["command"]["us"], 14);
            assert_eq!(status["command"]["maxUs"], 9);
            put_reset();
            assert_eq!(put_status()["command"]["n"], 0);
        }

        fn step1_body(units: &[(&str, &[u8])]) -> String {
            use base64::{engine::general_purpose, Engine as _};
            let mut raw = Vec::new();
            for (key, data) in units {
                raw.extend_from_slice(&(key.len() as u32).to_le_bytes());
                raw.extend_from_slice(key.as_bytes());
                raw.extend_from_slice(&(data.len() as u32).to_le_bytes());
                raw.extend_from_slice(data);
            }
            general_purpose::STANDARD.encode(raw)
        }

        #[test]
        fn the_default_routine_is_the_held_one_and_the_step_switches_select_the_others() {
            let _guard = TEST_LOCK.lock().unwrap_or_else(|p| p.into_inner());
            put_reset();
            put_step1_set(false);
            put_step2_set(false);
            assert_eq!(put_routine(), PutRoutine::Held);
            put_step2_set(true);
            assert_eq!(put_routine(), PutRoutine::Step2);
            assert_eq!(put_status()["step2"], json!(true));
            put_step1_set(true);
            assert_eq!(put_routine(), PutRoutine::Step1);
            put_step1_set(false);
            put_step2_set(false);

            // The held routine on the real platform: one file flush per unit and one
            // directory flush per batch either way; kicks only where they exist.
            let units: [(&str, &[u8]); 3] = [("store2/a", b"AAA"), ("store2/b", b"BBB"), ("store2/c", b"CCC")];
            let dir = std::env::temp_dir().join(format!("risu-measure-{}", uuid::Uuid::new_v4().simple()));
            std::fs::create_dir_all(dir.join("store2")).unwrap();
            let run = put_batch_routine(&PUT_TIMING, &PUT_BATCHES, &dir, &step1_body(&units), true, PutRoutine::Held).unwrap();
            assert_eq!(run.outcomes, vec![UnitOutcome::Written(true), UnitOutcome::Written(true), UnitOutcome::Written(true)]);
            assert_eq!((run.file_syncs, run.dir_syncs, run.renames), (3, 1, 3));
            let kicked = run.steps.iter().filter(|(step, _)| *step == "kick").count();
            let expected = if crate::writeback::kicks_usable() { 3 } else { 0 };
            assert!(kicked == expected || kicked == 1, "kicks {kicked}");
            put_reset();
            let _ = std::fs::remove_dir_all(&dir);
        }

        #[test]
        fn the_bytes_entry_runs_the_routine_of_the_text_entry_with_the_same_counts() {
            let _guard = TEST_LOCK.lock().unwrap_or_else(|p| p.into_inner());
            put_reset();
            let units: [(&str, &[u8]); 3] = [("store2/a", b"AAA"), ("store2/b", b"BBB"), ("store2/c", b"CCC")];
            let body = step1_body(&units);
            let raw = crate::asset_batch::decode_b64_body(&body).unwrap();
            for routine in [PutRoutine::Held, PutRoutine::Step2, PutRoutine::Step1] {
                let text_dir = std::env::temp_dir().join(format!("risu-measure-{}", uuid::Uuid::new_v4().simple()));
                let bytes_dir = std::env::temp_dir().join(format!("risu-measure-{}", uuid::Uuid::new_v4().simple()));
                let text = put_batch_routine(&PUT_TIMING, &PUT_BATCHES, &text_dir, &body, true, routine).unwrap();
                let bytes = put_batch_routine_bytes(&PUT_TIMING, &PUT_BATCHES, &bytes_dir, raw.clone(), true, routine).unwrap();
                assert_eq!(bytes.outcomes, text.outcomes, "{routine:?}");
                assert_eq!((bytes.file_syncs, bytes.dir_syncs, bytes.renames), (text.file_syncs, text.dir_syncs, text.renames), "{routine:?}");
                let ops: Vec<&str> = bytes.steps.iter().map(|(step, _)| *step).collect();
                assert_eq!(ops, text.steps.iter().map(|(step, _)| *step).collect::<Vec<_>>(), "{routine:?}");
                assert_eq!(std::fs::read(bytes_dir.join("store2/c")).unwrap(), b"CCC");
                let _ = std::fs::remove_dir_all(&text_dir);
                let _ = std::fs::remove_dir_all(&bytes_dir);
            }
            put_reset();
        }

        #[test]
        fn the_step1_switch_selects_the_per_file_routine_and_shows_in_the_status() {
            let _guard = TEST_LOCK.lock().unwrap_or_else(|p| p.into_inner());
            let units: [(&str, &[u8]); 3] = [("store2/a", b"AAA"), ("store2/b", b"BBB"), ("store2/c", b"CCC")];
            let dir = std::env::temp_dir().join(format!("risu-measure-{}", uuid::Uuid::new_v4().simple()));
            std::fs::create_dir_all(dir.join("store2")).unwrap();
            put_reset();
            assert!(!put_step1_enabled());
            assert_eq!(put_status()["step1"], json!(false));

            put_step1_set(true);
            assert_eq!(put_status()["step1"], json!(true));
            let outcomes = put_batch(&dir, &step1_body(&units)).unwrap();
            put_step1_set(false);
            assert_eq!(outcomes, vec![UnitOutcome::Written(true), UnitOutcome::Written(true), UnitOutcome::Written(true)]);
            let status = put_status();
            assert_eq!(status["step1"], json!(false));
            let row = &status["batches"]["rows"][0];
            // One directory flush per unit, one file flush per unit.
            assert_eq!(row["units"], json!(3), "{status}");
            assert_eq!(row["fileSyncs"], json!(3), "{status}");
            assert_eq!(row["dirSyncs"], json!(3), "{status}");
            assert_eq!(row["renames"], json!(3), "{status}");

            let other: [(&str, &[u8]); 3] = [("store2/d", b"DDD"), ("store2/e", b"EEE"), ("store2/f", b"FFF")];
            put_batch(&dir, &step1_body(&other)).unwrap();
            let status = put_status();
            let row = &status["batches"]["rows"][1];
            assert_eq!(row["dirSyncs"], json!(1), "{status}");
            assert_eq!(row["fileSyncs"], json!(3), "{status}");
            put_reset();
            std::fs::remove_dir_all(&dir).unwrap();
        }

        // Guard for #1696 and #1709. `put_staged_chunk` takes the bytes the caller took from the stage, so this
        // test does not touch the process stage; it runs under TEST_LOCK for the shared put timing.
        #[test]
        fn a_staged_commit_records_the_write_steps_without_a_decode_and_writes_the_staged_bytes() {
            let _guard = TEST_LOCK.lock().unwrap_or_else(|p| p.into_inner());
            let dir = std::env::temp_dir().join(format!("risu-measure-{}", uuid::Uuid::new_v4().simple()));
            std::fs::create_dir_all(&dir).unwrap();
            let id = "5ca1ab1e5ca1ab1e";
            put_reset();

            let plain = crate::durable_write::write_key_durable(&dir, "store2/plain", PAYLOAD).unwrap();
            let staged = put_staged_chunk(&dir, "store2/staged", id, 0, PAYLOAD.to_vec(), true, true, None).unwrap();
            assert_eq!(plain, staged);
            assert_eq!(std::fs::read(dir.join("store2").join("staged")).unwrap(), PAYLOAD);
            assert!(temp_names_in(&dir.join("store2")).iter().all(|name| !name.contains("5ca1ab1e")));

            let status = put_status();
            assert_eq!(status["files"], 1);
            for stage_name in ["create", "write", "sync", "rename", "other", "wall"] {
                assert_eq!(status["totals"][stage_name]["n"], 1, "stage {}", stage_name);
            }
            assert_eq!(status["totals"]["decode"]["n"], 0, "a staged body is never decoded");
            assert_eq!(status["totals"]["sourceRead"]["n"], 0);

            // A refused key writes nothing, as `write_chunk` does.
            let refused = put_staged_chunk(&dir, "store2-commit", id, 0, PAYLOAD.to_vec(), true, true, None);
            assert!(refused.is_err());
            assert!(!dir.join("store2-commit").exists());
            put_reset();
            std::fs::remove_dir_all(&dir).unwrap();
        }
        #[test]
        fn a_file_system_commit_is_counted_and_follows_the_release_operations() {
            let ops = MeasuredOps::new(Knobs::default());
            let result = ops.sync_fs(&FsCommitFd::detached());
            assert_eq!(ops.fs_syncs.load(Ordering::Relaxed), 1);
            assert_eq!(ops.file_syncs.load(Ordering::Relaxed), 0);
            // A detached descriptor holds no file, so the commit cannot succeed.
            assert!(result.is_err());
        }
    }
}

/// The durable-write put timing since the last reset. Registered only in a
/// measurement build.
#[cfg(feature = "measure")]
#[tauri::command]
pub async fn measure_put_status() -> Value {
    put_status()
}

/// Clears the durable-write put timing.
#[cfg(feature = "measure")]
#[tauri::command]
pub async fn measure_put_reset() {
    put_reset()
}

/// The `.rtb` restore's asset batch timing (create, write, sync, rename, dirSync and the
/// batch wall) since the last reset. Registered only in a measurement build.
#[cfg(feature = "measure")]
#[tauri::command]
pub async fn measure_asset_status() -> Value {
    asset_status()
}

/// Clears the asset batch timing.
#[cfg(feature = "measure")]
#[tauri::command]
pub async fn measure_asset_reset() {
    asset_reset()
}

/// The memory stage's pending entry and byte counts. An error means the stage
/// lock was poisoned. Registered only in a measurement build. The reply names
/// the command so its string is in the binary: the handler match alone compiles
/// to integer compares, and a release-absence scan would never find it.
#[cfg(feature = "measure")]
#[tauri::command]
pub async fn measure_stage_status() -> Result<Value, String> {
    let (entries, bytes) = crate::chunk_stage::process_stage()
        .status()
        .map_err(|_| crate::chunk_stage::FAULT_UNAVAILABLE.to_string())?;
    let (waiters, waited, wait_timeouts) = crate::chunk_stage::process_stage()
        .wait_stats()
        .map_err(|_| crate::chunk_stage::FAULT_UNAVAILABLE.to_string())?;
    Ok(serde_json::json!({
        "entries": entries,
        "bytes": bytes,
        "waiters": waiters,
        "waited": waited,
        "waitTimeouts": wait_timeouts,
        "command": "measure_stage_status"
    }))
}

/// Names the Step 1 switch in the reply and in the binary, so a release-absence
/// scan finds it in a measurement build and never in a release build.
#[cfg(feature = "measure")]
const STEP1_MARKER: &str = "risu-measure-put-step1";

/// Switches `put_store2_units_b64` between the batch routine (off, the default)
/// and the Step 1 reference routine (on). Registered only in a measurement build.
#[cfg(feature = "measure")]
#[tauri::command]
pub async fn measure_put_step1(enabled: bool) -> Value {
    put_step1_set(enabled);
    serde_json::json!({ "step1": put_step1_enabled(), "marker": STEP1_MARKER, "command": "measure_put_step1" })
}

#[cfg(feature = "measure")]
const STEP2_MARKER: &str = "risu-measure-put-step2";

/// Switches `put_store2_units_b64` between the held routine (off, the default, the
/// release routine) and the Step 2 routine (on), for an A/B read on one build.
/// Registered only in a measurement build.
#[cfg(feature = "measure")]
#[tauri::command]
pub async fn measure_put_step2(enabled: bool) -> Value {
    put_step2_set(enabled);
    serde_json::json!({ "step2": put_step2_enabled(), "marker": STEP2_MARKER, "command": "measure_put_step2" })
}

/// The directory, under the app's document directory, that holds the restore log.
#[cfg(feature = "measure")]
const RESTORE_LOG_DIR: &str = "risu-e3";

/// The only two file names the restore log command writes.
#[cfg(feature = "measure")]
const RESTORE_LOG_FILES: [&str; 2] = ["restore-timing.jsonl", "restore-profile.json"];

/// The most text one restore log call may carry.
#[cfg(feature = "measure")]
const RESTORE_LOG_MAX_TEXT: usize = 1024 * 1024;

/// `base/risu-e3/<file>` for one of the two fixed names, byte for byte; any other
/// name, a path, a different case or a padded name is refused.
#[cfg(feature = "measure")]
fn restore_log_target(base: &std::path::Path, file: &str) -> Result<std::path::PathBuf, String> {
    if !RESTORE_LOG_FILES.iter().any(|name| *name == file) {
        return Err("restore log: unknown file".to_string());
    }
    Ok(base.join(RESTORE_LOG_DIR).join(file))
}

/// Writes `text` to one restore log file under `base`: an append creates the file when
/// missing, a replace goes through `<file>.tmp` and a rename. No fsync: a process kill
/// keeps the data, a power loss may drop the last seconds.
#[cfg(feature = "measure")]
fn write_restore_log(base: &std::path::Path, file: &str, text: &str, append: bool) -> Result<usize, String> {
    use std::io::Write;
    if text.len() > RESTORE_LOG_MAX_TEXT {
        return Err("restore log: text too large".to_string());
    }
    let target = restore_log_target(base, file)?;
    std::fs::create_dir_all(base.join(RESTORE_LOG_DIR)).map_err(|e| format!("restore log: {}", e.kind()))?;
    if append {
        let mut handle = std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(&target)
            .map_err(|e| format!("restore log: {}", e.kind()))?;
        handle.write_all(text.as_bytes()).map_err(|e| format!("restore log: {}", e.kind()))?;
    } else {
        let temp = base.join(RESTORE_LOG_DIR).join(format!("{}.tmp", file));
        std::fs::write(&temp, text.as_bytes()).map_err(|e| format!("restore log: {}", e.kind()))?;
        std::fs::rename(&temp, &target).map_err(|e| format!("restore log: {}", e.kind()))?;
    }
    Ok(text.len())
}

/// Appends to or replaces one of the two restore log files under
/// `getExternalFilesDir(DIRECTORY_DOCUMENTS)/risu-e3/` on Android. Compiled for every
/// measurement target so a host `cargo test --features measure` covers the body;
/// registered only on Android. The reply names the command so its string is in the
/// binary for a release-absence scan.
#[cfg(feature = "measure")]
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
#[tauri::command]
pub async fn measure_restore_log_write<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    file: String,
    text: String,
    append: bool,
) -> Result<Value, String> {
    use tauri::Manager;
    let base = app.path().document_dir().map_err(|_| "restore log: no document directory".to_string())?;
    let written = write_restore_log(&base, &file, &text, append)?;
    Ok(serde_json::json!({ "written": written, "command": "measure_restore_log_write" }))
}

#[cfg(all(test, feature = "measure"))]
mod restore_log_tests {
    use super::*;

    fn scratch() -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("risu-e3-{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn the_allowlist_takes_the_two_names_and_nothing_else() {
        let base = std::path::Path::new("base");
        for good in ["restore-timing.jsonl", "restore-profile.json"] {
            assert_eq!(restore_log_target(base, good).unwrap(), base.join("risu-e3").join(good));
        }
        for bad in [
            "",
            "x.json",
            "../restore-timing.jsonl",
            "risu-e3/restore-timing.jsonl",
            "restore-timing.jsonl/..",
            "RESTORE-TIMING.JSONL",
            "restore-timing.jsonl ",
            "restore-timing.jsonl\0",
            "/abs",
            "C:\\x",
            "..\\restore-profile.json",
            "x/restore-profile.json",
            "restore-profile.json.tmp",
        ] {
            assert!(restore_log_target(base, bad).is_err(), "{:?} must be refused", bad);
        }
    }

    #[test]
    fn append_concatenates_and_replace_replaces_inside_the_log_directory_only() {
        let base = scratch();
        write_restore_log(&base, "restore-timing.jsonl", "a\n", true).unwrap();
        write_restore_log(&base, "restore-timing.jsonl", "b\n", true).unwrap();
        let dir = base.join("risu-e3");
        assert_eq!(std::fs::read_to_string(dir.join("restore-timing.jsonl")).unwrap(), "a\nb\n");
        write_restore_log(&base, "restore-profile.json", "one", false).unwrap();
        write_restore_log(&base, "restore-profile.json", "two", false).unwrap();
        assert_eq!(std::fs::read_to_string(dir.join("restore-profile.json")).unwrap(), "two");
        let mut names: Vec<String> = std::fs::read_dir(&dir).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).collect();
        names.sort();
        assert_eq!(names, vec!["restore-profile.json".to_string(), "restore-timing.jsonl".to_string()]);
        let mut top: Vec<String> = std::fs::read_dir(&base).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).collect();
        top.sort();
        assert_eq!(top, vec!["risu-e3".to_string()]);
        std::fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn text_over_one_mebibyte_is_refused_and_writes_nothing() {
        let base = scratch();
        let big = "x".repeat(RESTORE_LOG_MAX_TEXT + 1);
        assert!(write_restore_log(&base, "restore-timing.jsonl", &big, true).is_err());
        assert!(!base.join("risu-e3").exists());
        let edge = "x".repeat(RESTORE_LOG_MAX_TEXT);
        assert_eq!(write_restore_log(&base, "restore-timing.jsonl", &edge, true).unwrap(), RESTORE_LOG_MAX_TEXT);
        std::fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn a_refused_name_creates_no_directory() {
        let base = scratch();
        assert!(write_restore_log(&base, "../evil", "x", true).is_err());
        assert!(!base.join("risu-e3").exists());
        std::fs::remove_dir_all(&base).unwrap();
    }
}

#[cfg(all(test, not(feature = "measure")))]
mod off_tests {
    use super::*;

    #[test]
    fn a_normal_build_records_nothing_and_reports_no_measure_block() {
        assert!(!ENABLED);
        entry_begin();
        assert_eq!(time(Stage::Create, || 7), 7);
        entry_end();
        reset();
        assert!(status().is_none());
    }
}
