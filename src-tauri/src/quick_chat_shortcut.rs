//! The opt-in Quick Chat global shortcut: one process-wide chord, registered only from here, that brings the
//! main window forward and then tells the page with a unit event. The page can ask for a chord through four
//! commands, but it can neither attach code to it nor read anything from a press: the handler is fixed and the
//! event carries no payload.
//!
//! The commands and `ShortcutError` exist on every target and answer `unavailable` off desktop. Everything that
//! names a plugin type lives in `imp`, which is built on desktop targets only (the crate is a desktop-only
//! dependency).

use serde::Serialize;
use tauri::{AppHandle, Runtime};

/// The unit event the page listens for after a chord press. The page's `QUICK_CHAT_EVENT` spells the same name.
#[cfg_attr(not(desktop), allow(dead_code))]
pub(crate) const QUICK_CHAT_EVENT: &str = "risu-quick-chat";

/// What a command reports. `refused` carries a machine-readable `reason`; the page owns the user-facing text.
#[cfg_attr(not(desktop), allow(dead_code))]
#[derive(Debug, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub(crate) enum ShortcutError {
    /// The text is not a parsable accelerator.
    Invalid { detail: String },
    /// A well-formed accelerator the validation rules refuse.
    Refused { reason: &'static str },
    /// The operating system or plugin refused the registration.
    Register { detail: String },
    /// The old chord could not be released.
    Unregister { detail: String },
    /// No plugin on this target, or its setup failed.
    Unavailable,
}

/// Registers `accelerator` and releases the previous chord. Returns the canonical text of the chord.
#[tauri::command]
pub(crate) fn quick_chat_shortcut_set<R: Runtime>(
    app: AppHandle<R>,
    accelerator: String,
) -> Result<String, ShortcutError> {
    #[cfg(desktop)]
    {
        imp::set(&app, &accelerator)
    }
    #[cfg(not(desktop))]
    {
        let _ = (app, accelerator);
        Err(ShortcutError::Unavailable)
    }
}

/// Releases the registered chord, if any.
#[tauri::command]
pub(crate) fn quick_chat_shortcut_clear<R: Runtime>(app: AppHandle<R>) -> Result<(), ShortcutError> {
    #[cfg(desktop)]
    {
        imp::clear(&app)
    }
    #[cfg(not(desktop))]
    {
        let _ = app;
        Err(ShortcutError::Unavailable)
    }
}

/// The canonical text of the registered chord, or None.
#[tauri::command]
pub(crate) fn quick_chat_shortcut_status() -> Option<String> {
    #[cfg(desktop)]
    {
        imp::status()
    }
    #[cfg(not(desktop))]
    {
        None
    }
}

/// Validates without registering. Returns the canonical text.
#[tauri::command]
pub(crate) fn quick_chat_shortcut_check(accelerator: String) -> Result<String, ShortcutError> {
    #[cfg(desktop)]
    {
        imp::check(&accelerator)
    }
    #[cfg(not(desktop))]
    {
        let _ = accelerator;
        Err(ShortcutError::Unavailable)
    }
}

/// Adds the plugin at runtime from the app setup, after the plugin store is no longer locked. A setup failure is
/// logged and leaves the commands answering `unavailable`; it never stops the app.
#[cfg_attr(not(desktop), allow(dead_code))]
pub(crate) fn install<R: Runtime>(app: &AppHandle<R>) {
    #[cfg(desktop)]
    imp::install(app);
    #[cfg(not(desktop))]
    let _ = app;
}

/// Brings the main window forward: restores it if minimized, shows it, focuses it. Never panics.
#[cfg_attr(not(desktop), allow(dead_code))]
pub(crate) fn reveal_main_window<R: Runtime>(app: &AppHandle<R>) {
    #[cfg(desktop)]
    imp::reveal_main_window(app);
    #[cfg(not(desktop))]
    let _ = app;
}

