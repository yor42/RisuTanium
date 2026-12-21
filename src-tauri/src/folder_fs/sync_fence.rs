//! The sync-folder fence: the folder tools never reach into the folder the app
//! syncs backups to (#2412). Every call reads the sync record again, outside every
//! folder_fs lock, and answers one of three things for the call's root: the root is
//! the sync folder or inside it (refused as a whole), the sync folder lies inside the
//! root (a `Fence` the named paths, list and walk respect), or nothing (`Open`).
//!
//! The decision is by path first, then by directory identity, so an alias, a junction
//! or a drive substitution of the sync folder is caught where both identities have
//! file ids. A missing identity adds nothing, as at the pick overlap tests. Only an Ok
//! record that names a root counts as a sync folder; a missing, unreadable, newer or
//! unknown record is "no sync folder".

use std::path::{Component, Path, PathBuf};

use super::ident::{self, same_dir};
use super::walk::starts_with_components;
use super::{Code, FResult, FolderFs};
use crate::durable_write::FileOps;
use crate::sync_folder::record::SyncState;

/// Where a call learns the bound sync folder: the managed record, read on every call.
#[derive(Clone, Copy)]
pub(crate) enum SyncSource<'a> {
    Record { state: &'a SyncState, path: &'a Path },
    /// A rig with no sync record.
    #[cfg(test)]
    Off,
}

impl SyncSource<'_> {
    /// The canonical sync folder, read now. A name that is not rooted is no folder.
    fn bound<O: FileOps>(&self, ops: &O) -> Option<PathBuf> {
        match self {
            SyncSource::Record { state, path } => {
                state.bound_canon(ops, path).map(PathBuf::from).filter(|canon| canon.has_root())
            }
            #[cfg(test)]
            SyncSource::Off => None,
        }
    }
}

/// What a call's root has to respect. `Below` holds the sync folder's components
/// below the root and is never empty.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum Fence {
    Open,
    Below(Vec<String>),
}

fn same_name(a: &str, b: &str, fold: bool) -> bool {
    if fold {
        a.to_lowercase() == b.to_lowercase()
    } else {
        a == b
    }
}

fn normal_names(path: &Path) -> Vec<String> {
    path.components()
        .filter_map(|component| match component {
            Component::Normal(name) => Some(name.to_string_lossy().into_owned()),
            _ => None,
        })
        .collect()
}

impl Fence {
    fn below(names: Vec<String>) -> Fence {
        if names.is_empty() {
            Fence::Open
        } else {
            Fence::Below(names)
        }
    }

    /// Whether a requested path is the fenced folder or inside it, by component. A
    /// path above the fence is not covered.
    pub(crate) fn covers(&self, segments: &[&str], fold: bool) -> bool {
        match self {
            Fence::Open => false,
            Fence::Below(fenced) => {
                segments.len() >= fenced.len()
                    && fenced.iter().zip(segments).all(|(fence, segment)| same_name(fence, segment, fold))
            }
        }
    }
}

/// The fence of a checked canonical root. In this order: no sync folder is `Open` with
/// no file-system call; by path, a root inside or equal to the sync folder is refused
/// and a sync folder inside the root is a `Below`; by identity, the same two tests over
/// the identity chains. The record is read under its own leaf lock, which is released
/// before any identity read.
pub(crate) fn fence_for<F: FolderFs, O: FileOps>(
    fs: &F,
    ops: &O,
    sync: SyncSource<'_>,
    root: &Path,
    fold: bool,
) -> FResult<Fence> {
    let Some(sync_path) = sync.bound(ops) else {
        return Ok(Fence::Open);
    };
    if starts_with_components(root, &sync_path, fold) {
        return Err(Code::SyncFolder);
    }
    if starts_with_components(&sync_path, root, fold) {
        let names = normal_names(&sync_path);
        let skip = normal_names(root).len();
        return Ok(Fence::below(names.into_iter().skip(skip).collect()));
    }
    by_identity(fs, root, &sync_path)
}

fn by_identity<F: FolderFs>(fs: &F, root: &Path, sync_path: &Path) -> FResult<Fence> {
    let sync_chain = ident::chain(fs, sync_path);
    let Some(sync_ident) = sync_chain.first() else {
        return Ok(Fence::Open);
    };
    let root_chain = ident::chain(fs, root);
    if root_chain.iter().any(|candidate| same_dir(sync_ident, candidate)) {
        return Err(Code::SyncFolder);
    }
    let Some(root_ident) = root_chain.first() else {
        return Ok(Fence::Open);
    };
    match sync_chain.iter().position(|candidate| same_dir(root_ident, candidate)) {
        Some(above) if above >= 1 => {
            let names = normal_names(sync_path);
            match names.len().checked_sub(above) {
                Some(from) => Ok(Fence::below(names[from..].to_vec())),
                None => Ok(Fence::Open),
            }
        }
        _ => Ok(Fence::Open),
    }
}

/// The pick's test: a folder equal to the sync folder or inside it is refused; a folder
/// around it is allowed.
pub(crate) fn relation_at_pick<F: FolderFs, O: FileOps>(
    fs: &F,
    ops: &O,
    sync: SyncSource<'_>,
    canon: &Path,
    fold: bool,
) -> FResult<()> {
    fence_for(fs, ops, sync, canon, fold).map(|_| ())
}
