# Scheduled runs and reminders held back on Android 16 (#3147), 2026-12-30 and 31

Source: test builds of `e13b23e1e` plus a scratch patch that logs a 20-second heartbeat, each alarm, job and send, the standby bucket and the battery exemption. Tab S9 Ultra, Android 16, test app "RisuTanium Measure", synthetic data, a local scripted model. Tablet runs approved in MC-17650.

## Result

With the battery setting "Optimized" (the default) the first run still arrived, 6 minutes after the app was hidden. Then the process stopped running (no heartbeat, read here as a freeze), and no alarm of a run or a reminder arrived until the app was opened. With "Unrestricted" all of them were delivered while the app stayed hidden. The app's own alarm code showed no fault.

## Measured

Both series: tablet on the cable, app hidden with Home, not opened until the end. Lateness is send time minus slot time.

| | Optimized | Unrestricted |
|---|---|---|
| Hidden at | 12:03:33 | 14:24:02 |
| Exempt from battery optimization / standby bucket | no / 10 (active) | yes / 5 (exempted) |
| Runs sent while hidden | 1 of 5 | 5 of 5 |
| Lateness of the sent runs | 1:26 | 3:44, 2:26, 4:09, 1:43, 1:40 |
| Reminder | set for 12:22, delivered 12:52:10, on opening | delivered 14:48:09 while hidden, set for 14:44 |
| Longest heartbeat gap | 2504 s (12:10:26 to 12:52:10, ended by opening the app) | under 30 s |

In the Optimized series the alarm due at 12:15 also arrived at 12:52:10. The process was not killed: the same process went on.

Limits: one tablet, one daytime series per setting, and no night with "Optimized". The screen stayed on in the Optimized series and went off during the Unrestricted one, so a screen that is off is not what held the runs back. The Optimized series never reached Doze. Each logged reply keeps the last 60 log lines, so the heartbeats of the night are partial.

### Night, unplugged, Unrestricted

App hidden 15:15:25 on 2026-12-30, unplugged by the maintainer about 23:08, opened again 07:57 on 2026-12-31. The device was in deep Doze (`idle=true`) at every alarm of the night.

| Set for | Sent or delivered | Late |
|---|---|---|
| run 01:00 | 01:09:27 | 9:27 |
| run 03:00 | 03:09:27 | 9:27 |
| run 05:00 | 05:05:42 | 5:42 |
| reminder 06:00 | 06:05:42 | 5:42 |
| run 06:45 | 06:45:42 | 0:42 |

At 04:38:06 the hidden app was ended (exit record: reason 10, "kill background"; what asked for it is not recorded). The 05:00 alarm started it again and the run was sent.

The late limit was raised to 720 minutes for the measurement, but every run was also within the default of 15 minutes. The default stays (MC-17651).

### The notice, on the tablet

Build of `72d3da6cc` without scratch code. Unrestricted: no line, no question. After the maintainer chose "Optimized" and came back, the line was there without a restart. After the next page start the question showed once, with its mark already stored. Yes opened the app's page in the Android settings, with Battery on it (seen by the maintainer). It was not asked again after another page start and after saving another run. The button on the page left the app for the settings.

Not covered: a cold start of the process (the page was reloaded instead, because the tablet guard refuses a force stop), and the text of the reminder notification (notifications were off for the test app; only the alarm was measured).

## The two alarms that were never set (10:41 and 10:46, 2026-12-30)

Expected, read from the code. `conversationAllowance` in `schedulePrepare.ts` counts the scheduled messages a conversation already had today. "Night test" had 10, the daily limit, so its next possible slot was the next day. By the code a run set for "once" today then has no slot (`no-slots`) and does not reach the file Android works from; the refusal itself was not logged. "Other test" had none, so its 10:52 alarm was set. `schedulePrepare.test.ts` pins this rule. This replaces the sentence in `Findings-2026-12-29-phone-rows.md` that the daily limit does not explain it: that reading looked only at the native alarm code.

## Read in the documentation

- Android, power management resource limits: the "active" bucket has no execution limits for alarms; a charging device has none in any bucket unless the user restricted the app; an app the user set to unrestricted has none for alarms.
- Android, Doze and App Standby: the intent `ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS` exists beside the direct request; Google Play prohibits asking directly for the exemption unless the app's core function is adversely affected.
- Android, cached apps freezer: an app is frozen 10 seconds after it enters the cached state, and the system unfreezes it at once to deliver broadcasts declared in the manifest.
- Samsung, app management: apps that were not used for about 3 days and cause poor system health go to sleep, and unused apps go to deep sleep after 16 days; there is a list of apps that never sleep. Nothing there describes freezing an app after minutes.
- AOSP Android 16 source, `AlarmManagerService.maxTriggerTime`: the window of an inexact alarm is 75 % of its lead time, at most one hour.

## Own conclusions, not stated by either vendor

- Android's documented rules do not explain the hold: the app was active, charging and not restricted. A freezing layer of Samsung's own is the likely cause. It is not proven; no system log could be read on the tablet.
- The lateness of 1 to 4 minutes under Unrestricted fits the inexact window. By the source an alarm set hours ahead may come up to an hour late. The night showed at most 9:27, on one tablet in one night.
- Other makers may hold apps back in their own ways, so the notice depends only on Android's exemption and names no maker.
