//! Directory identity (D1-1b): what a grant remembers about its folder besides the
//! path, the chain of ancestors that makes "inside" and "around" checkable without a
//! path, and the class of the drive a grant root lives on.
//!
//! An identity is a volume serial plus, where the file system gives one, a file id.
//! Two directories are the same only when both file ids are present and equal: a
//! missing id never proves sameness, so identity can only add refusals at a pick. A
//! stored identity is checked again when a run opens: any mismatch refuses, and a
//! missing stored or current identity is never honoured as a match.

use std::io;
use std::net::IpAddr;
use std::path::{Component, Path, Prefix};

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

/// Where a grant root lives. A `Network` root is subject to the share rule and the
/// this-PC rules (`network_candidate`, `share_conflict`); an `Unusable` root is
/// refused at both picks.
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
// The network share rules
// ---------------------------------------------------------------------------

/// The drive types of A to Z, read once per command. Every class and share decision
/// of that command is text work over this snapshot: it reads no file, so it can run
/// under the locks, and an existing root is never probed.
#[derive(Clone, Debug)]
pub(crate) struct NetView {
    kind: ViewKind,
}

#[derive(Clone, Debug)]
enum ViewKind {
    Drives([DriveType; 26]),
    /// The fake's model of logical canons: a canon under a `network` prefix is a
    /// share whose host is the prefix's first component, under an `unusable` prefix
    /// it is unusable.
    #[cfg(test)]
    Listed { network: Vec<std::path::PathBuf>, unusable: Vec<std::path::PathBuf> },
}

/// The share a Network canon lives on: the key two canons of one share have in
/// common, and the server the key names where the canon spells one.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct NetRoot {
    pub(crate) key: String,
    pub(crate) host: Option<String>,
}

fn drive_of(types: &[DriveType; 26], letter: u8) -> DriveType {
    letter.checked_sub(b'A').and_then(|at| types.get(usize::from(at))).copied().unwrap_or(DriveType::Unknown)
}

impl NetView {
    pub(crate) fn from_drives(types: [DriveType; 26]) -> NetView {
        NetView { kind: ViewKind::Drives(types) }
    }

    #[cfg(test)]
    pub(crate) fn listed(network: Vec<std::path::PathBuf>, unusable: Vec<std::path::PathBuf>) -> NetView {
        NetView { kind: ViewKind::Listed { network, unusable } }
    }

    /// Where a canon lives, from its text and the snapshot alone.
    pub(crate) fn class(&self, canon: &Path) -> GrantClass {
        match &self.kind {
            ViewKind::Drives(types) => classify_canon(canon, |letter| drive_of(types, letter)),
            #[cfg(test)]
            ViewKind::Listed { network, unusable } => {
                if unusable.iter().any(|prefix| canon.starts_with(prefix)) {
                    GrantClass::Unusable
                } else if network.iter().any(|prefix| canon.starts_with(prefix)) {
                    GrantClass::Network
                } else {
                    GrantClass::Local
                }
            }
        }
    }

    /// The share of a canon that lives on one, else `None`. A verbatim UNC canon's key
    /// is its whole first component (`\\?\UNC\server\share`), and its host is the
    /// server; a verbatim drive canon on a remote drive has the drive as its key and
    /// no host.
    pub(crate) fn net_root(&self, canon: &Path) -> Option<NetRoot> {
        match &self.kind {
            ViewKind::Drives(types) => {
                let Some(Component::Prefix(prefix)) = canon.components().next() else {
                    return None;
                };
                let key = prefix.as_os_str().to_string_lossy().into_owned();
                match prefix.kind() {
                    Prefix::VerbatimUNC(server, _) => {
                        Some(NetRoot { key, host: Some(server.to_string_lossy().into_owned()) })
                    }
                    Prefix::VerbatimDisk(letter)
                        if drive_of(types, letter.to_ascii_uppercase()) == DriveType::Remote =>
                    {
                        Some(NetRoot { key, host: None })
                    }
                    _ => None,
                }
            }
            #[cfg(test)]
            ViewKind::Listed { network, .. } => network.iter().find(|prefix| canon.starts_with(prefix)).map(|prefix| NetRoot {
                key: prefix.to_string_lossy().into_owned(),
                host: prefix.components().find_map(|part| match part {
                    Component::Normal(name) => Some(name.to_string_lossy().into_owned()),
                    _ => None,
                }),
            }),
        }
    }
}

/// Two share keys name one share when they are equal under the case fold the path
/// rules use (`walk::starts_with_components`).
pub(crate) fn same_share(a: &str, b: &str) -> bool {
    a.to_lowercase() == b.to_lowercase()
}

