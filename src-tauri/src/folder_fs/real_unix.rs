//! The Unix `FolderFs` (Linux, macOS, Android) over `libc` `openat` and friends.
//! Directories open `O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC`; a file opens
//! `O_NOFOLLOW | O_NONBLOCK | O_CLOEXEC` so a FIFO swapped in cannot block the
//! open. A listing is read from the directory descriptor itself, so it names what
//! the verified handle holds and not whatever the path names by then.

use std::ffi::{CStr, CString, OsStr, OsString};
use std::fs::File;
use std::io::{self, Read};
use std::mem::MaybeUninit;
use std::os::fd::{AsRawFd, FromRawFd, OwnedFd};
use std::os::unix::ffi::{OsStrExt, OsStringExt};
use std::path::{Path, PathBuf};

use super::{link_refused, FolderFs, Kind, Meta};

pub(crate) struct UnixDir {
    fd: OwnedFd,
}

#[derive(Clone, Copy, Debug, Default)]
pub(crate) struct RealFs;

fn cstring(bytes: &[u8]) -> io::Result<CString> {
    CString::new(bytes).map_err(|_| io::Error::from(io::ErrorKind::InvalidInput))
}

/// `ELOOP` and `ENOTDIR` under no-follow mean a link stood where a plain name was
/// expected.
fn open_error() -> io::Error {
    let err = io::Error::last_os_error();
    match err.raw_os_error() {
        Some(code) if code == libc::ELOOP || code == libc::ENOTDIR => link_refused(),
        _ => err,
    }
}

fn meta_from_stat(st: &libc::stat) -> Meta {
    let format = (st.st_mode as u32) & (libc::S_IFMT as u32);
    let kind = if format == libc::S_IFREG as u32 {
        Kind::File
    } else if format == libc::S_IFDIR as u32 {
        Kind::Dir
    } else if format == libc::S_IFLNK as u32 {
        Kind::Link
    } else {
        Kind::Other
    };
    Meta { kind, dev: st.st_dev as u64, ino: st.st_ino as u64, len: st.st_size as u64, attrs: 0 }
}

fn fstat(fd: libc::c_int) -> io::Result<Meta> {
    let mut st = MaybeUninit::<libc::stat>::zeroed();
    // SAFETY: `st` is a valid out pointer; `fd` is an open descriptor owned by the caller.
    if unsafe { libc::fstat(fd, st.as_mut_ptr()) } != 0 {
        return Err(io::Error::last_os_error());
    }
    // SAFETY: fstat succeeded and filled the struct.
    Ok(meta_from_stat(unsafe { &st.assume_init() }))
}

fn fstatat_nofollow(dir: libc::c_int, name: &CStr) -> io::Result<Meta> {
    let mut st = MaybeUninit::<libc::stat>::zeroed();
    // SAFETY: valid out pointer and NUL-terminated name; the descriptor is open.
    if unsafe { libc::fstatat(dir, name.as_ptr(), st.as_mut_ptr(), libc::AT_SYMLINK_NOFOLLOW) } != 0 {
        return Err(io::Error::last_os_error());
    }
    // SAFETY: fstatat succeeded and filled the struct.
    Ok(meta_from_stat(unsafe { &st.assume_init() }))
}

fn open_fd(dir: libc::c_int, name: &CStr, flags: libc::c_int) -> io::Result<OwnedFd> {
    // SAFETY: NUL-terminated name, open directory descriptor.
    let fd = unsafe { libc::openat(dir, name.as_ptr(), flags) };
    if fd < 0 {
        return Err(open_error());
    }
    // SAFETY: `fd` was just returned by openat and is owned by nobody else.
    Ok(unsafe { OwnedFd::from_raw_fd(fd) })
}

const DIR_FLAGS: libc::c_int = libc::O_RDONLY | libc::O_DIRECTORY | libc::O_NOFOLLOW | libc::O_CLOEXEC;
const FILE_FLAGS: libc::c_int = libc::O_RDONLY | libc::O_NOFOLLOW | libc::O_NONBLOCK | libc::O_CLOEXEC;

impl FolderFs for RealFs {
    type Dir = UnixDir;
    type File = File;

