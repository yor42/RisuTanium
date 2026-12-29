//! Guards of the plugin seam: the wire decoders, the bounded call, the `tree_io`
//! implementations over a fake transport and the commands' flow through a mock app. The
//! Kotlin side and the real transport are not run here.

use std::collections::VecDeque;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::ThreadId;
use std::time::{Duration, Instant};

use serde_json::{json, Value};
use tauri::ipc::{CallbackFn, Invoke, InvokeBody, InvokeResponseBody};
use tauri::plugin::Plugin;
use tauri::test::{get_ipc_response, mock_builder, mock_context, noop_assets, MockRuntime, INVOKE_KEY};
use tauri::utils::acl::ExecutionContext;
use tauri::utils::config::AppDirectoriesOverride;
use tauri::webview::InvokeRequest;
use tauri::{Manager, Runtime};

use super::authority::PickReply;
use super::plugin::{
    bounded, build_authority, precheck_store, refuse_page_invoke, with_picked, AndroidSaf, AndroidTreeIo, Link, PickFuture,
    SafState, Transport, CALL_WAIT, PLUGIN_NAME,
};
use super::key::{derive_key, key_of_canon};
use super::store::{load, update, Load, Row, STORE_FILE_NAME};
use super::tree_io::{Grants, KotlinKind, Picker, PickerAnswer, TreeErr, TreeIo};
use super::wire::{self, CallError, RowReply};
use super::EXTERNAL_STORAGE_AUTHORITY;
use crate::folder_fs::sync_fence::Fence;
use crate::folder_fs::walk::{self, WalkCaps};
use crate::durable_write::RealOps;
use crate::folder_fs::Code;
use crate::sync_folder::pick::{phone_forget, phone_pick, PhonePickCode, PickReply as SyncPickReply};
use crate::sync_folder::record::{read_record, RecordState, RecordV1, SyncState};
use crate::sync_folder::sink::Tag8;
use crate::sync_folder::sink_saf::SafSink;
use crate::sync_folder::SyncCode;

const AUTH: &str = EXTERNAL_STORAGE_AUTHORITY;
const ERRORS: &str = include_str!("../../gen/android/app/src/test/resources/saf-tree-v1/errors.txt");
const PKG: &str = "io.github.yor42.risutanium";
const TREE_URI: &str = "content://com.android.externalstorage.documents/tree/primary%3ANotes";
const SHORT: Duration = Duration::from_millis(60);
const LONG: Duration = Duration::from_secs(10);

/// Kotlin's escape form, as the plugin's `asciiEscape` writes it.
fn esc(text: &str) -> String {
    let mut out = String::new();
    for unit in text.encode_utf16() {
        if (0x20..=0x7e).contains(&unit) && unit != 0x5c {
            out.push(unit as u8 as char);
        } else {
            out.push_str(&format!("\\u{unit:04x}"));
        }
    }
    out
}

// ---------------------------------------------------------------------------
// Wire: strings
// ---------------------------------------------------------------------------

#[test]
fn unescape_decodes_the_kotlin_escape_form() {
    assert_eq!(wire::unescape("plain name.txt"), Some("plain name.txt".to_owned()));
    assert_eq!(wire::unescape(""), Some(String::new()));
    assert_eq!(wire::unescape("caf\\u00e9"), Some("caf\u{e9}".to_owned()));
    assert_eq!(wire::unescape("caf\\u00E9"), Some("caf\u{e9}".to_owned()));
    assert_eq!(wire::unescape("a\\u005cb"), Some("a\\b".to_owned()));
    assert_eq!(wire::unescape("line\\u2028sep"), Some("line\u{2028}sep".to_owned()));
    // A surrogate pair arrives as two units and is paired again.
    assert_eq!(wire::unescape("\\ud83d\\ude00"), Some("\u{1f600}".to_owned()));
    for text in ["", "a b", "caf\u{e9}", "x\\y", "\u{1f600} \u{2028} \t", "primary:Docs/\u{ac00}\u{1f600}"] {
        assert_eq!(wire::unescape(&esc(text)), Some(text.to_owned()), "{text:?}");
    }
}

#[test]
fn unescape_refuses_what_is_not_the_form() {
    for text in [
        "\\ud83d",        // a lone high surrogate
        "\\ude00",        // a lone low surrogate
        "\\ude00\\ud83d", // the pair reversed
        "\\ud83dx",       // a high surrogate then text
        "caf\u{e9}",      // a raw character outside printable ASCII
        "a\tb",           // a raw control character
        "a\nb",
        "a\\nb",   // another backslash sequence
        "a\\",     // a trailing backslash
        "a\\u12",  // too few digits
        "a\\u12g4", // a non-hex digit
        "a\\U00e9",
    ] {
        assert_eq!(wire::unescape(text), None, "{text:?}");
    }
}

// ---------------------------------------------------------------------------
// Wire: arguments
// ---------------------------------------------------------------------------

#[test]
fn arguments_use_the_keys_kotlin_reads() {
    let doc = "content://com.android.externalstorage.documents/tree/primary%3ANotes/document/primary%3ANotes%2Fa.txt";
    assert_eq!(wire::args_uri(TREE_URI).unwrap(), json!({ "uri": TREE_URI }));
    assert_eq!(wire::args_root_info(TREE_URI).unwrap(), json!({ "treeUri": TREE_URI }));
    assert_eq!(wire::args_query(doc).unwrap(), json!({ "docUri": doc }));
    assert_eq!(wire::args_open_read(doc).unwrap(), json!({ "docUri": doc }));
    assert_eq!(wire::args_list(TREE_URI, doc).unwrap(), json!({ "treeUri": TREE_URI, "docUri": doc }));
}

#[test]
fn a_string_kotlin_would_refuse_is_refused_before_it_crosses() {
    let refused = Err(CallError::Kotlin(KotlinKind::IllegalArgument));
    for bad in ["", "content://a/tree/b c", "content://a/tree/caf\u{e9}", "content://a/tree/x\ty", "content://a/tree/x\u{7f}"] {
        assert_eq!(wire::args_uri(bad), refused, "{bad:?}");
        assert_eq!(wire::args_query(bad), refused, "{bad:?}");
        assert_eq!(wire::args_list(TREE_URI, bad), refused, "{bad:?}");
        assert_eq!(wire::args_list(bad, TREE_URI), refused, "{bad:?}");
    }
}

#[test]
fn tree_and_document_build_both_uris_and_refuse_a_bad_name() {
    let (tree, doc) = wire::tree_and_document(AUTH, "primary:Notes", &[]).unwrap();
    assert_eq!(tree, TREE_URI);
    assert_eq!(doc, "content://com.android.externalstorage.documents/tree/primary%3ANotes/document/primary%3ANotes");
    let (tree, doc) = wire::tree_and_document(AUTH, "primary:Notes", &["sub", "a b#.txt"]).unwrap();
    assert_eq!(tree, TREE_URI);
    assert_eq!(
        doc,
        "content://com.android.externalstorage.documents/tree/primary%3ANotes/document/primary%3ANotes%2Fsub%2Fa%20b%23.txt"
    );
    for bad in [&["a/b"][..], &[".."], &[""], &["x\u{0}y"]] {
        assert_eq!(wire::tree_and_document(AUTH, "primary:Notes", bad), Err(Code::Invalid), "{bad:?}");
    }
    assert_eq!(wire::tree_and_document("bad authority", "primary:Notes", &[]), Err(Code::Invalid));
}

// ---------------------------------------------------------------------------
// Wire: replies
// ---------------------------------------------------------------------------

#[test]
fn simple_replies_decode_and_malformed_ones_are_malformed() {
    assert_eq!(wire::decode_no_backup(&json!({ "path": esc("/data/user/0/app/no_backup") })), Ok("/data/user/0/app/no_backup".to_owned()));
    assert_eq!(wire::decode_no_backup(&json!({})), Err(CallError::Malformed));
    assert_eq!(wire::decode_no_backup(&json!({ "path": 5 })), Err(CallError::Malformed));
    assert_eq!(wire::decode_no_backup(&json!({ "path": "\\ud83d" })), Err(CallError::Malformed));

    assert_eq!(wire::decode_empty(&json!({})), Ok(()));
    assert_eq!(wire::decode_empty(&json!([])), Err(CallError::Malformed));
    assert_eq!(wire::decode_empty(&Value::Null), Err(CallError::Malformed));

    assert_eq!(wire::decode_fd(&json!({ "fd": 7 })), Ok(7));
    for bad in [json!({ "fd": -1 }), json!({ "fd": "7" }), json!({}), json!({ "fd": 4294967296_i64 }), json!({ "fd": 1.5 })] {
        assert_eq!(wire::decode_fd(&bad), Err(CallError::Malformed), "{bad}");
    }
}

