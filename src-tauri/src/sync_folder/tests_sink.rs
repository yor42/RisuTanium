//! Rows of the sink: S1-NAMES, S1-PUB-*, S1-SYNCDIR, S1-FLUSH, S1-RETRY, S1-RANGE,
//! S1-ROLLBACK, S1-LIST, S1-FREE and the sink half of S1-PATH.
//! `cargo test --lib sync_folder::tests_sink` selects them. Real-fs rows use a scratch
//! directory; the seam rows wrap the real OS calls in `TestOs`, which logs, injects
//! the error shapes the real OS produces and never sleeps unless asked.

use std::collections::{BTreeSet, VecDeque};
use std::ffi::OsString;
use std::fs::{self, File};
use std::io;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use super::sink::{
    classify, is_component, put_file, Capability, Deleted, EntryKind, Id26, Listing, ObjName, OwnDir, RawEntry,
    SetAside, Shard2, SinkCode, SinkError, SyncSink, Tag8, READ_RANGE_CAP, SET_ASIDE_DIR,
};
use super::sink_desktop::{DesktopSink, OsMeta, RealSinkOs, SinkOs};
use super::test_util::{is_code_text, Scratch};
use crate::folder_fs::{marked, OsMark};

const ID_A: &str = "0123456789abcdefghijklmnop";
const ID_B: &str = "abcdefghijklmnop0123456789";
const ID_B2: &str = "ab0123456789abcdefghijklmn";
const ID_C: &str = "cdefghijklmnop0123456789ab";
const TAG: &str = "0123abcd";

fn id(text: &str) -> Id26 {
    Id26::parse(text).expect("a valid id")
}

fn tag() -> Tag8 {
    Tag8::parse(TAG).expect("a valid tag")
}

/// A canonical, existing root inside the scratch directory.
fn make_root(scratch: &Scratch) -> PathBuf {
    let path = scratch.path().join("sink");
    fs::create_dir_all(&path).unwrap();
    fs::canonicalize(&path).unwrap()
}

fn pack_path(root: &Path, id_text: &str) -> PathBuf {
    root.join("packs").join(&id_text[..2]).join(format!("{id_text}.rtp"))
}

fn tmp_files(root: &Path) -> Vec<PathBuf> {
    match fs::read_dir(root.join("tmp")) {
        Ok(entries) => entries.map(|e| e.unwrap().path()).collect(),
        Err(_) => Vec::new(),
    }
}

struct Inner {
    root: PathBuf,
    real_sleep: AtomicBool,
    log: Mutex<Vec<String>>,
    sleeps: Mutex<Vec<u64>>,
    noreplace_faults: Mutex<VecDeque<io::Error>>,
    noreplace_always: Mutex<Option<fn() -> io::Error>>,
    link_always: Mutex<Option<fn() -> io::Error>>,
    remove_faults: Mutex<VecDeque<io::Error>>,
    sync_dir_fails: AtomicBool,
    write_cut: Mutex<Option<usize>>,
    /// A file delivered at this path the moment the link attempt starts, once.
    plant_on_link: Mutex<Option<(PathBuf, Vec<u8>)>>,
}

/// The real OS calls with a log of the mutating and flush calls, injectable faults and
/// recorded sleeps. Cloning shares the state, so a test keeps a handle after the sink
/// takes one.
#[derive(Clone)]
struct TestOs(Arc<Inner>);

impl TestOs {
    fn new(root: &Path) -> TestOs {
        TestOs(Arc::new(Inner {
            root: root.to_path_buf(),
            real_sleep: AtomicBool::new(false),
            log: Mutex::new(Vec::new()),
            sleeps: Mutex::new(Vec::new()),
            noreplace_faults: Mutex::new(VecDeque::new()),
            noreplace_always: Mutex::new(None),
            link_always: Mutex::new(None),
            remove_faults: Mutex::new(VecDeque::new()),
            sync_dir_fails: AtomicBool::new(false),
            write_cut: Mutex::new(None),
            plant_on_link: Mutex::new(None),
        }))
    }

    fn rel(&self, path: &Path) -> String {
        match path.strip_prefix(&self.0.root) {
            Ok(rest) if rest.as_os_str().is_empty() => "root".to_owned(),
            Ok(rest) => rest.components().map(|c| c.as_os_str().to_string_lossy().into_owned()).collect::<Vec<_>>().join("/"),
            Err(_) => "outside".to_owned(),
        }
    }

    fn note(&self, line: String) {
        self.0.log.lock().unwrap().push(line);
    }

    /// The log with the random temp name replaced.
    fn log(&self) -> Vec<String> {
        let prefix = format!("create_new tmp/{TAG}-");
        self.0
            .log
            .lock()
            .unwrap()
            .iter()
            .map(|line| {
                if line.starts_with(&prefix) && line.ends_with(".part") {
                    "create_new tmp/<tag>-*.part".to_owned()
                } else {
                    line.clone()
                }
            })
            .collect()
    }

    fn clear_log(&self) {
        self.0.log.lock().unwrap().clear();
    }

    fn sleeps(&self) -> Vec<u64> {
        self.0.sleeps.lock().unwrap().clone()
    }

    fn sink(&self, root: &Path) -> DesktopSink<TestOs> {
        DesktopSink::with_os(root, tag(), self.clone()).expect("the sink opens")
    }
}

impl SinkOs for TestOs {
    type File = File;

    fn lstat(&self, path: &Path) -> io::Result<OsMeta> {
        RealSinkOs.lstat(path)
    }

    fn list(&self, dir: &Path) -> io::Result<Vec<(OsString, OsMeta)>> {
        RealSinkOs.list(dir)
    }

    fn mkdir(&self, path: &Path) -> io::Result<()> {
        self.note(format!("mkdir {}", self.rel(path)));
        RealSinkOs.mkdir(path)
    }

    fn create_new(&self, path: &Path) -> io::Result<File> {
        self.note(format!("create_new {}", self.rel(path)));
        RealSinkOs.create_new(path)
    }

    fn write_all(&self, file: &mut File, bytes: &[u8]) -> io::Result<()> {
        self.note("write".to_owned());
        let cut = self.0.write_cut.lock().unwrap().take();
        match cut {
            Some(n) => {
                RealSinkOs.write_all(file, &bytes[..n.min(bytes.len())])?;
                Err(io::Error::new(io::ErrorKind::Other, "cut"))
            }
            None => RealSinkOs.write_all(file, bytes),
        }
    }

