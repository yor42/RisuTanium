# #2904 stage handoff (2026-12-26)

One stage, one PR (#2970, branch `claude/safeopen`). Tier 2. Decisions: MC-16480 to MC-16489 (`Agents/mc/safeopen.md`). Cause and size: `SIZING.md`. Design: `PLAN.md` (r5, passed Gate 1 in round 4).

## What changed for the user
- A chat whose opening ended in a page death asks at the next tap: "Open as plain text", "Open normally" or "Cancel". It asks until the chat has opened normally once.
- The plain-text view shows the raw text and runs no card code. Messages can be read, copied, edited and deleted. It offers the character's other chats, a new chat, and Stop while a reply is running; editing and deleting are off until it ends. Stop on a reply that Android still receives after a restart discards the received text that is not in the chat yet (MC-16486).
- Both chat lists have a menu item "Open as plain text" for any chat.
- The launch goes Home, without a question, when the remembered character's current chat had not finished opening.
- Deleting a chat, or importing one, never lands on such a chat.

Also different from before, for every chat:
- Opening a chat's menu in the classic list no longer switches to that chat.
- Importing one of the app's own chat files opens the imported chat, the first one if there are several.
- Going Home while a message fold is active no longer throws an error.

## Design
- **The mark.** `localStorage['risutanium.chat.opening']` holds `{chaId, chatId}` entries. The parser writes the entry as its first statement (`noteChatParse()`), so no list of callers has to be kept complete. A 500 ms tick removes it once `chatOpened()` is true. Leaving or hiding the chat before that removes only an entry that this opening added; an older one stays until the chat has opened once. An entry that survives means that the chat did not finish opening: the page died, or the app was stopped meanwhile.
- **The question.** `changeChar` and `changeChatTo` ask before they select or switch. An archived character or group member is restored first, as in a normal open. A newer choice withdraws the question.
- **The plain view.** No character is selected while it is open, which is why nothing around it parses. Text reaches the page by interpolation only. `openPlainChat` ends the view when a character, the grid, the Playground, the Utility screen or the Realm opens. A Home route may change none of these, so each one calls `closePlainChat()` itself: a new Home route must do that too.
- **Sending** is refused with the reason `'plain'` while the chat is shown this way.
- **Saved data.** The mark is device-local and in no backup. Opening as plain text changes saved data in one case only: an archived chat is restored, as in a normal open (MC-16487). An archived character or group member is restored before the question, whatever the answer (read from source, not run).

## Main files
New: `src/ts/chatOpening.ts`, `chatOpeningState.svelte.ts`, `chatOpeningQuestion.ts`, `plainChat.ts`, `gui/chatOpened.ts`; `src/lib/ChatScreens/PlainChatView.svelte`, `PlainChatMessage.svelte`, `PlainChatList.svelte`. Changed at the core: `parser.svelte.ts`, `characters.ts`, `globalApi.svelte.ts`, `lastCharacterRestore.ts`, `coldstorage.svelte.ts`, `sendAdmission.ts`, `nativeReply/`. The full list is in the PR.

## Results
- Gate 1: rounds 1 to 3 [REJECT], senior advisor consulted, round 4 [EDITORIAL].
- Gate 2: round 1 [REJECT] (Home buttons did nothing while the view was open; the sidebar arrow covered its header), round 2 [EDITORIAL], round 3 [REJECT] (Back closed the view under an open sidebar, not the sidebar), round 4 [APPROVE] on `01af73275`.
- CI on the final commit: see the PR.

Phone, one Note 9 (`29f3cde9193f7ece`, Android 10), synthetic data. "Before" is main at `19a46a1cf`; "with the change" is `0d26a0288`.

| Row (PLAN.md) | Before | With the change |
|---|---|---|
| SD1: tap the deadly chat twice, both screens | 2 deaths, no question | 1 death, then the question; 0 deaths in 120 s |
| SD2: open as plain text, 120 s (new screen) | - | 0 deaths, raw text only |
| SD3 (new screen), SD4 (classic): Cancel; Open normally | - | asks again; exactly 1 death, then asks again |
| SD5: normal heavy chat, app stopped after and while opening (classic) | - | no question |
| SD6: app stopped while the page is frozen (classic) | opens again and dies | asks |
| SD9: launch with the deadly chat remembered (classic) | 1 death | Home twice, 0 deaths |
| SD8: open the deadly chat's menu | classic: 1 death; new screen: 0 | both: menu opens, then plain text, 0 deaths |
| SD10: other chat, new chat (classic) | - | 0 deaths |
| SD7: edit, delete, unsaved draft, forced stop (classic) | - | all kept |
| SD11: delete another chat (classic), delete the open chat (new screen) | 1 death each | 0 deaths, lands on an unaffected chat |

All page deaths on the phone were produced with the legacy text parser on (`useLegacyCBS`). The default engine was not run. On that build the classic sidebar stayed open over the view after SD8; this was fixed afterwards and checked on the final build.

The first attempt of SD5 "while opening" was invalid (the stop came too late) and was run again. In SD7 the text was changed with Cut, not typed.

Final build (`01af73275`, main merged in), same phone, only what changed after `0d26a0288`:

| Check | Result |
|---|---|
| Header beside the sidebar arrow (both screens) | fully readable; "Close" wraps to a line of its own |
| "Open as plain text" from the menu, and from the question with the sidebar open | no sidebar over the view |
| Sidebar opened over the view, then Home in its menu (classic) | Home shows |
| Sidebar opened over the view, then Back twice (classic) | closes the sidebar, then goes Home |
| Bad chat tapped, then again (classic) | 1 death, then the question, none in 60 s of plain text |

## Known limitations
- A page that dies before its first parse leaves no mark.
- A chat whose deadly text lies above the first loaded messages opens and never asks. The menu item is the way out.
- A tap in the first second after the start (Android), and two cases around hiding or quitting, can open the chat once without asking.
- A kill within about 2 seconds after a chat opened or was left can cause one question without need. The same holds after a return from Settings, Studio or the manager, and after a first parse in a chat that had parsed nothing yet (MC-16489).
- After "Open normally" on a branch link the parent chat opens unfolded.
- Desktop and the server page have tests only. Whether a `localStorage` write survives a page death there was not measured, because the case must not be reproduced on the PC.
- Stop with a real provider was not tried; the native cancel itself is existing code.
- Moving a character's folder to the trash while its chat is shown as plain text leaves the view open (reasoned from source).
- On a phone-width screen the header's "Close" button wraps to a line of its own.
- Back from the plain view's chat list, or from an editor, closes the whole view to Home. The draft is kept.

## Follow-ups
- #2995: the character's chat list beside the plain view (MC-16485 part 1).
- #2996: a notification for another chat asks about the current one first (MC-16485 part 2).

## Observations, not part of this ticket
- The classic screen throws when `chatPage` names no chat.
- `importChat` reads an HTML file only if its note is not empty.
- Back in the Utility screen probably closes that screen under an open sidebar, as the plain view did before round 3 (read from source, not run).
- The normal chat screens show no Stop for a reply that Android still receives after a restart.

## Open
- No device row is owed. The phone was reset and released; the test build `01af73275` is still installed there with its data cleared. The test build that another session had left there was uninstalled because its signature differed (MC-3874).
- Next: lane A merges on green CI and removes the worktree.
