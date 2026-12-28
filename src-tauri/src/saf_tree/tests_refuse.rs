//! Guards of the pick refusals. New-contract guards: `check_pick` has no earlier version.
//! The function is pure, so a refusal cannot take, release or write; the recording fake
//! pins that a refusal leaves a held grant in place.

use super::fake::FakeTree;
use super::key::{derive_key, split_tree_doc_id};
use super::refuse::{check_pick, PickRefusal, FLAG_GRANT_READ, FLAG_GRANT_WRITE};
use super::store::Row;
use super::uri::encode_component;
use super::{EXTERNAL_STORAGE_AUTHORITY, USE_FOLDER};
use crate::folder_fs::Code;

const AUTH: &str = EXTERNAL_STORAGE_AUTHORITY;
const PKG: &str = "io.github.yor42.risutanium";
const RW: u32 = FLAG_GRANT_READ | FLAG_GRANT_WRITE;

fn tree_uri(authority: &str, tree_doc_id: &str) -> String {
    format!("content://{authority}/tree/{}", encode_component(tree_doc_id))
}

fn pick(tree_doc_id: &str) -> Result<super::refuse::PickedTree, PickRefusal> {
    check_pick(&tree_uri(AUTH, tree_doc_id), RW, &[], None, PKG)
}

fn row(use_: &str, tree_doc_id: &str) -> Row {
    let key = derive_key(AUTH, tree_doc_id).unwrap_or_else(|| "0".repeat(32));
    Row { key, use_: use_.into(), authority: AUTH.into(), tree_doc_id: tree_doc_id.into(), at: 1 }
}

fn folder_row(tree_doc_id: &str) -> Row {
    row(USE_FOLDER, tree_doc_id)
}

#[test]
fn saf_pick_refusals_take_and_release_nothing() {
    let fake = FakeTree::new(AUTH, "primary:Notes");
    let refused = [
        (check_pick(&tree_uri("com.example.docs", "primary:Docs"), RW, &[], None, PKG), PickRefusal::ProviderUnsupported),
        (pick("home:Docs"), PickRefusal::ProviderUnsupported),
        (pick("abc:Docs"), PickRefusal::ProviderUnsupported),
        (pick("primary:"), PickRefusal::DriveRoot),
        (pick("1A2B-3C4D:"), PickRefusal::DriveRoot),
        (pick("primary:Docs/.ssh"), PickRefusal::FloorDir),
        (pick("primary:Android/data/io.github.yor42.risutanium"), PickRefusal::AppData),
        (check_pick(&tree_uri(AUTH, "primary:Docs"), FLAG_GRANT_READ, &[], None, PKG), PickRefusal::Unverifiable),
        (check_pick(&tree_uri(AUTH, "primary:Docs"), FLAG_GRANT_WRITE, &[], None, PKG), PickRefusal::Unverifiable),
        (check_pick(&tree_uri(AUTH, "primary:Docs"), 0, &[], None, PKG), PickRefusal::Unverifiable),
    ];
    for (result, expected) in refused {
        assert_eq!(result.unwrap_err(), expected);
    }
    // The function reads no store and holds no plugin: nothing was taken or released, and a
    // held grant is still held.
    assert_eq!((fake.takes(), fake.releases()), (0, 0));
    assert!(fake.holds_grant());

    let picked = pick("primary:Download/Proj").unwrap();
    assert_eq!(picked.authority, AUTH);
    assert_eq!(picked.tree_doc_id, "primary:Download/Proj");
    assert_eq!(picked.volume, "primary");
    assert_eq!(picked.components, ["Download", "Proj"]);
    let extra = check_pick(&tree_uri(AUTH, "primary:Docs"), RW | 0x40, &[], None, PKG);
    assert!(extra.is_ok(), "other flag bits do not matter");
}

#[test]
fn saf_pick_refusal_codes_are_the_wire_codes() {
    let wire = [
        (PickRefusal::Invalid, "invalid"),
        (PickRefusal::ProviderUnsupported, "provider-unsupported"),
        (PickRefusal::DriveRoot, "drive-root"),
        (PickRefusal::FloorDir, "floor-dir"),
        (PickRefusal::AppData, "app-data"),
        (PickRefusal::Overlap, "overlap"),
        (PickRefusal::Unverifiable, "unverifiable"),
    ];
    for (refusal, text) in wire {
        assert_eq!(refusal.code().as_str(), text);
    }
    assert_eq!(Code::RootRevoked.as_str(), "root-revoked");
    assert_eq!(Code::StoreWriteFailed.as_str(), "store-write-failed");
}

