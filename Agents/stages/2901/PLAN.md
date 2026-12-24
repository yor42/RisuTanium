STATUS: Gate 1 passed in round 2 ([EDITORIAL]). The orchestrator carried its items E1 to E6 into this file; they are listed at the end.

# #2901 plan r3: the restart loop after a chat that runs the page out of memory

Base: `af4068244` (worktree HEAD `d1edf433a` adds only documents to it). Changed contract: persisted read/write of the device-local launch memory (`localStorage['risutanium.character.last']`) and the boot's last step. Failure scenario: a page death or force-stop during an open makes a later start open that chat again by itself.

## Summary

- Today the id is written when a character is selected, before its chat renders. The plan writes it only once the chat has opened, and the launch removes it before it reopens the chat.
- A chat the user opened is remembered once open. A chat the launch reopened is remembered only once it is open and then used: touch, key, wheel, or leaving the app (MC-16260, MC-16261).
- Result: no automatic open can re-arm itself. After a remembered chat turns deadly there is at most one automatic reopen, then Home.
- **New in r3:** "opened" no longer looks at message elements. Each `ChatBody` says while its latest render run has no result, and the chat is open when no run is waiting. This closes F1 on both screens, for the first message and for ordinary rows, without re-creating any row.
- That also removes three r2 parts: the reported set, the content check and the class-name search.
- A force-stop during a frozen launch reopen now has its own device row (DV11).
- About 100 lines in five modules (estimate). No new key, format, string or native change.
- Every regression reproducer is DESIGNED, NOT DEMONSTRATED. I ran nothing: free memory was below the brief's limit both times I checked.

## Requirements and scope

| Id | Requirement | Source |
|---|---|---|
| W1 | After a page death while a chat was opening, the next start is a usable Home. If the id was remembered from an earlier good open, one automatic reopen may die first. | sizing |
| W2 | No saved data is altered or dropped. | sizing, MC-350 |
| W3 | A chat that opened normally is reopened at launch. | MC-1310 |
| W4 | A frozen open ended by a force-stop is covered as well as a renderer loss, both after a tap and after a launch reopen. | sizing |
| W5 | Notification target, then startup resume, then restore. | MC-13122 |
| W6 | A restore that ends without opening anything leaves the memory as it found it. | header of `lastCharacterRestore.ts`, tests O5, I1 |
| W7 | A chat the launch reopened counts as used after a touch, a key press, a scroll or leaving the app, and not before. | MC-16260, product ruling |
| W8 | A chat tapped but not yet showing its messages is not reopened. This includes a slow chat and one waiting for auto-translate. | MC-16261, product ruling |
| W9 | Two cases keep the memory they had: another chat of the same character, and an archived character tapped from inside another chat. | MC-16263, product ruling, no follow-up |

