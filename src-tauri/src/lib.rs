use serde_json::json;
use serde_json::Value;
use tauri::Manager;
use tauri::{AppHandle, Emitter};
use tauri_plugin_fs::FsExt;

mod app_fs;
#[cfg(any(target_os = "linux", test))]
mod appimage_register;
mod asset_batch;
pub mod avatar_preview;
mod chunk_stage;
mod chunked_io;
mod desktop_shell;
mod durable_write;
mod env_secret;
mod export_append;
mod folder_fs;
mod free_space;
#[cfg(test)]
mod fs_boundary_tests;
mod fs_guard;
mod launch_inputs;
mod login_launch;
mod quick_chat_shortcut;
mod quick_chat_window;
#[cfg_attr(not(desktop), allow(dead_code))]
mod restart_marker;
#[cfg(feature = "measure")]
mod measure_bakeoff;
mod native_asset;
mod native_export;
mod native_import;
mod native_measure;
mod native_paths;
mod native_rtb_restore;
mod rtb_native;
mod saf_tree;
mod net_policy;
mod own_programs;
mod reply_notice;
mod reply_store;
mod store2_batch;
mod store2_gate;
mod store2_put_batch;
mod store_keys;
mod streamed_fetch;
mod sync_folder;
#[cfg(any(windows, test))]
mod win_notice;
mod writeback;
use launch_inputs::LaunchInputs;
use std::sync::Mutex;

/// Files and deep links handed in by the operating system that the page has not
/// taken yet.
struct PendingLaunch(Mutex<LaunchInputs>);

fn lock_pending(state: &PendingLaunch) -> std::sync::MutexGuard<'_, LaunchInputs> {
    state.0.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// The fs scope grows only by files the operating system handed in as launch inputs.
fn allow_launch_files(app: &AppHandle, files: &[std::path::PathBuf]) {
    if let Some(scope) = app.try_fs_scope() {
        for file in files {
            if let Err(e) = scope.allow_file(file) {
                println!("Failed to allow launch file {}: {}", file.display(), e);
            }
        }
    }
}

/// Queues inputs that arrive while the app runs and tells the page to take them.
#[allow(dead_code)]
fn queue_launch_inputs(app: &AppHandle, inputs: LaunchInputs) {
    if inputs.is_empty() {
        return;
    }
    allow_launch_files(app, &inputs.files);
    if let Some(state) = app.try_state::<PendingLaunch>() {
        lock_pending(&state).extend(inputs);
    }
    let _ = app.emit("risu-launch-inputs", ());
}

/// Reads one process environment variable for a secret reference. Registered on
/// every target; on mobile it reads that process's own environment.
#[tauri::command]
fn read_env_secret(name: String) -> Result<String, String> {
    env_secret::resolve_env_secret(&name, |key| std::env::var_os(key))
}

/// Writes one file under the app data directory durably: the key travels in the
/// `x-risu-key` header (percent-encoded). The bytes are the raw request body on
/// the custom-protocol IPC; a JSON array of byte values is also accepted, which is
/// what the postMessage fallback sends. Any other body is rejected before
/// the disk is touched. The file work runs on a blocking worker thread. The
/// result is `{ "flushed": bool }`: `false` when a directory flush after the
/// rename failed (the write still succeeded).
#[tauri::command]
async fn write_durable(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<Value, String> {
    #[cfg(feature = "measure")]
    let entered = std::time::Instant::now();
    let raw_key = request
        .headers()
        .get(durable_write::KEY_HEADER)
        .and_then(|value| value.to_str().ok())
        .ok_or_else(|| "missing key header".to_string())?;
    let key = durable_write::decode_key_header(raw_key)?;
    let bytes = durable_write::decode_body(request.body())?;
    let base = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let flushed = tauri::async_runtime::spawn_blocking(move || {
        #[cfg(feature = "measure")]
        {
            native_measure::put_write(&base, &key, &bytes)
        }
        #[cfg(not(feature = "measure"))]
        {
            durable_write::write_key_durable(&base, &key, &bytes)
        }
    })
        .await
        .map_err(|e| format!("the write task failed: {}", e))??;
    #[cfg(feature = "measure")]
    native_measure::put_command_done(entered.elapsed().as_nanos() as u64);
    Ok(json!({ "flushed": flushed }))
}

/// One chunk of a file written under the app data directory: the page sends the
/// chunks of one write in order under one write id (see `chunked_io`). `data` is
/// the chunk's bytes as base64 text. The last chunk may carry `final_key`, the key
/// the finished file takes instead of `key` (see `chunked_io::write_chunk_final_with`).
/// The file work runs on a blocking worker thread. The result is
/// `{ "flushed": bool }`: `false` when a directory flush of this chunk failed or,
/// on a last chunk with `final_key`, the file already existed and was kept.
/// A caller combines the answers of all chunks of a durable write with AND.
#[tauri::command]
async fn write_chunk(
    app: AppHandle,
    key: String,
    id: String,
    offset: u64,
    data: String,
    last: bool,
    durable: bool,
    final_key: Option<String>,
) -> Result<Value, String> {
    #[cfg(feature = "measure")]
    let entered = std::time::Instant::now();
    let base = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let flushed = tauri::async_runtime::spawn_blocking(move || {
        #[cfg(feature = "measure")]
        {
            native_measure::put_chunk(&base, &key, &id, offset, &data, last, durable, final_key.as_deref())
        }
        #[cfg(not(feature = "measure"))]
        {
            chunked_io::write_chunk_key(&base, &key, &id, offset, &data, last, durable, final_key.as_deref())
        }
    })
        .await
        .map_err(|e| format!("the write task failed: {}", e))??;
    #[cfg(feature = "measure")]
    native_measure::put_command_done(entered.elapsed().as_nanos() as u64);
    Ok(json!({ "flushed": flushed }))
}

/// Removes the temp file of a chunked write that did not finish.
#[tauri::command]
async fn abort_chunked(app: AppHandle, key: String, id: String) -> Result<(), String> {
    // Before the path lookup, so a failing lookup still drops the memory stage.
    let base = chunk_stage::drop_first(chunk_stage::process_stage(), &id, || app.path().app_data_dir().map_err(|e| e.to_string()))?;
    tauri::async_runtime::spawn_blocking(move || chunked_io::abort_chunk_key(&base, &key, &id))
        .await
        .map_err(|e| format!("the abort task failed: {}", e))?
}

/// Commits one memory-staged chunk (#1709) as `write_chunk` commits a base64 one,
/// and answers `{ "flushed": bool }`. The page posted the bytes over the WebView
/// message channel; `length` must equal the staged length. The stage is taken
/// before the data directory is looked up (see `chunk_stage::commit_staged_with`),
/// so any answer, an error included, leaves no entry behind for that commit (a frame that arrives after a wait ended
/// stays staged until a reload or age eviction; that answer is a stage fault, which latches, so no later put of the
/// page meets it). With `wait_ms`
/// (clamped to `chunk_stage::MAX_WAIT`; absent or 0 means no wait) a missing body
/// is waited for until it arrives, the write aborts or the time ends. Registered
/// on every target; nothing stages on desktop, so there it answers the first
/// fault (after `wait_ms`, when given).
#[tauri::command]
async fn stage_commit_chunk(
    app: AppHandle,
    key: String,
    id: String,
    offset: u64,
    length: u64,
    last: bool,
    durable: bool,
    final_key: Option<String>,
    wait_ms: Option<u64>,
) -> Result<Value, String> {
    let entered = std::time::Instant::now();
    // Fixed at command entry, so the wait never outlasts `wait_ms` however long the blocking pool queues it.
    let deadline = chunk_stage::wait_deadline(wait_ms, entered);
    let flushed = tauri::async_runtime::spawn_blocking(move || {
        #[cfg(feature = "measure")]
        {
            let bytes = chunk_stage::take_checked_wait(chunk_stage::process_stage(), &id, offset, length, deadline)?;
            let base = app.path().app_data_dir().map_err(|e| e.to_string())?;
            native_measure::put_staged_chunk(&base, &key, &id, offset, bytes, last, durable, final_key.as_deref())
        }
        #[cfg(not(feature = "measure"))]
        {
            chunk_stage::commit_staged_with(
                &durable_write::RealOps,
                chunk_stage::process_stage(),
                || app.path().app_data_dir().map_err(|e| e.to_string()),
                &key,
                &id,
                offset,
                length,
                deadline,
                last,
                durable,
                final_key.as_deref(),
            )
        }
    })
        .await
        .map_err(|e| format!("the write task failed: {}", e))??;
    #[cfg(feature = "measure")]
    native_measure::put_command_done(entered.elapsed().as_nanos() as u64);
    Ok(json!({ "flushed": flushed }))
}

/// Commits one memory-staged asset batch (#1709) as `put_assets_batch_b64` commits
/// a base64 one, and answers the same outcome list. The page posted the batch's
/// frames over the WebView message channel; `length` must equal the staged length.
/// The stage is taken before the data directory is looked up (see
/// `asset_batch::put_staged_assets_batch_with`), so any answer, an error included,
/// leaves no entry behind. Registered on every target; nothing stages on desktop,
/// so there it answers the first fault, and the page never calls it there.
#[tauri::command]
async fn stage_commit_assets_batch(app: AppHandle, id: String, length: u64) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        asset_batch::put_staged_assets_batch_with(
            chunk_stage::process_stage(),
            || app.path().app_data_dir().map_err(|e| e.to_string()),
            &id,
            length,
        )
    })
        .await
        .map_err(|e| format!("the write task failed: {}", e))?
}

