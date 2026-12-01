//! Stage timing of the native import copy (#1154, row N1). It exists only in a
//! build made with the `measure` Cargo feature; without the feature every item
//! here is an empty stand-in, the copy runs on `RealOps` and the status carries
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
    use crate::durable_write::{FileOps, RealOps};
    use serde_json::json;
    use std::cell::Cell;
    use std::fs::OpenOptions;
    use std::io::{self, Write};
    use std::path::Path;
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::sync::Mutex;
    use std::time::Instant;

    #[allow(dead_code)]
    pub(crate) const ENABLED: bool = true;
    /// Written files per window row.
    pub(crate) const WINDOW: u64 = 1000;
    /// Window rows the status carries; the page keeps the ones it has not seen.
    const ROWS_IN_STATUS: usize = 8;
    const STAGES: usize = 8;
    const NAMES: [&str; STAGES] = ["sourceRead", "create", "write", "sync", "rename", "dirSync", "other", "wall"];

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

    /// `RealOps` with every step timed. `create_synced` repeats the three calls of
    /// `RealOps::create_synced` one by one so the open, the write and the flush are
    /// timed apart; every other step delegates to `RealOps` unchanged.
    pub(crate) struct MeasuredOps;

    impl FileOps for MeasuredOps {
        fn create_synced(&self, temp: &Path, bytes: &[u8]) -> io::Result<()> {
            let mut file = time(Stage::Create, || OpenOptions::new().write(true).create_new(true).open(temp))?;
            time(Stage::Write, || file.write_all(bytes))?;
            time(Stage::Sync, || file.sync_all())
        }
        fn create_empty(&self, temp: &Path) -> io::Result<()> {
            time(Stage::Create, || RealOps.create_empty(temp))
        }
        fn append(&self, temp: &Path, offset: u64, bytes: &[u8]) -> io::Result<()> {
            time(Stage::Write, || RealOps.append(temp, offset, bytes))
        }
        fn sync_file(&self, path: &Path) -> io::Result<()> {
            time(Stage::Sync, || RealOps.sync_file(path))
        }
        fn rename(&self, from: &Path, to: &Path) -> io::Result<()> {
            time(Stage::Rename, || RealOps.rename(from, to))
        }
        fn sync_dir(&self, dir: &Path) -> io::Result<()> {
            time(Stage::DirSync, || RealOps.sync_dir(dir))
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
        fn create_dir_all(&self, dir: &Path) -> io::Result<()> {
            RealOps.create_dir_all(dir)
        }
        fn is_file(&self, path: &Path) -> io::Result<bool> {
            RealOps.is_file(path)
        }
        fn open_read(&self, path: &Path) -> io::Result<Box<dyn io::Read + Send>> {
            RealOps.open_read(path)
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
            let ops = MeasuredOps;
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
