//! A recording fake of one granted tree, for tests. It holds the persisted-grant list
//! (decoded identities, as the real list is compared), counts takes and releases, serves
//! a scripted listing and file contents, and answers an injected Kotlin error for a
//! named verb. Errors go through `map_kotlin_error` with the live grant state, as the
//! real seam does. The write verbs record their calls and change the scripted tree.

use std::collections::{BTreeMap, VecDeque};
use std::sync::{Arc, Mutex};

use super::tree_io::{
    map_kotlin_error, Caps, Entry, EntryKind, Grant, Grants, Identity, KotlinKind, Picker, PickerAnswer, Publish, TreeErr, TreeIo,
    TreeResult, WriteMode,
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
    /// Changes of the world that fire once, when this many calls have been made.
    scheduled: Vec<(usize, Change)>,
    /// A provider that keeps answering on the picker's transient grant after a release.
    survives_release: bool,
    /// Errors a verb answers on a later call: the verb, how many of its calls pass first, and
    /// the error. The call answers it before doing anything.
    scripted: Vec<(&'static str, usize, TreeErr)>,
    /// What a write stores instead of the bytes it was given.
    tamper: Option<Tamper>,
    /// Verbs whose next call panics.
    panics: Vec<&'static str>,
}

/// How the fake corrupts what it stores for a write.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Tamper {
    /// The last byte is lost.
    Short,
    /// The same number of bytes, with the first one changed.
    Flip,
}

