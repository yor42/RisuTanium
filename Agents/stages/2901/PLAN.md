STATUS: PLAN READY. OQ1 was answered after this plan was written: acceptable, MC-16263 (product ruling), no follow-up issue.

# #2901 plan r2: the restart loop after a chat that runs the page out of memory

Base: `5f6bf3021` (HEAD `f6c400b99` adds documents only). Changed contract: persisted read/write of the device-local launch memory (`localStorage['risutanium.character.last']`) and the boot's last step. Failure scenario: a page death or force-stop during an open makes a later start open that chat again by itself.

## Summary

- Today the id is written when a character is selected, before its chat renders. The plan writes it only once the chat has opened, and the launch removes it before it reopens the chat.
- A chat the user opened is remembered once open. A chat the launch reopened is remembered only once it is open and then used: touch, key, wheel, or leaving the app (MC-16260, MC-16261).
- Result: no automatic open can re-arm itself. After a remembered chat turns deadly there is at most one automatic reopen, then Home.
- "Leaves the app" uses the page's existing leave rule (`saveOnHide.ts`), which already covers hidden, `pagehide` and the desktop quit handshake. `visibilitychange` alone is not enough on desktop.
- About 110 lines in four modules. No new key, format, string or native change. `ChatBody.svelte` is untouched.
- r1 was wrong in four places; see "Changes from r1".
- One open product question (OQ1). It does not block: the plan's default is safe, and covering it later only adds code.
- Every regression reproducer is DESIGNED, NOT DEMONSTRATED. I ran no tests or builds.

## Requirements and scope

| Id | Requirement | Source |
|---|---|---|
| W1 | After a page death while a chat was opening, the next start is a usable Home. If the id was remembered from an earlier good open, one automatic reopen may die first. | sizing |
| W2 | No saved data is altered or dropped. | sizing, MC-350 |
| W3 | A chat that opened normally is reopened at launch. | MC-1310 |
| W4 | A frozen open ended by a force-stop is covered as well as a renderer loss. | sizing |
| W5 | Notification target, then startup resume, then restore. | MC-13122 |
| W6 | A restore that ends without opening anything leaves the memory as it found it. | header of `lastCharacterRestore.ts`, tests O5, I1 |
| W7 | A chat the launch reopened counts as used after a touch, a key press, a scroll or leaving the app, and not before. | MC-16260, product ruling |
| W8 | A chat tapped but not yet showing its messages is not reopened. This includes a slow chat and one waiting for auto-translate. | MC-16261, product ruling; limits in OQ1 |