/// Opens quick chat: reveals the main window, then tells the page. The chord and the tray item both come through
/// here, so the order and the event cannot diverge. The caller decides whether Quit is running; this does not.
#[cfg_attr(not(desktop), allow(dead_code))]
pub(crate) fn open_quick_chat<R: Runtime>(app: &AppHandle<R>) {
    #[cfg(desktop)]
    imp::open_quick_chat(app);
    #[cfg(not(desktop))]
    let _ = app;
}

/// Releases the chord at exit, before a restart child is spawned. Never blocks and never panics, with or
/// without the plugin.
#[cfg_attr(not(desktop), allow(dead_code))]
pub(crate) fn release_shortcut_at_exit<R: Runtime>(app: &AppHandle<R>) {
    #[cfg(desktop)]
    imp::release_at_exit(app);
    #[cfg(not(desktop))]
    let _ = app;
}

#[cfg(desktop)]
mod imp {
    use std::str::FromStr;
    use std::sync::{Mutex, MutexGuard, TryLockError};

    use tauri::{AppHandle, Emitter, Manager, Runtime, WebviewWindow};
    use tauri_plugin_global_shortcut::{Code, GlobalShortcut, Modifiers, Shortcut, ShortcutState};

    use super::{ShortcutError, QUICK_CHAT_EVENT};

    /// An accelerator longer than this is refused before parsing.
    const MAX_ACCELERATOR_BYTES: usize = 64;

    /// The single chord this process holds.
    pub(super) struct Slot {
        pub(super) current: Option<Shortcut>,
    }

    static SLOT: Mutex<Slot> = Mutex::new(Slot { current: None });

    fn lock_slot() -> MutexGuard<'static, Slot> {
        SLOT.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    fn is_f_key(key: Code) -> bool {
        matches!(
            key,
            Code::F1
                | Code::F2
                | Code::F3
                | Code::F4
                | Code::F5
                | Code::F6
                | Code::F7
                | Code::F8
                | Code::F9
                | Code::F10
                | Code::F11
                | Code::F13
                | Code::F14
                | Code::F15
                | Code::F16
                | Code::F17
                | Code::F18
                | Code::F19
                | Code::F20
                | Code::F21
                | Code::F22
                | Code::F23
                | Code::F24
        )
    }

    /// F12 is left out on purpose: Win32 reserves it for debuggers.
    fn is_allowed_key(key: Code) -> bool {
        is_f_key(key)
            || matches!(
                key,
                Code::KeyA
                    | Code::KeyB
                    | Code::KeyC
                    | Code::KeyD
                    | Code::KeyE
                    | Code::KeyF
                    | Code::KeyG
                    | Code::KeyH
                    | Code::KeyI
                    | Code::KeyJ
                    | Code::KeyK
                    | Code::KeyL
                    | Code::KeyM
                    | Code::KeyN
                    | Code::KeyO
                    | Code::KeyP
                    | Code::KeyQ
                    | Code::KeyR
                    | Code::KeyS
                    | Code::KeyT
                    | Code::KeyU
                    | Code::KeyV
                    | Code::KeyW
                    | Code::KeyX
                    | Code::KeyY
                    | Code::KeyZ
                    | Code::Digit0
                    | Code::Digit1
                    | Code::Digit2
                    | Code::Digit3
                    | Code::Digit4
                    | Code::Digit5
                    | Code::Digit6
                    | Code::Digit7
                    | Code::Digit8
                    | Code::Digit9
                    | Code::Space
                    | Code::Backquote
                    | Code::Minus
                    | Code::Equal
                    | Code::BracketLeft
                    | Code::BracketRight
                    | Code::Backslash
                    | Code::Semicolon
                    | Code::Quote
                    | Code::Comma
                    | Code::Period
                    | Code::Slash
            )
    }

    fn refuse(reason: &'static str) -> ShortcutError {
        ShortcutError::Refused { reason }
    }