/// Commits one memory-staged store2 batch (#1709) as `put_store2_units_b64` commits a
/// base64 one, and answers the same outcome list. The page posted the batch's frames
/// over the WebView message channel; `length` must equal the staged length. The stage
/// is taken before the length, the size cap and the data directory are checked (see
/// `store2_put_batch::put_staged_store2_units_with`), so any answer, an error
/// included, leaves no entry behind. The write is the base64 command's routine on
/// the taken bytes, with its key rules and held or Step 2 choice. Registered on every
/// target; nothing stages on desktop, so there it answers the first fault, and the
/// page never calls it there.
#[tauri::command]
async fn stage_commit_store2_units(app: AppHandle, id: String, length: u64) -> Result<Value, String> {
    #[cfg(feature = "measure")]
    let entered = std::time::Instant::now();
    let reply = tauri::async_runtime::spawn_blocking(move || {
        store2_put_batch::put_staged_store2_units_with(
            chunk_stage::process_stage(),
            || app.path().app_data_dir().map_err(|e| e.to_string()),
            &id,
            length,
            |base, bytes| {
                #[cfg(feature = "measure")]
                {
                    native_measure::put_batch_bytes(base, bytes)
                }
                #[cfg(not(feature = "measure"))]
                {
                    store2_put_batch::put_store2_units_core_bytes(&durable_write::RealOps, base, bytes)
                }
            },
        )
    })
        .await
        .map_err(|e| format!("the write task failed: {}", e))??;
    #[cfg(feature = "measure")]
    native_measure::put_command_done(entered.elapsed().as_nanos() as u64);
    Ok(reply)
}

/// One piece of a file under the app data directory, followed by the file's
/// total size and identity (see `chunked_io::TRAILER_BYTES`). The response is a
/// raw `Response`; the bridge delivers it as bytes, except that it serialises it
/// as a JSON number array when the custom-protocol IPC is blocked.
#[tauri::command]
async fn read_range(app: AppHandle, key: String, offset: u64, len: u64) -> Result<tauri::ipc::Response, String> {
    let base = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let bytes = tauri::async_runtime::spawn_blocking(move || chunked_io::read_key_range(&base, &key, offset, len))
        .await
        .map_err(|e| format!("the read task failed: {}", e))??;
    Ok(tauri::ipc::Response::new(bytes))
}

/// A thumbnail-sized RGBA preview of an over-limit avatar, decoded natively by key. The page
/// never passes a path: the key must be under `assets/` and resolves under the app data
/// directory. The reply is `status u8 | w u32 LE | h u32 LE | rgba` (see
/// `avatar_preview::encode_outcome`); a transient failure is an `Err` with a stable prefix
/// (`cancelled`, `busy`, `io:`, `refused key:`). `ticket` names the call for
/// `avatar_preview_cancel`. The decode cannot be aborted from outside, so cancel and the
/// deadline are checked inside the reader stack.
#[tauri::command]
async fn avatar_preview(app: AppHandle, key: String, short_side: u32, ticket: u64) -> Result<tauri::ipc::Response, String> {
    let base = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let bytes = tauri::async_runtime::spawn_blocking(move || avatar_preview::preview_key(&base, &key, short_side, ticket))
        .await
        .map_err(|e| format!("the preview task failed: {}", e))??;
    Ok(tauri::ipc::Response::new(bytes))
}

/// Asks the native preview of `ticket` to stop; a cancel that arrives first is remembered.
#[tauri::command]
fn avatar_preview_cancel(ticket: u64) {
    avatar_preview::slot::global_tickets().cancel(ticket);
}

/// `read_range` with the response as one base64 string of at most `chunked_io::TEXT_RANGE_MAX_BYTES` of
/// piece. Fork-local: the page uses it only while it is hidden on Android, because a frozen page receives
/// a string reply (delivered by script evaluation) but not a raw reply of 1 KiB or more. That depends on
/// Tauri's reply path (`ipc/protocol.rs`, `ipc/channel.rs`) as of Tauri 2.13.1; re-check it whenever Tauri is updated.
#[tauri::command]
async fn read_range_text(app: AppHandle, key: String, offset: u64, len: u64) -> Result<String, String> {
    let base = app.path().app_data_dir().map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || chunked_io::read_key_range_text(&base, &key, offset, len))
        .await
        .map_err(|e| format!("the read task failed: {}", e))?
}

/// Writes many asset files in one call. The body is raw frames
/// `[u32 LE keyLen][key][u32 LE dataLen][bytes]`; the result is one outcome per
/// frame in input order, each `ok` with `flushed` (`false` when a directory
/// flush it depends on failed). A body that is not raw or is malformed is refused
/// before any write. The base directory is the app data directory; the page
/// supplies no path.
#[tauri::command]
async fn put_assets_batch(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<Value, String> {
    let body = asset_batch::raw_body(request.body())?.to_vec();
    let base = app.path().app_data_dir().map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || asset_batch::put_assets_batch(&base, &body))
        .await
        .map_err(|e| format!("the write task failed: {}", e))?
}

