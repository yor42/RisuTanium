//! The sink over Android's folder access. The real `AndroidTreeIo` runs over the fake
//! provider with real descriptors, so every row runs on every host. Names and bytes come
//! from the real writers. Synthetic data only.

use std::fs;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use super::sink::{
    put_file, Capability, Deleted, EntryKind, Id26, Listing, ObjName, OwnDir, Published, SinkCode, SinkError, SyncSink,
    Tag8, MARKER_FILE, READ_RANGE_CAP,
};
use super::sink_desktop::DesktopSink;
use super::sink_saf::SafSink;
use super::slots::{build_marker_at, init_commit, slot_publish, slots_list, slots_prune, TestSlot};
use super::test_util::{is_code_text, Scratch};
use crate::saf_tree::plugin::test_provider::{Fail, FakeProvider, Fold, Injection, RootRow, AUTH, BASE};
use crate::saf_tree::plugin::Transport;
use crate::saf_tree::tree_io::{KotlinKind, WriteMode};
use crate::saf_tree::tree_write::SafWriteFile;

const TAG: &str = "0123abcd";
const OTHER_TAG: &str = "vvvvvvvv";

fn id(c: char) -> Id26 {
    Id26::parse(&c.to_string().repeat(26)).expect("a valid id")
}

fn tag() -> Tag8 {
    Tag8::parse(TAG).expect("a valid tag")
}

fn open(provider: &Arc<FakeProvider>, wait: Duration) -> Result<SafSink, SinkError> {
    SafSink::open(Arc::clone(provider) as Arc<dyn Transport>, wait, AUTH, BASE, tag())
}

fn with_fold(fold: Fold) -> (Arc<FakeProvider>, SafSink) {
    let provider = FakeProvider::with_real_files(fold);
    let sink = open(&provider, Duration::from_secs(10)).expect("the sink opens");
    (provider, sink)
}

fn fresh() -> (Arc<FakeProvider>, SafSink) {
    with_fold(Fold::Exact)
}

fn code<T>(result: Result<T, SinkError>) -> SinkCode {
    match result {
        Ok(_) => panic!("expected an error"),
        Err(error) => error.code(),
    }
}

/// The calls that change something in the folder.
fn mutations(provider: &FakeProvider) -> usize {
    ["createDir", "createFile", "openWrite", "rename", "move", "deleteFile"].iter().map(|verb| provider.count(verb)).sum()
}

fn pack() -> ObjName {
    ObjName::Pack(id('a'))
}

/// Where the fake holds `name`.
fn rel(name: &ObjName) -> String {
    name.components().join("/")
}

fn put(sink: &SafSink, name: &ObjName, bytes: &[u8]) -> Result<Published, SinkError> {
    put_file(sink, name, &[bytes])
}

/// A temp holding `bytes`, flushed and ready to publish.
fn staged(sink: &SafSink, bytes: &[u8]) -> <SafSink as SyncSink>::Synced {
    let mut temp = sink.create_temp().unwrap();
    sink.append(&mut temp, bytes).unwrap();
    sink.sync_all(temp).unwrap()
}

fn slot(c: char, replaces: Option<char>, created: u64) -> Vec<u8> {
    TestSlot { folder: id('f'), id: id(c), replaces: replaces.map(id), created }.bytes()
}

fn lost(apply: bool) -> Vec<Injection> {
    vec![Injection::new(Fail::Timeout, apply)]
}

// ---------------------------------------------------------------------------
// Opening, and what the sink says about itself
// ---------------------------------------------------------------------------

#[test]
fn opening_needs_the_grant_and_a_root_folder_and_writes_nothing() {
    let provider = FakeProvider::new(Fold::Exact);
    let sink = open(&provider, Duration::from_secs(10)).unwrap();
    assert_eq!(mutations(&provider), 0);
    assert_eq!(format!("{sink:?}"), "SafSink");
    assert_eq!(sink.capability(), Capability::Plain);
    assert_eq!(sink.free_bytes(), None);
    assert_eq!(sink.sync_dir(&OwnDir::Root), Ok(()));
    assert!(sink.leaves_old_files_to_pcs());

    provider.set_root(RootRow::Missing);
    assert_eq!(code(open(&provider, Duration::from_secs(10))), SinkCode::RootMissing);
    provider.set_root(RootRow::File);
    assert_eq!(code(open(&provider, Duration::from_secs(10))), SinkCode::RootMissing);
    provider.set_root(RootRow::Dir);
    provider.grant_gone();
    assert_eq!(code(open(&provider, Duration::from_secs(10))), SinkCode::RootMissing);
}

