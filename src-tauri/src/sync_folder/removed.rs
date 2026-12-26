//! What this PC deleted or moved in the sync folder (#410): one JSON line per file in
//! `sync-base-<folderId>-removed.log` beside the base record. At `LOG_LIMIT` the file becomes
//! `.log.1`, replacing the last one.
//!
//! The list is a note and never a condition: a line that cannot be written is left out, no later
//! line of the same call is tried, and the deletes and moves go on as if it had been written. A
//! line holds a file name without a path, and no name at all for a stray, which a user may have
//! named.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use serde::Serialize;

use super::base::BASE_PREFIX;
use crate::durable_write::FileOps;

/// The size at which the list rolls over.
pub(super) const LOG_LIMIT: u64 = 1 << 20;

pub(super) const BY_SWEEP: &str = "sweep";
pub(super) const BY_CLEAN: &str = "clean";

#[derive(Serialize)]
struct Line<'a> {
    at: u64,
    by: &'a str,
    act: &'a str,
    kind: &'a str,
    name: Option<&'a str>,
    size: u64,
}

/// The list as one call writes it.
pub(super) struct Removed<'a, O: FileOps> {
    ops: &'a O,
    path: PathBuf,
    by: &'static str,
    at: u64,
    failed: bool,
}

impl<'a, O: FileOps> Removed<'a, O> {
    pub(super) fn new(ops: &'a O, dir: &Path, folder: &str, by: &'static str, at: u64) -> Removed<'a, O> {
        let path = dir.join(format!("{BASE_PREFIX}{folder}-removed.log"));
        Removed { ops, path, by, at, failed: false }
    }

    /// Whether every line so far was written.
    pub(super) fn logged(&self) -> bool {
        !self.failed
    }

    pub(super) fn note(&mut self, act: &str, kind: &str, name: Option<&str>, size: u64) {
        if self.failed {
            return;
        }
        let line = Line { at: self.at, by: self.by, act, kind, name, size };
        self.failed = self.append(&line).is_err();
    }

    fn append(&self, line: &Line<'_>) -> io::Result<()> {
        let mut bytes = serde_json::to_vec(line)?;
        bytes.push(b'\n');
        let mut len = match fs::metadata(&self.path) {
            Ok(meta) => meta.len(),
            Err(e) if e.kind() == io::ErrorKind::NotFound => {
                self.ops.create_empty(&self.path)?;
                0
            }
            Err(e) => return Err(e),
        };
        if len > 0 && len + bytes.len() as u64 > LOG_LIMIT {
            let mut older = self.path.clone().into_os_string();
            older.push(".1");
            self.ops.rename(&self.path, Path::new(&older))?;
            self.ops.create_empty(&self.path)?;
            len = 0;
        }
        self.ops.append(&self.path, len, &bytes)
    }
}
