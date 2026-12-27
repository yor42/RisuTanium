//! The `SyncSink` over a folder reached through the Storage Access Framework: the
//! provider's verbs on one granted tree (`AndroidTreeIo`). The folder layout, the names
//! and the bytes are those of the desktop sink.
//!
//! - An answer that cannot be proven is `io`, and nothing further is changed. Android's
//!   provider lists a folder it cannot read as empty, so an empty answer is believed only
//!   after a question that such a folder does not answer the same way. That narrows the
//!   doubt about an absence without ending it, and a sub folder that exists but cannot be
//!   opened still looks empty.
//! - There is no folder flush and no atomic no-replace publish: every publish says
//!   `Plain` and not flushed.
//! - The only files removed are this device's temps and key files, plus a file this sink
//!   itself has just created and could not finish.
//! - A call that timed out may still land later, so a file can appear after a reported
//!   failure.

// The first non-test caller is a later stage.
#![cfg_attr(not(test), allow(dead_code))]

use std::collections::BTreeSet;
use std::ffi::OsString;
use std::fmt;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

use super::sink::{
    classify, Capability, Deleted, EntryKind, Id26, Listing, ObjName, OwnDir, Published, RawEntry, SetAside, Shard2,
    SinkCode, SinkError, StrayRef, SyncSink, Tag8, MARKER_FILE, MARKER_PREFIX, READ_RANGE_CAP,
};
use crate::folder_fs::outstanding::Outstanding;
use crate::saf_tree::plugin::{AndroidTreeIo, Link, Transport};
use crate::saf_tree::tree_io::{TreeErr, TreeIo, WriteMode};
use crate::saf_tree::tree_write::SafWriteFile;
use crate::saf_tree::wire::DocRow;

/// An open temp file under `tmp/` and what has been written to it.
pub(crate) struct SafTemp {
    pub(super) file: SafWriteFile,
    leaf: String,
    /// Bytes the file is known to hold; a failed write does not move it.
    tracked: u64,
    poisoned: bool,
}

/// A temp file whose bytes are flushed.
pub(crate) struct SafSynced {
    file: SafWriteFile,
    leaf: String,
    len: u64,
}

pub(crate) struct SafSink {
    io: AndroidTreeIo,
    tag: Tag8,
    /// Folders that were seen to exist, by their components. Listing every shard again
    /// before each publish costs seconds on a large folder.
    seen: Mutex<BTreeSet<Vec<String>>>,
    /// The count of this sink's mutating calls. It is its own, never the process one: the
    /// page waits for that one before it settles an assistant's undo.
    #[cfg(test)]
    outstanding: Arc<Outstanding>,
}

/// Without the tree: a formatted sink must not carry a name or an id of the folder.
impl fmt::Debug for SafSink {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("SafSink")
    }
}

fn io_error() -> SinkError {
    SinkError(SinkCode::Io)
}

/// The answer for a failure that proves nothing about the folder's content.
fn unproven(error: TreeErr) -> SinkError {
    match error {
        TreeErr::Revoked | TreeErr::Missing => SinkError(SinkCode::RootMissing),
        _ => io_error(),
    }
}

const PUBLISHED: Published = Published { via: Capability::Plain, flushed: false };

/// The listing entry of a row. A file whose size the provider did not give is `io` when
/// `size_matters`: a 0 in its place would be taken as a fact by the checks and deletes that
/// compare sizes. A directory's size is never used.
fn raw_entry(row: &DocRow, size_matters: bool) -> Result<RawEntry, SinkError> {
    let (kind, size) = match (row.is_dir(), row.size) {
        (true, _) => (EntryKind::Dir, 0),
        (false, Some(size)) => (EntryKind::File, size),
        (false, None) if size_matters => return Err(io_error()),
        (false, None) => (EntryKind::File, 0),
    };
    Ok(RawEntry { name: OsString::from(&row.name), kind, size })
}

