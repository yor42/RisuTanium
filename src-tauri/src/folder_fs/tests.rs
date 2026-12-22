//! Host tests for the folder read side. Rows named `folder_*`; `cargo test --lib
//! folder` selects them. Windows-real and Unix-real rows are `cfg`-gated and print
//! `SKIPPED <row>: <reason>` when a precondition is missing.

use std::fs;
use std::path::{Path, PathBuf};

use serde::Deserialize;

use super::fake::{logical, Fake, FinalMode, NodeKind};
use super::walk::{
    self, Outcome, ReadBudget, ReadMany, WalkCaps, MAX_LIST_CAP, PER_FILE_MAX, TOTAL_MAX, WALK_MAX_BYTES,
    WALK_MAX_FILES, WALK_MAX_MS,
};
use super::{
    floor, grammar, platform_gate, Code, FolderFs, RealFs, FILE_FLAG_OPEN_REPARSE_POINT, WINDOWS_DIR_OPEN_FLAGS,
    WINDOWS_FILE_OPEN_FLAGS,
};

const BOTH: [FinalMode; 2] = [FinalMode::Some, FinalMode::None];

fn canon() -> PathBuf {
    logical("/proj")
}

fn fake(mode: FinalMode) -> Fake {
    let f = Fake::new(mode);
    f.dir("/proj");
    f
}

fn strings(rels: &[&str]) -> Vec<String> {
    rels.iter().map(|s| (*s).to_owned()).collect()
}

fn full_budget() -> ReadBudget {
    ReadBudget { per_file: PER_FILE_MAX, total: TOTAL_MAX }
}

fn read_fake(f: &Fake, rels: &[&str]) -> ReadMany {
    walk::read_many(f, &canon(), &strings(rels), full_budget(), false).unwrap()
}

fn code_at(m: &ReadMany, i: usize) -> Option<Code> {
    match &m.files[i].outcome {
        Outcome::Failed(c) => Some(*c),
        Outcome::Bytes { .. } => None,
    }
}

fn bytes_at(m: &ReadMany, i: usize) -> Option<Vec<u8>> {
    match &m.files[i].outcome {
        Outcome::Bytes { size, offset, .. } => {
            Some(m.bytes[*offset as usize..(*offset + *size) as usize].to_vec())
        }
        Outcome::Failed(_) => None,
    }
}

fn caps(max_files: usize) -> WalkCaps {
    WalkCaps { max_files, max_bytes: WALK_MAX_BYTES, ms: WALK_MAX_MS }
}

// ---------------------------------------------------------------------------
// Codes, platform gate, grammar (R11, R1)
// ---------------------------------------------------------------------------

#[test]
fn folder_codes_use_the_wire_strings() {
    let wire = [
        "not-consented",
        "root-missing",
        "app-data",
        "drive-root",
        "profile-root",
        "floor-dir",
        "unusable",
        "invalid",
        "link",
        "not-exact",
        "not-found",
        "floor",
        "changed",
        "in-use",
        "read-only",
        "unsupported-fs",
        "unverifiable",
        "too-large",
        "io",
        "folder-unsupported",
        "bad-handle",
        "grant-expired",
        "no-right",
        "once-used",
        "identity-changed",
        "claim-gone",
        "overlap",
        "not-saved",
        "run-limit",
        "other-share",
        "this-pc",
        "wsl-folder",
        "profile-share",
        "root-revoked",
        "provider-unsupported",
        "store-write-failed",
        "sync-folder",
    ];
    let have: Vec<&str> = Code::ALL.iter().map(|c| c.as_str()).collect();
    assert_eq!(have, wire);
}

#[test]
fn folder_r11_non_desktop_answers_folder_unsupported() {
    assert_eq!(platform_gate(false), Err(Code::FolderUnsupported));
    assert_eq!(platform_gate(true), Ok(()));
}

#[test]
fn folder_r1_grammar_matrix() {
    let refused = [
        "..",
        "a/../b",
        ".",
        "./a",
        "/a",
        "a/",
        "a//b",
        "",
        "C:x",
        "C:\\x",
        "\\\\srv\\s",
        "a\\b",
        "f:ads",
        "f.txt:ads",
        "a<b",
        "a>b",
        "a\"b",
        "a|b",
        "a?b",
        "a*b",
        "a\u{0}b",
        "a\u{1f}b",
        "a\u{7f}b",
        "con",
        "CON",
        "con.txt",
        "dir/Prn",
        "aux.tar.gz",
        "NUL",
        "com1",
        "COM9.txt",
        "lpt3",
        "COM\u{b9}",
        "com\u{b2}.txt",
        "LPT\u{b3}",
        "CONIN$",
        "conout$",
        "a.",
        "a ",
        "dir./b",
        "dir /b",
    ];
    for path in refused {
        assert_eq!(grammar::parse_rel(path), Err(Code::Invalid), "{path:?} must be refused");
    }
    let accepted = [
        "a",
        "a/b/c.txt",
        "com10",
        "com0",
        "lpt",
        "console",
        "conin",
        "com.txt1",
        ".env.example",
        "caf\u{e9}.txt",
        "a b/c d",
        "~agents~1.md",
    ];
    for path in accepted {
        assert!(grammar::parse_rel(path).is_ok(), "{path:?} must pass");
    }
    assert_eq!(grammar::parse_rel("a/b").unwrap(), vec!["a", "b"]);
    assert_eq!(grammar::parse_dir("").unwrap(), Vec::<&str>::new());
    assert_eq!(grammar::parse_dir(".."), Err(Code::Invalid));

    let segment_255 = "s".repeat(255);
    let segment_256 = "s".repeat(256);
    assert!(grammar::parse_rel(&segment_255).is_ok());
    assert_eq!(grammar::parse_rel(&segment_256), Err(Code::Invalid));
    // Bytes, not characters: 128 two-byte characters are 256 bytes.
    assert_eq!(grammar::parse_rel(&"\u{e9}".repeat(128)), Err(Code::Invalid));
    assert!(grammar::parse_rel(&"\u{e9}".repeat(127)).is_ok());

    let depth_32 = vec!["d"; 32].join("/");
    let depth_33 = vec!["d"; 33].join("/");
    assert!(grammar::parse_rel(&depth_32).is_ok());
    assert_eq!(grammar::parse_rel(&depth_33), Err(Code::Invalid));

    let long_ok = vec!["x".repeat(63); 16].join("/");
    assert!(long_ok.len() <= 1024);
    assert!(grammar::parse_rel(&long_ok).is_ok());
    let long_bad = vec!["x".repeat(65); 16].join("/");
    assert!(long_bad.len() > 1024);
    assert_eq!(grammar::parse_rel(&long_bad), Err(Code::Invalid));
}

// ---------------------------------------------------------------------------
// The floor fixture (R9)
// ---------------------------------------------------------------------------

#[derive(Deserialize)]
struct FloorFile {
    v: u32,
    ops: Vec<OpRow>,
    dirs: Vec<DirRow>,
}

#[derive(Deserialize)]
struct OpRow {
    op: String,
    path: String,
    to: Option<String>,
    verdict: String,
}

#[derive(Deserialize)]
struct DirRow {
    path: String,
    verdict: String,
    #[serde(default)]
    insensitive: bool,
}

