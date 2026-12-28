//! The sink of the bound folder, whichever way it is reached: a local folder or a folder
//! behind Android's folder access. It passes every `SyncSink` call to the sink it holds, so
//! the session, the slots commands and the push have one type, and a temp file of the other
//! variant is `io`. Production code builds only the desktop variant, through `open_bound`.

use std::fmt;
use std::path::Path;

use super::sink::{
    Capability, Deleted, Listing, ObjName, OwnDir, Published, SetAside, SinkCode, SinkError, StrayRef, SyncSink, Tag8,
};
use super::sink_desktop::{DesktopSink, RealSinkOs};
use super::sink_saf::SafSink;

type Desktop = DesktopSink<RealSinkOs>;

pub(crate) enum FolderSink {
    Desktop(Desktop),
    #[cfg_attr(not(test), allow(dead_code))]
    Saf(SafSink),
}

pub(crate) enum FolderTemp {
    Desktop(<Desktop as SyncSink>::Temp),
    Saf(<SafSink as SyncSink>::Temp),
}

pub(crate) enum FolderSynced {
    Desktop(<Desktop as SyncSink>::Synced),
    Saf(<SafSink as SyncSink>::Synced),
}

/// The sink of the bound folder at `canon`: the only opener of production code.
pub(crate) fn open_bound(canon: &str, tag: Tag8) -> Result<FolderSink, SinkError> {
    DesktopSink::open(Path::new(canon), tag).map(FolderSink::Desktop)
}

/// The variant's own formatting, which carries no path and no name of the folder.
impl fmt::Debug for FolderSink {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Desktop(sink) => sink.fmt(f),
            Self::Saf(sink) => sink.fmt(f),
        }
    }
}

fn mixed() -> SinkError {
    SinkError(SinkCode::Io)
}

impl SyncSink for FolderSink {
    type Temp = FolderTemp;
    type Synced = FolderSynced;

    fn list(&self) -> Result<Listing, SinkError> {
        match self {
            Self::Desktop(sink) => sink.list(),
            Self::Saf(sink) => sink.list(),
        }
    }

    fn create_temp(&self) -> Result<FolderTemp, SinkError> {
        match self {
            Self::Desktop(sink) => sink.create_temp().map(FolderTemp::Desktop),
            Self::Saf(sink) => sink.create_temp().map(FolderTemp::Saf),
        }
    }

    fn append(&self, temp: &mut FolderTemp, bytes: &[u8]) -> Result<u64, SinkError> {
        match (self, temp) {
            (Self::Desktop(sink), FolderTemp::Desktop(temp)) => sink.append(temp, bytes),
            (Self::Saf(sink), FolderTemp::Saf(temp)) => sink.append(temp, bytes),
            _ => Err(mixed()),
        }
    }

    fn truncate(&self, temp: &mut FolderTemp, len: u64) -> Result<(), SinkError> {
        match (self, temp) {
            (Self::Desktop(sink), FolderTemp::Desktop(temp)) => sink.truncate(temp, len),
            (Self::Saf(sink), FolderTemp::Saf(temp)) => sink.truncate(temp, len),
            _ => Err(mixed()),
        }
    }

    fn sync_all(&self, temp: FolderTemp) -> Result<FolderSynced, SinkError> {
        match (self, temp) {
            (Self::Desktop(sink), FolderTemp::Desktop(temp)) => sink.sync_all(temp).map(FolderSynced::Desktop),
            (Self::Saf(sink), FolderTemp::Saf(temp)) => sink.sync_all(temp).map(FolderSynced::Saf),
            _ => Err(mixed()),
        }
    }

    fn publish(&self, synced: FolderSynced, to: &ObjName) -> Result<Published, SinkError> {
        match (self, synced) {
            (Self::Desktop(sink), FolderSynced::Desktop(synced)) => sink.publish(synced, to),
            (Self::Saf(sink), FolderSynced::Saf(synced)) => sink.publish(synced, to),
            _ => Err(mixed()),
        }
    }

    fn create_exclusive(&self, to: &ObjName, bytes: &[u8]) -> Result<Published, SinkError> {
        match self {
            Self::Desktop(sink) => sink.create_exclusive(to, bytes),
            Self::Saf(sink) => sink.create_exclusive(to, bytes),
        }
    }

    fn read_range(&self, name: &ObjName, off: u64, len: u64) -> Result<Vec<u8>, SinkError> {
        match self {
            Self::Desktop(sink) => sink.read_range(name, off, len),
            Self::Saf(sink) => sink.read_range(name, off, len),
        }
    }

    fn delete_if_size(&self, name: &ObjName, size: u64) -> Result<Deleted, SinkError> {
        match self {
            Self::Desktop(sink) => sink.delete_if_size(name, size),
            Self::Saf(sink) => sink.delete_if_size(name, size),
        }
    }

    fn delete_stray_if_size(&self, stray: &StrayRef, size: u64) -> Result<Deleted, SinkError> {
        match self {
            Self::Desktop(sink) => sink.delete_stray_if_size(stray, size),
            Self::Saf(sink) => sink.delete_stray_if_size(stray, size),
        }
    }

    fn set_aside(&self, name: &ObjName, size: u64) -> Result<SetAside, SinkError> {
        match self {
            Self::Desktop(sink) => sink.set_aside(name, size),
            Self::Saf(sink) => sink.set_aside(name, size),
        }
    }

    fn sync_dir(&self, dir: &OwnDir) -> Result<(), SinkError> {
        match self {
            Self::Desktop(sink) => sink.sync_dir(dir),
            Self::Saf(sink) => sink.sync_dir(dir),
        }
    }

    fn free_bytes(&self) -> Option<u64> {
        match self {
            Self::Desktop(sink) => sink.free_bytes(),
            Self::Saf(sink) => sink.free_bytes(),
        }
    }

    fn capability(&self) -> Capability {
        match self {
            Self::Desktop(sink) => sink.capability(),
            Self::Saf(sink) => sink.capability(),
        }
    }

    fn leaves_old_files_to_pcs(&self) -> bool {
        match self {
            Self::Desktop(sink) => sink.leaves_old_files_to_pcs(),
            Self::Saf(sink) => sink.leaves_old_files_to_pcs(),
        }
    }

    fn sync_dir_soft(&self, dir: &OwnDir) -> bool {
        match self {
            Self::Desktop(sink) => sink.sync_dir_soft(dir),
            Self::Saf(sink) => sink.sync_dir_soft(dir),
        }
    }
}
