//! The portable sink of the sync folder (#410): the names a sync folder can hold, the
//! pure classification of a listing, and the `SyncSink` trait an implementation
//! stores through. Nothing here touches a file system, and no signature carries a
//! path: an implementation owns its root and builds every location from validated
//! name components.
//!
//! Every error is a bare code (`SinkCode`); neither `Display` nor `Debug` of a
//! `SinkError` can carry an OS message, a path or any ancestor of the root.

// The first non-test caller is a later stage.
#![cfg_attr(not(test), allow(dead_code))]

use std::ffi::OsString;
use std::fmt;
use std::io;

use ring::rand::{SecureRandom, SystemRandom};

pub(crate) const MARKER_FILE: &str = "risutanium-sync.json";
pub(crate) const MARKER_PREFIX: &str = "risutanium-sync";
/// Where the confirmed clean-up moves a damaged root or index. `classify` drops every unknown
/// top-level name, and this one does not begin with the marker's, so no build takes it for part
/// of the folder or for a marker copy.
pub(crate) const SET_ASIDE_DIR: &str = "risutanium-set-aside";
/// The largest range one `read_range` returns.
pub(crate) const READ_RANGE_CAP: u64 = 64 * 1024 * 1024;

const ID_LEN: usize = 26;
const TAG_LEN: usize = 8;
const SHARD_LEN: usize = 2;
const ALPHABET: &[u8; 32] = b"0123456789abcdefghijklmnopqrstuv";

fn in_alphabet(b: u8) -> bool {
    matches!(b, b'0'..=b'9' | b'a'..=b'v')
}

fn is_base32hex(text: &str, len: usize) -> bool {
    text.len() == len && text.bytes().all(in_alphabet)
}

/// `len` random characters of `0-9a-v`.
fn random_text(len: usize) -> Result<String, SinkError> {
    let mut bytes = vec![0u8; len];
    SystemRandom::new().fill(&mut bytes).map_err(|_| SinkError(SinkCode::Io))?;
    Ok(bytes.iter().map(|b| ALPHABET[usize::from(b & 31)] as char).collect())
}

/// Why a sink call failed. The strings are the codes.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum SinkCode {
    Exists,
    NotFound,
    PastEof,
    TooLarge,
    NotFile,
    BlockedDir,
    RootMissing,
    Io,
}

impl SinkCode {
    #[cfg(test)]
    pub(crate) const ALL: [SinkCode; 8] = [
        SinkCode::Exists,
        SinkCode::NotFound,
        SinkCode::PastEof,
        SinkCode::TooLarge,
        SinkCode::NotFile,
        SinkCode::BlockedDir,
        SinkCode::RootMissing,
        SinkCode::Io,
    ];

    pub(crate) const fn as_str(self) -> &'static str {
        match self {
            SinkCode::Exists => "exists",
            SinkCode::NotFound => "not-found",
            SinkCode::PastEof => "past-eof",
            SinkCode::TooLarge => "too-large",
            SinkCode::NotFile => "not-file",
            SinkCode::BlockedDir => "blocked-dir",
            SinkCode::RootMissing => "root-missing",
            SinkCode::Io => "io",
        }
    }
}

/// A sink failure: the code and nothing else.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) struct SinkError(pub(crate) SinkCode);

impl SinkError {
    pub(crate) fn code(self) -> SinkCode {
        self.0
    }
}

impl fmt::Display for SinkError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.0.as_str())
    }
}

/// The code text only, so no formatting of an error can carry anything else.
impl fmt::Debug for SinkError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.0.as_str())
    }
}

impl std::error::Error for SinkError {}

/// An OS error keeps its kind and loses its text.
impl From<io::Error> for SinkError {
    fn from(e: io::Error) -> SinkError {
        SinkError(match e.kind() {
            io::ErrorKind::NotFound => SinkCode::NotFound,
            io::ErrorKind::AlreadyExists => SinkCode::Exists,
            _ => SinkCode::Io,
        })
    }
}

/// An object id: 26 characters of `0-9a-v`, built only by `parse` or `random`.
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) struct Id26(String);

impl Id26 {
    pub(crate) fn parse(text: &str) -> Option<Id26> {
        is_base32hex(text, ID_LEN).then(|| Id26(text.to_owned()))
    }

    pub(crate) fn random() -> Result<Id26, SinkError> {
        random_text(ID_LEN).map(Id26)
    }

    pub(crate) fn as_str(&self) -> &str {
        &self.0
    }

    /// The first two characters, the directory a pack lives in.
    pub(crate) fn shard(&self) -> Shard2 {
        Shard2(self.0[..SHARD_LEN].to_owned())
    }
}

/// A device tag: 8 characters of `0-9a-v`.
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) struct Tag8(String);

