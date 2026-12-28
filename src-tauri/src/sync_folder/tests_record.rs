//! Rows of the record and its lock: S1-REC, S1-MUTEX, the write cap and the record
//! half of T1-NAME.
//! `cargo test --lib sync_folder::tests_record` selects them.

use std::io;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::time::Duration;

use serde_json::{json, Map, Value};

use super::base::BaseState;
use super::push::{run_advance, run_recover, run_verify};
use super::record::{is_base32hex, phone_record_path, read_record, Bind, RecordState, RecordV1, RootRec, RECORD_READ_CAP};
use super::tests_pull::{closure_bytes, push_to_root};
use super::tests_session::Rig as SessionRig;
use super::view::run_view;
use super::test_util::{is_code_text, FaultOps, Rig, AT, LEAF};
use super::SyncCode;
use crate::durable_write::RealOps;

const ID_A: &str = "0123456789abcdefghijklmnop";
const ID_B: &str = "p0123456789abcdefghijklmno";
const FIXTURE_TAG: &str = "0123abcd";

fn ok_record(rig: &Rig) -> RecordV1 {
    match read_record(&RealOps, &rig.record_path) {
        RecordState::Ok(record) => record,
        other => panic!("expected an Ok record, got {other:?}"),
    }
}

fn v1_text(root: &str, tag: &str, folders: &str) -> String {
    format!(r#"{{"v":1,"root":{root},"deviceTag":"{tag}","folders":{folders}}}"#)
}

/// A record of only allowed keys and valid `folders` entries whose bytes exceed the
/// cap: only the size makes it unparsable.
fn valid_shape_over_the_cap() -> Vec<u8> {
    const DIGITS: &[u8; 32] = b"0123456789abcdefghijklmnopqrstuv";
    let mut entries = Vec::new();
    for n in 0..3000usize {
        let mut id = String::from("000000000000000000000");
        for shift in [20, 15, 10, 5, 0] {
            id.push(DIGITS[(n >> shift) & 31] as char);
        }
        entries.push(format!(r#""{id}":{{"n":{n}}}"#));
    }
    let bytes = v1_text("null", FIXTURE_TAG, &format!("{{{}}}", entries.join(","))).into_bytes();
    assert!(bytes.len() > RECORD_READ_CAP, "the fixture must exceed the cap");
    assert!(
        matches!(serde_json::from_slice::<Value>(&bytes), Ok(Value::Object(top)) if top.len() == 4),
        "the fixture is valid JSON with the four v1 keys"
    );
    bytes
}

#[test]
fn s1_rec_a_valid_shape_record_over_the_cap_decodes_as_unparsable() {
    let bytes = valid_shape_over_the_cap();
    assert_eq!(super::record::decode(&bytes), RecordState::Unparsable);
    // The same record under the cap is honoured, so the cap alone decides.
    let small = v1_text("null", FIXTURE_TAG, &format!(r#"{{"{ID_A}":{{}}}}"#));
    assert!(matches!(super::record::decode(small.as_bytes()), RecordState::Ok(_)));
}

#[test]
fn s1_rec_a_read_error_after_a_successful_open_is_read_failed_and_pick_never_rewrites() {
    let rig = Rig::new();
    let (before, original) = bound_with_entry(&rig);
    let faults = FaultOps::new();
    faults.fail_reads_after_open(io::ErrorKind::Other);

    assert_eq!(read_record(&faults, &rig.record_path), RecordState::ReadFailed);
    assert_eq!(rig.ctx(&faults).pick(Some(crate::folder_fs::fake::logical(LEAF)), 1).unwrap_err(), SyncCode::Io);
    assert_eq!(rig.state.update(&faults, &rig.record_path, |f| f.clear()), Err(SyncCode::Io));
    assert_eq!(rig.ctx(&faults).status().state, "unreadable");
    assert_eq!(rig.bytes().as_deref(), Some(before.as_slice()), "the bytes are identical");

    faults.heal();
    assert_eq!(ok_record(&rig).device_tag, original.device_tag);
}

/// Hand bytes of records that are not honoured, with the status each must show. No
/// producer writes them, so they are written by hand.
fn not_honoured_fixtures() -> Vec<(&'static str, Vec<u8>, &'static str)> {
    let valid_oversize = valid_shape_over_the_cap();
    let oversize =format!(r#"{{"v":1,"root":null,"deviceTag":"{FIXTURE_TAG}","folders":{{}},"pad":"{}"}}"#, "x".repeat(RECORD_READ_CAP));
    vec![
        ("not json", b"not json{".to_vec(), "unreadable"),
        ("empty", Vec::new(), "unreadable"),
        ("v2", v1_text("null", FIXTURE_TAG, "{}").replace(r#""v":1"#, r#""v":2"#).into_bytes(), "newer"),
        (
            "tree kind",
            format!(r#"{{"v":1,"root":{{"kind":"tree","uri":"content://x"}},"deviceTag":"{FIXTURE_TAG}","folders":{{}}}}"#).into_bytes(),
            "newer",
        ),
        ("bad tag", v1_text("null", "0123ABCD", "{}").into_bytes(), "unreadable"),
        ("short tag", v1_text("null", "0123abc", "{}").into_bytes(), "unreadable"),
        (
            "extra top-level key",
            v1_text("null", FIXTURE_TAG, "{}").replace("\"folders\":{}", "\"folders\":{},\"extra\":1").into_bytes(),
            "unreadable",
        ),
        ("64 KiB + 1", oversize.into_bytes(), "unreadable"),
        ("valid v1 shape over the cap", valid_oversize, "unreadable"),
        ("v0", v1_text("null", FIXTURE_TAG, "{}").replace(r#""v":1"#, r#""v":0"#).into_bytes(), "unreadable"),
        ("v is a float", v1_text("null", FIXTURE_TAG, "{}").replace(r#""v":1"#, r#""v":1.5"#).into_bytes(), "unreadable"),
        (
            "path root with an extra key",
            v1_text(r#"{"kind":"path","canon":"/a","label":"a","at":1,"x":2}"#, FIXTURE_TAG, "{}").into_bytes(),
            "unreadable",
        ),
        ("root kind not a string", v1_text(r#"{"kind":3}"#, FIXTURE_TAG, "{}").into_bytes(), "unreadable"),
        ("folders key is not an id", v1_text("null", FIXTURE_TAG, r#"{"abc":{}}"#).into_bytes(), "unreadable"),
        ("folders value is not an object", v1_text("null", FIXTURE_TAG, &format!(r#"{{"{ID_A}":1}}"#)).into_bytes(), "unreadable"),
    ]
}

#[test]
fn s1_rec_a_record_that_is_not_honoured_shows_its_state_survives_every_read_and_is_rewritten_only_by_pick_and_forget() {
    for (name, bytes, state) in not_honoured_fixtures() {
        let rig = Rig::new();
        rig.plant(&bytes);
        let status = rig.status();
        assert_eq!((status.state, status.label.clone(), status.drive_root), (state, None, false), "{name}");
        assert_eq!(rig.state.update(&RealOps, &rig.record_path, |_| {}), Err(SyncCode::NotHonoured), "{name}");
        assert_eq!(rig.state.device_tag(&RealOps, &rig.record_path), Err(SyncCode::NotHonoured), "{name}");
        assert_eq!(rig.bytes().as_deref(), Some(bytes.as_slice()), "{name}: reads and update never rewrite");

        // Pick rewrites it to a v1 with a new tag.
        assert!(rig.pick(LEAF).is_ok(), "{name}");
        let picked = ok_record(&rig);
        assert!(picked.root.is_some(), "{name}");
        assert_ne!(picked.device_tag, FIXTURE_TAG, "{name}");
        assert!(is_base32hex(&picked.device_tag, 8), "{name}");

        // Forget does the same on a fresh copy.
        rig.plant(&bytes);
        rig.forget().expect(name);
        let forgotten = ok_record(&rig);
        assert_eq!(forgotten.root, None, "{name}");
        assert!(forgotten.folders.is_empty(), "{name}");
        assert_ne!(forgotten.device_tag, FIXTURE_TAG, "{name}");
        assert_eq!(rig.status().state, "none", "{name}");
    }
}

#[test]
fn s1_rec_a_missing_record_is_none_and_forget_writes_nothing() {
    let rig = Rig::new();
    assert_eq!(rig.status().state, "none");
    assert_eq!(rig.state.update(&RealOps, &rig.record_path, |_| {}), Err(SyncCode::NotHonoured));
    assert_eq!(rig.state.device_tag(&RealOps, &rig.record_path), Err(SyncCode::NotHonoured));
    rig.forget().unwrap();
    assert_eq!(rig.bytes(), None);
    rig.pick(LEAF).unwrap();
    assert_eq!(rig.status().state, "bound");
}

#[test]
fn s1_rec_a_directory_at_the_record_path_is_unreadable_and_every_write_answers_io() {
    let rig = Rig::new();
    std::fs::create_dir_all(&rig.record_path).unwrap();
    assert_eq!(rig.status().state, "unreadable");
    assert_eq!(rig.pick(LEAF).unwrap_err(), SyncCode::Io);
    assert_eq!(rig.forget(), Err(SyncCode::Io));
    assert_eq!(rig.state.update(&RealOps, &rig.record_path, |_| {}), Err(SyncCode::Io));
    assert_eq!(rig.state.device_tag(&RealOps, &rig.record_path), Err(SyncCode::Io));
    assert!(rig.record_path.is_dir(), "the directory is still there");
}

/// A bound record with a `folders` entry, produced by the real pick and `update`.
fn bound_with_entry(rig: &Rig) -> (Vec<u8>, RecordV1) {
    rig.pick(LEAF).unwrap();
    rig.state
        .update(&RealOps, &rig.record_path, |folders| {
            folders.insert(ID_A.to_owned(), json!({"n": 1}));
        })
        .unwrap();
    (rig.bytes().unwrap(), ok_record(rig))
}

#[test]
fn s1_rec_a_read_failure_is_not_a_not_honoured_record_and_pick_and_update_never_rewrite_it() {
    let rig = Rig::new();
    let (before, original) = bound_with_entry(&rig);
    let faults = FaultOps::new();
    faults.fail_reads(io::ErrorKind::PermissionDenied);

    assert_eq!(rig.ctx(&faults).pick(Some(crate::folder_fs::fake::logical(LEAF)), 1).unwrap_err(), SyncCode::Io);
    assert_eq!(rig.state.update(&faults, &rig.record_path, |f| f.clear()), Err(SyncCode::Io));
    assert_eq!(rig.state.device_tag(&faults, &rig.record_path), Err(SyncCode::Io));
    assert_eq!(rig.ctx(&faults).status().state, "unreadable");
    assert_eq!(rig.bytes().as_deref(), Some(before.as_slice()), "the bytes are identical");

    faults.heal();
    let after = ok_record(&rig);
    assert_eq!(after.device_tag, original.device_tag);
    assert_eq!(after.folders, original.folders);
    assert_eq!(rig.state.device_tag(&faults, &rig.record_path).unwrap(), original.device_tag);
}

#[test]
fn s1_rec_forget_over_a_read_failure_writes_a_fresh_v1() {
    let rig = Rig::new();
    let (_, original) = bound_with_entry(&rig);
    let faults = FaultOps::new();
    faults.fail_reads(io::ErrorKind::PermissionDenied);
    rig.ctx(&faults).forget().expect("forget rewrites an unreadable record");
    faults.heal();
    let after = ok_record(&rig);
    assert_eq!(after.root, None);
    assert!(after.folders.is_empty());
    assert_ne!(after.device_tag, original.device_tag);
}

#[test]
fn s1_rec_the_ok_round_trip_keeps_key_order_the_tag_and_folders_verbatim() {
    let rig = Rig::new();
    rig.pick(LEAF).unwrap();
    let tag = ok_record(&rig).device_tag;
    let nested = json!({"a": {"b": [1, 2, 3]}, "z": "x"});
    rig.state
        .update(&RealOps, &rig.record_path, |folders| {
            folders.insert(ID_A.to_owned(), nested.clone());
        })
        .unwrap();

    let text = String::from_utf8(rig.bytes().unwrap()).unwrap();
    let at = |needle: &str| text.find(needle).unwrap_or_else(|| panic!("{needle} missing in {text}"));
    assert!(text.starts_with(r#"{"v":1,"root":"#), "{text}");
    assert!(at(r#""v":"#) < at(r#""root":"#) && at(r#""root":"#) < at(r#""deviceTag":"#) && at(r#""deviceTag":"#) < at(r#""folders":"#));
    assert!(at(r#""kind":"#) < at(r#""canon":"#) && at(r#""canon":"#) < at(r#""label":"#) && at(r#""label":"#) < at(r#""at":"#));

    rig.pick(LEAF).unwrap();
    assert_eq!(ok_record(&rig).device_tag, tag, "the tag survives a second pick");
    assert_eq!(ok_record(&rig).folders.get(ID_A), Some(&nested), "folders survive a pick verbatim");
    rig.forget().unwrap();
    let forgotten = ok_record(&rig);
    assert_eq!((forgotten.device_tag.as_str(), forgotten.root.is_none(), forgotten.folders.len()), (tag.as_str(), true, 0));
}

#[test]
fn s1_rec_an_edit_that_makes_the_record_larger_than_the_cap_gives_io_and_changes_nothing() {
    let rig = Rig::new();
    let (before, original) = bound_with_entry(&rig);

    // The pad that makes the serialisation exactly one byte over the cap.
    let size_with = |pad: usize| -> usize {
        let mut record = original.clone();
        record.folders.insert(ID_B.to_owned(), json!({"p": "a".repeat(pad)}));
        serde_json::to_vec(&record).unwrap().len()
    };
    let pad = RECORD_READ_CAP + 1 - size_with(0);
    assert_eq!(size_with(pad), RECORD_READ_CAP + 1);

    let over = rig.state.update(&RealOps, &rig.record_path, |folders| {
        folders.insert(ID_B.to_owned(), json!({"p": "a".repeat(pad)}));
    });
    assert_eq!(over, Err(SyncCode::Io));
    assert_eq!(rig.bytes().as_deref(), Some(before.as_slice()));
    let status = rig.status();
    assert_eq!(status.state, "bound");
    assert_eq!(ok_record(&rig).folders, original.folders);

    // Control: exactly the cap is written and reads back Ok.
    rig.state
        .update(&RealOps, &rig.record_path, |folders| {
            folders.insert(ID_B.to_owned(), json!({"p": "a".repeat(pad - 1)}));
        })
        .expect("a record of exactly the cap is written");
    assert_eq!(rig.bytes().unwrap().len(), RECORD_READ_CAP);
    assert!(ok_record(&rig).folders.contains_key(ID_B));
}

#[test]
fn s1_rec_an_edit_the_reader_would_refuse_is_never_written() {
    let rig = Rig::new();
    let (before, _) = bound_with_entry(&rig);
    let bad_key = rig.state.update(&RealOps, &rig.record_path, |folders| {
        folders.insert("not-an-id".to_owned(), Value::Object(Map::new()));
    });
    let bad_value = rig.state.update(&RealOps, &rig.record_path, |folders| {
        folders.insert(ID_B.to_owned(), json!(7));
    });
    assert_eq!((bad_key, bad_value), (Err(SyncCode::Io), Err(SyncCode::Io)));
    assert_eq!(rig.bytes().as_deref(), Some(before.as_slice()));
}

#[test]
fn s1_rec_decode_reads_the_exact_states() {
    use super::record::decode;
    assert!(matches!(decode(v1_text("null", FIXTURE_TAG, "{}").as_bytes()), RecordState::Ok(_)));
    let bound = v1_text(r#"{"kind":"path","canon":"/a/b","label":"b","at":5}"#, FIXTURE_TAG, &format!(r#"{{"{ID_A}":{{}}}}"#));
    match decode(bound.as_bytes()) {
        RecordState::Ok(record) => {
            assert_eq!(record.root.map(|r| (r.canon, r.label, r.at)), Some(("/a/b".to_owned(), "b".to_owned(), 5)));
            assert!(record.folders.contains_key(ID_A));
        }
        other => panic!("{other:?}"),
    }
    // The kind is decided before the other root keys are validated.
    assert_eq!(decode(br#"{"v":1,"root":{"kind":"tree"},"deviceTag":"zz","folders":3}"#), RecordState::UnknownKind);
    // A newer version is decided before anything else is validated.
    assert_eq!(decode(br#"{"v":9,"anything":true}"#), RecordState::Newer);
    assert_eq!(decode(b"[]"), RecordState::Unparsable);
}

// ---------------------------------------------------------------------------
// S1-MUTEX
// ---------------------------------------------------------------------------

/// A hook that holds the first caller until a second arrives, or 300 ms pass. Two
/// read-modify-writes that overlap meet here; serialised ones cannot.
fn rendezvous(armed: Arc<AtomicBool>) -> Arc<dyn Fn() + Send + Sync> {
    let meeting = Arc::new((Mutex::new(0u32), Condvar::new()));
    Arc::new(move || {
        if !armed.load(Ordering::SeqCst) {
            return;
        }
        let (count, cvar) = &*meeting;
        let mut seen = count.lock().unwrap();
        *seen += 1;
        cvar.notify_all();
        let _ = cvar.wait_timeout_while(seen, Duration::from_millis(300), |seen| *seen < 2).unwrap();
    })
}

#[test]
fn s1_mutex_concurrent_updates_lose_nothing() {
    let armed = Arc::new(AtomicBool::new(false));
    let rig = Rig::with_state(super::record::SyncState::with_hook(rendezvous(armed.clone())));
    rig.pick(LEAF).unwrap();
    armed.store(true, Ordering::SeqCst);
    std::thread::scope(|scope| {
        for id in [ID_A, ID_B] {
            let rig = &rig;
            scope.spawn(move || {
                rig.state
                    .update(&RealOps, &rig.record_path, |folders| {
                        folders.insert(id.to_owned(), json!({}));
                    })
                    .unwrap();
            });
        }
    });
    armed.store(false, Ordering::SeqCst);
    let folders = ok_record(&rig).folders;
    assert!(folders.contains_key(ID_A) && folders.contains_key(ID_B), "{:?}", folders.keys().collect::<Vec<_>>());
}

#[test]
fn s1_mutex_a_run_refuses_pick_and_forget_and_a_second_run_but_allows_update() {
    let rig = Rig::new();
    rig.pick(LEAF).unwrap();
    let before = rig.bytes().unwrap();
    {
        let _run = rig.state.begin_run().expect("the first run takes the lock");
        assert!(rig.state.running());
        assert_eq!(rig.status().running, true);
        assert_eq!(rig.pick(LEAF).unwrap_err(), SyncCode::Busy);
        assert_eq!(rig.forget(), Err(SyncCode::Busy));
        assert_eq!(rig.bytes().as_deref(), Some(before.as_slice()), "a refused call writes nothing");
        assert_eq!(rig.state.begin_run().err(), Some(SyncCode::Busy));
        rig.state
            .update(&RealOps, &rig.record_path, |folders| {
                folders.insert(ID_A.to_owned(), json!({}));
            })
            .expect("update is allowed during a run");
    }
    assert!(!rig.state.running());
    rig.pick(LEAF).expect("pick succeeds once the run guard is dropped");

    let unwound = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        let _run = rig.state.begin_run().unwrap();
        panic!("a run unwinds");
    }));
    assert!(unwound.is_err());
    assert!(!rig.state.running(), "a guard dropped by a panic releases the lock");
    rig.pick(LEAF).expect("pick succeeds after the unwind");
}

#[test]
fn s1_mutex_every_code_text_is_static() {
    for code in SyncCode::ALL {
        assert!(is_code_text(code.as_str()), "{code}");
        assert!(is_code_text(&code.to_string()), "{code}");
        assert!(is_code_text(&format!("{code:?}")), "{code}");
    }
}

// ---------------------------------------------------------------------------
// T1-NAME
// ---------------------------------------------------------------------------

#[test]
fn t1_name_a_record_with_a_name_is_v1_and_survives_bind_pick_and_update_until_forget() {
    let rig = Rig::new();
    rig.pick(LEAF).unwrap();
    assert_eq!(rig.state.bind(&RealOps, &rig.record_path, ID_A, AT), Ok(Bind::NewlyBound));
    // What a build without names writes: an empty entry.
    assert_eq!(ok_record(&rig).folders.get(ID_A), Some(&json!({})));
    let status = rig.status();
    assert_eq!((status.paired, status.name), (true, None));

    let run = rig.state.begin_owned_run().unwrap();
    assert!(rig.ctx(&RealOps).set_name("Desk PC").unwrap().saved);
    let named = rig.bytes().unwrap();
    assert!(matches!(super::record::decode(&named), RecordState::Ok(_)));
    let top: Map<String, Value> = serde_json::from_slice(&named).unwrap();
    let mut keys: Vec<&str> = top.keys().map(String::as_str).collect();
    keys.sort_unstable();
    assert_eq!(keys, ["deviceTag", "folders", "root", "v"]);
    assert_eq!(top["folders"][ID_A], json!({"name": "Desk PC"}));

    // The later record writes of a session and of the user keep the name.
    assert_eq!(rig.state.bind(&RealOps, &rig.record_path, ID_A, AT), Ok(Bind::Bound));
    assert_eq!(rig.bytes().unwrap(), named);
    drop(run);
    rig.pick(LEAF).unwrap();
    assert_eq!(rig.status().name.as_deref(), Some("Desk PC"), "a second pick of the folder");
    rig.state
        .update(&RealOps, &rig.record_path, |folders| {
            folders[ID_A]["other"] = json!(1);
        })
        .unwrap();
    assert_eq!(ok_record(&rig).folders.get(ID_A), Some(&json!({"name": "Desk PC", "other": 1})));

    rig.forget().unwrap();
    assert!(ok_record(&rig).folders.is_empty());
    rig.pick(LEAF).unwrap();
    assert_eq!(rig.state.bind(&RealOps, &rig.record_path, ID_A, AT), Ok(Bind::NewlyBound));
    let status = rig.status();
    assert_eq!((status.paired, status.name), (true, None), "forget dropped the name");
}

// ---------------------------------------------------------------------------
// The record of a phone's sync folder
// ---------------------------------------------------------------------------

const SAF_CANON: &str = "saf:00112233445566778899aabbccddeeff";

#[test]
fn a_saf_record_is_written_as_these_bytes_and_read_back() {
    let rig = Rig::new();
    rig.plant(v1_text("null", FIXTURE_TAG, &format!(r#"{{"{ID_A}":{{"name":"My phone"}}}}"#)).as_bytes());
    let root = RootRec::saf(SAF_CANON.to_owned(), "RisuSync".to_owned(), 1_767_000_000_000);
    rig.state.pick_root(&RealOps, &rig.record_path, root.clone()).unwrap();
    let expected = format!(
        r#"{{"v":1,"root":{{"kind":"saf","canon":"{SAF_CANON}","label":"RisuSync","at":1767000000000}},"deviceTag":"0123abcd","folders":{{"{ID_A}":{{"name":"My phone"}}}}}}"#
    );
    assert_eq!(rig.bytes().unwrap(), expected.as_bytes());
    assert_eq!(ok_record(&rig).root, Some(root));
}

#[test]
fn a_saf_record_with_a_bad_canon_or_a_fifth_member_is_unparsable() {
    let saf = |canon: &str, more: &str| {
        let root = format!(r#"{{"kind":"saf","canon":"{canon}","label":"a","at":1{more}}}"#);
        super::record::decode(v1_text(&root, FIXTURE_TAG, "{}").as_bytes())
    };
    assert!(matches!(saf(SAF_CANON, ""), RecordState::Ok(_)), "the fixture is honoured as it is");
    for canon in ["", "saf:", "saf:00", "00112233445566778899aabbccddeeff", "saf:00112233445566778899AABBCCDDEEFF", "/a/b"] {
        assert_eq!(saf(canon, ""), RecordState::Unparsable, "{canon:?}");
    }
    assert_eq!(saf(SAF_CANON, r#","x":2"#), RecordState::Unparsable);
}

#[test]
fn a_pc_record_is_rewritten_byte_for_byte() {
    let rig = Rig::new();
    rig.pick(LEAF).unwrap();
    let picked = rig.bytes().unwrap();
    assert!(picked.starts_with(br#"{"v":1,"root":{"kind":"path","#));
    rig.state.update(&RealOps, &rig.record_path, |_| {}).unwrap();
    assert_eq!(rig.bytes().unwrap(), picked);
}

#[test]
fn the_phone_record_lies_in_the_no_backup_directory_and_nowhere_else() {
    let data = std::env::temp_dir().join("risu-record-data");
    let below = data.join("no_backup");
    assert_eq!(phone_record_path(below.to_str().unwrap(), &data), Ok(below.join(".sync-folder.json")));
    let outside = std::env::temp_dir().join("risu-record-other");
    for refused in [outside.to_str().unwrap(), data.to_str().unwrap(), "no_backup", ""] {
        assert!(phone_record_path(refused, &data).is_err(), "{refused:?}");
    }
}

/// The production Rust files below `dir`, as `(path from the source root, text)`.
fn production_sources(root: &std::path::Path, dir: &std::path::Path, out: &mut Vec<(String, String)>) {
    for entry in std::fs::read_dir(dir).unwrap() {
        let path = entry.unwrap().path();
        let name = path.file_name().unwrap().to_string_lossy().into_owned();
        if path.is_dir() {
            production_sources(root, &path, out);
        } else if name.ends_with(".rs") && !name.starts_with("test") && !name.ends_with("tests.rs") {
            let rel = path.strip_prefix(root).unwrap().to_string_lossy().replace('\\', "/");
            out.push((rel, std::fs::read_to_string(&path).unwrap().replace("\r\n", "\n")));
        }
    }
}

#[test]
fn only_the_record_module_knows_where_the_record_is() {
    let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
    let mut sources = Vec::new();
    production_sources(&root, &root, &mut sources);
    let mut callers: Vec<&str> =
        sources.iter().filter(|(_, text)| text.contains("record_file_path(")).map(|(path, _)| path.as_str()).collect();
    callers.sort_unstable();
    // The fence of the PC folder tools, and the session opener that keeps its signature.
    assert_eq!(callers, ["folder_fs/commands.rs", "sync_folder/record.rs", "sync_folder/session.rs"]);

    let text = |name: &str| &sources.iter().find(|(path, _)| path == name).unwrap().1;
    let pick = text("sync_folder/pick.rs");
    let ctx = &pick[pick.find("fn with_sync_ctx").unwrap()..];
    let ctx = &ctx[..ctx.find("\n}\n").unwrap()];
    assert!(ctx.contains("record_path(app)?") && !ctx.contains("app_local_data_dir"), "{ctx}");

    let body = |file: &str, signature: &str| {
        let source = text(file);
        let from = &source[source.find(signature).unwrap()..];
        from[..from.find("\n}\n").unwrap()].to_owned()
    };
    let slots = body("sync_folder/slots.rs", "fn with_bound_sink<");
    assert!(slots.contains("record_path(app)") && !slots.contains("app_local_data_dir"), "{slots}");
    assert!(!slots.contains("record_file_path"), "{slots}");
    let session = body("sync_folder/session.rs", "async fn sync_folder_session_open(");
    assert!(session.contains("record_path(&app)") && session.contains("sessions.open_at("), "{session}");
    assert!(!session.contains("record_file_path"), "{session}");

    let record = text("sync_folder/record.rs");
    let chooser = &record[record.find("pub(crate) fn record_path<").unwrap()..];
    let start = chooser.find("#[cfg(target_os = \"android\")]").unwrap();
    let end = chooser.find("#[cfg(not(target_os = \"android\"))]").unwrap();
    let android = &chooser[start..end];
    assert!(android.contains("saf_tree::plugin::record_path(app)"), "{android}");
    assert!(!android.contains("app_local_data_dir") && !android.contains("record_file_path"), "{android}");
}

// ---------------------------------------------------------------------------
// A new phone: the base files travelled, the record did not
// ---------------------------------------------------------------------------

#[test]
fn a_new_phone_with_a_pending_upload_chooses_the_folder_again_and_recovers_as_after_a_kill() {
    for root_arrived in [true, false] {
        let rig = SessionRig::new();
        let token = rig.open().expect("open").token;
        let closure = {
            let mut lease = rig.sessions.lease(token).unwrap();
            push_to_root(&mut lease, 'a', 1, "st", None, &[])
        };
        // Killed before the base moved, and only the record is lost with the old phone.
        rig.sessions.revoke_on_reload();
        let old = match read_record(&RealOps, &rig.record_path()) {
            RecordState::Ok(record) => record.device_tag,
            other => panic!("{other:?}"),
        };
        std::fs::remove_file(rig.record_path()).unwrap();
        if !root_arrived {
            std::fs::remove_dir_all(rig.folder_dir.join("snapshots")).unwrap();
        }
        let canon = rig.folder_dir.to_str().unwrap().to_owned();
        rig.state.pick_root(&RealOps, &rig.record_path(), RootRec::path(canon, "Leaf".into(), AT)).expect("pick");

        let reply = rig.open().expect("join");
        assert!(reply.newly_bound);
        let mut lease = rig.sessions.lease(reply.token).unwrap();
        assert_ne!(lease.session().tag().as_str(), old, "a new device tag");
        run_view(&mut lease, &RealOps, 2).expect("a view");
        let recovered = run_recover(&mut lease, &RealOps).expect("recover");
        assert_eq!(recovered.action, if root_arrived { "present" } else { "absent" });
        if root_arrived {
            run_verify(&mut lease, &RealOps, &closure_bytes(&closure)).expect("verified");
            run_advance(&mut lease, &RealOps).expect("adopted");
            let adopted = rig.base_store().read(&RealOps);
            assert!(matches!(adopted, BaseState::Ok(file) if file.base.is_some() && file.pending.is_none()));
        }
    }
}
