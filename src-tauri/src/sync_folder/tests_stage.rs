//! Rows of the pull stage: S4a-STAGE, S4a-STAGEORDER, S4a-REPUBLISH and the stage half of
//! S4a-STAGECLEAN (the cleanup of orphan stage directories). `cargo test --lib
//! sync_folder::tests_stage` selects them. Packs come from the real `PackWriter`, the stage
//! files from the real stage writer, and directories are real. Synthetic data only.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use super::base::{BaseFile, BaseState, OmittedRef, PullPre, PullTarget, RefKind};
use super::envelope::{Entry, IdSpec, SealSpec, Sealer, SALT_LEN};
use super::ids::{oid_of, Id32};
use super::pack::PackWriter;
use super::sink::{Id26, ObjName};
use super::stage::{
    cleanup_stages, decode_stage_header, encode_stage_header, folder_stage_dir, remove_stage, snap_stage_dir, stage_file_path,
    stage_object, stage_plain_len, stage_read_chunk, StageErr, StageHead, StageReadErr, STAGE_HEADER_BYTES,
};
use super::test_mem_sink::MemSink;
use super::test_util::Scratch;
use super::tests_envelope::{keys, plain_of, Keys};
use crate::durable_write::{FileOps, RealOps};

const CHUNK: u32 = 64;
const TAG: usize = 16;

fn id(c: char) -> Id26 {
    Id26::parse(&c.to_string().repeat(26)).expect("a valid id")
}

fn folder() -> Id26 {
    id('f')
}

/// `FileOps` that logs the steps the stage writer takes, with the temp and the final named
/// by role, and can refuse the next rename or every directory flush. A directory creation or
/// flush carries its path.
pub(super) struct RecOps {
    events: Mutex<Vec<String>>,
    refuse_rename: Mutex<bool>,
    pub(super) refuse_sync_dir: Mutex<bool>,
}

impl RecOps {
    pub(super) fn new() -> RecOps {
        RecOps { events: Mutex::new(Vec::new()), refuse_rename: Mutex::new(false), refuse_sync_dir: Mutex::new(false) }
    }

    fn role(path: &Path) -> &'static str {
        match path.extension().and_then(|e| e.to_str()) {
            Some("tmp") => "temp",
            Some("rss") => "final",
            _ => "dir",
        }
    }

    fn log(&self, event: String) {
        self.events.lock().unwrap().push(event);
    }

    pub(super) fn events(&self) -> Vec<String> {
        self.events.lock().unwrap().clone()
    }

    fn at(&self, event: &str) -> usize {
        self.events().iter().position(|e| e == event).unwrap_or_else(|| panic!("{event} missing in {:?}", self.events()))
    }

    /// The position of the first event that starts with `prefix`.
    fn at_prefix(&self, prefix: &str) -> usize {
        self.events().iter().position(|e| e.starts_with(prefix)).unwrap_or_else(|| panic!("{prefix} missing in {:?}", self.events()))
    }
}

impl FileOps for RecOps {
    fn create_synced(&self, temp: &Path, bytes: &[u8]) -> io::Result<()> {
        self.log(format!("create:{}", RecOps::role(temp)));
        RealOps.create_synced(temp, bytes)
    }
    fn create_empty(&self, temp: &Path) -> io::Result<()> {
        self.log(format!("create:{}", RecOps::role(temp)));
        RealOps.create_empty(temp)
    }
    fn append(&self, temp: &Path, offset: u64, bytes: &[u8]) -> io::Result<()> {
        self.log(format!("append:{}", RecOps::role(temp)));
        RealOps.append(temp, offset, bytes)
    }
    fn sync_file(&self, path: &Path) -> io::Result<()> {
        self.log(format!("sync_file:{}", RecOps::role(path)));
        RealOps.sync_file(path)
    }
    fn rename(&self, from: &Path, to: &Path) -> io::Result<()> {
        self.log(format!("rename:{}->{}", RecOps::role(from), RecOps::role(to)));
        if std::mem::take(&mut *self.refuse_rename.lock().unwrap()) {
            return Err(io::Error::new(io::ErrorKind::Other, "refused"));
        }
        RealOps.rename(from, to)
    }
    fn sync_dir(&self, dir: &Path) -> io::Result<()> {
        self.log(format!("sync_dir:{}", dir.display()));
        if *self.refuse_sync_dir.lock().unwrap() {
            return Err(io::Error::new(io::ErrorKind::Other, "refused"));
        }
        RealOps.sync_dir(dir)
    }
    fn create_dir_all(&self, dir: &Path) -> io::Result<()> {
        self.log(format!("create_dir_all:{}", dir.display()));
        RealOps.create_dir_all(dir)
    }
    fn remove(&self, path: &Path) -> io::Result<()> {
        self.log(format!("remove:{}", RecOps::role(path)));
        RealOps.remove(path)
    }
    fn sleep_ms(&self, ms: u64) {
        RealOps.sleep_ms(ms)
    }
    fn temp_name(&self) -> String {
        RealOps.temp_name()
    }
}

