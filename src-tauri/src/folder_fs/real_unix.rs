//! The Unix `FolderFs` (Linux, macOS, Android) over `libc` `openat` and friends.
//! Directories open `O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC`; a file opens
//! `O_NOFOLLOW | O_NONBLOCK | O_CLOEXEC` so a FIFO swapped in cannot block the
//! open. A listing is read from the directory descriptor itself, so it names what
//! the verified handle holds and not whatever the path names by then.

use std::ffi::{CStr, CString, OsStr, OsString};
use std::fs::File;
use std::io::{self, Read, Write};
use std::mem::MaybeUninit;
use std::os::fd::{AsRawFd, FromRawFd, OwnedFd};
use std::os::unix::ffi::{OsStrExt, OsStringExt};
use std::path::{Path, PathBuf};

use super::ident::DirIdent;
use super::{link_refused, marked, FolderFs, FolderWriteFs, Kind, Meta, OsMark};

pub(crate) struct UnixDir {
    fd: OwnedFd,
}

pub(crate) struct UnixTemp {
    file: File,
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
    Meta {
        kind,
        dev: st.st_dev as u64,
        ino: st.st_ino as u64,
        len: st.st_size as u64,
        attrs: 0,
        perm: Some((st.st_mode as u32) & 0o7777),
    }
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

