//! The native fill of a picked asset (#1145). The page's chunk writer has already
//! created the empty temp of a write (`chunked_io`, chunk 0 with no bytes); this
//! module opens a `content://` URI of another app read-only, copies its bytes into
//! that temp and answers the SHA-256 of exactly the bytes it appended. The asset
//! bytes never cross the invoke bridge: only the URI, a size, a few small windows
//! the page read from its own `File`, and the answer do.
//!
//! The command is stateless. It never creates, renames or removes a file and never
//! touches the final key: the page names the key from the digest, notes it, and
//! finishes or aborts the write through `chunked_io` as for any other chunked
//! write. The finish appends an empty last chunk at the length this module
//! reported, and `FileOps::append` refuses any other temp length, so a temp that
//! does not hold exactly the hashed bytes never becomes an asset. Assets are not
//! durable writes, so nothing here flushes the temp.
//!
//! Every refusal and failure the fill itself meets is an answer, never a panic and
//! never a partly renamed file: `{ status, detail }` with `status` one of the
//! `Status` names. Malformed arguments, an unresolvable app data directory and a
//! failed worker reject the invoke instead. The page treats a rejection and any
//! answer other than `ok` alike, as "use the page route", and removes the temp with
//! `abort_chunked`; the only reason it shows the user is `storageFull`.
//!
//! The source and the temp are reached through two seams (`RangeSource`,
//! `TempOps`), so every rule runs on the host in tests.

use crate::durable_write::resolve_key;
use crate::native_import::{FileSource, RangeSource};
use crate::store2_gate::ungated_write_refusal;
use base64::{engine::general_purpose, Engine as _};
use serde::Deserialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::HashSet;
use std::fs;
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

/// The size of the pieces the source is copied in.
pub(crate) const PIECE_BYTES: usize = 1024 * 1024;
/// The largest source this command copies; a larger one answers `overBound`.
pub(crate) const MAX_SOURCE_BYTES: u64 = 1024 * 1024 * 1024;
/// The most windows a call may carry, and the most bytes in one window.
pub(crate) const MAX_WINDOWS: usize = 8;
pub(crate) const MAX_WINDOW_BYTES: usize = 4096;
/// The prefix every key this command fills under must carry.
const ASSET_PREFIX: &str = "assets/";

/// Why a fill ended. `Ok` is the only answer after which the temp holds the
/// source's bytes; after any other the page removes the temp.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Status {
    Ok,
    /// The request is malformed or names a key, id or URI this command never
    /// fills from or into, or the same temp is being filled already. Nothing on
    /// disk was opened.
    Refused,
    /// The temp is missing, or it stopped being the file this call opened.
    TempGone,
    /// The temp is not empty, not a regular file, or its length stopped matching
    /// the bytes this call appended (another writer).
    TempState,
    OpenFailed,
    OverBound,
    /// The source's size or one of the page's windows differs before the copy.
    Mismatch,
    /// The source changed during or after the copy.
    Changed,
    SourceRead,
    WriteFailed,
    StorageFull,
}

impl Status {
    pub(crate) fn name(self) -> &'static str {
        match self {
            Status::Ok => "ok",
            Status::Refused => "refused",
            Status::TempGone => "tempGone",
            Status::TempState => "tempState",
            Status::OpenFailed => "openFailed",
            Status::OverBound => "overBound",
            Status::Mismatch => "mismatch",
            Status::Changed => "changed",
            Status::SourceRead => "sourceRead",
            Status::WriteFailed => "writeFailed",
            Status::StorageFull => "storageFull",
        }
    }
}

/// A failed fill: the reason and a short text for logs.
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Failure {
    pub(crate) status: Status,
    pub(crate) detail: String,
}

fn fail<T>(status: Status, detail: impl Into<String>) -> Result<T, Failure> {
    Err(Failure { status, detail: detail.into() })
}

/// The bytes a fill appended and their digest.
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Filled {
    pub(crate) length: u64,
    /// 64 lowercase hex digits.
    pub(crate) digest: String,
    pub(crate) timings: Timings,
}

#[derive(Debug, Default, PartialEq, Eq)]
pub(crate) struct Timings {
    pub(crate) open: Duration,
    pub(crate) read: Duration,
    pub(crate) hash: Duration,
    pub(crate) write: Duration,
    pub(crate) total: Duration,
}

/// One window of the page's own `File`, as the page sends it.
#[derive(Clone, Debug, Deserialize)]
pub struct WindowArg {
    pub offset: u64,
    /// The window's bytes as base64 text.
    pub data: String,
}

/// A window with its bytes decoded.
#[derive(Clone, Debug)]
pub(crate) struct Window {
    pub(crate) offset: u64,
    pub(crate) bytes: Vec<u8>,
}

/// Decodes and bounds the page's windows: at most `MAX_WINDOWS`, each 1 to
/// `MAX_WINDOW_BYTES` bytes and inside `size`. A window that does not fit is a
/// malformed request, refused before any disk access.
pub(crate) fn decode_windows(windows: &[WindowArg], size: u64) -> Result<Vec<Window>, Failure> {
    if windows.len() > MAX_WINDOWS {
        return fail(Status::Refused, "too many windows");
    }
    let mut out = Vec::with_capacity(windows.len());
    for window in windows {
        if window.data.len() > MAX_WINDOW_BYTES / 3 * 4 + 4 {
            return fail(Status::Refused, "a window is too long");
        }
        let bytes = general_purpose::STANDARD
            .decode(window.data.as_bytes())
            .map_err(|_| Failure { status: Status::Refused, detail: "a window is not valid base64".to_string() })?;
        if bytes.is_empty() || bytes.len() > MAX_WINDOW_BYTES {
            return fail(Status::Refused, "a window holds 1 to 4096 bytes");
        }
        let end = window.offset.checked_add(bytes.len() as u64);
        if end.map_or(true, |end| end > size) {
            return fail(Status::Refused, "a window ends past the size");
        }
        out.push(Window { offset: window.offset, bytes });
    }
    Ok(out)
}

// ---------------------------------------------------------------------------
// The hash seam
// ---------------------------------------------------------------------------

/// SHA-256 over the bytes appended to the temp, in order.
pub(crate) struct AssetHasher(Sha256);

impl AssetHasher {
    pub(crate) fn new() -> AssetHasher {
        AssetHasher(Sha256::new())
    }

    pub(crate) fn update(&mut self, bytes: &[u8]) {
        self.0.update(bytes);
    }

    /// The digest as 64 lowercase hex digits, the form the page's key uses.
    pub(crate) fn finish_hex(self) -> String {
        const HEX: &[u8; 16] = b"0123456789abcdef";
        let digest = self.0.finalize();
        let mut out = String::with_capacity(64);
        for byte in digest.iter() {
            out.push(HEX[(byte >> 4) as usize] as char);
            out.push(HEX[(byte & 0x0f) as usize] as char);
        }
        out
    }
}

// ---------------------------------------------------------------------------
// The temp seam
// ---------------------------------------------------------------------------