/// `put_assets_batch` for the Android app, whose bridge sends a byte array as
/// JSON and so cannot deliver a raw body: `body` is the standard base64 of the
/// same frames. Invalid base64, a body above the batch cap and a malformed body
/// are refused before any write; the outcomes, key rules and flushes are those of
/// `put_assets_batch`. The base directory is the app data directory; the page
/// supplies no path.
#[tauri::command]
async fn put_assets_batch_b64(app: AppHandle, body: String) -> Result<Value, String> {
    let base = app.path().app_data_dir().map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || asset_batch::put_assets_batch_b64(&base, &body))
        .await
        .map_err(|e| format!("the write task failed: {}", e))?
}

/// Writes up to 256 framed store2 units, one after the other: each unit's temp
/// file is flushed and renamed into place, then, after all renames, one directory
/// flush runs per distinct directory (and one for the parent of each directory the
/// batch created), all before the reply. A unit whose key already holds a file is
/// kept and reported `exists`; the batch stops only at an `exists` or an error,
/// and every later unit is `skipped`. A unit whose directory flush failed is
/// reported written with `flushed: false` and does not stop the batch.
/// `body` is the standard base64 of the `put_assets_batch` frames.
/// A refused key, a repeated key, a malformed body or more than 256 units is a
/// whole-call error before any disk access (see `store2_put_batch`). The reply is
/// one object per unit and stays under Tauri's 8192-byte JSON eval threshold,
/// which keeps it deliverable to a hidden Android page: about 2 KB at the page's
/// cap of 64 units. The base directory is the app data directory.
#[tauri::command]
async fn put_store2_units_b64(app: AppHandle, body: String) -> Result<Value, String> {
    #[cfg(feature = "measure")]
    let entered = std::time::Instant::now();
    let base = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let reply = tauri::async_runtime::spawn_blocking(move || store2_put_batch::run_put_batch(&base, &body))
        .await
        .map_err(|e| format!("the write task failed: {}", e))??;
    #[cfg(feature = "measure")]
    native_measure::put_command_done(entered.elapsed().as_nanos() as u64);
    Ok(reply)
}

/// One chunk of a file written under the app data directory, as a raw body: the
/// chunk bytes are the body, and `x-risu-key` (percent-encoded), `x-risu-id`,
/// `x-risu-offset`, `x-risu-last` and `x-risu-durable` carry the rest, and the
/// last chunk may add `x-risu-final-key` (percent-encoded) (see
/// `asset_batch::write_chunk_raw`). The result is an outcome object, with
/// `flushed` on a durable write (see `asset_batch::Outcome`); a refused
/// key is `invalid`. A body that is not raw is refused with `not-raw:` and a bad
/// header with `malformed:`, both before the disk is touched.
#[tauri::command]
async fn write_chunk_raw(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<Value, String> {
    let (headers, bytes) = asset_batch::parse_raw_chunk(request.headers(), request.body())?;
    let base = app.path().app_data_dir().map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || asset_batch::write_chunk_raw(&base, &headers, &bytes))
        .await
        .map_err(|e| format!("the write task failed: {}", e))
}

/// Issues the page's store2 generation (see `store2_gate`). The wait for a write in
/// flight is bounded; a timeout is the typed `registration-timeout:` error and
/// issues nothing.
#[tauri::command]
async fn store2_register_page(app: AppHandle) -> Result<u64, String> {
    tauri::async_runtime::spawn_blocking(move || {
        app.state::<store2_gate::Store2Gate>()
            .register(store2_gate::REGISTRATION_DEADLINE)
    })
    .await
    .map_err(|e| format!("the registration task failed: {}", e))?
}

/// A whole `store2-commit` or `store2-fence` write as one raw call: the bytes are
/// the body, `x-risu-key` (percent-encoded) and `x-risu-gen` carry the rest. A body
/// that is not raw is refused with `not-raw:`. See `store2_gate` for the refusals.
#[tauri::command]
async fn store2_write_top_raw(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<Value, String> {
    let bytes = asset_batch::raw_body(request.body())?.to_vec();
    let (gen, key) = store2_gate::top_write_headers(request.headers())?;
    let base = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let flushed = tauri::async_runtime::spawn_blocking(move || {
        store2_gate::write_top(&app.state::<store2_gate::Store2Gate>(), &base, gen, &key, &bytes)
    })
    .await
    .map_err(|e| format!("the write task failed: {}", e))??;
    Ok(json!({ "flushed": flushed }))
}

/// One chunk of a gated `store2-commit` or `store2-fence` write, as `write_chunk`
/// sends it (base64) plus the generation and without a final key. Only the last
/// chunk decides; see `store2_gate::write_top_chunk_with`.
#[tauri::command]
async fn store2_write_top_chunk(
    app: AppHandle,
    gen: u64,
    key: String,
    id: String,
    offset: u64,
    data: String,
    last: bool,
) -> Result<Value, String> {
    let base = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let flushed = tauri::async_runtime::spawn_blocking(move || {
        store2_gate::write_top_chunk(&app.state::<store2_gate::Store2Gate>(), &base, gen, &key, &id, offset, &data, last)
    })
    .await
    .map_err(|e| format!("the write task failed: {}", e))??;
    Ok(json!({ "flushed": flushed }))
}

/// `store2_write_top_chunk` with a raw body, as `write_chunk_raw` sends a chunk
/// plus `x-risu-gen`. `x-risu-durable` is required by the shared header parser
/// and ignored (a gated write is always durable); a final key is refused.
#[tauri::command]
async fn store2_write_top_chunk_raw(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<Value, String> {
    let (headers, bytes) = asset_batch::parse_raw_chunk(request.headers(), request.body())?;
    if headers.final_key.is_some() {
        return Err("malformed: a gated chunk takes no final key".to_string());
    }
    let gen = store2_gate::generation_from_headers(request.headers())?;
    let base = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let flushed = tauri::async_runtime::spawn_blocking(move || {
        store2_gate::write_top_chunk_bytes(
            &app.state::<store2_gate::Store2Gate>(),
            &base,
            gen,
            &headers.key,
            &headers.id,
            headers.offset,
            &bytes,
            headers.last,
        )
    })
    .await
    .map_err(|e| format!("the write task failed: {}", e))??;
    Ok(json!({ "flushed": flushed }))
}

/// Removes `store2/` keys and `store2-fence` under one hold of the gate; the
/// result is one `{ key, outcome, error? }` entry per key. `store2-commit` is
/// refused.
#[tauri::command]
async fn store2_remove(app: AppHandle, gen: u64, keys: Vec<String>) -> Result<Value, String> {
    let base = app.path().app_data_dir().map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || {
        store2_gate::remove_with(&app.state::<store2_gate::Store2Gate>(), &base, gen, &keys)
    })
    .await
    .map_err(|e| format!("the remove task failed: {}", e))?
}

/// Reads many asset files; the response is one frame per key in key order
/// (`[u8 status][u32 LE len][bytes]`).
#[tauri::command]
async fn get_assets_batch(app: AppHandle, keys: Vec<String>) -> Result<tauri::ipc::Response, String> {
    let base = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let out = tauri::async_runtime::spawn_blocking(move || asset_batch::get_assets_batch(&base, &keys))
        .await
        .map_err(|e| format!("the read task failed: {}", e))?;
    Ok(tauri::ipc::Response::new(out))
}

/// Reads the store2 unit files of one `readUnits` call; the response is one frame per key in key order,
/// in the frame format and budgets of `get_assets_batch`. Fork-local. The page takes bytes only from
/// `ok` frames and reads every other key through `read_range`.
#[tauri::command]
async fn read_store2_units(app: AppHandle, keys: Vec<String>) -> Result<tauri::ipc::Response, String> {
    let base = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let out = tauri::async_runtime::spawn_blocking(move || store2_batch::get_store2_units(&base, &keys))
        .await
        .map_err(|e| format!("the read task failed: {}", e))??;
    Ok(tauri::ipc::Response::new(out))
}

/// Lists `assets/` as `[key, size in bytes]` pairs with the keys and order the
/// per-directory listing of the file store gives.
#[tauri::command]
async fn list_assets_sized(app: AppHandle) -> Result<Vec<(String, u64)>, String> {
    let base = app.path().app_data_dir().map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || asset_batch::list_assets_sized(&base))
        .await
        .map_err(|e| format!("the list task failed: {}", e))?
}

