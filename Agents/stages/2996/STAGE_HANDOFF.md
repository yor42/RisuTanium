# Stage handoff: #2996, a notification for another chat

- Deliverable: PR #3020 from `claude/notifchat`, closes #2996. Tier 2, because the shared `changeChar` changes. Lane A merges.
- Outcome: a tap for chat B opens B without a question about the character's unfinished current chat A. If B did not finish opening, the app asks about B once; Cancel and "Open as plain text" leave the current chat as it was.
- Design: `changeChar` takes an optional `chatId` (`src/ts/characters.ts`). `namedChatOf` finds the chat with `readAt`, so an id that is gone or held twice names nothing and the current chat applies (MC-1374). `selectOnChat` moves `chatPage` right before the selection in all three branches. The selected character ignores `chatId`: `changeChatTo` asks there. `openResolved` in `src/ts/android/launchTarget.ts` is the only caller that passes it.
- Reminder notifications (#2192) name a conversation and never call `changeChar`; nothing changed for them.
- Rulings: none new; MC-16830 to MC-16839 are unused. No storage format change.
- Gates: Gate 1 r1 [APPROVE], Gate 2 r1 [APPROVE] for `8f0881e5a`. Only files under `Agents/` changed after that commit.
- Tests: T1 to T8 in `launchTarget.changeChar.svelte.test.ts`. Seven cases fail on `2ca4c46b3`; four are guards. The plan's nine mutants (ten variants) are killed. Not run on a phone.

## Open
- Known limit, in the PR body: B deleted while its question is on screen, then "Open normally", opens the current chat unasked.
- Dropped: a test that pins `characterFormatUpdate` before the page move. It matters only for a character with a legacy field that was never opened, which a notification does not name in practice.

## Next stage
None.
