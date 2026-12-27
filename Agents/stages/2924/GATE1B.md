[EDITORIAL]

# Gate 1, round 2: #2924 + #2580, PLAN r2

Reviewed: `Agents/stages/2924/PLAN.md` r2 (uncommitted) in worktree `speakerown`, HEAD 628a8873e. `git diff 160e51bcb HEAD -- src src-tauri` is empty. PR #3049 was read at cd5b26ee64. Everything here is source reading. No test, mutant or PC row was run (machine rules of the brief).

## Summary

- S1 and S2 of round 1 are closed. E1 to E6 are met.
- I found no SUBSTANTIVE defect in the record, the order of the checks, the restart, the notice counting or the PC means.
- Four EDITORIAL findings. N1 and N3 are statements in the plan that are false or incomplete as written. N2 is an ambiguous rule that could be built wrong without a test noticing. N4 updates the merge notes for #3049. They can be carried as numbered items in the implementation checklist; the plan needs no rewrite.
- No Maintainer question. The merge points with #3049 hold.

## Round 1 findings

| Finding | Closure condition | Result |
|---|---|---|
| S1 | The plan states the re-judging; a test shows (a) and (b) in the columns `preparing` and `polling`; a mutant that keeps the early work alive fails (a) | **MET.** Section 1 "Quick Chat opens before the first sentence", section 2, A21. T33 has both cases in both columns. M43 fails (a); M44 covers the opposite error. Existing sessions still go on (T8) |
| S2 | The order in `onFinal` is written; a row covers Stop, voice edit, Read aloud and a quiet final, each with cover, final, return; one mutant asks the cover first, one holds a quiet final | **MET.** Order quiet, settled, hand-over, cover. T34 (a) to (d). M41 fails (a) to (c), M42 fails (d) |
| E1 | A17 worded truthfully; assertion for `reloadOpenConversation` | **MET.** T7 (a) is rightly a guard: `reloadOpenConversation` never calls `invalidateSpeech` |
| E2 | Bump in both Stops | **MET.** Section 1, T20 presses both |
| E3 | Say which questions are covered | **MET.** Section 6 and limitations; MC-16973, #3050 |
| E4 | macOS-only exception, or a limitation line | **MET** by the line |
| E5 | Name how to reveal and minimize | **MET**, checked below |
| E6 | Widen the remount line | **MET** |

The dispositions in the plan are claims of fact, not rebuttals. All are ACCEPTED, except one sentence of the S1 disposition (see N1).

## Findings

### N1. EDITORIAL, known-limitation: the limitation about expanding Quick Chat omits its default level, and the reason given for the restart argues against it

- **Plan text:** "A reply announced while Quick Chat shows at 'After each reply' is read when it finishes, also when the user moves to a full chat set to 'As the reply is written'." Section 1 adds: "The way from Quick Chat to the full chat needs no such step: early work in Quick Chat means that Read replies allows it too."
- **What is wrong:** the same happens at "On demand", which is the default (MC-16970) and so the usual case. The second sentence is true only for early work that exists. At "On demand" or "After each reply" the early preparation answers `off`, `startEarly` sets `early = null`, and nothing remembers the `streaming` event.
- **Steps:** Read replies "As the reply is written", Quick Chat at its default. Send in Quick Chat, press "Open full chat" before the reply is finished.
- **Likelihood:** occasional, among users of early speech.
- **Outcome:** the full chat reads the reply once when it finishes, not while it is written. Nothing is lost and nothing is spoken twice.
- **Why it does not block:** the question behind MC-16979 was whose setting decides *whether* the reply is read. The full chat's setting does decide that here. It also matches today's rule after leaving and returning (T18, `leave` while `preparing` or `polling`: read once at the end).
- **The inconsistency:** the S1 disposition calls reading late "against MC-16979" for a plain drop. The plan accepts the same delay in this direction. Both cannot be the reading of the ruling.
- **Smallest correction:** write "at 'On demand' or 'After each reply'" in the limitation, and say in the disposition that the restart is kept because it is better, not because the ruling demands it. An optional way to remove the limitation is under Improvements.

### N2. EDITORIAL, fix in the checklist: "gone when that preparation or reading ends" can clear a newer record

- **Plan text:** the `reading` row of the record table: "otherwise gone when that preparation or reading ends, for any cause".
- **Source:** two exits of `startAuto` (`if (stale()) return`) run after another cause has already taken over.
- **How it could be built wrong:** a reply finishes and `startAuto` waits for the voice file. Settings opens; the cover ends the work and sets `held` for the same reply. The old `startAuto` then resumes, finds itself stale and returns. If the record is cleared in a `finally`, or without asking whose record it is, the hold is gone and the reply is never read on return.
- **Likelihood:** rare in use (one file read; longer only at the first load of the speech code).
- **Test gap:** no row covers this moment. T15 (d) has a session whose audio still loads, and T14 covers the screen before the reply finishes.
- **Smallest correction:** say that only the start or session that set the record may clear it, for example by comparing the record object. Add one line to T15 (d) or T30 on the auto rig: the preparation is held, cover, release, return: exactly one `start`.

