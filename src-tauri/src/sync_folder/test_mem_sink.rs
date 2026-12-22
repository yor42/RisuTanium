//! An in-memory `SyncSink` with injectable faults and an operation log, for the format
//! tests. It follows `DesktopSink`'s contract: `publish` never replaces, `read_range`
//! answers `past-eof` and `too-large`, a failed `append` poisons the temp until a
//! `truncate`, and a listing classifies like the real one. Synthetic data only.

use std::collections::BTreeMap;
use std::sync::Mutex;

use super::sink::{
    Capability, Deleted, Id26, Listing, ObjName, OwnDir, Published, SinkCode, SinkError, StrayRef, SyncSink, Tag8,
    READ_RANGE_CAP,
};

#[derive(Default)]
struct State {
    files: BTreeMap<ObjName, Vec<u8>>,
    next_temp: u64,
    appends: usize,
    /// The 1-based append call that fails, once.
    fail_append_at: Option<usize>,
    refuse_truncate: bool,
    log: Vec<String>,
}

/// An open temp: its name in `files` and whether a failed write poisoned it.
pub(super) struct MemTemp {
    name: ObjName,
    poisoned: bool,
}

pub(super) struct MemSynced {
    name: ObjName,
}

pub(super) struct MemSink {
    state: Mutex<State>,
    tag: Tag8,
}

fn code(c: SinkCode) -> SinkError {
    SinkError(c)
}

impl MemSink {
    pub(super) fn new() -> MemSink {
        MemSink { state: Mutex::new(State::default()), tag: Tag8::parse("0123abcd").expect("a valid tag") }
    }

    /// Places a file directly, as a sync client would deliver it.
    pub(super) fn put_raw(&self, name: ObjName, bytes: &[u8]) {
        self.state.lock().unwrap().files.insert(name, bytes.to_vec());
    }

    pub(super) fn get(&self, name: &ObjName) -> Option<Vec<u8>> {
        self.state.lock().unwrap().files.get(name).cloned()
    }

    pub(super) fn names(&self) -> Vec<ObjName> {
        self.state.lock().unwrap().files.keys().cloned().collect()
    }

    /// The mutating calls so far, in order: `create`, `append`, `truncate`, `publish`,
    /// `delete`.
    pub(super) fn log(&self) -> Vec<String> {
        self.state.lock().unwrap().log.clone()
    }

    /// Makes the n-th `append` call from now fail once (1 is the next call).
    pub(super) fn fail_append_in(&self, n: usize) {
        let mut st = self.state.lock().unwrap();
        st.fail_append_at = Some(st.appends + n);
    }

    pub(super) fn refuse_truncate(&self, refuse: bool) {
        self.state.lock().unwrap().refuse_truncate = refuse;
    }
}

impl SyncSink for MemSink {
    type Temp = MemTemp;
    type Synced = MemSynced;

    fn list(&self) -> Result<Listing, SinkError> {
        let st = self.state.lock().unwrap();
        let mut out = Listing::default();
        for (name, bytes) in &st.files {
            match name {
                ObjName::Marker => out.marker = Some(bytes.len() as u64),
                other => out.valid.push((other.clone(), bytes.len() as u64)),
            }
        }
        Ok(out)
    }

    fn create_temp(&self) -> Result<Self::Temp, SinkError> {
        let mut st = self.state.lock().unwrap();
        st.next_temp += 1;
        let text = format!("{:026x}", st.next_temp);
        let name = ObjName::Temp(self.tag.clone(), Id26::parse(&text).expect("a valid id"));
        st.files.insert(name.clone(), Vec::new());
        st.log.push("create".to_owned());
        Ok(MemTemp { name, poisoned: false })
    }

    fn append(&self, temp: &mut Self::Temp, bytes: &[u8]) -> Result<u64, SinkError> {
        let mut st = self.state.lock().unwrap();
        st.appends += 1;
        st.log.push("append".to_owned());
        if temp.poisoned {
            return Err(code(SinkCode::Io));
        }
        if st.fail_append_at == Some(st.appends) {
            st.fail_append_at = None;
            temp.poisoned = true;
            // A failed write may leave part of the bytes behind.
            let half = bytes.len() / 2;
            st.files.get_mut(&temp.name).expect("the temp").extend_from_slice(&bytes[..half]);
            return Err(code(SinkCode::Io));
        }
        let file = st.files.get_mut(&temp.name).expect("the temp");
        let offset = file.len() as u64;
        file.extend_from_slice(bytes);
        Ok(offset)
    }

    fn truncate(&self, temp: &mut Self::Temp, len: u64) -> Result<(), SinkError> {
        let mut st = self.state.lock().unwrap();
        st.log.push("truncate".to_owned());
        if st.refuse_truncate {
            return Err(code(SinkCode::Io));
        }
        let file = st.files.get_mut(&temp.name).expect("the temp");
        if len > file.len() as u64 {
            return Err(code(SinkCode::Io));
        }
        file.truncate(len as usize);
        temp.poisoned = false;
        Ok(())
    }

    fn sync_all(&self, temp: Self::Temp) -> Result<Self::Synced, SinkError> {
        if temp.poisoned {
            return Err(code(SinkCode::Io));
        }
        Ok(MemSynced { name: temp.name })
    }

    fn publish(&self, synced: Self::Synced, to: &ObjName) -> Result<Published, SinkError> {
        let mut st = self.state.lock().unwrap();
        st.log.push("publish".to_owned());
        if st.files.contains_key(to) {
            return Err(code(SinkCode::Exists));
        }
        let bytes = st.files.remove(&synced.name).expect("the temp");
        st.files.insert(to.clone(), bytes);
        Ok(Published { via: Capability::NoReplace, flushed: true })
    }

    fn read_range(&self, name: &ObjName, off: u64, len: u64) -> Result<Vec<u8>, SinkError> {
        let st = self.state.lock().unwrap();
        let file = st.files.get(name).ok_or(code(SinkCode::NotFound))?;
        if len > READ_RANGE_CAP {
            return Err(code(SinkCode::TooLarge));
        }
        match off.checked_add(len) {
            Some(end) if end <= file.len() as u64 => Ok(file[off as usize..end as usize].to_vec()),
            _ => Err(code(SinkCode::PastEof)),
        }
    }

    fn delete_if_size(&self, name: &ObjName, size: u64) -> Result<Deleted, SinkError> {
        let mut st = self.state.lock().unwrap();
        st.log.push("delete".to_owned());
        match st.files.get(name) {
            None => Ok(Deleted::Absent),
            Some(bytes) if bytes.len() as u64 != size => Ok(Deleted::SizeChanged),
            Some(_) => {
                st.files.remove(name);
                Ok(Deleted::Deleted)
            }
        }
    }

    fn delete_stray_if_size(&self, _stray: &StrayRef, _size: u64) -> Result<Deleted, SinkError> {
        Ok(Deleted::Absent)
    }

    fn sync_dir(&self, _dir: &OwnDir) -> Result<(), SinkError> {
        Ok(())
    }

    fn free_bytes(&self) -> Option<u64> {
        None
    }

    fn capability(&self) -> Capability {
        Capability::NoReplace
    }
}