    fn canonicalize(&self, path: &Path) -> io::Result<PathBuf> {
        std::fs::canonicalize(path)
    }

    fn lstat(&self, path: &Path) -> io::Result<Meta> {
        let name = cstring(path.as_os_str().as_bytes())?;
        fstatat_nofollow(libc::AT_FDCWD, &name)
    }

    fn open_root(&self, canon: &Path) -> io::Result<UnixDir> {
        let name = cstring(canon.as_os_str().as_bytes())?;
        Ok(UnixDir { fd: open_fd(libc::AT_FDCWD, &name, DIR_FLAGS)? })
    }

    fn lstat_at(&self, dir: &UnixDir, name: &OsStr) -> io::Result<Meta> {
        fstatat_nofollow(dir.fd.as_raw_fd(), &cstring(name.as_bytes())?)
    }

    fn open_dir_at(&self, dir: &UnixDir, name: &OsStr) -> io::Result<UnixDir> {
        Ok(UnixDir { fd: open_fd(dir.fd.as_raw_fd(), &cstring(name.as_bytes())?, DIR_FLAGS)? })
    }

    fn open_file_at(&self, dir: &UnixDir, name: &OsStr) -> io::Result<File> {
        Ok(File::from(open_fd(dir.fd.as_raw_fd(), &cstring(name.as_bytes())?, FILE_FLAGS)?))
    }

    fn dir_meta(&self, dir: &UnixDir) -> io::Result<Meta> {
        fstat(dir.fd.as_raw_fd())
    }

    fn file_meta(&self, file: &File) -> io::Result<Meta> {
        fstat(file.as_raw_fd())
    }

    fn final_path_dir(&self, _dir: &UnixDir) -> Option<io::Result<PathBuf>> {
        None
    }

    fn final_path_file(&self, _file: &File) -> Option<io::Result<PathBuf>> {
        None
    }

    fn list(&self, dir: &UnixDir) -> io::Result<Vec<(OsString, Meta)>> {
        // SAFETY: duplicating an open descriptor; `fdopendir` takes ownership of the copy
        // (closed by `closedir`), so the handle's own descriptor stays open.
        let copy = unsafe { libc::dup(dir.fd.as_raw_fd()) };
        if copy < 0 {
            return Err(io::Error::last_os_error());
        }
        // SAFETY: `copy` is a valid directory descriptor.
        let stream = unsafe { libc::fdopendir(copy) };
        if stream.is_null() {
            let err = io::Error::last_os_error();
            // SAFETY: fdopendir failed, so `copy` is still ours to close.
            unsafe { libc::close(copy) };
            return Err(err);
        }
        // A dup shares the file offset with the original: a second listing through
        // the same descriptor would start at the end without this rewind.
        // SAFETY: `stream` is a valid open directory stream.
        unsafe { libc::rewinddir(stream) };
        let mut names: Vec<OsString> = Vec::new();
        loop {
            // SAFETY: `stream` is valid until `closedir` below.
            let entry = unsafe { libc::readdir(stream) };
            if entry.is_null() {
                break;
            }
            // SAFETY: `d_name` is a NUL-terminated name inside the returned entry.
            let name = unsafe { CStr::from_ptr((*entry).d_name.as_ptr()) };
            let bytes = name.to_bytes();
            if bytes == b"." || bytes == b".." {
                continue;
            }
            names.push(OsString::from_vec(bytes.to_vec()));
        }
        // SAFETY: closes the stream and the duplicated descriptor.
        unsafe { libc::closedir(stream) };
        let mut out = Vec::with_capacity(names.len());
        for name in names {
            let meta = match fstatat_nofollow(dir.fd.as_raw_fd(), &cstring(name.as_bytes())?) {
                Ok(meta) => meta,
                // Removed between the readdir and the stat.
                Err(e) if e.kind() == io::ErrorKind::NotFound => continue,
                Err(e) => return Err(e),
            };
            out.push((name, meta));
        }
        Ok(out)
    }

    fn read_into(&self, file: &mut File, buf: &mut [u8]) -> io::Result<usize> {
        file.read(buf)
    }
}
