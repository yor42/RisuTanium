//! Launch at login: the per-user OS entry that starts the app with `--autostart`, the one-step trampoline that
//! turns that start into a plain child, and the commands the settings page uses to read and change the entry.
//!
//! A start that carries `--autostart` is never the app itself: it launches the executable again without the flag and
//! with a private token in the child's environment, then exits. The child sees the token, removes it at once and
//! knows it was started at login, so no later restart, update relaunch or child process of the app inherits either
//! marker. A failed launch continues as an ordinary visible start.
//!
//! The entry is written only when the user toggles it; the OS stays the source of truth and every answer is read back
//! from it. Everything that names the `auto-launch` crate is built on desktop targets only.
#![cfg_attr(not(desktop), allow(dead_code))]

use std::ffi::{OsStr, OsString};
use std::io;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;

use serde::Serialize;
use tauri::{AppHandle, Runtime};

use crate::launch_inputs::LAUNCH_CONSUMED_ENV;

/// The argument the OS entry passes. Only a start that carries it is a trampoline.
pub(crate) const LOGIN_FLAG: &str = "--autostart";
/// The environment variable the trampoline sets on its child alone.
pub(crate) const LOGIN_TOKEN_ENV: &str = "RISU_LOGIN_START";
/// The value that marks the token.
pub(crate) const LOGIN_TOKEN_VALUE: &str = "1";

/// Whether a login start may hide the main window. The flip is this one declaration.
pub(crate) const HIDDEN_START_ENABLED: bool = false;

#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Plan {
    /// An ordinary start.
    Normal,
    /// Start the executable again with these arguments (no program name, no flag) and exit.
    Trampoline(Vec<OsString>),
    /// This process is the trampoline's child.
    LoginStart,
}

/// What this process does at its very start. `args` begins with the program name. A flag after an app restart
/// (`LAUNCH_CONSUMED_ENV` set) is ignored, so a restart never starts a second trampoline.
pub(crate) fn login_launch_plan(args: &[OsString], env: impl Fn(&str) -> Option<OsString>) -> Plan {
    if args.iter().skip(1).any(|arg| arg == LOGIN_FLAG) {
        if env(LAUNCH_CONSUMED_ENV).is_some() {
            return Plan::Normal;
        }
        let rest = args.iter().skip(1).filter(|arg| *arg != LOGIN_FLAG).cloned().collect();
        return Plan::Trampoline(rest);
    }
    if env(LOGIN_TOKEN_ENV).as_deref() == Some(OsStr::new(LOGIN_TOKEN_VALUE)) {
        return Plan::LoginStart;
    }
    Plan::Normal
}

/// The process environment, as far as the start needs it.
pub(crate) trait EnvAccess {
    fn get(&self, name: &str) -> Option<OsString>;
    fn remove(&mut self, name: &str);
}

#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Start {
    /// The child runs; this process ends.
    Exit,
    /// This process is the app. `login_start` says it was started at login.
    Continue { login_start: bool },
}

/// Runs the plan against `env`. The token is removed in every branch and again after a failed launch, so nothing the
/// app starts later can see it; `LAUNCH_CONSUMED_ENV` is never touched here.
pub(crate) fn start_with<E: EnvAccess>(
    args: &[OsString],
    env: &mut E,
    launch: impl FnOnce(&[OsString]) -> io::Result<()>,
) -> Start {
    let plan = login_launch_plan(args, |name| env.get(name));
    env.remove(LOGIN_TOKEN_ENV);
    match plan {
        Plan::Normal => Start::Continue { login_start: false },
        Plan::LoginStart => Start::Continue { login_start: true },
        Plan::Trampoline(child_args) => match launch(&child_args) {
            Ok(()) => Start::Exit,
            Err(error) => {
                eprintln!("the login start was not relaunched: {}", error);
                env.remove(LOGIN_TOKEN_ENV);
                Start::Continue { login_start: false }
            }
        },
    }
}

/// The child's command: the executable, exactly the plan's arguments, and the token on the command alone.
pub(crate) fn child_command(exe: &Path, args: &[OsString], token: &str) -> Command {
    let mut command = Command::new(exe);
    command.args(args).env(LOGIN_TOKEN_ENV, token);
    command
}