impl SafSink {
    /// The sink of the tree `tree_doc_id`. The grant must be held and the root must answer
    /// as a folder; nothing is written.
    pub(crate) fn open(
        transport: Arc<dyn Transport>,
        wait: Duration,
        authority: &str,
        tree_doc_id: &str,
        tag: Tag8,
    ) -> Result<SafSink, SinkError> {
        let outstanding = Outstanding::new();
        let link = Link::with_outstanding(transport, wait, Arc::clone(&outstanding));
        let io = AndroidTreeIo::new(link, authority, tree_doc_id);
        io.root().map_err(unproven)?;
        Ok(SafSink {
            io,
            tag,
            seen: Mutex::new(BTreeSet::new()),
            #[cfg(test)]
            outstanding,
        })
    }

    #[cfg(test)]
    pub(super) fn outstanding_count(&self) -> usize {
        self.outstanding.count()
    }

    fn seen(&self) -> MutexGuard<'_, BTreeSet<Vec<String>>> {
        self.seen.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    /// Forgets `dir` and every folder above it: any of them may be the one that is gone.
    fn forget(&self, dir: &OwnDir) {
        let parts = dir.components();
        let mut seen = self.seen();
        for len in 1..=parts.len() {
            seen.remove(&parts[..len]);
        }
    }

    /// The root's own row must be there and be a folder.
    fn root_answers(&self) -> Result<(), SinkError> {
        match self.io.query_by_id(&[]) {
            Ok(row) if row.is_dir() => Ok(()),
            Ok(_) => Err(io_error()),
            Err(error) => Err(unproven(error)),
        }
    }

    /// That no file is at `segments`: the query by id finds none, and the root still
    /// answers, so the folder is not simply gone.
    fn proven_absent(&self, segments: &[String]) -> Result<(), SinkError> {
        match self.io.query_by_id(segments) {
            Err(TreeErr::NotFound) => self.root_answers(),
            Ok(_) => Err(io_error()),
            Err(error) => Err(unproven(error)),
        }
    }

    /// Whether a root that lists nothing really holds nothing of a sync folder.
    fn confirm_empty_root(&self) -> Result<(), SinkError> {
        for name in [MARKER_FILE, "keys", "packs", "snapshots", "tmp"] {
            match self.io.query_by_id(&[name.to_owned()]) {
                Err(TreeErr::NotFound) => {}
                Ok(_) => return Err(io_error()),
                Err(error) => return Err(unproven(error)),
            }
        }
        self.root_answers()
    }

    /// The entries of a folder below the root that its parent has just listed.
    fn list_sub(&self, dir: &OwnDir) -> Result<Vec<RawEntry>, SinkError> {
        let segments = dir.components();
        let listing = self.io.list_strict(&segments).map_err(unproven)?;
        if listing.rows.is_empty() && !listing.skipped {
            let own = self.io.query_by_id(&segments).map_err(unproven)?;
            if !own.is_dir() {
                return Err(io_error());
            }
        }
        listing.rows.iter().map(|row| raw_entry(row, !row.name.starts_with('.'))).collect()
    }

    fn rows_of(&self, dir: &[String]) -> Result<Vec<DocRow>, SinkError> {
        Ok(self.io.list_strict(dir).map_err(unproven)?.rows)
    }

    /// Makes each missing component of `dir`. A file under its name, or a name that differs
    /// only in letter case, is `blocked-dir` and nothing is created.
    fn ensure_dir(&self, dir: &OwnDir) -> Result<(), SinkError> {
        let mut path: Vec<String> = Vec::new();
        for component in dir.components() {
            let parent = path.clone();
            path.push(component.clone());
            if self.seen().contains(&path) {
                continue;
            }
            self.ensure_step(&parent, &component)?;
            self.seen().insert(path.clone());
        }
        Ok(())
    }

    fn ensure_step(&self, parent: &[String], name: &str) -> Result<(), SinkError> {
        let rows = self.rows_of(parent)?;
        if let Some(row) = rows.iter().find(|row| row.name == name) {
            return if row.is_dir() { Ok(()) } else { Err(SinkError(SinkCode::BlockedDir)) };
        }
        if rows.iter().any(|row| row.name.eq_ignore_ascii_case(name)) {
            return Err(SinkError(SinkCode::BlockedDir));
        }
        if self.io.create_dir_exact(&parent.to_vec(), name).is_ok() {
            return Ok(());
        }
        // Another device may have made it, or the reply may have been lost.
        let made = self.rows_of(parent)?.iter().any(|row| row.name == name && row.is_dir());
        if made {
            Ok(())
        } else {
            Err(io_error())
        }
    }

