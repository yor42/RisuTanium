//! The desktop shell core: the close decision, the Quit and close save handshake, the optional tray icon and the
//! device-local preference file that chooses between closing to the tray and exiting.
//!
//! Every close of the main window is prevented. A close either hides the window (close-to-tray with a tray icon
//! present) or starts Quit, which hides the window, asks the page to finish its store2 save and exits when the page
//! confirms or the watchdog bound expires. While Quit runs, closes, reveals and second launches are swallowed, because
//! an allowed close would destroy the last window and the runtime would exit in the middle of a commit.
//!
//! The decisions and the state machine are plain code over an injected `Effects`; everything that names a Tauri
//! window, tray or menu type lives in `imp`, which is built on desktop targets only. The commands exist on every
//! target and answer `unavailable` off desktop.
// Off desktop only the commands are reachable; the decisions and the state machine are built but unused there.
#![cfg_attr(not(desktop), allow(dead_code))]

use std::io;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Runtime};

use crate::durable_write::{write_durable_with, FileOps, RealOps};

/// The unit event Rust sends to the page when Quit needs the page's save finished first. The page's
/// `DESKTOP_QUIT_EVENT` spells the same name.
#[cfg_attr(not(desktop), allow(dead_code))]
pub(crate) const QUIT_REQUESTED_EVENT: &str = "desktop-quit-requested";

/// How long Quit waits for the page to confirm before it exits anyway. A page that is frozen, reloading or still
/// committing at the bound loses what the unfinished commit carried; the store2 crash safety keeps the stored data
/// consistent.
#[cfg_attr(not(desktop), allow(dead_code))]
pub(crate) const QUIT_FLUSH_BOUND: Duration = Duration::from_secs(10);

pub(crate) const PREFS_FILE_NAME: &str = ".desktop-shell.json";
const PREFS_TEMP_PREFIX: &str = ".desktop-shell-";
const PREFS_VERSION: u64 = 1;

pub(crate) const MENU_QUIT: &str = "quit";
pub(crate) const MENU_OPEN: &str = "open";
pub(crate) const MENU_SETTINGS: &str = "settings";
pub(crate) const MENU_QUICK_CHAT: &str = "quickchat";

/// The page-bound event a navigating tray item sends after the window is revealed; its payload is the item id.
#[cfg_attr(not(desktop), allow(dead_code))]
pub(crate) const TRAY_NAVIGATE_EVENT: &str = "desktop-tray-navigate";

