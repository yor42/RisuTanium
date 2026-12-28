//! The sync-folder record, `<app_local_data>/.sync-folder.json` on a PC and
//! `<noBackupFilesDir>/.sync-folder.json` on Android, so that it does not travel to a new
//! phone:
//! `{"v":1,"root":{"kind":"path"|"saf","canon":...,"label":...,"at":...}|null,
//! "deviceTag":"<8 base32hex>","folders":{<id26>:{...}}}`.
//! The `canon` of a `path` root is the folder's path, that of a `saf` root the
//! `saf:<32 hex>` key of its tree.
//! A folder entry is any object, so a member a build does not know leaves the record
//! valid and is kept. `name` in it is this PC's name in that folder (the `pick` module).
//!
//! Decode order: missing, read failure, unparsable (over the cap, invalid JSON, a
//! `v` that is not a positive integer), a newer `v`, an unknown root `kind`, then the
//! strict v1 shape. A record that is not honoured (unparsable, newer, unknown kind)
//! stays byte for byte until pick or forget rewrites it. A record whose read failed
//! this time is not "not honoured": pick and `update` never rewrite it, because the
//! bytes may be fine and only unreadable now; forget replaces it.
//!
//! Every write is a whole-file durable replace, refused above `RECORD_READ_CAP` so a
//! record its own reader would call unparsable is never written. The record is not
//! held open: on Windows the local data directory is outside the page's allow scope,
//! and on macOS and Linux the capability deny list protects it.
//!
//! One process-wide mutex serialises every read-modify-write. It is a leaf lock: no
//! folder_fs lock is taken while it is held. While a run holds the run lock, pick
//! and forget answer `busy`.

use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};

use ring::rand::{SecureRandom, SystemRandom};
use serde::Serialize;
use serde_json::{Map, Value};
use tauri::{AppHandle, Runtime};

use super::SyncCode;
use crate::durable_write::FileOps;
use crate::folder_fs::held_file::{write_durable, TempNames};
use crate::folder_fs::FResult;
use crate::saf_tree::key::key_of_canon;
use crate::saf_tree::store::no_backup_dir;

pub(crate) const RECORD_FILE_NAME: &str = ".sync-folder.json";
pub(crate) const RECORD_TEMP_PREFIX: &str = ".sync-folder-";
const RECORD_TEMPS: TempNames = TempNames::new(RECORD_TEMP_PREFIX);
/// The largest record the reader accepts, and so the largest the writer produces.
pub(crate) const RECORD_READ_CAP: usize = 65_536;
const ALPHABET: &[u8; 32] = b"0123456789abcdefghijklmnopqrstuv";
const TAG_LEN: usize = 8;
const ID_LEN: usize = 26;

/// The record's path on a PC.
pub(crate) fn record_file_path(app_local_data_dir: &Path) -> PathBuf {
    app_local_data_dir.join(RECORD_FILE_NAME)
}

/// The record's path on Android, in the directory the plugin reported as
/// `noBackupFilesDir`, under the checks of the grant store's directory.
pub(crate) fn phone_record_path(reported: &str, app_local_data_dir: &Path) -> FResult<PathBuf> {
    Ok(no_backup_dir(reported, app_local_data_dir)?.join(RECORD_FILE_NAME))
}

/// Where this platform keeps the record. On Android it blocks on the plugin, so it runs on
/// a blocking thread.
pub(crate) fn record_path<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, SyncCode> {
    #[cfg(target_os = "android")]
    {
        crate::saf_tree::plugin::record_path(app).map_err(SyncCode::from)
    }
    #[cfg(not(target_os = "android"))]
    {
        use tauri::Manager;
        app.path().app_local_data_dir().map(|dir| record_file_path(&dir)).map_err(|_| SyncCode::Io)
    }
}

/// `len` characters of `0-9a-v`.
pub(crate) fn is_base32hex(text: &str, len: usize) -> bool {
    text.len() == len && text.bytes().all(|b| ALPHABET.contains(&b))
}

const KIND_PATH: &str = "path";
const KIND_SAF: &str = "saf";

/// The picked folder as stored. `canon` and `label` are device-local and never reach
/// the page except `label` through the pick and status replies.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub(crate) struct RootRec {
    pub(crate) kind: String,
    pub(crate) canon: String,
    pub(crate) label: String,
    pub(crate) at: u64,
}

impl RootRec {
    pub(crate) fn path(canon: String, label: String, at: u64) -> RootRec {
        RootRec { kind: KIND_PATH.to_owned(), canon, label, at }
    }

    /// The root of a document tree: `canon` is its `saf:<hex>` key.
    pub(crate) fn saf(canon: String, label: String, at: u64) -> RootRec {
        RootRec { kind: KIND_SAF.to_owned(), canon, label, at }
    }