/// Whether `key` (empty: the app data directory) exists; see `app_fs::exists_key`.
/// Async so that no plugin lock is held while the app data directory is
/// resolved, which waits for the UI thread on Android. The file work runs on a
/// blocking worker thread.
#[tauri::command]
async fn app_fs_exists(app: AppHandle, key: String) -> Result<bool, String> {
    let base = app.path().app_data_dir().map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || app_fs::exists_key(&base, &key))
        .await
        .map_err(|e| format!("the exists task failed: {}", e))?
}

/// Creates the directory `key` and its missing ancestors; see `app_fs::mkdir_all_key`.
#[tauri::command]
async fn app_fs_mkdir_all(app: AppHandle, key: String) -> Result<(), String> {
    let base = app.path().app_data_dir().map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || app_fs::mkdir_all_key(&base, &key))
        .await
        .map_err(|e| format!("the mkdir task failed: {}", e))?
}

/// Removes the file, link or empty directory at `key`; see `app_fs::remove_key_guarded`,
/// which refuses the keys that only the store2 gate removes.
#[tauri::command]
async fn app_fs_remove(app: AppHandle, key: String) -> Result<(), String> {
    let base = app.path().app_data_dir().map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || app_fs::remove_key_guarded(&base, &key))
        .await
        .map_err(|e| format!("the remove task failed: {}", e))?
}

/// The boot sweep of leftover write temps in the app data directory and in the
/// listed directories; see `app_fs::StartupSweep::take_or_walk`. The walk and the
/// removals run natively on a blocking worker thread, so only the small report
/// crosses to the page. Every walk keeps the temps newer than its trigger minus a
/// margin: the walk that setup starts at process start, and a fresh walk for the
/// moment this call arrived. A call waits while the startup walk runs; that
/// walk's report goes to the boot that waited for it, or else to the first call
/// after it finished.
#[tauri::command]
async fn app_fs_sweep_write_temps(app: AppHandle, directories: Vec<String>) -> Result<app_fs::SweepReport, String> {
    // A page load drops every memory-staged chunk of an earlier page, before any path lookup.
    chunk_stage::process_stage().clear();
    // Taken before anything else: an earlier arrival only keeps more temps.
    let arrival = std::time::SystemTime::now();
    let base = app.path().app_data_dir().map_err(|e| e.to_string())?;
    // A `tauri::State` cannot move into the blocking closure, so the closure takes the state from the handle.
    // The slot is read on the worker: a job that opens after this point only writes temps newer than `arrival`.
    tauri::async_runtime::spawn_blocking(move || {
        let hold_assets = native_rtb_restore::asset_jobs_held();
        app.state::<app_fs::StartupSweep>().take_or_walk_holding(&base, &directories, arrival, hold_assets)
    })
        .await
        .map_err(|e| format!("the sweep task failed: {}", e))
}

/// The absolute app data directory, for building asset URLs. The page supplies no path.
#[tauri::command]
async fn app_data_dir_path(app: AppHandle) -> Result<String, String> {
    app.path()
        .app_data_dir()
        .map(|path| path.to_string_lossy().into_owned())
        .map_err(|e| e.to_string())
}

/// Whether this process follows the app's own restart. Every page life of the process gets the same answer.
#[tauri::command]
fn launch_was_restart(app: tauri::AppHandle) -> Result<bool, String> {
    restart_marker::restart_answer(&app)
}

#[tauri::command]
fn take_launch_inputs(state: tauri::State<'_, PendingLaunch>) -> Value {
    let taken = lock_pending(&state).drain();
    let files: Vec<String> = taken
        .files
        .iter()
        .map(|file| file.to_string_lossy().into_owned())
        .collect();
    json!({ "files": files, "urls": taken.urls })
}

#[tauri::command]
async fn streamed_fetch(
    id: String,
    url: String,
    headers: String,
    body: String,
    app: AppHandle,
    method: String,
    timeout_secs: Option<u64>,
    policy: Option<net_policy::NetPolicy>,
    chat_stop: Option<bool>,
    chat_target: Option<streamed_fetch::ChatTarget>,
    reply_owner: Option<reply_store::ReplyOwnerArg>,
) -> String {
    let registry = app
        .state::<streamed_fetch::FetchRegistry>()
        .inner()
        .clone();
    // Without `reply_owner` the store is not touched and the data directory is not resolved.
    let owner = reply_store::owned_reply_for(
        app.state::<reply_store::ReplyStore>().inner(),
        reply_owner,
        || app.path().app_data_dir().map_err(|e| e.to_string()),
    );
    let request = streamed_fetch::FetchRequest {
        id,
        url,
        headers,
        body,
        method,
        timeout_secs,
        policy,
        tags: streamed_fetch::stream_tags(chat_stop, chat_target),
        owner,
    };
    streamed_fetch::run_registered(&registry, request, |payload| {
        app.emit("streamed_fetch", &payload)
            .map_err(|e| e.to_string())
    })
    .await
}

// The native reply commands. By convention the page reads replies only through these: the
// record files are Rust's (`reply_store`) and the `native-reply` prefix is
// refused to the page's generic file commands. The list is an array that can
// carry blobs of up to 1 MiB, so it is a visible-page call. The body read
// answers one base64 string like `read_range_text`, so a frozen page receives it.
#[tauri::command]
async fn native_reply_list(app: AppHandle) -> Result<Vec<reply_store::ReplyListing>, String> {
    let base = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let store = app.state::<reply_store::ReplyStore>().inner().clone();
    tauri::async_runtime::spawn_blocking(move || store.list(&base))
        .await
        .map_err(|e| format!("the reply task failed: {}", e))?
}

#[tauri::command]
async fn native_reply_read_body(app: AppHandle, key: String, offset: u64, len: u64) -> Result<String, String> {
    let base = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let store = app.state::<reply_store::ReplyStore>().inner().clone();
    tauri::async_runtime::spawn_blocking(move || store.read_body(&base, &key, offset, len))
        .await
        .map_err(|e| format!("the reply task failed: {}", e))?
}

// The raw partial body of a record that did not finish: the same reply shape as
// the body read, refused unless the listing carries `partialBytes`.
#[tauri::command]
async fn native_reply_read_partial(app: AppHandle, key: String, offset: u64, len: u64) -> Result<String, String> {
    let base = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let store = app.state::<reply_store::ReplyStore>().inner().clone();
    tauri::async_runtime::spawn_blocking(move || store.read_partial(&base, &key, offset, len))
        .await
        .map_err(|e| format!("the reply task failed: {}", e))?
}

