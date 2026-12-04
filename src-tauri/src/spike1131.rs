//! SPIKE-1131-M1 (claude/1131-m1 only, never merges): appends every file under `<app data>/assets/` as one framed
//! container entry (u32 LE name length, name, u32 LE body length, body) to ONE `content://` document opened once with
//! `wt`, with a single `sync_all` at the end. Measures MB/s, ms per file, the sync result and the final size. The
//! job runs on its own thread and the page only polls, so a screen-off run needs no page.

use serde_json::{json, Value};
use std::io::Write;
use std::sync::{Mutex, OnceLock};
use std::time::Instant;
use tauri::Manager;

#[derive(Default, Clone)]
struct State {
    phase: String, // idle | running | done | failed
    files_total: u64,
    files_done: u64,
    bytes_written: u64,
    read_ms: f64,
    write_ms: f64,
    total_ms: f64,
    open_ms: f64,
    sync_ms: f64,
    synced: Option<bool>,
    sync_error: Option<String>,
    reopen_size: Option<u64>,
    reopen_error: Option<String>,
    descriptor_len: Option<u64>,
    error: Option<String>,
    failed_at_file: Option<u64>,
    slowest_write_ms: Vec<f64>,
    marks: Vec<(u64, f64)>, // (files done, elapsed ms) every 1000 files
    started_unix_ms: u64,
    finished_unix_ms: u64,
}

fn state() -> &'static Mutex<State> {
    static S: OnceLock<Mutex<State>> = OnceLock::new();
    S.get_or_init(|| Mutex::new(State { phase: "idle".into(), ..Default::default() }))
}

fn with<R>(f: impl FnOnce(&mut State) -> R) -> R {
    let mut guard = state().lock().unwrap_or_else(|p| p.into_inner());
    f(&mut guard)
}

fn now_unix_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn ms(since: Instant) -> f64 {
    since.elapsed().as_secs_f64() * 1000.0
}

fn run<R: tauri::Runtime>(app: tauri::AppHandle<R>, uri: String) {
    use tauri_plugin_fs::FsExt;
    let total = Instant::now();
    let fail = |msg: String, at: Option<u64>| {
        with(|s| {
            s.phase = "failed".into();
            s.error = Some(msg);
            s.failed_at_file = at;
            s.total_ms = ms(total);
            s.finished_unix_ms = now_unix_ms();
        })
    };
    let target = match crate::export_append::check_target(&uri, &app.config().identifier) {
        Ok(t) => t,
        Err(e) => return fail(e, None),
    };
    let base = match app.path().app_data_dir() {
        Ok(b) => b.join("assets"),
        Err(e) => return fail(e.to_string(), None),
    };
    let mut names: Vec<std::path::PathBuf> = match std::fs::read_dir(&base) {
        Ok(rd) => rd
            .filter_map(|e| e.ok())
            .filter(|e| e.file_type().map(|t| t.is_file()).unwrap_or(false))
            .map(|e| e.path())
            .collect(),
        Err(e) => return fail(format!("read_dir: {}", e), None),
    };
    names.sort();
    with(|s| s.files_total = names.len() as u64);

    let open_started = Instant::now();
    let mut options = tauri_plugin_fs::OpenOptions::new();
    options.read(false).write(true).truncate(true);
    let mut file = match app.fs().open(tauri_plugin_fs::FilePath::Url(target.clone()), options) {
        Ok(f) => f,
        Err(e) => return fail(format!("open-failed: {}", e), None),
    };
    with(|s| s.open_ms = ms(open_started));

    let mut read_ms = 0.0;
    let mut write_ms = 0.0;
    let mut written: u64 = 0;
    let mut slowest: Vec<f64> = Vec::new();
    let mut buf: Vec<u8> = Vec::new();
    for (index, path) in names.iter().enumerate() {
        let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        let key = format!("assets/{}", name);
        let t_read = Instant::now();
        let body = match std::fs::read(path) {
            Ok(b) => b,
            Err(e) => return fail(format!("read {}: {}", key, e), Some(index as u64)),
        };
        read_ms += ms(t_read);
        buf.clear();
        buf.extend_from_slice(&(key.len() as u32).to_le_bytes());
        buf.extend_from_slice(key.as_bytes());
        buf.extend_from_slice(&(body.len() as u32).to_le_bytes());
        buf.extend_from_slice(&body);
        let t_write = Instant::now();
        if let Err(e) = file.write_all(&buf) {
            with(|s| s.bytes_written = written);
            return fail(format!("write-failed: {}", e), Some(index as u64));
        }
        let w = ms(t_write);
        write_ms += w;
        written += buf.len() as u64;
        if slowest.len() < 10 || w > slowest[slowest.len() - 1] {
            slowest.push(w);
            slowest.sort_by(|a, b| b.partial_cmp(a).unwrap());
            slowest.truncate(10);
        }
        let done = (index + 1) as u64;
        if done % 250 == 0 || done == names.len() as u64 {
            let elapsed = ms(total);
            with(|s| {
                s.files_done = done;
                s.bytes_written = written;
                s.read_ms = read_ms;
                s.write_ms = write_ms;
                if done % 1000 == 0 {
                    s.marks.push((done, elapsed));
                }
            });
        }
    }
    let sync_started = Instant::now();
    let sync = file.sync_all();
    let sync_ms = ms(sync_started);
    let descriptor_len = file.metadata().map(|m| m.len()).ok();
    drop(file);

    // The reopen in append mode that export_append ships: reports the document's size as the provider sees it.
    let mut ro = tauri_plugin_fs::OpenOptions::new();
    ro.read(false).write(true).append(true);
    let (reopen_size, reopen_error) = match app.fs().open(tauri_plugin_fs::FilePath::Url(target), ro) {
        Ok(f) => match f.metadata() {
            Ok(m) => (Some(m.len()), None),
            Err(e) => (None, Some(format!("stat-failed: {}", e))),
        },
        Err(e) => (None, Some(format!("open-failed: {}", e))),
    };
    with(|s| {
        s.phase = "done".into();
        s.files_done = names.len() as u64;
        s.bytes_written = written;
        s.read_ms = read_ms;
        s.write_ms = write_ms;
        s.sync_ms = sync_ms;
        s.synced = Some(sync.is_ok());
        s.sync_error = sync.err().map(|e| e.to_string());
        s.descriptor_len = descriptor_len;
        s.reopen_size = reopen_size;
        s.reopen_error = reopen_error;
        s.slowest_write_ms = slowest;
        s.total_ms = ms(total);
        s.finished_unix_ms = now_unix_ms();
    });
}