/// The window stays hidden only for a login start whose tray is the way back.
pub(crate) fn hidden_start(login_start: bool, pref_tray: bool, tray_present: bool, enabled: bool) -> bool {
    login_start && pref_tray && tray_present && enabled
}

#[cfg(desktop)]
struct RealEnv;

#[cfg(desktop)]
impl EnvAccess for RealEnv {
    fn get(&self, name: &str) -> Option<OsString> {
        std::env::var_os(name)
    }
    fn remove(&mut self, name: &str) {
        std::env::remove_var(name);
    }
}

/// The real launch: the same executable. On unix the process image is replaced (same PID, same AppImage mount) and
/// only a failure returns; on Windows a detached child starts and this process exits.
#[cfg(desktop)]
fn launch_child(args: &[OsString]) -> io::Result<()> {
    let exe = std::env::current_exe()?;
    let mut command = child_command(&exe, args, LOGIN_TOKEN_VALUE);
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        let error = command.exec();
        // A failed exec leaves SIGPIPE at its default action; the runtime starts with it ignored.
        unsafe {
            libc::signal(libc::SIGPIPE, libc::SIG_IGN);
        }
        Err(error)
    }
    #[cfg(not(unix))]
    {
        use std::process::Stdio;
        command.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
        command.spawn().map(|_| ())
    }
}

/// The first thing `run` does on desktop, before any thread starts. True when this process was started at login.
#[cfg(desktop)]
pub(crate) fn at_start() -> bool {
    let args: Vec<OsString> = std::env::args_os().collect();
    match start_with(&args, &mut RealEnv, launch_child) {
        Start::Exit => std::process::exit(0),
        Start::Continue { login_start } => login_start,
    }
}

/// Managed state: the take-once login flag, the immutable boot fact, and the lock that serializes a write with its
/// read-back.
pub(crate) struct LoginLaunch {
    login_start: AtomicBool,
    at_boot: bool,
    apply: Mutex<()>,
}

impl LoginLaunch {
    pub(crate) fn new(login_start: bool) -> LoginLaunch {
        LoginLaunch { login_start: AtomicBool::new(login_start), at_boot: login_start, apply: Mutex::new(()) }
    }

    /// True once at most: the first caller owns the login start.
    pub(crate) fn take(&self) -> bool {
        self.login_start.swap(false, Ordering::SeqCst)
    }

    /// Read by the measurement action only.
    #[cfg_attr(not(feature = "measure"), allow(dead_code))]
    pub(crate) fn at_boot(&self) -> bool {
        self.at_boot
    }
}

/// The path the OS entry starts. An AppImage runs from a temporary mount, so its own file is the stable path; macOS
/// wants a canonical path of an existing file.
pub(crate) fn entry_path(os: &str, exe: &Path, appimage: Option<&OsStr>) -> PathBuf {
    match (os, appimage) {
        ("linux", Some(image)) if !image.is_empty() => PathBuf::from(image),
        ("macos", _) => exe.canonicalize().unwrap_or_else(|_| exe.to_path_buf()),
        _ => exe.to_path_buf(),
    }
}

/// The per-user entry: Windows `HKCU` Run value, macOS LaunchAgent, Linux XDG autostart file.
#[cfg(desktop)]
pub(crate) fn entry_builder(name: &str, path: &str) -> auto_launch::AutoLaunchBuilder {
    let mut builder = auto_launch::AutoLaunchBuilder::new();
    builder
        .set_app_name(name)
        .set_app_path(path)
        .set_args(&[LOGIN_FLAG])
        .set_windows_enable_mode(auto_launch::WindowsEnableMode::CurrentUser)
        .set_macos_launch_mode(auto_launch::MacOSLaunchMode::LaunchAgent)
        .set_linux_launch_mode(auto_launch::LinuxLaunchMode::XdgAutostart);
    builder
}