    pub(crate) fn is_saf(&self) -> bool {
        self.kind == KIND_SAF
    }
}

/// A strict v1 record. The field order is the written key order.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub(crate) struct RecordV1 {
    pub(crate) v: u8,
    pub(crate) root: Option<RootRec>,
    #[serde(rename = "deviceTag")]
    pub(crate) device_tag: String,
    pub(crate) folders: Map<String, Value>,
}

/// What reading the record found.
#[derive(Clone, Debug, PartialEq)]
pub(crate) enum RecordState {
    Missing,
    Ok(RecordV1),
    /// The open or the read failed for a reason other than "not found". The bytes
    /// may be valid.
    ReadFailed,
    Unparsable,
    /// A `v` above 1.
    Newer,
    /// A v1 root whose `kind` is neither `path` nor `saf` (a future platform's record).
    UnknownKind,
}

fn folders_valid(folders: &Map<String, Value>) -> bool {
    folders.iter().all(|(key, value)| is_base32hex(key, ID_LEN) && value.is_object())
}

fn decode_root(root: &Map<String, Value>) -> Option<RootRec> {
    if root.len() != 4 {
        return None;
    }
    let record = RootRec {
        kind: root.get("kind")?.as_str()?.to_owned(),
        canon: root.get("canon")?.as_str()?.to_owned(),
        label: root.get("label")?.as_str()?.to_owned(),
        at: root.get("at")?.as_u64()?,
    };
    if record.is_saf() {
        key_of_canon(&record.canon)?;
    }
    Some(record)
}

fn decode_v1(top: &Map<String, Value>) -> Option<RecordV1> {
    if top.len() != 4 {
        return None;
    }
    let root = match top.get("root")? {
        Value::Null => None,
        Value::Object(root) => Some(decode_root(root)?),
        _ => return None,
    };
    let device_tag = top.get("deviceTag")?.as_str()?;
    if !is_base32hex(device_tag, TAG_LEN) {
        return None;
    }
    let folders = top.get("folders")?.as_object()?;
    if !folders_valid(folders) {
        return None;
    }
    Some(RecordV1 { v: 1, root, device_tag: device_tag.to_owned(), folders: folders.clone() })
}

/// The state of the bytes of an existing, fully read record.
pub(crate) fn decode(bytes: &[u8]) -> RecordState {
    if bytes.len() > RECORD_READ_CAP {
        return RecordState::Unparsable;
    }
    let Ok(Value::Object(top)) = serde_json::from_slice::<Value>(bytes) else {
        return RecordState::Unparsable;
    };
    match top.get("v").and_then(Value::as_u64) {
        Some(1) => {}
        Some(v) if v > 1 => return RecordState::Newer,
        _ => return RecordState::Unparsable,
    }
    match top.get("root") {
        Some(Value::Null) => {}
        Some(Value::Object(root)) => match root.get("kind") {
            Some(Value::String(kind)) if kind == KIND_PATH || kind == KIND_SAF => {}
            Some(Value::String(_)) => return RecordState::UnknownKind,
            _ => return RecordState::Unparsable,
        },
        _ => return RecordState::Unparsable,
    }
    match decode_v1(&top) {
        Some(record) => RecordState::Ok(record),
        None => RecordState::Unparsable,
    }
}

/// Reads the record through `ops.open_read`. A directory at the path counts as a
/// read failure: on Unix the open succeeds and the read fails, on Windows the open
/// is refused.
pub(crate) fn read_record<O: FileOps>(ops: &O, path: &Path) -> RecordState {
    let mut reader = match ops.open_read(path) {
        Ok(reader) => reader,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return RecordState::Missing,
        Err(_) => return RecordState::ReadFailed,
    };
    let mut bytes = Vec::new();
    match (&mut reader).take(RECORD_READ_CAP as u64 + 1).read_to_end(&mut bytes) {
        Ok(_) => decode(&bytes),
        Err(_) => RecordState::ReadFailed,
    }
}

/// The write: refused above the cap, otherwise a durable whole-file replace. An
/// error leaves the record as it was.
fn write_record<O: FileOps>(ops: &O, path: &Path, record: &RecordV1) -> Result<(), SyncCode> {
    let bytes = serde_json::to_vec(record).map_err(|_| SyncCode::Io)?;
    if bytes.len() > RECORD_READ_CAP {
        return Err(SyncCode::Io);
    }
    #[cfg(windows)]
    let written = write_durable(ops, path, &bytes, RECORD_TEMPS, "sync folder", &mut None);
    #[cfg(not(windows))]
    let written = write_durable(ops, path, &bytes, RECORD_TEMPS, "sync folder");
    // A failed directory flush is `Ok(false)`: the replace happened.
    written.map(|_| ()).map_err(|_| SyncCode::Io)
}