Out of scope:
- a safe way to open such a chat (MC-16262, scope cut, follow-up #2904); tapping it still ends in a page death
- a size limit on the first parse (MC-16111, product ruling)
- `ChatBody.svelte` and its tests (#2897), `expandChatVariables` (#2900), the sync folder (#2585), Studio onboarding (#2850)
- the renderer-loss guard and the startup resume's own target

## Approach and stages

One stage, one PR.

### When a chat has opened

`chatOpened()` in `rowBodySettle.ts` is true when both hold:

1. A message list is in the document: `[data-part="chat-messages"]` (classic) or `[data-part="chat-message-list"]` (shell).
2. No message body is waiting. A body is an element matching `.chat-width.chattext`, searched in the whole document. It waits when its `ChatBody` has not reported and `bodyRendered(body)` is false (empty, the `role="status"` indicator, or the translation spinner).

The production dependency adds two conditions from state that already exists:

3. The chat is not covered: `chatSurface.hidden` is false.
4. The selected chat is not an archived placeholder: `isColdChat(chat)` is false.

Why each part is needed:

- **The report** covers a message whose rendered HTML is empty. Content alone would call it waiting for ever.
- **The content check** covers bodies with no `ChatBody`: a comment, "no message", the streaming view, raw streaming text.
- **The whole document, not the list:** on the classic screen the first message is a sibling of the list, not inside it (`DefaultChatScreen.svelte` renders it after `<Chats>`).
- **Both classes:** `chattext` alone also matches creator notes, onboarding and an alert. Only the two message bodies carry both.
- **Covered:** while Settings, Studio or the manager is open, the classic list exists with no rows. A group, or a chat longer than the loaded window, would look opened.
- **Placeholder:** the shell shows a row for the placeholder while the archived chat is read.

A timer may ask this question safely. It does not decide by elapsed time, and it cannot run while a parse blocks the page. Each row's first synchronous parse runs in the flush that mounts the row, before any timer task.

### Is there a simpler signal (brief item 4)

No reliable one exists without editing `ChatBody.svelte`:

| Candidate | Why not |
|---|---|
| "Some `ChatBody` reported" (a counter) | True after the first of several rows. Never true for a chat with only comments or no messages, which breaks W3. |
| `waitForRows` | Needs the row list. The shell never registers one, and the classic first message is not in it. |
| Two frames or idle time after the selection | True while modules, the shell chunk or a translation are still loading. |
| `isChatOnScreen` | Says the view shows, not that messages rendered. |
| `[data-part="chat-message-body"]` | Exists on the shell only. |

The class names are a small risk. `ShellMessage.presentation.svelte.test.ts` already pins them on the shell, and the parser rewrites every card style to `.chattext`. T14 and T15 mount the real components, so a rename fails them.

### "Leaves the app" on every platform (brief, MC-16260)

Decision: neither raw event. Register with the page's leave rule, `registerLeaveFlush`. `saveOnHide.ts` runs it on `visibilitychange` to hidden, on `pagehide`, on the first Back press that nothing handled, and in the desktop quit handshake.

| Platform and exit | What fires | Leave rule runs |
|---|---|---|
| Android: Home key, recents, a system picker | wry's `WryActivity.onPause` pauses the WebView, so the page turns hidden | yes |
| Desktop: close the window, or Quit | Every close is prevented. Rust hides the window and asks the page to finish (`desktop_shell.rs`), then exits the process. wry changes the WebView's visibility only on request, not when the window hides, so neither event is guaranteed. | yes, through `runQuitHandshake` |
| Desktop: close to tray | The window hides and the page keeps running | not by itself; a later Quit runs it |
| Web: close the tab or navigate | `pagehide`, and hidden | yes |
| App-initiated reload | `pagehide` | yes |
| Renderer crash, force-stop in the foreground, killed browser | nothing | no, which is the point |

**What a reload means.** A reload is not a page death: the page is alive and its main thread is free. An opened chat is remembered and comes back after the reload, as today. A chat still opening is not remembered, so the reload lands on Home. None of the app's reload call sites is triggered by rendering a chat without an answer from the user, so this cannot loop.

**Module change.** `saveOnHide.ts` imports the persistence module, which the restore's unit tests do not load. The registry (`registerLeaveFlush` and its runner) therefore moves to a new leaf, `src/ts/process/leaveFlush.ts`. `saveOnHide.ts` imports the runner and re-exports `registerLeaveFlush`, so no existing importer changes.

### Use events (brief items 1 and 3)

Listeners on `document`, capture and passive: `pointerdown`, `keydown`, `wheel`. Plus the leave rule above. They are attached when a chat starts opening and removed when it is remembered or abandoned.

- `wheel` and not `scroll`: the app scrolls the list itself on open, and that fires `scroll`. A touch scroll starts with `pointerdown`, and so does dragging a scrollbar.
- `click`, `pointerup` and `keyup` are not listened to.

**Can the opening tap count as use of the chat it opens?** No:

1. Order: `pointerdown` comes before the `click` that selects. When Enter or Space opens a chat, the counted `keydown` is over or already past the document's capture phase. At that moment nothing is opening and no listener is attached.
2. The tail (`pointerup`, `click`, `keyup`) is not listened to.
3. A held key repeats `keydown`, and a trackpad can send `wheel` after the click. Both can only ask `chatOpened()`, the same question the timer asks, so they never record a chat that has not opened.
4. The stricter rule applies only to chats the launch opened, which no tap opened.

A tap made on the frozen last frame is delivered once the parse ends. If the chat is open by then, it counts as a touch. That is a real touch, and it costs at most one more reopen.

### The recorder

State: the character being opened, whether the launch opened it, and the pending launch (`chaId` plus the pick's own generation).

| Event | Memory | State |
|---|---|---|
| The launch picks X | forget X just before `pick` | pending launch = X and the generation the pick holds |
| The pick ends without selecting, and the recorder has seen no selection | write X back, before the returned promise resolves | pending launch cleared |
| Home, hidden or trashed selected | forget | nothing opening, pending launch cleared, timer and listeners removed |
| The same character again (reorder, a peer's update) | unchanged | unchanged |
| Another character selected | forget | opening = it. "By launch" only if a launch is pending and `generation()` still equals its generation. Pending launch cleared, listeners attached. The 500 ms check starts unless "by launch". |
| Missing or malformed entry | unchanged | unchanged |
| Check, repeated until it writes | write the id if `chatOpened()` and the selected slot still holds that id | done |
| Use event while opening, by tap or by launch | same condition, same write | done |

Rules that go with the table:

- A warm restore selects inside `pick`, before the recorder is armed. The recorder's first notification therefore counts as a selection when a launch is pending and the index is not negative. Otherwise it is skipped as today.
- The generation test covers a user who taps the same archived character while the launch is still reading it. That is the user's open, so the timer applies.
- The forget comes after the guard and before the pick. A guard that refuses, a claimed launch and an unknown id write nothing.
- A `pick` that throws at once counts as a pick that ended without selecting.
- The check and the use handler catch and log errors, like the subscriber. An error ends the check.

### Changes by module

1. `src/ts/gui/rowBodySettle.ts`: `noteRowBodyRendered` remembers the reported body in a `WeakSet`, before its early return for "no open wait". `bodyRendered` moves here from `chatShell/hitMarks.ts`, which re-exports it. New `chatOpened()` with conditions 1 and 2. The header line "Nothing here touches the document" becomes "nothing here writes to the document or adopts a sheet".
2. `src/ts/process/leaveFlush.ts` (new) and `saveOnHide.ts`: the move described above. No behaviour change.
3. `src/ts/lastCharacterRestore.ts`: the recorder. `RestoreDeps` gains `chatOpened(): boolean` and `onUse(callback): () => void` (returns the remover). Production `chatOpened` adds conditions 3 and 4.
4. `src/ts/lastCharacterMemory.ts`, `src/ts/android/launchTarget.ts`: header comments only. No key also means "a chat that had not finished opening"; the target is remembered once its chat has opened.

### Studio opened from Home (brief item 1)

`openStudioFromHome` selects the character and opens Studio in one synchronous stretch.

- **Recorder:** the selection forgets the id and starts the check. The chat is covered, so the check never writes. Closing Studio selects Home, which ends the opening. The key stays absent throughout, where today it is written and then cleared.
- **Does the covered chat parse?** No. The classic list returns before mounting rows. The row and shell pre-effects return while hidden, a covered `ChatBody` starts no run, and `BackgroundDom` skips its parse. On close, the selection is cleared before the cover is released, so the chat never shows. Studio itself calls the CBS parser only for a preview the user opens.
- **A page death in Studio:** the next start shows Home. That is right: the visit began on Home and ends on Home, and no message was ever shown. Today that start opens the chat, which for T6 starts the loop.
- **One exit keeps the selection:** the link to the classic character editor. The chat is then uncovered, renders, and is remembered by the check like any tap.

Studio opened from inside a chat changes no selection, so the memory stays as it was.

### Everything else that sets the selection (brief item 2)

| Source | Intent | Recorder |
|---|---|---|
| Library, rail, list, story shelf, hotkeys, shell switch, create, import, Realm import, Iris card, notification target | open the chat | normal |
| All `selectedCharID.set(-1)`: Home buttons, tray, quick chat, Hybrid entry, trash and delete | Home | forget |
| Playground (`§playground`) | hidden character | forget |
| Studio from Home | not a chat open | never written, see above |
| `globalApi.svelte.ts` list repair, trash of others (`characters.ts`), a peer's update (`fastForward`) | keep the same character at a new index, or -1 when it is gone | unchanged, or forget |
| The boot's own `set(-1)` | not a selection | before the recorder is armed |

A pick made while the character grid is open has no list in the document until the grid closes, so it waits.

### Every way an open settles early or never

"Then" is what a page death at that point leads to.

| Case | `chatOpened()` | Remembered | Then |
|---|---|---|---|
| Parse blocks the page in the mount flush (the reported case) | never asked | nothing | Home |
| One of several rows, or the first message, never finishes | false or never asked | nothing | Home |
| Selected modules loading | false (indicator) | nothing | Home |
| Shell chunk or message list loading | false (no list) | nothing | Home |
| Shell chunk fails | the classic screen shows, then as usual | after open | as usual |
| Archived character being read, by launch or by a tap on Home | no selection yet | nothing | Home |
| Archived character tapped from inside another open chat | no selection yet | the chat still open | that chat (OQ1) |
| Another chat of the same character opened | not asked, the selection does not change | the character | one reopen, then Home (OQ1) |
| Archived chat being read, either screen | false (placeholder) | nothing | Home |
| Archived chat that cannot be read | false for ever | nothing | Home |
| Covered by Settings, Studio or the manager before it opened | false until uncovered | nothing | Home |
| Auto-translate waiting for a model | false (blank or spinner) | nothing | Home |
| Renderer chunk unavailable | never (blank rows) | nothing | Home |
| Shell row whose editor replaced the body before it rendered | false until the editor closes | nothing | Home |
| Same chat opened again in one page session | EARLY: the cached messages show while the new parse runs | the id | one reopen, then Home |
| Switched directly from another character | EARLY only if a reused body still shows its old text at the check | the id | one reopen, then Home |
| Chat opened while its reply streams | true once the view has text | the id | one reopen, then Home |
| Body parse fails four times (raw text and an alert), or a row throws | true | the id | as usual |
| Group, comments only, blank greeting | true at the first check | the id | as usual |
| Death after opening (images, background, memory growth) | true | the id for a tap, nothing for an unused launch | one reopen, or Home |

### Worst case

- Never remembered, dies while opening: 0 automatic reopens.
- Remembered from an earlier good open and now deadly: 1.
- Settled early, or died after opening: 1.
- First start on the new build with an id left by the old build: 1.
- The removal had not reached disk (killed under about 2.3 s after it): 1 more for each such kill. Three deaths in 60 s also meet the native guard.
- The user uses the reopened chat and it then dies: 1 more for each use.
- The screen times out on a reopened chat: the page turns hidden, which counts as leaving. A death in the background ends the app without a relaunch, so the next start needs the user.

### Rejected

- A plain timer, or a touch or hide without `chatOpened()`: records a chat that then dies.
- Settling alone (the sizing's outline): loops on a death after the messages show, for example in the background's own parse or in large images.
- Remembering again after 60 seconds: rejected in MC-16260.
- A strike count in the stored value: one more death than this plan, and a new value shape.
- A native change: does not cover W4, and the page's storage is not the host's.

## Expected files

| File | Change |
|---|---|
| `src/ts/gui/rowBodySettle.ts` | reported set, `bodyRendered`, `chatOpened` |
| `src/ts/chatShell/hitMarks.ts` | `bodyRendered` re-exported |
| `src/ts/process/leaveFlush.ts` (new), `src/ts/process/saveOnHide.ts` | the leave registry moved, `registerLeaveFlush` re-exported |
| `src/ts/lastCharacterRestore.ts` | recorder, put back, two dependencies, header |
| `src/ts/lastCharacterMemory.ts`, `src/ts/android/launchTarget.ts` | header comments |
| `src/ts/lastCharacterRestore.test.ts` | new cases, changed expectations below |
| `src/ts/lastCharacterRestore.changeChar.svelte.test.ts` | new cases. The `globalApi` mock gains `hasUnsavedSaveMarks`, `requestNetSweep` and `requestSaveNow`, which the leave rule reads. |
| `src/ts/bootstrap.lastCharacter.test.ts` | new case; R1, R3 |
| `src/ts/android/launchTarget.test.ts`, `launchTarget.resume.test.ts`, `launchTarget.changeChar.svelte.test.ts` | the assertions that read the key right after a selection |
| `src/lib/ChatScreens/Chats.launchMemory.svelte.test.ts` (new) | classic screen, real components |
| `src/lib/ChatShell/ShellMessageList.launchMemory.svelte.test.ts` (new) | shell, real components |

Existing expectations that change by design, so Gate 2 does not read them as weakened. Each must still assert the final memory, now after the chat has opened.

- `lastCharacterRestore.test.ts`: L2 (claimed), S6, O5 (all endings and the rejecting pick), O6, R3, "repeated selection", "reorder", "a restore that selects", O6b. O5 changes from "no writes" to "the memory ends as it began".
- `lastCharacterRestore.changeChar.svelte.test.ts`: the first I1. The superseded cases keep their expectation.
- `bootstrap.lastCharacter.test.ts`: R1 (no key until used), R3. G1 keeps its expectation.
- `launchTarget.test.ts`: L6, L8 (its second read), L7 (no key until used). `launchTarget.resume.test.ts`: A7 (i). `launchTarget.changeChar.svelte.test.ts`: both L4 tests.

Test hygiene: the check is a real timer. A suite that puts a message list in the document must select Home before it drops store subscribers or removes the list, so that an earlier test's recorder is not still checking.

## Invariants and compatibility

1. The id is in storage only while the character it names has opened, or while no launch has spent it yet.
2. The launch never picks an id that is still in storage. (Storage that refuses the removal is outside this.)
3. A chat the launch opened is written again only from a use event.
4. A pick that opens nothing leaves the memory as it was, unless a selection happened since.
5. A read-only page neither restores nor writes. A skipped restore writes nothing.
6. Key and value stay `{"chaId":"..."}`. An older build reads the same value and reads no key as Home. This build reads an older build's value.
7. The database, saving, dirty tracking, `.bin` and `.rtb` are untouched. The key is excluded from side stores (`sideStores.test.ts`), and upstream has no such key. The leave callback marks nothing and never dirties the page, as `registerLeaveFlush` requires.
8. No reactive dependency is added: the question is asked in a timer or an event, never in an effect.

## Acceptance scenarios

| Id | Scenario | Expected |
|---|---|---|
| A1 | The launch reopens X; the page dies before X opens; next start | Home, no pick |
| A2 | The user taps X on Home; the page dies or is force-stopped while it opens; next start | Home, no pick |
| A3 | The user taps X; it opens; next start | X reopens |
| A4 | The launch reopens X; it opens; nobody uses it; the page dies on screen; next start | Home |
| A5 | The launch reopens X; it opens; the user touches, types, scrolls or leaves the app; next start | X reopens |
| A6 | The launch's pick is refused, gone, superseded or throws | memory as before |
| A7 | The user picks Y while the launch's archived X waits | Y is remembered once open; X is never written back |
| A8 | Home, hidden or trashed selected before the chat opened | nothing remembered, also after later checks |
| A9 | Several rows, or the first message, still pending | not remembered until the last has rendered |
| A10 | Modules or the shell list still loading | not remembered |
| A11 | Comments only, blank greeting, empty rendered message | remembered |
| A12 | A notification target or startup resume claims the launch | precedence unchanged; the target is remembered once open |
| A13 (new) | Studio opened from Home; closed, or the page dies in it | nothing remembered, no display parse, next start Home |
| A14 (new) | The selected chat is archived and still being read | not remembered until its messages show |
| A15 (new) | The user taps the same archived X the launch is reading | remembered once open, without a further use |

## Required tests

R = regression reproducer against `5f6bf3021`. G = compatibility guard, may pass before and after. D = diagnostic. Every R is DESIGNED, NOT DEMONSTRATED. The base ignores extra `RestoreDeps` fields at run time. R files import only modules the base has, so none fails on a missing export. `store` is a fake memory that `write` updates and `storedChaId` reads.

| Id | Scenario | Class | Pre-fix base and expected failure | Fixture |
|---|---|---|---|---|
| T1 | A1 | R | when `pick` runs, `store` is `c1`; expected null | `lastCharacterRestore.test.ts`, injected deps |
| T2 | A1 twice | R | a second start on the same `store` picks again; expected no pick. `chatOpened` false throughout | unit |
| T3 | A2 | R | `store` is `c2` right after the selection; expected null for any number of checks | unit, fake timers |
| T4 | A3 | G | final memory `c2`: the base has it at once, the fix after a check | unit, fake timers |
| T5 | A4 | R | `store` is `c1` with `chatOpened` true and no use; expected null after 60 s of checks | unit, fake timers |
| T6 | A5 | G | `c1` after a use once opened. A use before opening writes nothing, and a later one does | unit |
| T7 | A6 | G | every ending, a throw and a rejection: the memory ends as `c1` when `end` resolves | unit |
| T8 | A7 | G | ends as `c2`; Y and then Home ends as null | unit |
| T9 | A8 | G | null after further checks and a use | unit, fake timers |
| T10 | a reorder while opening; the slot at the index holds another character at the check | G | the first ends as the id, the second writes nothing | unit |
| T11 | A1 through the real boot | R | boot twice over one `localStorage` with no chat list; the second boot calls the pick, expected not | `bootstrap.lastCharacter.test.ts`, literal `{"chaId":"c2"}` |
| T12 | a warm restore through the real `changeChar` | R | the key still holds `zero` after the selection; expected null | `lastCharacterRestore.changeChar.svelte.test.ts`, production deps |
| T13 (changed) | A5 with the real sources, one case each: `pointerdown`, `keydown`, `wheel`, hidden and `pagehide` through `startSaveOnHide()`, and `flushPageBeforeLeaving()` as the desktop quit calls it. Turning visible writes nothing | G | the base holds the key throughout | same file, list and rendered body in the document |
| T14 (changed) | A2, A9, A11 on the classic screen: real `Chats` with three rows, plus a real first-message `Chat` mounted beside the list as `DefaultChatScreen` does; held `ParseMarkdown`; production recorder | R | the key holds the id while a parse is held; expected null until the last one resolves, with the first message resolved last. Includes a row that resolves to an empty string and a comment row | modelled on `Chats.surfaceHold.svelte.test.ts` |
| T15 | the same on the shell: real `ShellMessageList`, `ShellMessage`, `ChatBody`, with a first message | R | as T14 | modelled on `ShellMessageList.chatSwitch.svelte.test.ts`, whose rows are real; its parser double becomes a held one |
| T16 | A10: module stubs pending; no list in the document | R | the key holds the id; expected null | T14 harness, held loader from `Chat.moduleFirstLoad.svelte.test.ts` |
| T17 | A12 | G | the L tests of `launchTarget*.test.ts`, with the key read after opening | existing |
| T18 | `bodyRendered` through `hitMarks` | G | existing find and swipe tests unchanged | existing |
| T19 | a throwing `write` or `chatOpened` stops no later subscriber and leaves no unhandled error | G | existing O7, extended to the check and the use handler | unit |
| T20 (new) | A15 | G | ends as `c1` after a check with no use; the base has it at once | unit, fake timers, `userPick` of the launch's own index |
| T21 (new) | the tail of a tap: a `pointerdown` before the launch's selection, then `pointerup`, `click`, `keyup` and `scroll` on the opened chat | R | the key holds `zero`; expected null after all of them | T13 file, real sources |
| T22 (new) | A13: the surface is installed; a character with more messages than the loaded window is selected and `studioOpen` set in one stretch. Then both exits: Home, and uncovered with the selection kept | R | the key holds the id while covered; expected null after 10 checks. Also: no `ParseMarkdown` or `risuChatParser` call while covered; after Home null; after uncovering, the id once the rows render | T14 harness with `installChatSurface()` |
| T23 (new) | A14: the first message starts with the archive header; list and rendered placeholder in the document; then real messages replace it | R | the key holds the id; expected null until replaced | T13 file; placeholder built from the exported `coldStorageHeader` plus an id, as the archiver stores it |
| T24 (new) | the leave registry after the move | G | existing `saveOnHide.test.ts`, `characterMetaMemo*.test.ts` and `ownerHistory.leave*.test.ts` unchanged | existing |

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

| Row | Steps | Pass | Fail |
|---|---|---|---|
| DV1 (R) | key = T6 Plain, start, no input, 200 s | exactly 1 death, then Home, key absent | 2 or more deaths (base: 4) |
| DV2 (R) | Home, tap T6, no more input, 200 s | exactly 1 death, then Home | 2 or more deaths |
| DV3 (R) | Home, tap T6, wait 5 s frozen, force-stop, start, 120 s | Home, 0 deaths. Also shows the removal reaches disk while the page is frozen | T6 opens |
| DV4 (G) | tap T5 Latin, wait for the key (cap 90 s), wait 5 s, force-stop, start | T5 reopens | Home |
| DV5 (G) | after DV4, wait until T5's messages are in the DOM; no touch; Home key; wait 5 s; force-stop; start | T5 reopens | Home |
| DV6 (R, changed) | after DV5, wait until T5's messages are in the DOM; no touch; force-stop with the chat on screen; start | Home (MC-16260) | T5 reopens, as on the base |
| DV7 (D) | tap T6, force-stop after 0.3 s, start | record it; at most 1 death, then Home | 2 or more deaths |
| DV8 (G, new) | on the Home a DV1 run ended on: Settings, data page, Make a backup, choose `.bin`, answer the leave-out question if it appears | the system save sheet opens, 0 deaths. Then press Back once; no file is saved | no sheet, or a death |
| DV9 (G, new) | same Home: open T6 in Studio from the library, wait 60 s, close Studio | 0 deaths, key absent while open and after, the library shows | a death, or the key present |
| DV10 (G, new) | same Home: move T6 to the trash from the library (`library-trash`), wait 5 s, force-stop, start | the T6 row is gone from the library, Home, 0 deaths | T6 is still listed, or a death |
| PC1 (G, new) | desktop build, synthetic profile: the launch reopens a chat, no input, close the window with a close message, start | the chat reopens | Home |

- Order: DV2 to DV7, then DV1 last, then DV8, DV9 and DV10 on the state it leaves. DV10 comes last because it removes the card.
- Run DV1, DV2 and DV4 on both the classic screen and the shell.
- Sizing row A1 is the demonstrated pre-fix run for DV1. DV2, DV3 and DV6 still need a run on the base build before they count as demonstrated reproducers.
- PC1 also checks something I could not settle from source: whether a `localStorage` write made just before the desktop process exits reaches disk. If it fails, bring the result back before the PR; do not record it as a pass.

## Mutants to kill

| Id | Mutant | Must fail |
|---|---|---|
| M1 | no forget before the pick | T1, T2 |
| M2 | no forget when another character is selected | T3 with a remembered id from an earlier selection |
| M3 | the check writes without asking `chatOpened()` | T3 |
| M4 | a launch-opened chat also gets the check | T5 |
| M5 | the use handler does not ask `chatOpened()` | T6 |
| M6 | no put-back after a pick that opened nothing | T7 |
| M7 | the put-back ignores that a selection happened | T8 |
| M8 | Home does not end the opening | T9 |
| M9 | the check does not compare the selected slot's id | T10 |
| M10 | the recorder's first notification is always skipped | T13 (a warm restore is never remembered again) |
| M11 (changed) | `pointerdown`, `keydown`, `wheel` or the leave registration removed, one at a time | T13, the matching case |
| M12 | `chatOpened()` ignores a missing list | T16 |
| M13 | `chatOpened()` is true after the first rendered body | T14, T15 |
| M14 | the reported set is not kept, or is filled only while a wait is open | T14 (empty rendered message) |
| M15 | `chatOpened()` needs a report from every body | T15 (comment row) |
| M16 (new) | bodies are searched inside the list only | T14 (first message resolved last) |
| M17 (new) | the cover condition is dropped | T22 |
| M18 (new) | the archived-placeholder condition is dropped | T23 |
| M19 (new) | "by launch" ignores the generation | T20 |
| M20 (new) | `click`, `pointerup`, `keyup` or `scroll` also counts as use | T21 |

T3 must start from a store that already holds a third id, so that M2 is visible.

## Risks and trade-offs

- W3 narrows by ruling: a reopened chat nobody used that ends on screen is not reopened (MC-16260), and neither is a slow chat left before it opened (MC-16261).
- A user who only reads a reopened chat, and whose app is killed within about 2.3 s after leaving, starts on Home. The write must reach disk first.
- A chat killed within about 3 s after it opened is not reopened: up to 0.5 s for the check plus the write window.
- On desktop, closing to the tray is not leaving. If the computer then shuts down without a Quit, an unused reopened chat is not remembered.
- With TalkBack, a double tap may reach the page as a click with no `pointerdown`. Leaving the app still counts, so only a death on screen is affected. I did not verify what TalkBack sends.
- A card script or plugin that dispatches `pointerdown` counts as use. It needs a chat that is already open, so this is accepted.
- A chat that never settles is asked every 500 ms while selected: one `querySelectorAll`.
- The definition depends on two class names and two `data-part` names. T14 and T15 fail on a rename.
- The durability figures come from one phone, one WebView and a page that was not frozen. DV3 covers the frozen case.

## Changes from r1

| Item | Disposition |
|---|---|
| r1 Q2, plus scroll and "leaves the app" everywhere | ADDRESSED. MC-16260 applied, `wheel` added, leave rule reused. r1's hide listener alone would miss a desktop close. |
| r1 Q1, auto-translate included | ADDRESSED. MC-16261 applied; two cases it may also cover are in OQ1. |
| Safe open | ADDRESSED. Out of scope, #2904. |
| Brief 1, Studio from Home | ADDRESSED. r1 was wrong that a covered chat always reads as not opened: the classic list with no rows did. Cover condition added (T22, M17). |
| Brief 2, other selections | ADDRESSED. Table added. |
| Brief 3, the opening tap | ADDRESSED. It cannot count (T21, M20). |
| Brief 4, simpler signal | ADDRESSED. None is reliable; the class pair stays, for the reasons given. |
| Brief 5, device rows and build | ADDRESSED. DV8 to DV10 and the build steps. |
| r1 row "archived chat, shell: EARLY" | Corrected: the placeholder condition removes it (T23, M18). |
| r1 T14 with `Chats` alone | Corrected: the classic first message is outside the list, so T14 now mounts it (M16). |
| r1 "by launch" by id only | Corrected: the generation separates the user's own tap on the same character (T20, M19). |
| r1 listeners for the page's life | Changed: attached only while a chat is opening. |

## Premises

| Premise | Status |
|---|---|
| The id is written on selection, before rendering (`armRecorder`) | REOPENED |
| A warm restore selects synchronously inside `pick`, before the recorder is armed (`changeChar`) | REOPENED |
| An archived restore reads before it selects; other outcomes do not select | REOPENED |
| `ChatBody` reports its wrapper only for an `html` display; `noteRowBodyRendered` returns early with no open wait | REOPENED |
| Only the two message bodies carry both `chat-width` and `chattext` | REOPENED (search of `src`) |
| The classic first message is outside `[data-part="chat-messages"]` | REOPENED (`DefaultChatScreen.svelte`) |
| Rows parse in a pre-effect of the mounting flush; covered rows, bodies and background do not parse | REOPENED (`Chat.svelte`, `Chats.svelte`, `ShellMessage.svelte`, `ShellMessageList.svelte`, `ChatBody.svelte`, `BackgroundDom.svelte`) |
| The leave rule runs on hidden, `pagehide`, an unhandled Back and the desktop quit | REOPENED (`saveOnHide.ts`, `main.ts`, `backHandlers.ts`, `bootstrap.ts`, `quitHandshake.ts`) |
| Every desktop close is prevented and goes through the handshake or the tray; exit is `app.exit(0)` | REOPENED (`desktop_shell.rs`) |
| wry 0.57.4 and tao 0.37.3 do not change WebView visibility when the window hides on Windows | REOPENED (crate source at the locked versions). Whether WebView2 reports hidden by itself is not established; the plan does not need it. |
| An auto-translated row stays blank or shows the spinner until the translation returns | REOPENED (`markParsing`, `pendingDisplay`) |
| A chat switch inside a character changes no selection | REOPENED |
| A background renderer loss ends the app without a relaunch | INHERITED from r1 |
| A notification target is handed over once, and a history relaunch carries none | INHERITED from r1 |
| Cause, death timings, and the 0.4 s and 2.3 s durability figures | INHERITED FROM SIZING |
| Where inside the parse T6 dies, and what else could kill a page after opening | NOT ESTABLISHED; the use rule does not depend on it |

## Open items

**OQ1, for the maintainer. Not blocking.** MC-16261 says a tapped chat that has not shown its messages leads to Home. In two cases the tap does not change the selected character until later, so this plan keeps the memory it had:

- An archived character is tapped from inside another open chat, and the app ends while the archive is read. The next start reopens the chat that was open.
- Another chat of the same character is tapped and the app ends. The next start reopens that character. If the new chat is the deadly one, the app dies once more and then shows Home.

Question: is that acceptable for this ticket?

- Recommended: yes. There is no loop in either case, and the first reopens a chat that worked. Proposed Kind: scope cut, with a follow-up issue.
- Alternative: Home in both cases. This needs a "chat switch started" signal in `changeChar` and in the chat switch, plus a put-back when the read is refused. I estimate about 40 more lines and four tests in two shared modules.

**For the Orchestrator:**

- `grill-result.md` is in the scratch folder, but the brief does not name it, so I did not read it. Check that its findings are covered by the brief's items.
- The runner page (Node server, `#risu-runner`) also runs the restore. It would spend the id of its own browser profile on each start. This matters only if someone shares that profile with normal use. No change is proposed.
- With the startup-resume switch on, every start opens the default assistant's chat without this memory. If that chat killed the page, this fix would not stop the repeat. I did not check whether it can. Suggest a separate check.
- The changed contract is persisted read/write, so Gate 1 and Gate 2 go to `opus-reviewer`. The plan is easy to reverse, so no `senior-advisor` challenge is proposed.
- Artifacts: this file only.