fn segments(path: &str) -> Vec<&str> {
    if path.is_empty() {
        Vec::new()
    } else {
        path.split('/').collect()
    }
}

fn floor_fixture() -> FloorFile {
    let file: FloorFile = serde_json::from_str(include_str!("../../tests/fixtures/folder-floor-cases.json")).unwrap();
    assert_eq!(file.v, 1);
    file
}

#[test]
fn folder_r9_every_floor_fixture_row_gives_the_same_verdict() {
    let file = floor_fixture();
    assert!(file.ops.len() > 80);
    for row in &file.ops {
        let path = segments(&row.path);
        let refused = match row.op.as_str() {
            "read" => floor::read_floor(&path),
            "list" | "walk" => floor::dir_listing_floor(&path),
            "write" | "delete" => floor::write_floor(&path),
            "move" => {
                let to = segments(row.to.as_deref().expect("a move row names its destination"));
                floor::write_floor(&path) || floor::write_floor(&to)
            }
            other => panic!("unknown op {other}"),
        };
        let want = match row.verdict.as_str() {
            "floor" => true,
            "ok" => false,
            other => panic!("unknown verdict {other}"),
        };
        assert_eq!(refused, want, "{} {:?} -> {:?}", row.op, row.path, row.to);
    }
}

#[test]
fn folder_r9_every_floor_dir_fixture_row_gives_the_same_verdict() {
    let file = floor_fixture();
    assert!(file.dirs.len() > 40);
    for row in &file.dirs {
        let path = segments(&row.path);
        let refused = floor::floor_dir(&path, row.insensitive);
        assert_eq!(refused, row.verdict == "floor-dir", "dir {:?} insensitive={}", row.path, row.insensitive);
        assert_eq!(floor::floor_dir_path(Path::new(&row.path), row.insensitive), refused);
    }
}

#[test]
fn folder_r9_a_credential_tree_or_shape_is_floor_at_any_depth() {
    // Trees match one segment anywhere; shapes match a contiguous run, so the
    // order and adjacency of the segments count.
    assert!(floor::read_floor(&["a", ".KUBE", "config"]));
    assert!(floor::read_floor(&["AppData", "Local", "Google", "Chrome", "User Data", "x"]));
    assert!(floor::read_floor(&["Google", "Chrome", ".env.example"]));
    assert!(floor::write_floor(&["Firefox", "Profiles", "x", "prefs.js"]));
    assert!(!floor::read_floor(&["Chrome", "Google", "notes.txt"]));
    assert!(!floor::read_floor(&["Google", "Drive", "Chrome", "notes.txt"]));
    assert!(!floor::read_floor(&["Google", "Chromebook", "x"]));
    assert!(!floor::read_floor(&["myGoogle", "Chrome", "x"]));
    assert!(!floor::read_floor(&["Profiles", "me.txt"]));
}

#[test]
fn folder_r9_floor_fold_matches_deny_path_key() {
    // Final sigma folds to sigma, the Kelvin sign lowers to `k`.
    assert_eq!(floor::fold_key("\u{3a3}\u{3a3}"), floor::fold_key("\u{3c3}\u{3c2}"));
    assert_eq!(floor::fold_key("\u{212a}"), "k");
    assert!(floor::read_floor(&["a.\u{212a}EY"]));
}

// ---------------------------------------------------------------------------
// Resolver on the fake: links, identity, exact spelling (R2, R3, R18, R26, R28)
// ---------------------------------------------------------------------------

#[test]
fn folder_r2_a_link_at_any_component_is_refused() {
    for mode in BOTH {
        let f = fake(mode);
        f.dir("/proj/real").file("/proj/real/x.txt", b"x").file("/proj/leaf.txt", b"l");
        f.link("/proj/d", "/proj/real").link("/proj/l.txt", "/proj/leaf.txt");
        let m = read_fake(&f, &["d/x.txt", "l.txt", "real/x.txt"]);
        assert_eq!(code_at(&m, 0), Some(Code::Link), "{mode:?} link directory");
        assert_eq!(code_at(&m, 1), Some(Code::Link), "{mode:?} link file");
        assert_eq!(bytes_at(&m, 2), Some(b"x".to_vec()), "{mode:?} control");
        assert!(m.bytes == b"x");
    }
}

#[test]
fn folder_r2_a_reparse_tag_that_is_not_a_name_surrogate_passes() {
    for mode in BOTH {
        let f = fake(mode);
        f.file("/proj/cloud.txt", b"hydrated").set_attrs("/proj/cloud.txt", 0x0000_0400);
        let m = read_fake(&f, &["cloud.txt"]);
        assert_eq!(bytes_at(&m, 0), Some(b"hydrated".to_vec()), "{mode:?}");
    }
}

#[test]
fn folder_r3_final_path_outside_the_root_gives_changed() {
    let f = fake(FinalMode::Some);
    f.file("/proj/a.txt", b"inside").file("/outside/secret.txt", b"secret");
    f.before_open("/proj/a.txt", |s| s.replace("/proj/a.txt", NodeKind::Link(logical("/outside/secret.txt"))));
    let m = read_fake(&f, &["a.txt"]);
    assert_eq!(code_at(&m, 0), Some(Code::Changed));
    assert!(m.bytes.is_empty());
}

#[test]
fn folder_r3_a_sibling_with_the_root_as_string_prefix_counts_as_outside() {
    let f = fake(FinalMode::Some);
    f.file("/proj/a.txt", b"inside").file("/proj2/secret.txt", b"secret");
    f.before_open("/proj/a.txt", |s| s.replace("/proj/a.txt", NodeKind::Link(logical("/proj2/secret.txt"))));
    let m = read_fake(&f, &["a.txt"]);
    assert_eq!(code_at(&m, 0), Some(Code::Changed));
    assert!(walk::starts_with_components(&logical("/proj/a"), &logical("/proj"), false));
    assert!(!walk::starts_with_components(&logical("/proj2/a"), &logical("/proj"), false));
}

#[test]
fn folder_r3_an_identity_mismatch_gives_changed() {
    let f = fake(FinalMode::None);
    f.file("/proj/a.txt", b"before");
    f.before_open("/proj/a.txt", |s| s.replace("/proj/a.txt", NodeKind::File(b"after".to_vec())));
    let m = read_fake(&f, &["a.txt"]);
    assert_eq!(code_at(&m, 0), Some(Code::Changed));
    assert!(m.bytes.is_empty());
}

#[test]
fn folder_r3_a_root_handle_whose_final_path_is_not_the_canonical_root_is_refused() {
    let f = fake(FinalMode::Some);
    f.file("/proj/a.txt", b"inside").dir("/elsewhere");
    f.before_open("/proj", |s| s.move_final("/proj", "/elsewhere"));
    assert_eq!(walk::read_many(&f, &canon(), &strings(&["a.txt"]), full_budget(), false).err(), Some(Code::RootMissing));
    assert_eq!(f.opens().len(), 1, "only the root was opened");
}

#[test]
fn folder_r3_a_root_handle_that_is_not_the_stat_ed_directory_is_refused() {
    let f = fake(FinalMode::None);
    f.file("/proj/a.txt", b"inside");
    f.before_open("/proj", |s| s.replace("/proj", NodeKind::Dir));
    assert_eq!(walk::read_many(&f, &canon(), &strings(&["a.txt"]), full_budget(), false).err(), Some(Code::RootMissing));
    assert_eq!(f.opens().len(), 1, "only the root was opened");
}

