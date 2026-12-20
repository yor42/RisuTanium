//! Guards of the pure half of `saf_tree`. They are new-contract guards: the module has
//! no earlier version to fail against.

use std::fs;
use std::path::{Path, PathBuf};

use super::key::{canon, derive_key, derive_key_hex, frozen_fold, is_volume, key_of_canon, split_tree_doc_id};
use super::store::{
    decode, encode, find_tree, forget_all, honours, honoured, load, store_path, update, without_folder_key, Decoded, Load,
    Row, StoreError, EMPTY_V1, STORE_FILE_NAME, STORE_TEMPS,
};
use super::fake::{dir_entry, file_entry, FakeTree};
use super::tree_io::{map_kotlin_error, tree_err_code, KotlinKind, TreeErr, TreeIo};
use super::uri::{document_uri, encode_component};
use super::{EXTERNAL_STORAGE_AUTHORITY, USE_FOLDER};
use crate::durable_write::RealOps;
use crate::folder_fs::roots::{is_roots_temp_name, roots_temp_name};
use crate::folder_fs::Code;

const AUTH: &str = EXTERNAL_STORAGE_AUTHORITY;
const KEY_A: &str = "254127f6d82f5e0605310765d97f2054";
const KEY_B: &str = "184fdfe19549c6e2450d4a3ec75a7939";
const KEY_C: &str = "cf0ee088defd029a41e3372ea7ca2788";

struct Scratch(PathBuf);

impl Scratch {
    fn new() -> Scratch {
        let dir = std::env::temp_dir().join(format!("risu-saf-tree-{}", uuid::Uuid::new_v4().simple()));
        fs::create_dir_all(&dir).unwrap();
        Scratch(dir)
    }

    fn file(&self) -> PathBuf {
        self.0.join(STORE_FILE_NAME)
    }
}

impl Drop for Scratch {
    fn drop(&mut self) {
        if self.0.starts_with(std::env::temp_dir()) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }
}

fn row(key: &str, use_: &str, authority: &str, tree_doc_id: &str, at: u64) -> Row {
    Row { key: key.into(), use_: use_.into(), authority: authority.into(), tree_doc_id: tree_doc_id.into(), at }
}

fn folder(key: &str, tree_doc_id: &str) -> Row {
    row(key, USE_FOLDER, AUTH, tree_doc_id, 1_700_000_000_000)
}

fn names_in(dir: &Path) -> Vec<String> {
    let mut names: Vec<String> = fs::read_dir(dir).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).collect();
    names.sort();
    names
}

// ---------------------------------------------------------------------------
// T-A11: key derivation
// ---------------------------------------------------------------------------

/// A compatibility guard, not a behaviour test: the keys leave the store (the page's
/// bindings record and its undo journal) and travel in backups, so these outputs must
/// never change. The values were computed independently of this implementation, with
/// SHA-256 over `risu-saf-tree-key-v1\n<authority>\n<volume>:<folded path>`. A failure here
/// means a derivation change that would silently re-key every stored tree.
#[test]
fn saf_key_golden_vectors() {
    let upper = '\u{3a3}';
    let sigma = '\u{3c3}';
    let final_sigma = '\u{3c2}';
    let cases: [(&str, &str, &str, &str); 8] = [
        (AUTH, "primary", "download", "254127f6d82f5e0605310765d97f2054"),
        (AUTH, "primary", "\u{e4}pfel/\u{f6}l", "184fdfe19549c6e2450d4a3ec75a7939"),
        (AUTH, "primary", &format!("\u{3bf}\u{3b4}\u{3bf}{sigma}"), "cf0ee088defd029a41e3372ea7ca2788"),
        (AUTH, "1A2B-3C4D", "documents", "e330c85861518c813064d70de7392e96"),
        (AUTH, "primary", "", "aafe7e80944ba6be46bdcdc58325ea75"),
        (AUTH, "primary", "stra\u{df}e", "637d5d4eb2f8d88d327f654cca5fcc37"),
        ("com.example.provider", "primary", "download", "b3b22709b462fbf346f3a9be61beb914"),
        (AUTH, "primary", "documents/sub", "e345a75dbd028df01ae895c5b42e7948"),
    ];
    for (authority, volume, path, expected) in cases {
        assert_eq!(derive_key_hex(authority, volume, path), expected, "{authority} {volume} {path:?}");
    }
    // Case variants, including non-ASCII pairs and the final sigma, reach those vectors.
    let variants: [(&str, &str, &str); 6] = [
        ("primary", "Download", KEY_A),
        ("primary", "DOWNLOAD", KEY_A),
        ("primary", "\u{c4}pfel/\u{d6}L", KEY_B),
        ("primary", &format!("\u{39f}\u{394}\u{39f}{upper}"), KEY_C),
        ("primary", &format!("\u{3bf}\u{3b4}\u{3bf}{final_sigma}"), KEY_C),
        ("primary", &format!("\u{39f}\u{394}\u{39f}{final_sigma}"), KEY_C),
    ];
    for (volume, path, expected) in variants {
        assert_eq!(derive_key_hex(AUTH, volume, path), expected, "{path:?}");
    }
    assert_eq!(derive_key(AUTH, "primary:Download").as_deref(), Some(KEY_A));
}

