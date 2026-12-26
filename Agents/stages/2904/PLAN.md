STATUS: GATE 1 PASSED (round 4, [EDITORIAL]; its two wording points are applied)

# #2904, plan r5: a safe way to open a chat that runs the page out of memory

Base `3973843db`. Tier 2. Replaces r4 in full. After Gate 1 round 3 ([REJECT], N4 to N7) and the senior advisor's consultation, only the **trigger** changes. F1 to F11 and N1 to N3 stay closed. The table at the end names each point. **[S]** = read in source; **[I]** = inferred; **[G]** = executed by Gate 1. I ran no test, build or probe.

The move from `a80cf9e82` to `3973843db` changes no file this plan edits, except new keys in `src/lang/*.ts`. In `fastForward/index.ts` the use of `putBackKeepSet()` is unchanged [S].

## Summary

- **The trigger of the mark now stands inside the text parser**: at its one inner function and at `ParseMarkdown`. No component and no route marks. There is no list of callers any more; r1, F3, N1 and N4 failed on such a list.
- A page death leaves the mark behind; a normal end removes it. A surviving mark makes the next tap ask (MC-16480). The launch goes Home instead (MC-16484).
- The plain view is a separate view with no character selected, so nothing in it parses and nothing can be marked. Other chats and a new chat open there as plain text first (MC-16486 (3)).
- `changeChatTo` and `openChatOf` say when they asked instead of switching; one object describes the pending question, and only its own asker may clear it (N2).
- After importing one of the app's own files, the first imported chat is open (MC-16488, second round).
- One PR, four ordered commits. `launchTarget.ts` is not edited: #2192 is open.
- No open product question.

## Requirements and scope

| Id | Requirement | Source |
|---|---|---|
| A1 | The restart stays silent. The next tap on a chat that had not finished opening asks: "Open as plain text", "Open normally", "Cancel". The text does not say the app crashed | MC-16480, MC-1161 |
| A2 | The plain view shows raw text; read, copy, edit, delete; no send; offers "Open normally" | MC-16481 |
| A3 | Asks at every tap until the chat has once opened normally; a plain open does not end it | MC-16482 |
| A4 | "Open as plain text" in a chat's menu, both chat screens, any chat | MC-16483 |
| A5 | The launch shows Home at once, with no question, when the remembered character's current chat is marked | MC-16484 |
| A6 | The view offers the character's other chats and a new chat, both shown as plain text first; shows a running reply with Stop, which discards received text that is not in the chat yet; edit and delete are off until the reply ends | MC-16486, with (3) and (4) |
| A7 | An archived chat opened as plain text is restored as in a normal open | MC-16487 |
| A8 | After a delete, open another chat that is not marked; Home only when all are marked; no question. After importing one of the app's own chat files, the imported chat is open, the first one if there are several | MC-16488 |
| A9 | One wrong question after a kill within about 2 s of opening or leaving is accepted, and also around the first parse after a return from Settings, Studio or the manager, or in a chat that has not parsed anything yet | MC-16489, both rounds |
| A10 | Typed text survives every way out and returns in both editors | MC-3586, MC-3587 |
| A11 | Except for A7 and what the user does in it, a plain open changes no stored data. A normal chat opens as before, with no measurable extra work | sizing |
| A12 | No size limit on the first parse | MC-16111 |

**Bounded by MC-16485** (scope cut, follow-up issues to be filed): Back goes to Home; the notification case is an optional last step.

**Out of scope**: the legacy parser itself; a death after the chat has opened (a new reply, an edit). Such a death leaves no mark. The next open of that chat is marked as usual.

**A chat that opens but holds deadly text further up never asks.** "Opened" looks only at the rows that are mounted. A deadly message older than the first loaded part (30 rows by default), or a deadly greeting above it, is parsed only when the user scrolls up. Such a chat finishes opening each time, so its mark is removed and no tap asks. The parse on scroll-up does reach the trigger, but the chat is already followed as opened, so nothing is marked. That agrees with MC-16482: the chat has opened. Marking every later parse as well would close this, but it would write on every older page, reply and edit, and the question "didn't finish opening" would be false. It is not built. The way out is the menu item (A4).

## Approach and stages

### What triggers the mark

| | A: routes (r3) | B: parse sites in components (r4) | C: entry of the parser (**chosen**, MC-16489 second round) |
|---|---|---|---|
| Rule | every route that shows a chat calls first | every component that parses calls first | the parser itself calls first |
| Length of the list | open | open: four named, a fifth found by Gate 1 (N4), a sixth by the advisor (style decode) | closed: two places in one file |
| Depends on effect order | no | yes | no |

B is withdrawn. Its list was one short twice: the custom message frame in `Chat.svelte` parses in the template, before the row's pre-effect [G], and `decodeStyleContent` enters below the exported parser function [S].

**Where the call stands**, both in `src/ts/parser/parser.svelte.ts`:

| Place | Position | Why |
|---|---|---|
| `forkChatParser`, the inner CBS function | first statement: before `resolveParseChara`, `refuseNestedParse()`, the engine attempt, the depth count and the identity return | the only function that evaluates CBS |
| `ParseMarkdown` | first statement, before the renderer check | a reused greeting body starts its assets, display scripts and triggers before its row's CBS parse [G] |

No call stands in `Chat`, `ShellMessage`, `ChatBody`, `BackgroundDom`, `RenderGUIHtml` or the exported `risuChatParser`. Routes only *end* an opening (section 1). Asking stays with the routes, because a question must come before the switch.

**Completeness, checked in source**

