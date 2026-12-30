# #3147: scheduled runs held back by the Android battery setting

- **PR:** #3152, one stage, closes #3147. Code commits f1a513b54 and 72d3da6cc; later commits are records only. Tier 1.
- **Cause:** with the battery setting "Optimized" the hidden app stopped running on a Tab S9 Ultra (Android 16) some minutes after it was hidden, and later alarms arrived only when it was opened (one series). "Unrestricted" helps, also in an unplugged night. The two alarms that were never set on 2026-12-30 were the daily limit of that conversation, not a fault. Evidence, documentation read and own conclusions: `Agents/Findings-2026-12-30-scheduled-runs-battery.md`.
- **Change:** a line with a button on the page "Reminders and scheduled runs" while Android says that the app is not exempt, and one question per device when reminders or scheduled runs are in use. New `battery` commands on the message channel (`state`, `openSettings`). The alarm, claim and send code is unchanged; no permission, no saved-data change.
- **Decisions:** MC-17650 (tablet test), MC-17651 (the late limit stays 15 minutes). The "asked" mark is device-local (`localStorage`), so a backup does not carry it.
- **Changed files:** `BatteryBridge.kt` (new), `BridgeScope.kt`, `HostMessageListener.kt`, `MainActivity.kt`; `src/ts/android/batteryHost.ts` and `src/ts/process/utility/schedules/batteryNotice.ts` (new); `src/ts/bootstrap.ts`; `RemindersSettings.svelte`, `ScheduledRunsSection.svelte`, `ReminderEditor.svelte`, `ReminderCard.svelte`, `ScheduleRunCard.svelte`; three texts in all 8 languages; tests beside them.
- **Tests:** CI passed on 72d3da6cc. The one review found that Confirm on the reminder card did not trigger the question; fixed, and the short check of the fix approved it. The notice was seen working on the tablet.
- **Known limits:** resuming a paused run and "Turn on again" do not trigger the question (the next start does); a finished one-time run that is still listed counts as in use; the trigger calls in `ScheduledRunsSection.svelte` and `bootstrap.ts` have no unit test (the start was seen on the tablet).
- **Unresolved:** nothing. MC-17652 to MC-17659 are unused.
- **Next stage:** none.