/// A folder pack of one multi-chunk object and a scratch stage directory.
struct Stage {
    scratch: Scratch,
    sink: MemSink,
    ks: Keys,
    pack: Id26,
    entry: Entry,
    plain: Vec<u8>,
}

impl Stage {
    fn new(plain_len: usize) -> Stage {
        let sink = MemSink::new();
        let ks = keys();
        let pack = id('p');
        let plain = plain_of(plain_len, 3);
        let k = ks.obj();
        let oid = oid_of(k.id, 1, &plain);
        let mut writer = PackWriter::new(&sink).unwrap();
        writer.add_object(&k, 1, oid, &plain, CHUNK).unwrap();
        let entry = writer.finish(&k, &pack).unwrap().index.entries[0];
        Stage { scratch: Scratch::new(), sink, ks, pack, entry, plain }
    }

    fn dir(&self) -> PathBuf {
        snap_stage_dir(self.scratch.path(), &folder(), &id('t'))
    }

    fn file(&self) -> PathBuf {
        stage_file_path(&self.dir(), &self.entry.oid)
    }

    fn stage<O: FileOps>(&self, ops: &O) -> Result<(), StageErr> {
        stage_object(&self.sink, ops, &self.ks.obj(), &self.dir(), &self.pack, &self.entry, &|| false)
    }

    fn read(&self, chunk: u64) -> Result<Vec<u8>, StageReadErr> {
        stage_read_chunk(&self.ks.obj(), &self.dir(), &self.entry.oid, chunk)
    }

    /// The folder's envelope bytes of the object, as they sit in the pack.
    fn envelope(&self) -> Vec<u8> {
        let pack = self.sink.get(&ObjName::Pack(self.pack.clone())).unwrap();
        pack[self.entry.offset as usize..(self.entry.offset + self.entry.len) as usize].to_vec()
    }

    fn leftovers(&self) -> Vec<String> {
        let mut names: Vec<String> = match fs::read_dir(self.dir()) {
            Ok(entries) => entries.map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).collect(),
            Err(_) => Vec::new(),
        };
        names.sort();
        names
    }
}

// ---------------------------------------------------------------- the header

#[test]
fn s4a_stage_header_is_32_bytes_and_decodes_only_v1() {
    let head = StageHead { kind: 3, chunk_size: CHUNK, plain_len: 300 };
    let bytes = encode_stage_header(&head);
    assert_eq!(bytes.len(), STAGE_HEADER_BYTES);
    assert_eq!(&bytes[..4], b"RTSS");
    assert_eq!(decode_stage_header(&bytes), Some(head));
    let bad = |at: usize, value: u8| {
        let mut copy = bytes;
        copy[at] = value;
        decode_stage_header(&copy)
    };
    assert_eq!(bad(0, b'X'), None, "magic");
    assert_eq!(bad(4, 2), None, "a version other than 1");
    assert_eq!(bad(6, 0), None, "kind 0");
    assert_eq!(bad(6, 9), None, "a self-describing kind");
    assert_eq!(bad(7, 1), None, "reserved");
    assert_eq!(bad(31, 1), None, "reserved tail");
    assert_eq!(decode_stage_header(&bytes[..31]), None, "short");
    let tiny = encode_stage_header(&StageHead { kind: 3, chunk_size: 1, plain_len: 300 });
    assert_eq!(decode_stage_header(&tiny), None, "a chunk size under the minimum");
}

// ---------------------------------------------------------------- S4a-STAGE

#[test]
fn s4a_stage_holds_the_folder_envelope_verbatim_and_every_chunk_opens() {
    let s = Stage::new(300);
    s.stage(&RealOps).expect("staged");
    let bytes = fs::read(s.file()).unwrap();
    let head = decode_stage_header(&bytes[..STAGE_HEADER_BYTES]).expect("a v1 header");
    assert_eq!(head, StageHead { kind: 1, chunk_size: CHUNK, plain_len: 300 });
    assert_eq!(&bytes[STAGE_HEADER_BYTES..], &s.envelope()[..], "the envelope is copied as the folder holds it");
    let mut plain = Vec::new();
    for chunk in 0..5 {
        plain.extend(s.read(chunk).expect("a chunk opens"));
    }
    assert_eq!(plain, s.plain);
    assert_eq!(s.read(5), Err(StageReadErr::Damaged), "a chunk past the last");
    assert_eq!(s.leftovers(), vec![format!("{}.rss", s.entry.oid.to_text())], "no temp is left");
}