    fn set_len_and_seek(&self, file: &mut File, len: u64) -> io::Result<()> {
        self.note("set_len".to_owned());
        RealSinkOs.set_len_and_seek(file, len)
    }

    fn sync_file(&self, file: &mut File) -> io::Result<()> {
        self.note("sync_file".to_owned());
        RealSinkOs.sync_file(file)
    }

    fn open_read(&self, path: &Path) -> io::Result<File> {
        self.note(format!("open_read {}", self.rel(path)));
        RealSinkOs.open_read(path)
    }

    fn read_exact_at(&self, file: &File, off: u64, buf: &mut [u8]) -> io::Result<()> {
        RealSinkOs.read_exact_at(file, off, buf)
    }

    fn rename_noreplace(&self, from: &Path, to: &Path) -> io::Result<()> {
        self.note("rename_noreplace".to_owned());
        if let Some(e) = self.0.noreplace_faults.lock().unwrap().pop_front() {
            return Err(e);
        }
        if let Some(make) = *self.0.noreplace_always.lock().unwrap() {
            return Err(make());
        }
        RealSinkOs.rename_noreplace(from, to)
    }

    fn hard_link(&self, from: &Path, to: &Path) -> io::Result<()> {
        self.note("hard_link".to_owned());
        if let Some((path, bytes)) = self.0.plant_on_link.lock().unwrap().take() {
            fs::write(path, bytes).unwrap();
        }
        if let Some(make) = *self.0.link_always.lock().unwrap() {
            return Err(make());
        }
        RealSinkOs.hard_link(from, to)
    }

    fn rename_plain(&self, from: &Path, to: &Path) -> io::Result<()> {
        self.note("rename_plain".to_owned());
        RealSinkOs.rename_plain(from, to)
    }

    fn remove_file(&self, dir: &Path, name: &std::ffi::OsStr) -> io::Result<()> {
        self.note(format!("remove_file {}", self.rel(&dir.join(name))));
        if let Some(e) = self.0.remove_faults.lock().unwrap().pop_front() {
            return Err(e);
        }
        RealSinkOs.remove_file(dir, name)
    }

    fn sync_dir(&self, dir: &Path) -> io::Result<()> {
        self.note(format!("sync_dir {}", self.rel(dir)));
        if self.0.sync_dir_fails.load(Ordering::Relaxed) {
            return Err(io::Error::new(io::ErrorKind::Other, "eio"));
        }
        RealSinkOs.sync_dir(dir)
    }

    fn free_bytes(&self, path: &Path) -> Option<u64> {
        RealSinkOs.free_bytes(path)
    }

    fn sleep_ms(&self, ms: u64) {
        self.0.sleeps.lock().unwrap().push(ms);
        if self.0.real_sleep.load(Ordering::Relaxed) {
            std::thread::sleep(std::time::Duration::from_millis(ms));
        }
    }
}

fn entry(name: &str, kind: EntryKind, size: u64) -> RawEntry {
    RawEntry { name: OsString::from(name), kind, size }
}

// ---------------------------------------------------------------- S1-NAMES

fn with_char(valid: &str, at: usize, bad: &str) -> String {
    format!("{}{}{}", &valid[..at], bad, &valid[at + 1..])
}

#[test]
fn s1_names_reject_everything_outside_the_alphabet_and_the_length() {
    // Each bad-character case keeps the valid length and carries one bad character.
    for bad in ["A", "w", "z", ".", "/", "\\", ":", "\0", "-", " "] {
        let text = with_char(ID_A, 13, bad);
        assert_eq!(text.len(), 26);
        assert!(Id26::parse(&text).is_none(), "{text:?}");
        let text = with_char(TAG, 4, bad);
        assert_eq!(text.len(), 8);
        assert!(Tag8::parse(&text).is_none(), "{text:?}");
    }
    let dots = format!("{}..{}", &ID_A[..13], &ID_A[15..]);
    assert_eq!(dots.len(), 26);
    assert!(Id26::parse(&dots).is_none());
    let dots = format!("{}..{}", &TAG[..3], &TAG[5..]);
    assert_eq!(dots.len(), 8);
    assert!(Tag8::parse(&dots).is_none());

    // Non-ASCII, in the two shapes that reach the valid length by characters and by bytes.
    let by_chars = format!("{}\u{e9}", &ID_A[..25]);
    assert_eq!(by_chars.chars().count(), 26);
    let by_bytes = format!("{}\u{e9}", &ID_A[..24]);
    assert_eq!(by_bytes.len(), 26);
    assert!(Id26::parse(&by_chars).is_none() && Id26::parse(&by_bytes).is_none());
    assert!(Tag8::parse(&format!("{}\u{e9}", &TAG[..6])).is_none());

    // Length cases stand apart.
    let (long_id, long_tag) = (format!("{ID_A}0"), format!("{TAG}0"));
    for text in ["", &ID_A[..25], long_id.as_str()] {
        assert!(Id26::parse(text).is_none(), "{text:?}");
    }
    for text in ["", &TAG[..7], long_tag.as_str()] {
        assert!(Tag8::parse(text).is_none(), "{text:?}");
    }
    assert!(Id26::parse(ID_A).is_some() && Tag8::parse(TAG).is_some());
    assert!(Shard2::parse("ab").is_some());
    for text in ["", "a", "abc", "zz", "a.", "A0"] {
        assert!(Shard2::parse(text).is_none(), "{text:?}");
    }
    assert!(Id26::random().unwrap().as_str().len() == 26 && Tag8::random().unwrap().as_str().len() == 8);
}

