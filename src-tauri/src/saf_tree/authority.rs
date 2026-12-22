//! The authority: the only code that adds or removes store rows and takes or releases a
//! persisted tree grant.
//!
//! One `Authority` per app (it belongs in managed state, never in a static). Its lock
//! serializes every section: the sweep, pick's steps after the picker, forget, retain,
//! forget_all and the read half of `check`. A section reloads the store from disk under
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

use std::collections::BTreeSet;
use std::path::PathBuf;
use std::sync::{Mutex, MutexGuard};
use std::time::{SystemTime, UNIX_EPOCH};

use super::key::{canon, derive_key, key_of_canon};
use super::refuse::check_pick;
use super::store::{self, honours, honoured, Load, Row, StoreError};
use super::tree_io::{tree_err_code, Grants, Identity, Picker, PickerAnswer};
use super::USE_FOLDER;
use crate::durable_write::FileOps;
use crate::folder_fs::{Code, FResult};

/// What a pick that did not fail answers.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum PickReply {
    Cancelled,
    /// The tree is bound and its row is on disk. `label` is the folder's own name.
    Picked { canon: String, label: String },
}

/// A tree that passed `check`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct CheckedTree {
    pub(crate) authority: String,
    pub(crate) tree_doc_id: String,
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
    pub(crate) fn new(grants: G, ops: O, store_path: PathBuf, app_pkg: &str) -> Authority<G, O> {
        Authority { grants, ops, store_path, app_pkg: app_pkg.to_owned(), state: Mutex::new(State::default()) }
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
                store::forget_all(&self.store_path, &self.ops).map_err(store_code)?;
                Vec::new()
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
    /// persisted list holds the tree with read and write, and the root answers. The root
    /// query runs after the lock is released.
    pub(crate) fn check(&self, canon_key: &str) -> FResult<CheckedTree> {
        let key = key_of_canon(canon_key).ok_or(Code::NotConsented)?;
        let identity = {
            let mut state = self.lock();
            let rows = self.enter(&mut state)?;
            let row = honoured(&rows).find(|row| row.use_ == USE_FOLDER && row.key == key).ok_or(Code::NotConsented)?;
            let identity = identity_of(row);
            let persisted = self.grants.persisted().map_err(tree_err_code)?;
            let held = persisted.iter().any(|grant| grant.tree.as_ref() == Some(&identity) && grant.read && grant.write);
            if !held {
                return Err(Code::RootRevoked);
            }
            identity
        };
        self.grants.query_root(&identity).map_err(tree_err_code)?;
        Ok(CheckedTree { authority: identity.0, tree_doc_id: identity.1 })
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
        let picked = check_pick(&uri, flags, &rows, replacing, &self.app_pkg).map_err(|refusal| refusal.code())?;
        let identity: Identity = (picked.authority.clone(), picked.tree_doc_id.clone());

        // The stored key of a row for this very tree is reused; only a new tree derives one.
        let existing = store::find_tree(&rows, USE_FOLDER, &identity.0, &identity.1).filter(|row| honours(row));
        let key = match existing {
            Some(row) => row.key.clone(),
            None => derive_key(&identity.0, &identity.1).ok_or(Code::ProviderUnsupported)?,
        };
        let persisted = self.grants.persisted().map_err(tree_err_code)?;
        let held = existing.is_some()
            && persisted.iter().any(|grant| grant.tree.as_ref() == Some(&identity) && grant.read && grant.write);
        let took = !held;
        if took {
            self.grants.take(&uri).map_err(|_| Code::Unverifiable)?;
        }

        let previous = rows.iter().find(|row| row.use_ == USE_FOLDER && row.key == key).map(identity_of);
        let at = now_ms();
        let written = store::update(&self.store_path, &self.ops, |mut rows| {
            match rows.iter_mut().find(|row| row.use_ == USE_FOLDER && row.key == key) {
                Some(row) => {
                    row.authority = identity.0.clone();
                    row.tree_doc_id = identity.1.clone();
                }
                None => rows.push(Row {
                    key: key.clone(),
                    use_: USE_FOLDER.to_owned(),
                    authority: identity.0.clone(),
                    tree_doc_id: identity.1.clone(),
                    at,
                }),
            }
            rows
        });
        let written = match written {
            Ok(rows) => rows,
            Err(error) => {
                // Only a grant this pick took is given back; a grant that was already
                // held still belongs to its row.
                if took {
                    let _ = self.grants.release(&uri);
                }
                return Err(match error {
                    StoreError::Io => Code::StoreWriteFailed,
                    other => store_code(other),
                });
            }
        };
        if let Some(previous) = previous.filter(|previous| *previous != identity) {
            self.release_unnamed([&previous], &written);
        }
        let label = picked.components.last().cloned().unwrap_or_default();
        Ok(PickReply::Picked { canon: canon(&key), label })
    }
}
