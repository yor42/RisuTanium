//! Directory identity (D1-1b): what a grant remembers about its folder besides the
//! path, the chain of ancestors that makes "inside" and "around" checkable without a
//! path, and the class of the drive a grant root lives on.
//!
//! An identity is a volume serial plus, where the file system gives one, a file id.
//! Two directories are the same only when both file ids are present and equal: a
//! missing id never proves sameness, so identity can only add refusals at a pick. A
//! stored identity is checked again when a run opens: any mismatch refuses, and a
//! missing stored or current identity is never honoured as a match.

use std::path::Path;

use super::{Code, FResult, FolderFs};

/// Ancestors read per chain, the folder itself first.
pub(crate) const CHAIN_MAX: usize = 64;

/// The identity of one directory. There is deliberately no `PartialEq`: sameness is
/// `same_dir`, which refuses to equate two directories without file ids.
#[derive(Clone, Copy, Debug)]
pub(crate) struct DirIdent {
    pub(crate) vol: u64,
    pub(crate) file: Option<u128>,
}

/// Same volume and the same file id, both present.
pub(crate) fn same_dir(a: &DirIdent, b: &DirIdent) -> bool {
    a.vol == b.vol && matches!((a.file, b.file), (Some(x), Some(y)) if x == y)
}

/// A stored identity against the current one. A different volume or a different or
/// vanished file id is `identity-changed`; a stored identity without a file id
/// matches on the volume alone (the file system never gave one, D-11).
pub(crate) fn revalidate_ident(stored: &DirIdent, now: &DirIdent) -> FResult<()> {
    if stored.vol != now.vol {
        return Err(Code::IdentityChanged);
    }
    match (stored.file, now.file) {
        (None, _) => Ok(()),
        (Some(a), Some(b)) if a == b => Ok(()),
        (Some(_), _) => Err(Code::IdentityChanged),
    }
}

/// The identities of `canon` and its ancestors, `canon` first, at most `CHAIN_MAX`,
/// ending at the first directory whose identity cannot be read. Reads files; call it
/// outside every lock.
pub(crate) fn chain<F: FolderFs>(fs: &F, canon: &Path) -> Vec<DirIdent> {
    let mut out = Vec::new();
    for ancestor in canon.ancestors().take(CHAIN_MAX) {
        match fs.dir_ident(ancestor) {
            Ok(ident) => out.push(ident),
            Err(_) => break,
        }
    }
    out
}

/// Whether candidate C and an existing root E are the same folder or one lies inside
/// the other, by identity: E's identity is in C's chain (C inside or equal), or E's
/// chain is known and holds C's identity (C around E). A missing identity or chain
/// contributes nothing, so this answers `Yes` or "no evidence", never "disjoint".
pub(crate) fn identity_yes(
    c: Option<&DirIdent>,
    c_chain: &[DirIdent],
    e_ident: Option<&DirIdent>,
    e_chain: Option<&[DirIdent]>,
) -> bool {
    let inside = e_ident.is_some_and(|e| c_chain.iter().any(|x| same_dir(e, x)));
    let around = match (c, e_chain) {
        (Some(c), Some(chain)) => chain.iter().any(|x| same_dir(c, x)),
        _ => false,
    };
    inside || around
}

/// `GetDriveTypeW`'s answers 0 to 6.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum DriveType {
    Unknown,
    NoRoot,
    Removable,
    Fixed,
    Remote,
    CdRom,
    RamDisk,
}

impl DriveType {
    #[cfg_attr(not(windows), allow(dead_code))]
    pub(crate) fn from_code(code: u32) -> DriveType {
        match code {
            1 => DriveType::NoRoot,
            2 => DriveType::Removable,
            3 => DriveType::Fixed,
            4 => DriveType::Remote,
            5 => DriveType::CdRom,
            6 => DriveType::RamDisk,
            _ => DriveType::Unknown,
        }
    }
}

/// Where a grant root lives. Only `Local` roots are granted in this stage; a
/// `Network` root is `unusable` until the share key lands.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum GrantClass {
    Local,
    #[cfg_attr(not(any(windows, test)), allow(dead_code))]
    Network,
    #[cfg_attr(not(any(windows, test)), allow(dead_code))]
    Unusable,
}

