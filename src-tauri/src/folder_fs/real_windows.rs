//! The Windows `FolderFs`. A directory handle remembers the verbatim path it was
//! opened by, because Windows joins names onto a path; every handle's real place
//! is then proved by its normalized final path, never by the name used to open it.
//! No open carries `FILE_FLAG_OPEN_REPARSE_POINT`: a link met after the walk is
//! followed by the open and caught by the final-path proof.

use std::ffi::{c_void, OsStr, OsString};
use std::fs::{self, File, OpenOptions};
use std::io::{self, Read};
use std::os::windows::ffi::OsStringExt;
use std::os::windows::fs::{MetadataExt, OpenOptionsExt};
use std::os::windows::io::AsRawHandle;
use std::path::{Path, PathBuf};

use super::{FolderFs, Kind, Meta, WINDOWS_DIR_OPEN_FLAGS, WINDOWS_FILE_OPEN_FLAGS};

// `FILE_NAME_NORMALIZED | VOLUME_NAME_DOS` are both zero.
const FINAL_PATH_NORMALIZED_DOS: u32 = 0;

#[link(name = "kernel32")]
extern "system" {
    fn GetFinalPathNameByHandleW(handle: *mut c_void, buffer: *mut u16, length: u32, flags: u32) -> u32;
}

/// The normalized DOS final path of an open handle (`\\?\C:\...`,
/// `\\?\UNC\server\share\...`), with the on-disk spelling of every component.
fn final_path(file: &File) -> io::Result<PathBuf> {
    let handle = file.as_raw_handle() as *mut c_void;
    let mut buffer: Vec<u16> = vec![0; 1024];
    loop {
        // SAFETY: `handle` stays valid for the call (borrowed from `file`), and
        // `buffer` has exactly `length` writable u16 elements.
        let written = unsafe {
            GetFinalPathNameByHandleW(handle, buffer.as_mut_ptr(), buffer.len() as u32, FINAL_PATH_NORMALIZED_DOS)
        };
        if written == 0 {
            return Err(io::Error::last_os_error());
        }
        if (written as usize) < buffer.len() {
            return Ok(PathBuf::from(OsString::from_wide(&buffer[..written as usize])));
        }
        // Too small: `written` is the size needed including the terminator.
        buffer.resize(written as usize + 1, 0);
    }
}

fn meta_of(meta: &fs::Metadata) -> Meta {
    let file_type = meta.file_type();
    let kind = if file_type.is_symlink() {
        Kind::Link
    } else if file_type.is_dir() {
        Kind::Dir
    } else if file_type.is_file() {
        Kind::File
    } else {
        Kind::Other
    };
    Meta { kind, dev: 0, ino: 0, len: meta.file_size(), attrs: meta.file_attributes() }
}

pub(crate) struct WinDir {
    file: File,
    path: PathBuf,
}

pub(crate) struct WinFile {
    file: File,
}

#[derive(Clone, Copy, Debug, Default)]
pub(crate) struct RealFs;

fn open_dir(path: &Path) -> io::Result<File> {
    OpenOptions::new().read(true).custom_flags(WINDOWS_DIR_OPEN_FLAGS).open(path)
}

impl FolderFs for RealFs {
    type Dir = WinDir;
    type File = WinFile;

    fn canonicalize(&self, path: &Path) -> io::Result<PathBuf> {
        fs::canonicalize(path)
    }

    fn lstat(&self, path: &Path) -> io::Result<Meta> {
        fs::symlink_metadata(path).map(|m| meta_of(&m))
    }

    fn open_root(&self, canon: &Path) -> io::Result<WinDir> {
        Ok(WinDir { file: open_dir(canon)?, path: canon.to_path_buf() })
    }

    fn lstat_at(&self, dir: &WinDir, name: &OsStr) -> io::Result<Meta> {
        fs::symlink_metadata(dir.path.join(name)).map(|m| meta_of(&m))
    }

    fn open_dir_at(&self, dir: &WinDir, name: &OsStr) -> io::Result<WinDir> {
        let path = dir.path.join(name);
        Ok(WinDir { file: open_dir(&path)?, path })
    }

    fn open_file_at(&self, dir: &WinDir, name: &OsStr) -> io::Result<WinFile> {
        let file = OpenOptions::new()
            .read(true)
            .custom_flags(WINDOWS_FILE_OPEN_FLAGS)
            .open(dir.path.join(name))?;
        Ok(WinFile { file })
    }

    fn dir_meta(&self, dir: &WinDir) -> io::Result<Meta> {
        dir.file.metadata().map(|m| meta_of(&m))
    }

    fn file_meta(&self, file: &WinFile) -> io::Result<Meta> {
        file.file.metadata().map(|m| meta_of(&m))
    }

    fn final_path_dir(&self, dir: &WinDir) -> Option<io::Result<PathBuf>> {
        Some(final_path(&dir.file))
    }

    fn final_path_file(&self, file: &WinFile) -> Option<io::Result<PathBuf>> {
        Some(final_path(&file.file))
    }

    fn list(&self, dir: &WinDir) -> io::Result<Vec<(OsString, Meta)>> {
        let mut out = Vec::new();
        for entry in fs::read_dir(&dir.path)? {
            let entry = entry?;
            out.push((entry.file_name(), meta_of(&entry.metadata()?)));
        }
        Ok(out)
    }

    fn read_into(&self, file: &mut WinFile, buf: &mut [u8]) -> io::Result<usize> {
        file.file.read(buf)
    }
}

/// The final path of a path opened as a directory handle; for host tests.
#[cfg(test)]
pub(crate) fn final_path_of(path: &Path) -> io::Result<PathBuf> {
    final_path(&open_dir(path)?)
}