/// The temp of one write, opened for append.
pub(crate) trait TempSink {
    fn write_all(&mut self, bytes: &[u8]) -> io::Result<()>;
    /// The length of the open file (its descriptor's size).
    fn len(&self) -> io::Result<u64>;
    /// Whether the temp's path still names the file this sink opened. A removed
    /// or replaced temp answers `false`.
    fn still_ours(&self) -> bool;
}

/// Opens an existing temp; it never creates a file or a directory.
pub(crate) trait TempOps {
    type Sink: TempSink;
    /// A missing temp is an error of kind `NotFound`; anything that is not a
    /// regular file is refused with an error of another kind.
    fn open_existing(&self, temp: &Path) -> io::Result<Self::Sink>;
}

pub(crate) struct RealTemps;

pub(crate) struct RealSink {
    file: fs::File,
    path: PathBuf,
    #[cfg(unix)]
    identity: (u64, u64),
}

impl TempOps for RealTemps {
    type Sink = RealSink;

    fn open_existing(&self, temp: &Path) -> io::Result<RealSink> {
        let mut options = fs::OpenOptions::new();
        // `append` without `create`: a missing temp fails with NotFound.
        options.append(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.custom_flags(libc::O_NOFOLLOW);
        }
        let file = options.open(temp)?;
        let meta = file.metadata()?;
        if !meta.is_file() {
            return Err(io::Error::new(io::ErrorKind::InvalidInput, "the temp is not a regular file"));
        }
        #[cfg(unix)]
        let identity = {
            use std::os::unix::fs::MetadataExt;
            (meta.dev(), meta.ino())
        };
        Ok(RealSink {
            file,
            path: temp.to_path_buf(),
            #[cfg(unix)]
            identity,
        })
    }
}

impl TempSink for RealSink {
    fn write_all(&mut self, bytes: &[u8]) -> io::Result<()> {
        self.file.write_all(bytes)
    }

    fn len(&self) -> io::Result<u64> {
        self.file.metadata().map(|meta| meta.len())
    }

    #[cfg(unix)]
    fn still_ours(&self) -> bool {
        use std::os::unix::fs::MetadataExt;
        match fs::symlink_metadata(&self.path) {
            Ok(meta) => meta.is_file() && (meta.dev(), meta.ino()) == self.identity,
            Err(_) => false,
        }
    }

    /// Windows has no inode in the standard library; the path must still be a
    /// regular file. The command runs on Android only, so this serves host tests.
    #[cfg(not(unix))]
    fn still_ours(&self) -> bool {
        fs::symlink_metadata(&self.path).map(|meta| meta.is_file()).unwrap_or(false)
    }
}

// ---------------------------------------------------------------------------
// Temps being filled
// ---------------------------------------------------------------------------

/// The temps a fill holds in this process. A second fill of the same temp is
/// refused, so two fills never append to one temp together.
fn filling() -> &'static Mutex<HashSet<PathBuf>> {
    static FILLING: OnceLock<Mutex<HashSet<PathBuf>>> = OnceLock::new();
    FILLING.get_or_init(|| Mutex::new(HashSet::new()))
}

/// Holds a temp in `filling` until dropped.
pub(crate) struct FillHold(PathBuf);

impl FillHold {
    pub(crate) fn take(temp: &Path) -> Option<FillHold> {
        let mut set = filling().lock().unwrap_or_else(|poison| poison.into_inner());
        if set.insert(temp.to_path_buf()) {
            Some(FillHold(temp.to_path_buf()))
        } else {
            None
        }
    }
}

impl Drop for FillHold {
    fn drop(&mut self) {
        let mut set = filling().lock().unwrap_or_else(|poison| poison.into_inner());
        set.remove(&self.0);
    }
}

// ---------------------------------------------------------------------------
// The fill
// ---------------------------------------------------------------------------

/// The standard library maps ENOSPC and the Windows disk-full codes (39, 112) to
/// `StorageFull`, and EDQUOT to `QuotaExceeded`.
fn is_storage_full(error: &io::Error) -> bool {
    matches!(error.kind(), io::ErrorKind::StorageFull | io::ErrorKind::QuotaExceeded)
}

fn write_failure(error: &io::Error) -> Failure {
    let status = if is_storage_full(error) { Status::StorageFull } else { Status::WriteFailed };
    Failure { status, detail: error.to_string() }
}

/// Reads `buf.len()` bytes at `offset`, retrying short reads; fewer means the
/// source ended.
fn read_exact_at(source: &dyn RangeSource, offset: u64, buf: &mut [u8]) -> io::Result<usize> {
    let mut filled = 0usize;
    while filled < buf.len() {
        match source.read_at(offset + filled as u64, &mut buf[filled..]) {
            Ok(0) => break,
            Ok(n) => filled += n,
            Err(error) if error.kind() == io::ErrorKind::Interrupted => continue,
            Err(error) => return Err(error),
        }
    }
    Ok(filled)
}

/// Whether every window still matches the source. A read error is `SourceRead`.
fn windows_match(source: &dyn RangeSource, windows: &[Window]) -> Result<bool, Failure> {
    let mut buf = vec![0u8; MAX_WINDOW_BYTES];
    for window in windows {
        let part = &mut buf[..window.bytes.len()];
        let read = read_exact_at(source, window.offset, part)
            .map_err(|error| Failure { status: Status::SourceRead, detail: error.to_string() })?;
        if read != window.bytes.len() || part[..] != window.bytes[..] {
            return Ok(false);
        }
    }
    Ok(true)
}

/// Whether the bytes `piece` read at `offset` agree with every window they
/// overlap.
fn piece_matches_windows(offset: u64, piece: &[u8], windows: &[Window]) -> bool {
    let piece_end = offset + piece.len() as u64;
    windows.iter().all(|window| {
        let window_end = window.offset + window.bytes.len() as u64;
        let start = offset.max(window.offset);
        let end = piece_end.min(window_end);
        if start >= end {
            return true;
        }
        let in_piece = &piece[(start - offset) as usize..(end - offset) as usize];
        let in_window = &window.bytes[(start - window.offset) as usize..(end - window.offset) as usize];
        in_piece == in_window
    })
}

/// The temp a key's chunked write uses, after the same key and id checks as
/// `chunked_io::write_chunk_key`, plus the `assets/` prefix. No disk access.
pub(crate) fn temp_for(base: &Path, key: &str, id: &str) -> Result<PathBuf, Failure> {
    let refused = |detail: String| Failure { status: Status::Refused, detail };
    if !key.starts_with(ASSET_PREFIX) {
        return Err(refused("the key is not under assets/".to_string()));
    }
    if let Some(reason) = ungated_write_refusal(key) {
        return Err(refused(reason.to_string()));
    }
    let target = resolve_key(base, key).map_err(refused)?;
    let temp_name = crate::chunked_io::temp_name_for(id).map_err(refused)?;
    let directory = target.parent().ok_or_else(|| refused("the key has no parent".to_string()))?;
    Ok(directory.join(temp_name))
}

