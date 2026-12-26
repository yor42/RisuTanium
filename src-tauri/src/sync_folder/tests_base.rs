//! Rows of the base record and the table files: S3-TABLEKEEP (the parts that need only
//! `base.rs`), S3-VFKEEP and S3-VFNOADOPT (Rust halves), S3-RESUME (packs carried), S3-OWNTEMP,
//! and the decode order. `cargo test --lib sync_folder::tests_base` selects them. The folder
//! is a real scratch directory; the log ops record the order of durable renames. Synthetic
//! data only.

use std::collections::BTreeMap;
use std::fs;
use std::io;
use std::path::Path;
use std::sync::Mutex;

use serde_json::{json, Map, Value};

use super::base::{
    base_file_name, cleanup_own_temps, decode_base, table_check_of, table_file_name, BaseErr, BaseFile, BaseState,
    BaseStore, OmittedRef, PullPre, PullRefusal, PullTarget, RefKind, Replacing, TableState, BASE_READ_CAP,
    ASSET_REF_CAP, BASE_TEMP_PREFIX, PULL_LIST_CAP, REF_CAP,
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
    rest.insert("futureMember".to_owned(), json!({"future": true}));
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
        supersedes: Vec::new(),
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

// ---------------------------------------------------------------- S4a-RECORD, S4a-PENDING, S4a-PACKS

fn target() -> PullTarget {
    PullTarget { state: "st-t".to_owned(), manifest_oid: "m-t".to_owned() }
}

fn pre() -> PullPre {
    PullPre {
        state: "st-r".to_owned(),
        manifest_oid: "m-r".to_owned(),
        base_seq: 7,
        sides: BTreeMap::from([("side.iris".to_owned(), "oid-a".to_owned()), ("side.plugin-safe".to_owned(), "unreadable".to_owned())]),
        omitted: vec![
            OmittedRef { kind: RefKind::Asset, reference: "assets/o.png".to_owned(), oid: Some("oid-o".to_owned()) },
            OmittedRef { kind: RefKind::Inlay, reference: "inlay-1".to_owned(), oid: None },
        ],
    }
}

fn entry(reference: &str, pre_oid: Option<&str>, target_oid: &str) -> Replacing {
    Replacing {
        reference: reference.to_owned(),
        kind: RefKind::Asset,
        pre_oid: pre_oid.map(str::to_owned),
        target_oid: target_oid.to_owned(),
        failed: 0,
    }
}

fn in_view(present: &'static [char]) -> impl Fn(&Id26) -> bool {
    move |snap: &Id26| present.iter().any(|c| id(*c) == *snap)
}

/// A record holding a pending pull of snap `t`, started the way `pull_begin` starts one.
fn pulling() -> BaseFile {
    let mut file = BaseFile::fresh(&folder());
    file.begin_pull(&id('t'), target(), pre(), &in_view(&[]), 9).expect("a pull pending");
    file
}

fn round_trip(file: &BaseFile) -> BaseState {
    decode_base(&serde_json::to_vec(file).unwrap(), &folder())
}

#[test]
fn s4a_record_pull_members_round_trip_in_the_planned_shape() {
    let mut file = pulling();
    assert_eq!(file.add_replacing(entry("assets/x.png", Some("oid-1"), "oid-2")), Ok(true));
    assert_eq!(file.add_replacing(entry("assets/y.png", None, "oid-3")), Ok(true));
    match round_trip(&file) {
        BaseState::Ok(back) => assert_eq!(back, file),
        other => panic!("{other:?}"),
    }
    let written: Value = serde_json::to_value(&file).unwrap();
    assert_eq!(
        written["pending"],
        json!({
            "kind": "pull",
            "snapId": id('t').as_str(),
            "packs": [],
            "startedAt": 9,
            "target": {"state": "st-t", "manifestOid": "m-t"},
            "pre": {
                "state": "st-r", "manifestOid": "m-r", "baseSeq": 7,
                "sides": {"side.iris": "oid-a", "side.plugin-safe": "unreadable"},
                "omitted": [
                    {"kind": "asset", "ref": "assets/o.png", "oid": "oid-o"},
                    {"kind": "inlay", "ref": "inlay-1", "oid": null},
                ],
            },
            "replacing": [
                {"ref": "assets/x.png", "kind": "asset", "preOid": "oid-1", "targetOid": "oid-2"},
                {"ref": "assets/y.png", "kind": "asset", "preOid": null, "targetOid": "oid-3"},
            ],
            "committing": false,
            "landed": false,
            "sideStarted": false,
        })
    );
}

/// The record of `pulling()` as JSON, edited by `edit` on its `pending` object.
fn pulling_bytes(edit: &dyn Fn(&mut Map<String, Value>)) -> Vec<u8> {
    let mut file = pulling();
    file.add_replacing(entry("assets/x.png", Some("oid-1"), "oid-2")).unwrap();
    let mut value = serde_json::to_value(&file).unwrap();
    edit(value["pending"].as_object_mut().unwrap());
    serde_json::to_vec(&value).unwrap()
}

#[test]
fn s4a_record_a_pull_pending_that_breaks_a_member_rule_makes_the_record_damaged() {
    let sub = |name: &'static str, edit: fn(&mut Value)| move |p: &mut Map<String, Value>| edit(p.get_mut(name).unwrap());
    let cases: Vec<(&str, Box<dyn Fn(&mut Map<String, Value>)>)> = vec![
        ("unknown pending member", Box::new(|p| drop(p.insert("extra".into(), json!(1))))),
        ("unknown target member", Box::new(sub("target", |v| drop(v.as_object_mut().unwrap().insert("x".into(), json!(1)))))),
        ("unknown pre member", Box::new(sub("pre", |v| drop(v.as_object_mut().unwrap().insert("x".into(), json!(1)))))),
        ("unknown omitted member", Box::new(sub("pre", |v| drop(v["omitted"][0].as_object_mut().unwrap().insert("x".into(), json!(1)))))),
        ("unknown replacing member", Box::new(sub("replacing", |v| drop(v[0].as_object_mut().unwrap().insert("x".into(), json!(1)))))),
        ("bad replacing kind", Box::new(sub("replacing", |v| v[0]["kind"] = json!("unit")))),
        ("bad omitted kind", Box::new(sub("pre", |v| v["omitted"][0]["kind"] = json!("unit")))),
        ("target state not a token", Box::new(sub("target", |v| v["state"] = json!("no good")))),
        ("pre manifest not a token", Box::new(sub("pre", |v| v["manifestOid"] = json!("")))),
        ("side oid not a token", Box::new(sub("pre", |v| v["sides"]["side.iris"] = json!("a b")))),
        ("target oid not a token", Box::new(sub("replacing", |v| v[0]["targetOid"] = json!("a b")))),
        ("pre oid not a token", Box::new(sub("replacing", |v| v[0]["preOid"] = json!("a b")))),
        ("omitted oid not a token", Box::new(sub("pre", |v| v["omitted"][0]["oid"] = json!("a b")))),
        ("empty ref", Box::new(sub("replacing", |v| v[0]["ref"] = json!("")))),
        ("asset ref over the cap", Box::new(sub("replacing", |v| v[0]["ref"] = json!("r".repeat(ASSET_REF_CAP + 1))))),
        ("omitted asset ref over the cap", Box::new(sub("pre", |v| v["omitted"][0]["ref"] = json!("r".repeat(ASSET_REF_CAP + 1))))),
        ("inlay replacing ref over the cap", Box::new(sub("replacing", |v| {
            v[0]["kind"] = json!("inlay");
            v[0]["ref"] = json!("r".repeat(REF_CAP + 1));
        }))),
        ("side replacing ref over the cap", Box::new(sub("replacing", |v| {
            v[0]["kind"] = json!("side");
            v[0]["ref"] = json!("r".repeat(REF_CAP + 1));
        }))),
        ("omitted inlay ref over the cap", Box::new(sub("pre", |v| v["omitted"][1]["ref"] = json!("r".repeat(REF_CAP + 1))))),
        ("side id over the cap", Box::new(sub("pre", |v| {
            v["sides"] = json!({ "s".repeat(REF_CAP + 1): "oid-a" });
        }))),
        ("empty side id", Box::new(sub("pre", |v| v["sides"] = json!({ "": "oid-a" })))),
        ("baseSeq not a number", Box::new(sub("pre", |v| v["baseSeq"] = json!("7")))),
        ("committing not a bool", Box::new(|p| drop(p.insert("committing".into(), json!(1))))),
        ("landed not a bool", Box::new(|p| drop(p.insert("landed".into(), json!("no"))))),
        ("a pull member on a push pending", Box::new(|p| drop(p.insert("kind".into(), json!("push"))))),
    ];
    for (label, edit) in cases {
        assert_eq!(decode_base(&pulling_bytes(&*edit), &folder()), BaseState::Damaged, "{label}");
    }
    // The members at their limits are accepted.
    let mut at_cap = pulling();
    at_cap.add_replacing(entry(&"r".repeat(ASSET_REF_CAP), None, "o")).unwrap();
    let inlay = Replacing { kind: RefKind::Inlay, ..entry(&"i".repeat(REF_CAP), None, "o") };
    at_cap.add_replacing(inlay).unwrap();
    let pre = at_cap.pending.as_mut().unwrap().pre.as_mut().unwrap();
    pre.omitted[1].reference = "i".repeat(REF_CAP);
    pre.sides.insert("s".repeat(REF_CAP), "oid-a".to_owned());
    assert!(matches!(round_trip(&at_cap), BaseState::Ok(_)));
    assert!(matches!(decode_base(&pulling_bytes(&|_| {}), &folder()), BaseState::Ok(_)));
}

#[test]
fn s4a_record_the_list_caps_hold_in_memory() {
    let mut file = pulling();
    let pending = file.pending.as_mut().unwrap();
    pending.replacing = Some((0..PULL_LIST_CAP).map(|n| entry(&n.to_string(), None, "o")).collect());
    assert!(file.valid_for(&folder()), "the cap itself is accepted");
    file.pending.as_mut().unwrap().replacing.as_mut().unwrap().push(entry("one-more", None, "o"));
    assert!(!file.valid_for(&folder()), "one past the replacing cap");
    let mut file = pulling();
    let omitted = |n: usize| OmittedRef { kind: RefKind::Asset, reference: n.to_string(), oid: None };
    file.pending.as_mut().unwrap().pre.as_mut().unwrap().omitted = (0..PULL_LIST_CAP).map(omitted).collect();
    assert!(file.valid_for(&folder()), "the omitted cap itself is accepted");
    let mut file = pulling();
    file.pending.as_mut().unwrap().pre.as_mut().unwrap().omitted = (0..=PULL_LIST_CAP).map(omitted).collect();
    assert!(!file.valid_for(&folder()), "one past the omitted cap");
    let mut file = pulling();
    file.pending.as_mut().unwrap().pre.as_mut().unwrap().sides = (0..PULL_LIST_CAP).map(|n| (n.to_string(), "oid".to_owned())).collect();
    assert!(file.valid_for(&folder()), "the sides cap itself is accepted");
    let mut file = pulling();
    file.pending.as_mut().unwrap().pre.as_mut().unwrap().sides = (0..=PULL_LIST_CAP).map(|n| (n.to_string(), "oid".to_owned())).collect();
    assert!(!file.valid_for(&folder()), "one past the sides cap");
}

#[test]
fn s4a_record_a_pull_pending_above_the_writer_bound_is_refused_with_io_and_the_record_stays() {
    let rig = Rig::new();
    let mut file = pulling();
    rig.store.write(&RealOps, &file).unwrap();
    let before = fs::read(rig.path(&base_file_name(&folder()))).unwrap();
    let big: Vec<OmittedRef> = (0..9_000)
        .map(|n| OmittedRef { kind: RefKind::Asset, reference: format!("{n:0>1024}"), oid: None })
        .collect();
    file.pending.as_mut().unwrap().pre.as_mut().unwrap().omitted = big;
    assert_eq!(rig.store.write(&RealOps, &file), Err(BaseErr::Io));
    assert_eq!(fs::read(rig.path(&base_file_name(&folder()))).unwrap(), before);
}

#[test]
fn s4a_pushrec_a_push_record_keeps_its_bytes_and_its_unknown_members() {
    let mut file = BaseFile::fresh(&folder());
    file.begin_push(&id('a'), Some(json!({"kind": "keep"})), 7);
    file.add_pack(&id('p')).unwrap();
    file.prepare(3, &table_check_of(b"x"), Some("state-1")).unwrap();
    let expected = format!(
        concat!(
            r#"{{"v":1,"folderId":"{f}","base":null,"pending":{{"kind":"push","snapId":"{a}","packs":["{p}"],"#,
            r#""startedAt":7,"choice":{{"kind":"keep"}},"tableGen":3,"tableCheck":"{c}","baseState":"state-1"}},"#,
            r#""verifyFailed":[],"bad":{{}},"seen":{{}},"gc":{{}},"runSeq":0}}"#
        ),
        f = folder().as_str(),
        a = id('a').as_str(),
        p = id('p').as_str(),
        c = table_check_of(b"x"),
    );
    assert_eq!(String::from_utf8(serde_json::to_vec(&file).unwrap()).unwrap(), expected);
    // A push pending with a member this build does not know is carried verbatim.
    let with_future = expected.replace(r#""baseState":"state-1"}"#, r#""baseState":"state-1","futureMember":[1,2]}"#);
    match decode_base(with_future.as_bytes(), &folder()) {
        BaseState::Ok(back) => assert_eq!(String::from_utf8(serde_json::to_vec(&back).unwrap()).unwrap(), with_future),
        other => panic!("{other:?}"),
    }
}

#[test]
fn s4a_pending_begin_pull_refuses_in_the_order_of_the_plan_and_changes_nothing() {
    let start = |file: &mut BaseFile, snap: char, choice: Option<Value>| file.begin_push(&id(snap), choice, 1);
    // A pull pending first.
    let mut file = pulling();
    let before = file.clone();
    assert_eq!(file.begin_pull(&id('u'), target(), pre(), &in_view(&['t']), 2), Err(PullRefusal::PullPending));
    assert_eq!(file, before);
    // A push pending with a choice, whatever its root.
    for present in [&['a'][..], &[][..]] {
        let mut file = BaseFile::fresh(&folder());
        start(&mut file, 'a', Some(json!({"kind": "keep"})));
        let before = file.clone();
        let seen: Vec<char> = present.to_vec();
        let got = file.begin_pull(&id('t'), target(), pre(), &move |s: &Id26| seen.iter().any(|c| id(*c) == *s), 2);
        assert_eq!(got, Err(PullRefusal::NeedsChoice));
        assert_eq!(file, before);
    }
    // A push pending whose root is in the view and not verify-failed.
    let mut file = BaseFile::fresh(&folder());
    start(&mut file, 'a', None);
    let before = file.clone();
    assert_eq!(file.begin_pull(&id('t'), target(), pre(), &in_view(&['a']), 2), Err(PullRefusal::Order));
    assert_eq!(file, before);
    // A body that cannot be written back is refused with nothing changed.
    let mut file = BaseFile::fresh(&folder());
    let before = file.clone();
    let mut bad = pre();
    bad.state = "no good".to_owned();
    assert_eq!(file.begin_pull(&id('t'), target(), bad, &in_view(&[]), 2), Err(PullRefusal::Invalid));
    assert_eq!(file, before);
    // Nothing pending, or no record content at all: 0 packs.
    assert_eq!(BaseFile::fresh(&folder()).begin_pull(&id('t'), target(), pre(), &in_view(&['a']), 2), Ok(0));
}

#[test]
fn s4a_packs_a_root_absent_or_verify_failed_push_hands_its_packs_to_the_pull() {
    for failed in [false, true] {
        let mut file = BaseFile::fresh(&folder());
        file.begin_push(&id('a'), None, 1);
        file.add_pack(&id('p')).unwrap();
        file.add_pack(&id('q')).unwrap();
        let present: &'static [char] = if failed { &['a'] } else { &[] };
        if failed {
            file.mark_verify_failed(&id('a'));
        }
        assert_eq!(file.begin_pull(&id('t'), target(), pre(), &in_view(present), 5), Ok(2), "failed: {failed}");
        let pending = file.pending.as_ref().unwrap();
        assert_eq!((pending.kind.as_str(), pending.packs.clone()), ("pull", ids("pq")));
        assert!(file.is_verify_failed(&id('a')) == failed, "verifyFailed is untouched");
        match round_trip(&file) {
            BaseState::Ok(back) => assert_eq!(back.pending.unwrap().packs, ids("pq")),
            other => panic!("{other:?}"),
        }
    }
}

#[test]
fn s4a_pending_begin_pull_leaves_base_and_verify_failed_alone() {
    let rig = Rig::new();
    let ops = LogOps::new();
    let mut file = BaseFile::fresh(&folder());
    prepared(&rig, &ops, &mut file, 'a', 1, "st-a");
    file.advance(&id('a'), "m-a", &[], &[]).unwrap();
    file.mark_verify_failed(&id('v'));
    let (base, failed) = (file.base.clone(), file.verify_failed.clone());
    file.begin_pull(&id('t'), target(), pre(), &in_view(&[]), 5).unwrap();
    assert_eq!((file.base, file.verify_failed), (base, failed));
}

#[test]
fn s4a_pending_add_replacing_appends_once_and_refuses_what_it_cannot_take() {
    let mut file = pulling();
    assert_eq!(file.add_replacing(entry("assets/x.png", Some("a"), "b")), Ok(true));
    let after_first = file.clone();
    assert_eq!(file.add_replacing(entry("assets/x.png", Some("a"), "b")), Ok(false), "an identical entry is a no-op");
    assert_eq!(file, after_first);
    assert_eq!(file.add_replacing(entry("assets/x.png", Some("a"), "other")), Err(BaseErr::Conflict));
    assert_eq!(file.add_replacing(entry("assets/x.png", None, "b")), Err(BaseErr::Conflict));
    assert_eq!(file, after_first);
    let mut inlay = entry("assets/x.png", Some("a"), "b");
    inlay.kind = RefKind::Inlay;
    assert_eq!(file.add_replacing(inlay), Ok(true), "the same ref under another kind is another entry");
    // Without a pull pending: order, whatever else the record holds.
    let mut none = BaseFile::fresh(&folder());
    assert_eq!(none.add_replacing(entry("a", None, "b")), Err(BaseErr::Order));
    let mut push = BaseFile::fresh(&folder());
    push.begin_push(&id('a'), None, 1);
    assert_eq!(push.add_replacing(entry("a", None, "b")), Err(BaseErr::Order));
    // The list cap refuses with io.
    let mut full = pulling();
    full.pending.as_mut().unwrap().replacing = Some((0..PULL_LIST_CAP).map(|n| entry(&n.to_string(), None, "o")).collect());
    assert_eq!(full.add_replacing(entry("one-more", None, "o")), Err(BaseErr::Io));
}

#[test]
fn s4a_stageclean_drop_pull_clears_only_an_uncommitted_pull_pending() {
    let mut file = pulling();
    file.add_replacing(entry("assets/x.png", None, "b")).unwrap();
    file.pending.as_mut().unwrap().committing = Some(true);
    let committing = file.clone();
    assert_eq!(file.drop_pull(), Err(BaseErr::Order));
    assert_eq!(file, committing, "a committing pull pending is never dropped");
    file.pending.as_mut().unwrap().committing = Some(false);
    assert_eq!(file.drop_pull(), Ok(Some(id('t'))));
    assert!(file.pending.is_none());
    assert_eq!(file.drop_pull(), Err(BaseErr::Order), "no pull pending");
    let mut push = BaseFile::fresh(&folder());
    push.begin_push(&id('a'), None, 1);
    let before = push.clone();
    assert_eq!(push.drop_pull(), Err(BaseErr::Order), "a push pending is not a pull pending");
    assert_eq!(push, before);
    // The record keeps its base and verifyFailed.
    let mut keep = pulling();
    keep.mark_verify_failed(&id('v'));
    keep.drop_pull().unwrap();
    assert!(keep.is_verify_failed(&id('v')));
}

#[test]
fn base_err_texts_stay_bare_codes() {
    for err in [BaseErr::Io, BaseErr::Order, BaseErr::Conflict] {
        assert!(is_code_text(err.as_str()), "{err:?}");
    }
}

// ---------------------------------------------------------------- S4b-LENIENT and the commit members (S4b-1)

fn read_pending(edit: &dyn Fn(&mut Map<String, Value>)) -> BaseState {
    decode_base(&pulling_bytes(edit), &folder())
}

fn parsed(state: BaseState) -> BaseFile {
    match state {
        BaseState::Ok(file) => file,
        other => panic!("{other:?}"),
    }
}

#[test]
fn s4b_lenient_side_started_reads_s4a_false_absence_and_an_id_and_keeps_true_damaged() {
    let started = |edit: &dyn Fn(&mut Map<String, Value>)| parsed(read_pending(edit)).pending.unwrap().side_started_id().map(str::to_owned);
    assert_eq!(started(&|_| {}), None, "the S4a false form is read as no side");
    assert_eq!(started(&|p| drop(p.remove("sideStarted"))), None, "an absent member is no side");
    assert_eq!(started(&|p| drop(p.insert("sideStarted".into(), Value::Null))), None, "null is no side");
    assert_eq!(started(&|p| drop(p.insert("sideStarted".into(), json!("side.iris")))), Some("side.iris".to_owned()), "an id is read as that id");
    for (label, bad) in [
        ("true", json!(true)),
        ("a number", json!(1)),
        ("an empty id", json!("")),
        ("an id over the cap", json!("s".repeat(REF_CAP + 1))),
        ("an array", json!(["side.iris"])),
    ] {
        assert_eq!(read_pending(&|p| drop(p.insert("sideStarted".into(), bad.clone()))), BaseState::Damaged, "{label}");
    }
    assert!(matches!(read_pending(&|p| drop(p.insert("sideStarted".into(), json!("s".repeat(REF_CAP))))), BaseState::Ok(_)), "an id at the cap");
}

#[test]
fn s4b_lenient_failed_defaults_to_zero_is_omitted_at_zero_and_round_trips_above_it() {
    let file = parsed(read_pending(&|_| {}));
    assert_eq!(file.pending.as_ref().unwrap().replacing.as_ref().unwrap()[0].failed, 0, "an S4a entry has no failed member");
    let written: Value = serde_json::to_value(&file).unwrap();
    assert!(written["pending"]["replacing"][0].get("failed").is_none(), "zero is not written");
    let counted = parsed(read_pending(&|p| p["replacing"][0]["failed"] = json!(3)));
    assert_eq!(counted.pending.as_ref().unwrap().replacing.as_ref().unwrap()[0].failed, 3);
    assert_eq!(serde_json::to_value(&counted).unwrap()["pending"]["replacing"][0]["failed"], json!(3));
    for (label, bad) in [("negative", json!(-1)), ("a string", json!("1")), ("a bool", json!(false)), ("over u32", json!(4_294_967_296u64))] {
        assert_eq!(read_pending(&|p| p["replacing"][0]["failed"] = bad.clone()), BaseState::Damaged, "{label}");
    }
}

#[test]
fn s4b_lenient_lineage_and_omitted_list_default_absent_and_are_bounded_when_present() {
    let file = parsed(read_pending(&|_| {}));
    let pending = file.pending.as_ref().unwrap();
    assert_eq!((&pending.lineage, &pending.omitted_list), (&None, &None));
    let written = serde_json::to_value(&file).unwrap();
    assert!(written["pending"].get("lineage").is_none() && written["pending"].get("omittedList").is_none());
    let full = parsed(read_pending(&|p| {
        p.insert("lineage".into(), json!(ids("ab")));
        p.insert("omittedList".into(), json!("om-1"));
    }));
    assert_eq!(full.pending.as_ref().unwrap().lineage, Some(ids("ab")));
    assert_eq!(full.pending.as_ref().unwrap().omitted_list.as_deref(), Some("om-1"));
    let over: Vec<String> = (0..257).map(|_| id('a').as_str().to_owned()).collect();
    let at_cap: Vec<String> = (0..256).map(|_| id('a').as_str().to_owned()).collect();
    assert!(matches!(read_pending(&|p| drop(p.insert("lineage".into(), json!(at_cap)))), BaseState::Ok(_)));
    for (label, member, bad) in [
        ("a bad id", "lineage", json!(["x"])),
        ("a lineage over the cap", "lineage", json!(over)),
        ("an omittedList that is no token", "omittedList", json!("a b")),
        ("an empty omittedList", "omittedList", json!("")),
        ("a numeric omittedList", "omittedList", json!(5)),
    ] {
        assert_eq!(read_pending(&|p| drop(p.insert(member.into(), bad.clone()))), BaseState::Damaged, "{label}");
    }
    // They are pull members: a push pending refuses them.
    let mut push = BaseFile::fresh(&folder());
    push.begin_push(&id('a'), None, 1);
    let mut value = serde_json::to_value(&push).unwrap();
    value["pending"]["lineage"] = json!(ids("a"));
    assert_eq!(decode_base(&serde_json::to_vec(&value).unwrap(), &folder()), BaseState::Damaged);
}

#[test]
fn s4b_lenient_a_push_record_and_a_begin_pull_record_are_written_in_their_s4a_bytes() {
    let mut push = BaseFile::fresh(&folder());
    push.begin_push(&id('a'), None, 5);
    let want = format!(
        r#"{{"v":1,"folderId":"{}","base":null,"pending":{{"kind":"push","snapId":"{}","packs":[],"startedAt":5}},"verifyFailed":[],"bad":{{}},"seen":{{}},"gc":{{}},"runSeq":0}}"#,
        id('f').as_str(),
        id('a').as_str()
    );
    assert_eq!(String::from_utf8(serde_json::to_vec(&push).unwrap()).unwrap(), want, "a push record carries no pull member");
    let begun = serde_json::to_value(pulling()).unwrap();
    let pending = begun["pending"].as_object().unwrap();
    assert_eq!(pending["sideStarted"], json!(false), "begin_pull keeps the S4a form");
    for absent in ["failed", "lineage", "omittedList", "baseState"] {
        assert!(!pending.contains_key(absent), "{absent}");
    }
}

#[test]
fn s4b_committing_uncommit_landed_sidestarted_and_failed_move_one_pull_pending_through_its_phases() {
    let mut file = pulling();
    file.add_replacing(entry("assets/x.png", Some("a"), "b")).unwrap();
    let phase = |f: &BaseFile| {
        let p = f.pending.as_ref().unwrap();
        (p.committing, p.landed)
    };
    assert_eq!(file.land_pull(None), Err(BaseErr::Order), "not committing");
    assert_eq!(file.uncommit_pull(), Err(BaseErr::Order));
    assert_eq!(file.start_side("side.iris"), Err(BaseErr::Order), "not landed");
    assert_eq!(file.fail_item(RefKind::Asset, "assets/x.png"), Err(BaseErr::Order), "not landed");
    assert_eq!(file.commit_pull("st-after", &ids("a"), Some("om"), &[]), Ok(()));
    assert_eq!(phase(&file), (Some(true), Some(false)));
    let pending = file.pending.as_ref().unwrap();
    assert_eq!((pending.base_state.as_deref(), pending.lineage.clone(), pending.omitted_list.as_deref()), (Some("st-after"), Some(ids("a")), Some("om")));
    assert_eq!(file.commit_pull("st-2", &[], None, &[]), Err(BaseErr::Order), "already committing");
    assert_eq!(file.uncommit_pull(), Ok(()));
    assert_eq!(phase(&file), (Some(false), Some(false)));
    let pending = file.pending.as_ref().unwrap();
    assert_eq!((&pending.base_state, &pending.lineage, &pending.omitted_list), (&None, &None, &None), "the members are cleared");
    assert_eq!(file.commit_pull("st-after", &ids("a"), None, &[]), Ok(()));
    assert_eq!(file.land_pull(None), Ok(true));
    assert_eq!(file.land_pull(None), Ok(false), "already landed writes nothing");
    assert_eq!(phase(&file), (Some(true), Some(true)));
    assert_eq!(file.commit_pull("st-3", &[], None, &[]), Err(BaseErr::Order), "landed");
    assert_eq!(file.uncommit_pull(), Err(BaseErr::Order), "landed");
    assert_eq!(file.start_side("side.iris"), Ok(()));
    assert_eq!(file.pending.as_ref().unwrap().side_started_id(), Some("side.iris"));
    assert_eq!(file.fail_item(RefKind::Asset, "assets/x.png"), Ok(()));
    assert_eq!(file.fail_item(RefKind::Asset, "assets/x.png"), Ok(()));
    assert_eq!(file.pending.as_ref().unwrap().replacing.as_ref().unwrap()[0].failed, 2);
    assert_eq!(file.fail_item(RefKind::Inlay, "assets/x.png"), Err(BaseErr::Conflict), "another kind is another entry");
    assert_eq!(file.fail_item(RefKind::Asset, "assets/none.png"), Err(BaseErr::Conflict));
    let mut push = BaseFile::fresh(&folder());
    push.begin_push(&id('a'), None, 1);
    for result in [push.commit_pull("s", &[], None, &[]), push.uncommit_pull(), push.land_pull(None).map(|_| ()), push.start_side("side.iris"), push.fail_item(RefKind::Asset, "x")] {
        assert_eq!(result, Err(BaseErr::Order), "a push pending has no pull phases");
    }
}

#[test]
fn s4b_failed_saturates_instead_of_wrapping() {
    let mut file = pulling();
    file.add_replacing(entry("assets/x.png", None, "b")).unwrap();
    file.commit_pull("st-after", &[], None, &[]).unwrap();
    file.land_pull(None).unwrap();
    file.pending.as_mut().unwrap().replacing.as_mut().unwrap()[0].failed = u32::MAX;
    assert_eq!(file.fail_item(RefKind::Asset, "assets/x.png"), Ok(()));
    assert_eq!(file.pending.as_ref().unwrap().replacing.as_ref().unwrap()[0].failed, u32::MAX);
}

#[test]
fn s4b_add_replacing_ignores_the_failed_count_when_it_compares_and_stores_zero() {
    let mut file = pulling();
    file.add_replacing(entry("assets/x.png", Some("a"), "b")).unwrap();
    file.pending.as_mut().unwrap().replacing.as_mut().unwrap()[0].failed = 2;
    assert_eq!(file.add_replacing(entry("assets/x.png", Some("a"), "b")), Ok(false), "a retried entry is not a conflict");
    assert_eq!(file.pending.as_ref().unwrap().replacing.as_ref().unwrap()[0].failed, 2, "and keeps its count");
    let mut counted = entry("assets/y.png", None, "c");
    counted.failed = 9;
    assert_eq!(file.add_replacing(counted), Ok(true));
    assert_eq!(file.pending.as_ref().unwrap().replacing.as_ref().unwrap()[1].failed, 0, "the page cannot name a count");
}

/// A record with a base at table generation 1 and a landed pull pending of `t`.
fn landed_over_a_base(rig: &Rig) -> BaseFile {
    let check = rig.store.write_table(&RealOps, 1, b"old-table").unwrap();
    let mut file = pulling();
    file.base = Some(super::base::BaseInfo {
        snap_id: id('a').as_str().to_owned(),
        state: "st-r".to_owned(),
        manifest_oid: "m-r".to_owned(),
        lineage: Vec::new(),
        table_gen: 1,
        table_check: check,
        supersedes: Vec::new(),
    });
    file.commit_pull("st-after", &ids("ab"), Some("om"), &[]).unwrap();
    file.land_pull(None).unwrap();
    rig.store.write(&RealOps, &file).unwrap();
    file
}

#[test]
fn s4b_advance_writes_the_table_then_the_record_and_only_then_removes_the_old_table() {
    let rig = Rig::new();
    let mut file = landed_over_a_base(&rig);
    let ops = LogOps::new();
    assert_eq!(rig.store.commit_pull_advance(&ops, &mut file, b"new-table"), Ok(id('t')));
    assert_eq!(ops.events(), vec![format!("rename:{}", rig.table(2)), format!("rename:{}", base_file_name(&folder())), format!("remove:{}", rig.table(1))]);
    let base = file.base.clone().unwrap();
    assert_eq!(
        (base.snap_id.as_str(), base.state.as_str(), base.manifest_oid.as_str(), base.lineage.clone(), base.table_gen, base.table_check.clone()),
        (id('t').as_str(), "st-after", "m-t", ids("ab"), 2, table_check_of(b"new-table")),
        "the state comes from the pending, never from a caller"
    );
    assert!(file.pending.is_none());
    assert_eq!(rig.read_file(), file, "the record on disk is the one in memory");
    assert_eq!(fs::read(rig.path(&rig.table(2))).unwrap(), b"new-table");
    assert!(!rig.path(&rig.table(1)).exists());
}

#[test]
fn s4b_advance_a_table_that_cannot_be_made_durable_leaves_the_record_and_the_old_table() {
    let rig = Rig::new();
    let mut file = landed_over_a_base(&rig);
    let before = file.clone();
    let on_disk = fs::read(rig.path(&base_file_name(&folder()))).unwrap();
    let ops = LogOps::new();
    ops.fail_renames_ending(".table");
    assert_eq!(rig.store.commit_pull_advance(&ops, &mut file, b"new-table"), Err(BaseErr::Io));
    assert_eq!(file, before);
    assert_eq!(fs::read(rig.path(&base_file_name(&folder()))).unwrap(), on_disk, "no record write before the table is durable");
    assert!(ops.renamed().is_empty() && rig.path(&rig.table(1)).exists());
}

#[test]
fn s4b_advance_a_record_write_that_fails_keeps_the_pending_and_the_old_table() {
    let rig = Rig::new();
    let mut file = landed_over_a_base(&rig);
    let before = file.clone();
    let on_disk = fs::read(rig.path(&base_file_name(&folder()))).unwrap();
    let ops = LogOps::new();
    ops.fail_renames_ending(".json");
    assert_eq!(rig.store.commit_pull_advance(&ops, &mut file, b"new-table"), Err(BaseErr::Io));
    assert_eq!(file, before);
    assert_eq!(fs::read(rig.path(&base_file_name(&folder()))).unwrap(), on_disk);
    assert!(rig.path(&rig.table(1)).exists(), "the old table goes only after the record names the new one");
    assert!(!ops.events().contains(&format!("remove:{}", rig.table(1))));
}

#[test]
fn s4b_advance_refuses_what_it_cannot_adopt_and_writes_no_table() {
    let rig = Rig::new();
    let landed = landed_over_a_base(&rig);
    let listing = rig.names();
    let refused = |label: &str, mut file: BaseFile, want: BaseErr| {
        let before = file.clone();
        assert_eq!(rig.store.commit_pull_advance(&RealOps, &mut file, b"t"), Err(want), "{label}");
        assert_eq!(file, before, "{label}");
        assert_eq!(rig.names(), listing, "{label}: no table file written");
    };
    let mut not_landed = landed.clone();
    not_landed.pending.as_mut().unwrap().landed = Some(false);
    refused("not landed", not_landed, BaseErr::Order);
    let mut no_state = landed.clone();
    no_state.pending.as_mut().unwrap().base_state = None;
    refused("no baseState", no_state, BaseErr::Conflict);
    let mut no_lineage = landed.clone();
    no_lineage.pending.as_mut().unwrap().lineage = None;
    refused("no lineage", no_lineage, BaseErr::Conflict);
    let mut failed_root = landed.clone();
    failed_root.mark_verify_failed(&id('t'));
    refused("the target is verify-failed", failed_root, BaseErr::Order);
    let mut push = BaseFile::fresh(&folder());
    push.begin_push(&id('a'), None, 1);
    refused("a push pending", push, BaseErr::Order);
    refused("no pending", BaseFile::fresh(&folder()), BaseErr::Order);
}

// ---------------------------------------------------------------- S4b-FLUSHOWED-R (the record half)

#[test]
fn s4bd_flushowed_drop_pull_sets_it_and_no_other_pull_method_changes_it_but_advance_which_clears_it() {
    let mut file = pulling();
    assert_eq!(file.flush_owed, None, "a pull pending owes nothing until it is dropped");
    file.drop_pull().unwrap();
    assert_eq!(file.flush_owed, Some(true), "drop_pull sets it in the same record change that clears the pending");
    assert!(file.pending.is_none());
    // A later pull and every phase before the advance keep it.
    let mut file = pulling();
    file.flush_owed = Some(true);
    file.add_replacing(entry("assets/x.png", None, "b")).unwrap();
    assert_eq!(file.flush_owed, Some(true), "add_replacing keeps it");
    file.commit_pull("st-after", &ids("a"), None, &[]).unwrap();
    assert_eq!(file.flush_owed, Some(true), "N16 keeps it");
    file.uncommit_pull().unwrap();
    assert_eq!(file.flush_owed, Some(true), "N17 keeps it");
    file.commit_pull("st-after", &ids("a"), None, &[]).unwrap();
    file.land_pull(None).unwrap();
    assert_eq!(file.flush_owed, Some(true), "N18 keeps it");
    file.start_side("side.iris").unwrap();
    assert_eq!(file.flush_owed, Some(true), "N19 keeps it");
    file.fail_item(RefKind::Asset, "assets/x.png").unwrap();
    assert_eq!(file.flush_owed, Some(true), "N20 keeps it");
    assert_eq!(file.advance_pull(2, "check"), Ok(None));
    assert_eq!(file.flush_owed, None, "N21 clears it in the same change that clears the pending");
    assert!(file.pending.is_none());
}

#[test]
fn s4bd_flushowed_a_new_pull_and_the_push_methods_keep_it_and_a_push_record_has_no_member() {
    let mut file = BaseFile::fresh(&folder());
    file.flush_owed = Some(true);
    file.begin_pull(&id('t'), target(), pre(), &in_view(&[]), 9).unwrap();
    assert_eq!(file.flush_owed, Some(true), "begin_pull keeps it");
    file.drop_pull().unwrap();
    file.begin_push(&id('a'), None, 1);
    file.add_pack(&id('p')).unwrap();
    file.prepare(1, "check", Some("st")).unwrap();
    assert_eq!(file.flush_owed, Some(true), "push writes keep it");
    // A push record that never owed anything is the bytes S4a wrote.
    let mut plain = BaseFile::fresh(&folder());
    plain.begin_push(&id('a'), None, 1);
    let text = String::from_utf8(serde_json::to_vec(&plain).unwrap()).unwrap();
    assert!(!text.contains("flushOwed"), "{text}");
    assert!(text.ends_with(r#""runSeq":0}"#), "{text}");
    let owing = String::from_utf8(serde_json::to_vec(&file).unwrap()).unwrap();
    assert!(owing.ends_with(r#""runSeq":0,"flushOwed":true}"#), "{owing}");
}

#[test]
fn s4bd_flushowed_round_trips_and_a_false_is_read_as_the_member_it_is() {
    let mut file = pulling();
    file.drop_pull().unwrap();
    match round_trip(&file) {
        BaseState::Ok(back) => assert_eq!(back.flush_owed, Some(true)),
        other => panic!("{other:?}"),
    }
    for (text, want) in [("true", Some(true)), ("false", Some(false))] {
        let mut value = serde_json::to_value(BaseFile::fresh(&folder())).unwrap();
        value["flushOwed"] = serde_json::from_str(text).unwrap();
        match decode_base(&serde_json::to_vec(&value).unwrap(), &folder()) {
            BaseState::Ok(back) => assert_eq!(back.flush_owed, want, "{text}"),
            other => panic!("{text}: {other:?}"),
        }
    }
    let mut value = serde_json::to_value(BaseFile::fresh(&folder())).unwrap();
    value["flushOwed"] = json!("yes");
    assert!(matches!(decode_base(&serde_json::to_vec(&value).unwrap(), &folder()), BaseState::Damaged), "a member that is no boolean is damaged");
}

// ---------------------------------------------------------------- the record cap (S6-RECCAP)

/// A record that is above the cap only because of its ages is written without them, and every
/// later record step writes too.
#[test]
fn s6_reccap_a_record_over_the_cap_only_by_its_ages_is_written_without_them() {
    let rig = Rig::new();
    let mut file = pulling();
    let omitted: Vec<OmittedRef> = (0..7_400)
        .map(|n| OmittedRef { kind: RefKind::Asset, reference: format!("{n:0>1024}"), oid: None })
        .collect();
    file.pending.as_mut().unwrap().pre.as_mut().unwrap().omitted = omitted;
    for n in 0..9_000 {
        file.gc.insert(format!("pack:{n:0>26}"), json!({ "firstSeen": 1_700_000_000_000u64, "sizes": [100, 50] }));
    }
    file.gc.insert("lastCount".to_owned(), json!(1_700_000_000_000u64));
    file.bad.insert("loc".to_owned(), json!(["x"]));
    file.seen.insert("rts:a".to_owned(), json!({ "firstSeen": 1, "sightings": 2 }));
    assert!(serde_json::to_vec(&file).unwrap().len() > BASE_READ_CAP);

    rig.store.write(&RealOps, &file).unwrap();
    let written = rig.read_file();
    assert!(written.gc.is_empty());
    assert_eq!(written.bad, file.bad);
    assert_eq!(written.seen, file.seen);
    assert_eq!(written.pending, file.pending);
    assert!(!rig.store.write_failed());

    file.add_replacing(entry("a", None, "t")).unwrap();
    rig.store.write(&RealOps, &file).unwrap();
    assert_eq!(rig.read_file().pending, file.pending);
    assert!(!rig.store.write_failed());
}