    /// Whether `dir` lists a file `name` of exactly `len` bytes.
    fn lists_file(rows: &[DocRow], name: &str, len: u64) -> bool {
        rows.iter().any(|row| row.name == name && !row.is_dir() && row.size == Some(len))
    }

    /// One look after a rename without an answer: the new name is there with the temp's
    /// length and the old name is gone.
    fn renamed(&self, tmp: &[String], from: &str, to: &str, len: u64) -> bool {
        self.rows_of(tmp).is_ok_and(|rows| Self::lists_file(&rows, to, len) && !rows.iter().any(|row| row.name == from))
    }

    /// One look after a move without an answer: the target holds the name with the temp's
    /// length and `tmp/` no longer lists it.
    fn moved(&self, tmp: &[String], target: &[String], name: &str, len: u64) -> bool {
        self.rows_of(target).is_ok_and(|rows| Self::lists_file(&rows, name, len))
            && self.rows_of(tmp).is_ok_and(|rows| !rows.iter().any(|row| row.name == name))
    }

    /// Renames the temp to its final name inside `tmp/`, then moves it. A file that is
    /// left behind by a kill between the two is in `tmp/`, where it blocks nothing.
    fn publish_temp(&self, synced: SafSynced, to: &ObjName) -> Result<Published, SinkError> {
        let SafSynced { file, leaf, len } = synced;
        drop(file);
        let dir = to.dir();
        self.ensure_dir(&dir)?;
        let (tmp, target, name) = (OwnDir::Tmp.components(), dir.components(), to.file_name());
        match self.io.rename_exact(&tmp, &leaf, &name) {
            Ok(()) => {}
            Err(TreeErr::Unknown) if self.renamed(&tmp, &leaf, &name, len) => {}
            Err(error) => return Err(unproven(error)),
        }
        match self.io.move_into(&tmp, &name, &target) {
            Ok(()) => Ok(PUBLISHED),
            Err(TreeErr::Unknown) if self.moved(&tmp, &target, &name, len) => Ok(PUBLISHED),
            Err(TreeErr::Unknown) => Err(io_error()),
            // The move is proven not to have happened: the temp gets its name back, so this
            // device's cleanup removes it.
            Err(error) => {
                let _ = self.io.rename_exact(&tmp, &name, &leaf);
                Err(match error {
                    TreeErr::Exists => SinkError(SinkCode::Exists),
                    other => unproven(other),
                })
            }
        }
    }

    /// The answer for a create that made another name than the one asked for: `exists`
    /// only when the folder shows that name or a case variant.
    fn taken(&self, dir: &[String], name: &str) -> SinkError {
        match self.rows_of(dir) {
            Ok(rows) if rows.iter().any(|row| row.name.eq_ignore_ascii_case(name)) => SinkError(SinkCode::Exists),
            Ok(_) => io_error(),
            Err(error) => error,
        }
    }

    /// Creates `to` under its final name, then writes and flushes it. Android's create
    /// never replaces a file, while its move checks first and then renames over.
    fn create_final(&self, to: &ObjName, bytes: &[u8]) -> Result<Published, SinkError> {
        let dir = to.dir();
        self.ensure_dir(&dir)?;
        let (parts, name) = (dir.components(), to.file_name());
        let file = match self.io.create_exact_in(&parts, &name, WriteMode::InPlace) {
            Ok(file) => file,
            Err(TreeErr::Exists) => return Err(self.taken(&parts, &name)),
            Err(error) => return Err(unproven(error)),
        };
        let written = self.io.write_all(&file, bytes).and_then(|()| self.io.sync(&file));
        drop(file);
        if written.is_err() {
            // This call made the file, so it goes whatever its size.
            let _ = self.io.delete_file(&parts, &name, None);
            return Err(io_error());
        }
        Ok(PUBLISHED)
    }
}

