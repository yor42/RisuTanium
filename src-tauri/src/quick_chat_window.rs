//! The Quick Chat compact window: two commands that shrink the main window to a small, centered chat size and
//! put it back. The page never passes geometry; every size and position is computed here from the window's own
//! state, so a page cannot place or resize the window.
//!
//! The commands and `WindowError` exist on every target and answer `unavailable` off desktop. The window logic
//! lives in `imp`, which is built on desktop targets only, behind a `CompactWindow` seam so tests drive a fake.

use serde::Serialize;
use tauri::{AppHandle, Runtime};

/// What a command reports. The page owns the user-facing text.
#[cfg_attr(not(desktop), allow(dead_code))]
#[derive(Debug, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub(crate) enum WindowError {
    /// There is no main window.
    NoWindow,
    /// The window state could not be read, so nothing was changed.
    Window { detail: String },
    /// No window management on this target.
    #[cfg_attr(desktop, allow(dead_code))]
    Unavailable,
}

/// Shrinks the main window to the compact size and focuses it. A repeat call only focuses.
#[tauri::command]
pub(crate) fn quick_chat_compact_enter<R: Runtime>(app: AppHandle<R>) -> Result<(), WindowError> {
    #[cfg(desktop)]
    {
        imp::enter_main(&app)
    }
    #[cfg(not(desktop))]
    {
        let _ = app;
        Err(WindowError::Unavailable)
    }
}

/// Restores the window the compact view replaced, then minimizes it when `minimize` is set. Without a prior
/// compact enter it changes nothing.
#[tauri::command]
pub(crate) fn quick_chat_compact_leave<R: Runtime>(app: AppHandle<R>, minimize: bool) -> Result<(), WindowError> {
    #[cfg(desktop)]
    {
        imp::leave_main(&app, minimize)
    }
    #[cfg(not(desktop))]
    {
        let _ = (app, minimize);
        Err(WindowError::Unavailable)
    }
}

#[cfg(desktop)]
mod imp {
    use std::sync::{Mutex, MutexGuard};

    use tauri::{AppHandle, Manager, PhysicalPosition, PhysicalSize, Runtime, WebviewWindow};

    use super::WindowError;

    /// The first compact view, in logical pixels of the inner (client) area.
    const FIRST_WIDTH: f64 = 420.0;
    const FIRST_HEIGHT: f64 = 640.0;

    /// A physical-pixel rectangle.
    #[derive(Clone, Copy, Debug, PartialEq)]
    pub(super) struct Rect {
        pub(super) x: i32,
        pub(super) y: i32,
        pub(super) w: u32,
        pub(super) h: u32,
    }

    impl Rect {
        fn contains(&self, x: i32, y: i32) -> bool {
            let (x, y) = (i64::from(x), i64::from(y));
            x >= i64::from(self.x)
                && y >= i64::from(self.y)
                && x < i64::from(self.x) + i64::from(self.w)
                && y < i64::from(self.y) + i64::from(self.h)
        }
    }

    #[derive(Clone, Copy, Debug, PartialEq)]
    pub(super) struct MonitorInfo {
        pub(super) bounds: Rect,
        pub(super) work: Rect,
        pub(super) scale: f64,
    }

    /// The window as the enter and leave steps need it. Every call may fail; a failure is a message.
    pub(super) trait CompactWindow {
        fn is_fullscreen(&self) -> Result<bool, String>;
        fn is_maximized(&self) -> Result<bool, String>;
        fn is_minimized(&self) -> Result<bool, String>;
        fn outer_position(&self) -> Result<(i32, i32), String>;
        fn inner_size(&self) -> Result<(u32, u32), String>;
        fn outer_size(&self) -> Result<(u32, u32), String>;
        fn current_monitor(&self) -> Result<Option<MonitorInfo>, String>;
        fn available_monitors(&self) -> Result<Vec<MonitorInfo>, String>;
        fn set_fullscreen(&self, fullscreen: bool) -> Result<(), String>;
        fn unmaximize(&self) -> Result<(), String>;
        fn maximize(&self) -> Result<(), String>;
        fn minimize(&self) -> Result<(), String>;
        fn unminimize(&self) -> Result<(), String>;
        /// The outer position, physical.
        fn set_position(&self, x: i32, y: i32) -> Result<(), String>;
        /// The inner size, physical.
        fn set_size(&self, w: u32, h: u32) -> Result<(), String>;
        fn set_focus(&self) -> Result<(), String>;
    }

