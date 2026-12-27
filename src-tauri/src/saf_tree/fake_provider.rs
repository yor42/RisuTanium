//! A fake of the Kotlin plugin that behaves like `com.android.externalstorage.documents`,
//! for the write-verb tests. It is a `Transport`: the real `AndroidTreeIo` runs over it.
//!
//! The model: documents are paths below one tree. A create, rename or move onto a taken
//! name makes a suffixed document (`name (n).ext`) instead of failing, and an entry of any
//! kind with an equal name counts as taken, under the equality chosen at construction
//! (`Fold`). That equality is a test fixture only; production code has none. Suffixing a
//! move models a generic provider: `com.android.externalstorage.documents` throws on a
//! taken name instead.
//!
//! Every verb can be scripted: the next call of a verb takes the head of its queue. An
//! injection fails the call (`Reject`, `Timeout`, `Malformed`, `Unrepresentable`) or answers
//! a chosen id (`ReturnId`), and with `apply` the change is made first and the failure comes
//! after it. `CopyThenFail` is a move that copied and then failed. On unix `openWrite`
//! hands out a real descriptor on a scratch file; elsewhere the descriptor cannot be adopted,
//! except by a provider made with `with_real_files`.
//!
//! The other switches are off unless a test turns them on: a gone grant, a root row that is
//! missing or a file, a directory that lists as empty, a row without size or text form, a
//! move that refuses a taken name, a descriptor that refuses writes, and a hook that runs
//! just before the next call of a verb. A test can also take a document away, as a sync
//! client does.

use std::collections::{BTreeMap, BTreeSet, VecDeque};
use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Condvar, Mutex, MutexGuard};

use serde_json::{json, Value};

use super::plugin::{AndroidTreeIo, Link, PickFuture, Transport};
use super::tree_io::KotlinKind;
use super::wire::{self, CallError};
use super::EXTERNAL_STORAGE_AUTHORITY;

pub(crate) const AUTH: &str = EXTERNAL_STORAGE_AUTHORITY;
/// The document id of the tree's root.
pub(crate) const BASE: &str = "primary:Notes";
pub(crate) const TREE_URI: &str = "content://com.android.externalstorage.documents/tree/primary%3ANotes";

/// The document flags of an ordinary file: write, delete and move supported.
const FILE_FLAGS: i32 = 6 | 256;

/// The equality the model applies to names.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Fold {
    Exact,
    Ascii,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum Fail {
    Normal,
    Reject(KotlinKind),
    Timeout,
    Malformed,
    Unrepresentable,
    /// Answers `{id}` with this full document id; with `apply` the document is made too.
    ReturnId(String),
    /// A move that copied the document to the target and then failed with `io`.
    CopyThenFail,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Injection {
    pub(crate) fail: Fail,
    pub(crate) apply: bool,
}

impl Injection {
    pub(crate) fn new(fail: Fail, apply: bool) -> Injection {
        Injection { fail, apply }
    }

    pub(crate) fn reject(kind: KotlinKind, apply: bool) -> Injection {
        Injection::new(Fail::Reject(kind), apply)
    }

    fn normal() -> Injection {
        Injection::new(Fail::Normal, false)
    }
}

struct Doc {
    dir: bool,
    size: u64,
    flags: i32,
    scratch: Option<PathBuf>,
}

/// Holds every call of one verb at the transport until `release`, so a test can make the
/// caller's wait run out while the worker call is still pending.
pub(crate) struct Gate {
    open: Mutex<bool>,
    changed: Condvar,
}

impl Gate {
    pub(crate) fn new() -> Arc<Gate> {
        Arc::new(Gate { open: Mutex::new(false), changed: Condvar::new() })
    }

    fn pass(&self) {
        let mut open = self.open.lock().unwrap();
        while !*open {
            open = self.changed.wait(open).unwrap();
        }
    }

    /// Lets every held and later call through.
    pub(crate) fn release(&self) {
        *self.open.lock().unwrap() = true;
        self.changed.notify_all();
    }
}

/// What the root's own row is.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum RootRow {
    Dir,
    Missing,
    File,
}

