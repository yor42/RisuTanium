//! The Once budget settle and the arming wrapper (D1-1a).
//!
//! `OnceArm` owns the settle of one Once budget taken at step 4. It is built by
//! `grants::step4` right after `GrantsLock` is released and lives until the command
//! scope ends, so a refusal at the root check, an argument refusal, the body and an
//! unwind all settle it exactly once, in `Drop`, under `GrantsLock`; the arm is never
//! built or dropped while `GrantsLock` is held.
//!
//! `ArmingFs` forwards the file-system seam and sets the arm's flag before it
//! forwards a mutating primitive, so the flag means "a mutating primitive was
//! called, success or not".
//!
//! An automatic create (`Need::AutoCreate`) builds no arm: it is never budgeted and a
//! Once grant refuses it.

use std::ffi::{OsStr, OsString};
use std::io;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};

use super::grants::{lock_grants, Budget, Duration, GrantsLock, Ticket};
use super::ident::{DirIdent, DriveType, GrantClass, LocalVolume, NetView};
use super::{FolderFs, FolderWriteFs, Meta};

/// The settle guard of one Once budget.
pub(crate) struct OnceArm<'a> {
    grants: &'a GrantsLock,
    grant: String,
    token: String,
    armed: AtomicBool,
    ok: Option<bool>,
}

impl<'a> OnceArm<'a> {
    /// Only `grants::step4` builds one, right after it released `GrantsLock`.
    pub(super) fn new(grants: &'a GrantsLock, ticket: Ticket) -> OnceArm<'a> {
        OnceArm { grants, grant: ticket.grant, token: ticket.token, armed: AtomicBool::new(false), ok: None }
    }

    /// The flag `ArmingFs` sets.
    pub(crate) fn flag(&self) -> &AtomicBool {
        &self.armed
    }

    /// Records the body's result before the arm drops.
    pub(crate) fn finish(&mut self, ok: bool) {
        self.ok = Some(ok);
    }
}

impl Drop for OnceArm<'_> {
    /// A success, a body that called a mutating primitive and an unwind consume the
    /// budget; a refusal before the first mutating primitive releases it. The settle
    /// acts only when the grant still exists, is still Once and still holds this
    /// token in flight: a replace, revoke, run close or revoke-all in the meantime
    /// leaves nothing to settle.
    fn drop(&mut self) {
        let consumed = self.ok == Some(true) || self.armed.load(Ordering::SeqCst) || std::thread::panicking();
        let mut registry = lock_grants(self.grants);
        let mine = match registry.grants.get_mut(&self.grant) {
            Some(grant) => match &mut grant.duration {
                Duration::Once { budget, .. } if *budget == Budget::InFlight(self.token.clone()) => {
                    if !consumed {
                        *budget = Budget::Free;
                    }
                    true
                }
                _ => false,
            },
            None => false,
        };
        if mine && consumed {
            registry.grants.remove(&self.grant);
        }
    }
}

/// A forwarding `FolderWriteFs` that sets `armed` before each mutating primitive.
pub(crate) struct ArmingFs<'a, F> {
    inner: &'a F,
    armed: &'a AtomicBool,
}

impl<'a, F> ArmingFs<'a, F> {
    pub(crate) fn new(inner: &'a F, armed: &'a AtomicBool) -> ArmingFs<'a, F> {
        ArmingFs { inner, armed }
    }

    fn arm(&self) {
        self.armed.store(true, Ordering::SeqCst);
    }
}

