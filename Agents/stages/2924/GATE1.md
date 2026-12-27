[REJECT]

# Gate 1, round 1: #2924 + #2580, PLAN r1

Reviewed: `Agents/stages/2924/PLAN.md` r1 (uncommitted) against source at 160e51bcb, worktree `speakerown`. Everything below is source reading. Nothing was run (machine rules of the brief), so no test, mutant or PC row was executed. File name: the brief asks for `REPORT.md`; the subagent write rule refuses that name, so this is `result.md`.

## Summary

The ownership design holds: R as the one owner, closing as the default with an announced move, `quiet` instead of moving the epoch, the tray leaf, and the native event. Two SUBSTANTIVE findings, both small to fix in the plan text and test list:

- **S1 (defect):** early reading that has not started yet can start in Quick Chat although Quick Chat is "On demand". That contradicts MC-16979 and MC-16970.
- **S2 (verification-gap):** the hold rule, as written, also holds a reply that was already settled (Stop, voice edited, replaced, closed). No test or mutant covers it, and the result would be text spoken a second time.

Six EDITORIAL findings, one Maintainer question. No finding concerns saved data, security or a stuck app.

## Findings

### S1. SUBSTANTIVE, defect, fix-in-this-PR: early work with no sentence yet starts in Quick Chat against Quick Chat's own setting

- **Governing contract:** MC-16979: "The setting of the view that is open when reading would start decides, not the view the message was sent from." The question put to the maintainer was exactly "a reply is still being written when you move ... and reading has not started". Also MC-16970: Quick Chat stays silent until it is chosen. MC-16975 protects only "a reading that has started".
- **Plan text:** section 1 table, first row, last column ("its reading, once started, goes on"); section 2 "Which level applies" ("Reading already begun, **or being prepared**, when the chat moves ... is not judged again"); A3 ("preparing, early" with Quick Chat "On demand": "One session goes on"); T8, phase "preparing". The same section treats early work with no sentence as "a new start" only at the final event, so the plan is inconsistent with itself.
- **Source:** `startEarly` in `readAloudState.svelte.ts` prepares the voice when `streaming` arrives, which is before any text (`announceStream` runs before `settleTurn` in `runSendWith`). `startEarlyReader` then polls every 250 ms and calls `open` at the first complete sentence. `open` calls `takeOver` and `prepared.open` with no level or surface check. The existing T18 table already names this state as its own column, `polling` (reader present, no session).
- **How a user gets there:** Read replies "As the reply is written", Quick Chat left at its default. Send in the full Hybrid chat, press the Quick Chat shortcut before the first sentence is complete. The window is the model's time to its first sentence, normally one to several seconds.
- **Likelihood:** occasional.
- **Expected:** silent in Quick Chat; Read aloud works.
- **Predicted:** the first sentence opens a session, and Quick Chat starts to speak by itself.
- **What is lost:** the user's setting is not respected and there is unexpected sound. One Stop ends it.
- **Affected scope:** R (`startEarly`/`open` and the Quick Chat attach), A3, T8.
- **Closure condition:** the plan states that early work with no session is judged again when Quick Chat becomes the shown surface. A required test shows both cases for a reply in the `preparing` and `polling` columns when Quick Chat attaches: (a) Quick Chat "On demand": no session, silent, also after the final event; (b) Quick Chat "After each reply": read once after the final event. A mutant that keeps the early work alive must fail (a). Sessions that already exist (`open`, `heard`) go on as planned.
- **Smallest correction (one option):** on a Quick Chat attach, drop early work whose `entry` is null without settling the reply. This is the rule the plan already uses for the cover. The final event then judges by the surface shown. The other direction (Quick Chat to full) needs nothing: Quick Chat can reach "streaming" only when Read replies has it.

### S2. SUBSTANTIVE, verification-gap, fix-in-this-PR: nothing requires that a settled or quiet reply is not held behind the three screens

