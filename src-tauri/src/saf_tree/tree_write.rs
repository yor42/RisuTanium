//! The write verbs of one granted tree over the transport, with no Tauri type, and the one
//! rule that settles a mutating call that did not succeed.
//!
//! Every target is rebuilt from a grammar-valid leaf by `uri::document_uri`; an id the
//! provider returned is only compared with the id the leaf spells and never used to reach a
//! document. No answer here depends on Rust reproducing the volume's name equality: a
//! create compares the returned leaf byte for byte, and the other verbs ask whether their
//! own source is still listed under its exact name.
//!
//! `settle_mutation` is the uniform failure rule. A lost or malformed reply, and any
//! failure after the provider call was issued, answers `Unknown` unless a state check
//! read after the call proves nothing changed. A create and a `wt` open have no state check:
//! once issued, any failure may have created or truncated.

use std::fs::File;
use std::io::{Seek, SeekFrom, Write};

use super::plugin::{adopt_fd, child, AndroidTreeIo};
use super::tree_io::{KotlinKind, TreeErr, TreeIo, TreeResult, WriteMode};
use super::wire::{self, CallError, Changed};
use crate::folder_fs::grammar::valid_segment;

/// `set_len` is exact on a `rw` descriptor: measured on the Note 9 (P-2).
pub(crate) const SAF_SET_LEN: bool = true;
/// `fstatvfs` on a held descriptor answers on a SAF file (P-3, to be confirmed on a device).
pub(crate) const SAF_FREE_BYTES: bool = true;

/// `DocumentsContract.Document.FLAG_SUPPORTS_MOVE`.
const FLAG_SUPPORTS_MOVE: i32 = 256;

/// A file open for writing: the adopted descriptor and the mode it was opened in.
pub(crate) struct SafWriteFile {
    file: File,
    mode: WriteMode,
}

impl SafWriteFile {
    pub(crate) fn from_file(file: File, mode: WriteMode) -> SafWriteFile {
        SafWriteFile { file, mode }
    }

    pub(crate) fn write_all(&self, bytes: &[u8]) -> TreeResult<()> {
        (&self.file).write_all(bytes).map_err(|_| TreeErr::Io)
    }

    pub(crate) fn sync(&self) -> TreeResult<()> {
        self.file.sync_all().map_err(|_| TreeErr::Io)
    }

    /// Exact or `Unsupported`: only an in-place handle on a tree that can, and the length
    /// read back must be the length asked for.
    pub(crate) fn set_len(&self, tree_can: bool, len: u64) -> TreeResult<()> {
        if self.mode != WriteMode::InPlace || !tree_can {
            return Err(TreeErr::Unsupported);
        }
        self.file.set_len(len).map_err(|_| TreeErr::Io)?;
        match self.file.metadata() {
            Ok(meta) if meta.len() == len => Ok(()),
            _ => Err(TreeErr::Io),
        }
    }

    /// `set_len`, then the write position goes to the new end, so the next write lands at
    /// `len` and leaves no hole. It proves the length, not that anything is on the disk.
    /// After an error neither the length nor the position is known.
    fn cut(&self, tree_can: bool, len: u64) -> TreeResult<()> {
        self.set_len(tree_can, len)?;
        (&self.file).seek(SeekFrom::Start(len)).map_err(|_| TreeErr::Io)?;
        Ok(())
    }

    /// The length `fstat` reports on the write descriptor.
    #[cfg(feature = "measure")]
    pub(crate) fn fstat_len(&self) -> Option<u64> {
        self.file.metadata().ok().map(|meta| meta.len())
    }

    /// A `pread` on the write descriptor; `None` where the descriptor cannot be read.
    #[cfg(feature = "measure")]
    pub(crate) fn pread(&self, offset: u64, buf: &mut [u8]) -> Option<usize> {
        #[cfg(unix)]
        {
            use std::os::unix::fs::FileExt;
            self.file.read_at(buf, offset).ok()
        }
        #[cfg(not(unix))]
        {
            let _ = (offset, buf);
            None
        }
    }

