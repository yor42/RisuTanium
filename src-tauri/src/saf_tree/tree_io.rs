//! The read half of the seam between the tree authority and the Android plugin: the
//! verbs a consumer calls on a granted tree, the entries they return and the error map.
//! Write verbs are added by a later stage; this trait is the contract they extend.
//!
//! A `TreeIo` is bound to one tree. Every verb checks nothing about policy: the caller
//! has already decided that the tree may be used, and the implementation answers only
//! what the provider said.
//!
//! `Picker` and `Grants` are the grant half of the seam: the picker, the persisted-grant
//! list and its take and release. Only the authority calls them.

use crate::folder_fs::Code;

/// Why a verb did not succeed. The consumer maps it to `folder_fs::Code`. `Exists`,
/// `Unsupported` and `Unknown` are answered by the write verbs, added later.
#[allow(dead_code)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum TreeErr {
    NotFound,
    Exists,
    IsDir,
    /// The persisted grant of the tree is gone.
    Revoked,
    /// The tree's root document is gone (a removed SD card, a deleted folder).
    Missing,
    /// The grant is held but the provider refused.
    Denied,
    Unsupported,
    /// The final state of a multi-step change is not known.
    Unknown,
    Io,
}

/// The exception class a Kotlin verb reported, as the plugin names it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum KotlinKind {
    Security,
    IllegalArgument,
    FileNotFound,
    /// The provider threw before, or instead of, the change ("Already exists", "Failed to
    /// move", "Failed to rename"). A definite "not done" answer.
    IllegalState,
    /// Any provider I/O failure.
    Io,
}

/// A Kotlin error as Rust sees it. `grant_still_held` is the answer of the persisted
/// grant list read after the failure: a `SecurityException` with the grant gone is a
/// revoked tree, with the grant present it is a provider refusal.
pub(crate) fn map_kotlin_error(kind: KotlinKind, grant_still_held: bool) -> TreeErr {
    match kind {
        KotlinKind::Security if grant_still_held => TreeErr::Denied,
        KotlinKind::Security => TreeErr::Revoked,
        KotlinKind::IllegalArgument | KotlinKind::FileNotFound => TreeErr::NotFound,
        KotlinKind::IllegalState | KotlinKind::Io => TreeErr::Io,
    }
}

/// The consumer's code for a `TreeErr`. The one map from the seam's errors to the wire.
pub(crate) fn tree_err_code(error: TreeErr) -> Code {
    match error {
        TreeErr::Revoked => Code::RootRevoked,
        TreeErr::Missing => Code::RootMissing,
        TreeErr::Denied => Code::Unverifiable,
        TreeErr::NotFound => Code::NotFound,
        TreeErr::Exists | TreeErr::Unsupported | TreeErr::Unknown | TreeErr::Io => Code::Io,
        TreeErr::IsDir => Code::Invalid,
    }
}

/// A decoded tree identity: `(authority, treeDocId)`. Grants are compared by it, never
/// by the spelling of the URI string.
pub(crate) type Identity = (String, String);

/// One entry of the OS's persisted-grant list.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Grant {
    /// The exact string the OS holds; a release names it as it is.
    pub(crate) uri: String,
    /// The decoded identity of a tree-form grant; `None` for any other form of grant.
    pub(crate) tree: Option<Identity>,
    pub(crate) read: bool,
    pub(crate) write: bool,
}

/// What the document-tree picker answered.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum PickerAnswer {
    Cancelled,
    /// The result URI string as the picker returned it, and the result intent's flags.
    Picked { uri: String, flags: u32 },
}

/// The picker. Called without the authority lock; it takes nothing.
pub(crate) trait Picker {
    fn pick_tree(&self) -> TreeResult<PickerAnswer>;
}

/// The persisted-grant verbs. The authority is the only caller of `take` and `release`.
pub(crate) trait Grants {
    /// The persisted list; every tree-form entry carries its decoded identity.
    fn persisted(&self) -> TreeResult<Vec<Grant>>;
    /// `takePersistableUriPermission(R|W)` with the picker's exact string.
    fn take(&self, uri: &str) -> TreeResult<()>;
    /// Releases exactly the entry spelled `uri`.
    fn release(&self, uri: &str) -> TreeResult<()>;
    /// The root query of a tree: `Revoked`, `Missing`, `Denied` or `Io`.
    fn query_root(&self, identity: &Identity) -> TreeResult<()>;
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum EntryKind {
    File,
    Dir,
}

/// One child of a directory, with the provider's exact name.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Entry {
    pub(crate) name: String,
    pub(crate) kind: EntryKind,
    pub(crate) len: u64,
    pub(crate) mtime_ms: Option<u64>,
}

pub(crate) type TreeResult<T> = Result<T, TreeErr>;

/// The read verbs of one granted tree.
pub(crate) trait TreeIo {
    /// A directory handle.
    type Dir: Clone;
    /// An open file for reading.
    type File;

    /// The root handle, after the persisted-grant check and the root query: `Revoked`
    /// or `Missing`.
    fn root(&self) -> TreeResult<Self::Dir>;
    /// The child directory with exactly this name, else `NotFound`.
    fn child_dir(&self, dir: &Self::Dir, name: &str) -> TreeResult<Self::Dir>;
    /// Every child with its exact name and size; the consumer filters.
    fn list(&self, dir: &Self::Dir) -> TreeResult<Vec<Entry>>;
    /// The child with exactly this name, else `NotFound`.
    fn stat(&self, dir: &Self::Dir, name: &str) -> TreeResult<Entry>;
    /// Opens a file for reading; a directory is `IsDir`.
    fn open_read(&self, dir: &Self::Dir, name: &str) -> TreeResult<Self::File>;
    /// Reads at `offset` like `pread`; 0 is the end of the file.
    fn read_at(&self, file: &Self::File, offset: u64, buf: &mut [u8]) -> TreeResult<usize>;
}
