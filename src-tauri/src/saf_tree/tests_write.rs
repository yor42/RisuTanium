//! Guards of the write half of the tree seam: the uniform failure rule, the name compare of
//! a create, rename and move, the directory refusal of a delete and the write modes. They run
//! the real `AndroidTreeIo` over the externalstorage model of `fake_provider`. Rows that need
//! a real descriptor are unix-only: a host without one answers the open as malformed.

use std::fs;
use std::path::PathBuf;

use serde_json::Value;

use super::fake::{dir_entry, file_entry, FakeTree};
use super::fake_provider::{tree, Fail, FakeProvider, Fold, Injection, AUTH, BASE};
use super::plugin::AndroidTreeIo;
use super::tree_io::{tree_err_code, Caps, KotlinKind, Publish, TreeErr, TreeIo, TreeResult, WriteMode};
use super::tree_write::SafWriteFile;
use super::uri::encode_component;
use super::wire::{self, kotlin_kind, CallError};
use crate::folder_fs::Code;

const NAMES: &str = include_str!("../../gen/android/app/src/test/resources/saf-tree-v1/names.txt");

fn root() -> Vec<String> {
    Vec::new()
}

fn dir(name: &str) -> Vec<String> {
    vec![name.to_owned()]
}

fn err<T>(result: TreeResult<T>) -> TreeErr {
    match result {
        Ok(_) => panic!("expected an error"),
        Err(error) => error,
    }
}

fn doc(segments: &[&str]) -> String {
    wire::tree_and_document(AUTH, BASE, segments).unwrap().1
}

fn reject(kind: KotlinKind, apply: bool) -> Injection {
    Injection::reject(kind, apply)
}

fn weird() -> KotlinKind {
    kotlin_kind(Some("something-else"))
}

fn exact_provider() -> std::sync::Arc<FakeProvider> {
    FakeProvider::new(Fold::Exact)
}

// ---------------------------------------------------------------------------
// T-B1: create_exact
// ---------------------------------------------------------------------------

#[cfg(unix)]
#[test]
fn saf_create_exact_name_compare_match_opens_once() {
    let provider = exact_provider();
    let io = tree(&provider);
    let file = io.create_exact(&root(), "new.dat").expect("create");
    assert_eq!(provider.count("createFile"), 1);
    assert_eq!(provider.modes(), ["wt"]);
    io.write_all(&file, b"hello world").unwrap();
    io.sync(&file).unwrap();
    assert_eq!(provider.size("new.dat"), Some(11));
    assert_eq!(provider.count("deleteFile"), 0);
}

#[cfg(not(unix))]
#[test]
fn saf_create_exact_without_a_descriptor_is_unknown_and_cleans_nothing() {
    let provider = exact_provider();
    let io = tree(&provider);
    assert_eq!(err(io.create_exact(&root(), "new.dat")), TreeErr::Unknown);
    assert_eq!(provider.count("deleteFile"), 0, "a malformed open never deletes");
}

#[test]
fn saf_create_exact_name_compare_strays_are_deleted_and_exists() {
    // (existing, requested, listed stray, fold)
    let rows: [(&str, &str, &str, Fold); 3] = [
        ("dup.dat", "dup.dat", "dup (1).dat", Fold::Exact),
        ("Case.dat", "case.dat", "case (1).dat", Fold::Ascii),
        ("noext", "noext", "noext (1)", Fold::Exact),
    ];
    for (existing, requested, stray, fold) in rows {
        let provider = FakeProvider::new(fold);
        provider.add_file(existing, 0);
        let io = tree(&provider);
        assert_eq!(err(io.create_exact(&root(), requested)), TreeErr::Exists, "{requested}");
        assert_eq!(provider.args_of("deleteFile").len(), 1, "{requested}");
        assert_eq!(provider.args_of("deleteFile")[0]["docUri"], doc(&[stray]).as_str(), "the stray's own leaf is deleted");
        assert_eq!(provider.names(""), [existing], "the pre-existing document survives, no stray is left");
    }
}

#[test]
fn saf_create_exact_collision_with_a_directory_leaves_the_directory() {
    let provider = exact_provider();
    provider.add_dir("dup.dat");
    let io = tree(&provider);
    assert_eq!(err(io.create_exact(&root(), "dup.dat")), TreeErr::Exists);
    assert!(provider.is_dir("dup.dat"));
    assert_eq!(provider.names(""), ["dup.dat"]);
    assert_eq!(provider.args_of("deleteFile")[0]["docUri"], doc(&["dup (1).dat"]).as_str());
}

#[test]
fn saf_create_exact_normalised_leaf_is_a_stray_even_without_a_fold_model() {
    // The provider answers an NFC stray beside an NFD file; Rust models no normalisation.
    let provider = exact_provider();
    provider.add_file("Cafe\u{301}.dat", 0);
    provider.script("createFile", vec![Injection::new(Fail::ReturnId(format!("{BASE}/Caf\u{e9} (1).dat")), true)]);
    let io = tree(&provider);
    assert_eq!(err(io.create_exact(&root(), "Caf\u{e9}.dat")), TreeErr::Exists);
    assert_eq!(provider.names(""), ["Cafe\u{301}.dat"]);
    assert_eq!(provider.args_of("deleteFile")[0]["docUri"], doc(&["Caf\u{e9} (1).dat"]).as_str());
}

#[test]
fn saf_create_exact_failed_stray_delete_is_unknown() {
    let provider = exact_provider();
    provider.add_file("dup.dat", 0);
    provider.script("deleteFile", vec![reject(KotlinKind::Io, false)]);
    let io = tree(&provider);
    assert_eq!(err(io.create_exact(&root(), "dup.dat")), TreeErr::Unknown);
}

#[test]
fn saf_create_exact_unusable_id_is_unknown_with_no_further_call() {
    for fail in [Fail::ReturnId(format!("{BASE}/sub/x.dat")), Fail::ReturnId("primary:Other/x.dat".to_owned()), Fail::Unrepresentable] {
        let provider = exact_provider();
        provider.script("createFile", vec![Injection::new(fail.clone(), false)]);
        let io = tree(&provider);
        assert_eq!(err(io.create_exact(&root(), "x.dat")), TreeErr::Unknown, "{fail:?}");
        assert_eq!(provider.count("deleteFile") + provider.count("openWrite") + provider.count("list"), 0, "{fail:?}");
    }
}