#[test]
fn s4a_stage_streams_a_multi_chunk_object_one_chunk_at_a_time() {
    let s = Stage::new(64 * 40 + 5);
    s.stage(&RealOps).expect("staged");
    let lens = s.sink.read_lens(&ObjName::Pack(s.pack.clone()));
    assert_eq!(lens.len(), 1 + 41, "the salt, then one read per chunk");
    assert_eq!(lens[0], SALT_LEN as u64);
    assert!(lens[1..].iter().all(|len| *len <= u64::from(CHUNK) + TAG as u64), "no read spans more than one sealed chunk: {lens:?}");
    let mut plain = Vec::new();
    for chunk in 0..41 {
        plain.extend(s.read(chunk).unwrap());
    }
    assert_eq!(plain, s.plain);
}

#[test]
fn s4a_stage_read_answers_missing_for_a_file_that_is_not_a_v1_stage_and_damaged_for_bad_chunks() {
    let s = Stage::new(300);
    s.stage(&RealOps).unwrap();
    let good = fs::read(s.file()).unwrap();
    // Missing: no file, a header that is not v1, a file shorter than a header.
    fs::remove_file(s.file()).unwrap();
    assert_eq!(s.read(0), Err(StageReadErr::Missing));
    let mut v2 = good.clone();
    v2[4] = 2;
    fs::write(s.file(), &v2).unwrap();
    assert_eq!(s.read(0), Err(StageReadErr::Missing), "version 2");
    let mut magic = good.clone();
    magic[0] ^= 1;
    fs::write(s.file(), &magic).unwrap();
    assert_eq!(s.read(0), Err(StageReadErr::Missing), "magic");
    fs::write(s.file(), &good[..STAGE_HEADER_BYTES - 1]).unwrap();
    assert_eq!(s.read(0), Err(StageReadErr::Missing), "shorter than the header");
    // Damaged: a flipped byte in chunk 1, and a file cut inside chunk 1; chunk 0 still opens.
    let chunk1 = STAGE_HEADER_BYTES + SALT_LEN + (CHUNK as usize + TAG);
    let mut flipped = good.clone();
    flipped[chunk1 + 3] ^= 1;
    fs::write(s.file(), &flipped).unwrap();
    assert!(s.read(0).is_ok());
    assert_eq!(s.read(1), Err(StageReadErr::Damaged), "a flipped byte");
    fs::write(s.file(), &good[..chunk1 + 10]).unwrap();
    assert!(s.read(0).is_ok());
    assert_eq!(s.read(1), Err(StageReadErr::Damaged), "a file cut inside the chunk");
    // A header that lies about the plaintext length cannot open: the length is part of the key.
    let mut lying = good.clone();
    lying[12] ^= 1;
    fs::write(s.file(), &lying).unwrap();
    assert_eq!(s.read(0), Err(StageReadErr::Damaged), "a changed plainLen");
}

#[test]
fn s4b_stage_plain_len_is_the_header_length_and_needs_no_chunk_to_open() {
    let s = Stage::new(300);
    s.stage(&RealOps).unwrap();
    let good = fs::read(s.file()).unwrap();
    assert_eq!(stage_plain_len(&s.dir(), &s.entry.oid), Ok(300));
    // A flipped byte inside a chunk does not matter: only the header is read.
    let mut flipped = good.clone();
    flipped[STAGE_HEADER_BYTES + SALT_LEN + 3] ^= 1;
    fs::write(s.file(), &flipped).unwrap();
    assert_eq!(stage_plain_len(&s.dir(), &s.entry.oid), Ok(300), "a damaged chunk leaves the length readable");
    // Missing: no file, version 2, magic, a file shorter than the header.
    let mut v2 = good.clone();
    v2[4] = 2;
    fs::write(s.file(), &v2).unwrap();
    assert_eq!(stage_plain_len(&s.dir(), &s.entry.oid), Err(StageReadErr::Missing), "version 2");
    fs::write(s.file(), &good[..STAGE_HEADER_BYTES - 1]).unwrap();
    assert_eq!(stage_plain_len(&s.dir(), &s.entry.oid), Err(StageReadErr::Missing), "shorter than the header");
    fs::remove_file(s.file()).unwrap();
    assert_eq!(stage_plain_len(&s.dir(), &s.entry.oid), Err(StageReadErr::Missing), "no file");
}

