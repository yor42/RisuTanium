//! The store of picked document trees: `<noBackupFilesDir>/.folder-roots.saf.json`.
//!
//! ```text
//! {"v":1,"trees":[{"key":"<32 hex>","use":"folder","authority":"<plain authority>",
//!   "treeDocId":"<vol>:<path>","at":<unix ms>}]}
//! ```
//!
//! The codec is strict and structural. An unknown key at any level, another `v`, a key
//! that is not 32 lower-case hex characters, a `use` outside `[a-z-]{1,32}`, a wrong
//! type, an empty or over-long text and a duplicate `(use, key)` pair make the whole
//! file unreadable. What a row means is not the codec's business: `honours` decides
//! per row, and a row it refuses (an unknown `use`, another authority, an odd tree id)
//! is loaded, kept and written back unchanged, never honoured. The codec never
//! recomputes a key; the stored key is authoritative.
//!
//! The load result keeps four unusable states apart. `Unparsable` and `Newer` are kept
//! byte for byte and are replaced only by `forget_all`. `ReadFailed` is a read error
//! other than `NotFound` (a transient one is possible): it writes nothing and is no
//! reason to tell the user to forget. Only `NotFound` is `Missing`.

use std::collections::BTreeSet;
use std::fs;
use std::io;
use std::path::{Component, Path, PathBuf};

use serde::{Deserialize, Serialize};

use super::key::{is_key_hex, split_tree_doc_id};
use super::{EXTERNAL_STORAGE_AUTHORITY, USE_FOLDER};
use crate::durable_write::FileOps;
use crate::folder_fs::held_file::TempNames;
use crate::folder_fs::{Code, FResult};

pub(crate) const STORE_FILE_NAME: &str = ".folder-roots.saf.json";
/// Never matches `is_roots_temp_name` (`.folder-roots-` plus exactly 16 hex digits).
pub(crate) const STORE_TEMP_PREFIX: &str = ".folder-roots-saf-";
pub(crate) const STORE_TEMPS: TempNames = TempNames::new(STORE_TEMP_PREFIX);
/// The bytes of a store with no rows, written by `forget_all`.
pub(crate) const EMPTY_V1: &[u8] = br#"{"v":1,"trees":[]}"#;

const MAX_USE_BYTES: usize = 32;
const MAX_AUTHORITY_BYTES: usize = 255;
const MAX_TREE_DOC_ID_BYTES: usize = 4096;

#[derive(Clone, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Row {
    pub(crate) key: String,
    #[serde(rename = "use")]
    pub(crate) use_: String,
    pub(crate) authority: String,
    #[serde(rename = "treeDocId")]
    pub(crate) tree_doc_id: String,
    pub(crate) at: u64,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct FileIn {
    #[allow(dead_code)] // checked through the raw value before this parse
    v: u64,
    trees: Vec<Row>,
}

#[derive(Serialize)]
struct FileOut<'a> {
    v: u8,
    trees: &'a [Row],
}

/// What the codec makes of a file's bytes.
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Decoded {
    Rows(Vec<Row>),
    /// Not JSON, the wrong shape, or a violated structural rule.
    Unparsable,
    /// An object whose `v` is an integer above 1.
    Newer,
}

fn row_is_structural(row: &Row) -> bool {
    is_key_hex(&row.key)
        && !row.use_.is_empty()
        && row.use_.len() <= MAX_USE_BYTES
        && row.use_.bytes().all(|b| b.is_ascii_lowercase() || b == b'-')
        && !row.authority.is_empty()
        && row.authority.len() <= MAX_AUTHORITY_BYTES
        && !row.tree_doc_id.is_empty()
        && row.tree_doc_id.len() <= MAX_TREE_DOC_ID_BYTES
}

pub(crate) fn decode(bytes: &[u8]) -> Decoded {
    let Ok(value) = serde_json::from_slice::<serde_json::Value>(bytes) else {
        return Decoded::Unparsable;
    };
    match value.get("v").and_then(serde_json::Value::as_u64) {
        Some(1) => {}
        Some(v) if v > 1 => return Decoded::Newer,
        _ => return Decoded::Unparsable,
    }
    let Ok(file) = serde_json::from_value::<FileIn>(value) else {
        return Decoded::Unparsable;
    };
    let mut seen = BTreeSet::new();
    for row in &file.trees {
        if !row_is_structural(row) || !seen.insert((row.use_.clone(), row.key.clone())) {
            return Decoded::Unparsable;
        }
    }
    Decoded::Rows(file.trees)
}

/// The file bytes of `rows`, in the order given.
pub(crate) fn encode(rows: &[Row]) -> Vec<u8> {
    serde_json::to_vec(&FileOut { v: 1, trees: rows }).unwrap_or_else(|_| EMPTY_V1.to_vec())
}

/// Whether a row is honoured: the folder use, the device's own storage provider and a
/// `<volume>:<path>` tree id with an accepted volume. A row that fails stays in the
/// store untouched.
pub(crate) fn honours(row: &Row) -> bool {
    honours_as(row, USE_FOLDER)
}

/// `honours` for a row of `use_`.
pub(crate) fn honours_as(row: &Row, use_: &str) -> bool {
    row.use_ == use_
        && row.authority == EXTERNAL_STORAGE_AUTHORITY
        && split_tree_doc_id(&row.tree_doc_id).is_some()
}

pub(crate) fn honoured(rows: &[Row]) -> impl Iterator<Item = &Row> {
    rows.iter().filter(|row| honours(row))
}

