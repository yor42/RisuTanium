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

pub(crate) mod commands;
pub(crate) mod floor;
pub(crate) mod grammar;
pub(crate) mod roots;
pub(crate) mod walk;

#[cfg(unix)]
pub(crate) mod real_unix;
#[cfg(windows)]
pub(crate) mod real_windows;

#[cfg(test)]
mod command_tests;
#[cfg(test)]
mod fake;
#[cfg(test)]
mod tests;

#[cfg(unix)]
pub(crate) use real_unix::RealFs;
#[cfg(windows)]
pub(crate) use real_windows::RealFs;

/// Every refusal a folder command can answer. The strings are the wire codes.
/// InUse, ReadOnly and UnsupportedFs are answered by the write stage.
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
}

impl Code {
    #[cfg(test)]
    pub(crate) const ALL: [Code; 20] = [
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
/// Windows file attributes (zero on Unix).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct Meta {
    pub(crate) kind: Kind,
    pub(crate) dev: u64,
    pub(crate) ino: u64,
    pub(crate) len: u64,
    pub(crate) attrs: u32,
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
}