    fn monitor_info(monitor: &tauri::Monitor) -> MonitorInfo {
        let position = monitor.position();
        let size = monitor.size();
        let work = monitor.work_area();
        MonitorInfo {
            bounds: Rect { x: position.x, y: position.y, w: size.width, h: size.height },
            work: Rect {
                x: work.position.x,
                y: work.position.y,
                w: work.size.width,
                h: work.size.height,
            },
            scale: monitor.scale_factor(),
        }
    }

    impl<R: Runtime> CompactWindow for WebviewWindow<R> {
        fn is_fullscreen(&self) -> Result<bool, String> {
            WebviewWindow::is_fullscreen(self).map_err(|e| e.to_string())
        }

        fn is_maximized(&self) -> Result<bool, String> {
            WebviewWindow::is_maximized(self).map_err(|e| e.to_string())
        }

        fn is_minimized(&self) -> Result<bool, String> {
            WebviewWindow::is_minimized(self).map_err(|e| e.to_string())
        }

        fn outer_position(&self) -> Result<(i32, i32), String> {
            WebviewWindow::outer_position(self)
                .map(|p| (p.x, p.y))
                .map_err(|e| e.to_string())
        }

        fn inner_size(&self) -> Result<(u32, u32), String> {
            WebviewWindow::inner_size(self)
                .map(|s| (s.width, s.height))
                .map_err(|e| e.to_string())
        }

        fn outer_size(&self) -> Result<(u32, u32), String> {
            WebviewWindow::outer_size(self)
                .map(|s| (s.width, s.height))
                .map_err(|e| e.to_string())
        }

        fn current_monitor(&self) -> Result<Option<MonitorInfo>, String> {
            WebviewWindow::current_monitor(self)
                .map(|m| m.as_ref().map(monitor_info))
                .map_err(|e| e.to_string())
        }

        fn available_monitors(&self) -> Result<Vec<MonitorInfo>, String> {
            WebviewWindow::available_monitors(self)
                .map(|list| list.iter().map(monitor_info).collect())
                .map_err(|e| e.to_string())
        }

        fn set_fullscreen(&self, fullscreen: bool) -> Result<(), String> {
            WebviewWindow::set_fullscreen(self, fullscreen).map_err(|e| e.to_string())
        }

        fn unmaximize(&self) -> Result<(), String> {
            WebviewWindow::unmaximize(self).map_err(|e| e.to_string())
        }

        fn maximize(&self) -> Result<(), String> {
            WebviewWindow::maximize(self).map_err(|e| e.to_string())
        }

        fn minimize(&self) -> Result<(), String> {
            WebviewWindow::minimize(self).map_err(|e| e.to_string())
        }

        fn unminimize(&self) -> Result<(), String> {
            WebviewWindow::unminimize(self).map_err(|e| e.to_string())
        }

        fn set_position(&self, x: i32, y: i32) -> Result<(), String> {
            WebviewWindow::set_position(self, PhysicalPosition::new(x, y)).map_err(|e| e.to_string())
        }

        fn set_size(&self, w: u32, h: u32) -> Result<(), String> {
            WebviewWindow::set_size(self, PhysicalSize::new(w, h)).map_err(|e| e.to_string())
        }

        fn set_focus(&self) -> Result<(), String> {
            WebviewWindow::set_focus(self).map_err(|e| e.to_string())
        }
    }

    /// What the window looked like before compact: restored on leave.
    #[derive(Clone, Copy, Debug, PartialEq)]
    pub(super) struct Prior {
        pub(super) pos: (i32, i32),
        pub(super) inner: (u32, u32),
        pub(super) frame: (u32, u32),
        pub(super) maximized: bool,
        pub(super) fullscreen: bool,
    }

    /// Where the user last left the compact window: the outer position in physical pixels and the inner size
    /// in logical pixels, so a later scale change keeps the size.
    #[derive(Clone, Copy, Debug, PartialEq)]
    pub(super) struct LastCompact {
        pub(super) pos: (i32, i32),
        pub(super) logical: (f64, f64),
    }

    #[derive(Default)]
    pub(super) struct State {
        pub(super) prior: Option<Prior>,
        pub(super) last: Option<LastCompact>,
    }

    static COMPACT: Mutex<State> = Mutex::new(State { prior: None, last: None });

