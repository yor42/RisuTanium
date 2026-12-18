# MC entries from remind2192 (Hybrid v2 reminder tool, #2192)

Block MC-13290..MC-13299 (lane A). Lane A folds these into Maintainer-Context. Plan: `Agents/stages/2192/PLAN.md`; sizing: `Agents/stages/2192/SIZING.md`.

**Source for every entry below.** The maintainer's answers through AskUserQuestion in the #2192 planning session on 2026-12-18. Each question offered a recommended option first; the chosen option label is quoted verbatim, and the option description shown with it is restated. Each entry is tagged **maintainer ruling**. The scope limit of MC-13200 still applies: these rulings choose product behaviour and approve the named permission; implementation choices go through Gate 1.

### MC-13290 — Reminder notifications have their own switch, separate from reply notices; notification permission asked at first reminder creation, 2026-12-18

- Tag: **maintainer ruling**. Related: #2192, #2040 (reply notifications), MC-13201.

**Answer.** "Own switch (Recommended)". Option text: reminders have their own on/off, separate from reply notices; the Android notification permission is asked the first time a reminder is created; if declined, the in-app list still holds the reminder.

**Effect.** Reminder posts do not depend on the reply-notification opt-in. A declined or revoked notification permission never loses a reminder: the in-app list stays the correct fallback (MC-13201).

### MC-13291 — Restore or import disarms reminders until the user confirms, 2026-12-18

- Tag: **maintainer ruling**. Related: #2192, MC-13147 (same rule for #2194 schedules), MC-13145 (one shared list).