#[test]
fn saf_key_fold_is_context_free_and_maps_final_sigma() {
    assert_eq!(frozen_fold("\u{3c2}"), "\u{3c3}");
    assert_eq!(frozen_fold("\u{3a3}"), "\u{3c3}");
    // Alone, a capital sigma would lowercase to final sigma under `str::to_lowercase`.
    assert_eq!(frozen_fold("\u{39f}\u{3a3}"), "\u{3bf}\u{3c3}");
    assert_eq!(frozen_fold("A\u{c4}"), "a\u{e4}");
}

#[test]
fn saf_key_volume_and_authority_are_part_of_the_key() {
    let primary = derive_key(AUTH, "primary:Documents").unwrap();
    let card = derive_key(AUTH, "1A2B-3C4D:Documents").unwrap();
    assert_ne!(primary, card);
    assert_ne!(card, derive_key(AUTH, "5E6F-7A8B:Documents").unwrap());
    assert_ne!(primary, derive_key("com.example.provider", "primary:Documents").unwrap());
    // The volume is verbatim: no folding on it.
    assert_ne!(derive_key_hex(AUTH, "1A2B-3C4D", "x"), derive_key_hex(AUTH, "1a2b-3c4d", "x"));
}

#[test]
fn saf_key_volume_shapes() {
    for good in ["primary", "1A2B-3C4D", "0000-FFFF"] {
        assert!(is_volume(good), "{good}");
    }
    for bad in ["", "Primary", "1a2b-3c4d", "1A2B3C4D", "1A2B-3C4", "1A2B-3C4DE", "home", "1A2G-3C4D"] {
        assert!(!is_volume(bad), "{bad}");
    }
    assert_eq!(split_tree_doc_id("primary:a:b"), Some(("primary", "a:b")));
    assert_eq!(split_tree_doc_id("primary:"), Some(("primary", "")));
    assert_eq!(split_tree_doc_id("noColon"), None);
    assert_eq!(split_tree_doc_id("home:docs"), None);
    assert_eq!(derive_key(AUTH, "home:docs"), None);
}

#[test]
fn saf_key_canon_form() {
    assert_eq!(canon(KEY_A), format!("saf:{KEY_A}"));
    assert_eq!(key_of_canon(&canon(KEY_A)), Some(KEY_A));
    assert_eq!(key_of_canon(KEY_A), None);
    assert_eq!(key_of_canon("saf:"), None);
    assert_eq!(key_of_canon(&format!("saf:{}", KEY_A.to_uppercase())), None);
    assert_eq!(key_of_canon(&format!("saf:{}0", KEY_A)), None);
}

// ---------------------------------------------------------------------------
// T-A1: codec
// ---------------------------------------------------------------------------

fn sample_rows() -> Vec<Row> {
    vec![
        folder(KEY_A, "primary:Download"),
        row(KEY_B, "folder", AUTH, "1A2B-3C4D:Pictures/Sub dir", 42),
    ]
}

