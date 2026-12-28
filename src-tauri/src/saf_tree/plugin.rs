//! The seam between the tree authority and the Kotlin `saf-tree` plugin, and the Tauri
//! plugin that carries it. This is the only module of the store that names a Tauri type.
//!
//! - `Transport`: one blocking verb call and the picker's async call. The real transport
//!   is the plugin handle on Android; tests use a fake.
//! - `bounded`: runs a verb on a blocking worker and waits a bounded time. The worker
//!   adopts whatever the reply carries (a descriptor) before it hands the result on, so a
//!   reply that arrives after the caller gave up is dropped on the worker and closed, never
//!   leaked.
//! - `AndroidSaf` (grants and picker) and `AndroidTreeIo` (the read verbs of one tree)
//!   implement the `tree_io` traits over a transport.
//! - `init`: the plugin named `saf-tree`. Its invoke handler refuses every page invoke
//!   and answers true, so nothing falls through to Kotlin; no capability names the plugin.
//!   On Android its setup registers the Kotlin class; a failed registration is caught and
//!   leaves the state unavailable, so the app starts and folder calls answer
//!   `folder-unsupported`.
//!
//! No authority section runs on the main thread or on the async runtime: every command
//! goes through `spawn_blocking`. The picker is the one verb awaited rather than blocked
//! on: its answer is obtained first, the store is checked before the picker opens, and
//! the answer is then handed to `Authority::pick` on the blocking thread that runs it.

use std::cell::RefCell;
use std::fs::File;
use std::future::Future;
use std::path::{Path, PathBuf};
use std::pin::Pin;
use std::sync::mpsc::{sync_channel, RecvTimeoutError};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

use serde_json::{json, Value};
use tauri::ipc::Invoke;
use tauri::plugin::{Builder, TauriPlugin};
use tauri::{AppHandle, Manager, Runtime};

use super::authority::{Authority, CheckedTree, PickReply, SyncPickError};
use super::folder_fs::{checked_read, SafFolderFs};
use super::folder_write::{checked_write, Settled};
use super::key::key_of_canon;
use super::store::{self, Load};
use super::tree_io::{
    Caps, Entry, Grant, Grants, Identity, Picker, PickerAnswer, Publish, TreeErr, TreeIo, TreeResult, WriteMode,
};
use super::tree_write::{SafWriteFile, SAF_FREE_BYTES, SAF_SET_LEN};
use super::wire::{self, CallError, DocRow, RowReply};
use crate::durable_write::RealOps;
use crate::folder_fs::commands::{settle_write_with, WriteCall};
use crate::folder_fs::outstanding::{Held, Outstanding, OUTSTANDING};
use crate::folder_fs::write_record::{WriteFail, WriteRecord, WriteReply};
use crate::folder_fs::{Code, FResult};
use crate::sync_folder::record::{phone_record_path, RootRec, SyncState};
use crate::sync_folder::SyncCode;

/// The plugin's name: the Tauri plugin and the Kotlin class are registered under it.
pub(crate) const PLUGIN_NAME: &str = "saf-tree";

/// The Kotlin side: the application id the class lives under, and its name.
#[cfg(target_os = "android")]
const ANDROID_PACKAGE: &str = "io.github.yor42.risutanium";
#[cfg(target_os = "android")]
const ANDROID_CLASS: &str = "SafTreePlugin";

/// How long a verb other than the picker is waited for.
pub(crate) const CALL_WAIT: Duration = Duration::from_secs(30);

/// What a page invoke of any command of this plugin is answered with.
const REFUSED_PAGE: &str = "refused-saf: the saf-tree plugin has no page commands";

// ---------------------------------------------------------------------------
// Transport and the bounded call
// ---------------------------------------------------------------------------

pub(crate) type PickFuture = Pin<Box<dyn Future<Output = Result<Value, CallError>> + Send>>;

/// One way to reach the Kotlin plugin.
pub(crate) trait Transport: Send + Sync + 'static {
    /// One verb, blocking until Kotlin replies. Never called from the main thread.
    fn call(&self, verb: &str, args: Value) -> Result<Value, CallError>;
    /// The picker: resolves when the user has answered, with no timeout.
    fn pick(&self) -> PickFuture;
}

/// Runs `verb` on a blocking worker and waits at most `wait` for `decode`'s result. The
/// worker runs `decode` right after the call returns, in the same step, so a descriptor
/// in the reply is owned by `T` from the moment it exists. When the caller has stopped
/// waiting, the worker's send fails and drops `T` there.
pub(crate) fn bounded<T, D>(
    transport: &Arc<dyn Transport>,
    verb: &'static str,
    args: Value,
    wait: Duration,
    decode: D,
) -> Result<T, CallError>
where
    T: Send + 'static,
    D: FnOnce(Value) -> Result<T, CallError> + Send + 'static,
{
    bounded_with(transport, verb, args, wait, decode, None)
}

