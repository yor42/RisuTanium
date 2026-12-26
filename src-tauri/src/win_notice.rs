//! Windows notifications for the notices the page raises through the web `Notification`. The web view hands each one
//! over, and it is shown as a toast of the app, or left to the web view's own popup when Windows cannot show it.
//!
//! A click has one route: the toast carries a link of the app's own scheme, which starts the app a second time, and
//! single-instance hands that link to the running one. No toast event is listened to.
//!
//! The decisions are plain code; everything that names WebView2 or WinRT lives in `imp`, built on Windows only.

use std::cell::RefCell;
use std::collections::BTreeMap;
use std::mem::ManuallyDrop;

use serde_json::Value;
use tauri::{AppHandle, Manager, Resource, Runtime};

#[cfg(windows)]
pub(crate) use imp::{install, on_launch, release};

/// The tag prefix the page gives the notice of a waiting chat.
const WAITING_TAG_PREFIX: &str = "utility-waiting-";

/// The group of the notices that end with the app, and the group of every other one.
const GROUP_WAITING: &str = "waiting";
const GROUP_NOTICE: &str = "notice";

/// The most bytes of each text in the toast's XML, counted after escaping; Windows refuses a toast that is too large.
const TITLE_BYTES: usize = 400;
const BODY_BYTES: usize = 3500;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Route {
    /// Shown as a Windows toast.
    Toast,
    /// Left to the web view's own popup.
    Popup,
    /// Shown nowhere: the user has the app's notifications off in Windows.
    Nothing,
}

/// Whether a notification setting read from Windows says that nothing may be shown: off for the app, for the user
/// or by group policy. A setting that could not be read, as before the first notice, is not off.
pub(crate) fn switched_off(setting: Option<i32>) -> bool {
    matches!(setting, Some(1..=3))
}

/// What happens to one notice. `registered` says that Windows knows the app ID, `setting` is the app's notification
/// setting, `None` when it could not be read.
pub(crate) fn route(registered: bool, scheme: Option<&str>, setting: Option<i32>) -> Route {
    if !registered || scheme.is_none() {
        Route::Popup
    } else if switched_off(setting) {
        Route::Nothing
    } else if matches!(setting, None | Some(0)) {
        Route::Toast
    } else {
        Route::Popup
    }
}

/// The key of notice `n` of the run `run`. It names the notice in its link and is its toast's tag, so no notice of
/// another run can replace or be taken for it.
pub(crate) fn notice_key(run: u64, n: u64) -> String {
    format!("{:016x}-{}", run, n)
}

/// The link a click on the notice `key` starts.
pub(crate) fn notice_link(scheme: &str, key: &str) -> String {
    format!("{}://notice/{}", scheme, key)
}

/// XML 1.0 has no way to carry these characters, escaped or not.
fn xml_forbids(c: char) -> bool {
    matches!(c, '\u{0}'..='\u{8}' | '\u{b}' | '\u{c}' | '\u{e}'..='\u{1f}' | '\u{fffe}' | '\u{ffff}')
}

/// `text` escaped for XML and cut before the first character that would pass `budget` bytes.
fn escape_within(text: &str, budget: usize) -> String {
    let mut out = String::new();
    let mut buffer = [0u8; 4];
    for c in text.chars().filter(|c| !xml_forbids(*c)) {
        let piece: &str = match c {
            '&' => "&amp;",
            '<' => "&lt;",
            '>' => "&gt;",
            '"' => "&quot;",
            '\'' => "&apos;",
            _ => c.encode_utf8(&mut buffer),
        };
        if out.len() + piece.len() > budget {
            break;
        }
        out.push_str(piece);
    }
    out
}

/// The toast of one notice. The texts come from reminders, chat names and models, so they are only ever text.
pub(crate) fn toast_xml(title: &str, body: &str, silent: bool, link: &str) -> String {
    format!(
        "<toast activationType=\"protocol\" launch=\"{}\"><visual><binding template=\"ToastGeneric\"><text>{}</text><text>{}</text></binding></visual>{}</toast>",
        escape_within(link, usize::MAX),
        escape_within(title, TITLE_BYTES),
        escape_within(body, BODY_BYTES),
        if silent { "<audio silent=\"true\"/>" } else { "" }
    )
}

