//! Guards of the calls that answer only what the provider proved: the strict listing, the
//! query by id, the create with an open mode and the cut; and of the fake provider's
//! switches. The real `AndroidTreeIo` runs over the fake, and the rows that read or write
//! bytes run on every host through `with_real_files`.

use std::sync::Arc;

use super::fake_provider::{tree, Fail, FakeProvider, Fold, Injection, RootRow};
use super::plugin::AndroidTreeIo;
use super::tree_io::{Entry, EntryKind, KotlinKind, TreeErr, TreeIo, TreeResult, WriteMode};

fn root() -> Vec<String> {
    Vec::new()
}

fn path(segments: &[&str]) -> Vec<String> {
    segments.iter().map(|segment| (*segment).to_owned()).collect()
}

fn err<T>(result: TreeResult<T>) -> TreeErr {
    match result {
        Ok(_) => panic!("expected an error"),
        Err(error) => error,
    }
}

fn exact() -> (Arc<FakeProvider>, AndroidTreeIo) {
    let provider = FakeProvider::new(Fold::Exact);
    let io = tree(&provider);
    (provider, io)
}

fn real() -> (Arc<FakeProvider>, AndroidTreeIo) {
    let provider = FakeProvider::with_real_files(Fold::Exact);
    let io = tree(&provider);
    (provider, io)
}

// ---------------------------------------------------------------------------
// The strict listing
// ---------------------------------------------------------------------------

#[test]
fn strict_listing_keeps_a_missing_size_and_says_that_a_row_was_skipped() {
    let (provider, io) = exact();
    provider.add_file("a.bin", 5);
    provider.add_file("nosize.bin", 7);
    provider.without_size("nosize.bin");
    provider.add_file("odd.bin", 1);
    provider.without_text("odd.bin");
    provider.add_dir("sub");

    let entry = |name: &str, kind, len, mtime_ms| Entry { name: name.to_owned(), kind, len, mtime_ms };
    let plain = vec![
        entry("a.bin", EntryKind::File, 5, Some(1)),
        entry("nosize.bin", EntryKind::File, 0, Some(1)),
        entry("sub", EntryKind::Dir, 0, None),
    ];
    assert_eq!(io.list(&root()).unwrap(), plain, "the ordinary listing answers as before");

    let listing = io.list_strict(&root()).unwrap();
    let rows: Vec<(&str, Option<u64>, bool)> = listing.rows.iter().map(|row| (row.name.as_str(), row.size, row.is_dir())).collect();
    assert_eq!(rows, [("a.bin", Some(5), false), ("nosize.bin", None, false), ("sub", None, true)]);
    assert!(listing.skipped, "the row without a name is reported");

    assert_eq!(io.list(&root()).unwrap(), plain, "and so it does afterwards");
}

#[test]
fn strict_listing_of_readable_rows_skips_nothing_and_passes_a_failure_on() {
    let (provider, io) = exact();
    provider.add_dir("sub");
    let listing = io.list_strict(&path(&["sub"])).unwrap();
    assert!(listing.rows.is_empty() && !listing.skipped);
    assert_eq!(err(io.list_strict(&path(&["gone"]))), TreeErr::NotFound);
    provider.script("list", vec![Injection::new(Fail::Timeout, false)]);
    assert_eq!(err(io.list_strict(&root())), TreeErr::Io);
}

// ---------------------------------------------------------------------------
// The query by id
// ---------------------------------------------------------------------------

#[test]
fn query_by_id_answers_a_row_without_listing() {
    let (provider, io) = exact();
    provider.add_dir("packs");
    provider.add_file("packs/p", 9);
    let file = io.query_by_id(&path(&["packs", "p"])).unwrap();
    assert_eq!((file.name.as_str(), file.size, file.is_dir()), ("p", Some(9), false));
    assert!(io.query_by_id(&path(&["packs"])).unwrap().is_dir());
    assert!(io.query_by_id(&root()).unwrap().is_dir(), "no segments is the root's own row");
    assert_eq!(provider.count("query"), 3);
    assert_eq!(provider.count("list"), 0);
}