    fn lock_state() -> MutexGuard<'static, State> {
        COMPACT.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    /// Fits an inner size and an outer position into `work`. `frame` is outer minus inner, so the frame counts
    /// toward the fit: `set_size` sets the inner size while `set_position` sets the outer corner.
    pub(super) fn clamp(pos: (i32, i32), inner: (u32, u32), frame: (u32, u32), work: Rect) -> ((i32, i32), (u32, u32)) {
        let width = inner.0.min(work.w.saturating_sub(frame.0).max(1));
        let height = inner.1.min(work.h.saturating_sub(frame.1).max(1));
        let outer_w = i64::from(width) + i64::from(frame.0);
        let outer_h = i64::from(height) + i64::from(frame.1);
        let max_x = (i64::from(work.x) + i64::from(work.w) - outer_w).max(i64::from(work.x));
        let max_y = (i64::from(work.y) + i64::from(work.h) - outer_h).max(i64::from(work.y));
        let x = i64::from(pos.0).clamp(i64::from(work.x), max_x);
        let y = i64::from(pos.1).clamp(i64::from(work.y), max_y);
        ((x as i32, y as i32), (width, height))
    }

    /// The outer position that centers an inner size plus frame in `work`.
    pub(super) fn center(inner: (u32, u32), frame: (u32, u32), work: Rect) -> (i32, i32) {
        let outer_w = i64::from(inner.0) + i64::from(frame.0);
        let outer_h = i64::from(inner.1) + i64::from(frame.1);
        let x = i64::from(work.x) + (i64::from(work.w) - outer_w) / 2;
        let y = i64::from(work.y) + (i64::from(work.h) - outer_h) / 2;
        (x as i32, y as i32)
    }

    /// The monitor whose bounds hold the point.
    pub(super) fn monitor_containing(point: (i32, i32), monitors: &[MonitorInfo]) -> Option<MonitorInfo> {
        monitors.iter().copied().find(|m| m.bounds.contains(point.0, point.1))
    }

    fn logical_to_physical(logical: f64, scale: f64) -> u32 {
        (logical * scale).round().max(1.0) as u32
    }

    /// A failed step is logged and the next one still runs.
    fn step<T>(name: &str, result: Result<T, String>) -> Option<T> {
        match result {
            Ok(value) => Some(value),
            Err(error) => {
                eprintln!("the quick chat window could not {}: {}", name, error);
                None
            }
        }
    }

    fn detail(name: &str, error: String) -> WindowError {
        WindowError::Window { detail: format!("{}: {}", name, error) }
    }

    /// The monitor the window is on, or the first one.
    fn current_or_first(window: &impl CompactWindow) -> Option<MonitorInfo> {
        if let Some(Some(current)) = step("read the monitor", window.current_monitor()) {
            return Some(current);
        }
        step("list monitors", window.available_monitors()).and_then(|list| list.first().copied())
    }

    pub(super) fn enter(window: &impl CompactWindow, state: &mut State) -> Result<(), WindowError> {
        if state.prior.is_some() {
            step("focus", window.set_focus());
            return Ok(());
        }
        if window.is_minimized().unwrap_or(false) {
            step("unminimize", window.unminimize());
        }
        // Fullscreen is left before unmaximize so the remaining steps start from a plain window; the order is a
        // choice that holds whether or not a platform keeps reporting the maximized state under fullscreen.
        let fullscreen = window.is_fullscreen().unwrap_or(false);
        if fullscreen {
            step("leave fullscreen", window.set_fullscreen(false));
        }
        let maximized = window.is_maximized().unwrap_or(false);
        if maximized {
            step("unmaximize", window.unmaximize());
        }
        let geometry = (|| -> Result<_, WindowError> {
            let pos = window.outer_position().map_err(|e| detail("read the position", e))?;
            let inner = window.inner_size().map_err(|e| detail("read the size", e))?;
            let outer = window.outer_size().map_err(|e| detail("read the outer size", e))?;
            Ok((pos, inner, outer))
        })();
        let (pos, inner, outer) = match geometry {
            Ok(value) => value,
            Err(error) => {
                if maximized {
                    step("maximize", window.maximize());
                }
                if fullscreen {
                    step("fullscreen", window.set_fullscreen(true));
                }
                return Err(error);
            }
        };
        let frame = (outer.0.saturating_sub(inner.0), outer.1.saturating_sub(inner.1));
        let monitors = step("list monitors", window.available_monitors()).unwrap_or_default();
        let current = current_or_first(window);
        let remembered = state.last.and_then(|last| {
            let monitor = monitor_containing(last.pos, &monitors).or(current)?;
            let size = (
                logical_to_physical(last.logical.0, monitor.scale),
                logical_to_physical(last.logical.1, monitor.scale),
            );
            Some((last.pos, size, monitor.work))
        });
        let (target_pos, target_size) = match remembered {
            Some((pos, size, work)) => clamp(pos, size, frame, work),
            None => match current {
                Some(monitor) => {
                    let size = (
                        logical_to_physical(FIRST_WIDTH, monitor.scale),
                        logical_to_physical(FIRST_HEIGHT, monitor.scale),
                    );
                    let size = clamp((0, 0), size, frame, monitor.work).1;
                    (clamp(center(size, frame, monitor.work), size, frame, monitor.work).0, size)
                }
                None => (pos, (FIRST_WIDTH as u32, FIRST_HEIGHT as u32)),
            },
        };
        step("position", window.set_position(target_pos.0, target_pos.1));
        step("resize", window.set_size(target_size.0, target_size.1));
        step("focus", window.set_focus());
        state.prior = Some(Prior { pos, inner, frame, maximized, fullscreen });
        Ok(())
    }