// Compatibility guard: a returned id whose leaf is outside the name grammar is unusable. The
// document-URI builder refuses the same leaf, so this holds with or without `leaf_of`'s own
// grammar check; the row pins the answer and the absence of any cleanup call.
#[test]
fn saf_returned_id_with_a_leaf_outside_the_grammar_is_unknown_with_no_cleanup_call() {
    let leaves = ["bad:name.dat", "CON.dat", "trailing.", "a\\b.dat", "tab\tname.dat"];
    for leaf in leaves {
        // create_exact: no stray delete, no open, no listing.
        let provider = exact_provider();
        provider.script("createFile", vec![Injection::new(Fail::ReturnId(format!("{BASE}/{leaf}")), false)]);
        assert_eq!(err(tree(&provider).create_exact(&root(), "x.dat")), TreeErr::Unknown, "create {leaf:?}");
        assert_eq!(provider.count("deleteFile") + provider.count("openWrite") + provider.count("list"), 0, "create {leaf:?}");

        // rename_exact: one listing for the source row, no rename back.
        let provider = exact_provider();
        provider.add_file("a.dat", 3);
        provider.script("rename", vec![Injection::new(Fail::ReturnId(format!("{BASE}/{leaf}")), false)]);
        assert_eq!(err(tree(&provider).rename_exact(&root(), "a.dat", "b.dat")), TreeErr::Unknown, "rename {leaf:?}");
        assert_eq!((provider.count("rename"), provider.count("list")), (1, 1), "rename {leaf:?}");

        // move_into: the two prechecking listings, no move back.
        let provider = move_world(Fold::Exact);
        provider.script("move", vec![Injection::new(Fail::ReturnId(format!("{BASE}/b/{leaf}")), false)]);
        assert_eq!(err(tree(&provider).move_into(&dir("a"), "x.txt", &dir("b"))), TreeErr::Unknown, "move {leaf:?}");
        assert_eq!((provider.count("move"), provider.count("rename"), provider.count("list")), (1, 0, 2), "move {leaf:?}");
    }
}

#[test]
fn saf_create_exact_open_rejected_after_the_match_deletes_the_exact_name() {
    let provider = exact_provider();
    provider.script("openWrite", vec![reject(KotlinKind::Io, false)]);
    let io = tree(&provider);
    assert_eq!(err(io.create_exact(&root(), "x.dat")), TreeErr::Io);
    assert_eq!(provider.args_of("deleteFile").len(), 1);
    assert_eq!(provider.args_of("deleteFile")[0]["docUri"], doc(&["x.dat"]).as_str());
    assert!(provider.names("").is_empty(), "the empty document is gone");

    // The cleanup itself fails: the state is not known.
    let provider = exact_provider();
    provider.script("openWrite", vec![reject(KotlinKind::Io, false)]);
    provider.script("deleteFile", vec![reject(KotlinKind::Io, false)]);
    let io = tree(&provider);
    assert_eq!(err(io.create_exact(&root(), "x.dat")), TreeErr::Unknown);

    // A lost open reply is not a refusal: nothing is cleaned.
    for fail in [Fail::Timeout, Fail::Malformed] {
        let provider = exact_provider();
        provider.script("openWrite", vec![Injection::new(fail.clone(), false)]);
        let io = tree(&provider);
        assert_eq!(err(io.create_exact(&root(), "x.dat")), TreeErr::Unknown, "{fail:?}");
        assert_eq!(provider.count("deleteFile"), 0, "{fail:?}");
    }
}

#[test]
fn saf_create_exact_failure_after_the_call_is_unknown_without_a_listing() {
    let kinds = [KotlinKind::Io, KotlinKind::FileNotFound, KotlinKind::Uncertain, weird(), KotlinKind::IllegalState];
    for kind in kinds {
        for apply in [true, false] {
            let provider = exact_provider();
            // (i) an NFD name is listed and the provider applied an NFC stray.
            provider.add_file("Cafe\u{301}.dat", 0);
            provider.script("createFile", vec![reject(kind, apply)]);
            let io = tree(&provider);
            assert_eq!(err(io.create_exact(&root(), "Caf\u{e9}.dat")), TreeErr::Unknown, "{kind:?} apply={apply}");
            assert_eq!(provider.count("list"), 0, "{kind:?} apply={apply}");
            assert_eq!(provider.count("deleteFile"), 0, "{kind:?} apply={apply}");
        }
    }
    // (ii) a directory of that name, a suffixed stray applied, then io.
    let provider = exact_provider();
    provider.add_dir("dup.dat");
    provider.script("createFile", vec![reject(KotlinKind::Io, true)]);
    let io = tree(&provider);
    assert_eq!(err(io.create_exact(&root(), "dup.dat")), TreeErr::Unknown);
    assert_eq!((provider.count("list"), provider.count("deleteFile")), (0, 0));
    // (iii) nothing applied, the name is absent, io: still not a definite answer.
    let provider = exact_provider();
    provider.script("createFile", vec![reject(KotlinKind::Io, false)]);
    let io = tree(&provider);
    assert_eq!(err(io.create_exact(&root(), "x.dat")), TreeErr::Unknown);
    assert_eq!(provider.count("list"), 0);
}

#[test]
fn saf_create_exact_refusals_and_lost_replies() {
    let provider = exact_provider();
    provider.script("createFile", vec![reject(KotlinKind::Refused, false)]);
    assert_eq!(err(tree(&provider).create_exact(&root(), "x.dat")), TreeErr::NotFound);
    assert_eq!(provider.count("list"), 0);

    let provider = exact_provider();
    provider.script("createFile", vec![reject(KotlinKind::Security, false)]);
    assert_eq!(err(tree(&provider).create_exact(&root(), "x.dat")), TreeErr::Denied);
    assert_eq!(provider.count("list"), 0);

    for fail in [Fail::Timeout, Fail::Malformed] {
        let provider = exact_provider();
        provider.script("createFile", vec![Injection::new(fail.clone(), true)]);
        assert_eq!(err(tree(&provider).create_exact(&root(), "x.dat")), TreeErr::Unknown, "{fail:?}");
        assert_eq!(provider.count("list"), 0, "{fail:?}");
    }
}

// ---------------------------------------------------------------------------
// T-B2: rename_exact
// ---------------------------------------------------------------------------

#[test]
fn saf_rename_exact_compare_and_rename_back() {
    let provider = exact_provider();
    provider.add_file("a.dat", 3);
    let io = tree(&provider);
    assert_eq!(io.rename_exact(&root(), "a.dat", "b.dat"), Ok(()));
    assert_eq!(provider.names(""), ["b.dat"]);

    // The provider suffixes onto a taken name: the document is put back, never left.
    let provider = exact_provider();
    provider.add_file("a.dat", 3);
    provider.add_file("b.dat", 4);
    let io = tree(&provider);
    assert_eq!(io.rename_exact(&root(), "a.dat", "b.dat"), Err(TreeErr::Exists));
    assert_eq!(provider.names(""), ["a.dat", "b.dat"]);
    assert_eq!(provider.count("rename"), 2);
    assert_eq!(provider.size("a.dat"), Some(3));

    // The rename back fails, answers another leaf or is lost.
    for second in [reject(KotlinKind::Io, false), Injection::new(Fail::ReturnId(format!("{BASE}/x (2).dat")), false), Injection::new(Fail::Timeout, false)] {
        let provider = exact_provider();
        provider.add_file("a.dat", 3);
        provider.add_file("b.dat", 4);
        provider.script("rename", vec![Injection::new(Fail::Normal, false), second.clone()]);
        assert_eq!(tree(&provider).rename_exact(&root(), "a.dat", "b.dat"), Err(TreeErr::Unknown), "{second:?}");
    }
}