- **Governing contract:** MC-16463 (Stop during early speech counts for the whole reply), MC-16465, MC-16971/16977 (quiet replies), and plan invariant 4. This is failure scenario 2 of the brief: heard text spoken again through the held reply.
- **Plan text:** "held when it finishes, unless its early reading is already heard" (table) and "A `final` with **no heard reading** holds the reply" (section 1). After a Stop there is no heard reading any more, only `outcome`, so both sentences read literally hold the reply. The plan says only that "`outcome` still means 'this reply was dealt with before its final event'". It never says that `outcome` or `quiet` is asked before the cover.
- **How a user gets there:** "As the reply is written" is on, the first sentences are heard, and the user taps Stop, then opens Settings or the manager (for example to change the reading level) while the reply is still being written. The reply finishes there and the user returns. The same happens when the user edits the voice in the manager while an early reading is heard: `endAuto('voice')` settles the reply because `heard` is true, and the final then arrives while covered. A third path: Read aloud replaced the early reading.
- **Likelihood:** normal to occasional.
- **Expected:** silent on return.
- **Predicted, if built from the hold rule as written:** the reply is read from its start on return, including the part already heard and stopped, and requested again from a paid voice.
- **Missing evidence:** T14 and T15 never have an `outcome`. T30 lists the ends of a hold that exists, not a hold that must not be made. No existing suite covers the screen. M33 to M36 would all be killed by an implementation that has this defect.
- **Affected scope:** `onFinal` in R, plan section 1, T15 or T30.
- **Closure condition:** the plan states the order in `onFinal` (quiet, then `outcome`, then hand-over, then cover/hold). A required test row covers: heard early reading ended by Stop, by a voice edit, and by Read aloud, then covered, then final, then return: nothing is read. The same for a `quiet` final while covered (tray with Settings open, shown again). One mutant that asks the cover before `outcome`, and one that holds a quiet final, must fail it.

### E1. EDITORIAL, known-limitation or wording: A17 names tests that do not show its claim

A17 says "a scheduled run ... while a reply is read: the reading is not touched", carried by T4 and T7. Both use `sendUtility` with no surface. That is Run now, not a scheduled run (`scheduledRun.ts` does not use `sendUtility`). A Run now send in the open conversation also does touch the reading: `runSendWith` calls `invalidateSpeech('new-send')` for every send, and `cancel` ends the reading, as today. I checked the scheduled path by reading: `reloadOpenConversation` does not call `invalidateSpeech`, and nothing in `scheduledRun.ts` emits a speech event, so the acceptance line itself holds. Correction: word A17 as "starts nothing and does not take the speaker; a Run now send ends the reading like any new send". Preferably add one cheap assertion that `reloadOpenConversation` during a reading emits no speech event.

### E2. EDITORIAL: "Stop all speech" is missing from the manual-start fix

Section 1 bumps the new stop generation in `stopManualOfPage()`. `stopAllReading()` does not call that function, so the bar's second Stop still would not stop a manual start during "Getting the voice ready". Rare (the time of one voice-file read) and harmless, but the plan says "a Stop". Bump it in both, and let T20 press both buttons.

### E3. EDITORIAL: "All asks go through this wait" is true for Hybrid and Utility runs only

`onUserWait` is set only in `utilityConversation.svelte.ts` (the tool loop and the app-data asker). A tool approval or a trigger's question in a roleplay chat posts no notice in the tray, as today. Say so in section 6 and in the PR body. See the Maintainer question.

### E4. EDITORIAL, known-limitation: the reload query misreads a window that was minimized and then closed to the tray

On Windows `is_visible` is `IsWindowVisible` (true for a minimized window) and `is_minimized` is `IsIconic` (tao 0.38.0). A window minimized first (Esc in Quick Chat does that) and then closed from the taskbar is hidden and still iconic, so "not visible and not minimized" answers "not in the tray". The event is right; only a page reload in that state reads wrong. Rare, no data at stake. Either limit the minimized exception to macOS, the only platform that needs it, or add a line to the limitations.

### E5. EDITORIAL: PC rows name no way to reveal and to minimize