*Every CBS evaluation passes the inner function.*
- `tryRapidCBS` and the macro `matcher` have one caller each, and it is `forkChatParser`. The engine's own entry, `renderRapidCBS`, is called only by `tryRapidCBS` [S].
- `forkChatParser` is entered by the exported `risuChatParser`, through it by the measured wrapper, by the style decode, by the `call::` recursion, and by the macro registry, which receives it as `risuChatParser` [S]. `process/scripts.ts` re-exports the same exported function [S].
- No worker imports the parser (advisor's search).

*Which other card code can run when a chat opens, and what is before it.*

| Card code | Reached through | Before it |
|---|---|---|
| Display regex, Lua display edits, display triggers, plugin display handlers | `processScriptFull` in `editdisplay`; for a chat on screen only from `ParseMarkdown` and, after it, from the translator [S] | the call in `ParseMarkdown` |
| Regex of a translation | the translator | the body's own parse, or a 100 ms wait that lets the rows' flush finish |
| Card style sheets | sanitizing, then the style decode | the call in the inner function |
| Card regex as probes for a streaming reply | `StreamingView`, from a timer | the rows of the same flush: the greeting or the older messages. The streaming row itself parses no CBS on mount |
| Onboarding HTML and button | an asset pass, then `risuChatParser`, in a later effect | the rows. The asset pass runs no card code |
| `start` and `input` triggers, prompt scripts | a send | the chat is open |

No `runTrigger` caller runs on a selection [S]. What a plugin does on its own timers or hooks is outside this list.

**Checks on C**

| Question | Answer |
|---|---|
| Which chat is marked | **always the chat selected now**, never the parse's `chara`, `chatID` or `subject`. The selection read is never the old chat [G] |
| Cost | not armed: one null check. Armed: `chatSurface.hidden`, then the selection, then the current chat's id, all untracked. No `$state` write, and no storage access when the chat is the followed one. A send makes hundreds of parses, so hundreds of such checks; each parse also scans its text. Reasoned, not measured |
| Can it change a parse | no. It never throws: the installed function catches everything. It stands before `refuseNestedParse()`, so it cannot change which engine renders. It does not touch `arg` |
| Nested parses, macros that parse, callbacks from the engine | same chat: return |
| Inside a derived or a pre-effect | the write is neither refused nor repeated [G]; it is synchronous, not reactive, and never flushes |
| Streaming | no special case; `streamingSafe.ts` reaches both places [S] |
| Return from Settings with a rebuild; a list shift after a delete or import; a plugin or fast-forward writing `chatPage` | the new rows parse, so they mark |
| Playground chat | marked like any chat |
| Home, the plain view | **never**: the selection is -1, so there is no chat to name. Descriptions on Home and a reply that finishes in the background parse without marking |
| Studio, its preview, Settings | never: `hidden` is checked first |

**Parses that are not the opening.** Prompts, scripts, plugin calls, scheduled and Utility runs, previews and dialogs parse too. While the selected chat is the followed one, they return. While it is not, they begin an opening of the **selected** chat. That happens in three windows:

1. Between a switch and the first row parse. Correct: the chat is about to render.
2. After a visit to Settings, Studio or the manager without a rebuild.
3. A selected chat that has parsed nothing yet: an empty group, an archived chat still loading, or a chat opened before the trigger was armed.

In 2 and 3 the entry goes at the next tick at which the chat counts as opened, usually within half a second. The price is two short writes and a timer, and the edge accepted in A9: a kill around that moment can lead to one question without cause.

**Can the tick end an opening that such a parse began, before the rows parse?** No [S]:
- A tick is a timer. The flush that follows a selection or a `chatPage` write runs in the same stretch (`changeChatTo`) or in a microtask, so before any timer.
- `chatOpened()` needs a mounted message list, no waiting body and a loaded chat.
- *Classic*: the list element and its rows belong to `Chats`. One effect mounts all pending rows in one synchronous pass, and their bodies take their waits in the same flush.
- *Shell*: the list element belongs to `ShellMessageList`. One effect sets all visible rows at once, also up to the mount cap; there is no staged mounting. While the shell or its list is still a loading chunk, there is no list element.
- An archived chat is "not loaded" until its messages are back; its rows then mount in the next microtask flush. A body waiting for modules keeps its wait.

**What C does not cover**
- A death before the first parse, for example while a huge archived chat is read. The known deaths happen in the display parse (sizing), so this is accepted.
- A return to the same chat after a visit to a chat with nothing to parse. The ends in section 1 cover it.
- A second CBS evaluator written outside the inner function. The comment at that function says that it must stay the only one.

### 1. The mark

`localStorage['risutanium.chat.opening']` holds a JSON array of `{ "chaId", "chatId" }`. New `src/ts/chatOpening.ts`, in the style of `lastCharacterMemory.ts`: never throws, a blocked or malformed value reads as empty, a read never writes, each write re-reads first.

- `openingUnfinished(chaId, chatId)`: an entry exists, and this chat is not the one selected now. A chat that is already selected never asks.
- `beginChatOpening()`: takes the selected character's id and its current chat's id (none when nothing is selected, an id is missing, or `chatSurface.hidden`). None, or the same pair as the followed one: it returns. Otherwise it ends the old opening and begins the new one. Everything it reads is untracked.
- `endIfMoved()`: ends the opening and clears the followed pair when the current pair is another one or none.
- `endChatOpening()`: does so without a condition.
- `armChatOpening()`: subscribes to `selectedCharID`, registers for the surface being hidden, and installs the trigger.

**The trigger** is `noteChatParse()` in `src/ts/chatOpeningState.svelte.ts`, a small module **without imports**. `parser.svelte.ts` is its only caller. It calls what `armChatOpening()` installed, or nothing. So the parser gains no dependency on the chat surface or the storage code, a read-only page marks nothing, and tests that do not arm it are unaffected. The same module holds the pending question (section 2) and the plain view's target (section 4), so `keepSet.ts` and `sendAdmission.ts` read them without loading the chat surface.

**What is followed after a normal opening**: the pair stays the followed pair, with its opening finished: no mark, timer or listener. So a new reply, an edit, older rows or the parses of a send mark nothing. **Exception**: after a visit to Settings, Studio or the manager the pair is cleared. If the return rebuilds nothing, the next parse of any kind counts as an opening for about half a second (window 2 above).

**Who ends an opening**

| Caller | Why |
|---|---|
| `endIfMoved`: `selectedCharID` subscriber | Home, the plain view, another character. The selection is read from the store itself, because its rune mirror may be updated later |
| `endIfMoved`: `changeChatTo`, right after the `chatPage` write | a switch to a chat with nothing to parse (an unreadable archived chat), and back |
| `endChatOpening`: `onSurfaceHiding` (exists) | Settings, Studio, manager. The callbacks run **before** `hidden` turns true [S], so a conditional end would do nothing |
| `endIfMoved`: the 500 ms tick | a `chatPage` written by a plugin while a chat is still opening |
| `beginChatOpening` | any other chat that parses |

A forgotten end costs one missing mark, and only on a return to the same chat with nothing parsed in between.

`armChatOpening()` is called in `startLastCharacterRestore`, after its read-only-page check and before the pick, only when it runs with its production sources. The launch's own open is then marked too. A failure while arming is caught and never affects the restore. Arming twice has no effect.

**Which existing suites arm it?** `Chats.launchMemory`, `ShellMessageList.launchMemory`, `lastCharacterRestore.changeChar`, `launchTarget.changeChar`, `launchTarget.test`, `launchTarget.resume` and most `bootstrap.*` suites reach `startLastCharacterRestore` with its production sources. Gate 1 round 4 measured 33 of 41 candidate suites arming it, and none of them parses text while it is armed. `lastCharacterRestore.test.ts` passes its own sources and does not arm. So none of them gets the key or the timer. A test-only reset removes the installed function between cases.

**One opening.** `had` = the entry was there before.

1. Page visible and not `had`: add the entry.
2. Every 500 ms: `endIfMoved()`; if still opening and `chatOpened()`: remove the entry **even if `had`**, and stop the timer and listeners.
3. On leaving (`registerLeaveFlush`: hidden, `pagehide`, unhandled Back, desktop quit handshake [S]): remove unless `had`.
4. On becoming visible while still opening: add again. The tick never does this, because the quit handshake can outlast a tick with the page still visible.
5. When the opening ends for another reason: remove unless `had`.

A frozen page runs none of 2 to 5. That is the signal.

**`chatOpened()`** is `lastCharacterRestore.ts`'s private `liveChatOpened`, moved unchanged to `src/ts/gui/chatOpened.ts` and used by both. The asynchronous `ParseMarkdown` in `BackgroundDom` is not counted by `anyRunWaiting()` [S], so a hang there could lose the mark. `BackgroundDom` takes a `takeRunWait()` for each run of its effect with a character selected, and releases it on result, error, teardown, or when the run finds nothing to parse. **The wait is also held while the character's modules are pending.** It is taken before the "nothing to show" return, because a background that comes only from a module may not be known yet. Without this, a chat with only comment rows, which have no body, could count as opened before its background parses. #2901 then also remembers such a chat slightly later.

### Every route that opens a chat

| Route | Result |
|---|---|
| Character list, rail, Home stories, grid, Iris card, previous/next hotkeys, shell switch | `changeChar`: asks |
| Chat rows (shell, classic), arrow keys, slash command, branch link | `openChatOf` / `changeChatTo`: asks |
| A chat's options button in the classic list | opens the menu only; no longer opens the chat (section 5) |
| Notification tap | asks. If the character's current chat A is marked and the notification names B, it asks about A: known limit, see step 6 |
| Launch restore | Home, no question (A5) |
| Startup resume | opens the Utility screen; no roleplay chat |
| New or copied chat; new or imported character; imported chat | new ids are never marked: opens normally. An import of the app's own files opens the first imported chat (section 3) |
| Studio from Home | opens Studio; synchronous, covered, no question. No row is drawn in between, so nothing is marked |
| Return from Settings or Studio | opens normally; marked if the rows are rebuilt, otherwise at the next parse of any kind (window 2). No chat was tapped |
| Playground chat | direct selection: opens normally, marked |
| Plugin or fast-forward writes `chatPage` | opens normally, marked. It does not ask, because no code of the app runs before the switch |
| Landing after a delete | never a marked chat (A8); the landing itself is marked when it parses, also when it only slid into place |
| "Open normally" | opens, marked |
| Reordering chats | same chat: nothing |

### Every end of an open

| End | Mark | Next tap |
|---|---|---|
| Opened normally | removed, `had` or not | opens |
| Another chat, character or Home, on a page that responds | removed unless `had` | opens |
| Covered by Settings, Studio, manager | removed unless `had`; set again if the return parses | opens |
| Home key, app switch, screen off, on a page that responds | removed unless `had`; set again on return if still opening | opens |
| Reload, desktop quit, tab closed, app update | removed by the leave flush unless `had` | opens |
| Page death while opening | **kept** | asks |
| Force-stop, swipe-away or Home key on a **frozen** page | **kept** | asks |
| Kill without warning, or power loss, while visible and still opening | **kept** | asks; true, it had not finished |
| Shell chunk unavailable | the classic screen opens; removed | opens |
| Archived chat unreadable; a body that never settles | never "opened"; leaving removes it unless `had` | opens, today's notice |
| Killed within about 2 s of opening or leaving, or around the first parse in windows 2 and 3 | the entry may still be there | may ask once (A9) |

Accepted misses, each costing one unasked open and never a wrong question: the app is hidden between the tap and the freeze; a desktop quit is cancelled while a chat is still opening; **a chat is tapped before the trigger is armed**. On Android the launch can wait up to 1 s for the host's answer while Home is already usable (N7). Asking does not depend on arming, so an entry from an earlier death still asks in that second. Arming earlier would mean editing `launchTarget.ts`, which is #2192's file.

### Stored value

- **0.1.3 and 0.1.4** (`e69ebe03e`, `5c72b686f`): do not name the key, do not clear `localStorage`, and enumerate only `safe_plugin_` keys [S]. The value stays as it is.
- **Missing, malformed, blocked**: nothing is marked; chats open as today.
- **Chat deleted**: matches nothing. **Character trashed**: asks if restored and tapped. **Another save**: matches only if it holds the same ids.
- **Two open pages** (server tabs): tab 2 asks while tab 1 is still opening the chat. Accepted.
- **Backups**: not in the database, `.bin` or the `.rtb` allowlist.

### Extra work of a normal open

One check per parse (above). Per opening: one read, two writes of a short string, one leave registration, one visibility listener, and a 500 ms timer that asks one set size and at most one `querySelector` until the chat has opened. The question adds one read per tap. No await is added for an unmarked chat.

### 2. The question

`src/ts/chatOpeningQuestion.ts`: `askUnfinished()` shows `alertSelect([…], text, { cancel: '2', signal })` and returns `'plain'`, `'normal'` or `'cancel'`. `alertSelect` passes its options on as `askPrompt`'s second argument, so that `signal` works; `askPrompt` already withdraws an aborted prompt from the queue or the screen and resolves it with the cancel answer [S].

**One object for the pending question**: `{ chaId, chatId, askedBy: 'character' | 'chat', controller }`, or null. At most one exists. It lives in `chatOpeningState.svelte.ts`. It is set before the alert is shown.

**Who clears it (N2).** Only the function that set it, in a `finally`, and only while the stored object is still its own.
- The `finally` encloses the action on the answer, so the character cannot be put back between the two, and it also covers an alert that throws.
- The identity check is needed because a withdrawn prompt resolves at once, but its asker continues in a later microtask. By then a second question may have stored its own object.

**When it is withdrawn.** It then disappears and counts as Cancel; the newer open goes on and may ask its own question.

| Event | Withdraws |
|---|---|
| a new `changeChar`, at its own start | any question |
| `supersedeChangeChar()` | only `askedBy: 'character'` |
| a new `changeChatTo` with a found target, at its start | any question |
| a change of `selectedCharID` | any question |
| `openPlainChat` | any question |

`supersedeChangeChar()` must spare a chat question: a row tap calls it through `abandonPendingSwitch()` right after the question was asked (F5).

As a second guard, after a real answer the caller checks that its `callId` is still the latest (`changeChar`), or that the same character is selected with the same current chat as when it asked (`changeChatTo`), and finds the target again by id. If not, it does nothing.

**The character stays in memory while the question is up.** `baseKeepInline()` also keeps the question's character and, for a group, its members. Otherwise a commit or the 30 s quiet trigger could replace it with a stub, and both answers would fail (F4). It covers every reader: `runFireStore2`, the quiet put-back and fast-forward all go through `putBackKeepSet()` [S].

**`changeChar`** gets `unfinished?: 'open' | 'stop'`; without it a marked current chat asks.

- Warm path: before `characterFormatUpdate`, so nothing is changed or selected first.
- Archived character, group with archived members: after the restore, because a stub does not carry its chats, and before `lastInteraction` and the selection. These are two separate branches of the function [S]; each gets the check, and each honours `'open'` and `'stop'`.
- "Plain" and "Cancel" return `'superseded'`, on which every caller is already silent [S].
- `'open'`: Studio from Home and "Open normally". `'stop'`: the launch restore; returns `'superseded'` without asking.

**`changeChatTo`** gets the same `'open'` bypass. For a marked target it writes nothing, asks, and switches only on "Open normally". The current chat stays on screen. It now returns `'switched' | 'asked' | 'missing'` instead of nothing, and `openChatOf` returns `'opened' | 'asked' | 'not-selected' | 'missing'`.

**Every caller and what it does with `'asked'`** (complete non-test search at the base [S]):

| Caller | With `'asked'` |
|---|---|
| Branch link in `Chat.svelte` and `ShellMessage.svelte` | folds only on `'switched'`. Today the fold follows at once; it would find the shared message id in the chat still on screen and fold that one. **After "Open normally" the parent opens without the fold** |
| `ShellSidebar.openRow` | same as `'opened'`: drops a loading or failed switch to another character, closes the drawer. The question stays up |
| `shellSidebarKeys.onKeydown` | same as `'opened'`: drops the loading or failed switch |
| `runShared.applySwitch` (slash command, trigger); its port type in the same file | handled: no "switch skipped" message, because the user is being asked |
| `launchTarget.ts` | ignores the result today; the question is shown. Not edited |
| Rows in `SideChatList.svelte` (2) and `ChatList.svelte` | ignore the result; `ChatList` closes itself as today |
| `ShellSidebar.newChat`, `chatListEdits.duplicateChat`, New Chat in both classic lists, both copies in `SideChatList.svelte`, `addImportedChats` | cannot occur: the chat has a new id |
| Both landings in `characters.ts` | cannot occur: the landing is never a marked chat (section 3) |
| Imports of the app's own files (section 3, new calls) | cannot occur: new ids |
| `reorderChatsKeepingCurrent` | cannot occur: same chat, already selected |

This removes special cases rather than adding them: no caller has to know about marks, and only four places read the new value.

**The launch (A5), traced.** The restore reads the stored id, writes "none", and picks. With `'stop'` the pick returns `'superseded'`. The restore calls `putBack()` for every result other than `'selected'`; the recorder has seen no selection, so the id is written back [S]. Every later start does the same and shows Home, until one of these:

- the chat opens normally: the mark goes, the id is written, the next start reopens it;
- another character opens: its id replaces this one;
- a chat is left for Home: the id is forgotten.

"Open as plain text" from Home leaves the selection at -1. The store does not notify, so the id stays and the next start again shows Home.

### 3. Deleting and importing a chat (A8)

*Marked* means `openingUnfinished`.

- **Owner no longer selected** (the selection moved during the confirm), both paths: only the owner's `chatPage` moves (`keepChatPageOf`), to the open chat, or to the landing if the open chat was deleted. No `changeChatTo`, no selection change. On the classic path today's `changeChatTo(0)` would act on the other character. That fault exists already, but it could now also ask about a chat of that character, so the test comes first and covers the old order too.
- **Classic path** (`removeChatConfirmed` without `keepCurrent`; also `ThisChatSheet`), owner selected. Today it calls `changeChatTo(0)` and then removes. Landing = the first remaining chat in list order that is not marked.
  - Neither chat 0 nor the first remaining chat is marked: today's order, unchanged.
  - Otherwise: stop the work, remove, then `changeChatTo(landing)`. Nothing flushes in between, so the deleted chat is never drawn.
  - All remaining marked: stop the work, remove, **then** point `chatPage` at the first remaining chat, and select -1. Before the removal the index could be one too high (N3).
- **Shell path** (`removeKeepingCurrent`). Deleting a chat that is not open changes nothing here. Deleting the open one: the most recent remaining chat **that is not marked**. All marked: after the removal, `chatPage` to the most recent, select -1.

The delete keeps today's order where nothing is marked. If the deleted chat is chat 0, the next chat slides into its place without a further switch. Its rows mark it when they parse.

**Import of the app's own files** (`importChat`; MC-16488, second round). Four places insert at the top and leave `chatPage` alone: `risuAllChats`/`risuChat` version 2, `risuAllChats` version 1, `risuChat` version 1, and `.html` [S]. Each calls `changeChatTo(0)` right after its `unshift` and before the success message, as `addImportedChats` does. The file's order is kept, so index 0 is the first imported chat. A version 2 file with no chats inserts nothing and must not switch. **Visible change**: with a later chat open, the import used to show that chat's neighbour; now it shows the imported chat.

**Overlays that need a selected character (F2).** "All marked, select -1" and `openPlainChat` make -1 reachable while such an overlay is open.

| Overlay | At -1 today [S] | Change |
|---|---|---|
| `ChatList` (its delete does not close it) and `ModuleChatMenu`, both mounted by `ChatScreen` | read the selected character unguarded: throw | `ChatScreen` shows them only with a character selected, and resets `openChatList` and `openModuleList` when the selection goes below 0, so neither reappears at the next open |
| `HypaV3Modal`, mounted by `App` | reads the selected chat unguarded: throws. Reachable when a notification raises the question over the open dialog | closed in the same stretch, before the selection moves |
| `BookmarkList`, mounted by `App` | guarded; an empty list would stay over the view | same |
| `ChroMemoryModal` | guarded; shares its open flag with `HypaV3Modal` | same |
| Onboarding layer | guarded; closes itself | none |
| `ThisChatSheet`, `PlusSheet` | part of the shell, unmounted with it | none |

One helper, `selectNothing()` in `plainChat.ts`, closes the two dialogs and then sets the selection to -1. `openPlainChat` and both "all marked" landings use it.

### 4. The plain view

The target `{ chaId, chatId } | null` is rune state in `chatOpeningState.svelte.ts`. `src/ts/plainChat.ts` has `openPlainChat(chaId, chatId)`, `closePlainChat()` and `isPlainChat(key)`, which is true only while nothing is selected. `src/lib/ChatScreens/PlainChatView.svelte` is mounted by `DefaultChatScreen` where Home is: selection below 0, Playground 0, before the Utility check. `openPlainChat` calls `selectNothing()`, closes Playground, Realm and the grid, and sets the target. It writes nothing to the database.

**Why nothing parses.** Search for `risuChatParser`, `ParseMarkdown`, `parseMarkdownSafe`, `processScriptFull`, `runTrigger`, `parseOnboardingHTML`, `createToSafeHtml` over `src/lib` and `src/ts` [S]:

| Site | Held because |
|---|---|
| Classic `Chat.svelte` (`displaya`, `RenderGUIHtml`); shell `ShellMessage.svelte`, streaming markup | the lists are not mounted without a selection |
| `ChatBody.svelte`, translation | mounted only by a row |
| Inside `ParseMarkdown`: display scripts, Lua edit triggers, display triggers, regex, plugin handlers | reached only through the sites here |
| `BackgroundDom.svelte`, both calls | returns at `selId <= -1` before parsing |
| `Suggestion`, `CreatorQuote` / `MultiLangDisplay`, onboarding button and dialog | need the selected character |
| Memory dialog, alert markdown, popup editor, Playground | not part of opening a chat |

Toggle and variable panels run no CBS, and no `runTrigger` caller runs on selection [S]. The view uses text interpolation only. T18 is the guard against a missed site.

**What it shows**

| Part | Behaviour |
|---|---|
| Header | character name, chat name, label "Plain text", buttons "Open normally" and "Chat List", close |
| Messages | raw `message.data`, `pre-wrap`, speaker name, newest at the bottom; first `getInitialChatLoadPages`, then "Load More" |
| Greeting | above the first message once all are loaded, not for groups: `firstMessageOf(owner, chat)`, the greeting this chat uses, raw, Copy only |
| Copy, Delete | `copyPlainText`; `requestRemove(owner, chat, target)`, which works for an unselected owner and marks it for saving [S] |
| Not present | send, reroll, swipes, card buttons, slash commands, suggestions, translation, triggers, background. Scheduled runs are Utility runs and never send into a roleplay chat [S] |
| Ends by | Back or close (Home), "Open normally", any selection, grid, Playground, Utility screen, or the chat disappearing |

**Editor and drafts (grill O2).** r1 relied on a leave confirm that does not exist. The view reuses `createMessageEditorController` and `MessageEditor.svelte` as they are:

- The controller files each input in `draftContentOrphanGate` under the message's identity, and saves it to `Database.chatDrafts` after 3 s idle, on page hide and whenever the editor closes, unmount included [S]. So Back, a sidebar tap, "Open normally", a notification and a restart all keep the text. No question on leaving; only the Discard button asks, as today.
- Tapping Edit seeds from the draft with the "Unsaved edit restored" marker and Revert (MC-3587) [S].
- The identity is built as `ShellMessage` and `Chat` build it: `chatWindowKey(chaId, chat)`, the message's `chatId`, its index, `persistTargetOf(...)`. The base text is the raw `message.data` in all three [S], so a draft returns in either editor.
- One change: `edit()` writes to the selected character [S]. The controller gets an optional `commitMessage(text): boolean`. The view supplies one that finds the message again by identity, sets `data`, deletes `interrupted`, and marks the owner (`writeLiveChat`). When it returns false (message gone, or a reply is running) the draft is kept and `chatShellEditNotSaved` is shown. Without the option, today's code runs unchanged.
- The two translation callbacks return null; nothing in the view calls them.

Edit and delete run no parse, trigger or script [S].

**Refusing a send.** `sendRefusalIn(key)` returns a new reason `'plain'` for a plain chat. It reads the target **untracked** (`isPlainChatNow`, as `nativeReplyRunsInNow` does it), because the header of `sendAdmission.ts` forbids that a gate becomes a dependency of an effect. It feeds the gate in `sendChat`, the only way into prompt building for a roleplay chat, and `starterRefusalIn` (composer, plugin `sendChat`, command follow-ups, multisend, preview, dev tools) [S]. Callers compare with null.

**Running reply and Stop (A6).** Busy = `isComposerBusyIn(key) || nativeReplyRunsIn(key)`, the pair the chat screens and the bookmark list use [S]. While busy, the view shows "Writing a reply"; Edit and Delete are disabled.

- While `isComposerBusyIn(key)`, a Stop button calls `stopComposerWorkIn({ chaId, chatId })`, the composer's own Stop. It finds the registered work by the two ids and never reads the selection [S], so it works with nothing selected.
- After a Stop the send returns before the output trigger and before the CBS pass over the stored reply [S].
- A reply that is **not** stopped finishes as it does today in any chat that is not on screen, including its output scripts and triggers. That is the reply's own work, not the view's. If that kills the page, no mark exists.
- **A reply the Android side still receives after a page restart** (`nativeReplyRunsIn`). This is the likely case here, because the page has just died. The page holds no request for it, so `stopComposerWorkIn` finds nothing, and the normal screens show no Stop [S]. Deleting its message does stop it: `retireDeletedReplies` takes the key out of the running map and calls the native `cancel(key)` [S]. The view's Stop uses the same path for every running key of the chat: `runningReplies.svelte.ts` lists the chat's keys, and `retireOnDelete.ts` gets `stopRunningRepliesIn(key)` beside the delete's version. The chat is no longer busy at once. `cancel` also discards the native record [S], so received text that is not in the chat yet is lost; text already in the chat stays. That is the ruling in MC-16486 (4). No native code changes.

**Other chats and a new chat (A6): in the view, not in the question.**

- *Why here*: MC-16480 fixes the question's three answers and brief item 9 keeps it as it is. A list in the question would also have to exist twice, for `changeChar` and `changeChatTo`. The view already knows the character and serves the menu route too.
- *Form*: "Chat List" swaps the messages for a plain list: "New Chat" first, then the character's chats in list order, names as text, the shown one marked `aria-current`.
- *Choosing a chat* only changes the view's target. That chat is shown as plain text; "Open normally" opens it. No card code runs before or after the choice, and the choice writes nothing (A7 applies if it is archived).
- *New Chat* calls `createNewChat(owner)`, points `chatPage` back at the chat it named before (`keepChatPageOf`, as the slash command does [S]), marks the owner for saving, and shows the new chat as plain text.
- **When the greeting itself is the deadly text**: the new chat shows the greeting as raw text and the page lives. If the user then taps "Open normally", the page freezes and dies as before, and the next tap asks. No new chat of that character can work until the greeting is changed in Studio (which opens from Home without parsing it) or the other parser is chosen. The app cannot tell in advance that a greeting is deadly, so opening a new chat normally at once would be a trap. MC-16486 (3) rules plain text first for both.

**Keeping the character in memory.** As for the question, `baseKeepInline()` also keeps the view's character and, for a group, its members. Otherwise the put-back could replace it with a stub and an edit would be lost.

**Archived chat (A7).** `preLoadChat` returns `'none'` for an unselected character, because such a restore was never marked for saving [S]. It gets an explicit option for this caller: after the read, find owner and chat again by id, apply, and call `markCharacterForSave(chaId, chat)` in the same synchronous stretch. Failures show `coldChatNoticeText`.

**"Open normally"**: `keepChatPageOf`, mark the owner, then `changeCharOrAlert('plain.openNormally', index, { unfinished: 'open' })`.

**#2901**: the view is not "opened". Leaving a chat for it selects -1 and forgets the character; it has no message-list `data-part`.

**The Home surface rule.** `lastCharacterRestore.ts` asks that every Home surface opened without a selection change be added to `armWatchers` and `guardHolds`. The view is not added: from Home it can only be reached through a character pick, and that pick has already superseded a waiting launch [S]. The comment there records this reason. A later route that opens the view without a pick must add it.

### 5. Menu items

- Shell: `ShellRowMenu.svelte` (`data-action="plain"`), wired in `ShellSidebar.svelte`.
- Classic: a third row, answer `'2'`, in the `chatOptions` dialog of `AlertComp.svelte`, and a `case 2` in both switches of `SideChatList.svelte`. Cancel answers `'cancel'`, so `'2'` is free [S].
- **The options button of a chat in the classic list stops its click**, in the folder list and the loose list, as the export and delete buttons beside it already do. Enter and Space call the same click [S], so they are covered. Without this the click also opens the chat normally, and a deadly chat kills the page before the item can be chosen (F1).
  - **Visible change: opening a chat's menu no longer switches to that chat.** After "Copy" the copy opens, as today. After "Bind persona" or closing the menu, the user stays in the current chat.
  - Nothing in the menu relied on the switch [S]: Copy and Bind persona work on the chat and character fixed at the click. The bound persona is the globally selected one, which a chat switch does not change. A binding written to a chat that is not open is saved, because every chat of the selected character is tracked on its own.
  - The existing test "a chat copy bumps nothing" in `SideChatList.switchBump.svelte.test.ts` expects both calls, `[[1], [0]]`, and its comment describes the bubbling. It becomes `[[0]]`, with a new comment.

### 6. Optional last step: the notification (MC-16485 part 2)

**Not built now**: #2192 is open (checked with `gh`), and `src/ts/android/launchTarget.ts` is its file. The plan is complete without this step. If #2192 has merged when the rest is done:

- `changeChar` gets `chatId?: string`. When the character is not already selected and holds that chat, the check and the question are about that chat, and `chatPage` is set to it just before the selection, after the answer.
- `openResolved` in `launchTarget.ts` passes `{ chatId: target.chatId }` to `changeCharOrAlert`. Its later `openChatOf` stays; the chat is then the selected one, so it does not ask again.
- Test T34. r1's idea of moving `chatPage` before the pick is withdrawn: Cancel would then have changed the current chat, and an archived character has no chats yet.

### Strings

New: `plainChatQuestion` "This chat didn't finish opening."; `plainChatOpen` "Open as plain text"; `plainChatOpenNormally` "Open normally"; `plainChatLabel` "Plain text".

Reused: `cancel`, `chatList`, `newChat`, `chatWritingBadge`, `chatShellStop`, `loadMore`, `removeChat`, `edit`, `messageEditSave`, `messageEditDiscard`, `messageEditDiscardConfirm`, `draftRestored`, `draftRevert`, `copied`, `copyFailed`, `loadingChatData`, `chatShellEditNotSaved`, `settingsShellHkActions.copy/edit/remove`, `uiCommon.close`. The translator writes the seven locales in the same PR.

### One PR

One PR. Gate 1 found the size acceptable. Commits: (1) mark, parser trigger, `chatOpened`, background wait; (2) question, results of the two functions, memory keep, launch, delete landing, import, overlays; (3) plain view with send refusal, drafts, archive; (4) list, New Chat, Stop, menu items, strings.

## Expected files

- **New (6)**: `src/ts/chatOpening.ts`, `src/ts/chatOpeningState.svelte.ts`, `src/ts/chatOpeningQuestion.ts`, `src/ts/plainChat.ts`, `src/ts/gui/chatOpened.ts`, `src/lib/ChatScreens/PlainChatView.svelte` (a small row component beside it if the coder needs one editor per message).
- **Edited, open path (14)**: `src/ts/characters.ts`, `src/ts/globalApi.svelte.ts`, `src/ts/lastCharacterRestore.ts`, `src/ts/alert.ts`, `src/ts/parser/parser.svelte.ts` (two calls), `src/lib/ChatScreens/BackgroundDom.svelte` (the wait only), `src/lib/ChatScreens/DefaultChatScreen.svelte`, `src/lib/UI/Home/homeStudio.svelte.ts`, `src/lib/ChatScreens/ChatScreen.svelte` (overlays), `src/ts/chatShell/chatOpen.ts`, `src/ts/chatShell/shellSidebarKeys.ts`, `src/ts/process/runShared.ts`, `src/lib/ChatScreens/Chat.svelte` and `src/lib/ChatShell/ShellMessage.svelte` (fold only).
- **Edited, view (4)**: `src/ts/process/sendAdmission.ts`, `src/ts/process/messageEditorController.svelte.ts`, `src/ts/process/coldstorage.svelte.ts`, `src/ts/process/memory/keepSet.ts`.
- **Edited, Stop (2)**: `src/ts/nativeReply/runningReplies.svelte.ts`, `src/ts/nativeReply/retireOnDelete.ts`.
- **Edited, menus (4)**: `ShellRowMenu.svelte`, `ShellSidebar.svelte` (also `openRow`), `AlertComp.svelte`, `SideChatList.svelte` (also the options click).
- **Strings**: `src/lang/en.ts` and seven locales.
- **Tests**: new files beside the modules; `sideStores.test.ts`; `AlertComp.tools.svelte.test.ts`, whose "two rows" becomes three; `SideChatList.switchBump.svelte.test.ts` (above).
- **No longer edited**: `ChatBody.svelte`, `chatSurface.svelte.ts`.
- **Not touched**: `launchTarget.ts`, Rust, Kotlin.

Size [I]: about 830 lines of source and 1600 of tests.

## Invariants and compatibility

**Changed contracts**: (a) persisted read/write of a device-local value; (b) boot and chat-open path; (c) archived-chat restore and memory keep for an unselected character; (d) which chat opens after a delete or an import; (e) the result of `changeChatTo` and `openChatOf`; (f) the entry of the parser, which gains one call and keeps its output.

| Failure scenario | Prevented by | Shown by |
|---|---|---|
| The question never comes after a real death | the parser marks before it works | T1, T2, T3, T9, T38, T45, T46, T48, SD1 |
| The plain view still parses | no selection; interpolation only | T18, SD2 |
| A normal exit asks | leave flush; the tick never re-adds | T5 to T7, SD5 |
| A safe open changes stored data | `openPlainChat` writes no database field | T19 |
| An archived chat's only copy is lost | save mark in the same stretch as the restore | T24 |
| Typed text is lost | existing draft store | T21, T22 |
| A stale question switches chats | withdrawal, then the check after the answer | T13, T17 |
| A replaced question clears the newer one | only its own object is cleared | T13 |
| The call makes a row parse more often, or slows a send | untracked reads; no write for the followed chat | T47 |
| The call changes a parse | first statement, never throws | T2 |
| A question vanishes by itself, or its answers do nothing | `askedBy`; memory keep | T39, T40 |
| The way to Home throws | overlay guard, `selectNothing()` | T25, T44 |
| The menu itself opens the deadly chat | the options click stops | T43, SD8 |

- No database field is added or changed. `chatDrafts` is used as it is. `.bin` in both directions is unaffected (MC-175, MC-223); no migration (MC-350).
- #2901's rules stay except where MC-16484 amends MC-16263 (1). #2905's kept row height stays.
- Theme colours only. No `any`; `unknown` only where the stored JSON is parsed.

## Acceptance scenarios

1. The page dies while a chat opens. The app restarts to Home. Tapping the chat asks at once, on both screens.
2. "Open as plain text" shows raw messages and the app stays alive. Tapping the chat again later asks again.
3. "Cancel" leaves the chats, the selection and the fold as they were. A drawer or list the tap came from is closed, as after any pick.
4. "Open normally" on a chat that opens: later taps never ask. On one that dies: the next tap asks.
5. A normal chat opened, or left while opening, never asks later (except A9).
6. After a death in a character's current chat, every launch shows Home without a question until that chat has opened normally or another character was opened.
7. In the view, Copy, Edit and Delete work and are saved; nothing sends, by any caller.
8. Text typed in the view and left by any route is there again when Edit is tapped, in the view and in the normal chat.
9. From the view the user reaches another chat of the character, and a new chat, without the page dying, even when the greeting is the deadly text.
10. A running reply is shown with Stop. After Stop, Edit and Delete work.
11. Deleting a chat lands on one that is not marked, or Home, from every place that offers the delete. Importing one of the app's own files opens the first imported chat.
12. A second open while the question is up removes the question; the second open wins.
13. The menu item opens the same view on both screens, for any chat, and opening the menu opens no chat.

## Required tests

Every reproducer (R) is **DESIGNED, NOT DEMONSTRATED**; pre-fix base `3973843db`. G = compatibility guard, may pass before and after. U = unit test of new code; it cannot run on the base and is not claimed as a reproducer. D = diagnostic.

R tests drive existing entry points only and must not import a new module. They write or read the key as a literal, and arm the page through `startLastCharacterRestore`, as the `launchMemory` suites do. "Marked" = the literal key holds the chat.

**The probe for "the key at the first parse".** T1, T2, T38, T45, T46 and T48 use the **real** parser. The probe sits inside it: a call-through wrapper of the first outside functions that the two places call after the trigger, `refuseNestedParse` (`rapidcbs.ts`) and `rendererFailure` (`rendererChunk.svelte.ts`). A spy that wraps or replaces `risuChatParser` or `ParseMarkdown` reads the key too early and proves nothing. The real engine can run in a parser test: `rapidcbs*.test.ts` start it with `initRapidCBS(wasmBytes())` and stop it with `resetRapidCBSForTesting()` [S].

| Id | Scenario | Class | Expected failure on the base | Fixture |
|---|---|---|---|---|
| T1 | **The cases that were findings, end to end**; the key names the new chat at the first parse: select a character from Home with `ChatScreen` mounted, both screens; first mount with a selection; `changeChatTo` with a reused greeting row, both screens; **theme `customHTML`, `changeChatTo` and a character switch, both with the greeting row reused, at the frame's parse** (N4); launch restore; a group chat without messages that has only a background | R | key is null at the first parse | real `ChatScreen`, rows and parser, probe above |
| T2 | **The trigger at the parser.** Armed, a chat selected; the key names it when the parser's work starts: legacy parser (`useLegacyCBS`), engine, plain text without macros, the style decode through `trimMarkdown`, and `ParseMarkdown` before its first pass. A parse whose `chara` is another character marks the selected chat. A nested parse: one write in total. G: not armed, surface hidden, nothing selected (Home, plain view): no entry. G: storage that throws: same output, no exception, same engine. G: `registerLeaveFlush` that throws, an error from outside the storage module: the same three results | R; G as named | key is null | `rapidcbsWorld` harness, real parser and engine |
| T3 | Body held, no timer or leave run, fresh module graph over the same storage: `changeChar` shows a `select` alert, selection stays -1 | R | selects, no alert | same, `vi.resetModules` |
| T4 | Opened: entry gone after the next tick; no timer or listener left. **Then**: a new message, an edit, older rows and a parse as for a prompt write no entry and start no timer. After Settings without a rebuild, the next parse does write one, and it is gone after the next tick | U | - | real rows |
| T5 | Still opening; one case each: hidden, `pagehide`, quit flush, Home, another chat, Settings. Entry gone, for Home, another chat and Settings in the same stretch. After a normal opening: Home and back to the same chat marks again at its first parse | U | - | real leave flush and chat surface |
| T6 | After the quit flush, 2 s of ticks while visible: stays absent | U | - | fake timers |
| T7 | Hidden then visible while opening: present again. Hidden from the start: absent | U | - | fake timers |
| T8 | An earlier entry survives leaving and a plain open; a normal opening removes it. A plugin-written `chatPage` during an opening, to a chat with rows and to one with nothing to parse, does not let that chat's opening clear chat A's entry | U | - | seeded key |
| T9 | Rows done, background parse held: not opened. Resolved, rejected, torn down: opened. A chat with only comment rows and modules pending, once with a character background and once with a module-only one: not opened until the background has parsed | R, through #2901's recorder | the character is remembered while the background still waits | real `BackgroundDom` and recorder |
| T10 | Marked warm character: before the answer, `lastInteraction`, format and selection are unchanged | R | selected and changed | real `changeChar` |
| T11 | Three answers; Back = Cancel | R (normal, Cancel), U (plain) | no alert | same |
| T12 | Archived character; group with archived members: asks after the restore, before the selection | R | selected, no alert | `coldRestore`, `coldGroup` harness |
| T13 | While `changeChar`'s question is up: another pick, `supersedeChangeChar`, a selection change, the character removed. A pick while a **chat** question is up. The question disappears, only the newer open acts; a second marked pick shows its own question. **That case goes on**: after the first call has settled, a put-back leaves the second character loaded, and a third pick still removes the second question. A prompt that rejects leaves no pending object (U) | R | no alert | same |
| T14 | Unmarked character: selected in the same synchronous stretch. Tapping the chat that is already selected does not ask, also while it is an archived chat still loading with an earlier entry | G | - | same |
| T15 | Marked, `openStudioFromHome`: synchronous, no alert, no entry left by it | G | - | homeStudio harness |
| T16 | Marked, launch restore, **run three times: warm, archived character, group with an archived member**. No alert, selection -1, `lastInteraction` unchanged, stored id back; a second start does the same. Warm only: after a normal open the third start reopens | R | the character is selected | `lastCharacterRestore.changeChar` harness |
| T17 | `changeChatTo` / `openChatOf` to a marked chat: alert, `chatPage` unchanged, results `'asked'`; each answer. While it is up, open another chat of the **same** character: the question disappears and the other chat stays open. A plugin moves `chatPage` meanwhile: "Open normally" does nothing | R | `chatPage` changes at once | `globalApi.changeChatTo`, `chatOpen` harness |
| T18 | Open, list, choose another chat, New Chat, edit, delete, copy, Stop, close, with a card that has background, regex, Lua, display trigger, auto-translate, suggestions, and a greeting that throws when parsed: zero calls of `risuChatParser`, `ParseMarkdown`, `processScriptFull`, `runTrigger`, `runLuaEditTrigger`, `translateHTML`. Control: a normal open of the same card shows calls | U + control | - | real `ChatScreen`, both themes, call-through spies |
| T19 | Database snapshot equal and no save mark after open, choosing another chat, close | U | - | `$state.snapshot` |
| T20 | Raw text exact, including `{{` and `<script>`, no element made from it; newest last; Load More; the greeting is the one `fmIndex` names, no Edit on it; none for a group; header has both names | U | - | jsdom |
| T21 | Edit and delete on the unselected owner reach the save. Message gone or reply running at Save: not saved, message shown, draft kept | U | - | `chatOrigin.persistence` harness |
| T22 | Type, then leave by Back, selection, "Open normally", choosing another chat, unmount, page hide: no confirm; the draft is in `chatDrafts`; Edit restores it with the marker in the view **and** in the normal editor, and the reverse | U | - | real controller and draft stores, real `ShellMessage` and `Chat` |
| T23 | The controller without `commitMessage` | G | - | `messageEditorController.svelte.test.ts` |
| T24 | Archived chat in the view: restored, marked, saved, `lastDate` changed. Owner replaced, chat changed, read failed: nothing changed, notice shown. Without the option an unselected owner is still refused | U + G | - | `coldReadKinds`, `coldRestoredBytes`; bytes from the real writer (MC-329) |
| T25 | Delete, classic and shell: the landing would be marked; the marked chat 0 is the one deleted; all remaining marked, **with the deleted chat before and after the first remaining one: `chatPage` names the right chat**. **All marked, deleted from the open `ChatList` overlay of the real `ChatScreen`**: Home shown, nothing thrown, the list is not there at the next open; same for `ModuleChatMenu` when the selection goes to -1. **Selection moved to another character during the confirm**, once with that character's chat 0 marked: that character's chat and the selection stay, only the owner's `chatPage` moves. Assert the landing, that the parser never saw a marked or deleted chat, and no alert | R | the marked chat opens | `characters.removeChatLanding`; `ChatScreen.selectionGone` |
| T26 | Delete with nothing marked: landing and order as before | G | - | existing suite |
| T27 | Shell item; classic row through both `SideChatList` switches: the view opens for the chosen chat | R, item found by its text | no such item | `ShellRowMenu`, `SideChatList` harness |
| T28 | Malformed, wrong types, throwing storage: opens, no alert, no exception, a read writes nothing | G (open), U (module) | - | literal values |
| T29 | An entry another page added between two writes survives | U | - | literal values |
| T30 | Another chat, then "Open normally": `chatPage`, save mark, no question, view gone | U | - | real `changeChar` |
| T31 | New Chat: in the list, `chatPage` still names the former chat, owner marked, shown as plain text; group greetings present | U | - | real `createNewChat` |
| T32 | Busy with a reply in the shown chat, nothing selected: text shown, Edit and Delete off, Stop aborts that send only and another chat's reply goes on; no output trigger after Stop; then Edit works. Native reply: Stop cancels every running key of this chat once, no other chat's; the message already in the chat stays; a later reconcile does not bring the reply back; a rejected cancel asks for a reconcile | U | - | `stopAllPerChat` harness, real registrations; `retireOnDelete` harness |
| T33 | `sendRefusalIn` gives `'plain'` for that chat only while nothing is selected; `sendChat`, plugin `sendChat` and a starter refuse and push nothing. An `$effect` that calls the gate does not run again when the view's target changes | U | - | `sendChatColdGuard`, `pluginSendChatColdGuard` harness |
| T34 | *Step 6 only.* Notification for B while A is marked: opens B, no question. B marked: asks about B once; Cancel changes nothing | R | asks nothing, opens A first | `launchTarget` harness |
| T35 | Put-back while the view is open keeps the character and group members loaded | U | - | `characterPutBackStore2` harness |
| T36 | The key is not in the `.rtb` side stores | G | - | `sideStores.test.ts` |
| T37 | `localeParity`; #2901, #2905, `BackgroundDom`, `chatSurface`, `alertPrompts` suites | G | - | existing |
| T38 | Chat opened, entry gone. Open Settings, change a setting that rebuilds the rows, close: the parser spy reads the key at the first new parse. Then opened again: entry gone | R | key is null at the first new parse | real `chatSurface` and rows |
| T39 | While `changeChar`'s question is up, the put-back runs, once by a commit and once by the quiet trigger; also for a group's member. The character stays loaded; "Open normally" and "plain" each open the right chat | R for the missing question; the keep itself is proven by M33 | no alert | `characterPutBackStore2` harness, real `changeChar` |
| T40 | A **failed**, then a **loading**, switch to another character is pending; tap a marked row of the selected character, then the same with the arrow key. The question stays up, the pending switch is dropped, the drawer is closed (row), and the loading restore selects nothing later | R | `chatPage` changes, no alert | `ShellSidebar.clearPending`, `shellSidebarKeys` harness |
| T41 | Branch link in `Chat` and `ShellMessage`, marked parent, branch chat sharing the message id. While asked and after Cancel the fold state is unchanged. Control: an unmarked parent still opens folded | R; control G | the parent opens at once | real rows, branch built by `branchChatsOf` |
| T42 | A slash command switches to a marked chat: question, no "switch skipped" message, the run's follow-ups are still released | R | switches at once | `command` / `runShared` harness, real `openChatOf` |
| T43 | Classic list, options button of a chat that is not open, by mouse, Enter and Space, in the folder list and the loose list: the dialog opens, `changeChatTo` is not called. Copy: only `[[0]]`. Bind persona: the binding lands on the clicked chat and is saved | R (calls); G (binding) | `changeChatTo` is called with the clicked chat | `SideChatList.switchBump` harness |
| T44 | `openPlainChat` with the memory dialog open (real `HypaV3Modal`), and with the bookmark list open: both closed, nothing thrown | U | - | real `MemoryModalHost` |
| T45 | **Routes that call neither `changeChar` nor `changeChatTo`**: `chatPage` written directly; the open chat 0 spliced out of the list; a chat inserted at the top; `selectedCharID` set directly. The key names the chat now shown at its first parse, both screens | R | key is null | real `ChatScreen` |
| T46 | Real `importChat`, all four formats, once with chat 0 and once with a later chat open, the former chat 0 marked: the first imported chat is open and marked at its first parse, no question, the marked neighbour is never parsed. Two chats in one file: the first is open. A version 2 file without chats: nothing changes | R; the empty file G | no switch: with a later chat open, its neighbour is shown | `characters.importChat`; the version 2 and `.html` files come from the real exporter (MC-329). No exporter writes version 1 any more, so those two are literal fixtures shaped by what `importChat` reads |
| T47 | Armed. Fill in the current chat's missing id, change another character's chat, change the stored entry: no row, body or background parses again. **A derived that parses does not run again when the selection, `chatPage` or `chatSurface.hidden` changes.** A whole send in an opened chat: no write to the key, no timer | G | - | parse-count harness (`ShellMessageList.parseCount`), `rapidcbsReactive` pattern, send harness |
| T48 | A opened normally, then an archived chat that cannot be read, then A again, all by `changeChatTo`: A is marked at its next first parse | R | key is null | real rows, failing read |

### Device rows (Note 9, one guarded script)

Setup, build and leases as in `Agents/stages/2901/PLAN.md`, "Device and PC rows": synthetic `big-legacy.bin`, explicit serial, `am start -n io.github.yor42.risutanium/.MainActivity`, deaths from `RendererLoss` log lines, key and DOM over CDP. Exits: 0 pass, 1 fail, 89 unexpected state. T6 Plain is deadly, T5 Latin heavy but survives. Preparation records whether T6's deadly text is the greeting or a message, and adds a second chat to T6. It also adds to T5 a second, closed chat that holds T6's deadly text as a message ("T5b"); T5's own chat stays the open one.

| Row | Steps | Pass | Fail |
|---|---|---|---|
| SD1 (R), both screens | Home, tap T6, wait for 1 death and Home; tap T6 | question within 10 s, no death in 120 s | no question, or a death |
| SD2 | "Open as plain text", 120 s | 0 deaths, raw text in the DOM, no send box | a death, or card markup |
| SD3 | tap T6, Cancel, tap T6 | asks again | no question |
| SD4 | "Open normally", death, tap T6 | exactly 1 death, asks again | no question, or 2 deaths |
| SD5 (G, control) | T5: open fully, Home key, 5 s, force-stop, start, tap. Again with the Home key while it is still opening | no question either time | a question |
| SD6 (R) | tap T6, frozen 5 s, force-stop, start, tap T6 | asks | T6 opens |
| SD7 | In the view: edit one message and save, delete another, type into a third and press Back; wait 5 s, force-stop, start, view, Edit | both changes and the draft are there, 0 deaths | any missing |
| SD8 (R on classic) | T5 open, T5b not marked. Open the menu of T5b, wait 60 s, choose "Open as plain text", 60 s. Both screens | menu opens, T5 stays the open chat, then the plain view of T5b; 0 deaths | a death, or T5b opens normally |
| SD9 (R) | write the remembered id for T6 with T6 marked; start; 60 s; start again | Home both times, 0 deaths, id still stored | a death |
| SD10 | T6 view: "Chat List", second chat, back to the list, "New Chat", 60 s | 0 deaths, raw text each time | a death |
| SD11 (R) | T6 with chat 0 marked, another chat open: delete a third chat (classic) and the open chat (shell) | lands on an unmarked chat, 0 deaths | a death |

"Frozen" = no CDP answer for 5 s. SD6 is invalid if a renderer loss is logged before the force-stop. SD1, SD6, SD8, SD9 and SD11 need a base run before they count as demonstrated; for SD8 on the base, opening the menu alone must cause the death; SD11's setup on the base replaces the mark by the deadly chat itself. Stop is not a device row: T32 covers it without a provider. The native cancel itself is existing code; its behaviour with a real provider stays unverified here.

**SD12 of r4 is dropped**: it measured a window that MC-16489 already accepts.

**Desktop and server page**: no device row; the out-of-memory case must not be reproduced on this PC. They get T1 to T8, T28, T29 and T38 with the real leave rule and quit flush. Limitation: whether a `localStorage` write survives a renderer death there is not measured.

## Mutants to kill

| Id | Mutant | Must fail |
|---|---|---|
| M1 | the mark is set from a `$effect.pre` in `ChatScreen` instead of in the parser (r1's design) | T1, mounted-on-Home case |
| M1a | the call is missing, one mutant per place | T2 |
| M2 | the call stands after the work, one mutant per place; in the inner function it stands after the engine attempt, or after the identity return | T2 |
| M2c | the call stands only in the exported `risuChatParser` | T2, style decode |
| M2a | `beginChatOpening` ignores `hidden`, or runs with nothing selected | T2, "no entry" cases |
| M2b | the call marks the parse's own character instead of the selected chat | T2, other `chara` |
| M3 | the tick removes the entry without asking `chatOpened()` | T3 |
| M4 | the leave flush does not remove it | T5 (hidden, pagehide, quit) |
| M5 | the selection subscriber does not end the opening; ending does not remove the entry | T5 (Home, other chat) |
| M5a | `changeChatTo` does not end the opening | T48 |
| M6 | the tick re-adds the entry | T6 |
| M7 | no re-add on visible | T7 |
| M8 | leaving removes an earlier entry; a normal opening keeps it; the tick does not check for a move first | T8 |
| M9 | `BackgroundDom` takes no wait; keeps it after a rejection; takes none while modules are pending; takes it only after the "nothing to show" return | T9 |
| M10 | the question comes after `characterFormatUpdate` | T10 |
| M11 | Cancel or plain falls through to the selection | T11 |
| M12 | no check on the archived path; on the group path | T12 |
| M13 | no withdrawal in `changeChar` / `supersedeChangeChar`; no `callId` check | T13 |
| M13a | the asker clears the pending object without the identity check | T13, second question |
| M13b | it is cleared only after an answer, not in a `finally` | T13, rejected prompt |
| M14 | an await for unmarked chats; the selected chat counts as unfinished | T14 |
| M15 | `homeStudio` passes no bypass | T15 |
| M16 | the launch passes no `'stop'` | T16, all three |
| M16a | the archived-character branch ignores `'stop'` | T16, archived |
| M16b | the group branch ignores `'stop'` | T16, group |
| M17 | `changeChatTo` writes before the answer; does not withdraw; does not re-check the current chat | T17 |
| M18 | the view renders through `ParseMarkdown`; keeps the selection; New Chat or a chosen chat opens normally | T18 |
| M19 | `openPlainChat` or a choice writes `chatPage` or `lastInteraction` | T19 |
| M20 | the greeting ignores `fmIndex` | T20 |
| M21 | the commit does not mark the owner; a refused commit deletes the draft | T21 |
| M22 | the view's identity has no `persist`, or another chat key | T22 |
| M23 | the archived restore is not marked, or skips the check after the read | T24 |
| M24 | the landing ignores marks; opens chat 0 before removing it; all marked still opens one; `chatPage` is set before the removal; an unselected owner's landing still calls `changeChatTo` or selects -1 | T25 |
| M25 | one `SideChatList` switch has no case 2 | T27 |
| M26 | a parse error in the stored value is not caught; writes use a cached list | T28, T29 |
| M27 | "Open normally" passes no bypass, or does not move `chatPage` | T30 |
| M28 | New Chat leaves `chatPage` shifted, or does not mark the owner | T31 |
| M29 | Stop calls the stop-all; Edit stays enabled while busy; Stop ignores a native reply, or cancels another chat's | T32 |
| M30 | no `'plain'` reason, it refuses every chat, or the read is tracked | T33 |
| M31 | `baseKeepInline` ignores the view | T35 |
| M32 | the hiding callback calls `endIfMoved()` instead of `endChatOpening()` | T38, T5 (Settings) |
| M33 | `baseKeepInline` ignores the question; keeps the group but not its members | T39 |
| M34 | `supersedeChangeChar()` withdraws every question | T40 |
| M35 | a new `changeChar` spares a chat question | T13 |
| M36 | `openRow` or the arrow key ignores `'asked'` | T40 |
| M37 | a branch link folds whatever the result, one mutant per screen | T41 |
| M38 | `applySwitch` treats `'asked'` as skipped | T42 |
| M39 | the options click is not stopped, one mutant per list | T43 |
| M40 | `ChatScreen` shows an overlay without a selection; does not reset it | T25, overlay case |
| M41 | `selectNothing()` leaves the memory dialog or the bookmark list open | T44 |
| M42 | one import format does not switch, one mutant per format; an empty file switches | T46 |
| M43 | the import opens the last imported chat | T46, two chats |
| M44 | the reads of `beginChatOpening` are tracked | T47 |
| M45 | a finished opening also clears the followed pair | T4, T47 |
| M46 | an error of the trigger reaches the parse | T2, throwing `registerLeaveFlush` (the error comes from outside the storage module) |

## Risks and trade-offs

- **The trigger stands in the hottest function of the app.** It is two calls in one file and closed as a list, but it runs on every parse. T47 guards that an opened chat costs no write. Optional at implementation: one reading of the existing measurement build before and after; not a gate condition.
- **An unrelated parse can begin an opening** in the three windows above. Accepted in MC-16489. If such a parse itself kills the page, the selected chat asks once, and "Open normally" ends it.
- **A death before the first parse leaves no mark.** Accepted; see "What C does not cover".
- **An import now always shows the imported chat**, as ruled.
- **`changeChar` and `changeChatTo` serve every route.** Unmarked chats gain one read and no await; T14 and T26 guard it.
- **One more tap to reach a healthy other chat** from the view. The price for never running the greeting unasked, ruled in MC-16486 (3).
- **The classic menu no longer switches chats.** Someone may be used to it; the row itself still opens the chat.
- **A branch parent opened through the question is not folded** to the branch point. The user taps the link again if wanted.
- **`localStorage` is written on every open**, under 200 bytes. Deaths take 40 s or more, so the mark reaches disk; the removal has the window of A9.
- **One very long message** is one text node; its size is not limited (MC-16111). SD2 checks it.
- **`MessageEditor.svelte` was made for the shell.** Its colours come from `--nexus-*` variables; the coder checks that they resolve on Home in every colour scheme.
- **Old archived chats** that hold only an old error text show that text, with no Retry.
- Easy to reverse: removing the feature leaves one ignored key. The senior advisor was consulted after Gate 1 round 3. Gate 1 and Gate 2: `opus-reviewer`.

## Premises

| Premise | Status |
|---|---|
| The legacy display parse freezes the page and kills it after 40 to 85 s; `localStorage` durability on the Note 9 | INHERITED FROM SIZING |
| A mark is the only available signal | INHERITED FROM SIZING |
| An options click also opens the chat; `ChatList` throws at -1 | EXECUTED by Gate 1 on the base; source REOPENED |
| Hiding callbacks run before `hidden` turns true; the put-back can take a character that is not selected; `abandonPendingSwitch()` follows `openChatOf`; branch chats share message ids | REOPENED |
| No action in the classic chat menu needs the switch | REOPENED (`SideChatList.svelte`) |
| A paused overlay branch does not read the missing character before it is removed | [I], shown by T25 |
| Async mode is on; pre-effects of mounted components run after new children are built | REOPENED (both configs, Svelte 5.61.1) |
| Every CBS evaluation passes `forkChatParser`; `ParseMarkdown` is the one entry of the body pipeline | REOPENED: one search for callers of `forkChatParser`, `tryRapidCBS`, `matcher` and `renderRapidCBS`, one for `processScriptFull` and `runTrigger` |
| No tick can come between a switch and its row parses | REOPENED (`Chats.svelte`, `ShellMessageList.svelte`, `mountWindow.ts`, `ChatShell.svelte`, `liveChatOpened`) |
| The real engine runs under vitest | REOPENED (`rapidcbsReactive.svelte.test.ts`) |
| The reused greeting body, and the custom frame, run before the row's pre-effect | EXECUTED by Gate 1 round 3 |
| Import inserts without a switch; the next chat slides into index 0 after a delete | EXECUTED by Gate 1 on the base; source REOPENED |
| A withdrawn prompt resolves at once and its asker continues later | REOPENED (`alertPrompts.ts`) |
| Routes and ends | REOPENED |
| The remembered id is put back after `'superseded'` | REOPENED (`startLastCharacterRestore`, `putBack`) |
| No leave confirm exists; drafts persist on every close | REOPENED (`messageEditorController`, `chatDraftStore`) |
| Both editors use raw `message.data` as the base | REOPENED (`Chats.svelte`, `ChatMessageBoundary.svelte`, `ShellMessage.svelte`) |
| `askPrompt` withdraws on abort; `alertSelect` does not pass a signal today | REOPENED |
| Stop works by ids; no output trigger after a Stop | REOPENED (`stopWorkIn`, `sendChat`) |
| A reply Android still receives can be cancelled by key, and its record is then discarded | REOPENED (`retireOnDelete.ts`, `store.ts`, `native_reply_cancel` in `lib.rs`) |
| `sendRefusalIn` covers every sender; edit and delete run no parse or trigger | REOPENED |
| Unselected owner: marks, put-back, archived restore refused | REOPENED |
| 0.1.3 and 0.1.4 leave the key alone | REOPENED |
| #2192 is open | REOPENED (`gh issue view`) |

## Open items

No product question. P1 and P2 are closed by MC-16486 (3) and (4).

**For the orchestrator**
- MC-16485's two follow-up issues are still to be filed before the PR opens.
- Two changes are visible to users: the classic menu no longer switches chats (section 5), and an import opens the imported chat (section 3). Name both in the PR text.
- The normal chat screens show no Stop for a reply Android still receives; the plain view will. That is a separate ticket if wanted.
- If the trigger is rejected again, the advisor's advice is not to write an r6, but to fall back to r4 with one more call in `RenderGUIHtml` and ask the maintainer whether an unasked open is an accepted limit.
- Artifacts: `plan-r1.md` to `plan-r4.md` (kept) and this file. No repository file was changed and nothing was run.

## Finding dispositions

No finding was contradicted by source. None is REBUTTED, and no point of the senior advisor either. One number differs: 33 suites arm the trigger (measured in Gate 1 round 4), not three; the conclusion is the same.

| Finding | Disposition | Where |
|---|---|---|
| F1 classic menu opens the chat | ADDRESSED | section 5; T43, M39, SD8 |
| F2 overlays at -1 | ADDRESSED, with `ModuleChatMenu`, `HypaV3Modal` and `BookmarkList` | section 3; T25, T44, M40, M41 |
| F3 surface callback too early | ADDRESSED; the return is covered because the rebuilt rows parse | section 1, "Who ends an opening"; T5, T38, M32 |
| F4 put-back during the question | ADDRESSED | section 2, question object; T39, M33 |
| F5 a row tap withdraws its own question | ADDRESSED | section 2, withdrawal and caller tables; T40, T13, M34 to M36 |
| F6 branch link folds the current chat | ADDRESSED; r2's claim was wrong | section 2, caller table; T41, M37 |
| F7 launch stop on the archived paths | ADDRESSED | section 2; T16, M16a, M16b |
| F8 deadly text above the first rows | ADDRESSED | Out of scope |
| F9 untracked read | ADDRESSED | section 4, "Refusing a send"; T33, M30 |
| F10 owner no longer selected | ADDRESSED; also covers today's order, reason given | section 3; T25, M24 |
| F11 Home surface rule | ADDRESSED: reason recorded, view not added | section 4 |
| Improvement: wait while modules are pending | ADDRESSED | section 1, `chatOpened()`; T9, M9 |
| Improvement: previous/next hotkeys | not taken: outside the brief | - |
| N1 list shifts leave no mark; import shows an unasked chat | ADDRESSED: the trigger no longer depends on routes; the import switches at all four places | "What triggers the mark", section 3; T45, T46, M42, M43 |
| N2 a replaced question clears the newer one | ADDRESSED | section 2, "Who clears it"; T13, M13a, M13b |
| N3 page moved before the removal | ADDRESSED | section 3; T25, M24 |
| Improvement: small module without imports | ADDRESSED | section 1, `chatOpeningState.svelte.ts` |
| N4 the custom frame parses before the mark | ADDRESSED: the trigger stands in the parser, so no caller can come first | "Where the call stands"; T1, T2, M1a, M2 |
| N5 "marks nothing" is not always true; no test | ADDRESSED; the wider window is ruled in MC-16489 | "Parses that are not the opening", section 1; T4, T47, M45 |
| N6 version 1 files have no exporter | ADDRESSED | T46 |
| N7 a tap before arming leaves no mark | ADDRESSED as an accepted miss | "Every end of an open" |
| Advisor, items 1 to 5 (choice, place, checks, limits, section 1) | ADDRESSED | "What triggers the mark", section 1 |
| Advisor, items 6 to 10 (premises, files, tests, mutants, risks) | ADDRESSED | those sections |
| Advisor, next investigation 1 and 2 | ANSWERED: 33 suites arm it, none parses text while armed; the engine is available to tests | section 1; "The probe" |
| Advisor, "DO NOT" list | FOLLOWED: no component calls, not only in the exported function, no filter by parse options, no `rebuildEpoch` rule, `launchTarget.ts` untouched, no rune write, sections 2 to 5 unchanged | - |
| Advisor, SD12 | dropped | "Device rows" |
| Advisor, question S (Stop for a reply Android still receives) | RULED: both kinds of Stop stay (MC-16486) | section 4; T32 |
| P1, P2 | CLOSED by MC-16486 (3), (4) | section 4; T18, T32 |