#[test]
fn s4a_stage_refuses_what_it_cannot_verify_and_leaves_neither_a_final_nor_a_temp() {
    // A flipped byte in one chunk of the folder's envelope.
    let s = Stage::new(300);
    let name = ObjName::Pack(s.pack.clone());
    let mut pack = s.sink.get(&name).unwrap();
    pack[s.entry.offset as usize + SALT_LEN + 2 * (CHUNK as usize + TAG) + 1] ^= 1;
    s.sink.put_raw(name.clone(), &pack);
    assert_eq!(s.stage(&RealOps), Err(StageErr::Damaged));
    assert!(s.leftovers().is_empty(), "{:?}", s.leftovers());
    // The pack is gone.
    let gone = Stage::new(300);
    let empty = MemSink::new();
    let got = stage_object(&empty, &RealOps, &gone.ks.obj(), &gone.dir(), &gone.pack, &gone.entry, &|| false);
    assert_eq!(got, Err(StageErr::Missing));
    assert!(gone.leftovers().is_empty());
    // The pack is shorter than the index says.
    let cut = Stage::new(300);
    let name = ObjName::Pack(cut.pack.clone());
    let pack = cut.sink.get(&name).unwrap();
    cut.sink.put_raw(name, &pack[..cut.entry.offset as usize + SALT_LEN + CHUNK as usize]);
    assert_eq!(cut.stage(&RealOps), Err(StageErr::Damaged));
    assert!(cut.leftovers().is_empty());
    // A revoked session stops the copy.
    let revoked = Stage::new(300);
    let got = stage_object(&revoked.sink, &RealOps, &revoked.ks.obj(), &revoked.dir(), &revoked.pack, &revoked.entry, &|| true);
    assert_eq!(got, Err(StageErr::Revoked));
    assert!(revoked.leftovers().is_empty());
}

#[test]
fn s4a_stage_checks_the_oid_after_the_chunks_authenticate() {
    // Every chunk authenticates under the entry's header, but the plaintext does not hash to
    // the oid the entry names: the envelope was sealed under a foreign oid.
    let s = Stage::new(300);
    let k = s.ks.obj();
    let foreign = oid_of(k.id, 1, b"another object");
    let spec = SealSpec { kind: 1, plain_len: 300, chunk_size: CHUNK, id: IdSpec::Oid(foreign) };
    let mut sealer = Sealer::with_salt(&k, &spec, [9; SALT_LEN]).unwrap();
    sealer.skip_oid_check();
    let mut out = Vec::new();
    sealer.write(&s.plain, &mut out).unwrap();
    sealer.finish(&mut out).unwrap();
    let liar = Stage::new(300);
    liar.sink.put_raw(ObjName::Pack(liar.pack.clone()), &out);
    let entry = Entry { oid: foreign, offset: 0, len: out.len() as u64, plain_len: 300, chunk_size: CHUNK, kind: 1 };
    let got = stage_object(&liar.sink, &RealOps, &k, &liar.dir(), &liar.pack, &entry, &|| false);
    assert_eq!(got, Err(StageErr::Damaged), "the oid binding fails");
    assert!(liar.leftovers().is_empty());
}

// ---------------------------------------------------------------- S4a-STAGEORDER, S4a-REPUBLISH

#[test]
fn s4a_stageorder_the_temp_is_synced_before_it_is_published_and_published_before_the_reply() {
    let s = Stage::new(300);
    let ops = RecOps::new();
    s.stage(&ops).unwrap();
    let (sync, publish, flush) = (ops.at("sync_file:temp"), ops.at("rename:temp->final"), ops.at_prefix("sync_dir:"));
    assert!(sync < publish && publish < flush, "{:?}", ops.events());
    assert!(ops.events().iter().rposition(|e| e.starts_with("append:")).unwrap() < sync, "every chunk is appended before the sync");
    assert!(s.file().exists(), "the final file is in place when the call answers");
}

#[test]
fn s4a_republish_an_existing_final_is_removed_first_and_a_crash_between_leaves_not_staged() {
    let s = Stage::new(300);
    s.stage(&RealOps).unwrap();
    let first = fs::read(s.file()).unwrap();
    // Staging again removes the existing final before it renames the temp into place.
    let ops = RecOps::new();
    s.stage(&ops).unwrap();
    assert!(ops.at("remove:final") < ops.at("rename:temp->final"), "{:?}", ops.events());
    assert_eq!(fs::read(s.file()).unwrap(), first);
    // A crash after the remove and before the rename: no final file, which is not staged.
    let crashing = RecOps::new();
    *crashing.refuse_rename.lock().unwrap() = true;
    assert_eq!(s.stage(&crashing), Err(StageErr::Io));
    assert!(!s.file().exists());
    assert_eq!(s.read(0), Err(StageReadErr::Missing));
    assert!(s.leftovers().is_empty(), "the failed copy removes its temp: {:?}", s.leftovers());
    s.stage(&RealOps).unwrap();
    assert_eq!(fs::read(s.file()).unwrap(), first, "a rerun stages it again");
}

