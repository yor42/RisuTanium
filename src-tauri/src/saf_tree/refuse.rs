//! The refusals of a picked tree, as one pure function. It runs on the picker's result
//! before anything is taken: it reads no store, calls no plugin and so can neither take
//! nor release a grant. The first refusal in the order below decides.
//!
//! 1. the result is not `content://<authority>/tree/<treeDocId>` -> `invalid`;
//! 2. another authority, or a tree id with no accepted volume -> `provider-unsupported`;
//! 3. a volume root -> `drive-root`;
//! 4. a floor directory in the path -> `floor-dir`;
//! 5. the app's own external directory, or a directory containing it -> `app-data`;
//! 6. overlap with any row given, of any `use`, other than `replacing` -> `overlap`;
//! 7. flags without both read and write -> `unverifiable`.
//!
//! `check_pick` is the workspace folder's. `check_sync_pick` is the sync folder's, which
//! leaves out rule 4 (MC-13055) and rule 6: the sync folder may overlap a workspace
//! folder, which the pick only reports.

use super::key::split_tree_doc_id;
use super::store::Row;
use super::{EXTERNAL_STORAGE_AUTHORITY, USE_FOLDER};
use crate::folder_fs::floor::{floor_dir, fold_key};
use crate::folder_fs::Code;
use crate::fs_guard::android_path_segments;

/// `Intent.FLAG_GRANT_READ_URI_PERMISSION`.
pub(crate) const FLAG_GRANT_READ: u32 = 1;
/// `Intent.FLAG_GRANT_WRITE_URI_PERMISSION`.
pub(crate) const FLAG_GRANT_WRITE: u32 = 2;

/// A picked tree that passed every refusal.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct PickedTree {
    pub(crate) authority: String,
    pub(crate) tree_doc_id: String,
    pub(crate) volume: String,
    /// The non-empty components of the path part of the tree id, as spelled.
    pub(crate) components: Vec<String>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum PickRefusal {
    Invalid,
    ProviderUnsupported,
    DriveRoot,
    FloorDir,
    AppData,
    Overlap,
    Unverifiable,
}

impl PickRefusal {
    pub(crate) fn code(self) -> Code {
        match self {
            PickRefusal::Invalid => Code::Invalid,
            PickRefusal::ProviderUnsupported => Code::ProviderUnsupported,
            PickRefusal::DriveRoot => Code::DriveRoot,
            PickRefusal::FloorDir => Code::FloorDir,
            PickRefusal::AppData => Code::AppData,
            PickRefusal::Overlap => Code::Overlap,
            PickRefusal::Unverifiable => Code::Unverifiable,
        }
    }
}

/// The authority of a URI string: the text after `://` up to the first `/`, `\`, `?` or `#`.
fn authority_of(uri: &str) -> Option<&str> {
    let rest = &uri[uri.find("://")? + 3..];
    Some(&rest[..rest.find(['/', '\\', '?', '#']).unwrap_or(rest.len())])
}

fn folded(components: &[impl AsRef<str>]) -> Vec<String> {
    components.iter().map(|c| fold_key(c.as_ref())).collect()
}

/// Whether one folded path equals, lies inside or contains the other.
fn nested(a: &[String], b: &[String]) -> bool {
    let common = a.len().min(b.len());
    a[..common] == b[..common]
}

/// Whether the tree of `row` equals, contains or lies inside the folder `components` of
/// `volume`, by folded path.
pub(crate) fn overlaps_row(authority: &str, volume: &str, components: &[String], row: &Row) -> bool {
    if row.authority != authority {
        return false;
    }
    let Some((row_volume, row_path)) = split_tree_doc_id(&row.tree_doc_id) else {
        return false;
    };
    let row_components: Vec<&str> = row_path.split('/').filter(|c| !c.is_empty()).collect();
    row_volume == volume && nested(&folded(components), &folded(&row_components))
}

pub(crate) fn check_pick(
    result_uri: &str,
    flags: u32,
    existing_rows: &[Row],
    replacing: Option<&str>,
    app_pkg: &str,
) -> Result<PickedTree, PickRefusal> {
    check(result_uri, flags, existing_rows, replacing, app_pkg, true)
}

/// The refusals of a sync folder. No row refuses it.
pub(crate) fn check_sync_pick(result_uri: &str, flags: u32, app_pkg: &str) -> Result<PickedTree, PickRefusal> {
    check(result_uri, flags, &[], None, app_pkg, false)
}

fn check(
    result_uri: &str,
    flags: u32,
    existing_rows: &[Row],
    replacing: Option<&str>,
    app_pkg: &str,
    floor: bool,
) -> Result<PickedTree, PickRefusal> {
    let segments = android_path_segments(result_uri).ok_or(PickRefusal::Invalid)?;
    let authority = authority_of(result_uri).ok_or(PickRefusal::Invalid)?;
    let [tree, tree_doc_id] = segments.as_slice() else {
        return Err(PickRefusal::Invalid);
    };
    if tree != "tree" || tree_doc_id.is_empty() {
        return Err(PickRefusal::Invalid);
    }
    if authority != EXTERNAL_STORAGE_AUTHORITY {
        return Err(PickRefusal::ProviderUnsupported);
    }
    let Some((volume, path)) = split_tree_doc_id(tree_doc_id) else {
        return Err(PickRefusal::ProviderUnsupported);
    };
    let components: Vec<String> = path.split('/').filter(|c| !c.is_empty()).map(str::to_owned).collect();
    if components.is_empty() {
        return Err(PickRefusal::DriveRoot);
    }
    let refs: Vec<&str> = components.iter().map(String::as_str).collect();
    if floor && floor_dir(&refs, true) {
        return Err(PickRefusal::FloorDir);
    }
    let key = folded(&components);
    for area in ["data", "obb"] {
        let own: Vec<String> = ["android", area, app_pkg].iter().map(|c| fold_key(c)).collect();
        if nested(&key, &own) {
            return Err(PickRefusal::AppData);
        }
    }
    for row in existing_rows {
        if replacing.is_some_and(|k| row.use_ == USE_FOLDER && row.key == k) {
            continue;
        }
        if overlaps_row(authority, volume, &components, row) {
            return Err(PickRefusal::Overlap);
        }
    }
    if flags & (FLAG_GRANT_READ | FLAG_GRANT_WRITE) != FLAG_GRANT_READ | FLAG_GRANT_WRITE {
        return Err(PickRefusal::Unverifiable);
    }
    Ok(PickedTree {
        authority: authority.to_owned(),
        tree_doc_id: tree_doc_id.clone(),
        volume: volume.to_owned(),
        components,
    })
}