impl Tag8 {
    pub(crate) fn parse(text: &str) -> Option<Tag8> {
        is_base32hex(text, TAG_LEN).then(|| Tag8(text.to_owned()))
    }

    pub(crate) fn random() -> Result<Tag8, SinkError> {
        random_text(TAG_LEN).map(Tag8)
    }

    pub(crate) fn as_str(&self) -> &str {
        &self.0
    }
}

/// A pack shard: 2 characters of `0-9a-v`.
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) struct Shard2(String);

impl Shard2 {
    pub(crate) fn parse(text: &str) -> Option<Shard2> {
        is_base32hex(text, SHARD_LEN).then(|| Shard2(text.to_owned()))
    }

    pub(crate) fn as_str(&self) -> &str {
        &self.0
    }
}

/// Whether `text` can be one path component of a sync folder: lower-case letters,
/// digits, `-` and `.`, never `.` or `..`. No separator, drive, stream colon, NUL or
/// upper case passes.
pub(crate) fn is_component(text: &str) -> bool {
    !text.is_empty()
        && text != "."
        && text != ".."
        && text.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-' || b == b'.')
}

/// The directories of a sync folder the app owns.
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) enum OwnDir {
    Root,
    Keys,
    Packs,
    Shard(Shard2),
    Snapshots,
    Tmp,
}

impl OwnDir {
    /// The validated components below the root, at most two.
    pub(crate) fn components(&self) -> Vec<String> {
        match self {
            OwnDir::Root => Vec::new(),
            OwnDir::Keys => vec!["keys".to_owned()],
            OwnDir::Packs => vec!["packs".to_owned()],
            OwnDir::Shard(shard) => vec!["packs".to_owned(), shard.as_str().to_owned()],
            OwnDir::Snapshots => vec!["snapshots".to_owned()],
            OwnDir::Tmp => vec!["tmp".to_owned()],
        }
    }
}

/// An object the sync folder holds.
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) enum ObjName {
    Marker,
    Slot(Id26),
    Pack(Id26),
    PackIndex(Id26),
    Root(Id26),
    Temp(Tag8, Id26),
}

impl ObjName {
    pub(crate) fn dir(&self) -> OwnDir {
        match self {
            ObjName::Marker => OwnDir::Root,
            ObjName::Slot(_) => OwnDir::Keys,
            ObjName::Pack(id) | ObjName::PackIndex(id) => OwnDir::Shard(id.shard()),
            ObjName::Root(_) => OwnDir::Snapshots,
            ObjName::Temp(..) => OwnDir::Tmp,
        }
    }

    pub(crate) fn file_name(&self) -> String {
        match self {
            ObjName::Marker => MARKER_FILE.to_owned(),
            ObjName::Slot(id) => format!("{}.rtk", id.as_str()),
            ObjName::Pack(id) => format!("{}.rtp", id.as_str()),
            ObjName::PackIndex(id) => format!("{}.rti", id.as_str()),
            ObjName::Root(id) => format!("{}.rts", id.as_str()),
            ObjName::Temp(tag, id) => format!("{}-{}.part", tag.as_str(), id.as_str()),
        }
    }

    /// The validated components below the root, at most three.
    pub(crate) fn components(&self) -> Vec<String> {
        let mut parts = self.dir().components();
        parts.push(self.file_name());
        parts
    }
}

/// What a name is, without following a link.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum EntryKind {
    File,
    Dir,
    Link,
    Other,
}

/// One entry of a directory as the implementation read it.
#[derive(Clone, Debug)]
pub(crate) struct RawEntry {
    pub(crate) name: OsString,
    pub(crate) kind: EntryKind,
    pub(crate) size: u64,
}

/// An entry of an own directory that matches no pattern. It is built only by
/// `classify`; deletion uses the raw `name`, and `name_lossy` is for display.
#[derive(Clone, Debug)]
pub(crate) struct StrayRef {
    pub(crate) dir: OwnDir,
    pub(crate) name: OsString,
    pub(crate) name_lossy: String,
    pub(crate) kind: EntryKind,
    pub(crate) size: u64,
}

impl StrayRef {
    fn of(dir: OwnDir, entry: &RawEntry) -> StrayRef {
        StrayRef {
            dir,
            name: entry.name.clone(),
            name_lossy: entry.name.to_string_lossy().into_owned(),
            kind: entry.kind,
            size: entry.size,
        }
    }
}

/// What a sync folder holds, by class.
#[derive(Clone, Debug, Default)]
pub(crate) struct Listing {
    /// The size of the marker file, when the exact name is a file.
    pub(crate) marker: Option<u64>,
    /// Other top-level names that start with the marker's name (sync-client copies).
    pub(crate) marker_copies: Vec<StrayRef>,
    /// Objects matching a pattern, with their sizes.
    pub(crate) valid: Vec<(ObjName, u64)>,
    /// Entries of own directories that match no pattern.
    pub(crate) strays: Vec<StrayRef>,
    /// Own directory names that exist but are not directories.
    pub(crate) blocked: Vec<OwnDir>,
}