#[cfg(desktop)]
fn entry<R: Runtime>(app: &AppHandle<R>) -> Result<auto_launch::AutoLaunch, String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let appimage = std::env::var_os("APPIMAGE");
    let path = entry_path(std::env::consts::OS, &exe, appimage.as_deref());
    let path = path.to_str().ok_or_else(|| "the executable path is not valid text".to_string())?;
    entry_builder(&app.package_info().name, path).build().map_err(|e| e.to_string())
}

/// What the entry can do; the real one is the `auto-launch` entry.
pub(crate) trait LoginEntry {
    fn enable(&self) -> Result<(), String>;
    fn disable(&self) -> Result<(), String>;
    fn is_enabled(&self) -> Result<bool, String>;
}

#[cfg(desktop)]
impl LoginEntry for auto_launch::AutoLaunch {
    fn enable(&self) -> Result<(), String> {
        auto_launch::AutoLaunch::enable(self).map_err(|e| e.to_string())
    }
    fn disable(&self) -> Result<(), String> {
        auto_launch::AutoLaunch::disable(self).map_err(|e| e.to_string())
    }
    fn is_enabled(&self) -> Result<bool, String> {
        auto_launch::AutoLaunch::is_enabled(self).map_err(|e| e.to_string())
    }
}

/// Applies the request, then answers with what the OS now holds. A failed operation answers with its error and no read.
pub(crate) fn set_entry<E: LoginEntry>(entry: &E, enabled: bool) -> Result<bool, String> {
    if enabled {
        entry.enable()?;
    } else {
        entry.disable()?;
    }
    entry.is_enabled()
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct LoginView {
    supported: bool,
    enabled: bool,
}

/// Whether the entry exists now. Off desktop there is no entry to read.
#[tauri::command(async)]
pub(crate) fn desktop_login_get<R: Runtime>(app: AppHandle<R>) -> Result<LoginView, String> {
    #[cfg(desktop)]
    {
        let enabled = LoginEntry::is_enabled(&entry(&app)?)?;
        Ok(LoginView { supported: true, enabled })
    }
    #[cfg(not(desktop))]
    {
        let _ = app;
        Ok(LoginView { supported: false, enabled: false })
    }
}

/// Writes the entry for the current user, then answers with the OS's own read-back.
#[tauri::command(async)]
pub(crate) fn desktop_login_set<R: Runtime>(app: AppHandle<R>, enabled: bool) -> Result<LoginView, String> {
    #[cfg(desktop)]
    {
        use tauri::Manager;
        let state = app.try_state::<LoginLaunch>();
        let _serial = state.as_ref().map(|state| state.apply.lock().unwrap_or_else(|poisoned| poisoned.into_inner()));
        let enabled = set_entry(&entry(&app)?, enabled)?;
        Ok(LoginView { supported: true, enabled })
    }
    #[cfg(not(desktop))]
    {
        let _ = (app, enabled);
        Ok(LoginView { supported: false, enabled: false })
    }
}

#[cfg(test)]
mod tests {
    use std::cell::{Cell, RefCell};
    use std::collections::BTreeMap;
    use std::rc::Rc;

    use super::*;

    fn os(list: &[&str]) -> Vec<OsString> {
        list.iter().map(OsString::from).collect()
    }

    fn env_of(pairs: &'static [(&'static str, &'static str)]) -> impl Fn(&str) -> Option<OsString> {
        move |name| pairs.iter().find(|(key, _)| *key == name).map(|(_, value)| OsString::from(value))
    }

    // T-L1: the plan table.
    #[test]
    fn plan_table() {
        let none = env_of(&[]);
        assert_eq!(login_launch_plan(&os(&["risu"]), &none), Plan::Normal);
        assert_eq!(login_launch_plan(&os(&["risu", "a.json"]), &none), Plan::Normal);
        assert_eq!(login_launch_plan(&os(&["risu", LOGIN_FLAG]), &none), Plan::Trampoline(vec![]));
        assert_eq!(
            login_launch_plan(&os(&["risu", "a.json", LOGIN_FLAG, "risu://x", LOGIN_FLAG]), &none),
            Plan::Trampoline(os(&["a.json", "risu://x"])),
            "the flag and the program name are dropped, the order is kept"
        );
        let token = env_of(&[(LOGIN_TOKEN_ENV, "1")]);
        assert_eq!(login_launch_plan(&os(&["risu"]), &token), Plan::LoginStart);
        assert_eq!(login_launch_plan(&os(&["risu", "a.json"]), &token), Plan::LoginStart);
        let other = env_of(&[(LOGIN_TOKEN_ENV, "yes")]);
        assert_eq!(login_launch_plan(&os(&["risu"]), &other), Plan::Normal, "only the token value counts");
        let consumed = env_of(&[(LAUNCH_CONSUMED_ENV, "1")]);
        assert_eq!(login_launch_plan(&os(&["risu", LOGIN_FLAG]), &consumed), Plan::Normal, "a restart never trampolines");
        assert_eq!(login_launch_plan(&os(&["risu"]), &consumed), Plan::Normal);
        let flag_and_token = env_of(&[(LOGIN_TOKEN_ENV, "1")]);
        assert_eq!(login_launch_plan(&os(&["risu", LOGIN_FLAG]), &flag_and_token), Plan::Trampoline(vec![]));
        // The program name is never read as the flag.
        assert_eq!(login_launch_plan(&os(&[LOGIN_FLAG]), &none), Plan::Normal);
    }

    #[cfg(unix)]
    #[test]
    fn plan_keeps_a_non_utf8_argument() {
        use std::os::unix::ffi::OsStringExt;
        let odd = OsString::from_vec(vec![b'a', 0xff, b'.', b'j']);
        let args = vec![OsString::from("risu"), odd.clone(), OsString::from(LOGIN_FLAG)];
        assert_eq!(login_launch_plan(&args, env_of(&[])), Plan::Trampoline(vec![odd]));
    }

    #[cfg(windows)]
    #[test]
    fn plan_keeps_a_non_utf8_argument() {
        use std::os::windows::ffi::OsStringExt;
        let odd = OsString::from_wide(&[0x61, 0xd800, 0x2e, 0x6a]);
        let args = vec![OsString::from("risu"), odd.clone(), OsString::from(LOGIN_FLAG)];
        assert_eq!(login_launch_plan(&args, env_of(&[])), Plan::Trampoline(vec![odd]));
    }

    // T-L2: all sixteen rows.
    #[test]
    fn hidden_start_needs_all_four() {
        for bits in 0u8..16 {
            let (login, pref, present, enabled) = (bits & 1 != 0, bits & 2 != 0, bits & 4 != 0, bits & 8 != 0);
            assert_eq!(hidden_start(login, pref, present, enabled), bits == 0b1111, "row {:04b}", bits);
        }
    }

    // T-L3: the start over a shared fake environment.
    #[derive(Clone, Default)]
    struct FakeEnv(Rc<RefCell<BTreeMap<String, OsString>>>);

    impl FakeEnv {
        fn with(pairs: &[(&str, &str)]) -> FakeEnv {
            let env = FakeEnv::default();
            for (name, value) in pairs {
                env.0.borrow_mut().insert(name.to_string(), OsString::from(value));
            }
            env
        }
        fn has(&self, name: &str) -> bool {
            self.0.borrow().contains_key(name)
        }
    }

    impl EnvAccess for FakeEnv {
        fn get(&self, name: &str) -> Option<OsString> {
            self.0.borrow().get(name).cloned()
        }
        fn remove(&mut self, name: &str) {
            self.0.borrow_mut().remove(name);
        }
    }

    #[test]
    fn the_token_is_gone_after_every_branch() {
        for (args, expected) in [
            (os(&["risu"]), Start::Continue { login_start: true }),
            (os(&["risu", "a.json"]), Start::Continue { login_start: true }),
        ] {
            let mut env = FakeEnv::with(&[(LOGIN_TOKEN_ENV, "1")]);
            let launched = Cell::new(0);
            let out = start_with(&args, &mut env, |_| {
                launched.set(launched.get() + 1);
                Ok(())
            });
            assert_eq!(out, expected);
            assert_eq!(launched.get(), 0, "a login start launches nothing");
            assert!(!env.has(LOGIN_TOKEN_ENV));
        }
        // A token with another value is not a login start but is still removed.
        let mut env = FakeEnv::with(&[(LOGIN_TOKEN_ENV, "x")]);
        assert_eq!(start_with(&os(&["risu"]), &mut env, |_| Ok(())), Start::Continue { login_start: false });
        assert!(!env.has(LOGIN_TOKEN_ENV));
        // A trampoline with a stray token removes it too.
        let mut env = FakeEnv::with(&[(LOGIN_TOKEN_ENV, "1")]);
        assert_eq!(start_with(&os(&["risu", LOGIN_FLAG]), &mut env, |_| Ok(())), Start::Exit);
        assert!(!env.has(LOGIN_TOKEN_ENV));
    }

    #[test]
    fn the_consumed_marker_is_never_removed() {
        for args in [os(&["risu"]), os(&["risu", LOGIN_FLAG])] {
            let mut env = FakeEnv::with(&[(LAUNCH_CONSUMED_ENV, "1"), (LOGIN_TOKEN_ENV, "1")]);
            let out = start_with(&args, &mut env, |_| Err(io::Error::new(io::ErrorKind::Other, "no")));
            assert!(env.has(LAUNCH_CONSUMED_ENV));
            assert!(!env.has(LOGIN_TOKEN_ENV));
            assert!(matches!(out, Start::Continue { .. }));
        }
        let mut env = FakeEnv::with(&[(LAUNCH_CONSUMED_ENV, "1")]);
        let launched = Cell::new(0);
        let out = start_with(&os(&["risu", LOGIN_FLAG]), &mut env, |_| {
            launched.set(1);
            Ok(())
        });
        assert_eq!(out, Start::Continue { login_start: false });
        assert_eq!(launched.get(), 0, "a flag after a restart launches nothing");
    }

    #[test]
    fn a_trampoline_launches_once_with_the_plan_arguments() {
        let mut env = FakeEnv::default();
        let seen = RefCell::new(Vec::new());
        let out = start_with(&os(&["risu", "a.json", LOGIN_FLAG]), &mut env, |args| {
            seen.borrow_mut().push(args.to_vec());
            Ok(())
        });
        assert_eq!(out, Start::Exit);
        assert_eq!(*seen.borrow(), vec![os(&["a.json"])]);
    }

    #[test]
    fn a_failed_launch_continues_visible_and_leaves_no_token() {
        let mut env = FakeEnv::default();
        let launched = Cell::new(0);
        let out = start_with(&os(&["risu", LOGIN_FLAG]), &mut env, |_| {
            launched.set(launched.get() + 1);
            Err(io::Error::new(io::ErrorKind::Other, "no"))
        });
        assert_eq!(out, Start::Continue { login_start: false });
        assert_eq!(launched.get(), 1);
        // A launch that put the token back before failing is cleaned up.
        let mut env = FakeEnv::default();
        let shared = env.clone();
        let out = start_with(&os(&["risu", LOGIN_FLAG]), &mut env, move |_| {
            shared.0.borrow_mut().insert(LOGIN_TOKEN_ENV.to_string(), OsString::from("1"));
            Err(io::Error::new(io::ErrorKind::Other, "no"))
        });
        assert_eq!(out, Start::Continue { login_start: false });
        assert!(!env.has(LOGIN_TOKEN_ENV));
    }

    // The child command: path, the plan's arguments only, and the token on the command alone.
    #[test]
    fn child_command_carries_the_path_the_arguments_and_the_token_only() {
        let exe = Path::new("risu-exe");
        let args = os(&["a.json", "risu://x"]);
        let command = child_command(exe, &args, "tok");
        assert_eq!(command.get_program(), OsStr::new("risu-exe"));
        let got: Vec<&OsStr> = command.get_args().collect();
        assert_eq!(got, vec![OsStr::new("a.json"), OsStr::new("risu://x")]);
        assert!(!got.iter().any(|arg| *arg == LOGIN_FLAG));
        let envs: Vec<(&OsStr, Option<&OsStr>)> = command.get_envs().collect();
        assert_eq!(envs, vec![(OsStr::new(LOGIN_TOKEN_ENV), Some(OsStr::new("tok")))]);
        assert!(std::env::var_os(LOGIN_TOKEN_ENV).is_none(), "building the command leaves this process's environment alone");
    }

    // T-L4: entry path and builder.
    #[test]
    fn entry_path_table() {
        let exe = Path::new("/opt/risu/risu");
        let image = OsString::from("/home/u/Risu.AppImage");
        assert_eq!(entry_path("linux", exe, Some(image.as_os_str())), PathBuf::from("/home/u/Risu.AppImage"));
        assert_eq!(entry_path("linux", exe, None), exe);
        assert_eq!(entry_path("linux", exe, Some(OsStr::new(""))), exe, "an empty value is no AppImage");
        assert_eq!(entry_path("windows", exe, Some(image.as_os_str())), exe, "only Linux reads the AppImage path");
        assert_eq!(entry_path("macos", exe, Some(image.as_os_str())), exe, "a missing file stays as given");
        let dir = std::env::temp_dir().join(format!("risu-login-entry-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("sub")).unwrap();
        let file = dir.join("risu");
        std::fs::write(&file, b"x").unwrap();
        let dotted = dir.join("sub").join("..").join("risu");
        let canonical = entry_path("macos", &dotted, None);
        assert!(!canonical.components().any(|part| part == std::path::Component::ParentDir));
        assert_eq!(entry_path("linux", &dotted, None), dotted, "other targets keep the path as given");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[cfg(desktop)]
    #[test]
    fn the_builder_is_per_user_and_passes_only_the_flag() {
        let builder = entry_builder("RisuTanium", "/opt/risu/risu");
        assert_eq!(builder.app_name.as_deref(), Some("RisuTanium"));
        assert_eq!(builder.app_path.as_deref(), Some("/opt/risu/risu"));
        assert_eq!(builder.args, Some(vec![LOGIN_FLAG.to_string()]));
        assert_eq!(builder.windows_enable_mode, auto_launch::WindowsEnableMode::CurrentUser);
        assert_eq!(builder.macos_launch_mode, auto_launch::MacOSLaunchMode::LaunchAgent);
        assert_eq!(builder.linux_launch_mode, auto_launch::LinuxLaunchMode::XdgAutostart);
        let built = builder.build().unwrap();
        assert_eq!(built.get_args(), [LOGIN_FLAG.to_string()]);
        assert_eq!(built.get_app_name(), "RisuTanium");
    }

    // T-L5: set is the operation, then a fresh read.
    struct FakeEntry {
        log: RefCell<Vec<&'static str>>,
        stored: Cell<bool>,
        fail_op: bool,
        read_as: Option<bool>,
    }

    impl FakeEntry {
        fn new(fail_op: bool, read_as: Option<bool>) -> FakeEntry {
            FakeEntry { log: RefCell::new(Vec::new()), stored: Cell::new(false), fail_op, read_as }
        }
    }

    impl LoginEntry for FakeEntry {
        fn enable(&self) -> Result<(), String> {
            self.log.borrow_mut().push("enable");
            if self.fail_op {
                return Err("denied".to_string());
            }
            self.stored.set(true);
            Ok(())
        }
        fn disable(&self) -> Result<(), String> {
            self.log.borrow_mut().push("disable");
            if self.fail_op {
                return Err("denied".to_string());
            }
            self.stored.set(false);
            Ok(())
        }
        fn is_enabled(&self) -> Result<bool, String> {
            self.log.borrow_mut().push("read");
            Ok(self.read_as.unwrap_or(self.stored.get()))
        }
    }

    #[test]
    fn set_entry_runs_the_operation_then_reads_back() {
        let entry = FakeEntry::new(false, None);
        assert_eq!(set_entry(&entry, true), Ok(true));
        assert_eq!(*entry.log.borrow(), vec!["enable", "read"]);
        assert_eq!(set_entry(&entry, false), Ok(false));
        assert_eq!(*entry.log.borrow(), vec!["enable", "read", "disable", "read"]);
    }

    #[test]
    fn set_entry_answers_with_the_read_back_not_the_request() {
        let entry = FakeEntry::new(false, Some(true));
        assert_eq!(set_entry(&entry, false), Ok(true));
        assert_eq!(*entry.log.borrow(), vec!["disable", "read"]);
    }

    #[test]
    fn a_failed_operation_is_an_error_without_a_read() {
        let entry = FakeEntry::new(true, None);
        assert_eq!(set_entry(&entry, true), Err("denied".to_string()));
        assert_eq!(set_entry(&entry, false), Err("denied".to_string()));
        assert_eq!(*entry.log.borrow(), vec!["enable", "disable"]);
    }

    #[test]
    fn the_view_serializes_in_camel_case() {
        let json = serde_json::to_value(LoginView { supported: true, enabled: false }).unwrap();
        assert_eq!(json, serde_json::json!({"supported": true, "enabled": false}));
    }

    // T-L9: the login flag is taken once; the boot fact stays.
    #[test]
    fn take_is_once_and_at_boot_stays() {
        let state = LoginLaunch::new(true);
        assert!(state.take());
        assert!(!state.take());
        assert!(state.at_boot);
        let plain = LoginLaunch::new(false);
        assert!(!plain.take());
        assert!(!plain.at_boot);
    }

    // The scans read the source the way the wiring tests of restart_marker do.
    fn source(text: &str) -> String {
        text.replace("\r\n", "\n")
    }

    fn production(text: &str) -> String {
        let text = source(text);
        match text.find("\n#[cfg(test)]\nmod tests") {
            Some(end) => text[..end].to_string(),
            None => text,
        }
    }

    // T-L6: the start runs first on desktop only, and the state is managed in the desktop block.
    #[test]
    fn run_starts_the_login_step_before_the_argv_gate() {
        let text = source(include_str!("lib.rs"));
        let run = text.find("pub fn run()").expect("run");
        let end = text.find("mod dependency_guard_tests").expect("the test module follows run");
        let body = &text[run..end];
        let start = body.find("login_launch::at_start()").expect("the login start");
        let gate = body.find("launch_inputs::argv_gate(").expect("the argv gate");
        assert!(start < gate, "the login step runs before the argv gate");
        assert!(
            body.contains("#[cfg(desktop)]\n    let login_start = login_launch::at_start();"),
            "the step is built on desktop only"
        );
        assert_eq!(body.matches("login_launch::at_start()").count(), 1);
        let block = body.find("#[cfg(desktop)]\n    {").expect("the desktop block");
        let manage = body.find("login_launch::LoginLaunch::new(login_start)").expect("the managed state");
        let plugins = body.find("app_plugins(builder").expect("the plugin chain");
        assert!(block < manage && manage < plugins, "the state is managed inside the desktop block");
        let list = &text[text.find("generate_handler!").expect("handler list")..];
        let list = &list[..list.find(']').expect("list end")];
        assert!(list.contains("login_launch::desktop_login_get") && list.contains("login_launch::desktop_login_set"));
    }

    // T-L7: the gate is one literal false that only the flip edits, read once in the shell.
    #[test]
    fn the_hidden_start_gate_is_a_literal_false_read_once() {
        assert!(!HIDDEN_START_ENABLED);
        let own = production(include_str!("login_launch.rs"));
        assert_eq!(own.matches("const HIDDEN_START_ENABLED").count(), 1);
        assert!(own.contains("const HIDDEN_START_ENABLED: bool = false;"));
        let shell = production(include_str!("desktop_shell.rs"));
        assert_eq!(shell.matches("login_launch::HIDDEN_START_ENABLED").count(), 1, "one reader, with no second mention");
    }

    // T-L8: no system-wide or dynamic Windows entry and no second constructor.
    #[test]
    fn no_other_constructor_or_mode_is_named() {
        let own = production(include_str!("login_launch.rs"));
        for needle in ["AutoLaunch::new", "WindowsEnableMode::Dynamic", "::System"] {
            assert!(!own.contains(needle), "{} is not used", needle);
        }
        assert_eq!(own.matches("WindowsEnableMode::CurrentUser").count(), 1);
    }
}
