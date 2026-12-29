//! The authority: the only code that adds or removes store rows and takes or releases a
//! persisted tree grant.
//!
//! `check` also answers the tree's sync-folder fence, from the record read in the same
//! locked section as the store: the sync pick and forget write the record under this lock,
//! so a check sees the state before or after them. It does not take the record's own lock,
//! because the record is replaced by a rename of a complete file.
//!
//! One `Authority` per app (it belongs in managed state, never in a static). Its lock
//! serializes every section: the sweep, pick's steps after the picker, forget, retain,
//! forget_all, the sync folder's pick, forget and tree lookup, and the read half of `check`. A section reloads the store from disk under
//! the lock, so there is no cross-call cache, and it never waits for the picker or for
//! file I/O. Every method is synchronous: a caller runs it on a blocking thread, never
//! on the main thread, because a grant verb waits for the main looper.
//!
//! Grants are handled by identity. A grant is taken with the picker's exact string; a
//! tree counts as persisted when a persisted entry decodes to the same
//! `(authority, treeDocId)`; a release enumerates the persisted list and releases each
//! exact entry whose decoded identity matches. A URI is never rebuilt for a release.
//! The sweep and `forget_all` touch tree-form grants only: this store is the only
//! registry of persisted tree grants in the app.
//!
//! Every store write comes first and its release second. A write that fails releases
//! nothing, so a row and its grant never disagree outside a crash window the sweep
//! covers. An unreadable store (unparsable or newer) answers `not-saved`; a store that
//! could not be read this time answers `io`, writes nothing and runs no sweep.
//!
//! The sync folder has one row of `use` `sync`, and the sync record names its key. A pick
//! writes the row, then the record, then removes the older rows, then releases, so that
//! after a stop between any two writes the folder the record names still has its row and
//! its grant. The record step is the caller's `commit`, run under this lock: the record's
//! own lock is taken inside this one and never the other way round.

use std::collections::BTreeSet;
use std::path::PathBuf;
use std::sync::{Mutex, MutexGuard};
use std::time::{SystemTime, UNIX_EPOCH};

use super::key::{canon, derive_key, key_of_canon};
use super::refuse::{check_pick, check_sync_pick, overlaps_row, PickRefusal};
use super::store::{self, honours, honours_as, honoured, Load, Row, StoreError};
use super::tree_io::{tree_err_code, Grants, Identity, Picker, PickerAnswer};
use super::{USE_FOLDER, USE_SYNC};
use crate::durable_write::FileOps;
use crate::folder_fs::sync_fence::{fence_of_tree, Fence};
use crate::folder_fs::{Code, FResult};
use crate::sync_folder::record::{canon_of_record, read_record};

/// What a pick that did not fail answers.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum PickReply {
    Cancelled,
    /// The tree is bound and its row is on disk. `label` is the folder's own name.
    Picked { canon: String, label: String },
}

/// What a pick of the sync folder that did not fail answers.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum SyncPicked {
    Cancelled,
    /// As `PickReply::Picked`; `overlap` says that the tree equals, contains or lies
    /// inside the tree of a row that is not the sync folder's.
    Picked { canon: String, label: String, overlap: bool },
}

/// Why a pick of the sync folder did not bind.
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum SyncPickError<E> {
    Refused(PickRefusal),
    Failed(Code),
    /// The sync side's own answer: a running Sync, or a record that could not be written.
    Sync(E),
}

impl<E> From<Code> for SyncPickError<E> {
    fn from(code: Code) -> SyncPickError<E> {
        SyncPickError::Failed(code)
    }
}

/// A row written by `bind_locked`.
struct Bound {
    key: String,
    /// The rows of the store as written.
    written: Vec<Row>,
}

/// A tree that passed `check`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct CheckedTree {
    pub(crate) authority: String,
    pub(crate) tree_doc_id: String,
    /// What a call over this tree must keep out of.
    pub(crate) fence: Fence,
}

#[derive(Default)]
struct State {
    /// Whether this process has run its sweep.
    swept: bool,
}

pub(crate) struct Authority<G, O> {
    grants: G,
    ops: O,
    store_path: PathBuf,
    /// The sync record, which alone says which folder is the sync folder.
    record_path: PathBuf,
    app_pkg: String,
    state: Mutex<State>,
}

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

/// The answer for a store that cannot be rewritten.
fn store_code(error: StoreError) -> Code {
    match error {
        StoreError::Unreadable => Code::NotSaved,
        StoreError::ReadFailed | StoreError::Io => Code::Io,
    }
}

