//! S1-SCOPE: the effect of the sync-record denies in `capabilities/desktop.json` over
//! the real `tauri::scope::fs::Scope`, built like the folder-roots scope row. Each
//! deny layer is checked on its own: FULL (every deny), ANCHORED (the
//! `$APPLOCALDATA/` entries) and ANYWHERE (the `**/` entries).
//! `cargo test --lib sync_folder::tests_scope` selects them.

use std::fs;
use std::path::{Path, PathBuf};

use serde_json::Value;
use tauri::scope::fs::Scope;
use tauri::test::{mock_builder, mock_context, noop_assets, MockRuntime};
use tauri::utils::config::{AppDirectoriesOverride, AppDirectoryOverrides, FsScope};
use tauri::Manager;

use super::pick::PAGE_REACH_VARS;
use super::test_util::Scratch;

const OWN: &str = "io.github.yor42.risutanium";
const ID: &str = "0123456789abcdefghijklmnop";

fn mock_app(directories: Option<AppDirectoriesOverride>) -> tauri::App<MockRuntime> {
    let mut context = mock_context(noop_assets());
    context.config_mut().identifier = OWN.into();
    context.config_mut().app.app_directories_override = directories;
    crate::app_plugins::<MockRuntime>(mock_builder(), std::env::consts::OS).build(context).expect("the mock app builds")
}

fn desktop_scope_lists() -> (Vec<String>, Vec<String>) {
    let text = include_str!("../../capabilities/desktop.json");
    let capability: Value = serde_json::from_str(text).expect("desktop.json is JSON");
    let strings = |list: &Value| -> Vec<String> {
        list.as_array().map(|a| a.iter().map(|v| v.as_str().unwrap().to_owned()).collect()).unwrap_or_default()
    };
    for permission in capability["permissions"].as_array().unwrap() {
        if permission["identifier"] == "fs:scope" {
            return (strings(&permission["allow"]), strings(&permission["deny"]));
        }
    }
    panic!("desktop.json has no fs:scope");
}

fn reachable(scope: &Scope, path: &Path) -> bool {
    scope.is_allowed(path) && !scope.is_forbidden(path)
}

/// A name as written, in capitals, with a trailing dot and with a trailing space: the
/// spellings the deny globs must still catch.
fn variants(name: &str) -> Vec<String> {
    vec![name.to_owned(), name.to_uppercase(), format!("{name}."), format!("{name} ")]
}

/// Every spelling of every record family under `base`, the inner names of the
/// directory families included.
fn targets(base: &Path) -> Vec<PathBuf> {
    let mut out = Vec::new();
    for name in [".sync-folder.json".to_owned(), ".sync-folder-0123456789abcdef.tmp".to_owned(), format!("sync-base-{ID}.json")] {
        for variant in variants(&name) {
            out.push(base.join(variant));
        }
    }
    out.push(base.join(".sync-folder.json").join("x"));
    for variant in variants("sync-cache") {
        out.push(base.join(&variant));
        out.push(base.join(&variant).join(ID).join(format!("{ID}.rti")));
    }
    for variant in variants("sync-stage") {
        out.push(base.join(&variant));
        out.push(base.join(&variant).join(ID).join(ID).join("x"));
    }
    out
}

/// The bare family names, without a file extension or inner path, in every spelling:
/// the names only the `*` entries (not the `/**` entries) can deny.
fn bare_names(base: &Path) -> Vec<PathBuf> {
    let mut out = Vec::new();
    for name in [".sync-folder".to_owned(), format!("sync-base-{ID}"), "sync-cache".to_owned(), "sync-stage".to_owned()] {
        for variant in variants(&name) {
            out.push(base.join(variant));
        }
    }
    out
}

/// Inner names that were never created, under each spelling of the two directories.
fn never_created(base: &Path) -> Vec<PathBuf> {
    let mut out = Vec::new();
    for variant in variants("sync-cache") {
        out.push(base.join(variant).join(ID).join("new.rti"));
    }
    for variant in variants("sync-stage") {
        out.push(base.join(variant).join(ID).join(ID).join("new"));
    }
    out
}