#[test]
fn saf_store_codec_round_trip_and_exact_bytes() {
    let rows = sample_rows();
    let bytes = encode(&rows);
    assert_eq!(
        String::from_utf8(bytes.clone()).unwrap(),
        format!(
            "{{\"v\":1,\"trees\":[{{\"key\":\"{KEY_A}\",\"use\":\"folder\",\"authority\":\"{AUTH}\",\"treeDocId\":\"primary:Download\",\"at\":1700000000000}},\
             {{\"key\":\"{KEY_B}\",\"use\":\"folder\",\"authority\":\"{AUTH}\",\"treeDocId\":\"1A2B-3C4D:Pictures/Sub dir\",\"at\":42}}]}}"
        )
    );
    assert_eq!(decode(&bytes), Decoded::Rows(rows));
    assert_eq!(decode(EMPTY_V1), Decoded::Rows(Vec::new()));
    assert_eq!(encode(&[]), EMPTY_V1);
}

fn with(replace_from: &str, replace_to: &str) -> Vec<u8> {
    let text = String::from_utf8(encode(&sample_rows())).unwrap();
    assert!(text.contains(replace_from), "{replace_from}");
    text.replacen(replace_from, replace_to, 1).into_bytes()
}

#[test]
fn saf_store_codec_refuses_every_structural_violation() {
    let one = |row: &str| format!("{{\"v\":1,\"trees\":[{row}]}}").into_bytes();
    let good_row = format!("{{\"key\":\"{KEY_A}\",\"use\":\"folder\",\"authority\":\"{AUTH}\",\"treeDocId\":\"primary:x\",\"at\":1}}");
    assert!(matches!(decode(&one(&good_row)), Decoded::Rows(_)));

    let negatives: Vec<(&str, Vec<u8>)> = vec![
        ("unknown row key", with("\"at\":42", "\"at\":42,\"extra\":1")),
        ("unknown top key", with("{\"v\":1,", "{\"v\":1,\"other\":[],")),
        ("v zero", with("\"v\":1", "\"v\":0")),
        ("v float", with("\"v\":1", "\"v\":1.0")),
        ("v string", with("\"v\":1", "\"v\":\"1\"")),
        ("v negative", with("\"v\":1", "\"v\":-1")),
        ("upper-case hex", with(KEY_A, &KEY_A.to_uppercase())),
        ("short key", with(KEY_A, &KEY_A[..31])),
        ("long key", with(KEY_A, &format!("{KEY_A}0"))),
        ("non-hex key", with(KEY_A, "g54127f6d82f5e0605310765d97f2054")),
        ("empty use", with("\"use\":\"folder\",\"authority\":\"com.android.externalstorage.documents\",\"treeDocId\":\"primary:Download\"", "\"use\":\"\",\"authority\":\"com.android.externalstorage.documents\",\"treeDocId\":\"primary:Download\"")),
        ("use with digit", with("\"use\":\"folder\",\"authority\":\"com.android.externalstorage.documents\",\"treeDocId\":\"primary:Download\"", "\"use\":\"folder2\",\"authority\":\"com.android.externalstorage.documents\",\"treeDocId\":\"primary:Download\"")),
        ("use upper", with("\"use\":\"folder\",\"authority\":\"com.android.externalstorage.documents\",\"treeDocId\":\"primary:Download\"", "\"use\":\"Folder\",\"authority\":\"com.android.externalstorage.documents\",\"treeDocId\":\"primary:Download\"")),
        ("use too long", with("\"use\":\"folder\",\"authority\":\"com.android.externalstorage.documents\",\"treeDocId\":\"primary:Download\"", &format!("\"use\":\"{}\",\"authority\":\"com.android.externalstorage.documents\",\"treeDocId\":\"primary:Download\"", "a".repeat(33)))),
        ("negative at", with("\"at\":42", "\"at\":-42")),
        ("string at", with("\"at\":42", "\"at\":\"42\"")),
        ("fractional at", with("\"at\":42", "\"at\":42.5")),
        ("null authority", with(&format!("\"authority\":\"{AUTH}\",\"treeDocId\":\"1A2B"), "\"authority\":null,\"treeDocId\":\"1A2B")),
        ("empty authority", with(&format!("\"authority\":\"{AUTH}\",\"treeDocId\":\"1A2B"), "\"authority\":\"\",\"treeDocId\":\"1A2B")),
        ("empty tree id", with("\"treeDocId\":\"1A2B-3C4D:Pictures/Sub dir\"", "\"treeDocId\":\"\"")),
        ("missing at", with(",\"at\":42", "")),
        ("missing trees", b"{\"v\":1}".to_vec()),
        ("trees not a list", b"{\"v\":1,\"trees\":{}}".to_vec()),
        ("top-level array", b"[]".to_vec()),
        ("top-level null", b"null".to_vec()),
        ("not json", b"{\"v\":1,".to_vec()),
        ("empty file", Vec::new()),
        ("duplicate use and key", one(&format!("{good_row},{good_row}"))),
    ];
    for (label, bytes) in negatives {
        assert_eq!(decode(&bytes), Decoded::Unparsable, "{label}");
    }
}

