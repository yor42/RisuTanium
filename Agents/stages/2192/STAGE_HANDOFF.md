# #2192 stage handoff: planning stage (docs only)

Stage: sizing and plan for the Hybrid v2 reminder tool. No application code changed. Branch `claude/remind2192` from origin/main `bc637622b`; the PR number and head commit are in the PR (`Refs #2192`, no closing keyword).

## Completed

- Mechanism packet: `inv1.md` (investigator, read-only).
- Grilling step (MC-778): `grill1.md` (independent reviewer); the open product questions it and the packet raised were asked through AskUserQuestion and recorded as MC-13290..MC-13299 in `Agents/mc/remind2192.md` (MC-13294 carries a same-day amendment: Node-hosted pages use browser notifications when the tab is open and the page is a secure context).
- Plan: `SIZING.md` and `PLAN.md` revision 5 (designer).
- Gate 1 (opus-reviewer, fresh per round): `g1-r1.md` [REJECT] F1..F5, `g1-r2.md` [REJECT] N1, N2 (after the second rejection the Node single-owner timer lock was replaced by per-tab timers with per-version tags and a store-lock claim), `g1-r3.md` [EDITORIAL]; revision 5 folds R3-E1..R3-E8 (PLAN Round 3 dispositions).
- Gate 2 (doc-verifier): `g2-r1.md` [EDITORIAL]; its seven wording and citation fixes are applied in PLAN, SIZING and the MC file.

## Architectural decisions (see PLAN for the full text)

- One shared schedule list, envelope and writer per the #2194 design (DESIGN Part B); #2192 adds the `remind` members; whichever ticket lands first owns the writer (MC-13145, OI1).
- Device-local arm record and ledger; the restore clear empties arms only (DESIGN B3.3), keeps ledger, day, caps and the reminder switch (MC-13291, MC-13299).
- Ledger entries count only for the version they name (slot plus `rev` = `updatedAt`).
- `canNotify()` gates the tool, the page timer and every "will notify" state on every platform (MC-13294 amendment extended; orchestrator arbitration).
- Card and outcome persist with the assistant message; the outcome note goes into later requests (MC-13298).
- Android: AlarmManager inexact alarm, receiver, native copy, tap target for Hybrid/Utility conversations (R-2); boot receiver with `RECEIVE_BOOT_COMPLETED` (R-3, MC-13292).

## Changed files (this PR)

`Agents/mc/remind2192.md`, `Agents/stages/2192/{SIZING,PLAN,STAGE_HANDOFF,inv1,grill1,g1-r1,g1-r2,g1-r3,g2-r1}.md`.

## Tests

None run: documentation only. Required tests, mutants and device rows for each implementation stage are in PLAN sections 7 and 8.

## Unresolved

- OI1 (lane A): writer ownership between R-1a and #2194 B-1a.
- OI4 (before R-2): senior-advisor challenge and an Android documentation check.
- Known limitations L-R1..L-R12 in PLAN.

## Next stage instructions

Lane A files the implementation tickets R-1a, R-1b, R-2, R-3 (PLAN 3.5) and the work with no ticket (PLAN section 11) after the maintainer approves the plan. Each implementation session reads this file, PLAN.md, SIZING.md and `Agents/mc/remind2192.md`, not the planning transcripts, and starts only after the maintainer is asked (MC-3621, MC-3622).

# R-1b stage handoff (#2349, branch claude/r1b)

Completed: `propose_reminder` tool, per-run sink (no outcome path), `remind` advertise flag (workspace-free branch, `pure && canNotify()`), `reminderCards` v1 turn member (always `pending` at settle, 64-byte reserve per card in `boundAssistantTurn`), `writeReminderCardOutcome`, Confirm (F4 order, in-flight set, re-check, item before outcome) and Dismiss in `remindCardCommands.ts`, effective outcome read from the list, request-only outcome note (`reminderNote.ts`), minimal `ReminderCard.svelte` wired in `UtilityScreen.svelte`, editor card mode, 19 `language.reminders.card*` keys in all 8 locales (no Android stage line: canNotify() is bridge-gated, Gate 2 F1). MC entries: `Agents/mc/r1b.md`.

Not done (other stages): R-2 Android alarm and tap target, R-3 boot receiver; richer card screens (separate frontend-design session). Device row PR-3 (card pending across reload, Confirm, next request carries the note) is owed by a PC run and was not run here.

Test notes: the worktree `node_modules` is unusable, so vitest ran from the main checkout with a scratch config. Compatibility guards R-T46/R-T47 are lighter than PLAN's (the `.bin` leave-out is content-blind; the existing `binExportConversations` test covers the real path). Mutants killed: MR23, 26, 27, 28, 70-73, 75, 77, 79, 85, 86, 88-90, 102. MR20-22, 25, 29, 87 are asserted directly and not mutated; MR76 and MR78 were not run; the torn writer-refusal case has no test.

Next: R-2 reads this file, PLAN 3.4 and `Agents/mc/remind2192.md`.

Gate 2 (opus-reviewer, C6, C11, C12): round 1 [REJECT] (F1 Android stage line removed, F2 note bounds enforced, F3 reserve test added), round 2 [EDITORIAL]. Leftovers dispositioned: E1 the (R) card test does not catch an Android-gated stage line (the code and key are gone; accepted); E2 `readCard` duplicates `remindRule` date/time checks with two untested range edges (follow-up); F4 Dismiss refuses on an unreadable container (no item lost, accepted); F5 the incremental size path omits the note (accepted); N3 not actioned. Reports in the session scratch folder, not in the repo.

# R-2 and R-3 stage handoff (#2192, branch claude/remindalarm)