### N3. EDITORIAL, known-limitation: invariant 4 is wider than what the plan builds

- **Plan text:** "Nothing starts by itself in the tray or where the chat does not show."
- **Source:** the cover follows `chatSurface.hidden` only, which is Settings, Studio and the manager. `chatOnScreen.svelte.ts` knows two more full covers: the phone layout's sidebar layer (`DynamicGUI` with the sidebar open) and the Realm frame. `UtilityScreen` stays mounted and uncovered under both.
- **Steps:** on a phone or a window up to 1024 px, open the sidebar over the Hybrid screen; the reply finishes.
- **Likelihood:** occasional for the sidebar, rare for the Realm frame.
- **Outcome:** the reply is read under the sidebar, as today. Closing the sidebar shows Stop. Nothing is lost.
- **Why it does not block:** MC-16976 names three screens, and a sidebar opened for a moment over the chat is not one of them. Holding the reply there would be a new choice, not a correction.
- **Smallest correction:** add "or behind Settings, Studio and the manager" in place of "where the chat does not show", and one line in the known limitations. Invariant 3 has the same exception.

### N4. EDITORIAL: the merge notes for #3040 describe less than #3049 does

- `App.svelte` in #3049 gains two calls, not one: `installUtilityReplyNotices()` and `setReplyNoticeChatOpener(...)`. Neither is near our callback.
- On the desktop, `announceReply` now posts through `announceFinished` and no longer reads `isPageVisible()` itself. `isPageVisible()` still decides the notice there through `isChatOnScreen`, so section 6 stays right. T22 should use the exports of the merged version.
- If #3049 merges first, the "Dependency on #3040" paragraph and its PR body sentence are obsolete: finished Hybrid and Utility replies then do post a notice in the tray.

## New parts of r2, checked against source

**1. The record**
- `settled` is set and cleared where `outcome` is today: `settles()` with an open entry sets it, `cancel` and `ended` clear it, and its `final` consumes it.
- By reading, the unedited cases of `readAloudState.auto` hold: the T18 table, both T28 tables, "ended after a held revision", "a final event of another turn" and T25. None covers the screen, attaches Quick Chat or touches the tray, so `held` cannot arise in them.
- One slot is enough. A new send emits `cancel` before any event of the new reply, so two replies never need a record at once. The exception is a terminal event missed while away, and there overwriting is what T28 expects.
- A voice edit in the manager does not lose a hold: with no `live` and no `early`, the voice listener ends nothing. If a manual reading is live, it stops only that one.
- `leaveReading` and the detach are two calls. Both must stay silent while Quick Chat is attached or a move is pending; the plan and M4 cover it.

**2. The order of the checks**
- Read twice: not found. A session is handed over before the cover is asked, a `held` reply becomes `reading` before it starts, and a quiet or settled reply ends first.
- Never read when a ruling wants it: not found in the order itself. N2 is the one way to build it.
- Held for ever: not found. Every way out of the covered screen detaches it, sends `cancel`, attaches Quick Chat or uncovers it. `chatSurface.hidden` always turns false after the last cover closes.
- A `final` inside a move while Settings is still closing starts at once, because a pending move counts as `hybrid`. That is intended.

**3. The restart**
- Stale preparation: `startEarly` begins with `endAuto('cancel')`, which bumps `autoGen`. The first preparation then drops itself at its next `stale()` check and creates no reader.
- Two readers: not possible. The old reader is stopped in the same call, before the new work is stored.
- A `final` during the restart: the new work has no entry, so checks 3 to 5 pass and check 6 judges by Quick Chat. It is read once or not at all.
- The `cancel` at the start of the restart cannot destroy a record that matters. Early work without a session means that the reply is not settled, and the previous reply was cancelled by the send.
- A manual reading is untouched by it, as with today's `streaming`.
- Announced before Quick Chat opened, but behind Settings: the early work was already dropped by the cover, so nothing restarts and the reply is read at its end. That matches the table.
- Quick Chat's chunk still loading: the full screen counts as shown until Quick Chat attaches, and the restart runs then.

**4. Notices and PC means**
- `whileAsking` opens the wait and then calls the ask in the same step, and `park` posts inside that call. One microtask is enough to see the parked notice.
- Counting fits. `createAppDataAsker` opens one wait per card, and both `createPageRunKeepAlive` callers get the wrapped `wait()`. `begin`, `isHidden` and `holdSave` are untouched.
- Minimize (P5): `quick_chat_compact_leave` minimizes only when `enter` ran before, which the row does. No `AppManifest` limits app commands. The window size changes on the way, but only the sidebar block of `App.svelte` depends on it; `ChatScreen` stays mounted.
- Reveal: the single-instance handler calls `reveal_main_window` unless the app is quitting. A second launch of a visible window sends `false` again, which the leaf ignores.
- Login start (P8): `--autostart` starts the executable again as a child and exits, so the CDP target belongs to the child, not to the process the harness started. The child inherits the environment, and `login` answers `atBoot`.
- The native show and hide calls are the ones the plan lists. The chord and the tray's Quick chat item reveal before they emit `risu-quick-chat`.