// ---------------------------------------------------------------- S4a-STAGECLEAN (the stage half)

fn plant_stage(local: &Path, folder: &Id26, snap: char) -> PathBuf {
    let dir = snap_stage_dir(local, folder, &id(snap));
    fs::create_dir_all(&dir).unwrap();
    fs::write(dir.join("x.rss"), b"staged").unwrap();
    fs::write(dir.join("risu-write-0000000000000000.tmp"), b"temp").unwrap();
    dir
}

fn pulling(snap: char) -> BaseFile {
    let mut file = BaseFile::fresh(&folder());
    let target = PullTarget { state: "st".to_owned(), manifest_oid: "m".to_owned() };
    let pre = PullPre {
        state: "st".to_owned(),
        manifest_oid: "m".to_owned(),
        base_seq: 1,
        sides: Default::default(),
        omitted: vec![OmittedRef { kind: RefKind::Side, reference: "s".to_owned(), oid: None }],
    };
    file.begin_pull(&id(snap), target, pre, &|_| false, 1).unwrap();
    file
}

#[test]
fn s4a_stageclean_orphan_stage_directories_go_and_the_one_a_pull_pending_names_stays() {
    let scratch = Scratch::new();
    let local = scratch.path();
    let (a, b, c) = (plant_stage(local, &folder(), 'a'), plant_stage(local, &folder(), 'b'), plant_stage(local, &folder(), 'c'));
    let other = plant_stage(local, &id('g'), 'a');
    let stray = folder_stage_dir(local, &folder()).join("stray-file");
    fs::write(&stray, b"x").unwrap();
    // A parsed record whose pull pending names `b`.
    assert_eq!(cleanup_stages(local, &folder(), &BaseState::Ok(pulling('b'))), 2);
    assert!(!a.exists() && !c.exists() && b.exists());
    assert!(other.exists(), "another folder's stages are not this folder's");
    assert!(stray.exists(), "only directories are stages");
    assert_eq!(cleanup_stages(local, &folder(), &BaseState::Ok(pulling('b'))), 0, "nothing more to remove");
    // No record, or one with no pull pending: every stage is an orphan.
    let c = plant_stage(local, &folder(), 'c');
    assert_eq!(cleanup_stages(local, &folder(), &BaseState::Missing), 2);
    assert!(!b.exists() && !c.exists());
    let d = plant_stage(local, &folder(), 'd');
    let mut push = BaseFile::fresh(&folder());
    push.begin_push(&id('d'), None, 1);
    assert_eq!(cleanup_stages(local, &folder(), &BaseState::Ok(push)), 1, "a push pending names no stage");
    assert!(!d.exists());
}

#[test]
fn s4a_stageclean_no_stage_goes_over_a_record_that_is_not_missing_or_a_parsed_v1() {
    for state in [BaseState::Damaged, BaseState::Newer, BaseState::ReadFailed] {
        let scratch = Scratch::new();
        let dir = plant_stage(scratch.path(), &folder(), 'a');
        assert_eq!(cleanup_stages(scratch.path(), &folder(), &state), 0, "{state:?}");
        assert!(dir.exists(), "{state:?}");
    }
    let scratch = Scratch::new();
    assert_eq!(cleanup_stages(scratch.path(), &folder(), &BaseState::Missing), 0, "no stage root at all");
}

#[test]
fn s4a_stageclean_remove_stage_deletes_one_snapshots_directory_and_nothing_else() {
    let scratch = Scratch::new();
    let local = scratch.path();
    let (a, b) = (plant_stage(local, &folder(), 'a'), plant_stage(local, &folder(), 'b'));
    assert!(remove_stage(local, &folder(), &id('a')));
    assert!(!a.exists() && b.exists());
    assert!(!remove_stage(local, &folder(), &id('a')), "already gone");
}

#[test]
fn a_stage_path_is_built_only_from_parsed_ids_and_oids() {
    let local = Path::new("/l");
    let dir = snap_stage_dir(local, &folder(), &id('t'));
    assert_eq!(dir, local.join("sync-stage").join(folder().as_str()).join(id('t').as_str()));
    let oid = Id32([7; 32]);
    assert_eq!(stage_file_path(&dir, &oid), dir.join(format!("{}.rss", oid.to_text())));
}