    /// Free bytes of the file system the descriptor lives on.
    pub(crate) fn free_bytes(&self) -> Option<u64> {
        #[cfg(unix)]
        {
            use std::os::fd::AsRawFd;
            let mut stat: libc::statvfs = unsafe { std::mem::zeroed() };
            // SAFETY: the descriptor is open for as long as `self`, and `stat` is writable.
            let rc = unsafe { libc::fstatvfs(self.file.as_raw_fd(), &mut stat) };
            if rc != 0 {
                return None;
            }
            // The field types differ by target, so every field is widened first.
            Some(crate::free_space::free_bytes(stat.f_frsize as u64, stat.f_bsize as u64, stat.f_bavail as u64))
        }
        #[cfg(not(unix))]
        {
            None
        }
    }
}

type Check<'a> = &'a dyn Fn() -> TreeResult<bool>;

impl AndroidTreeIo {
    /// Cuts `file` to `len` bytes and continues there (`SafWriteFile::cut`); `Unsupported`
    /// unless the handle is `InPlace` and the tree can set a length.
    pub(crate) fn cut(&self, file: &SafWriteFile, len: u64) -> TreeResult<()> {
        file.cut(self.caps.set_len, len)
    }

    /// The answer for a mutating call that gave no usable reply. `unchanged` reads the
    /// state after the call: `Ok(true)` means nothing changed. `None` means no check can
    /// prove it, and the answer is `Unknown`.
    fn settle_mutation(&self, error: CallError, unchanged: Option<Check<'_>>) -> TreeErr {
        match error {
            CallError::Timeout | CallError::Malformed => TreeErr::Unknown,
            CallError::Kotlin(KotlinKind::Security) => self.fail(error),
            CallError::Kotlin(KotlinKind::Refused) => TreeErr::NotFound,
            CallError::Kotlin(KotlinKind::IsDirectory) => TreeErr::IsDir,
            CallError::Kotlin(_) => match unchanged {
                Some(check) => match check() {
                    Ok(true) => TreeErr::Io,
                    Ok(false) | Err(_) => TreeErr::Unknown,
                },
                None => TreeErr::Unknown,
            },
        }
    }

    /// The document id of the directory `dir`.
    fn parent_id(&self, dir: &[String]) -> String {
        let mut id = self.identity.1.clone();
        for segment in dir {
            id.push('/');
            id.push_str(segment);
        }
        id
    }

    /// The leaf of a returned id, only when the id is `<dir's id>/<leaf>` with a grammar-valid
    /// leaf; anything else cannot be reasoned about.
    fn leaf_of(&self, dir: &[String], id: &str) -> Option<String> {
        let leaf = id.strip_prefix(self.parent_id(dir).as_str())?.strip_prefix('/')?;
        (!leaf.contains('/') && valid_segment(leaf)).then(|| leaf.to_owned())
    }

    /// Whether `dir` lists an entry named exactly `name`; with `files_only`, of kind File.
    fn holds(&self, dir: &Vec<String>, name: &str, files_only: bool) -> TreeResult<bool> {
        Ok(TreeIo::list(self, dir)?
            .iter()
            .any(|entry| entry.name == name && (!files_only || entry.kind == super::tree_io::EntryKind::File)))
    }

    fn open_call(&self, doc: &str, mode: WriteMode) -> Result<SafWriteFile, CallError> {
        self.link.call_mut(wire::VERB_OPEN_WRITE, wire::args_open_write(doc, mode.as_str()), move |reply| {
            Ok(SafWriteFile::from_file(adopt_fd(wire::decode_fd(&reply)?)?, mode))
        })
    }

    fn rename_call(&self, doc: &str, name: &str) -> Result<Changed, CallError> {
        self.link.call_mut(wire::VERB_RENAME, wire::args_rename(doc, name), |reply| wire::decode_changed(&reply))
    }

    fn move_call(&self, doc: &str, from_parent: &str, to_parent: &str) -> Result<Changed, CallError> {
        self.link.call_mut(wire::VERB_MOVE, wire::args_move(doc, from_parent, to_parent), |reply| wire::decode_changed(&reply))
    }