type Hook = Box<dyn FnOnce(&FakeProvider) + Send>;

struct State {
    fold: Fold,
    /// Hands out descriptors the reader can adopt on a host without raw ones.
    #[cfg_attr(unix, allow(dead_code))]
    real_files: bool,
    grant_gone: bool,
    root: RootRow,
    empty_listings: BTreeSet<String>,
    sizeless: BTreeSet<String>,
    textless: BTreeSet<String>,
    refuse_taken_moves: bool,
    refuse_writes: bool,
    hooks: BTreeMap<String, Hook>,
    docs: BTreeMap<String, Doc>,
    gates: BTreeMap<String, Arc<Gate>>,
    queues: BTreeMap<String, VecDeque<Injection>>,
    calls: Vec<(String, Value)>,
    modes: Vec<String>,
    scratch_dir: PathBuf,
}

static NEXT_SCRATCH: AtomicUsize = AtomicUsize::new(0);

pub(crate) struct FakeProvider {
    state: Mutex<State>,
}

/// Kotlin's escape form of a string.
fn esc(text: &str) -> String {
    let mut out = String::new();
    for unit in text.encode_utf16() {
        if (0x20..=0x7e).contains(&unit) && unit != 0x5c {
            out.push(unit as u8 as char);
        } else {
            out.push_str(&format!("\\u{unit:04x}"));
        }
    }
    out
}

fn percent_decode(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut out = Vec::new();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 3 <= bytes.len() {
            out.push(u8::from_str_radix(&text[i + 1..i + 3], 16).unwrap());
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).unwrap()
}

fn doc_id(rel: &str) -> String {
    if rel.is_empty() {
        BASE.to_owned()
    } else {
        format!("{BASE}/{rel}")
    }
}

fn rel_of_id(id: &str) -> Option<String> {
    let rest = id.strip_prefix(BASE)?;
    if rest.is_empty() {
        Some(String::new())
    } else {
        rest.strip_prefix('/').map(str::to_owned)
    }
}

fn rel_of_uri(uri: &Value) -> Option<String> {
    let encoded = uri.as_str()?.split("/document/").nth(1)?;
    rel_of_id(&percent_decode(encoded))
}

fn join(parent: &str, leaf: &str) -> String {
    if parent.is_empty() {
        leaf.to_owned()
    } else {
        format!("{parent}/{leaf}")
    }
}

fn split(rel: &str) -> (&str, &str) {
    rel.rsplit_once('/').unwrap_or(("", rel))
}

impl State {
    fn names_equal(&self, a: &str, b: &str) -> bool {
        match self.fold {
            Fold::Exact => a == b,
            Fold::Ascii => a.eq_ignore_ascii_case(b),
        }
    }

    fn children(&self, parent: &str) -> Vec<String> {
        self.docs.keys().filter(|rel| split(rel).0 == parent).cloned().collect()
    }

    fn is_dir(&self, rel: &str) -> bool {
        rel.is_empty() || self.docs.get(rel).is_some_and(|doc| doc.dir)
    }

    fn taken(&self, parent: &str, name: &str, except: Option<&str>) -> bool {
        self.children(parent).iter().any(|rel| Some(rel.as_str()) != except && self.names_equal(split(rel).1, name))
    }

    /// `name`, or `name (n).ext` for the first `n` that is free.
    fn unique(&self, parent: &str, name: &str, except: Option<&str>) -> String {
        if !self.taken(parent, name, except) {
            return name.to_owned();
        }
        let (base, ext) = match name.rfind('.') {
            Some(at) if at > 0 => name.split_at(at),
            _ => (name, ""),
        };
        (1..)
            .map(|n| format!("{base} ({n}){ext}"))
            .find(|candidate| !self.taken(parent, candidate, except))
            .unwrap()
    }

    fn size_of(&self, doc: &Doc) -> u64 {
        doc.scratch.as_ref().and_then(|path| std::fs::metadata(path).ok()).map_or(doc.size, |meta| meta.len())
    }