    /// Parses and validates, in this order, each rule with its own reason:
    /// no Super/Meta (`superKey`); the key is on the allowlist (`key`); Ctrl or Alt is held, Shift alone does
    /// not count (`needsCtrlOrAlt`); Ctrl+Alt together needs an F-key because Windows delivers AltGr as
    /// Ctrl+Alt (`altGr`); exactly one modifier needs an F-key (`needsSecondModifier`); Alt+F4 and Ctrl+F4
    /// exactly (`reserved`). RegisterHotKey matches modifiers exactly, so the reserved rule is an exact match
    /// and leaves Alt+Shift+F4 and Ctrl+Alt+F4 alone.
    pub(super) fn parse_accelerator(text: &str) -> Result<Shortcut, ShortcutError> {
        if text.len() > MAX_ACCELERATOR_BYTES {
            return Err(ShortcutError::Invalid {
                detail: "the accelerator is too long".to_string(),
            });
        }
        let shortcut = Shortcut::from_str(text).map_err(|e| ShortcutError::Invalid { detail: e.to_string() })?;
        let mods = shortcut.mods;
        let key = shortcut.key;
        if mods.intersects(Modifiers::SUPER | Modifiers::META) {
            return Err(refuse("superKey"));
        }
        if !is_allowed_key(key) {
            return Err(refuse("key"));
        }
        if !mods.intersects(Modifiers::CONTROL | Modifiers::ALT) {
            return Err(refuse("needsCtrlOrAlt"));
        }
        let f_key = is_f_key(key);
        if mods.contains(Modifiers::CONTROL | Modifiers::ALT) && !f_key {
            return Err(refuse("altGr"));
        }
        let held = [Modifiers::CONTROL, Modifiers::ALT, Modifiers::SHIFT]
            .iter()
            .filter(|m| mods.contains(**m))
            .count();
        if held == 1 && !f_key {
            return Err(refuse("needsSecondModifier"));
        }
        if key == Code::F4 && (mods == Modifiers::ALT || mods == Modifiers::CONTROL) {
            return Err(refuse("reserved"));
        }
        Ok(shortcut)
    }

    /// The fixed spelling the page stores: `Ctrl+Alt+Shift+<Code>`.
    pub(super) fn canonical(shortcut: &Shortcut) -> String {
        let mut text = String::new();
        for (flag, name) in [
            (Modifiers::CONTROL, "Ctrl"),
            (Modifiers::ALT, "Alt"),
            (Modifiers::SHIFT, "Shift"),
        ] {
            if shortcut.mods.contains(flag) {
                text.push_str(name);
                text.push('+');
            }
        }
        text.push_str(&shortcut.key.to_string());
        text
    }

    /// Only the press reveals: the release arrives on another thread and would repeat the reveal.
    pub(super) fn should_reveal(state: ShortcutState) -> bool {
        state == ShortcutState::Pressed
    }

    pub(super) trait Backend {
        fn register(&self, shortcut: &Shortcut) -> Result<(), String>;
        fn unregister(&self, shortcut: &Shortcut) -> Result<(), String>;
    }

    /// Registers the new chord, then drops the old one, so a refused chord leaves the old one in place. If the
    /// old chord cannot be released it is logged and stays registered with the OS until the process ends.
    pub(super) fn apply_set(slot: &mut Slot, backend: &impl Backend, new: Shortcut) -> Result<(), ShortcutError> {
        if let Some(current) = slot.current {
            if current.id() == new.id() {
                return Ok(());
            }
        }
        backend
            .register(&new)
            .map_err(|detail| ShortcutError::Register { detail })?;
        if let Some(old) = slot.current {
            if let Err(error) = backend.unregister(&old) {
                eprintln!("the previous quick chat shortcut was not released: {}", error);
            }
        }
        slot.current = Some(new);
        Ok(())
    }

    /// An empty slot is Ok without a backend call. A failed unregister keeps the slot.
    pub(super) fn apply_clear(slot: &mut Slot, backend: &impl Backend) -> Result<(), ShortcutError> {
        let Some(current) = slot.current else {
            return Ok(());
        };
        backend
            .unregister(&current)
            .map_err(|detail| ShortcutError::Unregister { detail })?;
        slot.current = None;
        Ok(())
    }