#[test]
fn a_pick_reply_is_cancelled_or_a_uri_with_flags() {
    assert_eq!(wire::decode_pick(&json!({ "cancelled": true })), Ok(PickerAnswer::Cancelled));
    assert_eq!(
        wire::decode_pick(&json!({ "uri": TREE_URI, "flags": 67 })),
        Ok(PickerAnswer::Picked { uri: TREE_URI.to_owned(), flags: 67 })
    );
    // A flags int with its sign bit set keeps its bits.
    assert_eq!(
        wire::decode_pick(&json!({ "uri": TREE_URI, "flags": -1 })),
        Ok(PickerAnswer::Picked { uri: TREE_URI.to_owned(), flags: u32::MAX })
    );
    for bad in [
        json!({}),
        json!({ "cancelled": false }),
        json!({ "uri": TREE_URI }),
        json!({ "flags": 3 }),
        json!({ "uri": 5, "flags": 3 }),
        json!({ "uri": TREE_URI, "flags": "3" }),
        json!({ "uri": "\\ud83d", "flags": 3 }),
        json!({ "uri": TREE_URI, "flags": 8589934592_i64 }),
    ] {
        assert_eq!(wire::decode_pick(&bad), Err(CallError::Malformed), "{bad}");
    }
}

#[test]
fn tree_identity_is_the_tree_form_only() {
    assert_eq!(wire::tree_identity(TREE_URI), Some((AUTH.to_owned(), "primary:Notes".to_owned())));
    assert_eq!(
        wire::tree_identity("content://com.android.externalstorage.documents/tree/primary%3ADocs%2Fa%20b"),
        Some((AUTH.to_owned(), "primary:Docs/a b".to_owned()))
    );
    for other in [
        "content://com.android.externalstorage.documents/tree/primary%3ANotes/document/primary%3ANotes",
        "content://com.android.externalstorage.documents/document/primary%3ANotes",
        "content://com.android.externalstorage.documents/tree/",
        "content://com.android.externalstorage.documents/",
        "file:///sdcard/Notes",
        "not a uri",
    ] {
        assert_eq!(wire::tree_identity(other), None, "{other}");
    }
}

#[test]
fn persisted_rows_decode_with_identities_and_skip_unrepresentable_ones() {
    let reply = json!({ "rows": [
        { "uri": TREE_URI, "read": true, "write": true },
        { "unrepresentable": true },
        { "uri": "content://x.y/document/abc", "read": true, "write": false },
    ]});
    let grants = wire::decode_persisted(&reply).unwrap();
    assert_eq!(grants.len(), 2);
    assert_eq!(grants[0].uri, TREE_URI);
    assert_eq!(grants[0].tree, Some((AUTH.to_owned(), "primary:Notes".to_owned())));
    assert!(grants[0].read && grants[0].write);
    assert_eq!(grants[1].tree, None);
    assert!(grants[1].read && !grants[1].write);

    assert_eq!(wire::decode_persisted(&json!({ "rows": [] })), Ok(Vec::new()));
    for bad in [
        json!({}),
        json!({ "rows": {} }),
        json!({ "rows": [{ "uri": TREE_URI, "read": true }] }),
        json!({ "rows": [{ "uri": TREE_URI, "read": "yes", "write": true }] }),
        json!({ "rows": [{ "uri": 5, "read": true, "write": true }] }),
        json!({ "rows": [5] }),
    ] {
        assert_eq!(wire::decode_persisted(&bad), Err(CallError::Malformed), "{bad}");
    }
}

fn file_row(id: &str, name: &str, size: i64, mtime: i64) -> Value {
    json!({ "id": esc(id), "name": esc(name), "mime": "text/plain", "size": size, "mtime": mtime, "flags": 6 })
}

#[test]
fn document_rows_decode_into_entries() {
    let RowReply::Row(file) = wire::decode_row(&file_row("primary:Notes/a.txt", "a.txt", 12, 1700)).unwrap() else {
        panic!("a row");
    };
    assert_eq!((file.id.as_str(), file.name.as_str(), file.flags), ("primary:Notes/a.txt", "a.txt", 6));
    let entry = file.to_entry();
    assert_eq!((entry.len, entry.mtime_ms), (12, Some(1700)));
    assert_eq!(entry.kind, super::tree_io::EntryKind::File);

    // -1 is "none"; a directory has length 0 whatever it reports.
    let RowReply::Row(unknown) = wire::decode_row(&file_row("i", "n", -1, -1)).unwrap() else { panic!("a row") };
    assert_eq!((unknown.size, unknown.mtime_ms), (None, None));
    assert_eq!(unknown.to_entry().len, 0);
    let dir = json!({ "id": "i", "name": "d", "mime": wire::DIRECTORY_MIME, "size": 4096, "mtime": 5, "flags": 0 });
    let RowReply::Row(dir) = wire::decode_row(&dir).unwrap() else { panic!("a row") };
    assert!(dir.is_dir());
    assert_eq!(dir.to_entry().kind, super::tree_io::EntryKind::Dir);
    assert_eq!(dir.to_entry().len, 0);

    // Names cross in the escape form and come back whole.
    let RowReply::Row(named) = wire::decode_row(&file_row("i", "\u{1f600} caf\u{e9}\u{2028}", 1, 1)).unwrap() else { panic!("a row") };
    assert_eq!(named.name, "\u{1f600} caf\u{e9}\u{2028}");

    assert_eq!(wire::decode_row(&json!({ "unrepresentable": true })), Ok(RowReply::Unrepresentable));
}

#[test]
fn malformed_document_rows_are_malformed() {
    let good = file_row("i", "n", 1, 1);
    for field in ["id", "name", "mime", "size", "mtime", "flags"] {
        let mut bad = good.clone();
        bad.as_object_mut().unwrap().remove(field);
        assert_eq!(wire::decode_row(&bad), Err(CallError::Malformed), "missing {field}");
    }
    for (field, value) in [
        ("size", json!(-2)),
        ("mtime", json!(-9)),
        ("size", json!("1")),
        ("flags", json!(4294967296_i64)),
        ("name", json!("\\ud83d")),
        ("id", json!(5)),
    ] {
        let mut bad = good.clone();
        bad[field] = value.clone();
        assert_eq!(wire::decode_row(&bad), Err(CallError::Malformed), "{field}={value}");
    }
    assert_eq!(wire::decode_row(&json!(5)), Err(CallError::Malformed));
}

#[test]
fn a_listing_decodes_row_by_row_and_any_bad_row_spoils_it() {
    let reply = json!({ "rows": [file_row("a", "a", 1, 1), { "unrepresentable": true }, file_row("b", "b", -1, -1)] });
    let rows = wire::decode_list(&reply).unwrap();
    assert_eq!(rows.len(), 3);
    assert_eq!(rows[1], RowReply::Unrepresentable);
    assert_eq!(wire::decode_list(&json!({ "rows": [] })), Ok(Vec::new()));
    assert_eq!(wire::decode_list(&json!({})), Err(CallError::Malformed));
    assert_eq!(wire::decode_list(&json!({ "rows": [file_row("a", "a", 1, 1), { "id": "x" }] })), Err(CallError::Malformed));
}

#[test]
fn kotlin_errors_map_through_the_kind_and_the_grant() {
    // The kind strings are the shared table the JVM test pins from the other side.
    let mut rows = 0;
    for line in ERRORS.lines().map(str::trim_end).filter(|line| !line.is_empty() && !line.starts_with('#')) {
        let columns: Vec<&str> = line.split('\t').collect();
        assert_eq!(columns.len(), 3, "a row is class, kind, Rust kind: {line:?}");
        let expected = match columns[2] {
            "Security" => KotlinKind::Security,
            "FileNotFound" => KotlinKind::FileNotFound,
            "Io" => KotlinKind::Io,
            "Refused" => KotlinKind::Refused,
            "IsDirectory" => KotlinKind::IsDirectory,
            "Uncertain" => KotlinKind::Uncertain,
            other => panic!("unknown Rust kind {other:?}"),
        };
        assert_eq!(wire::kotlin_kind(Some(columns[1])), expected, "{}", columns[0]);
        rows += 1;
    }
    assert!(rows >= 7, "the table was read");
    assert_eq!(wire::kotlin_kind(Some("something else")), KotlinKind::Io);
    assert_eq!(wire::kotlin_kind(None), KotlinKind::Io);

    let security = CallError::Kotlin(KotlinKind::Security);
    assert_eq!(security.to_tree_err(false), TreeErr::Revoked);
    assert_eq!(security.to_tree_err(true), TreeErr::Denied);
    assert_eq!(CallError::Kotlin(KotlinKind::FileNotFound).to_tree_err(true), TreeErr::NotFound);
    assert_eq!(CallError::Kotlin(KotlinKind::Io).to_tree_err(true), TreeErr::Io);
    assert_eq!(CallError::Timeout.to_tree_err(false), TreeErr::Io);
    assert_eq!(CallError::Malformed.to_tree_err(false), TreeErr::Io);
}

// ---------------------------------------------------------------------------
// The bounded call
// ---------------------------------------------------------------------------

type Script = dyn Fn(&str, Value) -> Result<Value, CallError> + Send + Sync;

/// A transport that answers every verb through one closure and never picks.
struct FnTransport(Box<Script>);

impl Transport for FnTransport {
    fn call(&self, verb: &str, args: Value) -> Result<Value, CallError> {
        (self.0)(verb, args)
    }

    fn pick(&self) -> PickFuture {
        Box::pin(async { Err(CallError::Kotlin(KotlinKind::Io)) })
    }
}

fn fn_transport(script: impl Fn(&str, Value) -> Result<Value, CallError> + Send + Sync + 'static) -> Arc<dyn Transport> {
    Arc::new(FnTransport(Box::new(script)))
}