    fn row(&self, rel: &str) -> Value {
        if self.textless.contains(rel) {
            return json!({ "unrepresentable": true });
        }
        let doc = &self.docs[rel];
        if doc.dir {
            json!({ "id": esc(&doc_id(rel)), "name": esc(split(rel).1), "mime": wire::DIRECTORY_MIME, "size": -1, "mtime": -1, "flags": 0 })
        } else {
            json!({
                "id": esc(&doc_id(rel)),
                "name": esc(split(rel).1),
                "mime": "application/octet-stream",
                "size": if self.sizeless.contains(rel) { json!(-1) } else { json!(self.size_of(doc)) },
                "mtime": 1,
                "flags": doc.flags,
            })
        }
    }

    /// The row of the root itself, for `rootInfo` and a query of the root's id.
    fn root_row(&self) -> Result<Value, CallError> {
        let mime = match self.root {
            RootRow::Dir => wire::DIRECTORY_MIME,
            RootRow::File => "application/octet-stream",
            RootRow::Missing => return Err(CallError::Kotlin(KotlinKind::FileNotFound)),
        };
        Ok(json!({ "id": esc(BASE), "name": "Notes", "mime": mime, "size": -1, "mtime": -1, "flags": 0 }))
    }

    /// A query by id is a stat: it does not list the parent. Under `Fold::Ascii` a case
    /// variant answers, with the id and name asked for.
    fn query(&self, args: &Value) -> Result<Value, CallError> {
        let gone = CallError::Kotlin(KotlinKind::FileNotFound);
        let rel = rel_of_uri(&args["docUri"]).ok_or(gone)?;
        if rel.is_empty() {
            return self.root_row();
        }
        let found = self.docs.keys().find(|key| self.names_equal(key, &rel)).ok_or(gone)?;
        let mut row = self.row(found);
        if row.get("id").is_some() {
            row["id"] = json!(esc(&doc_id(&rel)));
            row["name"] = json!(esc(split(&rel).1));
        }
        Ok(row)
    }

    fn insert_file(&mut self, rel: &str, size: u64) {
        self.docs.insert(rel.to_owned(), Doc { dir: false, size, flags: FILE_FLAGS, scratch: None });
    }

    fn fail_of(fail: &Fail) -> Option<CallError> {
        match fail {
            Fail::Reject(kind) => Some(CallError::Kotlin(*kind)),
            Fail::Timeout => Some(CallError::Timeout),
            Fail::Malformed => Some(CallError::Malformed),
            _ => None,
        }
    }

    /// Runs `run` when the call is normal or applies its change first, then answers the
    /// injected outcome.
    fn settle(
        &mut self,
        injection: &Injection,
        run: impl FnOnce(&mut State) -> Result<Value, CallError>,
    ) -> Result<Value, CallError> {
        let ran = (matches!(injection.fail, Fail::Normal) || injection.apply).then(|| run(self));
        match &injection.fail {
            Fail::Normal => ran.unwrap(),
            Fail::Unrepresentable => Ok(json!({ "unrepresentable": true })),
            other => Err(State::fail_of(other).unwrap_or(CallError::Kotlin(KotlinKind::Io))),
        }
    }

    /// `ReturnId`: with `apply`, the document the id names is made empty (a directory when
    /// the verb makes directories).
    fn answer_id(&mut self, id: &str, apply: bool, dir: bool) -> Result<Value, CallError> {
        if apply {
            if let Some(rel) = rel_of_id(id) {
                if self.is_dir(split(&rel).0) && !self.docs.contains_key(&rel) {
                    if dir {
                        self.docs.insert(rel, Doc { dir: true, size: 0, flags: 0, scratch: None });
                    } else {
                        self.insert_file(&rel, 0);
                    }
                }
            }
        }
        Ok(json!({ "id": esc(id) }))
    }