/// The toast group of a notice with the page's `tag`.
pub(crate) fn group_of(tag: &str) -> &'static str {
    if tag.starts_with(WAITING_TAG_PREFIX) {
        GROUP_WAITING
    } else {
        GROUP_NOTICE
    }
}

/// The app's link scheme: the first one of the deep-link plugin's configuration.
pub(crate) fn scheme_of(deep_link: Option<&Value>) -> Option<String> {
    let scheme = deep_link?.get("desktop")?.get("schemes")?.get(0)?.as_str()?;
    (!scheme.is_empty()).then(|| scheme.to_string())
}

/// The web view notices that are still open, under their numbers. Once closed it holds nothing again.
pub(crate) struct Notices<T> {
    run: u64,
    last: u64,
    closed: bool,
    open: BTreeMap<u64, T>,
}

impl<T> Notices<T> {
    pub(crate) fn new(run: u64) -> Self {
        Self { run, last: 0, closed: false, open: BTreeMap::new() }
    }

    pub(crate) fn is_closed(&self) -> bool {
        self.closed
    }

    /// The number and key of the next notice.
    pub(crate) fn reserve(&mut self) -> (u64, String) {
        self.last += 1;
        (self.last, notice_key(self.run, self.last))
    }

    /// Holds `value` as notice `n`, or gives it back when the store is closed.
    pub(crate) fn keep(&mut self, n: u64, value: T) -> Option<T> {
        if self.closed {
            return Some(value);
        }
        self.open.insert(n, value)
    }

    /// Takes notice `n` out, so it is found once.
    pub(crate) fn take(&mut self, n: u64) -> Option<T> {
        self.open.remove(&n)
    }

    /// Takes out the notice a link names. A key of another run, or one that is not exactly a key, finds nothing.
    pub(crate) fn take_key(&mut self, key: &str) -> Option<T> {
        let n: u64 = key.rsplit_once('-')?.1.parse().ok()?;
        if notice_key(self.run, n) != key {
            return None;
        }
        self.take(n)
    }

    /// Closes the store for good and hands out what it held, so the caller releases it outside the borrow.
    pub(crate) fn close(&mut self) -> Vec<T> {
        self.closed = true;
        std::mem::take(&mut self.open).into_values().collect()
    }
}

/// The store as it is kept per thread. It is never dropped: a destructor that runs while the process is ending can
/// wait for a thread that is already gone, so no destructor is registered for it.
pub(crate) type Held<T> = ManuallyDrop<RefCell<Notices<T>>>;

const _: () = assert!(!std::mem::needs_drop::<Held<String>>());

/// Releases the notices when Tauri drops its resources, which it does on every exit that runs its clean-up, also the
/// one for an update install, which raises no exit event.
pub(crate) struct ExitGuard<R: Runtime> {
    app: AppHandle<R>,
    release: fn(&AppHandle<R>),
}

impl<R: Runtime> ExitGuard<R> {
    pub(crate) fn add(app: &AppHandle<R>, release: fn(&AppHandle<R>)) {
        app.resources_table().add(ExitGuard { app: app.clone(), release });
    }
}

impl<R: Runtime> Resource for ExitGuard<R> {}

impl<R: Runtime> Drop for ExitGuard<R> {
    fn drop(&mut self) {
        let app = self.app.clone();
        let release = self.release;
        // The notices live on the main thread. A main thread that no longer answers has nothing left to release them.
        let _ = self.app.run_on_main_thread(move || release(&app));
    }
}

/// What the page asks before a due reminder.
#[cfg(windows)]
#[derive(serde::Serialize)]
pub(crate) struct NoticeState {
    /// The user has the app's notifications off in Windows.
    off: bool,
    /// The main window is shown and not minimized, which the page cannot tell.
    visible: bool,
}