    pub(super) fn leave(window: &impl CompactWindow, state: &mut State, minimize: bool) -> Result<(), WindowError> {
        let Some(prior) = state.prior else {
            return Ok(());
        };
        let minimized = window.is_minimized().unwrap_or(false);
        let maximized = window.is_maximized().unwrap_or(false);
        let fullscreen = window.is_fullscreen().unwrap_or(false);
        // Only a window sitting at its compact bounds says where the user left it.
        if !minimized && !maximized && !fullscreen {
            let pos = step("read the position", window.outer_position());
            let inner = step("read the size", window.inner_size());
            let scale = current_or_first(window).map(|m| m.scale);
            if let (Some(pos), Some(inner), Some(scale)) = (pos, inner, scale) {
                if scale > 0.0 {
                    state.last = Some(LastCompact {
                        pos,
                        logical: (f64::from(inner.0) / scale, f64::from(inner.1) / scale),
                    });
                }
            }
        }
        if minimized {
            step("unminimize", window.unminimize());
        }
        if fullscreen {
            step("leave fullscreen", window.set_fullscreen(false));
        }
        if maximized {
            step("unmaximize", window.unmaximize());
        }
        let monitors = step("list monitors", window.available_monitors()).unwrap_or_default();
        let center_point = (
            prior.pos.0.saturating_add((prior.inner.0 / 2) as i32),
            prior.pos.1.saturating_add((prior.inner.1 / 2) as i32),
        );
        let work = monitor_containing(center_point, &monitors)
            .or_else(|| current_or_first(window))
            .map(|m| m.work);
        let (pos, size) = match work {
            Some(work) => clamp(prior.pos, prior.inner, prior.frame, work),
            None => (prior.pos, prior.inner),
        };
        step("position", window.set_position(pos.0, pos.1));
        step("resize", window.set_size(size.0, size.1));
        if prior.maximized {
            step("maximize", window.maximize());
        }
        if prior.fullscreen {
            step("fullscreen", window.set_fullscreen(true));
        }
        if minimize {
            step("minimize", window.minimize());
        }
        state.prior = None;
        Ok(())
    }

    pub(super) fn enter_main<R: Runtime>(app: &AppHandle<R>) -> Result<(), WindowError> {
        let window = app.get_webview_window("main").ok_or(WindowError::NoWindow)?;
        enter(&window, &mut lock_state())
    }

    pub(super) fn leave_main<R: Runtime>(app: &AppHandle<R>, minimize: bool) -> Result<(), WindowError> {
        let window = app.get_webview_window("main").ok_or(WindowError::NoWindow)?;
        leave(&window, &mut lock_state(), minimize)
    }
}

#[cfg(all(test, desktop))]
mod tests {
    use std::cell::{Cell, RefCell};

    use tauri::test::{mock_builder, mock_context, noop_assets};

    use super::imp::{
        center, clamp, enter, leave, monitor_containing, CompactWindow, LastCompact, MonitorInfo, Rect, State,
    };
    use super::*;

    fn rect(x: i32, y: i32, w: u32, h: u32) -> Rect {
        Rect { x, y, w, h }
    }