    /// `st_dev` and `st_ino` of the directory itself (a link is refused).
    fn dir_ident(&self, path: &Path) -> io::Result<DirIdent> {
        let meta = self.lstat(path)?;
        if meta.kind != Kind::Dir {
            return Err(io::Error::from(io::ErrorKind::InvalidInput));
        }
        Ok(DirIdent { vol: meta.dev, file: Some(u128::from(meta.ino)) })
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

/// `RENAME_NOREPLACE` of `renameat2` (the kernel's ABI value).
#[cfg(target_os = "linux")]
const RENAME_NOREPLACE: libc::c_uint = 1;

fn errno() -> i32 {
    io::Error::last_os_error().raw_os_error().unwrap_or(0)
}

impl FolderWriteFs for RealFs {
    type Temp = UnixTemp;

    fn create_temp(&self, dir: &UnixDir, name: &OsStr, mode: u32) -> io::Result<UnixTemp> {
        let name = cstring(name.as_bytes())?;
        let flags = libc::O_CREAT | libc::O_EXCL | libc::O_WRONLY | libc::O_NOFOLLOW | libc::O_CLOEXEC;
        // SAFETY: NUL-terminated name and an open directory descriptor; the variadic mode is a
        // `c_uint` as `openat` reads it. The umask can only narrow these bits.
        let fd = unsafe { libc::openat(dir.fd.as_raw_fd(), name.as_ptr(), flags, (mode & 0o777) as libc::c_uint) };
        if fd < 0 {
            return Err(open_error());
        }
        // SAFETY: `fd` was just returned by openat and is owned by nobody else.
        Ok(UnixTemp { file: File::from(unsafe { OwnedFd::from_raw_fd(fd) }) })
    }

    fn write_temp(&self, temp: &mut UnixTemp, bytes: &[u8]) -> io::Result<()> {
        temp.file.write_all(bytes)
    }

    fn sync_temp(&self, temp: &mut UnixTemp) -> io::Result<()> {
        temp.file.sync_all()
    }

    fn set_mode(&self, temp: &mut UnixTemp, bits: u32) -> io::Result<()> {
        // SAFETY: the descriptor is open and owned by `temp`.
        if unsafe { libc::fchmod(temp.file.as_raw_fd(), (bits & 0o777) as libc::mode_t) } != 0 {
            return Err(io::Error::last_os_error());
        }
        Ok(())
    }

    fn final_path_temp(&self, _temp: &UnixTemp) -> Option<io::Result<PathBuf>> {
        None
    }

    fn open_for_delete(&self, _dir: &UnixDir, _name: &OsStr) -> Option<io::Result<File>> {
        None
    }

    fn rename_replace(&self, dir: &UnixDir, from: &OsStr, to: &OsStr) -> io::Result<()> {
        let (from, to) = (cstring(from.as_bytes())?, cstring(to.as_bytes())?);
        let fd = dir.fd.as_raw_fd();
        // SAFETY: NUL-terminated names and an open directory descriptor.
        if unsafe { libc::renameat(fd, from.as_ptr(), fd, to.as_ptr()) } != 0 {
            return Err(io::Error::last_os_error());
        }
        Ok(())
    }

    #[cfg(target_os = "linux")]
    fn rename_noreplace(&self, from_dir: &UnixDir, from: &OsStr, to_dir: &UnixDir, to: &OsStr) -> io::Result<()> {
        let (from, to) = (cstring(from.as_bytes())?, cstring(to.as_bytes())?);
        // SAFETY: NUL-terminated names and open directory descriptors; `renameat2` takes exactly
        // these five arguments.
        let done = unsafe {
            libc::syscall(
                libc::SYS_renameat2,
                from_dir.fd.as_raw_fd(),
                from.as_ptr(),
                to_dir.fd.as_raw_fd(),
                to.as_ptr(),
                RENAME_NOREPLACE,
            )
        };
        if done == 0 {
            return Ok(());
        }
        let code = errno();
        Err(if code == libc::EEXIST {
            marked(OsMark::Exists)
        } else if code == libc::EINVAL || code == libc::ENOSYS {
            marked(OsMark::NoReplaceUnsupported)
        } else {
            io::Error::from_raw_os_error(code)
        })
    }

    #[cfg(target_os = "macos")]
    fn rename_noreplace(&self, from_dir: &UnixDir, from: &OsStr, to_dir: &UnixDir, to: &OsStr) -> io::Result<()> {
        let (from, to) = (cstring(from.as_bytes())?, cstring(to.as_bytes())?);
        // SAFETY: NUL-terminated names and open directory descriptors.
        let done = unsafe {
            libc::renameatx_np(from_dir.fd.as_raw_fd(), from.as_ptr(), to_dir.fd.as_raw_fd(), to.as_ptr(), libc::RENAME_EXCL)
        };
        if done == 0 {
            return Ok(());
        }
        let code = errno();
        Err(if code == libc::EEXIST {
            marked(OsMark::Exists)
        } else if code == libc::ENOTSUP || code == libc::EINVAL {
            marked(OsMark::NoReplaceUnsupported)
        } else {
            io::Error::from_raw_os_error(code)
        })
    }

    /// Android and other Unix: no no-replace rename is compiled in, so a create falls
    /// back to a link and a move is `unsupported-fs`.
    #[cfg(not(any(target_os = "linux", target_os = "macos")))]
    fn rename_noreplace(&self, _from_dir: &UnixDir, _from: &OsStr, _to_dir: &UnixDir, _to: &OsStr) -> io::Result<()> {
        Err(marked(OsMark::NoReplaceUnsupported))
    }

    fn link_at(&self, dir: &UnixDir, from: &OsStr, to: &OsStr) -> io::Result<()> {
        let (from, to) = (cstring(from.as_bytes())?, cstring(to.as_bytes())?);
        let fd = dir.fd.as_raw_fd();
        // SAFETY: NUL-terminated names and an open directory descriptor; flags 0 never follows a link.
        if unsafe { libc::linkat(fd, from.as_ptr(), fd, to.as_ptr(), 0) } == 0 {
            return Ok(());
        }
        let code = errno();
        Err(if code == libc::EEXIST {
            marked(OsMark::Exists)
        } else if code == libc::EPERM || code == libc::EOPNOTSUPP || code == libc::ENOTSUP {
            marked(OsMark::LinkUnsupported)
        } else {
            io::Error::from_raw_os_error(code)
        })
    }

    fn unlink_at(&self, dir: &UnixDir, name: &OsStr) -> io::Result<()> {
        let name = cstring(name.as_bytes())?;
        // SAFETY: NUL-terminated name and an open directory descriptor; flags 0 refuses a directory.
        if unsafe { libc::unlinkat(dir.fd.as_raw_fd(), name.as_ptr(), 0) } != 0 {
            return Err(io::Error::last_os_error());
        }
        Ok(())
    }

    fn mkdir_at(&self, dir: &UnixDir, name: &OsStr) -> io::Result<()> {
        let name = cstring(name.as_bytes())?;
        // SAFETY: NUL-terminated name and an open directory descriptor.
        if unsafe { libc::mkdirat(dir.fd.as_raw_fd(), name.as_ptr(), 0o777) } != 0 {
            return Err(io::Error::last_os_error());
        }
        Ok(())
    }

    fn sync_dir(&self, dir: &UnixDir) -> io::Result<()> {
        // SAFETY: the descriptor is open and owned by `dir`.
        if unsafe { libc::fsync(dir.fd.as_raw_fd()) } != 0 {
            return Err(io::Error::last_os_error());
        }
        Ok(())
    }
}