/// The answer for a store that cannot be used right now.
fn load_rows(load: Load) -> FResult<Vec<Row>> {
    match load {
        Load::Loaded(rows) => Ok(rows),
        Load::Missing => Ok(Vec::new()),
        Load::Unparsable | Load::Newer => Err(Code::NotSaved),
        Load::ReadFailed(_) => Err(Code::Io),
    }
}

fn identity_of(row: &Row) -> Identity {
    (row.authority.clone(), row.tree_doc_id.clone())
}

fn names(rows: &[Row], identity: &Identity) -> bool {
    rows.iter().any(|row| row.authority == identity.0 && row.tree_doc_id == identity.1)
}

impl<G: Grants + Picker, O: FileOps> Authority<G, O> {
    pub(crate) fn new(grants: G, ops: O, store_path: PathBuf, record_path: PathBuf, app_pkg: &str) -> Authority<G, O> {
        Authority { grants, ops, store_path, record_path, app_pkg: app_pkg.to_owned(), state: Mutex::new(State::default()) }
    }

    pub(crate) fn grants(&self) -> &G {
        &self.grants
    }

    fn lock(&self) -> MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    fn read_rows(&self) -> FResult<Vec<Row>> {
        load_rows(store::load(&self.store_path))
    }

    /// The key of the sync folder the record names, read now. Neither a row nor a grant
    /// is asked for.
    fn sync_key(&self) -> Option<String> {
        let canon_key = canon_of_record(read_record(&self.ops, &self.record_path))?;
        key_of_canon(&canon_key).map(str::to_owned)
    }

    /// Releases every persisted tree-form grant that `rows` do not name. Runs once per
    /// process, at the first section whose store is Loaded or Missing.
    fn sweep_locked(&self, state: &mut State, rows: &[Row]) {
        if state.swept {
            return;
        }
        let Ok(persisted) = self.grants.persisted() else {
            return;
        };
        for grant in persisted {
            if grant.tree.as_ref().is_some_and(|identity| !names(rows, identity)) {
                let _ = self.grants.release(&grant.uri);
            }
        }
        state.swept = true;
    }

    /// The sweep itself, under the lock, whether or not this process has swept before.
    pub(crate) fn sweep_now(&self) -> FResult<()> {
        let mut state = self.lock();
        let rows = self.read_rows()?;
        state.swept = false;
        self.sweep_locked(&mut state, &rows);
        Ok(())
    }

    /// The first section of every kind: the usable rows, after the once-per-process sweep.
    fn enter(&self, state: &mut State) -> FResult<Vec<Row>> {
        let rows = self.read_rows()?;
        self.sweep_locked(state, &rows);
        Ok(rows)
    }