/// Fills `temp` from the source behind `uri`. The order is fixed: the request is
/// checked without disk access, the URI by `export_append::check_target` before
/// the opener could run, the temp is opened (it must exist and be empty) before
/// the source, the source's size and the page's windows are compared before any
/// byte is appended, and the source is checked again after the copy.
pub(crate) fn fill_with<T: TempOps, S: RangeSource>(
    temps: &T,
    temp: &Path,
    uri: &str,
    own: &str,
    size: u64,
    windows: &[Window],
    opener: impl FnOnce(url::Url) -> io::Result<S>,
) -> Result<Filled, Failure> {
    let started = Instant::now();
    let mut timings = Timings::default();
    if size > MAX_SOURCE_BYTES {
        return fail(Status::OverBound, "the source is larger than 1 GiB");
    }
    let target = crate::export_append::check_target(uri, own)
        .map_err(|detail| Failure { status: Status::Refused, detail })?;
    let Some(_hold) = FillHold::take(temp) else {
        return fail(Status::Refused, "busy: this temp is being filled");
    };

    let mut sink = match temps.open_existing(temp) {
        Ok(sink) => sink,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return fail(Status::TempGone, error.to_string()),
        Err(error) => return fail(Status::TempState, error.to_string()),
    };
    match sink.len() {
        Ok(0) => {}
        Ok(length) => return fail(Status::TempState, format!("the temp holds {} bytes", length)),
        Err(error) => return fail(Status::TempState, error.to_string()),
    }
    if !sink.still_ours() {
        return fail(Status::TempGone, "the temp is no longer the file opened");
    }

    let source = opener(target).map_err(|error| Failure { status: Status::OpenFailed, detail: error.to_string() })?;
    let source_len = source.len().map_err(|error| Failure { status: Status::OpenFailed, detail: error.to_string() })?;
    timings.open = started.elapsed();
    if source_len > MAX_SOURCE_BYTES {
        return fail(Status::OverBound, "the source is larger than 1 GiB");
    }
    if source_len != size {
        return fail(Status::Mismatch, format!("the source holds {} bytes, not {}", source_len, size));
    }
    if !windows_match(&source, windows)? {
        return fail(Status::Mismatch, "a window differs from the source");
    }

    let mut hasher = AssetHasher::new();
    let mut buf = vec![0u8; PIECE_BYTES.min(size as usize).max(1)];
    let mut offset = 0u64;
    while offset < size {
        let want = (size - offset).min(buf.len() as u64) as usize;
        // One piece: every read's bytes are hashed exactly as returned.
        let mut filled = 0usize;
        while filled < want {
            let at = Instant::now();
            let read = source.read_at(offset + filled as u64, &mut buf[filled..want]);
            timings.read += at.elapsed();
            match read {
                Ok(0) => return fail(Status::Changed, "the source ended early"),
                Ok(n) => {
                    let at = Instant::now();
                    hasher.update(&buf[filled..filled + n]);
                    timings.hash += at.elapsed();
                    filled += n;
                }
                Err(error) if error.kind() == io::ErrorKind::Interrupted => continue,
                Err(error) => return fail(Status::SourceRead, error.to_string()),
            }
        }
        let piece = &buf[..filled];
        if !piece_matches_windows(offset, piece, windows) {
            return fail(Status::Changed, "a window changed during the copy");
        }
        let at = Instant::now();
        let written = sink.write_all(piece);
        timings.write += at.elapsed();
        written.map_err(|error| write_failure(&error))?;
        offset += filled as u64;
        if !sink.still_ours() {
            return fail(Status::TempGone, "the temp was removed during the copy");
        }
        match sink.len() {
            Ok(length) if length == offset => {}
            Ok(length) => return fail(Status::TempState, format!("the temp holds {} bytes, not {}", length, offset)),
            Err(error) => return fail(Status::TempState, error.to_string()),
        }
    }

    // The source must end where it ended before the copy, keep its size, and
    // still hold the page's windows.
    let mut probe = [0u8; 1];
    loop {
        match source.read_at(size, &mut probe) {
            Ok(0) => break,
            Ok(_) => return fail(Status::Changed, "the source grew during the copy"),
            Err(error) if error.kind() == io::ErrorKind::Interrupted => continue,
            Err(error) => return fail(Status::SourceRead, error.to_string()),
        }
    }
    match source.len() {
        Ok(length) if length == size => {}
        Ok(length) => return fail(Status::Changed, format!("the source now holds {} bytes", length)),
        Err(error) => return fail(Status::SourceRead, error.to_string()),
    }
    if !windows_match(&source, windows)? {
        return fail(Status::Changed, "a window changed after the copy");
    }
    if !sink.still_ours() {
        return fail(Status::TempGone, "the temp was removed during the copy");
    }

    let at = Instant::now();
    let digest = hasher.finish_hex();
    timings.hash += at.elapsed();
    timings.total = started.elapsed();
    Ok(Filled { length: offset, digest, timings })
}

fn millis(duration: Duration) -> f64 {
    duration.as_secs_f64() * 1000.0
}

/// The command's answer for a fill's result.
pub(crate) fn answer(result: Result<Filled, Failure>) -> Value {
    match result {
        Ok(filled) => json!({
            "status": Status::Ok.name(),
            "length": filled.length,
            "digest": filled.digest,
            "timings": {
                "open": millis(filled.timings.open),
                "read": millis(filled.timings.read),
                "hash": millis(filled.timings.hash),
                "write": millis(filled.timings.write),
                "total": millis(filled.timings.total),
            },
        }),
        Err(failure) => json!({ "status": failure.status.name(), "detail": failure.detail }),
    }
}

/// The whole request apart from the platform: key, id and windows are checked
/// before the temp or the source is touched.
pub(crate) fn fill_request<T: TempOps, S: RangeSource>(
    temps: &T,
    base: &Path,
    own: &str,
    key: &str,
    id: &str,
    uri: &str,
    size: u64,
    windows: &[WindowArg],
    opener: impl FnOnce(url::Url) -> io::Result<S>,
) -> Value {
    let checked = temp_for(base, key, id).and_then(|temp| Ok((temp, decode_windows(windows, size)?)));
    let result = checked.and_then(|(temp, windows)| fill_with(temps, &temp, uri, own, size, &windows, opener));
    answer(result)
}