struct Tracked(Arc<AtomicUsize>);

impl Drop for Tracked {
    fn drop(&mut self) {
        self.0.fetch_add(1, Ordering::SeqCst);
    }
}

fn wait_for(count: &AtomicUsize, expected: usize) -> bool {
    let start = Instant::now();
    while start.elapsed() < LONG {
        if count.load(Ordering::SeqCst) == expected {
            return true;
        }
        std::thread::sleep(Duration::from_millis(10));
    }
    false
}

#[test]
fn a_reply_within_the_wait_is_decoded_on_the_worker() {
    let seen: Arc<Mutex<Option<ThreadId>>> = Arc::new(Mutex::new(None));
    let record = Arc::clone(&seen);
    let transport = fn_transport(|verb, args| Ok(json!({ "verb": verb, "args": args })));
    let caller = std::thread::current().id();
    let out = bounded(&transport, "persisted", json!({ "k": 1 }), LONG, move |reply| {
        *record.lock().unwrap() = Some(std::thread::current().id());
        Ok(reply)
    })
    .unwrap();
    assert_eq!(out, json!({ "verb": "persisted", "args": { "k": 1 } }));
    let decoded_on = seen.lock().unwrap().expect("decode ran");
    assert_ne!(decoded_on, caller, "the decode step runs with the call, on the worker");
}

#[test]
fn a_call_that_outlives_the_wait_times_out_and_its_late_result_is_dropped_on_the_worker() {
    let drops = Arc::new(AtomicUsize::new(0));
    let produced = Arc::clone(&drops);
    let transport = fn_transport(|_, _| {
        std::thread::sleep(Duration::from_millis(400));
        Ok(json!({ "fd": 9 }))
    });
    let started = Instant::now();
    let outcome = bounded(&transport, "openRead", json!({}), SHORT, move |_| Ok(Tracked(produced)));
    assert!(matches!(outcome, Err(CallError::Timeout)), "the caller gave up");
    assert!(started.elapsed() < Duration::from_millis(350), "the wait is bounded");
    // The reply arrives after the caller left: the worker owns the result and drops it.
    assert!(wait_for(&drops, 1), "the late result is dropped, not leaked");
}

#[test]
fn a_result_the_caller_receives_is_not_dropped_by_the_worker() {
    let drops = Arc::new(AtomicUsize::new(0));
    let produced = Arc::clone(&drops);
    let transport = fn_transport(|_, _| Ok(json!({})));
    let held = bounded(&transport, "openRead", json!({}), LONG, move |_| Ok(Tracked(produced))).unwrap();
    std::thread::sleep(Duration::from_millis(100));
    assert_eq!(drops.load(Ordering::SeqCst), 0);
    drop(held);
    assert_eq!(drops.load(Ordering::SeqCst), 1);
}

#[test]
fn a_failed_call_and_a_failed_decode_are_the_error_and_a_panic_does_not_hang() {
    let rejecting = fn_transport(|_, _| Err(CallError::Kotlin(KotlinKind::Security)));
    let out: Result<Value, CallError> = bounded(&rejecting, "v", json!({}), LONG, Ok);
    assert_eq!(out, Err(CallError::Kotlin(KotlinKind::Security)));

    let plain = fn_transport(|_, _| Ok(json!({})));
    let out: Result<(), CallError> = bounded(&plain, "v", json!({}), LONG, |_| Err(CallError::Malformed));
    assert_eq!(out, Err(CallError::Malformed));

    let panicking = fn_transport(|_, _| panic!("the transport panicked"));
    let started = Instant::now();
    let out: Result<Value, CallError> = bounded(&panicking, "v", json!({}), LONG, Ok);
    assert_eq!(out, Err(CallError::Malformed));
    assert!(started.elapsed() < Duration::from_secs(5), "a panic on the worker is an answer, not a wait");
}

// ---------------------------------------------------------------------------
// The grant half over a fake provider
// ---------------------------------------------------------------------------

#[derive(Default)]
struct World {
    persisted: Vec<String>,
    no_backup: String,
    picks: VecDeque<Result<Value, CallError>>,
    log: Vec<String>,
    root_gone: bool,
    root_is_file: bool,
    take_fails: bool,
    persisted_fails: bool,
    /// `list` calls answered so far.
    lists: usize,
    /// What the provider does right after answering its n-th `list`.
    after_list: Option<(usize, AfterList)>,
}

/// A change of the provider's world, made while a read is running.
#[derive(Clone, Copy)]
enum AfterList {
    /// The tree leaves the persisted list, as `releasePersistable` does; lists keep answering.
    DropGrant,
    /// The root document is gone: every later `list` and the root query answer not found.
    RemoveRoot,
}

/// The directories of the synthetic tree a `list` serves, as (document id, children).
const TREE_DOCS: [(&str, &[(&str, bool)]); 3] = [
    ("primary:Notes", &[("a.txt", false), ("d1", true), ("d2", true)]),
    ("primary:Notes/d1", &[("b.txt", false)]),
    ("primary:Notes/d2", &[("c.txt", false)]),
];

/// A provider that keeps its persisted list as the OS does: exact strings, taken and
/// released by name.
struct Provider(Mutex<World>);

impl Provider {
    fn new(no_backup: &Path) -> Arc<Provider> {
        Arc::new(Provider(Mutex::new(World { no_backup: no_backup.to_string_lossy().into_owned(), ..World::default() })))
    }

    fn world(&self) -> std::sync::MutexGuard<'_, World> {
        self.0.lock().unwrap()
    }

    fn calls(&self, verb: &str) -> usize {
        self.world().log.iter().filter(|line| *line == verb).count()
    }
}

fn dir_row(id: &str, name: &str) -> Value {
    json!({ "id": esc(id), "name": esc(name), "mime": wire::DIRECTORY_MIME, "size": -1, "mtime": -1, "flags": 0 })
}

impl Transport for Provider {
    fn call(&self, verb: &str, args: Value) -> Result<Value, CallError> {
        let mut world = self.world();
        world.log.push(verb.to_owned());
        let uri = args.get("uri").and_then(Value::as_str).map(str::to_owned);
        match verb {
            "noBackupDir" => Ok(json!({ "path": esc(&world.no_backup) })),
            "persisted" => {
                if world.persisted_fails {
                    return Err(CallError::Kotlin(KotlinKind::Io));
                }
                let rows: Vec<Value> =
                    world.persisted.iter().map(|uri| json!({ "uri": esc(uri), "read": true, "write": true })).collect();
                Ok(json!({ "rows": rows }))
            }
            "takePersistable" => {
                if world.take_fails {
                    return Err(CallError::Kotlin(KotlinKind::Security));
                }
                let uri = uri.expect("a uri");
                if !world.persisted.contains(&uri) {
                    world.persisted.push(uri);
                }
                Ok(json!({}))
            }
            "releasePersistable" => {
                let uri = uri.expect("a uri");
                world.persisted.retain(|held| *held != uri);
                Ok(json!({}))
            }
            "rootInfo" => {
                if world.root_gone {
                    Err(CallError::Kotlin(KotlinKind::FileNotFound))
                } else if world.root_is_file {
                    Ok(file_row("i", "n", 1, 1))
                } else {
                    Ok(dir_row("primary:Notes", "Notes"))
                }
            }
            "list" => {
                world.lists += 1;
                if world.root_gone {
                    return Err(CallError::Kotlin(KotlinKind::FileNotFound));
                }
                let doc = args
                    .get("docUri")
                    .and_then(Value::as_str)
                    .and_then(|uri| uri.split("/document/").nth(1))
                    .map(percent_decode)
                    .unwrap_or_default();
                let answer = match TREE_DOCS.iter().find(|(id, _)| *id == doc) {
                    Some((id, children)) => {
                        let rows: Vec<Value> = children
                            .iter()
                            .map(|(name, is_dir)| {
                                let child = format!("{id}/{name}");
                                if *is_dir { dir_row(&child, name) } else { file_row(&child, name, 4, 1) }
                            })
                            .collect();
                        Ok(json!({ "rows": rows }))
                    }
                    None => Err(CallError::Kotlin(KotlinKind::FileNotFound)),
                };
                if let Some((at, change)) = world.after_list {
                    if world.lists == at {
                        match change {
                            AfterList::DropGrant => world.persisted.retain(|held| held != TREE_URI),
                            AfterList::RemoveRoot => world.root_gone = true,
                        }
                    }
                }
                answer
            }
            _ => Err(CallError::Kotlin(KotlinKind::Io)),
        }
    }

    fn pick(&self) -> PickFuture {
        let mut world = self.world();
        world.log.push("pick".to_owned());
        let reply = world.picks.pop_front().unwrap_or(Err(CallError::Kotlin(KotlinKind::Io)));
        Box::pin(async move { reply })
    }
}

struct Scratch(PathBuf);

impl Scratch {
    fn new() -> Scratch {
        let dir = std::env::temp_dir().join(format!("risu-saf-plugin-{}", uuid::Uuid::new_v4().simple()));
        fs::create_dir_all(&dir).unwrap();
        Scratch(dir)
    }
}

