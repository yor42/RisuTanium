//! The path rules the native export and the native import openers share: the
//! text rules that need no file system, the component-wise prefix test and the
//! ancestor-identity test that catches a case-folding file system on unix.

use crate::native_import::FileId;
use std::io;
use std::path::Path;

/// The longest path text an opener looks at.
pub(crate) const MAX_PATH_BYTES: usize = 32 * 1024;

/// The rules that need no file system. A reason never carries the path.
pub(crate) fn path_text_refusal(path: &str) -> Option<&'static str> {
    if path.is_empty() {
        return Some("empty");
    }
    if path.len() > MAX_PATH_BYTES {
        return Some("too long");
    }
    if path.contains('\0') {
        return Some("contains NUL");
    }
    let path = Path::new(path);
    if !path.is_absolute() {
        return Some("not absolute");
    }
    #[cfg(windows)]
    {
        use std::path::{Component, Prefix};
        let mut components = path.components();
        match components.next() {
            Some(Component::Prefix(prefix)) => {
                if !matches!(
                    prefix.kind(),
                    Prefix::Disk(_) | Prefix::UNC(..) | Prefix::VerbatimDisk(_) | Prefix::VerbatimUNC(..)
                ) {
                    return Some("unsupported prefix");
                }
            }
            _ => return Some("unsupported prefix"),
        }
        // A colon after the prefix names an alternate data stream.
        if components.any(|component| component.as_os_str().to_string_lossy().contains(':')) {
            return Some("stream name");
        }
    }
    None
}

/// Component-wise prefix test; `fold` ignores letter case (Windows).
pub(crate) fn starts_with_components(path: &Path, root: &Path, fold: bool) -> bool {
    let same = |a: &std::ffi::OsStr, b: &std::ffi::OsStr| {
        if fold {
            a.to_string_lossy().to_lowercase() == b.to_string_lossy().to_lowercase()
        } else {
            a == b
        }
    };
    let mut walk = path.components();
    for want in root.components() {
        match walk.next() {
            Some(have) if same(have.as_os_str(), want.as_os_str()) => {}
            _ => return false,
        }
    }
    true
}

/// Whether `path` or one of its ancestors has the identity of `root`. An
/// identity that cannot be read is an error, never a mismatch.
#[cfg_attr(not(unix), allow(dead_code))]
pub(crate) fn ids_reach_root(
    path: &Path,
    root: &Path,
    id_of: impl Fn(&Path) -> io::Result<FileId>,
) -> Result<bool, ()> {
    let root_id = id_of(root).map_err(|_| ())?;
    for ancestor in path.ancestors() {
        if id_of(ancestor).map_err(|_| ())? == root_id {
            return Ok(true);
        }
    }
    Ok(false)
}

/// Whether the canonical `path` lies in or is the canonical `root`. A file
/// system that folds case (macOS) is also caught on unix by comparing the
/// identity of every ancestor with the root's.
pub(crate) fn under_root_by(
    path: &Path,
    root: &Path,
    id_of: impl Fn(&Path) -> io::Result<FileId>,
) -> Result<bool, ()> {
    if starts_with_components(path, root, cfg!(windows)) {
        return Ok(true);
    }
    #[cfg(unix)]
    {
        ids_reach_root(path, root, id_of)
    }
    #[cfg(not(unix))]
    {
        let _ = id_of;
        Ok(false)
    }
}

#[cfg(unix)]
pub(crate) fn clear_nonblocking(file: &std::fs::File) -> io::Result<()> {
    use std::os::unix::io::AsRawFd;
    let fd = file.as_raw_fd();
    // SAFETY: `fd` is owned by `file`, which outlives both calls.
    unsafe {
        let flags = libc::fcntl(fd, libc::F_GETFL);
        if flags == -1 {
            return Err(io::Error::last_os_error());
        }
        if libc::fcntl(fd, libc::F_SETFL, flags & !libc::O_NONBLOCK) == -1 {
            return Err(io::Error::last_os_error());
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;
    use std::path::PathBuf;

    fn id(n: u64) -> FileId {
        FileId(n, n, n)
    }

    fn lookup(table: &HashMap<PathBuf, FileId>) -> impl Fn(&Path) -> io::Result<FileId> + '_ {
        move |path| table.get(path).copied().ok_or_else(|| io::Error::new(io::ErrorKind::NotFound, "unknown"))
    }

    #[test]
    fn ids_reach_root_errors_when_the_root_identity_is_unreadable() {
        let table = HashMap::from([(PathBuf::from("/a/b"), id(2))]);
        assert_eq!(ids_reach_root(Path::new("/a/b"), Path::new("/root"), lookup(&table)), Err(()));
    }

    #[test]
    fn ids_reach_root_errors_when_an_ancestor_identity_is_unreadable() {
        let table = HashMap::from([(PathBuf::from("/root"), id(1)), (PathBuf::from("/a/b"), id(2))]);
        assert_eq!(ids_reach_root(Path::new("/a/b"), Path::new("/root"), lookup(&table)), Err(()));
    }

    #[test]
    fn ids_reach_root_matches_an_ancestor_with_the_root_identity() {
        let table = HashMap::from([
            (PathBuf::from("/root"), id(1)),
            (PathBuf::from("/a/b"), id(2)),
            (PathBuf::from("/a"), id(1)),
            (PathBuf::from("/"), id(3)),
        ]);
        assert_eq!(ids_reach_root(Path::new("/a/b"), Path::new("/root"), lookup(&table)), Ok(true));
    }

    #[test]
    fn ids_reach_root_answers_false_when_no_ancestor_matches() {
        let table = HashMap::from([
            (PathBuf::from("/root"), id(1)),
            (PathBuf::from("/a/b"), id(2)),
            (PathBuf::from("/a"), id(4)),
            (PathBuf::from("/"), id(3)),
        ]);
        assert_eq!(ids_reach_root(Path::new("/a/b"), Path::new("/root"), lookup(&table)), Ok(false));
    }

    #[cfg(unix)]
    #[test]
    fn under_root_by_answers_a_component_prefix_without_reading_an_identity() {
        let calls = std::cell::Cell::new(0u32);
        let counted = |_: &Path| {
            calls.set(calls.get() + 1);
            Err(io::Error::new(io::ErrorKind::Other, "unused"))
        };
        assert_eq!(under_root_by(Path::new("/root/x/y"), Path::new("/root"), counted), Ok(true));
        assert_eq!(calls.get(), 0);
    }

    #[cfg(unix)]
    #[test]
    fn under_root_by_catches_a_folded_spelling_through_the_ancestor_identity() {
        let table = HashMap::from([
            (PathBuf::from("/root"), id(1)),
            (PathBuf::from("/ROOT/x"), id(2)),
            (PathBuf::from("/ROOT"), id(1)),
            (PathBuf::from("/"), id(3)),
        ]);
        assert_eq!(under_root_by(Path::new("/ROOT/x"), Path::new("/root"), lookup(&table)), Ok(true));
    }
}
