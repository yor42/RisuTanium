# #3147 plan (Tier 1): tell the person about the battery setting that holds scheduled runs back

Measured on a Tab S9 Ultra (Android 16): with the battery setting "Optimized" the tablet freezes the whole app some minutes after it is hidden, and the alarm of a scheduled run and of a reminder is delivered only when the app is opened. With "Unrestricted" all of them were delivered. The alarm, claim and send code is unchanged by this ticket.

## Behavior

1. Android only (the message channel exists), and only while Android says that the app is not exempt from battery optimization (`PowerManager.isIgnoringBatteryOptimizations`). Unknown (no answer, old host) shows nothing.
2. **A line on the page "Reminders and scheduled runs"**, near its top because it covers both kinds, with the button "Open app settings". It shows while the app is not exempt. It goes away when the page becomes visible again and Android says exempt.
3. **One question, once per device**, when the feature is in use: scheduled runs are on with at least one run that is armed and not paused, or reminders are on with at least one coming reminder. Asked after the start of the app, and after a reminder or run was saved or the switch was turned on. Yes opens the app settings. Either answer, it is never asked again on this device.
   - It never covers another dialog: while one is open nothing is asked and nothing is marked, and the next trigger tries again.
   - The mark is device-local (`localStorage`), not in the database or a backup. It is written before the question is shown. When it cannot be written, nothing is asked (no nagging); the line on the page stays.
4. Nothing is blocked. No new Android permission: the button opens the system's page of this app (`ACTION_APPLICATION_DETAILS_SETTINGS`), where Battery is one of the entries.

## Mechanism

- Kotlin: bridge name `battery` on the message channel: `state` (needs an id; answers `{"id","method":"battery.state","ok":true,"exempt":bool}`, or `ok:false` when it cannot be read) and `openSettings` (no answer). Parsed in `BridgeScope.kt`, run in `HostMessageListener.kt`, supplied by `MainActivity`. The separate-object (legacy) path gets nothing: it has no scheduled runs.
- Page: `src/ts/android/batteryHost.ts` (the request, with a timeout; the post) and `src/ts/process/utility/schedules/batteryNotice.ts` (when to ask, the mark).
- Texts in `language.reminders`: `batteryNote`, `batteryAsk`, `openAppSettings`.

## Tests

Fail on the base, pass with the change: the parser accepts exactly the two commands; the answer is encoded; the line shows only for Android and not exempt and goes away on becoming exempt; the question is asked once, not when exempt, unknown, unused, or while another dialog is open; the mark survives a second start; Yes opens the settings, No does not.