impl Drop for Scratch {
    fn drop(&mut self) {
        if self.0.starts_with(std::env::temp_dir()) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }
}

fn mock_app(scratch: &Scratch, transport: Option<Arc<dyn Transport>>) -> tauri::App<MockRuntime> {
    let mut context = mock_context(noop_assets());
    context.config_mut().identifier = PKG.into();
    context.config_mut().app.app_directories_override = Some(AppDirectoriesOverride::Root(scratch.0.join("data")));
    mock_builder().manage(SafState::new(transport)).build(context).expect("the mock app builds")
}

/// What the plugin reports as `noBackupFilesDir`: a directory below the app's local data dir.
fn no_backup_of(app: &tauri::App<MockRuntime>) -> PathBuf {
    let dir = app.path().app_local_data_dir().expect("a local data dir").join("no_backup");
    fs::create_dir_all(&dir).unwrap();
    dir
}

struct Rig {
    _scratch: Scratch,
    provider: Arc<Provider>,
    app: tauri::App<MockRuntime>,
    no_backup: PathBuf,
}

impl Rig {
    fn store(&self) -> PathBuf {
        self.no_backup.join(STORE_FILE_NAME)
    }

    fn handle(&self) -> tauri::AppHandle<MockRuntime> {
        self.app.handle().clone()
    }
}

fn rig() -> Rig {
    let scratch = Scratch::new();
    let provider = Provider::new(Path::new(""));
    let app = mock_app(&scratch, Some(provider.clone() as Arc<dyn Transport>));
    let no_backup = no_backup_of(&app);
    provider.world().no_backup = no_backup.to_string_lossy().into_owned();
    Rig { _scratch: scratch, provider, app, no_backup }
}
fn run<T>(future: impl std::future::Future<Output = T>) -> T {
    tauri::async_runtime::block_on(future)
}

fn picked(uri: &str, flags: i64) -> Result<Value, CallError> {
    Ok(json!({ "uri": esc(uri), "flags": flags }))
}

#[test]
fn a_pick_binds_the_tree_through_the_wire_and_the_page_gets_only_a_canon_and_a_label() {
    let rig = rig();
    rig.provider.world().picks.push_back(picked(TREE_URI, 3));
    let reply = run(super::plugin::pick(rig.handle(), None)).expect("the pick binds");
    let PickReply::Picked { canon, label } = reply else { panic!("a bound tree") };
    assert!(canon.starts_with("saf:") && canon.len() == 36, "{canon}");
    assert_eq!(label, "Notes");
    assert!(rig.store().is_file(), "the row is on disk in the reported no-backup directory");
    assert_eq!(rig.provider.world().persisted, vec![TREE_URI.to_owned()], "the grant was taken with the picker's exact string");
    // The picker opened once, and no document URI or id is in what the page receives.
    assert_eq!(rig.provider.calls("pick"), 1);
    assert!(!format!("{canon}{label}").contains("content://"));

    // The same tree again is an overlap with its own row and takes nothing twice.
    rig.provider.world().picks.push_back(picked(TREE_URI, 3));
    assert_eq!(run(super::plugin::pick(rig.handle(), None)), Err(Code::Overlap));
    assert_eq!(rig.provider.calls("takePersistable"), 1);

    // The bound folder checks out through the plugin, then forget releases the exact entry.
    let checked = run(super::plugin::check(rig.handle(), canon.clone())).expect("a bound folder checks");
    assert_eq!((checked.authority.as_str(), checked.tree_doc_id.as_str()), (AUTH, "primary:Notes"));
    run(super::plugin::forget(rig.handle(), canon.clone())).expect("forget");
    assert!(rig.provider.world().persisted.is_empty(), "the grant was released with its row");
    assert_eq!(run(super::plugin::check(rig.handle(), canon)), Err(Code::NotConsented));
}

#[test]
fn a_cancelled_pick_and_a_refused_pick_leave_nothing_behind() {
    let rig = rig();
    rig.provider.world().picks.push_back(Ok(json!({ "cancelled": true })));
    assert_eq!(run(super::plugin::pick(rig.handle(), None)), Ok(PickReply::Cancelled));
    assert!(!rig.store().exists());

    // A volume root is refused before anything is taken.
    rig.provider.world().picks.push_back(picked("content://com.android.externalstorage.documents/tree/primary%3A", 3));
    assert_eq!(run(super::plugin::pick(rig.handle(), None)), Err(Code::DriveRoot));
    // Flags without both rights are refused as unverifiable.
    rig.provider.world().picks.push_back(picked(TREE_URI, 1));
    assert_eq!(run(super::plugin::pick(rig.handle(), None)), Err(Code::Unverifiable));
    // A malformed picker reply is `io`, and so is a picker that failed.
    rig.provider.world().picks.push_back(Ok(json!({ "uri": 5 })));
    assert_eq!(run(super::plugin::pick(rig.handle(), None)), Err(Code::Io));
    rig.provider.world().picks.push_back(Err(CallError::Kotlin(KotlinKind::Io)));
    assert_eq!(run(super::plugin::pick(rig.handle(), None)), Err(Code::Io));
    assert_eq!(rig.provider.calls("takePersistable"), 0);
    assert!(rig.provider.world().persisted.is_empty());
}

#[test]
fn a_failed_take_refuses_the_pick_as_unverifiable() {
    let rig = rig();
    rig.provider.world().take_fails = true;
    rig.provider.world().picks.push_back(picked(TREE_URI, 3));
    assert_eq!(run(super::plugin::pick(rig.handle(), None)), Err(Code::Unverifiable));
    assert!(!rig.store().exists());
}

#[test]
fn an_unusable_store_refuses_before_the_picker_opens() {
    for bytes in [&b"not json"[..], br#"{"v":2,"trees":[]}"#] {
        let rig = rig();
        fs::write(rig.store(), bytes).unwrap();
        rig.provider.world().picks.push_back(picked(TREE_URI, 3));
        assert_eq!(run(super::plugin::pick(rig.handle(), None)), Err(Code::NotSaved));
        assert_eq!(rig.provider.calls("pick"), 0, "the picker never opened");
        assert_eq!(fs::read(rig.store()).unwrap(), bytes, "the unreadable file is kept byte for byte");
        assert_eq!(precheck_store(&rig.store()), Err(Code::NotSaved));
    }
}

#[test]
fn a_store_that_cannot_be_read_answers_io_and_check_root_follows_the_same_split() {
    let rig = rig();
    let unknown = "saf:00000000000000000000000000000000";
    // A directory where the file belongs: a read error other than "not found".
    fs::create_dir_all(rig.store()).unwrap();
    rig.provider.world().picks.push_back(picked(TREE_URI, 3));
    assert_eq!(run(super::plugin::pick(rig.handle(), None)), Err(Code::Io));
    assert_eq!(rig.provider.calls("pick"), 0);
    assert_eq!(precheck_store(&rig.store()), Err(Code::Io));
    assert_eq!(run(super::plugin::check(rig.handle(), unknown.into())), Err(Code::Io));
    fs::remove_dir_all(rig.store()).unwrap();

    // Unreadable and newer stores answer not-saved to a check, never not-consented.
    for bytes in [&b"{ nope"[..], br#"{"v":9,"trees":[]}"#] {
        fs::write(rig.store(), bytes).unwrap();
        assert_eq!(run(super::plugin::check(rig.handle(), unknown.into())), Err(Code::NotSaved));
    }
    // A store with no such row is not-consented.
    fs::remove_file(rig.store()).unwrap();
    assert_eq!(run(super::plugin::check(rig.handle(), unknown.into())), Err(Code::NotConsented));
}

#[test]
fn a_no_backup_dir_outside_the_data_dir_is_io_and_nothing_is_written() {
    let rig = rig();
    let outside = std::env::temp_dir().join(format!("risu-saf-outside-{}", uuid::Uuid::new_v4().simple()));
    rig.provider.world().no_backup = outside.to_string_lossy().into_owned();
    rig.provider.world().picks.push_back(picked(TREE_URI, 3));
    assert_eq!(run(super::plugin::pick(rig.handle(), None)), Err(Code::Io));
    assert_eq!(rig.provider.calls("pick"), 0, "no picker without a store");
    assert!(!outside.exists());

    let base = rig.app.path().app_local_data_dir().unwrap();
    let relative: Arc<dyn Transport> = Provider::new(Path::new("no_backup"));
    assert_eq!(build_authority(&relative, CALL_WAIT, &base, PKG).err(), Some(Code::Io));
    let in_data: Arc<dyn Transport> = Provider::new(&rig.no_backup);
    let built = build_authority(&in_data, CALL_WAIT, &base, PKG).expect("a directory below the data dir is accepted");
    assert_eq!(built.store_path, rig.store());
}

#[test]
fn a_failed_call_to_no_backup_dir_is_io_and_is_not_cached() {
    let rig = rig();
    rig.provider.world().no_backup = String::new();
    rig.provider.world().picks.push_back(picked(TREE_URI, 3));
    assert_eq!(run(super::plugin::pick(rig.handle(), None)), Err(Code::Io));
    // The plugin answers properly the next time: the failure was not remembered.
    rig.provider.world().no_backup = rig.no_backup.to_string_lossy().into_owned();
    rig.provider.world().picks.push_back(picked(TREE_URI, 3));
    assert!(run(super::plugin::pick(rig.handle(), None)).is_ok());
}

