//! Read side of the external folder workspace (#1269, T6-1): the checks every
//! folder command shares, over an OS seam so the rules run on the host against a
//! fake. A caller hands in an already-checked canonical root; the root allow set
//! and the root checks of the commands live above this module.
//!
//! Order inside every operation: grammar and floor on the requested path first,
//! before any `FolderFs` call; then the resolver, which opens one component at a
//! time without following a link and proves each handle's spelling and place.

use std::ffi::{OsStr, OsString};
use std::fmt;
use std::io;
use std::path::{Path, PathBuf};

mod arming;
pub(crate) mod commands;
pub(crate) mod floor;
pub(crate) mod grammar;
pub(crate) mod grants;
pub(crate) mod grants_file;
pub(crate) mod held_file;
pub(crate) mod ident;
pub(crate) mod outstanding;
pub(crate) mod roots;
pub(crate) mod runnable;
pub(crate) mod sync_fence;
pub(crate) mod walk;
pub(crate) mod write;
pub(crate) mod write_record;

#[cfg(unix)]
pub(crate) mod real_unix;
#[cfg(windows)]
pub(crate) mod real_windows;

#[cfg(test)]
mod command_tests;
#[cfg(test)]
pub(crate) mod fake;
#[cfg(test)]
mod grant_tests;
#[cfg(test)]
mod grants_file_tests;
#[cfg(test)]
mod sync_fence_tests;
#[cfg(test)]
mod tests;
#[cfg(test)]
mod write_tests;

#[cfg(unix)]
pub(crate) use real_unix::RealFs;
#[cfg(windows)]
pub(crate) use real_windows::RealFs;

/// Every refusal a folder command can answer. The strings are the wire codes.
/// InUse, ReadOnly and UnsupportedFs are answered by the write stage; BadHandle to
/// RunLimit by the grant stage; the four network codes by the share rules of both picks;
/// SyncFolder by the sync-folder fence of every folder command and both picks.
#[allow(dead_code)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Code {
    NotConsented,
    RootMissing,
    AppData,
    DriveRoot,
    ProfileRoot,
    FloorDir,
    Unusable,
    Invalid,
    Link,
    NotExact,
    NotFound,
    Floor,
    Changed,
    InUse,
    ReadOnly,
    UnsupportedFs,
    Unverifiable,
    TooLarge,
    Io,
    FolderUnsupported,
    BadHandle,
    GrantExpired,
    NoRight,
    OnceUsed,
    IdentityChanged,
    ClaimGone,
    Overlap,
    NotSaved,
    RunLimit,
    OtherShare,
    ThisPc,
    WslFolder,
    ProfileShare,
    RootRevoked,
    ProviderUnsupported,
    StoreWriteFailed,
    SyncFolder,
}

impl Code {
    #[cfg(test)]
    pub(crate) const ALL: [Code; 37] = [
        Code::NotConsented,
        Code::RootMissing,
        Code::AppData,
        Code::DriveRoot,
        Code::ProfileRoot,
        Code::FloorDir,
        Code::Unusable,
        Code::Invalid,
        Code::Link,
        Code::NotExact,
        Code::NotFound,
        Code::Floor,
        Code::Changed,
        Code::InUse,
        Code::ReadOnly,
        Code::UnsupportedFs,
        Code::Unverifiable,
        Code::TooLarge,
        Code::Io,
        Code::FolderUnsupported,
        Code::BadHandle,
        Code::GrantExpired,
        Code::NoRight,
        Code::OnceUsed,
        Code::IdentityChanged,
        Code::ClaimGone,
        Code::Overlap,
        Code::NotSaved,
        Code::RunLimit,
        Code::OtherShare,
        Code::ThisPc,
        Code::WslFolder,
        Code::ProfileShare,
        Code::RootRevoked,
        Code::ProviderUnsupported,
        Code::StoreWriteFailed,
        Code::SyncFolder,
    ];

    pub(crate) const fn as_str(self) -> &'static str {
        match self {
            Code::NotConsented => "not-consented",
            Code::RootMissing => "root-missing",
            Code::AppData => "app-data",
            Code::DriveRoot => "drive-root",
            Code::ProfileRoot => "profile-root",
            Code::FloorDir => "floor-dir",
            Code::Unusable => "unusable",
            Code::Invalid => "invalid",
            Code::Link => "link",
            Code::NotExact => "not-exact",
            Code::NotFound => "not-found",
            Code::Floor => "floor",
            Code::Changed => "changed",
            Code::InUse => "in-use",
            Code::ReadOnly => "read-only",
            Code::UnsupportedFs => "unsupported-fs",
            Code::Unverifiable => "unverifiable",
            Code::TooLarge => "too-large",
            Code::Io => "io",
            Code::FolderUnsupported => "folder-unsupported",
            Code::BadHandle => "bad-handle",
            Code::GrantExpired => "grant-expired",
            Code::NoRight => "no-right",
            Code::OnceUsed => "once-used",
            Code::IdentityChanged => "identity-changed",
            Code::ClaimGone => "claim-gone",
            Code::Overlap => "overlap",
            Code::NotSaved => "not-saved",
            Code::RunLimit => "run-limit",
            Code::OtherShare => "other-share",
            Code::ThisPc => "this-pc",
            Code::WslFolder => "wsl-folder",
            Code::ProfileShare => "profile-share",
            Code::RootRevoked => "root-revoked",
            Code::ProviderUnsupported => "provider-unsupported",
            Code::StoreWriteFailed => "store-write-failed",
            Code::SyncFolder => "sync-folder",
        }
    }
}

