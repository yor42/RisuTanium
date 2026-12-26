STATUS: PLAN READY

# Plan r2 for #3006: every conflict question waits for the running reply

Base: main at `d62b8090d`. Every source file and store test this plan changes is the same there as at `7536d02ab` (r1), except the 8 locale files, which gained unrelated keys. `ff/` = `src/ts/storage/store2/fastForward/`, `T/` = `src/ts/storage/tests/store2/`. EXECUTED = run in a scratch copy; READ = read in source only.

## Changes from r1

| Item | Change |
|---|---|
| S1 | New section 2b. A side chat shows the line in its own layout, under its header. The corner note moves above the page's covers, and above a dialog while one is open. Quick Chat needs nothing (see Finding dispositions) |
| E1, E2, E3 | Text corrected in sections 1, 2a and 4 |
| Advisory 1 | A wait condition that throws counts as over (section 3) |
| Advisory 2 | HT1 rewritten without counters and logs, and run again |
| Advisory 3 | The line is readable beside the "Allow this tool call" dialog (section 2b, LV3) |
| Maintainer question 1 | Answered: leave it (MC-16841). No open question is left |
| Tests | New: SP1 extended, SP2, SP3. Mutants U1 to U8. Live rows LV3 and LV7 changed, LV8 and LV9 new |

The wait, the hidden-tab fix and the deadlock result are unchanged.

## Summary
- **Wait:** one condition at the end of `prepareFastForward`: if any row is asked and `replying()` is true, the pass waits. It replaces the workspace-only flag.
- **Line:** the existing waiting signal gets a third value, `'question'`, shown at once with its own text.
- **Where it is seen:** in the top right corner, above the page's covers at level 50 or less, and above a dialog while one is open; in a side chat, as a row under the header.
- **Hidden tab:** while a merge waits, no pass runs until the wait is over; the first request after that passes at once.
- R14 is not fixed. It has no practical window.
- **Evidence:** r1 prototype: 319 tests passed, 9 of 9 mutants failed a test. r2: the new rows fail without the change and pass with it, 8 of 8 mutants failed a test, and 7 loop suites passed again. No type check was run (machine rule).

## Requirements and scope
- Q1. No conflict question of any kind opens while a Utility, Hybrid or scheduled reply runs or is being prepared on the page. The page is not parked, so the reply is not stopped by the question.
- Q2. A pass that asks nothing behaves as today, also during a reply.
- Q3. After the wait, everything is decided again from the current data.
- Q4. While a question is the outcome of a waiting pass, the new line shows at once, stays steady, and is gone when the wait ends. It can be seen in a side chat, over a full-screen editor and beside an open dialog.
- Q5. A hidden page repeats no pass over a merge wait and saves at its first request after it.

Out of scope: `utilityConversation.svelte.ts`, `codec/**`, `leafFallback.ts`, `saveEncoder.ts`, `src/styles.css`, the critical alert buttons of `SavePopupIcon`. None is needed.

## Approach
### 1. The condition (`ff/prepare.ts`)
Remove `workspaceAsked`. Directly before `waitsOrNull` add: if `conflicts.length > 0` and `host.conversations?.replying() === true`, set `waits.replies = true`.

That point covers every row that reaches the `conflicts` list:

| Source of the row | Where it is added |
|---|---|
| Settings field, presets, personas, loadouts, character meta, character deleted here or there | `settle()` |
| Character core, lore, scripts, whole, chat, chat deleted here or there | `unitPath` result `conflict` |
| Workspace file or settings | `mergeWorkspaces` result `conflict` |
| Another conversation | `mergeConversations` result `conflict` |

- **Two steps wait before they report a question.**
  - `mergeConversations` returns `wait` before `conflict`. If the other tab changed the replying conversation and also a second one that this tab changed too, the question about the second one is left out of the result.
  - `unitPath` does the same for a character with a chat that is being written here.
  - The pass then waits as today, with the old line after 30 s. The question comes after the wait; it is not lost. This is rare and stays (Risks).