#[test]
fn saf_store_codec_newer_version_is_its_own_state() {
    assert_eq!(decode(b"{\"v\":2,\"trees\":[]}"), Decoded::Newer);
    // A newer file need not match this version's row shape.
    assert_eq!(decode(b"{\"v\":3,\"trees\":[{\"anything\":true}],\"more\":1}"), Decoded::Newer);
    assert_eq!(decode(b"{\"v\":2}"), Decoded::Newer);
    assert_eq!(decode(b"[2]"), Decoded::Unparsable);
}

#[test]
fn saf_store_codec_uniqueness_is_use_and_key() {
    let a = row(KEY_A, "folder", AUTH, "primary:x", 1);
    let b = row(KEY_A, "sync", AUTH, "primary:x", 2);
    let bytes = encode(&[a.clone(), b.clone()]);
    assert_eq!(decode(&bytes), Decoded::Rows(vec![a.clone(), b]));
    let same_use_other_tree = row(KEY_A, "folder", AUTH, "primary:y", 3);
    assert_eq!(decode(&encode(&[a, same_use_other_tree])), Decoded::Unparsable);
}

#[test]
fn saf_store_codec_checks_structure_not_meaning_and_never_recomputes_keys() {
    // A tree id without a colon, another authority and a key that is not the derived
    // one all load: whether a row is honoured is `honours`, and the stored key rules.
    let odd = [
        row(KEY_A, "folder", "com.example.provider", "no-colon-id", 1),
        row(KEY_B, "folder", AUTH, "primary:Download", 2),
        row(KEY_C, "folder", AUTH, "weirdvol:x", 3),
    ];
    assert_ne!(derive_key(AUTH, "primary:Download").as_deref(), Some(KEY_B));
    assert_eq!(decode(&encode(&odd)), Decoded::Rows(odd.to_vec()));
}

#[test]
fn saf_store_honour_rule() {
    assert!(honours(&folder(KEY_A, "primary:Download")));
    assert!(honours(&folder(KEY_A, "primary:")));
    assert!(honours(&folder(KEY_A, "1A2B-3C4D:Music/x")));
    assert!(!honours(&row(KEY_A, "sync", AUTH, "primary:x", 1)));
    assert!(!honours(&row(KEY_A, "folder", "com.example.provider", "primary:x", 1)));
    assert!(!honours(&folder(KEY_A, "no-colon")));
    assert!(!honours(&folder(KEY_A, "home:x")));
    assert!(!honours(&folder(KEY_A, "1a2b-3c4d:x")));
    let rows = [folder(KEY_A, "primary:a"), row(KEY_B, "sync", AUTH, "primary:b", 1), folder(KEY_C, "bad:c")];
    let keys: Vec<&str> = honoured(&rows).map(|r| r.key.as_str()).collect();
    assert_eq!(keys, [KEY_A]);
}

