//! Diagnostic copy probe for the background-copy device rows (#1011 Slice 0). It lives on the diagnostic branch only.
//!
//! One native job copies byte ranges of a fixture file into scratch files in a dedicated copy thread, repeating the
//! pass until a loop count and a minimum duration are both reached, while a sampler thread records progress once a
//! second. The job outlives the page: the copy thread owns the opened source and holds no `AppHandle`, so it never
//! resolves a directory and never calls into the Android UI thread. Everything is refused outside the fixture
//! directory (reads) and `<app data>/diag-1011/<runId>` (writes); nothing here touches a store directory.

use serde::Deserialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::VecDeque;
use std::fs::{self, File, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicU8, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;
use tauri::{AppHandle, Manager};

/// The only directory under the app data directory this module writes to.
pub const DIAG_SUBDIR: &str = "diag-1011";

/// Entries the Android package root holds besides the page's stores: `app_data_dir()` is the package root there.
const ANDROID_PACKAGE_ROOT_ENTRIES: [&str; 8] =
    ["shared_prefs", "databases", "files", "cache", "app_webview", "code_cache", "no_backup", "lib"];

const FIXTURE_SUBDIR: &str = "risu-1011-fixture";
const SAMPLE_SUBDIR: &str = "risu-1011";

const MAX_RANGES: usize = 4096;
const MAX_RANGE_LEN: u64 = 64 * 1024 * 1024;
const MAX_LOOPS: u64 = 100_000;
const MAX_MIN_SECONDS: u64 = 1800;
const SPACE_MARGIN: u64 = 512 * 1024 * 1024;
const CHUNK_BYTES: usize = 1024 * 1024;
const MAX_LOOP_STATS: usize = 4096;
const RING_CAPACITY: usize = 3600;
const SAMPLES_PAGE: usize = 600;
const LOOP_STATS_PAGE: usize = 200;
const LOOP_STATS_DEFAULT: usize = 20;
const MAX_FILE_NAME: usize = 64;

// ---------------------------------------------------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------------------------------------------------

/// A run id names a directory and a sample file, so it is a short lowercase token: `[a-z0-9-]{1,32}`.
pub fn validate_run_id(id: &str) -> Result<(), String> {
    if id.is_empty() || id.len() > 32 {
        return Err("refused-run-id: the run id is 1 to 32 characters".to_string());
    }
    if !id.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-') {
        return Err("refused-run-id: the run id holds a character outside a-z, 0-9 and -".to_string());
    }
    Ok(())
}

fn valid_file_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= MAX_FILE_NAME
        && name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'.' || b == b'_' || b == b'-')
}

/// The canonical path of a source file named by `raw`. The text is refused when it holds a NUL, is not absolute or has
/// a `..` segment (even one that would stay inside). The canonical form (links resolved) must then be a regular file
/// whose parent EQUALS `canon_fixture_dir`, so a link that leads out of the directory is refused and a link that leads
/// to a file inside it is accepted under its real name.
pub fn validate_source_path(raw: &str, canon_fixture_dir: &Path) -> Result<PathBuf, String> {
    if raw.contains('\0') {
        return Err("refused-source: the path holds a NUL".to_string());
    }
    if raw.split(['/', '\\']).any(|segment| segment == "..") {
        return Err("refused-source: the path holds a .. segment".to_string());
    }
    if !Path::new(raw).is_absolute() {
        return Err("refused-source: the path is not absolute".to_string());
    }
    let canon = fs::canonicalize(raw).map_err(|e| format!("refused-source: the path cannot be resolved: {}", e))?;
    if canon.parent() != Some(canon_fixture_dir) {
        return Err("refused-source: the file is not directly inside the fixture directory".to_string());
    }
    let name = canon.file_name().and_then(|n| n.to_str()).unwrap_or("");
    if !valid_file_name(name) {
        return Err("refused-source: the file name is outside the allowed set".to_string());
    }
    let meta = fs::metadata(&canon).map_err(|e| format!("refused-source: {}", e))?;
    if !meta.is_file() {
        return Err("refused-source: the path is not a regular file".to_string());
    }
    Ok(canon)
}

/// A content URI of another app, in exactly the form the export append command accepts.
pub fn validate_source_uri(uri: &str, identifier: &str) -> Result<url::Url, String> {
    crate::export_append::check_target(uri, identifier)
}

#[derive(Debug, Clone, Deserialize)]
pub struct RangeSpec {
    pub offset: u64,
    pub len: u64,
    #[serde(default)]
    pub sha256: Option<String>,
}

#[derive(Debug, Clone)]
pub struct PlannedRange {
    pub offset: u64,
    pub len: u64,
    pub sha256: Option<[u8; 32]>,
}

#[derive(Debug, Clone)]
pub struct Plan {
    pub ranges: Vec<PlannedRange>,
    pub loop_bytes: u64,
}

fn decode_sha256(text: &str) -> Result<[u8; 32], String> {
    if text.len() != 64 {
        return Err("refused-range: a sha256 is 64 hex digits".to_string());
    }
    let mut out = [0u8; 32];
    for (i, pair) in text.as_bytes().chunks(2).enumerate() {
        let hi = (pair[0] as char).to_digit(16);
        let lo = (pair[1] as char).to_digit(16);
        match (hi, lo) {
            (Some(h), Some(l)) => out[i] = (h * 16 + l) as u8,
            _ => return Err("refused-range: a sha256 is 64 hex digits".to_string()),
        }
    }
    Ok(out)
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{:02x}", b)).collect()
}

/// The ranges of one pass, checked against the source size: 1 to 4096 entries, each 1 byte to 64 MiB long, each
/// ending at or before the end of the source.
pub fn plan_ranges(ranges: &[RangeSpec], size: u64) -> Result<Plan, String> {
    if ranges.is_empty() || ranges.len() > MAX_RANGES {
        return Err("refused-range: a pass holds 1 to 4096 ranges".to_string());
    }
    let mut planned = Vec::with_capacity(ranges.len());
    let mut loop_bytes = 0u64;
    for range in ranges {
        if range.len == 0 || range.len > MAX_RANGE_LEN {
            return Err("refused-range: a range is 1 byte to 64 MiB long".to_string());
        }
        let end = range.offset.checked_add(range.len).ok_or_else(|| "refused-range: a range overflows".to_string())?;
        if end > size {
            return Err("refused-range: a range ends past the end of the source".to_string());
        }
        let sha256 = match &range.sha256 {
            Some(text) => Some(decode_sha256(text)?),
            None => None,
        };
        loop_bytes += range.len;
        planned.push(PlannedRange { offset: range.offset, len: range.len, sha256 });
    }
    Ok(Plan { ranges: planned, loop_bytes })
}

/// Whether `free` bytes leave room for one loop plus the safety margin.
pub fn space_ok(free: u64, loop_bytes: u64) -> bool {
    free >= loop_bytes.saturating_add(SPACE_MARGIN)
}

// ---------------------------------------------------------------------------------------------------------------------
// Scratch directories
// ---------------------------------------------------------------------------------------------------------------------

/// Whether `name` collides with anything the app keeps directly under its data directory.
fn reserved_name(name: &str) -> bool {
    crate::store_keys::STORE_DIRECTORIES.contains(&name)
        || crate::store_keys::ROOT_FILES.contains(&name)
        || ANDROID_PACKAGE_ROOT_ENTRIES.contains(&name)
}

/// Creates `path` as a directory when absent and requires the result to be a real directory, not a link.
fn ensure_real_dir(path: &Path) -> Result<(), String> {
    match fs::create_dir(path) {
        Ok(()) => {}
        Err(e) if e.kind() == io::ErrorKind::AlreadyExists => {}
        Err(e) => return Err(format!("create-failed: {}", e)),
    }
    let meta = fs::symlink_metadata(path).map_err(|e| format!("create-failed: {}", e))?;
    let kind = meta.file_type();
    if kind.is_symlink() || !kind.is_dir() {
        return Err("create-failed: a scratch level is not a plain directory".to_string());
    }
    Ok(())
}

/// Removes `path` and everything below it. A link is removed itself, never followed.
pub fn remove_tree(path: &Path) -> io::Result<()> {
    let meta = fs::symlink_metadata(path)?;
    let kind = meta.file_type();
    if kind.is_symlink() {
        return fs::remove_file(path).or_else(|_| fs::remove_dir(path));
    }
    if kind.is_dir() {
        for entry in fs::read_dir(path)? {
            remove_tree(&entry?.path())?;
        }
        return fs::remove_dir(path);
    }
    fs::remove_file(path)
}

/// The scratch location: `<base>/diag-1011/<runId>/loop-<n>`, with `base` the canonical app data directory.
#[derive(Debug, Clone)]
pub struct ScratchDirs {
    base: PathBuf,
}

impl ScratchDirs {
    pub fn new(base: &Path) -> Result<ScratchDirs, String> {
        if !base.is_absolute() {
            return Err("the scratch base is not absolute".to_string());
        }
        if reserved_name(DIAG_SUBDIR) {
            return Err("the scratch directory name collides with an app entry".to_string());
        }
        Ok(ScratchDirs { base: base.to_path_buf() })
    }

    pub fn diag_root(&self) -> PathBuf {
        self.base.join(DIAG_SUBDIR)
    }

    pub fn run_dir(&self, run_id: &str) -> PathBuf {
        self.diag_root().join(run_id)
    }

    /// Creates `diag-1011` and the run directory one level at a time, each checked as a plain directory, and removes
    /// the loop directories an earlier run with the same id left.
    pub fn prepare_run_dir(&self, run_id: &str) -> Result<PathBuf, String> {
        validate_run_id(run_id)?;
        ensure_real_dir(&self.diag_root())?;
        let run = self.run_dir(run_id);
        ensure_real_dir(&run)?;
        for entry in fs::read_dir(&run).map_err(|e| format!("create-failed: {}", e))? {
            let entry = entry.map_err(|e| format!("create-failed: {}", e))?;
            if entry.file_name().to_string_lossy().starts_with("loop-") {
                remove_tree(&entry.path()).map_err(|e| format!("delete-failed: {}", e))?;
            }
        }
        Ok(run)
    }
}