- An answered row is not in the list, so a fully answered pass applies during a reply.
- **Order of results:** `park` returns first, then `need` (units are read and all is decided again), then `wait` (`run` tests `waits` before `conflict`), then `conflict`.
- **Still parks at once, also beside a question:**
  - task presets; chat drafts, statics or character order changed in both tabs
  - `membership:*`; an unreadable or ambiguous character, conversation or workspace
  - a missing seam, or a page that cannot ask
  - a moved base; a failed check A or oracle; `busy-stuck`
  - a restore or import by the other tab, an unproven descent, `ff-revert`

`index.ts` needs no change for the wait itself: `waitBlocked` already handles `replies`.

### 2a. The line: signal and text
- **Type:** `setPeerWaiting?(waiting: boolean | 'question')` on `FastForwardPort` and `Store2LoopPort`. `true` stays the old line. `peerWaitingShown` (`globalApi.svelte.ts`) and `peerWaitingStatus` (`stores.svelte.ts`) take the same type.
- **Why not a second flag:** two flags could contradict each other, and about ten test files mock `stores.svelte` and would need the new store.
- **In `index.ts`:** `statusSet` becomes `line: boolean | 'question'`. The two copied D1 blocks become one helper, `deferred(port, now, question, blocked)`. `question` is `prepared.kind === 'conflict'`, so a question that waits for a chat being written also gets the line.
- **Rules of the helper:**
  - A question sets `'question'` at once.
  - A wait without a question clears a standing `'question'`.
  - The plain line comes 30 s after the **first** wait began. The start is not reset when a question goes away. After a question that waited 40 s, the plain line comes at the next check, about one second later. This is the simplest rule and today's counting.
  - The 30 s timer never replaces `'question'`.

| Exit | How the line clears |
|---|---|
| Question opens, or any park | `forget` in `run`, then `setPark` |
| Applied, or committed over an `ok` base | `forget`, `clearPeerWaiting` |
| Unpark, saving stopped | `clearPeerWaiting` |
| Next wait is D1 without a question, or D2 | `clearStatus` |
| Retry (store not readable now) | stays until the next decision, as today's line does |

- **No flicker:** a pass that waits returns before `clearPeerWaiting`, and `globalApi` writes the store only when the value changes.
- **English text**, new key `store2Boot.peerWaitingQuestion`:
  > This tab saves nothing until the running reply has finished. You will then be asked which version to keep, because another tab changed the same data.

  Result first, then what follows, then the cause. The translator writes the other 7 locales in the same PR.

### 2b. The line: where it is seen
**The finding is right for a side chat (READ).** The layer is opaque, full-screen and at `--pattern-z-layer` (60). The note is at `z-10`. The same fault exists over other opaque covers, for example the full-screen text editor of Studio (`LongTextFocus`, `z-40`) while a reply runs in the background.

**A higher level alone does not work.** The note is up to 320 px wide in the top right corner. Over a side chat it would hide the close button at every width. The header wraps at phone width, so no fixed corner position avoids its controls.

**Two parts:**

1. **A row in the side chat.** New small component `src/lib/Others/PeerWaitingStrip.svelte`, placed in `SideChatLayer.svelte` between the header and the text, before the choice of chat or novel view.
   - Normal layout: `shrink-0`, no position, no `z-index`. It pushes the text down and covers nothing.
   - `role="status"`, scheme colours, `data-testid="peer-waiting-strip"`, no `data-part`.
   - It shows the new text for `'question'` and the old text for `true`.
2. **The corner note rises.** In `SavePopupIcon.svelte` only the note changes. Its position, size and `pointer-events-none` stay. Its level depends on whether a dialog covers the page:

| State | Class | Effect |
|---|---|---|
| no dialog | `z-[calc(var(--pattern-z-layer)-1)]` (59) | above every cover at 50 or less, below the side chat, dialogs and tasks |
| `coversPage($alertStore.type)` | `z-[var(--pattern-z-layer)]` (60) | above the dialog and its scrim, because the note mounts later |

Both use the existing token. The first class is already used by `CharacterMemoDialog` and `CharacterLogDialog`.

**Why the second state.** An unanswered "Allow this tool call" is the long case. The dialog's scrim darkens the page by 62 %. The contrast of the line then falls to 2.4 to 3.1 in the 11 colour schemes I computed, below the usual 4.5 for small text. Above the scrim it is 6 to 17. A row inside the dialog was tried and dropped: it moves the answer buttons while the person may be about to press one.