#[test]
fn saf_store_find_tree_compares_identity_not_key() {
    let rows = [row(KEY_B, "folder", AUTH, "primary:Download", 1), row(KEY_C, "sync", AUTH, "primary:Download", 2)];
    assert_eq!(find_tree(&rows, "folder", AUTH, "primary:Download").map(|r| r.key.as_str()), Some(KEY_B));
    assert_eq!(find_tree(&rows, "sync", AUTH, "primary:Download").map(|r| r.key.as_str()), Some(KEY_C));
    assert!(find_tree(&rows, "folder", AUTH, "primary:download").is_none());
    assert!(find_tree(&rows, "folder", "other", "primary:Download").is_none());
}

#[test]
fn saf_store_temp_name_stays_off_the_roots_sweep() {
    for _ in 0..8 {
        let name = STORE_TEMPS.name();
        assert!(name.starts_with(".folder-roots-saf-"), "{name}");
        assert!(STORE_TEMPS.matches(&name));
        assert!(!is_roots_temp_name(&name), "{name}");
        assert!(!STORE_TEMPS.matches(&roots_temp_name()));
    }
    assert!(!STORE_TEMPS.matches(".folder-roots-0123456789abcdef.tmp"));
    assert!(!STORE_TEMPS.matches(STORE_FILE_NAME));
}

// ---------------------------------------------------------------------------
// T-A2: an unusable store is kept byte-equal
// ---------------------------------------------------------------------------

#[test]
fn saf_store_load_states() {
    let dir = Scratch::new();
    assert_eq!(load(&dir.file()), Load::Missing);
    assert_eq!(Load::Missing.rows(), Some(&[][..]));
    fs::write(dir.file(), encode(&sample_rows())).unwrap();
    assert_eq!(load(&dir.file()), Load::Loaded(sample_rows()));
    fs::write(dir.file(), b"junk").unwrap();
    assert_eq!(load(&dir.file()), Load::Unparsable);
    assert!(load(&dir.file()).rows().is_none());
    fs::write(dir.file(), b"{\"v\":9,\"trees\":[]}").unwrap();
    assert_eq!(load(&dir.file()), Load::Newer);
    assert!(load(&dir.file()).rows().is_none());
    // A read error that is not NotFound is its own state, never Missing.
    fs::remove_file(dir.file()).unwrap();
    fs::create_dir(dir.file()).unwrap();
    assert!(matches!(load(&dir.file()), Load::ReadFailed(_)));
    assert!(load(&dir.file()).rows().is_none());
}

#[test]
fn saf_store_unreadable_kept_byte_equal() {
    for (label, bytes) in [("unparsable", &b"{\"v\":1,\"trees\":[{\"x\":1}]}"[..]), ("newer", &b"{\"v\":2,\"trees\":[]}"[..])] {
        let dir = Scratch::new();
        fs::write(dir.file(), bytes).unwrap();
        let mut called = false;
        let result = update(&dir.file(), &RealOps, |rows| {
            called = true;
            rows
        });
        assert_eq!(result, Err(StoreError::Unreadable), "{label}");
        assert!(!called, "{label}: the change ran on an unusable store");
        assert_eq!(fs::read(dir.file()).unwrap(), bytes, "{label}");
        assert_eq!(names_in(&dir.0), [STORE_FILE_NAME], "{label}: no temp left behind");
        // Only forget_all replaces it.
        forget_all(&dir.file(), &RealOps).unwrap();
        assert_eq!(fs::read(dir.file()).unwrap(), EMPTY_V1, "{label}");
        assert_eq!(load(&dir.file()), Load::Loaded(Vec::new()));
        assert!(update(&dir.file(), &RealOps, |mut rows| {
            rows.push(folder(KEY_A, "primary:x"));
            rows
        })
        .is_ok());
    }
}

#[test]
fn saf_store_read_failure_answers_read_failed_and_writes_nothing() {
    let dir = Scratch::new();
    fs::create_dir(dir.file()).unwrap();
    let result = update(&dir.file(), &RealOps, |rows| rows);
    assert_eq!(result, Err(StoreError::ReadFailed));
    assert!(dir.file().is_dir());
    assert_eq!(names_in(&dir.0), [STORE_FILE_NAME]);
}