/// `bounded` for a call that may change the document. `hold` is moved into the worker and
/// dropped only after the transport call, the decode and the send have finished, so the
/// outstanding count stays up for a call whose caller timed out but whose worker call may
/// still land. The caller builds the hold before the worker exists; it is never taken here.
pub(crate) fn bounded_with<T, D>(
    transport: &Arc<dyn Transport>,
    verb: &'static str,
    args: Value,
    wait: Duration,
    decode: D,
    hold: Option<Held>,
) -> Result<T, CallError>
where
    T: Send + 'static,
    D: FnOnce(Value) -> Result<T, CallError> + Send + 'static,
{
    let (sender, receiver) = sync_channel::<Result<T, CallError>>(1);
    let transport = Arc::clone(transport);
    tauri::async_runtime::spawn_blocking(move || {
        let _hold = hold;
        let outcome = transport.call(verb, args).and_then(decode);
        let _ = sender.send(outcome);
    });
    match receiver.recv_timeout(wait) {
        Ok(outcome) => outcome,
        Err(RecvTimeoutError::Timeout) => Err(CallError::Timeout),
        Err(RecvTimeoutError::Disconnected) => Err(CallError::Malformed),
    }
}

/// A transport and its wait, shared by the grant half and the tree half.
#[derive(Clone)]
pub(crate) struct Link {
    transport: Arc<dyn Transport>,
    wait: Duration,
    /// Counts the mutating calls that are on a worker, whether or not their caller waits.
    outstanding: Arc<Outstanding>,
}

impl Link {
    /// A link that counts on the process instance.
    pub(crate) fn new(transport: Arc<dyn Transport>, wait: Duration) -> Link {
        Link::with_outstanding(transport, wait, OUTSTANDING.clone())
    }

    pub(crate) fn with_outstanding(transport: Arc<dyn Transport>, wait: Duration, outstanding: Arc<Outstanding>) -> Link {
        Link { transport, wait, outstanding }
    }