#[test]
fn folder_r26_a_link_swapped_in_after_the_walk_returns_nothing() {
    for mode in BOTH {
        let f = fake(mode);
        f.file("/proj/a.txt", b"inside").file("/outside/secret.txt", b"secret");
        f.before_open("/proj/a.txt", |s| s.replace("/proj/a.txt", NodeKind::Link(logical("/outside/secret.txt"))));
        let m = read_fake(&f, &["a.txt"]);
        let want = if mode == FinalMode::Some { Code::Changed } else { Code::Link };
        assert_eq!(code_at(&m, 0), Some(want), "{mode:?}");
        assert!(m.bytes.is_empty(), "{mode:?}");
    }
}

#[test]
fn folder_r26_data_opens_carry_no_reparse_flag() {
    assert_eq!(WINDOWS_FILE_OPEN_FLAGS & FILE_FLAG_OPEN_REPARSE_POINT, 0);
    assert_eq!(WINDOWS_DIR_OPEN_FLAGS & FILE_FLAG_OPEN_REPARSE_POINT, 0);
    assert_ne!(WINDOWS_DIR_OPEN_FLAGS, 0);
    let f = fake(FinalMode::Some);
    f.file("/proj/d/a.txt", b"x");
    read_fake(&f, &["d/a.txt"]);
    let opens = f.opens();
    assert!(!opens.is_empty());
    for open in opens {
        assert_eq!(open.flags & FILE_FLAG_OPEN_REPARSE_POINT, 0, "{:?}", open.path);
        assert_eq!(open.flags, if open.dir { WINDOWS_DIR_OPEN_FLAGS } else { WINDOWS_FILE_OPEN_FLAGS });
    }
}

#[test]
fn folder_r18_exact_spelling_on_an_insensitive_volume() {
    for mode in BOTH {
        let f = Fake::new(mode).insensitive();
        f.dir("/proj");
        f.file("/proj/README.md", b"r");
        f.file("/proj/cafe\u{301}.txt", b"nfd");
        f.file("/proj/AGENTS-long-name.md", b"a").alias("AGENTS~1.MD", "AGENTS-long-name.md");
        f.file("/proj/Docs/inner.txt", b"i");
        let m = read_fake(
            &f,
            &["README.md", "readme.md", "caf\u{e9}.txt", "cafe\u{301}.txt", "AGENTS~1.MD", "docs/inner.txt", "Docs/inner.txt"],
        );
        assert_eq!(bytes_at(&m, 0), Some(b"r".to_vec()), "{mode:?} exact");
        assert_eq!(code_at(&m, 1), Some(Code::NotExact), "{mode:?} case variant");
        assert_eq!(code_at(&m, 2), Some(Code::NotExact), "{mode:?} NFC for NFD");
        assert_eq!(bytes_at(&m, 3), Some(b"nfd".to_vec()), "{mode:?} stored spelling");
        assert_eq!(code_at(&m, 4), Some(Code::NotExact), "{mode:?} 8.3 alias");
        assert_eq!(code_at(&m, 5), Some(Code::NotExact), "{mode:?} case-variant ancestor");
        assert_eq!(bytes_at(&m, 6), Some(b"i".to_vec()), "{mode:?} exact ancestor");
    }
}

#[test]
fn folder_r18_a_create_path_is_proved_in_ancestor_mode() {
    for mode in BOTH {
        let f = Fake::new(mode).insensitive();
        f.dir("/proj");
        f.file("/proj/README.md", b"r").dir("/proj/Docs").file("/proj/plain.txt", b"p");
        let root = canon();
        let mut session = walk::Session::new(&f, &root, false, Code::Unverifiable);
        // The create path under a case-variant ancestor.
        assert_eq!(session.resolve_ancestor(&["docs", "new.txt"]).err(), Some(Code::NotExact), "{mode:?}");
        // The create path `readme.md` while `README.md` exists.
        assert_eq!(session.resolve_ancestor(&["readme.md"]).err(), Some(Code::NotExact), "{mode:?}");
        // An exact ancestor and a new leaf: the deepest existing directory is returned.
        let found = session.resolve_ancestor(&["Docs", "new.txt"]).ok().unwrap();
        assert_eq!(found.resolved, 1, "{mode:?}");
        assert_eq!(found.disk, canon().join("Docs"), "{mode:?}");
        // Two new levels below an existing directory.
        let found = session.resolve_ancestor(&["Docs", "a", "b.txt"]).ok().unwrap();
        assert_eq!(found.resolved, 1, "{mode:?}");
        // An existing file at the end exists as written.
        let found = session.resolve_ancestor(&["plain.txt"]).ok().unwrap();
        assert_eq!(found.resolved, 1, "{mode:?}");
        // A file in the middle of the path cannot hold a child.
        assert_eq!(session.resolve_ancestor(&["plain.txt", "x"]).err(), Some(Code::Invalid), "{mode:?}");
    }
}

#[test]
fn folder_r18_listings_are_cached_per_directory() {
    let f = fake(FinalMode::None);
    f.file("/proj/a.txt", b"a").file("/proj/b.txt", b"b").file("/proj/sub/c.txt", b"c").file("/proj/sub/d.txt", b"d");
    let m = read_fake(&f, &["a.txt", "b.txt", "sub/c.txt", "sub/d.txt", "a.txt"]);
    for i in 0..5 {
        assert!(bytes_at(&m, i).is_some(), "file {i}");
    }
    assert_eq!(f.calls().list, 2, "one listing for the root and one for sub");
}

#[test]
fn folder_r28_a_failing_final_path_query_never_falls_back() {
    let f = fake(FinalMode::Some);
    f.file("/proj/a.txt", b"a").file("/proj/b.txt", b"b");
    f.fail_final("/proj/a.txt");
    let m = read_fake(&f, &["a.txt", "b.txt"]);
    assert_eq!(code_at(&m, 0), Some(Code::Unverifiable));
    assert_eq!(bytes_at(&m, 1), Some(b"b".to_vec()));
    assert_eq!(m.bytes, b"b", "nothing of the unverified file is returned");

    let g = fake(FinalMode::Some);
    g.file("/proj/a.txt", b"a");
    g.fail_final("/proj");
    let root = canon();
    let at_pick = walk::Session::new(&g, &root, false, Code::Unusable);
    assert_eq!(at_pick.root().err(), Some(Code::Unusable));
    let per_command = walk::read_many(&g, &root, &strings(&["a.txt"]), full_budget(), false).unwrap();
    assert_eq!(code_at(&per_command, 0), Some(Code::Unverifiable));
    assert!(per_command.bytes.is_empty());
    assert_eq!(walk::list(&g, &root, "", 10, false).err(), Some(Code::Unverifiable));
}