    /// Unregisters and empties the slot, ignoring errors.
    pub(super) fn release(slot: &mut Slot, backend: &impl Backend) {
        if let Some(current) = slot.current.take() {
            let _ = backend.unregister(&current);
        }
    }

    /// Validation first, then the backend is resolved, so a refused input makes no backend call and no plugin
    /// lookup.
    pub(super) fn set_via<B: Backend>(
        slot: &mut Slot,
        backend: impl FnOnce() -> Result<B, ShortcutError>,
        accelerator: &str,
    ) -> Result<String, ShortcutError> {
        let shortcut = parse_accelerator(accelerator)?;
        apply_set(slot, &backend()?, shortcut)?;
        Ok(canonical(&shortcut))
    }

    struct Adapter<'a, R: Runtime>(&'a GlobalShortcut<R>);

    impl<R: Runtime> Backend for Adapter<'_, R> {
        fn register(&self, shortcut: &Shortcut) -> Result<(), String> {
            self.0
                .on_shortcut(*shortcut, |app, _, event| {
                    // While Quit runs the window stays hidden until the process exits, so the chord does nothing.
                    if should_reveal(event.state) && !crate::desktop_shell::is_quitting(app) {
                        open_quick_chat(app);
                    }
                })
                .map_err(|e| e.to_string())
        }

        fn unregister(&self, shortcut: &Shortcut) -> Result<(), String> {
            self.0.unregister(*shortcut).map_err(|e| e.to_string())
        }
    }

    pub(super) fn set<R: Runtime>(app: &AppHandle<R>, accelerator: &str) -> Result<String, ShortcutError> {
        let resolve = || {
            app.try_state::<GlobalShortcut<R>>()
                .map(|plugin| Adapter(plugin.inner()))
                .ok_or(ShortcutError::Unavailable)
        };
        set_via(&mut lock_slot(), resolve, accelerator)
    }

    pub(super) fn clear<R: Runtime>(app: &AppHandle<R>) -> Result<(), ShortcutError> {
        let mut slot = lock_slot();
        if slot.current.is_none() {
            return Ok(());
        }
        let plugin = app
            .try_state::<GlobalShortcut<R>>()
            .ok_or(ShortcutError::Unavailable)?;
        apply_clear(&mut slot, &Adapter(plugin.inner()))
    }

    pub(super) fn status() -> Option<String> {
        lock_slot().current.as_ref().map(canonical)
    }

    pub(super) fn check(accelerator: &str) -> Result<String, ShortcutError> {
        parse_accelerator(accelerator).map(|shortcut| canonical(&shortcut))
    }

    pub(super) trait Revealable {
        fn unminimize(&self) -> Result<(), String>;
        fn show(&self) -> Result<(), String>;
        fn set_focus(&self) -> Result<(), String>;
    }

    impl<R: Runtime> Revealable for WebviewWindow<R> {
        fn unminimize(&self) -> Result<(), String> {
            WebviewWindow::unminimize(self).map_err(|e| e.to_string())
        }

        fn show(&self) -> Result<(), String> {
            crate::desktop_shell::show_main_window(self).map_err(|e| e.to_string())
        }

        fn set_focus(&self) -> Result<(), String> {
            WebviewWindow::set_focus(self).map_err(|e| e.to_string())
        }
    }

    /// Unminimize, show, focus, in that order. A failed step is logged and the next one still runs. The
    /// unminimize is diff-based in the windowing layer, so a maximized window stays maximized.
    pub(super) fn reveal(window: Option<&impl Revealable>) {
        let Some(window) = window else {
            return;
        };
        let steps = [
            ("unminimize", window.unminimize()),
            ("show", window.show()),
            ("focus", window.set_focus()),
        ];
        for (name, result) in steps {
            if let Err(error) = result {
                eprintln!("the main window could not {}: {}", name, error);
            }
        }
    }

    /// A chord press: reveal first, so the window is up before the page reacts, then notify once. The
    /// single-instance path calls `reveal_main_window` alone and never notifies.
    pub(super) fn on_press(window: Option<&impl Revealable>, notify: impl FnOnce()) {
        reveal(window);
        notify();
    }

    pub(super) fn reveal_main_window<R: Runtime>(app: &AppHandle<R>) {
        reveal(app.get_webview_window("main").as_ref());
    }

    /// The one place the page is told to open quick chat.
    pub(super) fn open_quick_chat<R: Runtime>(app: &AppHandle<R>) {
        on_press(app.get_webview_window("main").as_ref(), || {
            if let Err(error) = app.emit(QUICK_CHAT_EVENT, ()) {
                eprintln!("the quick chat event was not delivered: {}", error);
            }
        });
    }

    pub(super) fn install<R: Runtime>(app: &AppHandle<R>) {
        if let Err(error) = app.plugin(tauri_plugin_global_shortcut::Builder::<R>::new().build()) {
            eprintln!("the global shortcut plugin did not start: {}", error);
        }
    }

    /// Never blocks: a busy slot falls back to unregistering everything the plugin holds. The plugin is looked
    /// up with `try_state`, so an exit after a failed plugin setup cannot panic.
    pub(super) fn release_at_exit<R: Runtime>(app: &AppHandle<R>) {
        let plugin = app.try_state::<GlobalShortcut<R>>();
        let release_slot = |slot: &mut Slot| match &plugin {
            Some(plugin) => release(slot, &Adapter(plugin.inner())),
            None => slot.current = None,
        };
        match SLOT.try_lock() {
            Ok(mut slot) => release_slot(&mut slot),
            Err(TryLockError::Poisoned(poisoned)) => release_slot(&mut poisoned.into_inner()),
            Err(TryLockError::WouldBlock) => {
                if let Some(plugin) = &plugin {
                    let _ = plugin.unregister_all();
                }
            }
        }
    }
}