    fn monitor(x: i32, work_y: i32, w: u32, h: u32, work_h: u32, scale: f64) -> MonitorInfo {
        MonitorInfo { bounds: rect(x, 0, w, h), work: rect(x, work_y, w, work_h), scale }
    }

    /// A 1920x1080 monitor with a 40 px taskbar at the bottom.
    fn primary() -> MonitorInfo {
        monitor(0, 0, 1920, 1080, 1040, 1.0)
    }

    struct Fake {
        log: RefCell<Vec<String>>,
        fullscreen: Cell<bool>,
        maximized: Cell<bool>,
        minimized: Cell<bool>,
        pos: Cell<(i32, i32)>,
        inner: Cell<(u32, u32)>,
        frame: (u32, u32),
        current: Option<MonitorInfo>,
        monitors: RefCell<Vec<MonitorInfo>>,
        failing: Option<&'static str>,
        /// A getter that fails: `outer_position`, `inner_size` or `outer_size`.
        failing_get: Option<&'static str>,
        /// A restore after unmaximize lands here, like a window that remembers its normal bounds.
        restored: ((i32, i32), (u32, u32)),
    }

    impl Fake {
        fn new() -> Fake {
            Fake {
                log: RefCell::new(Vec::new()),
                fullscreen: Cell::new(false),
                maximized: Cell::new(true),
                minimized: Cell::new(false),
                pos: Cell::new((-8, -8)),
                inner: Cell::new((1920, 1000)),
                frame: (16, 39),
                current: Some(primary()),
                monitors: RefCell::new(vec![primary()]),
                failing: None,
                failing_get: None,
                restored: ((300, 200), (1200, 700)),
            }
        }

        fn calls(&self) -> Vec<String> {
            self.log.borrow().clone()
        }

        fn run(&self, name: &str, text: String) -> Result<(), String> {
            self.log.borrow_mut().push(text);
            if self.failing == Some(name) {
                Err(format!("{} failed", name))
            } else {
                Ok(())
            }
        }
    }

    impl CompactWindow for Fake {
        fn is_fullscreen(&self) -> Result<bool, String> {
            Ok(self.fullscreen.get())
        }

        /// Models a platform that hides the maximized state while fullscreen is on.
        fn is_maximized(&self) -> Result<bool, String> {
            Ok(self.maximized.get() && !self.fullscreen.get())
        }

        fn is_minimized(&self) -> Result<bool, String> {
            Ok(self.minimized.get())
        }

        fn outer_position(&self) -> Result<(i32, i32), String> {
            if self.failing_get == Some("outer_position") {
                return Err("outer_position failed".to_string());
            }
            Ok(self.pos.get())
        }

        fn inner_size(&self) -> Result<(u32, u32), String> {
            if self.failing_get == Some("inner_size") {
                return Err("inner_size failed".to_string());
            }
            Ok(self.inner.get())
        }

        fn outer_size(&self) -> Result<(u32, u32), String> {
            if self.failing_get == Some("outer_size") {
                return Err("outer_size failed".to_string());
            }
            let inner = self.inner.get();
            Ok((inner.0 + self.frame.0, inner.1 + self.frame.1))
        }

        fn current_monitor(&self) -> Result<Option<MonitorInfo>, String> {
            Ok(self.current)
        }

        fn available_monitors(&self) -> Result<Vec<MonitorInfo>, String> {
            Ok(self.monitors.borrow().clone())
        }

        fn set_fullscreen(&self, fullscreen: bool) -> Result<(), String> {
            let result = self.run("set_fullscreen", format!("set_fullscreen({})", fullscreen));
            self.fullscreen.set(fullscreen);
            result
        }

        fn unmaximize(&self) -> Result<(), String> {
            let result = self.run("unmaximize", "unmaximize".to_string());
            self.maximized.set(false);
            self.pos.set(self.restored.0);
            self.inner.set(self.restored.1);
            result
        }

        fn maximize(&self) -> Result<(), String> {
            let result = self.run("maximize", "maximize".to_string());
            self.maximized.set(true);
            result
        }

        fn minimize(&self) -> Result<(), String> {
            let result = self.run("minimize", "minimize".to_string());
            self.minimized.set(true);
            result
        }

        fn unminimize(&self) -> Result<(), String> {
            let result = self.run("unminimize", "unminimize".to_string());
            self.minimized.set(false);
            result
        }