/// The exact names, with the inner files, as a run would leave them.
fn plant(base: &Path) {
    fs::write(base.join(".sync-folder.json"), br#"{"v":1}"#).unwrap();
    fs::write(base.join(".sync-folder-0123456789abcdef.tmp"), b"temp").unwrap();
    fs::write(base.join(format!("sync-base-{ID}.json")), b"{}").unwrap();
    fs::create_dir_all(base.join("sync-cache").join(ID)).unwrap();
    fs::write(base.join("sync-cache").join(ID).join(format!("{ID}.rti")), b"rti").unwrap();
    fs::create_dir_all(base.join("sync-stage").join(ID).join(ID)).unwrap();
    fs::write(base.join("sync-stage").join(ID).join(ID).join("x"), b"x").unwrap();
}

#[test]
fn s1_scope_no_record_family_is_reachable_in_any_spelling_in_the_layer_that_protects_it() {
    let scratch = Scratch::new();
    let elsewhere = scratch.path().join("elsewhere");
    assert!(
        elsewhere.components().all(|c| !c.as_os_str().to_string_lossy().starts_with('.')),
        "the elsewhere path has no dot-named component"
    );
    // Windows keeps the two directories apart; elsewhere they are one, under a
    // dot-named ancestor like the production Linux data directory.
    let (data, local) = if cfg!(windows) {
        (scratch.path().join("roaming"), scratch.path().join("local"))
    } else {
        let data = scratch.path().join(".local").join("share").join(OWN);
        (data.clone(), data)
    };
    let directories = if cfg!(windows) {
        AppDirectoriesOverride::Directories(AppDirectoryOverrides {
            data: Some(data.clone()),
            local_data: Some(local.clone()),
            ..Default::default()
        })
    } else {
        AppDirectoriesOverride::Root(data.clone())
    };
    let app = mock_app(Some(directories));
    assert_eq!(app.path().app_data_dir().unwrap(), data);
    assert_eq!(app.path().app_local_data_dir().unwrap(), local);
    for dir in [&data, &local, &elsewhere] {
        fs::create_dir_all(dir).unwrap();
    }

    let (allow, deny) = desktop_scope_lists();
    for entry in allow.iter().filter(|entry| entry.starts_with('$')) {
        let var = entry.split('/').next().unwrap();
        assert!(PAGE_REACH_VARS.contains(&var), "{entry}: its variable is not in PAGE_REACH_VARS");
    }
    let layer = |keep: &dyn Fn(&str) -> bool| -> Scope {
        let deny = deny.iter().filter(|entry| keep(entry)).map(PathBuf::from).collect();
        let allow = allow.iter().map(PathBuf::from).collect();
        Scope::new(&app, &FsScope::Scope { allow, deny, require_literal_leading_dot: None }).expect("the desktop scope resolves")
    };
    let full = layer(&|_| true);
    let anchored = layer(&|entry| entry.starts_with("$APPLOCALDATA/"));
    let anywhere = layer(&|entry| entry.starts_with("**/"));
    let layers = [("FULL", &full), ("ANCHORED", &anchored), ("ANYWHERE", &anywhere)];

    // Where a layer must reach nothing: FULL everywhere, ANCHORED at LOCAL, ANYWHERE at
    // ELSEWHERE and, on Windows, at LOCAL.
    let protected = |layer: &str, place: &str| match (layer, place) {
        ("FULL", _) | ("ANCHORED", "LOCAL") | ("ANYWHERE", "ELSEWHERE") => true,
        ("ANYWHERE", "LOCAL") => cfg!(windows),
        _ => false,
    };
    let check = |phase: &str, extra_local: &[PathBuf]| -> Vec<String> {
        let mut failures = Vec::new();
        for (name, scope) in &layers {
            for (place, base) in [("LOCAL", &local), ("ELSEWHERE", &elsewhere)] {
                if !protected(name, place) {
                    continue;
                }
                let mut paths = targets(base);
                paths.extend(bare_names(base));
                if place == "LOCAL" {
                    paths.extend(extra_local.iter().cloned());
                }
                for path in paths {
                    if reachable(scope, &path) {
                        failures.push(format!("{phase}: {name} reaches {place} {}", path.display()));
                    }
                }
            }
        }
        failures
    };

    let mut failures = check("absent", &[]);
    // A dialog grant adds an allow entry; the deny still wins. The first round runs
    // while nothing is planted, so a bare spelling that does not exist yet (Win32
    // strips a trailing dot or space when it is created) is judged by the glob alone.
    let grants = [
        ("a grant on local data", local.clone()),
        ("a grant on its parent", local.parent().unwrap().to_path_buf()),
        ("a grant on elsewhere", elsewhere.clone()),
    ];
    for (phase, dir) in &grants {
        for scope in [&full, &anchored, &anywhere] {
            scope.allow_directory(dir, true).expect("allow the directory");
        }
        failures.extend(check(&format!("absent after {phase}"), &[]));
    }
    // Positive control for the absent phase: an ordinary absent name is reachable.
    for base in [&local, &elsewhere] {
        let absent_control = base.join("never-planted.json");
        assert!(!absent_control.exists());
        for (name, scope) in &layers {
            assert!(reachable(scope, &absent_control), "{name}: the grants should reach absent {}", absent_control.display());
        }
    }
    plant(&local);
    plant(&elsewhere);
    failures.extend(check("present", &[]));
    for (phase, dir) in &grants {
        for scope in [&full, &anchored, &anywhere] {
            scope.allow_directory(dir, true).expect("allow the directory");
        }
        failures.extend(check(&format!("present after {phase}"), &[]));
    }
    failures.extend(check("never-created inner names", &never_created(&local)));

    // Controls: the grants do reach an ordinary file in every layer, so a clean
    // result is not vacuous.
    for base in [&local, &elsewhere] {
        let control = base.join("control.json");
        fs::write(&control, b"{}").unwrap();
        for (name, scope) in &layers {
            assert!(reachable(scope, &control), "{name}: the grants should reach {}", control.display());
        }
    }
    assert!(failures.is_empty(), "{failures:#?}");

    // Limitation pin (macOS and Linux): `**` does not consume a dot-named ancestor, so
    // the anywhere layer alone does not reach below one. Production Linux relies on the
    // anchored forms; this fails if tauri or glob change that.
    if cfg!(unix) {
        let inner = local.join("sync-cache").join(ID).join(format!("{ID}.rti"));
        assert!(reachable(&anywhere, &inner), "the anywhere layer is expected to miss {}", inner.display());
        assert!(!reachable(&anchored, &inner));
        assert!(!reachable(&full, &inner));
    }
}
