# #2995 stage handoff (2026-12-26)

One stage, one PR (#3026, branch `claude/plainlist`). Tier 1. Decisions: MC-16870 to MC-16872 (`Agents/mc/plainlist.md`). Plan: `PLAN.md`.

## What changed for the user
- While a chat is open as plain text, the sidebar lists the character's chats, docked on a wide screen and as a drawer on a narrow one, on both chat screens. Choosing a chat shows it as plain text.
- Back and Close return to the chat that was open normally before the view, or go Home when there was none or it did not finish opening.
- "Chat List" in the view opens the sidebar. It is hidden while a docked sidebar is open.

## Design
- With no character selected both chat screens show the classic `Sidebar.svelte`, so the list is mounted there once.
- The list is a separate, simple component. The normal lists' actions act on the selected character, and nothing may be selected while the view is open.
- The chat to return to is module state in `src/ts/plainChat.ts` (`plainChatOrigin()`). It is not saved and a restart forgets it.
- The shown character is never archived while the view is open. When the view shows another character's chat, the origin may be archived before Back is pressed. Its placeholder chat list says nothing about the origin chat; `changeChar` restores the character first.

## Main files
`src/ts/plainChat.ts`, `src/lib/ChatScreens/PlainChatList.svelte`, `src/lib/ChatScreens/PlainChatView.svelte`, `src/lib/SideBars/Sidebar.svelte`, and their tests. Eight other sidebar test files stub the list.

## Results
- Gate 2: round 1 [APPROVE] on `c2a61d7a7`, no findings. The later commit changes tests and this file only; its re-check is in the PR.
- CI on the final commit: see the PR.
- Browser (desktop Chrome, synthetic data), phone, tablet and desktop width on both chat screens: list, drawer, focus, Tab order, Enter, 44 px targets, accessible names, raw text, Back to the open chat, Close to Home. All passed.
- Browser, both chat screens: chat A open, B's question answered with "Open as plain text", 10 s wait until A is archived, Back returns to A. Failed before the archived-origin fix, passed after it.

## Known limitations
- Not run on a phone or with TalkBack. Names were checked in Chrome's accessibility tree.
- If an archived origin came back without the origin chat, its current chat would open. No path to this was found.
- While a slow restore of an archived origin runs after Back, opening Settings, the Playground or Home does not cancel it, as with any archived character (read from source).
- Closing a docked sidebar with its floating arrow by keyboard probably leaves focus on the page body, not on the view's heading (read from source).

## Next stage
None.