fn is_dot_name(entry: &RawEntry) -> bool {
    entry.name.as_encoded_bytes().starts_with(b".")
}

/// The object a file of `dir` named `name` is, when the name matches the dir's pattern.
fn parse_name(dir: &OwnDir, name: &str) -> Option<ObjName> {
    if !name.is_ascii() {
        return None;
    }
    match dir {
        OwnDir::Keys => name.strip_suffix(".rtk").and_then(Id26::parse).map(ObjName::Slot),
        OwnDir::Snapshots => name.strip_suffix(".rts").and_then(Id26::parse).map(ObjName::Root),
        OwnDir::Tmp => {
            let stem = name.strip_suffix(".part")?;
            if stem.len() != TAG_LEN + 1 + ID_LEN || stem.as_bytes()[TAG_LEN] != b'-' {
                return None;
            }
            Some(ObjName::Temp(Tag8::parse(&stem[..TAG_LEN])?, Id26::parse(&stem[TAG_LEN + 1..])?))
        }
        OwnDir::Shard(shard) => {
            let (stem, index) = match name.strip_suffix(".rtp") {
                Some(stem) => (stem, false),
                None => (name.strip_suffix(".rti")?, true),
            };
            let id = Id26::parse(stem)?;
            if id.shard() != *shard {
                return None;
            }
            Some(if index { ObjName::PackIndex(id) } else { ObjName::Pack(id) })
        }
        OwnDir::Root | OwnDir::Packs => None,
    }
}

/// The listing of one own directory that holds only files.
fn classify_files(dir: &OwnDir, entries: &[RawEntry], out: &mut Listing) {
    for entry in entries {
        if is_dot_name(entry) {
            continue;
        }
        let object = match (entry.kind, entry.name.to_str()) {
            (EntryKind::File, Some(name)) => parse_name(dir, name),
            _ => None,
        };
        match object {
            Some(object) => out.valid.push((object, entry.size)),
            None => out.strays.push(StrayRef::of(dir.clone(), entry)),
        }
    }
}

fn entries_of<'a>(dirs: &'a [(OwnDir, Vec<RawEntry>)], dir: &OwnDir) -> &'a [RawEntry] {
    dirs.iter().find(|(d, _)| d == dir).map_or(&[][..], |(_, entries)| entries.as_slice())
}

/// Classifies a sync folder from the top-level entries and the entries of each own
/// directory read (`packs/` and each `packs/<shard>/`). Pure.
///
/// - Dot names are ignored everywhere, and unknown top-level entries are never strays.
/// - An own name that is not a directory is `blocked`.
/// - In own directories only a file with an exact pattern is valid; anything else,
///   a wrong shard, a directory, a link and a non-UTF-8 name included, is a stray.
///   Stray directories are not descended.
pub(crate) fn classify(top: &[RawEntry], dirs: &[(OwnDir, Vec<RawEntry>)]) -> Listing {
    let mut out = Listing::default();
    let mut own: Vec<OwnDir> = Vec::new();
    for entry in top {
        if is_dot_name(entry) {
            continue;
        }
        let Some(name) = entry.name.to_str() else { continue };
        match name {
            MARKER_FILE if entry.kind == EntryKind::File => out.marker = Some(entry.size),
            "keys" | "packs" | "snapshots" | "tmp" => {
                let dir = match name {
                    "keys" => OwnDir::Keys,
                    "packs" => OwnDir::Packs,
                    "snapshots" => OwnDir::Snapshots,
                    _ => OwnDir::Tmp,
                };
                if entry.kind == EntryKind::Dir {
                    own.push(dir);
                } else {
                    out.blocked.push(dir);
                }
            }
            _ if name.starts_with(MARKER_PREFIX) => out.marker_copies.push(StrayRef::of(OwnDir::Root, entry)),
            _ => {}
        }
    }
    for dir in &own {
        let entries = entries_of(dirs, dir);
        if *dir != OwnDir::Packs {
            classify_files(dir, entries, &mut out);
            continue;
        }
        for entry in entries {
            if is_dot_name(entry) {
                continue;
            }
            let shard = entry.name.to_str().and_then(Shard2::parse).filter(|_| entry.kind == EntryKind::Dir);
            match shard {
                Some(shard) => {
                    let shard_dir = OwnDir::Shard(shard);
                    classify_files(&shard_dir, entries_of(dirs, &shard_dir), &mut out);
                }
                None => out.strays.push(StrayRef::of(OwnDir::Packs, entry)),
            }
        }
    }
    out.valid.sort();
    out.strays.sort_by(|a, b| (&a.dir, &a.name).cmp(&(&b.dir, &b.name)));
    out.marker_copies.sort_by(|a, b| a.name.cmp(&b.name));
    out
}