#[test]
fn saf_store_update_creates_a_missing_store_and_replaces_a_loaded_one() {
    let dir = Scratch::new();
    let written = update(&dir.file(), &RealOps, |rows| {
        assert!(rows.is_empty());
        sample_rows()
    })
    .unwrap();
    assert_eq!(written, sample_rows());
    assert_eq!(fs::read(dir.file()).unwrap(), encode(&sample_rows()));
    let written = update(&dir.file(), &RealOps, |rows| without_folder_key(rows, KEY_A)).unwrap();
    assert_eq!(written, vec![sample_rows().remove(1)]);
    assert_eq!(load(&dir.file()), Load::Loaded(written));
    assert_eq!(names_in(&dir.0), [STORE_FILE_NAME]);
}

// ---------------------------------------------------------------------------
// T-A3: unknown-use rows
// ---------------------------------------------------------------------------

#[test]
fn saf_unknown_use_rows_kept_unhonoured() {
    let dir = Scratch::new();
    let sync = row(KEY_A, "sync", AUTH, "primary:Backups", 7);
    // The same key under the folder use: removing the folder row must leave the other.
    let folder_same_key = folder(KEY_A, "primary:Backups");
    let future = row(KEY_C, "x-future", "com.example.provider", "opaque", 9);
    fs::write(dir.file(), encode(&[sync.clone(), folder_same_key.clone(), future.clone()])).unwrap();

    let written = update(&dir.file(), &RealOps, |rows| without_folder_key(rows, KEY_A)).unwrap();
    assert_eq!(written, vec![sync.clone(), future.clone()]);
    let reread = match load(&dir.file()) {
        Load::Loaded(rows) => rows,
        other => panic!("{other:?}"),
    };
    assert_eq!(reread, vec![sync, future]);
    assert_eq!(honoured(&reread).count(), 0);
    // The kept rows come back byte for byte.
    assert_eq!(fs::read(dir.file()).unwrap(), encode(&reread));
}

// ---------------------------------------------------------------------------
// T-A22: the store path
// ---------------------------------------------------------------------------

#[test]
fn saf_store_path_in_no_backup() {
    let data = std::env::temp_dir().join("risu-saf-data");
    let inside = data.join("no_backup");
    let expected = inside.join(STORE_FILE_NAME);
    assert_eq!(store_path(inside.to_str().unwrap(), &data), Ok(expected));
    // Deeper is still under.
    assert!(store_path(data.join("a").join("b").to_str().unwrap(), &data).is_ok());
    // The result is the reported directory, never the data directory joined with the name.
    assert_ne!(store_path(inside.to_str().unwrap(), &data).unwrap(), data.join(STORE_FILE_NAME));

    let outside = std::env::temp_dir().join("risu-saf-other").join("no_backup");
    assert_eq!(store_path(outside.to_str().unwrap(), &data), Err(Code::Io));
    // A sibling whose name starts with the data directory's name is not under it.
    let sibling = format!("{}-evil", data.to_str().unwrap());
    assert_eq!(store_path(&sibling, &data), Err(Code::Io));
    assert_eq!(store_path(data.to_str().unwrap(), &data), Err(Code::Io));
    for relative in ["", "no_backup", "./no_backup", "../no_backup"] {
        assert_eq!(store_path(relative, &data), Err(Code::Io), "{relative:?}");
    }
    let dotted = format!("{}/x/../..", inside.to_str().unwrap());
    assert_eq!(store_path(&dotted, &data), Err(Code::Io));
    let dotted_inside = format!("{}/./x", inside.to_str().unwrap());
    assert_eq!(store_path(&dotted_inside, &data), Err(Code::Io));
    assert_eq!(store_path(inside.to_str().unwrap(), Path::new("relative-data")), Err(Code::Io));
}

// ---------------------------------------------------------------------------
// T-A10: the document URI builder
// ---------------------------------------------------------------------------