/// Starts the job; answers at once. Only one job at a time.
#[tauri::command]
pub async fn spike1131_start<R: tauri::Runtime>(app: tauri::AppHandle<R>, uri: String) -> Result<Value, String> {
    let busy = with(|s| {
        if s.phase == "running" {
            true
        } else {
            *s = State { phase: "running".into(), started_unix_ms: now_unix_ms(), ..Default::default() };
            false
        }
    });
    if busy {
        return Err("busy".into());
    }
    std::thread::spawn(move || run(app, uri));
    Ok(json!({ "started": true }))
}

#[tauri::command]
pub fn spike1131_status() -> Value {
    with(|s| {
        json!({
            "phase": s.phase, "filesTotal": s.files_total, "filesDone": s.files_done,
            "bytesWritten": s.bytes_written, "readMs": s.read_ms, "writeMs": s.write_ms, "totalMs": s.total_ms,
            "openMs": s.open_ms, "syncMs": s.sync_ms, "synced": s.synced, "syncError": s.sync_error,
            "descriptorLen": s.descriptor_len, "reopenSize": s.reopen_size, "reopenError": s.reopen_error,
            "error": s.error, "failedAtFile": s.failed_at_file, "slowestWriteMs": s.slowest_write_ms,
            "marks": s.marks, "startedUnixMs": s.started_unix_ms, "finishedUnixMs": s.finished_unix_ms,
        })
    })
}

/// Counts what the job would walk, without opening any target: files and bytes under `assets/`.
#[tauri::command]
pub async fn spike1131_census<R: tauri::Runtime>(app: tauri::AppHandle<R>) -> Result<Value, String> {
    let base = app.path().app_data_dir().map_err(|e| e.to_string())?.join("assets");
    tauri::async_runtime::spawn_blocking(move || {
        let mut files = 0u64;
        let mut bytes = 0u64;
        for e in std::fs::read_dir(&base).map_err(|e| e.to_string())?.flatten() {
            if let Ok(m) = e.metadata() {
                if m.is_file() {
                    files += 1;
                    bytes += m.len();
                }
            }
        }
        Ok(json!({ "files": files, "bytes": bytes }))
    })
    .await
    .map_err(|e| e.to_string())?
}
