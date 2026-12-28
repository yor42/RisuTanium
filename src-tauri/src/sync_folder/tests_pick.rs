//! Rows of the pick, forget and status commands: S1-PATH, S1-REACH, S1-DRIVE and the
//! overlap and floor rows, and T1-NAME, the PC name and the status that reports it.
//! `cargo test --lib sync_folder::tests_pick` selects them.

use std::io;
use std::path::Path;

use super::pick::{related, root_shape, PickReply, SetNameCode, SetNameReply};
use super::record::{read_record, RecordState};
use super::test_util::{is_code_text, FaultOps, Rig, AT, LEAF};
use super::SyncCode;
use crate::durable_write::RealOps;
use crate::folder_fs::fake::{logical, Fake, FinalMode};
use crate::folder_fs::grants::{Duration, Grant, GrantState, Rights, Subject, SubjectKind};
use crate::folder_fs::roots::{with_roots_ops, Policy};
use crate::folder_fs::walk::starts_with_components;

fn picked(label: &str, overlap: bool, page_reach: bool, drive_root: bool) -> PickReply {
    PickReply::Picked { label: label.to_owned(), overlap, page_reach, drive_root }
}

fn stored_label(rig: &Rig) -> Option<String> {
    match read_record(&RealOps, &rig.record_path) {
        RecordState::Ok(record) => record.root.map(|root| root.label),
        _ => None,
    }
}

fn stored_tag(rig: &Rig) -> String {
    match read_record(&RealOps, &rig.record_path) {
        RecordState::Ok(record) => record.device_tag,
        other => panic!("expected an Ok record, got {other:?}"),
    }
}

/// Everything a pick or status sent to the page or to a log, as text.
struct Sent(Vec<String>);

impl Sent {
    fn reply(&mut self, reply: &PickReply) {
        self.0.push(serde_json::to_string(reply).unwrap());
    }

    fn error(&mut self, code: SyncCode) {
        for text in [code.as_str().to_owned(), code.to_string(), format!("{code:?}")] {
            assert!(is_code_text(&text), "{text:?} is not a bare code");
            self.0.push(text);
        }
    }

    fn assert_clean(&self, forbidden: &[&str]) {
        for text in &self.0 {
            for needle in forbidden {
                assert!(!text.contains(needle), "{text:?} carries {needle:?}");
            }
        }
    }
}

