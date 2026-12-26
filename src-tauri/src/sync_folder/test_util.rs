//! Shared fixtures of the sync-folder tests: a real scratch directory, a fake file
//! system with the environment directories, a read-fault `FileOps` and the rig that
//! builds a `SyncCtx` over them. Synthetic data only.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde_json::{json, Value};

use super::pick::{PickReply, StatusReply, SyncCtx};
use super::record::{record_file_path, SyncState};
use super::SyncCode;
use crate::durable_write::{FileOps, RealOps};
use crate::folder_fs::fake::{logical, Fake, FinalMode};
use crate::folder_fs::grants::{new_state as new_grants, GrantsLock};
use crate::folder_fs::roots::{new_state, roots_file_path, EnvInput, Policy, RawEnv, RootsLock};

pub(super) const AT: u64 = 1_700_000_000_000;

/// The bucket list of `full_root_body`: one oid repeated. The vector file stores it as a marker.
pub(super) fn filler_list(len: usize) -> Vec<String> {
    vec!["0".repeat(52); len]
}

/// A root body with every member the page's `classifyRoot` asks for. It is `ok` to it, and to
/// `check_root_body`, when `manifest` is an oid text and the parent agrees with the lineage.
pub(super) fn full_root_body(
    snap: &str,
    folder: &str,
    parent: Option<&str>,
    lineage: &[&str],
    supersedes: &[&str],
    manifest: &str,
) -> Value {
    let oid = "0".repeat(52);
    json!({
        "rts": 1,
        "snapId": snap,
        "folderId": folder,
        "parent": parent,
        "lineage": lineage,
        "supersedes": supersedes,
        "device": { "label": "PC", "platform": "linux", "tag": "0123abcd" },
        "writer": "test",
        "createdAt": 1,
        "committedAt": 1,
        "state": oid,
        "manifest": { "oid": manifest, "req": [] },
        "max": { "frameFmt": 1, "codec": 0, "unitTypes": [1], "sideV": {}, "deleteRules": 1 },
        "assets": filler_list(256),
        "inlays": filler_list(64),
        "side": {},
        "omitted": { "counts": [], "list": null },
        "counts": { "objects": 0, "bytes": 0 },
    })
}

/// The candidate every pick row uses unless it says otherwise.
pub(super) const LEAF: &str = "/zq-anc-7f/yq-mid-3c/Leaf";

/// A real directory under the system temp directory, removed on drop.
pub(super) struct Scratch(PathBuf);

impl Scratch {
    pub(super) fn new() -> Scratch {
        let path = std::env::temp_dir().join(format!("risu-sync-s1-{}", uuid::Uuid::new_v4().simple()));
        fs::create_dir_all(&path).expect("create the scratch directory");
        Scratch(path)
    }

    pub(super) fn path(&self) -> &Path {
        &self.0
    }
}

impl Drop for Scratch {
    fn drop(&mut self) {
        if self.0.starts_with(std::env::temp_dir()) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }
}

/// `RealOps` whose `open_read` can be made to fail with one error kind. Every
/// other step is the real one, so a write through it is the production write.
pub(super) struct FaultOps {
    fail: Mutex<Option<io::ErrorKind>>,
    fail_after_open: Mutex<Option<io::ErrorKind>>,
    fail_writes: Mutex<bool>,
    renames: Mutex<u32>,
}

/// A reader whose every read fails: the open succeeded, the read does not.
struct BrokenReader(io::ErrorKind);

impl io::Read for BrokenReader {
    fn read(&mut self, _buf: &mut [u8]) -> io::Result<usize> {
        Err(io::Error::from(self.0))
    }
}

impl FaultOps {
    pub(super) fn new() -> FaultOps {
        FaultOps { fail: Mutex::new(None), fail_after_open: Mutex::new(None), fail_writes: Mutex::new(false), renames: Mutex::new(0) }
    }

    pub(super) fn fail_reads(&self, kind: io::ErrorKind) {
        *self.fail.lock().unwrap() = Some(kind);
    }

    /// The open succeeds and the returned reader fails with `kind` on read.
    pub(super) fn fail_reads_after_open(&self, kind: io::ErrorKind) {
        *self.fail_after_open.lock().unwrap() = Some(kind);
    }

    /// Every durable replace fails at its rename, so the file keeps its old bytes.
    pub(super) fn fail_writes(&self) {
        *self.fail_writes.lock().unwrap() = true;
    }

    /// The durable replaces attempted so far, refused ones included.
    pub(super) fn renames(&self) -> u32 {
        *self.renames.lock().unwrap()
    }

    pub(super) fn heal(&self) {
        *self.fail_writes.lock().unwrap() = false;
        *self.fail.lock().unwrap() = None;
        *self.fail_after_open.lock().unwrap() = None;
    }
}