#[test]
fn a_call_that_timed_out_counts_on_the_sinks_own_counter() {
    let provider = FakeProvider::with_real_files(Fold::Exact);
    provider.add_dir("tmp");
    let sink = open(&provider, Duration::from_millis(500)).unwrap();
    let gate = provider.gate("createFile");
    assert_eq!(code(sink.create_temp()), SinkCode::Io);
    assert_eq!(sink.outstanding_count(), 1);
    gate.release();
}

// ---------------------------------------------------------------------------
// Listings that cannot be trusted
// ---------------------------------------------------------------------------

#[test]
fn an_empty_root_with_nothing_in_it_lists_as_empty_and_writes_nothing() {
    let (provider, sink) = fresh();
    let listing = sink.list().unwrap();
    assert!(listing.marker.is_none() && listing.valid.is_empty() && listing.strays.is_empty());
    assert!(listing.marker_copies.is_empty() && listing.blocked.is_empty());
    assert_eq!(provider.count("query"), 6, "five names and the root's own row");
    assert_eq!(mutations(&provider), 0);
}

#[test]
fn a_root_that_lists_as_empty_while_a_name_exists_is_io() {
    for name in [MARKER_FILE, "keys", "packs", "snapshots", "tmp"] {
        let (provider, sink) = fresh();
        if name == MARKER_FILE {
            provider.add_file(name, 1);
        } else {
            provider.add_dir(name);
        }
        provider.list_as_empty("");
        assert_eq!(code(sink.list()), SinkCode::Io, "{name}");
    }
    let (provider, sink) = fresh();
    init_commit(&sink, &slot('s', None, 1), &id('f'), &id('s')).unwrap();
    provider.list_as_empty("");
    assert_eq!(code(sink.list()), SinkCode::Io);
}

#[test]
fn an_empty_root_is_not_believed_when_a_question_fails() {
    let (provider, sink) = fresh();
    provider.script("query", vec![Injection::new(Fail::Timeout, false)]);
    assert_eq!(code(sink.list()), SinkCode::Io);

    for root in [RootRow::Missing, RootRow::File] {
        let (provider, sink) = fresh();
        provider.set_root(root);
        assert_eq!(code(sink.list()), SinkCode::Io, "{root:?}");
    }

    let (provider, sink) = fresh();
    provider.before("query", |provider| provider.grant_gone());
    assert_eq!(code(sink.list()), SinkCode::RootMissing);
    assert_eq!(code(sink.list()), SinkCode::RootMissing);
}

#[test]
fn an_empty_shard_needs_its_own_row_and_a_listed_folder_must_be_found() {
    let shard = |provider: &FakeProvider| {
        provider.add_dir("packs");
        provider.add_dir("packs/aa");
    };
    let (provider, sink) = fresh();
    shard(&provider);
    assert!(sink.list().unwrap().valid.is_empty());
    assert_eq!(provider.count("query"), 1);

    provider.script("query", vec![Injection::reject(KotlinKind::FileNotFound, false)]);
    assert_eq!(code(sink.list()), SinkCode::Io, "the shard's row is not there");

    for failing in 1..3 {
        let (provider, sink) = fresh();
        shard(&provider);
        let mut script = vec![Injection::new(Fail::Normal, false); failing];
        script.push(Injection::reject(KotlinKind::FileNotFound, false));
        provider.script("list", script);
        assert_eq!(code(sink.list()), SinkCode::Io, "list call {failing}");
    }
}

#[test]
fn a_missing_size_stops_the_listing_only_where_the_size_would_be_used() {
    let (provider, sink) = fresh();
    provider.add_dir("packs");
    provider.add_dir("packs/aa");
    provider.add_file(&rel(&pack()), 3);
    provider.without_size(&rel(&pack()));
    assert_eq!(code(sink.list()), SinkCode::Io);

    for name in [MARKER_FILE, "risutanium-sync (1).json"] {
        let (provider, sink) = fresh();
        provider.add_file(name, 3);
        provider.without_size(name);
        assert_eq!(code(sink.list()), SinkCode::Io, "{name}");
    }

    let (provider, sink) = fresh();
    provider.add_file("notes.txt", 3);
    provider.without_size("notes.txt");
    provider.add_dir("keys");
    provider.add_file("keys/.hidden", 3);
    provider.without_size("keys/.hidden");
    assert!(sink.list().unwrap().strays.is_empty());
}

#[test]
fn a_name_without_text_form_does_not_stop_the_listing() {
    let (provider, sink) = fresh();
    provider.add_file("odd", 1);
    provider.without_text("odd");
    assert!(sink.list().unwrap().valid.is_empty());
    assert_eq!(provider.count("query"), 0, "a folder with such a row is not empty");

    let root = ObjName::Root(id('r'));
    provider.add_dir("snapshots");
    provider.add_file("snapshots/odd", 1);
    provider.without_text("snapshots/odd");
    assert!(sink.list().unwrap().valid.is_empty());
    provider.add_file(&rel(&root), 4);
    assert_eq!(sink.list().unwrap().valid, vec![(root, 4)]);
}