#[test]
fn s1_names_object_components_are_relative_validated_and_sharded() {
    let tag = tag();
    let cases = [
        (ObjName::Marker, vec!["risutanium-sync.json".to_owned()]),
        (ObjName::Slot(id(ID_A)), vec!["keys".to_owned(), format!("{ID_A}.rtk")]),
        (ObjName::Pack(id(ID_B)), vec!["packs".to_owned(), "ab".to_owned(), format!("{ID_B}.rtp")]),
        (ObjName::PackIndex(id(ID_B)), vec!["packs".to_owned(), "ab".to_owned(), format!("{ID_B}.rti")]),
        (ObjName::Root(id(ID_A)), vec!["snapshots".to_owned(), format!("{ID_A}.rts")]),
        (ObjName::Temp(tag.clone(), id(ID_C)), vec!["tmp".to_owned(), format!("{TAG}-{ID_C}.part")]),
    ];
    for (name, want) in cases {
        let got = name.components();
        assert_eq!(got, want);
        assert!(got.len() <= 3 && got.iter().all(|c| is_component(c)), "{got:?}");
    }
    assert_eq!(id(ID_B).shard().as_str(), "ab");
    assert_eq!(OwnDir::Shard(id(ID_B).shard()).components(), vec!["packs".to_owned(), "ab".to_owned()]);
    assert!(OwnDir::Root.components().is_empty());

    for bad in ["", ".", "..", "a/b", "a\\b", "c:", "a:b", "a\0b", "A", "ab c", "e\u{301}"] {
        assert!(!is_component(bad), "{bad:?}");
    }
    for good in ["keys", "risutanium-sync.json", "a.b-c", "0123abcd"] {
        assert!(is_component(good), "{good:?}");
    }
}

// ---------------------------------------------------------------- publish

#[cfg(unix)]
#[test]
fn s1_pub_lx_an_existing_target_is_never_replaced_on_the_real_fs() {
    let scratch = Scratch::new();
    let root = make_root(&scratch);
    let sink = DesktopSink::open(&root, tag()).unwrap();
    let name = ObjName::Pack(id(ID_B));

    let first = put_file(&sink, &name, &[b"first"]).unwrap();
    assert!(first.via >= Capability::Link);
    #[cfg(target_os = "linux")]
    assert_eq!(first.via, Capability::NoReplace);

    let err = put_file(&sink, &name, &[b"second"]).unwrap_err();
    assert_eq!(err.code(), SinkCode::Exists);
    assert_eq!(fs::read(pack_path(&root, ID_B)).unwrap(), b"first");
    // The refused temp stays where it was written, with its bytes.
    let temps = tmp_files(&root);
    assert_eq!(temps.len(), 1);
    assert_eq!(fs::read(&temps[0]).unwrap(), b"second");
}

#[cfg(windows)]
#[test]
fn s1_pub_win_an_existing_target_is_never_replaced_on_the_real_fs() {
    let scratch = Scratch::new();
    let root = make_root(&scratch);
    let sink = DesktopSink::open(&root, tag()).unwrap();
    let name = ObjName::Pack(id(ID_B));

    let first = put_file(&sink, &name, &[b"first"]).unwrap();
    assert_eq!(first.via, Capability::NoReplace);
    assert_eq!(sink.capability(), Capability::NoReplace);

    let err = put_file(&sink, &name, &[b"second"]).unwrap_err();
    assert_eq!(err.code(), SinkCode::Exists);
    assert_eq!(fs::read(pack_path(&root, ID_B)).unwrap(), b"first");
    assert_eq!(sink.capability(), Capability::NoReplace, "a refusal is not a downgrade");
}

fn unsupported() -> io::Error {
    marked(OsMark::NoReplaceUnsupported)
}

fn link_refused() -> io::Error {
    io::Error::new(io::ErrorKind::Unsupported, "no hard link here")
}

#[test]
fn s1_pub_fb_a_volume_without_no_replace_falls_back_and_declares_it() {
    let scratch = Scratch::new();
    let root = make_root(&scratch);
    let os = TestOs::new(&root);
    *os.0.noreplace_always.lock().unwrap() = Some(unsupported);
    let sink = os.sink(&root);
    let name = ObjName::Pack(id(ID_B));

    // (a) A fresh publish links, removes the temp and declares Link.
    let first = put_file(&sink, &name, &[b"first"]).unwrap();
    assert_eq!(first.via, Capability::Link);
    assert_eq!(sink.capability(), Capability::Link);
    assert_eq!(fs::read(pack_path(&root, ID_B)).unwrap(), b"first");
    assert!(tmp_files(&root).is_empty(), "the linked temp is removed");

    // (b) An existing target is refused and unchanged.
    let err = put_file(&sink, &name, &[b"second"]).unwrap_err();
    assert_eq!(err.code(), SinkCode::Exists);
    assert_eq!(fs::read(pack_path(&root, ID_B)).unwrap(), b"first");

    // (c) With the link refused too, the publish is plain and still never replaces.
    let scratch = Scratch::new();
    let root = make_root(&scratch);
    let os = TestOs::new(&root);
    *os.0.noreplace_always.lock().unwrap() = Some(unsupported);
    *os.0.link_always.lock().unwrap() = Some(link_refused);
    let sink = os.sink(&root);
    let plain = put_file(&sink, &name, &[b"first"]).unwrap();
    assert_eq!(plain.via, Capability::Plain);
    assert_eq!(sink.capability(), Capability::Plain);
    assert_eq!(fs::read(pack_path(&root, ID_B)).unwrap(), b"first");
    let err = put_file(&sink, &name, &[b"second"]).unwrap_err();
    assert_eq!(err.code(), SinkCode::Exists);
    assert_eq!(fs::read(pack_path(&root, ID_B)).unwrap(), b"first");
    assert_eq!(sink.capability(), Capability::Plain, "the capability only moves down");
}

// ---------------------------------------------------------------- S1-SYNCDIR, S1-FLUSH

#[test]
fn s1_syncdir_a_put_file_flushes_in_the_planned_order() {
    let scratch = Scratch::new();
    let root = make_root(&scratch);
    let os = TestOs::new(&root);
    let sink = os.sink(&root);

    let published = put_file(&sink, &ObjName::Pack(id(ID_B)), &[b"bytes"]).unwrap();
    assert!(published.flushed);
    let want: Vec<String> = [
        "mkdir tmp",
        "sync_dir root",
        "create_new tmp/<tag>-*.part",
        "write",
        "sync_file",
        "mkdir packs",
        "sync_dir root",
        "mkdir packs/ab",
        "sync_dir packs",
        "rename_noreplace",
        "sync_dir packs/ab",
    ]
    .iter()
    .map(|line| (*line).to_owned())
    .collect();
    assert_eq!(os.log(), want);

    // The same shard again makes no directory.
    os.clear_log();
    put_file(&sink, &ObjName::Pack(id(ID_B2)), &[b"more"]).unwrap();
    let log = os.log();
    assert!(log.iter().all(|line| !line.starts_with("mkdir")), "{log:?}");
    assert_eq!(log.last().map(String::as_str), Some("sync_dir packs/ab"));

    // The real flush works on every own directory.
    for dir in [OwnDir::Root, OwnDir::Keys, OwnDir::Packs, OwnDir::Shard(id(ID_B).shard()), OwnDir::Snapshots, OwnDir::Tmp] {
        fs::create_dir_all(dir.components().iter().fold(root.clone(), |p, c| p.join(c))).unwrap();
        let real = DesktopSink::open(&root, tag()).unwrap();
        assert!(real.sync_dir(&dir).is_ok(), "{dir:?}");
    }
}

