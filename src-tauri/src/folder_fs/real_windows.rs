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

use super::ident::{DirIdent, DriveType, LocalVolume};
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
    fn GetLogicalDrives() -> u32;
    fn GetComputerNameExW(kind: i32, buffer: *mut u16, size: *mut u32) -> i32;
    fn FindFirstVolumeW(name: *mut u16, length: u32) -> *mut c_void;
    fn FindNextVolumeW(find: *mut c_void, name: *mut u16, length: u32) -> i32;
    fn FindVolumeClose(find: *mut c_void) -> i32;
    fn GetVolumePathNamesForVolumeNameW(
        volume: *const u16,
        names: *mut u16,
        length: u32,
        needed: *mut u32,
    ) -> i32;
}

// Win32 error numbers the volume reads name.
const ERROR_NO_MORE_FILES: i32 = 18;
const ERROR_NOT_READY: i32 = 21;
const ERROR_MORE_DATA: i32 = 234;
const ERROR_NO_MEDIA_IN_DRIVE: i32 = 1112;

/// `COMPUTER_NAME_FORMAT`: `ComputerNameNetBIOS`, `ComputerNameDnsHostname` and
/// `ComputerNameDnsFullyQualified`.
const COMPUTER_NAME_FORMATS: [i32; 3] = [0, 1, 3];

/// `INVALID_HANDLE_VALUE`.
fn invalid_handle() -> *mut c_void {
    usize::MAX as *mut c_void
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
        let serial = volume_serial(&file)?;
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

    /// NetBIOS, DNS host and fully qualified names of this PC, each once. A format the
    /// OS cannot answer is skipped: the serial comparison still covers this PC.
    fn host_names(&self) -> Vec<String> {
        let mut names: Vec<String> = Vec::new();
        for kind in COMPUTER_NAME_FORMATS {
            if let Some(name) = computer_name(kind) {
                if !name.is_empty() && !names.contains(&name) {
                    names.push(name);
                }
            }
        }
        names
    }

    fn local_volumes(&self) -> io::Result<Vec<LocalVolume>> {
        let mut volumes = guid_reads()?;
        volumes.extend(letter_reads()?);
        Ok(volumes)
    }
}

/// The 32 bit serial of the volume a handle lives on.
fn volume_serial(file: &File) -> io::Result<u32> {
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
    Ok(serial)
}

/// One computer name of `kind`, with the two-call protocol: a too small buffer answers
/// `ERROR_MORE_DATA` and the size it needs.
fn computer_name(kind: i32) -> Option<String> {
    let mut buffer: Vec<u16> = vec![0; 256];
    for _ in 0..3 {
        let mut size = buffer.len() as u32;
        // SAFETY: `buffer` has `size` writable u16 elements and `size` is a valid in/out pointer.
        let done = unsafe { GetComputerNameExW(kind, buffer.as_mut_ptr(), &mut size) };
        if done != 0 {
            return Some(String::from_utf16_lossy(&buffer[..size as usize]));
        }
        if io::Error::last_os_error().raw_os_error() != Some(ERROR_MORE_DATA) {
            return None;
        }
        buffer.resize(size as usize + 1, 0);
    }
    None
}

/// What a failed read of a volume's serial means. Only "not ready" and "no media in
/// drive" are no medium; every other failure leaves the volume unreadable.
fn volume_after_read_error(raw: Option<i32>) -> LocalVolume {
    match raw {
        Some(ERROR_NOT_READY) | Some(ERROR_NO_MEDIA_IN_DRIVE) => LocalVolume::NoMedia,
        _ => LocalVolume::Unreadable,
    }
}

/// What reading the serial of the volume rooted at `root` gave.
fn read_volume(root: &Path) -> LocalVolume {
    match open_dir(root).and_then(|file| volume_serial(&file)) {
        Ok(serial) => LocalVolume::Serial(u64::from(serial)),
        Err(e) => volume_after_read_error(e.raw_os_error()),
    }
}

/// Closes a volume-enumeration handle on every path.
struct VolumeFind(*mut c_void);

impl Drop for VolumeFind {
    fn drop(&mut self) {
        // SAFETY: the handle came from `FindFirstVolumeW` and is closed once, here.
        unsafe {
            FindVolumeClose(self.0);
        }
    }
}

/// `ERROR_NO_MORE_FILES` is the only way a volume enumeration ends without a failure.
fn ends_enumeration(raw: Option<i32>) -> bool {
    raw == Some(ERROR_NO_MORE_FILES)
}

/// A path-name call that answers `ERROR_MORE_DATA` with a larger size is retried with
/// that size; every other failure, or a size that would not grow the buffer, is final.
fn wants_larger_buffer(raw: Option<i32>, needed: usize, have: usize) -> bool {
    raw == Some(ERROR_MORE_DATA) && needed > have
}