/// Windows: a verbatim drive path is classed by its drive type (fixed, removable,
/// optical and RAM drives are Local, a remote drive is Network, anything else
/// Unusable); a verbatim UNC path is Network; a volume-GUID, device or non-verbatim
/// path is Unusable.
#[cfg(windows)]
pub(crate) fn classify_canon(canon: &Path, drive_type: impl Fn(u8) -> DriveType) -> GrantClass {
    use std::path::{Component, Prefix};
    match canon.components().next() {
        Some(Component::Prefix(prefix)) => match prefix.kind() {
            Prefix::VerbatimDisk(letter) => match drive_type(letter.to_ascii_uppercase()) {
                DriveType::Fixed | DriveType::Removable | DriveType::CdRom | DriveType::RamDisk => GrantClass::Local,
                DriveType::Remote => GrantClass::Network,
                DriveType::Unknown | DriveType::NoRoot => GrantClass::Unusable,
            },
            Prefix::VerbatimUNC(..) => GrantClass::Network,
            _ => GrantClass::Unusable,
        },
        _ => GrantClass::Unusable,
    }
}

/// Unix desktop keeps the path rule: it has no network class and a Unix path has no
/// prefix to classify, so every canon is Local.
#[cfg(not(windows))]
pub(crate) fn classify_canon(_canon: &Path, _drive_type: impl Fn(u8) -> DriveType) -> GrantClass {
    GrantClass::Local
}

// ---------------------------------------------------------------------------
// The file spelling of an identity
// ---------------------------------------------------------------------------

/// 16 lower-case hex digits.
pub(crate) fn vol_hex(vol: u64) -> String {
    format!("{vol:016x}")
}

/// 32 lower-case hex digits.
pub(crate) fn file_hex(file: u128) -> String {
    format!("{file:032x}")
}