#[test]
fn an_unavailable_plugin_answers_folder_unsupported_everywhere() {
    let scratch = Scratch::new();
    let app = mock_app(&scratch, None);
    let handle = app.handle().clone();
    assert_eq!(run(super::plugin::pick(handle.clone(), None)), Err(Code::FolderUnsupported));
    assert_eq!(run(super::plugin::retain(handle.clone(), Vec::new())), Err(Code::FolderUnsupported));
    assert_eq!(run(super::plugin::forget(handle.clone(), "saf:x".into())), Err(Code::FolderUnsupported));
    assert_eq!(run(super::plugin::forget_all(handle.clone())), Err(Code::FolderUnsupported));
    assert_eq!(run(super::plugin::check(handle, "saf:x".into())), Err(Code::FolderUnsupported));
}

#[test]
fn off_android_the_plugin_registers_an_unavailable_state() {
    let scratch = Scratch::new();
    let mut context = mock_context(noop_assets());
    context.config_mut().identifier = PKG.into();
    context.config_mut().app.app_directories_override = Some(AppDirectoriesOverride::Root(scratch.0.join("data")));
    let app = mock_builder().plugin(super::plugin::init::<MockRuntime>()).build(context).expect("the mock app builds");
    assert!(app.try_state::<SafState>().is_some(), "setup manages the state");
    assert_eq!(run(super::plugin::pick(app.handle().clone(), None)), Err(Code::FolderUnsupported));
}

#[test]
fn forget_all_and_retain_reach_the_provider_through_the_plugin() {
    let rig = rig();
    rig.provider.world().picks.push_back(picked(TREE_URI, 3));
    let PickReply::Picked { canon, .. } = run(super::plugin::pick(rig.handle(), None)).unwrap() else { panic!("bound") };

    // Retaining the bound canon changes nothing; retaining nothing unbinds and releases.
    run(super::plugin::retain(rig.handle(), vec![canon.clone()])).unwrap();
    assert_eq!(rig.provider.world().persisted.len(), 1);
    run(super::plugin::retain(rig.handle(), Vec::new())).unwrap();
    assert!(rig.provider.world().persisted.is_empty());
    assert_eq!(run(super::plugin::check(rig.handle(), canon)), Err(Code::NotConsented));

    rig.provider.world().picks.push_back(picked(TREE_URI, 3));
    run(super::plugin::pick(rig.handle(), None)).unwrap();
    run(super::plugin::forget_all(rig.handle())).unwrap();
    assert!(rig.provider.world().persisted.is_empty());
}
#[test]
fn the_root_query_maps_missing_revoked_and_denied() {
    let provider = Provider::new(Path::new(""));
    let link = Link::new(provider.clone() as Arc<dyn Transport>, LONG);
    let saf = AndroidSaf::new(link);
    let identity = (AUTH.to_owned(), "primary:Notes".to_owned());

    assert_eq!(saf.query_root(&identity), Ok(()));
    provider.world().root_gone = true;
    assert_eq!(saf.query_root(&identity), Err(TreeErr::Missing));
    provider.world().root_gone = false;
    provider.world().root_is_file = true;
    assert_eq!(saf.query_root(&identity), Err(TreeErr::Missing));
    provider.world().root_is_file = false;

    // A security rejection is Revoked when the persisted list no longer holds the tree and
    // Denied while it does.
    let rejecting = Arc::new(Provider(Mutex::new(World::default())));
    let denied = fn_transport({
        let rejecting = Arc::clone(&rejecting);
        move |verb, args| {
            if verb == "rootInfo" {
                Err(CallError::Kotlin(KotlinKind::Security))
            } else {
                rejecting.call(verb, args)
            }
        }
    });
    let saf = AndroidSaf::new(Link::new(denied, LONG));
    assert_eq!(saf.query_root(&identity), Err(TreeErr::Revoked), "the grant is gone");
    rejecting.world().persisted.push(TREE_URI.to_owned());
    assert_eq!(saf.query_root(&identity), Err(TreeErr::Denied), "the grant is held");
}

#[test]
fn release_names_the_exact_string_and_take_carries_the_picker_string() {
    let provider = Provider::new(Path::new(""));
    let saf = AndroidSaf::new(Link::new(provider.clone() as Arc<dyn Transport>, LONG));
    let spelled = "content://com.android.externalstorage.documents/tree/primary%3ANotes%2Fa%20b";
    saf.take(spelled).unwrap();
    assert_eq!(provider.world().persisted, vec![spelled.to_owned()]);
    let listed = saf.persisted().unwrap();
    assert_eq!(listed.len(), 1);
    assert_eq!(listed[0].tree, Some((AUTH.to_owned(), "primary:Notes/a b".to_owned())));
    saf.release(&listed[0].uri).unwrap();
    assert!(provider.world().persisted.is_empty());
    // A string Kotlin would refuse never reaches it.
    assert_eq!(saf.take("not a uri"), Err(TreeErr::NotFound));
    assert_eq!(provider.calls("takePersistable"), 1);
}

#[test]
fn the_picker_gives_only_the_answer_it_was_handed_once() {
    let provider = Provider::new(Path::new(""));
    let saf = AndroidSaf::new(Link::new(provider.clone() as Arc<dyn Transport>, LONG));
    assert_eq!(saf.pick_tree(), Err(TreeErr::Io), "no answer, no picker");
    let got = with_picked(Ok(PickerAnswer::Cancelled), || (saf.pick_tree(), saf.pick_tree()));
    assert_eq!(got, (Ok(PickerAnswer::Cancelled), Err(TreeErr::Io)));
    assert_eq!(saf.pick_tree(), Err(TreeErr::Io));
    let failed = with_picked(Err(TreeErr::Denied), || saf.pick_tree());
    assert_eq!(failed, Err(TreeErr::Denied));
    // An answer a panicking body left is cleared.
    let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        with_picked(Ok(PickerAnswer::Cancelled), || panic!("the body panicked"))
    }));
    assert_eq!(saf.pick_tree(), Err(TreeErr::Io));
    assert_eq!(provider.calls("pick"), 0, "pick_tree never opens the picker itself");
}

// ---------------------------------------------------------------------------
// The read verbs of one tree
// ---------------------------------------------------------------------------

fn tree_provider() -> Arc<dyn Transport> {
    let root = wire::tree_and_document(AUTH, "primary:Notes", &[]).unwrap().1;
    fn_transport(move |verb, args| {
        let doc_uri = args.get("docUri").and_then(Value::as_str).unwrap_or("").to_owned();
        match verb {
            "persisted" => Ok(json!({ "rows": [{ "uri": TREE_URI, "read": true, "write": true }] })),
            "rootInfo" => Ok(dir_row("primary:Notes", "Notes")),
            "list" if doc_uri == root => Ok(json!({ "rows": [
                file_row("primary:Notes/a.txt", "a.txt", 5, 100),
                dir_row("primary:Notes/sub", "sub"),
                // A listed row that carries another document's id is not the named child.
                file_row("primary:Notes/other.txt", "liar.txt", 1, 1),
                { "unrepresentable": true },
                file_row("primary:Notes/n", "no size", -1, -1),
            ]})),
            "list" => Err(CallError::Kotlin(KotlinKind::Security)),
            _ => Err(CallError::Kotlin(KotlinKind::Io)),
        }
    })
}

fn tree_io(transport: Arc<dyn Transport>) -> AndroidTreeIo {
    AndroidTreeIo::new(Link::new(transport, LONG), AUTH, "primary:Notes")
}

#[test]
fn the_tree_lists_stats_and_finds_children_by_exact_name() {
    let io = tree_io(tree_provider());
    let root = io.root().expect("the root answers");
    assert!(root.is_empty());

    let entries = io.list(&root).unwrap();
    let names: Vec<&str> = entries.iter().map(|entry| entry.name.as_str()).collect();
    assert_eq!(names, ["a.txt", "sub", "liar.txt", "no size"], "the unrepresentable entry is not listed");
    assert_eq!(entries[3].len, 0,"a file with no reported size has length 0");

    let stat = io.stat(&root, "a.txt").unwrap();
    assert_eq!((stat.len, stat.mtime_ms), (5, Some(100)));
    assert_eq!(io.child_dir(&root, "sub"), Ok(vec!["sub".to_owned()]));
    assert_eq!(io.child_dir(&root, "a.txt"), Err(TreeErr::NotFound), "a file is not a directory");
    assert_eq!(io.stat(&root, "missing"), Err(TreeErr::NotFound));
    assert_eq!(io.stat(&root, "liar.txt"), Err(TreeErr::NotFound), "the row must carry the document id the name spells");
    // A name outside the grammar never becomes a URI.
    assert_eq!(io.stat(&root, "a/b"), Err(TreeErr::NotFound));
    assert_eq!(io.stat(&root, ".."), Err(TreeErr::NotFound));
    // A directory is refused on open.
    assert!(matches!(io.open_read(&root, "sub"), Err(TreeErr::IsDir)));
}

fn percent_decode(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut out = Vec::new();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 3 <= bytes.len() {
            out.push(u8::from_str_radix(&text[i + 1..i + 3], 16).unwrap());
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).unwrap()
}