#[cfg(windows)]
#[tauri::command]
pub(crate) fn win_notice_state(app: AppHandle) -> NoticeState {
    NoticeState {
        off: switched_off(imp::setting_of(&app.config().identifier)),
        visible: app.get_webview_window("main").is_some_and(|window| {
            window.is_visible().unwrap_or(false) && !window.is_minimized().unwrap_or(false)
        }),
    }
}

#[cfg(windows)]
mod imp {
    use super::*;

    use webview2_com::Microsoft::Web::WebView2::Win32::*;
    use webview2_com::{
        take_pwstr, NotificationCloseRequestedEventHandler, NotificationReceivedEventHandler,
        SetPermissionStateCompletedHandler,
    };
    use windows::core::{Interface, BOOL, HSTRING, PWSTR};
    use windows::Data::Xml::Dom::XmlDocument;
    use windows::Win32::UI::Shell::{IShellItem, SHCreateItemFromParsingName};
    use windows::UI::Notifications::{ToastNotification, ToastNotificationManager, ToastNotifier};

    /// The address the Windows app's page is served from, and the only one the permission is set for.
    const PAGE_ORIGIN: &str = "http://tauri.localhost";

    const _: () = assert!(!std::mem::needs_drop::<Held<ICoreWebView2Notification>>());

    thread_local! {
        static OPEN: Held<ICoreWebView2Notification> =
            ManuallyDrop::new(RefCell::new(Notices::new(uuid::Uuid::new_v4().as_u128() as u64)));
    }

    /// Runs `act` on the store. The borrow ends with `act`, so no WebView2 or Windows call may be made inside it:
    /// such a call can come back into a handler on this thread that borrows the store again.
    fn with_store<T>(act: impl FnOnce(&mut Notices<ICoreWebView2Notification>) -> T) -> T {
        OPEN.with(|open| act(&mut open.borrow_mut()))
    }

    /// Whether Windows knows `app_id`, as it does for an installed copy through its Start menu shortcut. A toast of
    /// an unknown ID is dropped without an error. Asked for each notice; nothing is written anywhere.
    pub(crate) fn is_registered(app_id: &str) -> bool {
        let path = HSTRING::from(format!("shell:AppsFolder\\{}", app_id));
        unsafe { SHCreateItemFromParsingName::<_, _, IShellItem>(&path, None) }.is_ok()
    }