    /// Creates the directory `name` in `dir`. The provider's answer is compared with the
    /// name asked for: another valid leaf is a stray directory, answered `Exists` and left
    /// alone (a directory is never deleted here); an answer that cannot be reasoned about
    /// is `Unknown`.
    pub(super) fn write_create_dir(&self, dir: &Vec<String>, name: &str) -> TreeResult<()> {
        self.uris(&child(dir, name))?;
        let (_, parent_doc) = self.uris(dir)?;
        let reply = self
            .link
            .call_mut(wire::VERB_CREATE_DIR, wire::args_create_dir(&parent_doc, name), |reply| wire::decode_changed(&reply));
        let id = match reply {
            Err(error) => return Err(self.settle_mutation(error, None)),
            Ok(Changed::Unrepresentable) => return Err(TreeErr::Unknown),
            Ok(Changed::Id(id)) => id,
        };
        match self.leaf_of(dir, &id) {
            Some(leaf) if leaf == name => Ok(()),
            Some(_) => Err(TreeErr::Exists),
            None => Err(TreeErr::Unknown),
        }
    }

    pub(super) fn write_create_exact(&self, dir: &Vec<String>, name: &str) -> TreeResult<SafWriteFile> {
        self.create_exact_in(dir, name, WriteMode::Replace)
    }

    /// `TreeIo::create_exact` with the mode the new, empty file is opened in; only
    /// `InPlace` can be cut.
    ///
    /// - `Ok` means that the provider made a document with exactly this name.
    /// - `Exists` means that it made one under another name, which was removed. A taken
    ///   name does that, and so does a provider that adds an extension, so it does not
    ///   prove that a document with this name exists.
    /// - `Unknown` means that the document may or may not have been made: a lost, malformed
    ///   or textless reply is one such case, whatever a later listing shows.
    pub(crate) fn create_exact_in(&self, dir: &Vec<String>, name: &str, mode: WriteMode) -> TreeResult<SafWriteFile> {
        let (_, doc) = self.uris(&child(dir, name))?;
        let (_, parent_doc) = self.uris(dir)?;
        let reply = self
            .link
            .call_mut(wire::VERB_CREATE_FILE, wire::args_create_file(&parent_doc, name), |reply| wire::decode_changed(&reply));
        let id = match reply {
            Err(error) => return Err(self.settle_mutation(error, None)),
            Ok(Changed::Unrepresentable) => return Err(TreeErr::Unknown),
            Ok(Changed::Id(id)) => id,
        };
        let Some(leaf) = self.leaf_of(dir, &id) else {
            return Err(TreeErr::Unknown);
        };
        if leaf != name {
            // The provider made another document: a stray, whatever the reason. It is
            // removed through its own exact name, never the requested one.
            return Err(match self.write_delete(dir, &leaf, Some(0)) {
                Ok(()) => TreeErr::Exists,
                Err(_) => TreeErr::Unknown,
            });
        }
        match self.open_call(&doc, mode) {
            Ok(file) => Ok(file),
            Err(CallError::Timeout | CallError::Malformed) => Err(TreeErr::Unknown),
            // The document is the empty one this call made: removing it again leaves nothing.
            Err(CallError::Kotlin(_)) => Err(match self.write_delete(dir, name, Some(0)) {
                Ok(()) => TreeErr::Io,
                Err(_) => TreeErr::Unknown,
            }),
        }
    }

    pub(super) fn write_open(&self, dir: &Vec<String>, name: &str, mode: WriteMode) -> TreeResult<SafWriteFile> {
        let path = child(dir, name);
        if self.row_of(&path)?.is_dir() {
            return Err(TreeErr::IsDir);
        }
        let (_, doc) = self.uris(&path)?;
        self.open_call(&doc, mode).map_err(|error| match mode {
            WriteMode::Replace => self.settle_mutation(error, None),
            // Neither mode truncates, so a failure never needs a state check.
            WriteMode::Append | WriteMode::InPlace => match error {
                CallError::Kotlin(KotlinKind::Security) => self.fail(error),
                CallError::Kotlin(KotlinKind::Refused) => TreeErr::NotFound,
                _ => TreeErr::Io,
            },
        })
    }

