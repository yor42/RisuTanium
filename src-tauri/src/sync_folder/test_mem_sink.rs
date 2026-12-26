//! An in-memory `SyncSink` with injectable faults and an operation log, for the format
//! tests. It follows `DesktopSink`'s contract: `publish` and `create_exclusive` never
//! replace, `read_range` answers `past-eof` and `too-large`, a failed `append` poisons
//! the temp until a `truncate`, and a listing fills the same buckets as the real one:
//! the marker, its copies, valid objects (temps included, as `tmp/` entries match a
//! pattern) and strays, each sorted like `classify`. An own directory is blocked when a
//! test names it, and a file a test names leaves the folder right after it was listed. A test
//! can lock a file against reads and make the listing fail.
//! Synthetic data only.

use std::collections::BTreeMap;
use std::ffi::OsString;
use std::sync::Mutex;

use super::sink::{
    Capability, Deleted, EntryKind, Id26, Listing, ObjName, OwnDir, Published, SetAside, SinkCode, SinkError, StrayRef,
    SyncSink, Tag8, READ_RANGE_CAP,
};

#[derive(Default)]
struct State {
    files: BTreeMap<ObjName, Vec<u8>>,
    /// The set-aside folder, which no listing names.
    aside: BTreeMap<String, Vec<u8>>,
    /// Entries of own directories that match no pattern, and top-level marker copies.
    strays: Vec<(StrayRef, Vec<u8>)>,
    blocked: Vec<OwnDir>,
    /// Files removed by the next listing, after it named them.
    vanishing: Vec<ObjName>,
    /// Files whose every read answers `io`, as a sync client holding them open does.
    locked: Vec<ObjName>,
    /// Every listing answers `io`.
    unlistable: bool,
    next_temp: u64,
    appends: usize,
    /// The 1-based append call that fails, once.
    fail_append_at: Option<usize>,
    refuse_truncate: bool,
    /// A file another PC delivers just before the next `create_exclusive` of its name.
    race: Option<(ObjName, Vec<u8>)>,
    /// A file that gains a byte just before the next `delete_if_size` of its name.
    grow_on_delete: Option<ObjName>,
    /// Every `read_range` call: the name and the length asked for.
    reads: Vec<(ObjName, u64)>,
    /// Every `read_range` call as (name, offset, length), for the range planner's rows.
    ranges: Vec<(ObjName, u64, u64)>,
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

    /// Places an entry of an own directory that matches no pattern.
    pub(super) fn put_stray(&self, dir: OwnDir, name: &str, bytes: &[u8]) {
        self.put_listed(StrayRef {
            dir,
            name: OsString::from(name),
            name_lossy: name.to_owned(),
            kind: EntryKind::File,
            size: bytes.len() as u64,
        }, bytes);
    }

    /// Places a top-level file whose name starts with the marker's, as a sync client's
    /// conflict copy.
    pub(super) fn put_marker_copy(&self, name: &str, bytes: &[u8]) {
        self.put_stray(OwnDir::Root, name, bytes);
    }

    fn put_listed(&self, stray: StrayRef, bytes: &[u8]) {
        self.state.lock().unwrap().strays.push((stray, bytes.to_vec()));
    }

    /// Makes an own directory name that exists but is not a directory.
    pub(super) fn put_blocked(&self, dir: OwnDir) {
        self.state.lock().unwrap().blocked.push(dir);
    }

    /// The next listing still names `name`; the file is gone right after it.
    pub(super) fn vanish_after_list(&self, name: ObjName) {
        self.state.lock().unwrap().vanishing.push(name);
    }

    /// Every later read of `name` answers `io`.
    pub(super) fn lock_file(&self, name: ObjName) {
        self.state.lock().unwrap().locked.push(name);
    }

    pub(super) fn refuse_list(&self, refuse: bool) {
        self.state.lock().unwrap().unlistable = refuse;
    }

    pub(super) fn stray_count(&self) -> usize {
        self.state.lock().unwrap().strays.len()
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

    /// Places `bytes` as `name` the moment a `create_exclusive` of `name` starts, once.
    pub(super) fn plant_before_create(&self, name: ObjName, bytes: &[u8]) {
        self.state.lock().unwrap().race = Some((name, bytes.to_vec()));
    }

    /// The (offset, length) of every `read_range` of `name`, in order.
    pub(super) fn read_ranges(&self, name: &ObjName) -> Vec<(u64, u64)> {
        self.state.lock().unwrap().ranges.iter().filter(|(n, _, _)| n == name).map(|(_, off, len)| (*off, *len)).collect()
    }

    /// The lengths every `read_range` of `name` asked for, in order.
    pub(super) fn read_lens(&self, name: &ObjName) -> Vec<u64> {
        self.state.lock().unwrap().reads.iter().filter(|(n, _)| n == name).map(|(_, len)| *len).collect()
    }

    /// Makes `name` change size between a listing and its next delete, once.
    pub(super) fn grow_before_delete(&self, name: ObjName) {
        self.state.lock().unwrap().grow_on_delete = Some(name);
    }

    pub(super) fn refuse_truncate(&self, refuse: bool) {
        self.state.lock().unwrap().refuse_truncate = refuse;
    }
}

impl SyncSink for MemSink {
    type Temp = MemTemp;
    type Synced = MemSynced;