pub(crate) type FResult<T> = Result<T, Code>;

/// The folder commands exist on every target but run on desktop only.
pub(crate) fn platform_gate(is_desktop: bool) -> FResult<()> {
    if is_desktop {
        Ok(())
    } else {
        Err(Code::FolderUnsupported)
    }
}

/// What a name is, without following a link. `Link` is a name-surrogate reparse
/// point on Windows (symlink, junction, mount point) and a symbolic link on Unix.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Kind {
    File,
    Dir,
    Link,
    Other,
}

/// Metadata the shared rules read. `dev` and `ino` identify an entry on Unix
/// (zero on Windows, where the final path is the proof); `attrs` carries the
/// Windows file attributes (zero on Unix); `perm` is `st_mode & 0o7777` on Unix
/// and `None` on Windows.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct Meta {
    pub(crate) kind: Kind,
    pub(crate) dev: u64,
    pub(crate) ino: u64,
    pub(crate) len: u64,
    pub(crate) attrs: u32,
    pub(crate) perm: Option<u32>,
}

/// `open_dir_at` and `open_file_at` answer this as the error's payload when the
/// name turned out to be a link at open time (`ELOOP`/`ENOTDIR` with no-follow on
/// Unix). The resolver turns it into `link`.
#[derive(Debug)]
pub(crate) struct LinkRefused;

impl fmt::Display for LinkRefused {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("a link was met where a plain name was expected")
    }
}

impl std::error::Error for LinkRefused {}

/// Built by the Unix implementation and the fake.
#[allow(dead_code)]
pub(crate) fn link_refused() -> io::Error {
    io::Error::new(io::ErrorKind::Other, LinkRefused)
}

pub(crate) fn is_link_refused(e: &io::Error) -> bool {
    e.get_ref().map_or(false, |inner| inner.is::<LinkRefused>())
}

/// What a write-side OS call refused with, named by the real implementations and
/// the fake so the shared rules never read a raw OS number. Carried as the
/// payload of an `io::Error`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum OsMark {
    /// A sharing violation or an access refusal on a file another handle holds.
    InUse,
    /// The target name exists (a no-replace commit or a link refused it).
    Exists,
    /// The volume or the OS has no no-replace rename (answered by Unix only).
    #[cfg_attr(not(unix), allow(dead_code))]
    NoReplaceUnsupported,
    /// The volume or the OS has no hard link.
    LinkUnsupported,
}

impl fmt::Display for OsMark {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "refused: {:?}", self)
    }
}

impl std::error::Error for OsMark {}

pub(crate) fn marked(mark: OsMark) -> io::Error {
    io::Error::new(io::ErrorKind::Other, mark)
}

pub(crate) fn mark_of(e: &io::Error) -> Option<OsMark> {
    e.get_ref().and_then(|inner| inner.downcast_ref::<OsMark>()).copied()
}

/// Windows open flags, as plain numbers so a host test can assert on them. A data
/// open never carries the reparse flag: a link swapped in after the walk is then
/// followed and caught by the final-path proof. A directory open needs backup
/// semantics and nothing else.
#[cfg(test)]
pub(crate) const FILE_FLAG_OPEN_REPARSE_POINT: u32 = 0x0020_0000;
#[cfg(any(windows, test))]
pub(crate) const FILE_FLAG_BACKUP_SEMANTICS: u32 = 0x0200_0000;
#[cfg(any(windows, test))]
pub(crate) const WINDOWS_FILE_OPEN_FLAGS: u32 = 0;
#[cfg(any(windows, test))]
pub(crate) const WINDOWS_DIR_OPEN_FLAGS: u32 = FILE_FLAG_BACKUP_SEMANTICS;

/// OS primitives only. Every check lives in `walk`, so the fake exercises it on
/// any host. A handle's final path is `Some` where the OS can name the place a
/// handle really points to (Windows) and `None` where only identity and the
/// directory listing can prove it (Unix).
pub(crate) trait FolderFs {
    type Dir;
    type File;