/// Removes `<base>/diag-1011` (or one run below it) after re-checking that the target is a plain directory that
/// resolves inside the scratch root. Returns whether anything was removed.
pub fn cleanup_scratch(dirs: &ScratchDirs, run_id: Option<&str>) -> Result<bool, String> {
    let target = match run_id {
        Some(id) => {
            validate_run_id(id)?;
            dirs.run_dir(id)
        }
        None => dirs.diag_root(),
    };
    let meta = match fs::symlink_metadata(&target) {
        Ok(meta) => meta,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(false),
        Err(e) => return Err(format!("cleanup-failed: {}", e)),
    };
    let kind = meta.file_type();
    if kind.is_symlink() || !kind.is_dir() {
        return Err("cleanup-refused: the scratch target is not a plain directory".to_string());
    }
    let canon = fs::canonicalize(&target).map_err(|e| format!("cleanup-failed: {}", e))?;
    if !canon.starts_with(dirs.diag_root()) {
        return Err("cleanup-refused: the scratch target resolves outside the scratch root".to_string());
    }
    remove_tree(&target).map_err(|e| format!("cleanup-failed: {}", e))?;
    Ok(true)
}

// ---------------------------------------------------------------------------------------------------------------------
// Clock, sources
// ---------------------------------------------------------------------------------------------------------------------

/// Time sources. `boot_ms` keeps counting while the CPU is suspended and `mono_ms` does not, so their difference is
/// the time the device slept.
pub trait Clock: Send + Sync {
    fn wall_ms(&self) -> u64;
    fn mono_ms(&self) -> u64;
    fn boot_ms(&self) -> Option<u64>;
}

pub struct SystemClock {
    #[cfg(not(unix))]
    origin: std::time::Instant,
}

impl SystemClock {
    pub fn new() -> SystemClock {
        SystemClock {
            #[cfg(not(unix))]
            origin: std::time::Instant::now(),
        }
    }
}

#[cfg(unix)]
fn clock_ms(id: libc::clockid_t) -> Option<u64> {
    // SAFETY: `ts` is a writable timespec and `clock_gettime` only writes through the pointer.
    let mut ts: libc::timespec = unsafe { std::mem::zeroed() };
    let rc = unsafe { libc::clock_gettime(id, &mut ts) };
    if rc != 0 {
        return None;
    }
    Some((ts.tv_sec as u64) * 1000 + (ts.tv_nsec as u64) / 1_000_000)
}

impl Clock for SystemClock {
    fn wall_ms(&self) -> u64 {
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0)
    }

    #[cfg(unix)]
    fn mono_ms(&self) -> u64 {
        clock_ms(libc::CLOCK_MONOTONIC).unwrap_or(0)
    }

    #[cfg(not(unix))]
    fn mono_ms(&self) -> u64 {
        self.origin.elapsed().as_millis() as u64
    }

    #[cfg(any(target_os = "linux", target_os = "android"))]
    fn boot_ms(&self) -> Option<u64> {
        clock_ms(libc::CLOCK_BOOTTIME)
    }

    #[cfg(not(any(target_os = "linux", target_os = "android")))]
    fn boot_ms(&self) -> Option<u64> {
        None
    }
}

/// A read-only byte source the copy thread owns for the whole job.
pub trait RangeSource: Send {
    fn size(&self) -> u64;
    fn read_exact_at(&mut self, offset: u64, buf: &mut [u8]) -> io::Result<()>;
    /// Asks the system to drop the source's cached pages so the next loop reads cold. Best effort.
    fn drop_cache(&mut self) {}
}

pub struct FileSource {
    file: File,
    size: u64,
}

impl FileSource {
    pub fn new(file: File) -> io::Result<FileSource> {
        let meta = file.metadata()?;
        if !meta.is_file() {
            return Err(io::Error::new(io::ErrorKind::Other, "source-changed: the opened source is not a file"));
        }
        Ok(FileSource { size: meta.len(), file })
    }
}

impl RangeSource for FileSource {
    fn size(&self) -> u64 {
        self.size
    }

    #[cfg(unix)]
    fn read_exact_at(&mut self, offset: u64, buf: &mut [u8]) -> io::Result<()> {
        std::os::unix::fs::FileExt::read_exact_at(&self.file, buf, offset)
    }

    #[cfg(windows)]
    fn read_exact_at(&mut self, offset: u64, buf: &mut [u8]) -> io::Result<()> {
        let mut done = 0usize;
        while done < buf.len() {
            let n = std::os::windows::fs::FileExt::seek_read(&self.file, &mut buf[done..], offset + done as u64)?;
            if n == 0 {
                return Err(io::Error::from(io::ErrorKind::UnexpectedEof));
            }
            done += n;
        }
        Ok(())
    }

    #[cfg(any(target_os = "linux", target_os = "android"))]
    fn drop_cache(&mut self) {
        use std::os::unix::io::AsRawFd;
        // SAFETY: the descriptor is open for as long as `self.file` lives; the call only advises the kernel.
        unsafe {
            libc::posix_fadvise(self.file.as_raw_fd(), 0, 0, libc::POSIX_FADV_DONTNEED);
        }
    }
}

/// Opens the validated canonical path once. `before` is a non-following stat of that path taken just ahead of the
/// open and must be a regular file, so a link swapped in after validation is refused. On unix the opened descriptor
/// must then carry the same device and inode as `before`; a mismatch is `source-changed`. The identity is compared
/// against this stat, not against one returned by the validation itself.
pub fn open_path_source(canon: &Path) -> Result<FileSource, String> {
    let before = fs::symlink_metadata(canon).map_err(|e| format!("open-failed: {}", e))?;
    if !before.file_type().is_file() {
        return Err("source-changed: the validated path is no longer a regular file".to_string());
    }
    let file = File::open(canon).map_err(|e| format!("open-failed: {}", e))?;
    let after = file.metadata().map_err(|e| format!("open-failed: {}", e))?;
    if !after.is_file() {
        return Err("source-changed: the opened source is not a regular file".to_string());
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        if before.dev() != after.dev() || before.ino() != after.ino() {
            return Err("source-changed: the opened file is not the validated file".to_string());
        }
    }
    #[cfg(not(unix))]
    let _ = before;
    FileSource::new(file).map_err(|e| e.to_string())
}

/// Free bytes under `dir`; the host without the call reports `unsupported-host`.
pub fn production_free(dir: &Path) -> Result<u64, String> {
    #[cfg(unix)]
    {
        crate::free_space::available_bytes(dir)
    }
    #[cfg(not(unix))]
    {
        let _ = dir;
        Err("unsupported-host".to_string())
    }
}

// ---------------------------------------------------------------------------------------------------------------------
// Job state
// ---------------------------------------------------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum JobState {
    Idle = 0,
    Running = 1,
    Done = 2,
    Failed = 3,
    Cancelled = 4,
}

impl JobState {
    fn from_u8(v: u8) -> JobState {
        match v {
            1 => JobState::Running,
            2 => JobState::Done,
            3 => JobState::Failed,
            4 => JobState::Cancelled,
            _ => JobState::Idle,
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            JobState::Idle => "idle",
            JobState::Running => "running",
            JobState::Done => "done",
            JobState::Failed => "failed",
            JobState::Cancelled => "cancelled",
        }
    }
}

#[derive(Debug, Clone)]
pub struct LoopStat {
    pub loop_no: u64,
    pub start_wall_ms: u64,
    pub end_wall_ms: u64,
    pub copy_ms: u64,
    pub delete_ms: u64,
    pub bytes: u64,
    pub files: u64,
}