/// A provider that behaves like `com.android.externalstorage.documents` on case-folding
/// storage: a single-document query for any case variant of an existing path succeeds and
/// echoes the requested document id and the requested spelling of the name, while a listing
/// names only the true spellings.
fn case_folding_provider() -> Arc<dyn Transport> {
    const BASE: &str = "primary:Notes";
    // (relative path, is directory)
    let docs: [(&str, bool); 4] = [("a.txt", false), (".git", true), (".git/config", false), ("sub", true)];
    fn_transport(move |verb, args| {
        let doc_id = args
            .get("docUri")
            .and_then(Value::as_str)
            .and_then(|uri| uri.split("/document/").nth(1))
            .map(percent_decode)
            .unwrap_or_default();
        let rel = doc_id.strip_prefix(BASE).unwrap_or("").trim_start_matches('/').to_owned();
        match verb {
            "persisted" => Ok(json!({ "rows": [{ "uri": TREE_URI, "read": true, "write": true }] })),
            "rootInfo" => Ok(dir_row(BASE, "Notes")),
            "query" => match docs.iter().find(|(path, _)| path.eq_ignore_ascii_case(&rel)) {
                Some((_, true)) => Ok(dir_row(&doc_id, rel.rsplit('/').next().unwrap())),
                Some((_, false)) => Ok(file_row(&doc_id, rel.rsplit('/').next().unwrap(), 1, 1)),
                None => Err(CallError::Kotlin(KotlinKind::FileNotFound)),
            },
            "list" => {
                let rows: Vec<Value> = docs
                    .iter()
                    .filter(|(path, _)| match path.rsplit_once('/') {
                        Some((parent, _)) => parent == rel,
                        None => rel.is_empty(),
                    })
                    .map(|(path, is_dir)| {
                        let name = path.rsplit('/').next().unwrap();
                        let id = format!("{BASE}/{path}");
                        if *is_dir { dir_row(&id, name) } else { file_row(&id, name, 1, 1) }
                    })
                    .collect();
                Ok(json!({ "rows": rows }))
            }
            "openRead" => Ok(json!({ "fd": 0 })),
            _ => Err(CallError::Kotlin(KotlinKind::Io)),
        }
    })
}

#[test]
fn a_spelling_the_listing_does_not_name_is_not_found_whatever_the_provider_echoes() {
    let io = tree_io(case_folding_provider());
    let root = io.root().unwrap();
    // The true spellings answer.
    assert_eq!(io.stat(&root, "a.txt").unwrap().len, 1);
    assert_eq!(io.child_dir(&root, ".git"), Ok(vec![".git".to_owned()]));
    // A case variant is not a name `list` produced.
    assert_eq!(io.stat(&root, "A.TXT"), Err(TreeErr::NotFound));
    assert_eq!(io.child_dir(&root, ".GIT"), Err(TreeErr::NotFound));
    assert!(matches!(io.open_read(&root, "A.TXT"), Err(TreeErr::NotFound)));
    assert!(matches!(io.open_read(&root, "SUB"), Err(TreeErr::NotFound)));
    // Below a directory, in the parent's own listing.
    let git = io.child_dir(&root, ".git").unwrap();
    assert_eq!(io.stat(&git, "config").unwrap().len, 1);
    assert_eq!(io.stat(&git, "CONFIG"), Err(TreeErr::NotFound));
}

#[test]
fn a_tree_whose_grant_is_gone_is_revoked_at_the_root_and_a_denied_list_is_denied() {
    let gone = fn_transport(|verb, _| match verb {
        "persisted" => Ok(json!({ "rows": [] })),
        _ => Err(CallError::Kotlin(KotlinKind::Io)),
    });
    assert_eq!(tree_io(gone).root(), Err(TreeErr::Revoked));

    // Held, but without write: not usable.
    let read_only = fn_transport(|verb, _| match verb {
        "persisted" => Ok(json!({ "rows": [{ "uri": TREE_URI, "read": true, "write": false }] })),
        _ => Err(CallError::Kotlin(KotlinKind::Io)),
    });
    assert_eq!(tree_io(read_only).root(), Err(TreeErr::Revoked));

    // `list` of a directory the fake answers with a security rejection while the grant is held.
    let io = tree_io(tree_provider());
    assert_eq!(io.list(&vec!["sub".to_owned()]), Err(TreeErr::Denied));
}

#[cfg(unix)]
#[test]
fn open_read_adopts_the_descriptor_and_read_at_reads_like_pread() {
    use std::io::Write;
    use std::os::fd::IntoRawFd;

    let scratch = Scratch::new();
    let path = scratch.0.join("a.txt");
    fs::File::create(&path).unwrap().write_all(b"hello world").unwrap();
    let doc = wire::tree_and_document(AUTH, "primary:Notes", &["a.txt"]).unwrap().1;
    let root = wire::tree_and_document(AUTH, "primary:Notes", &[]).unwrap().1;
    let opened = path.clone();
    let transport = fn_transport(move |verb, args| match verb {
        "persisted" => Ok(json!({ "rows": [{ "uri": TREE_URI, "read": true, "write": true }] })),
        "rootInfo" => Ok(dir_row("primary:Notes", "Notes")),
        "list" if args["docUri"] == root.as_str() => Ok(json!({ "rows": [file_row("primary:Notes/a.txt", "a.txt", 11, 1)] })),
        "openRead" if args["docUri"] == doc.as_str() => Ok(json!({ "fd": fs::File::open(&opened).unwrap().into_raw_fd() })),
        _ => Err(CallError::Kotlin(KotlinKind::Io)),
    });
    let io = tree_io(transport);
    let root_dir = io.root().unwrap();
    let file = io.open_read(&root_dir, "a.txt").expect("open");
    let mut buf = [0u8; 5];
    assert_eq!(io.read_at(&file, 6, &mut buf), Ok(5));
    assert_eq!(&buf, b"world");
    assert_eq!(io.read_at(&file, 11, &mut buf), Ok(0), "0 is the end of the file");
}

// ---------------------------------------------------------------------------
// T-A12, T-A13, T-A14: the page cannot reach the plugin
// ---------------------------------------------------------------------------

const LOCAL_URL: &str = if cfg!(any(windows, target_os = "android")) { "http://tauri.localhost" } else { "tauri://localhost" };

/// Stands in for the plugin and records what the real handler answered.
struct Probe {
    handled: Arc<Mutex<Option<bool>>>,
}

impl<R: Runtime> Plugin<R> for Probe {
    fn name(&self) -> &'static str {
        PLUGIN_NAME
    }

    fn extend_api(&mut self, invoke: Invoke<R>) -> bool {
        let handled = refuse_page_invoke(invoke);
        *self.handled.lock().unwrap() = Some(handled);
        handled
    }
}

#[test]
fn saf_tree_page_handler_rejects_all() {
    for command in ["pick", "open", "openRead", "persisted", "takePersistable", "releasePersistable", "noBackupDir", "list", "query", "nothing"] {
        let handled = Arc::new(Mutex::new(None));
        let mut context = mock_context(noop_assets());
        context.config_mut().identifier = PKG.into();
        context
            .runtime_authority_mut()
            .__allow_command(format!("plugin:{PLUGIN_NAME}|{command}"), ExecutionContext::Local);
        let app = mock_builder().plugin(Probe { handled: Arc::clone(&handled) }).build(context).expect("the mock app builds");
        let webview = tauri::WebviewWindowBuilder::new(&app, "main", tauri::WebviewUrl::App("index.html".into()))
            .build()
            .expect("a mock webview");
        let answer = get_ipc_response(
            &webview,
            InvokeRequest {
                cmd: format!("plugin:{PLUGIN_NAME}|{command}"),
                callback: CallbackFn(0),
                error: CallbackFn(1),
                url: LOCAL_URL.parse().unwrap(),
                body: InvokeBody::Json(json!({ "uri": TREE_URI })),
                headers: tauri::http::HeaderMap::new(),
                invoke_key: INVOKE_KEY.to_string(),
            },
        );
        let refused = matches!(&answer, Err(value) if value.as_str().is_some_and(|text| text.starts_with("refused-saf:")));
        assert!(refused, "{command}: {answer:?}");
        assert!(!matches!(answer, Ok(InvokeResponseBody::Json(_))), "{command}");
        assert_eq!(*handled.lock().unwrap(), Some(true), "{command}: the handler answers true, so nothing falls through to Kotlin");
    }
}

#[test]
fn no_capability_names_saf_tree() {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("capabilities");
    let mut scanned = 0;
    for entry in fs::read_dir(&dir).expect("the capabilities directory") {
        let path = entry.unwrap().path();
        if path.extension().is_some_and(|ext| ext == "json") {
            let text = fs::read_to_string(&path).unwrap().to_lowercase();
            assert!(
                !text.contains("saf-tree") && !text.contains("saf_tree"),
                "{} names the saf-tree plugin",
                path.display()
            );
            scanned += 1;
        }
    }
    assert!(scanned >= 4, "the scan read the capability files: {scanned}");
}

// ---------------------------------------------------------------------------
// The read entry and the pick that re-binds (S2a)
// ---------------------------------------------------------------------------

