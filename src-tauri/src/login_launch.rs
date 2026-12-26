//! Launch at login: the per-user OS entry that starts the app with `--autostart`, the one-step trampoline that
//! turns that start into a plain child, and the commands the settings page uses to read and change the entry.
//!
//! A start that carries `--autostart` is never the app itself: it launches the executable again without the flag and
//! with a private token in the child's environment, then exits. The child sees the token, removes it at once and
//! knows it was started at login, so no later restart, update relaunch or child process of the app inherits either
//! marker. A failed launch continues as an ordinary visible start.
//!
//! The entry is written when the user toggles it, and at start only to re-point an enabled entry of ours whose target is gone
//! (`repair_entry`); the OS stays the source of truth and every answer is read back
//! from it. Everything that names the `auto-launch` crate is built on desktop targets only.
#![cfg_attr(not(desktop), allow(dead_code))]

use std::ffi::{OsStr, OsString};
use std::io;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Mutex;

use serde::Serialize;
use tauri::{AppHandle, Config, Runtime};

use crate::launch_inputs::LAUNCH_CONSUMED_ENV;

/// The argument the OS entry passes. Only a start that carries it is a trampoline.
pub(crate) const LOGIN_FLAG: &str = "--autostart";
/// The environment variable the trampoline sets on its child alone.
pub(crate) const LOGIN_TOKEN_ENV: &str = "RISU_LOGIN_START";
/// The value that marks the token.
pub(crate) const LOGIN_TOKEN_VALUE: &str = "1";

/// Whether a login start may create the main window hidden. The flip is this one declaration.
pub(crate) const HIDDEN_START_ENABLED: bool = true;

/// The label of the window a login start creates hidden.
const MAIN_WINDOW: &str = "main";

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

/// Creates the main window hidden when this is a login start and the hidden start is on. Otherwise the
/// configuration is not changed.
pub(crate) fn create_hidden(config: &mut Config, login_start: bool, enabled: bool) {
    if login_start && enabled {
        if let Some(window) = config.app.windows.iter_mut().find(|window| window.label == MAIN_WINDOW) {
            window.visible = false;
        }
    }
}

/// Whether the configuration creates the main window hidden.
pub(crate) fn created_hidden(config: &Config) -> bool {
    config.app.windows.iter().any(|window| window.label == MAIN_WINDOW && !window.visible)
}