/// What a scheduled change does to the fake.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Change {
    /// The persisted grant of the tree is released.
    Release,
    /// The root document is removed; every later verb but `root` answers not found.
    RemoveRoot,
    /// The persisted grant is taken again.
    Retake,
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

    /// The next call of `verb` answers `error` without changing anything; later calls are
    /// normal. Several scripted errors answer in order. This is how a write verb is made to
    /// answer an error the Kotlin map cannot produce (`Unknown`).
    pub(crate) fn fail_next(&self, verb: &'static str, error: TreeErr) {
        self.fail_nth(verb, 0, error);
    }

    /// The call of `verb` after `passing` further calls answers `error`.
    pub(crate) fn fail_nth(&self, verb: &'static str, passing: usize, error: TreeErr) {
        self.lock().scripted.push((verb, passing, error));
    }

    /// Every later write stores something other than the bytes it was given.
    pub(crate) fn tamper_writes(&self, tamper: Tamper) {
        self.lock().tamper = Some(tamper);
    }

    /// The next call of `verb` panics (after it was recorded).
    pub(crate) fn panic_next(&self, verb: &'static str) {
        self.lock().panics.push(verb);
    }

    /// The bytes the fake holds for a file, if any.
    pub(crate) fn bytes_of(&self, path: &[&str]) -> Option<Vec<u8>> {
        let path: Vec<String> = path.iter().map(|s| (*s).to_owned()).collect();
        self.lock().files.get(&path).cloned()
    }

    /// How many calls of `verb` were made (any detail).
    pub(crate) fn count(&self, verb: &str) -> usize {
        self.lock().calls.iter().filter(|call| call.as_str() == verb || call.starts_with(&format!("{verb}:"))).count()
    }

    /// Applies `change` once `calls` verbs have been made (the next verb already sees it).
    pub(crate) fn after_calls(&self, calls: usize, change: Change) {
        self.lock().scheduled.push((calls, change));
    }

    /// After a release the provider still answers every verb, as it does on the picker's
    /// transient grant; only the persisted list says the grant is gone.
    pub(crate) fn provider_survives_release(&self) {
        self.lock().survives_release = true;
    }

    /// Whether the root document is still there.
    pub(crate) fn root_present(&self) -> bool {
        self.lock().root_present
    }

    fn enter(&self, verb: &'static str, detail: &str) -> TreeResult<()> {
        let mut state = self.lock();
        let made = state.calls.len();
        let due: Vec<Change> = state.scheduled.iter().filter(|(at, _)| *at == made).map(|(_, change)| *change).collect();
        state.scheduled.retain(|(at, _)| *at != made);
        for change in due {
            match change {
                Change::Release => state.persisted.retain(|held| *held != self.identity),
                Change::RemoveRoot => state.root_present = false,
                Change::Retake => {
                    if !state.persisted.contains(&self.identity) {
                        state.persisted.push(self.identity.clone());
                    }
                }
            }
        }
        state.calls.push(if detail.is_empty() { verb.to_owned() } else { format!("{verb}:{detail}") });
        if let Some(at) = state.panics.iter().position(|name| *name == verb) {
            state.panics.remove(at);
            drop(state);
            panic!("the fake tree was told to panic in {verb}");
        }
        if let Some(at) = state.scripted.iter().position(|(name, _, _)| *name == verb) {
            if state.scripted[at].1 == 0 {
                return Err(state.scripted.remove(at).2);
            }
            state.scripted[at].1 -= 1;
        }
        let held = state.persisted.contains(&self.identity);
        if let Some(kind) = state.injected.get(verb) {
            return Err(map_kotlin_error(*kind, held));
        }
        if !held && !state.survives_release {
            return Err(TreeErr::Revoked);
        }
        if !state.root_present && verb != "root" {
            return Err(TreeErr::NotFound);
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
    type WFile = FakeWrite;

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

    fn caps(&self) -> Caps {
        Caps { publish: Publish::None, sync_dir: false, set_len: true, read_at: true, free_bytes: false }
    }

    fn create_exact(&self, dir: &Self::Dir, name: &str) -> TreeResult<Self::WFile> {
        self.enter("create_exact", name)?;
        let mut state = self.lock();
        let entries = state.dirs.get_mut(dir).ok_or(TreeErr::NotFound)?;
        if entries.iter().any(|entry| entry.name == name) {
            return Err(TreeErr::Exists);
        }
        entries.push(file_entry(name, 0));
        let path = joined(dir, name);
        state.files.insert(path.clone(), Vec::new());
        Ok(FakeWrite { path, mode: WriteMode::Replace })
    }

    fn create_dir_exact(&self, dir: &Self::Dir, name: &str) -> TreeResult<()> {
        self.enter("create_dir_exact", name)?;
        let mut state = self.lock();
        let entries = state.dirs.get_mut(dir).ok_or(TreeErr::NotFound)?;
        if entries.iter().any(|entry| entry.name == name) {
            return Err(TreeErr::Exists);
        }
        entries.push(dir_entry(name));
        state.dirs.insert(joined(dir, name), Vec::new());
        Ok(())
    }

    fn open_write(&self, dir: &Self::Dir, name: &str, mode: WriteMode) -> TreeResult<Self::WFile> {
        self.enter("open_write", &format!("{name}:{}", mode.as_str()))?;
        let mut state = self.lock();
        let entries = state.dirs.get(dir).ok_or(TreeErr::NotFound)?;
        match entries.iter().find(|entry| entry.name == name) {
            Some(entry) if entry.kind == EntryKind::Dir => return Err(TreeErr::IsDir),
            Some(_) => {}
            None => return Err(TreeErr::NotFound),
        }
        let path = joined(dir, name);
        if mode == WriteMode::Replace {
            state.files.insert(path.clone(), Vec::new());
            set_len_of(&mut state, dir, name, 0);
        }
        Ok(FakeWrite { path, mode })
    }

    /// Every mode appends to the recorded contents: the fake records, it does not seek.
    fn write_all(&self, file: &Self::WFile, bytes: &[u8]) -> TreeResult<()> {
        self.enter("write_all", "")?;
        let mut state = self.lock();
        let stored: Vec<u8> = match state.tamper {
            Some(Tamper::Short) => bytes[..bytes.len().saturating_sub(1)].to_vec(),
            Some(Tamper::Flip) => {
                let mut flipped = bytes.to_vec();
                if let Some(first) = flipped.first_mut() {
                    *first ^= 0xff;
                }
                flipped
            }
            None => bytes.to_vec(),
        };
        let data = state.files.get_mut(&file.path).ok_or(TreeErr::NotFound)?;
        data.extend_from_slice(&stored);
        let len = data.len() as u64;
        let (name, dir) = file.path.split_last().ok_or(TreeErr::NotFound)?;
        set_len_of(&mut state, dir, name, len);
        Ok(())
    }

    fn sync(&self, _file: &Self::WFile) -> TreeResult<()> {
        self.enter("sync", "")
    }

    fn set_len(&self, file: &Self::WFile, len: u64) -> TreeResult<()> {
        self.enter("set_len", "")?;
        if file.mode != WriteMode::InPlace {
            return Err(TreeErr::Unsupported);
        }
        let mut state = self.lock();
        let data = state.files.get_mut(&file.path).ok_or(TreeErr::NotFound)?;
        data.resize(len as usize, 0);
        let (name, dir) = file.path.split_last().ok_or(TreeErr::NotFound)?;
        set_len_of(&mut state, dir, name, len);
        Ok(())
    }

    fn sync_dir(&self, _dir: &Self::Dir) -> TreeResult<()> {
        self.enter("sync_dir", "")
    }

    fn rename_exact(&self, dir: &Self::Dir, from: &str, to: &str) -> TreeResult<()> {
        self.enter("rename_exact", &format!("{from}>{to}"))?;
        let mut state = self.lock();
        let entries = state.dirs.get_mut(dir).ok_or(TreeErr::NotFound)?;
        if from == to || entries.iter().any(|entry| entry.name == to) {
            return Err(TreeErr::Exists);
        }
        let entry = entries.iter_mut().find(|entry| entry.name == from).ok_or(TreeErr::NotFound)?;
        if entry.kind == EntryKind::Dir {
            return Err(TreeErr::IsDir);
        }
        entry.name = to.to_owned();
        if let Some(data) = state.files.remove(&joined(dir, from)) {
            state.files.insert(joined(dir, to), data);
        }
        Ok(())
    }

    fn move_into(&self, from_dir: &Self::Dir, name: &str, to_dir: &Self::Dir) -> TreeResult<()> {
        self.enter("move_into", name)?;
        let mut state = self.lock();
        if state.dirs.get(to_dir).ok_or(TreeErr::NotFound)?.iter().any(|entry| entry.name == name) {
            return Err(TreeErr::Exists);
        }
        let entries = state.dirs.get_mut(from_dir).ok_or(TreeErr::NotFound)?;
        let at = entries.iter().position(|entry| entry.name == name).ok_or(TreeErr::NotFound)?;
        if entries[at].kind == EntryKind::Dir {
            return Err(TreeErr::IsDir);
        }
        let entry = entries.remove(at);
        state.dirs.get_mut(to_dir).ok_or(TreeErr::NotFound)?.push(entry);
        if let Some(data) = state.files.remove(&joined(from_dir, name)) {
            state.files.insert(joined(to_dir, name), data);
        }
        Ok(())
    }

    fn delete_file(&self, dir: &Self::Dir, name: &str, expect_len: Option<u64>) -> TreeResult<()> {
        self.enter("delete_file", name)?;
        let mut state = self.lock();
        let entries = state.dirs.get_mut(dir).ok_or(TreeErr::NotFound)?;
        let at = entries.iter().position(|entry| entry.name == name).ok_or(TreeErr::NotFound)?;
        if entries[at].kind == EntryKind::Dir {
            return Err(TreeErr::IsDir);
        }
        if expect_len.is_some_and(|len| entries[at].len != len) {
            return Err(TreeErr::Changed);
        }
        entries.remove(at);
        state.files.remove(&joined(dir, name));
        Ok(())
    }

    fn free_bytes(&self) -> Option<u64> {
        self.lock().calls.push("free_bytes".to_owned());
        None
    }
}

/// An open file of the fake: its path and the mode it was opened in.
pub(crate) struct FakeWrite {
    pub(crate) path: Vec<String>,
    pub(crate) mode: WriteMode,
}

fn set_len_of(state: &mut State, dir: &[String], name: &str, len: u64) {
    if let Some(entry) = state.dirs.get_mut(dir).and_then(|entries| entries.iter_mut().find(|entry| entry.name == name)) {
        entry.len = len;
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