#[test]
fn s1_flush_a_failing_directory_flush_never_fails_a_publish() {
    let scratch = Scratch::new();
    let root = make_root(&scratch);
    let os = TestOs::new(&root);
    os.0.sync_dir_fails.store(true, Ordering::Relaxed);
    let sink = os.sink(&root);

    let published = put_file(&sink, &ObjName::Pack(id(ID_B)), &[b"exact"]).unwrap();
    assert!(!published.flushed);
    assert_eq!(fs::read(pack_path(&root, ID_B)).unwrap(), b"exact");
    assert!(tmp_files(&root).is_empty());
    assert_eq!(sink.sync_dir(&OwnDir::Packs).unwrap_err().code(), SinkCode::Io);

    // Control: with no fault the same call reports a flushed publish.
    let scratch = Scratch::new();
    let root = make_root(&scratch);
    let sink = TestOs::new(&root).sink(&root);
    assert!(put_file(&sink, &ObjName::Pack(id(ID_B)), &[b"exact"]).unwrap().flushed);
}

// ---------------------------------------------------------------- S1-RETRY

fn in_use() -> io::Error {
    marked(OsMark::InUse)
}

#[test]
fn s1_retry_the_in_use_mark_is_retried_on_publish_and_delete() {
    // (a) Two refusals, then success.
    let scratch = Scratch::new();
    let root = make_root(&scratch);
    let os = TestOs::new(&root);
    os.0.noreplace_faults.lock().unwrap().extend([in_use(), in_use()]);
    let sink = os.sink(&root);
    let published = put_file(&sink, &ObjName::Pack(id(ID_B)), &[b"bytes"]).unwrap();
    assert_eq!(published.via, Capability::NoReplace);
    assert_eq!(os.sleeps(), vec![50, 100]);
    assert_eq!(fs::read(pack_path(&root, ID_B)).unwrap(), b"bytes");

    // (b) Five refusals end in io after the whole ladder, and the temp stays.
    let scratch = Scratch::new();
    let root = make_root(&scratch);
    let os = TestOs::new(&root);
    os.0.noreplace_faults.lock().unwrap().extend((0..5).map(|_| in_use()));
    let sink = os.sink(&root);
    let err = put_file(&sink, &ObjName::Pack(id(ID_B)), &[b"bytes"]).unwrap_err();
    assert_eq!(err.code(), SinkCode::Io);
    assert_eq!(os.sleeps(), vec![50, 100, 200, 400]);
    assert_eq!(tmp_files(&root).len(), 1);

    // (c) An existing target is not retried.
    let scratch = Scratch::new();
    let root = make_root(&scratch);
    let os = TestOs::new(&root);
    os.0.noreplace_faults.lock().unwrap().push_back(marked(OsMark::Exists));
    let sink = os.sink(&root);
    let err = put_file(&sink, &ObjName::Pack(id(ID_B)), &[b"bytes"]).unwrap_err();
    assert_eq!(err.code(), SinkCode::Exists);
    assert!(os.sleeps().is_empty());

    // (d) A delete refused once is retried.
    let scratch = Scratch::new();
    let root = make_root(&scratch);
    let os = TestOs::new(&root);
    let sink = os.sink(&root);
    let name = ObjName::Pack(id(ID_B));
    put_file(&sink, &name, &[b"bytes"]).unwrap();
    os.0.remove_faults.lock().unwrap().push_back(in_use());
    assert_eq!(sink.delete_if_size(&name, 5).unwrap(), Deleted::Deleted);
    assert_eq!(os.sleeps(), vec![50]);
    assert!(!pack_path(&root, ID_B).exists());

    // (e) A raw sharing-violation number carries no mark and is not retried.
    let scratch = Scratch::new();
    let root = make_root(&scratch);
    let os = TestOs::new(&root);
    os.0.noreplace_faults.lock().unwrap().push_back(io::Error::from_raw_os_error(32));
    let sink = os.sink(&root);
    let err = put_file(&sink, &ObjName::Pack(id(ID_B)), &[b"bytes"]).unwrap_err();
    assert_eq!(err.code(), SinkCode::Io);
    assert!(os.sleeps().is_empty());
}

#[cfg(windows)]
#[test]
fn s1_retry_win_a_real_holder_without_delete_sharing_is_waited_out() {
    use std::fs::OpenOptions;
    use std::os::windows::fs::OpenOptionsExt;

    // FILE_SHARE_READ | FILE_SHARE_WRITE: no delete sharing, so a rename or a delete is refused.
    const SHARE_READ_WRITE: u32 = 0x1 | 0x2;
    let hold = |path: &Path| OpenOptions::new().read(true).share_mode(SHARE_READ_WRITE).open(path).unwrap();
    let release_later = |holder: File| {
        std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_millis(120));
            drop(holder);
        })
    };

    // (a) A publish of a held temp.
    let scratch = Scratch::new();
    let root = make_root(&scratch);
    let os = TestOs::new(&root);
    os.0.real_sleep.store(true, Ordering::Relaxed);
    let sink = os.sink(&root);
    let mut temp = sink.create_temp().unwrap();
    sink.append(&mut temp, b"held bytes").unwrap();
    let synced = sink.sync_all(temp).unwrap();
    let parts = tmp_files(&root);
    assert_eq!(parts.len(), 1);
    let release = release_later(hold(&parts[0]));
    let published = sink.publish(synced, &ObjName::Pack(id(ID_B))).unwrap();
    release.join().unwrap();
    assert_eq!(published.via, Capability::NoReplace);
    assert!(!os.sleeps().is_empty(), "the publish waited");
    assert_eq!(fs::read(pack_path(&root, ID_B)).unwrap(), b"held bytes");

    // (b) A delete of a held pack.
    let scratch = Scratch::new();
    let root = make_root(&scratch);
    let os = TestOs::new(&root);
    os.0.real_sleep.store(true, Ordering::Relaxed);
    let sink = os.sink(&root);
    let name = ObjName::Pack(id(ID_B));
    put_file(&sink, &name, &[b"held bytes"]).unwrap();
    let release = release_later(hold(&pack_path(&root, ID_B)));
    assert_eq!(sink.delete_if_size(&name, 10).unwrap(), Deleted::Deleted);
    release.join().unwrap();
    assert!(!os.sleeps().is_empty(), "the delete waited");
    assert!(!pack_path(&root, ID_B).exists());
}

