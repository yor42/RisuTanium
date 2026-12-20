//! A recording fake of one granted tree, for tests. It holds the persisted-grant list
//! (decoded identities, as the real list is compared), counts takes and releases, serves
//! a scripted listing and file contents, and answers an injected Kotlin error for a
//! named verb. Errors go through `map_kotlin_error` with the live grant state, as the
//! real seam does.

use std::collections::{BTreeMap, VecDeque};
use std::sync::{Arc, Mutex};

use super::tree_io::{
    map_kotlin_error, Entry, EntryKind, Grant, Grants, Identity, KotlinKind, Picker, PickerAnswer, TreeErr, TreeIo, TreeResult,
};
use crate::fs_guard::android_path_segments;

#[derive(Default)]
struct State {
    persisted: Vec<Identity>,
    takes: u32,
    releases: u32,
    root_present: bool,
    dirs: BTreeMap<Vec<String>, Vec<Entry>>,
    files: BTreeMap<Vec<String>, Vec<u8>>,
    injected: BTreeMap<&'static str, KotlinKind>,
    calls: Vec<String>,
}

pub(crate) struct FakeTree {
    identity: Identity,
    state: Mutex<State>,
}

impl FakeTree {
    /// A tree whose root exists and whose grant is held.
    pub(crate) fn new(authority: &str, tree_doc_id: &str) -> FakeTree {
        let identity = (authority.to_owned(), tree_doc_id.to_owned());
        let state = State { persisted: vec![identity.clone()], root_present: true, ..State::default() };
        FakeTree { identity, state: Mutex::new(state) }
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, State> {
        self.state.lock().unwrap()
    }

    pub(crate) fn take(&self, identity: &Identity) {
        let mut state = self.lock();
        state.takes += 1;
        if !state.persisted.contains(identity) {
            state.persisted.push(identity.clone());
        }
    }

    pub(crate) fn release(&self, identity: &Identity) {
        let mut state = self.lock();
        state.releases += 1;
        state.persisted.retain(|held| held != identity);
    }

    pub(crate) fn takes(&self) -> u32 {
        self.lock().takes
    }

    pub(crate) fn releases(&self) -> u32 {
        self.lock().releases
    }

    pub(crate) fn persisted(&self) -> Vec<Identity> {
        self.lock().persisted.clone()
    }

    pub(crate) fn holds_grant(&self) -> bool {
        self.lock().persisted.contains(&self.identity)
    }

    /// The verbs called so far, in order, each as `verb` or `verb:name`.
    pub(crate) fn calls(&self) -> Vec<String> {
        self.lock().calls.clone()
    }

    pub(crate) fn set_root_present(&self, present: bool) {
        self.lock().root_present = present;
    }

    pub(crate) fn add_dir(&self, path: &[&str], entries: Vec<Entry>) {
        self.lock().dirs.insert(path.iter().map(|s| (*s).to_owned()).collect(), entries);
    }

    pub(crate) fn add_file(&self, path: &[&str], bytes: &[u8]) {
        self.lock().files.insert(path.iter().map(|s| (*s).to_owned()).collect(), bytes.to_vec());
    }

    /// The next call of `verb` (`root`, `child_dir`, `list`, `stat`, `open_read`,
    /// `read_at`) fails with this Kotlin error kind, and every later one too.
    pub(crate) fn inject(&self, verb: &'static str, kind: KotlinKind) {
        self.lock().injected.insert(verb, kind);
    }

    fn enter(&self, verb: &'static str, detail: &str) -> TreeResult<()> {
        let mut state = self.lock();
        state.calls.push(if detail.is_empty() { verb.to_owned() } else { format!("{verb}:{detail}") });
        let held = state.persisted.contains(&self.identity);
        if let Some(kind) = state.injected.get(verb) {
            return Err(map_kotlin_error(*kind, held));
        }
        if !held {
            return Err(TreeErr::Revoked);
        }
        Ok(())
    }
}

pub(crate) fn file_entry(name: &str, len: u64) -> Entry {
    Entry { name: name.to_owned(), kind: EntryKind::File, len, mtime_ms: Some(1) }
}

pub(crate) fn dir_entry(name: &str) -> Entry {
    Entry { name: name.to_owned(), kind: EntryKind::Dir, len: 0, mtime_ms: Some(1) }
}

fn joined(dir: &[String], name: &str) -> Vec<String> {
    let mut path = dir.to_vec();
    path.push(name.to_owned());
    path
}

impl TreeIo for FakeTree {
    type Dir = Vec<String>;
    type File = Vec<String>;

    fn root(&self) -> TreeResult<Self::Dir> {
        self.enter("root", "")?;
        if !self.lock().root_present {
            return Err(TreeErr::Missing);
        }
        Ok(Vec::new())
    }

