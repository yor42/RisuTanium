STATUS: PLAN READY

# Plan r2: #2924 (HV-TTS-08) + #2580, one speaker for Quick Chat and the Hybrid screen, and the tray signal

Base 160e51bcb (`claude/speakerown`), Tier 2, critical contract `playback-cancel-lifecycle`. Short names: **R** = `src/lib/Utility/readAloudState.svelte.ts`, **U** = `src/ts/process/utility/utilityConversation.svelte.ts`, **QC** = `src/lib/QuickChat/QuickChatCompact.svelte`, **speech/** = `src/ts/process/utility/speech/`.

## Summary

- R stays the only owner of the speaker. It learns which surface shows the chat (`quick-chat` over `hybrid`, none in the tray or behind Settings, Studio and the manager). A move between surfaces ends nothing that has started. Leaving, closing and the tray end a reading.
- Behind those three screens a heard reading goes on to its end. A reply that finishes there unheard is held in memory and read once on return (MC-16976).
- New in r2 (Gate 1 finding S1): early reading without a session yet is judged again when Quick Chat opens (MC-16979).
- New in r2 (Gate 1 finding S2): R keeps one record per reply (`settled`, `reading`, `held`) instead of three separate facts, and the plan fixes the order of the checks.
- The reply events gain one boolean, `quiet` (MC-16971): closing Quick Chat, or the tray, marks the reply being prepared or written. It is still written, saved and announced, but never read by itself.
- Rust emits one event after the window was really hidden or shown. One page leaf holds the tray fact, and `isPageVisible()` reflects it.
- No format change, no migration, no new command. Two `en.ts` keys added, one dead key removed.
- No product question is open. Questions in roleplay chats stay as today; their notices are #3050 (MC-16973, scope cut).

## Changes from r1

| Change | Why |
|---|---|
| Early work without a session is judged again when Quick Chat attaches: section 1 (table, "Quick Chat opens before the first sentence"), section 2, A3 narrowed, A21, T8 narrowed, T33, M43, M44 | Finding S1 |
| One record per reply replaces `outcome`, the remembered reply and the held reply; the order of the checks is written down: section 1, invariant 4, A22, T34, M41, M42 | Finding S2 and "Simpler path" |
| A17 and T7 reworded; T7 gains the scheduled-run assertion | E1. r1's T7 said nothing about the running reading, which a Run now send in the open conversation ends |
| "Stop all speech" also bumps the stop generation; T20 presses both buttons | E2 |
| Section 6 says which questions are covered | E3, Maintainer question |
| `waitInTray()` counts the open waits; one row in T24 | Advisory point 1 |
| PC rows name how to reveal, minimize and start at login | E5 |
| Known limitations: six lines added, the remount line widened | E4, E6, advisory points 2 and 3, and the edges of finding S1 |

## Sizing facts corrected

| Sizing says | Source says | Effect |
|---|---|---|
| The needs-you notice through `createPageRunKeepAlive` can follow the tray | `notifyReply` does nothing without the Android host (`replyNotifications.svelte.ts`, `mayPost`). On the desktop the only waiting notice is `utilityWaitingNotice.ts`, and it is posted only for a question no screen can ask. A question asked while a Utility surface is mounted posts nothing on Windows | Following the tray in the keep-alive would post nothing. Section 6 posts through the desktop notice instead |
| Quick Chat's chord goes through `reveal_main_window` | `open_quick_chat` calls `on_press`, which calls `reveal` directly | The signal must sit in the window's show step, not in `reveal_main_window` |
| (MC-16972's question) a reply that finishes behind Settings is not read today | `App.svelte` hides the chat surface with `display: none` and keeps `ChatScreen`, so `UtilityScreen` stays mounted behind Settings, Studio and the manager, and does read | A covered screen is not a surface that shows the chat. MC-16976 rules on it |
| Voice files written by 0.1.3 to 0.1.5 | 0.1.3 has no voice file. 0.1.4 (origin tag, 5c72b686f) and 0.1.5 have it. The local tag `v0.1.4` is an unrelated upstream tag | Compatibility is checked for 0.1.4 and 0.1.5 |

## Requirements and scope

In scope: every acceptance line of #2924, #2580 for its two consumers here (voice, notices), MC-16970 to MC-16979, and MC-14182 item 3 unchanged.

Out of scope:
- The "has replied" notice of Hybrid and Utility chats and the click on it: #3040.
- The resident-run predicate that #2580 names as a second consumer. The leaf gives it the fact; nothing reads it here.
- Character speech (`tts.ts`) in roleplay chats.
- Side chats. They keep sending as `hybrid` and behave as today.

**MC-16973 "finished replies": what we owe.** For roleplay chats, only the tray state in `isPageVisible()`: `isChatOnScreen` then answers false in the tray, the existing code marks the chat and calls `announceReply`, and that posts the web notification under the existing opt-in. For Hybrid and Utility chats #3040 owns the notice, and it needs nothing from us beyond `isPageVisible()`. See the dependency under Risks.

## Approach and stages

### 1. Who owns the speaker

R keeps one `live` reading and one `early` work item. New in R:

- **Attached surfaces.** `attachAutoReading(subscribe, options)` keeps its name and first argument. `options` is `{ surface, quiet }`, defaulting to `hybrid` and a no-op, so existing tests keep compiling. R counts attachments per surface.
- **`shownSurface()`**: null in the tray; else `quick-chat` while it is attached; else `hybrid` while a move to it is pending, or while it is attached and not covered; else null.
- **`coverReading(covered)`**: `UtilityScreen` stays attached behind Settings, Studio and the manager and reports `chatSurface.hidden` through an effect declared before the attach effect. The value matters only while Quick Chat is not attached and no move is pending.
- **`handOverReading()`**: Quick Chat calls it just before it opens the full chat. It covers the gap in `openFull`. Its promise resolves when the move has ended.
- **One record per reply**, in place of today's `outcome`. It says what automatic reading still owes one reply. In memory only.
- **One stop generation for manual starts.** `stopManualOfPage()` also bumps it, `stopAllReading()` bumps it too, and `startReadAloud` wraps `currentContext` so an overtaken start resolves as `dropped`. Today a Stop, or leaving the screen, during "Getting the voice ready" does not stop the start, because no reading object exists yet.

**The record.** At most one exists. No record means that nothing is decided and the final event is judged normally.

| State | Meaning | Carries | Becomes |
|---|---|---|---|
| `settled` | Dealt with before its final event (what `outcome` means today) | the held notice, if any | gone at its `final` (the notice shows), `ended`, `cancel` or `closed`, or when another reply takes the record |
| `reading` | Finished; being prepared or read | the final event | `held` when a cover comes and nothing was heard; otherwise gone when that preparation or reading ends, for any cause |
| `held` | Finished, waits for the return | the final event | `reading` on return; gone at the ends listed below |

*Why a record and not separate facts.* It replaces three facts with one variable. A settled reply cannot also be held, and "read once" is the change from `held` to `reading`. The unedited cases of `readAloudState.auto` keep passing by reading: `settled` is set and cleared exactly where `outcome` is (T18 table, T28), and `held` needs a cover, which they never make. `quiet` stays on the event: it is decided in U for a send that may have no turn yet, so R could not name the reply.

**The order of the checks.** This is the only place where the facts meet.

`final`:
1. `quiet`: end early work, clear the record, stop here.
2. The record is `settled` for this turn: clear it, show its notice, stop here.
3. Early work of this turn has a session: hand it over; the record becomes `reading`.
4. The full screen is attached but covered, no other view shows the chat and the window is not in the tray: end other automatic work; the record becomes `held`.
5. No view shows the chat: end other automatic work, nothing more.
6. Start with the shown surface; the record becomes `reading`.

`streaming`: `quiet`, then "no view shows the chat"; both ignore it. Otherwise early reading starts.

The cover: Quick Chat attached or a move pending, nothing. A heard reading, nothing. Otherwise unheard work ends as `leave`, and a record in `reading` becomes `held`. A `settled` record is not touched.

What each event does:

| Event | Automatic | Manual | Reply still being prepared or written |
|---|---|---|---|
| Quick Chat attaches over the full screen | goes on | goes on | early reading with a session goes on; without one it is judged again (below) |
| `hybrid` detaches while Quick Chat is attached or a move is pending | goes on | goes on | nothing |
| `hybrid` detaches otherwise (Home, a roleplay chat) | `endAuto('leave')`, as today | stopped, as today | as today: read once at the end if nothing was heard and the chat shows again |
| Settings, Studio or the manager covers `hybrid` | heard: goes on. Not heard yet: stopped, and a finished reply is held | goes on, also while preparing, as today | held when it finishes, unless it is settled or its early reading is already heard |
| The cover is removed, or Quick Chat attaches over it | a heard reading goes on; a held reply is read once | goes on until an automatic reading replaces it, as today | nothing starts before the reply finishes |
| Quick Chat detaches after `handOverReading()` | goes on | goes on | nothing |
| Quick Chat detaches without it (Esc, X) | `endAuto('closed')` | stopped | `quiet` |
| The window goes to the tray | `endAuto('closed')` | stopped | `quiet` |
| The window is shown again | nothing starts | nothing | nothing |

**Quick Chat opens before the first sentence (MC-16979).** Early work polls the reply from the moment it is announced, but opens its session only at the first complete sentence. Until then nothing has started. When Quick Chat attaches and becomes the shown surface, R therefore starts early work without a session again from its stored `streaming` event, now with Quick Chat's level; the old preparation or polling is dropped, and nothing was requested by it.

- Quick Chat "On demand" or "Off": refused, silent, also after the final event.
- "After each reply": refused for early reading, and read once after the final event.
- "As the reply is written": read while it is written, as chosen.

A session that exists goes on (MC-16975). The way from Quick Chat to the full chat needs no such step: early work in Quick Chat means that Read replies allows it too.

**Closing is the default, moving is the exception.** `compactController` handles Esc and is in the eager graph, so it cannot call R. The component can: its teardown runs for every way out, and only the "Open full chat" button and a notice's settings button announce a move. A new way out added later therefore silences instead of leaving a voice with no Stop.

**The gap in `openFull`.** The layer is removed, the native call is awaited, then the screen opens and may load its chunk. `handOverReading()` marks a move and starts one timer of 5 seconds. The move ends when Quick Chat is gone and `hybrid` is attached and not covered; a new Quick Chat attach ends it too. If the timer fires first with nothing attached (the chunk failed, or the page landed elsewhere), R stops the manual reading and calls `endAuto('leave')`. If it fires with `hybrid` attached but still covered, the rule for a covered screen applies. While the move is pending the listener stays subscribed, so a `final` inside the gap still reaches the open reader. A reading without a Stop lasts at most 5 seconds and normally a few frames. If `UtilityScreen` is already attached and uncovered below, there is no gap.

**`UtilityScreen` mounted below the layer.** Both are attached and `quick-chat` wins. Closing Quick Chat runs `closed` even though `hybrid` stays attached, so MC-16971 holds. The subscription is shared, so no event arrives twice.

**Behind Settings, Studio and the manager (MC-16976).**

*Heard* means that the session has handed an item to playback (`begun() > 0`), the test MC-16465 already uses. The phase cannot serve: it says "playing" while the first audio still loads.

- **A heard reading goes on to its end.** For a reply that is read while it is written, the reader keeps polling, so its later sentences and the final flush are spoken too. Its `final` closes the open reader as usual and nothing is held. Editing that voice in the manager still ends the reading, as today.
- **A reading that is only being prepared is stopped, and its reply waits.** If the reply is finished, it is held. If it is still being written, the early work is dropped without settling the reply. On return the preparation starts again, so a first sentence that was already requested is requested a second time; none of it was heard.
- **While covered nothing starts by itself.** A `streaming` event is ignored. A `final` that passed checks 1 to 3 holds the reply. If the user returns before the reply is finished, early reading does not resume: the reply is read once when it finishes.
- **On return** the held reply goes through the ordinary automatic start once, with the surface shown then, and with the voice and levels as they are then. If that view may not read by itself, it stays silent and the hold is over.

The record turns from `held` to `reading` before the start, so a hold is used only once. It ends without a reading at:

| End | Through |
|---|---|
| A new send, New conversation, another conversation opened | the `cancel` event |
| Another assistant or mode | `isCurrent()`, asked on return |
| Leaving the Hybrid screen | the detach (`leave`) |
| The tray; Quick Chat closed | `closed` |
| Read aloud of that reply, or of another one | `replaced`. No Read aloud button can be used while a reply is held, so this concerns the reading that begins on return |
| A reload | the hold is not stored |

**A completed report stays silent.** A hold is made only from a `final` event that passed checks 1 to 3, received in this page session while `hybrid` is attached and covered, or from a finished reply whose reading was being prepared when the cover came. A reply that finishes while the screen is not mounted, an opened conversation and a mount give no hold.

**Quick Chat over Settings.** Its shortcut works there, and Quick Chat shows the conversation, so its attach counts as a return: a held reply is judged by Quick Chat's choice (default "On demand": silent, and not read later), and a heard reading goes on with the Stop bar. Closing Quick Chat with Esc or X is `closed`, whatever lies below: the sound stops, and a reply still being written stays silent (MC-16971). "Open full chat" closes Settings and the reading goes on; the move keeps a reading in preparation alive until the cover is gone.

**The settings button of a notice** covers the full chat after the move has ended. From then on the rules above apply to a running reading: heard, it goes on behind the settings.

**Causes of `endAuto`.** The list gains `closed`. It clears the record, like `cancel` and `ended`, because `quiet` already decides the reply. The cover uses `leave` for a reading nobody heard. `leave`, `stop`, `replaced`, `voice`, `hidden`, `outside`, `failure`, `revision`, `cancel`, `ended` and `final` keep their meaning, and `settles` is unchanged for them. Every cause clears a record in `reading` or `held`; only the cover then sets `held` again. A failure notice held for a reply is dropped by `closed`.

Two hybrid mounts keep today's rule (one leaving ends the reading); T28 in `readAloudState.auto` pins it.

### 2. The reply events

- `deliverFinal` and `announceStream` accept any named surface instead of only `hybrid`. A send with no surface (`runNowAction.ts`) stays silent, so scheduled work never takes the speaker.
- QC sends with `surface: 'quick-chat'`.
- U gains a counter and `quietLiveReply()`, which bumps it. `runSend` copies the counter into `ShownRun` where it builds that literal, before any await. `streaming` and `final` carry `quiet: true` when the counter moved since. This covers a send closed while still preparing, which "Enter, then Esc" reaches.
- R ignores a quiet `streaming`. On a quiet `final` it ends early work, clears the record, holds nothing and starts nothing.
- `isCurrent`, the epoch, `cancel` and `ended` are untouched. Moving the epoch instead would also have dropped the side chat's emotion image after a tray close.
- **No surface on the events.** `sideChatEmotion` ignores `quiet` and its code does not change. A Quick Chat send cannot reach a mounted novel view: `enterUtilityMode('hybrid')` leaves a side chat, and the side-chat layer hides when none is open.

**Which level applies.** The surface is read once, when the event or the tap arrives, and is passed to the preparation.
- Sent in full, finished in Quick Chat: Quick Chat's choice.
- Sent in Quick Chat, finished in full: the full screen's choice.
- A reading that has a session when the chat moves between the two surfaces: goes on and is not judged again (MC-16975).
- Early work without a session when Quick Chat opens: judged again at once, by Quick Chat's choice.
- Early work that had no sentence yet at the final event is a new start, judged by the surface shown then.
- A held reply is a new start on return, judged by the surface shown then.

### 3. Where Quick Chat's level is applied

- `voiceResolve.ts` exports one function for the effective level of a binding on a surface (the lower of `mode` and `quickChat` for `quick-chat`). `resolveChecked` uses it instead of its inline line.
- `autoRead.ts`: input gains `surface`. `prepareVoice` applies `admits` to the effective level, not to `binding.mode`, and passes the surface on. After reply needs at least `after-reply`; early needs `streaming`. A refusal here stays `off`: silent, as today. The set of notifying reasons is unchanged, and those causes are reached only once the opt-in for this surface is known (MC-14183).
- `readAloud.ts`: `readAloudTurn` input gains `surface`. `previewVoice` is unchanged.
- **Manual with Quick Chat off.** The present text, "Read aloud is off for this assistant.", would be false when only Quick Chat is off. The resolver answers `surface-denied` for a manual tap when the assistant itself allows reading, and that reason gets its own text. No action button.
- **Settings select.** Quick Chat offers all four levels. `readBinding` accepts only those four, so "kept" can no longer occur. `levelChoice`, `LevelChoice` and the `kept` option are removed.
- **When the Quick Chat level is higher than Read replies** (MC-16979), one line shows below the existing help. `sectionView` answers it as a boolean from `levelRank`, so the component holds no rank logic. It follows both selects and is absent when no binding is stored. While it shows, the select's `aria-describedby` names the help and the line. The "As the reply is written" help still shows from Read replies alone: Quick Chat can only reach that level when Read replies has it.
- A copied assistant keeps its clamp to On demand.

**Compatibility (MC-350).** The file format is unchanged: `quickChat` has accepted these four values since 0.1.4. A file from 0.1.4 or 0.1.5 reads as before, and its default `manual` keeps Quick Chat silent (MC-16970). A higher value read by 0.1.4 or 0.1.5 is valid there. Their select shows "Another setting (kept until you change it)", their Quick Chat does not read, and the full screen ignores the value. Nothing is rewritten unless the user changes that select.

### 4. The Quick Chat UI

- **Stop bar:** `UtilityReadingBar` as it is, between the turns and the composer.
- **Read aloud and notice row:** `UtilityReadAloud` as it is, under the same condition as the full screen: Hybrid, a bound assistant, a finished assistant turn with text. The turn key must equal the full screen's, so QC adds the offset of its ten-turn slice to the index before it reads `turnMeta`.
- QC also runs `watchReadingContext`, like the full screen.
- The composer gets `data-reading-return`, so a keyboard Stop before the reply has a button returns focus there. A tap still does not.
- **Two copies in the page.** With `UtilityScreen` mounted below, each marked element exists twice, and the inert copy comes first in the DOM. The focus helpers in R skip any element inside `[inert]`. Without this, keyboard focus is lost.
- The notice of the last reply is added to the auto-scroll dependencies, so it is not hidden below the edge. A notice on an older reply does not scroll.
- **Notice buttons.** "Try again" reads with the surface shown now. "Set up voice", "Fix voice" and "Voice settings" would open the manager behind the layer. QC therefore passes `UtilityReadAloud` a step that runs first: `handOverReading()`, then `onopenfull()`, then both are awaited. The manager then opens over the full chat, and closing it returns to the reply (MC-16978). If the full chat never appears, the manager opens after 5 seconds. `App.svelte` returns the promise of `openFull` for this.
- "Speech settings" and the browser voice picker belong to Android and Node pages and do not occur here.

### 5. The native signal (#2580)

**Rust.** `desktop_shell.rs` gains the constant `desktop-window-hidden` and two helpers for the main window: hide, then emit `true`; show, then emit `false`. Each emits only after its window call succeeded. Used by:
- `Effects::hide`: close to tray, and both Quit paths.
- `Effects::show`: the end of a login start.
- the `show` step of `Revealable for WebviewWindow`: tray click, second launch, macOS reopen, tray navigation, the tray's Quick chat item and the chord.

`reveal`, `on_press` and their tests keep their shape. The shown event goes out before the Quick Chat event. No state is added in Rust and no command is added.

**Page.** `src/ts/desktopShell/trayState.svelte.ts` is a leaf with no app imports: the reactive `inTray()`, `setInTray()` and `onTrayChange()`. A repeated value notifies nobody. `followTray()` in `desktopShellNative.ts` does this in order:
1. Register the listener.
2. When registration has resolved, ask the window. In the tray means not visible and not minimized; macOS reports a minimized window as not visible. Both permissions are in Tauri's default set.
3. Apply the answer only if no event has arrived since step 1.

A hide before the listener exists is caught by the query; one after it is caught by the event. A login start emits nothing and is answered by the query. A reloaded page runs the same steps.

If the query or the registration fails, the page logs it and assumes the window is visible, which is today's behaviour. The opposite would silence voice for the whole session.

`bootstrap.ts` calls `followTray()` in the existing desktop block, not awaited, before the Quit registration.

### 6. Who reads the fact

| Reader | Change |
|---|---|
| R | On hide: `quiet`, stop manual, `endAuto('closed')`. `shownSurface()` is null in the tray. The subscription is made at the first attach and stays, so a reading behind Settings is stopped too, and a held reply is dropped |
| `chatOnScreen.svelte.ts` | `isPageVisible()` is false in the tray and stays reactive. `chatViewShowing()` follows because it calls it. Marks are cleared when the window is shown |
| `reminderTimer.ts` | The default `isVisible` includes the tray. On Windows the host already answered this; the change is for macOS and Linux |
| `utilityWaitingNotice.ts` | New `waitInTray()`, below |

**A waiting question in the tray.** `createPageRunKeepAlive` wraps only `wait()`: it also starts `waitInTray()` and ends it with the wait. `waitInTray()` posts the existing desktop notice while the window is in the tray and closes it when the window is shown or the wait ends. It decides one microtask after the wait began, and posts nothing while another waiting notice stands, so a question that no screen could ask is not announced twice. Open waits are counted: one notice stands while at least one wait is open.

Every question of a Hybrid or Utility run goes through this wait: the token cap, deletion of the oldest chat, tool approvals and app-data approvals. A tool approval or a trigger's question in a roleplay chat does not (`onUserWait` is set only in U) and posts no system notice, as today. See Open items.

`isHidden`, `onVisibility`, `begin` and `holdSave` are passed on unchanged. The keep-alive token and the save hold therefore cannot see the tray.

**Readers left alone:**

| Reader | Why |
|---|---|
| Save on hide, `hiddenReplySaveGuard`, sync, indexing | They read `visibilityState` themselves; a run in the tray must go on |
| `scheduledRun.ts` gates | A tray PC must keep running schedules |
| `runNotices.ts` | In-app toasts, not system notices (see Risks) |
| `pauseNotify`, `scheduleToolReport` | They post without asking for visibility |
| `ttsBridge.ts` and the keep-alive | Android only |
| `triggerAsk.ts`, `commandShortcuts.ts` | They decide whether a command may run, not whether a notice is posted |

The last row needs one small export. Both ask `isChatOnScreen`, so after the change a trigger's question raised in the tray would be refused instead of waiting for the user. `chatOnScreen` therefore exports a second predicate with today's answer, without the tray, and these two call it.

### 7. Lazy graph

R and QC import no speech file. R gains only the leaf; U reaches the leaf through `utilityWaitingNotice`, already in its graph, and the leaf touches no window at load. `utilityConversationNodeLoad.test.ts` must stay green unchanged. `speechLazyGraph.test.ts` gains the same check for QC.

### Stages

| Stage | Content | Depends on |
|---|---|---|
| S1 | Rust event, `trayState`, `followTray`, bootstrap | none |
| S2 | Levels per surface, `begun`, settings select and its line, `en.ts`; the translator then fills seven locales | none |
| S3 | Notices: `chatOnScreen`, its two callers, reminders, the waiting notice | S1 |
| S4 | Events with `quiet`; ownership in R; `UtilityScreen` | S1, S2 |
| S5 | QC and the notice buttons, `App.svelte` | S4 |

S1 and S2 share no file. S3 and S4 both edit U, in different functions, and run one after the other.

## Expected files

| Stage | Files |
|---|---|
| S1 | `src-tauri/src/desktop_shell.rs`, `quick_chat_shortcut.rs`; `src/ts/desktopShell/trayState.svelte.ts` (new), `desktopShellNative.ts`; `src/ts/bootstrap.ts` |
| S2 | `speech/player.ts` (`begun` on every session), `voiceResolve.ts`, `autoRead.ts`, `readAloud.ts`, `voiceView.ts`; `src/lib/Manager/ManagerAssistantVoice.svelte`; `src/lang/*.ts` (8); a one-word caller edit in R (`surface: 'hybrid'`) until S4 |
| S3 | `src/ts/process/chatOnScreen.svelte.ts`, `triggerAsk.ts`, `commandShortcuts.ts`; `schedules/reminderTimer.ts`; `utilityWaitingNotice.ts`; U (`createPageRunKeepAlive`) |
| S4 | U (event types, `ShownRun`, `deliverFinal`, `announceStream`, `quietLiveReply`); R; `src/lib/Utility/UtilityScreen.svelte` |
| S5 | QC; `src/lib/Utility/UtilityReadAloud.svelte`; `src/App.svelte` (one callback) |

New tests: `trayState.svelte.test.ts`, `UtilityScreen.covered.svelte.test.ts`, `QuickChatCompact.voice.svelte.test.ts`. The rest extend existing suites.

**Copy** (checked against the `ui-copy` skill; sentence case, straight quotes):
- Add `silentQuickChatOff`: "Read aloud is off in Quick Chat for this assistant."
- Add `quickChatAboveReplies`: "To use this setting, raise \"Read replies\" to the same level or higher." It is true for every pair, also "As the reply is written" over "After each reply", where Quick Chat reads but later than chosen. Each locale quotes its own `readReplies` label.
- Remove `levelKept` from all eight locales.
- Unchanged and still true: `quickChatHelp`, `levelStreamingHelp`, `silentReadingOff`.

## Invariants and compatibility

1. At most one automatic or manual reading exists per page, whatever is attached.
2. A move between Quick Chat and the full chat sends no synthesis request and ends no reading.
3. A reading never lasts more than 5 seconds without a Stop on screen. Exception: behind Settings, Studio and the manager, as today (MC-16976).
4. Nothing starts by itself in the tray or where the chat does not show. A heard reading may go on behind the three screens; a held reply is read at most once, and only by the view that shows its conversation. A settled or quiet reply is never held.
5. `quiet` reaches only speech. Generation, tools, storage, usage, the emotion image, the `SendResult` and any notice are the same with it.
6. The tray fact never reaches saving, the keep-alive token, the save hold or the scheduled-run gates.
7. A minimized window is not the tray (MC-14182 item 3).
8. The voice file's format and defaults do not change.

## Acceptance scenarios

| ID | Scenario | Expected | Tests |
|---|---|---|---|
| A1 | Quick Chat, Read replies and Quick Chat both "After each reply" | Finished reply is read sentence by sentence; the Stop bar shows | T1, T3 |
| A2 | Quick Chat at its default | Silent, no request; Read aloud works | T2, T6 |
| A3 | Quick Chat opens over the full screen while a reading has started (finished or early reply, heard or its first audio still loading) or is manual; Quick Chat is "On demand" | One session goes on, no second request, Stop in Quick Chat works; the next reply is silent | T8, T9 |
| A4 | "Open full chat" during each phase, with the full screen not mounted below | Reading goes on through the gap; Stop in the full screen works | T10 |
| A5 | The full screen never appears after "Open full chat" | Reading ends within 5 seconds | T11 |
| A6 | Esc or X while a reply is read, prepared, written, or its send is still preparing; `UtilityScreen` mounted below or not | Sound stops at once; the reply is written and saved and never read by itself; Read aloud works | T12, T13 |
| A7 | The same, then Quick Chat or the full chat opened before the reply ends | Silent | T13 |
| A8 | Settings, Studio or the manager covers the full screen | A heard reading goes on to its end, also for a reply still being written. A reply that finishes there unheard is silent until the return and then read once | T14, T15 |
| A9 | Tray during preparing, early, playing and manual; the reply ends there; shown again | Audio stops, the run ends and saves, silent on return, Read aloud works | T16, T17 |
| A10 | Minimized by the taskbar while the full screen reads | Reading goes on | T18 |
| A11 | Quick Chat is Off and the user taps Read aloud | The Quick Chat text, no request | T5, T6 |
| A12 | A notice's settings button in Quick Chat | Full chat, then the Voice section over it; a heard reading goes on | T19 |
| A13 | A roleplay reply finishes in the tray, chat open | Mark set, notice posted once; mark cleared on return | T22 |
| A14 | A question waits while in the tray, or the window goes there while it waits | One desktop notice, closed on return or answer; token and save hold unchanged | T24, T25 |
| A15 | A due reminder in the tray on a host with no `win_notice_state` | Not counted as delivered by an unseen toast | T26 |
| A16 | Login start, reload in the tray, event before the query's answer, failed query | Correct state; failed query reads visible | T21 |
| A17 | While a reply is read: (a) a scheduled run writes into the open conversation; (b) Run now sends in it | (a) The reading is not touched. (b) It ends the reading like any new send, starts nothing and does not take the speaker | T7, T4 |
| A18 | A reply is held, then: a new send, another conversation, assistant or mode, Home, the tray, or a completed conversation is opened | Silent; Read aloud works | T30 |
| A19 | Quick Chat opened over Settings, then Esc or "Open full chat" | As section 1: judged by Quick Chat's choice; Esc stops the sound; the move keeps it | T31 |
| A20 | Quick Chat set higher than Read replies, by either select | The line shows and is part of the select's description; gone when the levels agree | T32 |
| A21 | Quick Chat opens over the full screen while a reply is being written and no sentence is complete | Quick Chat's choice decides: silent, also at the end; or read once at the end; or read as it is written. Read aloud works | T33 |
| A22 | The heard reading of a reply still being written ends by Stop, a voice edit or Read aloud of another reply; the reply finishes behind Settings, Studio or the manager | Silent on return; Read aloud works. The same for a reply made quiet by the tray | T34 |

## Required tests

Class: **RR** regression reproducer, **CG** compatibility guard (may pass before and after), **NB** new behaviour whose evidence is the named mutants, because its module or export does not exist on the base. Base for every RR: 160e51bcb. Every RR is **DESIGNED, NOT DEMONSTRATED**.

| ID | Test | Class | Expected failure on the base, or note | Fixture |
|---|---|---|---|---|
| T1 | Quick Chat reads a finished reply, both levels After reply | RR | No utterance: the send has no surface | Real QC, engine, voice store over the memory byte store, player; fake speech globals as in `UtilityScreen.autoRead` |
| T2 | Same with Quick Chat at `manual`, and with Quick Chat above a lower Read replies | CG | Silent before and after | as T1 |
| T3 | Quick Chat reads early, both levels streaming | RR | No utterance while the turn streams | Stream rig of `UtilityScreen.earlyRead` |
| T4 | Events: a `quick-chat` send gives `streaming` and `final`; a send with no surface gives neither | RR for the first half | `final` missing. Replaces the Quick Chat halves of three existing cases in `utilityConversation.test.ts` | existing suite |
| T5 | `prepareAutoReading`, `prepareEarlyReading` and `readAloudTurn` over surface x mode x quickChat; manual denial reason | NB | Extends the 192-row table of `voiceResolve.test.ts`; its manual, Quick Chat off expectation changes | real resolver |
| T6 | Quick Chat shows Read aloud under each finished reply; its key equals the full screen's with more than ten turns; Off shows the new text | RR | No button | as T1 |
| T7 | (a) `reloadOpenConversation`, as a scheduled run calls it, during a reading emits no speech event. (b) A `sendUtility` with no surface, as Run now makes it, during a Quick Chat reading emits `cancel` once, and its finished reply is not read | CG | | (a) `utilityConversation.test.ts`; (b) as T1 |
| T8 | Quick Chat attaches over `hybrid` with a session present: finished reply with its first audio loading, early `open`, early `heard`, playing; and manual | NB | One `start`, no stop, no second preparation. Early work without a session is T33 | `readAloudState.auto` rig |
| T9 | Both components mounted, server voice: request count is unchanged by opening Quick Chat; Quick Chat's Stop ends it; keyboard focus lands on the copy that is not inert | NB | | Both real components, counting fetch |
| T10 | Handover with no `hybrid` attached, each phase; a `final` in the gap closes the open reader | NB | | auto rig, fake timers |
| T11 | Handover with no arrival: ended at 5 s, not before; an arrival cancels the timer | NB | | auto rig, fake timers |
| T12 | Quick Chat closes in each phase, with and without `hybrid` below: session and manual reading stopped once | NB | | auto rig |
| T13 | Close while the send is preparing, streaming, and non-streaming; reopen either surface; the reply is `done`, saved and silent; the next reply is read | NB | Real engine: `final.quiet` is true, the `SendResult` equals an undisturbed run | as T1 |
| T14 | The full screen covered by Settings when the reply finishes, for both automatic levels: silent, then read exactly once when Settings closes, not again at a second visit; the same through the manager | RR | The base speaks the reply behind Settings | Real `UtilityScreen` with `installChatSurface()` and the real stores it reads |
| T15 | Covered while reading. (a) Heard, finished reply: the remaining sentences follow. (b) Heard, reply still being written: its later sentences and the final flush follow, nothing is read again on return. (c) A manual reading, playing and preparing, goes on. (d) Prepared only, with a server voice whose first audio still loads: stopped, then read once on return. (e) A reading that is already over is not read again on return | (a) to (c), (e) CG; (d) NB | (a) to (c) guard MC-16976 against a cover that stops the sound | as T14, plus the stream rig of `UtilityScreen.earlyRead` |
| T16 | Tray in each phase; nothing starts in the tray; shown again starts nothing | NB | | auto rig with the real `trayState` |
| T17 | Tray during a real send, shown before it ends: written, saved, silent; an emotion listener still gets the `final` | NB | | Real engine and `sideChatEmotion` |
| T18 | `visibilitychange` to hidden with the tray fact false: the full screen's server voice goes on | CG | | `UtilityScreen.autoRead` |
| T19 | Settings button in Quick Chat: full chat attached first, then the manager, also when the screen's chunk is slow; a heard reading goes on behind it; "Try again" stays in Quick Chat | NB | | Real controller with a fake native call |
| T20 | Stop, and separately "Stop all speech", during "Getting the voice ready" of a manual reading | RR | The base starts the reading after either button | `UtilityScreen.readAloud`, held voice-file read |
| T21 | `followTray`: listener before query; an event during the query wins; hidden, minimized and visible answers; a failed query; a repeated value | NB | | injected bridge |
| T22 | Tray: `isPageVisible` false and reactive; the mark is set and one notice posted; cleared on show | NB | | `chatOnScreen` and `replyNotice` suites |
| T23 | A trigger's question in the tray still waits | CG | | `slashS5.trigger` |
| T24 | `waitInTray`: post on hide, close on show and at the end; none when visible; none beside a parked question; two waits, the first ends: one notice still stands | NB | | `utilityWaitingNotice` |
| T25 | Tray during a wait and during the run: `begin`, `holdSave` and the end count equal a run without the tray | NB | | `utilityRunKeepAlive` |
| T26 | Reminder default visibility in the tray, host answer null, notifications off: missed, no toast | NB | | `reminderTimer` |
| T27 | (`ManagerVoice`) Select offers four levels; a stored `after-reply` and `streaming` show as themselves; choosing one writes it | RR | The base offers no such option | Real voice store; the file bytes are those its own writer makes (MC-329) |
| T28 | A file holding higher Quick Chat levels, written by the store, loads and rewrites with no change to other members | CG | | as T27 |
| T29 | Lazy graph of QC; `utilityConversationNodeLoad` | CG | | existing kits |
| T30 | A held reply is dropped by each end in section 1; a `final` while no `hybrid` is attached holds nothing; on return after the ends nothing starts | NB | | auto rig; New conversation and an opened completed conversation also with the real engine |
| T31 | Quick Chat attaches over a covered `hybrid`: a held reply is read by Quick Chat at "After each reply", silent at "On demand" and not read later; Esc stops a heard reading and silences a reply being written; a move with a reading in preparation gives one `start` | NB | | auto rig |
| T32 | The line for every pair of levels, by changing either select; `aria-describedby` names existing elements, the line only while it shows; in each locale the line contains that locale's `readReplies` label | NB | | `ManagerVoice` rig; locale tables |
| T33 | Quick Chat attaches while early work has no session, columns `preparing` and `polling`; then sentences arrive and the reply ends. (a) Quick Chat "On demand": no session, no utterance, also after the final event. (b) "After each reply": nothing while written, read once after the final event. (c) "As the reply is written": the first sentence is read while the reply is written, each sentence once. In `preparing`, the first preparation is released after the attach and opens nothing | NB on the auto rig; the real-component row, `polling` with (a), is RR | The base speaks the first sentence with Quick Chat open | Auto rig: `reach('preparing')` and `reach('polling')`, with preparations that answer through the real effective-level function for the surface they are given. Real row: both real components over the stream rig of `UtilityScreen.earlyRead` and a real voice file |
| T34 | A reply that is dealt with is not held. (a) Stop on an early reading, `open` and `heard`; cover; final; return. (b) Heard early reading; cover; voice edit; final; return. (c) Heard early reading replaced by Read aloud of an earlier reply; cover; final; return: the manual reading goes on, nothing else starts. (d) Early work with nothing heard; cover; tray; shown again; `final` with `quiet: true`; return. (e) Finished reply, heard; cover; voice edit; return; a second visit and return. No preparation and no session after the ending in any row | NB; the real-screen row of (a) is CG | The base is silent there as well | Auto rig with the real early reader and the real `trayState`. (a) `heard` also with the real `UtilityScreen`, the bar's Stop and `installChatSurface()`, as T15 |
| TR1 | Mock-runtime app with window `main`: hide emits `true`; show and reveal emit `false`; the chord path emits shown before `risu-quick-chat` | RR | No event arrives | `tauri::test`, as in `native_import.rs` |
| TR2 | Source scan: outside the two helpers and the `Revealable` step, no non-test Rust calls a window's hide or show | NB | | pattern of T-F3 in `desktop_shell.rs` |

Existing tests that change on purpose: the Quick Chat cases in `utilityConversation.test.ts` (T4), one row and one case in `voiceResolve.test.ts` (T5), the `kept` assertions in `voiceView.test.ts`, the T18 case of `ManagerVoice.svelte.test.ts` that says Quick Chat does not offer After reply, and event literals that gain `quiet`. All other cases of `readAloudState.auto`, including T25 and T28, must pass unedited.

Commands, small groups only: `node C:/Users/yoonc/AppData/Local/Temp/risu-b715/laneA/lightrun.mjs node node_modules/vitest/vitest.mjs run <files> --maxWorkers=2` (75 means not run). In S4, run every `UtilityScreen.*` suite, since many mock the stores that `chatSurface` imports. Rust: `cargo test` for the two modules. `pnpm check` runs in the worktree or in CI.

### PC rows

Desktop build under its own test identifier, so its data folder is a TEST folder. Never the installed app's folder. Synthetic text only. Driven through CDP on the app's own WebView2 page; no OS input.

| Need | Means |
|---|---|
| Close to tray | `measure_desktop_shell` with `close` (`measure` build) |
| Reveal (P4, P7, P8, end of P5) | Start the same test executable a second time in the same environment. The single-instance handler calls `reveal_main_window`, and the second process ends |
| Minimize without Esc (P5) | From the page: `quick_chat_compact_enter`, then `quick_chat_compact_leave` with `minimize: true`. These are app commands and need no capability. The Quick Chat layer is not shown, so nothing in the page closes. Check with CDP that the reading's bar is still there before minimizing |
| Login start (P8) | Turn on close to tray, then start the test executable with `--autostart`; `measure_desktop_shell` with `login` must answer `atBoot: true` |

Voice server: a small Node process on 127.0.0.1 that answers `/v1/audio/speech` with a short generated WAV and logs time, count and a hash of each input. Chat model: a loopback OpenAI-compatible mock with a controllable delay.

| Row | Steps | Pass |
|---|---|---|
| P1 | After reply in both; reply in Quick Chat; "Open full chat" while playing | Each sentence requested once; Stop in the full chat |
| P2 | Full chat reading; open Quick Chat from its shortcut event | No new request; the bar shows in Quick Chat |
| P3 | Esc while playing, and again before the reply ends; reopen | Requests stop; the reply is saved; silent |
| P4 | Close to tray while playing, and before the reply ends; reveal | Requests stop; the reply is saved; silent; Read aloud works |
| P5 | Minimize while the full chat reads, then reveal | Requests go on. If the row cannot run, T18 carries A10 |
| P6 | (a) Open Settings while a long reply is heard. (b) Open Settings while a reply is being written with nothing heard, let it finish, close Settings | (a) Requests go on to the last sentence. (b) No request until Settings closes, then each sentence once |
| P7 | In the tray: a roleplay reply finishes, and a token-cap question waits | One notice each. Log the page's `Notification` calls; a visible Windows toast needs a registered app ID, so state which was observed |
| P8 | Login start hidden, then a reload while in the tray | The page reports the tray in both, and visible after a reveal |

Early speech needs a provider on its own host (#2923), which a loopback mock is not. An early PC row runs only if the harness can map that host for the app's native requests; otherwise it is NOT RUN and T3, T8 and T10 carry it.

**D1 to D4 of #2923 (Note 9)** are unchanged and still open. They join this PR's device lease because S4 edits the same state machine. Run them on this build, after S5, and record them for both tickets. They need no Quick Chat step: Quick Chat does not exist on Android. MC-16976 does change Android, so the lease gains one short row: **D5** open Settings while the voice is heard, it goes on; let the next reply finish behind Settings, it is silent, and is read once on return.

macOS and Linux tray and Quick Chat voice are not tested on hardware. Quick Chat stays silent there unless the user chooses otherwise, which meets the issue's last acceptance line; the PR body records the gap.

## Mutants to kill

| # | Break | Must fail |
|---|---|---|
| M1 | `prepareVoice` checks `binding.mode` instead of the effective level | T5, row Read replies streaming with Quick Chat after reply: early must be `off` |
| M2 | `prepareVoice` or `readAloudTurn` passes `hybrid` always | T5, T6 |
| M3 | `shownSurface` prefers `hybrid` when both are attached | T2 with both mounted, T9 |
| M4 | `hybrid` detach ends the reading while Quick Chat is attached | T8 |
| M5 | Quick Chat detach without a handover treated as a move | T12 |
| M6 | Quick Chat close is skipped while `hybrid` is attached | T12, T13 |
| M7 | The handover timer never fires | T11 |
| M8 | An arrival does not clear the handover timer | T11 |
| M9 | The listener is removed during the gap | T10 |
| M10 | The counter is copied when the send is accepted, not at the start of `runSend` | T13, preparing |
| M11 | R ignores `quiet` on `final` | T13, T16 |
| M12 | R ignores `quiet` on `streaming` | T13, close while preparing, then reopen |
| M13 | `quiet` implemented by moving the epoch | T17 |
| M14 | A `final`, or a `streaming`, starts a reading while covered | T14 |
| M15 | The tray handler leaves the manual reading | T16 |
| M16 | The manual generation is not checked | T20 |
| M17 | `quick-chat` still filtered in `deliverFinal`, or in `announceStream` | T4, T1, T3 |
| M18 | The surface filter is removed altogether | T4, T7 |
| M19 | The focus helpers accept an inert element | T9 |
| M20 | The QC turn key uses the slice index | T6 |
| M21 | The settings button opens the manager without leaving Quick Chat | T19 |
| M22 | The query is asked before the listener is registered | T21 |
| M23 | The query's answer overrides an event | T21 |
| M24 | A failed query reads as in the tray | T21 |
| M25 | `isPageVisible` ignores the tray | T22 |
| M26 | `triggerAsk` uses the tray-aware predicate | T23 |
| M27 | The tray reaches the keep-alive's `isHidden` | T25 |
| M28 | `waitInTray` does not yield to a parked question | T24 |
| M29 | Rust emits before the call, or on the show path not at all | TR1 |
| M30 | The cover ends every automatic reading | T15 (a), (b) |
| M31 | "Heard" is read from the phase instead of `begun()` | T15 (d) |
| M32 | The cover leaves an unheard reading running | T15 (d) |
| M33 | The record stays `held` when the reading starts, or is never released | T14 |
| M34 | The record stays `reading` when that reading is over | T15 (e), T34 (e) |
| M35 | `leave` or `closed` keeps the hold | T30 |
| M36 | A `final` with no `hybrid` attached is held | T30 |
| M37 | A Quick Chat attach does not release the hold, or a move ends although the screen is still covered | T31 |
| M38 | The line shows at equal levels, or compares the wrong way | T32 |
| M39 | The line is not in the select's description | T32 |
| M40 | The settings button opens the manager without waiting for the move | T19 |
| M41 | `final` asks for the cover before it asks whether the record is `settled` | T34 (a), (b), (c) |
| M42 | A quiet `final` behind a cover is held | T34 (d) |
| M43 | A Quick Chat attach leaves early work without a session running | T33 (a) |
| M44 | A Quick Chat attach drops that work and does not judge it again | T33 (c) |

## Risks and trade-offs

**Dependency on #3040 (MC-16973).** "Finished replies post a notice in the tray" is met here for roleplay chats only. For Hybrid and Utility replies, Quick Chat's included, no notice code exists yet: #3040 builds it and follows the tray through `isPageVisible()`. If this PR merges first, that part of MC-16973 is unmet until #3040 merges. The PR body says so, and no release note may promise it before.

**Merge points with #3040:**
- `chatOnScreen.svelte.ts`: it exports `chatViewShowing()`; we edit `isPageVisible()` and add a predicate beside it. Both names and meanings stay.
- U, end of `runSend`: we add nothing there. Our edits are the `ShownRun` literal at its start and the two emitting functions. Their one call merges cleanly if it does not depend on `delivered`, `quiet` or `isCurrent()`: a reply closed in Quick Chat is quiet but must still be announced.
- `App.svelte`: one callback of the Quick Chat layer against their one install call.
- If #3040 lands first, T22 also runs its suite. If we land first, its tests need the tray leaf reset between cases.

**Trade-offs:**
- Closing by default makes an unexpected unmount of Quick Chat silence a reading. That is the safe side.
- The 5-second handover limit is a timer. An event-only design would need signals from the lazy chunk loader and from every failure of `openFull`.
- A reply that finishes behind Settings, Studio or the manager is no longer read there but on return. That is a visible change on Android too (MC-16976).
- An unheard reading is prepared again on return, which can repeat one request of a paid voice. Letting it start behind the screen would break the ruling.
- The line about Read replies also shows when Read replies is Off and Quick Chat has its default "On demand". That follows MC-16979 as written, and it is true.
- A reading counts as started when its session exists, not when sound is heard. Opening Quick Chat while the first audio still loads therefore lets it go on (MC-16975).
- `chatSurface` enters the static graph of `UtilityScreen`. If a suite's store mock breaks on it, extend that mock, not the design.

**Known limitations, for the PR body:**
- Esc within the first moments of the very first Quick Chat press, before its chunk has loaded, does not stop a reading of the full screen.
- A lost tray event leaves the old state until the next hide, show or reload.
- In-app toasts about scheduled runs can still pass unseen in the tray, as today.
- A click on the waiting notice opens the Hybrid screen, as today's notice does.
- A side chat over a mounted Hybrid screen is still read as today.
- Two Node browser pages do not share a speaker.
- A change in Settings that rebuilds the chat screen (app language, the `waifu` theme, the chat shell) ends a running reading, as today, and a held reply is not read. Other settings are safe.
- A finished reply whose voice is still being looked up when Quick Chat opens (one read of the voice file, longer only the first time the speech code loads) is read by the full screen's choice.
- A reply announced while Quick Chat shows at "After each reply" is read when it finishes, also when the user moves to a full chat set to "As the reply is written".
- If the page reloads while the window is in the tray and the window had been minimized before it was closed, the page takes it as visible until the next hide or show.
- A question in a roleplay chat posts no system notice in the tray, as today (MC-16973, #3050).
- Quit hides the window first, so a question waiting at that moment can post a notice just before the app ends.
- On macOS and Linux the in-app toast "missed while the app was closed" can still pass unseen in the tray, as today.

## Finding dispositions

Gate 1, round 1, on r1.

| Finding | Disposition | Where |
|---|---|---|
| S1 | ADDRESSED. Early work without a session is judged again when Quick Chat becomes the shown surface. We restart it with Quick Chat's level instead of only dropping it: a plain drop meets (a) and (b), but would read late for a user who chose "As the reply is written" in both, against MC-16979 | Section 1, section 2, A21, T33 with (a) and (b) in both columns, M43, M44 |
| S2 | ADDRESSED. The order is quiet, settled, hand-over, cover. The record makes "settled and held" impossible | Section 1, invariant 4, A22, T34 (Stop, voice edit, Read aloud, quiet final), M41, M42 |
| E1 | ADDRESSED. A17 and T7 reworded, and the `reloadOpenConversation` assertion added | A17, T7 |
| E2 | ADDRESSED | Section 1, T20 |
| E3 | ADDRESSED. The text is limited to Hybrid and Utility runs; the PR body says so | Section 6, Risks |
| E4 | ADDRESSED as a known limitation. It needs a minimize, a close and a page reload in the tray; an operating-system check is not worth it | Risks |
| E5 | ADDRESSED. Both means are named, plus the login start | PC rows |
| E6 | ADDRESSED. The line is widened | Risks |
| Advisory: overlapping waits | ADDRESSED by counting | Section 6, T24 |
| Advisory: Quit posts a notice | ADDRESSED as a known limitation, no code | Risks |
| Advisory: "missed" toast on macOS and Linux | ADDRESSED as a known limitation. The same branch serves Node pages, so changing it is outside this ticket | Risks |
| Simpler path | ADOPTED for three of the four facts; `quiet` stays on the event | Section 1, "The record" |
| Maintainer question | ANSWERED: as today here, built later in #3050 (MC-16973) | Section 6, Open items |

## Premises

REOPENED at 160e51bcb: one window with the layer over an inert chain; `UtilityScreen` mounted under a covered surface; the ownership, `endAuto` and `outcome` code; event emission and its filter; all `sendUtility` callers; the resolver's ceiling and the opt-in check; the settings select; every window hide and show in Rust; the order in `compactController`; the readers of `isPageVisible` and `isChatOnScreen`; the notice senders; the keep-alive's inputs; the 0.1.4 and 0.1.5 voice code; the locked Tauri 2.13.1 default permissions and tao 0.38.0 `is_visible` on Windows.

REOPENED again for r1: R, `UtilityScreen`'s effects, `UtilityReadAloud`, QC, `chatSurface` (release after the flush, `remountEpoch`), `openFullChat`, `compactController`, `trayNavigation` (blocked while Quick Chat shows), the event code in U, `earlyRead`, the player's `running` state and `begun` count, `sectionView`, the Voice section, and the four suites this revision touches. The rest of the list above is carried over from r0. `origin/main` (628a8873e, local ref) differs from 160e51bcb in nothing under `src` or `src-tauri`.

REOPENED for r2, by reading only: all of R; the T18 and T28 cases of `readAloudState.auto`; `earlyRead` (polling, `open` at the first sentence); the opt-in in `autoRead`; the event code, `reloadOpenConversation` and the `onUserWait` callers; `runNowAction`; `readingShouldStop`; `utilityWaitingNotice`; the missed-toast branch of `reminderTimer`; `compactController`; `quick_chat_window.rs` (`leave`); the single-instance handler; the `measure` actions; the login flag; the branches of `ChatScreen`; tao's `is_visible` and `is_minimized`. No test was run.

INHERITED FROM SIZING: in the tray `visibilityState` stays `visible`, no `visibilitychange` comes and timers are not slowed (measured in #2580). INHERITED FROM #2923: which providers allow early speech.

INFERRED, checked by a row or test: macOS reports a minimized window as not visible (untested); a Svelte teardown runs in the same flush as the layer's removal (T12, P3).

## Open items

**Answered after r2 was written (added by the orchestrator):** questions in roleplay chats stay as today in this ticket; follow-up #3050 (MC-16973).

**One reading of MC-16976, for the reviewer:** the ruling names a reading that can be heard and a reply that finishes behind the screen. It does not name a finished reply whose voice was still being prepared when the screen was covered. The plan holds it like the second case, since nothing of it was heard. No new decision is proposed.

**For #3040:** the names and meanings of `isPageVisible()` and `chatViewShowing()` stay; `isPageVisible()` only learns that a window in the tray is not visible.