## PR #3049

The merge points hold.

- `chatViewShowing()` is exported unchanged and calls `isPageVisible()`, so the new Hybrid and Utility notice follows the tray with no further work.
- `noteFinishedReply(result, shown)` runs after `deliverFinal` and does not read `delivered`, `quiet` or `isCurrent()`. A reply silenced by closing Quick Chat is still announced.
- It reads `shown.turn` and `shown.owner`. A new counter in `ShownRun` does not affect it.
- A click on its notice for the open conversation goes through `openFullChat`, which closes Settings. A held reply is then read once, as a return.
- HEAD and cd5b26ee64 merge without a conflict. Our predicate beside `isPageVisible()` lands a few lines from their `export`, so a small text conflict is possible there.

## Second look at the whole plan

- **Owner in a move:** `compactController` hides the layer before the native call in every path. Only `openFull` can follow `handOverReading()`, and a second press finds `view.shown` false.
- **Tray and closing:** the subscription that stays after the first attach also covers Home followed by the tray. `closed` with `quiet` silences the reply in each phase.
- **Generation, saving, keep-alive:** `quiet` reaches only the two emitting functions. `SendResult`, `persistSettled` and the keep-alive never see it.
- **Scheduled runs:** they emit no speech event. Run now sends no surface and ends a reading only as any new send does.
- **Emotion image:** `attachSideChatEmotion` reads `cancel` and `final`. `enterUtilityMode('hybrid')` does not take its short way while a side chat is open, so a Quick Chat send does not reach a side chat's novel view.
- **Other readers of `isChatOnScreen`:** the reply marks in `index.svelte.ts` should follow the tray, and do. `triggerAsk` and `commandShortcuts` need today's answer, and get it.
- **Readers of `subscribeFinalReplies`:** only `UtilityScreen` and `SideChatNovel`. No third listener is surprised by Quick Chat events.

## Maintainer questions

None.

## Non-blocking improvements (advisory)

- **Remove the limitation of N1 instead of naming it.** Keep the last `streaming` event while its reply is open and run the same restart when a move to the full chat ends. Benefit: "As the reply is written" works after expanding Quick Chat. Cost: one stored event and one more T33 row.
- **After the rebase on #3049**, add one assertion to T13 or T17: a reply silenced by Esc still reaches `noteUtilityReplyEnd` once. It pins invariant 5 for the notice.
- **Settings button of a notice:** state that the manager also opens when `openFull()` rejects. Today `App.svelte` ignores that promise, and after the change QC awaits it.

## Simpler path (advisory)

None found. The record removed the class behind S2. What remains (one record, a shown-surface function, one timer) is close to the smallest form of the rulings. The restart reuses `startEarly` and adds no mechanism.

## Evidence and artifacts

- **Read in full:** `readAloudState.svelte.ts`, `autoRead.ts`, `earlyRead.ts`, `QuickChatCompact.svelte`, `compactController.svelte.ts`, `UtilityReadAloud.svelte`, `UtilityReadingBar.svelte`, `hybridEntry.ts`, `chatOnScreen.svelte.ts`, `runKeepAlive.ts`, `utilityWaitingNotice.ts`, `utilityParkedQuestions.svelte.ts`, `appDataAsker.ts`, `conversationOpen.ts`.
- **Read in the relevant part:** `utilityConversation.svelte.ts` (send, events, keep-alive, reload, open), the `auto` suite (rig, T18, T25, T28), `chatSurface.svelte.ts`, `UtilityScreen.svelte`, `App.svelte`, `ChatScreen.svelte`, `DefaultChatScreen.svelte`, `player.ts`, `readAloud.ts`, `sideChatEmotion`, `triggerAsk.ts`, `commandShortcuts.ts`, `index.svelte.ts` (marks), `desktop_shell.rs`, `quick_chat_shortcut.rs`, `quick_chat_window.rs`, `login_launch.rs`, `lib.rs`.
- **Records:** MC-16970 to 16979, MC-14180 to 14182, MC-16465, `gates.md`, SIZING, GATE1, and the issues #2924, #2580 and #3050.
- **Taken from round 1, not checked again:** Tauri's default permissions, tao's `is_visible` and `is_minimized`, the voice code of 0.1.4 and 0.1.5, the mock runtime for TR1.
- **Not checked:** the seven locale texts (not written yet), and whether the `UtilityScreen.*` store mocks survive the new `chatSurface` import (the plan names this risk).
- **Side effects in the repository's git data:** I ran `git fetch` (it updates remote-tracking refs; `origin/main` is 628a8873e) and `git merge-tree --write-tree` (it adds unreferenced objects). No branch, index or working file changed.
- **Artifacts:** this file, and the diff of #3049 at `C:/Users/yoonc/AppData/Local/Temp/risu-b715/speakerown/gate1b-pr3049.diff`.