/// Fills the empty temp of the chunked write `(key, id)` from a `content://` URI
/// of another app and answers `{ status: 'ok', length, digest, timings }` or
/// `{ status, detail }`. Android only; elsewhere every call answers `refused`.
#[tauri::command]
pub async fn native_asset_fill(
    app: tauri::AppHandle,
    key: String,
    id: String,
    uri: String,
    size: u64,
    windows: Vec<WindowArg>,
) -> Result<Value, String> {
    use tauri::Manager;
    if !cfg!(target_os = "android") {
        return Ok(answer(fail(Status::Refused, "not on this platform")));
    }
    let own = app.config().identifier.clone();
    let base = app.path().app_data_dir().map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || {
        fill_request(&RealTemps, &base, &own, &key, &id, &uri, size, &windows, |target| {
            use tauri_plugin_fs::FsExt;
            let mut options = tauri_plugin_fs::OpenOptions::new();
            options.read(true).write(false);
            app.fs().open(tauri_plugin_fs::FilePath::Url(target), options).map(FileSource)
        })
    })
    .await
    .map_err(|e| format!("the fill task failed: {}", e))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::chunked_io::{temp_name_for, write_chunk_final_with};
    use crate::durable_write::RealOps;
    use std::cell::{Cell, RefCell};
    use std::rc::Rc;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::Arc;

    const OWN: &str = "io.github.yor42.risutanium";
    const URI: &str = "content://com.android.externalstorage.documents/document/primary%3ADownload%2Fa.bin";
    const ID: &str = "0123456789abcdef";
    const VECTORS: &str = include_str!("../../src/ts/storage/tests/sha256Vectors.json");

    // -----------------------------------------------------------------------
    // Fixtures and fakes
    // -----------------------------------------------------------------------

    /// The bytes of `sha256Vectors.json`'s xorshift32 rule, shared with the TS test.
    fn seeded(seed: u32, length: usize) -> Vec<u8> {
        let mut out = vec![0u8; length];
        let mut s = seed;
        for (i, byte) in out.iter_mut().enumerate() {
            if i % 4 == 0 {
                s ^= s << 13;
                s ^= s >> 17;
                s ^= s << 5;
            }
            *byte = (s >> (8 * (i % 4))) as u8;
        }
        out
    }

    fn vector(name: &str) -> (Vec<u8>, String) {
        let doc: Value = serde_json::from_str(VECTORS).unwrap();
        let entry = doc["vectors"].as_array().unwrap().iter().find(|v| v["name"] == name).unwrap();
        let bytes = match entry["ascii"].as_str() {
            Some(text) => text.as_bytes().to_vec(),
            None => seeded(entry["seed"].as_u64().unwrap() as u32, entry["length"].as_u64().unwrap() as usize),
        };
        (bytes, entry["sha256"].as_str().unwrap().to_string())
    }

    fn hex_of(bytes: &[u8]) -> String {
        let mut hasher = AssetHasher::new();
        hasher.update(bytes);
        hasher.finish_hex()
    }

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("risu-native-asset-{}-{}", name, uuid::Uuid::new_v4().simple()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn fake_temp(name: &str) -> PathBuf {
        std::env::temp_dir().join(format!("risu-native-asset-{}-{}", name, uuid::Uuid::new_v4().simple()))
    }

    fn window(bytes: &[u8], offset: u64, length: usize) -> Window {
        Window { offset, bytes: bytes[offset as usize..offset as usize + length].to_vec() }
    }

    /// The page's usual windows: the start, the middle and the end.
    fn windows_of(bytes: &[u8]) -> Vec<Window> {
        let length = bytes.len();
        let w = MAX_WINDOW_BYTES.min(length);
        vec![window(bytes, 0, w), window(bytes, ((length - w) / 2) as u64, w), window(bytes, (length - w) as u64, w)]
    }

    type Hook = Box<dyn Fn(&mut Vec<u8>, usize) + Send + Sync>;
    type LenHook = Box<dyn Fn(usize) -> io::Result<u64> + Send + Sync>;

    /// A source over memory. Reads are counted from 0 across windows, pieces and
    /// probes. `chunks` bounds each read's length in turn (cycling), `on_read` may
    /// change the bytes before read n, `fail_at_read` fails read n, and `len_hook`
    /// answers `len` call n instead of the bytes' length.
    struct MemSource {
        bytes: Mutex<Vec<u8>>,
        reads: AtomicUsize,
        read_bytes: AtomicUsize,
        len_calls: AtomicUsize,
        chunks: Vec<usize>,
        on_read: Option<Hook>,
        fail_at_read: Option<usize>,
        interrupt_at_read: Option<usize>,
        len_hook: Option<LenHook>,
    }

    impl MemSource {
        fn new(bytes: Vec<u8>) -> MemSource {
            MemSource {
                bytes: Mutex::new(bytes),
                reads: AtomicUsize::new(0),
                read_bytes: AtomicUsize::new(0),
                len_calls: AtomicUsize::new(0),
                chunks: Vec::new(),
                on_read: None,
                fail_at_read: None,
                interrupt_at_read: None,
                len_hook: None,
            }
        }
    }

    impl RangeSource for MemSource {
        fn read_at(&self, offset: u64, buf: &mut [u8]) -> io::Result<usize> {
            let n = self.reads.fetch_add(1, Ordering::SeqCst);
            if self.interrupt_at_read == Some(n) {
                return Err(io::Error::from(io::ErrorKind::Interrupted));
            }
            if self.fail_at_read == Some(n) {
                return Err(io::Error::new(io::ErrorKind::Other, "the provider went away"));
            }
            let mut bytes = self.bytes.lock().unwrap();
            if let Some(hook) = &self.on_read {
                hook(&mut bytes, n);
            }
            let offset = offset as usize;
            if offset >= bytes.len() {
                return Ok(0);
            }
            let mut length = buf.len().min(bytes.len() - offset);
            if !self.chunks.is_empty() {
                length = length.min(self.chunks[n % self.chunks.len()]);
            }
            buf[..length].copy_from_slice(&bytes[offset..offset + length]);
            self.read_bytes.fetch_add(length, Ordering::SeqCst);
            Ok(length)
        }

        fn len(&self) -> io::Result<u64> {
            let n = self.len_calls.fetch_add(1, Ordering::SeqCst);
            match &self.len_hook {
                Some(hook) => hook(n),
                None => Ok(self.bytes.lock().unwrap().len() as u64),
            }
        }
    }

    /// A source shared with the test, so the test can read its counters after the fill.
    struct Shared(Arc<MemSource>);

    impl RangeSource for Shared {
        fn read_at(&self, offset: u64, buf: &mut [u8]) -> io::Result<usize> {
            self.0.read_at(offset, buf)
        }
        fn len(&self) -> io::Result<u64> {
            self.0.len()
        }
    }

    /// A temp in memory. `gone_from` makes `still_ours` false from that call on
    /// (counted from 1), `write_error` fails every write, and `extra` is added to
    /// `len` once the temp is not empty (another writer appending to the same temp).
    #[derive(Clone, Default)]
    struct FakeTemps {
        state: Rc<FakeState>,
    }

    #[derive(Default)]
    struct FakeState {
        exists: Cell<bool>,
        bytes: RefCell<Vec<u8>>,
        opens: Cell<usize>,
        still_ours_calls: Cell<usize>,
        gone_from: Cell<Option<usize>>,
        write_error: RefCell<Option<Box<dyn Fn() -> io::Error>>>,
        extra: Cell<u64>,
    }

    struct FakeSink(Rc<FakeState>);

    impl FakeTemps {
        fn with(bytes: Vec<u8>) -> FakeTemps {
            let temps = FakeTemps::default();
            temps.state.exists.set(true);
            *temps.state.bytes.borrow_mut() = bytes;
            temps
        }

        fn bytes(&self) -> Vec<u8> {
            self.state.bytes.borrow().clone()
        }
    }

    impl TempOps for FakeTemps {
        type Sink = FakeSink;

        fn open_existing(&self, _temp: &Path) -> io::Result<FakeSink> {
            self.state.opens.set(self.state.opens.get() + 1);
            if !self.state.exists.get() {
                return Err(io::Error::new(io::ErrorKind::NotFound, "no temp"));
            }
            Ok(FakeSink(self.state.clone()))
        }
    }

    impl TempSink for FakeSink {
        fn write_all(&mut self, bytes: &[u8]) -> io::Result<()> {
            if let Some(error) = self.0.write_error.borrow().as_ref() {
                return Err(error());
            }
            self.0.bytes.borrow_mut().extend_from_slice(bytes);
            Ok(())
        }

        fn len(&self) -> io::Result<u64> {
            let length = self.0.bytes.borrow().len() as u64;
            Ok(if length > 0 { length + self.0.extra.get() } else { length })
        }

        fn still_ours(&self) -> bool {
            let calls = self.0.still_ours_calls.get() + 1;
            self.0.still_ours_calls.set(calls);
            self.0.gone_from.get().map_or(true, |from| calls < from)
        }
    }

    fn no_open(_: url::Url) -> io::Result<MemSource> {
        panic!("the source was opened")
    }

    fn fill_fake<S: RangeSource>(temps: &FakeTemps, source: S, size: u64, windows: &[Window]) -> Result<Filled, Failure> {
        fill_with(temps, &fake_temp("fake"), URI, OWN, size, windows, |_| Ok(source))
    }

    fn status_of(result: &Result<Filled, Failure>) -> Status {
        match result {
            Ok(_) => Status::Ok,
            Err(failure) => failure.status,
        }
    }

    /// A real app data directory holding the empty temp chunk 0 creates.
    fn real_write(name: &str) -> (PathBuf, PathBuf, PathBuf) {
        let base = scratch(name);
        let target = resolve_key(&base, "assets/incoming-test").unwrap();
        let temp_name = temp_name_for(ID).unwrap();
        write_chunk_final_with(&RealOps, &target, &temp_name, 0, &[], false, false, None).unwrap();
        let temp = temp_for(&base, "assets/incoming-test", ID).unwrap();
        assert!(temp.is_file());
        assert_eq!(fs::metadata(&temp).unwrap().len(), 0);
        (base, target, temp)
    }

    // -----------------------------------------------------------------------
    // RF1, RF15, RF17: the digest
    // -----------------------------------------------------------------------

    #[test]
    fn rf1_vectors_match_through_the_hasher_whole_and_in_uneven_updates() {
        let doc: Value = serde_json::from_str(VECTORS).unwrap();
        let names: Vec<String> =
            doc["vectors"].as_array().unwrap().iter().map(|v| v["name"].as_str().unwrap().to_string()).collect();
        assert_eq!(names.len(), 8);
        for name in names {
            let (bytes, expected) = vector(&name);
            assert_eq!(hex_of(&bytes), expected, "{} whole", name);
            let mut hasher = AssetHasher::new();
            let steps = [1usize, 63, 64, 65, 4093, PIECE_BYTES - 1, PIECE_BYTES + 1];
            let (mut at, mut step) = (0usize, 0usize);
            while at < bytes.len() {
                let end = (at + steps[step % steps.len()]).min(bytes.len());
                hasher.update(&bytes[at..end]);
                at = end;
                step += 1;
            }
            assert_eq!(hasher.finish_hex(), expected, "{} in pieces", name);
        }
    }

    #[test]
    fn rf15_sizes_around_the_piece_hash_and_append_exactly() {
        let (_, one_mib) = vector("1 MiB");
        for (size, seed) in [(1usize, 20u32), (PIECE_BYTES - 1, 21), (PIECE_BYTES, 1), (PIECE_BYTES + 1, 22)] {
            let bytes = seeded(seed, size);
            let temps = FakeTemps::with(Vec::new());
            let filled = fill_fake(&temps, MemSource::new(bytes.clone()), size as u64, &windows_of(&bytes)).unwrap();
            assert_eq!(filled.length, size as u64);
            assert_eq!(temps.bytes(), bytes, "size {}", size);
            let mut oracle = Sha256::new();
            oracle.update(&bytes);
            let expected: String = oracle.finalize().iter().map(|b| format!("{:02x}", b)).collect();
            assert_eq!(filled.digest, expected, "size {}", size);
            if size == PIECE_BYTES {
                // The 1 MiB vector's expected digest comes from node:crypto.
                assert_eq!(filled.digest, one_mib);
            }
        }
    }

    #[test]
    fn rf17_short_reads_hash_exactly_the_bytes_returned() {
        let (bytes, expected) = vector("3 MiB + 5");
        let mut source = MemSource::new(bytes.clone());
        source.chunks = vec![1, 7, 4093, PIECE_BYTES - 3];
        let temps = FakeTemps::with(Vec::new());
        let filled = fill_fake(&temps, source, bytes.len() as u64, &windows_of(&bytes)).unwrap();
        assert_eq!(filled.length, bytes.len() as u64);
        assert_eq!(filled.digest, expected);
        assert_eq!(hex_of(&temps.bytes()), expected);
        assert_eq!(temps.bytes(), bytes);
    }

    // -----------------------------------------------------------------------
    // RF2, RF3, RF16: the real temp with chunked_io around it
    // -----------------------------------------------------------------------

    #[test]
    fn rf2_chunk0_fill_and_final_chunk_store_the_exact_bytes_under_the_digest_key() {
        let (base, target, temp) = real_write("rf2");
        let (bytes, expected) = vector("3 MiB + 5");
        let size = bytes.len() as u64;
        let source = MemSource::new(bytes.clone());
        let filled = fill_with(&RealTemps, &temp, URI, OWN, size, &windows_of(&bytes), |_| Ok(source)).unwrap();
        assert_eq!(filled.digest, expected);
        assert_eq!(fs::metadata(&temp).unwrap().len(), size);
        let final_target = resolve_key(&base, &format!("assets/{}.bin", filled.digest)).unwrap();
        let temp_name = temp_name_for(ID).unwrap();
        write_chunk_final_with(&RealOps, &target, &temp_name, filled.length, &[], true, false, Some(&final_target)).unwrap();
        assert!(!temp.exists());
        assert_eq!(fs::read(&final_target).unwrap(), bytes);
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn rf3_a_temp_longer_than_the_reported_length_fails_the_final_chunk_and_is_removed() {
        let (base, target, temp) = real_write("rf3");
        let bytes = seeded(11, 5000);
        let source = MemSource::new(bytes.clone());
        let filled = fill_with(&RealTemps, &temp, URI, OWN, 5000, &windows_of(&bytes), |_| Ok(source)).unwrap();
        fs::OpenOptions::new().append(true).open(&temp).unwrap().write_all(b"x").unwrap();
        let final_target = resolve_key(&base, &format!("assets/{}.bin", filled.digest)).unwrap();
        let temp_name = temp_name_for(ID).unwrap();
        let result = write_chunk_final_with(&RealOps, &target, &temp_name, filled.length, &[], true, false, Some(&final_target));
        assert!(result.is_err());
        assert!(!temp.exists());
        assert!(!final_target.exists());
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn rf16_a_missing_temp_or_folder_is_never_created() {
        let base = scratch("rf16");
        let temp = temp_for(&base, "assets/incoming-test", ID).unwrap();
        let bytes = seeded(3, 100);
        let source = MemSource::new(bytes.clone());
        assert_eq!(status_of(&fill_with(&RealTemps, &temp, URI, OWN, 100, &[], |_| Ok(source))), Status::TempGone);
        assert!(!temp.parent().unwrap().exists(), "the assets folder was created");
        fs::create_dir_all(temp.parent().unwrap()).unwrap();
        let source = MemSource::new(bytes.clone());
        assert_eq!(status_of(&fill_with(&RealTemps, &temp, URI, OWN, 100, &[], |_| Ok(source))), Status::TempGone);
        assert!(!temp.exists(), "the temp was created");
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn rf16_a_folder_in_place_of_the_temp_is_temp_state() {
        let base = scratch("rf16dir");
        let temp = temp_for(&base, "assets/incoming-test", ID).unwrap();
        fs::create_dir_all(&temp).unwrap();
        let result = fill_with(&RealTemps, &temp, URI, OWN, 100, &[], no_open);
        assert_eq!(status_of(&result), Status::TempState);
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn rf6_a_real_temp_removed_mid_fill_stops_the_copy_and_is_not_recreated() {
        let (base, _target, temp) = real_write("rf6real");
        let bytes = seeded(5, 3 * PIECE_BYTES);
        let mut source = MemSource::new(bytes.clone());
        let removed = temp.clone();
        // Windows are reads 0..2; read 4 is the second piece.
        source.on_read = Some(Box::new(move |_, n| {
            if n == 4 {
                fs::remove_file(&removed).unwrap();
            }
        }));
        let result = fill_with(&RealTemps, &temp, URI, OWN, bytes.len() as u64, &windows_of(&bytes), |_| Ok(source));
        assert_eq!(status_of(&result), Status::TempGone);
        assert!(!temp.exists());
        let _ = fs::remove_dir_all(&base);
    }

    // -----------------------------------------------------------------------
    // RF4-RF11: temp and source rules
    // -----------------------------------------------------------------------

    #[test]
    fn rf4_a_missing_temp_answers_temp_gone_before_any_open() {
        let temps = FakeTemps::default();
        let result = fill_with(&temps, &fake_temp("rf4"), URI, OWN, 10, &[], no_open);
        assert_eq!(status_of(&result), Status::TempGone);
    }

    #[test]
    fn rf5_a_non_empty_temp_answers_temp_state_and_gets_nothing() {
        let temps = FakeTemps::with(vec![1]);
        let result = fill_with(&temps, &fake_temp("rf5"), URI, OWN, 10, &[], no_open);
        assert_eq!(status_of(&result), Status::TempState);
        assert_eq!(temps.bytes(), vec![1]);
    }

    #[test]
    fn rf6_a_temp_lost_after_piece_two_stops_the_copy() {
        let bytes = seeded(9, 6 * PIECE_BYTES);
        let temps = FakeTemps::with(Vec::new());
        // Call 1 follows the open; call n + 1 follows piece n.
        temps.state.gone_from.set(Some(3));
        let source = Arc::new(MemSource::new(bytes.clone()));
        let result = fill_fake(&temps, Shared(source.clone()), bytes.len() as u64, &[]);
        assert_eq!(status_of(&result), Status::TempGone);
        assert_eq!(temps.bytes().len(), 2 * PIECE_BYTES);
        assert!(source.read_bytes.load(Ordering::SeqCst) <= 3 * PIECE_BYTES);
    }

    #[test]
    fn rf7_a_source_of_another_size_is_a_mismatch_with_nothing_appended() {
        let bytes = seeded(1, 9000);
        let temps = FakeTemps::with(Vec::new());
        let result = fill_fake(&temps, MemSource::new(bytes), 9001, &[]);
        assert_eq!(status_of(&result), Status::Mismatch);
        assert!(temps.bytes().is_empty());
    }

    #[test]
    fn rf8_a_window_that_differs_before_the_copy_is_a_mismatch_with_nothing_appended() {
        let bytes = seeded(2, 3 * PIECE_BYTES);
        for flipped in 0..3 {
            let mut windows = windows_of(&bytes);
            windows[flipped].bytes[17] ^= 1;
            let temps = FakeTemps::with(Vec::new());
            let source = Arc::new(MemSource::new(bytes.clone()));
            let result = fill_fake(&temps, Shared(source.clone()), bytes.len() as u64, &windows);
            assert_eq!(status_of(&result), Status::Mismatch, "window {}", flipped);
            assert!(temps.bytes().is_empty());
            // Only window reads happened.
            assert!(source.read_bytes.load(Ordering::SeqCst) <= 3 * MAX_WINDOW_BYTES);
        }
    }

    #[test]
    fn rf9_a_source_that_grows_or_shrinks_is_changed() {
        let size = 2 * PIECE_BYTES + 10;
        let bytes = seeded(4, size);

        // Grows at its end: with no windows, pieces are reads 0..2 and the EOF probe is read 3.
        let mut source = MemSource::new(bytes.clone());
        source.on_read = Some(Box::new(move |b, n| {
            if n == 3 {
                b.push(0);
            }
        }));
        let temps = FakeTemps::with(Vec::new());
        assert_eq!(status_of(&fill_fake(&temps, source, size as u64, &[])), Status::Changed);

        // Grows in its bytes while its reported size stays: only the EOF probe sees it.
        let mut source = MemSource::new(bytes.clone());
        source.on_read = Some(Box::new(move |b, n| {
            if n == 3 {
                b.push(0);
            }
        }));
        source.len_hook = Some(Box::new(move |_| Ok(size as u64)));
        let temps = FakeTemps::with(Vec::new());
        assert_eq!(status_of(&fill_fake(&temps, source, size as u64, &[])), Status::Changed);

        // Grows only in its reported size: the probe reads nothing, the re-check sees more.
        let mut source = MemSource::new(bytes.clone());
        source.len_hook = Some(Box::new(move |n| Ok(if n == 0 { size as u64 } else { size as u64 + 1 })));
        let temps = FakeTemps::with(Vec::new());
        assert_eq!(status_of(&fill_fake(&temps, source, size as u64, &[])), Status::Changed);

        // Shrinks during the copy: the second piece ends early.
        let mut source = MemSource::new(bytes.clone());
        source.on_read = Some(Box::new(move |b, n| {
            if n == 1 {
                b.truncate(PIECE_BYTES + 5);
            }
        }));
        let temps = FakeTemps::with(Vec::new());
        assert_eq!(status_of(&fill_fake(&temps, source, size as u64, &[])), Status::Changed);

        // Unchanged, the same source fills.
        let temps = FakeTemps::with(Vec::new());
        assert_eq!(status_of(&fill_fake(&temps, MemSource::new(bytes), size as u64, &[])), Status::Ok);
    }

    #[test]
    fn rf10_a_window_flipped_during_or_after_the_copy_is_changed() {
        let size = 3 * PIECE_BYTES;
        let bytes = seeded(6, size);
        let windows = windows_of(&bytes);
        let middle = windows[1].offset as usize;
        // Windows are reads 0..2, pieces 3..5, the probe 6, the window re-reads 7..9.
        for flip_at in [3usize, 7] {
            let mut source = MemSource::new(bytes.clone());
            source.on_read = Some(Box::new(move |b, n| {
                if n == flip_at {
                    b[middle + 1] ^= 0xff;
                }
            }));
            let temps = FakeTemps::with(Vec::new());
            let result = fill_fake(&temps, source, size as u64, &windows);
            assert_eq!(status_of(&result), Status::Changed, "flip before read {}", flip_at);
        }
        // Changed only while its piece is read (read 4) and back before the re-reads:
        // only the check during the copy sees it.
        let mut source = MemSource::new(bytes.clone());
        source.on_read = Some(Box::new(move |b, n| {
            if n == 4 || n == 5 {
                b[middle + 1] ^= 0xff;
            }
        }));
        let temps = FakeTemps::with(Vec::new());
        assert_eq!(status_of(&fill_fake(&temps, source, size as u64, &windows)), Status::Changed, "transient flip");
        let temps = FakeTemps::with(Vec::new());
        assert_eq!(status_of(&fill_fake(&temps, MemSource::new(bytes), size as u64, &windows)), Status::Ok);
    }

    #[test]
    fn rf11_write_errors_are_classified() {
        type MakeError = Box<dyn Fn() -> io::Error>;
        let mut cases: Vec<(MakeError, Status)> = vec![
            (Box::new(|| io::Error::from(io::ErrorKind::StorageFull)), Status::StorageFull),
            (Box::new(|| io::Error::from(io::ErrorKind::QuotaExceeded)), Status::StorageFull),
            (Box::new(|| io::Error::new(io::ErrorKind::Other, "boom")), Status::WriteFailed),
            (Box::new(|| io::Error::from(io::ErrorKind::PermissionDenied)), Status::WriteFailed),
        ];
        #[cfg(unix)]
        {
            cases.push((Box::new(|| io::Error::from_raw_os_error(libc::ENOSPC)), Status::StorageFull));
            cases.push((Box::new(|| io::Error::from_raw_os_error(libc::EDQUOT)), Status::StorageFull));
            cases.push((Box::new(|| io::Error::from_raw_os_error(libc::EIO)), Status::WriteFailed));
        }
        #[cfg(windows)]
        {
            cases.push((Box::new(|| io::Error::from_raw_os_error(112)), Status::StorageFull));
            cases.push((Box::new(|| io::Error::from_raw_os_error(39)), Status::StorageFull));
            cases.push((Box::new(|| io::Error::from_raw_os_error(5)), Status::WriteFailed));
        }
        for (make, expected) in cases {
            let shown = make().to_string();
            let temps = FakeTemps::with(Vec::new());
            *temps.state.write_error.borrow_mut() = Some(make);
            let result = fill_fake(&temps, MemSource::new(seeded(8, 1000)), 1000, &[]);
            assert_eq!(status_of(&result), expected, "{}", shown);
            assert_eq!(result.unwrap_err().detail, shown);
        }
    }

    #[test]
    fn a_source_read_error_is_source_read() {
        let mut source = MemSource::new(seeded(8, 3 * PIECE_BYTES));
        source.fail_at_read = Some(1);
        let temps = FakeTemps::with(Vec::new());
        let result = fill_fake(&temps, source, 3 * PIECE_BYTES as u64, &[]);
        assert_eq!(status_of(&result), Status::SourceRead);
        assert_eq!(temps.bytes().len(), PIECE_BYTES);
    }

    #[test]
    fn an_open_failure_is_open_failed() {
        let temps = FakeTemps::with(Vec::new());
        let result = fill_with(&temps, &fake_temp("open"), URI, OWN, 10, &[], |_| -> io::Result<MemSource> {
            Err(io::Error::new(io::ErrorKind::PermissionDenied, "grant expired"))
        });
        assert_eq!(status_of(&result), Status::OpenFailed);
        assert!(temps.bytes().is_empty());
    }

    #[test]
    fn a_source_over_one_gib_is_over_bound() {
        let temps = FakeTemps::with(Vec::new());
        let result = fill_with(&temps, &fake_temp("over"), URI, OWN, MAX_SOURCE_BYTES + 1, &[], no_open);
        assert_eq!(status_of(&result), Status::OverBound);
        assert_eq!(temps.state.opens.get(), 0);
        let mut source = MemSource::new(Vec::new());
        source.len_hook = Some(Box::new(|_| Ok(MAX_SOURCE_BYTES + 1)));
        assert_eq!(status_of(&fill_fake(&temps, source, 10, &[])), Status::OverBound);
        assert!(temps.bytes().is_empty());
    }

    #[test]
    fn an_empty_source_fills_nothing_and_answers_the_empty_digest() {
        let temps = FakeTemps::with(Vec::new());
        let filled = fill_fake(&temps, MemSource::new(Vec::new()), 0, &[]).unwrap();
        assert_eq!(filled.length, 0);
        assert_eq!(filled.digest, vector("empty").1);
    }

    #[test]
    fn another_writer_on_the_same_temp_is_temp_state() {
        let temps = FakeTemps::with(Vec::new());
        temps.state.extra.set(7);
        let result = fill_fake(&temps, MemSource::new(seeded(10, 2 * PIECE_BYTES)), 2 * PIECE_BYTES as u64, &[]);
        assert_eq!(status_of(&result), Status::TempState);
        assert_eq!(temps.bytes().len(), PIECE_BYTES);
    }

    #[test]
    fn a_second_fill_of_the_same_temp_is_refused_while_the_first_holds_it() {
        let temp = fake_temp("busy");
        let hold = FillHold::take(&temp).unwrap();
        let temps = FakeTemps::with(Vec::new());
        assert_eq!(status_of(&fill_with(&temps, &temp, URI, OWN, 10, &[], no_open)), Status::Refused);
        assert_eq!(temps.state.opens.get(), 0);
        drop(hold);
        let source = MemSource::new(seeded(1, 10));
        assert_eq!(status_of(&fill_with(&temps, &temp, URI, OWN, 10, &[], |_| Ok(source))), Status::Ok);
        // A finished fill releases its hold, and so does a failed one.
        assert!(FillHold::take(&temp).is_some());
        assert_eq!(status_of(&fill_with(&temps, &temp, URI, OWN, 10, &[], no_open)), Status::TempState);
        assert!(FillHold::take(&temp).is_some());
    }

    #[test]
    fn concurrent_fills_of_one_real_temp_leave_exactly_one_success() {
        let (base, _target, temp) = real_write("race");
        let bytes = Arc::new(seeded(12, 4 * PIECE_BYTES));
        let threads: Vec<_> = (0..4)
            .map(|_| {
                let (temp, bytes) = (temp.clone(), bytes.clone());
                std::thread::spawn(move || {
                    let source = MemSource::new(bytes.as_ref().clone());
                    status_of(&fill_with(&RealTemps, &temp, URI, OWN, bytes.len() as u64, &[], |_| Ok(source)))
                })
            })
            .collect();
        let statuses: Vec<Status> = threads.into_iter().map(|t| t.join().unwrap()).collect();
        assert_eq!(statuses.iter().filter(|s| **s == Status::Ok).count(), 1, "{:?}", statuses);
        assert!(statuses.iter().all(|s| matches!(s, Status::Ok | Status::Refused | Status::TempState)), "{:?}", statuses);
        assert_eq!(fs::read(&temp).unwrap(), *bytes);
        let _ = fs::remove_dir_all(&base);
    }

    // -----------------------------------------------------------------------
    // RF12, RF13: refusals before any disk access
    // -----------------------------------------------------------------------

    #[test]
    fn rf12_refused_uris_are_never_opened_and_the_temp_is_untouched() {
        let long = format!("content://com.android.externalstorage.documents/document/{}", "a".repeat(4097));
        let own_provider = format!("content://{}.fileprovider/x", OWN);
        for uri in [own_provider.as_str(), "file:///sdcard/Download/a.bin", long.as_str(), "", "content:///no-host"] {
            let temps = FakeTemps::with(Vec::new());
            let result = fill_with(&temps, &fake_temp("rf12"), uri, OWN, 10, &[], no_open);
            assert_eq!(status_of(&result), Status::Refused, "{}", uri);
            assert_eq!(temps.state.opens.get(), 0, "{}", uri);
        }
    }

    #[test]
    fn rf13_keys_ids_and_windows_are_refused_before_any_disk_access() {
        let base = std::env::temp_dir().join(format!("risu-native-asset-rf13-{}", uuid::Uuid::new_v4().simple()));
        let window = |offset: u64, data: &str| WindowArg { offset, data: data.to_string() };
        let ok = vec![window(0, "AAAA")];
        let too_long = general_purpose::STANDARD.encode(vec![0u8; MAX_WINDOW_BYTES + 1]);
        let cases: Vec<(&str, &str, Vec<WindowArg>)> = vec![
            ("database/x", ID, ok.clone()),
            ("Assets/x", ID, ok.clone()),
            ("assets/../database/x", ID, ok.clone()),
            ("assets/", ID, ok.clone()),
            ("assets/incoming-x", "0123456789ABCDEF", ok.clone()),
            ("assets/incoming-x", "0123", ok.clone()),
            ("assets/incoming-x", ID, vec![window(0, "AAAA"); MAX_WINDOWS + 1]),
            ("assets/incoming-x", ID, vec![window(0, "not base64!")]),
            ("assets/incoming-x", ID, vec![window(0, "")]),
            ("assets/incoming-x", ID, vec![window(8, "AAAA")]),
            ("assets/incoming-x", ID, vec![window(u64::MAX, "AAAA")]),
            ("assets/incoming-x", ID, vec![window(0, &too_long)]),
        ];
        for (key, id, windows) in cases {
            let temps = FakeTemps::with(Vec::new());
            let answer = fill_request(&temps, &base, OWN, key, id, URI, 10, &windows, no_open);
            assert_eq!(answer["status"], "refused", "{} {} {}", key, id, windows.len());
            assert_eq!(temps.state.opens.get(), 0, "{} {}", key, id);
        }
        assert!(!base.exists());
        // Eight windows inside the size are accepted.
        let temps = FakeTemps::with(Vec::new());
        let source = MemSource::new(vec![0u8; 10]);
        let answer = fill_request(&temps, &base, OWN, "assets/incoming-x", ID, URI, 10, &vec![window(7, "AAAA"); MAX_WINDOWS], |_| Ok(source));
        assert_eq!(answer["status"], "ok");
        // A full 4096-byte window, the size the page sends, is accepted.
        let bytes = seeded(14, 3 * MAX_WINDOW_BYTES);
        let full = vec![
            window(0, &general_purpose::STANDARD.encode(&bytes[..MAX_WINDOW_BYTES])),
            window((2 * MAX_WINDOW_BYTES) as u64, &general_purpose::STANDARD.encode(&bytes[2 * MAX_WINDOW_BYTES..])),
        ];
        let temps = FakeTemps::with(Vec::new());
        let source = MemSource::new(bytes.clone());
        let answer = fill_request(&temps, &base, OWN, "assets/incoming-x", ID, URI, bytes.len() as u64, &full, |_| Ok(source));
        assert_eq!(answer["status"], "ok");
        assert_eq!(temps.bytes(), bytes);
    }

    #[test]
    fn an_interrupted_read_is_retried_everywhere() {
        let bytes = seeded(15, 2 * PIECE_BYTES + 3);
        let windows = windows_of(&bytes);
        // Windows 0..2, pieces 3..5, the probe 6, re-reads 7..9: interrupt each once.
        for interrupted in 0..10 {
            let mut source = MemSource::new(bytes.clone());
            source.interrupt_at_read = Some(interrupted);
            let temps = FakeTemps::with(Vec::new());
            let result = fill_fake(&temps, source, bytes.len() as u64, &windows);
            assert_eq!(status_of(&result), Status::Ok, "interrupted read {}", interrupted);
            assert_eq!(temps.bytes(), bytes);
        }
    }

    // -----------------------------------------------------------------------
    // RF14: the import slot
    // -----------------------------------------------------------------------

    #[test]
    fn rf14_a_fill_leaves_the_import_slot_as_it_was() {
        let base = scratch("rf14");
        let slot = crate::native_import::slot();
        let opened = crate::native_import::open_with(slot, URI, OWN, base.clone(), |_| Ok(MemSource::new(vec![0u8; 64]))).unwrap();
        let job = opened["job"].as_str().unwrap().to_string();
        let observe = || (crate::native_import::slot_holds_job(), crate::native_import::copied_bytes(), slot.status(Some(&job), 0).unwrap());
        let before = observe();
        let (fill_base, _target, temp) = real_write("rf14fill");
        let bytes = seeded(13, 70_000);
        let source = MemSource::new(bytes.clone());
        let result = fill_with(&RealTemps, &temp, URI, OWN, 70_000, &windows_of(&bytes), |_| Ok(source));
        assert_eq!(status_of(&result), Status::Ok);
        assert!(before.0);
        assert_eq!(before, observe());
        slot.close(&job).unwrap();
        let _ = fs::remove_dir_all(&base);
        let _ = fs::remove_dir_all(&fill_base);
    }

    // -----------------------------------------------------------------------
    // The answer
    // -----------------------------------------------------------------------

    #[test]
    fn the_answer_carries_status_length_digest_and_timings() {
        let base = std::env::temp_dir().join(format!("risu-native-asset-answer-{}", uuid::Uuid::new_v4().simple()));
        let bytes = b"abc".to_vec();
        let windows = vec![WindowArg { offset: 0, data: general_purpose::STANDARD.encode(&bytes) }];
        let temps = FakeTemps::with(Vec::new());
        let source = MemSource::new(bytes.clone());
        let answer = fill_request(&temps, &base, OWN, "assets/incoming-answer", ID, URI, 3, &windows, |_| Ok(source));
        assert_eq!(answer["status"], "ok");
        assert_eq!(answer["length"], 3);
        assert_eq!(answer["digest"], vector("abc").1);
        for part in ["open", "read", "hash", "write", "total"] {
            assert!(answer["timings"][part].as_f64().unwrap() >= 0.0, "{}", part);
        }
        let temps = FakeTemps::default();
        let answer = fill_request(&temps, &base, OWN, "assets/incoming-answer", ID, URI, 3, &windows, no_open);
        assert_eq!(answer, json!({ "status": "tempGone", "detail": "no temp" }));
    }
}