#[test]
fn saf_rename_exact_same_name_and_directory_make_no_call() {
    let provider = exact_provider();
    provider.add_file("a.dat", 3);
    provider.add_dir("d");
    let io = tree(&provider);
    assert_eq!(io.rename_exact(&root(), "a.dat", "a.dat"), Err(TreeErr::Exists));
    assert_eq!(provider.call_count(), 0);
    assert_eq!(io.rename_exact(&root(), "d", "e"), Err(TreeErr::IsDir));
    assert_eq!(provider.count("rename"), 0);
    assert_eq!(io.rename_exact(&root(), "missing", "e"), Err(TreeErr::NotFound));
    assert_eq!(provider.count("rename"), 0);
}

#[test]
fn saf_rename_exact_id_equal_to_from_is_confirmed_by_a_listing_and_never_renamed_back() {
    let provider = exact_provider();
    provider.add_file("a.dat", 3);
    provider.script("rename", vec![Injection::new(Fail::ReturnId(format!("{BASE}/a.dat")), false)]);
    assert_eq!(tree(&provider).rename_exact(&root(), "a.dat", "b.dat"), Err(TreeErr::Io));
    assert_eq!(provider.count("rename"), 1, "no rename back");

    // The confirming listing fails.
    let provider = exact_provider();
    provider.add_file("a.dat", 3);
    provider.script("rename", vec![Injection::new(Fail::ReturnId(format!("{BASE}/a.dat")), false)]);
    provider.script("list", vec![Injection::new(Fail::Normal, false), reject(KotlinKind::Io, false)]);
    assert_eq!(tree(&provider).rename_exact(&root(), "a.dat", "b.dat"), Err(TreeErr::Unknown));
    assert_eq!(provider.count("rename"), 1);
}

#[test]
fn saf_rename_exact_failure_after_the_call_uses_the_state_check() {
    for kind in [KotlinKind::Io, KotlinKind::Uncertain, KotlinKind::FileNotFound] {
        // The change was applied, then the call failed: the source is gone.
        let provider = exact_provider();
        provider.add_file("a.dat", 3);
        provider.script("rename", vec![reject(kind, true)]);
        assert_eq!(tree(&provider).rename_exact(&root(), "a.dat", "b.dat"), Err(TreeErr::Unknown), "{kind:?} applied");
        // Nothing changed and the source is still listed.
        let provider = exact_provider();
        provider.add_file("a.dat", 3);
        provider.script("rename", vec![reject(kind, false)]);
        assert_eq!(tree(&provider).rename_exact(&root(), "a.dat", "b.dat"), Err(TreeErr::Io), "{kind:?} untouched");
    }
    // The state check itself fails.
    let provider = exact_provider();
    provider.add_file("a.dat", 3);
    provider.script("rename", vec![reject(KotlinKind::Io, false)]);
    provider.script("list", vec![Injection::new(Fail::Normal, false), reject(KotlinKind::Io, false)]);
    assert_eq!(tree(&provider).rename_exact(&root(), "a.dat", "b.dat"), Err(TreeErr::Unknown));
    // A refusal before the provider call.
    let provider = exact_provider();
    provider.add_file("a.dat", 3);
    provider.script("rename", vec![reject(KotlinKind::Refused, false)]);
    assert_eq!(tree(&provider).rename_exact(&root(), "a.dat", "b.dat"), Err(TreeErr::NotFound));
    // A lost reply.
    for fail in [Fail::Timeout, Fail::Malformed] {
        let provider = exact_provider();
        provider.add_file("a.dat", 3);
        provider.script("rename", vec![Injection::new(fail.clone(), true)]);
        assert_eq!(tree(&provider).rename_exact(&root(), "a.dat", "b.dat"), Err(TreeErr::Unknown), "{fail:?}");
        assert_eq!(provider.count("list"), 1, "only the lookup of the source lists: {fail:?}");
    }
}

// ---------------------------------------------------------------------------
// T-B3: delete_file
// ---------------------------------------------------------------------------

#[test]
fn saf_delete_refuses_directory_without_call() {
    let provider = exact_provider();
    provider.add_dir("d");
    provider.add_file("a.dat", 5);
    let io = tree(&provider);
    assert_eq!(io.delete_file(&root(), "d", None), Err(TreeErr::IsDir));
    assert_eq!(io.delete_file(&root(), "d", Some(0)), Err(TreeErr::IsDir));
    assert_eq!(provider.count("deleteFile"), 0);
    assert!(provider.is_dir("d"));
    assert_eq!(io.delete_file(&root(), "a.dat", Some(4)), Err(TreeErr::Changed));
    assert_eq!(provider.count("deleteFile"), 0);
    assert_eq!(tree_err_code(TreeErr::Changed), Code::Changed);
    assert_eq!(io.delete_file(&root(), "a.dat", Some(5)), Ok(()));
    assert_eq!(provider.count("deleteFile"), 1);
    assert!(!provider.has("a.dat"));
    assert_eq!(io.delete_file(&root(), "a.dat", None), Err(TreeErr::NotFound));
}

#[test]
fn saf_delete_failure_after_the_call_uses_the_state_check() {
    let provider = exact_provider();
    provider.add_file("a.dat", 5);
    provider.script("deleteFile", vec![reject(KotlinKind::IsDirectory, false)]);
    assert_eq!(tree(&provider).delete_file(&root(), "a.dat", None), Err(TreeErr::IsDir));
    assert_eq!(provider.count("list"), 1, "no state check for a pre-call refusal");

    for kind in [KotlinKind::Io, KotlinKind::Uncertain] {
        let provider = exact_provider();
        provider.add_file("a.dat", 5);
        provider.script("deleteFile", vec![reject(kind, true)]);
        assert_eq!(tree(&provider).delete_file(&root(), "a.dat", None), Err(TreeErr::Unknown), "{kind:?} applied");

        let provider = exact_provider();
        provider.add_file("a.dat", 5);
        provider.script("deleteFile", vec![reject(kind, false)]);
        assert_eq!(tree(&provider).delete_file(&root(), "a.dat", None), Err(TreeErr::Io), "{kind:?} untouched");
    }
    let provider = exact_provider();
    provider.add_file("a.dat", 5);
    provider.script("deleteFile", vec![Injection::new(Fail::Timeout, false)]);
    assert_eq!(tree(&provider).delete_file(&root(), "a.dat", None), Err(TreeErr::Unknown));
}