    fn canonicalize(&self, path: &Path) -> io::Result<PathBuf>;
    /// Metadata of the path itself; a link is `Kind::Link`.
    fn lstat(&self, path: &Path) -> io::Result<Meta>;
    fn open_root(&self, canon: &Path) -> io::Result<Self::Dir>;
    /// No-follow metadata of one name inside an open directory.
    fn lstat_at(&self, dir: &Self::Dir, name: &OsStr) -> io::Result<Meta>;
    fn open_dir_at(&self, dir: &Self::Dir, name: &OsStr) -> io::Result<Self::Dir>;
    fn open_file_at(&self, dir: &Self::Dir, name: &OsStr) -> io::Result<Self::File>;
    fn dir_meta(&self, dir: &Self::Dir) -> io::Result<Meta>;
    fn file_meta(&self, file: &Self::File) -> io::Result<Meta>;
    fn final_path_dir(&self, dir: &Self::Dir) -> Option<io::Result<PathBuf>>;
    fn final_path_file(&self, file: &Self::File) -> Option<io::Result<PathBuf>>;
    /// Unix lists from the descriptor; Windows lists the directory's path and the
    /// caller re-verifies the final path afterwards.
    fn list(&self, dir: &Self::Dir) -> io::Result<Vec<(OsString, Meta)>>;
    /// One chunk; zero means end of file.
    fn read_into(&self, file: &mut Self::File, buf: &mut [u8]) -> io::Result<usize>;
    /// The identity of the directory at `path`, following no link the walk would
    /// not. The default fails closed: a seam without an identity source grants no
    /// folder.
    fn dir_ident(&self, _path: &Path) -> io::Result<ident::DirIdent> {
        Err(io::Error::from(io::ErrorKind::Unsupported))
    }
    /// The Windows drive type of the drive letter `letter` (an upper-case ASCII
    /// byte); `Unknown` where the seam cannot tell.
    fn drive_type(&self, _letter: u8) -> ident::DriveType {
        ident::DriveType::Unknown
    }
    /// The drive types of A to Z, once, as the snapshot every class and share decision
    /// of a command reads; the fake overrides it because its canons are logical.
    fn net_view(&self) -> ident::NetView {
        let mut types = [ident::DriveType::Unknown; 26];
        for (at, slot) in types.iter_mut().enumerate() {
            *slot = self.drive_type(b'A' + at as u8);
        }
        ident::NetView::from_drives(types)
    }
    /// This PC's computer names (NetBIOS, DNS host and fully qualified). The default
    /// is empty: a seam without a name source makes no root an own name, so an own-name
    /// root counts as a share in use.
    fn host_names(&self) -> Vec<String> {
        Vec::new()
    }
    /// The serial of every mounted local volume. The default fails closed: a seam
    /// without a volume source cannot rule out that a network folder is on this PC.
    fn local_volumes(&self) -> io::Result<Vec<ident::LocalVolume>> {
        Err(io::Error::from(io::ErrorKind::Unsupported))
    }
    /// Where a grant root lives, from its canonical path alone.
    #[cfg_attr(not(test), allow(dead_code))] // the commands classify through one `net_view`
    fn grant_class(&self, canon: &Path) -> ident::GrantClass {
        self.net_view().class(canon)
    }
}

/// The write half: OS primitives only, like `FolderFs`; every rule lives in
/// `write`. Every handle type closes on drop, and a name is always one component
/// inside an open directory.
pub(crate) trait FolderWriteFs: FolderFs {
    type Temp;

    /// Creates `name` (it must not exist) writable. On Unix the file is born with
    /// `mode & 0o777` narrowed by the umask; Windows ignores `mode`.
    fn create_temp(&self, dir: &Self::Dir, name: &OsStr, mode: u32) -> io::Result<Self::Temp>;
    fn write_temp(&self, temp: &mut Self::Temp, bytes: &[u8]) -> io::Result<()>;
    fn sync_temp(&self, temp: &mut Self::Temp) -> io::Result<()>;
    /// Sets the exact permission bits (`bits & 0o777`); a no-op on Windows.
    fn set_mode(&self, temp: &mut Self::Temp, bits: u32) -> io::Result<()>;
    /// `Some` where the OS names the place a handle really points to (Windows).
    fn final_path_temp(&self, temp: &Self::Temp) -> Option<io::Result<PathBuf>>;
    /// `Some` on Windows: opens the name with delete access and a share mode that
    /// denies write, so a writer that holds the file shows as `InUse`.
    fn open_for_delete(&self, dir: &Self::Dir, name: &OsStr) -> Option<io::Result<Self::File>>;
    /// Replaces `to` with `from`, both inside `dir`.
    fn rename_replace(&self, dir: &Self::Dir, from: &OsStr, to: &OsStr) -> io::Result<()>;
    /// Renames without replacing: an existing target is `OsMark::Exists`, a missing
    /// OS or volume feature `OsMark::NoReplaceUnsupported`.
    fn rename_noreplace(&self, from_dir: &Self::Dir, from: &OsStr, to_dir: &Self::Dir, to: &OsStr) -> io::Result<()>;
    /// A hard link of `from` named `to`; never replaces.
    fn link_at(&self, dir: &Self::Dir, from: &OsStr, to: &OsStr) -> io::Result<()>;
    fn unlink_at(&self, dir: &Self::Dir, name: &OsStr) -> io::Result<()>;
    fn mkdir_at(&self, dir: &Self::Dir, name: &OsStr) -> io::Result<()>;
    fn sync_dir(&self, dir: &Self::Dir) -> io::Result<()>;
}