#[test]
fn a_read_answers_not_found_only_for_a_file_that_is_proven_absent() {
    let (provider, sink) = fresh();
    provider.add_dir("packs");
    provider.add_dir("packs/aa");
    provider.add_file_bytes(&rel(&pack()), b"0123456789");
    assert_eq!(sink.read_range(&pack(), 2, 3).unwrap(), b"234");
    assert_eq!(sink.read_range(&pack(), 10, 0).unwrap(), b"");
    assert_eq!(code(sink.read_range(&pack(), 8, 3)), SinkCode::PastEof);
    assert_eq!(code(sink.read_range(&pack(), u64::MAX, 2)), SinkCode::PastEof);
    assert_eq!(code(sink.read_range(&pack(), 0, READ_RANGE_CAP + 1)), SinkCode::TooLarge);

    provider.script("openRead", vec![Injection::reject(KotlinKind::FileNotFound, false)]);
    assert_eq!(code(sink.read_range(&pack(), 0, 1)), SinkCode::Io, "the row is there");

    let absent = ObjName::Pack(id('b'));
    assert_eq!(code(sink.read_range(&absent, 0, 1)), SinkCode::NotFound);
    provider.script("openRead", vec![Injection::reject(KotlinKind::Io, false)]);
    assert_eq!(code(sink.read_range(&absent, 0, 1)), SinkCode::Io, "only a not-found open can mean absent");
    provider.set_root(RootRow::Missing);
    assert_eq!(code(sink.read_range(&absent, 0, 1)), SinkCode::Io, "the root does not answer");
    provider.set_root(RootRow::Dir);

    provider.add_dir("packs/bb");
    provider.add_dir(&rel(&absent));
    assert_eq!(code(sink.read_range(&absent, 0, 1)), SinkCode::NotFile);

    provider.grant_gone();
    assert_eq!(code(sink.read_range(&pack(), 0, 1)), SinkCode::RootMissing);
}

/// Everything of a listing but the size of a directory, which each file system picks.
fn shape(listing: &Listing) -> (Option<u64>, Vec<String>, Vec<(ObjName, u64)>, Vec<String>, Vec<OwnDir>) {
    let strays = |list: &[super::sink::StrayRef]| {
        list.iter()
            .map(|s| format!("{:?} {:?} {:?} {:?}", s.dir, s.name, s.kind, (s.kind != EntryKind::Dir).then_some(s.size)))
            .collect::<Vec<_>>()
    };
    (listing.marker, strays(&listing.marker_copies), listing.valid.clone(), strays(&listing.strays), listing.blocked.clone())
}

#[test]
fn one_tree_lists_the_same_through_both_sinks() {
    let id26 = |c: char| c.to_string().repeat(26);
    let tree: Vec<(String, Option<&[u8]>)> = vec![
        (MARKER_FILE.to_owned(), Some(b"marker")),
        ("risutanium-sync (1).json".to_owned(), Some(b"copy")),
        ("readme.txt".to_owned(), Some(b"foreign")),
        ("keys".to_owned(), None),
        (format!("keys/{}.rtk", id26('k')), Some(b"key")),
        ("keys/junk.txt".to_owned(), Some(b"j")),
        ("packs".to_owned(), None),
        ("packs/stray.txt".to_owned(), Some(b"stray")),
        ("packs/aaa".to_owned(), None),
        ("packs/aa".to_owned(), None),
        (format!("packs/aa/{}.rtp", id26('a')), Some(b"pack")),
        (format!("packs/aa/{}.rti", id26('a')), Some(b"index")),
        (format!("packs/aa/{}.rtp", id26('b')), Some(b"wrong shard")),
        ("snapshots".to_owned(), Some(b"in the way")),
        ("tmp".to_owned(), None),
        (format!("tmp/{OTHER_TAG}-{}.part", id26('t')), Some(b"temp")),
        ("tmp/other".to_owned(), Some(b"o")),
    ];
    let scratch = Scratch::new();
    let root = fs::canonicalize(scratch.path()).unwrap();
    let (provider, saf) = fresh();
    for (path, bytes) in &tree {
        // A canonical Windows path takes no `/`, so the components are joined one by one.
        let on_disk = path.split('/').fold(root.clone(), |at, part| at.join(part));
        match bytes {
            None => {
                fs::create_dir(on_disk).unwrap();
                provider.add_dir(path);
            }
            Some(bytes) => {
                fs::write(on_disk, bytes).unwrap();
                provider.add_file_bytes(path, bytes);
            }
        }
    }
    let desktop = DesktopSink::open(&root, tag()).unwrap();
    let listed = shape(&saf.list().unwrap());
    assert_eq!(listed, shape(&desktop.list().unwrap()));
    assert_eq!(listed.2.len(), 4);
    assert_eq!(listed.4, vec![OwnDir::Snapshots]);
}