    fn create_dir(&mut self, args: &Value) -> Result<Value, CallError> {
        let parent = rel_of_uri(&args["parentUri"]).filter(|rel| self.is_dir(rel)).ok_or(CallError::Kotlin(KotlinKind::FileNotFound))?;
        let name = percent_decode(args["nameEnc"].as_str().unwrap_or(""));
        let leaf = self.unique(&parent, &name, None);
        let rel = join(&parent, &leaf);
        self.docs.insert(rel.clone(), Doc { dir: true, size: 0, flags: 0, scratch: None });
        Ok(json!({ "id": esc(&doc_id(&rel)) }))
    }

    /// `openRead`: a read-only descriptor on the document's bytes.
    fn open_read(&mut self, args: &Value) -> Result<Value, CallError> {
        let rel = rel_of_uri(&args["docUri"]).filter(|rel| self.docs.contains_key(rel)).ok_or(CallError::Kotlin(KotlinKind::FileNotFound))?;
        if self.docs[&rel].dir {
            return Err(CallError::Kotlin(KotlinKind::Io));
        }
        let mut options = std::fs::OpenOptions::new();
        options.read(true);
        self.descriptor(&rel, &options)
    }

    fn create(&mut self, args: &Value) -> Result<Value, CallError> {
        let parent = rel_of_uri(&args["parentUri"]).filter(|rel| self.is_dir(rel)).ok_or(CallError::Kotlin(KotlinKind::FileNotFound))?;
        let name = percent_decode(args["nameEnc"].as_str().unwrap_or(""));
        let leaf = self.unique(&parent, &name, None);
        let rel = join(&parent, &leaf);
        self.insert_file(&rel, 0);
        Ok(json!({ "id": esc(&doc_id(&rel)) }))
    }

    fn rename(&mut self, args: &Value) -> Result<Value, CallError> {
        let rel = rel_of_uri(&args["docUri"]).filter(|rel| self.docs.contains_key(rel)).ok_or(CallError::Kotlin(KotlinKind::FileNotFound))?;
        let name = percent_decode(args["nameEnc"].as_str().unwrap_or(""));
        let parent = split(&rel).0.to_owned();
        let leaf = self.unique(&parent, &name, Some(&rel));
        let target = join(&parent, &leaf);
        if let Some(doc) = self.docs.remove(&rel) {
            self.docs.insert(target.clone(), doc);
        }
        Ok(json!({ "id": esc(&doc_id(&target)) }))
    }

    fn move_doc(&mut self, args: &Value, copy_only: bool) -> Result<Value, CallError> {
        let rel = rel_of_uri(&args["docUri"]).filter(|rel| self.docs.contains_key(rel)).ok_or(CallError::Kotlin(KotlinKind::FileNotFound))?;
        let to_parent = rel_of_uri(&args["toParentUri"]).filter(|rel| self.is_dir(rel)).ok_or(CallError::Kotlin(KotlinKind::FileNotFound))?;
        if self.refuse_taken_moves && self.taken(&to_parent, split(&rel).1, None) {
            return Err(CallError::Kotlin(KotlinKind::Uncertain));
        }
        let leaf = self.unique(&to_parent, split(&rel).1, None);
        let target = join(&to_parent, &leaf);
        if copy_only {
            let size = self.size_of(&self.docs[&rel]);
            self.insert_file(&target, size);
        } else if let Some(doc) = self.docs.remove(&rel) {
            self.docs.insert(target.clone(), doc);
        }
        Ok(json!({ "id": esc(&doc_id(&target)) }))
    }

    fn delete(&mut self, args: &Value) -> Result<Value, CallError> {
        let rel = rel_of_uri(&args["docUri"]).filter(|rel| self.docs.contains_key(rel)).ok_or(CallError::Kotlin(KotlinKind::FileNotFound))?;
        // A provider deletes a directory with everything below it.
        let below = format!("{rel}/");
        self.docs.retain(|key, _| *key != rel && !key.starts_with(&below));
        Ok(json!({}))
    }