    pub(super) fn call<T, D>(&self, verb: &'static str, args: Result<Value, CallError>, decode: D) -> Result<T, CallError>
    where
        T: Send + 'static,
        D: FnOnce(Value) -> Result<T, CallError> + Send + 'static,
    {
        bounded(&self.transport, verb, args?, self.wait, decode)
    }

    /// `call` for a verb that may change the document: the call is counted as outstanding
    /// from before the worker starts until the worker call has ended.
    pub(super) fn call_mut<T, D>(&self, verb: &'static str, args: Result<Value, CallError>, decode: D) -> Result<T, CallError>
    where
        T: Send + 'static,
        D: FnOnce(Value) -> Result<T, CallError> + Send + 'static,
    {
        let hold = self.outstanding.enter();
        bounded_with(&self.transport, verb, args?, self.wait, decode, Some(hold))
    }

    fn persisted(&self) -> Result<Vec<Grant>, CallError> {
        self.call(wire::VERB_PERSISTED, Ok(json!({})), |reply| wire::decode_persisted(&reply))
    }

    /// Whether the persisted list still names `identity`. A list that cannot be read
    /// counts as held: the failure is then a refusal, not a revocation.
    fn grant_held(&self, identity: &Identity) -> bool {
        match self.persisted() {
            Ok(grants) => grants.iter().any(|grant| grant.tree.as_ref() == Some(identity)),
            Err(_) => true,
        }
    }

    /// The seam's error for a failed call about `identity`.
    fn err_for(&self, identity: &Identity, error: CallError) -> TreeErr {
        let held = if error.is_security() { self.grant_held(identity) } else { true };
        error.to_tree_err(held)
    }

    /// The root query: the tree's root document must answer and be a directory.
    fn query_root(&self, identity: &Identity) -> TreeResult<()> {
        let (tree, _) = wire::tree_and_document(&identity.0, &identity.1, &[]).map_err(|_| TreeErr::Missing)?;
        let row = self
            .call(wire::VERB_ROOT_INFO, wire::args_root_info(&tree), |reply| wire::decode_row(&reply))
            .map_err(|error| match self.err_for(identity, error) {
                TreeErr::NotFound => TreeErr::Missing,
                other => other,
            })?;
        match row {
            RowReply::Row(row) if !row.is_dir() => Err(TreeErr::Missing),
            _ => Ok(()),
        }
    }
}

// ---------------------------------------------------------------------------
// The grant half and the picker
// ---------------------------------------------------------------------------

thread_local! {
    /// The picker's answer for the `Authority::pick` that is about to run on this thread.
    static PICKED: RefCell<Option<TreeResult<PickerAnswer>>> = const { RefCell::new(None) };
}

/// Clears the stored answer when `Authority::pick` returns, normally or by panic.
struct PickedGuard;

impl Drop for PickedGuard {
    fn drop(&mut self) {
        PICKED.with(|slot| slot.borrow_mut().take());
    }
}

/// Runs `body` with `answer` as the one answer `AndroidSaf::pick_tree` gives on this
/// thread. The picker itself is never opened by `pick_tree`: it was awaited before.
pub(crate) fn with_picked<T>(answer: TreeResult<PickerAnswer>, body: impl FnOnce() -> T) -> T {
    PICKED.with(|slot| *slot.borrow_mut() = Some(answer));
    let _guard = PickedGuard;
    body()
}

/// The persisted-grant verbs and the picker seam over a transport.
pub(crate) struct AndroidSaf {
    link: Link,
}

impl AndroidSaf {
    pub(crate) fn new(link: Link) -> AndroidSaf {
        AndroidSaf { link }
    }

    fn plain(&self, error: CallError) -> TreeErr {
        error.to_tree_err(true)
    }
}

impl Picker for AndroidSaf {
    fn pick_tree(&self) -> TreeResult<PickerAnswer> {
        PICKED.with(|slot| slot.borrow_mut().take()).unwrap_or(Err(TreeErr::Io))
    }
}

impl Grants for AndroidSaf {
    fn persisted(&self) -> TreeResult<Vec<Grant>> {
        self.link.persisted().map_err(|error| self.plain(error))
    }

    fn take(&self, uri: &str) -> TreeResult<()> {
        self.link
            .call(wire::VERB_TAKE, wire::args_uri(uri), |reply| wire::decode_empty(&reply))
            .map_err(|error| self.plain(error))
    }

    fn release(&self, uri: &str) -> TreeResult<()> {
        self.link
            .call(wire::VERB_RELEASE, wire::args_uri(uri), |reply| wire::decode_empty(&reply))
            .map_err(|error| self.plain(error))
    }

    fn query_root(&self, identity: &Identity) -> TreeResult<()> {
        self.link.query_root(identity)
    }
}

// ---------------------------------------------------------------------------
// The read verbs of one tree
// ---------------------------------------------------------------------------

/// The read verbs of one granted tree. A directory is the list of its names below the
/// root; every document URI is built from it by `uri::document_uri` and no URI or id the
/// provider returned is ever used to reach a document.
pub(crate) struct AndroidTreeIo {
    pub(super) link: Link,
    pub(super) identity: Identity,
    /// What this tree supports; `set_len` reads it, never the constants directly.
    pub(super) caps: Caps,
}

/// What `AndroidTreeIo::list_strict` saw of a directory.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct StrictListing {
    /// The rows that have a name, as the provider reported them; a missing size stays
    /// missing.
    pub(crate) rows: Vec<DocRow>,
    /// At least one entry had no text form and is not in `rows`, so the directory holds
    /// more than `rows` shows.
    pub(crate) skipped: bool,
}

/// The fake provider, for the tests of a consumer outside this module.
#[cfg(test)]
pub(crate) mod test_provider {
    pub(crate) use super::super::fake_provider::{Fail, FakeProvider, Fold, Injection, RootRow, AUTH, BASE};
}

/// Descriptors of a host without raw ones: the fake provider registers a `File` and
/// answers its number. A number that is not held here is not a descriptor.
#[cfg(all(test, windows))]
pub(super) mod test_fds {
    use std::collections::BTreeMap;
    use std::fs::File;
    use std::sync::atomic::{AtomicI32, Ordering};
    use std::sync::Mutex;

    /// Far above the small numbers the scripted replies of other tests answer.
    static NEXT: AtomicI32 = AtomicI32::new(1 << 24);
    static FILES: Mutex<BTreeMap<i32, File>> = Mutex::new(BTreeMap::new());

    pub(in crate::saf_tree) fn register(file: File) -> i32 {
        let number = NEXT.fetch_add(1, Ordering::Relaxed);
        FILES.lock().unwrap().insert(number, file);
        number
    }

    pub(super) fn take(number: i32) -> Option<File> {
        FILES.lock().unwrap().remove(&number)
    }
}

/// Takes ownership of a detached descriptor. It runs on the worker, right after the
/// blocking call returns.
pub(super) fn adopt_fd(fd: i32) -> Result<File, CallError> {
    #[cfg(unix)]
    {
        use std::os::fd::{FromRawFd, OwnedFd};
        // SAFETY: Kotlin detached `fd` for this reply and nothing else owns it.
        let owned = unsafe { OwnedFd::from_raw_fd(fd) };
        Ok(File::from(owned))
    }
    #[cfg(not(unix))]
    {
        #[cfg(all(test, windows))]
        if let Some(file) = test_fds::take(fd) {
            return Ok(file);
        }
        let _ = fd;
        Err(CallError::Malformed)
    }
}

impl AndroidTreeIo {
    pub(crate) fn new(link: Link, authority: &str, tree_doc_id: &str) -> AndroidTreeIo {
        let caps = Caps {
            publish: Publish::None,
            sync_dir: false,
            set_len: SAF_SET_LEN,
            read_at: true,
            free_bytes: SAF_FREE_BYTES,
        };
        AndroidTreeIo { link, identity: (authority.to_owned(), tree_doc_id.to_owned()), caps }
    }