fn walk_everything(
    handle: tauri::AppHandle<MockRuntime>,
    canon: String,
) -> Result<Vec<String>, Code> {
    run(super::plugin::read(handle, canon, |fs| {
        let caps = WalkCaps { max_files: 5000, max_bytes: 32 * 1024 * 1024, ms: 5000 };
        let reply = walk::walk_fenced(fs, fs.root_path(), "", caps, false, &Fence::Open)?;
        Ok(reply.files.into_iter().map(|file| file.rel).collect())
    }))
}

fn bound(rig: &Rig) -> String {
    rig.provider.world().picks.push_back(picked(TREE_URI, 3));
    let PickReply::Picked { canon, .. } = run(super::plugin::pick(rig.handle(), None)).expect("the pick binds") else {
        panic!("a bound tree")
    };
    canon
}

#[test]
fn a_read_walks_the_tree_through_the_real_composition() {
    let rig = rig();
    let canon = bound(&rig);
    assert_eq!(walk_everything(rig.handle(), canon), Ok(vec!["a.txt".to_owned(), "d1/b.txt".to_owned(), "d2/c.txt".to_owned()]));
}

#[test]
fn a_grant_released_while_lists_keep_answering_is_root_revoked_with_no_entries() {
    let rig = rig();
    let canon = bound(&rig);
    rig.provider.world().after_list = Some((2, AfterList::DropGrant));
    assert_eq!(walk_everything(rig.handle(), canon), Err(Code::RootRevoked));
    assert!(rig.provider.calls("list") >= 3, "the walk went on after the release, so only the recheck saw it");
}

#[test]
fn a_root_removed_while_the_walk_runs_is_root_missing_with_no_entries() {
    let rig = rig();
    let canon = bound(&rig);
    rig.provider.world().after_list = Some((2, AfterList::RemoveRoot));
    assert_eq!(walk_everything(rig.handle(), canon), Err(Code::RootMissing));
}

#[test]
fn a_canon_with_no_row_is_not_consented_and_reaches_no_provider_list() {
    let rig = rig();
    let unknown = "saf:00000000000000000000000000000000".to_owned();
    assert_eq!(walk_everything(rig.handle(), unknown), Err(Code::NotConsented));
    assert_eq!(rig.provider.calls("list"), 0);
    let canon = bound(&rig);
    run(super::plugin::forget(rig.handle(), canon.clone())).unwrap();
    assert_eq!(walk_everything(rig.handle(), canon), Err(Code::NotConsented));
    assert_eq!(rig.provider.calls("list"), 0);
}

#[test]
fn a_pick_with_replacing_re_binds_the_folder_it_names_and_nothing_else() {
    let rig = rig();
    let canon = bound(&rig);
    let rows = || match super::store::load(&rig.store()) {
        super::store::Load::Loaded(rows) => rows.len(),
        other => panic!("a readable store: {other:?}"),
    };

    // Without `replacing` the same tree is an overlap with its own row: no take, no release.
    rig.provider.world().picks.push_back(picked(TREE_URI, 3));
    assert_eq!(run(super::plugin::pick(rig.handle(), None)), Err(Code::Overlap));
    assert_eq!((rig.provider.calls("takePersistable"), rig.provider.calls("releasePersistable")), (1, 0));

    // With the row's own canon the pick re-binds it: same canon, one row, the grant still held.
    rig.provider.world().picks.push_back(picked(TREE_URI, 3));
    let reply = run(super::plugin::pick(rig.handle(), Some(canon.clone()))).expect("the re-pick binds");
    assert_eq!(reply, PickReply::Picked { canon: canon.clone(), label: "Notes".to_owned() });
    assert_eq!(rows(), 1);
    assert_eq!(rig.provider.world().persisted, vec![TREE_URI.to_owned()]);
    assert_eq!((rig.provider.calls("takePersistable"), rig.provider.calls("releasePersistable")), (1, 0));

    // A `replacing` that is not a well-formed canon is invalid before the picker opens.
    let picks_before = rig.provider.calls("pick");
    for bad in ["C:\\x", "saf:xyz", "saf:00000000000000000000000000000000x", ""] {
        rig.provider.world().picks.push_back(picked(TREE_URI, 3));
        assert_eq!(run(super::plugin::pick(rig.handle(), Some(bad.to_owned()))), Err(Code::Invalid), "{bad:?}");
    }
    assert_eq!(rig.provider.calls("pick"), picks_before, "the picker never opened");
}

#[cfg(feature = "measure")]
#[test]
fn the_measure_release_drops_the_grant_and_keeps_the_row() {
    let rig = rig();
    let canon = bound(&rig);
    assert_eq!(run(super::plugin::measure_release(rig.handle(), canon.clone())), Ok(0));
    assert!(rig.provider.world().persisted.is_empty());
    assert_eq!(run(super::plugin::check(rig.handle(), canon.clone())), Err(Code::RootRevoked), "the row stays");

    // A canon with no honoured row releases nothing.
    rig.provider.world().persisted.push(TREE_URI.to_owned());
    let unknown = "saf:00000000000000000000000000000000".to_owned();
    assert_eq!(run(super::plugin::measure_release(rig.handle(), unknown)), Ok(1));
    assert_eq!(rig.provider.world().persisted.len(), 1);
}
#[test]
fn forget_all_over_an_unusable_store_lets_the_next_pick_open_the_picker() {
    for bytes in [&b"not json"[..], br#"{"v":2,"trees":[]}"#] {
        let rig = rig();
        fs::write(rig.store(), bytes).unwrap();
        rig.provider.world().picks.push_back(picked(TREE_URI, 3));
        assert_eq!(run(super::plugin::pick(rig.handle(), None)), Err(Code::NotSaved));
        assert_eq!(rig.provider.calls("pick"), 0, "the picker stays closed over an unusable store");

        run(super::plugin::forget_all(rig.handle())).expect("forget all replaces the unusable store");
        let reply = run(super::plugin::pick(rig.handle(), None)).expect("the next pick binds");
        assert!(matches!(reply, PickReply::Picked { .. }));
        assert_eq!(rig.provider.calls("pick"), 1, "the picker opened once");
    }
}

// ---------------------------------------------------------------------------
// The sync folder through the plugin
// ---------------------------------------------------------------------------

const SYNC_DOC: &str = "primary:RisuSync";
const SYNC_URI: &str = "content://com.android.externalstorage.documents/tree/primary%3ARisuSync";

/// A rig whose app holds the sync state, with a `saf` record bound to `SYNC_DOC` in the
/// bytes the record writer pins, and the store holding its `sync` row, cut in half.
fn rig_bound_with_a_damaged_store() -> (Rig, String) {
    rig_bound_with_a_damaged_store_at(SYNC_DOC)
}

fn rig_bound_with_a_damaged_store_at(sync_doc: &str) -> (Rig, String) {
    let rig = rig();
    rig.app.manage(SyncState::new());
    let key = derive_key(AUTH, sync_doc).unwrap();
    let record = format!(
        r#"{{"v":1,"root":{{"kind":"saf","canon":"saf:{key}","label":"RisuSync","at":1767000000000}},"deviceTag":"0123abcd","folders":{{}}}}"#
    );
    fs::write(rig.no_backup.join(".sync-folder.json"), record).unwrap();
    let row = Row {
        key: key.clone(),
        use_: "sync".into(),
        authority: AUTH.into(),
        tree_doc_id: sync_doc.into(),
        at: 1_767_000_000_000,
    };
    update(&rig.store(), &RealOps, |mut rows| {
        rows.push(row);
        rows
    })
    .unwrap();
    let bytes = fs::read(rig.store()).unwrap();
    fs::write(rig.store(), &bytes[..bytes.len() / 2]).unwrap();
    rig.provider.world().persisted.push(uri_of(sync_doc));
    (rig, key)
}

#[test]
fn forget_all_over_an_unreadable_store_keeps_the_grant_of_the_bound_sync_folder() {
    let (rig, key) = rig_bound_with_a_damaged_store();
    run(super::plugin::forget_all(rig.handle())).expect("forget all");
    assert_eq!(rig.provider.world().persisted, vec![SYNC_URI.to_owned()], "the sync grant stays");
    let Load::Loaded(rows) = load(&rig.store()) else { panic!("a readable store") };
    assert_eq!(rows.len(), 1);
    assert_eq!((rows[0].use_.as_str(), rows[0].key.as_str(), rows[0].tree_doc_id.as_str()), ("sync", key.as_str(), SYNC_DOC));
}

#[test]
fn forget_all_over_an_unreadable_store_writes_nothing_when_the_grants_cannot_be_read() {
    let (rig, _) = rig_bound_with_a_damaged_store();
    let damaged = fs::read(rig.store()).unwrap();
    rig.provider.world().persisted_fails = true;
    assert_eq!(run(super::plugin::forget_all(rig.handle())), Err(Code::Io));
    assert_eq!(fs::read(rig.store()).unwrap(), damaged, "nothing was written");
    assert_eq!(rig.provider.calls("releasePersistable"), 0);
}

/// A rig whose app holds the sync state.
fn sync_rig() -> Rig {
    let rig = rig();
    rig.app.manage(SyncState::new());
    rig
}