impl<F: FolderFs> FolderFs for ArmingFs<'_, F> {
    type Dir = F::Dir;
    type File = F::File;

    fn canonicalize(&self, path: &Path) -> io::Result<PathBuf> {
        self.inner.canonicalize(path)
    }

    fn lstat(&self, path: &Path) -> io::Result<Meta> {
        self.inner.lstat(path)
    }

    fn open_root(&self, canon: &Path) -> io::Result<Self::Dir> {
        self.inner.open_root(canon)
    }

    fn lstat_at(&self, dir: &Self::Dir, name: &OsStr) -> io::Result<Meta> {
        self.inner.lstat_at(dir, name)
    }

    fn open_dir_at(&self, dir: &Self::Dir, name: &OsStr) -> io::Result<Self::Dir> {
        self.inner.open_dir_at(dir, name)
    }

    fn open_file_at(&self, dir: &Self::Dir, name: &OsStr) -> io::Result<Self::File> {
        self.inner.open_file_at(dir, name)
    }

    fn dir_meta(&self, dir: &Self::Dir) -> io::Result<Meta> {
        self.inner.dir_meta(dir)
    }

    fn file_meta(&self, file: &Self::File) -> io::Result<Meta> {
        self.inner.file_meta(file)
    }

    fn final_path_dir(&self, dir: &Self::Dir) -> Option<io::Result<PathBuf>> {
        self.inner.final_path_dir(dir)
    }

    fn final_path_file(&self, file: &Self::File) -> Option<io::Result<PathBuf>> {
        self.inner.final_path_file(file)
    }

    fn list(&self, dir: &Self::Dir) -> io::Result<Vec<(OsString, Meta)>> {
        self.inner.list(dir)
    }

    fn read_into(&self, file: &mut Self::File, buf: &mut [u8]) -> io::Result<usize> {
        self.inner.read_into(file, buf)
    }

    fn dir_ident(&self, path: &Path) -> io::Result<DirIdent> {
        self.inner.dir_ident(path)
    }

    fn drive_type(&self, letter: u8) -> DriveType {
        self.inner.drive_type(letter)
    }

    fn net_view(&self) -> NetView {
        self.inner.net_view()
    }

    fn host_names(&self) -> Vec<String> {
        self.inner.host_names()
    }

    fn local_volumes(&self) -> io::Result<Vec<LocalVolume>> {
        self.inner.local_volumes()
    }

    fn grant_class(&self, canon: &Path) -> GrantClass {
        self.inner.grant_class(canon)
    }
}

impl<F: FolderWriteFs> FolderWriteFs for ArmingFs<'_, F> {
    type Temp = F::Temp;

    fn create_temp(&self, dir: &Self::Dir, name: &OsStr, mode: u32) -> io::Result<Self::Temp> {
        self.arm();
        self.inner.create_temp(dir, name, mode)
    }

    fn write_temp(&self, temp: &mut Self::Temp, bytes: &[u8]) -> io::Result<()> {
        self.inner.write_temp(temp, bytes)
    }

    fn sync_temp(&self, temp: &mut Self::Temp) -> io::Result<()> {
        self.inner.sync_temp(temp)
    }

    fn set_mode(&self, temp: &mut Self::Temp, bits: u32) -> io::Result<()> {
        self.inner.set_mode(temp, bits)
    }

    fn final_path_temp(&self, temp: &Self::Temp) -> Option<io::Result<PathBuf>> {
        self.inner.final_path_temp(temp)
    }

    fn open_for_delete(&self, dir: &Self::Dir, name: &OsStr) -> Option<io::Result<Self::File>> {
        self.inner.open_for_delete(dir, name)
    }

    fn rename_replace(&self, dir: &Self::Dir, from: &OsStr, to: &OsStr) -> io::Result<()> {
        self.arm();
        self.inner.rename_replace(dir, from, to)
    }

    fn rename_noreplace(&self, from_dir: &Self::Dir, from: &OsStr, to_dir: &Self::Dir, to: &OsStr) -> io::Result<()> {
        self.arm();
        self.inner.rename_noreplace(from_dir, from, to_dir, to)
    }

    fn link_at(&self, dir: &Self::Dir, from: &OsStr, to: &OsStr) -> io::Result<()> {
        self.arm();
        self.inner.link_at(dir, from, to)
    }

    fn unlink_at(&self, dir: &Self::Dir, name: &OsStr) -> io::Result<()> {
        self.arm();
        self.inner.unlink_at(dir, name)
    }

    fn mkdir_at(&self, dir: &Self::Dir, name: &OsStr) -> io::Result<()> {
        self.arm();
        self.inner.mkdir_at(dir, name)
    }

    fn sync_dir(&self, dir: &Self::Dir) -> io::Result<()> {
        self.inner.sync_dir(dir)
    }
}