impl LoopStat {
    fn to_json(&self) -> Value {
        let mean_ms = if self.files == 0 { 0.0 } else { self.copy_ms as f64 / self.files as f64 };
        json!({
            "files": self.files,
            "meanMsPerFile": mean_ms,
            "loop": self.loop_no,
            "startWallMs": self.start_wall_ms,
            "endWallMs": self.end_wall_ms,
            "copyMs": self.copy_ms,
            "deleteMs": self.delete_ms,
            "bytes": self.bytes,
        })
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct VerifyReport {
    pub checked: usize,
    pub mismatches: Vec<usize>,
}

impl VerifyReport {
    pub fn ok(&self) -> bool {
        self.mismatches.is_empty()
    }

    fn to_json(&self) -> Value {
        json!({ "checked": self.checked, "ok": self.ok(), "mismatches": self.mismatches })
    }
}

/// The newest samples, oldest dropped first; `seq` rises by one per push and never repeats.
pub struct SampleRing {
    entries: VecDeque<(u64, Value)>,
    next_seq: u64,
}

impl SampleRing {
    pub fn new() -> SampleRing {
        SampleRing { entries: VecDeque::new(), next_seq: 1 }
    }

    pub fn push(&mut self, mut line: Value) -> u64 {
        let seq = self.next_seq;
        self.next_seq += 1;
        if let Some(object) = line.as_object_mut() {
            object.insert("seq".to_string(), json!(seq));
        }
        if self.entries.len() >= RING_CAPACITY {
            self.entries.pop_front();
        }
        self.entries.push_back((seq, line));
        seq
    }

    pub fn len(&self) -> usize {
        self.entries.len()
    }

    pub fn oldest_seq(&self) -> Option<u64> {
        self.entries.front().map(|(seq, _)| *seq)
    }

    /// Up to `SAMPLES_PAGE` entries whose seq is above `since_seq`.
    pub fn since(&self, since_seq: u64) -> Vec<Value> {
        self.entries.iter().filter(|(seq, _)| *seq > since_seq).take(SAMPLES_PAGE).map(|(_, v)| v.clone()).collect()
    }
}

/// Everything the copy thread, the sampler and the status command share for one job.
pub struct JobShared {
    pub run_id: String,
    clock: Arc<dyn Clock>,
    state: AtomicU8,
    pub cancel: AtomicBool,
    finished: AtomicBool,
    loop_no: AtomicU64,
    loops_done: AtomicU64,
    ranges_done: AtomicU64,
    files: AtomicU64,
    bytes: AtomicU64,
    copy_ms: AtomicU64,
    last_progress_wall_ms: AtomicU64,
    error: Mutex<Option<String>>,
    loop_stats: Mutex<Vec<LoopStat>>,
    verify: Mutex<Option<VerifyReport>>,
    pass_mismatches: Mutex<Vec<usize>>,
    ring: Mutex<SampleRing>,
    sink: Mutex<Option<File>>,
    started_wall_ms: u64,
    started_mono_ms: u64,
    started_boot_ms: Option<u64>,
}

impl JobShared {
    pub fn new(run_id: &str, clock: Arc<dyn Clock>, sink: Option<File>) -> JobShared {
        let started_wall_ms = clock.wall_ms();
        let started_mono_ms = clock.mono_ms();
        let started_boot_ms = clock.boot_ms();
        JobShared {
            run_id: run_id.to_string(),
            clock,
            state: AtomicU8::new(JobState::Idle as u8),
            cancel: AtomicBool::new(false),
            finished: AtomicBool::new(false),
            loop_no: AtomicU64::new(0),
            loops_done: AtomicU64::new(0),
            ranges_done: AtomicU64::new(0),
            files: AtomicU64::new(0),
            bytes: AtomicU64::new(0),
            copy_ms: AtomicU64::new(0),
            last_progress_wall_ms: AtomicU64::new(started_wall_ms),
            error: Mutex::new(None),
            loop_stats: Mutex::new(Vec::new()),
            verify: Mutex::new(None),
            pass_mismatches: Mutex::new(Vec::new()),
            ring: Mutex::new(SampleRing::new()),
            sink: Mutex::new(sink),
            started_wall_ms,
            started_mono_ms,
            started_boot_ms,
        }
    }

    pub fn state(&self) -> JobState {
        JobState::from_u8(self.state.load(Ordering::SeqCst))
    }

    fn set_state(&self, state: JobState) {
        self.state.store(state as u8, Ordering::SeqCst);
    }

    pub fn error(&self) -> Option<String> {
        self.error.lock().unwrap_or_else(|e| e.into_inner()).clone()
    }

    pub fn ranges_done(&self) -> u64 {
        self.ranges_done.load(Ordering::SeqCst)
    }

    pub fn files(&self) -> u64 {
        self.files.load(Ordering::SeqCst)
    }

    pub fn bytes(&self) -> u64 {
        self.bytes.load(Ordering::SeqCst)
    }

    pub fn loops_done(&self) -> u64 {
        self.loops_done.load(Ordering::SeqCst)
    }

    pub fn last_progress_wall_ms(&self) -> u64 {
        self.last_progress_wall_ms.load(Ordering::SeqCst)
    }

    pub fn loop_stats(&self) -> Vec<LoopStat> {
        self.loop_stats.lock().unwrap_or_else(|e| e.into_inner()).clone()
    }

    pub fn verify_report(&self) -> Option<VerifyReport> {
        self.verify.lock().unwrap_or_else(|e| e.into_inner()).clone()
    }

    pub fn pass_mismatches(&self) -> Vec<usize> {
        self.pass_mismatches.lock().unwrap_or_else(|e| e.into_inner()).clone()
    }

    pub fn is_finished(&self) -> bool {
        self.finished.load(Ordering::SeqCst)
    }

    fn cancelled(&self) -> bool {
        self.cancel.load(Ordering::SeqCst)
    }

    /// Records that work advanced now; the status and sample lines expose the latest value.
    fn tick(&self) {
        self.last_progress_wall_ms.store(self.clock.wall_ms(), Ordering::SeqCst);
    }

    fn fail(&self, message: &str) {
        *self.error.lock().unwrap_or_else(|e| e.into_inner()) = Some(message.to_string());
        self.set_state(JobState::Failed);
    }

    fn push_loop_stat(&self, stat: LoopStat) {
        let mut stats = self.loop_stats.lock().unwrap_or_else(|e| e.into_inner());
        if stats.len() < MAX_LOOP_STATS {
            stats.push(stat);
        }
    }

    fn append_line(&self, line: &Value) {
        let mut sink = self.sink.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(file) = sink.as_mut() {
            let mut text = line.to_string();
            text.push('\n');
            let _ = file.write_all(text.as_bytes());
        }
    }

    /// One 1 Hz sample: pushed into the ring and appended to the JSONL file.
    pub fn emit_sample(&self) {
        let boot = self.clock.boot_ms();
        let mut line = json!({
            "kind": "sample",
            "wallMs": self.clock.wall_ms(),
            "monoMs": self.clock.mono_ms(),
            "bootMs": boot,
            "loop": self.loop_no.load(Ordering::SeqCst),
            "rangesDone": self.ranges_done(),
            "files": self.files(),
            "bytes": self.bytes(),
            "lastProgressWallMs": self.last_progress_wall_ms(),
            "state": self.state().as_str(),
        });
        let seq = self.ring.lock().unwrap_or_else(|e| e.into_inner()).push(line.clone());
        if let Some(object) = line.as_object_mut() {
            object.insert("seq".to_string(), json!(seq));
        }
        self.append_line(&line);
    }

    fn emit_loop_line(&self, stat: &LoopStat) {
        let mut line = stat.to_json();
        if let Some(object) = line.as_object_mut() {
            object.insert("kind".to_string(), json!("loop"));
        }
        self.append_line(&line);
    }

    pub fn samples_since(&self, since_seq: u64) -> Vec<Value> {
        self.ring.lock().unwrap_or_else(|e| e.into_inner()).since(since_seq)
    }

    pub fn status_json(&self, since_loop: Option<u64>) -> Value {
        let wall = self.clock.wall_ms();
        let mono = self.clock.mono_ms();
        let boot = self.clock.boot_ms();
        let elapsed_mono = mono.saturating_sub(self.started_mono_ms);
        let elapsed_boot = match (boot, self.started_boot_ms) {
            (Some(now), Some(start)) => Some(now.saturating_sub(start)),
            _ => None,
        };
        let suspended = elapsed_boot.map(|b| b.saturating_sub(elapsed_mono));
        let stats = self.loop_stats();
        let page: Vec<Value> = match since_loop {
            Some(since) => stats.iter().filter(|s| s.loop_no > since).take(LOOP_STATS_PAGE).map(LoopStat::to_json).collect(),
            None => {
                let skip = stats.len().saturating_sub(LOOP_STATS_DEFAULT);
                stats.iter().skip(skip).map(LoopStat::to_json).collect()
            }
        };
        json!({
            "runId": self.run_id,
            "state": self.state().as_str(),
            "error": self.error(),
            "loop": self.loop_no.load(Ordering::SeqCst),
            "loopsDone": self.loops_done(),
            "rangesDone": self.ranges_done(),
            "files": self.files(),
            "bytes": self.bytes(),
            "copyMs": self.copy_ms.load(Ordering::SeqCst),
            "lastProgressWallMs": self.last_progress_wall_ms(),
            "elapsedWallMs": wall.saturating_sub(self.started_wall_ms),
            "elapsedMonoMs": elapsed_mono,
            "elapsedBootMs": elapsed_boot,
            "suspendedMs": suspended,
            "loopStats": page,
            "verify": self.verify_report().map(|v| v.to_json()),
            "passMismatches": self.pass_mismatches(),
        })
    }
}

// ---------------------------------------------------------------------------------------------------------------------
// The copy loop
// ---------------------------------------------------------------------------------------------------------------------

#[derive(Debug, Clone)]
pub struct JobOpts {
    pub loops: u64,
    pub min_seconds: u64,
    pub hash_on_pass: bool,
    pub sync_each_file: bool,
    /// Write `risu-write-<index>.tmp`, `sync_all`, then rename to the final name (the import's write shape).
    pub temp_rename: bool,
}

fn range_file_name(index: usize) -> String {
    format!("r{:04}.bin", index)
}

fn temp_file_name(index: usize) -> String {
    format!("risu-write-{:04}.tmp", index)
}

fn loop_dir_name(n: u64) -> String {
    format!("loop-{}", n)
}

/// Deletes one finished loop's directory file by file, ticking after every removal so a long delete is not read as a
/// stall.
fn delete_loop_dir(dir: &Path, shared: &JobShared) -> io::Result<()> {
    for entry in fs::read_dir(dir)? {
        let path = entry?.path();
        remove_tree(&path)?;
        shared.tick();
    }
    fs::remove_dir(dir)?;
    shared.tick();
    Ok(())
}

fn copy_one_range<S: RangeSource>(
    source: &mut S,
    range: &PlannedRange,
    index: usize,
    loop_dir: &Path,
    opts: &JobOpts,
    buf: &mut [u8],
    shared: &JobShared,
) -> Result<(), String> {
    let final_path = loop_dir.join(range_file_name(index));
    let path = if opts.temp_rename { loop_dir.join(temp_file_name(index)) } else { final_path.clone() };
    let mut out = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&path)
        .map_err(|e| format!("create-failed: {}", e))?;
    let mut hasher = if opts.hash_on_pass { Some(Sha256::new()) } else { None };
    let mut done = 0u64;
    while done < range.len {
        if shared.cancelled() {
            return Ok(());
        }
        let n = std::cmp::min(buf.len() as u64, range.len - done) as usize;
        source.read_exact_at(range.offset + done, &mut buf[..n]).map_err(|e| format!("read-failed: {}", e))?;
        if let Some(h) = hasher.as_mut() {
            h.update(&buf[..n]);
        }
        out.write_all(&buf[..n]).map_err(|e| format!("write-failed: {}", e))?;
        shared.tick();
        shared.bytes.fetch_add(n as u64, Ordering::SeqCst);
        done += n as u64;
    }
    if opts.sync_each_file || opts.temp_rename {
        out.sync_all().map_err(|e| format!("sync-failed: {}", e))?;
        shared.tick();
    }
    if opts.temp_rename {
        drop(out);
        fs::rename(&path, &final_path).map_err(|e| format!("rename-failed: {}", e))?;
        shared.tick();
    }
    if let (Some(h), Some(expected)) = (hasher, range.sha256) {
        let actual: [u8; 32] = h.finalize().into();
        if actual != expected {
            shared.pass_mismatches.lock().unwrap_or_else(|e| e.into_inner()).push(index);
        }
    }
    shared.files.fetch_add(1, Ordering::SeqCst);
    shared.ranges_done.fetch_add(1, Ordering::SeqCst);
    Ok(())
}

/// Runs the whole job on the calling thread. Per loop: delete the previous loop's directory (so at most one exists),
/// check the free space, create `loop-<n>`, copy every range, then drop the source's cache. Ends `Done` when both the
/// loop count and the minimum duration are reached, `Cancelled` on the cancel flag, `Failed` on any error. Returns the
/// number of the loop directory that remains on disk, if any.
pub fn run_job<S: RangeSource>(
    source: &mut S,
    plan: &Plan,
    dirs: &ScratchDirs,
    opts: &JobOpts,
    clock: &dyn Clock,
    free_bytes: &dyn Fn() -> Result<u64, String>,
    shared: &JobShared,
) -> Option<u64> {
    let run_dir = dirs.run_dir(&shared.run_id);
    let started_mono = clock.mono_ms();
    let mut buf = vec![0u8; CHUNK_BYTES];
    let mut remaining_dir: Option<u64> = None;
    let mut loops_done = 0u64;
    shared.set_state(JobState::Running);
    shared.tick();
    loop {
        if shared.cancelled() {
            shared.set_state(JobState::Cancelled);
            return remaining_dir;
        }
        let n = loops_done + 1;
        shared.loop_no.store(n, Ordering::SeqCst);
        let start_wall = clock.wall_ms();
        let mut delete_ms = 0u64;
        if let Some(previous) = remaining_dir.take() {
            let t0 = clock.mono_ms();
            if let Err(e) = delete_loop_dir(&run_dir.join(loop_dir_name(previous)), shared) {
                shared.fail(&format!("delete-failed: {}", e));
                return None;
            }
            delete_ms = clock.mono_ms().saturating_sub(t0);
        }
        match free_bytes() {
            Ok(free) if space_ok(free, plan.loop_bytes) => {}
            Ok(_) => {
                shared.fail("low-space");
                return None;
            }
            Err(e) => {
                shared.fail(&e);
                return None;
            }
        }
        let loop_dir = run_dir.join(loop_dir_name(n));
        if let Err(e) = fs::create_dir(&loop_dir) {
            shared.fail(&format!("create-failed: {}", e));
            return None;
        }
        remaining_dir = Some(n);
        let copy_start = clock.mono_ms();
        let bytes_before = shared.bytes();
        let files_before = shared.files();
        for (index, range) in plan.ranges.iter().enumerate() {
            if shared.cancelled() {
                shared.set_state(JobState::Cancelled);
                return remaining_dir;
            }
            if let Err(e) = copy_one_range(source, range, index, &loop_dir, opts, &mut buf, shared) {
                shared.fail(&e);
                return remaining_dir;
            }
            if shared.cancelled() {
                shared.set_state(JobState::Cancelled);
                return remaining_dir;
            }
        }
        source.drop_cache();
        let copy_ms = clock.mono_ms().saturating_sub(copy_start);
        shared.copy_ms.fetch_add(copy_ms, Ordering::SeqCst);
        loops_done += 1;
        shared.loops_done.store(loops_done, Ordering::SeqCst);
        let stat = LoopStat {
            loop_no: n,
            start_wall_ms: start_wall,
            end_wall_ms: clock.wall_ms(),
            copy_ms,
            delete_ms,
            bytes: shared.bytes() - bytes_before,
            files: shared.files() - files_before,
        };
        shared.emit_loop_line(&stat);
        shared.push_loop_stat(stat);
        let elapsed_ms = clock.mono_ms().saturating_sub(started_mono);
        if loops_done >= opts.loops && elapsed_ms >= opts.min_seconds.saturating_mul(1000) {
            shared.set_state(JobState::Done);
            return remaining_dir;
        }
    }
}

/// Re-reads the outputs of one loop directory and compares each range's sha256 with the plan's. A range without a
/// planned hash is not checked; a missing or unreadable output is a mismatch.
pub fn verify_loop(loop_dir: &Path, plan: &Plan) -> VerifyReport {
    let mut checked = 0usize;
    let mut mismatches = Vec::new();
    for (index, range) in plan.ranges.iter().enumerate() {
        let Some(expected) = range.sha256 else { continue };
        checked += 1;
        let matches = match fs::read(loop_dir.join(range_file_name(index))) {
            Ok(bytes) => {
                let actual: [u8; 32] = Sha256::digest(&bytes).into();
                actual == expected
            }
            Err(_) => false,
        };
        if !matches {
            mismatches.push(index);
        }
    }
    VerifyReport { checked, mismatches }
}

// ---------------------------------------------------------------------------------------------------------------------
// Probe: claim, launch, status
// ---------------------------------------------------------------------------------------------------------------------

/// The directories resolved once per process.
#[derive(Debug, Clone)]
pub struct ResolvedDirs {
    pub data_dir_raw: PathBuf,
    pub data_dir: PathBuf,
    pub ext_cache_dir: PathBuf,
    pub fixture_dir: PathBuf,
    pub sample_dir: PathBuf,
    pub scratch: ScratchDirs,
}

impl ResolvedDirs {
    pub fn build(data_raw: &Path, ext_cache_raw: &Path) -> Result<ResolvedDirs, String> {
        let data_dir = fs::canonicalize(data_raw).map_err(|e| format!("resolve-failed: {}", e))?;
        let ext_cache_dir = fs::canonicalize(ext_cache_raw).map_err(|e| format!("resolve-failed: {}", e))?;
        let fixture_raw = ext_cache_dir.join(FIXTURE_SUBDIR);
        let sample_raw = ext_cache_dir.join(SAMPLE_SUBDIR);
        fs::create_dir_all(&fixture_raw).map_err(|e| format!("resolve-failed: {}", e))?;
        fs::create_dir_all(&sample_raw).map_err(|e| format!("resolve-failed: {}", e))?;
        let fixture_dir = fs::canonicalize(&fixture_raw).map_err(|e| format!("resolve-failed: {}", e))?;
        let sample_dir = fs::canonicalize(&sample_raw).map_err(|e| format!("resolve-failed: {}", e))?;
        let scratch = ScratchDirs::new(&data_dir)?;
        Ok(ResolvedDirs { data_dir_raw: data_raw.to_path_buf(), data_dir, ext_cache_dir, fixture_dir, sample_dir, scratch })
    }
}

/// The claim on the single job slot. It is released when dropped, so a failed start and a finished or panicked copy
/// thread both free the slot.
pub struct Claim {
    busy: Arc<AtomicBool>,
}

impl Drop for Claim {
    fn drop(&mut self) {
        self.busy.store(false, Ordering::SeqCst);
    }
}

/// What a launch needs besides the source and the directories.
#[derive(Debug, Clone)]
pub struct LaunchParams {
    pub run_id: String,
    pub ranges: Vec<RangeSpec>,
    pub loops: u64,
    pub min_seconds: u64,
    pub hash_on_pass: bool,
    pub verify_last: bool,
    pub sync_each_file: bool,
    pub temp_rename: bool,
}

pub type FreeFn = Arc<dyn Fn() -> Result<u64, String> + Send + Sync>;

pub struct Probe {
    busy: Arc<AtomicBool>,
    job: Mutex<Option<Arc<JobShared>>>,
    dirs: OnceLock<ResolvedDirs>,
}

impl Probe {
    pub fn new() -> Probe {
        Probe { busy: Arc::new(AtomicBool::new(false)), job: Mutex::new(None), dirs: OnceLock::new() }
    }