    /// A tree whose capabilities are set by the test.
    #[cfg(test)]
    pub(crate) fn with_caps(mut self, caps: Caps) -> AndroidTreeIo {
        self.caps = caps;
        self
    }

    pub(super) fn uris(&self, segments: &[String]) -> TreeResult<(String, String)> {
        let refs: Vec<&str> = segments.iter().map(String::as_str).collect();
        wire::tree_and_document(&self.identity.0, &self.identity.1, &refs).map_err(|_| TreeErr::NotFound)
    }

    pub(super) fn fail(&self, error: CallError) -> TreeErr {
        self.link.err_for(&self.identity, error)
    }

    /// The row of the document `segments` names. The leaf is looked up in the listing of
    /// its parent by exact name: a provider answers a single-document query for a case
    /// variant by echoing the request, so only the listing says which spellings exist.
    /// The row must also carry the document id the segments spell.
    pub(super) fn row_of(&self, segments: &[String]) -> TreeResult<DocRow> {
        self.uris(segments)?;
        let Some((name, parent)) = segments.split_last() else {
            return Err(TreeErr::NotFound);
        };
        let (tree, document) = self.uris(parent)?;
        let rows = self
            .link
            .call(wire::VERB_LIST, wire::args_list(&tree, &document), |reply| wire::decode_list(&reply))
            .map_err(|error| self.fail(error))?;
        let expected = format!("{}/{}", self.identity.1, segments.join("/"));
        rows.into_iter()
            .find_map(|row| match row {
                RowReply::Row(row) if row.name == *name && row.id == expected => Some(row),
                _ => None,
            })
            .ok_or(TreeErr::NotFound)
    }

    /// The row of the document `segments` names, asked for by its id; no segments is the
    /// root. It does not list the parent.
    ///
    /// - A row means that something answers to the id. It does not show this spelling: a
    ///   case-insensitive volume answers a case variant and echoes the request.
    /// - `NotFound` means that the provider could not stat the id. A file that is not
    ///   there answers so, and so does one that could not be looked at, so it narrows the
    ///   doubt about an absence without ending it.
    /// - `Revoked` means that the grant is gone. Every other failure is no answer at all,
    ///   and neither is a row without text form (`Io`).
    pub(crate) fn query_by_id(&self, segments: &[String]) -> TreeResult<DocRow> {
        let (_, document) = self.uris(segments)?;
        let reply = self
            .link
            .call(wire::VERB_QUERY, wire::args_query(&document), |reply| wire::decode_row(&reply))
            .map_err(|error| self.fail(error))?;
        match reply {
            RowReply::Row(row) => Ok(row),
            RowReply::Unrepresentable => Err(TreeErr::Io),
        }
    }

    /// Opens the file `segments` names by its id, without listing its parent. The answer
    /// is what the open said: `NotFound` covers other failures too and must be confirmed
    /// by `query_by_id`, and a folder answers `Io`.
    pub(crate) fn open_read_by_id(&self, segments: &[String]) -> TreeResult<File> {
        let (_, document) = self.uris(segments)?;
        self.link
            .call(wire::VERB_OPEN_READ, wire::args_open_read(&document), |reply| adopt_fd(wire::decode_fd(&reply)?))
            .map_err(|error| self.fail(error))
    }

    /// The children of `dir` as the provider reported them, with what `TreeIo::list` hides:
    /// a size that is missing, and that a row was left out.
    ///
    /// No rows and nothing skipped does not prove that the directory is empty: Android's
    /// provider lists a directory it cannot read as empty. A non-empty answer is believed.
    pub(crate) fn list_strict(&self, dir: &[String]) -> TreeResult<StrictListing> {
        let (tree, document) = self.uris(dir)?;
        let replies = self
            .link
            .call(wire::VERB_LIST, wire::args_list(&tree, &document), |reply| wire::decode_list(&reply))
            .map_err(|error| self.fail(error))?;
        let mut listing = StrictListing { rows: Vec::with_capacity(replies.len()), skipped: false };
        for reply in replies {
            match reply {
                RowReply::Row(row) => listing.rows.push(row),
                RowReply::Unrepresentable => listing.skipped = true,
            }
        }
        Ok(listing)
    }
}

pub(super) fn child(dir: &[String], name: &str) -> Vec<String> {
    let mut path = dir.to_vec();
    path.push(name.to_owned());
    path
}

impl TreeIo for AndroidTreeIo {
    type Dir = Vec<String>;
    type File = File;
    type WFile = SafWriteFile;

    fn root(&self) -> TreeResult<Vec<String>> {
        let grants = self.link.persisted().map_err(|error| self.fail(error))?;
        let held = grants.iter().any(|grant| grant.tree.as_ref() == Some(&self.identity) && grant.read && grant.write);
        if !held {
            return Err(TreeErr::Revoked);
        }
        self.link.query_root(&self.identity)?;
        Ok(Vec::new())
    }