// ---------------------------------------------------------------------------
// T-B4: the write modes
// ---------------------------------------------------------------------------

#[test]
fn saf_write_modes_never_w() {
    assert_eq!(WriteMode::Replace.as_str(), "wt");
    assert_eq!(WriteMode::Append.as_str(), "wa");
    assert_eq!(WriteMode::InPlace.as_str(), "rw");

    let provider = exact_provider();
    provider.add_file("a.dat", 3);
    let io = tree(&provider);
    let _ = io.open_replace(&root(), "a.dat");
    let _ = io.open_append(&root(), "a.dat");
    let _ = io.open_in_place(&root(), "a.dat");
    assert_eq!(provider.modes(), ["wt", "wa", "rw"]);
}

// ---------------------------------------------------------------------------
// T-B5: set_len
// ---------------------------------------------------------------------------

struct Temp(PathBuf);

impl Temp {
    fn new() -> Temp {
        Temp(std::env::temp_dir().join(format!("risu-saf-write-{}", uuid::Uuid::new_v4().simple())))
    }

    fn file(&self, mode: WriteMode, bytes: &[u8]) -> SafWriteFile {
        fs::write(&self.0, bytes).unwrap();
        let file = fs::OpenOptions::new().read(true).write(true).open(&self.0).unwrap();
        SafWriteFile::from_file(file, mode)
    }
}

impl Drop for Temp {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}

fn caps(set_len: bool) -> Caps {
    Caps { publish: Publish::None, sync_dir: false, set_len, read_at: true, free_bytes: true }
}

#[test]
fn saf_set_len_unsupported_caps() {
    let provider = exact_provider();
    let io = tree(&provider);
    let temp = Temp::new();

    for mode in [WriteMode::Replace, WriteMode::Append] {
        let file = temp.file(mode, b"abcdef");
        assert_eq!(io.set_len(&file, 2), Err(TreeErr::Unsupported), "{mode:?}");
        assert_eq!(fs::read(&temp.0).unwrap(), b"abcdef");
    }
    let off = tree(&provider).with_caps(caps(false));
    let file = temp.file(WriteMode::InPlace, b"abcdef");
    assert_eq!(off.set_len(&file, 2), Err(TreeErr::Unsupported));
    assert_eq!(fs::read(&temp.0).unwrap(), b"abcdef");

    let file = temp.file(WriteMode::InPlace, b"abcdef");
    assert_eq!(io.set_len(&file, 2), Ok(()));
    assert_eq!(fs::read(&temp.0).unwrap(), b"ab");
    assert_eq!(io.set_len(&file, 6), Ok(()));
    assert_eq!(fs::read(&temp.0).unwrap(), b"ab\0\0\0\0", "an extension is zero");
    assert_eq!(io.sync(&file), Ok(()));
    assert_eq!(io.sync_dir(&root()), Ok(()));
    assert_eq!(provider.call_count(), 0, "set_len, sync and sync_dir make no provider call");
}

// ---------------------------------------------------------------------------
// T-B6: move_into
// ---------------------------------------------------------------------------

fn move_world(fold: Fold) -> std::sync::Arc<FakeProvider> {
    let provider = FakeProvider::new(fold);
    provider.add_dir("a");
    provider.add_dir("b");
    provider.add_file("a/x.txt", 7);
    provider
}

#[test]
fn saf_move_into_name_compare_and_move_back() {
    let provider = move_world(Fold::Exact);
    let io = tree(&provider);
    assert_eq!(io.move_into(&dir("a"), "x.txt", &dir("b")), Ok(()));
    assert_eq!(provider.names("b"), ["x.txt"]);
    assert!(provider.names("a").is_empty());

    // The target holds the name: no move at all.
    let provider = move_world(Fold::Exact);
    provider.add_file("b/x.txt", 1);
    assert_eq!(tree(&provider).move_into(&dir("a"), "x.txt", &dir("b")), Err(TreeErr::Exists));
    assert_eq!(provider.count("move"), 0);

    // No move flag.
    let provider = move_world(Fold::Exact);
    provider.set_flags("a/x.txt", 6);
    assert_eq!(tree(&provider).move_into(&dir("a"), "x.txt", &dir("b")), Err(TreeErr::Unsupported));
    assert_eq!(provider.count("move"), 0);

    // A directory.
    let provider = move_world(Fold::Exact);
    provider.add_dir("a/sub");
    assert_eq!(tree(&provider).move_into(&dir("a"), "sub", &dir("b")), Err(TreeErr::IsDir));
    assert_eq!(provider.count("move"), 0);
}

#[test]
fn saf_move_into_suffixed_variant_is_moved_back_and_renamed() {
    // The target holds a case variant the exact precheck cannot see; the provider suffixes.
    let provider = move_world(Fold::Ascii);
    provider.add_file("b/X.TXT", 1);
    assert_eq!(tree(&provider).move_into(&dir("a"), "x.txt", &dir("b")), Err(TreeErr::Exists));
    assert_eq!(provider.names("a"), ["x.txt"], "the document is back under its own name");
    assert_eq!(provider.names("b"), ["X.TXT"]);
    assert_eq!((provider.count("move"), provider.count("rename")), (2, 1));
    assert_eq!(provider.size("a/x.txt"), Some(7));

    // Moving back fails.
    let provider = move_world(Fold::Ascii);
    provider.add_file("b/X.TXT", 1);
    provider.script("move", vec![Injection::new(Fail::Normal, false), reject(KotlinKind::Io, false)]);
    assert_eq!(tree(&provider).move_into(&dir("a"), "x.txt", &dir("b")), Err(TreeErr::Unknown));
}