    fn notifier_of(app_id: &str) -> windows::core::Result<ToastNotifier> {
        ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from(app_id))
    }

    pub(super) fn setting_of(app_id: &str) -> Option<i32> {
        notifier_of(app_id).and_then(|notifier| notifier.Setting()).ok().map(|setting| setting.0)
    }

    unsafe fn text(read: impl FnOnce(*mut PWSTR) -> windows::core::Result<()>) -> windows::core::Result<String> {
        let mut value = PWSTR::null();
        read(&mut value)?;
        Ok(take_pwstr(value))
    }

    /// Takes one notice over from the web view. An error before the toast is shown leaves the web view's popup.
    fn take_over(
        args: &ICoreWebView2NotificationReceivedEventArgs,
        app_id: &str,
        scheme: Option<&str>,
    ) -> windows::core::Result<()> {
        if with_store(|store| store.is_closed()) {
            return Ok(());
        }
        let registered = is_registered(app_id);
        let notifier = if registered { Some(notifier_of(app_id)?) } else { None };
        let setting = notifier.as_ref().and_then(|notifier| notifier.Setting().ok()).map(|setting| setting.0);
        let (scheme, notifier) = match (route(registered, scheme, setting), scheme, notifier) {
            (Route::Nothing, ..) => return unsafe { args.SetHandled(true) },
            (Route::Toast, Some(scheme), Some(notifier)) => (scheme, notifier),
            _ => return Ok(()),
        };

        let notice = unsafe { args.Notification()? };
        let mut silent = BOOL(0);
        let (title, body, tag) = unsafe {
            notice.IsSilent(&mut silent)?;
            (text(|v| notice.Title(v))?, text(|v| notice.Body(v))?, text(|v| notice.Tag(v))?)
        };
        let (n, key) = with_store(|store| store.reserve());
        let group = group_of(&tag);
        let xml = XmlDocument::new()?;
        xml.LoadXml(&HSTRING::from(toast_xml(&title, &body, silent.as_bool(), &notice_link(scheme, &key))))?;
        // The toast and the notifier are released when this returns: neither may still exist while the app exits.
        let toast = ToastNotification::CreateToastNotification(&xml)?;
        toast.SetTag(&HSTRING::from(key.as_str()))?;
        toast.SetGroup(&HSTRING::from(group))?;
        notifier.Show(&toast)?;
        unsafe { args.SetHandled(true)? };

        let app_id = app_id.to_string();
        let on_close = NotificationCloseRequestedEventHandler::create(Box::new(move |_, _| {
            let held = with_store(|store| store.take(n));
            drop(held);
            let removed = ToastNotificationManager::History().and_then(|history| {
                history.RemoveGroupedTagWithId(
                    &HSTRING::from(key.as_str()),
                    &HSTRING::from(group),
                    &HSTRING::from(app_id.as_str()),
                )
            });
            if let Err(error) = removed {
                eprintln!("a closed notice was not removed from Windows: {}", error);
            }
            Ok(())
        }));
        let mut token = 0i64;
        if let Err(error) = unsafe { notice.add_CloseRequested(&on_close, &mut token) } {
            eprintln!("the page cannot close this notice: {}", error);
        }
        // Held before it is reported as shown, so a close that the report raises finds it.
        let shown = notice.clone();
        let refused = with_store(|store| store.keep(n, notice));
        drop(refused);
        unsafe { shown.ReportShown() }
    }

    fn allow(webview: &ICoreWebView2) -> windows::core::Result<()> {
        unsafe {
            let profile: ICoreWebView2Profile4 = webview.cast::<ICoreWebView2_13>()?.Profile()?.cast()?;
            profile.SetPermissionState(
                COREWEBVIEW2_PERMISSION_KIND_NOTIFICATIONS,
                &HSTRING::from(PAGE_ORIGIN),
                COREWEBVIEW2_PERMISSION_STATE_ALLOW,
                &SetPermissionStateCompletedHandler::create(Box::new(|result| {
                    if let Err(error) = result {
                        eprintln!("the notification permission was not set: {}", error);
                    }
                    Ok(())
                })),
            )
        }
    }

    fn watch(webview: &ICoreWebView2, app_id: String, scheme: Option<String>) -> windows::core::Result<()> {
        let mut token = 0i64;
        unsafe {
            webview.cast::<ICoreWebView2_24>()?.add_NotificationReceived(
                &NotificationReceivedEventHandler::create(Box::new(move |_, args| {
                    if let Some(args) = args {
                        if let Err(error) = take_over(&args, &app_id, scheme.as_deref()) {
                            eprintln!("a notice was not handled as a Windows notification: {}", error);
                        }
                    }
                    Ok(())
                })),
                &mut token,
            )
        }
    }

    /// Allows notifications for the page of the main window and takes its notices over. Each step stands alone: a
    /// web view too old for one keeps today's behavior for it.
    pub(crate) fn install<R: Runtime>(app: &AppHandle<R>) {
        let Some(window) = app.get_webview_window("main") else {
            eprintln!("no main window for the Windows notifications");
            return;
        };
        let app_id = app.config().identifier.clone();
        let scheme = scheme_of(app.config().plugins.0.get("deep-link"));
        let attached = window.with_webview(move |webview| {
            let core = match unsafe { webview.controller().CoreWebView2() } {
                Ok(core) => core,
                Err(error) => return eprintln!("no web view for the Windows notifications: {}", error),
            };
            if let Err(error) = allow(&core) {
                eprintln!("the notification permission was not set: {}", error);
            }
            if let Err(error) = watch(&core, app_id, scheme) {
                eprintln!("the web view keeps its own notification popup: {}", error);
            }
        });
        if let Err(error) = attached {
            eprintln!("no web view for the Windows notifications: {}", error);
        }
    }

    /// Acts on a clicked notice's link: the page's own click handler runs. A key that is not held does nothing.
    fn click(key: &str) {
        if let Some(notice) = with_store(|store| store.take_key(key)) {
            // A page that was reloaded since no longer knows the notice; its error needs no answer.
            unsafe {
                let _ = notice.ReportClicked();
                let _ = notice.ReportClosed();
            }
        }
    }

    /// Takes the key of a link a second start handed over. The caller runs inside a message another process sent,
    /// where Windows can refuse outgoing COM calls, so the work goes through the async runtime back to the main
    /// thread; `run_on_main_thread` alone would run at once.
    pub(crate) fn on_launch<R: Runtime>(app: &AppHandle<R>, key: &str) {
        let app = app.clone();
        let key = key.to_string();
        tauri::async_runtime::spawn(async move {
            if let Err(error) = app.run_on_main_thread(move || click(&key)) {
                eprintln!("a clicked notice was not handled: {}", error);
            }
        });
    }

    /// Releases what is held and removes the notices that end with the app. Main thread only.
    pub(crate) fn release<R: Runtime>(app: &AppHandle<R>) {
        let held = with_store(|store| store.close());
        let count = held.len();
        drop(held);
        let removed = ToastNotificationManager::History().and_then(|history| {
            history.RemoveGroupWithId(&HSTRING::from(GROUP_WAITING), &HSTRING::from(app.config().identifier.as_str()))
        });
        // Windows may refuse the removal while it is shutting down; nothing more can be done then.
        println!("notices released: {}, waiting group removed: {}", count, removed.is_ok());
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};

    const SCHEME: Option<&str> = Some("risutaniumlocal");

    #[test]
    fn a_registered_app_shows_a_toast_unless_windows_says_otherwise() {
        assert_eq!(route(true, SCHEME, Some(0)), Route::Toast);
        assert_eq!(route(true, SCHEME, None), Route::Toast);
        for off in [1, 2, 3] {
            assert_eq!(route(true, SCHEME, Some(off)), Route::Nothing, "setting {}", off);
        }
        assert_eq!(route(true, SCHEME, Some(4)), Route::Popup);
        assert_eq!(route(true, SCHEME, Some(-1)), Route::Popup);
    }

    #[test]
    fn an_unknown_app_or_one_without_a_link_scheme_keeps_the_popup() {
        for setting in [None, Some(0), Some(1)] {
            assert_eq!(route(false, SCHEME, setting), Route::Popup);
            assert_eq!(route(true, None, setting), Route::Popup);
        }
    }

    fn text_of(xml: &str, index: usize) -> &str {
        xml.split("<text>").nth(index + 1).unwrap().split("</text>").next().unwrap()
    }

    #[test]
    fn markup_in_a_title_or_body_stays_text() {
        let xml = toast_xml("<action content=\"x\"/>", "a&b <action/> 'q'", true, "s://notice/k");
        assert!(!xml.contains("<action"));
        assert_eq!(text_of(&xml, 0), "&lt;action content=&quot;x&quot;/&gt;");
        assert_eq!(text_of(&xml, 1), "a&amp;b &lt;action/&gt; &apos;q&apos;");
    }

    #[test]
    fn the_link_of_a_notice_is_read_back_as_its_key_at_the_next_launch() {
        let key = notice_key(0x0123456789abcdef, 3);
        let link = notice_link("risutaniumlocal", &key);
        assert_eq!(link, "risutaniumlocal://notice/0123456789abcdef-3");
        assert_eq!(crate::launch_inputs::notice_key_of(&link), Some(key.as_str()));
    }

    #[test]
    fn the_link_is_the_launch_value_of_a_protocol_activation() {
        let xml = toast_xml("t", "b", false, "risutaniumlocal://notice/0123456789abcdef-1");
        assert!(xml.starts_with(
            "<toast activationType=\"protocol\" launch=\"risutaniumlocal://notice/0123456789abcdef-1\">"
        ));
        assert!(!xml.contains("<audio"));
        assert!(toast_xml("t", "b", true, "s://notice/k").contains("<audio silent=\"true\"/>"));
    }

    #[test]
    fn characters_xml_forbids_are_dropped() {
        let xml = toast_xml("a\u{0}\u{1}b\u{fffe}", "c\u{b}\u{1f}d\te\nf\u{ffff}", false, "s://notice/k");
        assert_eq!(text_of(&xml, 0), "ab");
        assert_eq!(text_of(&xml, 1), "cd\te\nf");
    }

    #[test]
    fn long_texts_are_cut_to_their_byte_budget_after_escaping_and_end_whole() {
        let ampersands = "&".repeat(500);
        let hangul = "\u{d55c}".repeat(4000);
        let xml = toast_xml(&ampersands, &hangul, false, "s://notice/k");
        assert_eq!(text_of(&xml, 0), "&amp;".repeat(TITLE_BYTES / 5));
        assert_eq!(text_of(&xml, 1), "\u{d55c}".repeat(BODY_BYTES / 3));
        let xml = toast_xml(&hangul, &ampersands, false, "s://notice/k");
        assert_eq!(text_of(&xml, 0), "\u{d55c}".repeat(TITLE_BYTES / 3));
        assert_eq!(text_of(&xml, 1), "&amp;".repeat(500));
    }

    #[cfg(windows)]
    #[test]
    fn windows_loads_the_toast_and_reads_the_same_text() {
        use windows::core::HSTRING;
        use windows::Data::Xml::Dom::XmlDocument;
        let title = "<action content=\"x\"/> & 'q'";
        let body = "<action content=\"x\"/>\n\u{d55c}\u{1f600}";
        let link = "risutaniumlocal://notice/0123456789abcdef-1";
        let document = XmlDocument::new().unwrap();
        document.LoadXml(&HSTRING::from(toast_xml(title, body, true, link))).unwrap();
        let texts = document.GetElementsByTagName(&HSTRING::from("text")).unwrap();
        assert_eq!(texts.Length().unwrap(), 2);
        assert_eq!(texts.Item(0).unwrap().InnerText().unwrap().to_string(), title);
        assert_eq!(texts.Item(1).unwrap().InnerText().unwrap().to_string(), body);
        let root = document.DocumentElement().unwrap();
        assert_eq!(root.GetAttribute(&HSTRING::from("launch")).unwrap().to_string(), link);
        assert_eq!(document.GetElementsByTagName(&HSTRING::from("action")).unwrap().Length().unwrap(), 0);
    }

    #[test]
    fn only_a_waiting_chat_notice_joins_the_group_that_ends_with_the_app() {
        assert_eq!(group_of("utility-waiting-0"), "waiting");
        assert_eq!(group_of("utility-waiting-41"), "waiting");
        assert_eq!(group_of("remind-abc123"), "notice");
        assert_eq!(group_of("risu-pause-k"), "notice");
        assert_eq!(group_of(""), "notice");
    }

    #[test]
    fn the_scheme_is_the_first_one_of_the_configuration() {
        let config: Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let scheme = scheme_of(config["plugins"].get("deep-link"));
        assert_eq!(scheme.as_deref(), Some("risutaniumlocal"));
        assert!(crate::launch_inputs::is_deep_link(&format!("{}://realm/x", scheme.unwrap())));
        assert_eq!(scheme_of(None), None);
        assert_eq!(scheme_of(Some(&serde_json::json!({ "desktop": { "schemes": [] } }))), None);
    }

    #[test]
    fn a_key_of_this_run_is_found_once() {
        let mut store: Notices<&str> = Notices::new(0x0123456789abcdef);
        let (n, key) = store.reserve();
        assert_eq!(key, "0123456789abcdef-1");
        assert_eq!(store.keep(n, "first"), None);
        let (second, _) = store.reserve();
        assert_eq!(store.keep(second, "second"), None);
        assert_eq!(store.take_key(&key), Some("first"));
        assert_eq!(store.take_key(&key), None);
        assert_eq!(store.take(second), Some("second"));
    }

    #[test]
    fn a_key_of_another_run_or_a_malformed_one_finds_nothing() {
        let mut store: Notices<&str> = Notices::new(7);
        let (n, key) = store.reserve();
        store.keep(n, "held");
        for other in [
            notice_key(8, n),
            "1".to_string(),
            "-1".to_string(),
            String::new(),
            "0000000000000007-".to_string(),
            "0000000000000007-01".to_string(),
            "0000000000000007-+1".to_string(),
            "7-1".to_string(),
            format!("realm/{}", key),
        ] {
            assert_eq!(store.take_key(&other), None, "{:?}", other);
        }
        assert_eq!(store.take_key(&key), Some("held"));
    }

    #[test]
    fn a_closed_store_hands_out_what_it_held_and_keeps_nothing_more() {
        let mut store: Notices<&str> = Notices::new(1);
        let (n, _) = store.reserve();
        store.keep(n, "held");
        assert!(!store.is_closed());
        assert_eq!(store.close(), vec!["held"]);
        assert!(store.is_closed());
        let (late, key) = store.reserve();
        assert_eq!(store.keep(late, "late"), Some("late"));
        assert_eq!(store.take_key(&key), None);
        assert!(store.close().is_empty());
    }

    static RELEASED: AtomicUsize = AtomicUsize::new(0);

    #[test]
    fn the_clean_up_releases_once_without_an_exit_event() {
        let app = tauri::test::mock_app();
        ExitGuard::add(app.handle(), |_| {
            RELEASED.fetch_add(1, Ordering::SeqCst);
        });
        assert_eq!(RELEASED.load(Ordering::SeqCst), 0, "the guard stays while the app runs");
        app.cleanup_before_exit();
        assert_eq!(RELEASED.load(Ordering::SeqCst), 1);
        app.cleanup_before_exit();
        assert_eq!(RELEASED.load(Ordering::SeqCst), 1);
    }

    #[cfg(windows)]
    #[test]
    fn only_an_app_that_windows_knows_is_registered() {
        use windows::Win32::System::Com::{CoInitializeEx, COINIT_APARTMENTTHREADED};
        // The shell needs an apartment on the calling thread, as the app's main thread has one.
        let _ = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) };
        assert!(imp::is_registered("Microsoft.Windows.Explorer"));
        assert!(!imp::is_registered("io.github.yor42.no-such-app-5f0c2a"));
    }

    /// This file without its tests, so a scan cannot satisfy itself.
    fn product() -> String {
        include_str!("win_notice.rs").replace("\r\n", "\n").split("#[cfg(test)]\nmod tests").next().unwrap().to_string()
    }

    #[test]
    fn the_app_installs_the_notices_and_the_exit_guard_in_setup() {
        let lib = include_str!("lib.rs").replace("\r\n", "\n");
        let setup = &lib[lib.find(".setup(|app| {").expect("setup")..lib.find(".invoke_handler(").expect("handlers")];
        let setup: String = setup.split_whitespace().collect::<Vec<_>>().join(" ");
        let wired = "#[cfg(windows)] { win_notice::install(app.handle()); \
                     win_notice::ExitGuard::add(app.handle(), win_notice::release); }";
        assert!(setup.contains(wired), "setup holds: {}", wired);
    }

    #[test]
    fn the_permission_is_set_for_notifications_and_the_app_page_only() {
        let product = product();
        let kinds: Vec<&str> = product.split("PERMISSION_KIND_").skip(1).collect();
        assert!(!kinds.is_empty());
        assert!(kinds.iter().all(|rest| rest.starts_with("NOTIFICATIONS")), "another permission kind is named");
        assert_eq!(product.matches("://tauri.localhost").count(), 1);
        assert_eq!(product.matches("http://").count(), 1);
        assert_eq!(product.matches("https://").count(), 0);
        assert!(product.contains("const PAGE_ORIGIN: &str = \"http://tauri.localhost\";"));
        assert_eq!(product.matches("SetPermissionState(").count(), 1);
        assert!(product.contains("&HSTRING::from(PAGE_ORIGIN),"));
        assert!(!include_str!("../tauri.conf.json").contains("useHttpsScheme"), "the page's address would change");
    }

    #[test]
    fn no_toast_event_is_listened_to() {
        let product = product();
        for needle in ["Activated", "Dismissed", "TypedEventHandler"] {
            assert!(!product.contains(needle), "{}", needle);
        }
    }
}