    /// Takes the one job slot, or answers `busy`.
    pub fn claim(&self) -> Result<Claim, String> {
        if self.busy.compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst).is_err() {
            return Err("busy: a job is already running".to_string());
        }
        Ok(Claim { busy: self.busy.clone() })
    }

    pub fn is_busy(&self) -> bool {
        self.busy.load(Ordering::SeqCst)
    }

    /// The resolved directories. `resolver` runs at most once per process, however many jobs start.
    pub fn dirs(&self, resolver: impl FnOnce() -> Result<ResolvedDirs, String>) -> Result<&ResolvedDirs, String> {
        if let Some(dirs) = self.dirs.get() {
            return Ok(dirs);
        }
        let resolved = resolver()?;
        let _ = self.dirs.set(resolved);
        self.dirs.get().ok_or_else(|| "resolve-failed".to_string())
    }

    pub fn current(&self) -> Option<Arc<JobShared>> {
        self.job.lock().unwrap_or_else(|e| e.into_inner()).clone()
    }

    /// Validates the options and the plan, checks the space, creates the run directory and starts the copy and sampler
    /// threads. The claim is consumed: any refusal releases it, a started job releases it when the copy thread ends.
    pub fn launch<S: RangeSource + 'static>(
        &self,
        claim: Claim,
        mut source: S,
        params: &LaunchParams,
        dirs: &ScratchDirs,
        sample_dir: Option<&Path>,
        clock: Arc<dyn Clock>,
        free_bytes: FreeFn,
    ) -> Result<Arc<JobShared>, String> {
        validate_run_id(&params.run_id)?;
        if params.loops == 0 || params.loops > MAX_LOOPS {
            return Err("refused-options: loops is 1 to 100000".to_string());
        }
        if params.min_seconds > MAX_MIN_SECONDS {
            return Err("refused-options: minSeconds is at most 1800".to_string());
        }
        let plan = plan_ranges(&params.ranges, source.size())?;
        let free = free_bytes()?;
        if !space_ok(free, plan.loop_bytes) {
            return Err("low-space: the free space does not hold one loop plus the margin".to_string());
        }
        let sink = match sample_dir {
            Some(dir) => Some(
                OpenOptions::new()
                    .create(true)
                    .append(true)
                    .open(dir.join(format!("samples-{}.jsonl", params.run_id)))
                    .map_err(|e| format!("create-failed: {}", e))?,
            ),
            None => None,
        };
        dirs.prepare_run_dir(&params.run_id)?;
        let shared = Arc::new(JobShared::new(&params.run_id, clock.clone(), sink));
        let opts = JobOpts {
            loops: params.loops,
            min_seconds: params.min_seconds,
            hash_on_pass: params.hash_on_pass,
            sync_each_file: params.sync_each_file,
            temp_rename: params.temp_rename,
        };
        let verify_last = params.verify_last;
        let copy_shared = shared.clone();
        let copy_dirs = dirs.clone();
        let copy_clock = clock.clone();
        let previous_job =
            self.job.lock().unwrap_or_else(|e| e.into_inner()).replace(shared.clone());
        let spawned = std::thread::Builder::new().name("risu-diag1011-copy".into()).spawn(move || {
            // Dropped last, after the final state and sample are published.
            let _claim = claim;
            let remaining =
                run_job(&mut source, &plan, &copy_dirs, &opts, copy_clock.as_ref(), &*free_bytes, &copy_shared);
            if verify_last && copy_shared.state() == JobState::Done {
                if let Some(n) = remaining {
                    let loop_dir = copy_dirs.run_dir(&copy_shared.run_id).join(loop_dir_name(n));
                    *copy_shared.verify.lock().unwrap_or_else(|e| e.into_inner()) = Some(verify_loop(&loop_dir, &plan));
                }
            }
            copy_shared.emit_sample();
            copy_shared.finished.store(true, Ordering::SeqCst);
        });
        if let Err(e) = spawned {
            *self.job.lock().unwrap_or_else(|e| e.into_inner()) = previous_job;
            return Err(format!("thread-failed: {}", e));
        }
        let sampler_shared = shared.clone();
        let _ = std::thread::Builder::new().name("risu-diag1011-sample".into()).spawn(move || {
            while !sampler_shared.is_finished() {
                sampler_shared.emit_sample();
                for _ in 0..10 {
                    if sampler_shared.is_finished() {
                        return;
                    }
                    std::thread::sleep(Duration::from_millis(100));
                }
            }
        });
        Ok(shared)
    }

    pub fn cancel(&self) -> Value {
        match self.current() {
            Some(job) => {
                job.cancel.store(true, Ordering::SeqCst);
                json!({ "runId": job.run_id, "state": job.state().as_str() })
            }
            None => json!({ "state": "idle" }),
        }
    }

    pub fn status(&self, since_loop: Option<u64>) -> Value {
        match self.current() {
            Some(job) => {
                let mut value = job.status_json(since_loop);
                if let Some(object) = value.as_object_mut() {
                    object.insert("busy".to_string(), json!(self.is_busy()));
                }
                value
            }
            None => json!({ "state": "idle", "busy": self.is_busy() }),
        }
    }

    pub fn samples(&self, since_seq: u64) -> Value {
        match self.current() {
            Some(job) => json!({ "runId": job.run_id, "samples": job.samples_since(since_seq) }),
            None => json!({ "samples": [] }),
        }
    }

    /// Cleanup refuses while a job holds the slot.
    pub fn cleanup(&self, dirs: &ResolvedDirs, run_id: Option<&str>) -> Result<Value, String> {
        let _claim = self.claim()?;
        let removed = cleanup_scratch(&dirs.scratch, run_id)?;
        let mut samples_removed = 0u64;
        if run_id.is_none() {
            if let Ok(entries) = fs::read_dir(&dirs.sample_dir) {
                for entry in entries.flatten() {
                    let name = entry.file_name().to_string_lossy().to_string();
                    if name.starts_with("samples-") && name.ends_with(".jsonl") && fs::remove_file(entry.path()).is_ok() {
                        samples_removed += 1;
                    }
                }
            }
        }
        Ok(json!({ "removed": removed, "samplesRemoved": samples_removed }))
    }
}

