//! The device self-test of the sink over Android's folder access, run over the fake provider
//! with real descriptors. Synthetic data only.

use std::sync::Arc;
use std::time::Duration;

use serde_json::Value;

use super::selftest_saf::{content, execute, len_of, test_id, tree_name_of, Action, Sizes, SELFTEST_TREE};
use super::envelope::WRITE_CHUNK;
use crate::saf_tree::plugin::test_provider::{FakeProvider, Fold, AUTH, BASE};
use crate::saf_tree::plugin::Transport;

/// Android's storage folds case and refuses a move onto a taken name.
fn android() -> Arc<FakeProvider> {
    let provider = FakeProvider::with_real_files(Fold::Ascii);
    provider.refuse_taken_moves();
    provider
}

fn sizes() -> Sizes {
    Sizes {
        shards: 4,
        big: u64::from(WRITE_CHUNK) * 2 + 5,
        reads: 8,
        loop_time: Duration::from_secs(30),
        loop_bytes: 700_000,
        release_wait: Duration::from_secs(10),
        release_poll: Duration::from_millis(10),
    }
}

fn run_on(provider: &Arc<FakeProvider>, tree_name: &str, action: Action, sizes: Sizes) -> Value {
    execute(Arc::clone(provider) as Arc<dyn Transport>, AUTH, BASE, tree_name, action, sizes)
}

fn run(provider: &Arc<FakeProvider>, action: Action) -> Value {
    run_on(provider, SELFTEST_TREE, action, sizes())
}

fn mutations(provider: &FakeProvider) -> usize {
    ["createDir", "createFile", "openWrite", "rename", "move", "deleteFile"].iter().map(|verb| provider.count(verb)).sum()
}

fn assert_ok(reply: &Value) {
    assert_eq!(reply["ok"], true, "{reply}");
    assert!(reply["steps"].as_array().is_some_and(|steps| !steps.is_empty()), "{reply}");
    assert!(reply["steps"].as_array().unwrap().iter().all(|step| step["match"] == true), "{reply}");
    assert!(reply.to_string().is_ascii(), "{reply}");
}

fn got<'a>(reply: &'a Value, id: &str) -> &'a str {
    reply["steps"]
        .as_array()
        .and_then(|steps| steps.iter().find(|step| step["id"] == id))
        .and_then(|step| step["got"].as_str())
        .unwrap_or_else(|| panic!("no step {id}: {reply}"))
}

/// A pack path and the bytes its name says it holds.
fn pack(len: u64) -> (String, Vec<u8>) {
    let id = test_id(Some("aa"), len).unwrap();
    let name = format!("{}.rtp", id.as_str());
    let bytes = content(&name, len);
    (format!("packs/aa/{name}"), bytes)
}

fn with_packs() -> Arc<FakeProvider> {
    let provider = android();
    for dir in ["packs", "packs/aa", "tmp"] {
        provider.add_dir(dir);
    }
    provider
}

#[test]
fn a_name_carries_its_length_and_its_bytes() {
    for len in [0, 1, 1024, 32 * 1024 * 1024] {
        let id = test_id(None, len).unwrap();
        assert_eq!(len_of(id.as_str()), Some(len));
        assert_ne!(&id.as_str()[..2], "vv");
    }
    assert_eq!(len_of(&"a".repeat(26)), None);
    assert_eq!(content("a.rtp", 100).len(), 100);
    assert_ne!(content("a.rtp", 100), content("a.rti", 100));
}

#[test]
fn the_rows_pass_and_leave_only_what_they_say() {
    let provider = android();
    let reply = run(&provider, Action::Rows);
    assert_ok(&reply);
    for id in ["G1-state", "G2-bytes", "G3-bytes", "G4-temp", "G5-refused", "G5-own", "G6-publish", "G6-after"] {
        got(&reply, id);
    }
    assert!(provider.is_dir("packs/VV") && !provider.has("packs/vv"));
    assert!(provider.names("tmp").is_empty());
    assert!(provider.names("keys").is_empty());
}