#[test]
fn folder_r15_a_root_that_is_gone_or_changed_is_root_missing_everywhere() {
    fn deleted(f: &Fake) {
        f.remove("/proj");
    }
    fn renamed(f: &Fake) {
        f.rename("/proj", "/proj-old");
    }
    fn case_renamed(f: &Fake) {
        f.rename("/proj", "/Proj");
    }
    fn replaced_by_link(f: &Fake) {
        f.remove("/proj");
        f.dir("/elsewhere");
        f.link("/proj", "/elsewhere");
    }
    let setups: [(&str, bool, fn(&Fake)); 4] = [
        ("deleted", false, deleted as fn(&Fake)),
        ("renamed", false, renamed as fn(&Fake)),
        ("case-renamed", true, case_renamed as fn(&Fake)),
        ("replaced by a link", false, replaced_by_link as fn(&Fake)),
    ];
    for mode in BOTH {
        for (name, insensitive, setup) in setups {
            let f = if insensitive { Fake::new(mode).insensitive() } else { Fake::new(mode) };
            f.dir("/proj").file("/proj/a.txt", b"a");
            setup(&f);
            let root = canon();
            let label = format!("{name} {mode:?}");
            assert_eq!(walk::list(&f, &root, "", 10, false).err(), Some(Code::RootMissing), "list {label}");
            assert_eq!(walk::walk(&f, &root, "", caps(10), false).err(), Some(Code::RootMissing), "walk {label}");
            assert_eq!(
                walk::read_many(&f, &root, &strings(&["a.txt"]), full_budget(), false).err(),
                Some(Code::RootMissing),
                "read_many {label}"
            );
            assert_eq!(walk::hash(&f, &root, "a.txt", false).err(), Some(Code::RootMissing), "hash {label}");
        }
    }
}

#[test]
fn folder_r25_a_change_during_enumeration_gives_changed() {
    let f = fake(FinalMode::Some);
    f.file("/proj/sub/a.txt", b"a");
    f.after_list("/proj/sub", |s| s.move_final("/proj/sub", "/proj/other"));
    assert_eq!(walk::list(&f, &canon(), "sub", 10, false).err(), Some(Code::Changed));

    let g = fake(FinalMode::None);
    g.file("/proj/sub/a.txt", b"a");
    g.after_list("/proj/sub", |s| s.replace("/proj/sub", NodeKind::Dir));
    assert_eq!(walk::list(&g, &canon(), "sub", 10, false).err(), Some(Code::Changed));

    for mode in BOTH {
        let w = fake(mode);
        w.file("/proj/sub/a.txt", b"a");
        if mode == FinalMode::Some {
            w.after_list("/proj/sub", |s| s.move_final("/proj/sub", "/proj/other"));
        } else {
            w.after_list("/proj/sub", |s| s.replace("/proj/sub", NodeKind::Dir));
        }
        assert_eq!(walk::walk(&w, &canon(), "", caps(10), false).err(), Some(Code::Changed), "walk {mode:?}");
    }
}

// ---------------------------------------------------------------------------
// Operations on the fake: order, caps, list, walk, hash, frame
// ---------------------------------------------------------------------------

#[test]
fn folder_grammar_and_floor_come_before_any_fs_call() {
    let f = fake(FinalMode::Some);
    let root = canon();
    let m = walk::read_many(&f, &root, &strings(&[".env", "../x", "a b.", ".ssh/id", "con"]), full_budget(), false).unwrap();
    let codes: Vec<Option<Code>> = (0..5).map(|i| code_at(&m, i)).collect();
    assert_eq!(
        codes,
        vec![Some(Code::Floor), Some(Code::Invalid), Some(Code::Invalid), Some(Code::Floor), Some(Code::Invalid)]
    );
    assert_eq!(walk::list(&f, &root, "../x", 10, false).err(), Some(Code::Invalid));
    assert_eq!(walk::list(&f, &root, ".ssh", 10, false).err(), Some(Code::Floor));
    assert_eq!(walk::walk(&f, &root, ".gnupg", caps(10), false).err(), Some(Code::Floor));
    assert_eq!(walk::hash(&f, &root, ".env", false).err(), Some(Code::Floor));
    assert_eq!(walk::hash(&f, &root, "", false).err(), Some(Code::Invalid));
    assert_eq!(f.total_calls(), 0);
}

#[test]
fn folder_caps_above_their_maxima_are_refused() {
    let f = fake(FinalMode::Some);
    let root = canon();
    assert_eq!(walk::list(&f, &root, "", MAX_LIST_CAP + 1, false).err(), Some(Code::Invalid));
    assert_eq!(walk::list(&f, &root, "", 0, false).err(), Some(Code::Invalid));
    assert!(walk::list(&f, &root, "", MAX_LIST_CAP, false).is_ok());
    assert_eq!(walk::walk(&f, &root, "", caps(WALK_MAX_FILES + 1), false).err(), Some(Code::Invalid));
    let too_many_bytes = WalkCaps { max_files: 1, max_bytes: WALK_MAX_BYTES + 1, ms: 1 };
    assert_eq!(walk::walk(&f, &root, "", too_many_bytes, false).err(), Some(Code::Invalid));
    let too_long = WalkCaps { max_files: 1, max_bytes: 1, ms: WALK_MAX_MS + 1 };
    assert_eq!(walk::walk(&f, &root, "", too_long, false).err(), Some(Code::Invalid));
    let many: Vec<String> = (0..257).map(|i| format!("f{i}.txt")).collect();
    assert_eq!(walk::read_many(&f, &root, &many, full_budget(), false).err(), Some(Code::Invalid));
    let big = ReadBudget { per_file: PER_FILE_MAX + 1, total: TOTAL_MAX };
    assert_eq!(walk::read_many(&f, &root, &many[..1], big, false).err(), Some(Code::Invalid));
    let huge = ReadBudget { per_file: 1, total: TOTAL_MAX + 1 };
    assert_eq!(walk::read_many(&f, &root, &many[..1], huge, false).err(), Some(Code::Invalid));
}

#[test]
fn folder_list_hides_floor_and_temp_names_and_marks_links() {
    for mode in BOTH {
        let f = fake(mode);
        f.file("/proj/a.txt", b"a").file("/proj/.env", b"s").file("/proj/.rt-0123456789abcdef.tmp", b"t");
        f.dir("/proj/.ssh").dir("/proj/.git").dir("/proj/src").fifo("/proj/pipe");
        f.file("/proj/real.txt", b"r").link("/proj/ln", "/proj/real.txt");
        f.file("/proj/big.bin", &vec![0u8; 1024 * 1024 + 1]);
        let reply = walk::list(&f, &canon(), "", 100, false).unwrap();
        let names: Vec<&str> = reply.entries.iter().map(|e| e.name.as_str()).collect();
        assert_eq!(names, vec![".git", "a.txt", "big.bin", "ln", "real.txt", "src"], "{mode:?}");
        let ln = reply.entries.iter().find(|e| e.name == "ln").unwrap();
        assert!(ln.link);
        let big = reply.entries.iter().find(|e| e.name == "big.bin").unwrap();
        assert!(big.large);
        assert_eq!(big.size, 1024 * 1024 + 1);
        assert_eq!(reply.entries.iter().find(|e| e.name == "src").unwrap().kind, "dir");
        assert!(!reply.truncated);
        let capped = walk::list(&f, &canon(), "", 2, false).unwrap();
        assert_eq!(capped.entries.len(), 2);
        assert!(capped.truncated);
        let json = serde_json::to_value(&reply.entries[1]).unwrap();
        assert_eq!(json, serde_json::json!({"name": "a.txt", "kind": "file", "size": 1}));
    }
}