// ---------------------------------------------------------------------------
// Folders
// ---------------------------------------------------------------------------

#[test]
fn ensure_dir_blocks_a_file_or_another_case_and_accepts_a_folder_made_by_someone_else() {
    let key = ObjName::Slot(id('s'));
    let create = |sink: &SafSink| sink.create_exclusive(&key, b"key");

    let (provider, sink) = with_fold(Fold::Ascii);
    provider.add_dir("keys");
    create(&sink).unwrap();
    assert_eq!(provider.count("createDir"), 0);

    for blocker in ["keys", "Keys"] {
        for dir in [false, true] {
            if blocker == "keys" && dir {
                continue;
            }
            let (provider, sink) = with_fold(Fold::Ascii);
            if dir {
                provider.add_dir(blocker);
            } else {
                provider.add_file(blocker, 1);
            }
            assert_eq!(code(create(&sink)), SinkCode::BlockedDir, "{blocker} {dir}");
            assert_eq!(provider.count("createDir"), 0, "{blocker} {dir}");
        }
    }

    let (provider, sink) = with_fold(Fold::Ascii);
    provider.before("createDir", |provider| provider.add_dir("keys"));
    create(&sink).unwrap();
    assert_eq!(provider.bytes_of(&rel(&key)).unwrap(), b"key");

    let (provider, sink) = with_fold(Fold::Ascii);
    provider.script("createDir", lost(true));
    create(&sink).unwrap();
    assert_eq!(provider.bytes_of(&rel(&key)).unwrap(), b"key");

    let (provider, sink) = with_fold(Fold::Ascii);
    provider.script("createDir", lost(false));
    assert_eq!(code(create(&sink)), SinkCode::Io);
    assert!(!provider.has("keys"));
}

#[test]
fn a_folder_that_was_removed_fails_one_publish_and_the_next_makes_it_again() {
    for removed in ["packs/aa", "packs"] {
        let (provider, sink) = fresh();
        put(&sink, &pack(), b"one").unwrap();
        provider.remove(removed);
        assert_eq!(code(put(&sink, &pack(), b"two")), SinkCode::Io, "{removed}");
        put(&sink, &pack(), b"three").unwrap();
        assert_eq!(provider.bytes_of(&rel(&pack())).unwrap(), b"three");
    }

    let (provider, sink) = fresh();
    put(&sink, &pack(), b"one").unwrap();
    provider.remove("tmp");
    assert_eq!(code(sink.create_temp()), SinkCode::Io);
    sink.create_temp().unwrap();
}

// ---------------------------------------------------------------------------
// Temps and publish
// ---------------------------------------------------------------------------

#[test]
fn a_pack_an_index_and_a_sync_are_published_by_rename_then_move() {
    let (provider, sink) = fresh();
    let names = [pack(), ObjName::PackIndex(id('a')), ObjName::Root(id('r'))];
    for (at, name) in names.iter().enumerate() {
        // At the move, `tmp/` holds the file under its final name already.
        let seen = Arc::new(Mutex::new(Vec::new()));
        let record = Arc::clone(&seen);
        provider.before("move", move |provider| *record.lock().unwrap() = provider.names("tmp"));
        let published = put(&sink, name, name.file_name().as_bytes()).unwrap();
        assert_eq!(published, Published { via: Capability::Plain, flushed: false });
        assert_eq!(*seen.lock().unwrap(), vec![name.file_name()]);
        assert_eq!(provider.bytes_of(&rel(name)).unwrap(), name.file_name().as_bytes());
        assert!(provider.names("tmp").is_empty());
        assert_eq!((provider.count("rename"), provider.count("move")), (at + 1, at + 1));
    }
    assert_eq!(provider.names("packs/aa").len(), 2);
    assert_eq!(provider.names("snapshots"), vec![names[2].file_name()]);
}

#[test]
fn a_cut_temp_is_published_without_a_hole() {
    let (provider, sink) = fresh();
    let mut temp = sink.create_temp().unwrap();
    assert_eq!(sink.append(&mut temp, b"0123456789").unwrap(), 0);
    assert_eq!(code(sink.truncate(&mut temp, 11)), SinkCode::Io);
    sink.truncate(&mut temp, 4).unwrap();
    assert_eq!(sink.append(&mut temp, b"abc").unwrap(), 4);
    let synced = sink.sync_all(temp).unwrap();
    sink.publish(synced, &pack()).unwrap();
    assert_eq!(provider.bytes_of(&rel(&pack())).unwrap(), b"0123abc");
}