/// The host of a share as the name rules read it: a WebDAV `@...` suffix and IPv6
/// brackets removed, case folded.
fn host_core(host: &str) -> String {
    let name = host.split('@').next().unwrap_or(host);
    name.trim_start_matches('[').trim_end_matches(']').to_lowercase()
}

/// A loopback name or address, or one of this PC's own names.
pub(crate) fn host_is_this_pc(host: &str, own_names: &[String]) -> bool {
    let core = host_core(host);
    if core == "localhost" {
        return true;
    }
    match core.parse::<IpAddr>() {
        Ok(IpAddr::V4(v4)) if v4.is_loopback() => return true,
        Ok(IpAddr::V6(v6)) if v6.is_loopback() || v6.to_ipv4_mapped().is_some_and(|v4| v4.is_loopback()) => return true,
        _ => {}
    }
    own_names.iter().any(|name| name.to_lowercase() == core)
}

/// A WSL file-system host.
pub(crate) fn host_is_wsl(host: &str) -> bool {
    let core = host_core(host);
    core == "wsl.localhost" || core == "wsl$"
}

/// The refusal a host's name alone gives a candidate, the one list both the picks and
/// the share count read.
pub(crate) fn host_name_refusal(host: &str, own_names: &[String]) -> Option<Code> {
    if host_is_wsl(host) {
        Some(Code::WslFolder)
    } else if host_is_this_pc(host, own_names) {
        Some(Code::ThisPc)
    } else {
        None
    }
}

/// Whether a root is the network share in use. A root whose host a pick refuses by
/// name (this PC, WSL) is not: it cannot be a second share, and counting it would
/// refuse every other share on a path no pick admits. With no own names known a
/// root on an own name counts (fail closed). A root with no host (a remote drive)
/// counts.
pub(crate) fn counts_as_share_in_use(root: &NetRoot, own_names: &[String]) -> bool {
    root.host.as_deref().map_or(true, |host| host_name_refusal(host, own_names).is_none())
}

/// Whether any counted root of `nets` is on another share than `key`.
pub(crate) fn nets_conflict<'a>(key: &str, nets: impl IntoIterator<Item = &'a NetRoot>, own_names: &[String]) -> bool {
    nets.into_iter().any(|root| counts_as_share_in_use(root, own_names) && !same_share(&root.key, key))
}

/// Whether any counted root among `canons` is on another share than `key`. Text
/// only: it reads no file, so it may run under the locks.
pub(crate) fn share_conflict<'a>(
    key: &str,
    canons: impl IntoIterator<Item = &'a str>,
    view: &NetView,
    own_names: &[String],
) -> bool {
    let nets: Vec<NetRoot> = canons.into_iter().filter_map(|canon| view.net_root(Path::new(canon))).collect();
    nets_conflict(key, &nets, own_names)
}

/// What reading one mounted local volume gave.
#[cfg_attr(not(any(windows, test)), allow(dead_code))]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum LocalVolume {
    Serial(u64),
    /// No medium in the drive: nothing to compare.
    NoMedia,
    /// Mounted, and its serial could not be read.
    Unreadable,
}

/// A candidate serial against every mounted local volume. A match is `this-pc`.
/// Otherwise a failed enumeration or any unreadable volume is `unverifiable`: the
/// comparison could not be made, and a candidate is never admitted unchecked.
pub(crate) fn this_pc_by_serial(vol: u64, volumes: &io::Result<Vec<LocalVolume>>) -> FResult<()> {
    let volumes = volumes.as_ref().map_err(|_| Code::Unverifiable)?;
    if volumes.iter().any(|volume| *volume == LocalVolume::Serial(vol)) {
        return Err(Code::ThisPc);
    }
    if volumes.iter().any(|volume| *volume == LocalVolume::Unreadable) {
        return Err(Code::Unverifiable);
    }
    Ok(())
}