/// An `OsString` that is not valid text: a stray byte on Unix, an unpaired
/// surrogate on Windows.
fn not_text(prefix: &str, suffix: &str) -> std::ffi::OsString {
    #[cfg(unix)]
    {
        use std::os::unix::ffi::OsStringExt;
        let mut bytes = prefix.as_bytes().to_vec();
        bytes.push(0xFF);
        bytes.extend_from_slice(suffix.as_bytes());
        std::ffi::OsString::from_vec(bytes)
    }
    #[cfg(windows)]
    {
        use std::os::windows::ffi::OsStringExt;
        let mut wide: Vec<u16> = prefix.encode_utf16().collect();
        wide.push(0xD800);
        wide.extend(suffix.encode_utf16());
        std::ffi::OsString::from_wide(&wide)
    }
}

#[test]
fn folder_list_applies_the_floor_to_names_that_are_not_text() {
    for mode in BOTH {
        let f = fake(mode);
        let floor_prefix = not_text("id_rsa", "");
        let floor_suffix = not_text("", ".pem");
        let plain = not_text("notes", "");
        assert!(floor_prefix.to_str().is_none() && floor_suffix.to_str().is_none() && plain.to_str().is_none());
        f.file("/proj/a.txt", b"a");
        f.file_named("/proj", floor_prefix, b"k").file_named("/proj", floor_suffix, b"k").file_named("/proj", plain, b"n");
        let reply = walk::list(&f, &canon(), "", 100, false).unwrap();
        let listed: Vec<(&str, bool)> = reply.entries.iter().map(|e| (e.name.as_str(), e.unaddressable)).collect();
        assert_eq!(listed, vec![("a.txt", false), ("notes\u{FFFD}", true)], "{mode:?}");
    }
}

#[test]
fn folder_walk_budgets_report_truncated() {
    for mode in BOTH {
        let f = fake(mode);
        f.file("/proj/a.txt", &[0u8; 10]).file("/proj/b.txt", &[0u8; 10]).file("/proj/c.txt", &[0u8; 10]);
        let all = walk::walk(&f, &canon(), "", caps(10), false).unwrap();
        assert_eq!(all.files.len(), 3);
        assert!(!all.truncated);
        let by_count = walk::walk(&f, &canon(), "", caps(2), false).unwrap();
        assert_eq!(by_count.files.len(), 2);
        assert!(by_count.truncated);
        let by_bytes = walk::walk(&f, &canon(), "", WalkCaps { max_files: 10, max_bytes: 25, ms: 5000 }, false).unwrap();
        assert_eq!(by_bytes.files.len(), 2);
        assert!(by_bytes.truncated);
        let by_time = walk::walk(&f, &canon(), "", WalkCaps { max_files: 10, max_bytes: 1000, ms: 0 }, false).unwrap();
        assert!(by_time.files.is_empty());
        assert!(by_time.truncated);
    }
}

#[test]
fn folder_list_and_walk_omit_a_browser_shape_and_keep_its_siblings() {
    for mode in BOTH {
        let f = fake(mode);
        f.file("/proj/Google/Chrome/User Data/Default/Login Data", b"secret");
        f.file("/proj/Google/Photos/a.jpg", b"jpg");
        f.file("/proj/Google/note.txt", b"n");
        let above = walk::list(&f, &canon(), "Google", 100, false).unwrap();
        let names: Vec<&str> = above.entries.iter().map(|e| e.name.as_str()).collect();
        assert_eq!(names, vec!["Photos", "note.txt"], "{mode:?} list omits Chrome");
        assert_eq!(walk::list(&f, &canon(), "Google/Chrome", 100, false).err(), Some(Code::Floor), "{mode:?}");
        let all = walk::walk(&f, &canon(), "", caps(100), false).unwrap();
        let rels: Vec<&str> = all.files.iter().map(|x| x.rel.as_str()).collect();
        assert_eq!(rels, vec!["Google/Photos/a.jpg", "Google/note.txt"], "{mode:?} walk opens nothing under Chrome");
        assert_eq!(walk::walk(&f, &canon(), "Google/Chrome", caps(100), false).err(), Some(Code::Floor), "{mode:?}");
        let read = read_fake(&f, &["Google/Chrome/User Data/Default/Login Data", "Google/Photos/a.jpg"]);
        assert_eq!(code_at(&read, 0), Some(Code::Floor), "{mode:?}");
        assert_eq!(bytes_at(&read, 1), Some(b"jpg".to_vec()), "{mode:?}");
    }
}

#[test]
fn folder_list_and_walk_omit_a_mail_profile_directory_and_keep_its_siblings() {
    for mode in BOTH {
        let f = fake(mode);
        f.file("/proj/Thunderbird/Profiles/a/logins.json", b"secret");
        f.file("/proj/Thunderbird/notes.txt", b"n");
        let above = walk::list(&f, &canon(), "Thunderbird", 100, false).unwrap();
        let names: Vec<&str> = above.entries.iter().map(|e| e.name.as_str()).collect();
        assert_eq!(names, vec!["notes.txt"], "{mode:?} list omits Profiles");
        assert_eq!(walk::list(&f, &canon(), "Thunderbird/Profiles", 100, false).err(), Some(Code::Floor), "{mode:?}");
        let all = walk::walk(&f, &canon(), "", caps(100), false).unwrap();
        let rels: Vec<&str> = all.files.iter().map(|x| x.rel.as_str()).collect();
        assert_eq!(rels, vec!["Thunderbird/notes.txt"], "{mode:?} walk opens nothing under Profiles");
        assert_eq!(walk::walk(&f, &canon(), "Thunderbird/Profiles", caps(100), false).err(), Some(Code::Floor), "{mode:?}");
        let read = read_fake(&f, &["Thunderbird/Profiles/a/logins.json", "Thunderbird/notes.txt"]);
        assert_eq!(code_at(&read, 0), Some(Code::Floor), "{mode:?}");
        assert_eq!(bytes_at(&read, 1), Some(b"n".to_vec()), "{mode:?}");
    }
}

#[test]
fn folder_hash_streams_in_64_kib_chunks() {
    let f = fake(FinalMode::Some);
    let data: Vec<u8> = (0..200_000u32).map(|i| (i % 251) as u8).collect();
    f.file("/proj/big.bin", &data).file("/proj/hello.txt", b"hello");
    let reply = walk::hash(&f, &canon(), "big.bin", false).unwrap();
    assert_eq!(reply.size, 200_000);
    assert_eq!(reply.hash, walk::sha256_hex(&data));
    assert!(f.max_read_buf() <= 64 * 1024);
    assert!(f.calls().read >= 4);
    let hello = walk::hash(&f, &canon(), "hello.txt", false).unwrap();
    assert_eq!(hello.hash, "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824");
    assert_eq!(hello.size, 5);
}

fn from_hex(hex: &str) -> Vec<u8> {
    (0..hex.len() / 2).map(|i| u8::from_str_radix(&hex[i * 2..i * 2 + 2], 16).unwrap()).collect()
}

