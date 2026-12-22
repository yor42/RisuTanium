//! Rows of the base record and the table files: S3-TABLEKEEP (the parts that need only
//! `base.rs`), S3-VFKEEP and S3-VFNOADOPT (Rust halves), S3-RESUME (packs carried), S3-OWNTEMP,
//! and the decode order. `cargo test --lib sync_folder::tests_base` selects them. The folder
//! is a real scratch directory; the log ops record the order of durable renames. Synthetic
//! data only.

use std::fs;
use std::io;
use std::path::Path;
use std::sync::Mutex;

use serde_json::{json, Map, Value};

use super::base::{
    base_file_name, cleanup_own_temps, decode_base, table_check_of, table_file_name, BaseErr, BaseFile, BaseState,
    BaseStore, TableState, BASE_READ_CAP, BASE_TEMP_PREFIX,
};
use super::sink::{Id26, ObjName, SyncSink, Tag8};
use super::test_mem_sink::MemSink;
use super::test_util::{is_code_text, Scratch};
use crate::durable_write::{FileOps, RealOps};

fn id(c: char) -> Id26 {
    Id26::parse(&c.to_string().repeat(26)).expect("a valid id")
}

fn folder() -> Id26 {
    id('f')
}

fn ids(chars: &str) -> Vec<String> {
    chars.chars().map(|c| id(c).as_str().to_owned()).collect()
}

/// `RealOps` that logs the target of every durable rename and can refuse the ones whose
/// target ends with a suffix.
struct LogOps {
    renames: Mutex<Vec<String>>,
    /// Every durable rename and every removal, in order: `rename:<name>`, `remove:<name>`.
    events: Mutex<Vec<String>>,
    fail_suffix: Mutex<Option<&'static str>>,
}

impl LogOps {
    fn new() -> LogOps {
        LogOps { renames: Mutex::new(Vec::new()), events: Mutex::new(Vec::new()), fail_suffix: Mutex::new(None) }
    }

    fn events(&self) -> Vec<String> {
        self.events.lock().unwrap().clone()
    }

    fn fail_renames_ending(&self, suffix: &'static str) {
        *self.fail_suffix.lock().unwrap() = Some(suffix);
    }

    fn renamed(&self) -> Vec<String> {
        self.renames.lock().unwrap().clone()
    }
}

impl FileOps for LogOps {
    fn create_synced(&self, temp: &Path, bytes: &[u8]) -> io::Result<()> {
        RealOps.create_synced(temp, bytes)
    }
    fn create_empty(&self, temp: &Path) -> io::Result<()> {
        RealOps.create_empty(temp)
    }
    fn append(&self, temp: &Path, offset: u64, bytes: &[u8]) -> io::Result<()> {
        RealOps.append(temp, offset, bytes)
    }
    fn sync_file(&self, path: &Path) -> io::Result<()> {
        RealOps.sync_file(path)
    }
    fn rename(&self, from: &Path, to: &Path) -> io::Result<()> {
        RealOps.rename(from, to)
    }
    fn sync_dir(&self, dir: &Path) -> io::Result<()> {
        RealOps.sync_dir(dir)
    }
    fn remove(&self, path: &Path) -> io::Result<()> {
        let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        self.events.lock().unwrap().push(format!("remove:{name}"));
        RealOps.remove(path)
    }
    fn sleep_ms(&self, ms: u64) {
        RealOps.sleep_ms(ms)
    }
    fn temp_name(&self) -> String {
        RealOps.temp_name()
    }
    fn open_read(&self, path: &Path) -> io::Result<Box<dyn io::Read + Send>> {
        RealOps.open_read(path)
    }
    fn rename_open(&self, file: &fs::File, from: &Path, to: &Path) -> io::Result<()> {
        let name = to.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        if let Some(suffix) = *self.fail_suffix.lock().unwrap() {
            if name.ends_with(suffix) {
                return Err(io::Error::new(io::ErrorKind::Other, "refused"));
            }
        }
        self.events.lock().unwrap().push(format!("rename:{name}"));
        self.renames.lock().unwrap().push(name);
        RealOps.rename_open(file, from, to)
    }
}

