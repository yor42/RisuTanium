Block MC-16470..16479. Raised in #2192 stages R-2 and R-3 (Android reminder alarm). Maintainer answers through AskUserQuestion on 2026-12-25.

### MC-16470 — An Android reminder found undelivered when the app opens is shown late if it was due under 60 minutes ago (#2192)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-25: "Show it late", recommended). Date: 2026-12-25. Sweep ref: none.
- Decided: when the app is opened in a new process and a reminder due less than 60 minutes ago has not been shown, the notification appears then, with its due time. An older one is listed as Missed. A reminder lost to a force stop may also appear this way.
- Amends MC-13293 for this one case. The question did not cover a phone that was off or restarting at the due time, so that stays Missed.
- Rejected: marking every such reminder Missed.
- Related: `MC-13201`, `MC-13293`, `MC-13299`.

### MC-16471 — Android reminders play a sound and pop up (#2192)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-25: "Sound and pop-up", recommended). Date: 2026-12-25. Sweep ref: none.
- Decided: the reminder notification channel is created with high importance. Android fixes this at creation; afterwards only the user can raise it.
- Rejected: sound only, as scheduled replies behave.
- Related: `MC-13290`, `MC-13299`.

### MC-16472 — Windows desktop reminder notifications are built later (#2934)

Kind: scope cut

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-25: "File a ticket", recommended). Date: 2026-12-25. Sweep ref: none.
- Decided: not part of #2192. Windows desktop reminders stay listed only until then (MC-13530).
- Deferred part and follow-up: a Windows notification for a due reminder is #2934.
- Rejected: leaving it untracked; never building it.
- Related: `MC-13530`, `MC-13205`.

### MC-16473 — A WebView without the message channel lists reminders only and clears native ones (#2192)

Kind: product ruling

- Tag: orchestrator decision, not asked: it applies MC-13602 (scheduled runs) to reminders. Date: 2026-12-25. Sweep ref: none.
- Decided: when the app's page is created on a WebView without message-listener support, the host clears the native reminders, and the list shows "Listed only".
- Why: alarms left there could post reminders of a profile that a restore has since replaced.
- Related: `MC-13602`, `MC-13291`.

### MC-16474 — The app asks once at launch for notification permission when reminders are waiting (#2192)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-25: "Ask once", recommended). Date: 2026-12-25. Sweep ref: none.
- Decided: on Android 13 or later, the first time the app opens and finds upcoming reminders that are turned on while notifications are not allowed, Android's permission question appears one time. If it is declined, the reminders stay in the list and the app does not ask again at launch.
- Why: 0.1.4 saved reminders without ever asking, so they would all end as Missed.
- Adds to MC-13290, which asks at the first creation.
- Rejected: asking only when the next reminder is created; building it later.
- Related: `MC-13290`, `MC-350`.

### MC-16475 — A reminder that came due while the restarted phone was still locked is shown late (#2192)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-25: "Show it late", recommended). Date: 2026-12-25. Sweep ref: none.
- Decided: when the phone had already started but the app could not run until the first unlock, a reminder that is under 60 minutes late appears a few seconds after the unlock, with its due time. Later than that it is listed as Missed. A phone that was switched off at the due time still counts as Missed.
- Clarifies MC-16470: "off or restarting" ends when the phone has started, not when it is first unlocked.
- Rejected: Missed, which needs a saved restart counter.
- Related: `MC-16470`, `MC-13293`.

### MC-16476 — The measured lateness of the inexact reminder alarm is accepted (#2192)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-26: "Good enough", recommended). Date: 2026-12-26. Sweep ref: none.
- Decided: Android reminders keep the one inexact alarm. On an untouched Note 9 (Android 10, app closed, alarm set more than 2 hours ahead) reminders came 709 s, 133 s and 133 s late, each once.
- Rejected: a second alarm with a delivery window before the merge; a separate issue for more punctual reminders.
- Related: `MC-16470`.