#[test]
fn folder_golden_frame_encoder_bytes() {
    // Twin of `folderBackend.test.ts golden frame`: the same hex literal is decoded there.
    let golden = from_hex(concat!(
        "b90000007b2276223a312c2266696c6573223a5b7b2272656c223a22612e747874222c2273697a65223a352c22736861323536223a22",
        "32636632346462613566623061333065323665383362326163356239653239653162313631653563316661373432356537333034",
        "333336323933386239383234222c226f6666736574223a302c226c656e223a357d2c7b2272656c223a222e656e76222c22636f6465",
        "223a22666c6f6f72227d5d2c227472756e6361746564223a66616c73657d68656c6c6f",
    ));
    let reply = ReadMany {
        files: vec![
            walk::ReadEntry {
                rel: "a.txt".to_owned(),
                outcome: Outcome::Bytes {
                    size: 5,
                    sha256: "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824".to_owned(),
                    offset: 0,
                },
            },
            walk::ReadEntry { rel: ".env".to_owned(), outcome: Outcome::Failed(Code::Floor) },
        ],
        bytes: b"hello".to_vec(),
        truncated: false,
    };
    assert_eq!(walk::encode_frame(&reply), golden);
}

#[test]
fn folder_frame_follows_a_real_read() {
    let f = fake(FinalMode::Some);
    f.file("/proj/a.txt", b"hello").file("/proj/b.txt", b"world!");
    let m = read_fake(&f, &["a.txt", ".env", "b.txt"]);
    let frame = walk::encode_frame(&m);
    let header_len = u32::from_le_bytes(frame[..4].try_into().unwrap()) as usize;
    let header: serde_json::Value = serde_json::from_slice(&frame[4..4 + header_len]).unwrap();
    let section = &frame[4 + header_len..];
    assert_eq!(section, b"helloworld!");
    assert_eq!(header["v"], 1);
    assert_eq!(header["truncated"], false);
    let files = header["files"].as_array().unwrap();
    assert_eq!(files.len(), 3);
    assert_eq!(files[1], serde_json::json!({"rel": ".env", "code": "floor"}));
    assert_eq!(files[2]["offset"], 5);
    assert_eq!(files[2]["len"], 6);
    assert_eq!(files[2]["size"], 6);
}

// ---------------------------------------------------------------------------
// Real host file system rows (R10, R12, R19, R31)
// ---------------------------------------------------------------------------

struct TempRoot(PathBuf);

impl TempRoot {
    fn new(tag: &str) -> TempRoot {
        let nanos = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos();
        let path = std::env::temp_dir().join(format!("risu-folder-{tag}-{}-{nanos}", std::process::id()));
        fs::create_dir_all(&path).unwrap();
        TempRoot(fs::canonicalize(&path).unwrap())
    }

    fn path(&self) -> &Path {
        &self.0
    }

    fn put(&self, rel: &str, bytes: &[u8]) {
        let at = self.0.join(rel);
        fs::create_dir_all(at.parent().unwrap()).unwrap();
        fs::write(at, bytes).unwrap();
    }
}

impl Drop for TempRoot {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn host_fold() -> bool {
    cfg!(windows)
}

fn read_real(root: &Path, rels: &[&str], per_file: u64, total: u64) -> ReadMany {
    walk::read_many(&RealFs, root, &strings(rels), ReadBudget { per_file, total }, host_fold()).unwrap()
}

#[cfg(unix)]
fn symlink_dir(target: &Path, link: &Path) -> std::io::Result<()> {
    std::os::unix::fs::symlink(target, link)
}

#[cfg(windows)]
fn symlink_dir(target: &Path, link: &Path) -> std::io::Result<()> {
    std::os::windows::fs::symlink_dir(target, link)
}

#[cfg(unix)]
fn symlink_file(target: &Path, link: &Path) -> std::io::Result<()> {
    std::os::unix::fs::symlink(target, link)
}

#[cfg(windows)]
fn symlink_file(target: &Path, link: &Path) -> std::io::Result<()> {
    std::os::windows::fs::symlink_file(target, link)
}

fn populate(root: &TempRoot) {
    root.put("a.txt", b"alpha");
    root.put("sub/b.txt", b"bravo");
    root.put(".git/HEAD", b"ref");
    root.put("node_modules/x.js", b"x");
    root.put("sub/.rt-0123456789abcdef.tmp", b"t");
    root.put(".env", b"SECRET=1");
    root.put(".ssh/id", b"key");
    root.put("sub/.aws/c", b"c");
    root.put("big.bin", &vec![7u8; 1024 * 1024 + 512 * 1024]);
}

#[test]
fn folder_r10_walk_skips_what_it_must_and_flags_large_files() {
    let root = TempRoot::new("r10");
    populate(&root);
    root.put("outside/o.txt", b"o");
    let linked = root.path().join("outside");
    let mut links = true;
    if symlink_dir(&linked, &root.path().join("dirlink")).is_err() {
        eprintln!("SKIPPED folder_r10 link rows: symlink creation failed");
        links = false;
    }
    if links && symlink_file(&root.path().join("a.txt"), &root.path().join("filelink.txt")).is_err() {
        eprintln!("SKIPPED folder_r10 file link row: symlink creation failed");
    }
    let reply = walk::walk(&RealFs, root.path(), "", caps(5000), host_fold()).unwrap();
    let rels: Vec<&str> = reply.files.iter().map(|f| f.rel.as_str()).collect();
    assert_eq!(rels, vec!["a.txt", "big.bin", "outside/o.txt", "sub/b.txt"]);
    assert!(!reply.truncated);
    let big = reply.files.iter().find(|f| f.rel == "big.bin").unwrap();
    assert!(big.large);
    assert_eq!(big.size, 1024 * 1024 + 512 * 1024);
    assert!(!reply.files.iter().find(|f| f.rel == "a.txt").unwrap().large);

    let limited = walk::walk(&RealFs, root.path(), "", caps(1), host_fold()).unwrap();
    assert_eq!(limited.files.len(), 1);
    assert!(limited.truncated);
    let by_bytes = walk::walk(&RealFs, root.path(), "", WalkCaps { max_files: 100, max_bytes: 8, ms: 5000 }, host_fold()).unwrap();
    assert!(by_bytes.truncated);
    let sub = walk::walk(&RealFs, root.path(), "sub", caps(100), host_fold()).unwrap();
    assert_eq!(sub.files.iter().map(|f| f.rel.as_str()).collect::<Vec<_>>(), vec!["sub/b.txt"]);
}

#[test]
fn folder_r19_the_floor_holds_in_read_many_list_and_walk() {
    let root = TempRoot::new("r19");
    populate(&root);
    let m = read_real(root.path(), &[".env", "a.txt", ".ssh/id", "sub/.aws/c", ".git/HEAD"], PER_FILE_MAX, TOTAL_MAX);
    assert_eq!(code_at(&m, 0), Some(Code::Floor));
    assert_eq!(bytes_at(&m, 1), Some(b"alpha".to_vec()));
    assert_eq!(code_at(&m, 2), Some(Code::Floor));
    assert_eq!(code_at(&m, 3), Some(Code::Floor));
    assert_eq!(bytes_at(&m, 4), Some(b"ref".to_vec()));
    assert_eq!(m.bytes, b"alpharef");

    let listed = walk::list(&RealFs, root.path(), "", 100, host_fold()).unwrap();
    let names: Vec<&str> = listed.entries.iter().map(|e| e.name.as_str()).collect();
    assert_eq!(names, vec![".git", "a.txt", "big.bin", "node_modules", "sub"]);
    let inner = walk::list(&RealFs, root.path(), "sub", 100, host_fold()).unwrap();
    let names: Vec<&str> = inner.entries.iter().map(|e| e.name.as_str()).collect();
    assert_eq!(names, vec!["b.txt"]);
    assert_eq!(walk::list(&RealFs, root.path(), ".ssh", 100, host_fold()).err(), Some(Code::Floor));
    assert_eq!(walk::walk(&RealFs, root.path(), ".ssh", caps(10), host_fold()).err(), Some(Code::Floor));
    assert_eq!(walk::hash(&RealFs, root.path(), ".env", host_fold()).err(), Some(Code::Floor));
    let hashed = walk::hash(&RealFs, root.path(), "a.txt", host_fold()).unwrap();
    assert_eq!(hashed.hash, walk::sha256_hex(b"alpha"));
}

#[test]
fn folder_r31_the_per_file_budget_is_bounded() {
    let root = TempRoot::new("r31");
    root.put("three.bin", &vec![1u8; 3 * 1024 * 1024]);
    root.put("small.txt", b"small");
    let rels = strings(&["three.bin"]);
    let over = ReadBudget { per_file: PER_FILE_MAX + 1, total: TOTAL_MAX };
    assert_eq!(walk::read_many(&RealFs, root.path(), &rels, over, host_fold()).err(), Some(Code::Invalid));
    let wide = read_real(root.path(), &["three.bin"], PER_FILE_MAX, TOTAL_MAX);
    assert_eq!(bytes_at(&wide, 0).map(|b| b.len()), Some(3 * 1024 * 1024));
    let narrow = read_real(root.path(), &["three.bin", "small.txt"], 1024 * 1024, TOTAL_MAX);
    assert_eq!(code_at(&narrow, 0), Some(Code::TooLarge));
    assert_eq!(bytes_at(&narrow, 1), Some(b"small".to_vec()));
    assert!(!narrow.truncated);
    // The total runs out: this and every later file answer too-large and the reply says so.
    let tight = read_real(root.path(), &["small.txt", "three.bin", "small.txt"], PER_FILE_MAX, 1024 * 1024);
    assert_eq!(bytes_at(&tight, 0), Some(b"small".to_vec()));
    assert_eq!(code_at(&tight, 1), Some(Code::TooLarge));
    assert_eq!(code_at(&tight, 2), Some(Code::TooLarge));
    assert!(tight.truncated);
}

#[test]
fn folder_r12_a_hardlink_to_an_outside_file_is_readable() {
    let outside = TempRoot::new("r12-out");
    let root = TempRoot::new("r12");
    outside.put("secret.txt", b"outside");
    if fs::hard_link(outside.path().join("secret.txt"), root.path().join("h.txt")).is_err() {
        eprintln!("SKIPPED folder_r12: hard link creation failed");
        return;
    }
    // Documented limitation: a hard link is the same file, so nothing marks it.
    let m = read_real(root.path(), &["h.txt"], PER_FILE_MAX, TOTAL_MAX);
    assert_eq!(bytes_at(&m, 0), Some(b"outside".to_vec()));
}

#[test]
fn folder_r15_a_real_root_that_is_gone_or_renamed_is_root_missing() {
    let root = TempRoot::new("r15");
    root.put("a.txt", b"a");
    let canon = root.path().to_path_buf();
    let moved = canon.with_file_name(format!("{}-moved", canon.file_name().unwrap().to_string_lossy()));
    fs::rename(&canon, &moved).unwrap();
    let rels = strings(&["a.txt"]);
    assert_eq!(walk::read_many(&RealFs, &canon, &rels, full_budget(), host_fold()).err(), Some(Code::RootMissing));
    assert_eq!(walk::list(&RealFs, &canon, "", 10, host_fold()).err(), Some(Code::RootMissing));
    // Replaced by a link to the moved directory.
    if symlink_dir(&moved, &canon).is_ok() {
        assert_eq!(walk::list(&RealFs, &canon, "", 10, host_fold()).err(), Some(Code::RootMissing));
        // A directory symlink is removed with remove_file on Unix and with remove_dir on Windows.
        fs::remove_file(&canon).or_else(|_| fs::remove_dir(&canon)).unwrap();
    } else {
        eprintln!("SKIPPED folder_r15 link row: symlink creation failed");
    }
    fs::rename(&moved, &canon).unwrap();
}

// ---------------------------------------------------------------------------
// Windows real rows (R5, R6, R7)
// ---------------------------------------------------------------------------

#[cfg(windows)]
mod windows_real {
    use super::*;
    use std::process::Command;