    fn child_dir(&self, dir: &Self::Dir, name: &str) -> TreeResult<Self::Dir> {
        self.enter("child_dir", name)?;
        let state = self.lock();
        let entries = state.dirs.get(dir).ok_or(TreeErr::NotFound)?;
        match entries.iter().find(|entry| entry.name == name) {
            Some(entry) if entry.kind == EntryKind::Dir => Ok(joined(dir, name)),
            _ => Err(TreeErr::NotFound),
        }
    }

    fn list(&self, dir: &Self::Dir) -> TreeResult<Vec<Entry>> {
        self.enter("list", "")?;
        self.lock().dirs.get(dir).cloned().ok_or(TreeErr::NotFound)
    }

    fn stat(&self, dir: &Self::Dir, name: &str) -> TreeResult<Entry> {
        self.enter("stat", name)?;
        let state = self.lock();
        let entries = state.dirs.get(dir).ok_or(TreeErr::NotFound)?;
        entries.iter().find(|entry| entry.name == name).cloned().ok_or(TreeErr::NotFound)
    }

    fn open_read(&self, dir: &Self::Dir, name: &str) -> TreeResult<Self::File> {
        self.enter("open_read", name)?;
        let state = self.lock();
        let entries = state.dirs.get(dir).ok_or(TreeErr::NotFound)?;
        match entries.iter().find(|entry| entry.name == name) {
            Some(entry) if entry.kind == EntryKind::Dir => Err(TreeErr::IsDir),
            Some(_) => Ok(joined(dir, name)),
            None => Err(TreeErr::NotFound),
        }
    }