#[test]
fn saf_move_into_failure_after_the_call_uses_the_state_check() {
    // Applied, then failed: the source is gone.
    let provider = move_world(Fold::Exact);
    provider.script("move", vec![reject(KotlinKind::Io, true)]);
    assert_eq!(tree(&provider).move_into(&dir("a"), "x.txt", &dir("b")), Err(TreeErr::Unknown));
    // Nothing changed and the target is clean.
    let provider = move_world(Fold::Exact);
    provider.script("move", vec![reject(KotlinKind::Io, false)]);
    assert_eq!(tree(&provider).move_into(&dir("a"), "x.txt", &dir("b")), Err(TreeErr::Io));
    // Copy, then fail: the source is still listed but the target holds the name.
    let provider = move_world(Fold::Exact);
    provider.script("move", vec![Injection::new(Fail::CopyThenFail, false)]);
    assert_eq!(tree(&provider).move_into(&dir("a"), "x.txt", &dir("b")), Err(TreeErr::Unknown));
    assert!(provider.has("b/x.txt") && provider.has("a/x.txt"));
    // Either state-check listing fails (lists: source row, target precheck, then the two checks).
    for failing in [2, 3] {
        let provider = move_world(Fold::Exact);
        provider.script("move", vec![reject(KotlinKind::Io, false)]);
        let mut lists: Vec<Injection> = (0..failing).map(|_| Injection::new(Fail::Normal, false)).collect();
        lists.push(reject(KotlinKind::Io, false));
        provider.script("list", lists);
        assert_eq!(tree(&provider).move_into(&dir("a"), "x.txt", &dir("b")), Err(TreeErr::Unknown), "list {failing}");
    }
    // A lost reply.
    let provider = move_world(Fold::Exact);
    provider.script("move", vec![Injection::new(Fail::Timeout, false)]);
    assert_eq!(tree(&provider).move_into(&dir("a"), "x.txt", &dir("b")), Err(TreeErr::Unknown));
}

// ---------------------------------------------------------------------------
// T-B7: a mutating call whose reply was lost
// ---------------------------------------------------------------------------

#[test]
fn saf_mutating_lost_reply_is_unknown() {
    for fail in [Fail::Timeout, Fail::Malformed] {
        let provider = exact_provider();
        provider.add_file("a.dat", 3);
        provider.script("createFile", vec![Injection::new(fail.clone(), true)]);
        provider.script("rename", vec![Injection::new(fail.clone(), true)]);
        let io = tree(&provider);
        assert_eq!(err(io.create_exact(&root(), "n.dat")), TreeErr::Unknown, "{fail:?}");
        assert_eq!(provider.count("list"), 0, "{fail:?}");
        assert_eq!(io.rename_exact(&root(), "a.dat", "b.dat"), Err(TreeErr::Unknown), "{fail:?}");
        assert_eq!(provider.count("list"), 1, "only the lookup of the source lists: {fail:?}");
        let provider = exact_provider();
        provider.add_file("a.dat", 3);
        provider.script("deleteFile", vec![Injection::new(fail.clone(), true)]);
        assert_eq!(tree(&provider).delete_file(&root(), "a.dat", None), Err(TreeErr::Unknown), "{fail:?}");
    }
}

#[test]
fn saf_wt_open_failure_is_unknown_without_a_check() {
    for kind in [KotlinKind::Io, KotlinKind::FileNotFound, KotlinKind::Uncertain] {
        let provider = exact_provider();
        provider.add_file("a.dat", 3);
        provider.script("openWrite", vec![reject(kind, true)]);
        assert_eq!(err(tree(&provider).open_replace(&root(), "a.dat")), TreeErr::Unknown, "{kind:?}");
        assert_eq!(provider.count("list"), 1, "only the lookup of the target lists: {kind:?}");
    }
    let provider = exact_provider();
    provider.add_file("a.dat", 3);
    provider.script("openWrite", vec![reject(KotlinKind::Refused, false)]);
    assert_eq!(err(tree(&provider).open_replace(&root(), "a.dat")), TreeErr::NotFound);
    let provider = exact_provider();
    provider.add_file("a.dat", 3);
    provider.script("openWrite", vec![reject(KotlinKind::Security, false)]);
    assert_eq!(err(tree(&provider).open_replace(&root(), "a.dat")), TreeErr::Denied);
    for fail in [Fail::Timeout, Fail::Malformed] {
        let provider = exact_provider();
        provider.add_file("a.dat", 3);
        provider.script("openWrite", vec![Injection::new(fail.clone(), false)]);
        assert_eq!(err(tree(&provider).open_replace(&root(), "a.dat")), TreeErr::Unknown, "{fail:?}");
    }
}

#[test]
fn saf_append_and_in_place_open_failures_are_io() {
    for open in [WriteMode::Append, WriteMode::InPlace] {
        for fail in [Fail::Timeout, Fail::Malformed, Fail::Reject(KotlinKind::Io), Fail::Reject(KotlinKind::Uncertain)] {
            let provider = exact_provider();
            provider.add_file("a.dat", 3);
            provider.script("openWrite", vec![Injection::new(fail.clone(), false)]);
            assert_eq!(err(tree(&provider).open_write(&root(), "a.dat", open)), TreeErr::Io, "{open:?} {fail:?}");
            assert_eq!(provider.count("list"), 1);
        }
        let provider = exact_provider();
        provider.add_file("a.dat", 3);
        provider.script("openWrite", vec![reject(KotlinKind::Refused, false)]);
        assert_eq!(err(tree(&provider).open_write(&root(), "a.dat", open)), TreeErr::NotFound);
    }
    // A directory is refused without an open.
    let provider = exact_provider();
    provider.add_dir("d");
    assert_eq!(err(tree(&provider).open_replace(&root(), "d")), TreeErr::IsDir);
    assert_eq!(provider.count("openWrite"), 0);
}

#[test]
fn saf_read_list_timeout_stays_io() {
    let provider = exact_provider();
    provider.script("list", vec![Injection::new(Fail::Timeout, false)]);
    assert_eq!(tree(&provider).list(&root()), Err(TreeErr::Io));
}

#[cfg(unix)]
#[test]
fn saf_wt_open_applies_a_truncate_before_it_fails() {
    let provider = exact_provider();
    provider.add_file("a.dat", 9);
    provider.script("openWrite", vec![reject(KotlinKind::Io, true)]);
    assert_eq!(err(tree(&provider).open_replace(&root(), "a.dat")), TreeErr::Unknown);
    assert_eq!(provider.size("a.dat"), Some(0), "the failed open had already truncated");
}

#[cfg(unix)]
#[test]
fn saf_write_round_trip_through_a_descriptor() {
    let provider = exact_provider();
    let io = tree(&provider);
    let file = io.create_exact(&root(), "p.dat").unwrap();
    io.write_all(&file, b"hello world").unwrap();
    io.sync(&file).unwrap();
    drop(file);
    assert_eq!(provider.size("p.dat"), Some(11));
    let file = io.open_replace(&root(), "p.dat").unwrap();
    io.write_all(&file, b"12345").unwrap();
    drop(file);
    assert_eq!(provider.size("p.dat"), Some(5));
    let file = io.open_append(&root(), "p.dat").unwrap();
    io.write_all(&file, b"678").unwrap();
    drop(file);
    assert_eq!(provider.size("p.dat"), Some(8));
    let file = io.open_in_place(&root(), "p.dat").unwrap();
    assert_eq!(io.set_len(&file, 2), Ok(()));
    assert_eq!(io.set_len(&file, 16), Ok(()));
    drop(file);
    assert_eq!(provider.size("p.dat"), Some(16));
}