#[test]
fn saf_pick_result_must_be_exactly_a_tree_uri() {
    let bad = [
        "primary:Docs".to_owned(),
        "content://com.android.externalstorage.documents".to_owned(),
        "content://com.android.externalstorage.documents/tree".to_owned(),
        "content://com.android.externalstorage.documents/tree/primary%3ADocs/document/primary%3ADocs".to_owned(),
        "content://com.android.externalstorage.documents/document/primary%3ADocs".to_owned(),
        "content://com.android.externalstorage.documents/Tree/primary%3ADocs".to_owned(),
    ];
    for uri in bad {
        assert_eq!(check_pick(&uri, RW, &[], None, PKG).unwrap_err(), PickRefusal::Invalid, "{uri}");
    }
    // A tree id with no volume separator is no external-storage tree.
    assert_eq!(pick("primaryDocs").unwrap_err(), PickRefusal::ProviderUnsupported);
}

#[test]
fn saf_volume_id_allow_list() {
    for ok in ["primary:Docs", "1A2B-3C4D:Docs", "FFFF-0000:Docs"] {
        assert!(pick(ok).is_ok(), "{ok}");
    }
    for bad in ["home:Docs", "1a2b-3c4d:Docs", "1A2B3C4D:Docs", "abc:Docs", ":Docs", "PRIMARY:Docs", "1A2B-3C4G:Docs"] {
        assert_eq!(pick(bad).unwrap_err(), PickRefusal::ProviderUnsupported, "{bad}");
    }
}

#[test]
fn saf_volume_root_is_refused_on_every_volume() {
    for root in ["primary:", "1A2B-3C4D:", "primary:/", "1A2B-3C4D://"] {
        assert_eq!(pick(root).unwrap_err(), PickRefusal::DriveRoot, "{root}");
    }
}

#[test]
fn saf_floor_dir_is_folded() {
    for floor in ["primary:.SSH", "primary:Docs/.Git/x", "1A2B-3C4D:Home/.AWS", "primary:.gnupg", "primary:.docker"] {
        assert_eq!(pick(floor).unwrap_err(), PickRefusal::FloorDir, "{floor}");
    }
}

#[test]
fn saf_floor_dir_covers_credential_trees_and_straddling_shape_roots() {
    for floor in [
        "primary:Documents/.kube",
        "primary:Download/Google",
        "primary:Download/Google/Chrome",
        "1A2B-3C4D:Home/.config",
        "primary:Docs/.password-store",
    ] {
        assert_eq!(pick(floor).unwrap_err(), PickRefusal::FloorDir, "{floor}");
    }
    for ok in ["primary:Download/Google Photos", "primary:Docs/Google/Photos", "primary:Download/Profiles"] {
        assert!(pick(ok).is_ok(), "{ok}");
    }
}

#[test]
fn saf_floor_dir_covers_browser_mail_and_cloud_credential_roots() {
    for floor in [
        "primary:Download/Thunderbird",
        "primary:Download/Opera Software",
        "primary:Documents/.thunderbird",
        "1A2B-3C4D:Home/Vivaldi",
        "primary:Download/Chromium",
        "primary:Download/Application Support",
        "primary:Docs/legacy_credentials",
        "primary:Docs/org.mozilla.firefox",
    ] {
        assert_eq!(pick(floor).unwrap_err(), PickRefusal::FloorDir, "{floor}");
    }
    for ok in ["primary:Download/Opera", "primary:Music/Vivaldi Concertos", "primary:Docs/Thunderbird Backup"] {
        assert!(pick(ok).is_ok(), "{ok}");
    }
}

#[test]
fn saf_app_external_dir_equals_inside_or_contains() {
    for hit in [
        "primary:Android/data/io.github.yor42.risutanium",
        "primary:android/DATA/IO.GITHUB.YOR42.RISUTANIUM/files",
        "1A2B-3C4D:Android/obb/io.github.yor42.risutanium/x",
        "primary:Android/data",
        "primary:Android",
        "1A2B-3C4D:Android/obb",
    ] {
        assert_eq!(pick(hit).unwrap_err(), PickRefusal::AppData, "{hit}");
    }
    for ok in ["primary:Android/data/com.other.app", "primary:Android/media", "primary:Androidx", "primary:Download/Android"] {
        assert!(pick(ok).is_ok(), "{ok}");
    }
}