#[cfg(all(test, desktop))]
mod tests {
    use std::cell::{Cell, RefCell};
    use std::collections::HashSet;

    use tauri::test::{mock_builder, mock_context, noop_assets};
    use tauri::Manager;
    use tauri_plugin_global_shortcut::{ShortcutState, Shortcut};

    use super::imp::{
        apply_clear, apply_set, canonical, on_press, parse_accelerator, release, reveal, set_via, should_reveal,
        Backend, Revealable, Slot,
    };
    use super::*;

    /// Registered ids behave like RegisterHotKey: a duplicate id fails.
    #[derive(Default)]
    struct FakeBackend {
        held: RefCell<HashSet<u32>>,
        refuse: RefCell<HashSet<u32>>,
        fail_unregister: Cell<bool>,
        register_calls: Cell<u32>,
        unregister_calls: Cell<u32>,
    }

    impl Backend for FakeBackend {
        fn register(&self, shortcut: &Shortcut) -> Result<(), String> {
            self.register_calls.set(self.register_calls.get() + 1);
            if self.refuse.borrow().contains(&shortcut.id()) {
                return Err("held elsewhere".to_string());
            }
            if !self.held.borrow_mut().insert(shortcut.id()) {
                return Err("already registered".to_string());
            }
            Ok(())
        }

        fn unregister(&self, shortcut: &Shortcut) -> Result<(), String> {
            self.unregister_calls.set(self.unregister_calls.get() + 1);
            if self.fail_unregister.get() {
                return Err("cannot release".to_string());
            }
            self.held.borrow_mut().remove(&shortcut.id());
            Ok(())
        }
    }

    impl Backend for &FakeBackend {
        fn register(&self, shortcut: &Shortcut) -> Result<(), String> {
            FakeBackend::register(self, shortcut)
        }

        fn unregister(&self, shortcut: &Shortcut) -> Result<(), String> {
            FakeBackend::unregister(self, shortcut)
        }
    }

    impl FakeBackend {
        fn calls(&self) -> u32 {
            self.register_calls.get() + self.unregister_calls.get()
        }
    }

    fn parsed(text: &str) -> Shortcut {
        parse_accelerator(text).unwrap_or_else(|e| panic!("{} should be accepted: {:?}", text, e))
    }