        fn set_position(&self, x: i32, y: i32) -> Result<(), String> {
            let result = self.run("set_position", format!("set_position({},{})", x, y));
            self.pos.set((x, y));
            result
        }

        fn set_size(&self, w: u32, h: u32) -> Result<(), String> {
            let result = self.run("set_size", format!("set_size({},{})", w, h));
            self.inner.set((w, h));
            result
        }

        fn set_focus(&self) -> Result<(), String> {
            self.run("set_focus", "set_focus".to_string())
        }
    }

    #[test]
    fn rw1_clamp_counts_the_frame_and_keeps_the_window_in_the_work_area() {
        let work = rect(0, 0, 1920, 1040);
        let frame = (16, 39);
        // Fits: untouched.
        assert_eq!(clamp((100, 100), (420, 640), frame, work), ((100, 100), (420, 640)));
        // The outer extent, not the inner one, decides the right and bottom edges.
        assert_eq!(clamp((1900, 1000), (420, 640), frame, work), ((1920 - 436, 1040 - 679), (420, 640)));
        // Oversize shrinks to the work area minus the frame.
        assert_eq!(clamp((0, 0), (3000, 2000), frame, work), ((0, 0), (1920 - 16, 1040 - 39)));
        // Off the top-left edge moves in.
        assert_eq!(clamp((-500, -300), (420, 640), frame, work).0, (0, 0));
        // A second monitor on the left has negative coordinates.
        let left = rect(-1920, 0, 1920, 1080);
        assert_eq!(clamp((-2500, 50), (420, 640), frame, left).0, (-1920, 50));
        assert_eq!(clamp((-100, 50), (420, 640), frame, left).0, (-436, 50));
    }

    #[test]
    fn rw2_first_compact_is_420x640_logical_and_centered_in_the_work_area() {
        for (scale, expected) in [(1.0, (420, 640)), (1.5, (630, 960))] {
            let mut offset = primary();
            offset.work = rect(0, 40, 1920, 1000);
            offset.scale = scale;
            let mut window = Fake::new();
            window.current = Some(offset);
            *window.monitors.borrow_mut() = vec![offset];
            let mut state = State::default();
            enter(&window, &mut state).unwrap();
            assert_eq!(window.inner.get(), expected, "scale {}", scale);
            let (x, y) = window.pos.get();
            let outer = (i64::from(expected.0) + 16, i64::from(expected.1) + 39);
            assert_eq!(i64::from(x), (1920 - outer.0) / 2, "scale {}", scale);
            assert_eq!(i64::from(y), 40 + (1000 - outer.1) / 2, "scale {}", scale);
        }
        assert_eq!(center((420, 640), (16, 39), rect(0, 40, 1920, 1000)), (742, 200));
    }

    #[test]
    fn rw3_enter_from_maximized_unmaximizes_before_reading_then_sizes_and_focuses() {
        let window = Fake::new();
        let mut state = State::default();
        enter(&window, &mut state).unwrap();
        let calls = window.calls();
        assert_eq!(calls.first().map(String::as_str), Some("unmaximize"));
        assert_eq!(calls.last().map(String::as_str), Some("set_focus"));
        let position = calls.iter().position(|c| c.starts_with("set_position")).unwrap();
        let size = calls.iter().position(|c| c.starts_with("set_size")).unwrap();
        assert!(position < size);
        let prior = state.prior.unwrap();
        assert_eq!(prior.pos, (300, 200));
        assert_eq!(prior.inner, (1200, 700));
        assert!(prior.maximized);
    }

    #[test]
    fn rw4_enter_from_fullscreen_over_maximized_and_leave_restores_both_in_order() {
        let window = Fake::new();
        window.fullscreen.set(true);
        let mut state = State::default();
        enter(&window, &mut state).unwrap();
        let calls = window.calls();
        assert_eq!(&calls[..2], ["set_fullscreen(false)", "unmaximize"]);
        let prior = state.prior.unwrap();
        assert!(prior.fullscreen && prior.maximized);
        window.log.borrow_mut().clear();
        leave(&window, &mut state, true).unwrap();
        let calls = window.calls();
        let maximize = calls.iter().position(|c| c == "maximize").unwrap();
        let fullscreen = calls.iter().position(|c| c == "set_fullscreen(true)").unwrap();
        let minimize = calls.iter().position(|c| c == "minimize").unwrap();
        assert!(maximize < fullscreen && fullscreen < minimize, "{:?}", calls);
        assert!(window.fullscreen.get() && window.maximized.get());
    }

