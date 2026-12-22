//! The seam between the tree authority and the Android plugin: the verbs a consumer
//! calls on a granted tree (read and write), the entries they return and the error map.
//!
//! A `TreeIo` is bound to one tree. Every verb checks nothing about policy: the caller
//! has already decided that the tree may be used, and the implementation answers only
//! what the provider said.
//!
//! `Picker` and `Grants` are the grant half of the seam: the picker, the persisted-grant
//! list and its take and release. Only the authority calls them.

use crate::folder_fs::Code;

/// Why a verb did not succeed. The consumer maps it to `folder_fs::Code`. `Exists`,
/// `Changed`, `Unsupported` and `Unknown` are answered by the write verbs.
#[allow(dead_code)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum TreeErr {
    NotFound,
    /// The name is taken (a create, rename or move would have collided).
    Exists,
    /// The document is not the one the caller expected (a length mismatch on delete).
    Changed,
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
    /// Kotlin refused the call before any provider call (a malformed argument).
    Refused,
    /// Kotlin refused to delete a directory, before any provider call.
    IsDirectory,
    /// The provider call was issued and its outcome is not known (any failure after it, a
    /// null result, a `false`).
    Uncertain,
}

/// A Kotlin error as Rust sees it. `grant_still_held` is the answer of the persisted
/// grant list read after the failure: a `SecurityException` with the grant gone is a
/// revoked tree, with the grant present it is a provider refusal.
pub(crate) fn map_kotlin_error(kind: KotlinKind, grant_still_held: bool) -> TreeErr {
    match kind {
        KotlinKind::Security if grant_still_held => TreeErr::Denied,
        KotlinKind::Security => TreeErr::Revoked,
        KotlinKind::IllegalArgument | KotlinKind::FileNotFound => TreeErr::NotFound,
        KotlinKind::IllegalState | KotlinKind::Io | KotlinKind::Uncertain => TreeErr::Io,
        KotlinKind::Refused => TreeErr::NotFound,
        KotlinKind::IsDirectory => TreeErr::IsDir,
    }
}

/// The consumer's code for a `TreeErr`. The one map from the seam's errors to the wire for
/// the read side. No write verb result reaches it: a write answer goes through the verb
/// wrapper of `folder_write`, where `Unknown` is an unknown outcome and never a code.
pub(crate) fn tree_err_code(error: TreeErr) -> Code {
    match error {
        TreeErr::Revoked => Code::RootRevoked,
        TreeErr::Missing => Code::RootMissing,
        TreeErr::Denied => Code::Unverifiable,
        TreeErr::NotFound => Code::NotFound,
        TreeErr::Exists | TreeErr::Changed => Code::Changed,
        TreeErr::Unsupported => Code::UnsupportedFs,
        // A read that failed in an unknown way is an I/O failure.
        TreeErr::Unknown | TreeErr::Io => Code::Io,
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

/// How a file is opened for writing. There is no plain `"w"`: its truncation is not
/// guaranteed across providers, so a replace is always the explicit `"wt"`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum WriteMode {
    /// `"wt"`: truncate, then write.
    Replace,
    /// `"wa"`: every write lands at the end; nothing is truncated.
    Append,
    /// `"rw"`: write in place; nothing is truncated.
    InPlace,
}

impl WriteMode {
    /// The mode string Kotlin's `openFileDescriptor` takes.
    pub(crate) fn as_str(self) -> &'static str {
        match self {
            WriteMode::Replace => "wt",
            WriteMode::Append => "wa",
            WriteMode::InPlace => "rw",
        }
    }
}

/// How a finished file can be published under its final name. SAF has no such verb; the
/// other variants are for trees that do.
#[allow(dead_code)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Publish {
    /// No atomic publish exists on this tree.
    None,
    NoReplace,
    Link,
    Plain,
}

/// What a tree can do beyond the always-present verbs.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct Caps {
    pub(crate) publish: Publish,
    pub(crate) sync_dir: bool,
    pub(crate) set_len: bool,
    pub(crate) read_at: bool,
    pub(crate) free_bytes: bool,
}

/// The verbs of one granted tree.
pub(crate) trait TreeIo {
    /// A directory handle.
    type Dir: Clone;
    /// An open file for reading.
    type File;
    /// An open file for writing.
    type WFile;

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

    /// What this tree supports.
    fn caps(&self) -> Caps;
    /// Creates a file named exactly `name`, empty, and opens it for writing. A name that
    /// is taken is `Exists` and leaves nothing behind; a final state that is not known is
    /// `Unknown`.
    fn create_exact(&self, dir: &Self::Dir, name: &str) -> TreeResult<Self::WFile>;
    /// Creates a directory named exactly `name` in `dir`. A name the provider turned into
    /// another one (a stray directory) is `Exists` and is never removed; an answer that
    /// cannot be reasoned about is `Unknown`.
    fn create_dir_exact(&self, dir: &Self::Dir, name: &str) -> TreeResult<()>;
    /// Opens an existing file for writing; a directory is `IsDir`.
    fn open_write(&self, dir: &Self::Dir, name: &str, mode: WriteMode) -> TreeResult<Self::WFile>;
    fn open_append(&self, dir: &Self::Dir, name: &str) -> TreeResult<Self::WFile> {
        self.open_write(dir, name, WriteMode::Append)
    }
    fn open_replace(&self, dir: &Self::Dir, name: &str) -> TreeResult<Self::WFile> {
        self.open_write(dir, name, WriteMode::Replace)
    }
    fn open_in_place(&self, dir: &Self::Dir, name: &str) -> TreeResult<Self::WFile> {
        self.open_write(dir, name, WriteMode::InPlace)
    }
    fn write_all(&self, file: &Self::WFile, bytes: &[u8]) -> TreeResult<()>;
    fn sync(&self, file: &Self::WFile) -> TreeResult<()>;
    /// Sets the exact length; `Unsupported` unless the handle is `InPlace` and the tree can.
    fn set_len(&self, file: &Self::WFile, len: u64) -> TreeResult<()>;
    /// A directory sync; a tree without one answers `Ok` and does nothing.
    fn sync_dir(&self, dir: &Self::Dir) -> TreeResult<()>;
    /// Renames to exactly `to`; a taken name is `Exists` and leaves nothing behind.
    fn rename_exact(&self, dir: &Self::Dir, from: &str, to: &str) -> TreeResult<()>;
    /// Moves a file into another directory under the same name.
    fn move_into(&self, from_dir: &Self::Dir, name: &str, to_dir: &Self::Dir) -> TreeResult<()>;
    /// Deletes a file, never a directory. With `expect_len` a file of another length is
    /// `Changed` and stays.
    fn delete_file(&self, dir: &Self::Dir, name: &str, expect_len: Option<u64>) -> TreeResult<()>;
    /// Free bytes of the tree without an open file, when known.
    fn free_bytes(&self) -> Option<u64>;
    /// Free bytes of the file system `file` lives on, when known.
    fn free_bytes_at(&self, _file: &Self::WFile) -> Option<u64> {
        None
    }
    /// The length an `fstat` on the write descriptor reports, when the tree can say (P-8).
    #[cfg(feature = "measure")]
    fn fstat_len(&self, _file: &Self::WFile) -> Option<u64> {
        None
    }
    /// A `pread` on the write descriptor, when the tree can say (P-8).
    #[cfg(feature = "measure")]
    fn pread_write_fd(&self, _file: &Self::WFile, _offset: u64, _buf: &mut [u8]) -> Option<usize> {
        None
    }
}