    fn slot() -> Slot {
        Slot { current: None }
    }

    fn outcome(text: &str) -> String {
        match parse_accelerator(text) {
            Ok(_) => "ok".to_string(),
            Err(ShortcutError::Refused { reason }) => reason.to_string(),
            Err(ShortcutError::Invalid { .. }) => "invalid".to_string(),
            Err(other) => panic!("unexpected {:?} for {}", other, text),
        }
    }

    #[test]
    fn rt1_validation_table_gives_each_rule_its_exact_reason() {
        let repeated = format!("{}Space", "Ctrl+".repeat(40));
        assert!(repeated.len() > 128);
        let mut rows: Vec<(String, &str)> = vec![
            ("Ctrl+Shift+Space".into(), "ok"),
            ("control+shift+space".into(), "ok"),
            ("Ctrl+F9".into(), "ok"),
            ("Alt+Shift+Digit1".into(), "ok"),
            ("Ctrl+Alt+F9".into(), "ok"),
            ("Ctrl+Alt+Shift+F9".into(), "ok"),
            ("Shift+A".into(), "needsCtrlOrAlt"),
            ("F9".into(), "needsCtrlOrAlt"),
            ("Shift+F9".into(), "needsCtrlOrAlt"),
            ("Shift+F10".into(), "needsCtrlOrAlt"),
            ("Shift+Space".into(), "needsCtrlOrAlt"),
            ("Ctrl+Shift+Super+A".into(), "superKey"),
            ("Ctrl+Alt+KeyK".into(), "altGr"),
            ("Ctrl+Alt+Shift+KeyE".into(), "altGr"),
            ("Ctrl+A".into(), "needsSecondModifier"),
            ("Ctrl+Space".into(), "needsSecondModifier"),
            ("Alt+Space".into(), "needsSecondModifier"),
            ("Alt+F4".into(), "reserved"),
            ("Ctrl+F4".into(), "reserved"),
            ("Alt+Shift+F4".into(), "ok"),
            ("Ctrl+Alt+F4".into(), "ok"),
            ("Ctrl+Shift+F12".into(), "key"),
            ("Ctrl+Shift+Enter".into(), "key"),
            ("Ctrl+Shift+Escape".into(), "key"),
            ("Ctrl+Shift+Numpad1".into(), "key"),
            ("Ctrl+Shift+CapsLock".into(), "key"),
            ("".into(), "invalid"),
            ("Ctrl+".into(), "invalid"),
            ("Ctrl+Shift+Foo".into(), "invalid"),
            (repeated, "invalid"),
        ];
        // CmdOrCtrl is Control only off macOS; on macOS it is Super, which is refused.
        #[cfg(not(target_os = "macos"))]
        rows.push(("CmdOrCtrl+Shift+Space".into(), "ok"));
        for (text, expected) in rows {
            assert_eq!(outcome(&text), expected, "{}", text);
        }
    }

    #[test]
    fn rt2_canonical_spelling_round_trips_and_normalizes() {
        assert_eq!(canonical(&parsed("Ctrl+Shift+Space")), "Ctrl+Shift+Space");
        assert_eq!(canonical(&parsed("control+shift+space")), "Ctrl+Shift+Space");
        assert_eq!(canonical(&parsed("Shift+Alt+Ctrl+F9")), "Ctrl+Alt+Shift+F9");
        assert_eq!(canonical(&parsed("alt+shift+digit1")), "Alt+Shift+Digit1");
        for text in ["Ctrl+Shift+Space", "Ctrl+Alt+Shift+F24", "Alt+Shift+Backquote", "Ctrl+Shift+BracketLeft"] {
            let first = parsed(text);
            let again = parsed(&canonical(&first));
            assert_eq!(first.id(), again.id(), "{}", text);
            assert!(canonical(&first).len() <= 64);
        }
    }

