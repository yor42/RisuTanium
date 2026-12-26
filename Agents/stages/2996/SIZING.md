# #2996 sizing

Base `2ca4c46b3`. Tier 2: the smallest coherent fix changes the shared `changeChar` (`src/ts/characters.ts`), not only `src/ts/android/launchTarget.ts`. No persisted format, migration, security or save-order contract changes; `chatPage` is the only saved field written, as today.

## Trigger
Character C, current chat A, has an entry in `risutanium.chat.opening` (A did not finish opening). A notification names chat B of C. `openResolved` calls `changeCharOrAlert('notification.openChat', index)`; `changeChar` asks about `chats[chatPage]`, which is A (`askBeforeOpening`), before the selection. Only after `selected` does `openChatOf` reach B.

## Required behaviour (issue #2996)
1. The tap opens B without a question when B itself is not marked, whatever A's mark is.
2. When B is marked, one question about B. Cancel changes neither the current chat nor the selection. "Open normally" opens B; "Open as plain text" shows B as plain text.
3. Unchanged: a target chat that is gone or held twice, and a character id held twice, leaves the character on its current chat (MC-1374). Then the current chat's own question still applies.

## Why not `launchTarget.ts` alone
Picking with `unfinished: 'open'` and then switching selects C on A first. `changeCharOrAlert` is awaited, so A can be rendered (and can kill the page) before B is opened, and Cancel on B's question could not undo the selection. Moving `chatPage` before the pick changes the current chat on Cancel, and an archived character has no chats loaded yet.

## Mechanism to design from
Step 6 of `Agents/stages/2904/PLAN.md`: `changeChar` gets `chatId?`; with it, and the character not already selected, the check and the question are about that chat, and `chatPage` moves to it in the same synchronous stretch as the selection, after the answer. `openResolved` passes the id; its later `openChatOf` stays. All three selection branches of `changeChar` are concerned: loaded, archived (after the restore), group with archived members.

Points the design must settle from source:
- the already-selected character (`openingUnfinished` is false for the chat selected now; `openChatOf` / `changeChatTo` asks about B itself);
- how the uniqueness rules of `readAt` (chat id and character id held twice) carry over;
- finding B again after an answer or a restore, since the list may have changed, and what happens if B went away meanwhile;
- whether a `chatPage` written just before `selectedCharID.set` is saved (compare `lastInteraction`, `characterFormatUpdate`, `src/ts/storage/dbChangeEffects.svelte.ts`).

## Reminder notifications (#2192)
They carry `conversationId`, not `chaId`/`chatId`. `openConversationTarget` opens a Utility conversation and never calls `changeChar`, so they do not take this path and do not reach the mark.

## Tests
T34 of the old plan, in the harness of `src/ts/android/launchTarget.changeChar.svelte.test.ts` (real `changeChar`; `changeChatTo` is mocked there, so a test of the already-selected case needs care), plus rows in `src/ts/characters.unfinishedChat.svelte.test.ts` where they fit.

## Overlap
#2192 is merged and included in the base. The notices batch (worktree `notices`) had not changed any of these files on 2026-12-26.