/// The row of `use_` that names the tree `(authority, tree_doc_id)`, compared by
/// identity. A re-pick reuses its stored key; only a tree with no row derives one.
pub(crate) fn find_tree<'a>(rows: &'a [Row], use_: &str, authority: &str, tree_doc_id: &str) -> Option<&'a Row> {
    rows.iter()
        .find(|row| row.use_ == use_ && row.authority == authority && row.tree_doc_id == tree_doc_id)
}

/// `rows` without the folder row `key`. Rows of another `use` are never touched, even
/// when they carry the same key.
pub(crate) fn without_folder_key(rows: Vec<Row>, key: &str) -> Vec<Row> {
    rows.into_iter().filter(|row| !(row.use_ == USE_FOLDER && row.key == key)).collect()
}

// ---------------------------------------------------------------------------
// Load and write
// ---------------------------------------------------------------------------

#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Load {
    Loaded(Vec<Row>),
    /// Only a `NotFound` read.
    Missing,
    Unparsable,
    Newer,
    /// Any other read error. Answers `io`; writes nothing.
    ReadFailed(io::ErrorKind),
}

impl Load {
    pub(crate) fn from_bytes(bytes: &[u8]) -> Load {
        match decode(bytes) {
            Decoded::Rows(rows) => Load::Loaded(rows),
            Decoded::Unparsable => Load::Unparsable,
            Decoded::Newer => Load::Newer,
        }
    }

    /// The rows of a Loaded or Missing store; `None` when the store is unusable.
    pub(crate) fn rows(&self) -> Option<&[Row]> {
        match self {
            Load::Loaded(rows) => Some(rows),
            Load::Missing => Some(&[]),
            _ => None,
        }
    }
}

pub(crate) fn load(path: &Path) -> Load {
    match fs::read(path) {
        Ok(bytes) => Load::from_bytes(&bytes),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Load::Missing,
        Err(error) => Load::ReadFailed(error.kind()),
    }
}

/// Why a rewrite did not happen.
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum StoreError {
    /// The file is unparsable or newer: kept byte for byte.
    Unreadable,
    /// The file could not be read this time.
    ReadFailed,
    /// The durable write failed; the file is as it was.
    Io,
}

fn write_file<O: FileOps>(ops: &O, path: &Path, bytes: &[u8]) -> io::Result<bool> {
    #[cfg(windows)]
    {
        let mut held = None;
        crate::folder_fs::held_file::write_durable(ops, path, bytes, STORE_TEMPS, "saf tree store", &mut held)
    }
    #[cfg(not(windows))]
    {
        crate::folder_fs::held_file::write_durable(ops, path, bytes, STORE_TEMPS, "saf tree store")
    }
}

/// Reads the store, applies `change` to its rows and writes the result durably. The
/// one rewrite of a usable store: an unparsable, newer or unreadable file is refused
/// before `change` runs and nothing is written. Returns the rows written.
pub(crate) fn update<O: FileOps>(
    path: &Path,
    ops: &O,
    change: impl FnOnce(Vec<Row>) -> Vec<Row>,
) -> Result<Vec<Row>, StoreError> {
    let rows = match load(path) {
        Load::Loaded(rows) => rows,
        Load::Missing => Vec::new(),
        Load::Unparsable | Load::Newer => return Err(StoreError::Unreadable),
        Load::ReadFailed(_) => return Err(StoreError::ReadFailed),
    };
    let rows = change(rows);
    write_file(ops, path, &encode(&rows)).map_err(|_| StoreError::Io)?;
    Ok(rows)
}

/// Replaces the file with `rows`, an unparsable or newer one included. With `forget_all`
/// the only write over an unusable file.
pub(crate) fn replace<O: FileOps>(path: &Path, ops: &O, rows: &[Row]) -> Result<(), StoreError> {
    write_file(ops, path, &encode(rows)).map(|_| ()).map_err(|_| StoreError::Io)
}

/// Replaces the file with an empty v1, an unparsable, newer or unreadable one included.
pub(crate) fn forget_all<O: FileOps>(path: &Path, ops: &O) -> Result<(), StoreError> {
    write_file(ops, path, EMPTY_V1).map(|_| ()).map_err(|_| StoreError::Io)
}

// ---------------------------------------------------------------------------
// Location
// ---------------------------------------------------------------------------

/// The directory the plugin reported as `noBackupFilesDir`, accepted only when it is
/// absolute, free of `.` and `..` components and strictly below `app_data_dir`; anything
/// else is `Code::Io`. A file in it is never placed by joining onto the data directory
/// itself.
pub(crate) fn no_backup_dir<'a>(reported: &'a str, app_data_dir: &Path) -> FResult<&'a Path> {
    let dir = Path::new(reported);
    if reported.is_empty()
        || !dir.is_absolute()
        || !app_data_dir.is_absolute()
        || dir.components().any(|c| matches!(c, Component::CurDir | Component::ParentDir))
        // `components` drops a `.` inside the path, so the text is checked as well.
        || reported.split(['/', '\\']).any(|part| part == "." || part == "..")
        || dir == app_data_dir
        || !dir.starts_with(app_data_dir)
    {
        return Err(Code::Io);
    }
    Ok(dir)
}

/// The store path in that directory.
pub(crate) fn store_path(reported: &str, app_data_dir: &Path) -> FResult<PathBuf> {
    Ok(no_backup_dir(reported, app_data_dir)?.join(STORE_FILE_NAME))
}