/// The page-bound event sent after the main window was hidden (`true`) or shown (`false`). The page's
/// `DESKTOP_WINDOW_HIDDEN_EVENT` spells the same name.
#[cfg_attr(not(desktop), allow(dead_code))]
pub(crate) const WINDOW_HIDDEN_EVENT: &str = "desktop-window-hidden";

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum ClosePref {
    Exit,
    Tray,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum CloseAction {
    Hide,
    Quit,
    Ignore,
}

/// What a close of the main window does. The caller prevents the close in every case. Hide needs a tray icon to
/// bring the window back from, so a tray that failed to build leaves the exit path.
pub(crate) fn close_action(pref: ClosePref, tray_present: bool, quitting: bool) -> CloseAction {
    if quitting {
        CloseAction::Ignore
    } else if pref == ClosePref::Tray && tray_present {
        CloseAction::Hide
    } else {
        CloseAction::Quit
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum ExitPolicy {
    Allow,
}

/// What the run handler does with an exit request. Every request is allowed: `None` follows a programmatic destroy
/// (which the app never does), `Some(0)` is Quit and the watchdog, and the restart code is not preventable.
#[cfg_attr(not(desktop), allow(dead_code))]
pub(crate) fn exit_policy(_code: Option<i32>) -> ExitPolicy {
    ExitPolicy::Allow
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum SecondLaunch {
    QueueAndReveal,
    Drop,
}

/// What the single-instance callback does with a second launch. While quitting its inputs are not queued, granted or
/// announced and the window is not revealed: the process is about to exit.
#[cfg_attr(not(desktop), allow(dead_code))]
pub(crate) fn on_second_launch(quitting: bool) -> SecondLaunch {
    if quitting {
        SecondLaunch::Drop
    } else {
        SecondLaunch::QueueAndReveal
    }
}

/// The Home modes a tray item can name, in the page's canonical order.
const HOME_MODES: [&str; 3] = ["rp", "hybrid", "utility"];
const HOME_PREFIX: &str = "home:";
/// A label longer than this reads as the default: the page supplies text, Rust bounds it.
const LABEL_LIMIT: usize = 64;

/// A Home mode's tray item: the id is one of `HOME_MODES`, the label is the page's localized mode name.
#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
pub(crate) struct ModeLabel {
    id: String,
    label: String,
}

/// What the page supplies for the tray menu: localized labels and the Home modes it offers now, and the Quick chat
/// label while the page offers that item (absent or null: no item). Item ids stay in Rust, and an id outside
/// `HOME_MODES` is dropped.
#[derive(Clone, Debug, Default, PartialEq, Eq, Deserialize)]
pub(crate) struct MenuSpec {
    open: String,
    settings: String,
    home: String,
    quit: String,
    modes: Vec<ModeLabel>,
    #[serde(rename = "quickChat", default)]
    quick_chat: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum MenuEntry {
    Item { id: String, label: String },
    Submenu { label: String, items: Vec<(String, String)> },
    Separator,
}

fn label_or(text: &str, fallback: &str) -> String {
    let text = text.trim();
    if text.is_empty() || text.chars().count() > LABEL_LIMIT {
        fallback.to_string()
    } else {
        text.to_string()
    }
}

/// The tray menu: Open (Linux only, where tray clicks raise no events), then Settings, the Home modes and Quick chat
/// (when the page offers it) while the current page's navigation is on, a separator and Quit. Without a spec the labels are English; one mode is a single
/// Home item and several are a submenu.
#[cfg_attr(not(desktop), allow(dead_code))]
pub(crate) fn menu_model(linux: bool, spec: Option<&MenuSpec>, nav: bool) -> Vec<MenuEntry> {
    let default = MenuSpec::default();
    let spec = spec.unwrap_or(&default);
    let item = |id: &str, label: &str, fallback: &str| MenuEntry::Item { id: id.to_string(), label: label_or(label, fallback) };
    let mut entries = Vec::new();
    if linux {
        entries.push(item(MENU_OPEN, &spec.open, "Open"));
    }
    if nav {
        entries.push(item(MENU_SETTINGS, &spec.settings, "Settings"));
        let mut modes: Vec<(String, String)> = Vec::new();
        for known in HOME_MODES {
            if let Some(mode) = spec.modes.iter().find(|mode| mode.id == known) {
                modes.push((format!("{}{}", HOME_PREFIX, known), label_or(&mode.label, known)));
            }
        }
        if modes.len() == 1 {
            let (id, _) = modes.remove(0);
            entries.push(item(&id, &spec.home, "Home"));
        } else if modes.len() > 1 {
            entries.push(MenuEntry::Submenu { label: label_or(&spec.home, "Home"), items: modes });
        }
        if let Some(label) = &spec.quick_chat {
            entries.push(item(MENU_QUICK_CHAT, label, "Quick chat"));
        }
    }
    if !entries.is_empty() {
        entries.push(MenuEntry::Separator);
    }
    entries.push(item(MENU_QUIT, &spec.quit, "Quit"));
    entries
}

/// The ids of the items that navigate, in menu order.
fn nav_targets(entries: &[MenuEntry]) -> Vec<String> {
    let mut ids = Vec::new();
    for entry in entries {
        match entry {
            MenuEntry::Item { id, .. } if id == MENU_SETTINGS || id.starts_with(HOME_PREFIX) => ids.push(id.clone()),
            MenuEntry::Submenu { items, .. } => ids.extend(items.iter().map(|(id, _)| id.clone())),
            _ => {}
        }
    }
    ids
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum MenuAction {
    Open,
    Quit,
    /// `settings` or `home:<mode>`; whether it is offered now is decided against the state when it runs.
    Navigate(String),
    /// Opens the compact quick chat the way its chord does; whether it is offered now is decided when it runs.
    QuickChat,
}

/// The action of a menu item id; an id this build did not create does nothing.
#[cfg_attr(not(desktop), allow(dead_code))]
pub(crate) fn menu_action(id: &str) -> Option<MenuAction> {
    match id {
        MENU_OPEN => Some(MenuAction::Open),
        MENU_QUIT => Some(MenuAction::Quit),
        MENU_SETTINGS => Some(MenuAction::Navigate(id.to_string())),
        MENU_QUICK_CHAT => Some(MenuAction::QuickChat),
        _ => match id.strip_prefix(HOME_PREFIX) {
            Some(mode) if HOME_MODES.contains(&mode) => Some(MenuAction::Navigate(id.to_string())),
            _ => None,
        },
    }
}

// ---------------------------------------------------------------------------
// The preference file
// ---------------------------------------------------------------------------

/// The preference in a file's bytes. A file that is not JSON, holds the wrong types or carries another version reads
/// as the default (exit); reading never writes.
pub(crate) fn parse_prefs(bytes: &[u8]) -> ClosePref {
    let Ok(value) = serde_json::from_slice::<serde_json::Value>(bytes) else {
        return ClosePref::Exit;
    };
    if value.get("version").and_then(serde_json::Value::as_u64) != Some(PREFS_VERSION) {
        return ClosePref::Exit;
    }
    match value.get("closeToTray").and_then(serde_json::Value::as_bool) {
        Some(true) => ClosePref::Tray,
        _ => ClosePref::Exit,
    }
}

/// An absent or unreadable file is the default; nothing is written.
pub(crate) fn read_prefs(path: &Path) -> ClosePref {
    match std::fs::read(path) {
        Ok(bytes) => parse_prefs(&bytes),
        Err(_) => ClosePref::Exit,
    }
}

/// Writes the preference durably. A missing parent directory is created by the write.
pub(crate) fn write_prefs<O: FileOps>(ops: &O, path: &Path, pref: ClosePref) -> Result<(), String> {
    let bytes = serde_json::json!({ "version": PREFS_VERSION, "closeToTray": pref == ClosePref::Tray }).to_string();
    write_durable_with(ops, path, bytes.as_bytes()).map(|_| ())
}

/// The real file system with a temp name of its own: `.desktop-shell-` plus 16 lowercase hex digits plus `.tmp`. The
/// default `risu-write-` name would sit inside the page's fs scope on macOS and Linux; a dot name does not, and the
/// capability deny entries cover the rest.
pub(crate) struct ShellOps;

impl FileOps for ShellOps {
    fn create_synced(&self, temp: &Path, bytes: &[u8]) -> io::Result<()> {
        RealOps.create_synced(temp, bytes)
    }
    fn create_empty(&self, temp: &Path) -> io::Result<()> {
        RealOps.create_empty(temp)
    }
    fn append(&self, temp: &Path, offset: u64, bytes: &[u8]) -> io::Result<()> {
        RealOps.append(temp, offset, bytes)
    }
    fn sync_file(&self, path: &Path) -> io::Result<()> {
        RealOps.sync_file(path)
    }
    fn rename(&self, from: &Path, to: &Path) -> io::Result<()> {
        RealOps.rename(from, to)
    }
    fn sync_dir(&self, dir: &Path) -> io::Result<()> {
        RealOps.sync_dir(dir)
    }
    fn remove(&self, path: &Path) -> io::Result<()> {
        RealOps.remove(path)
    }
    fn sleep_ms(&self, ms: u64) {
        RealOps.sleep_ms(ms)
    }
    fn temp_name(&self) -> String {
        let id = uuid::Uuid::new_v4().simple().to_string();
        format!("{}{}.tmp", PREFS_TEMP_PREFIX, &id[..16])
    }
}

// ---------------------------------------------------------------------------
// The state machine
// ---------------------------------------------------------------------------

/// The shell's state. `quitting` is set once and never cleared: Quit ends in an exit.
pub(crate) struct Shell {
    pref: ClosePref,
    tray_present: bool,
    page_ready: bool,
    quitting: bool,
    /// The labels and Home modes the page last supplied; kept across page loads so Quit stays localized.
    menu: Option<MenuSpec>,
    /// The navigation items are offered: the current document is ready and supplied the menu. Cleared by a page load.
    nav: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum QuitStep {
    /// Already quitting: nothing happens a second time.
    Ignore,
    /// No ready document to wait for.
    ExitNow,
    /// Ask the page to finish its save and wait for its confirm or the watchdog.
    AskPage,
}

impl Shell {
    pub(crate) fn new(pref: ClosePref) -> Shell {
        Shell { pref, tray_present: false, page_ready: false, quitting: false, menu: None, nav: false }
    }

    fn begin_quit(&mut self) -> QuitStep {
        if self.quitting {
            return QuitStep::Ignore;
        }
        self.quitting = true;
        if self.page_ready {
            QuitStep::AskPage
        } else {
            QuitStep::ExitNow
        }
    }

    /// Ignored while quitting: the page that reports ready then is one that reloaded, and the watchdog handles it.
    fn page_ready(&mut self) {
        if !self.quitting {
            self.page_ready = true;
        }
    }

    /// A document commit starts a new page: it is not ready until its own boot reports.
    fn page_started(&mut self) {
        self.page_ready = false;
        self.nav = false;
    }

    /// Takes the page's menu only from a ready page that is not quitting; false leaves the state as it was.
    fn set_menu(&mut self, spec: MenuSpec) -> bool {
        if self.quitting || !self.page_ready {
            return false;
        }
        self.menu = Some(spec);
        self.nav = true;
        true
    }

    fn menu_entries(&self, linux: bool) -> Vec<MenuEntry> {
        menu_model(linux, self.menu.as_ref(), self.nav)
    }
}

/// The shell state and the lock that serializes preference changes.
pub(crate) struct DesktopShell {
    state: Mutex<Shell>,
    apply: Mutex<()>,
}

impl DesktopShell {
    pub(crate) fn new() -> DesktopShell {
        DesktopShell { state: Mutex::new(Shell::new(ClosePref::Exit)), apply: Mutex::new(()) }
    }
}

fn lock(state: &Mutex<Shell>) -> MutexGuard<'_, Shell> {
    state.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// What the machine does to the outside world. Effects run after the state lock is released, so a thread that
/// dispatches to the main thread cannot deadlock against the close handler.
pub(crate) trait Effects {
    fn hide(&self);
    /// Shows the main window as it is, without forcing it to the front.
    fn show(&self);
    fn reveal(&self);
    fn emit_quit_requested(&self);
    fn emit_navigate(&self, target: &str);
    /// Reveals the main window and tells the page to open quick chat: the chord's own action.
    fn open_quick_chat(&self);
    fn arm_watchdog(&self);
    fn exit(&self);
}

/// Quit: hide the window, then exit at once without a ready page, otherwise ask the page and arm the watchdog.
pub(crate) fn request_quit<E: Effects>(state: &Mutex<Shell>, fx: &E) {
    let step = lock(state).begin_quit();
    match step {
        QuitStep::Ignore => {}
        QuitStep::ExitNow => {
            fx.hide();
            fx.exit();
        }
        QuitStep::AskPage => {
            fx.hide();
            fx.emit_quit_requested();
            fx.arm_watchdog();
        }
    }
}

/// The page's confirm exits only while Quit is running; at any other time the page has no way to end the process.
pub(crate) fn confirm_quit<E: Effects>(state: &Mutex<Shell>, fx: &E) {
    let quitting = lock(state).quitting;
    if quitting {
        fx.exit();
    }
}

pub(crate) fn watchdog_expired<E: Effects>(state: &Mutex<Shell>, fx: &E) {
    confirm_quit(state, fx);
}

/// A reveal (tray click, Open, Reopen) does nothing while quitting.
pub(crate) fn reveal_unless_quitting<E: Effects>(state: &Mutex<Shell>, fx: &E) {
    let quitting = lock(state).quitting;
    if !quitting {
        fx.reveal();
    }
}

/// A navigating tray item: reveal the window, then tell the page where to go. Nothing happens while quitting or when
/// the item is not offered now (a stale click from a menu the page has since replaced).
pub(crate) fn navigate<E: Effects>(state: &Mutex<Shell>, fx: &E, target: &str) {
    let offered = {
        let shell = lock(state);
        !shell.quitting && nav_targets(&shell.menu_entries(false)).iter().any(|id| id == target)
    };
    if offered {
        fx.reveal();
        fx.emit_navigate(target);
    }
}

/// The tray's Quick chat item: the chord's action (reveal, then the page's event). Nothing happens while quitting or
/// when the item is not offered now (a stale click from a menu the page has since replaced).
pub(crate) fn quick_chat<E: Effects>(state: &Mutex<Shell>, fx: &E) {
    let offered = {
        let shell = lock(state);
        !shell.quitting
            && shell.menu_entries(false).iter().any(|entry| matches!(entry, MenuEntry::Item { id, .. } if id == MENU_QUICK_CHAT))
    };
    if offered {
        fx.open_quick_chat();
    }
}

/// The close decision of the main window, run after the close was prevented.
pub(crate) fn handle_close<E: Effects>(state: &Mutex<Shell>, fx: &E) {
    let action = {
        let shell = lock(state);
        close_action(shell.pref, shell.tray_present, shell.quitting)
    };
    match action {
        CloseAction::Hide => fx.hide(),
        CloseAction::Quit => request_quit(state, fx),
        CloseAction::Ignore => {}
    }
}

/// The result of a tray build or removal: `tray_present` follows it.
pub(crate) fn tray_built(state: &Mutex<Shell>, build: bool, ok: bool) {
    lock(state).tray_present = build && ok;
}

/// Ends the start of a window that was created hidden: it stays hidden only when `hidden_start` holds, otherwise it
/// is shown. Without a shell it is shown. A window created visible is left alone. `icon` is asked only when a tray
/// exists.
pub(crate) fn settle_start<E: Effects>(shell: Option<&Mutex<Shell>>, fx: &E, created_hidden: bool, icon: impl FnOnce() -> bool) {
    if !created_hidden {
        return;
    }
    let (pref_tray, present) = shell.map_or((false, false), |state| {
        let shell = lock(state);
        (shell.pref == ClosePref::Tray, shell.tray_present)
    });
    let answers = present && icon();
    if !crate::login_launch::hidden_start(created_hidden, pref_tray, present, answers) {
        fx.show();
    }
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PrefsView {
    close_to_tray: bool,
    tray_present: bool,
}

#[cfg_attr(not(desktop), allow(dead_code))]
fn view_of(shell: &Shell) -> PrefsView {
    PrefsView { close_to_tray: shell.pref == ClosePref::Tray, tray_present: shell.tray_present }
}

#[cfg_attr(not(desktop), allow(dead_code))]
const UNAVAILABLE: &str = "unavailable";

/// The stored choice and whether the tray icon exists now.
#[tauri::command(async)]
pub(crate) fn desktop_shell_get_prefs<R: Runtime>(app: AppHandle<R>) -> Result<PrefsView, String> {
    #[cfg(desktop)]
    {
        imp::get_prefs(&app)
    }
    #[cfg(not(desktop))]
    {
        let _ = app;
        Err(UNAVAILABLE.to_string())
    }
}

/// The page's localized labels and Home modes for the tray menu. Ignored unless the page is ready and Quit is not
/// running; the menu is replaced in place when a tray exists.
#[tauri::command]
pub(crate) fn desktop_shell_set_menu<R: Runtime>(app: AppHandle<R>, spec: MenuSpec) -> Result<(), String> {
    #[cfg(desktop)]
    {
        imp::set_menu(&app, spec)
    }
    #[cfg(not(desktop))]
    {
        let _ = (app, spec);
        Err(UNAVAILABLE.to_string())
    }
}

/// Writes the choice durably, then builds or removes the tray icon. A tray that cannot be built leaves
/// `trayPresent` false and the choice stored.
#[tauri::command(async)]
pub(crate) fn desktop_shell_set_prefs<R: Runtime>(app: AppHandle<R>, close_to_tray: bool) -> Result<PrefsView, String> {
    #[cfg(desktop)]
    {
        imp::set_prefs(&app, close_to_tray)
    }
    #[cfg(not(desktop))]
    {
        let _ = (app, close_to_tray);
        Err(UNAVAILABLE.to_string())
    }
}

/// The page's boot has registered its quit listener. Ignored while quitting.
#[tauri::command]
pub(crate) fn desktop_shell_page_ready<R: Runtime>(app: AppHandle<R>) {
    #[cfg(desktop)]
    imp::page_ready(&app);
    #[cfg(not(desktop))]
    let _ = app;
}

/// The page finished its save. It exits the process only while Rust has already set `quitting`, and the page holds
/// no exit permission of its own.
#[tauri::command]
pub(crate) fn desktop_quit_confirm<R: Runtime>(app: AppHandle<R>) {
    #[cfg(desktop)]
    imp::quit_confirm(&app);
    #[cfg(not(desktop))]
    let _ = app;
}

/// Measurement builds only: drives the handlers without native input. `close` runs the decision a close request
/// runs, `quit` is the tray's Quit and `state` reports the machine.
#[cfg(feature = "measure")]
#[tauri::command]
pub(crate) fn measure_desktop_shell<R: Runtime>(app: AppHandle<R>, action: String) -> Result<serde_json::Value, String> {
    #[cfg(desktop)]
    {
        imp::measure(&app, &action)
    }
    #[cfg(not(desktop))]
    {
        let _ = (app, action);
        Err(UNAVAILABLE.to_string())
    }
}

/// True while Quit runs; false when the shell is not managed.
#[cfg_attr(not(desktop), allow(dead_code))]
pub(crate) fn is_quitting<R: Runtime>(app: &AppHandle<R>) -> bool {
    use tauri::Manager;
    app.try_state::<DesktopShell>().map_or(false, |shell| lock(&shell.state).quitting)
}

/// The path of the preference file under the app's local data directory.
#[cfg_attr(not(desktop), allow(dead_code))]
fn prefs_path<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    use tauri::Manager;
    app.path().app_local_data_dir().map(|dir| dir.join(PREFS_FILE_NAME)).map_err(|e| e.to_string())
}

#[cfg(desktop)]
pub(crate) use imp::{on_page_load, on_window_event, setup, show_main_window};
#[cfg(target_os = "macos")]
pub(crate) use imp::reveal_main;

#[cfg(desktop)]
mod imp {
    use std::panic::{catch_unwind, AssertUnwindSafe};
    use std::sync::mpsc;

    use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
    use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
    use tauri::webview::{PageLoadEvent, PageLoadPayload};
    use tauri::{AppHandle, Emitter, Manager, Runtime, Webview, WebviewWindow, Window, WindowEvent};

    use super::*;

    const TRAY_ID: &str = "risu-desktop-shell";
    const TRAY_TOOLTIP: &str = "RisuTanium";
    const TRAY_BUILD_WAIT: Duration = Duration::from_secs(5);

    /// Runs a window's hide or show and tells the page only after the call succeeded. A failed announcement is logged
    /// and does not change the result.
    pub(super) fn then_announce<R: Runtime, E>(window: &WebviewWindow<R>, hidden: bool, call: impl FnOnce() -> Result<(), E>) -> Result<(), E> {
        call()?;
        if let Err(error) = window.emit(WINDOW_HIDDEN_EVENT, hidden) {
            eprintln!("the window state was not sent to the page: {}", error);
        }
        Ok(())
    }

    /// Every hide of the main window goes through here.
    fn hide_main_window<R: Runtime>(window: &WebviewWindow<R>) -> tauri::Result<()> {
        then_announce(window, true, || window.hide())
    }

    /// Every show of the main window goes through here.
    pub(crate) fn show_main_window<R: Runtime>(window: &WebviewWindow<R>) -> tauri::Result<()> {
        then_announce(window, false, || window.show())
    }

    pub(super) struct AppEffects<R: Runtime>(pub(super) AppHandle<R>);

    impl<R: Runtime> Effects for AppEffects<R> {
        fn hide(&self) {
            if let Some(window) = self.0.get_webview_window("main") {
                if let Err(error) = hide_main_window(&window) {
                    eprintln!("the main window was not hidden: {}", error);
                }
            }
        }

        fn show(&self) {
            if let Some(window) = self.0.get_webview_window("main") {
                if let Err(error) = show_main_window(&window) {
                    eprintln!("the main window was not shown: {}", error);
                }
            }
        }

        fn reveal(&self) {
            crate::quick_chat_shortcut::reveal_main_window(&self.0);
        }

        fn emit_quit_requested(&self) {
            if let Err(error) = self.0.emit(QUIT_REQUESTED_EVENT, ()) {
                eprintln!("the quit request was not sent to the page: {}", error);
            }
        }

        fn emit_navigate(&self, target: &str) {
            if let Err(error) = self.0.emit(TRAY_NAVIGATE_EVENT, target) {
                eprintln!("the tray navigation was not sent to the page: {}", error);
            }
        }

        fn open_quick_chat(&self) {
            crate::quick_chat_shortcut::open_quick_chat(&self.0);
        }

        fn arm_watchdog(&self) {
            let app = self.0.clone();
            let spawned = std::thread::Builder::new().name("risu-quit-watchdog".into()).spawn(move || {
                std::thread::sleep(QUIT_FLUSH_BOUND);
                if let Some(shell) = app.try_state::<DesktopShell>() {
                    watchdog_expired(&shell.state, &AppEffects(app.clone()));
                }
            });
            // Without a watchdog a frozen page would keep a hidden process alive for good.
            if spawned.is_err() {
                self.exit();
            }
        }

        fn exit(&self) {
            self.0.exit(0);
        }
    }

    fn with_shell<R: Runtime, T>(app: &AppHandle<R>, f: impl FnOnce(&DesktopShell) -> T) -> Option<T> {
        app.try_state::<DesktopShell>().map(|shell| f(&shell))
    }

    /// The close handler of the main window: every close is prevented, then decided.
    pub(crate) fn on_window_event<R: Runtime>(window: &Window<R>, event: &WindowEvent) {
        if window.label() != "main" {
            return;
        }
        if let WindowEvent::CloseRequested { api, .. } = event {
            api.prevent_close();
            let app = window.app_handle();
            with_shell(app, |shell| handle_close(&shell.state, &AppEffects(app.clone())));
        }
    }

    /// A document commit of the main window clears the ready flag and revokes the sync
    /// session: the page that held its keys is gone.
    pub(crate) fn on_page_load<R: Runtime>(webview: &Webview<R>, payload: &PageLoadPayload<'_>) {
        if webview.label() == "main" && payload.event() == PageLoadEvent::Started {
            crate::sync_folder::session::revoke_on_reload(webview.app_handle());
            with_shell(webview.app_handle(), |shell| lock(&shell.state).page_started());
            // The navigation items belong to the document that supplied them.
            refresh_menu(webview.app_handle());
        }
    }

    /// Reopen and tray clicks: reveal unless quitting.
    pub(crate) fn reveal_main<R: Runtime>(app: &AppHandle<R>) {
        with_shell(app, |shell| reveal_unless_quitting(&shell.state, &AppEffects(app.clone())));
    }

    /// Reads the preference, registers the one menu handler and builds the tray when the choice is Tray. The build
    /// is not awaited: setup already runs on the thread the build needs. It ends by settling a window that was
    /// created hidden, so that such a window is shown, or its show requested, before setup returns unless the tray
    /// is the way back. Nothing may return before that step.
    pub(crate) fn setup<R: Runtime>(app: &AppHandle<R>) {
        let pref = match prefs_path(app) {
            Ok(path) => read_prefs(&path),
            Err(_) => ClosePref::Exit,
        };
        with_shell(app, |shell| lock(&shell.state).pref = pref);
        // Once, here: a tray build's own `on_menu_event` is appended to the manager's list on every build and never
        // removed, so a toggled tray would run one click several times.
        app.on_menu_event(|app, event| match menu_action(event.id().as_ref()) {
            Some(MenuAction::Quit) => {
                with_shell(app, |shell| request_quit(&shell.state, &AppEffects(app.clone())));
            }
            Some(MenuAction::Open) => reveal_main(app),
            Some(MenuAction::Navigate(target)) => {
                with_shell(app, |shell| navigate(&shell.state, &AppEffects(app.clone()), &target));
            }
            Some(MenuAction::QuickChat) => {
                with_shell(app, |shell| quick_chat(&shell.state, &AppEffects(app.clone())));
            }
            None => {}
        });
        if pref == ClosePref::Tray {
            if let Err(error) = dispatch_tray(app, true, false) {
                eprintln!("the tray icon was not built: {}", error);
            }
        }
        // The last step: a tray build above ran at once on this thread, so its outcome is known here.
        let state = app.try_state::<DesktopShell>();
        let created_hidden = crate::login_launch::created_hidden(app.config());
        settle_start(state.as_ref().map(|shell| &shell.state), &AppEffects(app.clone()), created_hidden, || tray_icon_answers(app));
    }

    /// The menu of the current state; the item handler is the app's one, registered in `setup`.
    fn build_menu<R: Runtime>(app: &AppHandle<R>) -> Result<Menu<R>, String> {
        let entries = with_shell(app, |shell| lock(&shell.state).menu_entries(cfg!(target_os = "linux"))).unwrap_or_default();
        let item = |id: &str, label: &str| MenuItem::with_id(app, id, label, true, None::<&str>).map_err(|e| e.to_string());
        let menu = Menu::new(app).map_err(|e| e.to_string())?;
        for entry in entries {
            match entry {
                MenuEntry::Item { id, label } => menu.append(&item(&id, &label)?).map_err(|e| e.to_string())?,
                MenuEntry::Separator => menu.append(&PredefinedMenuItem::separator(app).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?,
                MenuEntry::Submenu { label, items } => {
                    let submenu = Submenu::new(app, label, true).map_err(|e| e.to_string())?;
                    for (id, label) in items {
                        submenu.append(&item(&id, &label)?).map_err(|e| e.to_string())?;
                    }
                    menu.append(&submenu).map_err(|e| e.to_string())?;
                }
            }
        }
        Ok(menu)
    }

    /// Replaces the menu of an existing tray on the main thread, never blocking the caller. The state is read when it
    /// runs, so the latest menu wins.
    pub(super) fn refresh_menu<R: Runtime>(app: &AppHandle<R>) {
        let handle = app.clone();
        let queued = app.run_on_main_thread(move || {
            if let Some(tray) = handle.tray_by_id(TRAY_ID) {
                let outcome = catch_unwind(AssertUnwindSafe(|| build_menu(&handle).and_then(|menu| tray.set_menu(Some(menu)).map_err(|e| e.to_string()))));
                if !matches!(outcome, Ok(Ok(()))) {
                    eprintln!("the tray menu was not updated");
                }
            }
        });
        if let Err(error) = queued {
            eprintln!("the tray menu update was not queued: {}", error);
        }
    }

    pub(super) fn set_menu<R: Runtime>(app: &AppHandle<R>, spec: MenuSpec) -> Result<(), String> {
        let taken = with_shell(app, |shell| lock(&shell.state).set_menu(spec)).ok_or_else(|| UNAVAILABLE.to_string())?;
        if taken {
            refresh_menu(app);
        }
        Ok(())
    }

    fn build_tray_on_main<R: Runtime>(app: &AppHandle<R>) -> Result<(), String> {
        if app.tray_by_id(TRAY_ID).is_some() {
            return Ok(());
        }
        let menu = build_menu(app)?;
        let mut builder = TrayIconBuilder::with_id(TRAY_ID)
            .menu(&menu)
            .tooltip(TRAY_TOOLTIP)
            .show_menu_on_left_click(false)
            .on_tray_icon_event(|tray, event| {
                if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                    reveal_main(tray.app_handle());
                }
            });
        if let Some(icon) = app.default_window_icon() {
            builder = builder.icon(icon.clone());
        }
        builder.build(app).map(|_| ()).map_err(|e| e.to_string())
    }

    /// True when the tray exists and Windows answers for its icon: the tray library reports a build as done even when
    /// Windows refused the icon, and setting the tooltip of an icon that is not registered fails. On the other systems
    /// only the tray's existence is proven.
    fn tray_icon_answers<R: Runtime>(app: &AppHandle<R>) -> bool {
        app.tray_by_id(TRAY_ID).map_or(false, |tray| tray.set_tooltip(Some(TRAY_TOOLTIP)).is_ok())
    }

    /// Builds or removes the tray on the main thread inside `catch_unwind`: the Linux appindicator panics
    /// when no host exists, and a panic unwinding through the GTK loop aborts the process. `tray_present`
    /// follows the outcome. With `wait` the caller blocks for the result and must not be the main thread.
    fn dispatch_tray<R: Runtime>(app: &AppHandle<R>, build: bool, wait: bool) -> Result<(), String> {
        let (sender, receiver) = mpsc::channel();
        let handle = app.clone();
        app.run_on_main_thread(move || {
            let outcome = catch_unwind(AssertUnwindSafe(|| {
                if build {
                    build_tray_on_main(&handle)
                } else {
                    drop(handle.remove_tray_by_id(TRAY_ID));
                    Ok(())
                }
            }))
            .unwrap_or_else(|_| Err("the tray build panicked".to_string()));
            with_shell(&handle, |shell| tray_built(&shell.state, build, outcome.is_ok()));
            let _ = sender.send(outcome);
        })
        .map_err(|e| e.to_string())?;
        if !wait {
            return Ok(());
        }
        receiver.recv_timeout(TRAY_BUILD_WAIT).map_err(|e| e.to_string())?
    }

    pub(super) fn get_prefs<R: Runtime>(app: &AppHandle<R>) -> Result<PrefsView, String> {
        with_shell(app, |shell| view_of(&lock(&shell.state))).ok_or_else(|| UNAVAILABLE.to_string())
    }

    pub(super) fn set_prefs<R: Runtime>(app: &AppHandle<R>, close_to_tray: bool) -> Result<PrefsView, String> {
        let shell = app.try_state::<DesktopShell>().ok_or_else(|| UNAVAILABLE.to_string())?;
        let _serial = shell.apply.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        let pref = if close_to_tray { ClosePref::Tray } else { ClosePref::Exit };
        // The file first: a failed write leaves the choice and the tray as they were.
        write_prefs(&ShellOps, &prefs_path(app)?, pref)?;
        lock(&shell.state).pref = pref;
        if let Err(error) = dispatch_tray(app, close_to_tray, true) {
            eprintln!("the tray icon was not {}: {}", if close_to_tray { "built" } else { "removed" }, error);
            if close_to_tray {
                lock(&shell.state).tray_present = false;
            }
        }
        let view = view_of(&lock(&shell.state));
        Ok(view)
    }

    pub(super) fn page_ready<R: Runtime>(app: &AppHandle<R>) {
        with_shell(app, |shell| lock(&shell.state).page_ready());
    }

    pub(super) fn quit_confirm<R: Runtime>(app: &AppHandle<R>) {
        with_shell(app, |shell| confirm_quit(&shell.state, &AppEffects(app.clone())));
    }

    #[cfg(feature = "measure")]
    pub(super) fn measure<R: Runtime>(app: &AppHandle<R>, action: &str) -> Result<serde_json::Value, String> {
        let shell = app.try_state::<DesktopShell>().ok_or_else(|| UNAVAILABLE.to_string())?;
        match action {
            "close" => handle_close(&shell.state, &AppEffects(app.clone())),
            "quit" => request_quit(&shell.state, &AppEffects(app.clone())),
            "state" => {}
            "login" => {
                let at_boot = app.try_state::<crate::login_launch::LoginLaunch>().map_or(false, |state| state.at_boot());
                return Ok(serde_json::json!({
                    "atBoot": at_boot,
                    "tokenPresent": std::env::var_os(crate::login_launch::LOGIN_TOKEN_ENV).is_some(),
                    "flagInArgs": std::env::args_os().any(|arg| arg == crate::login_launch::LOGIN_FLAG),
                }));
            }
            other => return Err(format!("unknown action {}", other)),
        }
        let state = lock(&shell.state);
        Ok(serde_json::json!({
            "quitting": state.quitting,
            "pageReady": state.page_ready,
            "trayPresent": state.tray_present,
            "closeToTray": state.pref == ClosePref::Tray,
        }))
    }
}

#[cfg(test)]
mod tests {
    use std::cell::{Cell, RefCell};

    use super::*;

    // T-R1: every row of the close decision.
    #[test]
    fn close_action_table() {
        use CloseAction::*;
        use ClosePref::*;
        let rows = [
            (Exit, false, false, Quit),
            (Exit, true, false, Quit),
            (Tray, false, false, Quit),
            (Tray, true, false, Hide),
            (Exit, false, true, Ignore),
            (Exit, true, true, Ignore),
            (Tray, false, true, Ignore),
            (Tray, true, true, Ignore),
        ];
        for (pref, tray, quitting, expected) in rows {
            assert_eq!(close_action(pref, tray, quitting), expected, "{:?} tray={} quitting={}", pref, tray, quitting);
        }
    }

    // T-R1b: no exit request is prevented. The match is exhaustive, so a new variant must be handled here.
    #[test]
    fn every_exit_request_is_allowed() {
        for code in [None, Some(0), Some(tauri::RESTART_EXIT_CODE), Some(1)] {
            match exit_policy(code) {
                ExitPolicy::Allow => {}
            }
        }
    }

    // T-R2
    struct ScratchDir(PathBuf);

    impl ScratchDir {
        fn new(name: &str) -> ScratchDir {
            ScratchDir(std::env::temp_dir().join(format!("risu-desktop-shell-{}-{}", name, uuid::Uuid::new_v4().simple())))
        }
    }

    impl Drop for ScratchDir {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn prefs_read_as_defaults_unless_exactly_valid() {
        let cases: [(&str, &[u8], ClosePref); 11] = [
            ("tray", br#"{"version":1,"closeToTray":true}"#, ClosePref::Tray),
            ("exit", br#"{"version":1,"closeToTray":false}"#, ClosePref::Exit),
            ("not json", b"closeToTray", ClosePref::Exit),
            ("empty", b"", ClosePref::Exit),
            ("string flag", br#"{"version":1,"closeToTray":"true"}"#, ClosePref::Exit),
            ("number flag", br#"{"version":1,"closeToTray":1}"#, ClosePref::Exit),
            ("newer version", br#"{"version":2,"closeToTray":true}"#, ClosePref::Exit),
            ("no version", br#"{"closeToTray":true}"#, ClosePref::Exit),
            ("string version", br#"{"version":"1","closeToTray":true}"#, ClosePref::Exit),
            ("no flag", br#"{"version":1}"#, ClosePref::Exit),
            ("not an object", b"[true]", ClosePref::Exit),
        ];
        for (name, bytes, expected) in cases {
            assert_eq!(parse_prefs(bytes), expected, "{}", name);
        }
    }

    #[test]
    fn reading_never_writes_and_absent_is_the_default() {
        let dir = ScratchDir::new("read");
        std::fs::create_dir_all(&dir.0).unwrap();
        let path = dir.0.join(PREFS_FILE_NAME);
        assert_eq!(read_prefs(&path), ClosePref::Exit);
        assert!(!path.exists(), "an absent file stays absent");
        std::fs::write(&path, b"garbage").unwrap();
        assert_eq!(read_prefs(&path), ClosePref::Exit);
        assert_eq!(std::fs::read(&path).unwrap(), b"garbage", "an unreadable file is not rewritten");
        let names: Vec<_> = std::fs::read_dir(&dir.0).unwrap().map(|e| e.unwrap().file_name()).collect();
        assert_eq!(names.len(), 1);
    }

    /// Records the temp file names the write creates and delegates to the real file system.
    struct Recording {
        temps: RefCell<Vec<String>>,
    }

    impl FileOps for Recording {
        fn create_synced(&self, temp: &Path, bytes: &[u8]) -> io::Result<()> {
            self.temps.borrow_mut().push(temp.file_name().unwrap().to_string_lossy().into_owned());
            ShellOps.create_synced(temp, bytes)
        }
        fn create_empty(&self, temp: &Path) -> io::Result<()> {
            ShellOps.create_empty(temp)
        }
        fn append(&self, temp: &Path, offset: u64, bytes: &[u8]) -> io::Result<()> {
            ShellOps.append(temp, offset, bytes)
        }
        fn sync_file(&self, path: &Path) -> io::Result<()> {
            ShellOps.sync_file(path)
        }
        fn rename(&self, from: &Path, to: &Path) -> io::Result<()> {
            ShellOps.rename(from, to)
        }
        fn sync_dir(&self, dir: &Path) -> io::Result<()> {
            ShellOps.sync_dir(dir)
        }
        fn remove(&self, path: &Path) -> io::Result<()> {
            ShellOps.remove(path)
        }
        fn sleep_ms(&self, ms: u64) {
            ShellOps.sleep_ms(ms)
        }
        fn temp_name(&self) -> String {
            ShellOps.temp_name()
        }
    }

    fn is_shell_temp_name(name: &str) -> bool {
        name.strip_prefix(".desktop-shell-")
            .and_then(|rest| rest.strip_suffix(".tmp"))
            .map_or(false, |hex| hex.len() == 16 && hex.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b)))
    }

    #[test]
    fn the_setter_creates_the_parent_uses_its_own_temp_name_and_round_trips() {
        let dir = ScratchDir::new("write");
        let path = dir.0.join("missing").join("parent").join(PREFS_FILE_NAME);
        let ops = Recording { temps: RefCell::new(Vec::new()) };
        write_prefs(&ops, &path, ClosePref::Tray).unwrap();
        assert_eq!(read_prefs(&path), ClosePref::Tray);
        {
            let temps = ops.temps.borrow();
            assert_eq!(temps.len(), 1);
            assert!(is_shell_temp_name(&temps[0]), "temp name {}", temps[0]);
        }
        assert!(!is_shell_temp_name("risu-write-0123456789abcdef.tmp"));
        // The scope deny entries and the key-command tests name this literal: a rename must fail here first.
        assert_eq!(PREFS_FILE_NAME, ".desktop-shell.json");
        let left: Vec<_> = std::fs::read_dir(path.parent().unwrap()).unwrap().map(|e| e.unwrap().file_name()).collect();
        assert_eq!(left, vec![std::ffi::OsString::from(PREFS_FILE_NAME)], "the temp file is renamed away");
        write_prefs(&ops, &path, ClosePref::Exit).unwrap();
        assert_eq!(read_prefs(&path), ClosePref::Exit);
        let stored: serde_json::Value = serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
        assert_eq!(stored, serde_json::json!({"version": 1, "closeToTray": false}));
    }

    // T-R3: the quit state machine over recording effects.
    #[derive(Default)]
    struct Fake {
        calls: RefCell<Vec<&'static str>>,
        navigated: RefCell<Vec<String>>,
    }

    impl Fake {
        fn calls(&self) -> Vec<&'static str> {
            self.calls.borrow().clone()
        }
        fn count(&self, name: &str) -> usize {
            self.calls.borrow().iter().filter(|call| **call == name).count()
        }
    }

    impl Effects for Fake {
        fn hide(&self) {
            self.calls.borrow_mut().push("hide");
        }
        fn show(&self) {
            self.calls.borrow_mut().push("show");
        }
        fn reveal(&self) {
            self.calls.borrow_mut().push("reveal");
        }
        fn emit_quit_requested(&self) {
            self.calls.borrow_mut().push("emit");
        }
        fn emit_navigate(&self, target: &str) {
            self.navigated.borrow_mut().push(target.to_string());
            self.calls.borrow_mut().push("navigate");
        }
        fn open_quick_chat(&self) {
            self.calls.borrow_mut().push("quick_chat");
        }
        fn arm_watchdog(&self) {
            self.calls.borrow_mut().push("arm");
        }
        fn exit(&self) {
            self.calls.borrow_mut().push("exit");
        }
    }

    fn ready_shell() -> Mutex<Shell> {
        let mut shell = Shell::new(ClosePref::Exit);
        shell.page_ready();
        Mutex::new(shell)
    }

    // T-S1: the tray result. Rows: build, ok, tray present.
    #[test]
    fn tray_built_records_whether_the_tray_is_present() {
        for (build, ok, present) in [(true, true, true), (true, false, false), (false, true, false)] {
            let shell = Mutex::new(Shell::new(ClosePref::Tray));
            lock(&shell).tray_present = !present;
            tray_built(&shell, build, ok);
            assert_eq!(lock(&shell).tray_present, present, "build={} ok={}", build, ok);
        }
    }

    // T-F2: a window created hidden is shown unless the tray is the way back.
    #[test]
    fn settle_start_shows_a_hidden_window_unless_the_tray_is_the_way_back() {
        for bits in 0u8..16 {
            let (created, pref, present, answers) = (bits & 1 != 0, bits & 2 != 0, bits & 4 != 0, bits & 8 != 0);
            let shell = Mutex::new(Shell::new(if pref { ClosePref::Tray } else { ClosePref::Exit }));
            lock(&shell).tray_present = present;
            let fx = Fake::default();
            let asked = Cell::new(0);
            settle_start(Some(&shell), &fx, created, || {
                asked.set(asked.get() + 1);
                answers
            });
            let shows = created && !(pref && present && answers);
            assert_eq!(fx.calls(), if shows { vec!["show"] } else { vec![] }, "row {:04b}", bits);
            assert_eq!(asked.get(), usize::from(created && present), "row {:04b}: the icon is asked only for a tray", bits);
        }
        for created in [false, true] {
            let fx = Fake::default();
            settle_start(None, &fx, created, || panic!("there is no tray to ask"));
            assert_eq!(fx.calls(), if created { vec!["show"] } else { vec![] }, "no shell, created hidden {}", created);
        }
    }

    // T-F3: the settling step is the last statement of `setup`, outside the preference branch.
    #[test]
    fn setup_ends_by_settling_a_hidden_window() {
        let text = include_str!("desktop_shell.rs").replace("\r\n", "\n");
        let start = text.find("pub(crate) fn setup<").expect("setup");
        let body = &text[start..];
        let body = &body[..body.find("\n    }\n").expect("the end of setup")];
        assert_eq!(body.matches("settle_start(").count(), 1, "one call");
        let call = body.find("settle_start(").expect("the call");
        assert!(body.find("dispatch_tray(").expect("the tray build") < call);
        assert!(body.contains("\n        settle_start("), "the call is in the function body itself, outside every branch");
        assert!(!body[..call].contains("return"), "no path leaves setup before the call");
        assert!(body.ends_with("|| tray_icon_answers(app));"), "the call is the last statement and asks the icon");
    }

    #[test]
    fn quit_without_a_ready_page_exits_at_once() {
        let shell = Mutex::new(Shell::new(ClosePref::Exit));
        let fx = Fake::default();
        request_quit(&shell, &fx);
        assert_eq!(fx.calls(), vec!["hide", "exit"]);
    }

    #[test]
    fn quit_with_a_ready_page_waits_for_the_confirm() {
        let shell = ready_shell();
        let fx = Fake::default();
        request_quit(&shell, &fx);
        assert_eq!(fx.calls(), vec!["hide", "emit", "arm"], "no exit before the confirm");
        confirm_quit(&shell, &fx);
        assert_eq!(fx.count("exit"), 1);
    }

    #[test]
    fn a_second_quit_is_a_no_op() {
        let shell = ready_shell();
        let fx = Fake::default();
        request_quit(&shell, &fx);
        request_quit(&shell, &fx);
        assert_eq!(fx.count("hide"), 1);
        assert_eq!(fx.count("emit"), 1);
        assert_eq!(fx.count("arm"), 1, "the watchdog is armed once");
        assert_eq!(fx.count("exit"), 0);
    }

    #[test]
    fn a_confirm_outside_quitting_does_nothing() {
        let shell = ready_shell();
        let fx = Fake::default();
        confirm_quit(&shell, &fx);
        watchdog_expired(&shell, &fx);
        assert!(fx.calls().is_empty());
    }

    #[test]
    fn the_watchdog_exits_a_quit_the_page_never_confirmed() {
        let shell = ready_shell();
        let fx = Fake::default();
        request_quit(&shell, &fx);
        assert_eq!(fx.count("arm"), 1);
        watchdog_expired(&shell, &fx);
        assert_eq!(fx.count("exit"), 1);
    }

    #[test]
    fn page_ready_while_quitting_is_ignored_and_a_page_start_clears_ready() {
        let shell = Mutex::new(Shell::new(ClosePref::Exit));
        lock(&shell).page_ready();
        assert!(lock(&shell).page_ready);
        lock(&shell).page_started();
        assert!(!lock(&shell).page_ready, "a document commit clears ready");
        let fx = Fake::default();
        request_quit(&shell, &fx);
        lock(&shell).page_ready();
        assert!(!lock(&shell).page_ready, "ready is not taken while quitting");
    }

    #[test]
    fn a_page_start_before_quit_makes_quit_exit_at_once() {
        let shell = ready_shell();
        lock(&shell).page_started();
        let fx = Fake::default();
        request_quit(&shell, &fx);
        assert_eq!(fx.calls(), vec!["hide", "exit"]);
    }

    #[test]
    fn reveal_is_swallowed_while_quitting() {
        let shell = ready_shell();
        let fx = Fake::default();
        reveal_unless_quitting(&shell, &fx);
        assert_eq!(fx.count("reveal"), 1);
        request_quit(&shell, &fx);
        reveal_unless_quitting(&shell, &fx);
        assert_eq!(fx.count("reveal"), 1, "no reveal after Quit began");
    }

    #[test]
    fn a_close_while_quitting_does_not_end_the_process() {
        let shell = ready_shell();
        let fx = Fake::default();
        request_quit(&shell, &fx);
        handle_close(&shell, &fx);
        assert_eq!(fx.count("exit"), 0);
        assert_eq!(fx.count("hide"), 1);
    }

    #[test]
    fn handle_close_follows_the_decision() {
        let fx = Fake::default();
        let tray = {
            let mut shell = Shell::new(ClosePref::Tray);
            shell.tray_present = true;
            Mutex::new(shell)
        };
        handle_close(&tray, &fx);
        assert_eq!(fx.calls(), vec!["hide"], "close-to-tray hides and does not quit");
        assert!(!lock(&tray).quitting);
        let fx = Fake::default();
        let exit_mode = Mutex::new(Shell::new(ClosePref::Exit));
        handle_close(&exit_mode, &fx);
        assert!(lock(&exit_mode).quitting, "exit mode quits");
        assert_eq!(fx.calls(), vec!["hide", "exit"]);
    }

    #[test]
    fn a_second_launch_is_dropped_only_while_quitting() {
        assert_eq!(on_second_launch(false), SecondLaunch::QueueAndReveal);
        assert_eq!(on_second_launch(true), SecondLaunch::Drop);
    }

    // T-R5: the menu model.
    fn spec(modes: &[&str]) -> MenuSpec {
        MenuSpec {
            open: "O".into(),
            settings: "S".into(),
            home: "H".into(),
            quit: "Q".into(),
            modes: modes.iter().map(|id| ModeLabel { id: id.to_string(), label: id.to_uppercase() }).collect(),
            quick_chat: None,
        }
    }

    fn spec_q(modes: &[&str], quick_chat: Option<&str>) -> MenuSpec {
        MenuSpec { quick_chat: quick_chat.map(str::to_string), ..spec(modes) }
    }

    fn item(id: &str, label: &str) -> MenuEntry {
        MenuEntry::Item { id: id.to_string(), label: label.to_string() }
    }

    #[test]
    fn the_menu_without_navigation_is_quit_and_open_on_linux_only() {
        assert_eq!(menu_model(false, None, false), vec![item("quit", "Quit")]);
        assert_eq!(menu_model(true, None, false), vec![item("open", "Open"), MenuEntry::Separator, item("quit", "Quit")]);
        // A spec alone, with no ready document, offers no navigation and keeps the localized Quit.
        assert_eq!(menu_model(false, Some(&spec(&["rp", "hybrid"])), false), vec![item("quit", "Q")]);
    }

    #[test]
    fn navigation_items_follow_the_modes_offered() {
        let one = menu_model(false, Some(&spec(&["rp"])), true);
        assert_eq!(one, vec![item("settings", "S"), item("home:rp", "H"), MenuEntry::Separator, item("quit", "Q")]);
        let several = menu_model(false, Some(&spec(&["utility", "rp", "hybrid"])), true);
        assert_eq!(
            several,
            vec![
                item("settings", "S"),
                MenuEntry::Submenu {
                    label: "H".into(),
                    items: vec![("home:rp".into(), "RP".into()), ("home:hybrid".into(), "HYBRID".into()), ("home:utility".into(), "UTILITY".into())],
                },
                MenuEntry::Separator,
                item("quit", "Q"),
            ],
            "the order is canonical whatever order the page sent"
        );
        let none = menu_model(false, Some(&spec(&[])), true);
        assert_eq!(none, vec![item("settings", "S"), MenuEntry::Separator, item("quit", "Q")]);
    }

    #[test]
    fn unknown_modes_duplicates_and_bad_labels_are_dropped() {
        let mut s = spec(&["rp", "rp", "elsewhere", "home:rp"]);
        s.quit = "x".repeat(LABEL_LIMIT + 1);
        s.settings = "   ".into();
        let model = menu_model(false, Some(&s), true);
        assert_eq!(model, vec![item("settings", "Settings"), item("home:rp", "H"), MenuEntry::Separator, item("quit", "Quit")]);
    }

    #[test]
    fn menu_actions_name_only_ids_this_build_creates() {
        assert_eq!(menu_action("quit"), Some(MenuAction::Quit));
        assert_eq!(menu_action("open"), Some(MenuAction::Open));
        assert_eq!(menu_action("settings"), Some(MenuAction::Navigate("settings".into())));
        assert_eq!(menu_action("home:hybrid"), Some(MenuAction::Navigate("home:hybrid".into())));
        assert_eq!(menu_action("home:elsewhere"), None);
        assert_eq!(menu_action("home:"), None);
        assert_eq!(menu_action("Settings"), None);
    }

    #[test]
    fn the_menu_arrives_only_from_a_ready_page_and_a_page_load_ends_navigation() {
        let mut shell = Shell::new(ClosePref::Tray);
        assert!(!shell.set_menu(spec(&["rp"])), "a page that is not ready supplies nothing");
        assert!(shell.menu.is_none());
        shell.page_ready();
        assert!(shell.set_menu(spec(&["rp"])));
        assert_eq!(nav_targets(&shell.menu_entries(false)), vec!["settings", "home:rp"]);
        shell.page_started();
        assert!(nav_targets(&shell.menu_entries(false)).is_empty(), "a new document has no navigation items");
        assert_eq!(shell.menu_entries(false), vec![item("quit", "Q")], "the localized Quit stays");
        shell.quitting = true;
        shell.page_ready = true;
        assert!(!shell.set_menu(spec(&["rp"])), "no menu while quitting");
    }

    fn nav_shell(modes: &[&str]) -> Mutex<Shell> {
        let mut shell = Shell::new(ClosePref::Tray);
        shell.page_ready();
        assert!(shell.set_menu(spec(modes)));
        Mutex::new(shell)
    }

    #[test]
    fn a_navigating_item_reveals_then_emits_only_when_offered() {
        let shell = nav_shell(&["rp", "hybrid"]);
        let fx = Fake::default();
        navigate(&shell, &fx, "home:hybrid");
        assert_eq!(fx.calls(), vec!["reveal", "navigate"], "reveal first, so the page is visible when it moves");
        assert_eq!(*fx.navigated.borrow(), vec!["home:hybrid".to_string()]);
        navigate(&shell, &fx, "home:utility");
        navigate(&shell, &fx, "nonsense");
        assert_eq!(fx.count("navigate"), 1, "a mode the page did not offer is refused");
        lock(&shell).page_started();
        navigate(&shell, &fx, "settings");
        assert_eq!(fx.count("navigate"), 1, "a stale click after a page load does nothing");
    }

    #[test]
    fn navigation_is_swallowed_while_quitting() {
        let shell = nav_shell(&["rp"]);
        let fx = Fake::default();
        request_quit(&shell, &fx);
        navigate(&shell, &fx, "settings");
        assert_eq!(fx.count("reveal"), 0);
        assert_eq!(fx.count("navigate"), 0);
    }

    // T-Q1: the Quick chat item sits inside the navigation branch, after Home and before the separator.
    #[test]
    fn the_quick_chat_item_follows_home_inside_navigation() {
        let single = menu_model(false, Some(&spec_q(&["rp"], Some("QC"))), true);
        assert_eq!(
            single,
            vec![item("settings", "S"), item("home:rp", "H"), item("quickchat", "QC"), MenuEntry::Separator, item("quit", "Q")]
        );
        let several = menu_model(false, Some(&spec_q(&["rp", "hybrid"], Some("QC"))), true);
        assert_eq!(
            several,
            vec![
                item("settings", "S"),
                MenuEntry::Submenu { label: "H".into(), items: vec![("home:rp".into(), "RP".into()), ("home:hybrid".into(), "HYBRID".into())] },
                item("quickchat", "QC"),
                MenuEntry::Separator,
                item("quit", "Q"),
            ]
        );
        let no_modes = menu_model(false, Some(&spec_q(&[], Some("QC"))), true);
        assert_eq!(no_modes, vec![item("settings", "S"), item("quickchat", "QC"), MenuEntry::Separator, item("quit", "Q")]);
        let linux = menu_model(true, Some(&spec_q(&["rp"], Some("QC"))), true);
        assert_eq!(linux.first(), Some(&item("open", "O")), "Open stays first on Linux");
        assert_eq!(linux.iter().position(|entry| *entry == item("quickchat", "QC")), Some(3));
    }

    #[test]
    fn no_quick_chat_item_without_a_label_or_without_navigation() {
        let none = menu_model(false, Some(&spec_q(&["rp"], None)), true);
        assert_eq!(none, vec![item("settings", "S"), item("home:rp", "H"), MenuEntry::Separator, item("quit", "Q")]);
        let no_nav = menu_model(false, Some(&spec_q(&["rp"], Some("QC"))), false);
        assert_eq!(no_nav, vec![item("quit", "Q")], "a page without navigation offers no Quick chat");
        assert_eq!(menu_model(false, None, true).iter().any(|entry| matches!(entry, MenuEntry::Item { id, .. } if id == "quickchat")), false);
    }

    #[test]
    fn a_blank_or_oversize_quick_chat_label_reads_as_the_default() {
        for label in ["   ".to_string(), "x".repeat(LABEL_LIMIT + 1)] {
            let model = menu_model(false, Some(&spec_q(&["rp"], Some(&label))), true);
            assert!(model.contains(&item("quickchat", "Quick chat")), "label {:?}", label.len());
        }
    }

    // T-Q2
    #[test]
    fn the_quick_chat_id_has_its_own_action() {
        assert_eq!(menu_action("quickchat"), Some(MenuAction::QuickChat));
        assert_eq!(menu_action("QuickChat"), None);
        assert_eq!(menu_action("quickchat:"), None);
    }

    // T-Q3
    #[test]
    fn quick_chat_is_not_a_navigation_target() {
        let shell = nav_shell(&["rp", "hybrid"]);
        lock(&shell).set_menu(spec_q(&["rp", "hybrid"], Some("QC")));
        assert!(!nav_targets(&lock(&shell).menu_entries(false)).iter().any(|id| id == "quickchat"));
        let fx = Fake::default();
        navigate(&shell, &fx, "quickchat");
        assert!(fx.calls().is_empty(), "the navigate event never carries the quick chat id");
    }

    fn quick_chat_shell(label: Option<&str>) -> Mutex<Shell> {
        let mut shell = Shell::new(ClosePref::Tray);
        shell.page_ready();
        assert!(shell.set_menu(spec_q(&["rp", "hybrid"], label)));
        Mutex::new(shell)
    }

    // T-Q4
    #[test]
    fn quick_chat_runs_once_only_when_offered_now() {
        let shell = quick_chat_shell(Some("QC"));
        let fx = Fake::default();
        quick_chat(&shell, &fx);
        assert_eq!(fx.calls(), vec!["quick_chat"]);
        // A ready page whose menu carries no Quick chat item (Hybrid off): the item is not offered.
        let hybrid_off = quick_chat_shell(None);
        let fx = Fake::default();
        quick_chat(&hybrid_off, &fx);
        assert!(fx.calls().is_empty(), "a ready page with quick_chat None offers nothing");
        // Some, then a push with None: a stale click does nothing.
        let pushed = quick_chat_shell(Some("QC"));
        assert!(lock(&pushed).set_menu(spec_q(&["rp"], None)));
        quick_chat(&pushed, &fx);
        assert!(fx.calls().is_empty(), "a Hybrid-off push withdraws the item");
        // No spec at all.
        let fresh = Mutex::new(Shell::new(ClosePref::Tray));
        quick_chat(&fresh, &fx);
        assert!(fx.calls().is_empty());
        let started = quick_chat_shell(Some("QC"));
        lock(&started).page_started();
        quick_chat(&started, &fx);
        assert!(fx.calls().is_empty(), "a stale click after a page load does nothing");
        let quitting = quick_chat_shell(Some("QC"));
        request_quit(&quitting, &fx);
        let before = fx.calls().len();
        quick_chat(&quitting, &fx);
        assert_eq!(fx.calls().len(), before, "nothing while quitting");
        assert_eq!(fx.count("quick_chat"), 0);
    }

    // T-Q5: the page's push, in the key spelling `trayMenuSpec` produces.
    #[test]
    fn the_page_push_carries_quick_chat_under_its_camel_case_key() {
        let json = |tail: &str| format!(r#"{{"open":"O","settings":"S","home":"H","quit":"Q","modes":[{{"id":"rp","label":"R"}}]{}}}"#, tail);
        let some: MenuSpec = serde_json::from_str(&json(r#","quickChat":"X""#)).unwrap();
        assert_eq!(some.quick_chat.as_deref(), Some("X"));
        let null: MenuSpec = serde_json::from_str(&json(r#","quickChat":null"#)).unwrap();
        assert_eq!(null.quick_chat, None);
        let missing: MenuSpec = serde_json::from_str(&json("")).unwrap();
        assert_eq!(missing.quick_chat, None);
        let snake: MenuSpec = serde_json::from_str(&json(r#","quick_chat":"X""#)).unwrap();
        assert_eq!(snake.quick_chat, None, "only the camelCase key is read");
    }

    // T-Q6: one emit site, shared by the chord and the tray.
    #[test]
    fn the_quick_chat_event_has_one_emit_site_that_both_triggers_call() {
        let shortcut = include_str!("quick_chat_shortcut.rs");
        let shortcut = shortcut.split("#[cfg(all(test, desktop))]").next().unwrap();
        assert_eq!(shortcut.matches("emit(QUICK_CHAT_EVENT").count(), 1, "one emit site");
        let open_at = shortcut.rfind("fn open_quick_chat").expect("imp::open_quick_chat");
        let emit_at = shortcut.find("emit(QUICK_CHAT_EVENT").unwrap();
        assert!(emit_at > open_at, "the emit sits inside open_quick_chat");
        let chord_start = shortcut.find(".on_shortcut(").expect("the chord handler");
        let chord = &shortcut[chord_start..];
        let chord = &chord[..chord.find(".map_err").unwrap()];
        assert!(chord.contains("open_quick_chat(app)"), "the chord opens through the shared function");
        assert!(chord.contains("!crate::desktop_shell::is_quitting(app)"), "the chord keeps its quitting guard");
        assert!(!chord.contains("emit("), "the chord does not emit itself");
        let shell = include_str!("desktop_shell.rs");
        let shell = shell.split("#[cfg(test)]").next().unwrap();
        assert!(shell.contains("quick_chat_shortcut::open_quick_chat"));
        assert!(!shell.contains("QUICK_CHAT_EVENT"), "the tray never emits the event itself");
    }

    #[test]
    fn the_quit_bound_is_ten_seconds() {
        assert_eq!(QUIT_FLUSH_BOUND, Duration::from_secs(10));
    }

    /// A mock app with a `main` window, and the order in which the page-bound events left.
    #[cfg(desktop)]
    fn app_with_main_window() -> (tauri::App<tauri::test::MockRuntime>, std::sync::Arc<Mutex<Vec<String>>>) {
        use tauri::test::{mock_builder, mock_context, noop_assets};
        use tauri::Listener;
        let app = mock_builder().build(mock_context(noop_assets())).expect("the mock app builds");
        tauri::WebviewWindowBuilder::new(&app, "main", tauri::WebviewUrl::App("index.html".into()))
            .build()
            .expect("a mock window");
        let log = std::sync::Arc::new(Mutex::new(Vec::new()));
        for name in ["desktop-window-hidden", "risu-quick-chat"] {
            let log = log.clone();
            app.listen_any(name, move |event| log.lock().unwrap().push(format!("{} {}", name, event.payload())));
        }
        (app, log)
    }

    #[cfg(desktop)]
    #[test]
    fn hiding_and_showing_the_main_window_is_announced_to_the_page() {
        let (app, log) = app_with_main_window();
        let fx = super::imp::AppEffects(app.handle().clone());
        let take = || std::mem::take(&mut *log.lock().unwrap());
        fx.hide();
        assert_eq!(take(), vec!["desktop-window-hidden true"]);
        fx.show();
        assert_eq!(take(), vec!["desktop-window-hidden false"]);
        fx.reveal();
        assert_eq!(take(), vec!["desktop-window-hidden false"]);
        fx.open_quick_chat();
        let order = take();
        assert_eq!(order.len(), 2, "{:?}", order);
        assert_eq!(order[0], "desktop-window-hidden false");
        assert!(order[1].starts_with("risu-quick-chat"), "{:?}", order);
    }

    #[cfg(desktop)]
    #[test]
    fn the_page_is_told_only_after_the_window_call_succeeded() {
        use tauri::Manager;
        let (app, log) = app_with_main_window();
        let window = app.get_webview_window("main").expect("the mock window");
        let seen = log.clone();
        let done: Result<(), String> = super::imp::then_announce(&window, true, || {
            assert!(seen.lock().unwrap().is_empty(), "nothing is told before the call");
            Ok(())
        });
        assert_eq!(done, Ok(()));
        assert_eq!(std::mem::take(&mut *log.lock().unwrap()), vec!["desktop-window-hidden true"]);
        let failed = super::imp::then_announce(&window, false, || Err("refused"));
        assert_eq!(failed, Err("refused"));
        assert!(log.lock().unwrap().is_empty(), "a failed call tells the page nothing");
    }

    // Every hide and show of a window goes through the two announcing helpers.
    #[test]
    fn no_other_code_hides_or_shows_a_window() {
        let mut found = Vec::new();
        let mut pending = vec![Path::new(env!("CARGO_MANIFEST_DIR")).join("src")];
        while let Some(dir) = pending.pop() {
            for entry in std::fs::read_dir(dir).unwrap() {
                let path = entry.unwrap().path();
                if path.is_dir() {
                    pending.push(path);
                    continue;
                }
                let name = path.file_name().unwrap().to_string_lossy().into_owned();
                if !name.ends_with(".rs") || name.starts_with("tests") || name.ends_with("_tests.rs") {
                    continue;
                }
                let text = std::fs::read_to_string(&path).unwrap().replace("\r\n", "\n");
                for line in text[..text.find("\nmod tests {").unwrap_or(text.len())].lines() {
                    let line = line.trim();
                    if !line.starts_with("//") && [".hide()", ".show()", "::hide(", "::show("].iter().any(|call| line.contains(call)) {
                        found.push(format!("{}: {}", name, line));
                    }
                }
            }
        }
        found.sort();
        // The `fx` lines call `Effects`, and the reveal step calls `Revealable`, whose window implementation is a helper.
        let mut expected = vec![
            "desktop_shell.rs: CloseAction::Hide => fx.hide(),",
            "desktop_shell.rs: fx.hide();",
            "desktop_shell.rs: fx.hide();",
            "desktop_shell.rs: fx.show();",
            "desktop_shell.rs: then_announce(window, false, || window.show())",
            "desktop_shell.rs: then_announce(window, true, || window.hide())",
            "quick_chat_shortcut.rs: (\"show\", window.show()),",
        ];
        expected.sort();
        assert_eq!(found, expected);
    }
}