    #[test]
    fn rt3_rebinding_swaps_the_registration_and_the_slot() {
        let backend = FakeBackend::default();
        let mut slot = slot();
        apply_set(&mut slot, &backend, parsed("Ctrl+Shift+Space")).unwrap();
        apply_set(&mut slot, &backend, parsed("Ctrl+Shift+KeyJ")).unwrap();
        let held: Vec<u32> = backend.held.borrow().iter().copied().collect();
        assert_eq!(held, vec![parsed("Ctrl+Shift+KeyJ").id()]);
        assert_eq!(slot.current.map(|s| s.id()), Some(parsed("Ctrl+Shift+KeyJ").id()));
    }

    #[test]
    fn rt4_a_refused_chord_keeps_the_old_registration_and_slot() {
        let backend = FakeBackend::default();
        let mut slot = slot();
        let a = parsed("Ctrl+Shift+Space");
        let b = parsed("Ctrl+Shift+KeyJ");
        apply_set(&mut slot, &backend, a).unwrap();
        backend.refuse.borrow_mut().insert(b.id());
        let result = apply_set(&mut slot, &backend, b);
        assert!(matches!(result, Err(ShortcutError::Register { .. })), "{:?}", result);
        let held: Vec<u32> = backend.held.borrow().iter().copied().collect();
        assert_eq!(held, vec![a.id()]);
        assert_eq!(slot.current.map(|s| s.id()), Some(a.id()));
    }

    #[test]
    fn rt5_setting_the_current_chord_again_makes_no_backend_call() {
        let backend = FakeBackend::default();
        let mut slot = slot();
        apply_set(&mut slot, &backend, parsed("Ctrl+Shift+Space")).unwrap();
        apply_set(&mut slot, &backend, parsed("Ctrl+Shift+Space")).unwrap();
        assert_eq!(backend.register_calls.get(), 1);
        assert_eq!(backend.unregister_calls.get(), 0);
    }

    #[test]
    fn rt6_a_refused_input_makes_no_backend_call_and_keeps_the_slot() {
        let backend = FakeBackend::default();
        let mut slot = slot();
        set_via(&mut slot, || Ok(&backend), "Ctrl+Shift+Space").unwrap();
        let before = backend.calls();
        for text in ["Shift+A", "Ctrl+Shift+Super+A", "Alt+F4", "", "Ctrl+Alt+KeyK"] {
            assert!(set_via(&mut slot, || Ok(&backend), text).is_err(), "{}", text);
        }
        assert_eq!(backend.calls(), before);
        assert_eq!(slot.current.map(|s| s.id()), Some(parsed("Ctrl+Shift+Space").id()));
    }

    #[test]
    fn rt7_clear_empties_the_slot_and_keeps_it_when_the_release_fails() {
        let backend = FakeBackend::default();
        let mut slot = slot();
        assert_eq!(apply_clear(&mut slot, &backend), Ok(()));
        assert_eq!(backend.calls(), 0);
        apply_set(&mut slot, &backend, parsed("Ctrl+Shift+Space")).unwrap();
        backend.fail_unregister.set(true);
        let result = apply_clear(&mut slot, &backend);
        assert!(matches!(result, Err(ShortcutError::Unregister { .. })), "{:?}", result);
        assert!(slot.current.is_some());
        backend.fail_unregister.set(false);
        assert_eq!(apply_clear(&mut slot, &backend), Ok(()));
        assert!(slot.current.is_none());
        assert!(backend.held.borrow().is_empty());
    }

    #[test]
    fn rt8_release_unregisters_and_empties_the_slot_ignoring_errors() {
        let backend = FakeBackend::default();
        let mut slot = slot();
        apply_set(&mut slot, &backend, parsed("Ctrl+Shift+Space")).unwrap();
        backend.fail_unregister.set(true);
        release(&mut slot, &backend);
        assert!(slot.current.is_none());
        assert_eq!(backend.unregister_calls.get(), 1);
        backend.fail_unregister.set(false);
        apply_set(&mut slot, &backend, parsed("Ctrl+Shift+KeyJ")).unwrap();
        release(&mut slot, &backend);
        assert!(backend.held.borrow().iter().all(|id| *id == parsed("Ctrl+Shift+Space").id()));
        assert!(slot.current.is_none());
    }

