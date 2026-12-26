# #2995 plan: the chat list beside the plain-text view

Tier 1 (contained UI; no saved format, no critical contract). Base: `d62b8090d`. Decisions: MC-16870 to MC-16872.

## Sizing
- With no character selected, `shellEligible()` is false, so both chat screens show the classic `Sidebar.svelte`, whose panel holds only a welcome text. One change there serves both screens.
- The normal lists' actions act on the selected character (`changeChatTo`, `importChat`, `exportChat`, `exportAllChats`, `selectedLiveOwner`), so they cannot be reused without selecting. The maintainer chose a simple list.

## Changes
1. `src/ts/plainChat.ts`: `openPlainChat` remembers the chat that was open normally when the view was entered (chaId and chatId of the selected character's current chat). A move inside the view keeps it; entering from an unselected state stores none; the Playground's own character stores none. `closePlainChat` clears it. `plainChatOrigin()` reads it. It is plain module state.
2. `src/lib/ChatScreens/PlainChatList.svelte` takes `chaId` and `chatId` and owns New Chat and choosing (moved from the view). It shows the character's name, New Chat, then the chats of each folder under the folder's name in folder order, then the chats in no existing folder. Folders are always expanded; an empty folder is left out. Text by interpolation only. No menus.
3. `src/lib/SideBars/Sidebar.svelte`: the panel shows that list instead of the welcome text while the plain view is open and its character exists and is not archived.
4. `src/lib/ChatScreens/PlainChatView.svelte`: its own list goes. "Chat List" opens the sidebar and moves focus into the list; it is hidden while a docked sidebar is open. Back and Close return to the origin through `changeCharOrAlert` with the chat id, `unfinished: 'stop'` and `keepInteraction`, or go Home. When the sidebar closes and focus was in it or is lost, focus goes to the view's heading.

## Invariants
- Nothing here parses, runs card code or selects a character, except the return to the origin, which the user asks for with Back or Close.
- The return never opens a chat whose opening did not finish, and never asks.
- An origin whose character was archived while the view was open is restored first; its placeholder chat list is not evidence that the origin chat is gone.
- Home routes (rail, hotkey, tray) still go Home, never to the origin.

## Required tests
Reproducers (fail on the base): the list in the sidebar for both `menuSideBar` values, with folders, a stale folder id and the current mark; Back and Close to the origin on both screens, also after choosing another chat and after New Chat; the button opens the sidebar and is hidden beside a docked one.
Guards: from Home, Back goes Home; an origin with an unfinished mark, a deleted origin chat or character goes Home without a question; Home routes go Home; with a busy card the list causes no parser work; choosing writes nothing and selects nothing; Back closes a covering sidebar first; the welcome text stays when no plain view is open.
Mutants to kill: origin overwritten by a move inside the view; `unfinished: 'stop'` dropped; the origin chat id dropped; stale-folder chats lost.