// ---------------------------------------------------------------------------
// T-B11: arguments are ASCII and names are encoded
// ---------------------------------------------------------------------------

fn name_rows() -> Vec<(String, String)> {
    NAMES
        .lines()
        .map(|line| line.trim_end_matches('\r'))
        .filter(|line| !line.is_empty() && !line.starts_with('#'))
        .map(|line| {
            let columns: Vec<&str> = line.split('\t').collect();
            assert_eq!(columns.len(), 2, "a row is raw name, encoded name: {line:?}");
            (columns[0].to_owned(), columns[1].to_owned())
        })
        .collect()
}

fn printable_ascii(value: &Value) -> bool {
    value.to_string().bytes().all(|b| (0x20..=0x7e).contains(&b))
}

#[test]
fn saf_write_args_ascii_and_names_encoded() {
    let rows = name_rows();
    assert!(rows.len() >= 8, "the table was read");
    let parent = doc(&[]);
    let target = doc(&["a.dat"]);
    for (raw, encoded) in &rows {
        assert_eq!(&encode_component(raw), encoded, "{raw:?}");
        let create = wire::args_create_file(&parent, raw).unwrap();
        assert_eq!(create["nameEnc"], encoded.as_str());
        assert!(printable_ascii(&create), "{raw:?}");
        let rename = wire::args_rename(&target, raw).unwrap();
        assert_eq!(rename["nameEnc"], encoded.as_str());
        assert!(printable_ascii(&rename), "{raw:?}");
    }
    for args in [
        wire::args_open_write(&target, "wt").unwrap(),
        wire::args_move(&target, &parent, &doc(&["d"])).unwrap(),
        wire::args_delete_file(&target).unwrap(),
    ] {
        assert!(printable_ascii(&args));
    }
    let refused = Err(CallError::Kotlin(KotlinKind::IllegalArgument));
    assert_eq!(wire::args_create_file("content://a/tree/b c", "x"), refused);
    assert_eq!(wire::args_delete_file("caf\u{e9}"), refused);

    // The names reach the provider encoded, and decode back to exactly the named file.
    let provider = exact_provider();
    let io = tree(&provider);
    for (raw, encoded) in &rows {
        let _ = io.create_exact(&root(), raw);
        let sent = provider.args_of("createFile");
        assert_eq!(sent.last().unwrap()["nameEnc"], encoded.as_str(), "{raw:?}");
        assert!(provider.names("").contains(raw), "{raw:?}");
    }
}

#[test]
fn saf_write_names_outside_the_grammar_make_no_call() {
    let provider = exact_provider();
    provider.add_file("a.dat", 3);
    let io = tree(&provider);
    let before = provider.call_count();
    for bad in ["a/b", "..", ".", "", "x\u{0}y", "trail.", "q?.txt"] {
        assert_eq!(err(io.create_exact(&root(), bad)), TreeErr::NotFound, "{bad:?}");
        assert_eq!(io.rename_exact(&root(), "a.dat", bad), Err(TreeErr::NotFound), "{bad:?}");
        assert_eq!(io.delete_file(&root(), bad, None), Err(TreeErr::NotFound), "{bad:?}");
        assert_eq!(err(io.open_replace(&root(), bad)), TreeErr::NotFound, "{bad:?}");
        assert_eq!(io.move_into(&root(), bad, &root()), Err(TreeErr::NotFound), "{bad:?}");
    }
    assert_eq!(provider.call_count(), before, "a name outside the grammar never reaches the plugin");
}

// ---------------------------------------------------------------------------
// T-B13: the recording fake
// ---------------------------------------------------------------------------

#[test]
fn saf_fake_tree_write_verbs() {
    let tree = FakeTree::new(AUTH, "primary:Notes");
    tree.add_dir(&[], vec![file_entry("old.txt", 3), dir_entry("sub")]);
    tree.add_dir(&["sub"], Vec::new());
    tree.add_file(&["old.txt"], b"abc");
    let root = tree.root().unwrap();

    let file = tree.create_exact(&root, "new.txt").unwrap();
    assert_eq!(tree.create_exact(&root, "new.txt").err(), Some(TreeErr::Exists));
    tree.write_all(&file, b"hello").unwrap();
    tree.sync(&file).unwrap();
    assert_eq!(tree.stat(&root, "new.txt").unwrap().len, 5);
    assert_eq!(tree.set_len(&file, 2).err(), Some(TreeErr::Unsupported), "a create handle is not in place");

    let replaced = tree.open_replace(&root, "old.txt").unwrap();
    assert_eq!(tree.stat(&root, "old.txt").unwrap().len, 0);
    drop(replaced);
    let place = tree.open_in_place(&root, "new.txt").unwrap();
    assert_eq!(tree.set_len(&place, 2), Ok(()));
    assert_eq!(tree.stat(&root, "new.txt").unwrap().len, 2);
    assert_eq!(tree.open_append(&root, "sub").err(), Some(TreeErr::IsDir));

    assert_eq!(tree.rename_exact(&root, "new.txt", "old.txt"), Err(TreeErr::Exists));
    assert_eq!(tree.rename_exact(&root, "new.txt", "kept.txt"), Ok(()));
    assert_eq!(tree.move_into(&root, "kept.txt", &vec!["sub".to_owned()]), Ok(()));
    assert_eq!(tree.delete_file(&root, "old.txt", Some(9)), Err(TreeErr::Changed));
    assert_eq!(tree.delete_file(&root, "sub", None), Err(TreeErr::IsDir));
    assert_eq!(tree.delete_file(&root, "old.txt", Some(0)), Ok(()));
    assert_eq!(tree.sync_dir(&root), Ok(()));
    assert_eq!(tree.free_bytes(), None);

    tree.inject("delete_file", KotlinKind::Io);
    assert_eq!(tree.delete_file(&root, "sub", None), Err(TreeErr::Io), "an injected kind goes through the map");
    let calls = tree.calls();
    for expected in ["create_exact:new.txt", "open_write:old.txt:wt", "open_write:new.txt:rw", "rename_exact:new.txt>kept.txt", "move_into:kept.txt", "sync_dir"] {
        assert!(calls.contains(&expected.to_owned()), "{expected}: {calls:?}");
    }
}

// ---------------------------------------------------------------------------
// T-B14: free_bytes
// ---------------------------------------------------------------------------