/// A window created hidden stays hidden only while the tray is the way back: the choice is Tray, the tray exists and
/// its icon answers.
pub(crate) fn hidden_start(created_hidden: bool, pref_tray: bool, tray_present: bool, icon_answers: bool) -> bool {
    created_hidden && pref_tray && tray_present && icon_answers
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

/// Managed state: the immutable boot fact and the lock that serializes a write with its read-back.
pub(crate) struct LoginLaunch {
    at_boot: bool,
    apply: Mutex<()>,
}

impl LoginLaunch {
    pub(crate) fn new(login_start: bool) -> LoginLaunch {
        LoginLaunch { at_boot: login_start, apply: Mutex::new(()) }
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

/// The path the entry would start from this process.
#[cfg(desktop)]
fn current_entry_path() -> Result<String, String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let appimage = std::env::var_os("APPIMAGE");
    let path = entry_path(std::env::consts::OS, &exe, appimage.as_deref());
    path.to_str().map(str::to_string).ok_or_else(|| "the executable path is not valid text".to_string())
}

#[cfg(desktop)]
fn entry<R: Runtime>(app: &AppHandle<R>) -> Result<auto_launch::AutoLaunch, String> {
    let path = current_entry_path()?;
    entry_builder(&app.package_info().name, &path).build().map_err(|e| e.to_string())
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

/// What the per-user entry holds, read as the app wrote it.
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Registered {
    /// No entry of this name.
    Absent,
    /// The OS reports the entry off.
    Disabled,
    /// Text this app did not write byte for byte.
    Foreign,
    /// Exactly what the app writes for this absolute path.
    Target(String),
}

#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Repair {
    Skip(&'static str),
    Rewrite,
}

#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Outcome {
    Unchanged(&'static str),
    Repaired,
}

/// The stored text of the entry for `path` as `auto-launch` 0.6.1 writes it with the single argument `--autostart`:
/// the Windows Run command line or the Linux XDG autostart file. Any other OS, and a path the crate would refuse, is
/// None. A stored text equal to this is the only text the repair accepts, so any edit or disable key makes it skip.
pub(crate) fn render(os: &str, name: &str, path: &str) -> Option<String> {
    match os {
        "windows" => {
            if path.is_empty() || path.contains(['"', '\0']) {
                return None;
            }
            Some(format!("\"{}\" {}", path, LOGIN_FLAG))
        }
        "linux" => Some(format!(
            "[Desktop Entry]\nType=Application\nVersion=1.0\nName={}\nComment={} startup script\nExec={} {}\nStartupNotify=false\nTerminal=false",
            name,
            name,
            quote_exec(path),
            quote_exec(LOGIN_FLAG)
        )),
        _ => None,
    }
}

/// The Exec argument quoting of `auto-launch` 0.6.1 (desktop entry escaping, then Exec quoting).
pub(crate) fn quote_exec(arg: &str) -> String {
    let quoted = arg.is_empty() || arg.chars().any(|c| " \t\n\r\"'\\><~|&;$*?#()`".contains(c));
    if !quoted {
        return arg.replace('%', "%%");
    }
    let mut escaped = String::from("\"");
    for c in arg.chars() {
        match c {
            '\\' => escaped.push_str("\\\\\\\\"),
            '"' | '`' | '$' => {
                escaped.push_str("\\\\");
                escaped.push(c);
            }
            '\n' => escaped.push_str("\\n"),
            '\t' => escaped.push_str("\\t"),
            '\r' => escaped.push_str("\\r"),
            '%' => escaped.push_str("%%"),
            _ => escaped.push(c),
        }
    }
    escaped.push('"');
    escaped
}

/// The path a stored text appears to launch. Lenient on purpose: `classify` accepts it only when `render` gives the
/// stored text back byte for byte, and the quoting is injective, so a wrong guess can only end in a skip.
pub(crate) fn candidate(os: &str, stored: &str) -> Option<String> {
    match os {
        "windows" => {
            let path = stored.strip_prefix('"')?.strip_suffix(&format!("\" {}", LOGIN_FLAG))?;
            Some(path.to_string())
        }
        "linux" => {
            let line = stored.lines().find_map(|line| line.strip_prefix("Exec="))?;
            let value = line.strip_suffix(&format!(" {}", LOGIN_FLAG))?;
            match value.strip_prefix('"') {
                Some(inner) => Some(unquote_exec(inner.strip_suffix('"')?)),
                None => Some(value.replace("%%", "%")),
            }
        }
        _ => None,
    }
}

fn unquote_exec(inner: &str) -> String {
    let mut out = String::new();
    let mut rest = inner;
    while !rest.is_empty() {
        let (decoded, used) = if rest.starts_with("\\\\\\\\") {
            ('\\', 4)
        } else if rest.starts_with("\\\\\"") {
            ('"', 3)
        } else if rest.starts_with("\\\\`") {
            ('`', 3)
        } else if rest.starts_with("\\\\$") {
            ('$', 3)
        } else if rest.starts_with("\\n") {
            ('\n', 2)
        } else if rest.starts_with("\\t") {
            ('\t', 2)
        } else if rest.starts_with("\\r") {
            ('\r', 2)
        } else if rest.starts_with("%%") {
            ('%', 2)
        } else {
            let c = rest.chars().next().unwrap_or_default();
            (c, c.len_utf8())
        };
        out.push(decoded);
        rest = &rest[used..];
    }
    out
}

/// The volume a Windows path lives on: `X:\` or `\\server\share\`. Verbatim and device prefixes have none.
pub(crate) fn volume_root(os: &str, path: &str) -> Option<String> {
    if os != "windows" {
        return None;
    }
    let bytes = path.as_bytes();
    if bytes.len() >= 3 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' && bytes[2] == b'\\' {
        return Some(path[..3].to_string());
    }
    let rest = path.strip_prefix("\\\\")?;
    let (server, rest) = rest.split_once('\\')?;
    let (share, _) = rest.split_once('\\')?;
    if server.is_empty() || share.is_empty() || server == "?" || server == "." {
        return None;
    }
    Some(format!("\\\\{}\\{}\\", server, share))
}

/// Classifies the stored text. Order matters: a disabled entry is never read further.
pub(crate) fn classify(os: &str, name: &str, stored: Option<&str>, os_enabled: bool) -> Registered {
    let Some(stored) = stored else {
        return Registered::Absent;
    };
    if !os_enabled {
        return Registered::Disabled;
    }
    let Some(path) = candidate(os, stored) else {
        return Registered::Foreign;
    };
    if render(os, name, &path).as_deref() != Some(stored) {
        return Registered::Foreign;
    }
    let usable = match os {
        "windows" => !path.contains('%') && volume_root(os, &path).is_some(),
        "linux" => path.starts_with('/'),
        _ => false,
    };
    if usable {
        Registered::Target(path)
    } else {
        Registered::Foreign
    }
}

/// Whether the entry is rewritten to `current`. Only an enabled entry of ours whose target is gone, while the running
/// copy exists, is rewritten; an unknown answer from the file system is never a reason to write.
pub(crate) fn decide(
    os: &str,
    registered: &Registered,
    current: &str,
    probe: impl Fn(&Path) -> io::Result<bool>,
) -> Repair {
    if os == "macos" {
        return Repair::Skip("macos");
    }
    let Registered::Target(target) = registered else {
        return Repair::Skip("no entry of ours to repair");
    };
    if target == current {
        return Repair::Skip("the entry already names this copy");
    }
    if !matches!(probe(Path::new(current)), Ok(true)) {
        return Repair::Skip("this copy is not confirmed to exist");
    }
    if os == "windows" {
        match volume_root(os, target) {
            Some(root) if matches!(probe(Path::new(&root)), Ok(true)) => {}
            _ => return Repair::Skip("the target's volume is not present"),
        }
    }
    match probe(Path::new(target)) {
        Ok(false) => Repair::Rewrite,
        Ok(true) => Repair::Skip("target exists"),
        Err(_) => Repair::Skip("unknown"),
    }
}

/// Debug and measurement builds never touch the user's entry.
pub(crate) fn repair_allowed(debug: bool, measure: bool) -> bool {
    !debug && !measure
}

/// The file that holds the entry on Linux; the other desktops keep it in the registry or a plist.
pub(crate) fn stored_file(os: &str, home: &Path, name: &str) -> Option<PathBuf> {
    match os {
        "linux" => Some(home.join(".config").join("autostart").join(format!("{}.desktop", name))),
        _ => None,
    }
}

/// An entry whose stored text can be read.
pub(crate) trait StoredEntry: LoginEntry {
    fn stored(&self) -> Result<Option<String>, String>;
}

/// Re-points a stale entry of ours to `current`. The probes run unlocked; under `serial` the entry is read again, must
/// classify as before, and only then is it written and read back.
pub(crate) fn repair_entry<E: StoredEntry>(
    os: &str,
    name: &str,
    entry: &E,
    current: &str,
    probe: impl Fn(&Path) -> io::Result<bool>,
    serial: &Mutex<()>,
) -> Result<Outcome, String> {
    let read = || -> Result<Registered, String> {
        let stored = entry.stored()?;
        let enabled = entry.is_enabled()?;
        Ok(classify(os, name, stored.as_deref(), enabled))
    };
    let before = read()?;
    if let Repair::Skip(why) = decide(os, &before, current, probe) {
        return Ok(Outcome::Unchanged(why));
    }
    let _serial = serial.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    if read()? != before {
        return Ok(Outcome::Unchanged("changed"));
    }
    entry.enable()?;
    if read()? == Registered::Target(current.to_string()) {
        Ok(Outcome::Repaired)
    } else {
        Err("the entry does not name this copy after the write".to_string())
    }
}

/// The Run value as text; an absent key or value is `None`, a value that is not text is an error.
#[cfg(windows)]
pub(crate) fn read_run_value(key_path: &str, name: &str) -> Result<Option<String>, String> {
    const NOT_FOUND: u32 = 0x8007_0002;
    let key = match windows_registry::CURRENT_USER.open(key_path) {
        Ok(key) => key,
        Err(e) if e.code().0 as u32 == NOT_FOUND => return Ok(None),
        Err(e) => return Err(e.to_string()),
    };
    match key.get_string(name) {
        Ok(value) => Ok(Some(value)),
        Err(e) if e.code().0 as u32 == NOT_FOUND => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

#[cfg(windows)]
const RUN_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";

/// The real entry plus the place its text is stored.
#[cfg(desktop)]
struct OsEntry {
    auto: auto_launch::AutoLaunch,
    #[cfg_attr(windows, allow(dead_code))]
    name: String,
    #[cfg_attr(windows, allow(dead_code))]
    file: Option<PathBuf>,
}

#[cfg(desktop)]
impl LoginEntry for OsEntry {
    fn enable(&self) -> Result<(), String> {
        LoginEntry::enable(&self.auto)
    }
    fn disable(&self) -> Result<(), String> {
        LoginEntry::disable(&self.auto)
    }
    fn is_enabled(&self) -> Result<bool, String> {
        LoginEntry::is_enabled(&self.auto)
    }
}

#[cfg(desktop)]
impl StoredEntry for OsEntry {
    fn stored(&self) -> Result<Option<String>, String> {
        #[cfg(windows)]
        {
            read_run_value(RUN_KEY, &self.name)
        }
        #[cfg(not(windows))]
        {
            let Some(file) = &self.file else {
                return Ok(None);
            };
            match std::fs::read(file) {
                Ok(bytes) => String::from_utf8(bytes).map(Some).map_err(|e| e.to_string()),
                Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
                Err(e) => Err(e.to_string()),
            }
        }
    }
}

#[cfg(desktop)]
fn repair_now<R: Runtime>(app: &AppHandle<R>, serial: &Mutex<()>) -> Result<Outcome, String> {
    use tauri::Manager;
    let os = std::env::consts::OS;
    let name = app.package_info().name.clone();
    let path = current_entry_path()?;
    let auto = entry_builder(&name, &path).build().map_err(|e| e.to_string())?;
    let home = app.path().home_dir().map_err(|e| e.to_string())?;
    let entry = OsEntry { auto, file: stored_file(os, &home, &name), name: name.clone() };
    repair_entry(os, &name, &entry, &path, |p| p.try_exists(), serial)
}

/// At start of a release build: re-points a stale entry of ours. Runs off the setup thread, never blocks or fails the
/// start, and only logs.
#[cfg(desktop)]
pub(crate) fn repair_at_start<R: Runtime>(app: &AppHandle<R>) {
    use tauri::Manager;
    if !repair_allowed(cfg!(debug_assertions), cfg!(feature = "measure")) {
        return;
    }
    if app.try_state::<LoginLaunch>().is_none() {
        eprintln!("the login entry was not repaired: no login state");
        return;
    }
    let handle = app.clone();
    let spawned = std::thread::Builder::new().name("risu-login-repair".to_string()).spawn(move || {
        let Some(state) = handle.try_state::<LoginLaunch>() else {
            return;
        };
        match repair_now(&handle, &state.apply) {
            Ok(Outcome::Repaired) => eprintln!("the login entry was re-pointed to this copy"),
            Ok(Outcome::Unchanged(_)) => {}
            Err(error) => eprintln!("the login entry was not repaired: {}", error),
        }
    });
    if let Err(error) = spawned {
        eprintln!("the login entry was not repaired: {}", error);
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
            let (created, pref, present, answers) = (bits & 1 != 0, bits & 2 != 0, bits & 4 != 0, bits & 8 != 0);
            assert_eq!(hidden_start(created, pref, present, answers), bits == 0b1111, "row {:04b}", bits);
        }
    }

    // T-F1: over the shipped configuration, only a login start with the switch on changes anything, and it changes
    // the main window's visibility alone.
    #[test]
    fn only_a_login_start_with_the_switch_creates_the_main_window_hidden() {
        let mut shipped: Config = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let mut second = shipped.app.windows[0].clone();
        second.label = "second".to_string();
        shipped.app.windows.insert(0, second);
        assert_eq!(shipped.app.windows.iter().filter(|window| window.label == "main").count(), 1);
        assert!(!created_hidden(&shipped), "an ordinary start creates a visible window");
        for (login_start, enabled) in [(false, false), (false, true), (true, false), (true, true)] {
            let mut config = shipped.clone();
            create_hidden(&mut config, login_start, enabled);
            let hidden = login_start && enabled;
            let mut expected = shipped.clone();
            if hidden {
                expected.app.windows.iter_mut().find(|window| window.label == "main").unwrap().visible = false;
            }
            assert_eq!(config, expected, "login={} switch={}", login_start, enabled);
            assert_eq!(created_hidden(&config), hidden, "login={} switch={}", login_start, enabled);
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

    // T-L9: the state keeps the boot fact.
    #[test]
    fn at_boot_keeps_the_boot_fact() {
        let state = LoginLaunch::new(true);
        assert!(state.at_boot());
        assert!(state.at_boot(), "reading it does not spend it");
        assert!(!LoginLaunch::new(false).at_boot());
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

    // T-L7: the gate is one literal true, read once, where the window is created and before the app is built.
    #[test]
    fn the_hidden_start_gate_is_a_literal_true_read_once_before_the_build() {
        assert!(HIDDEN_START_ENABLED);
        let own = production(include_str!("login_launch.rs"));
        assert_eq!(own.matches("const HIDDEN_START_ENABLED").count(), 1);
        assert!(own.contains("const HIDDEN_START_ENABLED: bool = true;"));
        let text = source(include_str!("lib.rs"));
        let run = text.find("pub fn run()").expect("run");
        let end = text.find("mod dependency_guard_tests").expect("the test module follows run");
        let body = &text[run..end];
        let call = "#[cfg(desktop)]\n    login_launch::create_hidden(context.config_mut(), login_start, login_launch::HIDDEN_START_ENABLED);\n";
        assert_eq!(body.matches(call).count(), 1, "the call is built on desktop only");
        assert_eq!(text.matches("login_launch::create_hidden(").count(), 1, "one call");
        assert_eq!(text.matches("HIDDEN_START_ENABLED").count(), 1, "one reader");
        let wired = body.find(call).expect("the call");
        let build = body.find(".build(context)").expect("the build of the same context");
        assert!(wired < build, "the window is configured before the app is built");
        let shell = production(include_str!("desktop_shell.rs"));
        assert!(!shell.contains("HIDDEN_START_ENABLED"), "the shell reads the configuration, not the switch");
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

    // T-R9: the repair is wired into setup, runs off the setup thread and is skipped in debug and measure builds.
    #[test]
    fn the_repair_is_wired_into_setup_on_its_own_thread() {
        let text = source(include_str!("lib.rs"));
        let setup = text.find(".setup(|app|").expect("the setup closure");
        let shell = text[setup..].find("desktop_shell::setup(app.handle());").expect("the shell setup") + setup;
        let call = "#[cfg(desktop)]\n            login_launch::repair_at_start(app.handle());";
        assert_eq!(text.matches("login_launch::repair_at_start(").count(), 1, "one call");
        let wired = text.find(call).expect("the repair is wired into setup");
        assert!(shell < wired && wired - shell < 120, "the call follows the shell setup");
        let own = production(include_str!("login_launch.rs"));
        let start = own.find("pub(crate) fn repair_at_start").expect("repair_at_start");
        let body = &own[start..];
        let body = &body[..body.find("\n}\n").expect("the end of repair_at_start")];
        assert_eq!(
            body.matches("repair_allowed(cfg!(debug_assertions), cfg!(feature = \"measure\"))").count(),
            1,
            "debug and measure builds skip the repair"
        );
        assert!(body.contains("try_state::<LoginLaunch>()"), "the managed state is read");
        assert_eq!(body.matches("thread::Builder::new()").count(), 1, "the repair runs on its own thread");
        assert_eq!(body.matches(".name(\"risu-login-repair\"").count(), 1);
        assert!(body.contains(".spawn("));
    }

    const NAME: &str = "RisuTanium";

    fn windows_target(path: &str) -> Registered {
        classify("windows", NAME, render("windows", NAME, path).as_deref(), true)
    }

    fn linux_target(path: &str) -> Registered {
        classify("linux", NAME, render("linux", NAME, path).as_deref(), true)
    }

    // T-R1: the Windows Run command line is exactly what the crate writes, and only that is ours.
    #[test]
    fn windows_entry_is_ours_only_when_byte_equal() {
        assert_eq!(render("windows", NAME, r"C:\app.exe").as_deref(), Some(r#""C:\app.exe" --autostart"#));
        assert_eq!(render("windows", NAME, ""), None);
        assert_eq!(render("windows", NAME, "C:\\a\"b.exe"), None);
        for path in [r"C:\Users\John Doe\app.exe", r"\\server\share name\app.exe", r"C:\雪\app.exe"] {
            assert_eq!(windows_target(path), Registered::Target(path.to_string()), "{}", path);
        }
        for stored in [
            r#"C:\x.exe --autostart"#,
            r#""C:\x.exe""#,
            r#""C:\x.exe" --autostart x"#,
            r#""C:\x.exe"  --autostart"#,
            r#"" --autostart"#,
            "\"C:\\a\"b.exe\" --autostart",
            r#""%LOCALAPPDATA%\x.exe" --autostart"#,
            r#""C:\100%\x.exe" --autostart"#,
            r#""C:\%TEMP%\x.exe" --autostart"#,
            r#""\\?\C:\x.exe" --autostart"#,
            r#""x.exe" --autostart"#,
        ] {
            assert_eq!(classify("windows", NAME, Some(stored), true), Registered::Foreign, "{}", stored);
        }
    }

    // T-R2: the Linux autostart file is exactly what the crate writes, and only that is ours.
    #[test]
    fn linux_entry_is_ours_only_when_byte_equal() {
        for (input, expected) in [
            ("", "\"\""),
            ("--profile=work", "--profile=work"),
            ("/opt/My App/app", "\"/opt/My App/app\""),
            ("two words", "\"two words\""),
            ("%f", "%%f"),
            ("/a b%c", "\"/a b%%c\""),
            ("line\nbreak\tand\rcarriage", "\"line\\nbreak\\tand\\rcarriage\""),
            (r#"a"b\c$d`e"#, r#""a\\"b\\\\c\\$d\\`e""#),
        ] {
            assert_eq!(quote_exec(input), expected, "{:?}", input);
        }
        for path in [
            "/opt/risu/risutanium",
            "/home/u/My Apps/Risu.AppImage",
            "/home/u/a\"b$c\\d%e",
            "/home/u/雪/R.AppImage",
            "/home/u/a\nb/r",
            "/opt/100%/r",
        ] {
            assert_eq!(linux_target(path), Registered::Target(path.to_string()), "{:?}", path);
        }
        let base = render("linux", NAME, "/opt/risu/risutanium").unwrap();
        let foreign = [
            format!("{}\nHidden=true", base),
            base.replace("Terminal=false", "X-GNOME-Autostart-enabled=false\nTerminal=false"),
            format!("{}\n", base),
            base.replace('\n', "\r\n"),
            base.replace("Exec=/opt/risu/risutanium --autostart", "Exec=/opt/risu/risutanium %U --autostart"),
            render("linux", NAME, "risu").unwrap(),
            render("linux", "Other", "/opt/risu/risutanium").unwrap(),
            base.replace(" --autostart", ""),
        ];
        for stored in foreign {
            assert_eq!(classify("linux", NAME, Some(&stored), true), Registered::Foreign, "{:?}", stored);
        }
    }

    // T-R4
    #[test]
    fn classify_separates_absent_disabled_and_foreign() {
        assert_eq!(classify("windows", NAME, None, true), Registered::Absent);
        assert_eq!(classify("linux", NAME, None, false), Registered::Absent);
        let windows = render("windows", NAME, r"C:\x.exe").unwrap();
        let linux = render("linux", NAME, "/x").unwrap();
        assert_eq!(classify("windows", NAME, Some(&windows), false), Registered::Disabled);
        assert_eq!(classify("linux", NAME, Some(&linux), false), Registered::Disabled);
        assert_eq!(classify("macos", NAME, Some("<plist/>"), true), Registered::Foreign);
    }

    fn probe_of(existing: &[&str], failing: &[&str]) -> impl Fn(&Path) -> io::Result<bool> {
        let existing: Vec<String> = existing.iter().map(|s| s.to_string()).collect();
        let failing: Vec<String> = failing.iter().map(|s| s.to_string()).collect();
        move |path| {
            let text = path.to_str().unwrap().to_string();
            if failing.contains(&text) {
                return Err(io::Error::new(io::ErrorKind::PermissionDenied, "no"));
            }
            Ok(existing.contains(&text))
        }
    }

    fn target(path: &str) -> Registered {
        Registered::Target(path.to_string())
    }

    // T-R5: the decision table.
    #[test]
    fn decide_rewrites_only_a_stale_target_of_a_present_copy() {
        let new = "/new/risu";
        assert_eq!(decide("linux", &target("/old/risu"), new, probe_of(&[new], &[])), Repair::Rewrite);
        assert_eq!(
            decide("linux", &target("/old/risu"), new, probe_of(&[new, "/old/risu"], &[])),
            Repair::Skip("target exists")
        );
        assert_eq!(decide("linux", &target("/old/risu"), new, probe_of(&[new], &["/old/risu"])), Repair::Skip("unknown"));
        for registered in [Registered::Absent, Registered::Disabled, Registered::Foreign] {
            assert!(matches!(decide("linux", &registered, new, probe_of(&[new], &[])), Repair::Skip(_)));
        }
        assert!(matches!(decide("linux", &target(new), new, probe_of(&[new], &[])), Repair::Skip(_)));
        assert!(matches!(decide("linux", &target("/old/risu"), new, probe_of(&[], &[])), Repair::Skip(_)));
        assert!(matches!(decide("linux", &target("/old/risu"), new, probe_of(&[new], &[new])), Repair::Skip(_)));
        let current = r"C:\new\risu.exe";
        assert!(matches!(
            decide("windows", &target(r"E:\old\risu.exe"), current, probe_of(&[current, r"C:\"], &[])),
            Repair::Skip(_)
        ));
        assert!(matches!(
            decide("windows", &target(r"\\srv\share\risu.exe"), current, probe_of(&[current, r"C:\"], &[])),
            Repair::Skip(_)
        ));
        assert_eq!(
            decide("macos", &target("/old/risu"), new, probe_of(&[new], &[])),
            Repair::Skip("macos")
        );
        assert_eq!(
            decide("windows", &target(r"D:\old\risu.exe"), current, probe_of(&[current, r"D:\"], &[])),
            Repair::Rewrite
        );
    }

    // T-R7
    #[test]
    fn the_stored_file_is_the_xdg_autostart_file() {
        let home = Path::new("/home/u");
        assert_eq!(stored_file("linux", home, NAME), Some(home.join(".config").join("autostart").join("RisuTanium.desktop")));
        assert_eq!(stored_file("macos", home, NAME), None);
        assert_eq!(stored_file("windows", home, NAME), None);
    }

    // T-R8
    #[test]
    fn debug_and_measure_builds_never_repair() {
        assert!(repair_allowed(false, false));
        assert!(!repair_allowed(true, false));
        assert!(!repair_allowed(false, true));
        assert!(!repair_allowed(true, true));
    }

    // T-R6: the protocol over a fake registry that records whether the serial lock was held at every call.
    struct FakeRegistry<'a> {
        serial: &'a Mutex<()>,
        os: &'static str,
        current: String,
        text: RefCell<Option<String>>,
        enabled: Cell<bool>,
        stored_queue: RefCell<std::collections::VecDeque<Result<Option<String>, String>>>,
        enabled_queue: RefCell<std::collections::VecDeque<bool>>,
        enable_fails: bool,
        log: RefCell<Vec<(&'static str, bool)>>,
    }

    impl<'a> FakeRegistry<'a> {
        fn new(serial: &'a Mutex<()>, os: &'static str, current: &str, text: Option<String>, enabled: bool) -> Self {
            FakeRegistry {
                serial,
                os,
                current: current.to_string(),
                text: RefCell::new(text),
                enabled: Cell::new(enabled),
                stored_queue: RefCell::new(Default::default()),
                enabled_queue: RefCell::new(Default::default()),
                enable_fails: false,
                log: RefCell::new(Vec::new()),
            }
        }
        fn note(&self, op: &'static str) {
            self.log.borrow_mut().push((op, self.serial.try_lock().is_err()));
        }
        fn ops(&self) -> Vec<&'static str> {
            self.log.borrow().iter().map(|(op, _)| *op).collect()
        }
    }

    impl LoginEntry for FakeRegistry<'_> {
        fn enable(&self) -> Result<(), String> {
            self.note("enable");
            if self.enable_fails {
                return Err("denied".to_string());
            }
            *self.text.borrow_mut() = render(self.os, NAME, &self.current);
            self.enabled.set(true);
            Ok(())
        }
        fn disable(&self) -> Result<(), String> {
            Err("not used".to_string())
        }
        fn is_enabled(&self) -> Result<bool, String> {
            self.note("enabled");
            Ok(self.enabled_queue.borrow_mut().pop_front().unwrap_or_else(|| self.enabled.get()))
        }
    }

    impl StoredEntry for FakeRegistry<'_> {
        fn stored(&self) -> Result<Option<String>, String> {
            self.note("stored");
            match self.stored_queue.borrow_mut().pop_front() {
                Some(reading) => reading,
                None => Ok(self.text.borrow().clone()),
            }
        }
    }

    fn run(reg: &FakeRegistry, existing: &[&str]) -> Result<Outcome, String> {
        let known: Vec<String> = existing.iter().map(|s| s.to_string()).collect();
        let serial = reg.serial;
        repair_entry(
            reg.os,
            NAME,
            reg,
            &reg.current,
            move |path| {
                assert!(serial.try_lock().is_ok(), "no probe runs while the serial lock is held");
                Ok(known.contains(&path.to_str().unwrap().to_string()))
            },
            reg.serial,
        )
    }

    const OLD: &str = "/old/risu";
    const NEW: &str = "/new/risu";

    #[test]
    fn a_stale_entry_is_rewritten_under_the_lock_after_unlocked_reads() {
        let serial = Mutex::new(());
        let reg = FakeRegistry::new(&serial, "linux", NEW, render("linux", NAME, OLD), true);
        assert_eq!(run(&reg, &[NEW]), Ok(Outcome::Repaired));
        assert_eq!(
            *reg.log.borrow(),
            vec![
                ("stored", false),
                ("enabled", false),
                ("stored", true),
                ("enabled", true),
                ("enable", true),
                ("stored", true),
                ("enabled", true)
            ]
        );
        assert_eq!(*reg.text.borrow(), render("linux", NAME, NEW));
    }

    #[test]
    fn nothing_is_written_unless_the_entry_is_ours_enabled_and_stale() {
        let serial = Mutex::new(());
        let old_windows = render("windows", NAME, r"C:\old\risu.exe");
        let cases: Vec<(FakeRegistry, Vec<&str>)> = vec![
            (FakeRegistry::new(&serial, "windows", r"C:\new\risu.exe", old_windows, false), vec![r"C:\new\risu.exe", r"C:\"]),
            (FakeRegistry::new(&serial, "linux", NEW, None, true), vec![NEW]),
            (FakeRegistry::new(&serial, "linux", NEW, render("linux", NAME, OLD), true), vec![NEW, OLD]),
            (
                FakeRegistry::new(&serial, "linux", NEW, render("linux", NAME, OLD).map(|t| t.replace("--autostart", "--autostart x")), true),
                vec![NEW],
            ),
            (
                FakeRegistry::new(&serial, "linux", NEW, render("linux", NAME, OLD).map(|t| format!("{}\nHidden=true", t)), true),
                vec![NEW],
            ),
            (FakeRegistry::new(&serial, "macos", NEW, Some("<plist/>".to_string()), true), vec![NEW]),
        ];
        for (index, (reg, existing)) in cases.iter().enumerate() {
            assert!(matches!(run(reg, existing), Ok(Outcome::Unchanged(_))), "row {}", index);
            assert!(!reg.ops().contains(&"enable"), "row {}", index);
        }
        // A toggle on between the reads and the lock.
        let reg = FakeRegistry::new(&serial, "linux", NEW, render("linux", NAME, OLD), true);
        reg.stored_queue.borrow_mut().extend([Ok(render("linux", NAME, OLD)), Ok(render("linux", NAME, NEW))]);
        assert_eq!(run(&reg, &[NEW]), Ok(Outcome::Unchanged("changed")));
        assert!(!reg.ops().contains(&"enable"));
        // A disable between the reads and the lock.
        let reg = FakeRegistry::new(&serial, "linux", NEW, render("linux", NAME, OLD), true);
        reg.enabled_queue.borrow_mut().extend([true, false]);
        assert_eq!(run(&reg, &[NEW]), Ok(Outcome::Unchanged("changed")));
        assert!(!reg.ops().contains(&"enable"));
    }

    #[test]
    fn a_failed_read_write_or_read_back_is_an_error() {
        let serial = Mutex::new(());
        let reg = FakeRegistry::new(&serial, "linux", NEW, render("linux", NAME, OLD), true);
        reg.stored_queue.borrow_mut().push_back(Err("boom".to_string()));
        assert_eq!(run(&reg, &[NEW]), Err("boom".to_string()));
        assert!(!reg.ops().contains(&"enable"));
        let mut reg = FakeRegistry::new(&serial, "linux", NEW, render("linux", NAME, OLD), true);
        reg.enable_fails = true;
        assert_eq!(run(&reg, &[NEW]), Err("denied".to_string()));
        // The read-back still names the old path.
        let reg = FakeRegistry::new(&serial, "linux", NEW, render("linux", NAME, OLD), true);
        reg.stored_queue.borrow_mut().extend([Ok(render("linux", NAME, OLD)), Ok(render("linux", NAME, OLD)), Ok(render("linux", NAME, OLD))]);
        assert!(run(&reg, &[NEW]).is_err());
        // The read-back is not enabled.
        let reg = FakeRegistry::new(&serial, "linux", NEW, render("linux", NAME, OLD), true);
        reg.enabled_queue.borrow_mut().extend([true, true, false]);
        assert!(run(&reg, &[NEW]).is_err());
    }

    // T-R10: the real producer. A child with its own HOME runs the crate's enable and the repair's reader must accept
    // exactly the bytes it wrote.
    #[cfg(target_os = "linux")]
    #[test]
    fn the_real_producer_writes_what_render_describes() {
        let home_var = "RISU_LOGIN_REPAIR_CHILD";
        let tmp = std::env::temp_dir().join(format!("risu-login-repair-{}", std::process::id()));
        let odd = format!("{}/My \"App\" $x\\y%z/risu", tmp.display());
        let paths = ["/opt/risu/risutanium".to_string(), odd];
        if std::env::var_os(home_var).is_some() {
            let home = std::env::var("HOME").unwrap();
            for path in &paths {
                entry_builder(NAME, path).build().unwrap().enable().unwrap();
                let file = stored_file("linux", Path::new(&home), NAME).unwrap();
                let text = std::fs::read_to_string(file).unwrap();
                assert_eq!(Some(text.clone()), render("linux", NAME, path), "{}", path);
                assert_eq!(classify("linux", NAME, Some(&text), true), Registered::Target(path.clone()));
            }
            return;
        }
        std::fs::create_dir_all(&tmp).unwrap();
        let out = Command::new(std::env::current_exe().unwrap())
            .args(["login_launch::tests::the_real_producer_writes_what_render_describes", "--exact", "--nocapture"])
            .env("HOME", &tmp)
            .env(home_var, "1")
            .output()
            .unwrap();
        let stdout = String::from_utf8_lossy(&out.stdout).to_string();
        std::fs::remove_dir_all(&tmp).unwrap();
        assert!(out.status.success(), "{}{}", stdout, String::from_utf8_lossy(&out.stderr));
        assert!(stdout.contains("1 passed"), "{}", stdout);
    }

    // T-R11: read only; an absent value or key is no entry.
    #[cfg(windows)]
    #[test]
    fn the_run_value_reader_maps_absence_to_none() {
        let pid = std::process::id();
        assert_eq!(read_run_value(RUN_KEY, &format!("RisuTanium-absent-{}", pid)), Ok(None));
        assert_eq!(read_run_value(&format!("Software\\RisuTanium-absent-{}", pid), "x"), Ok(None));
    }

    // T-R12: the repair reads the per-user hive only.
    #[test]
    fn the_repair_never_names_the_machine_hive() {
        let own = production(include_str!("login_launch.rs"));
        assert!(!own.contains("LOCAL_MACHINE"));
    }

    // T-R13: `render` copies the crate's output; a version bump must re-check it.
    #[test]
    fn the_crate_versions_that_render_copies_are_pinned() {
        let manifest = source(include_str!("../Cargo.toml"));
        for pin in ["auto-launch = \"=0.6.1\"", "windows-registry = \"=0.6.1\""] {
            assert!(manifest.contains(pin), "{} is pinned; re-check render and quote_exec against the new crate source", pin);
        }
    }
}