**Answer.** "Disarmed until confirmed (Recommended)". Option text: reminders stay in the list but do not notify until the user confirms re-arming them (same rule as MC-13147 for #2194 schedules); needs a this-device arm record.

**Effect.** A profile-replacing restore or import keeps reminder entries but never arms native or in-page firing for them until the user confirms on this device. The arm state is device-local; records reading: being device-local, it is not part of `.rtb` or `.bin`.

### MC-13292 — RECEIVE_BOOT_COMPLETED approved for reminder re-arm after reboot, 2026-12-18

- Tag: **maintainer ruling** (permission approval under MC-13200 / MC-13201). Related: #2192, MC-13146(3).

**Answer.** "Approve boot receiver (Recommended)". Option text: add RECEIVE_BOOT_COMPLETED and a receiver that only re-arms saved reminders; ships as its own stage after the alarm stage.

**Effect.** The Android manifest may gain `RECEIVE_BOOT_COMPLETED` and one boot receiver whose only job is re-arming armed, future reminders from the native copy. It runs no model and creates nothing. No other permission (exact alarm included, see N2) is approved by this entry.

### MC-13293 — Reminders v1 are one-shot; missed reminders stay in the list marked missed until dismissed; repeat is a follow-up, 2026-12-18

- Tag: **maintainer ruling** (scope). Related: #2192, MC-13201, MC-13204.

**Answer.** "One-shot, keep missed (Recommended)". Option text: v1 supports one-time reminders only; a reminder whose time passed without a notification stays in the list marked missed until dismissed; daily/weekly repeat becomes a follow-up item.

**Effect.** The first version stores and fires one-time reminders. A reminder that was not delivered at its time (examples: phone off, force-stopped app, permission off, disarmed) shows as missed in the in-app list until the user dismisses it. Daily and weekly repeat is recorded as work with no ticket until filed.

### MC-13294 — Reminder targets are Hybrid/Utility conversations only; on the Node-hosted page the assistant tool is hidden, 2026-12-18

- Tag: **maintainer ruling** (scope). Related: #2192, MC-12891, MC-13206.

**Answers.** "Hybrid/Utility only (Recommended)". Option text: the reminder tool exists only in Hybrid/Utility turns, so v1 reminders point to those conversations; character-chat targets become a follow-up item. And "Hide tool, note (Recommended)". Option text: the assistant does not offer reminders on Node; Settings > Reminders shows the list with a note that this host can't notify; manual creation still possible.

**Effect.** v1 reminders target Hybrid/Utility conversations only; character-chat targets are work with no ticket. On the Node-hosted page the reminder tool is not advertised; the list, manual creation and a "this host can't notify" note remain.

**Amendment, same day (Node part replaced).** The maintainer then asked whether the Node-hosted page could use browser notifications, and answered a follow-up question with "Browser notify when able (Recommended)". Option text: the Node page fires a browser notification while the tab is open and the page is secure; the assistant tool is offered only then; otherwise list-only with the "this host can't notify" note and the tool hidden; reminders missed while closed show as missed. Question context as shown: browser notifications work only while the tab is open and only over HTTPS or localhost (a plain http LAN-IP page cannot notify). This replaces the Node half of the Effect above; the target half stands.

### MC-13295 — A reminder keeps its wall time when the time zone changes, 2026-12-18

- Tag: **maintainer ruling**. Related: #2192.

**Answer.** "Follows the zone (Recommended)". Option text: wall time: still fires at 09:00 local in the new zone; the card and list show the time and zone it was made for; the Android alarm is corrected when the app next opens (named limitation).

**Effect.** Reminders store wall time; a zone change moves the instant. Until the page resyncs, the native alarm may fire at the old instant; this is an accepted, named limitation.

### MC-13296 — Editing a disarmed reminder does not re-arm it; only "Turn on again" does, 2026-12-18

- Tag: **maintainer ruling**. Related: #2192, MC-13291.

**Answer.** "No, only Turn on (Recommended)". Option text: editing a disarmed reminder keeps it off; only an explicit "Turn on again" re-arms it; editing an armed reminder keeps it armed.

### MC-13297 — At most 50 upcoming reminders; "Dismiss all" for missed; delivered reminders removed after 30 days, 2026-12-18

- Tag: **maintainer ruling** (scope). Related: #2192, MC-13293.

**Answer.** "Cap 50, cleanup (Recommended)". Option text: at most 50 upcoming reminders (plain refusal message past that); "Dismiss all" for missed ones; delivered reminders auto-removed after 30 days.

**Effect.** Missed reminders still stay until dismissed (MC-13293); only delivered ones expire.

### MC-13298 — The confirm card's outcome is saved with the message and reported to the model on the next turn, 2026-12-18

- Tag: **maintainer ruling** (persisted format and model context). Related: #2192, MC-13233. The maintainer chose this over the recommended option ("Not fed back": outcome never reported, unanswered card kept in memory only).

**Answer.** "Outcome saved". Option text: card outcome saved with the message and a short note fed to the next turn (new persisted member and model-context change).

**Effect.** A proposal card and its outcome (pending, confirmed, dismissed) persist with the assistant message, so an unanswered card survives a reload, and the next model turn receives a short note of the outcome. This adds a persisted chat-message member (MC-350 forward compatibility, `.bin` round trip per MC-774/MC-223) and a model-context change; both are critical contracts at Gate 1. A confirm still happens only on the user's tap (MC-13233).

### MC-13299 — Remaining #2192 reminder defaults accepted as a batch, 2026-12-18

- Tag: **maintainer ruling**. Related: #2192, MC-13290, MC-13291, MC-13293.

**Answer.** "Accept all (Recommended)" to a single question listing these defaults, restated from the question text:
- No created-by provenance stored in v1.
- Deleting a conversation keeps its reminders, listed as "Conversation deleted".
- Notification title "Reminder", body cut at 500 characters, lock screen shows "Reminder" only.
- The reminder switch (MC-13290) is device-local, default on, and kept across restore.
- Confirm or Save with a past time refuses and asks for a new time; direct creation needs at least 1 minute ahead.
- A duplicate gets a non-blocking "already have one" note.
- Switching off only stops posting; future reminders resume when it is turned back on.
- A late delivery shows the due time.
- Android always posts, even when the app is open.
- A missed item whose reason is notifications off links to the system notification settings.
- Tapping a notification leaves the item's state unchanged.