| Relation | Result |
|---|---|
| Close button of a side chat | never covered by the row. While a dialog is open the note may lie over the header, but the layer takes no input then |
| "Allow this tool call" and other dialogs | the note is readable at the top. It takes no clicks. On a phone the dialog is a sheet at the bottom. A file-change card usually fills the height; the note then covers its title and first line (the conversation's name), not the path, the changes or the buttons |
| Toasts | bottom right, level 61, hidden while a dialog covers the page. No overlap |
| Critical alert buttons | unchanged: `z-10`, and they still win over the note |
| Old 30 s line | moves with it, in both places, because it is the same element and signal. Its text and its 30 s stay (MC-16841) |
| Theme packs | no registry or part test changes. `save-status-note` stays a safe part, and the row has no part name. EXECUTED: `popupsCriticalClosure`, `overlayVocabulary`, `areaParts` and the parts row of `SideChatLayer` pass unchanged |
| `src/styles.css` | not touched |

### 3. The hidden tab
**Confirmed (EXECUTED).** With the page hidden and a merge waiting, the base ran 112 and 384 further passes in 3 s in two runs. The test loop waits 2 ms per turn; the real one waits 500 ms, so up to two passes a second. Each pass starts its own one-second timer chain, and none ends before the reply does. `carriesModules()` was true for the normal test database, so this is not a special case.

**Fix.** The deferral records what it waits for.
- `FastForwardOutcome` `deferred` gains `over: () => boolean`, the same condition its timer checks.
- **A condition that throws counts as over.** One small wrapper in `index.ts` (`try`, `console.error`, `true`) makes the `over` of D1 and D2, so the gate and the timer share it. The next pass decides again. It gets no test, because no way to cause a throw is known.
- In `saveLoop.ts`, `deferral` becomes one object, `{ settled, over }`. `over` is null for a module question. Give it a named type; `waiting` needs an explicit annotation because `clearDeferral` refers to it.
- `deferralAdmits()` replaces `deferral === null || hiddenHeldAdmits()` in the three gates:

| Standing | Answer |
|---|---|
| nothing | true |
| a module question (`over` null) | `hiddenHeldAdmits()`, as today |
| a merge wait that is not over | false |
| a merge wait that is over | the deferral is dropped, then true |

**Why not only "admit over a module question".** Today the save request at the end of a reply passes at once on a hidden page. With that shorter fix it would wait for the timer's next check: 1 s, and longer where the browser slows timers of hidden tabs. A tab closed in between would lose the save. HT1b shows the difference; mutant K7 is that shorter fix.

**Why the finished wait must be dropped.** Otherwise it stands until its timer fires. If a new reply starts first, its condition turns false again and blocks a visible page for the whole new reply. The base has this fault (HT2, EXECUTED).

**Both holds at once.** Only one deferral stands.
- A merge wait replaces the module question. Nothing is lost: `attemptRun` runs the merge before it plans, so no pass could save during that wait.
- After the wait, the next pass meets the module question again and sets it again. Its follow-up request is kept separately (`heldRequested`). HT3 covers this.

**No deferral stays without an end:**
1. `settledWhen` re-arms its timer until its condition holds, and the gate reads the same condition. Neither depends on the other.
2. A gate that drops a deferral without a pass following (the idle net) loses nothing: the chain still ends and sets `peerTickOwed`.
3. The condition ends with the reply, its Stop, the chat send, or the D2 cap. A module question ends with its own promise, unchanged.
4. A pass runs only when a wait is over, so chains grow with the number of replies, not with time.

One behaviour changes. Today a hidden page can finish early if the other tab takes its change back during the wait. It now waits for the reply, as a visible page always did. The save is later, not lost.

### 4. No deadlock (READ)
I searched `src` for `saveAndWait`, `afterNextSaveCommit`, `isSaveClean`, `withCurrentTree` and `dbWriteLock`. Without tests this gives 27 files. Five are the save loop and its own parts (`globalApi.svelte.ts`, `saveLoop.ts`, `saveActive.ts`, `maintenance.ts`, `storageTabLocks.ts`). The other 22:

| User | Why it cannot deadlock |
|---|---|
| `scheduledRun.ts` | `run.end()` comes before `saveAndWait`, also for the Node delivery. The resumed folder change (#2600) awaits the call only, then `run.end()` |
| `scheduleIntake.ts` | not inside a run |
| `nodeIntakeHost.ts` | `withCurrentTree` gives up after 30 s; not inside a run |
| `pluginImport/run.ts`, `storage/commitWait.ts` | an import, not a reply. Each wait also ends on a stop, a cancel or a time limit |
| `drive/storeRestore.ts` | waits at most 10 s for a save |
| `rtbRestoreHold.ts`, `backuplocal.ts` | hold the write lock for a restore, not in a reply |
| `storeImport.ts`, `rtbExport.ts`, `rtbSettingsRestore.ts`, `gc/autoGc.ts` | read `isSaveClean` and do not wait |
| `drive/sync/pullCommit.ts`, `pullRecovery.ts` | name the lock in comments only |
| `process/hiddenReplySaveGuard.ts` | called by a reply, but returns at once; it only keeps the app alive |
| `inlayCleanup.ts`, `memory/characterPutBack.ts`, `modulePutBack.ts`, `putBackQuiet.ts` | register a callback for the next save; no reply waits for them |
| `assetClipboard.svelte.ts`, `studio/edit/saveAck.svelte.ts` | Studio waits with time limits |
| `bootstrap.ts` | hands the callback to the quit question and the Android reply store; neither is awaited by a reply |

- `startUtilityRun` is called only in `scheduledRun.ts` and `utilityConversation.svelte.ts`. Of the files above, those two reach `commitWait.ts` (after the run) and `hiddenReplySaveGuard.ts`.
- Tools and limits (`toolRounds.ts`, Iris, library, reminders) call `requestSaveNow` and do not wait.
- New on main since r1: after a Stop, a run may last up to 1 s longer while its stream is cancelled. That wait has its own limit.

A reply stores its turn in memory. The wait therefore ends without a commit.

### 5. R14: not fixed, known limitation (READ)
Between the decision and `setPark` there are only promise continuations: the return from `run`, the release of the write lock, and `pass`. There is no timer, read or network call. A send starts from a click, timer or network event, so it runs before the decision (and counts) or after the park (and is refused).

### 6. Answers across a wait
No change needed. `resolution` is cleared only by an applied merge, an own commit, an `ok` recheck or a park of another kind. A waiting pass is none of these. After the wait only rows whose content changed are asked again (CW6, EXECUTED for a character and a settings row).

## Expected files
- **Source:** `ff/prepare.ts`, `ff/index.ts`, `saveLoop.ts`, `globalApi.svelte.ts`, `stores.svelte.ts`, `SavePopupIcon.svelte`, `PeerWaitingStrip.svelte` (new, about 15 lines), `SideChatLayer.svelte` (two lines), `src/lang/en.ts` and 7 locales. The three store files change by about 130 lines, half of them the removed copy.
- **Comments that say "workspace question":** `WaitOn`, `replying` in `prepare.ts`, `replyRunningHere` in `ff/conversationHost.ts`, `waitBlocked`, the workspace step in `prepare.ts`, `deferral`, `hiddenHeldAdmits`, `setPeerWaiting`, `peerWaitingStatus`. The one on `replyRunningHere` keeps: no run or preparation may await a commit.
- **Tests:** `T/workspaceReplyWait.test.ts` (header text too), `T/ffDefer.test.ts`, `T/ffFixtures.ts`, `SavePopupIcon.svelte.test.ts`, `SideChatLayer.svelte.test.ts`, `appOverlayOrder.test.ts`.
- **Mocks of `stores.svelte` that need one more member (EXECUTED):**
  - `alertStore`: `SavePopupIcon.svelte.test.ts`, `SavePopupIcon.parts.svelte.test.ts`
  - `peerWaitingStatus`: `SideChatLayer.svelte.test.ts`, `SideChatNovel.svelte.test.ts`

## Invariants and compatibility
- No stored format, commit order or merge result changes. A waiting pass writes nothing.
- `replying()` is read in the same synchronous stretch as the decision.
- A page with a waiting question is never parked by it.
- A module question keeps its rules (MC-1233): a hidden page saves past it, a visible page does not.
- The note takes no clicks at any level.

## Acceptance scenarios
- A1. Each kind of row, alone, during a reply: no dialog, not parked; one dialog after it; the answer lands.
- A2. A real reply finishes through its tool steps beside a character question, in Hybrid and Utility.
- A3. A merge without a question applies during a reply, with no line.
- A4. The line is on at once and steady past 30 s. It is off when the question opens, and off when the question goes away.
- A5. A hidden page: no repeated passes, no lost save, module question intact.
- A6. Answers survive a later wait.
- A7. The line is visible in a side chat in both views and leaves its close button free. It is visible over a full-screen editor and readable while a dialog is open.

## Required tests
Pre-fix base for CW, HT and RW rows: `7536d02ab` (same sources on main). For SP rows: main's components with the new text key added. "Shown" = failed there for the stated cause and passed with the prototype.

| Id | Scenario | Class | Pre-fix result |
|---|---|---|---|
| CW1 | A1, one row per kind: character, chat, settings field, personas, presets, loadouts, character meta, another conversation, character deleted there, character deleted here | regression, shown (10 rows) | `conflict` and a dialog at once |
| CW2 | A2, Hybrid and Utility, through `callMCPTool` | regression, shown | the turn is `failed` |
| CW3 | A3, a character nobody asks about | guard | passes |
| CW4 | Hidden page, dirty, clock moved 31 s: after the first `'question'` no other value until the dialog, then `false` | regression, shown | no such line |
| CW5 | `ffDefer`: the person undoes the edit during the wait while a chat send still runs: line off, plain line once 30 s have passed since the first wait, then off | regression, shown | no such line |
| CW6 | A6, a character and a settings row, the peer changes the character again | regression, shown | asked again during the run |
| HT1 | Hidden page, merge waiting, page dirty: no further fast-forward run in 0.6 s; the edit is committed after the reply | regression, shown | 36 further runs in 0.6 s |
| HT1b | The same with every 1000 ms timer dropped: the first request after the reply still commits | guard (kills K7) | passes |
| HT2 | The wait ends, a pass runs, a new reply starts before the old timer fires, the page is visible: its edit is saved | regression, shown | no save during the new reply |
| HT3 | Module question open, then a merge wait on top, then the reply ends: the hidden edit is committed, a visible page is held, the answer commits | regression, shown for the repeated runs; the rest is a guard | repeated runs |
| RW2 | Line part: `'question'` at once, no clock move | flips on purpose, shown | line absent |
| RW7 | A character row beside a silent workspace merge **waits**; nothing applies until the answer | flips on purpose, shown | `conflict` |
| SP1 | `SavePopupIcon`: `'question'` shows the new text in the same note, `true` the old one. The level is 59 with no dialog and with a toast, 60 with `toolApproval` and `ask` | regression, shown | old text at `z-10` |
| SP2 | `SideChatLayer`, chat and novel view: the row stands directly between header and text, has no position or `z-index` class, shows the right text for both values, and is gone when the wait ends | regression, shown | no line in the layer |
| SP3 | `appOverlayOrder`: `SavePopupIconComp` mounts after `AlertComp` in `App.svelte` | guard | passes |
| L1 | `localeParity.test.ts` with the new key | guard | n/a |

- **Fixtures:** `ffFixtures.ts` gets `waitingLines` (raw values) and `hidden` with `pageHidden`. `peerWaiting` and `peerWaitingLog` keep meaning the old line, so existing rows stay as they are.
- Rows come from a peer page's own commits over the real loop, codec and page host. A character edit must be marked only after the peer's commit was seen, or it is committed first and no row arises.
- **HT1:** use the cleaned version in `design-scratch2/ff/workspaceReplyWait.test.ts`. Its window is shorter than the one-second check, and it counts passes, not timers.
- SP1 and SP2 check classes and DOM order. They do not prove what is painted; LV3, LV8 and LV9 do.
- **Suites run (EXECUTED):**
  - r1 prototype, 319 passed: `workspaceReplyWait`, `ffDefer`, `ffSetStopped`, `ffLoopSafety`, `ffConflictSend`, `ffMergeSendReal`, `conversationFastForwardLoop`, `saveLoopDeferred`, `saveLoopNetQuiet`, `saveLoopNetBackstop`, `frozenSavePass`, `frozenSaveWake`, `SavePopupIcon`, `SavePopupIcon.parts`.
  - r2, with the throw rule and the cleaned HT1, all passed: `workspaceReplyWait`, `ffDefer`, `ffSetStopped`, `ffLoopSafety`, `saveLoopDeferred`, `ffConflictSend`, `conversationFastForwardLoop`.
  - r2 UI, all passed once the mocks above had their member: the `SavePopupIcon` tests, `SideChatLayer`, `SideChatNovel`, `HypaV3Progress`, `utilityEagerGraph`, `appOverlayOrder`, `App.sideChat`, and the theme-pack tests named in section 2b.
- **Not run by me:** `localeParity`, `pnpm check`. The reviewer ran `ffPrepare`, `ffCharMeta` and `conversationHost` on the r1 prototype. The implementer runs all of them.

## Mutants to kill
All were run and failed the listed rows, except U9.

| Mutant | Must fail |
|---|---|
| K1 only workspace rows wait | CW1, CW2, CW4, CW5 |
| K3 a waiting question counts as a plain wait for the line | CW1, CW4, CW5, RW2 |
| K4 the 30 s timer may replace the question line | CW4 |
| K5 a plain wait keeps the question line | CW5 |
| K6 a hidden page passes over a merge wait | HT1, HT3 |
| K7 a merge wait admits no pass before its timer | HT1b |
| K8 a finished wait is not dropped | HT1b, HT2, HT3 |
| K10 a module question admits every page | HT3, `saveLoopDeferred` T2, T3, T10 |
| K12 a pass without a question waits too | CW3, RW8 |
| U1 no row in the side chat | SP2 |
| U3 the note back at `z-10` | SP1 |
| U4 the note never rises above a dialog | SP1 |
| U5 the note always at the dialog level (it would hide the side chat's close button) | SP1 |
| U6 the row knows only the old text | SP2 |
| U7 the note knows only the old text | SP1 |
| U8 the row floats at the top right | SP2 |
| U9 the note mounts before `AlertComp` | SP3 (DESIGNED, NOT RUN) |

U2 belonged to the Quick Chat row, which this plan leaves out.

## Live rows
Two pages P and Q on one local Node server, a scripted model, synthetic data. The reply runs on Q.
- **LV1.** Q edits a character, its reply calls a tool, P saves the same character. No dialog on Q, the new line at once, the reply ends normally, then one dialog. Keep mine and keep theirs once each.
- **LV2.** The same with a settings field, and with a conversation other than the replying one.
- **LV3.** "Allow this tool call" left open for over 30 s, once on the Utility screen and once in a side chat, at 360 px and at desktop width.
  - The line is not dimmed, its text can be read in full, and it does not change after 30 s.
  - The dialog's buttons work.
  - At 360 px, in English and one long locale, use a file-change card that fills the sheet: the action line with the path and all buttons can be read.
  - Press Stop: the question comes within a few seconds and the line goes.
- **LV4.** P changes a character Q did not touch during Q's reply: it appears on Q at once, with no line.
- **LV5.** LV1 with Q in a background tab for over a minute: the network panel of Q shows no repeating commit-key reads during the wait, and the question is there on return.
- **LV6.** A reply on the chat screen: a question about another character still opens at once (MC-16840, derived).
- **LV7.** The line on the Utility screen at 360 px, in English and one long locale: readable, and a tap on a control under it still reaches the control.
- **LV8.** LV1 in a side chat, at 360 px and at desktop width, in both views, in English and one long locale: the line stands under the header at once, the close button and the other header controls are visible and work, the text field and Send stay on the screen. The question then opens above the layer.
- **LV9.** LV1 with the full-screen text editor of Studio open on Q: the line is visible.

## Risks and trade-offs
- The unsaved time grows by the rest of the reply, without a cap (MC-16541). The line is the sign.
- While a question waits, everything the other tab changed waits with it.
- **For the PR body, known limitations:**
  - A question can be left out of a waiting pass (section 1). The old line then comes after 30 s, and the question after the reply.
  - A scheduled run that ends while another reply holds a question waits up to its save limit and is then recorded `not-saved`, although its reply is saved later. #2939 accepted this for workspaces.
  - R14, as above.
  - On a phone the note covers the title and first line of a tool question that fills the sheet, until it is answered (g1-r2, E1).
  - A chat sheet, the blocked-creators box or a running task card can dim or cover the note (g1-r2, E2).
- **The note can lie over controls.** At phone width it covers most of the header of the Utility screen, the Back button included. Taps reach the control. The old line does the same today, but only after 30 s. MC-16840 sets the corner. Above the page's covers this now also applies to their top right controls and to the memory progress button.
- The critical alert buttons are hidden by a side chat, as today. Not changed here.
- A screen reader may read the line twice in a side chat, because the note still exists behind the layer.
- On a small phone in landscape the row takes text space from the side chat for the length of the wait.

## Finding dispositions

| Finding | Disposition |
|---|---|
| S1, side chat | **ADDRESSED.** Section 2b, SP1, SP2, mutants U1 and U3 to U8, LV3, LV8. The closure asked for a check of the stacking value; SP2 checks instead that the row stands inside the layer, which also keeps the close button free |
| S1, Quick Chat | **REBUTTED, with source.** This window cannot meet a conflict question; see below. No code, test or live row |
| E1 | **ADDRESSED.** Section 1 and Risks |
| E2 | **ADDRESSED.** The text now says 30 s after the first wait began. No reset is added |
| E3 | **ADDRESSED.** The table in section 4 names all users found |
| Advisory 1 | **ADDRESSED.** Section 3 |
| Advisory 2 | **ADDRESSED.** HT1 is clean and fails on the base |
| Advisory 3 | **ADDRESSED.** The note rises above the dialog; LV3 |
| Advisory 4 | **ADDRESSED.** Listed for the PR body |

**Why Quick Chat is not affected (READ):**
1. The compact window opens only in the desktop app: `startQuickChatCompact` returns at once unless `isTauriDesktop` (`compactController.svelte.ts`).
2. In the desktop app the store is always the app's own files: `selectStore` picks `tauri` when `isTauri` (`appStore.ts`).
3. The merge with another tab exists only for the Node store: `bootDispatch.ts` creates `fastForward` only when `session.kind === 'node'`, and `run` refuses any other kind.
4. A Hybrid reply in the browser runs on the full Hybrid screen or in a side chat. Both are covered.

If the reviewer does not accept this, the same row fits into `QuickChatCompact.svelte` with two lines. It was tried: its test failed without the row and passed with it. It needs `peerWaitingStatus` in the mocks of `QuickChatCompact.svelte.test.ts` and `compactController.svelte.test.ts`.

## Premises
- **REOPENED in r2:** `SavePopupIcon.svelte`, `SideChatLayer.svelte`, `QuickChatCompact.svelte`, the mount order in `App.svelte`, `pattern-tokens.css`, `pattern-dialog.css`, `ToastHost.svelte`, `AlertInertScope.svelte`, `alertEscape.ts`, the tool question in `AlertComp.svelte`, `d613f03c2`, `compactController.svelte.ts`, `appStore.ts`, `bootDispatch.ts`, the users in section 4.
- **REOPENED in r1:** all of `ff/prepare.ts` from `settle` to the result; `ff/index.ts`, `defer.ts`, `conversationHost.ts`; `conversationMerge.ts`; `saveLoop.ts` (gates, park, resolution, module hold, `attemptRun`, `pass`, `checkPeer`, loop); `moduleLoader.ts` valve; `utilityRuns.svelte.ts`; the send and gate parts of `utilityConversation.svelte.ts`; `scheduledRun.ts`; `commitWait.ts`; the port in `globalApi.svelte.ts`.
- **INHERITED FROM SIZING:** the chat screen never reads the park; the close prompt of the web build; the overlap with other branches.
- **Not proven:** nothing was rendered in a browser. The contrast figures are computed from the scheme colours.

## Open items
- None. The former question 1 is answered: a change to the replying conversation keeps the old line (MC-16841, product ruling). No new decision is proposed.

Artifacts:
- `C:/Users/yoonc/AppData/Local/Temp/risu-b715/askwait/design-scratch/`: r1 prototype, tests and logs.
- `C:/Users/yoonc/AppData/Local/Temp/risu-b715/askwait/design-scratch2/`: `ui.diff` (UI prototype and its tests, with the Quick Chat row, whose test is named SP3 there), `ended.diff` (the throw rule against the r1 prototype), `ff/` (store files and cleaned tests), `mut.log`, `mut.py` and the run logs.
- The code copy and its `node_modules` junction were removed. Nothing in the repository was changed.