fn lower_hex(text: &str, digits: usize) -> bool {
    text.len() == digits && text.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

/// Exactly 16 lower-case hex digits.
pub(crate) fn parse_vol(text: &str) -> Option<u64> {
    if lower_hex(text, 16) {
        u64::from_str_radix(text, 16).ok()
    } else {
        None
    }
}

/// Exactly 32 lower-case hex digits.
pub(crate) fn parse_file(text: &str) -> Option<u128> {
    if lower_hex(text, 32) {
        u128::from_str_radix(text, 16).ok()
    } else {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ident(vol: u64, file: Option<u128>) -> DirIdent {
        DirIdent { vol, file }
    }

    #[test]
    fn folder_grant_i1_same_dir_needs_both_file_ids() {
        assert!(same_dir(&ident(1, Some(7)), &ident(1, Some(7))));
        assert!(!same_dir(&ident(1, Some(7)), &ident(1, Some(8))));
        assert!(!same_dir(&ident(1, Some(7)), &ident(2, Some(7))));
        assert!(!same_dir(&ident(1, None), &ident(1, None)), "two missing file ids prove nothing");
        assert!(!same_dir(&ident(1, Some(7)), &ident(1, None)));
        assert!(!same_dir(&ident(1, None), &ident(1, Some(7))));
    }

    #[test]
    fn folder_grant_i2_revalidate_ident_rules() {
        let stored = ident(1, Some(7));
        assert_eq!(revalidate_ident(&stored, &ident(1, Some(7))), Ok(()));
        assert_eq!(revalidate_ident(&stored, &ident(2, Some(7))), Err(Code::IdentityChanged));
        assert_eq!(revalidate_ident(&stored, &ident(1, Some(8))), Err(Code::IdentityChanged));
        assert_eq!(revalidate_ident(&stored, &ident(1, None)), Err(Code::IdentityChanged));
        let bare = ident(1, None);
        assert_eq!(revalidate_ident(&bare, &ident(1, None)), Ok(()));
        assert_eq!(revalidate_ident(&bare, &ident(1, Some(9))), Ok(()));
        assert_eq!(revalidate_ident(&bare, &ident(2, None)), Err(Code::IdentityChanged));
    }

    /// A scratch directory under the temp directory, removed on drop.
    struct Scratch(std::path::PathBuf);

    impl Scratch {
        fn new() -> Scratch {
            let path = std::env::temp_dir().join(format!("risu-folder-ident-{}", uuid::Uuid::new_v4().simple()));
            std::fs::create_dir_all(&path).expect("create the scratch directory");
            Scratch(std::fs::canonicalize(&path).expect("canonicalize the scratch directory"))
        }
    }

    impl Drop for Scratch {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn folder_grant_w_i1_real_dir_ident_stable_and_new_after_recreate() {
        #[cfg(windows)]
        {
            use crate::folder_fs::RealFs;
            let scratch = Scratch::new();
            let dir = scratch.0.join("d");
            std::fs::create_dir(&dir).unwrap();
            let first = RealFs.dir_ident(&dir).expect("a directory has an identity");
            if first.file.is_none() {
                // A fixed drive (NTFS, ReFS) always gives a file id; only another volume may not.
                let fixed = match scratch.0.components().next() {
                    Some(std::path::Component::Prefix(prefix)) => match prefix.kind() {
                        std::path::Prefix::VerbatimDisk(letter) => {
                            RealFs.drive_type(letter.to_ascii_uppercase()) == DriveType::Fixed
                        }
                        _ => false,
                    },
                    _ => false,
                };
                assert!(!fixed, "a fixed drive gives a directory a file id");
                return println!("SKIPPED folder_grant_w_i1: this volume gives no file id");
            }
            let again = RealFs.dir_ident(&dir).unwrap();
            assert!(same_dir(&first, &again), "the same directory reads the same identity");
            std::fs::remove_dir(&dir).unwrap();
            std::fs::create_dir(&dir).unwrap();
            let after = RealFs.dir_ident(&dir).unwrap();
            assert_eq!(after.vol, first.vol, "the volume is the same");
            assert!(!same_dir(&first, &after), "a recreated directory is another directory");
            assert_eq!(revalidate_ident(&first, &after), Err(Code::IdentityChanged));
            let file = scratch.0.join("f.txt");
            std::fs::write(&file, b"x").unwrap();
            assert!(RealFs.dir_ident(&file).is_err(), "a file has no directory identity");
            assert!(RealFs.dir_ident(&scratch.0.join("missing")).is_err());
        }
        #[cfg(not(windows))]
        println!("SKIPPED folder_grant_w_i1_real_dir_ident_stable_and_new_after_recreate: Windows file ids");
    }

    #[test]
    fn folder_grant_w_i2_real_drive_type_of_temp_drive_is_fixed() {
        #[cfg(windows)]
        {
            use std::path::Component;

            use crate::folder_fs::RealFs;
            let scratch = Scratch::new();
            let Some(Component::Prefix(prefix)) = scratch.0.components().next() else {
                return println!("SKIPPED folder_grant_w_i2: the temp directory has no drive prefix");
            };
            let std::path::Prefix::VerbatimDisk(letter) = prefix.kind() else {
                return println!("SKIPPED folder_grant_w_i2: the temp directory is not on a verbatim drive path");
            };
            let kind = RealFs.drive_type(letter.to_ascii_uppercase());
            if kind != DriveType::Fixed {
                return println!("SKIPPED folder_grant_w_i2: the temp drive is {kind:?}, not Fixed");
            }
            assert_eq!(RealFs.grant_class(&scratch.0), GrantClass::Local);
            // The volume serial of a directory is the drive root's.
            let root = format!("{}\\", prefix.as_os_str().to_string_lossy());
            let here = RealFs.dir_ident(&scratch.0).unwrap();
            let there = RealFs.dir_ident(Path::new(&root)).expect("the drive root has an identity");
            assert_eq!(here.vol, there.vol);
            // The serial is the volume query's 32 bit one, not the wider one of the file-id query.
            assert!(here.vol <= u64::from(u32::MAX), "{:#x}", here.vol);
        }
        #[cfg(not(windows))]
        println!("SKIPPED folder_grant_w_i2_real_drive_type_of_temp_drive_is_fixed: Windows drive types");
    }

    #[test]
    fn folder_grant_u_i1_real_unix_dir_ident_is_dev_ino() {
        #[cfg(unix)]
        {
            use std::os::unix::fs::MetadataExt;

            use crate::folder_fs::RealFs;
            let scratch = Scratch::new();
            let meta = std::fs::metadata(&scratch.0).unwrap();
            let ident = RealFs.dir_ident(&scratch.0).expect("a directory has an identity");
            assert_eq!(ident.vol, meta.dev());
            assert_eq!(ident.file, Some(u128::from(meta.ino())));
            let file = scratch.0.join("f.txt");
            std::fs::write(&file, b"x").unwrap();
            assert!(RealFs.dir_ident(&file).is_err());
            assert!(RealFs.dir_ident(&scratch.0.join("missing")).is_err());
        }
        #[cfg(not(unix))]
        println!("SKIPPED folder_grant_u_i1_real_unix_dir_ident_is_dev_ino: Unix st_dev and st_ino");
    }

    #[test]
    fn folder_grant_i4_hex_spelling_is_strict() {
        assert_eq!(vol_hex(0xab), "00000000000000ab");
        assert_eq!(file_hex(0xab), format!("{:030}ab", 0));
        assert_eq!(parse_vol("00000000000000ab"), Some(0xab));
        assert_eq!(parse_file(&file_hex(u128::MAX)), Some(u128::MAX));
        for bad in ["", "ab", "00000000000000AB", "00000000000000ag", "000000000000000ab", " 0000000000000ab"] {
            assert_eq!(parse_vol(bad), None, "{bad:?}");
        }
        for bad in [String::new(), "ab".to_owned(), file_hex(1).to_uppercase().replace('0', "A"), format!("{}0", file_hex(1))] {
            assert_eq!(parse_file(&bad), None, "{bad:?}");
        }
    }
}
