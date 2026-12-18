//! The Windows `FolderFs`. A directory handle remembers the verbatim path it was
//! opened by, because Windows joins names onto a path; every handle's real place
//! is then proved by its normalized final path, never by the name used to open it.
//! No open carries `FILE_FLAG_OPEN_REPARSE_POINT`: a link met after the walk is
//! followed by the open and caught by the final-path proof.

use std::ffi::{c_void, OsStr, OsString};
use std::fs::{self, File, OpenOptions};
use std::io::{self, Read, Write};
use std::os::windows::ffi::{OsStrExt, OsStringExt};
use std::os::windows::fs::{MetadataExt, OpenOptionsExt};
use std::os::windows::io::AsRawHandle;
use std::path::{Path, PathBuf};

use super::ident::{DirIdent, DriveType};
use super::{marked, FolderFs, FolderWriteFs, Kind, Meta, OsMark, WINDOWS_DIR_OPEN_FLAGS, WINDOWS_FILE_OPEN_FLAGS};
use crate::durable_write::{FileOps, RealOps};

// `FILE_NAME_NORMALIZED | VOLUME_NAME_DOS` are both zero.
const FINAL_PATH_NORMALIZED_DOS: u32 = 0;

// Access and share bits of the delete probe: the open asks for delete and
// attribute access only, and lets other handles read and delete but not write.
const DELETE: u32 = 0x0001_0000;
const FILE_READ_ATTRIBUTES: u32 = 0x0080;
const FILE_SHARE_READ: u32 = 0x1;
const FILE_SHARE_DELETE: u32 = 0x4;

// Win32 error numbers the write side names.
const ERROR_ACCESS_DENIED: i32 = 5;
const ERROR_SHARING_VIOLATION: i32 = 32;
const ERROR_FILE_EXISTS: i32 = 80;
const ERROR_ALREADY_EXISTS: i32 = 183;

#[link(name = "kernel32")]
extern "system" {
    fn GetFinalPathNameByHandleW(handle: *mut c_void, buffer: *mut u16, length: u32, flags: u32) -> u32;
    fn MoveFileExW(existing: *const u16, new: *const u16, flags: u32) -> i32;
    fn GetVolumeInformationByHandleW(
        file: *mut c_void,
        volume_name: *mut u16,
        volume_name_size: u32,
        serial: *mut u32,
        max_component: *mut u32,
        flags: *mut u32,
        fs_name: *mut u16,
        fs_name_size: u32,
    ) -> i32;
    fn GetFileInformationByHandleEx(file: *mut c_void, class: i32, info: *mut c_void, size: u32) -> i32;
    fn GetDriveTypeW(root: *const u16) -> u32;
}

/// `FILE_INFO_BY_HANDLE_CLASS::FileIdInfo`.
const FILE_ID_INFO_CLASS: i32 = 18;

/// `FILE_ID_INFO`: the volume serial (64 bit) and the 128 bit file id, little endian.
#[repr(C)]
struct FileIdInfo {
    /// Layout only: the serial of `vol` comes from the volume query, not from here.
    #[allow(dead_code)]
    volume_serial: u64,
    file_id: [u8; 16],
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
    Meta { kind, dev: 0, ino: 0, len: meta.file_size(), attrs: meta.file_attributes(), perm: None }
}

/// Raw 5 (access denied) and 32 (sharing violation) on a commit call mean another
/// handle holds the file; every other error passes through.
fn in_use(e: io::Error) -> io::Error {
    match e.raw_os_error() {
        Some(ERROR_ACCESS_DENIED) | Some(ERROR_SHARING_VIOLATION) => marked(OsMark::InUse),
        _ => e,
    }
}

fn wide(path: &Path) -> Vec<u16> {
    path.as_os_str().encode_wide().chain(Some(0)).collect()
}

pub(crate) struct WinDir {
    file: File,
    path: PathBuf,
}

pub(crate) struct WinFile {
    file: File,
}

pub(crate) struct WinTemp {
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