    fn child_dir(&self, dir: &Vec<String>, name: &str) -> TreeResult<Vec<String>> {
        let path = child(dir, name);
        if self.row_of(&path)?.is_dir() {
            Ok(path)
        } else {
            Err(TreeErr::NotFound)
        }
    }

    fn list(&self, dir: &Vec<String>) -> TreeResult<Vec<Entry>> {
        let (tree, document) = self.uris(dir)?;
        let rows = self
            .link
            .call(wire::VERB_LIST, wire::args_list(&tree, &document), |reply| wire::decode_list(&reply))
            .map_err(|error| self.fail(error))?;
        // An entry whose name has no text form cannot be named, opened or matched by a
        // consumer, so it is not listed.
        Ok(rows
            .into_iter()
            .filter_map(|row| match row {
                RowReply::Row(row) => Some(row.to_entry()),
                RowReply::Unrepresentable => None,
            })
            .collect())
    }

    fn stat(&self, dir: &Vec<String>, name: &str) -> TreeResult<Entry> {
        Ok(self.row_of(&child(dir, name))?.to_entry())
    }

    fn open_read(&self, dir: &Vec<String>, name: &str) -> TreeResult<File> {
        let path = child(dir, name);
        if self.row_of(&path)?.is_dir() {
            return Err(TreeErr::IsDir);
        }
        let (_, document) = self.uris(&path)?;
        self.link
            .call(wire::VERB_OPEN_READ, wire::args_open_read(&document), |reply| adopt_fd(wire::decode_fd(&reply)?))
            .map_err(|error| self.fail(error))
    }

    fn read_at(&self, file: &File, offset: u64, buf: &mut [u8]) -> TreeResult<usize> {
        #[cfg(unix)]
        {
            use std::os::unix::fs::FileExt;
            loop {
                match file.read_at(buf, offset) {
                    Ok(read) => return Ok(read),
                    Err(error) if error.kind() == std::io::ErrorKind::Interrupted => continue,
                    Err(_) => return Err(TreeErr::Io),
                }
            }
        }
        #[cfg(all(test, windows))]
        {
            use std::os::windows::fs::FileExt;
            file.seek_read(buf, offset).map_err(|_| TreeErr::Io)
        }
        #[cfg(not(any(unix, all(test, windows))))]
        {
            let _ = (file, offset, buf);
            Err(TreeErr::Io)
        }
    }

    fn caps(&self) -> Caps {
        self.caps
    }

    fn create_exact(&self, dir: &Vec<String>, name: &str) -> TreeResult<SafWriteFile> {
        self.write_create_exact(dir, name)
    }

    fn create_dir_exact(&self, dir: &Vec<String>, name: &str) -> TreeResult<()> {
        self.write_create_dir(dir, name)
    }

    fn open_write(&self, dir: &Vec<String>, name: &str, mode: WriteMode) -> TreeResult<SafWriteFile> {
        self.write_open(dir, name, mode)
    }

    fn write_all(&self, file: &SafWriteFile, bytes: &[u8]) -> TreeResult<()> {
        file.write_all(bytes)
    }

    fn sync(&self, file: &SafWriteFile) -> TreeResult<()> {
        file.sync()
    }

    fn set_len(&self, file: &SafWriteFile, len: u64) -> TreeResult<()> {
        file.set_len(self.caps().set_len, len)
    }

    fn sync_dir(&self, _dir: &Vec<String>) -> TreeResult<()> {
        Ok(())
    }

    fn rename_exact(&self, dir: &Vec<String>, from: &str, to: &str) -> TreeResult<()> {
        self.write_rename(dir, from, to)
    }

    fn move_into(&self, from_dir: &Vec<String>, name: &str, to_dir: &Vec<String>) -> TreeResult<()> {
        self.write_move(from_dir, name, to_dir)
    }

    fn delete_file(&self, dir: &Vec<String>, name: &str, expect_len: Option<u64>) -> TreeResult<()> {
        self.write_delete(dir, name, expect_len)
    }

    fn free_bytes(&self) -> Option<u64> {
        None
    }

    fn free_bytes_at(&self, file: &SafWriteFile) -> Option<u64> {
        file.free_bytes()
    }

    #[cfg(feature = "measure")]
    fn fstat_len(&self, file: &SafWriteFile) -> Option<u64> {
        file.fstat_len()
    }