    fn open(&mut self, args: &Value) -> Result<Value, CallError> {
        let rel = rel_of_uri(&args["docUri"]).filter(|rel| self.docs.contains_key(rel)).ok_or(CallError::Kotlin(KotlinKind::FileNotFound))?;
        let mode = args["mode"].as_str().unwrap_or("").to_owned();
        self.modes.push(mode.clone());
        self.truncate_for(&rel, &mode);
        let mut options = std::fs::OpenOptions::new();
        options.read(true);
        if self.refuse_writes {
        } else if mode == "wa" {
            options.append(true);
        } else {
            options.write(true);
        }
        self.descriptor(&rel, &options)
    }

    /// The reply of an open: a real descriptor on the document's scratch file where the host
    /// or the provider can hand one out, else one that cannot be adopted.
    fn descriptor(&mut self, rel: &str, options: &std::fs::OpenOptions) -> Result<Value, CallError> {
        #[cfg(unix)]
        {
            use std::os::fd::IntoRawFd;
            let file = options.open(self.scratch_of(rel)).unwrap();
            Ok(json!({ "fd": file.into_raw_fd() }))
        }
        #[cfg(windows)]
        {
            if !self.real_files {
                return Ok(json!({ "fd": 0 }));
            }
            let file = options.open(self.scratch_of(rel)).unwrap();
            Ok(json!({ "fd": super::plugin::test_fds::register(file) }))
        }
    }

    /// A `wt` open empties the document.
    fn truncate_for(&mut self, rel: &str, mode: &str) {
        if mode != "wt" {
            return;
        }
        if let Some(doc) = self.docs.get_mut(rel) {
            doc.size = 0;
            if let Some(path) = &doc.scratch {
                std::fs::File::create(path).unwrap();
            }
        }
    }

    fn scratch_of(&mut self, rel: &str) -> PathBuf {
        if let Some(path) = self.docs[rel].scratch.clone() {
            return path;
        }
        let path = self.scratch_dir.join(format!("doc-{}", NEXT_SCRATCH.fetch_add(1, Ordering::Relaxed)));
        std::fs::write(&path, vec![0u8; self.docs[rel].size as usize]).unwrap();
        self.docs.get_mut(rel).unwrap().scratch = Some(path.clone());
        path
    }
}

impl FakeProvider {
    pub(crate) fn new(fold: Fold) -> Arc<FakeProvider> {
        FakeProvider::build(fold, false)
    }

    /// `new`, with descriptors that work on every host, so a row that reads or writes
    /// bytes runs everywhere.
    pub(crate) fn with_real_files(fold: Fold) -> Arc<FakeProvider> {
        FakeProvider::build(fold, true)
    }

    fn build(fold: Fold, real_files: bool) -> Arc<FakeProvider> {
        let scratch_dir = std::env::temp_dir().join(format!(
            "saf-fake-provider-{}-{}",
            std::process::id(),
            NEXT_SCRATCH.fetch_add(1, Ordering::Relaxed)
        ));
        std::fs::create_dir_all(&scratch_dir).unwrap();
        let state = State {
            fold,
            real_files,
            grant_gone: false,
            root: RootRow::Dir,
            empty_listings: BTreeSet::new(),
            sizeless: BTreeSet::new(),
            textless: BTreeSet::new(),
            refuse_taken_moves: false,
            refuse_writes: false,
            hooks: BTreeMap::new(),
            docs: BTreeMap::new(),
            gates: BTreeMap::new(),
            queues: BTreeMap::new(),
            calls: Vec::new(),
            modes: Vec::new(),
            scratch_dir,
        };
        Arc::new(FakeProvider { state: Mutex::new(state) })
    }