#[test]
fn a_failed_write_latches_until_a_cut() {
    let scratch = Scratch::new();
    let writable = |name: &str| {
        let file = fs::OpenOptions::new().read(true).write(true).create_new(true).open(scratch.path().join(name)).unwrap();
        SafWriteFile::from_file(file, WriteMode::InPlace)
    };
    let (provider, sink) = fresh();
    provider.refuse_writes(true);
    let failed = || {
        let mut temp = sink.create_temp().unwrap();
        assert_eq!(code(sink.append(&mut temp, b"x")), SinkCode::Io);
        temp
    };

    let mut temp = failed();
    assert_eq!(code(sink.truncate(&mut temp, 0)), SinkCode::Io, "this descriptor cannot be cut");
    temp.file = writable("a");
    assert_eq!(code(sink.append(&mut temp, b"y")), SinkCode::Io);
    assert_eq!(code(sink.sync_all(temp)), SinkCode::Io);

    let mut temp = failed();
    temp.file = writable("b");
    sink.truncate(&mut temp, 0).unwrap();
    sink.append(&mut temp, b"y").unwrap();
    sink.sync_all(temp).unwrap();
}

#[test]
fn a_taken_name_is_exists_and_the_temp_gets_its_name_back() {
    let (provider, sink) = fresh();
    put(&sink, &pack(), b"first").unwrap();
    assert_eq!(code(put(&sink, &pack(), b"second!")), SinkCode::Exists);
    assert_eq!(provider.bytes_of(&rel(&pack())).unwrap(), b"first");
    let left = provider.names("tmp");
    assert_eq!(left.len(), 1);
    let temp = left[0].strip_prefix(&format!("{TAG}-")).and_then(|n| n.strip_suffix(".part")).and_then(Id26::parse);
    let temp = ObjName::Temp(tag(), temp.expect("a temp name of this device"));
    assert_eq!(sink.delete_if_size(&temp, 7), Ok(Deleted::Deleted));
    assert!(provider.names("tmp").is_empty());
}

#[test]
fn a_rival_made_after_the_check_is_io_and_both_files_stay() {
    let (provider, sink) = fresh();
    provider.refuse_taken_moves();
    let target = rel(&pack());
    provider.before("move", move |provider| provider.add_file_bytes(&target, b"rival"));
    assert_eq!(code(put(&sink, &pack(), b"mine")), SinkCode::Io);
    assert_eq!(provider.bytes_of(&rel(&pack())).unwrap(), b"rival");
    assert_eq!(provider.bytes_of(&format!("tmp/{}", pack().file_name())).unwrap(), b"mine");
    assert_eq!(provider.count("rename"), 1);
}

#[test]
fn a_lost_move_reply_is_settled_by_one_look() {
    let (provider, sink) = fresh();
    provider.script("move", lost(true));
    assert_eq!(put(&sink, &pack(), b"bytes").unwrap(), Published { via: Capability::Plain, flushed: false });
    assert_eq!(provider.bytes_of(&rel(&pack())).unwrap(), b"bytes");
    assert!(provider.names("tmp").is_empty());

    let (provider, sink) = fresh();
    provider.script("move", lost(false));
    assert_eq!(code(put(&sink, &pack(), b"bytes")), SinkCode::Io);
    assert_eq!(provider.names("tmp"), vec![pack().file_name()]);
    assert!(provider.names("packs/aa").is_empty());
    assert_eq!((provider.count("move"), provider.count("rename"), provider.count("deleteFile")), (1, 1, 0));

    let (provider, sink) = fresh();
    let synced = staged(&sink, b"bytes");
    let temp = provider.names("tmp").remove(0);
    provider.add_file_bytes(&format!("tmp/{temp}"), b"longer bytes");
    provider.script("move", lost(true));
    assert_eq!(code(sink.publish(synced, &pack())), SinkCode::Io);
    assert_eq!(provider.count("deleteFile"), 0);
}

#[test]
fn a_move_that_did_not_happen_gives_the_temp_its_name_back() {
    let (provider, sink) = fresh();
    provider.script("move", vec![Injection::reject(KotlinKind::Io, false)]);
    assert_eq!(code(put(&sink, &pack(), b"bytes")), SinkCode::Io);
    assert!(provider.names("tmp")[0].starts_with(TAG));
    assert!(provider.names("packs/aa").is_empty());

    let (provider, sink) = fresh();
    provider.before("move", |provider| provider.grant_gone());
    assert_eq!(code(put(&sink, &pack(), b"bytes")), SinkCode::RootMissing);
}