    pub(super) fn write_rename(&self, dir: &Vec<String>, from: &str, to: &str) -> TreeResult<()> {
        if from == to {
            return Err(TreeErr::Exists);
        }
        self.uris(&child(dir, to))?;
        let from_path = child(dir, from);
        if self.row_of(&from_path)?.is_dir() {
            return Err(TreeErr::IsDir);
        }
        let (_, doc) = self.uris(&from_path)?;
        let still_listed = || self.holds(dir, from, true);
        let id = match self.rename_call(&doc, to) {
            Err(error) => return Err(self.settle_mutation(error, Some(&still_listed))),
            Ok(Changed::Unrepresentable) => return Err(TreeErr::Unknown),
            Ok(Changed::Id(id)) => id,
        };
        let Some(leaf) = self.leaf_of(dir, &id) else {
            return Err(TreeErr::Unknown);
        };
        if leaf == to {
            return Ok(());
        }
        if leaf == from {
            // The provider says the document kept its name: confirm before claiming it.
            return Err(match still_listed() {
                Ok(true) => TreeErr::Io,
                _ => TreeErr::Unknown,
            });
        }
        // A suffixed variant: put the document back under its own name.
        let Ok((_, variant_doc)) = self.uris(&child(dir, &leaf)) else {
            return Err(TreeErr::Unknown);
        };
        match self.rename_call(&variant_doc, from) {
            Ok(Changed::Id(back)) if self.leaf_of(dir, &back).as_deref() == Some(from) => Err(TreeErr::Exists),
            _ => Err(TreeErr::Unknown),
        }
    }

    pub(super) fn write_move(&self, from_dir: &Vec<String>, name: &str, to_dir: &Vec<String>) -> TreeResult<()> {
        let source = child(from_dir, name);
        let row = self.row_of(&source)?;
        if row.is_dir() {
            return Err(TreeErr::IsDir);
        }
        if row.flags & FLAG_SUPPORTS_MOVE == 0 {
            return Err(TreeErr::Unsupported);
        }
        if self.holds(to_dir, name, false)? {
            return Err(TreeErr::Exists);
        }
        let (_, doc) = self.uris(&source)?;
        let (_, from_parent) = self.uris(from_dir)?;
        let (_, to_parent) = self.uris(to_dir)?;
        // Nothing changed only when the source is still listed and the target still lacks
        // the name: a copy that then failed shows in the target.
        let unchanged = || Ok(self.holds(from_dir, name, true)? && !self.holds(to_dir, name, false)?);
        let id = match self.move_call(&doc, &from_parent, &to_parent) {
            Err(error) => return Err(self.settle_mutation(error, Some(&unchanged))),
            Ok(Changed::Unrepresentable) => return Err(TreeErr::Unknown),
            Ok(Changed::Id(id)) => id,
        };
        let Some(leaf) = self.leaf_of(to_dir, &id) else {
            return Err(TreeErr::Unknown);
        };
        if leaf == name {
            return Ok(());
        }
        // The provider suffixed the moved document: move it back and restore its name.
        let Ok((_, variant_doc)) = self.uris(&child(to_dir, &leaf)) else {
            return Err(TreeErr::Unknown);
        };
        match self.move_call(&variant_doc, &to_parent, &from_parent) {
            Ok(Changed::Id(back)) if self.leaf_of(from_dir, &back).as_deref() == Some(leaf.as_str()) => {}
            _ => return Err(TreeErr::Unknown),
        }
        let Ok((_, back_doc)) = self.uris(&child(from_dir, &leaf)) else {
            return Err(TreeErr::Unknown);
        };
        match self.rename_call(&back_doc, name) {
            Ok(Changed::Id(restored)) if self.leaf_of(from_dir, &restored).as_deref() == Some(name) => Err(TreeErr::Exists),
            _ => Err(TreeErr::Unknown),
        }
    }

    pub(super) fn write_delete(&self, dir: &Vec<String>, name: &str, expect_len: Option<u64>) -> TreeResult<()> {
        let path = child(dir, name);
        let row = self.row_of(&path)?;
        if row.is_dir() {
            return Err(TreeErr::IsDir);
        }
        if expect_len.is_some_and(|len| row.to_entry().len != len) {
            return Err(TreeErr::Changed);
        }
        let (_, doc) = self.uris(&path)?;
        let still_listed = || self.holds(dir, name, true);
        self.link
            .call_mut(wire::VERB_DELETE_FILE, wire::args_delete_file(&doc), |reply| wire::decode_empty(&reply))
            .map_err(|error| self.settle_mutation(error, Some(&still_listed)))
    }
}