#[test]
fn saf_free_bytes() {
    let provider = exact_provider();
    let io: AndroidTreeIo = tree(&provider);
    assert_eq!(io.free_bytes(), None);
    assert_eq!(provider.call_count(), 0, "free_bytes makes no provider call");

    let temp = Temp::new();
    let file = temp.file(WriteMode::InPlace, b"x");
    #[cfg(unix)]
    assert!(io.free_bytes_at(&file).unwrap() > 0);
    #[cfg(not(unix))]
    assert_eq!(io.free_bytes_at(&file), None);
}

// ---------------------------------------------------------------------------
// T-B12: the measurement self-test (host rows over `FakeTree`)
// ---------------------------------------------------------------------------

#[cfg(feature = "measure")]
mod selftest_rows {
    use std::sync::Mutex;

    use super::super::fake::{dir_entry, file_entry, FakeTree};
    use super::super::fake_provider::{AUTH, BASE};
    use super::super::selftest::{execute, is_run_name, reply, verdict, Census, Outcome, RawDelete, RawVerbs, Report, Step, SELFTEST_TREE};
    use super::super::tree_io::{EntryKind, KotlinKind, TreeIo};

    const MUTATING: [&str; 7] = ["create_exact", "open_write", "write_all", "set_len", "rename_exact", "move_into", "delete_file"];

    fn verb_of(call: &str) -> &str {
        call.split(':').next().unwrap_or("")
    }

    fn mutating(calls: &[String]) -> usize {
        calls.iter().filter(|call| MUTATING.contains(&verb_of(call))).count()
    }