    #[test]
    fn rw5_a_repeat_enter_only_focuses_and_keeps_the_prior() {
        let window = Fake::new();
        let mut state = State::default();
        enter(&window, &mut state).unwrap();
        let prior = state.prior;
        window.log.borrow_mut().clear();
        enter(&window, &mut state).unwrap();
        assert_eq!(window.calls(), vec!["set_focus"]);
        assert_eq!(state.prior, prior);
    }

    #[test]
    fn rw6_leave_records_last_restores_maximizes_then_minimizes_and_clears() {
        let window = Fake::new();
        let mut state = State::default();
        enter(&window, &mut state).unwrap();
        // The user nudged the compact window.
        window.pos.set((500, 120));
        window.inner.set((480, 700));
        window.log.borrow_mut().clear();
        leave(&window, &mut state, true).unwrap();
        assert_eq!(state.last, Some(LastCompact { pos: (500, 120), logical: (480.0, 700.0) }));
        assert!(state.prior.is_none());
        let calls = window.calls();
        assert_eq!(calls, vec!["set_position(300,200)", "set_size(1200,700)", "maximize", "minimize"]);
    }

    #[test]
    fn rw7_leave_while_user_maximized_unmaximizes_first_and_keeps_the_last_bounds() {
        let window = Fake::new();
        let mut state = State::default();
        enter(&window, &mut state).unwrap();
        let before = LastCompact { pos: (10, 10), logical: (420.0, 640.0) };
        state.last = Some(before);
        window.maximized.set(true);
        window.pos.set((-8, -8));
        window.inner.set((1920, 1000));
        window.log.borrow_mut().clear();
        leave(&window, &mut state, true).unwrap();
        assert_eq!(window.calls().first().map(String::as_str), Some("unmaximize"));
        assert_eq!(state.last, Some(before));
    }

    #[test]
    fn rw8_leave_without_enter_makes_no_call() {
        let window = Fake::new();
        let mut state = State::default();
        leave(&window, &mut state, true).unwrap();
        assert!(window.calls().is_empty());
    }

    #[test]
    fn rw9_a_second_enter_uses_the_last_bounds_clamped_and_falls_back_when_the_monitor_is_gone() {
        let left = monitor(-1920, 0, 1920, 1080, 1040, 1.0);
        let window = Fake::new();
        *window.monitors.borrow_mut() = vec![left, primary()];
        let mut state = State::default();
        state.last = Some(LastCompact { pos: (-1700, 100), logical: (500.0, 600.0) });
        enter(&window, &mut state).unwrap();
        assert_eq!(window.pos.get(), (-1700, 100));
        assert_eq!(window.inner.get(), (500, 600));
        // Off the right edge of the monitor it was on: moved back in, frame counted.
        let window = Fake::new();
        let mut state = State::default();
        state.last = Some(LastCompact { pos: (1900, 1000), logical: (500.0, 600.0) });
        enter(&window, &mut state).unwrap();
        assert_eq!(window.pos.get(), (1920 - 516, 1040 - 639));
        // The monitor it was on is gone: the current monitor decides.
        let window = Fake::new();
        let mut state = State::default();
        state.last = Some(LastCompact { pos: (-1700, 100), logical: (500.0, 600.0) });
        enter(&window, &mut state).unwrap();
        let (x, y) = window.pos.get();
        assert!((0..=1920 - 516).contains(&x) && (0..=1040 - 639).contains(&y), "{:?}", (x, y));
        assert_eq!(window.inner.get(), (500, 600));
        assert_eq!(monitor_containing((-1700, 100), &[primary()]), None);
    }

    #[test]
    fn rw10_a_failed_step_does_not_stop_the_rest() {
        for failing in ["unmaximize", "set_position", "set_size", "set_focus"] {
            let mut window = Fake::new();
            window.failing = Some(failing);
            let mut state = State::default();
            enter(&window, &mut state).unwrap();
            let calls = window.calls();
            assert!(calls.iter().any(|c| c.starts_with("set_size")), "after {} failed: {:?}", failing, calls);
            assert_eq!(calls.last().map(String::as_str), Some("set_focus"), "after {} failed", failing);
            assert!(state.prior.is_some(), "after {} failed", failing);
        }
        for failing in ["set_position", "set_size", "maximize", "minimize"] {
            let mut window = Fake::new();
            let mut state = State::default();
            enter(&window, &mut state).unwrap();
            window.failing = Some(failing);
            leave(&window, &mut state, true).unwrap();
            assert_eq!(window.calls().last().map(String::as_str), Some("minimize"), "after {} failed", failing);
            assert!(state.prior.is_none(), "after {} failed", failing);
        }
    }