// ---------------------------------------------------------------------------------------------------------------------
// Tauri commands
// ---------------------------------------------------------------------------------------------------------------------

/// Resolves both directories in one call on the calling (blocking) thread: each lookup hops to the Android UI thread.
fn resolve_dirs(app: &AppHandle) -> Result<ResolvedDirs, String> {
    let data = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let ext = app.path().cache_dir().map_err(|e| e.to_string())?;
    ResolvedDirs::build(&data, &ext)
}

fn path_text(path: &Path) -> String {
    path.to_string_lossy().to_string()
}

/// Runs `work` against the managed probe on a blocking worker thread: a synchronous command would run on the main
/// thread, where a directory lookup that waits for the UI thread would deadlock.
async fn run_blocking<T, F>(app: &AppHandle, work: F) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce(&Probe) -> Result<T, String> + Send + 'static,
{
    let handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let state = handle.state::<Probe>();
        work(state.inner())
    })
    .await
    .map_err(|e| format!("the diagnostic task failed: {}", e))?
}

#[tauri::command]
pub async fn diag1011_prepare(app: AppHandle) -> Result<Value, String> {
    let task_app = app.clone();
    run_blocking(&app, move |probe| {
        let dirs = probe.dirs(|| resolve_dirs(&task_app))?;
        let free = production_free(&dirs.data_dir).ok();
        Ok(json!({
            "dataDir": path_text(&dirs.data_dir_raw),
            "dataDirCanonical": path_text(&dirs.data_dir),
            "extCacheDir": path_text(&dirs.ext_cache_dir),
            "fixtureDir": path_text(&dirs.fixture_dir),
            "sampleDir": path_text(&dirs.sample_dir),
            "freeBytes": free,
        }))
    })
    .await
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceArg {
    #[serde(default)]
    pub path: Option<String>,
    #[serde(default)]
    pub uri: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StartArgs {
    pub source: SourceArg,
    pub ranges: Vec<RangeSpec>,
    pub loops: u64,
    pub min_seconds: u64,
    pub run_id: String,
    #[serde(default)]
    pub hash_on_pass: bool,
    #[serde(default)]
    pub verify_last: bool,
    #[serde(default = "default_true")]
    pub sync_each_file: bool,
    #[serde(default)]
    pub temp_rename: bool,
}

fn default_true() -> bool {
    true
}

/// Starts the job. The source is opened once here, on the blocking worker: a content URI opens through the file-system
/// plugin, which waits for the UI thread, so the copy thread never has to.
#[tauri::command]
pub async fn diag1011_start(app: AppHandle, args: StartArgs) -> Result<Value, String> {
    let identifier = app.config().identifier.clone();
    let task_app = app.clone();
    run_blocking(&app, move |probe| {
        let claim = probe.claim()?;
        validate_run_id(&args.run_id)?;
        let resolve_start = std::time::Instant::now();
        let dirs = probe.dirs(|| resolve_dirs(&task_app))?;
        let resolve_ms = resolve_start.elapsed().as_millis() as u64;
        let open_start = std::time::Instant::now();
        let source = match (&args.source.path, &args.source.uri) {
            (Some(path), None) => {
                let canon = validate_source_path(path, &dirs.fixture_dir)?;
                open_path_source(&canon)?
            }
            (None, Some(uri)) => {
                let target = validate_source_uri(uri, &identifier)?;
                use tauri_plugin_fs::FsExt;
                let mut options = tauri_plugin_fs::OpenOptions::new();
                options.read(true);
                let file = task_app
                    .fs()
                    .open(tauri_plugin_fs::FilePath::Url(target), options)
                    .map_err(|e| format!("open-failed: {}", e))?;
                FileSource::new(file).map_err(|e| e.to_string())?
            }
            _ => return Err("refused-source: name exactly one of path and uri".to_string()),
        };
        let open_ms = open_start.elapsed().as_millis() as u64;
        let source_size = source.size();
        let params = LaunchParams {
            run_id: args.run_id.clone(),
            ranges: args.ranges.clone(),
            loops: args.loops,
            min_seconds: args.min_seconds,
            hash_on_pass: args.hash_on_pass,
            verify_last: args.verify_last,
            sync_each_file: args.sync_each_file,
            temp_rename: args.temp_rename,
        };
        let data_dir = dirs.data_dir.clone();
        let free: FreeFn = Arc::new(move || production_free(&data_dir));
        let clock: Arc<dyn Clock> = Arc::new(SystemClock::new());
        let started_wall_ms = clock.wall_ms();
        probe.launch(claim, source, &params, &dirs.scratch, Some(&dirs.sample_dir), clock, free)?;
        Ok(json!({
            "runId": args.run_id,
            "sourceSize": source_size,
            "openMs": open_ms,
            "resolveMs": resolve_ms,
            "startedWallMs": started_wall_ms,
        }))
    })
    .await
}

/// SHA-256 of `len` bytes at each offset; an offset whose read fails (past the end included) is an error entry.
pub fn sample_source<S: RangeSource>(source: &mut S, offsets: &[u64], len: u32) -> Vec<Value> {
    let mut buf = vec![0u8; len as usize];
    offsets
        .iter()
        .map(|&offset| match source.read_exact_at(offset, &mut buf) {
            Ok(()) => json!({ "offset": offset, "ok": true, "sha256": hex(&Sha256::digest(&buf)) }),
            Err(e) => json!({ "offset": offset, "ok": false, "error": e.to_string() }),
        })
        .collect()
}

/// SP1: opens a captured content URI read-only and hashes 4 KiB windows, to compare with the page's `File` slices.
#[tauri::command]
pub async fn diag1033_sample(app: AppHandle, uri: String, offsets: Vec<u64>, len: u32) -> Result<Value, String> {
    if len == 0 || len > 4096 || offsets.len() > 64 {
        return Err("refused-sample: len is 1 to 4096 and at most 64 offsets".to_string());
    }
    let identifier = app.config().identifier.clone();
    let task_app = app.clone();
    run_blocking(&app, move |_probe| {
        let target = validate_source_uri(&uri, &identifier)?;
        use tauri_plugin_fs::FsExt;
        let mut options = tauri_plugin_fs::OpenOptions::new();
        options.read(true);
        let open_start = std::time::Instant::now();
        let file = task_app
            .fs()
            .open(tauri_plugin_fs::FilePath::Url(target), options)
            .map_err(|e| format!("open-failed: {}", e))?;
        let open_ms = open_start.elapsed().as_millis() as u64;
        let mut source = FileSource::new(file).map_err(|e| e.to_string())?;
        let size = source.size();
        let samples = sample_source(&mut source, &offsets, len);
        Ok(json!({ "openMs": open_ms, "size": size, "samples": samples }))
    })
    .await
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StatusArgs {
    #[serde(default)]
    pub since_loop: Option<u64>,
}

#[tauri::command]
pub async fn diag1011_status(probe: tauri::State<'_, Probe>, args: Option<StatusArgs>) -> Result<Value, String> {
    Ok(probe.status(args.and_then(|a| a.since_loop)))
}

#[tauri::command]
pub async fn diag1011_cancel(probe: tauri::State<'_, Probe>) -> Result<Value, String> {
    Ok(probe.cancel())
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SamplesArgs {
    #[serde(default)]
    pub since_seq: Option<u64>,
}

#[tauri::command]
pub async fn diag1011_samples(probe: tauri::State<'_, Probe>, args: Option<SamplesArgs>) -> Result<Value, String> {
    Ok(probe.samples(args.and_then(|a| a.since_seq).unwrap_or(0)))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CleanupArgs {
    #[serde(default)]
    pub run_id: Option<String>,
}

#[tauri::command]
pub async fn diag1011_cleanup(app: AppHandle, args: Option<CleanupArgs>) -> Result<Value, String> {
    let task_app = app.clone();
    let run_id = args.and_then(|a| a.run_id);
    run_blocking(&app, move |probe| {
        let dirs = probe.dirs(|| resolve_dirs(&task_app))?;
        probe.cleanup(dirs, run_id.as_deref())
    })
    .await
}

// ---------------------------------------------------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::AtomicUsize;

    const OWN: &str = "io.github.yor42.risutanium";
    const SAF_URI: &str =
        "content://com.android.externalstorage.documents/document/primary%3ADownload%2Frisu1011-fixture.bin";

    static TEMP_COUNTER: AtomicUsize = AtomicUsize::new(0);

    struct TempDir(PathBuf);

    impl TempDir {
        fn new() -> TempDir {
            let n = TEMP_COUNTER.fetch_add(1, Ordering::SeqCst);
            let nanos = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos();
            let dir = std::env::temp_dir().join(format!("risu-diag1011-test-{}-{}-{}", std::process::id(), n, nanos));
            fs::create_dir_all(&dir).unwrap();
            TempDir(fs::canonicalize(&dir).unwrap())
        }

        fn path(&self) -> &Path {
            &self.0
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = remove_tree(&self.0);
        }
    }

    /// A deterministic clock the tests drive. `wall_ms` advances by `wall_step` on every read; `mono_ms` only moves
    /// through `advance`.
    struct FakeClock {
        wall: AtomicU64,
        mono: AtomicU64,
        wall_step: u64,
    }

    impl FakeClock {
        fn new(wall_step: u64) -> Arc<FakeClock> {
            Arc::new(FakeClock { wall: AtomicU64::new(1_000_000), mono: AtomicU64::new(0), wall_step })
        }

        fn advance(&self, ms: u64) {
            self.mono.fetch_add(ms, Ordering::SeqCst);
        }
    }

    impl Clock for FakeClock {
        fn wall_ms(&self) -> u64 {
            self.wall.fetch_add(self.wall_step, Ordering::SeqCst) + self.wall_step
        }
        fn mono_ms(&self) -> u64 {
            self.mono.load(Ordering::SeqCst)
        }
        fn boot_ms(&self) -> Option<u64> {
            None
        }
    }

    fn big_free() -> FreeFn {
        Arc::new(|| Ok(u64::MAX / 2))
    }

    fn spec(offset: u64, len: u64) -> RangeSpec {
        RangeSpec { offset, len, sha256: None }
    }

    fn pattern(len: usize) -> Vec<u8> {
        (0..len).map(|i| ((i * 31 + i / 251) % 251) as u8).collect()
    }

    /// An in-memory source with an optional hook that runs on every read.
    struct MemSource {
        data: Vec<u8>,
        reads: usize,
        hook: Option<Box<dyn FnMut(usize) + Send>>,
    }

    impl MemSource {
        fn new(data: Vec<u8>) -> MemSource {
            MemSource { data, reads: 0, hook: None }
        }

        fn with_hook(data: Vec<u8>, hook: impl FnMut(usize) + Send + 'static) -> MemSource {
            MemSource { data, reads: 0, hook: Some(Box::new(hook)) }
        }
    }

    impl RangeSource for MemSource {
        fn size(&self) -> u64 {
            self.data.len() as u64
        }
        fn read_exact_at(&mut self, offset: u64, buf: &mut [u8]) -> io::Result<()> {
            self.reads += 1;
            if let Some(hook) = self.hook.as_mut() {
                hook(self.reads);
            }
            let start = offset as usize;
            let end = start + buf.len();
            if end > self.data.len() {
                return Err(io::Error::from(io::ErrorKind::UnexpectedEof));
            }
            buf.copy_from_slice(&self.data[start..end]);
            Ok(())
        }
    }

    fn opts(loops: u64, min_seconds: u64) -> JobOpts {
        JobOpts { loops, min_seconds, hash_on_pass: false, sync_each_file: true, temp_rename: false }
    }

    fn params(run_id: &str, ranges: Vec<RangeSpec>, loops: u64, min_seconds: u64) -> LaunchParams {
        LaunchParams {
            run_id: run_id.to_string(),
            ranges,
            loops,
            min_seconds,
            hash_on_pass: false,
            verify_last: false,
            sync_each_file: true,
            temp_rename: false,
        }
    }

    fn wait_idle(probe: &Probe) {
        for _ in 0..2000 {
            if !probe.is_busy() {
                return;
            }
            std::thread::sleep(Duration::from_millis(5));
        }
        panic!("the job did not release the slot");
    }

    fn five_ranges() -> Vec<RangeSpec> {
        vec![spec(0, 1000), spec(1000, 4096), spec(8192, 300), spec(10_000, 65_536), spec(100_000, 1)]
    }

    /// A shared job plus scratch dirs for `run_job` tests.
    fn job_fixture(run_id: &str, clock: Arc<FakeClock>) -> (TempDir, ScratchDirs, Arc<JobShared>) {
        let base = TempDir::new();
        let dirs = ScratchDirs::new(base.path()).unwrap();
        dirs.prepare_run_dir(run_id).unwrap();
        let shared = Arc::new(JobShared::new(run_id, clock, None));
        (base, dirs, shared)
    }

    fn loop_dirs(run_dir: &Path) -> Vec<String> {
        let mut names: Vec<String> = fs::read_dir(run_dir)
            .unwrap()
            .flatten()
            .map(|e| e.file_name().to_string_lossy().to_string())
            .filter(|n| n.starts_with("loop-"))
            .collect();
        names.sort();
        names
    }

    // T1
    #[test]
    fn run_id_refusals() {
        for bad in ["../x", "a/b", "A", &"a".repeat(33), "", "a b", "a.b", "a\\b"] {
            assert!(validate_run_id(bad).is_err(), "{:?}", bad);
        }
        assert!(validate_run_id("n5-path-1").is_ok());
        assert!(validate_run_id(&"a".repeat(32)).is_ok());
    }

    fn fixture_with_file() -> (TempDir, PathBuf, PathBuf) {
        let root = TempDir::new();
        let fx = root.path().join("fx");
        fs::create_dir_all(fx.join("sub")).unwrap();
        fs::write(fx.join("fixture.bin"), b"abc").unwrap();
        fs::write(fx.join("sub").join("x"), b"abc").unwrap();
        fs::create_dir_all(root.path().join("sibling")).unwrap();
        fs::write(root.path().join("sibling").join("fixture.bin"), b"abc").unwrap();
        let canon_fx = fs::canonicalize(&fx).unwrap();
        (root, fx, canon_fx)
    }

    // T2
    #[test]
    fn source_path_rules() {
        let (root, fx, canon_fx) = fixture_with_file();
        let sep = std::path::MAIN_SEPARATOR;
        let ok = validate_source_path(fx.join("fixture.bin").to_str().unwrap(), &canon_fx).unwrap();
        assert_eq!(ok, canon_fx.join("fixture.bin"));
        // A nested file is inside the directory but not directly in it.
        assert!(validate_source_path(fx.join("sub").join("x").to_str().unwrap(), &canon_fx).is_err());
        // A `..` segment is refused textually even though the result stays inside.
        // The verbatim `\\?\` prefix a Windows canonical path carries turns off `..` handling, so the spelled paths drop it.
        let plain = |p: &Path| p.to_str().unwrap().trim_start_matches(r"\\?\").to_string();
        let dotted = format!("{}{}..{}fx{}fixture.bin", plain(root.path()), sep, sep, sep);
        let dotted_inside = format!("{}{}..{}fixture.bin", plain(&fx.join("sub")), sep, sep);
        assert!(validate_source_path(&dotted, &canon_fx).is_err(), "{}", dotted);
        assert!(validate_source_path(&dotted_inside, &canon_fx).is_err(), "{}", dotted_inside);
        // A sibling directory, a directory, a relative path and a NUL.
        let sibling = root.path().join("sibling").join("fixture.bin");
        assert!(validate_source_path(sibling.to_str().unwrap(), &canon_fx).is_err());
        assert!(validate_source_path(fx.join("sub").to_str().unwrap(), &canon_fx).is_err());
        assert!(validate_source_path("fixture.bin", &canon_fx).is_err());
        assert!(validate_source_path("fx/fixture.bin", &canon_fx).is_err());
        let with_nul = format!("{}\0", fx.join("fixture.bin").to_str().unwrap());
        assert!(validate_source_path(&with_nul, &canon_fx).is_err());
        // A name outside the allowed set.
        fs::write(fx.join("bad name.bin"), b"x").unwrap();
        assert!(validate_source_path(fx.join("bad name.bin").to_str().unwrap(), &canon_fx).is_err());
    }

    fn make_dir_link(link: &Path, target: &Path) -> bool {
        #[cfg(windows)]
        {
            std::process::Command::new("cmd")
                .args(["/C", "mklink", "/J"])
                .arg(link)
                .arg(target)
                .output()
                .map(|o| o.status.success())
                .unwrap_or(false)
        }
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(target, link).is_ok()
        }
    }

    fn make_file_link(link: &Path, target: &Path) -> bool {
        #[cfg(windows)]
        {
            std::os::windows::fs::symlink_file(target, link).is_ok()
        }
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(target, link).is_ok()
        }
    }

    // T3a
    #[test]
    fn file_link_escape() {
        let (root, fx, canon_fx) = fixture_with_file();
        let outside = root.path().join("outside");
        fs::create_dir_all(&outside).unwrap();
        fs::write(outside.join("x.bin"), b"abc").unwrap();
        if !make_file_link(&fx.join("link.bin"), &outside.join("x.bin")) {
            println!("SKIPPED-NO-SYMLINK-PRIVILEGE: M2 is not killed by this test on this host");
            return;
        }
        assert!(validate_source_path(fx.join("link.bin").to_str().unwrap(), &canon_fx).is_err());
    }

    // T3b
    #[test]
    fn alias_accept_and_escape_refuse() {
        let (root, fx, canon_fx) = fixture_with_file();
        let alias = root.path().join("alias");
        assert!(make_dir_link(&alias, &fx), "directory link creation failed");
        let via_alias = alias.join("fixture.bin");
        let accepted = validate_source_path(via_alias.to_str().unwrap(), &canon_fx).unwrap();
        assert_eq!(accepted, canon_fx.join("fixture.bin"));
        let outside = root.path().join("outside");
        fs::create_dir_all(&outside).unwrap();
        fs::write(outside.join("fixture.bin"), b"abc").unwrap();
        assert!(make_dir_link(&fx.join("esc"), &outside), "directory link creation failed");
        assert!(validate_source_path(fx.join("esc").join("fixture.bin").to_str().unwrap(), &canon_fx).is_err());
    }

    // T4
    #[test]
    fn source_uri_rules() {
        assert!(validate_source_uri(SAF_URI, OWN).is_ok());
        assert!(validate_source_uri("content://io.github.yor42.risutanium.fileprovider/cache/x.bin", OWN).is_err());
        assert!(validate_source_uri("file:///sdcard/Download/x.bin", OWN).is_err());
        assert!(validate_source_uri("content://com.android.externalstorage.documents/document/a/../b", OWN).is_err());
        assert!(validate_source_uri("", OWN).is_err());
    }

    // T5
    #[test]
    fn range_plan() {
        assert!(plan_ranges(&[spec(0, 100)], 100).is_ok());
        assert!(plan_ranges(&[spec(0, 101)], 100).is_err());
        assert!(plan_ranges(&[spec(100, 1)], 100).is_err());
        assert!(plan_ranges(&[spec(u64::MAX, 1)], 100).is_err());
        assert!(plan_ranges(&[spec(0, 0)], 100).is_err());
        assert!(plan_ranges(&[spec(0, MAX_RANGE_LEN + 1)], u64::MAX).is_err());
        assert!(plan_ranges(&[spec(0, MAX_RANGE_LEN)], u64::MAX).is_ok());
        assert!(plan_ranges(&[], 100).is_err());
        let many: Vec<RangeSpec> = (0..4097).map(|_| spec(0, 1)).collect();
        assert!(plan_ranges(&many, 100).is_err());
        let max: Vec<RangeSpec> = (0..4096).map(|_| spec(0, 1)).collect();
        assert!(plan_ranges(&max, 100).is_ok());
        let bad_hex = RangeSpec { offset: 0, len: 1, sha256: Some("zz".repeat(32)) };
        assert!(plan_ranges(&[bad_hex], 100).is_err());
        let short_hex = RangeSpec { offset: 0, len: 1, sha256: Some("ab".repeat(31)) };
        assert!(plan_ranges(&[short_hex], 100).is_err());
        let good = RangeSpec { offset: 0, len: 1, sha256: Some("ab".repeat(32)) };
        assert!(plan_ranges(&[good], 100).is_ok());
    }

    // T6
    #[test]
    fn reserved_names() {
        assert!(!crate::store_keys::STORE_DIRECTORIES.contains(&DIAG_SUBDIR));
        assert!(!crate::store_keys::ROOT_FILES.contains(&DIAG_SUBDIR));
        assert!(!ANDROID_PACKAGE_ROOT_ENTRIES.contains(&DIAG_SUBDIR));
        assert!(!reserved_name(DIAG_SUBDIR));
        for name in crate::store_keys::STORE_DIRECTORIES.iter().chain(ANDROID_PACKAGE_ROOT_ENTRIES.iter()) {
            assert!(reserved_name(name), "{}", name);
        }
        let base = TempDir::new();
        let dirs = ScratchDirs::new(base.path()).unwrap();
        assert_eq!(dirs.diag_root(), base.path().join(DIAG_SUBDIR));
        assert_eq!(dirs.run_dir("r1"), base.path().join(DIAG_SUBDIR).join("r1"));
        assert_eq!(dirs.diag_root().parent(), Some(base.path()));
    }

    // T7
    #[test]
    fn job_counters_and_loops_with_one_loop_dir_at_a_time() {
        let clock = FakeClock::new(1);
        let (_base, dirs, shared) = job_fixture("t7", clock.clone());
        let data = pattern(200_000);
        let run_dir = dirs.run_dir("t7");
        let max_seen = Arc::new(AtomicUsize::new(0));
        let seen = max_seen.clone();
        let probe_dir = run_dir.clone();
        let mut source = MemSource::with_hook(data.clone(), move |_| {
            let count = loop_dirs(&probe_dir).len();
            seen.fetch_max(count, Ordering::SeqCst);
        });
        let plan = plan_ranges(&five_ranges(), source.size()).unwrap();
        let free = || Ok(u64::MAX / 2);
        let remaining = run_job(&mut source, &plan, &dirs, &opts(3, 0), clock.as_ref(), &free, &shared);
        assert_eq!(shared.state(), JobState::Done);
        assert_eq!(remaining, Some(3));
        assert_eq!(shared.bytes(), plan.loop_bytes * 3);
        assert_eq!(shared.files(), 15);
        assert_eq!(shared.ranges_done(), 15);
        assert_eq!(shared.loops_done(), 3);
        assert_eq!(loop_dirs(&run_dir), vec!["loop-3".to_string()]);
        assert!(max_seen.load(Ordering::SeqCst) <= 1, "two loop directories existed at once");
        for (index, range) in plan.ranges.iter().enumerate() {
            let written = fs::read(run_dir.join("loop-3").join(range_file_name(index))).unwrap();
            assert_eq!(written, data[range.offset as usize..(range.offset + range.len) as usize]);
        }
        assert_eq!(shared.loop_stats().len(), 3);
    }

    // T8
    #[test]
    fn min_seconds_extends_the_loop_count() {
        let clock = FakeClock::new(1);
        let (_base, dirs, shared) = job_fixture("t8", clock.clone());
        let hook_clock = clock.clone();
        let mut source = MemSource::with_hook(pattern(1000), move |_| hook_clock.advance(3000));
        let plan = plan_ranges(&[spec(0, 100)], 1000).unwrap();
        let free = || Ok(u64::MAX / 2);
        run_job(&mut source, &plan, &dirs, &opts(1, 10), clock.as_ref(), &free, &shared);
        assert_eq!(shared.state(), JobState::Done);
        assert_eq!(shared.loops_done(), 4);
    }

    // T9
    #[test]
    fn cancel_stops_between_ranges() {
        let clock = FakeClock::new(1);
        let (_base, dirs, shared) = job_fixture("t9", clock.clone());
        let flag = shared.clone();
        let mut source = MemSource::with_hook(pattern(200_000), move |read| {
            if read == 2 {
                flag.cancel.store(true, Ordering::SeqCst);
            }
        });
        let plan = plan_ranges(&five_ranges(), source.size()).unwrap();
        let free = || Ok(u64::MAX / 2);
        run_job(&mut source, &plan, &dirs, &opts(3, 0), clock.as_ref(), &free, &shared);
        assert_eq!(shared.state(), JobState::Cancelled);
        assert!(shared.ranges_done() <= 3, "{}", shared.ranges_done());
    }

    struct BlockingSource {
        gate: std::sync::mpsc::Receiver<()>,
    }

    impl RangeSource for BlockingSource {
        fn size(&self) -> u64 {
            1000
        }
        fn read_exact_at(&mut self, _offset: u64, buf: &mut [u8]) -> io::Result<()> {
            let _ = self.gate.recv();
            buf.fill(7);
            Ok(())
        }
    }

    // T10
    #[test]
    fn one_job_at_a_time() {
        let base = TempDir::new();
        let dirs = ScratchDirs::new(base.path()).unwrap();
        let probe = Probe::new();
        // (a) a blocked job refuses a second claim.
        let (tx, rx) = std::sync::mpsc::channel();
        let claim = probe.claim().unwrap();
        probe
            .launch(claim, BlockingSource { gate: rx }, &params("t10a", vec![spec(0, 100)], 1, 0), &dirs, None, FakeClock::new(1), big_free())
            .unwrap();
        assert!(probe.claim().err().unwrap().starts_with("busy"));
        assert!(probe.is_busy());
        tx.send(()).unwrap();
        drop(tx);
        wait_idle(&probe);
        assert_eq!(probe.current().unwrap().state(), JobState::Done);
        // (b) a failed launch releases the slot.
        let claim = probe.claim().unwrap();
        let refused = probe.launch(
            claim,
            MemSource::new(pattern(1000)),
            &params("BAD", vec![spec(0, 100)], 1, 0),
            &dirs,
            None,
            FakeClock::new(1),
            big_free(),
        );
        assert!(refused.is_err());
        let claim = probe.claim().expect("the failed launch must release the slot");
        // (c) two claims with no release: the second is busy.
        assert!(probe.claim().is_err());
        drop(claim);
        assert!(probe.claim().is_ok());
    }

    // T11
    #[test]
    fn directories_resolve_once() {
        let base = TempDir::new();
        let data = base.path().join("data");
        let ext = base.path().join("ext");
        fs::create_dir_all(&data).unwrap();
        fs::create_dir_all(&ext).unwrap();
        let probe = Probe::new();
        let calls = AtomicUsize::new(0);
        for run in ["t11a", "t11b"] {
            let claim = probe.claim().unwrap();
            let dirs = probe
                .dirs(|| {
                    calls.fetch_add(1, Ordering::SeqCst);
                    ResolvedDirs::build(&data, &ext)
                })
                .unwrap();
            probe
                .launch(claim, MemSource::new(pattern(1000)), &params(run, vec![spec(0, 100)], 3, 0), &dirs.scratch, Some(&dirs.sample_dir), FakeClock::new(1), big_free())
                .unwrap();
            wait_idle(&probe);
            assert_eq!(probe.current().unwrap().loops_done(), 3);
        }
        assert_eq!(calls.load(Ordering::SeqCst), 1);
    }

    // T12
    #[test]
    fn free_space_start_and_per_loop() {
        let base = TempDir::new();
        let dirs = ScratchDirs::new(base.path()).unwrap();
        let probe = Probe::new();
        let loop_bytes = 100u64;
        let need = loop_bytes + SPACE_MARGIN;
        let below: FreeFn = Arc::new(move || Ok(need - 1));
        let claim = probe.claim().unwrap();
        let refused = probe.launch(claim, MemSource::new(pattern(1000)), &params("t12a", vec![spec(0, 100)], 1, 0), &dirs, None, FakeClock::new(1), below);
        assert!(refused.err().unwrap().starts_with("low-space"));
        assert!(!dirs.diag_root().exists(), "a refused start created scratch");
        assert!(!probe.is_busy());
        let exact: FreeFn = Arc::new(move || Ok(need));
        let claim = probe.claim().unwrap();
        probe
            .launch(claim, MemSource::new(pattern(1000)), &params("t12a", vec![spec(0, 100)], 1, 0), &dirs, None, FakeClock::new(1), exact)
            .unwrap();
        wait_idle(&probe);
        assert_eq!(probe.current().unwrap().state(), JobState::Done);
        // (b) free space drops before loop 3.
        let clock = FakeClock::new(1);
        let (_b, dirs_b, shared) = job_fixture("t12b", clock.clone());
        let calls = AtomicUsize::new(0);
        let free = || {
            if calls.fetch_add(1, Ordering::SeqCst) < 2 {
                Ok(u64::MAX / 2)
            } else {
                Ok(0)
            }
        };
        let mut source = MemSource::new(pattern(1000));
        let plan = plan_ranges(&[spec(0, 100)], 1000).unwrap();
        run_job(&mut source, &plan, &dirs_b, &opts(5, 0), clock.as_ref(), &free, &shared);
        assert_eq!(shared.state(), JobState::Failed);
        assert_eq!(shared.error().as_deref(), Some("low-space"));
        assert_eq!(shared.loops_done(), 2);
        assert!(loop_dirs(&dirs_b.run_dir("t12b")).is_empty(), "a loop directory was left");
    }

    // T13
    #[test]
    fn verify_last_lists_a_mismatch() {
        let data = pattern(5000);
        let sha = |offset: usize, len: usize| hex(&Sha256::digest(&data[offset..offset + len]));
        let mut ranges = vec![
            RangeSpec { offset: 0, len: 100, sha256: Some(sha(0, 100)) },
            RangeSpec { offset: 100, len: 200, sha256: Some(sha(100, 200)) },
        ];
        let run = |ranges: &[RangeSpec], id: &str| {
            let clock = FakeClock::new(1);
            let (base, dirs, shared) = job_fixture(id, clock.clone());
            let mut source = MemSource::new(data.clone());
            let plan = plan_ranges(ranges, source.size()).unwrap();
            let free = || Ok(u64::MAX / 2);
            let remaining = run_job(&mut source, &plan, &dirs, &opts(1, 0), clock.as_ref(), &free, &shared).unwrap();
            let report = verify_loop(&dirs.run_dir(id).join(loop_dir_name(remaining)), &plan);
            drop(base);
            report
        };
        let ok = run(&ranges, "t13a");
        assert_eq!(ok, VerifyReport { checked: 2, mismatches: vec![] });
        assert!(ok.ok());
        ranges[1].sha256 = Some(sha(0, 100));
        let bad = run(&ranges, "t13b");
        assert_eq!(bad.mismatches, vec![1]);
        assert!(!bad.ok());
        // The report reaches the job through verifyLast, and only on Done.
        let base = TempDir::new();
        let dirs = ScratchDirs::new(base.path()).unwrap();
        let probe = Probe::new();
        let claim = probe.claim().unwrap();
        let mut launch = params("t13c", ranges.clone(), 1, 0);
        launch.verify_last = true;
        probe.launch(claim, MemSource::new(data.clone()), &launch, &dirs, None, FakeClock::new(1), big_free()).unwrap();
        wait_idle(&probe);
        assert_eq!(probe.current().unwrap().verify_report().unwrap().mismatches, vec![1]);
    }

    // T14
    #[test]
    fn cleanup_scope() {
        let root = TempDir::new();
        let base = root.path().join("data");
        fs::create_dir_all(&base).unwrap();
        let base = fs::canonicalize(&base).unwrap();
        fs::write(base.join("sentinel.txt"), b"keep").unwrap();
        fs::create_dir_all(base.join("diag-1011-sibling")).unwrap();
        fs::write(base.join("diag-1011-sibling").join("s.txt"), b"keep").unwrap();
        let dirs = ScratchDirs::new(&base).unwrap();
        let run = dirs.prepare_run_dir("c1").unwrap();
        dirs.prepare_run_dir("c2").unwrap();
        fs::create_dir_all(run.join("loop-1")).unwrap();
        fs::write(run.join("loop-1").join("r0000.bin"), b"data").unwrap();
        let outside = root.path().join("outside");
        fs::create_dir_all(&outside).unwrap();
        fs::write(outside.join("keep.txt"), b"keep").unwrap();
        let linked = make_dir_link(&run.join("loop-1").join("lnk"), &outside);
        assert!(linked, "directory link creation failed");
        assert_eq!(cleanup_scratch(&dirs, Some("c1")), Ok(true));
        assert!(!run.exists());
        assert!(dirs.run_dir("c2").exists());
        assert_eq!(fs::read(outside.join("keep.txt")).unwrap(), b"keep");
        assert_eq!(cleanup_scratch(&dirs, None), Ok(true));
        assert!(!dirs.diag_root().exists());
        assert_eq!(fs::read(base.join("sentinel.txt")).unwrap(), b"keep");
        assert_eq!(fs::read(base.join("diag-1011-sibling").join("s.txt")).unwrap(), b"keep");
        assert_eq!(cleanup_scratch(&dirs, None), Ok(false));
        assert!(cleanup_scratch(&dirs, Some("../x")).is_err());
        // A link standing where a run directory should be is refused, not followed.
        dirs.prepare_run_dir("c3").unwrap();
        fs::remove_dir(dirs.run_dir("c3")).unwrap();
        assert!(make_dir_link(&dirs.run_dir("c3"), &outside));
        assert!(cleanup_scratch(&dirs, Some("c3")).is_err());
        assert_eq!(fs::read(outside.join("keep.txt")).unwrap(), b"keep");
        // The same link is refused as a level when a run directory is prepared.
        assert!(dirs.prepare_run_dir("c3").is_err());
    }

    // T14, the busy refusal
    #[test]
    fn cleanup_refuses_while_running() {
        let base = TempDir::new();
        let data = base.path().join("data");
        let ext = base.path().join("ext");
        fs::create_dir_all(&data).unwrap();
        fs::create_dir_all(&ext).unwrap();
        let probe = Probe::new();
        let dirs = probe.dirs(|| ResolvedDirs::build(&data, &ext)).unwrap();
        let (tx, rx) = std::sync::mpsc::channel();
        let claim = probe.claim().unwrap();
        probe
            .launch(claim, BlockingSource { gate: rx }, &params("c4", vec![spec(0, 100)], 1, 0), &dirs.scratch, None, FakeClock::new(1), big_free())
            .unwrap();
        assert!(probe.cleanup(dirs, None).unwrap_err().starts_with("busy"));
        assert!(dirs.scratch.run_dir("c4").exists());
        tx.send(()).unwrap();
        drop(tx);
        wait_idle(&probe);
        assert!(probe.cleanup(dirs, None).is_ok());
    }

    // T15
    #[test]
    fn sample_ring() {
        let mut ring = SampleRing::new();
        for i in 0..3700u64 {
            ring.push(json!({ "i": i }));
        }
        assert_eq!(ring.len(), 3600);
        assert_eq!(ring.oldest_seq(), Some(101));
        let first = ring.since(0);
        assert_eq!(first.len(), SAMPLES_PAGE);
        assert_eq!(first[0]["seq"], json!(101));
        let next = ring.since(700);
        assert_eq!(next[0]["seq"], json!(701));
        assert_eq!(ring.since(3699).len(), 1);
        assert_eq!(ring.since(3700).len(), 0);
    }

    // T16
    #[test]
    fn handler_list_is_main_plus_diag() {
        let source = include_str!("lib.rs");
        let start = source.find("generate_handler![").expect("handler list") + "generate_handler![".len();
        let end = start + source[start..].find(']').expect("handler list end");
        let names: Vec<String> = source[start..end].split(',').map(|n| n.trim().to_string()).filter(|n| !n.is_empty()).collect();
        let main_names = [
            "take_launch_inputs",
            "read_env_secret",
            "write_durable",
            "put_assets_batch",
            "put_assets_batch_b64",
            "write_chunk_raw",
            "store2_register_page",
            "store2_write_top_raw",
            "store2_write_top_chunk",
            "store2_write_top_chunk_raw",
            "store2_remove",
            "get_assets_batch",
            "read_store2_units",
            "list_assets_sized",
            "app_fs_exists",
            "app_fs_mkdir_all",
            "app_fs_remove",
            "app_fs_sweep_write_temps",
            "app_data_dir_path",
            "free_space::app_data_free_bytes",
            "write_chunk",
            "abort_chunked",
            "read_range",
            "read_range_text",
            "avatar_preview",
            "avatar_preview_cancel",
            "export_append::export_append_b64",
            "streamed_fetch",
            "cancel_streamed_fetch",
            "cancel_all_streamed_fetch",
            "native_reply_list",
            "native_reply_read_body",
            "native_reply_read_partial",
            "native_reply_consume",
            "native_reply_discard",
            "native_reply_park",
            "native_reply_cancel",
        ];
        assert_eq!(main_names.len(), 37);
        let diag_names = [
            "diag_copy_probe::diag1011_prepare",
            "diag_copy_probe::diag1011_start",
            "diag_copy_probe::diag1011_status",
            "diag_copy_probe::diag1011_cancel",
            "diag_copy_probe::diag1011_samples",
            "diag_copy_probe::diag1011_cleanup",
            "diag_copy_probe::diag1033_sample",
        ];
        let expected: Vec<String> = main_names.iter().chain(diag_names.iter()).map(|s| s.to_string()).collect();
        assert_eq!(names, expected);
    }

    // DIAG-1033: the temp+sync+rename write shape leaves only final names.
    #[test]
    fn temp_rename_leaves_final_names_only() {
        let clock = FakeClock::new(1);
        let (_base, dirs, shared) = job_fixture("t1033", clock.clone());
        let data = pattern(200_000);
        let mut source = MemSource::new(data.clone());
        let plan = plan_ranges(&five_ranges(), source.size()).unwrap();
        let mut o = opts(1, 0);
        o.temp_rename = true;
        let free = || Ok(u64::MAX / 2);
        let remaining = run_job(&mut source, &plan, &dirs, &o, clock.as_ref(), &free, &shared);
        assert_eq!(shared.state(), JobState::Done);
        let loop_dir = dirs.run_dir("t1033").join(loop_dir_name(remaining.unwrap()));
        let mut names: Vec<String> =
            fs::read_dir(&loop_dir).unwrap().flatten().map(|e| e.file_name().to_string_lossy().to_string()).collect();
        names.sort();
        assert_eq!(names, vec!["r0000.bin", "r0001.bin", "r0002.bin", "r0003.bin", "r0004.bin"]);
        assert_eq!(fs::read(loop_dir.join("r0001.bin")).unwrap(), data[1000..5096].to_vec());
        assert_eq!(shared.loop_stats()[0].files, 5);
    }

    // DIAG-1033: an offset past the end is an error entry, not a panic.
    #[test]
    fn sample_source_reports_past_eof() {
        let data = pattern(10_000);
        let mut source = MemSource::new(data.clone());
        let out = sample_source(&mut source, &[0, 9_000], 4096);
        assert_eq!(out[0]["ok"], json!(true));
        assert_eq!(out[0]["sha256"], json!(hex(&Sha256::digest(&data[0..4096]))));
        assert_eq!(out[1]["ok"], json!(false));
    }

    // T18
    #[test]
    fn progress_ticks_during_delete() {
        let clock = FakeClock::new(1000);
        let (_base, dirs, shared) = job_fixture("t18", clock.clone());
        let at_last_read_of_loop1 = Arc::new(AtomicU64::new(0));
        let at_first_read_of_loop2 = Arc::new(AtomicU64::new(0));
        let reads_per_loop = five_ranges().len();
        let probe_shared = shared.clone();
        let (a, b) = (at_last_read_of_loop1.clone(), at_first_read_of_loop2.clone());
        let mut source = MemSource::with_hook(pattern(200_000), move |read| {
            let progress = probe_shared.last_progress_wall_ms();
            if read == reads_per_loop {
                a.store(progress, Ordering::SeqCst);
            }
            if read == reads_per_loop + 1 {
                b.store(progress, Ordering::SeqCst);
            }
        });
        let plan = plan_ranges(&five_ranges(), source.size()).unwrap();
        let free = || Ok(u64::MAX / 2);
        let mut o = opts(2, 0);
        o.sync_each_file = false;
        run_job(&mut source, &plan, &dirs, &o, clock.as_ref(), &free, &shared);
        assert_eq!(shared.state(), JobState::Done);
        let gap = at_first_read_of_loop2.load(Ordering::SeqCst) - at_last_read_of_loop1.load(Ordering::SeqCst);
        // One tick for the last range's write, then one per removed file and one for the removed directory.
        let removals = plan.ranges.len() as u64 + 1;
        assert!(gap >= (removals + 1) * 1000, "gap {} shows no tick per removal", gap);
    }
}