/// 8 base32hex characters from 5 random bytes.
fn new_device_tag() -> Result<String, SyncCode> {
    let mut bytes = [0u8; 5];
    SystemRandom::new().fill(&mut bytes).map_err(|_| SyncCode::Io)?;
    let bits = bytes.iter().fold(0u64, |acc, b| (acc << 8) | u64::from(*b));
    Ok((0..TAG_LEN).map(|i| ALPHABET[((bits >> (5 * (TAG_LEN - 1 - i))) & 31) as usize] as char).collect())
}

/// A new v1 record with a new tag.
fn fresh(root: Option<RootRec>) -> Result<RecordV1, SyncCode> {
    Ok(RecordV1 { v: 1, root, device_tag: new_device_tag()?, folders: Map::new() })
}

#[derive(Clone, Copy)]
enum Op {
    Pick,
    Forget,
    Update,
    Tag,
}

impl Op {
    fn is_pick_or_forget(self) -> bool {
        matches!(self, Op::Pick | Op::Forget)
    }
}

#[derive(Clone, Copy)]
struct Inner {
    run_held: bool,
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// The managed state: one instance per process.
pub(crate) struct SyncState {
    inner: Arc<Mutex<Inner>>,
    /// Runs between the read and the decision of a read-modify-write.
    #[cfg(test)]
    test_hook: Option<Arc<dyn Fn() + Send + Sync>>,
}

/// The run lock; dropping it, also while unwinding, releases it.
pub(crate) struct RunGuard<'a> {
    state: &'a SyncState,
}

impl Drop for RunGuard<'_> {
    fn drop(&mut self) {
        lock(&self.state.inner).run_held = false;
    }
}

/// The run lock held across calls: it owns a handle to the lock state, so a session can
/// keep it between IPC calls. Dropping it, also while unwinding, releases the run.
pub(crate) struct OwnedRun {
    inner: Arc<Mutex<Inner>>,
}

impl Drop for OwnedRun {
    fn drop(&mut self) {
        lock(&self.inner).run_held = false;
    }
}

/// What the bind decision found in `folders`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Bind {
    /// `folders` was empty: `{folderId:{}}` was written.
    NewlyBound,
    /// `folders` already names this folder: nothing was written.
    Bound,
    /// `folders` names another folder: nothing was written.
    FolderChanged,
    /// The root is no longer the one the run opened its sink on: nothing was written.
    RootChanged,
}

impl SyncState {
    pub(crate) fn new() -> SyncState {
        SyncState {
            inner: Arc::new(Mutex::new(Inner { run_held: false })),
            #[cfg(test)]
            test_hook: None,
        }
    }

    #[cfg(test)]
    pub(crate) fn with_hook(hook: Arc<dyn Fn() + Send + Sync>) -> SyncState {
        SyncState { inner: Arc::new(Mutex::new(Inner { run_held: false })), test_hook: Some(hook) }
    }

    fn after_read(&self) {
        #[cfg(test)]
        if let Some(hook) = &self.test_hook {
            hook();
        }
    }

    /// The one shape of every read-modify-write: the lock, the run check, the read,
    /// the decision, the write. `decide` answers the value to return and the record
    /// to write, if any.
    fn rmw<O: FileOps, T>(
        &self,
        ops: &O,
        path: &Path,
        op: Op,
        decide: impl FnOnce(RecordState) -> Result<(T, Option<RecordV1>), SyncCode>,
    ) -> Result<T, SyncCode> {
        let guard = lock(&self.inner);
        if guard.run_held && op.is_pick_or_forget() {
            return Err(SyncCode::Busy);
        }
        let state = read_record(ops, path);
        self.after_read();
        let (out, write) = decide(state)?;
        if let Some(record) = write {
            write_record(ops, path, &record)?;
        }
        Ok(out)
    }

    /// Binds the record to `root`. Over an Ok record the tag and `folders` are kept;
    /// over a missing or not-honoured record a new v1 with a new tag is written; over
    /// a read failure nothing is written (`io`).
    pub(crate) fn pick_root<O: FileOps>(&self, ops: &O, path: &Path, root: RootRec) -> Result<(), SyncCode> {
        self.rmw(ops, path, Op::Pick, |state| match state {
            RecordState::ReadFailed => Err(SyncCode::Io),
            RecordState::Ok(mut record) => {
                record.root = Some(root);
                Ok(((), Some(record)))
            }
            _ => Ok(((), Some(fresh(Some(root))?))),
        })
    }

    /// Clears the root and `folders`, keeping the tag. A missing record stays
    /// missing; a not-honoured or unreadable record is replaced by a fresh v1.
    pub(crate) fn forget<O: FileOps>(&self, ops: &O, path: &Path) -> Result<(), SyncCode> {
        self.rmw(ops, path, Op::Forget, |state| match state {
            RecordState::Missing => Ok(((), None)),
            RecordState::Ok(mut record) => {
                record.root = None;
                record.folders = Map::new();
                Ok(((), Some(record)))
            }
            _ => Ok(((), Some(fresh(None)?))),
        })
    }

