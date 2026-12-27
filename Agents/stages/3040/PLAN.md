# Plan: #3040, a click on a reply notice opens its chat

Size: Tier 1 (contained logic). No stored data, no format, no Rust, no new strings. One Gate 2, then CI. Base 160e51bcb.

## Settled
- Character and group chats: a click follows the rules of the Android tap (MC-1374, MC-1376, #2996): the character opens on the chat that replied; chat gone: the character's current chat; character gone, trashed or hidden: nothing opens; Settings, Studio, Utility, Realm and the library stay open; a restore or an import drops the click.
- Another chat generates: nothing is stopped. The chat opens and the running reply goes on, as with the tap and with a pick in the list.
- Typed text and open message edits are stored per chat, so a change of chat keeps them. An open dialog stays.
- Hybrid and Utility (MC-17000): new notice, same chip, chime and system notice as a character chat. A click opens the conversation and leaves what lies over it, as the other conversation notices do. Gone: only the window comes forward; unlike a reminder it does NOT open Settings > Reminders.
- Android: unchanged (MC-17001, #3042).

## Changes
1. `src/ts/android/launchTarget.ts`: export `openNoticeChat(chaId, chatId): void`, which calls the existing `openLater({ kind: 'chat', chaId, chatId })`. Header comment: also a click on a Windows or Node notice.
2. `src/ts/process/replyNotice.ts`: `postWebNotification(title, body, open: () => Promise<unknown>)`. The click calls `window.focus()`, then `open()`; a rejection goes to `console.error`. `announceReply` passes a dynamic import of `../android/launchTarget` and `openNoticeChat` with the origin's ids. New export `announceFinished({ title, sub, body, open })`: page chime, info chip (`cue: null`) and web notification. The non-Android branch of `announceReply` uses it when that leaves its order and behaviour the same.
3. `src/ts/process/utility/utilityReplyEnd.ts` (new, no imports): `onUtilityReplyEnd(listener)` returns the remover; `noteUtilityReplyEnd(end)`, `end = { conversationId, mode, assistantId }`. A throwing listener is logged and reaches no one. Several listeners are not needed, but a second one must not replace the first.
4. `utilityConversation.svelte.ts`, `runSend`: after `keepAlive.finish(...)` and beside `deliverFinal`, call `noteUtilityReplyEnd` once when `result.status === 'sent'`, the turn is `done`, its content is not blank and `shown.owner` is set. For every surface and both modes. It must not change the send's result.
5. `src/ts/process/chatOnScreen.svelte.ts`: only export `chatViewShowing`. This file belongs to another ticket too; nothing else in it changes.
6. `src/ts/process/utility/utilityReplyNotice.ts` (new): `installUtilityReplyNotices()`, idempotent, returns the remover. On an end: nothing on Android (`isAndroidTransport`); nothing when the conversation is on screen; else `announceFinished`.
   - On screen: `isPageVisible()`, the open conversation is this one, and one of: the Quick Chat compact layer is shown; the side-chat layer is shown; `chatViewShowing()` and `utilityScreenMounts(...)` for the current stores.
   - Title: `language.replyFinishedElsewhere` with the assistant's label (`assistantLabel`), or `language.utility.titleHybrid` / `language.utility.title`. Sub and body: `conversationTitle`, or `language.utility.history.untitled`.
   - The engine must not become a static import of `App.svelte`: read the open conversation without loading it at start. The end event can carry a getter for it. Keep other imports light; the state must be read in the same tick as the event, because a hidden page may load no module.
7. `schedules/conversationOpen.ts`: `openReplyConversation(id): Promise<void>`, never rejects. Blocked as `openNoticeConversation`. Without Utility: nothing. If `id` is the open conversation (also when it is unsaved): `openWaitingQuestions()`. Else `openHomeConversation(id)`, and `openWaitingQuestions()` when it opened. Otherwise nothing: never Settings > Reminders.
8. `src/App.svelte`: install beside `installRunNotices()`.

Do not edit `QuickChatCompact.svelte`, `UtilityScreen.svelte`, `SideChatLayer.svelte`, any locale file or any Rust file.

## Tests
R = fails before the change, G = guard.
- R1 a click on a character notice opens that chat, through the real `launchTarget` rules (another chat of the same character; another character; a group).
- R2 the click focuses the window even when opening rejects. Mutant: no focus.
- G3 chat deleted: the character's current chat. Character deleted: nothing, no throw.
- G4 a click while another chat generates: its send is not aborted. Drafts: typed text of the chat left is still there.
- G5 a restore or an import running: nothing opens.
- R6 engine: one end for a finished reply of each mode and of a send without a surface; none for stopped, failed, blank, refused; a throwing listener leaves the send's result as it is.
- R7 notice matrix: Utility screen shown, compact shown, side chat shown: none. Settings over it, Home, a character chat open, page hidden, another conversation open: one chip, one chime, one system notice. Setting off or permission missing: chip and chime only. Android: nothing.
- R8 title: assistant name, no assistant in Hybrid, Utility, untitled.
- R9 `openReplyConversation`: open one, saved one, deleted one, declined question, page without Utility, blocked, engine throws. Never Settings > Reminders. Mutant: fall through to Reminders.
- G10 App installs it once.
Mutants: drop each on-screen condition; drop the Android check; swap ids; drop the blocked check; call the end before `keepAlive.finish`.

## Windows rows (debug build, own identifier, TEST folder)
Real notice, clicked: minimized, covered, tray, from the notification list; a character chat, a Hybrid chat, a Utility conversation; a deleted chat; another reply running, typed text and an open dialog kept.

## Amendment 1 (accepted 2026-12-27)
Change 2: `replyNotice.ts` does not import the launch module. `App.svelte` hands it the opener through `setReplyNoticeChatOpener`, with the same import on the click. Reason: `replyNotice.ts` is in the import graph of `stores.svelte`, and the planned import put the conversation engine into it, which `memoryBoundary.test.ts` (T-B11) forbids. Behaviour is the same.