    #[test]
    fn rt9_only_the_press_reveals() {
        assert!(should_reveal(ShortcutState::Pressed));
        assert!(!should_reveal(ShortcutState::Released));
    }

    #[derive(Default)]
    struct FakeWindow {
        log: RefCell<Vec<&'static str>>,
        failing: Option<&'static str>,
    }

    impl FakeWindow {
        fn step(&self, name: &'static str) -> Result<(), String> {
            self.log.borrow_mut().push(name);
            if self.failing == Some(name) {
                Err(format!("{} failed", name))
            } else {
                Ok(())
            }
        }
    }

    impl Revealable for FakeWindow {
        fn unminimize(&self) -> Result<(), String> {
            self.step("unminimize")
        }

        fn show(&self) -> Result<(), String> {
            self.step("show")
        }

        fn set_focus(&self) -> Result<(), String> {
            self.step("focus")
        }
    }

    #[test]
    fn rt10_reveal_runs_every_step_in_order_and_tolerates_no_window() {
        let window = FakeWindow::default();
        reveal(Some(&window));
        assert_eq!(*window.log.borrow(), vec!["unminimize", "show", "focus"]);
        for failing in ["unminimize", "show", "focus"] {
            let window = FakeWindow { failing: Some(failing), ..FakeWindow::default() };
            reveal(Some(&window));
            assert_eq!(*window.log.borrow(), vec!["unminimize", "show", "focus"], "after {} failed", failing);
        }
        reveal(None::<&FakeWindow>);
    }

    #[test]
    fn rw11_a_press_reveals_then_notifies_once_and_a_missing_window_still_notifies() {
        let window = FakeWindow::default();
        on_press(Some(&window), || window.log.borrow_mut().push("notify"));
        assert_eq!(*window.log.borrow(), vec!["unminimize", "show", "focus", "notify"]);
        let notified = Cell::new(0);
        on_press(None::<&FakeWindow>, || notified.set(notified.get() + 1));
        assert_eq!(notified.get(), 1);
        assert_eq!(QUICK_CHAT_EVENT, "risu-quick-chat");
    }

    #[test]
    fn rt11_without_the_plugin_commands_answer_unavailable_and_never_panic() {
        let app = mock_builder().build(mock_context(noop_assets())).expect("the mock app builds");
        let handle = app.handle().clone();
        assert_eq!(
            quick_chat_shortcut_set(handle.clone(), "Ctrl+Shift+Space".to_string()),
            Err(ShortcutError::Unavailable)
        );
        assert!(matches!(
            quick_chat_shortcut_set(handle.clone(), "Shift+A".to_string()),
            Err(ShortcutError::Refused { reason: "needsCtrlOrAlt" })
        ));
        assert_eq!(quick_chat_shortcut_clear(handle.clone()), Ok(()));
        assert_eq!(quick_chat_shortcut_status(), None);
        assert_eq!(quick_chat_shortcut_check("Ctrl+Shift+Space".to_string()), Ok("Ctrl+Shift+Space".to_string()));
        // The exit path and the single-instance path look the plugin and the window up without panicking.
        release_shortcut_at_exit(&handle);
        reveal_main_window(&handle);
        assert!(handle.try_state::<tauri_plugin_global_shortcut::GlobalShortcut<tauri::test::MockRuntime>>().is_none());
    }

    #[test]
    fn rt12_install_adds_the_plugin_state_and_is_repeatable() {
        let app = mock_builder().build(mock_context(noop_assets())).expect("the mock app builds");
        let handle = app.handle().clone();
        // The plugin store accepts a repeat install, so a setup failure itself has no repository reproducer.
        install(&handle);
        install(&handle);
        assert!(handle.try_state::<tauri_plugin_global_shortcut::GlobalShortcut<tauri::test::MockRuntime>>().is_some());
        release_shortcut_at_exit(&handle);
    }
}