    #[test]
    fn rw13_leave_from_minimized_unminimizes_first_and_does_not_record_the_minimized_bounds() {
        let window = Fake::new();
        let mut state = State::default();
        enter(&window, &mut state).unwrap();
        let before = LastCompact { pos: (10, 10), logical: (420.0, 640.0) };
        state.last = Some(before);
        // A minimized Win32 window reports a parked position and a tiny client size.
        window.minimized.set(true);
        window.pos.set((-32000, -32000));
        window.inner.set((160, 28));
        window.log.borrow_mut().clear();
        leave(&window, &mut state, false).unwrap();
        let calls = window.calls();
        assert_eq!(calls.first().map(String::as_str), Some("unminimize"), "{:?}", calls);
        assert!(!window.minimized.get());
        assert_eq!(state.last, Some(before));
        assert!(state.prior.is_none());
    }

    #[test]
    fn rw14_leave_from_user_fullscreen_leaves_fullscreen_before_restoring() {
        let window = Fake::new();
        let mut state = State::default();
        enter(&window, &mut state).unwrap();
        let before = LastCompact { pos: (10, 10), logical: (420.0, 640.0) };
        state.last = Some(before);
        window.fullscreen.set(true);
        window.log.borrow_mut().clear();
        leave(&window, &mut state, false).unwrap();
        let calls = window.calls();
        assert_eq!(calls.first().map(String::as_str), Some("set_fullscreen(false)"), "{:?}", calls);
        assert!(!window.fullscreen.get());
        assert!(window.maximized.get());
        assert_eq!(state.last, Some(before));
    }

    #[test]
    fn rw15_enter_with_an_unreadable_geometry_restores_what_it_changed_and_stores_no_prior() {
        for getter in ["outer_position", "inner_size", "outer_size"] {
            let mut window = Fake::new();
            window.failing_get = Some(getter);
            let mut state = State::default();
            let result = enter(&window, &mut state);
            assert!(matches!(result, Err(WindowError::Window { .. })), "{}: {:?}", getter, result);
            assert_eq!(window.calls(), vec!["unmaximize", "maximize"], "{}", getter);
            assert!(window.maximized.get(), "{}", getter);
            assert!(state.prior.is_none(), "{}", getter);
        }
        let mut window = Fake::new();
        window.fullscreen.set(true);
        window.failing_get = Some("outer_position");
        let mut state = State::default();
        let result = enter(&window, &mut state);
        assert!(matches!(&result, Err(WindowError::Window { detail }) if detail.contains("read the position")), "{:?}", result);
        assert_eq!(window.calls(), vec!["set_fullscreen(false)", "unmaximize", "maximize", "set_fullscreen(true)"]);
        assert!(window.fullscreen.get() && window.maximized.get());
        assert!(state.prior.is_none());
    }

    #[test]
    fn rw16_leave_restores_to_the_monitor_holding_the_prior_not_the_one_the_compact_window_is_on() {
        let right = monitor(1920, 0, 1920, 1080, 1040, 1.0);
        let mut window = Fake::new();
        *window.monitors.borrow_mut() = vec![primary(), right];
        let mut state = State::default();
        enter(&window, &mut state).unwrap();
        // The user dragged the compact window to the second monitor.
        window.current = Some(right);
        window.pos.set((2500, 100));
        window.inner.set((420, 640));
        window.log.borrow_mut().clear();
        leave(&window, &mut state, false).unwrap();
        assert_eq!(window.calls(), vec!["set_position(300,200)", "set_size(1200,700)", "maximize"]);
        assert_eq!(state.last, Some(LastCompact { pos: (2500, 100), logical: (420.0, 640.0) }));
    }

    #[test]
    fn rw12_commands_without_a_main_window_answer_no_window() {
        let app = mock_builder().build(mock_context(noop_assets())).expect("the mock app builds");
        let handle = app.handle().clone();
        assert_eq!(quick_chat_compact_enter(handle.clone()), Err(WindowError::NoWindow));
        assert_eq!(quick_chat_compact_leave(handle, true), Err(WindowError::NoWindow));
    }
}