#[test]
fn the_rows_need_an_empty_folder() {
    let provider = android();
    provider.add_dir("tmp");
    let reply = run(&provider, Action::Rows);
    assert_eq!(reply["ok"], false, "{reply}");
    assert_eq!(mutations(&provider), 0);
}

#[test]
fn a_loop_leaves_complete_packs_that_the_check_accepts() {
    let provider = android();
    let reply = run(&provider, Action::Loop);
    assert_ok(&reply);
    let published = reply["published"].as_u64().unwrap();
    assert!(published >= 2, "{reply}");
    let checked = run(&provider, Action::LoopCheck);
    assert_ok(&checked);
    assert_eq!(checked["complete"].as_u64(), Some(published), "{checked}");
}

#[test]
fn a_loop_with_no_time_publishes_nothing() {
    let provider = android();
    let reply = run_on(&provider, SELFTEST_TREE, Action::Loop, Sizes { loop_time: Duration::ZERO, ..sizes() });
    assert_ok(&reply);
    assert_eq!(reply["published"].as_u64(), Some(0));
}

#[test]
fn the_check_accepts_own_temps_and_a_final_name_in_tmp() {
    let provider = with_packs();
    provider.add_file(&format!("tmp/selftest-{}.part", "a".repeat(26)), 3);
    let (path, _) = pack(100);
    provider.add_file(&path.replace("packs/aa", "tmp"), 100);
    let reply = run(&provider, Action::LoopCheck);
    assert_ok(&reply);
    assert_eq!((reply["temps"].as_u64(), reply["finals_in_tmp"].as_u64()), (Some(1), Some(1)), "{reply}");
}

#[test]
fn the_check_fails_on_a_pack_that_is_not_what_its_name_says() {
    let (path, bytes) = pack(5_000);
    let mut wrong = bytes.clone();
    wrong[4_000] ^= 1;
    let mut long = bytes.clone();
    long.push(0);
    for (what, held) in [("short", &bytes[..4_999]), ("long", &long[..]), ("wrong byte", &wrong[..])] {
        let provider = with_packs();
        provider.add_file_bytes(&path, held);
        let reply = run(&provider, Action::LoopCheck);
        assert_eq!(reply["ok"], false, "{what}: {reply}");
        assert_eq!(got(&reply, "G7-broken"), "1", "{what}");
        assert_eq!(got(&reply, "G7-foreign"), "0", "{what}");
    }
    let provider = with_packs();
    provider.add_file_bytes(&path, &bytes);
    assert_ok(&run(&provider, Action::LoopCheck));
}

#[test]
fn the_check_fails_on_a_foreign_leftover() {
    let foreign = [
        "tmp/note.txt".to_owned(),
        format!("tmp/foreign0-{}.part", "a".repeat(26)),
        format!("tmp/{}.rtp", "a".repeat(26)),
        format!("packs/aa/{}.rtp", "a".repeat(26)),
        "packs/aa/note.txt".to_owned(),
        "packs/note.txt".to_owned(),
    ];
    for name in foreign {
        let provider = with_packs();
        provider.add_file(&name, 3);
        let reply = run(&provider, Action::LoopCheck);
        assert_eq!(reply["ok"], false, "{name}: {reply}");
        assert_eq!(got(&reply, "G7-foreign"), "1", "{name}");
    }
}

#[test]
fn an_opening_after_the_grant_is_released_is_root_missing() {
    let provider = android();
    let releaser = {
        let provider = Arc::clone(&provider);
        std::thread::spawn(move || {
            // The guard, the first open and one poll have asked for the grant.
            while provider.count("persisted") < 3 {
                std::thread::sleep(Duration::from_millis(2));
            }
            provider.grant_gone();
        })
    };
    let reply = run(&provider, Action::Revoked);
    releaser.join().unwrap();
    assert_ok(&reply);
    assert_eq!(got(&reply, "G8-temp"), "root-missing");
    assert_eq!(mutations(&provider), 0);
}