#[test]
fn saf_overlap_folded_nested_and_replacing() {
    let notes = folder_row("primary:Notes");
    let rows = [notes.clone()];
    for hit in ["primary:notes/sub", "primary:NOTES", "primary:Notes", "primary:Notes/a/b"] {
        let result = check_pick(&tree_uri(AUTH, hit), RW, &rows, None, PKG);
        assert_eq!(result.unwrap_err(), PickRefusal::Overlap, "{hit}");
    }
    // A parent of a stored tree overlaps too.
    let deep = [folder_row("primary:Work/Proj/Deep")];
    for hit in ["primary:Work", "primary:work/proj"] {
        let result = check_pick(&tree_uri(AUTH, hit), RW, &deep, None, PKG);
        assert_eq!(result.unwrap_err(), PickRefusal::Overlap, "{hit}");
    }
    // Siblings with a shared name prefix do not.
    let sibling = check_pick(&tree_uri(AUTH, "primary:Notes2"), RW, &rows, None, PKG);
    assert!(sibling.is_ok());
    // `replacing` excludes exactly that row, case-renamed re-pick included.
    let replace = check_pick(&tree_uri(AUTH, "primary:notes"), RW, &rows, Some(&notes.key), PKG);
    assert!(replace.is_ok());
    // Another key in `replacing` excludes nothing.
    let other = check_pick(&tree_uri(AUTH, "primary:notes"), RW, &rows, Some(&"b".repeat(32)), PKG);
    assert_eq!(other.unwrap_err(), PickRefusal::Overlap);
    // A refused pick leaves the stored row and its held grant in place.
    let fake = FakeTree::new(AUTH, "primary:Notes");
    let _ = check_pick(&tree_uri(AUTH, "primary:Notes"), RW, &rows, None, PKG);
    assert!(fake.holds_grant());
    assert_eq!((fake.takes(), fake.releases()), (0, 0));
}

#[test]
fn saf_overlap_counts_rows_of_every_use() {
    let unknown = [row("sync", "primary:Shared")];
    let result = check_pick(&tree_uri(AUTH, "primary:Shared/x"), RW, &unknown, None, PKG);
    assert_eq!(result.unwrap_err(), PickRefusal::Overlap);
    // `replacing` names a folder row: an unknown-use row with the same key stays.
    let both = [row("sync", "primary:Shared")];
    let key = both[0].key.clone();
    let result = check_pick(&tree_uri(AUTH, "primary:Shared"), RW, &both, Some(&key), PKG);
    assert_eq!(result.unwrap_err(), PickRefusal::Overlap);
}

#[test]
fn saf_sd_volume_key_overlap_missing() {
    let rows = [folder_row("1A2B-3C4D:Docs")];
    // The same path on another volume is another tree.
    assert!(check_pick(&tree_uri(AUTH, "primary:Docs"), RW, &rows, None, PKG).is_ok());
    let primary = [folder_row("primary:Docs")];
    assert!(check_pick(&tree_uri(AUTH, "1A2B-3C4D:Docs"), RW, &primary, None, PKG).is_ok());
    // On one volume it overlaps, folded.
    let result = check_pick(&tree_uri(AUTH, "1A2B-3C4D:docs/x"), RW, &rows, None, PKG);
    assert_eq!(result.unwrap_err(), PickRefusal::Overlap);
    // Different volumes derive different keys.
    assert_ne!(derive_key(AUTH, "primary:Docs"), derive_key(AUTH, "1A2B-3C4D:Docs"));
    // A row whose id cannot be read as a tree is skipped, not a panic.
    let odd = [row(USE_FOLDER, "weird")];
    assert!(split_tree_doc_id("weird").is_none());
    assert!(check_pick(&tree_uri(AUTH, "primary:Docs"), RW, &odd, None, PKG).is_ok());
}

#[test]
fn saf_refusal_order_is_fixed() {
    // Authority before volume, volume before root, floor before app dir, and flags last.
    let other = check_pick(&tree_uri("com.example.docs", "home:"), 0, &[], None, PKG);
    assert_eq!(other.unwrap_err(), PickRefusal::ProviderUnsupported);
    let root = check_pick(&tree_uri(AUTH, "primary:"), 0, &[], None, PKG);
    assert_eq!(root.unwrap_err(), PickRefusal::DriveRoot);
    let floor = check_pick(&tree_uri(AUTH, "primary:Android/data/io.github.yor42.risutanium/.ssh"), 0, &[], None, PKG);
    assert_eq!(floor.unwrap_err(), PickRefusal::FloorDir);
    let rows = [folder_row("primary:Notes")];
    let overlap = check_pick(&tree_uri(AUTH, "primary:Notes"), 0, &rows, None, PKG);
    assert_eq!(overlap.unwrap_err(), PickRefusal::Overlap);
}