impl SyncSink for SafSink {
    type Temp = SafTemp;
    type Synced = SafSynced;

    fn list(&self) -> Result<Listing, SinkError> {
        let root = self.io.list_strict(&[]).map_err(unproven)?;
        if root.rows.is_empty() && !root.skipped {
            self.confirm_empty_root()?;
        }
        let top = root
            .rows
            .iter()
            .map(|row| raw_entry(row, row.name.starts_with(MARKER_PREFIX)))
            .collect::<Result<Vec<_>, _>>()?;
        let mut dirs: Vec<(OwnDir, Vec<RawEntry>)> = Vec::new();
        for (name, dir) in [("keys", OwnDir::Keys), ("packs", OwnDir::Packs), ("snapshots", OwnDir::Snapshots), ("tmp", OwnDir::Tmp)] {
            if !top.iter().any(|e| e.kind == EntryKind::Dir && e.name == name) {
                continue;
            }
            let entries = self.list_sub(&dir)?;
            dirs.push((dir, entries));
        }
        let shards: Vec<Shard2> = dirs
            .iter()
            .filter(|(dir, _)| *dir == OwnDir::Packs)
            .flat_map(|(_, entries)| entries.iter())
            .filter(|e| e.kind == EntryKind::Dir)
            .filter_map(|e| e.name.to_str().and_then(Shard2::parse))
            .collect();
        for shard in shards {
            let dir = OwnDir::Shard(shard);
            let entries = self.list_sub(&dir)?;
            dirs.push((dir, entries));
        }
        Ok(classify(&top, &dirs))
    }

    fn create_temp(&self) -> Result<SafTemp, SinkError> {
        self.ensure_dir(&OwnDir::Tmp)?;
        let tmp = OwnDir::Tmp.components();
        let mut failed = SinkError(SinkCode::Exists);
        for _ in 0..3 {
            let leaf = ObjName::Temp(self.tag.clone(), Id26::random()?).file_name();
            match self.io.create_exact_in(&tmp, &leaf, WriteMode::InPlace) {
                Ok(file) => return Ok(SafTemp { file, leaf, tracked: 0, poisoned: false }),
                Err(TreeErr::Exists) => {}
                Err(error) => {
                    failed = unproven(error);
                    break;
                }
            }
        }
        self.forget(&OwnDir::Tmp);
        Err(failed)
    }

    fn append(&self, temp: &mut SafTemp, bytes: &[u8]) -> Result<u64, SinkError> {
        if temp.poisoned {
            return Err(io_error());
        }
        let offset = temp.tracked;
        if self.io.write_all(&temp.file, bytes).is_err() {
            temp.poisoned = true;
            return Err(io_error());
        }
        temp.tracked += bytes.len() as u64;
        Ok(offset)
    }

    fn truncate(&self, temp: &mut SafTemp, len: u64) -> Result<(), SinkError> {
        if len > temp.tracked {
            return Err(io_error());
        }
        if self.io.cut(&temp.file, len).is_err() {
            // Neither the length nor the write position is known.
            temp.poisoned = true;
            return Err(io_error());
        }
        temp.tracked = len;
        temp.poisoned = false;
        Ok(())
    }

    fn sync_all(&self, temp: SafTemp) -> Result<SafSynced, SinkError> {
        if temp.poisoned {
            return Err(io_error());
        }
        self.io.sync(&temp.file).map_err(|_| io_error())?;
        Ok(SafSynced { file: temp.file, leaf: temp.leaf, len: temp.tracked })
    }

    fn publish(&self, synced: SafSynced, to: &ObjName) -> Result<Published, SinkError> {
        let published = self.publish_temp(synced, to);
        if published.is_err() {
            self.forget(&to.dir());
            self.forget(&OwnDir::Tmp);
        }
        published
    }