    /// Releases the persisted tree-form grants of each identity that no row of `rows`
    /// names. A failed release leaves an orphan the next process's sweep removes.
    fn release_unnamed<'a>(&self, identities: impl IntoIterator<Item = &'a Identity>, rows: &[Row]) {
        let wanted: BTreeSet<&Identity> = identities.into_iter().filter(|identity| !names(rows, identity)).collect();
        if wanted.is_empty() {
            return;
        }
        let Ok(persisted) = self.grants.persisted() else {
            return;
        };
        for grant in persisted {
            if grant.tree.as_ref().is_some_and(|identity| wanted.contains(identity)) {
                let _ = self.grants.release(&grant.uri);
            }
        }
    }

    /// Writes the rows `change` returns, then releases the grants of the dropped rows.
    /// A write that fails answers `io` and releases nothing.
    fn rewrite(&self, state: &mut State, change: impl Fn(&[Row]) -> Vec<Row>) -> FResult<()> {
        let rows = self.enter(state)?;
        let kept = change(&rows);
        let dropped: Vec<Identity> = rows.iter().filter(|row| !kept.contains(row)).map(identity_of).collect();
        if dropped.is_empty() {
            return Ok(());
        }
        let written = store::update(&self.store_path, &self.ops, |_| kept).map_err(store_code)?;
        self.release_unnamed(dropped.iter(), &written);
        Ok(())
    }

    /// Unbinds one tree. An unknown or malformed key is a no-op.
    pub(crate) fn forget(&self, canon_key: &str) -> FResult<()> {
        let Some(key) = key_of_canon(canon_key) else {
            return Ok(());
        };
        let mut state = self.lock();
        self.rewrite(&mut state, |rows| {
            rows.iter().filter(|row| !(honours(row) && row.key == key)).cloned().collect()
        })
    }

    /// Keeps only the honoured folder rows named in `keep` (page canons). It never adds
    /// a row, and a row it does not honour is left as it is.
    pub(crate) fn retain(&self, keep: &[String]) -> FResult<()> {
        let keys: BTreeSet<&str> = keep.iter().filter_map(|canon_key| key_of_canon(canon_key)).collect();
        let mut state = self.lock();
        self.rewrite(&mut state, |rows| {
            rows.iter().filter(|row| !honours(row) || keys.contains(row.key.as_str())).cloned().collect()
        })
    }

    /// Unbinds every folder. An unparsable or newer store is replaced by an empty one;
    /// rows of another `use` in a usable store stay. Then every persisted tree-form
    /// grant that no remaining row names is released.
    pub(crate) fn forget_all(&self) -> FResult<()> {
        self.forget_all_keeping(None)
    }

    /// `forget_all` with the key of the bound sync folder. Over an unparsable or newer
    /// store the new one holds that folder's `sync` row if a grant for it is held, so the
    /// grant stays. Grants that cannot be read then answer their error and write nothing.
    pub(crate) fn forget_all_keeping(&self, sync_key: Option<&str>) -> FResult<()> {
        let mut state = self.lock();
        let remaining = match store::load(&self.store_path) {
            Load::Loaded(rows) => {
                self.sweep_locked(&mut state, &rows);
                store::update(&self.store_path, &self.ops, |rows| {
                    rows.into_iter().filter(|row| row.use_ != USE_FOLDER).collect()
                })
                .map_err(store_code)?
            }
            Load::Missing => {
                self.sweep_locked(&mut state, &[]);
                store::forget_all(&self.store_path, &self.ops).map_err(store_code)?;
                Vec::new()
            }
            Load::Unparsable | Load::Newer => {
                let tree = match sync_key {
                    Some(key) => self.held_tree(&[], key)?.map(|(authority, tree_doc_id)| Row {
                        key: key.to_owned(),
                        use_: USE_SYNC.to_owned(),
                        authority,
                        tree_doc_id,
                        at: now_ms(),
                    }),
                    None => None,
                };
                match tree {
                    Some(row) => {
                        let rows = vec![row];
                        store::replace(&self.store_path, &self.ops, &rows).map_err(store_code)?;
                        rows
                    }
                    None => {
                        store::forget_all(&self.store_path, &self.ops).map_err(store_code)?;
                        Vec::new()
                    }
                }
            }
            Load::ReadFailed(_) => return Err(Code::Io),
        };
        if let Ok(persisted) = self.grants.persisted() {
            for grant in persisted {
                if grant.tree.as_ref().is_some_and(|identity| !names(&remaining, identity)) {
                    let _ = self.grants.release(&grant.uri);
                }
            }
        }
        Ok(())
    }

    /// Whether the folder `canon_key` may be used now: its honoured row exists, the
    /// persisted list holds the tree with read and write, the root answers, and the tree
    /// is not the sync folder or inside it. The root query runs after the lock is released.
    pub(crate) fn check(&self, canon_key: &str) -> FResult<CheckedTree> {
        let key = key_of_canon(canon_key).ok_or(Code::NotConsented)?;
        let (identity, sync_key) = {
            let mut state = self.lock();
            let rows = self.enter(&mut state)?;
            let row = honoured(&rows).find(|row| row.use_ == USE_FOLDER && row.key == key).ok_or(Code::NotConsented)?;
            let identity = identity_of(row);
            let persisted = self.grants.persisted().map_err(tree_err_code)?;
            let held = persisted.iter().any(|grant| grant.tree.as_ref() == Some(&identity) && grant.read && grant.write);
            if !held {
                return Err(Code::RootRevoked);
            }
            (identity, self.sync_key())
        };
        self.grants.query_root(&identity).map_err(tree_err_code)?;
        let fence = fence_of_tree(sync_key.as_deref(), &identity.0, &identity.1)?;
        Ok(CheckedTree { authority: identity.0, tree_doc_id: identity.1, fence })
    }

    /// Measurement builds: releases the persisted tree-form grants of the honoured folder
    /// row `canon_key` names, under the lock, and answers how many tree-form grants remain.
    /// The row is left as it is; a key with no such row releases nothing.
    #[cfg(feature = "measure")]
    pub(crate) fn measure_release(&self, canon_key: &str) -> FResult<u32> {
        let mut state = self.lock();
        let rows = self.enter(&mut state)?;
        let row = key_of_canon(canon_key)
            .and_then(|key| honoured(&rows).find(|row| row.use_ == USE_FOLDER && row.key == key));
        if let Some(row) = row {
            let identity = identity_of(row);
            for grant in self.grants.persisted().map_err(tree_err_code)? {
                if grant.tree.as_ref() == Some(&identity) {
                    let _ = self.grants.release(&grant.uri);
                }
            }
        }
        let remaining = self.grants.persisted().map_err(tree_err_code)?;
        Ok(remaining.iter().filter(|grant| grant.tree.is_some()).count() as u32)
    }

    /// Picks a tree and binds it. `replacing` is the page canon of the folder being
    /// replaced, which the overlap rule leaves out.
    pub(crate) fn pick(&self, replacing: Option<&str>) -> FResult<PickReply> {
        let replacing = match replacing {
            Some(canon_key) => Some(key_of_canon(canon_key).ok_or(Code::Invalid)?),
            None => None,
        };
        // An unusable store is refused before the picker opens.
        self.read_rows()?;
        let (uri, flags) = match self.grants.pick_tree().map_err(tree_err_code)? {
            PickerAnswer::Cancelled => return Ok(PickReply::Cancelled),
            PickerAnswer::Picked { uri, flags } => (uri, flags),
        };

        let mut state = self.lock();
        let rows = self.enter(&mut state)?;
        // The sync folder is not a row to overlap: a workspace folder may contain it, and the
        // fence refuses one that is it or lies inside it.
        let workspace: Vec<Row> = rows.iter().filter(|row| row.use_ != USE_SYNC).cloned().collect();
        let picked = check_pick(&uri, flags, &workspace, replacing, &self.app_pkg).map_err(PickRefusal::code)?;
        fence_of_tree(self.sync_key().as_deref(), &picked.authority, &picked.tree_doc_id)?;
        let identity: Identity = (picked.authority.clone(), picked.tree_doc_id.clone());

        let bound = self.bind_locked(&rows, USE_FOLDER, &uri, &identity, now_ms())?;
        let previous = rows.iter().find(|row| row.use_ == USE_FOLDER && row.key == bound.key).map(identity_of);
        if let Some(previous) = previous.filter(|previous| *previous != identity) {
            self.release_unnamed([&previous], &bound.written);
        }
        let label = picked.components.last().cloned().unwrap_or_default();
        Ok(PickReply::Picked { canon: canon(&bound.key), label })
    }

    /// The find-or-update step of both picks: takes the grant unless a row of any use names
    /// this very tree and the grant is held with read and write, and writes the row. A row
    /// of `use_` with the same key is replaced in place, since two of them make the store
    /// unreadable.
    ///
    /// A failed pick gives back only a permission this pick took and that was not held
    /// before; every other release happens only when no row of any use names the tree.
    fn bind_locked(&self, rows: &[Row], use_: &str, uri: &str, identity: &Identity, at: u64) -> FResult<Bound> {
        // The stored key of a row for this very tree is reused; only a new tree derives one.
        let existing = store::find_tree(rows, use_, &identity.0, &identity.1).filter(|row| honours_as(row, use_));
        let key = match existing {
            Some(row) => row.key.clone(),
            None => derive_key(&identity.0, &identity.1).ok_or(Code::ProviderUnsupported)?,
        };
        let persisted = self.grants.persisted().map_err(tree_err_code)?;
        let held = names(rows, identity)
            && persisted.iter().any(|grant| grant.tree.as_ref() == Some(identity) && grant.read && grant.write);
        let took = !held;
        if took {
            self.grants.take(uri).map_err(|_| Code::Unverifiable)?;
        }

        let written = store::update(&self.store_path, &self.ops, |mut rows| {
            match rows.iter_mut().find(|row| row.use_ == use_ && row.key == key) {
                Some(row) => {
                    row.authority = identity.0.clone();
                    row.tree_doc_id = identity.1.clone();
                }
                None => rows.push(Row {
                    key: key.clone(),
                    use_: use_.to_owned(),
                    authority: identity.0.clone(),
                    tree_doc_id: identity.1.clone(),
                    at,
                }),
            }
            rows
        });
        match written {
            Ok(written) => Ok(Bound { key, written }),
            Err(error) => {
                // Only a grant this pick took is given back; a grant that was already
                // held still belongs to its row.
                if took {
                    let _ = self.grants.release(uri);
                }
                Err(match error {
                    StoreError::Io => Code::StoreWriteFailed,
                    other => store_code(other),
                })
            }
        }
    }

    /// Picks the sync folder. `commit` writes the record that names the tree's canon,
    /// label and time; it runs after the row is on disk and before any older sync row or
    /// grant goes. When it fails, the sync rows are written back as they were and only a
    /// tree that no row then names is released; a write-back that fails releases nothing.
    pub(crate) fn pick_sync<E>(
        &self,
        commit: impl FnOnce(&str, &str, u64) -> Result<(), E>,
    ) -> Result<SyncPicked, SyncPickError<E>> {
        // An unusable store is refused before the picker opens.
        self.read_rows()?;
        let (uri, flags) = match self.grants.pick_tree().map_err(tree_err_code)? {
            PickerAnswer::Cancelled => return Ok(SyncPicked::Cancelled),
            PickerAnswer::Picked { uri, flags } => (uri, flags),
        };

        let mut state = self.lock();
        let rows = self.enter(&mut state)?;
        let picked = check_sync_pick(&uri, flags, &self.app_pkg).map_err(SyncPickError::Refused)?;
        let identity: Identity = (picked.authority.clone(), picked.tree_doc_id.clone());
        let overlap = rows.iter().any(|row| {
            row.use_ != USE_SYNC && overlaps_row(&picked.authority, &picked.volume, &picked.components, row)
        });

        let at = now_ms();
        let bound = self.bind_locked(&rows, USE_SYNC, &uri, &identity, at)?;
        let canon_key = canon(&bound.key);
        let label = picked.components.last().cloned().unwrap_or_default();
        if let Err(error) = commit(&canon_key, &label, at) {
            let before = rows.iter().find(|row| row.use_ == USE_SYNC && row.key == bound.key);
            let restored = store::update(&self.store_path, &self.ops, |rows| {
                rows.into_iter()
                    .filter_map(|row| {
                        if row.use_ == USE_SYNC && row.key == bound.key {
                            before.cloned()
                        } else {
                            Some(row)
                        }
                    })
                    .collect()
            });
            if let Ok(restored) = restored {
                self.release_unnamed([&identity], &restored);
            }
            return Err(SyncPickError::Sync(error));
        }

        let older: Vec<Identity> = rows.iter().filter(|row| row.use_ == USE_SYNC).map(identity_of).collect();
        let mut current = bound.written;
        if current.iter().any(|row| row.use_ == USE_SYNC && row.key != bound.key) {
            // A row that cannot be removed now stays named, so its grant stays with it.
            if let Ok(written) = store::update(&self.store_path, &self.ops, |rows| {
                rows.into_iter().filter(|row| !(row.use_ == USE_SYNC && row.key != bound.key)).collect()
            }) {
                current = written;
            }
        }
        self.release_unnamed(older.iter(), &current);
        Ok(SyncPicked::Picked { canon: canon_key, label, overlap })
    }

    /// Forgets the sync folder: `commit` clears the record first, and its error leaves the
    /// store as it is. Then every sync row goes, with each grant no other row names. It
    /// needs no grant and no folder. A row that cannot be removed now is left for the next
    /// pick or forget.
    pub(crate) fn forget_sync<E>(&self, commit: impl FnOnce() -> Result<(), E>) -> Result<(), E> {
        let mut state = self.lock();
        commit()?;
        let _ = self.rewrite(&mut state, |rows| rows.iter().filter(|row| row.use_ != USE_SYNC).cloned().collect());
        Ok(())
    }

    /// The tree of the sync folder `key` names that is held with read and write, or `None`.
    /// It answers over an unreadable store too, and it writes and releases nothing.
    pub(crate) fn tree_of_key(&self, key: &str) -> FResult<Option<Identity>> {
        let _state = self.lock();
        let rows = self.read_rows().unwrap_or_default();
        self.held_tree(&rows, key)
    }

    /// The tree of the `sync` row `key` if it is held with read and write; without such a
    /// row, the first held tree whose derived key is `key`. The row comes first because two
    /// spellings of one folder derive one key.
    fn held_tree(&self, rows: &[Row], key: &str) -> FResult<Option<Identity>> {
        let persisted = self.grants.persisted().map_err(tree_err_code)?;
        let usable = persisted.iter().filter(|grant| grant.read && grant.write).filter_map(|grant| grant.tree.as_ref());
        let row = rows.iter().find(|row| row.use_ == USE_SYNC && row.key == key).map(identity_of);
        if let Some(identity) = row.filter(|identity| usable.clone().any(|held| held == identity)) {
            return Ok(Some(identity));
        }
        Ok(usable
            .into_iter()
            .find(|(authority, tree_doc_id)| derive_key(authority, tree_doc_id).as_deref() == Some(key))
            .cloned())
    }
}