struct Rig {
    scratch: Scratch,
    store: BaseStore,
}

impl Rig {
    fn new() -> Rig {
        let scratch = Scratch::new();
        let store = BaseStore::new(scratch.path(), &folder());
        Rig { scratch, store }
    }

    fn path(&self, name: &str) -> std::path::PathBuf {
        self.scratch.path().join(name)
    }

    fn names(&self) -> Vec<String> {
        let mut names: Vec<String> = fs::read_dir(self.scratch.path())
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        names.sort();
        names
    }

    fn table(&self, gen: u64) -> String {
        table_file_name(&folder(), gen)
    }

    fn read_file(&self) -> BaseFile {
        match self.store.read(&RealOps) {
            BaseState::Ok(file) => file,
            other => panic!("{other:?}"),
        }
    }
}

/// A prepared push of snap `s`: table generation `gen`, state `st`.
fn prepared(rig: &Rig, ops: &LogOps, file: &mut BaseFile, snap: char, gen: u64, state: &str) {
    file.begin_push(&id(snap), None, 5);
    rig.store.commit_prepare(ops, file, gen, format!("table-{gen}").as_bytes(), Some(state)).expect("prepare");
}

// ---------------------------------------------------------------- decode

#[test]
fn decode_round_trips_a_full_record_and_keeps_unknown_pending_members() {
    let mut file = BaseFile::fresh(&folder());
    file.begin_push(&id('a'), Some(json!({"kind": "keep", "n": 2})), 7);
    file.add_pack(&id('p')).unwrap();
    file.prepare(3, &table_check_of(b"x"), Some("state-1")).unwrap();
    let mut rest = Map::new();
    rest.insert("target".to_owned(), json!({"future": true}));
    file.pending.as_mut().unwrap().rest = rest;
    file.bad.insert("loc".to_owned(), json!([1, 2]));
    file.run_seq = 9;
    let bytes = serde_json::to_vec(&file).unwrap();
    match decode_base(&bytes, &folder()) {
        BaseState::Ok(back) => assert_eq!(back, file),
        other => panic!("{other:?}"),
    }
}