// ---------------------------------------------------------------- S1-RANGE

#[test]
fn s1_range_reads_exact_ranges_and_refuses_past_the_end_before_any_open() {
    let scratch = Scratch::new();
    let root = make_root(&scratch);
    let os = TestOs::new(&root);
    let sink = os.sink(&root);
    let a: Vec<u8> = (0..100u8).collect();
    let b: Vec<u8> = (100..150u8).collect();
    let name = ObjName::Pack(id(ID_A));
    put_file(&sink, &name, &[&a, &b]).unwrap();

    assert_eq!(sink.read_range(&name, 0, 100).unwrap(), a);
    assert_eq!(sink.read_range(&name, 100, 50).unwrap(), b);
    assert_eq!(sink.read_range(&name, 149, 1).unwrap(), vec![149u8]);
    assert!(sink.read_range(&name, 150, 0).unwrap().is_empty());

    os.clear_log();
    for (off, len) in [(100, 51), (151, 0), (u64::MAX, 2), (1, u64::MAX)] {
        let err = sink.read_range(&name, off, len).unwrap_err();
        let want = if len > READ_RANGE_CAP { SinkCode::TooLarge } else { SinkCode::PastEof };
        assert_eq!(err.code(), want, "{off} {len}");
    }
    assert!(os.log().iter().all(|line| !line.starts_with("open_read")), "no open for a refused range");

    assert_eq!(sink.read_range(&name, 0, READ_RANGE_CAP + 1).unwrap_err().code(), SinkCode::TooLarge);
    assert_eq!(sink.read_range(&ObjName::Pack(id(ID_B)), 0, 1).unwrap_err().code(), SinkCode::NotFound);
    fs::create_dir_all(pack_path(&root, ID_C)).unwrap();
    assert_eq!(sink.read_range(&ObjName::Pack(id(ID_C)), 0, 1).unwrap_err().code(), SinkCode::NotFile);
}

// ---------------------------------------------------------------- S1-ROLLBACK

#[test]
fn s1_rollback_truncate_leaves_no_hole_and_a_failed_append_is_cleared_by_it() {
    let scratch = Scratch::new();
    let root = make_root(&scratch);
    let os = TestOs::new(&root);
    let sink = os.sink(&root);
    let name = ObjName::Pack(id(ID_B));

    // (a) A, B, back to A, then C: exactly A then C.
    let mut temp = sink.create_temp().unwrap();
    assert_eq!(sink.append(&mut temp, b"AAAA").unwrap(), 0);
    assert_eq!(sink.append(&mut temp, b"BBBBBB").unwrap(), 4);
    sink.truncate(&mut temp, 4).unwrap();
    assert_eq!(sink.append(&mut temp, b"CC").unwrap(), 4);
    // (b) Above the tracked length is refused and changes nothing.
    assert_eq!(sink.truncate(&mut temp, 7).unwrap_err().code(), SinkCode::Io);
    let synced = sink.sync_all(temp).unwrap();
    sink.publish(synced, &name).unwrap();
    assert_eq!(fs::read(pack_path(&root, ID_B)).unwrap(), b"AAAACC");

    // (c) A write that fails after 7 bytes poisons the temp until a truncate.
    let name = ObjName::Pack(id(ID_C));
    let mut temp = sink.create_temp().unwrap();
    sink.append(&mut temp, b"AAAA").unwrap();
    *os.0.write_cut.lock().unwrap() = Some(7);
    assert_eq!(sink.append(&mut temp, b"BBBBBBBBBB").unwrap_err().code(), SinkCode::Io);
    assert_eq!(sink.append(&mut temp, b"x").unwrap_err().code(), SinkCode::Io, "poisoned");
    sink.truncate(&mut temp, 4).unwrap();
    assert_eq!(sink.append(&mut temp, b"CC").unwrap(), 4);
    let synced = sink.sync_all(temp).unwrap();
    sink.publish(synced, &name).unwrap();
    assert_eq!(fs::read(pack_path(&root, ID_C)).unwrap(), b"AAAACC");

    // A poisoned temp cannot be synced.
    let mut temp = sink.create_temp().unwrap();
    sink.append(&mut temp, b"AAAA").unwrap();
    *os.0.write_cut.lock().unwrap() = Some(2);
    assert!(sink.append(&mut temp, b"BBBB").is_err());
    assert_eq!(sink.sync_all(temp).err().map(SinkError::code), Some(SinkCode::Io));
}

// ---------------------------------------------------------------- S1-LIST

fn write(path: &Path, bytes: &[u8]) {
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(path, bytes).unwrap();
}

fn stray_set(listing: &Listing) -> BTreeSet<(String, String)> {
    listing.strays.iter().map(|s| (s.dir.components().join("/"), s.name_lossy.clone())).collect()
}