#[test]
fn a_lost_rename_reply_is_settled_by_one_look() {
    let (provider, sink) = fresh();
    provider.script("rename", lost(true));
    put(&sink, &pack(), b"bytes").unwrap();
    assert_eq!(provider.bytes_of(&rel(&pack())).unwrap(), b"bytes");

    for refusal in [Injection::new(Fail::Timeout, false), Injection::reject(KotlinKind::Io, false)] {
        let (provider, sink) = fresh();
        provider.script("rename", vec![refusal]);
        assert_eq!(code(put(&sink, &pack(), b"bytes")), SinkCode::Io);
        assert!(provider.names("tmp")[0].starts_with(TAG));
        assert_eq!(provider.count("move"), 0);
    }

    // The provider picks another name because the final one is in `tmp/`, and the undo is lost.
    let (provider, sink) = fresh();
    provider.add_dir("tmp");
    let taken = format!("tmp/{}", pack().file_name());
    provider.add_file(&taken, 3);
    provider.script("rename", vec![Injection::new(Fail::Normal, false), Injection::new(Fail::Timeout, false)]);
    assert_eq!(code(put(&sink, &pack(), b"bytes")), SinkCode::Io);
    assert_eq!(provider.count("move"), 0);
    assert_eq!(provider.size(&taken), Some(3));
}

#[test]
fn a_publish_stopped_between_its_steps_leaves_a_stray_in_tmp_only() {
    let (provider, sink) = fresh();
    let root = ObjName::Root(id('r'));
    provider.script("move", lost(false));
    assert_eq!(code(put(&sink, &root, b"sync")), SinkCode::Io);
    let listing = sink.list().unwrap();
    assert!(listing.valid.is_empty(), "no sync and no temp of any device");
    let strays: Vec<(&OwnDir, &str)> = listing.strays.iter().map(|s| (&s.dir, s.name_lossy.as_str())).collect();
    assert_eq!(strays, vec![(&OwnDir::Tmp, root.file_name().as_str())]);
}

// ---------------------------------------------------------------------------
// The marker and key files
// ---------------------------------------------------------------------------

#[test]
fn a_second_create_is_exists_and_leaves_the_first_file_as_it_was() {
    for name in [ObjName::Marker, ObjName::Slot(id('s'))] {
        let (provider, sink) = fresh();
        let published = sink.create_exclusive(&name, b"first").unwrap();
        assert_eq!(published, Published { via: Capability::Plain, flushed: false });
        assert_eq!(code(sink.create_exclusive(&name, b"second")), SinkCode::Exists);
        assert_eq!(provider.bytes_of(&rel(&name)).unwrap(), b"first");
        assert_eq!(provider.names(&name.dir().components().join("/")).iter().filter(|n| n.contains("(1)")).count(), 0);
    }
    let (provider, sink) = with_fold(Fold::Ascii);
    provider.add_file("Risutanium-Sync.json", 1);
    assert_eq!(code(sink.create_exclusive(&ObjName::Marker, b"mine")), SinkCode::Exists);
    assert_eq!(provider.names(""), vec!["Risutanium-Sync.json"]);
}

#[test]
fn a_create_that_cannot_be_proven_is_io_and_leaves_no_torn_file() {
    let key = ObjName::Slot(id('s'));
    let keys = |provider: &FakeProvider| {
        provider.add_dir("keys");
        provider.names("keys")
    };

    let (provider, sink) = fresh();
    keys(&provider);
    let other = format!("{BASE}/{}.bin", rel(&key));
    provider.script("createFile", vec![Injection::new(Fail::ReturnId(other), true)]);
    assert_eq!(code(sink.create_exclusive(&key, b"key")), SinkCode::Io, "another name with no rival");
    assert!(provider.names("keys").is_empty());

    let (provider, sink) = fresh();
    provider.script("createFile", lost(true));
    assert_eq!(code(sink.create_exclusive(&key, b"key")), SinkCode::Io, "a lost reply is never exists");

    let (provider, sink) = fresh();
    provider.refuse_writes(true);
    assert_eq!(code(sink.create_exclusive(&key, b"key")), SinkCode::Io);
    assert!(provider.names("keys").is_empty(), "the failed file is removed");

    let (provider, sink) = fresh();
    provider.refuse_writes(true);
    provider.script("deleteFile", lost(false));
    assert_eq!(code(sink.create_exclusive(&key, b"key")), SinkCode::Io);
    assert_eq!(provider.names("keys"), vec![key.file_name()]);
}