#[test]
fn decode_order_newer_before_shape_and_damaged_for_every_other_failure() {
    let good = serde_json::to_value(BaseFile::fresh(&folder())).unwrap();
    let with = |edit: &dyn Fn(&mut Map<String, Value>)| -> Vec<u8> {
        let mut top = good.as_object().unwrap().clone();
        edit(&mut top);
        serde_json::to_vec(&Value::Object(top)).unwrap()
    };
    assert!(matches!(decode_base(&with(&|_| {}), &folder()), BaseState::Ok(_)));
    // A v2 record is newer whatever else it holds.
    assert_eq!(decode_base(br#"{"v":2,"x":[1]}"#, &folder()), BaseState::Newer);
    assert_eq!(decode_base(&with(&|t| drop(t.insert("v".into(), json!(2)))), &folder()), BaseState::Newer);
    let damaged: Vec<(&str, Vec<u8>)> = vec![
        ("not json", b"nope".to_vec()),
        ("array", b"[]".to_vec()),
        ("v0", with(&|t| drop(t.insert("v".into(), json!(0))))),
        ("v text", with(&|t| drop(t.insert("v".into(), json!("1"))))),
        ("no v", with(&|t| drop(t.remove("v")))),
        ("other folder", with(&|t| drop(t.insert("folderId".into(), json!(id('g').as_str()))))),
        ("unknown member", with(&|t| drop(t.insert("root".into(), json!(null))))),
        ("bad snapId", with(&|t| {
            t.insert("base".into(), json!({"snapId": "short", "state": "s", "manifestOid": "m", "lineage": [], "tableGen": 1, "tableCheck": "c"}));
        })),
        ("verifyFailed holds a bad id", with(&|t| drop(t.insert("verifyFailed".into(), json!(["x"]))))),
        ("bad is not an object", with(&|t| drop(t.insert("bad".into(), json!([]))))),
        ("over the cap", vec![b' '; BASE_READ_CAP + 1]),
    ];
    for (label, bytes) in damaged {
        assert_eq!(decode_base(&bytes, &folder()), BaseState::Damaged, "{label}");
    }
}

#[test]
fn a_base_naming_a_verify_failed_id_is_damaged() {
    let mut file = BaseFile::fresh(&folder());
    file.verify_failed = ids("a");
    file.base = Some(super::base::BaseInfo {
        snap_id: id('a').as_str().to_owned(),
        state: "s".into(),
        manifest_oid: "m".into(),
        lineage: Vec::new(),
        table_gen: 1,
        table_check: "c".into(),
    });
    assert_eq!(decode_base(&serde_json::to_vec(&file).unwrap(), &folder()), BaseState::Damaged);
}

#[test]
fn file_names_are_disjoint_from_the_record_and_the_store_temps() {
    assert_eq!(base_file_name(&folder()), format!("sync-base-{}.json", folder().as_str()));
    assert_eq!(table_file_name(&folder(), 4), format!("sync-base-{}-4.table", folder().as_str()));
    assert!(BASE_TEMP_PREFIX.starts_with("sync-base-"));
    assert!(!BASE_TEMP_PREFIX.starts_with("risu-write-"));
    assert!(!BASE_TEMP_PREFIX.starts_with(".sync-folder-"));
    assert!(is_code_text(BaseErr::Io.as_str()) && is_code_text(BaseErr::Order.as_str()));
}

#[test]
fn an_unparsable_or_newer_record_is_read_as_such_and_never_rewritten_by_the_store() {
    let rig = Rig::new();
    fs::write(rig.path(&base_file_name(&folder())), b"{ torn").unwrap();
    assert_eq!(rig.store.read(&RealOps), BaseState::Damaged);
    fs::write(rig.path(&base_file_name(&folder())), br#"{"v":3}"#).unwrap();
    assert_eq!(rig.store.read(&RealOps), BaseState::Newer);
    assert_eq!(fs::read(rig.path(&base_file_name(&folder()))).unwrap(), br#"{"v":3}"#);
    fs::remove_file(rig.path(&base_file_name(&folder()))).unwrap();
    assert_eq!(rig.store.read(&RealOps), BaseState::Missing);
}

// ---------------------------------------------------------------- S3-TABLEKEEP

#[test]
fn s3_tablekeep_the_table_is_durable_before_the_record_names_it() {
    let rig = Rig::new();
    let ops = LogOps::new();
    let mut file = BaseFile::fresh(&folder());
    file.begin_push(&id('a'), None, 1);
    rig.store.commit_prepare(&ops, &mut file, 2, b"table-bytes", Some("st")).unwrap();
    assert_eq!(ops.renamed(), vec![rig.table(2), base_file_name(&folder())]);
    let on_disk = rig.read_file();
    assert_eq!(on_disk.pending.as_ref().unwrap().table_gen, Some(2));
    assert_eq!(on_disk.pending.as_ref().unwrap().table_check.as_deref(), Some(table_check_of(b"table-bytes").as_str()));
    assert_eq!(rig.store.read_table(&RealOps, 2, &table_check_of(b"table-bytes")), TableState::Ok(b"table-bytes".to_vec()));
}

#[test]
fn s3_tablekeep_no_record_names_a_table_that_is_not_durable() {
    let rig = Rig::new();
    let ops = LogOps::new();
    let mut file = BaseFile::fresh(&folder());
    file.begin_push(&id('a'), None, 1);
    // The begin is durable first, as push_begin writes it.
    rig.store.write(&ops, &file).unwrap();
    ops.fail_renames_ending(".table");
    let before = fs::read(rig.path(&base_file_name(&folder()))).unwrap();
    assert_eq!(rig.store.commit_prepare(&ops, &mut file, 2, b"t", Some("st")), Err(BaseErr::Io));
    assert_eq!(fs::read(rig.path(&base_file_name(&folder()))).unwrap(), before);
    assert_eq!(file.pending.as_ref().unwrap().table_gen, None);
    assert!(!rig.names().contains(&rig.table(2)));
}

#[test]
fn s3_tablekeep_a_failed_record_write_leaves_the_in_memory_record_unchanged() {
    let rig = Rig::new();
    let ops = LogOps::new();
    let mut file = BaseFile::fresh(&folder());
    file.begin_push(&id('a'), None, 1);
    ops.fail_renames_ending(".json");
    let copy = file.clone();
    assert_eq!(rig.store.commit_prepare(&ops, &mut file, 2, b"t", Some("st")), Err(BaseErr::Io));
    assert_eq!(file, copy);
}

#[test]
fn s3_tablekeep_crash_after_the_commit_point_keeps_the_pending_table_and_adoption_names_it() {
    let rig = Rig::new();
    let ops = LogOps::new();
    let mut file = BaseFile::fresh(&folder());
    prepared(&rig, &ops, &mut file, 'a', 1, "state-a");
    rig.store.commit_advance(&ops, &mut file, &id('a'), "man-a", &[], &[]).unwrap();
    prepared(&rig, &ops, &mut file, 'b', 2, "state-b");
    // The process dies here: the next run reads the record from disk and cleans up.
    let after_crash = rig.store.read(&RealOps);
    assert_eq!(rig.store.cleanup_tables(&RealOps, &after_crash), 0, "base table 1 and pending table 2 both stay");
    assert!(rig.names().contains(&rig.table(1)) && rig.names().contains(&rig.table(2)));
    let BaseState::Ok(mut recovered) = after_crash else { panic!("parsed") };
    rig.store.commit_advance(&ops, &mut recovered, &id('b'), "man-b", &ids("a"), &[]).unwrap();
    let adopted = rig.read_file();
    let base = adopted.base.as_ref().unwrap();
    assert_eq!((base.snap_id.as_str(), base.table_gen, base.state.as_str()), (id('b').as_str(), 2, "state-b"));
    assert!(adopted.pending.is_none());
    assert_eq!(rig.store.read_table(&RealOps, 2, &base.table_check), TableState::Ok(b"table-2".to_vec()));
    assert!(!rig.names().contains(&rig.table(1)), "the old table goes after the advance");
}

#[test]
fn s3_tablekeep_the_old_table_is_removed_only_after_the_advance_record_write() {
    let rig = Rig::new();
    let ops = LogOps::new();
    let mut file = BaseFile::fresh(&folder());
    prepared(&rig, &ops, &mut file, 'a', 1, "state-a");
    rig.store.commit_advance(&ops, &mut file, &id('a'), "man-a", &[], &[]).unwrap();
    prepared(&rig, &ops, &mut file, 'b', 2, "state-b");
    let mark = ops.events().len();
    rig.store.commit_advance(&ops, &mut file, &id('b'), "man-b", &ids("a"), &[]).unwrap();
    assert_eq!(
        ops.events()[mark..].to_vec(),
        vec![format!("rename:{}", base_file_name(&folder())), format!("remove:{}", rig.table(1))],
        "the record names the new base before the old table goes"
    );
}

#[test]
fn s3_tablekeep_stale_tables_of_this_folder_are_deleted_and_the_kept_ones_stay() {
    let rig = Rig::new();
    let ops = LogOps::new();
    let mut file = BaseFile::fresh(&folder());
    prepared(&rig, &ops, &mut file, 'a', 1, "sa");
    rig.store.commit_advance(&ops, &mut file, &id('a'), "man-a", &[], &[]).unwrap();
    prepared(&rig, &ops, &mut file, 'b', 3, "sb");
    for gen in [0u64, 2, 9] {
        fs::write(rig.path(&rig.table(gen)), b"stale").unwrap();
    }
    let other = table_file_name(&id('g'), 2);
    fs::write(rig.path(&other), b"other folder").unwrap();
    fs::write(rig.path("sync-base-notatable.table"), b"x").unwrap();
    let state = rig.store.read(&RealOps);
    assert_eq!(rig.store.cleanup_tables(&RealOps, &state), 3);
    let names = rig.names();
    assert!(names.contains(&rig.table(1)) && names.contains(&rig.table(3)));
    assert!(!names.contains(&rig.table(0)) && !names.contains(&rig.table(2)) && !names.contains(&rig.table(9)));
    assert!(names.contains(&other) && names.contains(&"sync-base-notatable.table".to_owned()));
}

#[test]
fn s3_tablekeep_no_table_is_deleted_over_a_record_that_is_not_a_parsed_v1() {
    for planted in [Some(&b"{ torn"[..]), Some(&br#"{"v":2}"#[..]), None] {
        let rig = Rig::new();
        fs::write(rig.path(&rig.table(1)), b"t").unwrap();
        if let Some(bytes) = planted {
            fs::write(rig.path(&base_file_name(&folder())), bytes).unwrap();
        }
        let state = rig.store.read(&RealOps);
        assert!(!matches!(state, BaseState::Ok(_)));
        assert_eq!(rig.store.cleanup_tables(&RealOps, &state), 0);
        assert!(rig.names().contains(&rig.table(1)));
        assert_eq!(rig.store.cleanup_tables(&RealOps, &BaseState::ReadFailed), 0);
    }
}

#[test]
fn a_table_that_does_not_match_its_check_or_is_gone_reads_as_such() {
    let rig = Rig::new();
    let check = rig.store.write_table(&RealOps, 4, b"abcdef").unwrap();
    assert_eq!(check, table_check_of(b"abcdef"));
    assert_eq!(rig.store.read_table(&RealOps, 4, &check), TableState::Ok(b"abcdef".to_vec()));
    fs::write(rig.path(&rig.table(4)), b"abcdeX").unwrap();
    assert_eq!(rig.store.read_table(&RealOps, 4, &check), TableState::Damaged);
    assert_eq!(rig.store.read_table(&RealOps, 5, &check), TableState::Missing);
}

// ---------------------------------------------------------------- verifyFailed

#[test]
fn s3_vfkeep_begin_push_never_touches_verify_failed_or_the_base() {
    let ops = LogOps::new();
    let rig = Rig::new();
    let mut file = BaseFile::fresh(&folder());
    prepared(&rig, &ops, &mut file, 'a', 1, "sa");
    rig.store.commit_advance(&ops, &mut file, &id('a'), "man-a", &[], &[]).unwrap();
    file.begin_push(&id('b'), None, 2);
    file.mark_verify_failed(&id('b'));
    file.begin_push(&id('c'), None, 3);
    assert_eq!(file.verify_failed, ids("b"));
    assert_eq!(file.base.as_ref().unwrap().snap_id, id('a').as_str());
    assert_eq!(file.pending.as_ref().unwrap().snap_id.as_deref(), Some(id('c').as_str()));
}

#[test]
fn s3_vfkeep_verify_failed_clears_only_at_the_advance_of_a_root_that_supersedes_it() {
    let ops = LogOps::new();
    let rig = Rig::new();
    let mut file = BaseFile::fresh(&folder());
    file.mark_verify_failed(&id('m'));
    file.mark_verify_failed(&id('n'));
    file.mark_verify_failed(&id('m'));
    assert_eq!(file.verify_failed, ids("mn"));
    prepared(&rig, &ops, &mut file, 'c', 1, "sc");
    rig.store.commit_advance(&ops, &mut file, &id('c'), "man-c", &[], &ids("m")).unwrap();
    assert_eq!(file.verify_failed, ids("n"));
    assert_eq!(rig.read_file().verify_failed, ids("n"));
}

#[test]
fn s3_vfnoadopt_advance_for_a_verify_failed_id_answers_order_and_changes_nothing() {
    let ops = LogOps::new();
    let rig = Rig::new();
    let mut file = BaseFile::fresh(&folder());
    prepared(&rig, &ops, &mut file, 'r', 1, "sr");
    file.mark_verify_failed(&id('r'));
    rig.store.write(&ops, &file).unwrap();
    let before = fs::read(rig.path(&base_file_name(&folder()))).unwrap();
    let memory = file.clone();
    assert_eq!(rig.store.commit_advance(&ops, &mut file, &id('r'), "man-r", &[], &[]), Err(BaseErr::Order));
    assert_eq!(file, memory);
    assert_eq!(fs::read(rig.path(&base_file_name(&folder()))).unwrap(), before);
    assert!(file.base.is_none());
}

#[test]
fn advance_is_refused_out_of_order() {
    let mut file = BaseFile::fresh(&folder());
    assert_eq!(file.advance(&id('a'), "m", &[], &[]), Err(BaseErr::Order), "no pending");
    file.begin_push(&id('a'), None, 1);
    assert_eq!(file.advance(&id('a'), "m", &[], &[]), Err(BaseErr::Order), "not prepared");
    file.prepare(1, "c", Some("s")).unwrap();
    assert_eq!(file.advance(&id('b'), "m", &[], &[]), Err(BaseErr::Order), "another snapId");
    assert_eq!(file.advance(&id('a'), "m", &["short".to_owned()], &[]), Err(BaseErr::Order), "bad lineage");
    assert!(file.base.is_none() && file.pending.is_some());
    assert_eq!(file.advance(&id('a'), "m", &[], &[]), Ok(None));
    assert!(file.base.is_some() && file.pending.is_none());
}

#[test]
fn a_root_only_publish_keeps_the_recorded_base_state() {
    let mut file = BaseFile::fresh(&folder());
    file.begin_push(&id('a'), None, 1);
    file.prepare(1, "c", Some("first")).unwrap();
    file.prepare(2, "d", None).unwrap();
    let pending = file.pending.as_ref().unwrap();
    assert_eq!((pending.table_gen, pending.base_state.as_deref()), (Some(2), Some("first")));
}

// ---------------------------------------------------------------- S3-RESUME (Rust half)

#[test]
fn s3_resume_a_second_begin_carries_the_first_attempts_packs() {
    let mut file = BaseFile::fresh(&folder());
    file.begin_push(&id('a'), None, 1);
    file.add_pack(&id('p')).unwrap();
    file.add_pack(&id('q')).unwrap();
    file.add_pack(&id('p')).unwrap();
    file.begin_push(&id('b'), None, 2);
    assert_eq!(file.pending.as_ref().unwrap().packs, ids("pq"));
    let mut bare = BaseFile::fresh(&folder());
    assert_eq!(bare.add_pack(&id('p')), Err(BaseErr::Order));
}

// ---------------------------------------------------------------- S3-OWNTEMP

fn temp(tag: &str, c: char) -> ObjName {
    ObjName::Temp(Tag8::parse(tag).unwrap(), id(c))
}

#[test]
fn s3_owntemp_own_temps_go_and_others_stay() {
    let sink = MemSink::new();
    sink.put_raw(temp("aaaaaaaa", 'a'), b"mine");
    sink.put_raw(temp("aaaaaaaa", 'b'), b"mine too");
    sink.put_raw(temp("bbbbbbbb", 'c'), b"theirs");
    sink.put_raw(ObjName::Marker, b"{}");
    let listing = sink.list().unwrap();
    let state = BaseState::Ok(BaseFile::fresh(&folder()));
    let tag = Tag8::parse("aaaaaaaa").unwrap();
    assert_eq!(cleanup_own_temps(&sink, &listing, &tag, &state), 2);
    let names = sink.names();
    assert!(names.contains(&temp("bbbbbbbb", 'c')) && names.contains(&ObjName::Marker));
    assert!(!names.contains(&temp("aaaaaaaa", 'a')) && !names.contains(&temp("aaaaaaaa", 'b')));
}

#[test]
fn s3_owntemp_no_temp_is_deleted_when_the_record_is_not_a_parsed_v1() {
    for state in [BaseState::Newer, BaseState::Damaged, BaseState::Missing, BaseState::ReadFailed] {
        let sink = MemSink::new();
        sink.put_raw(temp("aaaaaaaa", 'a'), b"mine");
        let listing = sink.list().unwrap();
        let tag = Tag8::parse("aaaaaaaa").unwrap();
        assert_eq!(cleanup_own_temps(&sink, &listing, &tag, &state), 0);
        assert!(sink.names().contains(&temp("aaaaaaaa", 'a')));
    }
}