#[test]
fn s1_list_classifies_the_v1_tree_exactly() {
    let scratch = Scratch::new();
    let root = make_root(&scratch);
    write(&root.join("risutanium-sync.json"), b"marker!");
    write(&root.join("risutanium-sync (1).json"), b"copy");
    write(&root.join(".debris").join("x"), b"x");
    fs::create_dir_all(root.join(".stfolder")).unwrap();
    write(&root.join("Unknown").join("f"), b"f");
    write(&root.join("keys").join(format!("{ID_A}.rtk")), b"key");
    write(&root.join("keys").join(format!("{ID_A} (1).rtk")), b"copy");
    write(&pack_path(&root, ID_B), b"pack5");
    write(&root.join("packs").join("ab").join(format!("{ID_B}.rti")), b"ix");
    write(&root.join("packs").join("ab").join(format!(".syncthing.{ID_B}.rtp.tmp")), b"tmp");
    write(&root.join("packs").join("ab").join(format!("{ID_C}.rtp")), b"wrong");
    fs::create_dir_all(root.join("packs").join("zz")).unwrap();
    write(&root.join("packs").join("ab").join("sub").join("deep"), b"d");
    write(&root.join("snapshots").join(format!("{ID_A}.rts")), b"snap");
    write(&root.join("snapshots").join(format!("{ID_A} (1).rts")), b"copy");
    write(&root.join("tmp").join(format!("{TAG}-{ID_C}.part")), b"partial");

    let sink = DesktopSink::open(&root, tag()).unwrap();
    let listing = sink.list().unwrap();

    assert_eq!(listing.marker, Some(7));
    assert_eq!(listing.marker_copies.iter().map(|c| c.name_lossy.as_str()).collect::<Vec<_>>(), vec!["risutanium-sync (1).json"]);
    let mut want = vec![
        (ObjName::Slot(id(ID_A)), 3),
        (ObjName::Pack(id(ID_B)), 5),
        (ObjName::PackIndex(id(ID_B)), 2),
        (ObjName::Root(id(ID_A)), 4),
        (ObjName::Temp(tag(), id(ID_C)), 7),
    ];
    want.sort();
    assert_eq!(listing.valid, want);
    let want_strays: BTreeSet<(String, String)> = [
        ("keys", format!("{ID_A} (1).rtk")),
        ("packs/ab", format!("{ID_C}.rtp")),
        ("packs/ab", "sub".to_owned()),
        ("packs", "zz".to_owned()),
        ("snapshots", format!("{ID_A} (1).rts")),
    ]
    .into_iter()
    .map(|(dir, name)| (dir.to_owned(), name))
    .collect();
    assert_eq!(stray_set(&listing), want_strays);
    assert!(listing.blocked.is_empty());
    for stray in &listing.strays {
        for hidden in [".debris", ".stfolder", "Unknown", ".syncthing"] {
            assert!(!stray.name_lossy.contains(hidden), "{hidden} is never a stray");
        }
    }

    // A stray goes by its exact size and only itself.
    let copy = listing.strays.iter().find(|s| s.name_lossy == format!("{ID_A} (1).rtk")).unwrap().clone();
    assert_eq!(copy.size, 4);
    assert_eq!(sink.delete_stray_if_size(&copy, 99).unwrap(), Deleted::SizeChanged);
    assert_eq!(sink.delete_stray_if_size(&copy, 4).unwrap(), Deleted::Deleted);
    assert_eq!(sink.delete_stray_if_size(&copy, 4).unwrap(), Deleted::Absent);
    assert!(!root.join("keys").join(format!("{ID_A} (1).rtk")).exists());
    assert!(root.join("keys").join(format!("{ID_A}.rtk")).exists());
    assert_eq!(stray_set(&sink.list().unwrap()).len(), want_strays.len() - 1);

    // A valid name deletes by size too; a directory is not a file.
    assert_eq!(sink.delete_if_size(&ObjName::Slot(id(ID_A)), 4).unwrap(), Deleted::SizeChanged);
    assert_eq!(sink.delete_if_size(&ObjName::Slot(id(ID_A)), 3).unwrap(), Deleted::Deleted);
    let zz = listing.strays.iter().find(|s| s.name_lossy == "zz").unwrap();
    assert_eq!(sink.delete_stray_if_size(zz, 0).unwrap_err().code(), SinkCode::NotFile);
}

#[cfg(unix)]
fn odd_name() -> OsString {
    use std::os::unix::ffi::OsStringExt;
    OsString::from_vec(vec![b'a', 0xff, b'.', b'r', b't', b'k'])
}

#[cfg(windows)]
fn odd_name() -> OsString {
    use std::os::windows::ffi::OsStringExt;
    OsString::from_wide(&[0x61, 0xd800, 0x2e])
}

#[test]
fn s1_list_pure_classes_links_odd_names_and_blocked_directories() {
    // A link of a valid name is a stray, not a valid object.
    let top = [entry("keys", EntryKind::Dir, 0)];
    let dirs = [(OwnDir::Keys, vec![entry(&format!("{ID_A}.rtk"), EntryKind::Link, 0), entry(&format!("{ID_B}.rtk"), EntryKind::File, 9)])];
    let listing = classify(&top, &dirs);
    assert_eq!(listing.valid, vec![(ObjName::Slot(id(ID_B)), 9)]);
    assert_eq!(listing.strays.len(), 1);
    assert_eq!(listing.strays[0].kind, EntryKind::Link);

    // A non-UTF-8 name is a stray that keeps its raw name for deletion.
    let odd = odd_name();
    assert!(odd.to_str().is_none());
    let dirs = [(OwnDir::Keys, vec![RawEntry { name: odd.clone(), kind: EntryKind::File, size: 1 }])];
    let listing = classify(&top, &dirs);
    assert!(listing.valid.is_empty());
    assert_eq!(listing.strays.len(), 1);
    assert_eq!(listing.strays[0].name, odd);
    assert!(listing.strays[0].name_lossy.contains('\u{fffd}'));

    // A non-UTF-8 top-level name is neither a stray nor anything else.
    let listing = classify(&[RawEntry { name: odd, kind: EntryKind::Dir, size: 0 }], &[]);
    assert!(listing.strays.is_empty() && listing.valid.is_empty() && listing.blocked.is_empty());

    // Own names that are not directories are blocked, their contents never read.
    let top = [entry("keys", EntryKind::File, 1), entry("packs", EntryKind::Link, 0), entry("tmp", EntryKind::Dir, 0)];
    let dirs = [(OwnDir::Keys, vec![entry(&format!("{ID_A}.rtk"), EntryKind::File, 3)])];
    let listing = classify(&top, &dirs);
    assert_eq!(listing.blocked, vec![OwnDir::Keys, OwnDir::Packs]);
    assert!(listing.valid.is_empty() && listing.strays.is_empty());

    // The marker is a file; a directory of that name is not the marker.
    let top = [entry("risutanium-sync.json", EntryKind::Dir, 0)];
    let listing = classify(&top, &[]);
    assert_eq!(listing.marker, None);
    assert_eq!(listing.marker_copies.len(), 1);
}

// ---------------------------------------------------------------- S1-FREE, S1-PATH

#[test]
fn s1_free_bytes_of_the_scratch_filesystem_is_positive() {
    let scratch = Scratch::new();
    let root = make_root(&scratch);
    let sink = DesktopSink::open(&root, tag()).unwrap();
    assert!(sink.free_bytes().is_some_and(|n| n > 0));
}