/// How a publish was made: the strongest guarantee that held.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) enum Capability {
    /// A check-then-rename, with a race the random names make negligible.
    Plain = 1,
    /// A hard link, which never replaces.
    Link = 2,
    /// An atomic rename that never replaces.
    NoReplace = 3,
}

/// The outcome of a publish. `flushed` is false when any best-effort directory
/// flush failed: the data is in place but its names may not survive a power cut.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct Published {
    pub(crate) via: Capability,
    pub(crate) flushed: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Deleted {
    Deleted,
    Absent,
    SizeChanged,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum SetAside {
    Moved,
    Absent,
    SizeChanged,
}

pub(crate) trait SyncSink {
    /// An open temp file being written.
    type Temp;
    /// A temp file whose bytes are on disk, ready to publish.
    type Synced;

    fn list(&self) -> Result<Listing, SinkError>;
    /// Creates a fresh temp under `tmp/`, creating the directory when missing.
    fn create_temp(&self) -> Result<Self::Temp, SinkError>;
    /// Appends and returns the offset the bytes start at. After a failed write the
    /// temp is poisoned: `append` and `sync_all` answer `io` until `truncate` clears it.
    fn append(&self, temp: &mut Self::Temp, bytes: &[u8]) -> Result<u64, SinkError>;
    /// Cuts the temp back to `len`, which must not exceed the tracked length. It also
    /// repositions the write cursor, so later appends leave no hole.
    fn truncate(&self, temp: &mut Self::Temp, len: u64) -> Result<(), SinkError>;
    fn sync_all(&self, temp: Self::Temp) -> Result<Self::Synced, SinkError>;
    /// Moves the temp to `to`; an existing `to` is `exists` and is never replaced
    /// under `NoReplace` or `Link`. A failure leaves the temp in place.
    fn publish(&self, synced: Self::Synced, to: &ObjName) -> Result<Published, SinkError>;
    /// Writes `bytes` as `to` only when `to` does not exist. A lost race answers
    /// `exists` and leaves the existing file unchanged; the target name is never checked
    /// first and renamed over afterwards. Without an atomic no-replace publish a crash may
    /// leave a torn target (MC-14741). A sink whose creation can pick another name on a
    /// conflict deletes the file it renamed and answers `exists`.
    fn create_exclusive(&self, to: &ObjName, bytes: &[u8]) -> Result<Published, SinkError>;
    fn read_range(&self, name: &ObjName, off: u64, len: u64) -> Result<Vec<u8>, SinkError>;
    fn delete_if_size(&self, name: &ObjName, size: u64) -> Result<Deleted, SinkError>;
    fn delete_stray_if_size(&self, stray: &StrayRef, size: u64) -> Result<Deleted, SinkError>;
    /// Moves a root or an index of `size` bytes into `SET_ASIDE_DIR`, never over another file:
    /// a taken name takes `<name>.2` to `<name>.9` and then fails. `Moved` means that the old
    /// name is gone.
    fn set_aside(&self, name: &ObjName, size: u64) -> Result<SetAside, SinkError>;
    /// A direct call returns the error; composite operations never fail on it. A sink
    /// without a folder flush answers `Ok` here and `flushed: false` on every publish.
    fn sync_dir(&self, dir: &OwnDir) -> Result<(), SinkError>;
    fn free_bytes(&self) -> Option<u64>;
    fn capability(&self) -> Capability;

    /// Whether old packs, old syncs and other devices' leftovers stay in the folder for a
    /// PC to remove, because this sink refuses to delete or move them.
    fn leaves_old_files_to_pcs(&self) -> bool {
        false
    }

    /// The best-effort form: whether the flush succeeded.
    fn sync_dir_soft(&self, dir: &OwnDir) -> bool {
        self.sync_dir(dir).is_ok()
    }
}

/// Writes `parts` as one new object: temp, append, sync, publish, then a best-effort
/// flush of the target directory. `flushed` is the AND of every directory flush.
pub(crate) fn put_file<S: SyncSink>(sink: &S, to: &ObjName, parts: &[&[u8]]) -> Result<Published, SinkError> {
    let mut temp = sink.create_temp()?;
    for part in parts {
        sink.append(&mut temp, part)?;
    }
    let synced = sink.sync_all(temp)?;
    let published = sink.publish(synced, to)?;
    let mut flushed = published.flushed;
    flushed &= sink.sync_dir_soft(&to.dir());
    Ok(Published { via: published.via, flushed })
}