    fn lock(&self) -> MutexGuard<'_, State> {
        self.state.lock().unwrap()
    }

    pub(crate) fn add_dir(&self, rel: &str) {
        self.lock().docs.insert(rel.to_owned(), Doc { dir: true, size: 0, flags: 0, scratch: None });
    }

    pub(crate) fn add_file(&self, rel: &str, size: u64) {
        self.lock().insert_file(rel, size);
    }

    /// A file holding exactly `bytes`; reads and writes through a descriptor see them.
    pub(crate) fn add_file_bytes(&self, rel: &str, bytes: &[u8]) {
        let mut state = self.lock();
        state.insert_file(rel, bytes.len() as u64);
        let path = state.scratch_of(rel);
        std::fs::write(path, bytes).unwrap();
    }

    /// The bytes of a file the fake holds (its descriptor scratch), if it has any.
    pub(crate) fn bytes_of(&self, rel: &str) -> Option<Vec<u8>> {
        let state = self.lock();
        let path = state.docs.get(rel)?.scratch.clone()?;
        std::fs::read(path).ok()
    }

    /// Holds every call of `verb` until the returned gate is released.
    pub(crate) fn gate(&self, verb: &str) -> Arc<Gate> {
        let gate = Gate::new();
        self.lock().gates.insert(verb.to_owned(), Arc::clone(&gate));
        gate
    }

    pub(crate) fn set_flags(&self, rel: &str, flags: i32) {
        self.lock().docs.get_mut(rel).unwrap().flags = flags;
    }

    /// `rel` and everything below it leaves the tree without a call.
    pub(crate) fn remove(&self, rel: &str) {
        let below = format!("{rel}/");
        self.lock().docs.retain(|key, _| key != rel && !key.starts_with(&below));
    }

    /// The grant leaves the persisted list and every other verb is rejected as `security`.
    pub(crate) fn grant_gone(&self) {
        self.lock().grant_gone = true;
    }

    pub(crate) fn set_root(&self, root: RootRow) {
        self.lock().root = root;
    }

    /// The directory `rel` lists no rows whatever it holds; a query by id still answers.
    pub(crate) fn list_as_empty(&self, rel: &str) {
        self.lock().empty_listings.insert(rel.to_owned());
    }

    /// The row of `rel` has no size.
    pub(crate) fn without_size(&self, rel: &str) {
        self.lock().sizeless.insert(rel.to_owned());
    }

    /// The row of `rel` has no text form.
    pub(crate) fn without_text(&self, rel: &str) {
        self.lock().textless.insert(rel.to_owned());
    }

    /// A move onto a taken name is rejected as `uncertain` and changes nothing, as
    /// Android's external storage provider does.
    pub(crate) fn refuse_taken_moves(&self) {
        self.lock().refuse_taken_moves = true;
    }

    /// Later opens for writing hand out a descriptor that cannot write.
    pub(crate) fn refuse_writes(&self, refuse: bool) {
        self.lock().refuse_writes = refuse;
    }

    /// Runs `hook` once, just before the next call of `verb` is served.
    pub(crate) fn before(&self, verb: &str, hook: impl FnOnce(&FakeProvider) + Send + 'static) {
        self.lock().hooks.insert(verb.to_owned(), Box::new(hook));
    }

    /// The next calls of `verb` take these injections in order; later calls are normal.
    pub(crate) fn script(&self, verb: &str, injections: Vec<Injection>) {
        self.lock().queues.insert(verb.to_owned(), injections.into());
    }

    /// How many calls of any verb were made.
    pub(crate) fn call_count(&self) -> usize {
        self.lock().calls.len()
    }

    /// How many times `verb` was called.
    pub(crate) fn count(&self, verb: &str) -> usize {
        self.lock().calls.iter().filter(|(name, _)| name == verb).count()
    }

    /// The arguments of every call of `verb`.
    pub(crate) fn args_of(&self, verb: &str) -> Vec<Value> {
        self.lock().calls.iter().filter(|(name, _)| name == verb).map(|(_, args)| args.clone()).collect()
    }

    /// The modes `openWrite` was asked for.
    pub(crate) fn modes(&self) -> Vec<String> {
        self.lock().modes.clone()
    }

    /// The names directly below `dir_rel`, sorted.
    pub(crate) fn names(&self, dir_rel: &str) -> Vec<String> {
        let state = self.lock();
        let mut names: Vec<String> = state.children(dir_rel).iter().map(|rel| split(rel).1.to_owned()).collect();
        names.sort();
        names
    }

    pub(crate) fn has(&self, rel: &str) -> bool {
        self.lock().docs.contains_key(rel)
    }

    pub(crate) fn is_dir(&self, rel: &str) -> bool {
        self.lock().docs.get(rel).is_some_and(|doc| doc.dir)
    }

    pub(crate) fn size(&self, rel: &str) -> Option<u64> {
        let state = self.lock();
        state.docs.get(rel).map(|doc| state.size_of(doc))
    }
}