#[test]
fn s1_path_the_pick_replies_with_the_wire_shape_and_never_carries_the_canon() {
    let rig = Rig::new();
    let mut sent = Sent(Vec::new());
    rig.fake
        .dir("/zq-home/Local/risu/inner")
        .dir("/zq-home/Roaming/risu/x")
        .dir("/zq-alias/data")
        .dir("/zq-alias/home")
        .dir("/zq-anc-7f/.ssh")
        .file("/zq-anc-7f/plain.txt", b"x");

    // The environment spells the two application directories apart (neither contains the other).
    let (data, local) = (logical("/zq-home/Roaming/risu"), logical("/zq-home/Local/risu"));
    assert!(!starts_with_components(&data, &local, false) && !starts_with_components(&local, &data, false));

    let refusals: Vec<(&str, Result<PickReply, SyncCode>)> = {
        // A candidate whose identity cannot be read is judged by path alone.
        rig.fake.set_ident("/zq-home/Local/risu/inner", None);
        let (vol, file) = rig.fake.natural_ident("/zq-home/Local/risu");
        rig.fake.set_ident("/zq-alias/data", Some((vol, Some(file))));
        let (vol, file) = rig.fake.natural_ident("/zq-prof/user");
        rig.fake.set_ident("/zq-alias/home", Some((vol, Some(file))));
        vec![
            ("local data, by path, no identity", rig.pick("/zq-home/Local/risu/inner")),
            ("local data itself", rig.pick("/zq-home/Local/risu")),
            ("app data, by path", rig.pick("/zq-home/Roaming/risu/x")),
            ("around the local data", rig.pick("/zq-home/Local")),
            ("around both (a parent of the data)", rig.pick("/zq-home")),
            ("app data, by identity", rig.pick("/zq-alias/data")),
            ("profile root, by identity", rig.pick("/zq-alias/home")),
            ("the profile root itself", rig.pick("/zq-prof/user")),
            ("a file", rig.pick("/zq-anc-7f/plain.txt")),
            ("missing", rig.pick("/zq-anc-7f/not-there")),
        ]
    };
    let expected = [
        SyncCode::AppData,
        SyncCode::AppData,
        SyncCode::AppData,
        SyncCode::AppData,
        SyncCode::AppData,
        SyncCode::AppData,
        SyncCode::ProfileRoot,
        SyncCode::ProfileRoot,
        SyncCode::RootMissing,
        SyncCode::Unusable,
    ];
    for ((name, got), want) in refusals.into_iter().zip(expected) {
        assert_eq!(got.as_ref().err(), Some(&want), "{name}");
        sent.error(got.unwrap_err());
    }
    assert_eq!(rig.bytes(), None, "a refusal writes nothing");

    // Success: the exact wire shape, no canon.
    let reply = rig.pick(LEAF).expect("the pick passes");
    assert_eq!(reply, picked("Leaf", false, false, false));
    assert_eq!(
        serde_json::to_string(&reply).unwrap(),
        r#"{"label":"Leaf","overlap":false,"pageReach":false,"driveRoot":false}"#
    );
    sent.reply(&reply);
    assert_eq!(stored_label(&rig).as_deref(), Some("Leaf"));

    // A floor directory is allowed.
    let floor = rig.pick("/zq-anc-7f/.ssh").expect("a floor directory is accepted");
    assert_eq!(floor, picked(".ssh", false, false, false));
    sent.reply(&floor);

    // Cancel writes nothing and replies the cancel shape.
    let before = rig.bytes();
    let cancelled = rig.ctx(&RealOps).pick(None, AT).unwrap();
    assert_eq!(serde_json::to_string(&cancelled).unwrap(), r#"{"cancelled":true}"#);
    assert_eq!(rig.bytes(), before);

    // Status after pick, forget, and an unreadable record.
    let tag = stored_tag(&rig);
    let status = rig.status();
    assert_eq!(
        serde_json::to_string(&status).unwrap(),
        format!(r#"{{"state":"bound","label":".ssh","driveRoot":false,"running":false,"paired":false,"name":null,"hostName":null,"tag":"{tag}"}}"#)
    );
    sent.0.push(serde_json::to_string(&status).unwrap());
    rig.forget().unwrap();
    let status = rig.status();
    assert_eq!(
        serde_json::to_string(&status).unwrap(),
        format!(r#"{{"state":"none","label":null,"driveRoot":false,"running":false,"paired":false,"name":null,"hostName":null,"tag":"{tag}"}}"#)
    );
    rig.plant(b"garbage");
    let status = rig.status();
    assert_eq!(
        serde_json::to_string(&status).unwrap(),
        r#"{"state":"unreadable","label":null,"driveRoot":false,"running":false,"paired":false,"name":null,"hostName":null,"tag":null}"#
    );
    sent.0.push(serde_json::to_string(&status).unwrap());

    // Busy during a run.
    let run = rig.state.begin_run().unwrap();
    let busy = rig.pick(LEAF).unwrap_err();
    assert_eq!(busy, SyncCode::Busy);
    sent.error(busy);
    drop(run);

    sent.assert_clean(&["zq-anc-7f", "yq-mid-3c", "zq-home", "zq-prof", "zq-alias", "/"]);
}

#[test]
fn s1_path_a_pick_that_meets_a_root_or_a_grant_succeeds_with_overlap() {
    let cases: [(&str, &str); 3] = [
        ("equal", LEAF),
        ("a root around the pick", "/zq-anc-7f"),
        ("a root inside the pick", "/zq-anc-7f/yq-mid-3c/Leaf/inner"),
    ];
    for (name, root) in cases {
        let rig = Rig::new();
        with_roots_ops(&rig.lock, &rig.roots_path, &RealOps, |roots| roots.add(root.to_owned(), AT, &RealOps));
        assert_eq!(rig.pick(LEAF).expect(name), picked("Leaf", true, false, false), "{name}");
        assert!(rig.bytes().is_some(), "{name}: overlap never refuses");
    }

    // A grant root, by path.
    let rig = Rig::new();
    let grant = Grant {
        id: "a".repeat(32),
        subject: Subject { kind: SubjectKind::Assistant, id: "a1".to_owned() },
        canon: logical("/zq-anc-7f").to_str().unwrap().to_owned(),
        rights: Rights::parse(&["read".to_owned()]).expect("a valid right"),
        duration: Duration::Remembered,
        at: AT,
        rev: 1,
        state: GrantState::Unchecked,
        ident: None,
        chain: None,
        auto: None,
        name: None,
        always: Default::default(),
    };
    rig.grants.lock().unwrap().grants.insert(grant.id.clone(), grant);
    assert_eq!(rig.pick(LEAF).unwrap(), picked("Leaf", true, false, false));
}

#[test]
fn s1_reach_a_pick_the_page_can_reach_is_flagged_and_still_succeeds() {
    let fake = Fake::new(FinalMode::None);
    fake.dir("/dl-0q/Downloads/RisuSync").dir("/dl-0q/Downloads/a/b").dir("/dl-0q/Other").dir("/dl-0q/Gone");
    let mut rig = Rig::with_fake(fake, Policy { fold: false, mount_check: false });
    rig.bases = vec![
        logical("/dl-0q/Downloads"),
        // A base that does not exist yet, and one that cannot be resolved at all.
        logical("/dl-0q/Gone/NotYet"),
        Path::new("relative-nowhere").to_path_buf(),
    ];
    let cases = [
        ("the base itself", "/dl-0q/Downloads", true),
        ("inside the base", "/dl-0q/Downloads/RisuSync", true),
        ("deep inside the base", "/dl-0q/Downloads/a/b", true),
        ("around the base", "/dl-0q", true),
        ("around a base that does not exist yet", "/dl-0q/Gone", true),
        ("a sibling", "/dl-0q/Other", false),
    ];
    for (name, dir, flag) in cases {
        let reply = rig.pick(dir).expect(name);
        let label = Path::new(dir).file_name().unwrap().to_str().unwrap();
        assert_eq!(reply, picked(label, false, flag, false), "{name}");
        assert_eq!(stored_label(&rig).as_deref(), Some(label), "{name}: the record is written");
    }
}

#[test]
fn s1_reach_related_folds_case_only_when_asked() {
    assert!(related(Path::new("/A/b"), Path::new("/a"), true));
    assert!(related(Path::new("/a"), Path::new("/A/b"), true));
    assert!(!related(Path::new("/A/b"), Path::new("/a"), false));
    assert!(!related(Path::new("/a/x"), Path::new("/a/y"), true));
}

#[test]
fn s1_drive_a_mount_root_replies_an_empty_label_and_the_flag() {
    let fake = Fake::new(FinalMode::None);
    fake.dir("/mnt-7q/STICK").set_dev("/mnt-7q/STICK", 7);
    let rig = Rig::with_fake(fake, Policy { fold: false, mount_check: true });
    let reply = rig.pick("/mnt-7q/STICK").unwrap();
    assert_eq!(reply, picked("", false, false, true));
    assert_eq!(serde_json::to_string(&reply).unwrap(), r#"{"label":"","overlap":false,"pageReach":false,"driveRoot":true}"#);
    assert_eq!(stored_label(&rig).as_deref(), Some("STICK"), "the record keeps the device-local label");
    let status = rig.status();
    assert_eq!((status.state, status.label.as_deref(), status.drive_root), ("bound", Some(""), true));

    // An ordinary folder on the same device as its parent keeps its name.
    assert_eq!(rig.pick(LEAF).unwrap(), picked("Leaf", false, false, false));
}

#[test]
fn s1_drive_root_shape_is_a_pure_rule() {
    #[cfg(windows)]
    assert_eq!(root_shape(Path::new(r"E:\"), 1, 1, false), (String::new(), true));
    #[cfg(unix)]
    assert_eq!(root_shape(Path::new("/"), 1, 1, true), (String::new(), true));
    assert_eq!(root_shape(Path::new("/a/B"), 3, 3, true), ("B".to_owned(), false));
    assert_eq!(root_shape(Path::new("/a/B"), 3, 4, true), (String::new(), true));
    // Without the mount check a different device is no drive root.
    assert_eq!(root_shape(Path::new("/a/B"), 3, 4, false), ("B".to_owned(), false));
}

fn grant_at(canon: &str, ident: Option<crate::folder_fs::ident::DirIdent>) -> Grant {
    Grant {
        id: "b".repeat(32),
        subject: Subject { kind: SubjectKind::Assistant, id: "a2".to_owned() },
        canon: logical(canon).to_str().unwrap().to_owned(),
        rights: Rights::parse(&["read".to_owned()]).expect("a valid right"),
        duration: Duration::Remembered,
        at: AT,
        rev: 1,
        state: GrantState::Unchecked,
        ident,
        chain: None,
        auto: None,
        name: None,
        always: Default::default(),
    }
}

#[test]
fn s1_reach_overlap_is_found_by_identity_against_a_grant_whose_path_differs() {
    use crate::folder_fs::ident::DirIdent;

    // The grant's path shares nothing with the pick; only its remembered identity is the pick's folder.
    let rig = Rig::new();
    rig.fake.dir("/zq-other/alias").dir("/zq-other/unrelated");
    let (vol, file) = rig.fake.natural_ident(LEAF);
    let grant = grant_at("/zq-other/alias", Some(DirIdent { vol, file: Some(file) }));
    rig.grants.lock().unwrap().grants.insert(grant.id.clone(), grant);
    assert_eq!(rig.pick(LEAF).unwrap(), picked("Leaf", true, false, false));

    // Control: the identity of an unrelated folder is no overlap.
    let rig = Rig::new();
    rig.fake.dir("/zq-other/alias").dir("/zq-other/unrelated");
    let (vol, file) = rig.fake.natural_ident("/zq-other/unrelated");
    let grant = grant_at("/zq-other/alias", Some(DirIdent { vol, file: Some(file) }));
    rig.grants.lock().unwrap().grants.insert(grant.id.clone(), grant);
    assert_eq!(rig.pick(LEAF).unwrap(), picked("Leaf", false, false, false));
}

// ---------------------------------------------------------------------------
// T1-NAME
// ---------------------------------------------------------------------------

const FOLDER: &str = "0123456789abcdefghijklmnop";

/// A picked folder with the entry a first session binds.
fn paired_rig() -> Rig {
    let rig = Rig::new();
    rig.pick(LEAF).unwrap();
    rig.state.bind(&RealOps, &rig.record_path, FOLDER, AT).unwrap();
    rig
}

fn set_name(rig: &Rig, name: &str) -> Result<SetNameReply, SetNameCode> {
    rig.ctx(&RealOps).set_name(name)
}

const SAVED: Result<SetNameReply, SetNameCode> = Ok(SetNameReply { saved: true });
const NOT_SAVED: Result<SetNameReply, SetNameCode> = Ok(SetNameReply { saved: false });

#[test]
fn t1_name_is_saved_only_for_a_paired_folder_and_read_back() {
    let rig = Rig::new();
    assert_eq!(set_name(&rig, "Desk PC"), NOT_SAVED, "no record");
    assert_eq!(rig.bytes(), None);
    assert_eq!((rig.status().paired, rig.status().tag), (false, None));

    rig.pick(LEAF).unwrap();
    let before = rig.bytes();
    assert_eq!(set_name(&rig, "Desk PC"), NOT_SAVED, "no folder entry");
    let status = rig.status();
    assert_eq!((status.paired, status.name), (false, None));
    assert_eq!(status.tag, Some(stored_tag(&rig)));
    assert_eq!(rig.bytes(), before, "neither call writes");

    rig.state.bind(&RealOps, &rig.record_path, FOLDER, AT).unwrap();
    let status = rig.status();
    assert_eq!((status.paired, status.name), (true, None));

    let reply = set_name(&rig, "  Desk PC\t");
    assert_eq!(reply, SAVED);
    assert_eq!(serde_json::to_string(&reply.unwrap()).unwrap(), r#"{"saved":true}"#);
    let before = rig.bytes();
    let sent = serde_json::to_string(&rig.status()).unwrap();
    assert_eq!(rig.bytes(), before, "status writes nothing");
    assert_eq!(
        sent,
        format!(
            r#"{{"state":"bound","label":"Leaf","driveRoot":false,"running":false,"paired":true,"name":"Desk PC","hostName":null,"tag":"{}"}}"#,
            stored_tag(&rig)
        )
    );
    assert!(!sent.contains("zq-") && !sent.contains('/'), "{sent}");
}

#[test]
fn t1_name_the_rule_trims_and_refuses_and_never_cuts() {
    let rig = paired_rig();
    for name in ["a".to_owned(), "a".repeat(64), "\u{e9}".repeat(64), "\u{1f600}".repeat(64)] {
        assert_eq!(set_name(&rig, &name), SAVED, "{name:?}");
        assert_eq!(rig.status().name.as_deref(), Some(name.as_str()));
    }
    assert_eq!(set_name(&rig, "Kept"), SAVED);
    let before = rig.bytes();
    let refused = [
        String::new(),
        "   ".to_owned(),
        "a\u{0}b".to_owned(),
        "a\nb".to_owned(),
        "a\u{7f}b".to_owned(),
        "a\u{85}b".to_owned(),
        "a".repeat(65),
        "\u{1f600}".repeat(65),
    ];
    for name in refused {
        assert_eq!(set_name(&rig, &name), Err(SetNameCode::BadName), "{name:?}");
    }
    assert_eq!(rig.bytes(), before, "a refused name writes nothing");
    assert!(is_code_text(SetNameCode::BadName.as_str()));
    // The name is checked before the pairing.
    assert_eq!(set_name(&Rig::new(), ""), Err(SetNameCode::BadName));
}

#[test]
fn t1_name_a_stored_value_that_breaks_the_rule_is_no_name_and_the_record_stays_usable() {
    let values = [
        serde_json::json!(7),
        serde_json::json!(null),
        serde_json::json!(""),
        serde_json::json!(" padded "),
        serde_json::json!("a\u{7}"),
        serde_json::json!("a".repeat(65)),
    ];
    for value in values {
        let rig = paired_rig();
        rig.state
            .update(&RealOps, &rig.record_path, |folders| {
                folders.insert(FOLDER.to_owned(), serde_json::json!({ "name": value.clone() }));
            })
            .unwrap();
        let status = rig.status();
        assert_eq!((status.state, status.paired, status.name), ("bound", true, None), "{value}");
        assert_eq!(set_name(&rig, "Desk PC"), SAVED, "{value}");
        assert_eq!(rig.status().name.as_deref(), Some("Desk PC"), "{value}");
    }
}

#[test]
fn t1_name_the_host_name_follows_the_same_rule() {
    let rig = paired_rig();
    let host = |raw: Option<&str>| rig.status().with_host(raw.map(str::to_owned)).host_name;
    assert_eq!(host(Some(" DESKTOP-1 ")).as_deref(), Some("DESKTOP-1"));
    let long = "a".repeat(65);
    for raw in [None, Some(""), Some("a\u{7}"), Some(long.as_str())] {
        assert_eq!(host(raw), None, "{raw:?}");
    }
}

#[test]
fn t1_name_is_saved_while_a_session_holds_the_run() {
    let rig = paired_rig();
    let _run = rig.state.begin_owned_run().unwrap();
    assert_eq!(set_name(&rig, "Desk PC"), SAVED);
    let status = rig.status();
    assert_eq!((status.running, status.name.as_deref()), (true, Some("Desk PC")));
}

#[test]
fn t1_name_a_record_that_cannot_be_read_or_written_answers_a_code() {
    let rig = paired_rig();
    let before = rig.bytes();
    let faults = FaultOps::new();
    faults.fail_reads(io::ErrorKind::PermissionDenied);
    assert_eq!(rig.ctx(&faults).set_name("Desk PC"), Err(SetNameCode::Sync(SyncCode::Io)));
    faults.heal();
    faults.fail_writes();
    assert_eq!(rig.ctx(&faults).set_name("Desk PC"), Err(SetNameCode::Sync(SyncCode::Io)));
    assert_eq!(rig.bytes(), before);
    rig.plant(b"garbage");
    assert_eq!(set_name(&rig, "Desk PC"), Err(SetNameCode::Sync(SyncCode::NotHonoured)));
}

#[test]
fn the_status_of_a_tree_root_takes_its_label_from_the_record_and_looks_at_no_folder() {
    let rig = Rig::new();
    let root = super::record::RootRec::saf("saf:00112233445566778899aabbccddeeff".to_owned(), "RisuSync".to_owned(), AT);
    rig.state.pick_root(&RealOps, &rig.record_path, root).unwrap();
    let before = rig.fake.calls().lstat;
    let status = rig.status();
    assert_eq!((status.state, status.label.as_deref(), status.drive_root), ("bound", Some("RisuSync"), false));
    assert_eq!(rig.fake.calls().lstat, before);
}