#[test]
fn a_set_up_that_loses_the_race_joins_and_takes_its_key_file_away() {
    let (provider, sink) = fresh();
    let rival = build_marker_at(&id('g'), 7);
    let bytes = rival.clone();
    // The first create is the key file, the second the marker.
    provider.before("createFile", move |provider| {
        provider.before("createFile", move |provider| provider.add_file_bytes(MARKER_FILE, &bytes));
    });
    let reply = init_commit(&sink, &slot('s', None, 1), &id('f'), &id('s')).unwrap();
    assert_eq!(reply.state, "joinExisting");
    assert!(provider.names("keys").is_empty());
    assert_eq!(provider.bytes_of(MARKER_FILE).unwrap(), rival);
}

// ---------------------------------------------------------------------------
// Deletes
// ---------------------------------------------------------------------------

#[test]
fn only_this_devices_temps_and_key_files_can_be_deleted() {
    let (provider, sink) = fresh();
    let own = ObjName::Temp(tag(), id('t'));
    let key = ObjName::Slot(id('s'));
    let refused = [
        pack(),
        ObjName::PackIndex(id('a')),
        ObjName::Root(id('r')),
        ObjName::Marker,
        ObjName::Temp(Tag8::parse(OTHER_TAG).unwrap(), id('t')),
    ];
    for dir in ["keys", "packs", "packs/aa", "snapshots", "tmp"] {
        provider.add_dir(dir);
    }
    for name in refused.iter().chain([&own, &key]) {
        provider.add_file(&rel(name), 4);
    }
    for stray in ["keys/junk", "packs/junk", "packs/aa/junk", "snapshots/junk", "tmp/junk"] {
        provider.add_file(stray, 4);
    }
    let strays = sink.list().unwrap().strays;
    assert_eq!(strays.len(), 5);

    let calls = provider.call_count();
    for name in &refused {
        assert_eq!(code(sink.delete_if_size(name, 4)), SinkCode::Io, "{name:?}");
    }
    for stray in &strays {
        assert_eq!(code(sink.delete_stray_if_size(stray, 4)), SinkCode::Io, "{stray:?}");
    }
    for name in refused.iter().chain([&own, &key]) {
        assert_eq!(code(sink.set_aside(name, 4)), SinkCode::Io, "{name:?}");
    }
    assert_eq!(provider.call_count(), calls, "a refusal asks the provider nothing");

    assert_eq!(sink.delete_if_size(&own, 4), Ok(Deleted::Deleted));
    assert_eq!(sink.delete_if_size(&key, 4), Ok(Deleted::Deleted));
    assert!(!provider.has(&rel(&own)) && !provider.has(&rel(&key)));
    assert!(refused.iter().all(|name| provider.has(&rel(name))));
}

#[test]
fn an_accepted_delete_needs_a_known_equal_size_and_absence_needs_proof() {
    let key = ObjName::Slot(id('s'));
    let (provider, sink) = fresh();
    assert_eq!(sink.delete_if_size(&key, 5), Ok(Deleted::Absent), "no keys folder");
    provider.add_dir("keys");
    assert_eq!(sink.delete_if_size(&key, 5), Ok(Deleted::Absent));
    provider.set_root(RootRow::Missing);
    assert_eq!(code(sink.delete_if_size(&key, 5)), SinkCode::Io, "the root does not answer");
    provider.set_root(RootRow::Dir);

    provider.add_file(&rel(&key), 5);
    assert_eq!(sink.delete_if_size(&key, 4), Ok(Deleted::SizeChanged));
    provider.list_as_empty("keys");
    assert_eq!(code(sink.delete_if_size(&key, 5)), SinkCode::Io, "not listed, yet there");
    assert!(provider.has(&rel(&key)));

    let (provider, sink) = fresh();
    provider.add_dir("keys");
    provider.add_file(&rel(&key), 0);
    provider.without_size(&rel(&key));
    assert_eq!(code(sink.delete_if_size(&key, 0)), SinkCode::Io);
    assert!(provider.has(&rel(&key)));

    let (provider, sink) = fresh();
    provider.add_dir("keys");
    provider.add_file(&rel(&key), 5);
    provider.script("deleteFile", lost(true));
    assert_eq!(code(sink.delete_if_size(&key, 5)), SinkCode::Io);
}

