//! A one-shot file that tells the next desktop start it follows the app's own
//! restart. The run callback writes it when the restart exit is requested, before
//! any child exists; a plugin takes it (reads, then removes it) while the next
//! process builds, before any webview can ask. Std only apart from the plugin and
//! the command helper, so the rules test without a Tauri build.
//!
//! Format rule: the content is `v1 <unix ms>`. A later build reads `v1` (on Linux
//! and macOS an update restart has the old build write and the new build read).
//! Any content that is not a parsable `v1` counts as a restart once, so a future
//! format change also fails safe. The file lives in the cache directory, which is
//! never the store's data folder, so no backup, export or store listing reaches it.

use std::fmt::Display;
use std::io;
use std::path::{Path, PathBuf};

use crate::durable_write;

pub const MARKER_FILE: &str = "risu-restart-marker";

/// A marker older or newer than this (either direction) says nothing: a restart
/// that wrote one and never started its child must not mute a later user start
/// for long.
pub const MAX_AGE_MS: u64 = 600_000;

/// What the take found. Only `Fresh`, `Unparsable` and `ReadFailed` say a restart
/// happened, and the last two only when the file could be removed.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Taken {
    Absent,
    Fresh,
    Stale,
    Unparsable,
    ReadFailed,
    NoDirectory,
}

/// The process's one answer, decided before any webview exists.
pub struct RestartStart(pub bool);

pub fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|elapsed| elapsed.as_millis() as u64)
        .unwrap_or(0)
}

/// True when the exit request is the one every Tauri restart passes through.
pub fn restart_requested(code: Option<i32>, restart_code: i32) -> bool {
    code == Some(restart_code)
}

/// Writes the marker durably so the child reads the whole marker or none.
pub fn record_restart<E: Display>(cache_dir: Result<PathBuf, E>, now_ms: u64) -> Result<(), String> {
    let dir = cache_dir.map_err(|e| format!("no cache directory for the restart marker: {}", e))?;
    let bytes = format!("v1 {}", now_ms);
    durable_write::write_durable(&dir.join(MARKER_FILE), bytes.as_bytes()).map(|_| ())
}

/// Exact `v1 ` plus 1 to 20 ASCII digits.
fn parse_marker(bytes: &[u8]) -> Option<u64> {
    let text = std::str::from_utf8(bytes).ok()?;
    let digits = text.strip_prefix("v1 ")?;
    if digits.is_empty() || digits.len() > 20 || !digits.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    digits.parse::<u64>().ok()
}

/// Reads and removes the marker. A marker that could be read or not is removed
/// where possible, so it counts once. An unparsable or unreadable marker whose
/// removal failed is logged and treated as `Absent`: it would otherwise count as
/// a restart on every later start.
pub fn take_with(
    path: Option<&Path>,
    now_ms: u64,
    read: impl Fn(&Path) -> io::Result<Vec<u8>>,
    remove: impl Fn(&Path) -> io::Result<()>,
) -> Taken {
    let Some(path) = path else {
        return Taken::NoDirectory;
    };
    let bytes = match read(path) {
        Ok(bytes) => bytes,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Taken::Absent,
        Err(error) => {
            eprintln!("restart marker read failed: {}", error);
            return match remove(path) {
                Ok(()) => Taken::ReadFailed,
                Err(error) => {
                    eprintln!("restart marker removal failed: {}", error);
                    Taken::Absent
                }
            };
        }
    };
    let removed = remove(path);
    if let Err(error) = &removed {
        eprintln!("restart marker removal failed: {}", error);
    }
    match parse_marker(&bytes) {
        Some(at) if now_ms.abs_diff(at) <= MAX_AGE_MS => Taken::Fresh,
        Some(_) => Taken::Stale,
        None if removed.is_ok() => Taken::Unparsable,
        None => Taken::Absent,
    }
}

/// `Absent`, `Stale` and `NoDirectory` say nothing: the writer resolves the same
/// directory, so no directory means it could not have written either. The
/// inherited environment marker is a second source.
pub fn is_restart(taken: Taken, env_marker: bool) -> bool {
    env_marker || matches!(taken, Taken::Fresh | Taken::Unparsable | Taken::ReadFailed)
}

/// The answer the command gives: unmanaged (mobile, or a setup that did not run)
/// is an error, which the page reads as unknown.
pub fn restart_answer<R: tauri::Runtime>(app: &tauri::AppHandle<R>) -> Result<bool, String> {
    use tauri::Manager;

    app.try_state::<RestartStart>()
        .map(|state| state.0)
        .ok_or_else(|| "the restart answer was not decided".to_string())
}