/// Whether the volume named `volume` (NUL terminated, `\\?\Volume{...}\`) has a mount
/// point; the mount manager's list is empty for an unmounted volume.
fn has_mount_point(volume: &[u16]) -> io::Result<bool> {
    let mut names: Vec<u16> = vec![0; 261];
    loop {
        let mut needed: u32 = 0;
        // SAFETY: `volume` is NUL terminated, `names` has `length` writable u16
        // elements and `needed` is a valid out pointer.
        let done = unsafe {
            GetVolumePathNamesForVolumeNameW(volume.as_ptr(), names.as_mut_ptr(), names.len() as u32, &mut needed)
        };
        if done != 0 {
            return Ok(names[0] != 0);
        }
        let error = io::Error::last_os_error();
        if !wants_larger_buffer(error.raw_os_error(), needed as usize, names.len()) {
            return Err(error);
        }
        names.resize(needed as usize, 0);
    }
}

/// The four OS steps of the volume enumeration, so the rules around them run against a
/// scripted source in a test. A name is the volume GUID path without its terminator.
trait VolumeSteps {
    /// The first volume; `Ok(None)` when there is none.
    fn first(&mut self) -> io::Result<Option<Vec<u16>>>;
    /// The next volume; `Ok(None)` at the end of the enumeration.
    fn next(&mut self) -> io::Result<Option<Vec<u16>>>;
    /// Whether the volume has a mount point.
    fn mount_point(&self, name: &[u16]) -> io::Result<bool>;
    fn read(&self, root: &Path) -> LocalVolume;
}

/// A volume with no mount point is skipped (nothing can be shared by a path into it).
/// One whose mount points cannot be listed is `Unreadable`, never skipped. A failure of
/// the enumeration itself is an error.
fn enumerate_volumes(steps: &mut impl VolumeSteps) -> io::Result<Vec<LocalVolume>> {
    let mut out = Vec::new();
    let mut name = steps.first()?;
    while let Some(volume) = name {
        match steps.mount_point(&volume) {
            Ok(false) => {}
            Ok(true) => out.push(steps.read(Path::new(&OsString::from_wide(&volume)))),
            Err(_) => out.push(LocalVolume::Unreadable),
        }
        name = steps.next()?;
    }
    Ok(out)
}

/// The Win32 enumeration: `FindFirstVolumeW`, `FindNextVolumeW` and the path names of
/// each volume.
struct Win32Volumes {
    find: Option<VolumeFind>,
    name: Vec<u16>,
}

impl Win32Volumes {
    fn current(&self) -> io::Result<Option<Vec<u16>>> {
        match self.name.iter().position(|unit| *unit == 0) {
            Some(end) => Ok(Some(self.name[..end].to_vec())),
            None => Err(io::Error::from(io::ErrorKind::InvalidData)),
        }
    }
}

impl VolumeSteps for Win32Volumes {
    fn first(&mut self) -> io::Result<Option<Vec<u16>>> {
        // SAFETY: `name` has `length` writable u16 elements.
        let find = unsafe { FindFirstVolumeW(self.name.as_mut_ptr(), self.name.len() as u32) };
        if find == invalid_handle() {
            let error = io::Error::last_os_error();
            return if ends_enumeration(error.raw_os_error()) { Ok(None) } else { Err(error) };
        }
        self.find = Some(VolumeFind(find));
        self.current()
    }

    fn next(&mut self) -> io::Result<Option<Vec<u16>>> {
        let Some(find) = &self.find else {
            return Ok(None);
        };
        // SAFETY: `find` is a live enumeration handle and `name` has `length` writable u16 elements.
        let more = unsafe { FindNextVolumeW(find.0, self.name.as_mut_ptr(), self.name.len() as u32) };
        if more == 0 {
            let error = io::Error::last_os_error();
            return if ends_enumeration(error.raw_os_error()) { Ok(None) } else { Err(error) };
        }
        self.current()
    }

    fn mount_point(&self, name: &[u16]) -> io::Result<bool> {
        let mut terminated = name.to_vec();
        terminated.push(0);
        has_mount_point(&terminated)
    }

    fn read(&self, root: &Path) -> LocalVolume {
        read_volume(root)
    }
}

/// Every volume the mount manager lists, by volume GUID.
pub(crate) fn guid_reads() -> io::Result<Vec<LocalVolume>> {
    enumerate_volumes(&mut Win32Volumes { find: None, name: vec![0; 261] })
}