fn record_of(rig: &Rig) -> RecordV1 {
    match read_record(&RealOps, &rig.no_backup.join(".sync-folder.json")) {
        RecordState::Ok(record) => record,
        other => panic!("expected an Ok record, got {other:?}"),
    }
}

/// The sync pick of a phone with the picker answering the tree of `tree_doc_id`.
fn pick_phone(rig: &Rig, uri: &str, flags: i64) -> Result<SyncPickReply, PhonePickCode> {
    rig.provider.world().picks.push_back(picked(uri, flags));
    run(phone_pick(rig.handle()))
}

fn uri_of(tree_doc_id: &str) -> String {
    format!("content://{AUTH}/tree/{}", super::uri::encode_component(tree_doc_id))
}

#[test]
fn a_phone_pick_puts_the_record_in_the_no_backup_directory_and_forget_clears_it() {
    let rig = sync_rig();
    let reply = pick_phone(&rig, SYNC_URI, 3).expect("the pick binds");
    assert_eq!(
        reply,
        SyncPickReply::Picked { label: "RisuSync".into(), overlap: false, page_reach: false, drive_root: false }
    );
    let data = rig.app.path().app_local_data_dir().unwrap();
    assert!(rig.no_backup.join(".sync-folder.json").is_file());
    assert!(!data.join(".sync-folder.json").exists(), "nothing in the app data directory");
    let root = record_of(&rig).root.expect("a root");
    assert_eq!((root.kind.as_str(), root.label.as_str()), ("saf", "RisuSync"));
    assert_eq!(key_of_canon(&root.canon), derive_key(AUTH, SYNC_DOC).as_deref());

    assert_eq!(run(phone_forget(rig.handle())), Ok(crate::sync_folder::pick::EmptyReply {}));
    assert_eq!(record_of(&rig).root, None);
    assert!(rig.provider.world().persisted.is_empty());
    assert!(matches!(load(&rig.store()), Load::Loaded(rows) if rows.is_empty()));
}

#[test]
fn a_cancelled_phone_pick_binds_nothing() {
    let rig = sync_rig();
    rig.provider.world().picks.push_back(Ok(json!({ "cancelled": true })));
    assert_eq!(run(phone_pick(rig.handle())), Ok(SyncPickReply::Cancelled { cancelled: true }));
    assert!(!rig.store().exists() && !rig.no_backup.join(".sync-folder.json").exists());
}

#[test]
fn a_phone_pick_and_forget_during_a_run_or_over_an_unreadable_store_change_nothing() {
    let rig = sync_rig();
    pick_phone(&rig, SYNC_URI, 3).expect("the first pick binds");
    let record = fs::read(rig.no_backup.join(".sync-folder.json")).unwrap();
    let store = fs::read(rig.store()).unwrap();
    let state = rig.app.state::<SyncState>();
    {
        let _run = state.begin_run().unwrap();
        assert_eq!(pick_phone(&rig, TREE_URI, 3), Err(PhonePickCode::Sync(SyncCode::Busy)));
        assert_eq!(run(phone_forget(rig.handle())), Err(SyncCode::Busy));
    }
    assert_eq!(rig.provider.calls("pick"), 1, "the picker did not open during the run");
    assert_eq!(fs::read(rig.no_backup.join(".sync-folder.json")).unwrap(), record);
    assert_eq!(fs::read(rig.store()).unwrap(), store);

    for bytes in [&b"not json"[..], br#"{"v":2,"trees":[]}"#] {
        fs::write(rig.store(), bytes).unwrap();
        assert_eq!(pick_phone(&rig, TREE_URI, 3), Err(PhonePickCode::Sync(SyncCode::Io)));
    }
    assert_eq!(rig.provider.calls("pick"), 1, "the picker did not open over an unreadable store");
}

#[test]
fn a_phone_accepts_credential_named_folders_as_the_sync_folder_and_opens_them() {
    for name in [".ssh", ".gnupg", ".aws", ".git", ".docker"] {
        let rig = sync_rig();
        let doc = format!("primary:{name}");
        let reply = pick_phone(&rig, &uri_of(&doc), 3).unwrap_or_else(|code| panic!("{name}: {code:?}"));
        assert!(matches!(reply, SyncPickReply::Picked { label, .. } if label == name), "{name}");
        let key = derive_key(AUTH, &doc).unwrap();
        let tree = super::plugin::tree_of_key(&rig.handle(), &key).unwrap().expect("a held tree");
        let tag = Tag8::parse("0123abcd").unwrap();
        let transport = rig.provider.clone() as Arc<dyn Transport>;
        assert!(SafSink::open(transport, LONG, &tree.0, &tree.1, tag).is_ok(), "{name}");
    }
}

#[test]
fn a_phone_pick_of_a_folder_that_overlaps_a_workspace_binds_and_says_so() {
    const WORK: &str = "primary:Notes/d1";
    let cases = [
        (WORK, true),
        ("primary:Notes/d1/inner", true),
        ("primary:Notes", true),
        ("primary:Notes/d2", false),
    ];
    for (chosen, overlap) in cases {
        let rig = sync_rig();
        rig.provider.world().picks.push_back(picked(&uri_of(WORK), 3));
        run(super::plugin::pick(rig.handle(), None)).expect("the workspace pick binds");
        let label = chosen.rsplit(['/', ':']).next().unwrap().to_owned();
        assert_eq!(
            pick_phone(&rig, &uri_of(chosen), 3),
            Ok(SyncPickReply::Picked { label, overlap, page_reach: false, drive_root: false }),
            "{chosen}"
        );
    }
}

#[test]
fn a_phone_refuses_places_it_cannot_sync_to_and_takes_nothing() {
    let rig = sync_rig();
    let places = [
        "content://com.google.android.apps.docs.storage/tree/acc%3D1".to_owned(),
        "content://com.android.providers.downloads.documents/tree/downloads".to_owned(),
        uri_of("home:Docs"),
        uri_of("primary:"),
        uri_of("1A2B-3C4D:"),
        uri_of("0000-FFFF:"),
        uri_of("abc123:Docs"),
    ];
    for uri in places {
        assert_eq!(pick_phone(&rig, &uri, 3), Err(PhonePickCode::PickPlace), "{uri}");
    }
    assert_eq!(pick_phone(&rig, &uri_of("primary:Android/data"), 3), Err(PhonePickCode::Sync(SyncCode::AppData)));
    assert_eq!(pick_phone(&rig, SYNC_URI, 1), Err(PhonePickCode::Sync(SyncCode::Unusable)));
    rig.provider.world().take_fails = true;
    assert_eq!(pick_phone(&rig, SYNC_URI, 3), Err(PhonePickCode::Sync(SyncCode::Unusable)));
    assert_eq!(rig.provider.calls("takePersistable"), 1, "only the take that failed");
    assert!(rig.provider.world().persisted.is_empty() && !rig.store().exists());

    assert_eq!(PhonePickCode::PickPlace.as_str(), "pick-place");
    assert_eq!(PhonePickCode::Sync(SyncCode::Busy).as_str(), "busy");
    assert_eq!(SyncCode::ALL.len(), 8);
}

// ---------------------------------------------------------------------------
// A workspace folder around the sync folder
// ---------------------------------------------------------------------------

/// `walk_everything` under the fence of the folder's own check, as the walk command does.
fn walk_allowed(rig: &Rig, canon: &str) -> Result<Vec<String>, Code> {
    run(super::plugin::read(rig.handle(), canon.to_owned(), |fs| {
        let caps = WalkCaps { max_files: 5000, max_bytes: 32 * 1024 * 1024, ms: 5000 };
        let reply = walk::walk_fenced(fs, fs.root_path(), "", caps, false, fs.fence())?;
        Ok(reply.files.into_iter().map(|file| file.rel).collect())
    }))
}

#[test]
fn a_phone_workspace_reads_around_its_sync_folder_and_is_free_once_it_is_forgotten() {
    let rig = sync_rig();
    let canon = bound(&rig);
    pick_phone(&rig, &uri_of("primary:Notes/d1"), 3).expect("a sync folder inside the workspace");
    assert_eq!(walk_allowed(&rig, &canon), Ok(vec!["a.txt".to_owned(), "d2/c.txt".to_owned()]));

    pick_phone(&rig, TREE_URI, 3).expect("the workspace folder as the sync folder");
    assert_eq!(walk_allowed(&rig, &canon), Err(Code::SyncFolder));

    run(phone_forget(rig.handle())).expect("forget");
    let all = vec!["a.txt".to_owned(), "d1/b.txt".to_owned(), "d2/c.txt".to_owned()];
    assert_eq!(walk_allowed(&rig, &canon), Ok(all));
}

#[test]
fn the_sync_record_fences_a_workspace_though_the_store_lost_its_row() {
    let (rig, _) = rig_bound_with_a_damaged_store_at("primary:Notes/d1");
    rig.provider.world().persisted.clear();
    run(super::plugin::forget_all(rig.handle())).expect("forget all");
    assert!(matches!(load(&rig.store()), Load::Loaded(rows) if rows.is_empty()), "no sync row is left");

    let canon = bound(&rig);
    assert_eq!(walk_allowed(&rig, &canon), Ok(vec!["a.txt".to_owned(), "d2/c.txt".to_owned()]));
}