    fn read_at(&self, file: &Self::File, offset: u64, buf: &mut [u8]) -> TreeResult<usize> {
        self.enter("read_at", "")?;
        let state = self.lock();
        let bytes = state.files.get(file).ok_or(TreeErr::NotFound)?;
        let start = usize::try_from(offset).unwrap_or(usize::MAX).min(bytes.len());
        let count = buf.len().min(bytes.len() - start);
        buf[..count].copy_from_slice(&bytes[start..start + count]);
        Ok(count)
    }
}

// ---------------------------------------------------------------------------
// The grant half: picker, persisted list, take and release
// ---------------------------------------------------------------------------

/// A callback run inside a grant verb. The authority holds its lock while a take or a
/// release hook runs, so a hook that starts a competing section waits for it with a
/// bounded timeout and never joins it.
pub(crate) type Hook = Arc<dyn Fn() + Send + Sync>;

#[derive(Default)]
struct GrantState {
    persisted: Vec<Grant>,
    takes: Vec<String>,
    releases: Vec<String>,
    picker_calls: u32,
    script: VecDeque<TreeResult<PickerAnswer>>,
    take_error: Option<TreeErr>,
    persisted_error: Option<TreeErr>,
    root_answers: BTreeMap<Identity, TreeErr>,
    root_queries: u32,
}

#[derive(Default)]
struct Hooks {
    picker: Option<Hook>,
    take: Option<Hook>,
    release: Option<Hook>,
    root: Option<Hook>,
}

/// A scriptable fake of the picker and the persisted-grant list. A grant is held as the
/// exact string, as the OS holds it; its identity is decoded from that string.
#[derive(Default)]
pub(crate) struct FakeGrants {
    state: Mutex<GrantState>,
    hooks: Mutex<Hooks>,
    events: Arc<Mutex<Vec<String>>>,
}

/// The tree identity of a `content://<authority>/tree/<treeDocId>` string.
pub(crate) fn decode_tree_uri(uri: &str) -> Option<Identity> {
    let segments = android_path_segments(uri)?;
    let [tree, tree_doc_id] = segments.as_slice() else {
        return None;
    };
    let rest = &uri[uri.find("://")? + 3..];
    let authority = &rest[..rest.find(['/', '\\', '?', '#']).unwrap_or(rest.len())];
    (tree == "tree").then(|| (authority.to_owned(), tree_doc_id.clone()))
}

impl FakeGrants {
    pub(crate) fn new() -> FakeGrants {
        FakeGrants::default()
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, GrantState> {
        self.state.lock().unwrap()
    }

    /// The shared event log: `take:<uri>`, `release:<uri>` and whatever else a test pushes.
    pub(crate) fn events(&self) -> Arc<Mutex<Vec<String>>> {
        self.events.clone()
    }

    fn record(&self, event: String) {
        self.events.lock().unwrap().push(event);
    }

    /// Puts a grant in the OS list without counting a take.
    pub(crate) fn seed(&self, uri: &str) {
        self.seed_flags(uri, true, true);
    }

    pub(crate) fn seed_flags(&self, uri: &str, read: bool, write: bool) {
        let tree = decode_tree_uri(uri);
        self.lock().persisted.push(Grant { uri: uri.to_owned(), tree, read, write });
    }

    /// A grant that is not tree-form (a single-document grant).
    pub(crate) fn seed_document(&self, uri: &str) {
        self.lock().persisted.push(Grant { uri: uri.to_owned(), tree: None, read: true, write: true });
    }

    pub(crate) fn script_pick(&self, uri: &str, flags: u32) {
        self.lock().script.push_back(Ok(PickerAnswer::Picked { uri: uri.to_owned(), flags }));
    }

    pub(crate) fn script_cancel(&self) {
        self.lock().script.push_back(Ok(PickerAnswer::Cancelled));
    }

    pub(crate) fn fail_take(&self, error: Option<TreeErr>) {
        self.lock().take_error = error;
    }

    pub(crate) fn fail_persisted(&self, error: Option<TreeErr>) {
        self.lock().persisted_error = error;
    }

    pub(crate) fn set_root_error(&self, identity: &Identity, error: Option<TreeErr>) {
        let mut state = self.lock();
        match error {
            Some(error) => state.root_answers.insert(identity.clone(), error),
            None => state.root_answers.remove(identity),
        };
    }

    pub(crate) fn on_picker(&self, hook: Option<Hook>) {
        self.hooks.lock().unwrap().picker = hook;
    }

    pub(crate) fn on_take(&self, hook: Option<Hook>) {
        self.hooks.lock().unwrap().take = hook;
    }

    pub(crate) fn on_release(&self, hook: Option<Hook>) {
        self.hooks.lock().unwrap().release = hook;
    }

    pub(crate) fn on_root(&self, hook: Option<Hook>) {
        self.hooks.lock().unwrap().root = hook;
    }

    pub(crate) fn takes(&self) -> Vec<String> {
        self.lock().takes.clone()
    }

    pub(crate) fn releases(&self) -> Vec<String> {
        self.lock().releases.clone()
    }

    pub(crate) fn picker_calls(&self) -> u32 {
        self.lock().picker_calls
    }

    pub(crate) fn root_queries(&self) -> u32 {
        self.lock().root_queries
    }

    /// The strings of the persisted list, in order.
    pub(crate) fn held(&self) -> Vec<String> {
        self.lock().persisted.iter().map(|grant| grant.uri.clone()).collect()
    }

    /// Whether some persisted tree-form grant has this identity.
    pub(crate) fn holds(&self, identity: &Identity) -> bool {
        self.lock().persisted.iter().any(|grant| grant.tree.as_ref() == Some(identity))
    }

    fn run_hook(&self, pick: impl Fn(&Hooks) -> Option<Hook>) {
        let hook = pick(&self.hooks.lock().unwrap());
        if let Some(hook) = hook {
            hook();
        }
    }
}

impl Picker for FakeGrants {
    fn pick_tree(&self) -> TreeResult<PickerAnswer> {
        self.lock().picker_calls += 1;
        self.record("pick".to_owned());
        self.run_hook(|hooks| hooks.picker.clone());
        self.lock().script.pop_front().unwrap_or(Ok(PickerAnswer::Cancelled))
    }
}

impl Grants for FakeGrants {
    fn persisted(&self) -> TreeResult<Vec<Grant>> {
        let state = self.lock();
        match state.persisted_error {
            Some(error) => Err(error),
            None => Ok(state.persisted.clone()),
        }
    }

    fn take(&self, uri: &str) -> TreeResult<()> {
        self.record(format!("take:{uri}"));
        {
            let mut state = self.lock();
            state.takes.push(uri.to_owned());
            if let Some(error) = state.take_error {
                return Err(error);
            }
            let tree = decode_tree_uri(uri);
            // A second take of the same string refreshes the one entry, as the OS does.
            state.persisted.retain(|grant| grant.uri != uri);
            state.persisted.push(Grant { uri: uri.to_owned(), tree, read: true, write: true });
        }
        self.run_hook(|hooks| hooks.take.clone());
        Ok(())
    }

    fn release(&self, uri: &str) -> TreeResult<()> {
        // The hook runs before the release takes effect, so a competing section that gets
        // in shows up in the log ahead of it.
        self.run_hook(|hooks| hooks.release.clone());
        self.record(format!("release:{uri}"));
        let mut state = self.lock();
        state.releases.push(uri.to_owned());
        state.persisted.retain(|grant| grant.uri != uri);
        Ok(())
    }

    fn query_root(&self, identity: &Identity) -> TreeResult<()> {
        self.run_hook(|hooks| hooks.root.clone());
        let mut state = self.lock();
        state.root_queries += 1;
        match state.root_answers.get(identity) {
            Some(error) => Err(*error),
            None => Ok(()),
        }
    }
}