    fn junction(link: &Path, target: &Path) -> bool {
        Command::new("cmd")
            .args(["/C", "mklink", "/J"])
            .arg(link)
            .arg(target)
            .output()
            .map(|o| o.status.success())
            .unwrap_or(false)
    }

    #[test]
    fn folder_r5_a_junction_is_refused_inward_and_outward() {
        let outside = TempRoot::new("r5-out");
        outside.put("o.txt", b"outside");
        let root = TempRoot::new("r5");
        root.put("in/g.txt", b"inside");
        let out_link = root.path().join("jo");
        let in_link = root.path().join("ji");
        if !junction(&out_link, outside.path()) || !junction(&in_link, &root.path().join("in")) {
            eprintln!("SKIPPED folder_r5 junction rows: junction creation failed");
            return;
        }
        let m = read_real(root.path(), &["jo/o.txt", "ji/g.txt", "in/g.txt"], PER_FILE_MAX, TOTAL_MAX);
        assert_eq!(code_at(&m, 0), Some(Code::Link));
        assert_eq!(code_at(&m, 1), Some(Code::Link));
        assert_eq!(bytes_at(&m, 2), Some(b"inside".to_vec()));
        let walked = walk::walk(&RealFs, root.path(), "", caps(100), true).unwrap();
        let rels: Vec<&str> = walked.files.iter().map(|f| f.rel.as_str()).collect();
        assert_eq!(rels, vec!["in/g.txt"]);
        assert_eq!(walk::list(&RealFs, root.path(), "jo", 10, true).err(), Some(Code::Link));
        // Removing a junction removes the link only.
        fs::remove_dir(&out_link).unwrap();
        fs::remove_dir(&in_link).unwrap();
        assert!(outside.path().join("o.txt").exists());

        let target = root.path().join("in").join("g.txt");
        if symlink_file(&target, &root.path().join("sl.txt")).is_err() {
            eprintln!("SKIPPED folder_r5 symlink row: symlink creation failed");
            return;
        }
        let m = read_real(root.path(), &["sl.txt"], PER_FILE_MAX, TOTAL_MAX);
        assert_eq!(code_at(&m, 0), Some(Code::Link));
    }

    fn short_name(dir: &Path, long: &str) -> Option<String> {
        let out = Command::new("cmd").args(["/C", "dir", "/x"]).arg(dir).output().ok()?;
        let text = String::from_utf8_lossy(&out.stdout).into_owned();
        for line in text.lines() {
            if line.contains(long) {
                if let Some(token) = line.split_whitespace().find(|t| t.contains('~')) {
                    return Some(token.to_owned());
                }
            }
        }
        None
    }