    /// The volume serial of the handle and, where the volume gives one, the 128 bit
    /// file id. A failing file-id query or an all-zero id leaves `file` empty (a
    /// volume without stable ids); a failing serial query is an error.
    fn dir_ident(&self, path: &Path) -> io::Result<DirIdent> {
        let file = open_dir(path)?;
        if !file.metadata()?.is_dir() {
            return Err(io::Error::from(io::ErrorKind::InvalidInput));
        }
        let handle = file.as_raw_handle() as *mut c_void;
        let mut serial: u32 = 0;
        // SAFETY: `handle` stays valid for the call (borrowed from `file`); `serial` is
        // a valid out pointer and every other out pointer is null with a zero size,
        // which the call documents as "not requested".
        let done = unsafe {
            GetVolumeInformationByHandleW(
                handle,
                std::ptr::null_mut(),
                0,
                &mut serial,
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                0,
            )
        };
        if done == 0 {
            return Err(io::Error::last_os_error());
        }
        let mut info = FileIdInfo { volume_serial: 0, file_id: [0; 16] };
        // SAFETY: `handle` stays valid for the call; `info` is a writable
        // `FILE_ID_INFO` and the size passed is its size.
        let done = unsafe {
            GetFileInformationByHandleEx(
                handle,
                FILE_ID_INFO_CLASS,
                (&raw mut info).cast::<c_void>(),
                std::mem::size_of::<FileIdInfo>() as u32,
            )
        };
        let id = u128::from_le_bytes(info.file_id);
        let file_id = if done == 0 || id == 0 { None } else { Some(id) };
        Ok(DirIdent { vol: u64::from(serial), file: file_id })
    }

    fn drive_type(&self, letter: u8) -> DriveType {
        let root: [u16; 4] = [u16::from(letter), u16::from(b':'), u16::from(b'\\'), 0];
        // SAFETY: `root` is NUL terminated and outlives the call.
        DriveType::from_code(unsafe { GetDriveTypeW(root.as_ptr()) })
    }
}

impl FolderWriteFs for RealFs {
    type Temp = WinTemp;

    fn create_temp(&self, dir: &WinDir, name: &OsStr, _mode: u32) -> io::Result<WinTemp> {
        let file = OpenOptions::new().write(true).create_new(true).open(dir.path.join(name))?;
        Ok(WinTemp { file })
    }

    fn write_temp(&self, temp: &mut WinTemp, bytes: &[u8]) -> io::Result<()> {
        temp.file.write_all(bytes)
    }

    fn sync_temp(&self, temp: &mut WinTemp) -> io::Result<()> {
        temp.file.sync_all()
    }

    fn set_mode(&self, _temp: &mut WinTemp, _bits: u32) -> io::Result<()> {
        Ok(())
    }

    fn final_path_temp(&self, temp: &WinTemp) -> Option<io::Result<PathBuf>> {
        Some(final_path(&temp.file))
    }

    fn open_for_delete(&self, dir: &WinDir, name: &OsStr) -> Option<io::Result<WinFile>> {
        let opened = OpenOptions::new()
            .access_mode(DELETE | FILE_READ_ATTRIBUTES)
            .share_mode(FILE_SHARE_READ | FILE_SHARE_DELETE)
            .custom_flags(WINDOWS_FILE_OPEN_FLAGS)
            .open(dir.path.join(name));
        Some(opened.map(|file| WinFile { file }).map_err(|e| match e.raw_os_error() {
            Some(ERROR_SHARING_VIOLATION) => marked(OsMark::InUse),
            _ => e,
        }))
    }

    fn rename_replace(&self, dir: &WinDir, from: &OsStr, to: &OsStr) -> io::Result<()> {
        fs::rename(dir.path.join(from), dir.path.join(to)).map_err(in_use)
    }

    fn rename_noreplace(&self, from_dir: &WinDir, from: &OsStr, to_dir: &WinDir, to: &OsStr) -> io::Result<()> {
        let existing = wide(&from_dir.path.join(from));
        let new = wide(&to_dir.path.join(to));
        // SAFETY: both buffers are NUL terminated and outlive the call; flags 0 never replaces.
        let moved = unsafe { MoveFileExW(existing.as_ptr(), new.as_ptr(), 0) };
        if moved != 0 {
            return Ok(());
        }
        let error = io::Error::last_os_error();
        Err(match error.raw_os_error() {
            Some(ERROR_FILE_EXISTS) | Some(ERROR_ALREADY_EXISTS) => marked(OsMark::Exists),
            _ => in_use(error),
        })
    }

    fn link_at(&self, _dir: &WinDir, _from: &OsStr, _to: &OsStr) -> io::Result<()> {
        Err(marked(OsMark::LinkUnsupported))
    }

    fn unlink_at(&self, dir: &WinDir, name: &OsStr) -> io::Result<()> {
        fs::remove_file(dir.path.join(name)).map_err(in_use)
    }

    fn mkdir_at(&self, dir: &WinDir, name: &OsStr) -> io::Result<()> {
        fs::create_dir(dir.path.join(name))
    }

    fn sync_dir(&self, dir: &WinDir) -> io::Result<()> {
        RealOps.sync_dir(&dir.path)
    }
}

/// The final path of a path opened as a directory handle; for host tests.
#[cfg(test)]
pub(crate) fn final_path_of(path: &Path) -> io::Result<PathBuf> {
    final_path(&open_dir(path)?)
}