Completed: the Android reminder alarm (R-2) and its re-arm after a restart or an app update (R-3), in one PR. Plan: `PLAN-R2-R3.md` (revision 8) with the binding corrections in `PLAN-R2-R3-CHECKLIST.md`; both replace sections 3.4, 3.5 (R-2, R-3) and their parts of `PLAN.md`. Rulings: MC-16470 to MC-16476 in `Agents/mc/remindalarm.md`.

## Architectural decisions

- Native owns delivery on Android; no page code posts there. One file `noBackupFilesDir/remind/state-v1.json`, one worker, one inexact alarm that carries the earliest due time it answers for.
- The claim is durable before the post. A claimed reminder is never posted again; a crash in between reads Missed.
- The boot and update passes only set the alarm. Only an alarm that tries to post, or a sync with the app open, settles a reminder.
- A state file that cannot be used is renamed with its bytes, never overwritten.
- The page list follows one ordered table (T2) on the last finished round. The page writes its record before it acknowledges an outcome.
- No migration: lists, arms and records of 0.1.4 are read as they are. 0.1.4 ignores the new folder.

## Changed files

New Kotlin `Remind{Store,Verdict,Core,Android,AlarmReceiver,Bridge}.kt`; new TypeScript `src/ts/android/remindHost.ts`, `schedules/reminderNative.ts`, `src/lib/Utility/remindersSettingsEntry.ts`. Changed: the shared boot receiver (each feature now re-arms on its own worker), the bridge, the tap target, the restore clear, the reminder state derivation, Settings > Reminders, eight languages. Manifest: one receiver that is not exported; no permission.

## Tests

- Gate 1: `r23-g1-r1.md` [REJECT], `r23-g1-r2.md` [EDITORIAL]. Advisor: `r23-advisor.md`. Gate 2: `r23-g2-r1.md` [APPROVE], no findings; its first two improvements are tests and were added.
- Mutants: 119 killed in the four stages, 4 more for the two added tests, none left alive.
- Second review of the later tests, the translations and the merge: `r23-g2-delta.md` [EDITORIAL], fixed.
- CI is green on 6ed490d9e.

## Device rows (Note 9, Android 10, synthetic data, 2026-12-26)

Build: GitHub debug build of 6ed490d9e, signed with the shared test key (SHA-256 F09A45F2...). The "0.1.4" side is a debug build of f5caf9f53 (version 0.1.4), whose reminder storage code equals the release; it is not the released APK. Both request the same permissions.

| Row | Result |
|---|---|
| DR-13 upgrade over 0.1.4 | Pass. The armed reminder stayed Upcoming and posted once, 0.5 s late. One that came due under the old build reads Missed and is not posted (P10). "Reminders" is in the notification settings. No alarm exists until the first open |
| DR-1, DR-2 | Pass. In front 10 s, background 5 s, swiped away 94 s late; one record and a pop-up each. The tap opened the right conversation and no message was added; Back goes to the screen before it, or to Utility home |
| DR-4, DR-5 | Pass. Notifications off, or the switch off: no post, Missed with the cause. On again before the due time: posted once |
| DR-6 `.rtb` restore | Pass. The alarm was gone after the restore and nothing posted at the old time |
| DR-7 screen off | Posted 0.4 s late. The phone has no screen lock, so the text on a lock screen was not seen |
| DR-8 force stop | Pass. The force stop removes the alarm. Opened 17 minutes late: posted with the due time. Opened 62 minutes late: Missed |
| DR-3 forced Doze | Pass. Three at the same minute, each 0.4 s late, three cards |
| DR-11 update, app not opened | Pass. The alarm was set again; posted on time |
| DR-12 clock | Pass. (a) Forward 30 minutes: posted once by the alarm about 35 s after the change; nothing more after the clock went back. (b) Forward 2 hours: posted 111 minutes past due, so `from` reaches the receiver |
| DR-14 lateness, no pass mark | App closed, screen off, on (simulated) battery, alarm set more than 2 hours ahead: 709 s, 133 s and 133 s late. A fourth, set 47 minutes ahead just after the phone had been used, came 305 s late and does not count |

DR-14 notes: the PC restarted at 07:42 and 10:17 during the measurement. The phone did not (same boot time before and after), and its screen stayed off during each counted run. The USB cable stayed connected. The maintainer accepted this lateness (MC-16476).

Not shown by these rows: the sound was not heard (the channel has it on), and no tap was made with the app process fully gone (the alarm itself starts it).

## Unresolved

- DR-9 and DR-10 need a restart by hand, in the maintainer's phone session, on a Note 9 with this build and one saved conversation:
  - DR-9: save a reminder due in 15 minutes, swipe the app away, restart the phone, unlock it, do not open the app. Expected: one notification at the due time or within the alarm window; a tap opens the conversation.
  - DR-10: save a reminder due in 5 minutes, swipe the app away, switch the phone off, switch it on 5 or more minutes after the due time, do not open the app for 15 minutes. Expected: no notification. Open the app: the reminder is under Missed, and one short message says so.
- No hardware used: Android 12+ and the permission question on Android 13+ (AS-13, AS-15), Android 15 force stop.
- Known limitations L1 to L14 in the plan, as corrected by the checklist.
- A sync round of a stopped start is not cancelled. Nothing in the app stops and restarts the rounds.
- Outside this ticket: on desktop and Node, a reminder with a Missed record whose time moves into the future reads Upcoming but never posts. Existing behaviour, rare, and nothing is lost: no issue filed.
- Windows desktop notifications: #2934 (MC-16472).

## Next stage instructions

None for this ticket except DR-9 and DR-10 in the maintainer's phone session. #2934 reads this file and MC-16472.