impl FileOps for FaultOps {
    fn create_synced(&self, temp: &Path, bytes: &[u8]) -> io::Result<()> {
        RealOps.create_synced(temp, bytes)
    }
    fn create_empty(&self, temp: &Path) -> io::Result<()> {
        RealOps.create_empty(temp)
    }
    fn append(&self, temp: &Path, offset: u64, bytes: &[u8]) -> io::Result<()> {
        RealOps.append(temp, offset, bytes)
    }
    fn sync_file(&self, path: &Path) -> io::Result<()> {
        RealOps.sync_file(path)
    }
    fn rename(&self, from: &Path, to: &Path) -> io::Result<()> {
        RealOps.rename(from, to)
    }
    fn sync_dir(&self, dir: &Path) -> io::Result<()> {
        RealOps.sync_dir(dir)
    }
    fn remove(&self, path: &Path) -> io::Result<()> {
        RealOps.remove(path)
    }
    fn sleep_ms(&self, ms: u64) {
        RealOps.sleep_ms(ms)
    }
    fn temp_name(&self) -> String {
        RealOps.temp_name()
    }
    fn rename_open(&self, file: &fs::File, from: &Path, to: &Path) -> io::Result<()> {
        *self.renames.lock().unwrap() += 1;
        if *self.fail_writes.lock().unwrap() {
            return Err(io::Error::new(io::ErrorKind::Other, "refused"));
        }
        RealOps.rename_open(file, from, to)
    }
    fn open_read(&self, path: &Path) -> io::Result<Box<dyn io::Read + Send>> {
        if let Some(kind) = *self.fail.lock().unwrap() {
            return Err(io::Error::from(kind));
        }
        if let Some(kind) = *self.fail_after_open.lock().unwrap() {
            return Ok(Box::new(BrokenReader(kind)));
        }
        RealOps.open_read(path)
    }
}

/// A fake file system with the environment directories, the sync and roots locks and
/// a real scratch directory for the record and the roots file. The environment keeps
/// the roaming and the local application data apart, and the profile root separate
/// from both, so neither contains the other.
pub(super) struct Rig {
    pub(super) fake: Fake,
    pub(super) state: SyncState,
    pub(super) lock: RootsLock,
    pub(super) grants: GrantsLock,
    pub(super) env: EnvInput,
    pub(super) record_path: PathBuf,
    pub(super) roots_path: PathBuf,
    pub(super) bases: Vec<PathBuf>,
    pub(super) policy: Policy,
    /// Owns the directory the files live in. It is the last field so the hold on the
    /// roots file drops before the directory is removed.
    _scratch: Scratch,
}

impl Rig {
    pub(super) fn new() -> Rig {
        Rig::build(Fake::new(FinalMode::None), SyncState::new(), Policy { fold: false, mount_check: false })
    }

    pub(super) fn with_state(state: SyncState) -> Rig {
        Rig::build(Fake::new(FinalMode::None), state, Policy { fold: false, mount_check: false })
    }

    pub(super) fn with_fake(fake: Fake, policy: Policy) -> Rig {
        Rig::build(fake, SyncState::new(), policy)
    }

    fn build(fake: Fake, state: SyncState, policy: Policy) -> Rig {
        fake.dir("/zq-home/Roaming/risu").dir("/zq-home/Local/risu").dir("/zq-prof/user").dir(LEAF);
        let scratch = Scratch::new();
        let local = scratch.path().join("local");
        Rig {
            fake,
            state,
            lock: new_state(),
            grants: new_grants(),
            env: Ok(RawEnv {
                app_data: logical("/zq-home/Roaming/risu"),
                app_local_data: logical("/zq-home/Local/risu"),
                home: logical("/zq-prof/user"),
            }),
            record_path: record_file_path(&local),
            roots_path: roots_file_path(&local),
            bases: Vec::new(),
            policy,
            _scratch: scratch,
        }
    }

    pub(super) fn ctx<'a, O: FileOps>(&'a self, ops: &'a O) -> SyncCtx<'a, Fake, O> {
        SyncCtx {
            fs: &self.fake,
            ops,
            state: &self.state,
            record_path: &self.record_path,
            roots_lock: &self.lock,
            roots_path: &self.roots_path,
            grants: &self.grants,
            env: &self.env,
            reach_bases: &self.bases,
            policy: self.policy,
        }
    }

    pub(super) fn pick(&self, dir: &str) -> Result<PickReply, SyncCode> {
        self.ctx(&RealOps).pick(Some(logical(dir)), AT)
    }

    pub(super) fn forget(&self) -> Result<(), SyncCode> {
        self.ctx(&RealOps).forget().map(|_| ())
    }

    pub(super) fn status(&self) -> StatusReply {
        self.ctx(&RealOps).status()
    }

    /// The record's bytes, `None` when there is no file.
    pub(super) fn bytes(&self) -> Option<Vec<u8>> {
        fs::read(&self.record_path).ok()
    }

    /// Plants hand-written record bytes, creating the directory.
    pub(super) fn plant(&self, bytes: &[u8]) {
        fs::create_dir_all(self.record_path.parent().unwrap()).unwrap();
        fs::write(&self.record_path, bytes).unwrap();
    }
}

/// Whether `text` is a non-empty run of lower-case letters and hyphens.
pub(super) fn is_code_text(text: &str) -> bool {
    !text.is_empty() && text.bytes().all(|b| b.is_ascii_lowercase() || b == b'-')
}