`measure_desktop_shell` knows `close`, `quit`, `state` and `login`; there is no reveal action. P4, P7 and P8 need one (a second launch of the test build works: single-instance calls `reveal_main_window`). P5 needs a minimize that is not Esc in Quick Chat, because that stops the sound, and no capability file grants `allow-minimize`. Name both means before the run. T18 carries A10 if P5 cannot run.

### E6. EDITORIAL: the remount limitation is wider than the language

The limitation line covers a language change only. `ChatScreen.svelte` also swaps the branch that holds `DefaultChatScreen` on a theme (`waifu`) or shell change made in Settings. That unmounts `UtilityScreen` behind Settings, which ends the reading and drops a held reply. Rare; extend the line. Ordinary setting changes are safe: `rebuildEpoch` keys only the chat rows.

## Maintainer questions

1. MC-16973 says "waiting questions ... post a system notice while the window is in the tray". The plan and the grilling read this as questions of Hybrid and Utility chats. A tool approval or trigger question in a roleplay chat posts no system notice anywhere today, and would still post none in the tray. Is that intended for this ticket? Options: leave as today and name it in the PR body; or build it (later or here). This does not affect the voice stages, S1 or S2.

## Non-blocking improvements (advisory)

- `waitInTray`: two waits can overlap (parallel app-data questions). If the first ends while the second still waits, its notice closes and none remains. Counting waits instead of posting per wait avoids it.
- Quit hides the window, so a question that waits at that moment posts a notice just before the app exits. On Windows the `utility-waiting-` group is removed at exit. No action needed beyond knowing it.
- On macOS and Linux the "missed while the app was closed" toast is still shown unseen in the tray (`host === null` branch of `scanReminders`). It is outside A15's wording.

## Checked and found sound

**Scenario 1, owner in a move**
- `compactController.openFull` does hide, native leave, then `openFullChat`, as the plan describes.
- The only callers that end the layer are Esc, X, `restore` on a failed chunk, and `openFull`. Only `App.svelte` calls `openFull`; `leaveCompact` has no caller. So "closing is the default" is right.
- `openFullChat` calls `closeManager()`, so awaiting both promises before opening the manager is necessary, and it is planned (M21, M40).
- `chatSurface.hidden` turns false only after the flush, so "attached and not covered" is the correct end of a move.

**Scenario 2, second request or repeat**
- The hand-over path of `onFinal` keeps the session, and the cover rule leaves a heard session and its reader alone.
- The repeated request after an unheard, covered preparation is disclosed, and it does not breach #2924, whose line is about ranges already played.
- The gap is S2.

**Scenario 3, sound in the tray or after closing**
- The counter copied into `ShownRun` before the first await covers "Enter, then Esc".
- `final` is still emitted, so a quiet reply is still delivered to other listeners.
- The subscription that stays after the first attach covers Home followed by the tray.

**Scenario 4, generation and saving**
- `deliverFinal` and `announceStream` are the only surface filters; neither feeds the `SendResult`.
- `sideChatEmotion` reads `final` and `cancel` only, so `quiet` cannot change it, and moving the epoch would have (M13 is a real mutant).
- `createRunKeepAlive` gets its hidden state only through `isHidden` and `onVisibility`, which stay unchanged.

**Scenario 5, tray state**
- `isTauriDesktop` boot block, `core:default` in `migrated.json`, and `is_visible` and `is_minimized` marked default in Tauri 2.13.1's `build.rs`: no new permission is needed.
- The only window hide or show calls in Rust are the two in `AppEffects` and the one in `Revealable`. The Quick Chat window commands never show or hide.
- tao re-hides a hidden window after a maximize, so `maximizeAtBoot` does not falsify a login start.
- Listener first, query second, and "an event wins" is the correct order. A failed query reading as visible is the safe side.