    /// The raw-verb seam over a `FakeTree`: the raw `deleteFile` refuses a directory like Kotlin
    /// does and records what had been called before it.
    struct FakeRaw<'a> {
        tree: &'a FakeTree,
        at_delete: Mutex<Option<Vec<String>>>,
    }

    impl<'a> FakeRaw<'a> {
        fn new(tree: &'a FakeTree) -> FakeRaw<'a> {
            FakeRaw { tree, at_delete: Mutex::new(None) }
        }
    }

    impl RawVerbs for FakeRaw<'_> {
        fn delete_dir_raw(&self, name: &str) -> RawDelete {
            *self.at_delete.lock().unwrap() = Some(self.tree.calls());
            match self.tree.stat(&Vec::new(), name) {
                Ok(entry) if entry.kind == EntryKind::Dir => RawDelete::IsDirectory,
                _ => RawDelete::Failed,
            }
        }

        fn count(&self, _verb: &str) -> usize {
            0
        }

        fn mutating_calls(&self) -> usize {
            mutating(&self.tree.calls())
        }

        fn modes(&self) -> Vec<String> {
            let mut modes = Vec::new();
            for call in self.tree.calls() {
                if verb_of(&call) == "create_exact" {
                    modes.push("wt".to_owned());
                } else if verb_of(&call) == "open_write" {
                    modes.push(call.rsplit(':').next().unwrap_or("").to_owned());
                }
            }
            modes
        }
    }

    fn fixture() -> FakeTree {
        let tree = FakeTree::new(AUTH, BASE);
        tree.add_dir(&[], vec![dir_entry("a"), dir_entry("b")]);
        tree.add_dir(&["a"], Vec::new());
        tree.add_dir(&["b"], Vec::new());
        tree
    }

    fn done(outcome: Outcome) -> Report {
        match outcome {
            Outcome::Done(report) => report,
            Outcome::Invalid(reason) => panic!("the guard refused: {reason}"),
        }
    }

    fn step(id: &'static str, expect: &str, got: &str, diag: bool) -> Step {
        Step { id, expect: expect.to_owned(), got: got.to_owned(), diag }
    }

    fn census() -> Census {
        vec![("root", "a".to_owned(), true, 0)]
    }

    #[test]
    fn saf_selftest_happy_run_passes_and_orders_the_raw_delete_first() {
        let tree = fixture();
        let raw = FakeRaw::new(&tree);
        let report = done(execute(&tree, &raw, SELFTEST_TREE));
        let failed: Vec<&Step> = report.steps.iter().filter(|s| !s.diag && s.got != s.expect).collect();
        assert!(failed.is_empty(), "mismatched steps: {failed:?}");
        assert!(report.ok && report.census_equal);
        let ids: Vec<&str> = report.steps.iter().map(|s| s.id).collect();
        assert_eq!(&ids[..4], ["S01", "S02", "S03", "S04"]);
        assert_eq!(report.steps[2].got, "rejected:is-directory");
        for id in ["S05", "S10", "S14", "S15", "S19", "S20", "S21", "S22", "S25", "S26"] {
            assert!(ids.contains(&id), "{id} is missing: {ids:?}");
        }
        let before_delete = raw.at_delete.lock().unwrap().clone().expect("the raw delete ran");
        assert_eq!(mutating(&before_delete), 0, "the raw directory delete runs before any mutating call: {before_delete:?}");
    }

    #[test]
    fn saf_selftest_every_created_name_carries_the_run_prefix() {
        let tree = fixture();
        let raw = FakeRaw::new(&tree);
        done(execute(&tree, &raw, SELFTEST_TREE));
        let created: Vec<String> =
            tree.calls().iter().filter_map(|call| call.strip_prefix("create_exact:").map(str::to_owned)).collect();
        assert!(created.len() >= 14, "{created:?}");
        assert!(created.iter().all(|name| is_run_name(name)), "{created:?}");
        let prefix = &created[0][..16];
        assert!(created.iter().all(|name| name.starts_with(prefix)), "one prefix per run: {created:?}");
    }

    #[test]
    fn saf_selftest_cleanup_leaves_no_prefixed_name() {
        let tree = fixture();
        let raw = FakeRaw::new(&tree);
        done(execute(&tree, &raw, SELFTEST_TREE));
        let root = Vec::new();
        let mut names: Vec<String> = tree.list(&root).unwrap().into_iter().map(|e| e.name).collect();
        names.sort();
        assert_eq!(names, ["a", "b"]);
        assert!(tree.list(&vec!["a".to_owned()]).unwrap().is_empty());
        assert!(tree.list(&vec!["b".to_owned()]).unwrap().is_empty());
    }

    #[test]
    fn saf_selftest_guard_refuses_with_zero_mutating_calls() {
        type Setup = fn(&FakeTree);
        let rows: [(&str, &str, Setup); 9] = [
            ("wrong tree name", "Other", |_| {}),
            ("a is a file", SELFTEST_TREE, |t| t.add_dir(&[], vec![file_entry("a", 0), dir_entry("b")])),
            ("b is missing", SELFTEST_TREE, |t| t.add_dir(&[], vec![dir_entry("a")])),
            ("unprefixed file in the root", SELFTEST_TREE, |t| {
                t.add_dir(&[], vec![dir_entry("a"), dir_entry("b"), file_entry("notes.txt", 1)])
            }),
            ("unprefixed file in a", SELFTEST_TREE, |t| t.add_dir(&["a"], vec![file_entry("notes.txt", 1)])),
            ("unprefixed file in b", SELFTEST_TREE, |t| t.add_dir(&["b"], vec![file_entry("0123456789abcdef", 1)])),
            ("upper-case hex prefix", SELFTEST_TREE, |t| {
                t.add_dir(&[], vec![dir_entry("a"), dir_entry("b"), file_entry("ABCDEF0123456789-x", 1)])
            }),
            ("prefixed directory", SELFTEST_TREE, |t| {
                t.add_dir(&[], vec![dir_entry("a"), dir_entry("b"), dir_entry("0123456789abcdef-d")])
            }),
            ("fifteen hex digits", SELFTEST_TREE, |t| {
                t.add_dir(&[], vec![dir_entry("a"), dir_entry("b"), file_entry("0123456789abcde-x", 1)])
            }),
        ];
        for (label, name, setup) in rows {
            let tree = fixture();
            setup(&tree);
            let raw = FakeRaw::new(&tree);
            let outcome = execute(&tree, &raw, name);
            assert!(matches!(outcome, Outcome::Invalid(_)), "{label}: the guard accepted");
            assert_eq!(mutating(&tree.calls()), 0, "{label}: mutating calls");
            assert_eq!(raw.mutating_calls(), 0, "{label}");
            assert!(raw.at_delete.lock().unwrap().is_none(), "{label}: the raw delete ran");
            let text = reply(&outcome).to_string();
            assert!(text.contains("\"invalid\":true") && text.contains("\"ok\":false"), "{label}: {text}");
        }
    }

    /// A file named `a` or `b` is refused from the root listing alone: the guard never goes on to
    /// resolve it as a directory, and no mutating call is made.
    #[test]
    fn saf_selftest_guard_refuses_a_file_named_like_a_scratch_directory_from_the_listing_alone() {
        let rows = [
            ("a is a file", vec![file_entry("a", 0), dir_entry("b")]),
            ("b is a file", vec![dir_entry("a"), file_entry("b", 0)]),
        ];
        for (label, entries) in rows {
            let tree = fixture();
            tree.add_dir(&[], entries);
            let raw = FakeRaw::new(&tree);
            let outcome = execute(&tree, &raw, SELFTEST_TREE);
            assert!(matches!(outcome, Outcome::Invalid("layout")), "{label}: the guard accepted or gave another reason");
            let calls = tree.calls();
            assert_eq!(mutating(&calls), 0, "{label}: {calls:?}");
            assert!(raw.at_delete.lock().unwrap().is_none(), "{label}: the raw delete ran");
            assert!(calls.iter().all(|call| verb_of(call) != "child_dir"), "{label}: resolved as a directory: {calls:?}");
        }
    }
    #[test]
    fn saf_selftest_guard_accepts_leftovers_of_an_earlier_run_and_leaves_them() {
        let tree = fixture();
        tree.add_dir(
            &[],
            vec![dir_entry("a"), dir_entry("b"), file_entry("0123456789abcdef-old.dat", 3)],
        );
        tree.add_dir(&["a"], vec![file_entry("fedcba9876543210-old.dat", 2)]);
        let raw = FakeRaw::new(&tree);
        let report = done(execute(&tree, &raw, SELFTEST_TREE));
        assert!(report.ok && report.census_equal, "{:?}", report.steps);
        let root = Vec::new();
        assert!(tree.list(&root).unwrap().iter().any(|e| e.name == "0123456789abcdef-old.dat"));
        assert!(tree.list(&vec!["a".to_owned()]).unwrap().iter().any(|e| e.name == "fedcba9876543210-old.dat"));
    }

    #[test]
    fn saf_selftest_a_failed_read_back_makes_ok_false() {
        let tree = fixture();
        tree.inject("read_at", KotlinKind::Io);
        let raw = FakeRaw::new(&tree);
        let report = done(execute(&tree, &raw, SELFTEST_TREE));
        assert!(!report.ok);
        assert!(report.steps.iter().any(|s| !s.diag && s.got != s.expect));
        let text = reply(&Outcome::Done(report)).to_string();
        assert!(text.contains("\"ok\":false"), "{text}");
    }

    #[test]
    fn saf_selftest_a_failed_cleanup_makes_ok_false_and_the_census_unequal() {
        let tree = fixture();
        tree.inject("delete_file", KotlinKind::Io);
        let raw = FakeRaw::new(&tree);
        let report = done(execute(&tree, &raw, SELFTEST_TREE));
        assert!(!report.ok);
        assert!(!report.census_equal);
    }

    #[test]
    fn saf_selftest_reply_is_ascii_and_echoes_no_name() {
        let tree = fixture();
        let raw = FakeRaw::new(&tree);
        let text = reply(&execute(&tree, &raw, SELFTEST_TREE)).to_string();
        assert!(text.is_ascii(), "{text}");
        assert!(text.contains("\"census_equal\":true") && text.contains("\"steps\""), "{text}");
        for needle in ["plain.dat", "sp.txt", "RisuSafSelftest", "m.dat"] {
            assert!(!text.contains(needle), "the reply echoes {needle}: {text}");
        }
    }

    #[test]
    fn saf_selftest_verdict_is_pure_and_strict() {
        let ok = vec![step("S05", "ok", "ok", false), step("S23", "recorded", "free:1", true)];
        let modes = vec!["wt".to_owned(), "rw".to_owned()];
        assert!(verdict(&ok, &census(), &census(), &modes));
        let bad = vec![step("S05", "ok", "exists", false)];
        assert!(!verdict(&bad, &census(), &census(), &modes), "a step mismatch");
        let unknown = vec![step("S05", "ok", "unknown", false)];
        assert!(!verdict(&unknown, &census(), &census(), &modes), "an unknown on a non-diag step");
        let other: Census = vec![("root", "a".to_owned(), true, 1)];
        assert!(!verdict(&ok, &census(), &other, &modes), "a census mismatch");
        assert!(!verdict(&ok, &census(), &census(), &["w".to_owned()]), "a plain w open");
        let diag = vec![step("S23", "recorded", "other", true)];
        assert!(verdict(&diag, &census(), &census(), &modes), "a diag step never blocks");
    }

    #[test]
    fn saf_selftest_run_names_need_sixteen_lower_hex_digits_and_a_dash() {
        assert!(is_run_name("0123456789abcdef-x"));
        assert!(is_run_name("0123456789abcdef-"));
        assert!(!is_run_name("0123456789abcdef"));
        assert!(!is_run_name("0123456789abcde-x"));
        assert!(!is_run_name("0123456789ABCDEF-x"));
        assert!(!is_run_name("0123456789abcdeg-x"));
        assert!(!is_run_name("a"));
        assert!(!is_run_name(""));
    }
}