#[tauri::command]
async fn native_reply_consume(app: AppHandle, key: String) -> Result<reply_store::RemoveOutcome, String> {
    let base = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let store = app.state::<reply_store::ReplyStore>().inner().clone();
    tauri::async_runtime::spawn_blocking(move || store.consume(&base, &key))
        .await
        .map_err(|e| format!("the reply task failed: {}", e))?
}

#[tauri::command]
async fn native_reply_discard(app: AppHandle, key: String) -> Result<reply_store::RemoveOutcome, String> {
    let base = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let store = app.state::<reply_store::ReplyStore>().inner().clone();
    tauri::async_runtime::spawn_blocking(move || store.discard(&base, &key))
        .await
        .map_err(|e| format!("the reply task failed: {}", e))?
}

#[tauri::command]
async fn native_reply_park(app: AppHandle, key: String) -> Result<(), String> {
    let base = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let store = app.state::<reply_store::ReplyStore>().inner().clone();
    tauri::async_runtime::spawn_blocking(move || store.park(&base, &key))
        .await
        .map_err(|e| format!("the reply task failed: {}", e))?
}

// Stops the owned request of a reply key and discards its record, for a message
// the user deleted while the reply was still running.
#[tauri::command]
async fn native_reply_cancel(
    app: AppHandle,
    key: String,
    registry: tauri::State<'_, streamed_fetch::FetchRegistry>,
) -> Result<reply_store::CancelOutcome, String> {
    let base = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let store = app.state::<reply_store::ReplyStore>().inner().clone();
    let registry = registry.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        store.retire_owned(
            &base,
            &key,
            |reply_key| registry.cancel_owned(reply_key),
            std::time::Duration::from_secs(2),
            std::time::Duration::from_millis(10),
        )
    })
    .await
    .map_err(|e| format!("the reply task failed: {}", e))?
}

#[tauri::command]
fn cancel_streamed_fetch(id: String, registry: tauri::State<'_, streamed_fetch::FetchRegistry>) {
    registry.cancel(&id);
}

// This app has one window; another webview's load would cancel its live streams.
// A request whose reply record is open is spared: it has no reader on the new
// page, so it runs to its end into its record (the notification Stop still stops it).
#[tauri::command]
fn cancel_all_streamed_fetch(registry: tauri::State<'_, streamed_fetch::FetchRegistry>) {
    registry.cancel_all();
}

// Called on the Android main thread by the keep-alive Stop (MC-1435): it aborts
// only the requests the page marked as the chat's, takes one mutex and does no
// I/O. It does not touch the JNI environment. A panic gives -1.
#[cfg(target_os = "android")]
#[no_mangle]
pub extern "system" fn Java_io_github_yor42_risutanium_NativeStreams_cancelChatStreams(
    _env: *mut std::ffi::c_void,
    _class: *mut std::ffi::c_void,
) -> i32 {
    match std::panic::catch_unwind(streamed_fetch::cancel_process_chat_streams) {
        Ok(count) => i32::try_from(count).unwrap_or(i32::MAX),
        Err(_) => -1,
    }
}

// The reply-notice JNI (CHORE-722 stage 3). Each call takes one atomic or one
// short hub lock, does no I/O and does not touch the JNI environment; a panic
// gives -1. `setHostVisibility`: 0 unknown, 1 visible, 2 hidden, answers the
// state or -1. `armReplyNotice`: flags >= 0 arms (bit 0 = notifications on),
// -1 disarms; answers the poll answer or -1. `pollReplyOutcome`: 1 done
// announced, 2 failed announced, 3 quiet (each once), 4 armed unbound,
// 0 pending, -1 absent.
#[cfg(target_os = "android")]
#[no_mangle]
pub extern "system" fn Java_io_github_yor42_risutanium_NativeStreams_setHostVisibility(
    _env: *mut std::ffi::c_void,
    _class: *mut std::ffi::c_void,
    state: i32,
) -> i32 {
    reply_notice::guarded(|| reply_notice::set_host_visibility(&reply_notice::process_notices(), state))
}

#[cfg(target_os = "android")]
#[no_mangle]
pub extern "system" fn Java_io_github_yor42_risutanium_NativeStreams_armReplyNotice(
    _env: *mut std::ffi::c_void,
    _class: *mut std::ffi::c_void,
    token: i32,
    flags: i32,
) -> i32 {
    reply_notice::guarded(|| reply_notice::process_notices().arm(token, flags))
}

#[cfg(target_os = "android")]
#[no_mangle]
pub extern "system" fn Java_io_github_yor42_risutanium_NativeStreams_pollReplyOutcome(
    _env: *mut std::ffi::c_void,
    _class: *mut std::ffi::c_void,
    token: i32,
) -> i32 {
    reply_notice::guarded(|| reply_notice::process_notices().poll(token))
}

// The native import's keep-alive poll. It reads two atomics, does no I/O and
// does not touch the JNI environment: the bytes the running copy has written,
// or -1 when nothing is copying. A panic gives -1.
#[cfg(target_os = "android")]
#[no_mangle]
pub extern "system" fn Java_io_github_yor42_risutanium_NativeStreams_nativeImportCopiedBytes(
    _env: *mut std::ffi::c_void,
    _class: *mut std::ffi::c_void,
) -> i64 {
    std::panic::catch_unwind(native_import::copied_bytes).unwrap_or(-1)
}

// The native export's keep-alive poll, with the same shape: the bytes the
// running export has written, or -1 when no export writes. It never takes the
// export slot lock, which the URI open holds across the plugin call.
#[cfg(target_os = "android")]
#[no_mangle]
pub extern "system" fn Java_io_github_yor42_risutanium_NativeStreams_nativeExportActiveBytes(
    _env: *mut std::ffi::c_void,
    _class: *mut std::ffi::c_void,
) -> i64 {
    std::panic::catch_unwind(native_export::active_bytes).unwrap_or(-1)
}

// The native restore's keep-alive poll, with the same shape: the body bytes the
// running restore has copied, or -1 when no restore copies. Atomics only: no
// lock, no I/O, so a copy in flight never blocks the poll. A panic answers -1.
#[cfg(target_os = "android")]
#[no_mangle]
pub extern "system" fn Java_io_github_yor42_risutanium_NativeStreams_nativeRestoreCopiedBytes(
    _env: *mut std::ffi::c_void,
    _class: *mut std::ffi::c_void,
) -> i64 {
    std::panic::catch_unwind(native_rtb_restore::copied_bytes).unwrap_or(-1)
}

// The restore's planned total, read the same way: the sum of the queued sizes
// while a restore copies, or -1 when none does or on panic. Atomics only.
#[cfg(target_os = "android")]
#[no_mangle]
pub extern "system" fn Java_io_github_yor42_risutanium_NativeStreams_nativeRestorePlannedBytes(
    _env: *mut std::ffi::c_void,
    _class: *mut std::ffi::c_void,
) -> i64 {
    std::panic::catch_unwind(native_rtb_restore::planned_bytes).unwrap_or(-1)
}

// The binary stage (#1696, #1709). The exports exist in every Android build; a
// build whose library lacks them answers `UnsatisfiedLinkError`, which the Kotlin
// probe turns into "unavailable". `stageChunk` copies the frame
// out of the Java array and stages it (see `chunk_stage::stage_frame_with`). The
// answer packs the page's sequence number and the status. A JNI failure clears
// any pending exception and answers a read failure. Bytes are never logged.