#[test]
fn query_by_id_keeps_absent_revoked_refused_and_silent_apart() {
    let (provider, io) = exact();
    provider.add_file("p", 1);
    assert_eq!(err(io.query_by_id(&path(&["none"]))), TreeErr::NotFound);

    provider.script("query", vec![Injection::new(Fail::Timeout, false)]);
    assert_eq!(err(io.query_by_id(&path(&["p"]))), TreeErr::Io, "a timeout is not an absence");
    provider.script("query", vec![Injection::new(Fail::Malformed, false)]);
    assert_eq!(err(io.query_by_id(&path(&["p"]))), TreeErr::Io);
    provider.script("query", vec![Injection::reject(KotlinKind::Io, false)]);
    assert_eq!(err(io.query_by_id(&path(&["none"]))), TreeErr::Io);
    provider.script("query", vec![Injection::reject(KotlinKind::Security, false)]);
    assert_eq!(err(io.query_by_id(&path(&["p"]))), TreeErr::Denied, "the grant is still listed");

    provider.without_text("p");
    assert_eq!(err(io.query_by_id(&path(&["p"]))), TreeErr::Io, "a row without text form is there");

    provider.grant_gone();
    assert_eq!(err(io.query_by_id(&path(&["p"]))), TreeErr::Revoked);
    assert_eq!(err(io.query_by_id(&path(&["none"]))), TreeErr::Revoked);
}

#[test]
fn query_by_id_of_a_case_variant_echoes_the_request() {
    let provider = FakeProvider::new(Fold::Ascii);
    provider.add_dir("Packs");
    let io = tree(&provider);
    assert_eq!(io.query_by_id(&path(&["packs"])).unwrap().name, "packs");
    assert_eq!(io.list_strict(&root()).unwrap().rows[0].name, "Packs");
}

#[test]
fn open_read_by_id_opens_without_listing_and_keeps_its_answers_apart() {
    let (provider, io) = real();
    provider.add_dir("packs");
    provider.add_file_bytes("packs/p", b"abc");
    let file = io.open_read_by_id(&path(&["packs", "p"])).unwrap();
    let mut buf = [0u8; 3];
    assert_eq!(io.read_at(&file, 0, &mut buf), Ok(3));
    assert_eq!(&buf, b"abc");
    assert_eq!(err(io.open_read_by_id(&path(&["none"]))), TreeErr::NotFound);
    assert_eq!(err(io.open_read_by_id(&path(&["packs"]))), TreeErr::Io, "a folder is not told apart");
    assert_eq!(provider.count("list"), 0);
    provider.grant_gone();
    assert_eq!(err(io.open_read_by_id(&path(&["packs", "p"]))), TreeErr::Revoked);
}

// ---------------------------------------------------------------------------
// The create with an open mode, and the cut
// ---------------------------------------------------------------------------

#[test]
fn a_cut_file_opened_in_place_continues_at_the_new_end() {
    let (provider, io) = real();
    let file = io.create_exact_in(&root(), "t.part", WriteMode::InPlace).unwrap();
    assert_eq!(provider.modes(), ["rw"]);
    io.write_all(&file, b"0123456789").unwrap();
    io.cut(&file, 4).unwrap();
    io.write_all(&file, b"abc").unwrap();
    io.sync(&file).unwrap();
    assert_eq!(provider.bytes_of("t.part").unwrap(), b"0123abc");
    assert_eq!(provider.size("t.part"), Some(7));
}