#[test]
fn a_prune_after_a_new_key_file_removes_the_old_one_only() {
    let (provider, sink) = fresh();
    init_commit(&sink, &slot('a', None, 1), &id('f'), &id('a')).unwrap();
    slot_publish(&sink, &slot('b', Some('a'), 2)).unwrap();
    let foreign = TestSlot { folder: id('g'), id: id('c'), replaces: None, created: 0 }.bytes();
    let foreign_name = ObjName::Slot(id('c'));
    provider.add_file_bytes(&rel(&foreign_name), &foreign);
    let reply = slots_prune(&sink, &id('b')).unwrap();
    assert_eq!(reply.deleted, vec![id('a').as_str().to_owned()]);
    assert!(reply.size_changed.is_empty());
    let mut left = vec![ObjName::Slot(id('b')).file_name(), foreign_name.file_name()];
    left.sort();
    assert_eq!(provider.names("keys"), left);
}

#[test]
fn errors_carry_only_a_code() {
    let (provider, sink) = fresh();
    provider.grant_gone();
    let error = sink.list().unwrap_err();
    assert!(is_code_text(&format!("{error}")) && is_code_text(&format!("{error:?}")));
}

// ---------------------------------------------------------------------------
// What a phone's publish and delete must not get wrong
// ---------------------------------------------------------------------------

#[test]
fn a_rival_of_the_same_length_after_a_lost_move_reply_is_io_and_both_files_stay() {
    let (provider, sink) = fresh();
    let target = rel(&pack());
    provider.before("move", move |provider| provider.add_file_bytes(&target, b"riva"));
    provider.script("move", lost(false));
    assert_eq!(code(put(&sink, &pack(), b"mine")), SinkCode::Io);
    assert_eq!(provider.bytes_of(&rel(&pack())).unwrap(), b"riva");
    assert_eq!(provider.bytes_of(&format!("tmp/{}", pack().file_name())).unwrap(), b"mine");
    assert_eq!(provider.count("deleteFile"), 0);
}

#[test]
fn a_half_written_file_that_this_call_made_is_removed_with_its_bytes() {
    for name in [ObjName::Marker, ObjName::Slot(id('s'))] {
        let (provider, sink) = fresh();
        provider.refuse_writes(true);
        let at = rel(&name);
        // Bytes are in the file when the write fails.
        let written = at.clone();
        provider.before("openWrite", move |provider| provider.add_file_bytes(&written, b"half"));
        let size_at_delete = Arc::new(Mutex::new(None));
        let (seen, looked) = (Arc::clone(&size_at_delete), at.clone());
        provider.before("deleteFile", move |provider| *seen.lock().unwrap() = provider.size(&looked));
        assert_eq!(code(sink.create_exclusive(&name, b"whole")), SinkCode::Io);
        assert!(!provider.has(&at), "the half-written file is gone: {at}");
        assert_eq!(*size_at_delete.lock().unwrap(), Some(4), "it held bytes when it was removed");
    }
}

/// A file that takes no flush on this host.
fn unflushable(scratch: &Scratch) -> SafWriteFile {
    #[cfg(unix)]
    let file = {
        let _ = scratch;
        fs::OpenOptions::new().write(true).open("/dev/null").unwrap()
    };
    #[cfg(not(unix))]
    let file = {
        let at = scratch.path().join("read-only");
        fs::write(&at, b"").unwrap();
        fs::File::open(&at).unwrap()
    };
    SafWriteFile::from_file(file, WriteMode::InPlace)
}

#[test]
fn the_flush_comes_before_the_move_of_a_publish() {
    let scratch = Scratch::new();
    assert!(unflushable(&scratch).sync().is_err(), "the fixture must refuse a flush");
    let (provider, sink) = fresh();
    let mut temp = sink.create_temp().unwrap();
    sink.append(&mut temp, b"bytes").unwrap();
    temp.file = unflushable(&scratch);
    let published = sink.sync_all(temp).and_then(|synced| sink.publish(synced, &pack()));
    assert_eq!(published.map(drop), Err(SinkError(SinkCode::Io)));
    assert_eq!((provider.count("rename"), provider.count("move")), (0, 0));
    assert!(provider.names("packs/aa").is_empty());
}

#[test]
fn only_the_slots_reply_of_a_phone_folder_says_that_it_keeps_old_key_files() {
    let (_provider, phone) = fresh();
    init_commit(&phone, &slot('s', None, 1), &id('f'), &id('s')).unwrap();
    let reply = serde_json::to_value(slots_list(&phone).unwrap()).unwrap();
    assert_eq!(reply.get("keepsOldSlots"), Some(&serde_json::Value::Bool(true)), "{reply}");

    let scratch = Scratch::new();
    let desktop = DesktopSink::open(&fs::canonicalize(scratch.path()).unwrap(), tag()).unwrap();
    init_commit(&desktop, &slot('s', None, 1), &id('f'), &id('s')).unwrap();
    let reply = serde_json::to_value(slots_list(&desktop).unwrap()).unwrap();
    assert!(reply.get("keepsOldSlots").is_none(), "{reply}");
}