    #[test]
    fn folder_r6_an_8_3_alias_is_not_exact() {
        let root = TempRoot::new("r6");
        root.put("AGENTS-long-name.md", b"agents");
        let Some(short) = short_name(root.path(), "AGENTS-long-name.md") else {
            eprintln!("SKIPPED folder_r6: this volume has no 8.3 name for the file");
            return;
        };
        let m = read_real(root.path(), &["AGENTS-long-name.md", &short], PER_FILE_MAX, TOTAL_MAX);
        assert_eq!(bytes_at(&m, 0), Some(b"agents".to_vec()));
        assert_eq!(code_at(&m, 1), Some(Code::NotExact), "alias {short}");
        assert_eq!(m.bytes, b"agents", "nothing of the alias read is returned");
    }

    #[test]
    fn folder_r7_long_paths_case_variants_and_the_final_path_ffi() {
        let root = TempRoot::new("r7");
        let levels: Vec<String> = (0..8).map(|i| format!("{}{i}", "d".repeat(40))).collect();
        let rel = format!("{}/deep.txt", levels.join("/"));
        let full = root.path().join(rel.replace('/', "\\"));
        assert!(full.as_os_str().len() > 300);
        fs::create_dir_all(full.parent().unwrap()).unwrap();
        fs::write(&full, b"deep").unwrap();
        root.put("a.txt", b"a");

        let m = read_real(root.path(), &[&rel, "A.TXT", "a.txt"], PER_FILE_MAX, TOTAL_MAX);
        assert_eq!(bytes_at(&m, 0), Some(b"deep".to_vec()));
        assert_eq!(code_at(&m, 1), Some(Code::NotExact));
        assert_eq!(bytes_at(&m, 2), Some(b"a".to_vec()));

        // The FFI final path equals the standard library's canonical path.
        assert_eq!(super::super::real_windows::final_path_of(root.path()).unwrap(), fs::canonicalize(root.path()).unwrap());
        let dir = RealFs.open_root(root.path()).unwrap();
        let file = RealFs.open_file_at(&dir, std::ffi::OsStr::new("a.txt")).unwrap();
        let reported = RealFs.final_path_file(&file).unwrap().unwrap();
        assert_eq!(reported, fs::canonicalize(root.path().join("a.txt")).unwrap());
    }
}

// ---------------------------------------------------------------------------
// Unix real rows (R8, R18u, E4, R25)
// ---------------------------------------------------------------------------

#[cfg(unix)]
mod unix_real {
    use super::*;
    use std::ffi::OsStr;
    use std::os::unix::ffi::OsStrExt;

    #[test]
    fn folder_r8_links_and_fifos_are_refused() {
        let outside = TempRoot::new("r8-out");
        outside.put("o.txt", b"outside");
        outside.put("d/x.txt", b"x");
        let root = TempRoot::new("r8");
        root.put("real/x.txt", b"x");
        symlink_file(&outside.path().join("o.txt"), &root.path().join("lf")).unwrap();
        symlink_dir(&outside.path().join("d"), &root.path().join("ld")).unwrap();
        symlink_file(&root.path().join("loop"), &root.path().join("loop")).unwrap();
        let fifo = root.path().join("pipe");
        let name = std::ffi::CString::new(fifo.as_os_str().as_bytes()).unwrap();
        // SAFETY: a NUL-terminated path in a fresh temp directory.
        assert_eq!(unsafe { libc::mkfifo(name.as_ptr(), 0o600) }, 0);
        let m = read_real(root.path(), &["lf", "ld/x.txt", "loop", "pipe", "real/x.txt"], PER_FILE_MAX, TOTAL_MAX);
        assert_eq!(code_at(&m, 0), Some(Code::Link));
        assert_eq!(code_at(&m, 1), Some(Code::Link));
        assert_eq!(code_at(&m, 2), Some(Code::Link));
        assert_eq!(code_at(&m, 3), Some(Code::Invalid));
        assert_eq!(bytes_at(&m, 4), Some(b"x".to_vec()));
    }

    #[test]
    fn folder_e4_one_descriptor_lists_twice() {
        let root = TempRoot::new("e4");
        root.put("a.txt", b"a");
        root.put("b.txt", b"b");
        root.put("c/d.txt", b"d");
        let dir = RealFs.open_root(root.path()).unwrap();
        let sorted = |mut v: Vec<(std::ffi::OsString, super::super::Meta)>| {
            v.sort_by(|a, b| a.0.cmp(&b.0));
            v.into_iter().map(|(n, _)| n).collect::<Vec<_>>()
        };
        let first = sorted(RealFs.list(&dir).unwrap());
        let second = sorted(RealFs.list(&dir).unwrap());
        assert_eq!(first.len(), 3);
        assert_eq!(first, second);
    }

    #[test]
    fn folder_r25_a_listing_comes_from_the_descriptor() {
        let root = TempRoot::new("r25u");
        root.put("only.txt", b"o");
        let dir = RealFs.open_root(root.path()).unwrap();
        let moved = root.path().with_file_name(format!("{}-moved", root.path().file_name().unwrap().to_string_lossy()));
        fs::rename(root.path(), &moved).unwrap();
        let listed = RealFs.list(&dir).unwrap();
        fs::rename(&moved, root.path()).unwrap();
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].0.as_os_str(), OsStr::new("only.txt"));
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn folder_r18u_linux_names_are_exact() {
        let root = TempRoot::new("r18u");
        root.put("a.txt", b"lower");
        root.put("A.txt", b"upper");
        root.put("cafe\u{301}.txt", b"nfd");
        let m = read_real(root.path(), &["a.txt", "A.txt", "cafe\u{301}.txt", "caf\u{e9}.txt"], PER_FILE_MAX, TOTAL_MAX);
        assert_eq!(bytes_at(&m, 0), Some(b"lower".to_vec()));
        assert_eq!(bytes_at(&m, 1), Some(b"upper".to_vec()));
        assert_eq!(bytes_at(&m, 2), Some(b"nfd".to_vec()));
        assert_eq!(code_at(&m, 3), Some(Code::NotFound));
        let listed = walk::list(&RealFs, root.path(), "", 100, false).unwrap();
        let nfd = listed.entries.iter().find(|e| e.name == "cafe\u{301}.txt").expect("the NFD file is listed");
        assert!(!nfd.unaddressable);
        assert!(listed.entries.iter().all(|e| e.name != "caf\u{e9}.txt"));
    }
}

#[derive(Deserialize)]
struct RunnableFile {
    v: u32,
    extensions: Vec<String>,
    cases: Vec<RunnableCase>,
}

#[derive(Deserialize)]
struct RunnableCase {
    name: String,
    runnable: bool,
}

fn runnable_fixture() -> RunnableFile {
    let file: RunnableFile = serde_json::from_str(include_str!("../../tests/fixtures/folder-runnable-cases.json")).unwrap();
    assert_eq!(file.v, 1);
    file
}

#[test]
fn folder_runnable_twin_matches_fixture_extensions_and_cases() {
    use super::runnable::{runnable_name, RUNNABLE_EXTENSIONS};
    let file = runnable_fixture();
    assert_eq!(file.extensions.iter().map(String::as_str).collect::<Vec<_>>(), RUNNABLE_EXTENSIONS.to_vec());
    assert!(file.cases.len() > 60);
    for case in &file.cases {
        assert_eq!(runnable_name(&case.name), case.runnable, "{:?}", case.name);
    }
}