    #[cfg(feature = "measure")]
    fn pread_write_fd(&self, file: &SafWriteFile, offset: u64, buf: &mut [u8]) -> Option<usize> {
        file.pread(offset, buf)
    }
}

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

pub(crate) type SafAuthority = Authority<AndroidSaf, RealOps>;

/// The authority, the store file it works on and the sync record beside that file.
#[derive(Clone)]
pub(crate) struct Built {
    pub(crate) authority: Arc<SafAuthority>,
    pub(crate) store_path: PathBuf,
    pub(crate) record_path: PathBuf,
}

/// Builds the authority: asks the plugin for `noBackupFilesDir`, accepts it only below
/// `app_local_data_dir` (`store::store_path`), binds the store file to it and places the
/// sync record in it.
pub(crate) fn build_authority(
    transport: &Arc<dyn Transport>,
    wait: Duration,
    app_local_data_dir: &Path,
    identifier: &str,
) -> FResult<Built> {
    let link = Link::new(Arc::clone(transport), wait);
    let reported = link
        .call(wire::VERB_NO_BACKUP_DIR, Ok(json!({})), |reply| wire::decode_no_backup(&reply))
        .map_err(|_| Code::Io)?;
    let store_path = store::store_path(&reported, app_local_data_dir)?;
    let record_path = phone_record_path(&reported, app_local_data_dir)?;
    let authority = Arc::new(Authority::new(AndroidSaf::new(link), RealOps, store_path.clone(), identifier));
    Ok(Built { authority, store_path, record_path })
}

/// The refusal an unusable store gives before the picker opens; the same answers
/// `Authority::pick` gives for it.
pub(crate) fn precheck_store(store_path: &Path) -> FResult<()> {
    match store::load(store_path) {
        Load::Loaded(_) | Load::Missing => Ok(()),
        Load::Unparsable | Load::Newer => Err(Code::NotSaved),
        Load::ReadFailed(_) => Err(Code::Io),
    }
}

/// Managed state. `transport` is `None` when the Kotlin class could not be registered.
pub(crate) struct SafState {
    transport: Option<Arc<dyn Transport>>,
    built: Mutex<Option<Built>>,
}

impl SafState {
    pub(crate) fn new(transport: Option<Arc<dyn Transport>>) -> SafState {
        SafState { transport, built: Mutex::new(None) }
    }

    fn lock(&self) -> MutexGuard<'_, Option<Built>> {
        self.built.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    /// The authority, built on first use. Runs on a blocking thread: the plugin call and
    /// the path resolver both wait for the UI thread on Android. A failure is not cached.
    fn built<R: Runtime>(&self, app: &AppHandle<R>) -> FResult<Built> {
        let transport = self.transport.as_ref().ok_or(Code::FolderUnsupported)?;
        let mut slot = self.lock();
        if let Some(built) = slot.as_ref() {
            return Ok(built.clone());
        }
        let base = app.path().app_local_data_dir().map_err(|_| Code::Io)?;
        let built = build_authority(transport, CALL_WAIT, &base, &app.config().identifier)?;
        *slot = Some(built.clone());
        Ok(built)
    }

    fn transport(&self) -> FResult<Arc<dyn Transport>> {
        self.transport.clone().ok_or(Code::FolderUnsupported)
    }
}

fn state_of<R: Runtime>(app: &AppHandle<R>) -> FResult<tauri::State<'_, SafState>> {
    app.try_state::<SafState>().ok_or(Code::FolderUnsupported)
}

/// The transport of the registered Kotlin class.
#[cfg_attr(not(feature = "measure"), allow(dead_code))] // only the self-test calls it so far
pub(crate) fn transport_of<R: Runtime>(app: &AppHandle<R>) -> FResult<Arc<dyn Transport>> {
    state_of(app)?.transport()
}

async fn blocking<R, T, B>(app: AppHandle<R>, body: B) -> FResult<T>
where
    R: Runtime,
    T: Send + 'static,
    B: FnOnce(&AppHandle<R>, Built) -> FResult<T> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(move || {
        let built = state_of(&app)?.built(&app)?;
        body(&app, built)
    })
    .await
    .map_err(|_| Code::Io)?
}

// ---------------------------------------------------------------------------
// What the folder commands call
// ---------------------------------------------------------------------------

/// Picks a tree and binds it. The store is checked before the picker opens, the picker
/// is awaited without a timeout, and the answer is then processed under the authority
/// lock on a blocking thread. `replacing` is the page canon of the folder the pick
/// re-binds; a value that is not a well-formed canon is `invalid` before the picker opens.
pub(crate) async fn pick<R: Runtime>(app: AppHandle<R>, replacing: Option<String>) -> FResult<PickReply> {
    let (built, transport) = blocking(app, |app, built| Ok((built, state_of(app)?.transport()?))).await?;
    if let Some(canon) = replacing.as_deref() {
        key_of_canon(canon).ok_or(Code::Invalid)?;
    }
    precheck_store(&built.store_path)?;
    let answer = match transport.pick().await {
        Ok(reply) => wire::decode_pick(&reply),
        Err(error) => Err(error),
    }
    .map_err(|error| error.to_tree_err(true));
    let authority = built.authority;
    tauri::async_runtime::spawn_blocking(move || with_picked(answer, || authority.pick(replacing.as_deref())))
        .await
        .map_err(|_| Code::Io)?
}

pub(crate) async fn retain<R: Runtime>(app: AppHandle<R>, keep: Vec<String>) -> FResult<()> {
    blocking(app, move |_, built| built.authority.retain(&keep)).await
}