**Scenario 6, notices**
- The parked question posts its notice synchronously inside the ask, so one microtask is enough to yield to it.
- `triggerAsk` asks `isChatOnScreen` three times and `commandShortcuts` once. All need the tray-free predicate, and the plan names both files.
- `isPageVisible()` is the right place for #3040, which is still open.

**Scenario 7, `begun()` on every session**
- `begunCount` already exists in `createSession` for all sessions; exposing it changes no behaviour.
- `reported()` answers `running` whenever the intent is to play, so the phase cannot tell heard from unheard. The premise holds.
- Manual reading uses `manualReader.ts`, not this player, and is untouched.
- The fakes in `readAloudState.auto` have no `begun`; they never cover the screen, so those cases can pass unedited.

**Tests, mutants, stages**
- The base failures stated for T1, T3, T4, T6, T14, T20, T27 and TR1 follow from the source. T15 (a) to (c) and (e) are correctly labelled guards.
- M1 is well chosen: `resolveVoice` alone would let `after-reply` pass for early reading.
- The other mutants die in the named tests by reading. M4 needs both the detach and `leaveReading`, which `UtilityScreen` runs as separate teardowns.
- The stage order is buildable.
- Tauri's mock runtime implements hide and show, and `native_import.rs` already uses `mock_builder`.

**Acceptance lines**
- Both issues are met by the plan once S1 and S2 are closed. The macOS and Linux gap is recorded, and automatic reading is off there by default (MC-16970).
- MC-14182 item 2 and MC-14725 were not used as criteria.

## Simpler path (advisory)

The design keeps four separate facts about one reply: `outcome`, the remembered finished reply, the held reply, and `quiet`. S2 comes from that split: two of them can disagree, and only the order of the checks decides. One record per reply, for example `{ turn, state: open | settled | held, notice, event }`, with every cause writing that one state, would remove the class: a settled reply could not be held, and "used once" would be the change from held to settled. It stays inside R and needs no change elsewhere. It is not required for approval. Otherwise none found; the 5-second timer and the shown-surface function are about as small as this allows.

## Evidence and artifacts

- Opened in full or in the relevant part:
  - Voice and screens: `readAloudState.svelte.ts` and its `auto` suite, `UtilityScreen.svelte`, `UtilityReadAloud.svelte`, `UtilityReadingBar.svelte`, `QuickChatCompact.svelte`, `ManagerAssistantVoice.svelte`, and in speech/ `player.ts`, `playerModel.ts` (`reported`), `autoRead.ts`, `earlyRead.ts`, `readAloud.ts`, `manualReader.ts`, `voiceResolve.ts`, `voiceView.ts`.
  - Page structure: `App.svelte`, `ChatScreen.svelte` and `DefaultChatScreen.svelte` (branches), `chatSurface.svelte.ts`, `hybridEntry.ts`, `compactController.svelte.ts`.
  - Engine and notices: `utilityConversation.svelte.ts` (send, events, keep-alive), `runKeepAlive.ts`, `sideChatEmotion`, `chatOnScreen.svelte.ts`, `replyNotice.ts`, `triggerAsk.ts`, `commandShortcuts.ts`, `reminderTimer.ts`, `utilityWaitingNotice.ts`, `utilityParkedQuestions.svelte.ts`, `appDataAsker.ts`, `toolAuthorize.ts`, `runNowAction.ts`, `scheduledRun.ts` (by search).
  - Native: `desktopShellNative.ts`, `bootstrap.ts` (desktop block), `desktop_shell.rs`, `quick_chat_shortcut.rs`, `quick_chat_window.rs`, `lib.rs` (single-instance), capability files; locked Tauri 2.13.1 and tao 0.38.0 sources.
- Records: MC-16970 to 16979, `hvearly.md`, MC-14182 and MC-14183, `gates.md`, SIZING, GRILLING, both issues.
- Not checked: the voice code of the 0.1.4 and 0.1.5 tags, `UtilityScreen.autoRead` and `earlyRead` suites line by line, the ui-copy rules for the two new strings beyond their truth, tao's macOS claim about minimized windows.
- Artifact: this file only. No repository change.