    /// Edits `folders` of an Ok record. A record that is not honoured answers
    /// `not-honoured` and is not touched; a read failure answers `io`. A result the
    /// reader would not accept, by shape or by size, is `io` and writes nothing.
    pub(crate) fn update<O: FileOps>(
        &self,
        ops: &O,
        path: &Path,
        edit: impl FnOnce(&mut Map<String, Value>),
    ) -> Result<(), SyncCode> {
        self.rmw(ops, path, Op::Update, |state| match state {
            RecordState::ReadFailed => Err(SyncCode::Io),
            RecordState::Ok(mut record) => {
                edit(&mut record.folders);
                if !folders_valid(&record.folders) {
                    return Err(SyncCode::Io);
                }
                Ok(((), Some(record)))
            }
            _ => Err(SyncCode::NotHonoured),
        })
    }

    /// The bind decision of a session, one read-modify-write that is allowed inside a
    /// run. `at` is the root's `at` the run read when it opened its sink: a different
    /// root now is `RootChanged`. Empty `folders` becomes `{folderId:{}}`; the same id is
    /// `Bound`; another id is `FolderChanged`; the last two write nothing.
    pub(crate) fn bind<O: FileOps>(&self, ops: &O, path: &Path, folder_id: &str, at: u64) -> Result<Bind, SyncCode> {
        self.rmw(ops, path, Op::Update, |state| match state {
            RecordState::ReadFailed => Err(SyncCode::Io),
            RecordState::Ok(mut record) => {
                if record.root.as_ref().map(|root| root.at) != Some(at) {
                    return Ok((Bind::RootChanged, None));
                }
                if record.folders.contains_key(folder_id) {
                    return Ok((Bind::Bound, None));
                }
                if !record.folders.is_empty() {
                    return Ok((Bind::FolderChanged, None));
                }
                record.folders.insert(folder_id.to_owned(), Value::Object(Map::new()));
                if !folders_valid(&record.folders) {
                    return Err(SyncCode::Io);
                }
                Ok((Bind::NewlyBound, Some(record)))
            }
            _ => Err(SyncCode::NotHonoured),
        })
    }

    /// The device tag of an Ok record.
    #[cfg_attr(not(test), allow(dead_code))] // the first caller is a later stage
    pub(crate) fn device_tag<O: FileOps>(&self, ops: &O, path: &Path) -> Result<String, SyncCode> {
        self.rmw(ops, path, Op::Tag, |state| match state {
            RecordState::ReadFailed => Err(SyncCode::Io),
            RecordState::Ok(record) => Ok((record.device_tag, None)),
            _ => Err(SyncCode::NotHonoured),
        })
    }

    /// The state of the record and whether a run holds the lock, read under the
    /// lock so a concurrent write is never seen half done.
    pub(crate) fn observe<O: FileOps>(&self, ops: &O, path: &Path) -> (RecordState, bool) {
        let guard = lock(&self.inner);
        (read_record(ops, path), guard.run_held)
    }

    /// The canonical path of the bound sync folder, read under the lock. Only an Ok
    /// record that names a root answers `Some`; every other state, a read failure
    /// included, is "no sync folder".
    pub(crate) fn bound_canon<O: FileOps>(&self, ops: &O, path: &Path) -> Option<String> {
        match self.observe(ops, path).0 {
            RecordState::Ok(RecordV1 { root: Some(root), .. }) => Some(root.canon),
            _ => None,
        }
    }

    #[cfg_attr(not(desktop), allow(dead_code))] // the commands that call it are desktop-gated
    pub(crate) fn running(&self) -> bool {
        lock(&self.inner).run_held
    }

    /// Takes the run lock; a second call answers `busy`. In this stage only tests
    /// call it.
    #[cfg_attr(not(test), allow(dead_code))] // the first caller is a later stage
    pub(crate) fn begin_run(&self) -> Result<RunGuard<'_>, SyncCode> {
        let mut guard = lock(&self.inner);
        if guard.run_held {
            return Err(SyncCode::Busy);
        }
        guard.run_held = true;
        Ok(RunGuard { state: self })
    }

    /// Takes the run lock for a session; a second call answers `busy`.
    pub(crate) fn begin_owned_run(&self) -> Result<OwnedRun, SyncCode> {
        let mut guard = lock(&self.inner);
        if guard.run_held {
            return Err(SyncCode::Busy);
        }
        guard.run_held = true;
        Ok(OwnedRun { inner: Arc::clone(&self.inner) })
    }
}