/// Every Local-type drive letter, read by its drive root. A remote letter is never
/// opened. This covers a letter the mount manager does not list.
pub(crate) fn letter_reads() -> io::Result<Vec<LocalVolume>> {
    // SAFETY: no arguments.
    let mask = unsafe { GetLogicalDrives() };
    if mask == 0 {
        return Err(io::Error::last_os_error());
    }
    let mut out = Vec::new();
    for at in 0..26u8 {
        if mask & (1 << at) == 0 {
            continue;
        }
        let letter = b'A' + at;
        if matches!(
            RealFs.drive_type(letter),
            DriveType::Fixed | DriveType::Removable | DriveType::CdRom | DriveType::RamDisk
        ) {
            out.push(read_volume(Path::new(&format!(r"\\?\{}:\", char::from(letter)))));
        }
    }
    Ok(out)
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

#[cfg(test)]
mod tests {
    use std::collections::VecDeque;

    use super::*;

    #[test]
    fn folder_grant_w_v3_only_no_medium_errors_are_no_media() {
        for raw in [ERROR_NOT_READY, ERROR_NO_MEDIA_IN_DRIVE] {
            assert_eq!(volume_after_read_error(Some(raw)), LocalVolume::NoMedia, "{raw}");
        }
        // Access denied, a locked or unformatted volume, a sharing violation and no code at all.
        for raw in [Some(5), Some(32), Some(1005), Some(1392), None] {
            assert_eq!(volume_after_read_error(raw), LocalVolume::Unreadable, "{raw:?}");
        }
    }

    #[test]
    fn folder_grant_w_v3_the_enumeration_and_the_path_name_retry_rules() {
        assert!(ends_enumeration(Some(ERROR_NO_MORE_FILES)));
        for raw in [Some(ERROR_MORE_DATA), Some(5), Some(0), None] {
            assert!(!ends_enumeration(raw), "{raw:?}");
        }
        assert!(wants_larger_buffer(Some(ERROR_MORE_DATA), 300, 261));
        assert!(!wants_larger_buffer(Some(ERROR_MORE_DATA), 200, 261), "a size that does not grow the buffer is final");
        assert!(!wants_larger_buffer(Some(5), 300, 261));
        assert!(!wants_larger_buffer(None, 300, 261));
    }

    /// A scripted enumeration: each volume's mount-point answer, then how the end comes.
    struct Script {
        volumes: VecDeque<(&'static str, io::Result<bool>)>,
        first_fails: bool,
        then_fails: bool,
        mounts: std::cell::RefCell<VecDeque<io::Result<bool>>>,
        read: LocalVolume,
        reads: std::cell::Cell<usize>,
    }

    impl Script {
        fn new(volumes: Vec<(&'static str, io::Result<bool>)>) -> Script {
            Script {
                volumes: volumes.into(),
                first_fails: false,
                then_fails: false,
                mounts: std::cell::RefCell::new(VecDeque::new()),
                read: LocalVolume::Serial(7),
                reads: std::cell::Cell::new(0),
            }
        }

        fn take(&mut self) -> io::Result<Option<Vec<u16>>> {
            match self.volumes.pop_front() {
                Some((name, mount)) => {
                    self.mounts.borrow_mut().push_back(mount);
                    Ok(Some(name.encode_utf16().collect()))
                }
                None if self.then_fails => Err(io::Error::from_raw_os_error(5)),
                None => Ok(None),
            }
        }
    }

    impl VolumeSteps for Script {
        fn first(&mut self) -> io::Result<Option<Vec<u16>>> {
            if self.first_fails {
                return Err(io::Error::from_raw_os_error(5));
            }
            self.take()
        }

        fn next(&mut self) -> io::Result<Option<Vec<u16>>> {
            self.take()
        }

        fn mount_point(&self, _name: &[u16]) -> io::Result<bool> {
            self.mounts.borrow_mut().pop_front().expect("one answer per volume")
        }

        fn read(&self, _root: &Path) -> LocalVolume {
            self.reads.set(self.reads.get() + 1);
            self.read
        }
    }

    #[test]
    fn folder_grant_w_v3_volumes_without_a_mount_point_are_skipped_and_unlistable_ones_are_unreadable() {
        let mut script = Script::new(vec![
            ("a", Ok(true)),
            ("b", Ok(false)),
            ("c", Err(io::Error::from_raw_os_error(5))),
            ("d", Ok(true)),
        ]);
        assert_eq!(
            enumerate_volumes(&mut script).expect("the enumeration ends"),
            vec![LocalVolume::Serial(7), LocalVolume::Unreadable, LocalVolume::Serial(7)]
        );
        assert_eq!(script.reads.get(), 2, "an unmounted volume is never opened");
        assert_eq!(enumerate_volumes(&mut Script::new(Vec::new())).expect("none"), Vec::new());
    }

    #[test]
    fn folder_grant_w_v3_a_failed_enumeration_is_an_error_not_a_shorter_list() {
        let mut first = Script::new(vec![("a", Ok(true))]);
        first.first_fails = true;
        assert!(enumerate_volumes(&mut first).is_err());
        let mut later = Script::new(vec![("a", Ok(true)), ("b", Ok(true))]);
        later.then_fails = true;
        assert!(enumerate_volumes(&mut later).is_err(), "a failure after some volumes is no end");
    }
}