/// The same bytes as `buf`, typed as the signed bytes JNI copies into. `u8` and
/// `i8` match in size, alignment and validity, and the borrow is the same.
#[cfg(target_os = "android")]
fn as_jbytes(buf: &mut [u8]) -> &mut [i8] {
    unsafe { std::slice::from_raw_parts_mut(buf.as_mut_ptr().cast::<i8>(), buf.len()) }
}

#[cfg(target_os = "android")]
fn clear_pending_exception(env: &jni::JNIEnv) {
    if env.exception_check().unwrap_or(false) {
        let _ = env.exception_clear();
    }
}

#[cfg(target_os = "android")]
#[no_mangle]
pub extern "system" fn Java_io_github_yor42_risutanium_NativeStreams_stageAvailable(
    _env: jni::JNIEnv,
    _class: jni::objects::JClass,
) -> jni::sys::jint {
    1
}

#[cfg(target_os = "android")]
#[no_mangle]
pub extern "system" fn Java_io_github_yor42_risutanium_NativeStreams_stageChunk(
    env: jni::JNIEnv,
    _class: jni::objects::JClass,
    frame: jni::objects::JByteArray,
) -> jni::sys::jlong {
    std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        let len = match env.get_array_length(&frame) {
            Ok(len) if len >= 0 => len as usize,
            _ => {
                clear_pending_exception(&env);
                return chunk_stage::pack_result(0, chunk_stage::STATUS_READ_FAILED);
            }
        };
        chunk_stage::stage_frame_with(chunk_stage::process_stage(), std::time::Instant::now(), len, |start, buf| {
            env.get_byte_array_region(&frame, start as jni::sys::jsize, as_jbytes(buf)).map_err(|_| {
                clear_pending_exception(&env);
            })
        })
    }))
    .unwrap_or_else(|_| chunk_stage::pack_result(0, chunk_stage::STATUS_PANIC))
}

/// The plugins every target registers, in registration order. This is the only place the fs plugin is registered: a
/// later registration under the same name would replace it. Android adds the saf-tree plugin, which refuses every page
/// invoke and carries the Rust side of the Kotlin document-tree verbs.
pub fn app_plugins<R: tauri::Runtime>(builder: tauri::Builder<R>, target_os: &str) -> tauri::Builder<R> {
    let builder = builder
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_opener::Builder::new().open_js_links_on_click(false).build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_os::init())
        .plugin(fs_guard::Guarded::new(tauri_plugin_fs::init::<R>(), fs_guard::for_os(target_os)));
    if target_os == "android" {
        builder.plugin(saf_tree::plugin::init::<R>())
    } else {
        builder
    }
}