#[test]
fn s1_open_refuses_a_root_that_is_not_canonical_or_not_a_directory() {
    let scratch = Scratch::new();
    let root = make_root(&scratch);
    // Built as one string: joining ".." onto a verbatim path would normalise it away.
    let sep = std::path::MAIN_SEPARATOR;
    let dotted = PathBuf::from(format!("{}{sep}..{sep}sink", root.display()));
    assert_eq!(DesktopSink::open(&dotted, tag()).err().map(SinkError::code), Some(SinkCode::RootMissing));
    assert_eq!(DesktopSink::open(&root.join("absent"), tag()).err().map(SinkError::code), Some(SinkCode::RootMissing));
    let file = root.join("file");
    fs::write(&file, b"x").unwrap();
    let file = fs::canonicalize(&file).unwrap();
    assert_eq!(DesktopSink::open(&file, tag()).err().map(SinkError::code), Some(SinkCode::RootMissing));

    // An own name that is a file blocks the directory.
    fs::write(root.join("tmp"), b"x").unwrap();
    let sink = DesktopSink::open(&root, tag()).unwrap();
    assert_eq!(sink.create_temp().err().map(SinkError::code), Some(SinkCode::BlockedDir));
    assert!(!format!("{sink:?}").contains(root.to_str().unwrap()));
}

#[test]
fn s1_path_sink_errors_carry_only_a_code_never_a_path() {
    let scratch = Scratch::new();
    let top = scratch.path().join("zq-anc-7f");
    let root = top.join("yq-mid-3c");
    fs::create_dir_all(&root).unwrap();
    let root = fs::canonicalize(&root).unwrap();
    let sink = DesktopSink::open(&root, tag()).unwrap();

    let mut errors: Vec<SinkError> = Vec::new();
    errors.push(sink.read_range(&ObjName::Pack(id(ID_B)), 0, 1).unwrap_err());
    put_file(&sink, &ObjName::Pack(id(ID_A)), &[b"abc"]).unwrap();
    errors.push(sink.read_range(&ObjName::Pack(id(ID_A)), 0, 10).unwrap_err());
    errors.push(put_file(&sink, &ObjName::Pack(id(ID_A)), &[b"abc"]).unwrap_err());
    fs::create_dir_all(pack_path(&root, ID_C)).unwrap();
    errors.push(sink.read_range(&ObjName::Pack(id(ID_C)), 0, 1).unwrap_err());
    // A forced io whose OS text names the root.
    let os = TestOs::new(&root);
    os.0.noreplace_faults.lock().unwrap().push_back(io::Error::new(io::ErrorKind::Other, format!("failed at {}", root.display())));
    errors.push(put_file(&os.sink(&root), &ObjName::Pack(id(ID_B)), &[b"x"]).unwrap_err());
    errors.push(SinkError::from(io::Error::new(io::ErrorKind::PermissionDenied, format!("{} denied", top.display()))));
    errors.extend(SinkCode::ALL.map(SinkError));

    let wanted = [SinkCode::NotFound, SinkCode::PastEof, SinkCode::Exists, SinkCode::NotFile, SinkCode::Io];
    assert_eq!(errors.iter().take(5).map(|e| e.code()).collect::<Vec<_>>(), wanted);
    for error in &errors {
        for text in [error.to_string(), format!("{error:?}")] {
            assert!(is_code_text(&text), "{text:?} is not a bare code");
            for needle in ["zq-anc-7f", "yq-mid-3c", root.to_str().unwrap()] {
                assert!(!text.contains(needle), "{text:?} carries {needle:?}");
            }
        }
    }
}

// ---------------------------------------------------------------- S2-MARKER: create_exclusive

fn marker_path(root: &Path) -> PathBuf {
    root.join("risutanium-sync.json")
}

#[test]
fn s2_marker_create_exclusive_publishes_once_on_the_real_fs_and_never_replaces() {
    let scratch = Scratch::new();
    let root = make_root(&scratch);
    let sink = DesktopSink::open(&root, tag()).unwrap();
    let first = sink.create_exclusive(&ObjName::Marker, b"first").unwrap();
    assert_eq!(first.via, Capability::NoReplace);
    assert_eq!(fs::read(marker_path(&root)).unwrap(), b"first");
    let err = sink.create_exclusive(&ObjName::Marker, b"second").unwrap_err();
    assert_eq!(err.code(), SinkCode::Exists);
    assert_eq!(fs::read(marker_path(&root)).unwrap(), b"first", "the existing file is unchanged");
    assert!(tmp_files(&root).is_empty(), "a refused create leaves no temp");
}

#[test]
fn s2_marker_create_exclusive_without_no_replace_or_link_creates_the_target_itself() {
    let scratch = Scratch::new();
    let root = make_root(&scratch);
    let os = TestOs::new(&root);
    *os.0.noreplace_always.lock().unwrap() = Some(unsupported);
    *os.0.link_always.lock().unwrap() = Some(link_refused);
    let sink = os.sink(&root);
    // The target appears after the link attempt and before the create: the create loses.
    *os.0.plant_on_link.lock().unwrap() = Some((marker_path(&root), b"theirs".to_vec()));
    let err = sink.create_exclusive(&ObjName::Marker, b"mine").unwrap_err();
    assert_eq!(err.code(), SinkCode::Exists);
    assert_eq!(fs::read(marker_path(&root)).unwrap(), b"theirs", "the original is unchanged");
    let log = os.log();
    assert!(log.iter().any(|l| l == "create_new risutanium-sync.json"), "{log:?}");
    assert!(!log.iter().any(|l| l == "rename_plain"), "no check-then-rename: {log:?}");
    assert!(tmp_files(&root).is_empty());
    assert_eq!(sink.capability(), Capability::Plain);

    // With the target absent the fallback writes it.
    fs::remove_file(marker_path(&root)).unwrap();
    let made = sink.create_exclusive(&ObjName::Marker, b"mine").unwrap();
    assert_eq!(made.via, Capability::Plain);
    assert_eq!(fs::read(marker_path(&root)).unwrap(), b"mine");
}

// ---------------------------------------------------------------- S3-CXTIDY