pub(crate) async fn forget<R: Runtime>(app: AppHandle<R>, canon: String) -> FResult<()> {
    blocking(app, move |_, built| built.authority.forget(&canon)).await
}

pub(crate) async fn forget_all<R: Runtime>(app: AppHandle<R>) -> FResult<()> {
    blocking(app, |app, built| {
        let sync_key = bound_sync_key(app, &built);
        built.authority.forget_all_keeping(sync_key.as_deref())
    })
    .await
}

// ---------------------------------------------------------------------------
// What the sync folder calls
// ---------------------------------------------------------------------------

/// The key of the tree the sync record names, if it names one.
fn bound_sync_key<R: Runtime>(app: &AppHandle<R>, built: &Built) -> Option<String> {
    let canon = app.try_state::<SyncState>()?.bound_canon(&RealOps, &built.record_path)?;
    key_of_canon(&canon).map(str::to_owned)
}

/// The sync record's path. Blocks on the plugin, so it runs on a blocking thread.
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
pub(crate) fn record_path<R: Runtime>(app: &AppHandle<R>) -> FResult<PathBuf> {
    Ok(state_of(app)?.built(app)?.record_path)
}

/// `Authority::tree_of_key` of the app's authority. Runs on a blocking thread.
#[allow(dead_code)] // the phone's opener is its caller
pub(crate) fn tree_of_key<R: Runtime>(app: &AppHandle<R>, key: &str) -> FResult<Option<Identity>> {
    state_of(app)?.built(app)?.authority.tree_of_key(key)
}

/// Picks the sync folder's tree and writes the record that names it. A running Sync is
/// `busy` and an unusable store `io`, both before the picker opens.
pub(crate) async fn pick_sync<R: Runtime>(app: AppHandle<R>) -> Result<PickReply, SyncPickError<SyncCode>> {
    if app.try_state::<SyncState>().ok_or(Code::Io)?.running() {
        return Err(SyncPickError::Sync(SyncCode::Busy));
    }
    let (built, transport) = blocking(app.clone(), |app, built| Ok((built, state_of(app)?.transport()?))).await?;
    precheck_store(&built.store_path).map_err(|_| Code::Io)?;
    let answer = match transport.pick().await {
        Ok(reply) => wire::decode_pick(&reply),
        Err(error) => Err(error),
    }
    .map_err(|error| error.to_tree_err(true));
    let Built { authority, record_path, .. } = built;
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<SyncState>();
        with_picked(answer, || {
            authority.pick_sync(|canon, label, at| {
                state.pick_root(&RealOps, &record_path, RootRec::saf(canon.to_owned(), label.to_owned(), at))
            })
        })
    })
    .await
    .map_err(|_| Code::Io)?
}

/// Forgets the sync folder: the record, then its row and grant. `busy` while a Sync runs.
pub(crate) async fn forget_sync<R: Runtime>(app: AppHandle<R>) -> Result<(), SyncCode> {
    blocking(app, |app, built| {
        let state = app.try_state::<SyncState>().ok_or(Code::Io)?;
        Ok(built.authority.forget_sync(|| state.forget(&RealOps, &built.record_path)))
    })
    .await?
}

pub(crate) async fn check<R: Runtime>(app: AppHandle<R>, canon: String) -> FResult<CheckedTree> {
    blocking(app, move |_, built| built.authority.check(&canon)).await
}

/// One read of the folder `canon` names: its check, `body` over the tree, and its check
/// again (`checked_read`). The transport is obtained before the closure so that building the
/// tree cannot fail.
pub(crate) async fn read<R, T>(
    app: AppHandle<R>,
    canon: String,
    body: impl FnOnce(&SafFolderFs<AndroidTreeIo>) -> FResult<T> + Send + 'static,
) -> FResult<T>
where
    R: Runtime,
    T: Send + 'static,
{
    blocking(app, move |app, built| {
        let transport = state_of(app)?.transport()?;
        checked_read(
            || built.authority.check(&canon),
            |tree| AndroidTreeIo::new(Link::new(transport, CALL_WAIT), &tree.authority, &tree.tree_doc_id),
            body,
        )
    })
    .await
}

/// One write of a folder: the write record settles the token once, on a blocking thread
/// that owns `hold`, and the body is `checked_write` over the tree `make_tree` builds. The
/// body is synchronous and never goes through `blocking`, whose join error answers `io`: a
/// panic in it settles the token `outcome-unknown`, because a file verb may have run.
/// `make_tree` runs on the blocking thread and answers the folder's check and the maker of
/// its tree.
pub(crate) async fn write_reply<A, T, K, M, O>(
    record: Arc<WriteRecord>,
    call: WriteCall<A>,
    hold: Held,
    make_tree: impl FnOnce() -> FResult<(K, M)> + Send + 'static,
    op: O,
) -> Result<WriteReply, String>
where
    A: Send + 'static,
    T: TreeIo<Dir = Vec<String>>,
    K: Fn() -> FResult<CheckedTree>,
    M: FnOnce(&CheckedTree) -> T,
    O: FnOnce(&SafFolderFs<T>, A, &[u8]) -> FResult<Settled> + Send + 'static,
{
    settle_write_with(record, call, hold, move |args, bytes| {
        let (check, make) = make_tree().map_err(WriteFail::Code)?;
        checked_write(check, make, |fs| op(fs, args, &bytes))
    })
    .await
}