/// A Network candidate against the rules of this PC, in order: a WSL host, this PC's
/// host names, an unreadable identity, then the serial against the local volumes.
/// `own_names` is read once by the caller. It returns the candidate's share key.
/// Volumes are read only here, so a Local candidate never enumerates them.
pub(crate) fn network_candidate<F: FolderFs>(
    fs: &F,
    view: &NetView,
    canon: &Path,
    ident: Option<&DirIdent>,
    own_names: &[String],
) -> FResult<String> {
    let root = view.net_root(canon).ok_or(Code::Unusable)?;
    if let Some(code) = root.host.as_deref().and_then(|host| host_name_refusal(host, own_names)) {
        return Err(code);
    }
    let ident = ident.ok_or(Code::Unverifiable)?;
    this_pc_by_serial(ident.vol, &fs.local_volumes())?;
    Ok(root.key)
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

    fn own() -> Vec<String> {
        vec!["OWNPC".to_owned(), "ownpc.corp.local".to_owned()]
    }

    #[test]
    fn folder_grant_n26u_host_is_this_pc_and_wsl_rules() {
        for host in [
            "localhost",
            "LOCALHOST",
            "127.0.0.1",
            "127.1.2.3",
            "::1",
            "[::1]",
            "::ffff:127.0.0.1",
            "ownpc",
            "OwnPC",
            "OWNPC.CORP.LOCAL",
        ] {
            assert!(host_is_this_pc(host, &own()), "{host}");
            assert!(!host_is_wsl(host), "{host}");
        }
        for host in ["nas", "10.0.0.1", "192.168.0.5", "128.0.0.1", "::2", "ownpc2", "wsl.localhost", "wsl$", "localhost.example"] {
            assert!(!host_is_this_pc(host, &own()), "{host}");
        }
        // With no own names known, an own name is just a name.
        assert!(!host_is_this_pc("ownpc", &[]));
        for host in ["wsl.localhost", "WSL.LOCALHOST", "wsl$", "WSL$"] {
            assert!(host_is_wsl(host), "{host}");
        }
        for host in ["localhost", "nas", "wsl", "wsl.localhost.example"] {
            assert!(!host_is_wsl(host), "{host}");
        }
    }

    #[test]
    fn folder_grant_n26u_a_webdav_suffix_is_not_part_of_the_host() {
        for host in ["localhost@SSL@443", "localhost@8080", "127.0.0.1@8080", "ownpc@SSL"] {
            assert!(host_is_this_pc(host, &own()), "{host}");
        }
        assert!(host_is_wsl("wsl.localhost@SSL"));
        for host in ["nas@8080", "nas@SSL@443", "10.0.0.1@8080"] {
            assert!(!host_is_this_pc(host, &own()), "{host}");
            assert!(!host_is_wsl(host), "{host}");
        }
    }

    #[test]
    fn folder_grant_n26u_the_share_count_excludes_exactly_the_hosts_a_pick_refuses_by_name() {
        use crate::folder_fs::fake::{logical, Fake, FinalMode};

        let fake = Fake::new(FinalMode::Some);
        let hosts = [
            "localhost",
            "LocalHost@SSL@443",
            "127.0.0.1",
            "127.9.9.9",
            "[::1]",
            "::ffff:127.0.0.1",
            "ownpc",
            "OWNPC.corp.local",
            "wsl.localhost",
            "WSL$",
            "nas",
            "nas@8080",
            "10.0.0.1",
            "ownpc.example",
            "localhostx",
        ];
        let mut refused = 0;
        for host in hosts {
            let share = format!("/{host}/s");
            fake.dir(&format!("{share}/x"));
            let view = NetView::listed(vec![logical(&share)], Vec::new());
            let root = view.net_root(&logical(&format!("{share}/x"))).expect("the fake share is a net root");
            assert_eq!(root.host.as_deref(), Some(host));
            let by_name = host_name_refusal(host, &own());
            refused += usize::from(by_name.is_some());
            assert_eq!(counts_as_share_in_use(&root, &own()), by_name.is_none(), "{host}");
            let ident = fake.dir_ident(&logical(&format!("{share}/x"))).ok();
            let candidate = network_candidate(&fake, &view, &logical(&format!("{share}/x")), ident.as_ref(), &own());
            match by_name {
                Some(code) => assert_eq!(candidate, Err(code), "{host}"),
                None => assert_eq!(candidate, Ok(root.key.clone()), "{host}"),
            }
        }
        assert_eq!(refused, 10, "the table holds ten refused and five counted hosts");
    }

    #[test]
    fn folder_grant_n26u_a_host_less_remote_drive_root_counts_as_a_share_in_use() {
        let root = NetRoot { key: r"\\?\Z:".into(), host: None };
        assert!(counts_as_share_in_use(&root, &[]));
        assert!(counts_as_share_in_use(&root, &own()));
    }

    #[test]
    fn folder_grant_n26u_this_pc_by_serial_rules() {
        let ok = |volumes: &[LocalVolume]| this_pc_by_serial(7, &Ok(volumes.to_vec()));
        assert_eq!(ok(&[]), Ok(()));
        assert_eq!(ok(&[LocalVolume::Serial(8), LocalVolume::NoMedia]), Ok(()));
        assert_eq!(ok(&[LocalVolume::Serial(8), LocalVolume::Serial(7)]), Err(Code::ThisPc));
        assert_eq!(ok(&[LocalVolume::Unreadable, LocalVolume::Serial(8)]), Err(Code::Unverifiable));
        assert_eq!(ok(&[LocalVolume::Unreadable, LocalVolume::Serial(7)]), Err(Code::ThisPc), "a match wins");
        assert_eq!(this_pc_by_serial(7, &Err(io::Error::from(io::ErrorKind::Other))), Err(Code::Unverifiable));
    }

    #[test]
    fn folder_grant_n24u_same_share_is_a_case_folded_key_comparison() {
        assert!(same_share(r"\\?\UNC\Nas\Share", r"\\?\UNC\nas\share"));
        assert!(!same_share(r"\\?\UNC\nas\home", r"\\?\UNC\nas\homes"));
        assert!(!same_share(r"\\?\UNC\nas\s", r"\\?\UNC\192.168.0.5\s"));
    }

    #[test]
    fn folder_grant_n28b_share_key_is_whole_unc_prefix() {
        if !cfg!(windows) {
            return println!("SKIPPED folder_grant_n28b_share_key_is_whole_unc_prefix: Windows path syntax");
        }
        let mut types = [DriveType::Fixed; 26];
        types[usize::from(b'Z' - b'A')] = DriveType::Remote;
        let view = NetView::from_drives(types);
        let root = |canon: &str| view.net_root(Path::new(canon));
        assert_eq!(
            root(r"\\?\UNC\nas\share\x\y"),
            Some(NetRoot { key: r"\\?\UNC\nas\share".to_owned(), host: Some("nas".to_owned()) })
        );
        assert_eq!(root(r"\\?\UNC\nas\home").map(|r| r.key), Some(r"\\?\UNC\nas\home".to_owned()));
        assert_eq!(root(r"\\?\UNC\nas\homes").map(|r| r.key), Some(r"\\?\UNC\nas\homes".to_owned()));
        assert_eq!(root(r"\\?\UNC\10.0.0.5\s\x").and_then(|r| r.host), Some("10.0.0.5".to_owned()));
        assert_eq!(root(r"\\?\UNC\[::1]\c$\x").and_then(|r| r.host), Some("[::1]".to_owned()));
        assert_eq!(root(r"\\?\Z:\x"), Some(NetRoot { key: r"\\?\Z:".to_owned(), host: None }));
        assert_eq!(root(r"\\?\C:\x"), None, "a local letter is no share");
        assert_eq!(root(r"\\?\Volume{0123}\x"), None);
        assert_eq!(view.class(Path::new(r"\\?\Volume{0123}\x")), GrantClass::Unusable);
        assert_eq!(view.class(Path::new(r"\\?\UNC\nas\share\x")), GrantClass::Network);
        assert_eq!(view.class(Path::new(r"\\?\Z:\x")), GrantClass::Network);
        assert_eq!(view.class(Path::new(r"\\?\C:\x")), GrantClass::Local);
    }

    #[test]
    fn folder_grant_w_v1_real_local_volumes_hold_the_temp_drive_serial() {
        #[cfg(windows)]
        {
            use crate::folder_fs::real_windows::{guid_reads, letter_reads};
            use crate::folder_fs::RealFs;
            let scratch = Scratch::new();
            let serial = RealFs.dir_ident(&scratch.0).expect("the scratch directory has an identity").vol;
            let volumes = RealFs.local_volumes().expect("the local volumes read");
            assert!(volumes.contains(&LocalVolume::Serial(serial)), "{serial:#x} is not among {volumes:?}");
            let mut both = guid_reads().expect("the volume GUIDs enumerate");
            both.extend(letter_reads().expect("the drive letters read"));
            assert_eq!(volumes, both, "the volumes are the GUID reads then the letter reads");
            assert!(this_pc_by_serial(serial, &Ok(volumes)).is_err(), "a serial of this PC is refused");
        }
        #[cfg(not(windows))]
        println!("SKIPPED folder_grant_w_v1_real_local_volumes_hold_the_temp_drive_serial: Windows volumes");
    }

    #[test]
    fn folder_grant_w_v2_real_host_names_hold_the_computer_name() {
        #[cfg(windows)]
        {
            use crate::folder_fs::RealFs;
            let Ok(name) = std::env::var("COMPUTERNAME") else {
                return println!("SKIPPED folder_grant_w_v2: no COMPUTERNAME");
            };
            let names = RealFs.host_names();
            assert!(names.iter().any(|have| have.eq_ignore_ascii_case(&name)), "{name} is not among {} names", names.len());
            assert!(host_is_this_pc(&name, &names));
        }
        #[cfg(not(windows))]
        println!("SKIPPED folder_grant_w_v2_real_host_names_hold_the_computer_name: Windows computer names");
    }
}