#[test]
fn only_an_in_place_handle_is_cut_and_the_plain_create_still_truncates() {
    let (provider, io) = real();
    let file = io.create_exact(&root(), "w.dat").unwrap();
    assert_eq!(provider.modes(), ["wt"]);
    io.write_all(&file, b"0123").unwrap();
    assert_eq!(io.cut(&file, 1), Err(TreeErr::Unsupported));
    assert_eq!(provider.bytes_of("w.dat").unwrap(), b"0123");
}

// ---------------------------------------------------------------------------
// The fake provider's switches
// ---------------------------------------------------------------------------

#[test]
fn fake_real_files_are_read_back_on_every_host() {
    let (provider, io) = real();
    provider.add_file_bytes("r.dat", b"hello world");
    let file = io.open_read(&root(), "r.dat").unwrap();
    let mut buf = [0u8; 5];
    assert_eq!(io.read_at(&file, 6, &mut buf), Ok(5));
    assert_eq!(&buf, b"world");
    assert_eq!(io.read_at(&file, 11, &mut buf), Ok(0));
}

#[test]
fn fake_descriptor_that_refuses_writes() {
    let (provider, io) = real();
    provider.refuse_writes(true);
    let file = io.create_exact_in(&root(), "t.part", WriteMode::InPlace).unwrap();
    assert_eq!(io.write_all(&file, b"x"), Err(TreeErr::Io));
    assert_eq!(provider.size("t.part"), Some(0));
    provider.refuse_writes(false);
    let file = io.open_in_place(&root(), "t.part").unwrap();
    io.write_all(&file, b"x").unwrap();
    assert_eq!(provider.size("t.part"), Some(1));
}

#[test]
fn fake_gone_grant_and_root_row() {
    let (provider, io) = exact();
    provider.set_root(RootRow::File);
    assert_eq!(err(io.root()), TreeErr::Missing);
    assert!(!io.query_by_id(&root()).unwrap().is_dir());
    provider.set_root(RootRow::Missing);
    assert_eq!(err(io.root()), TreeErr::Missing);
    assert_eq!(err(io.query_by_id(&root())), TreeErr::NotFound);
    provider.set_root(RootRow::Dir);
    io.root().unwrap();
    provider.script("rootInfo", vec![Injection::new(Fail::Timeout, false)]);
    assert_eq!(err(io.root()), TreeErr::Io);
    provider.script("persisted", vec![Injection::reject(KotlinKind::Io, false)]);
    assert_eq!(err(io.root()), TreeErr::Io);
    provider.grant_gone();
    assert_eq!(err(io.root()), TreeErr::Revoked);
}

#[test]
fn fake_folder_that_lists_as_empty_still_answers_queries() {
    let (provider, io) = exact();
    provider.add_dir("keys");
    provider.add_file("keys/k", 1);
    provider.list_as_empty("keys");
    let listing = io.list_strict(&path(&["keys"])).unwrap();
    assert!(listing.rows.is_empty() && !listing.skipped);
    assert!(io.query_by_id(&path(&["keys", "k"])).is_ok());
}

#[test]
fn fake_hook_makes_a_folder_just_before_create_dir() {
    let (provider, io) = exact();
    provider.before("createDir", |provider| provider.add_dir("packs"));
    assert_eq!(err(io.create_dir_exact(&root(), "packs")), TreeErr::Exists);
    assert_eq!(provider.names(""), ["packs", "packs (1)"]);
}

#[test]
fn fake_move_onto_a_rival_made_after_the_check_is_refused() {
    let (provider, io) = exact();
    provider.add_dir("tmp");
    provider.add_dir("packs");
    provider.add_file("tmp/p", 4);
    provider.refuse_taken_moves();
    provider.before("move", |provider| provider.add_file("packs/p", 2));
    assert_eq!(io.move_into(&path(&["tmp"]), "p", &path(&["packs"])), Err(TreeErr::Unknown));
    assert_eq!(provider.size("tmp/p"), Some(4));
    assert_eq!(provider.size("packs/p"), Some(2));
    assert_eq!(provider.names("packs"), ["p"]);
}