/// `write_reply` over the Android tree of the folder `canon` names.
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
pub(crate) async fn write<R, A, O>(
    app: AppHandle<R>,
    canon: String,
    record: Arc<WriteRecord>,
    call: WriteCall<A>,
    hold: Held,
    op: O,
) -> Result<WriteReply, String>
where
    R: Runtime,
    A: Send + 'static,
    O: FnOnce(&SafFolderFs<AndroidTreeIo>, A, &[u8]) -> FResult<Settled> + Send + 'static,
{
    write_reply(
        record,
        call,
        hold,
        move || {
            let state = state_of(&app)?;
            let built = state.built(&app)?;
            let transport = state.transport()?;
            let authority = Arc::clone(&built.authority);
            Ok((
                move || authority.check(&canon),
                move |tree: &CheckedTree| {
                    AndroidTreeIo::new(Link::new(transport, CALL_WAIT), &tree.authority, &tree.tree_doc_id)
                },
            ))
        },
        op,
    )
    .await
}

/// Releases the persisted grants of the folder `canon` names and answers how many
/// tree-form grants are still held (measurement builds).
#[cfg(feature = "measure")]
pub(crate) async fn measure_release<R: Runtime>(app: AppHandle<R>, canon: String) -> FResult<u32> {
    blocking(app, move |_, built| built.authority.measure_release(&canon)).await
}

// ---------------------------------------------------------------------------
// The Tauri plugin
// ---------------------------------------------------------------------------

/// Answers every page invoke of this plugin with a refusal and handles it: `true` keeps
/// the invoke from falling through to Kotlin.
pub(crate) fn refuse_page_invoke<R: Runtime>(invoke: Invoke<R>) -> bool {
    invoke.resolver.reject(REFUSED_PAGE);
    true
}

/// The transport of the registered Kotlin class; `None` when registration failed.
#[cfg(target_os = "android")]
fn connect<R: Runtime>(api: &tauri::plugin::PluginApi<R, ()>) -> Option<Arc<dyn Transport>> {
    use std::panic::{catch_unwind, AssertUnwindSafe};
    match catch_unwind(AssertUnwindSafe(|| api.register_android_plugin(ANDROID_PACKAGE, ANDROID_CLASS))) {
        Ok(Ok(handle)) => Some(Arc::new(handle)),
        _ => None,
    }
}

/// Off Android there is no Kotlin class: the state is unavailable.
#[cfg(not(target_os = "android"))]
fn connect<R: Runtime>(_api: &tauri::plugin::PluginApi<R, ()>) -> Option<Arc<dyn Transport>> {
    None
}

/// The `saf-tree` plugin. It refuses every page invoke; its setup manages the state.
pub(crate) fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::<R, ()>::new(PLUGIN_NAME)
        .invoke_handler(refuse_page_invoke::<R>)
        .setup(|app, api| {
            let transport = connect(&api);
            app.manage(SafState::new(transport));
            Ok(())
        })
        .build()
}

#[cfg(target_os = "android")]
fn map_invoke_error(error: tauri::plugin::mobile::PluginInvokeError) -> CallError {
    use tauri::plugin::mobile::PluginInvokeError;
    match error {
        PluginInvokeError::InvokeRejected(response) => CallError::Kotlin(wire::kotlin_kind(response.message.as_deref())),
        PluginInvokeError::CannotDeserializeResponse(_) | PluginInvokeError::CannotSerializePayload(_) => CallError::Malformed,
        _ => CallError::Kotlin(super::tree_io::KotlinKind::Io),
    }
}

#[cfg(all(target_os = "android", feature = "measure"))]
const MEASURE_PICKER_START: &str = "content://com.android.externalstorage.documents/document/primary%3ARisuSafSelftest";

#[cfg(target_os = "android")]
impl<R: Runtime> Transport for tauri::plugin::PluginHandle<R> {
    fn call(&self, verb: &str, args: Value) -> Result<Value, CallError> {
        self.run_mobile_plugin::<Value>(verb, args).map_err(map_invoke_error)
    }

    fn pick(&self) -> PickFuture {
        let handle = self.clone();
        // Measure builds start the picker inside the self-test fixture so a scripted run reaches it
        // without scrolling; other builds start at the Internal storage root.
        #[cfg(feature = "measure")]
        let args = json!({ "initialUri": MEASURE_PICKER_START });
        #[cfg(not(feature = "measure"))]
        let args = json!({});
        Box::pin(async move { handle.run_mobile_plugin_async::<Value>(wire::VERB_PICK, args).await.map_err(map_invoke_error) })
    }
}