    fn list(&self) -> Result<Listing, SinkError> {
        let mut st = self.state.lock().unwrap();
        if st.unlistable {
            return Err(code(SinkCode::Io));
        }
        let mut out = Listing { blocked: st.blocked.clone(), ..Listing::default() };
        for (name, bytes) in &st.files {
            match name {
                ObjName::Marker => out.marker = Some(bytes.len() as u64),
                other => out.valid.push((other.clone(), bytes.len() as u64)),
            }
        }
        for (stray, _) in &st.strays {
            if stray.dir == OwnDir::Root {
                out.marker_copies.push(stray.clone());
            } else {
                out.strays.push(stray.clone());
            }
        }
        out.strays.sort_by(|a, b| (&a.dir, &a.name).cmp(&(&b.dir, &b.name)));
        out.marker_copies.sort_by(|a, b| a.name.cmp(&b.name));
        for name in std::mem::take(&mut st.vanishing) {
            st.files.remove(&name);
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

    fn create_exclusive(&self, to: &ObjName, bytes: &[u8]) -> Result<Published, SinkError> {
        let mut st = self.state.lock().unwrap();
        st.log.push("create_exclusive".to_owned());
        if let Some((name, bytes)) = st.race.take() {
            if name == *to {
                st.files.insert(name, bytes);
            } else {
                st.race = Some((name, bytes));
            }
        }
        if st.files.contains_key(to) {
            return Err(code(SinkCode::Exists));
        }
        st.files.insert(to.clone(), bytes.to_vec());
        Ok(Published { via: Capability::NoReplace, flushed: true })
    }

    fn read_range(&self, name: &ObjName, off: u64, len: u64) -> Result<Vec<u8>, SinkError> {
        let mut st = self.state.lock().unwrap();
        st.reads.push((name.clone(), len));
        st.ranges.push((name.clone(), off, len));
        if st.locked.contains(name) {
            return Err(code(SinkCode::Io));
        }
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
        if st.grow_on_delete.as_ref() == Some(name) {
            st.grow_on_delete = None;
            st.files.get_mut(name).expect("the file to grow").push(0);
        }
        match st.files.get(name) {
            None => Ok(Deleted::Absent),
            Some(bytes) if bytes.len() as u64 != size => Ok(Deleted::SizeChanged),
            Some(_) => {
                st.files.remove(name);
                Ok(Deleted::Deleted)
            }
        }
    }

    fn delete_stray_if_size(&self, stray: &StrayRef, size: u64) -> Result<Deleted, SinkError> {
        let mut st = self.state.lock().unwrap();
        st.log.push("delete".to_owned());
        let at = st.strays.iter().position(|(s, _)| s.dir == stray.dir && s.name == stray.name);
        match at {
            None => Ok(Deleted::Absent),
            Some(i) if st.strays[i].1.len() as u64 != size => Ok(Deleted::SizeChanged),
            Some(i) => {
                st.strays.remove(i);
                Ok(Deleted::Deleted)
            }
        }
    }

    fn set_aside(&self, name: &ObjName, size: u64) -> Result<SetAside, SinkError> {
        if !matches!(name, ObjName::Root(_) | ObjName::PackIndex(_)) {
            return Err(code(SinkCode::Io));
        }
        let mut st = self.state.lock().unwrap();
        st.log.push("set_aside".to_owned());
        match st.files.get(name) {
            None => return Ok(SetAside::Absent),
            Some(bytes) if bytes.len() as u64 != size => return Ok(SetAside::SizeChanged),
            Some(_) => {}
        }
        let file = name.file_name();
        let taken = (1..=9)
            .map(|n| if n == 1 { file.clone() } else { format!("{file}.{n}") })
            .find(|taken| !st.aside.contains_key(taken))
            .ok_or(code(SinkCode::Exists))?;
        let bytes = st.files.remove(name).expect("the file to move");
        st.aside.insert(taken, bytes);
        Ok(SetAside::Moved)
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