    fn create_exclusive(&self, to: &ObjName, bytes: &[u8]) -> Result<Published, SinkError> {
        let published = self.create_final(to, bytes);
        if published.is_err() {
            self.forget(&to.dir());
        }
        published
    }

    fn read_range(&self, name: &ObjName, off: u64, len: u64) -> Result<Vec<u8>, SinkError> {
        let segments = name.components();
        let file = match self.io.open_read_by_id(&segments) {
            Ok(file) => file,
            // A failed open says little: the query by id tells a folder from an absent file.
            Err(error @ (TreeErr::NotFound | TreeErr::Io)) => {
                return Err(match self.io.query_by_id(&segments) {
                    Ok(row) if row.is_dir() => SinkError(SinkCode::NotFile),
                    Ok(_) => io_error(),
                    Err(TreeErr::NotFound) if error == TreeErr::NotFound => match self.root_answers() {
                        Ok(()) => SinkError(SinkCode::NotFound),
                        Err(root) => root,
                    },
                    Err(other) => unproven(other),
                });
            }
            Err(error) => return Err(unproven(error)),
        };
        let meta = file.metadata().map_err(|_| io_error())?;
        if !meta.is_file() {
            return Err(SinkError(SinkCode::NotFile));
        }
        if len > READ_RANGE_CAP {
            return Err(SinkError(SinkCode::TooLarge));
        }
        if off.checked_add(len).map_or(true, |end| end > meta.len()) {
            return Err(SinkError(SinkCode::PastEof));
        }
        let mut buf = vec![0u8; len as usize];
        let mut done = 0;
        while done < buf.len() {
            let read = self.io.read_at(&file, off + done as u64, &mut buf[done..]).map_err(|_| io_error())?;
            // The file is shorter than it was a moment ago.
            if read == 0 {
                return Err(io_error());
            }
            done += read;
        }
        Ok(buf)
    }

    /// Only this device's temps and key files; anything else is refused before the
    /// provider is asked (old packs, old syncs and others' leftovers are the PCs' to
    /// remove).
    fn delete_if_size(&self, name: &ObjName, size: u64) -> Result<Deleted, SinkError> {
        match name {
            ObjName::Temp(tag, _) if *tag == self.tag => {}
            ObjName::Slot(_) => {}
            _ => return Err(io_error()),
        }
        let (dir, leaf, segments) = (name.dir().components(), name.file_name(), name.components());
        let rows = match self.io.list_strict(&dir) {
            Ok(listing) => listing.rows,
            Err(TreeErr::NotFound) => Vec::new(),
            Err(error) => return Err(unproven(error)),
        };
        let Some(row) = rows.iter().find(|row| row.name == leaf) else {
            return self.proven_absent(&segments).map(|()| Deleted::Absent);
        };
        if row.is_dir() {
            return Err(SinkError(SinkCode::NotFile));
        }
        // The delete below compares the sizes, and reads a missing one as 0.
        if row.size.is_none() {
            return Err(io_error());
        }
        match self.io.delete_file(&dir, &leaf, Some(size)) {
            Ok(()) => Ok(Deleted::Deleted),
            Err(TreeErr::Changed) => Ok(Deleted::SizeChanged),
            Err(TreeErr::NotFound) => self.proven_absent(&segments).map(|()| Deleted::Absent),
            Err(TreeErr::IsDir) => Err(SinkError(SinkCode::NotFile)),
            Err(error) => Err(unproven(error)),
        }
    }

    fn delete_stray_if_size(&self, _stray: &StrayRef, _size: u64) -> Result<Deleted, SinkError> {
        Err(io_error())
    }

    fn set_aside(&self, _name: &ObjName, _size: u64) -> Result<SetAside, SinkError> {
        Err(io_error())
    }

    /// The provider has no folder flush. Every publish says `flushed: false` instead.
    fn sync_dir(&self, _dir: &OwnDir) -> Result<(), SinkError> {
        Ok(())
    }

    fn free_bytes(&self) -> Option<u64> {
        None
    }

    fn capability(&self) -> Capability {
        Capability::Plain
    }

    fn leaves_old_files_to_pcs(&self) -> bool {
        true
    }
}