impl Drop for FakeProvider {
    fn drop(&mut self) {
        if let Ok(state) = self.state.lock() {
            let _ = std::fs::remove_dir_all(&state.scratch_dir);
        }
    }
}

impl Transport for FakeProvider {
    fn call(&self, verb: &str, args: Value) -> Result<Value, CallError> {
        let mut state = self.lock();
        state.calls.push((verb.to_owned(), args.clone()));
        if let Some(gate) = state.gates.get(verb).cloned() {
            drop(state);
            gate.pass();
            state = self.lock();
        }
        if let Some(hook) = state.hooks.remove(verb) {
            drop(state);
            hook(self);
            state = self.lock();
        }
        let injection = state.queues.get_mut(verb).and_then(VecDeque::pop_front).unwrap_or_else(Injection::normal);
        if state.grant_gone && verb != "persisted" {
            return Err(CallError::Kotlin(KotlinKind::Security));
        }
        match verb {
            "persisted" => {
                if let Some(error) = State::fail_of(&injection.fail) {
                    return Err(error);
                }
                let grants = if state.grant_gone { json!([]) } else { json!([{ "uri": TREE_URI, "read": true, "write": true }]) };
                Ok(json!({ "rows": grants }))
            }
            "rootInfo" => state.settle(&injection, |st| st.root_row()),
            "query" => state.settle(&injection, |st| st.query(&args)),
            "list" => {
                if let Some(error) = State::fail_of(&injection.fail) {
                    return Err(error);
                }
                let dir = rel_of_uri(&args["docUri"]).filter(|rel| state.is_dir(rel)).ok_or(CallError::Kotlin(KotlinKind::FileNotFound))?;
                let shown = if state.empty_listings.contains(&dir) { Vec::new() } else { state.children(&dir) };
                let rows: Vec<Value> = shown.iter().map(|rel| state.row(rel)).collect();
                Ok(json!({ "rows": rows }))
            }
            "openRead" => {
                if let Some(error) = State::fail_of(&injection.fail) {
                    return Err(error);
                }
                state.open_read(&args)
            }
            "createFile" => {
                if let Fail::ReturnId(id) = &injection.fail {
                    return state.answer_id(id, injection.apply, false);
                }
                state.settle(&injection, |st| st.create(&args))
            }
            "createDir" => {
                if let Fail::ReturnId(id) = &injection.fail {
                    return state.answer_id(id, injection.apply, true);
                }
                state.settle(&injection, |st| st.create_dir(&args))
            }
            "rename" => {
                if let Fail::ReturnId(id) = &injection.fail {
                    return state.answer_id(id, injection.apply, false);
                }
                state.settle(&injection, |st| st.rename(&args))
            }
            "move" => {
                if let Fail::ReturnId(id) = &injection.fail {
                    return state.answer_id(id, injection.apply, false);
                }
                if injection.fail == Fail::CopyThenFail {
                    let _ = state.move_doc(&args, true);
                    return Err(CallError::Kotlin(KotlinKind::Io));
                }
                state.settle(&injection, |st| st.move_doc(&args, false))
            }
            "deleteFile" => state.settle(&injection, |st| st.delete(&args)),
            "openWrite" => state.settle(&injection, |st| st.open(&args)),
            _ => Err(CallError::Kotlin(KotlinKind::Io)),
        }
    }

    fn pick(&self) -> PickFuture {
        Box::pin(async { Err(CallError::Kotlin(KotlinKind::Io)) })
    }
}

/// A tree over the fake provider; each call waits at most ten seconds.
pub(crate) fn tree(provider: &Arc<FakeProvider>) -> AndroidTreeIo {
    AndroidTreeIo::new(Link::new(Arc::clone(provider) as Arc<dyn Transport>, std::time::Duration::from_secs(10)), AUTH, BASE)
}