const TREE: &str = "primary:Download";
const ENCODE: &str = include_str!("../../gen/android/app/src/test/resources/saf-tree-v1/encode.txt");

/// The expected strings are the shared `encode.txt` table, written out by hand from
/// Android's `Uri.encode` rule, not produced by `encode_component`.
#[test]
fn saf_uri_builder_encoding_and_bad_segments() {
    let mut rows = 0;
    for line in ENCODE.lines().map(|line| line.trim_end_matches('\r')).filter(|line| !line.is_empty() && !line.starts_with('#')) {
        let columns: Vec<&str> = line.split('\t').collect();
        assert_eq!(columns.len(), 3, "a row is tree, names, uri: {line:?}");
        let names: Vec<&str> = if columns[1].is_empty() { Vec::new() } else { columns[1].split('/').collect() };
        assert_eq!(document_uri(AUTH, columns[0], &names).unwrap(), columns[2], "{line:?}");
        rows += 1;
    }
    assert!(rows >= 10, "the table was read");

    // Android's own rule gives back exactly the intended document id.
    let uri = document_uri(AUTH, TREE, &["x%2F.ssh%2Fid_rsa"]).unwrap();
    assert_eq!(
        crate::fs_guard::android_path_segments(&uri).unwrap(),
        ["tree", TREE, "document", "primary:Download/x%2F.ssh%2Fid_rsa"]
    );

    // Refused before anything is built.
    for bad in [".", "..", "", "a/b", "/", "a:b", ":", "q?.txt", "a\\b", "a*b", "trail.", "trail ", "con", "a\u{1}b"] {
        assert_eq!(document_uri(AUTH, TREE, &[bad]), Err(Code::Invalid), "{bad:?}");
        assert_eq!(document_uri(AUTH, TREE, &["ok", bad]), Err(Code::Invalid), "ok/{bad:?}");
    }
    assert_eq!(document_uri(AUTH, TREE, &vec!["d"; 33]), Err(Code::Invalid));
    assert!(document_uri(AUTH, TREE, &vec!["d"; 32]).is_ok());
    for bad_authority in ["", "a/b", "a b", "a@b", "a?b", "a#b", "h\u{e9}"] {
        assert_eq!(document_uri(bad_authority, TREE, &["x"]), Err(Code::Invalid), "{bad_authority:?}");
    }
    for bad_tree in ["", "primary:a\nb", "primary:a\u{7f}"] {
        assert_eq!(document_uri(AUTH, bad_tree, &["x"]), Err(Code::Invalid), "{bad_tree:?}");
    }
}

#[test]
fn saf_uri_encode_component_set() {
    assert_eq!(encode_component("AZaz09_.~!'()*-"), "AZaz09_.~!'()*-");
    assert_eq!(encode_component("%#?/: +&=@[]\"<>\\|{}^`,;$"), "%25%23%3F%2F%3A%20%2B%26%3D%40%5B%5D%22%3C%3E%5C%7C%7B%7D%5E%60%2C%3B%24");
    assert_eq!(encode_component("\u{1f600}"), "%F0%9F%98%80");
    assert_eq!(encode_component(""), "");
}

// ---------------------------------------------------------------------------
// T-A9: the Kotlin error map and the read seam
// ---------------------------------------------------------------------------

#[test]
fn saf_error_map() {
    let cases = [
        (KotlinKind::Security, true, TreeErr::Denied),
        (KotlinKind::Security, false, TreeErr::Revoked),
        (KotlinKind::IllegalArgument, true, TreeErr::NotFound),
        (KotlinKind::IllegalArgument, false, TreeErr::NotFound),
        (KotlinKind::FileNotFound, true, TreeErr::NotFound),
        (KotlinKind::FileNotFound, false, TreeErr::NotFound),
        (KotlinKind::IllegalState, true, TreeErr::Io),
        (KotlinKind::IllegalState, false, TreeErr::Io),
        (KotlinKind::Io, true, TreeErr::Io),
        (KotlinKind::Io, false, TreeErr::Io),
        (KotlinKind::Refused, true, TreeErr::NotFound),
        (KotlinKind::Refused, false, TreeErr::NotFound),
        (KotlinKind::IsDirectory, true, TreeErr::IsDir),
        (KotlinKind::IsDirectory, false, TreeErr::IsDir),
        (KotlinKind::Uncertain, true, TreeErr::Io),
        (KotlinKind::Uncertain, false, TreeErr::Io),
    ];
    for (kind, held, expected) in cases {
        assert_eq!(map_kotlin_error(kind, held), expected, "{kind:?} held={held}");
    }
}