// A test binary that builds a mock app needs the common-controls manifest dependency on Windows, which the real
// build gets from the resource file.
#[cfg(all(test, windows, target_env = "msvc"))]
#[used]
#[link_section = ".drectve"]
static TEST_MANIFEST: [u8; 168] = *b" /MANIFESTDEPENDENCY:\"type='win32' name='Microsoft.Windows.Common-Controls' version='6.0.0.0' processorArchitecture='*' publicKeyToken='6595b64144ccf1df' language='*'\" ";

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // A login start is turned into a plain child before anything else runs, so no later step sees its flag.
    #[cfg(desktop)]
    let login_start = login_launch::at_start();
    // The command line is consumed once per process chain: a relaunch finds the
    // marker and starts with an empty queue. This runs before any thread starts.
    #[cfg(desktop)]
    let relaunched = launch_inputs::argv_gate(|name| std::env::var_os(name));
    #[cfg(desktop)]
    let cold_launch = {
        // Only a process started by this app's own restart sees the marker;
        // nothing else this process spawns carries it.
        std::env::remove_var(launch_inputs::LAUNCH_CONSUMED_ENV);
        if relaunched {
            LaunchInputs::default()
        } else {
            let cwd = std::env::current_dir().ok();
            launch_inputs::classify(std::env::args_os(), cwd.as_deref())
        }
    };
    #[cfg(not(desktop))]
    let cold_launch = LaunchInputs::default();

    let mut builder = tauri::Builder::default()
        .manage(PendingLaunch(Mutex::new(cold_launch)))
        .manage(store2_gate::Store2Gate::new())
        .manage(streamed_fetch::process_registry())
        .manage(reply_store::ReplyStore::new())
        .manage(app_fs::StartupSweep::new())
        .manage(folder_fs::roots::new_state())
        .manage(folder_fs::grants::new_state())
        .manage(sync_folder::record::SyncState::new())
        .manage(sync_folder::session::SessionState::new())
        .manage(desktop_shell::DesktopShell::new())
        .manage(own_programs::new_state());

    #[cfg(desktop)]
    {
        builder = builder.manage(login_launch::LoginLaunch::new(login_start));
        // Every close of the main window is prevented and decided by the shell; a document commit clears its ready flag.
        builder = builder
            .on_window_event(|window, event| desktop_shell::on_window_event(window, event))
            .on_page_load(|webview, payload| desktop_shell::on_page_load(webview, payload));
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            // A process that is quitting queues, grants and reveals nothing: it is about to exit.
            if desktop_shell::on_second_launch(desktop_shell::is_quitting(app)) == desktop_shell::SecondLaunch::Drop {
                return;
            }
            // A clicked Windows notice arrives as a second launch that carries the notice's link.
            #[cfg(windows)]
            let notice = args.iter().skip(1).find_map(|arg| launch_inputs::notice_key_of(arg)).map(str::to_string);
            queue_launch_inputs(
                app,
                launch_inputs::classify(args.into_iter().map(Into::into), Some(std::path::Path::new(&cwd))),
            );
            quick_chat_shortcut::reveal_main_window(app);
            #[cfg(windows)]
            if let Some(key) = notice {
                win_notice::on_launch(app, &key);
            }
        }));
        // Right after single-instance, so a second launch ends before it could take a marker. The setup runs inside
        // Builder::build, before any webview exists, so the restart answer is decided before the page can ask.
        builder = builder.plugin(restart_marker::take_plugin(relaunched));
        // tauri-plugin-deep-link and tauri-plugin-updater are excluded for Android/iOS
        // at the Cargo.toml dependency level (`cfg(not(any(target_os = "android", target_os = "ios")))`
        // / the macos/windows/linux-only cfg on deep-link) — registering them unconditionally
        // below would fail to compile on those targets, since the crates aren't even pulled in.
        builder = builder
            .plugin(tauri_plugin_deep_link::init())
            .plugin(tauri_plugin_updater::Builder::new().build());
        // After single-instance, so a second launch normally exits first, and not in
        // `app_plugins`: plugin setups run inside `Builder::build`, before any webview exists, which is the
        // point from which the roots file must already be held.
        #[cfg(windows)]
        {
            builder = builder.plugin(folder_fs::roots::hold_plugin());
        }
        // After `.manage(grants::new_state())` above and, like the roots hold, before any webview exists: on
        // Windows the grants file is held from this setup until the exit hook below. Every desktop OS loads it.
        builder = builder.plugin(folder_fs::grants_file::store_plugin());
    }

    // A document commit of the main window revokes the sync session: the page that held its keys is
    // gone. Desktop does this in its own page load handler.
    if cfg!(target_os = "android") {
        builder = builder.on_page_load(|webview, payload| {
            if webview.label() == "main" && payload.event() == tauri::webview::PageLoadEvent::Started {
                sync_folder::session::revoke_on_reload(webview.app_handle());
            }
        });
    }

    // The context is built here so that a login start can create the main window hidden. The shell shows it again
    // at the end of its setup unless the tray is the way back.
    #[cfg_attr(mobile, allow(unused_mut))]
    let mut context = tauri::generate_context!();
    #[cfg(desktop)]
    login_launch::create_hidden(context.config_mut(), login_start, login_launch::HIDDEN_START_ENABLED);

    app_plugins(builder, std::env::consts::OS)
        .setup(|app| {
            quick_chat_shortcut::install(app.handle());
            #[cfg(desktop)]
            desktop_shell::setup(app.handle());
            #[cfg(desktop)]
            login_launch::repair_at_start(app.handle());
            // The guard releases the notices on every exit that drops Tauri's resources.
            #[cfg(windows)]
            {
                win_notice::install(app.handle());
                win_notice::ExitGuard::add(app.handle(), win_notice::release);
            }
            #[cfg(target_os = "linux")]
            appimage_register::run(app.handle());
            // The write-temp walk starts with the process so that the boot does not wait on it.
            // The base is resolved on the worker: on Android that waits for the UI thread.
            #[cfg(any(desktop, target_os = "android"))]
            {
                let handle = app.handle().clone();
                let spawned = std::thread::Builder::new().name("risu-startup-sweep".into()).spawn(move || {
                    handle
                        .state::<app_fs::StartupSweep>()
                        .run(|| handle.path().app_data_dir().map_err(|e| e.to_string()));
                });
                if let Err(e) = spawned {
                    app.state::<app_fs::StartupSweep>().fail(format!("could not start the startup sweep thread: {}", e));
                }
            }
            // No startup walk runs on another target: end the wait so calls walk fresh.
            #[cfg(not(any(desktop, target_os = "android")))]
            app.state::<app_fs::StartupSweep>().fail("no startup sweep on this target".to_string());
            if let Some(state) = app.try_state::<PendingLaunch>() {
                let files = lock_pending(&state).files.clone();
                allow_launch_files(app.handle(), &files);
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            take_launch_inputs,
            launch_was_restart,
            quick_chat_shortcut::quick_chat_shortcut_set,
            quick_chat_shortcut::quick_chat_shortcut_clear,
            quick_chat_shortcut::quick_chat_shortcut_status,
            quick_chat_shortcut::quick_chat_shortcut_check,
            quick_chat_window::quick_chat_compact_enter,
            quick_chat_window::quick_chat_compact_leave,
            desktop_shell::desktop_shell_get_prefs,
            desktop_shell::desktop_shell_set_prefs,
            desktop_shell::desktop_shell_set_menu,
            desktop_shell::desktop_shell_page_ready,
            desktop_shell::desktop_quit_confirm,
            login_launch::desktop_login_get,
            login_launch::desktop_login_set,
            read_env_secret,
            own_programs::mcp_own_program_allow,
            write_durable,
            put_assets_batch,
            put_assets_batch_b64,
            put_store2_units_b64,
            write_chunk_raw,
            store2_register_page,
            store2_write_top_raw,
            store2_write_top_chunk,
            store2_write_top_chunk_raw,
            store2_remove,
            get_assets_batch,
            read_store2_units,
            list_assets_sized,
            app_fs_exists,
            app_fs_mkdir_all,
            app_fs_remove,
            app_fs_sweep_write_temps,
            app_data_dir_path,
            free_space::app_data_free_bytes,
            write_chunk,
            stage_commit_chunk,
            stage_commit_assets_batch,
            stage_commit_store2_units,
            abort_chunked,
            read_range,
            read_range_text,
            avatar_preview,
            avatar_preview_cancel,
            export_append::export_append_b64,
            native_import::native_import_open_uri,
            native_import::native_import_open_path,
            native_import::native_import_sample,
            native_import::native_import_list,
            native_import::native_import_plan,
            native_import::native_import_copy,
            native_import::native_import_status,
            native_import::native_import_close,
            native_rtb_restore::native_rtb_restore_open_uri,
            native_rtb_restore::native_rtb_restore_plan,
            native_rtb_restore::native_rtb_restore_unseal,
            native_rtb_restore::native_rtb_restore_start,
            native_rtb_restore::native_rtb_restore_status,
            native_rtb_restore::native_rtb_restore_abort,
            native_rtb_restore::native_rtb_restore_close,
            native_export::native_export_open_path,
            native_export::native_export_open_uri,
            native_export::native_export_seal,
            native_export::native_export_keys,
            native_export::native_export_take,
            native_export::native_export_start,
            native_export::native_export_status,
            native_export::native_export_boot,
            native_export::native_export_abort,
            native_export::native_export_close,
            rtb_native::rtb_native_begin,
            rtb_native::rtb_native_open_uri,
            rtb_native::rtb_native_open_path,
            rtb_native::rtb_native_put_b64,
            rtb_native::rtb_native_put_raw,
            rtb_native::rtb_native_assets,
            rtb_native::rtb_native_finish,
            rtb_native::rtb_native_abort,
            rtb_native::rtb_native_boot,
            native_asset::native_asset_fill,
            streamed_fetch,
            cancel_streamed_fetch,
            cancel_all_streamed_fetch,
            native_reply_list,
            native_reply_read_body,
            native_reply_read_partial,
            native_reply_consume,
            native_reply_discard,
            native_reply_park,
            native_reply_cancel,
            folder_fs::commands::folder_pick,
            folder_fs::commands::folder_retain,
            folder_fs::commands::folder_forget,
            folder_fs::commands::folder_forget_all,
            folder_fs::commands::folder_check_root,
            folder_fs::commands::folder_list,
            folder_fs::commands::folder_walk,
            folder_fs::commands::folder_read_many,
            folder_fs::commands::folder_hash,
            folder_fs::commands::folder_write,
            folder_fs::commands::folder_move,
            folder_fs::commands::folder_delete,
            folder_fs::commands::folder_remove_temp,
            folder_fs::commands::folder_writes_outstanding,
            folder_fs::commands::folder_grant_pick,
            folder_fs::commands::folder_grant_create,
            folder_fs::commands::folder_grant_narrow,
            folder_fs::commands::folder_grant_revoke,
            folder_fs::commands::folder_grants_revoke_subject,
            folder_fs::commands::folder_grants_revoke_all,
            folder_fs::commands::folder_grants_list,
            folder_fs::commands::folder_run_open,
            folder_fs::commands::folder_run_close,
            folder_fs::commands::folder_page_reset,
            folder_fs::commands::folder_grant_always_set,
            folder_fs::commands::folder_grant_always_clear,
            folder_fs::commands::folder_grants_clear_delete_always,
            sync_folder::pick::sync_folder_pick,
            sync_folder::pick::sync_folder_forget,
            sync_folder::pick::sync_folder_status,
            sync_folder::pick::sync_folder_set_name,
            sync_folder::removed::sync_folder_removed_save,
            // Registered ahead of the first page caller (S7); desktop only, and only on the bound folder.
            sync_folder::slots::sync_folder_slots_list,
            sync_folder::slots::sync_folder_init_begin,
            sync_folder::slots::sync_folder_init_commit,
            sync_folder::slots::sync_folder_slot_publish,
            sync_folder::slots::sync_folder_slots_prune,
            sync_folder::session::sync_folder_session_open,
            sync_folder::session::sync_folder_session_close,
            sync_folder::view::sync_folder_view,
            sync_folder::view::sync_folder_read_objects,
            sync_folder::view::sync_folder_need,
            sync_folder::view::sync_folder_locate,
            sync_folder::view::sync_folder_leaf_head,
            sync_folder::push::sync_folder_push_begin,
            sync_folder::push::sync_folder_put_objects,
            sync_folder::push::sync_folder_obj_open,
            sync_folder::push::sync_folder_obj_write,
            sync_folder::push::sync_folder_obj_close,
            sync_folder::push::sync_folder_hash_assets,
            sync_folder::push::sync_folder_put_assets,
            sync_folder::push::sync_folder_base_read,
            sync_folder::push::sync_folder_recover,
            sync_folder::push::sync_folder_push_prepare,
            sync_folder::push::sync_folder_push_publish_root,
            sync_folder::push::sync_folder_push_verify,
            sync_folder::push::sync_folder_push_advance,
            sync_folder::push::sync_folder_repair_begin,
            sync_folder::push::sync_folder_repair_end,
            sync_folder::gc::sync_folder_sweep,
            sync_folder::clean::sync_folder_clean_list,
            sync_folder::clean::sync_folder_clean_apply,
            sync_folder::check::sync_folder_check_begin,
            sync_folder::check::sync_folder_check_step,
            sync_folder::pull::sync_folder_pull_begin,
            sync_folder::pull::sync_folder_pull_add_replacing,
            sync_folder::pull::sync_folder_pull_drop,
            sync_folder::pull::sync_folder_pull_committing,
            sync_folder::pull::sync_folder_pull_uncommit,
            sync_folder::pull::sync_folder_pull_landed,
            sync_folder::pull::sync_folder_choice_drop,
            sync_folder::pull::sync_folder_held_side,
            sync_folder::pull::sync_folder_pull_side_started,
            sync_folder::pull::sync_folder_pull_item_failed,
            sync_folder::pull::sync_folder_pull_advance,
            sync_folder::pull::sync_folder_stage_objects,
            sync_folder::pull::sync_folder_stage_read,
            sync_folder::pull::sync_folder_pull_free,
            sync_folder::pull::sync_folder_pull_probe_keys,
            sync_folder::pull::sync_folder_pull_flush,
            // Stands this late because its `cfg` attribute closes a bracket, where the handler-list source scans stop.
            #[cfg(windows)]
            win_notice::win_notice_state,
            // Measurement builds only, and last: the handler-list source scans read up to the first `]`.
            #[cfg(feature = "measure")]
            native_measure::measure_put_status,
            #[cfg(feature = "measure")]
            native_measure::measure_put_reset,
            #[cfg(feature = "measure")]
            native_measure::measure_asset_status,
            #[cfg(feature = "measure")]
            native_measure::measure_asset_reset,
            #[cfg(feature = "measure")]
            native_measure::measure_put_step1,
            #[cfg(feature = "measure")]
            native_measure::measure_put_step2,
            #[cfg(feature = "measure")]
            measure_bakeoff::measure_bakeoff_run,
            #[cfg(feature = "measure")]
            native_measure::measure_stage_status,
            #[cfg(feature = "measure")]
            desktop_shell::measure_desktop_shell,
            #[cfg(all(feature = "measure", target_os = "android"))]
            native_measure::measure_restore_log_write,
            #[cfg(all(feature = "measure", target_os = "android"))]
            saf_tree::selftest::saf_selftest,
            #[cfg(all(feature = "measure", target_os = "android"))]
            saf_tree::measure_release::saf_measure_release,
            #[cfg(all(feature = "measure", target_os = "android"))]
            sync_folder::selftest_saf::sync_folder_saf_selftest,
            #[cfg(all(feature = "measure", target_os = "android"))]
            saf_tree::measure_hold::saf_measure_hold_write
        ])
        .build(context)
        .expect("error while building tauri application")
        .run(|_app, _event| {
            // Every Tauri restart passes this event before its child is spawned; the next start takes the marker.
            // A failed write cannot hold the restart back, so it is logged and the restart proceeds.
            #[cfg(desktop)]
            if let tauri::RunEvent::ExitRequested { code, .. } = &_event {
                // Every exit request is allowed; nothing here calls prevent_exit.
                let desktop_shell::ExitPolicy::Allow = desktop_shell::exit_policy(*code);
                if restart_marker::restart_requested(*code, tauri::RESTART_EXIT_CODE) {
                    if let Err(error) =
                        restart_marker::record_restart(_app.path().app_cache_dir(), restart_marker::now_ms())
                    {
                        eprintln!("the restart marker was not written: {}", error);
                    }
                }
            }
            // Set at exit so a restart child inherits it and a plain exit spawns
            // nothing afterwards. If request_exit fails, tauri restarts without
            // running this callback and the argv file may import once more. Runtime
            // threads exist here; accepted because only the restart child starts after.
            #[cfg(desktop)]
            if let tauri::RunEvent::Exit = _event {
                std::env::set_var(launch_inputs::LAUNCH_CONSUMED_ENV, "1");
                quick_chat_shortcut::release_shortcut_at_exit(_app);
                // The owed grants-file write, then the release of its hold, before the restart spawn below.
                if let Some(state) = _app.try_state::<folder_fs::grants::GrantsLock>() {
                    folder_fs::grants_file::exit_attempt(&state, &durable_write::RealOps);
                }
            }
            // Before the restart spawn: the child's open of the roots file would otherwise overlap the
            // parent's hold. The state stays `NotHeld`, so a command already dispatched cannot reopen
            // and create the file.
            #[cfg(windows)]
            if let tauri::RunEvent::Exit = _event {
                if let Some(state) = _app.try_state::<folder_fs::roots::RootsLock>() {
                    folder_fs::roots::release_for_exit(&state);
                }
            }
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { .. } = &_event {
                desktop_shell::reveal_main(_app);
            }
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Opened { urls } = _event {
                let cwd = std::env::current_dir().ok();
                let mut inputs = LaunchInputs::default();
                for url in urls {
                    if url.scheme() == "file" {
                        if let Some(file) = url
                            .to_file_path()
                            .ok()
                            .and_then(|path| launch_inputs::file_input(&path, cwd.as_deref()))
                        {
                            inputs.files.push(file);
                        }
                    } else if launch_inputs::is_deep_link(url.as_str()) {
                        inputs.urls.push(url.to_string());
                    }
                }
                queue_launch_inputs(_app, inputs);
            }
        });
}

#[cfg(test)]
mod dependency_guard_tests {
    // Desktop must stay on the platform-native TLS backend even though tauri-plugin-http also enables
    // rustls for reqwest. The builder prints its backend choice only while both TLS features are on,
    // so a failure here also appears if a dependency stops enabling rustls; check the real cause with
    // `cargo tree -e features -i reqwest` before changing this test.
    #[cfg(not(target_os = "android"))]
    #[test]
    fn desktop_reqwest_keeps_native_tls_backend() {
        let shown = format!("{:?}", reqwest::Client::builder());
        assert!(shown.contains("tls_backend: Default"), "unexpected reqwest builder: {}", shown);
    }
}