Out of scope:
- a safe way to open such a chat (MC-16262, scope cut, follow-up #2904); tapping it still ends in a page death
- a size limit on the first parse (MC-16111, product ruling)
- `expandChatVariables` (#2900), the sync folder (#2585), Studio onboarding (#2850)
- the renderer-loss guard and the startup resume's own target
- the old greeting that stays visible under the new character's name while the new one renders; that is today's behaviour

`ChatBody.svelte` is in scope now. The sizing reserved it for #2897, which is merged.

## Approach and stages

One stage, one PR.

### When a chat has opened

`chatOpened()` is true when all four hold:

1. A message list is in the document: `[data-part="chat-messages"]` (classic) or `[data-part="chat-message-list"]` (shell).
2. No `ChatBody` is waiting for the result of its latest run.
3. The chat is not covered: `chatSurface.hidden` is false.
4. The selected chat is not an archived placeholder: `isColdChat(chat)` is false.

**How a body waits (condition 2).** `ChatBody` already has one effect that runs for each new run and hands its result to `commitRun`. In that effect:

- After `checkImg()`, the body takes a wait from `rowBodySettle.ts` and gets back its release function.
- When the run resolves, `commitRun` runs first, as today. The wait is released only if the result is a string.
- The effect returns the release as its cleanup. A newer run, a removed row and a destroyed body therefore drop the old wait by themselves.
- The raw-streaming branch returns before this, so it holds no wait.
- The wait is taken on EVERY pass of the effect, also for a run it has already seen. `checkImg()` reads `bodyRoot`, which is bound just after the first pass, so the effect runs a second time for the same run: the cleanup drops the first wait and the second pass takes a new one. Taking it "once per run" would leave every fresh body without a wait.

`rowBodySettle.ts` keeps the set of open waits and answers whether it is empty. The wait must be taken after `checkImg()`: if that call throws, the effect has no cleanup, and a wait taken before it would stay for ever.

**What each run state gives:**

| Run | Result | Waiting |
|---|---|---|
| Modules still loading (gated run) | `undefined` | yes, until a later run has a string |
| Display parse held | none yet | yes |
| Auto-translate decides to translate | `undefined`, then a new run | yes |
| Translation running, spinner on or off | none yet | yes |
| Parse returns an empty string | string | no |
| Parse fails four times | the raw text, a string | no |
| Renderer chunk unavailable | `undefined` | yes, for good |
| Mounted while the chat is covered | `undefined` | yes, until it is uncovered and runs |

Why the other conditions are needed:

- **List:** the archived read on the classic screen, the character grid and the lazy shell chunk have no list and no body.
- **Covered:** while Settings, Studio or the manager is open, the classic list exists with no rows, so nothing waits.
- **Placeholder:** the shell shows a finished row for the placeholder while the archived chat is read.

A comment row, "no message", the shell's streaming view and an open editor have no `ChatBody`, so they never wait.

A timer may ask this question safely. It does not decide by elapsed time, and it cannot run while a parse blocks the page. A selection's rows, their first synchronous parse and their waits all happen in the flush that follows it, before any timer or input event. When a run resolves, its markup is written in a microtask flush, also before the next timer or event.

The waits count every `ChatBody` in the page, including rows expanded in the bookmark list. That can only delay a write.

### F1: the choice, and what was compared

| Candidate | Verdict |
|---|---|
| **A wait bound to the run, in `ChatBody` (chosen)** | Covers modules, parse and translation in one place, on both screens. Covers the first message and any ordinary row that keeps its element. Creates and destroys nothing. |
| Key the first-message block on `chaId` in both list files | The reviewer's run shows it works for the held parse and translation. It does not cover ordinary rows that keep their element (below), needs two edits, and still needs the reported set, the content check and the class names. It also re-creates the greeting on every switch, so the message goes blank and its height collapses. |
| Empty the reported set at each selection | The reviewer's run shows the held parse still answers true. |
| Read the rendered content | A's greeting is content, so it answers true for X. |

**Can an ordinary row keep its element across a character switch?** Yes, on both screens:

- **Shell:** the `{#each}` key is `claimRowKey`: the message's `chatId`, or the chat id plus index when it has none. Two characters whose open chats share message ids reuse the rows. Id repair makes only `chaId` and chat ids unique, never message ids, so an imported duplicate keeps them. "Duplicate character" is not a case: the copy starts with one empty chat. A reused row gets new props, so its body starts a new run and waits.
- **Classic:** `Chats` keeps a row whose hash is equal: the text, the message id (empty if none), the index, the portrait flag, the disabled flag and the reload pointer. A kept row gets no new props. It starts no run, so there is nothing to wait for and nothing that can freeze. If X's modules are loading, the body's gate reads the selection, so it starts a gated run and waits.

**What the choice does to the rest of the screen.** It adds no reactive read and changes no markup, key or prop.

| Area | Effect |
|---|---|
| Streaming | Shell: the reply uses the streaming view, so it does not wait. Classic: raw streaming does not wait. In mode `off` each chunk starts a run, so the tail waits between chunk and result. At worst the chat is remembered when the reply ends. |
| Greeting swipe (`fmIndex`) | A new run: waits until the new greeting shows. No effect on a chat already remembered. |
| Chat switch in one character | No selection change, so nothing is asked again (MC-16263). If the character was still opening, the new chat's bodies must finish. |
| Scroll position, search hits, focus | None. No element is replaced that was not replaced before. |
| Open message editor | It replaces the body; the cleanup drops the wait. Drafts are untouched. |
| `rebuildEpoch` | The rows are re-created as today, and their new bodies wait. |
| #2897 focus release | A separate pre-effect on the markup string. Untouched. |
| `firstMessageRedraw` and parse-count tests | Unchanged. No run is added, removed or reordered. |
| `waitForRows` / `noteRowBodyRendered` | Unchanged. |

### "Leaves the app" on every platform (MC-16260)

Register with the page's leave rule, `registerLeaveFlush`, not with a raw event. `saveOnHide.ts` runs it on `visibilitychange` to hidden, on `pagehide`, on the first Back press that nothing handled, and in the desktop quit handshake.

| Platform and exit | What fires | Leave rule runs |
|---|---|---|
| Android: Home key, recents, a system picker | wry's `WryActivity.onPause` pauses the WebView, so the page turns hidden | yes |
| Desktop: close the window, or Quit | Every close is prevented. Rust hides the window and asks the page to finish (`desktop_shell.rs`), then exits. Neither page event is guaranteed. | yes, through `runQuitHandshake` |
| Desktop: close to tray | The window hides and the page keeps running | not by itself; a later Quit runs it |
| Web: close the tab or navigate; app-initiated reload | `pagehide` | yes |
| Renderer crash, force-stop in the foreground, killed browser | nothing | no, which is the point |

**What a reload means.** A reload is not a page death: the main thread is free. An opened chat comes back after it, as today. A chat still opening is not remembered, so the reload lands on Home. None of the app's reload call sites is triggered by rendering a chat without an answer from the user, so this cannot loop.

**Module change.** `saveOnHide.ts` imports the persistence module, which the restore's unit tests do not load. The registry (`registerLeaveFlush` and its runner) moves to a new leaf, `src/ts/process/leaveFlush.ts`. `saveOnHide.ts` imports the runner and re-exports `registerLeaveFlush`, so no existing importer changes. The restore imports the leaf itself.

### Use events

Listeners on `document`, capture and passive: `pointerdown`, `keydown`, `wheel`. Plus the leave rule. They are attached when a chat starts opening and removed when it is remembered or abandoned.

- `wheel` and not `scroll`: the app scrolls the list itself on open, and that fires `scroll`. A touch scroll and a scrollbar drag start with `pointerdown`.
- `click`, `pointerup` and `keyup` are not listened to.

**The opening tap cannot count as use of the chat it opens:**

1. `pointerdown` comes before the `click` that selects. When Enter or Space opens a chat, the counted `keydown` is already past the document's capture phase. No listener is attached at that moment.
2. The tail (`pointerup`, `click`, `keyup`) is not listened to.
3. A held key repeats `keydown`, and a trackpad can send `wheel` after the click. Both only ask `chatOpened()`, so they never record a chat that has not opened.
4. The stricter rule applies to chats the launch opened, which no tap opened. The one exception is under Risks.

A tap made on the frozen last frame is delivered once the parse ends. If the chat is open by then, it counts as a touch. That is a real touch and costs at most one more reopen.

### The recorder

State: the character being opened, whether the launch opened it, and the pending launch (the `chaId` the launch picked, or none).

| Event | Memory | State |
|---|---|---|
| The launch picks X | forget X just before `pick` | pending launch = X |
| The pick ends without selecting, and the recorder has seen no selection | write X back, before the returned promise resolves | pending launch cleared |
| Home, hidden or trashed selected | forget | nothing opening, pending launch cleared, timer and listeners removed |
| The same character again (reorder, a peer's update) | unchanged | unchanged |
| Another character selected | forget | opening = it. "By launch" if its `chaId` is the pending launch. Pending launch cleared, listeners attached. The 500 ms check starts unless "by launch". |
| Missing or malformed entry | unchanged | unchanged |
| Check, repeated until it writes | write the id if `chatOpened()` and the selected slot still holds that id | done, timer and listeners removed |
| Use event while opening, by tap or by launch | same condition, same write | done, timer and listeners removed |

Rules that go with the table:

- A warm restore selects inside `pick`, before the recorder is armed. The recorder's first notification counts as a selection when a launch is pending and the index is not negative. Otherwise it is skipped, as today.
- The forget comes after the guard and before the pick. A guard that refuses, a claimed launch and an unknown id write nothing.
- A `pick` that throws at once counts as a pick that ended without selecting.
- The check and the use handler catch and log errors, like the subscriber. An error ends the check.
- "By launch" compares the id only. The generation test of r2 is dropped; neither MC-16260 nor MC-16261 asks for it.

### Changes by module

1. `src/ts/gui/rowBodySettle.ts`: take a wait (returns its release) and ask whether any is open. A release that runs twice does nothing. The header says the module now holds two things: the row waits of the legacy list, and the open runs of every body. It still never touches the document.
2. `src/lib/ChatScreens/ChatBody.svelte`: the existing run effect takes and releases the wait, as described above.
3. `src/ts/process/leaveFlush.ts` (new) and `saveOnHide.ts`: the move. No behaviour change.
4. `src/ts/lastCharacterRestore.ts`: the recorder. `RestoreDeps` gains `chatOpened(): boolean` (production: the four conditions) and `onUse(callback): () => void` (returns the remover).
5. `src/ts/lastCharacterMemory.ts`, `src/ts/android/launchTarget.ts`: header comments only. No key also means "a chat that had not finished opening"; the target is remembered once its chat has opened.

### Studio opened from Home

`openStudioFromHome` selects the character and opens Studio in one synchronous stretch.

- **Recorder:** the selection forgets the id and starts the check. The chat is covered, so the check never writes. Closing Studio selects Home, which ends the opening.
- **Does the covered chat parse?** No. The classic list returns before mounting rows, the row and shell pre-effects return while hidden, a covered `ChatBody` starts no run, and `BackgroundDom` skips its parse. On close, the selection is cleared before the cover is released.
- **A page death in Studio:** the next start shows Home. The visit began on Home and no message was shown.
- **One exit keeps the selection:** the link to the classic character editor. The chat is then uncovered, renders, and is remembered like any tap.

Studio opened from inside a chat changes no selection, so the memory stays as it was.

### Everything else that sets the selection

| Source | Intent | Recorder |
|---|---|---|
| Library, rail, list, story shelf, hotkeys, shell switch, create, import, Realm import, Iris card, notification target | open the chat | normal |
| All `selectedCharID.set(-1)`: Home buttons, tray, quick chat, Hybrid entry, trash and delete | Home | forget |
| Playground (`§playground`) | hidden character | forget |
| Studio from Home | not a chat open | never written, see above |
| `globalApi.svelte.ts` list repair, trash of others (`characters.ts`), a peer's update (`fastForward`) | keep the same character at a new index, or -1 when it is gone | unchanged, or forget |
| The boot's own `set(-1)` | not a selection | before the recorder is armed |

A pick made while the character grid is open has no list in the document until the grid closes, so it waits.

### Every way an open settles late or never

"Then" is what a page death at that point leads to.

| Case | `chatOpened()` | Remembered | Then |
|---|---|---|---|
| Parse blocks the page in the mount flush (the reported case) | never asked | nothing | Home |
| One of several rows, or the first message, never finishes | false or never asked | nothing | Home |
| Selected modules loading, opened from Home or straight from another character | false | nothing | Home |
| Auto-translate running or waiting for a model, same two ways | false | nothing | Home |
| Switched straight from another character, parse not finished (changed) | false | nothing | Home |
| Same chat opened again in one page session, cached messages showing (changed) | false until the new parse ends | nothing | Home |
| Shell chunk or message list loading | false (no list) | nothing | Home |
| Shell chunk fails | the classic screen shows, then as usual | after open | as usual |
| Archived character being read, by launch, or by a tap on Home with nothing remembered | no selection yet | nothing | Home |
| Archived Y tapped on Home while X is still remembered, because the launch opened nothing (new) | no selection yet | X, until Y is selected | X opens, as on the base (Risks) |
| Archived character tapped from inside another open chat | no selection yet | the chat still open | that chat (MC-16263) |
| Another chat of the same character opened | not asked | the character | one reopen, then Home (MC-16263) |
| Archived chat being read or unreadable | false (placeholder) | nothing | Home |
| Covered by Settings, Studio or the manager before it opened | false until uncovered | nothing | Home |
| Renderer chunk unavailable | never | nothing | Home |
| Shell row whose editor replaced the body before it rendered (changed) | does not wait for that row | the id | one reopen, then Home |
| Chat opened while its reply streams (changed) | true once the other rows are done; classic mode `off` may wait for the reply's end | the id | one reopen, then Home |
| Body parse fails four times (raw text and an alert), or a row throws | true | the id | as usual |
| Group, comments only (also one that renders to empty text), blank greeting (changed) | true at the first check, once other rows are done | the id | as usual |
| Death after opening (images, background, memory growth) | true | the id for a tap, nothing for an unused launch | one reopen, or Home |

### Worst case

- Never remembered, dies while opening: 0 automatic reopens.
- Remembered from an earlier good open and now deadly: 1.
- Died after opening: 1.
- First start on the new build with an id left by the old build: 1.
- The removal had not reached disk (killed under about 2.3 s after it): 1 more for each such kill. Three deaths in 60 s also meet the native guard.
- The user uses the reopened chat and it then dies: 1 more for each use.
- The screen times out on a reopened chat: the page turns hidden, which counts as leaving. A death in the background ends the app without a relaunch, so the next start needs the user.

### Rejected

- A plain timer, or a touch or hide without `chatOpened()`: records a chat that then dies.
- Settling alone (the sizing's outline): loops on a death after the messages show.
- Remembering again after 60 seconds: rejected in MC-16260.
- A strike count in the stored value: one more death than this plan, and a new value shape.
- A native change: does not cover W4, and the page's storage is not the host's.

## Expected files

| File | Change |
|---|---|
| `src/ts/gui/rowBodySettle.ts` | the open-run waits, header |
| `src/lib/ChatScreens/ChatBody.svelte` | the run effect takes and releases a wait |
| `src/ts/process/leaveFlush.ts` (new), `src/ts/process/saveOnHide.ts` | the leave registry moved, `registerLeaveFlush` re-exported |
| `src/ts/lastCharacterRestore.ts` | recorder, put back, two dependencies, header |
| `src/ts/lastCharacterMemory.ts`, `src/ts/android/launchTarget.ts` | header comments |
| `src/ts/lastCharacterRestore.test.ts` | new cases, changed expectations below |
| `src/ts/lastCharacterRestore.changeChar.svelte.test.ts` | new cases. The `globalApi` mock gains `hasUnsavedSaveMarks`, `requestNetSweep` and `requestSaveNow`, which the leave rule reads. |
| `src/ts/bootstrap.lastCharacter.test.ts` | new case; R1, R3 |
| `src/ts/android/launchTarget.test.ts`, `launchTarget.resume.test.ts`, `launchTarget.changeChar.svelte.test.ts` | the assertions that read the key right after a selection |
| `src/lib/ChatScreens/Chats.launchMemory.svelte.test.ts` (new) | classic screen, real components |
| `src/lib/ChatShell/ShellMessageList.launchMemory.svelte.test.ts` (new) | shell, real components |

Not changed (r2 listed or considered them): `src/ts/chatShell/hitMarks.ts`, `ShellMessageList.svelte`, `DefaultChatScreen.svelte`, `Chats.svelte`.

Existing expectations that change by design, so Gate 2 does not read them as weakened. Each must still assert the final memory, now after the chat has opened.

- `lastCharacterRestore.test.ts`: L2 (claimed), S6, O5 (all endings and the rejecting pick), O6, R3, "repeated selection", "reorder", "a restore that selects", O6b. O5 changes from "no writes" to "the memory ends as it began".
- `lastCharacterRestore.changeChar.svelte.test.ts`: the first I1. The superseded cases keep their expectation.
- `bootstrap.lastCharacter.test.ts`: R1 (no key until used), R3. G1 keeps its expectation.
- `launchTarget.test.ts`: L6, L8 (its second read), L7 (no key until used). `launchTarget.resume.test.ts`: A7 (i). `launchTarget.changeChar.svelte.test.ts`: both L4 tests.

Test hygiene: the check is a real timer and the waits are module state. A suite that mounts bodies or puts a list in the document must select Home, then unmount, before it drops store subscribers.

## Invariants and compatibility

1. The id is in storage only while the character it names has opened, or while no launch has spent it yet. The two MC-16263 cases and the put-back under Risks are the exceptions.
2. The launch never picks an id that is still in storage. (Storage that refuses the removal is outside this.)
3. A chat the launch opened is written again only from a use event.
4. A pick that opens nothing leaves the memory as it was, unless a selection happened since.
5. A read-only page neither restores nor writes. A skipped restore writes nothing.
6. Key and value stay `{"chaId":"..."}`. An older build reads the same value and reads no key as Home. This build reads an older build's value.
7. The database, saving, dirty tracking, `.bin` and `.rtb` are untouched. The key is excluded from side stores (`sideStores.test.ts`), and upstream has no such key. The leave callback marks nothing and never dirties the page.
8. No reactive dependency is added. The question is asked in a timer or an event. The wait in `ChatBody` is plain state.
9. (new) A body holds at most one wait, for its latest run. It ends with that run's string result, with the next pass of the effect, or with the body.

## Acceptance scenarios

| Id | Scenario | Expected |
|---|---|---|
| A1 | The launch reopens X; the page dies or is force-stopped before X opens; next start | Home, no pick |
| A2 | The user taps X on Home; the page dies or is force-stopped while it opens; next start | Home, no pick |
| A3 | The user taps X; it opens; next start | X reopens |
| A4 | The launch reopens X; it opens; nobody uses it; the page dies on screen; next start | Home |
| A5 | The launch reopens X; it opens; the user touches, types, scrolls or leaves the app; next start | X reopens |
| A6 | The launch's pick is refused, gone, superseded or throws | memory as before |
| A7 (corrected) | The user picks Y while the launch's archived X waits | Y is remembered once open. Once Y is selected, X is never written back. If Y is archived too, see Risks. |
| A8 | Home, hidden or trashed selected before the chat opened | nothing remembered, no check and no listener left |
| A9 | Several rows, or the first message, still pending | not remembered until the last has rendered |
| A10 | Modules or the shell list still loading | not remembered |
| A11 | Comments only (also an empty one), blank greeting, empty rendered message | remembered |
| A12 | A notification target or startup resume claims the launch | precedence unchanged; the target is remembered once open |
| A13 | Studio opened from Home; closed, or the page dies in it | nothing remembered, no display parse, next start Home |
| A14 | The selected chat is archived and still being read | not remembered until its messages show |
| A15 | dropped with the generation test | |
| A16 (new) | A is open; the user switches straight to X; X's modules, display parse or translation is not finished | nothing remembered; X once its message shows |

## Required tests

R = regression reproducer against `af4068244`. G = compatibility guard, may pass before and after. D = diagnostic. Every R is DESIGNED, NOT DEMONSTRATED. The base ignores extra `RestoreDeps` fields at run time. R files import only modules the base has, so none fails on a missing export. `store` is a fake memory that `write` updates and `storedChaId` reads.

| Id | Scenario | Class | Pre-fix base and expected failure | Fixture |
|---|---|---|---|---|
| T1 | A1 | R | when `pick` runs, `store` is `c1`; expected null | `lastCharacterRestore.test.ts`, injected deps |
| T2 | A1 twice | R | a second start on the same `store` picks again; expected no pick. `chatOpened` false throughout | unit |
| T3 | A2 | R | `store` is `c2` right after the selection; expected null for any number of checks. Starts from a store that holds a third id | unit, fake timers |
| T4 | A3 | G | final memory `c2`: the base has it at once, the fix after a check | unit, fake timers |
| T5 | A4 | R | `store` is `c1` with `chatOpened` true and no use; expected null after 60 s of checks | unit, fake timers |
| T6 | A5 | G | `c1` after a use once opened. A use before opening writes nothing, and a later one does | unit |
| T7 | A6 | G | every ending, a throw and a rejection: the memory ends as `c1` when `end` resolves | unit |
| T8 (changed) | A7 | G | X's pick lands after Y was recorded: ends as `c2`. X's pick lands after Y and then Home: ends as null | unit; the order is fixed by the test |
| T9 (changed) | A8 | G | after Home: memory null, no timer pending (`vi.getTimerCount()` is 0) and the remover from `onUse` called once. Same for a hidden and a trashed selection. The base also ends as null; it fails only the remover assertion, which is not a reproduction | unit, fake timers, spy remover |
| T10 | a reorder while opening; the slot at the index holds another character at the check | G | the first ends as the id, the second writes nothing | unit |
| T11 | A1 through the real boot | R | boot twice over one `localStorage` with no chat list; the second boot calls the pick, expected not | `bootstrap.lastCharacter.test.ts`, literal `{"chaId":"c2"}` |
| T12 | a warm restore through the real `changeChar` | R | the key still holds `zero` after the selection; expected null | `lastCharacterRestore.changeChar.svelte.test.ts`, production deps |
| T13 | A5 with the real sources, one case each: `pointerdown`, `keydown`, `wheel`, hidden and `pagehide` through `startSaveOnHide()`, and `flushPageBeforeLeaving()` as the desktop quit calls it. Turning visible writes nothing | G | the base holds the key throughout | same file, a list element in the document |
| T14 | A2, A9, A11 on the classic screen: real `Chats` with three rows, plus a real first-message `Chat` beside the list as `DefaultChatScreen` renders it; held `ParseMarkdown`; production recorder | R | the key holds the id while a parse is held; expected null until the last one resolves, with the first message resolved last. Includes a row that resolves to an empty string and a comment row | modelled on `Chats.surfaceHold.svelte.test.ts` |
| T15 (changed) | the same on the shell: real `ShellMessageList`, `ShellMessage`, `ChatBody`, with a first message. The comment row renders to empty text | R | as T14 | modelled on `ShellMessageList.chatSwitch.svelte.test.ts`, whose rows are real; its parser double becomes a held one |
| T16 | A10: module stubs pending; no list in the document | R | the key holds the id; expected null | T14 harness, held loader from `Chat.moduleFirstLoad.svelte.test.ts` |
| T17 | A12 | G | the L tests of `launchTarget*.test.ts`, with the key read after opening | existing |
| T18 | dropped: `bodyRendered` stays in `hitMarks.ts` | | | |
| T19 | a throwing `write` or `chatOpened` stops no later subscriber and leaves no unhandled error | G | existing O7, extended to the check and the use handler | unit |
| T20 | dropped with A15 | | | |
| T21 | the tail of a tap: a `pointerdown` before the launch's selection, then `pointerup`, `click`, `keyup` and `scroll` on the opened chat | R | the key holds `zero`; expected null after all of them | T13 file, real sources |
| T22 | A13: the surface is installed; a character with more messages than the loaded window is selected and `studioOpen` set in one stretch. Then both exits: Home, and uncovered with the selection kept | R | the key holds the id while covered; expected null after 10 checks. Also: no `ParseMarkdown` or `risuChatParser` call while covered; after Home null; after uncovering, the id once the rows render | T14 harness with `installChatSurface()` |
| T23 | A14: the first message starts with the archive header; a list in the document; then real messages replace it | R | the key holds the id; expected null until replaced | T13 file; placeholder built from the exported `coldStorageHeader` plus an id, as the archiver stores it |
| T24 | the leave registry after the move | G | existing `saveOnHide.test.ts`, `characterMetaMemo*.test.ts` and `ownerHistory.leave*.test.ts` unchanged | existing |
| T25 (new) | A16 on the shell, cases below | R | after the switch the key holds X; expected null while held | T15 file |
| T26 (new) | A16 on the classic screen, cases below | R | as T25 | T14 file |
| T28 (new) | `checkImg()` throws in one pass: no wait stays behind, and a chat opened later is still remembered | G | not applicable to the base, which has no waits | T14 file |
| T27 (new) | `ChatBody` behaves as before | G | existing `ChatBody.*`, `Chat.*`, `Chats.*`, `ShellMessageList.firstMessageRedraw`, `ShellMessageList.chatSwitch` and `ShellMessageList.parseCount` tests unchanged | existing |

**T25 and T26, the closure tests for F1.** Real components and the production recorder on each screen. The launch is passed as claimed, so only the switch is under test. A is open and remembered. X has no message, only its greeting. The switch sets the selection and the screen's props in one step, with no Home between.

| Case | Held | Expected |
|---|---|---|
| (a) | X's modules: the loader is held | null after two checks and a `pointerdown`; X after the load and the parse |
| (b) | X's `ParseMarkdown` | same |
| (c) | X's `translateHTML`, with auto-translate on and A already translated; spinner on and off | same |
| (d) | A is open but NOT remembered, because it never finished: its parses stay unanswered. X's parse is answered | X remembered; A's unanswered runs do not hold it back |
| (e) | A and X each hold a message with the same `chatId` and text. Shell: X's row parse is held | Shell: null, then X. Classic: the kept row starts no run, and X is remembered once its greeting shows |

- (f), classic only: X is selected while the chat is covered, then uncovered with X's parse held. Nothing is remembered until that parse ends. T22 covers a fresh list only.
- Cases (a) to (c) first assert that the greeting's body element is the same before and after the switch. Without that the test would not cover the defect.
- The classic harness passes the first-message `Chat` new props and does not key it, as `DefaultChatScreen` does.
- `createSimpleCharacter` in both harnesses returns the real `chaId`. A constant double would hide the character change from the translation decision.
- Hold `translateHTML` itself in (c), not the parse before it.
- **These tests must fail without the structural fix even with the rest of the plan in place. The mutant is M21.**

Plus `pnpm check`, and the existing `Chats.rowHold`, `legacyRowVisibility`, `homeStudio*` and `quitHandshake` tests.

### Device and PC rows

**Build steps** (live-checks.md, Builds):

1. Take the build slot: `node .claude/scripts/workflow-control.mjs lease-acquire --pool android-build --request <id> --token <token> --holder <id> --priority normal --ticket 2901`. Poll in the background until granted. Also take one heavy-job slot, and check for at least 14 GB of free RAM first.
2. Build from an isolated worktree: detached HEAD at the reviewed commit, `node_modules` as a junction, no `pnpm install`. It needs the gitignored Android files: a `TauriActivity.kt` under a `generated` folder, and `proguard-tauri.pro`. `build-apk.ps1` names what is missing.
3. Register the build dispatch with the lease request and token, `devicePhase` build, and `checkout:<source root>`.
4. Run `pwsh -NoProfile -File Agents\Tools\device\build-apk.ps1 -OutDir <scratch> -Kind debug -RepoRoot <worktree>`.
5. Record the APK's SHA-256 and the commit, then release the heavy-job slot and the build slot. Do not take a phone lease before this.
6. Take the `note9` lease. Run `workflow-device-reset.mjs start` with `--apk` and `--apk-sha256`. Import the synthetic `big-legacy.bin` with `import-bin.ps1`, and take a snapshot.

The rows run as one guarded script (MC-3768) with an explicit serial. It stops at the first unexpected state with exit 89. Deaths are counted from the `RendererLoss` log lines; the key and the DOM are read over CDP. "No input" also means no CDP input. Screenshots of Home and of a reopened chat must be opened before a pass is claimed.

"key = T6" means: write the key over CDP on Home, wait 5 s so it is on disk, force-stop, and only then start.

| Row | Steps | Pass | Fail |
|---|---|---|---|
| DV1 (R) | key = T6 Plain, start, no input, 200 s | exactly 1 death, then Home, key absent | 2 or more deaths (base: 4) |
| DV2 (R) | Home, tap T6, no more input, 200 s | exactly 1 death, then Home | 2 or more deaths |
| DV3 (R, claim corrected) | Home, tap T6, wait 5 s frozen, force-stop, start, 120 s | Home, 0 deaths. Shows that a frozen open after a tap writes nothing. It says nothing about a removal: the key is already absent on Home. | T6 opens |
| DV4 (G) | tap T5 Latin, wait for the key (cap 90 s), wait 5 s, force-stop, start | T5 reopens | Home |
| DV5 (G) | after DV4, wait until T5's messages are in the DOM; no touch; Home key; wait 5 s; force-stop; start | T5 reopens | Home |
| DV6 (R) | after DV5, wait until T5's messages are in the DOM; no touch; force-stop with the chat on screen; start | Home (MC-16260) | T5 reopens, as on the base |
| DV7 | dropped: with the key absent it measured nothing, and the sizing already measured the short window | | |
| DV8 (G) | on the Home a DV1 run ended on: Settings, data page, Make a backup, choose `.bin`, answer the leave-out question if it appears | the system save sheet opens, 0 deaths. Then press Back once; no file is saved | no sheet, or a death |
| DV9 (G) | same Home: open T6 in Studio from the library, wait 60 s, close Studio | 0 deaths, key absent while open and after, the library shows | a death, or the key present |
| DV10 (G) | same Home: move T6 to the trash from the library (`library-trash`), wait 5 s, force-stop, start | the T6 row is gone from the library, Home, 0 deaths | T6 is still listed, or a death |
| DV11 (R, new) | key = T6, start, no input, wait until the freeze has lasted 5 s, force-stop, start, 120 s | Home and 0 deaths. Shows the launch's removal reaches disk while the page is frozen. | T6 opens |
| PC1 (G) | desktop build, synthetic profile: the launch reopens a chat, no input, close the window with a close message, start | the chat reopens | Home |

- DV11 details: the freeze starts at the first CDP evaluation that gets no answer in 1 s, and it must stay unanswered for 5 s. The row is invalid, not passed, if a renderer loss is logged before the force-stop, or if the key was not present when the first start began.
- DV11 also records the time of the last answered evaluation and whether Home was drawn, so a boot stall before the removal is not read as a failed removal.
- If DV11 fails, the removal does not survive this case and the mechanism needs a new plan. Do not record it as a limitation.
- Order: DV2 to DV6, DV11, then DV1 last, then DV8, DV9 and DV10 on the state it leaves. DV10 comes last because it removes the card.
- Run DV1, DV2, DV4 and DV11 on both the classic screen and the shell.
- Sizing row A1 is the demonstrated pre-fix run for DV1. DV2, DV3, DV6 and DV11 still need a run on the base build before they count as demonstrated reproducers.
- PC1 also checks something I could not settle from source: whether a `localStorage` write made just before the desktop process exits reaches disk. If it fails, bring the result back before the PR; do not record it as a pass.

## Mutants to kill

| Id | Mutant | Must fail |
|---|---|---|
| M1 | no forget before the pick | T1, T2 |
| M2 | no forget when another character is selected | T3 |
| M3 | the check writes without asking `chatOpened()` | T3 |
| M4 | a launch-opened chat also gets the check | T5 |
| M5 | the use handler does not ask `chatOpened()` | T6 |
| M6 | no put-back after a pick that opened nothing | T7 |
| M7 | the put-back ignores that a selection happened | T8 |
| M8 | Home does not end the opening | T9 (a timer or a listener remains) |
| M9 | the check does not compare the selected slot's id | T10 |
| M10 | the recorder's first notification is always skipped | T13 (a warm restore is never remembered again) |
| M11 | `pointerdown`, `keydown`, `wheel` or the leave registration removed, one at a time | T13, the matching case |
| M12 | `chatOpened()` ignores a missing list | T16 |
| M13 (changed) | one released wait releases all of them | T14, T15 |
| M14, M15, M16 | dropped: the reported set, the report rule and the search inside the list no longer exist | |
| M17 | the cover condition is dropped | T22 |
| M18 | the archived-placeholder condition is dropped | T23 |
| M19 | dropped with the generation test | |
| M20 | `click`, `pointerup`, `keyup` or `scroll` also counts as use | T21 |
| M21 (new) | two forms, both must fail: (i) a body takes a wait only for its first run; (ii) a pass for a run already seen takes no wait | (i) T25 and T26, (a), (b) and (c); (ii) T14, T15, T25 and T26 |
| M22 (new) | the wait is released by any result, `undefined` included | T16, T25 (a), T26 (a) |
| M23 (new) | the effect does not release the wait in its cleanup | T25 (d), T26 (d) |
| M24 (new) | the wait is taken before `checkImg()` | T28 |

## Risks and trade-offs

- W3 narrows by ruling: a reopened chat nobody used that ends on screen is not reopened (MC-16260), and neither is a slow chat left before it opened (MC-16261).
- **F4, maintainer question Q1.** The launch opened nothing (its guard refused, or its read of archived X was superseded or ended first), so X is still remembered on Home. The user taps archived Y. An app that ends while Y is being read opens X at the next start instead of Home. One archived read is enough. The base does the same, and it cannot loop. Skipping the put-back would not close it, because an archived tap changes no selection until its read ends.
- **Known limitation (r2's generation test).** A user who taps the same archived character the launch is still reading must use the chat once before it is remembered. Leaving the app counts, so only a death or force-stop on an untouched screen lands on Home.
- A user who only reads a reopened chat, and whose app is killed within about 2.3 s after leaving, starts on Home. The write must reach disk first.
- A chat killed within about 3 s after it opened is not reopened: up to 0.5 s for the check plus the write window.
- Reopening a chat in the same page session now waits for its new parse, although cached messages already show. That is stricter than r2 by the length of that parse.
- On desktop, closing to the tray is not leaving. If the computer then shuts down without a Quit, an unused reopened chat is not remembered.
- With TalkBack, a double tap may reach the page as a click with no `pointerdown`. Leaving the app still counts. I did not verify what TalkBack sends.
- A card script or plugin that dispatches `pointerdown` counts as use. It needs a chat that is already open, so this is accepted.
- A chat that never settles is asked every 500 ms while selected. The question reads the wait set first, so it is cheaper than r2's search.
- `ChatBody.svelte` runs for every message. The change adds one set insert and one delete per run, and no reactive read.
- The definition depends on two `data-part` names. T14 and T15 fail on a rename.
- The durability figures come from one phone, one WebView and a page that was not frozen. Only DV11 covers a removal on a frozen page. DV1 also starts with the key present, but it ends in a renderer death about 45 s later.

## Changes from r2

| Finding | Disposition |
|---|---|
| F1, reused first-message body counts as opened | ADDRESSED. "Opened" is bound to each body's latest run in `ChatBody`. Ordinary rows that keep their element are covered too. T25, T26, M21 to M23. |
| F2, DV3's claim and the missing row | ADDRESSED. DV11 added. DV3 and Risks corrected. DV7 dropped. |
| F3, T9 cannot kill M8 | ADDRESSED. T9 asserts that no timer and no listener remains. |
| F4, two archived reads at once | ADDRESSED as a known limitation, because the simple fix does not close the gap. A7 and the table corrected. |
| F5, empty shell comment row | ADDRESSED by the new signal: a row without a `ChatBody` never waits. Row corrected, T15 covers it. |
| Simplification: drop the generation part | ADOPTED. A15, T20 and M19 dropped. Neither MC-16260 nor MC-16261 requires it. |
| Larger cut (remember only on use) | Not raised. F1 is not costly. |

Also changed: base commit; `hitMarks.ts` no longer touched; T18 and M14 to M16 dropped; OQ1 replaced by MC-16263.

## Premises

| Premise | Status |
|---|---|
| `ShellMessageList.svelte` and `DefaultChatScreen.svelte` did not change between `5f6bf3021` and the new base; `ChatBody.svelte` gained only the #2897 pre-effect | REOPENED (`git diff`) |
| Both first-message blocks are keyed on `rebuildEpoch` only | REOPENED, new base |
| `ChatBody` has one effect per run; `commitRun` drops a superseded run; only a string result is shown as a rendering | REOPENED, new base |
| A gated run resolves to `undefined`; the auto-translate decision returns `undefined` before it translates | REOPENED (`startRun`, `markParsing`) |
| On a character switch the reused body starts a new run, because `createSimpleCharacter` returns a new object with another `chaId` | REOPENED |
| Row keys: `claimRowKey` on the shell, the content hash in `Chats` | REOPENED |
| Message ids are not made unique across characters; "duplicate character" copies no chat | REOPENED (`repairCharacterIds`, `duplicateCharacter`) |
| Comment, "no message", streaming view and editor render no `ChatBody` | REOPENED (`ShellMessage.svelte`, `Chat.svelte`) |
| Outside the two chat screens, only the bookmark list renders message bodies in the app | REOPENED (search of `src`) |
| The id is written on selection, before rendering (`armRecorder`) | REOPENED |
| A warm restore selects synchronously inside `pick`; an archived one reads first; other outcomes do not select (`changeChar`) | REOPENED |
| The leave rule's registry and its runner | REOPENED (`saveOnHide.ts`) |
| The leave rule runs on an unhandled Back and in the desktop quit; every desktop close is prevented | INHERITED from r2, checked by Gate 1 |
| wry and tao do not change WebView visibility when the window hides on Windows | INHERITED from r2 |
| Covered rows, bodies and background do not parse | INHERITED from r2; the `ChatBody`, `Chat`, `Chats` and `ShellMessage` parts REOPENED |
| The new imports of `lastCharacterRestore.ts` do not break its suites | INHERITED from the Gate 1 import run |
| Keying or clearing the reported set: observed answers | INHERITED from the Gate 1 probe logs |
| A background renderer loss ends the app without a relaunch; a notification target is handed over once | INHERITED from r2 |
| Cause, death timings, and the 0.4 s and 2.3 s durability figures | INHERITED FROM SIZING |
| The chosen signal answers false in cases (a) to (c) | REASONED from source, not run. T25 and T26 decide it. |
| Where inside the parse T6 dies, and what else could kill a page after opening | NOT ESTABLISHED; the use rule does not depend on it |

## Open items

No open product question blocks the work.

For the Orchestrator:

- **F4 and MC-16261.** See Risks. The maintainer decides; the answer is recorded in `Agents/mc/oomloop.md`.
- **An existing classic-screen behaviour I noticed, not caused here.** A row kept by its hash across characters keeps the name and character object it was mounted with. It needs the same message id, text and index in both open chats. From source only, not reproduced; suggest a separate check.
- The runner page (Node server, `#risu-runner`) also runs the restore and would spend the id of its own browser profile on each start. It matters only if someone shares that profile with normal use. No change is proposed.
- Startup resume, checked by the orchestrator from source: the Hybrid screen shows each turn as plain text (`UtilityScreen.svelte`, `utility-turn-text`), with no CBS parse and no markup. The cause of this ticket cannot occur there. Not run on a device.
- The changed contract is persisted read/write, so Gate 1 and Gate 2 go to `opus-reviewer`. The plan is easy to reverse, so no `senior-advisor` challenge is proposed.
- Artifacts: this file only. No probe was run: free RAM was 4.7 GB, then 3.8 GB, against the 5 GB limit.

## Gate 1 round 2 items carried by the orchestrator

| Id | Item |
|---|---|
| E1 (G1) | F4 needs one archived read, not two. Risks, the settle table and Open items corrected. |
| E2 (G2) | The wait is taken on every pass of the effect. Text, invariant 9 and M21 corrected. |
| E3 | T28 and M24: the position after `checkImg()`. |
| E4 | DV11 records what is needed to tell a boot stall from a failed removal. |
| E5 | T25/T26 (d): A is not remembered. |
| E6 | T26 (f): selected while covered, then uncovered. |
