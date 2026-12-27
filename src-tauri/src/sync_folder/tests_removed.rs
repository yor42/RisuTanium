//! T2-LIST: saving the list of what this PC deleted or moved. The list files are written by the
//! real `Removed`, the record by the real `SyncState`, in a scratch directory. Synthetic data only.

use std::fs;
use std::path::{Path, PathBuf};

use serde_json::json;

use super::pick::SyncCtx;
use super::record::{record_file_path, RootRec};
use super::removed::{collect, in_app_data, save, Removed, SaveReply, BY_SWEEP, LINE_ROOM, LOG_LIMIT};
use super::test_util::{Rig, Scratch, AT};
use super::SyncCode;
use crate::durable_write::RealOps;
use crate::folder_fs::fake::logical;
use crate::folder_fs::roots::{EnvInput, Policy, RawEnv};
use crate::folder_fs::RealFs;

const ID: &str = "0123456789abcdefghijklmnop";
const OTHER_ID: &str = "qrstuv0123456789abcdefghij";

/// The application data directories, the profile root and a folder to save into, all real.
struct World {
    scratch: Scratch,
    rig: Rig,
    local: PathBuf,
    roaming: PathBuf,
    out: PathBuf,
    env: EnvInput,
    record: PathBuf,
}

impl World {
    fn unbound() -> World {
        let scratch = Scratch::new();
        let local = scratch.path().join("local");
        let roaming = scratch.path().join("roaming");
        let home = scratch.path().join("home");
        let out = scratch.path().join("out");
        for dir in [&local, &roaming, &home, &out] {
            fs::create_dir_all(dir).unwrap();
        }
        let env = Ok(RawEnv { app_data: roaming.clone(), app_local_data: local.clone(), home });
        let record = record_file_path(&local);
        World { scratch, rig: Rig::new(), local, roaming, out, env, record }
    }

    /// A record that names a root and the folder `ID`.
    fn new() -> World {
        let world = World::unbound();
        let root = RootRec::path("synthetic".to_owned(), "synthetic".to_owned(), AT);
        world.rig.state.pick_root(&RealOps, &world.record, root).unwrap();
        world.rig.state.bind(&RealOps, &world.record, ID, AT).unwrap();
        world
    }

    fn ctx(&self) -> SyncCtx<'_, RealFs, RealOps> {
        SyncCtx {
            fs: &RealFs,
            ops: &RealOps,
            state: &self.rig.state,
            record_path: &self.record,
            roots_lock: &self.rig.lock,
            roots_path: &self.rig.roots_path,
            grants: &self.rig.grants,
            env: &self.env,
            reach_bases: &[],
            policy: Policy::host(),
        }
    }

    fn note(&self, folder: &str, name: &str) {
        let mut removed = Removed::new(&RealOps, &self.local, folder, BY_SWEEP, 1);
        removed.note("delete", "pack", Some(name), 5);
        assert!(removed.logged());
    }

    fn current(&self) -> PathBuf {
        self.local.join(format!("sync-base-{ID}-removed.log"))
    }

    fn older(&self) -> PathBuf {
        self.local.join(format!("sync-base-{ID}-removed.log.1"))
    }

    fn list(&self) -> Result<Option<Vec<u8>>, SyncCode> {
        collect(&self.ctx())
    }
}

fn names_in(dir: &Path) -> Vec<String> {
    let mut names: Vec<String> =
        fs::read_dir(dir).unwrap().map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned()).collect();
    names.sort();
    names
}

fn text(bytes: &[u8]) -> String {
    String::from_utf8(bytes.to_vec()).unwrap()
}

#[test]
fn t2_list_the_older_part_comes_before_the_current_one_and_replaces_the_chosen_file() {
    let world = World::new();
    world.note(ID, "first-name");
    // Filled up to the limit, so the next line rolls the list over.
    let mut full = fs::read(world.current()).unwrap();
    full.resize(LOG_LIMIT as usize - 1, b'x');
    fs::write(world.current(), &full).unwrap();
    world.note(ID, "second-name");
    assert_eq!(fs::read(world.older()).unwrap(), full);

    let list = world.list().unwrap().expect("there is a list");
    let mut expected = full.clone();
    expected.extend(fs::read(world.current()).unwrap());
    assert!(list == expected, "the older part, then the current one");
    let first = list.windows(10).position(|w| w == b"first-name").unwrap();
    let second = list.windows(11).position(|w| w == b"second-name").unwrap();
    assert!(first < second);

    let target = world.out.join("sync-folder-deletes.jsonl");
    fs::write(&target, b"what was there").unwrap();
    let reply = save(&world.ctx(), Some(target.clone()), &list).unwrap();
    assert_eq!(serde_json::to_value(&reply).unwrap(), json!({ "saved": true }));
    assert!(fs::read(&target).unwrap() == list);
    assert_eq!(names_in(&world.out), ["sync-folder-deletes.jsonl"]);
}