/// Desktop: the plugin whose setup takes the marker. Plugin setups run inside
/// `Builder::build`, before any webview exists, so the answer is decided before
/// the page can ask. It has no commands.
#[cfg(desktop)]
pub fn take_plugin<R: tauri::Runtime>(env_marker: bool) -> tauri::plugin::TauriPlugin<R> {
    use tauri::Manager;

    tauri::plugin::Builder::<R>::new("risu-restart-marker")
        .setup(move |app, _api| {
            let path = app.path().app_cache_dir().ok().map(|dir| dir.join(MARKER_FILE));
            let taken = take_with(path.as_deref(), now_ms(), |p| std::fs::read(p), |p| std::fs::remove_file(p));
            let restart = is_restart(taken, env_marker);
            eprintln!("restart marker: {:?}, env marker: {}, restart: {}", taken, env_marker, restart);
            app.manage(RestartStart(restart));
            Ok(())
        })
        .build()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::Cell;
    use std::fs;

    fn scratch_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("risu_restart_marker_{}_{}", name, std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn take_real(path: &Path, now: u64) -> Taken {
        take_with(Some(path), now, |p| fs::read(p), |p| fs::remove_file(p))
    }

    fn written(dir: &Path, at: u64) -> PathBuf {
        record_restart(Ok::<_, String>(dir.to_path_buf()), at).unwrap();
        dir.join(MARKER_FILE)
    }

    #[test]
    fn writes_the_exact_bytes_and_is_taken_once() {
        let dir = scratch_dir("once");
        let file = written(&dir, 1_700_000_000_000);
        assert_eq!(fs::read(&file).unwrap(), b"v1 1700000000000");
        assert_eq!(take_real(&file, 1_700_000_005_000), Taken::Fresh);
        assert!(!file.exists());
        assert_eq!(take_real(&file, 1_700_000_005_000), Taken::Absent);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_missing_file_is_absent_and_nothing_is_removed_or_created() {
        let dir = scratch_dir("missing");
        let file = dir.join(MARKER_FILE);
        let removed = Cell::new(0);
        let taken = take_with(
            Some(&file),
            10,
            |p| fs::read(p),
            |_| {
                removed.set(removed.get() + 1);
                Ok(())
            },
        );
        assert_eq!(taken, Taken::Absent);
        assert_eq!(removed.get(), 0);
        assert!(!file.exists());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn the_age_bound_holds_in_both_directions() {
        // Literal ten minutes: the constant is not the oracle for itself.
        assert_eq!(MAX_AGE_MS, 600_000);
        let t = 5_000_000u64;
        for (now, expected, gone) in [
            (t + 600_000, Taken::Fresh, true),
            (t + 600_001, Taken::Stale, true),
            (t - 600_000, Taken::Fresh, true),
            (t - 600_001, Taken::Stale, true),
        ] {
            let dir = scratch_dir("age");
            let file = written(&dir, t);
            assert_eq!(take_real(&file, now), expected, "now {}", now);
            assert_eq!(!file.exists(), gone);
            let _ = fs::remove_dir_all(&dir);
        }
    }

    #[test]
    fn unparsable_contents_count_once_and_are_removed() {
        let cases: [&[u8]; 11] = [
            b"", b"v1", b"v1 ", b"v2 5", b"V1 5", b"v1 x", b"v1 5 6", b"v1 -5", b"v1 +5", b"v1 5\n",
            b"v1 123456789012345678901",
        ];
        for content in cases {
            let dir = scratch_dir("bad");
            let file = dir.join(MARKER_FILE);
            fs::write(&file, content).unwrap();
            assert_eq!(take_real(&file, 5), Taken::Unparsable, "{:?}", content);
            assert!(!file.exists());
            let _ = fs::remove_dir_all(&dir);
        }
        assert!(is_restart(Taken::Unparsable, false));
    }

    #[test]
    fn an_unwritable_marker_fails_and_leaves_no_file() {
        let dir = scratch_dir("unwritable");
        let blocker = dir.join("blocker");
        fs::write(&blocker, b"x").unwrap();
        let target_dir = blocker.join("cache");
        assert!(record_restart(Ok::<_, String>(target_dir.clone()), 7).is_err());
        assert!(!target_dir.exists());
        assert!(record_restart(Err("no directory"), 7).is_err());
        assert!(!is_restart(Taken::Absent, false));
        assert!(is_restart(Taken::Absent, true));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_read_error_counts_only_when_the_marker_was_removed() {
        let path = PathBuf::from("marker");
        let removed = Cell::new(0);
        let denied = |_: &Path| Err::<Vec<u8>, _>(io::Error::from(io::ErrorKind::PermissionDenied));
        let taken = take_with(
            Some(&path),
            1,
            denied,
            |_| {
                removed.set(removed.get() + 1);
                Ok(())
            },
        );
        assert_eq!(taken, Taken::ReadFailed);
        assert_eq!(removed.get(), 1);
        // A marker that cannot be removed would count on every start: it is logged and ignored.
        let stuck = take_with(Some(&path), 1, denied, |_| Err(io::Error::from(io::ErrorKind::PermissionDenied)));
        assert_eq!(stuck, Taken::Absent);
        assert!(!is_restart(stuck, false));
    }

    #[test]
    fn an_unparsable_marker_that_cannot_be_removed_is_absent() {
        let path = PathBuf::from("marker");
        let taken = take_with(
            Some(&path),
            1,
            |_| Ok(b"garbage".to_vec()),
            |_| Err(io::Error::from(io::ErrorKind::PermissionDenied)),
        );
        assert_eq!(taken, Taken::Absent);
    }

    #[test]
    fn a_removal_failure_after_a_parsed_read_keeps_the_parsed_result() {
        let path = PathBuf::from("marker");
        let fail = |_: &Path| Err::<(), _>(io::Error::from(io::ErrorKind::PermissionDenied));
        let fresh = take_with(Some(&path), 1_000, |_| Ok(b"v1 1000".to_vec()), fail);
        let stale = take_with(Some(&path), 10_000_000, |_| Ok(b"v1 1000".to_vec()), fail);
        assert_eq!(fresh, Taken::Fresh);
        assert_eq!(stale, Taken::Stale);
    }

    #[test]
    fn restart_truth_table() {
        for taken in [Taken::Absent, Taken::Stale, Taken::NoDirectory] {
            assert!(!is_restart(taken, false), "{:?}", taken);
        }
        for taken in [Taken::Fresh, Taken::Unparsable, Taken::ReadFailed] {
            assert!(is_restart(taken, false), "{:?}", taken);
        }
        for taken in [
            Taken::Absent,
            Taken::Fresh,
            Taken::Stale,
            Taken::Unparsable,
            Taken::ReadFailed,
            Taken::NoDirectory,
        ] {
            assert!(is_restart(taken, true), "{:?}", taken);
        }
        let none = take_with(None, 1, |_| panic!("read"), |_| panic!("remove"));
        assert_eq!(none, Taken::NoDirectory);
    }

    #[test]
    fn only_the_restart_exit_code_is_a_restart() {
        assert!(restart_requested(Some(i32::MAX), i32::MAX));
        assert!(restart_requested(Some(tauri::RESTART_EXIT_CODE), tauri::RESTART_EXIT_CODE));
        assert!(!restart_requested(None, i32::MAX));
        assert!(!restart_requested(Some(0), i32::MAX));
        assert!(!restart_requested(Some(1), i32::MAX));
        assert!(!restart_requested(Some(i32::MAX - 1), i32::MAX));
    }

    #[test]
    fn the_answer_follows_the_managed_state() {
        use tauri::Manager;

        let app = tauri::test::mock_builder().build(tauri::test::mock_context(tauri::test::noop_assets())).unwrap();
        assert!(restart_answer(app.handle()).is_err());
        app.manage(RestartStart(true));
        assert_eq!(restart_answer(app.handle()), Ok(true));
        let other = tauri::test::mock_builder().build(tauri::test::mock_context(tauri::test::noop_assets())).unwrap();
        other.manage(RestartStart(false));
        assert_eq!(restart_answer(other.handle()), Ok(false));
    }

    #[test]
    fn the_wiring_in_run_keeps_the_marker_and_the_env_source() {
        let text = include_str!("lib.rs").replace("\r\n", "\n");
        let run = text.find("pub fn run()").expect("run");
        let end = text.find("mod dependency_guard_tests").expect("the test module follows run");
        let body = &text[run..end];
        let single = body.find("tauri_plugin_single_instance::init").expect("single instance");
        let take = body.find("restart_marker::take_plugin(relaunched)").expect("the take plugin takes the env answer");
        let setup = body.find(".setup(").expect("setup");
        assert!(single < take && take < setup, "single instance, then the take, then setup");
        let arm = body.find("RunEvent::ExitRequested").expect("the exit request arm");
        let arm_body = &body[arm..];
        for needle in ["restart_requested", "RESTART_EXIT_CODE", "record_restart", "app_cache_dir"] {
            assert!(arm_body.contains(needle), "the exit request arm uses {}", needle);
        }
        assert!(body.contains("remove_var(launch_inputs::LAUNCH_CONSUMED_ENV)"));
        assert!(body.contains("set_var(launch_inputs::LAUNCH_CONSUMED_ENV"));
        let list = &text[text.find("generate_handler!").expect("handler list")..];
        let list = &list[..list.find(']').expect("list end")];
        assert!(list.contains("launch_was_restart"));
    }
}