#[test]
fn s3_cxtidy_a_refused_target_name_leaves_no_temp() {
    let scratch = Scratch::new();
    let root = make_root(&scratch);
    let sink = DesktopSink::open(&root, tag()).unwrap();
    sink.refuse_targets();
    let err = sink.create_exclusive(&ObjName::Marker, b"bytes").unwrap_err();
    assert_eq!(err.code(), SinkCode::Io);
    assert!(tmp_files(&root).is_empty(), "no temp was created or left behind");
    assert!(!root.join("tmp").exists(), "not even the directory: nothing was staged");
}

// ---------------------------------------------------------------- S6-ASIDE, S6-ASIDE-S5

/// A file placed where `name` belongs.
fn place(root: &Path, name: &ObjName, bytes: &[u8]) -> PathBuf {
    let path = name.components().iter().fold(root.to_path_buf(), |path, part| path.join(part));
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(&path, bytes).unwrap();
    path
}

fn aside_of(root: &Path, name: &str) -> PathBuf {
    root.join(SET_ASIDE_DIR).join(name)
}

#[test]
fn s6_aside_a_move_keeps_the_bytes_and_never_replaces_a_file() {
    let rows: [(&str, Option<fn() -> io::Error>, Option<fn() -> io::Error>); 3] =
        [("no replace", None, None), ("link", Some(unsupported), None), ("plain", Some(unsupported), Some(link_refused))];
    for (row, noreplace, link) in rows {
        let scratch = Scratch::new();
        let root = make_root(&scratch);
        let os = TestOs::new(&root);
        *os.0.noreplace_always.lock().unwrap() = noreplace;
        *os.0.link_always.lock().unwrap() = link;
        let sink = os.sink(&root);
        let name = ObjName::Root(id(ID_A));
        let file = name.file_name();

        let path = place(&root, &name, b"first");
        assert_eq!(sink.set_aside(&name, 5), Ok(SetAside::Moved), "{row}");
        assert!(!path.exists(), "{row}");
        assert_eq!(fs::read(aside_of(&root, &file)).unwrap(), b"first", "{row}");

        let path = place(&root, &name, b"second");
        assert_eq!(sink.set_aside(&name, 6), Ok(SetAside::Moved), "{row}");
        assert!(!path.exists(), "{row}");
        assert_eq!(fs::read(aside_of(&root, &file)).unwrap(), b"first", "{row}");
        assert_eq!(fs::read(aside_of(&root, &format!("{file}.2"))).unwrap(), b"second", "{row}");
    }
}

#[test]
fn s6_aside_an_index_moves_and_nothing_else_than_a_root_or_an_index_does() {
    let scratch = Scratch::new();
    let root = make_root(&scratch);
    let sink = DesktopSink::open(&root, tag()).unwrap();
    let index = ObjName::PackIndex(id(ID_B));
    place(&root, &index, b"index");
    assert_eq!(sink.set_aside(&index, 5), Ok(SetAside::Moved));
    assert_eq!(fs::read(aside_of(&root, &index.file_name())).unwrap(), b"index");

    let pack = ObjName::Pack(id(ID_B));
    let path = place(&root, &pack, b"pack");
    assert_eq!(sink.set_aside(&pack, 4).unwrap_err().code(), SinkCode::Io);
    assert!(path.exists());
}

#[test]
fn s6_aside_another_size_an_absent_file_a_blocked_folder_and_nine_taken_names_move_nothing() {
    let scratch = Scratch::new();
    let root = make_root(&scratch);
    let sink = DesktopSink::open(&root, tag()).unwrap();
    let name = ObjName::Root(id(ID_A));
    assert_eq!(sink.set_aside(&name, 5), Ok(SetAside::Absent));

    let path = place(&root, &name, b"first");
    assert_eq!(sink.set_aside(&name, 4), Ok(SetAside::SizeChanged));
    assert!(path.exists() && !root.join(SET_ASIDE_DIR).exists());

    fs::write(root.join(SET_ASIDE_DIR), b"a file").unwrap();
    assert_eq!(sink.set_aside(&name, 5).unwrap_err().code(), SinkCode::BlockedDir);
    assert_eq!(fs::read(&path).unwrap(), b"first");

    fs::remove_file(root.join(SET_ASIDE_DIR)).unwrap();
    fs::create_dir(root.join(SET_ASIDE_DIR)).unwrap();
    let file = name.file_name();
    fs::write(aside_of(&root, &file), b"taken").unwrap();
    for n in 2..=9 {
        fs::write(aside_of(&root, &format!("{file}.{n}")), b"taken").unwrap();
    }
    assert_eq!(sink.set_aside(&name, 5).unwrap_err().code(), SinkCode::Exists);
    assert_eq!(fs::read(&path).unwrap(), b"first");
    assert_eq!(fs::read(aside_of(&root, &file)).unwrap(), b"taken");
}

#[test]
fn s6_aside_a_move_whose_old_name_stays_is_no_move() {
    let scratch = Scratch::new();
    let root = make_root(&scratch);
    let os = TestOs::new(&root);
    *os.0.noreplace_always.lock().unwrap() = Some(unsupported);
    let sink = os.sink(&root);
    let name = ObjName::Root(id(ID_A));
    let path = place(&root, &name, b"first");
    os.0.remove_faults.lock().unwrap().push_back(io::Error::new(io::ErrorKind::Other, "held"));
    assert_eq!(sink.set_aside(&name, 5).unwrap_err().code(), SinkCode::Io);
    assert_eq!(fs::read(&path).unwrap(), b"first");
    assert_eq!(fs::read(aside_of(&root, &name.file_name())).unwrap(), b"first");
    // The next try takes the next name.
    assert_eq!(sink.set_aside(&name, 5), Ok(SetAside::Moved));
    assert!(!path.exists());
}

#[test]
fn s6_aside_s5_the_folder_is_no_part_of_a_listing_and_a_file_moved_back_is() {
    let scratch = Scratch::new();
    let root = make_root(&scratch);
    let sink = DesktopSink::open(&root, tag()).unwrap();
    let name = ObjName::Root(id(ID_A));
    let path = place(&root, &name, b"first");
    assert_eq!(sink.set_aside(&name, 5), Ok(SetAside::Moved));
    let listing = sink.list().unwrap();
    assert!(listing.valid.is_empty() && listing.strays.is_empty());
    assert!(listing.blocked.is_empty() && listing.marker_copies.is_empty());

    fs::rename(aside_of(&root, &name.file_name()), &path).unwrap();
    assert_eq!(sink.list().unwrap().valid, vec![(name, 5)]);
}