#[test]
fn t2_list_none_answers_nothing_and_one_file_is_the_whole_list() {
    let world = World::new();
    assert_eq!(world.list(), Ok(None));
    assert_eq!(serde_json::to_value(SaveReply::Empty { empty: true }).unwrap(), json!({ "empty": true }));

    world.note(ID, "only-name");
    let only = fs::read(world.current()).unwrap();
    assert_eq!(world.list(), Ok(Some(only.clone())));

    fs::rename(world.current(), world.older()).unwrap();
    assert_eq!(world.list(), Ok(Some(only)));
}

#[test]
fn t2_list_each_file_is_read_up_to_the_limit_and_one_line() {
    let world = World::new();
    let cap = (LOG_LIMIT + LINE_ROOM) as usize;
    fs::write(world.current(), vec![b'x'; cap + 100]).unwrap();
    assert_eq!(world.list().unwrap().unwrap().len(), cap);
}

#[test]
fn t2_list_the_folder_id_comes_from_the_record_only() {
    let world = World::unbound();
    world.note(ID, "name-of-a-folder");
    assert_eq!(world.list(), Err(SyncCode::NotHonoured), "no record");
    fs::write(&world.record, b"not a record").unwrap();
    assert_eq!(world.list(), Err(SyncCode::NotHonoured), "a record that is not honoured");

    let world = World::new();
    world.note(OTHER_ID, "name-of-another-folder");
    assert_eq!(world.list(), Ok(None), "the list of a folder the record does not name");
    world.note(ID, "name-of-this-folder");
    let list = text(&world.list().unwrap().unwrap());
    assert!(list.contains("name-of-this-folder") && !list.contains("name-of-another-folder"));

    world
        .rig
        .state
        .update(&RealOps, &world.record, |folders| {
            folders.insert(OTHER_ID.to_owned(), json!({}));
        })
        .unwrap();
    assert_eq!(world.list(), Err(SyncCode::NotHonoured), "two entries");
}

#[test]
fn t2_list_a_target_inside_the_app_data_is_refused_and_nothing_is_written() {
    let world = World::new();
    fs::create_dir_all(world.roaming.join("sub")).unwrap();
    let record = fs::read(&world.record).unwrap();
    let before = (names_in(&world.local), names_in(&world.roaming.join("sub")));
    for target in [
        world.record.clone(),
        world.local.join("new.jsonl"),
        world.roaming.join("new.jsonl"),
        world.roaming.join("sub").join("new.jsonl"),
    ] {
        assert_eq!(save(&world.ctx(), Some(target), b"list"), Err(SyncCode::AppData));
    }
    assert_eq!(fs::read(&world.record).unwrap(), record);
    assert_eq!((names_in(&world.local), names_in(&world.roaming.join("sub"))), before);
    assert!(!world.roaming.join("new.jsonl").exists());

    // A folder that only contains the application data is no refusal.
    let target = world.scratch.path().join("list.jsonl");
    assert_eq!(save(&world.ctx(), Some(target.clone()), b"list"), Ok(SaveReply::Saved { saved: true }));
    assert_eq!(fs::read(&target).unwrap(), b"list");
}

#[test]
fn t2_list_an_app_data_folder_reached_under_another_path_is_known_by_identity() {
    let rig = Rig::new();
    rig.fake.dir("/zq-alias/data/sub");
    let (vol, file) = rig.fake.natural_ident("/zq-home/Local/risu");
    rig.fake.set_ident("/zq-alias/data", Some((vol, Some(file))));
    let inside = |path: &str| in_app_data(&rig.ctx(&RealOps), &logical(path));
    assert_eq!(inside("/zq-alias/data"), Ok(true));
    assert_eq!(inside("/zq-alias/data/sub"), Ok(true));
    assert_eq!(inside("/zq-alias"), Ok(false));
    assert_eq!(inside("/zq-home"), Ok(false));
}

#[test]
fn t2_list_a_cancelled_dialog_and_a_failure_write_nothing() {
    let world = World::new();
    let reply = save(&world.ctx(), None, b"list").unwrap();
    assert_eq!(serde_json::to_value(&reply).unwrap(), json!({ "cancelled": true }));
    assert!(names_in(&world.out).is_empty());

    // The name is taken by a folder: the replace fails and no temporary file stays.
    let target = world.out.join("taken");
    fs::create_dir_all(target.join("kept")).unwrap();
    assert_eq!(save(&world.ctx(), Some(target.clone()), b"list"), Err(SyncCode::Io));
    assert_eq!(names_in(&world.out), ["taken"]);
    assert_eq!(names_in(&target), ["kept"]);

    // A part of the list that cannot be read is no empty list.
    fs::create_dir_all(world.current()).unwrap();
    assert_eq!(world.list(), Err(SyncCode::Io));
}