/// The write answers reach the consumer as distinct codes; `Unknown` stays `io` so the
/// consumer keeps the entry pending.
#[test]
fn saf_tree_err_code_write_codes() {
    assert_eq!(tree_err_code(TreeErr::Exists), Code::Changed);
    assert_eq!(tree_err_code(TreeErr::Changed), Code::Changed);
    assert_eq!(tree_err_code(TreeErr::Unsupported), Code::UnsupportedFs);
    assert_eq!(tree_err_code(TreeErr::Unknown), Code::Io);
    assert_eq!(tree_err_code(TreeErr::Io), Code::Io);
    assert_eq!(tree_err_code(TreeErr::IsDir), Code::Invalid);
    assert_eq!(tree_err_code(TreeErr::NotFound), Code::NotFound);
}

#[test]
fn saf_fake_serves_a_scripted_tree_through_the_read_verbs() {
    let tree = FakeTree::new(AUTH, "primary:Notes");
    tree.add_dir(&[], vec![file_entry("a.txt", 5), dir_entry("sub")]);
    tree.add_dir(&["sub"], vec![file_entry("b.txt", 1)]);
    tree.add_file(&["a.txt"], b"hello");
    let root = tree.root().unwrap();
    assert_eq!(tree.list(&root).unwrap().len(), 2);
    assert_eq!(tree.stat(&root, "a.txt").unwrap().len, 5);
    assert_eq!(tree.stat(&root, "A.txt"), Err(TreeErr::NotFound));
    let sub = tree.child_dir(&root, "sub").unwrap();
    assert_eq!(tree.list(&sub).unwrap()[0].name, "b.txt");
    assert_eq!(tree.child_dir(&root, "a.txt"), Err(TreeErr::NotFound));
    assert_eq!(tree.open_read(&root, "sub").err(), Some(TreeErr::IsDir));
    let file = tree.open_read(&root, "a.txt").unwrap();
    let mut buf = [0u8; 3];
    assert_eq!(tree.read_at(&file, 0, &mut buf), Ok(3));
    assert_eq!(&buf, b"hel");
    assert_eq!(tree.read_at(&file, 3, &mut buf), Ok(2));
    assert_eq!(&buf[..2], b"lo");
    assert_eq!(tree.read_at(&file, 5, &mut buf), Ok(0));
    assert_eq!(tree.read_at(&file, 99, &mut buf), Ok(0));
}

#[test]
fn saf_fake_root_states_and_injected_errors_follow_the_grant() {
    let tree = FakeTree::new(AUTH, "primary:Notes");
    tree.set_root_present(false);
    assert_eq!(tree.root(), Err(TreeErr::Missing));
    tree.set_root_present(true);
    tree.inject("list", KotlinKind::Security);
    let root = tree.root().unwrap();
    // Security with the grant held is a provider refusal; with the grant gone, a revoke.
    assert_eq!(tree.list(&root), Err(TreeErr::Denied));
    let identity = (AUTH.to_owned(), "primary:Notes".to_owned());
    tree.release(&identity);
    assert_eq!(tree.list(&root), Err(TreeErr::Revoked));
    assert_eq!(tree.root(), Err(TreeErr::Revoked));
    assert_eq!((tree.takes(), tree.releases()), (0, 1));
    tree.take(&identity);
    tree.take(&identity);
    assert_eq!(tree.persisted(), vec![identity]);
    assert_eq!(tree.takes(), 2);
    tree.inject("root", KotlinKind::IllegalState);
    assert_eq!(tree.root(), Err(TreeErr::Io));
    assert!(tree.calls().contains(&"list".to_owned()));
}