#[test]
fn a_grant_that_is_never_released_is_reported() {
    let provider = android();
    let short = Sizes { release_wait: Duration::from_millis(50), ..sizes() };
    let reply = run_on(&provider, SELFTEST_TREE, Action::Revoked, short);
    assert_eq!(reply["ok"], false, "{reply}");
    assert_eq!(got(&reply, "G8-open"), "not-released");
}

#[test]
fn the_times_are_numbers_and_the_reads_match() {
    let provider = android();
    let reply = run(&provider, Action::Times);
    assert_ok(&reply);
    for key in ["fill_ms", "list_ms", "publish_ms", "reads_ms"] {
        assert!(reply[key].is_u64(), "{key}: {reply}");
    }
    assert!(provider.is_dir("packs/00") && provider.is_dir("packs/03"));
}

#[test]
fn opening_a_folder_is_only_recorded() {
    let provider = android();
    provider.add_dir("packs");
    let reply = run(&provider, Action::Fd);
    assert_ok(&reply);
    got(&reply, "G10-root");
    got(&reply, "G10-packs");
    assert_eq!(mutations(&provider), 0);
}

#[test]
fn clean_removes_the_self_tests_files_and_counts_what_stays() {
    let provider = android();
    assert_ok(&run(&provider, Action::Rows));
    assert_ok(&run(&provider, Action::Loop));
    assert_ok(&run(&provider, Action::Times));
    let foreign = format!("tmp/{}.bin", "a".repeat(26));
    provider.add_file(&foreign, 3);
    let reply = run(&provider, Action::Clean);
    assert_ok(&reply);
    assert!(reply["removed"].as_u64().unwrap() > 8, "{reply}");
    assert_eq!(reply["stayed"].as_u64(), Some(1), "{reply}");
    assert!(provider.has(&foreign) && !provider.has("risutanium-sync.json"));
}

#[test]
fn clean_keeps_a_marker_it_did_not_make() {
    let provider = android();
    provider.add_file_bytes("risutanium-sync.json", b"{\"format\":\"other\"}");
    let reply = run(&provider, Action::Clean);
    assert_eq!(reply["stayed"].as_u64(), Some(1), "{reply}");
    assert!(provider.has("risutanium-sync.json"));
}

const ACTIONS: [Action; 7] =
    [Action::Rows, Action::Loop, Action::LoopCheck, Action::Revoked, Action::Times, Action::Fd, Action::Clean];

#[test]
fn a_tree_of_another_name_is_refused_with_no_change() {
    for name in ["Notes", "adbg-synth-syncsaf2", "ADBG-SYNTH-SYNCSAF", "adbg-synth-other"] {
        for action in ACTIONS {
            let provider = android();
            let reply = run_on(&provider, name, action, sizes());
            assert_eq!(reply["invalid"], true, "{name} {action:?}: {reply}");
            assert_eq!(reply["reason"], "tree-name");
            assert_eq!(mutations(&provider), 0);
        }
    }
}

#[test]
fn a_tree_with_a_foreign_top_level_name_is_refused_with_no_change() {
    let cases: [(&str, bool); 5] = [
        ("photo.jpg", false),
        ("Documents", true),
        ("risutanium-sync (1).json", false),
        ("risutanium-sync.json", true),
        ("packs", false),
    ];
    for (name, dir) in cases {
        for action in ACTIONS {
            let provider = android();
            if dir {
                provider.add_dir(name);
            } else {
                provider.add_file(name, 3);
            }
            let reply = run(&provider, action);
            assert_eq!(reply["reason"], "layout", "{name} {action:?}: {reply}");
            assert_eq!(mutations(&provider), 0);
        }
    }
}

#[test]
fn the_tree_name_is_the_last_component_and_actions_are_exact() {
    for id in ["primary:adbg-synth-syncsaf", "primary:Download/adbg-synth-syncsaf"] {
        assert_eq!(tree_name_of(id), SELFTEST_TREE);
    }
    assert_eq!(tree_name_of("primary:adbg-synth-syncsaf/x"), "x");
    assert_eq!(Action::parse("loop-check"), Some(Action::LoopCheck));
    assert_eq!(Action::parse("Rows"), None);
}
