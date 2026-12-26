STATUS: PLAN READY

# #2996 plan, round 1: a notification for another chat asks about that chat

Base `2ca4c46b3`, worktree `notifchat` (only `Agents/stages/2996/` untracked). Everything below is read from source; nothing was run.

## Summary

- `changeChar` gets an optional `chatId`. For a character that is not selected and holds that chat exactly once, the check and the question are about that chat, and `chatPage` moves to it directly before `selectedCharID.set`.
- `openResolved` in `launchTarget.ts` passes the target's chat id. Its later `openChatOf` stays.
- The already selected character ignores `chatId`: `openChatOf` / `changeChatTo` asks there, as today.
- The uniqueness rules are not copied: the lookup is `readAt`, the function `openResolved` already uses.
- Two source files, about 25 changed lines; tests in two existing files. No string, persisted key, format or new module.
- No open product question.

## Requirements and scope

1. A tap for chat B opens B without a question when B is not marked, whatever A's mark is.
2. When B is marked, there is one question, about B. Cancel changes neither the selection nor `chatPage`. "Open normally" opens B; "Open as plain text" shows B as plain text (MC-16480, MC-16481, MC-16482).
3. A target chat that is gone or held twice, or a character id held twice, opens the character on its current chat (MC-1374), and that chat's own question applies.
4. A tap closes no screen (MC-1376); this change adds nothing there.

Out of scope: every other caller of `changeChar` (none passes `chatId`), reminder targets (`openConversationTarget` never reaches `changeChar`), Kotlin and Rust.

MC-16485 part 2 is the scope cut whose deferred part this ticket builds.

## Approach and stages

One stage, one commit.

### `src/ts/characters.ts`

1. **Argument.** `changeChar` gets `chatId?: string`: the chat to open the character on. It applies only when the character is not selected and holds that chat exactly once; otherwise the current chat is opened.
2. **Lookup**, one small private helper beside `askBeforeOpening`: given the character and the optional id, it returns the named chat or null.
   - Null without an id, without a `chaId`, or when `isSelectedOwner(owner)` (existing helper) is true.
   - Otherwise it takes `ctx.chat` from `readAt({ chaId, chatId }, ...)`. `readAt` runs nothing for a chat gone or held twice, a character id held twice, or an archived placeholder.
   - It returns a chat, never an index, and nothing keeps the result across an `await`.
3. **Question.** `askBeforeOpening` takes the id and asks about the named chat, else the current chat. The rest of it is unchanged: `'stop'`, `'open'`, the generation check, finding the character again, and `openPlainChat(chaId, chatId)`, which then receives B.
4. **Move.** All three `select` closures (loaded, archived, group with archived members) end in `selectedCharID.set(at)`. Before that line each looks the named chat up again on `DBState.db.characters[at]` and, when found, calls `keepChatPageOf(owner, chat)` (already imported). A shared helper for "move, then set" avoids three copies.

Order inside `select`: `characterFormatUpdate` first, as today, then the move, then the set.

- Format first keeps the one-time move of `postHistoryInstructions` into a chat note on the chat it reaches today.
- The move must come before the set. Subscribers of the selection run inside `set`, and `endIfMoved` reads the selected chat there. Nothing may render A.

Update the comments that say "the character's current chat": `askBeforeOpening`, the `unfinished` option, and the `ChangeCharOutcome` note if needed.

### `src/ts/android/launchTarget.ts`

`openResolved` calls `changeCharOrAlert('notification.openChat', target.index, { chatId: target.chatId })`. `changeCharOrAlert` already forwards its third argument, so `characterPick.ts` does not change. Update the doc comment of `openResolved`: the pick already asks about and lands on the named chat; `openChatOf` serves the character that was already selected.

### Points the sizing left open

| Point | Settled as |
|---|---|
| Already selected character | `chatId` is ignored. `openingUnfinished` is false for the chat on screen, so `changeChar` asks nothing; then `openChatOf` -> `changeChatTo` asks about B itself. Moving `chatPage` in `changeChar` would skip `changeChatTo`'s own order (move, `endIfMoved`, redraw, flush) |
| Uniqueness | `readAt`, the same rule as the later step |
| Finding B after an answer or a restore | Looked up again by id in the same synchronous stretch as the selection. After a restore, both the question and the move use the restored character |
| B gone while its question is up | MC-1374's rule: "Open normally" opens the character on its current chat. See Risks |
| Second question after "Open normally" | None. When `openChatOf` runs, B is the selected chat, and `openingUnfinished` is false for it |
| Is `chatPage` saved? | Yes, twice over. The write hook installed in `stores.svelte.ts` marks a number written to `chatPage` of any character as a view write. The selection then fronts the character with `view` evidence, which is defined as covering `chatPage` and `lastInteraction`. `lastInteraction` is written at the same place today. Do not add `markCharacterForSave`: it would note `content` and re-read every chat |

## Expected files

- `src/ts/characters.ts` (about 20 lines)
- `src/ts/android/launchTarget.ts` (one call, one comment)
- `src/ts/android/launchTarget.changeChar.svelte.test.ts` (new cases; its store mock gains `hypaV3ModalOpen` and `bookmarkListOpen`, which `selectNothing` sets)
- `src/ts/android/launchTarget.test.ts` (case L1 pins the old call: `toHaveBeenCalledWith('notification.openChat', 1)` and `toHaveLength(2)`)

`characters.unfinishedChat.svelte.test.ts` needs no new row. It mocks `chatOrigin` without `readAt`, and it stays the guard that calls without `chatId` behave as before.

## Invariants and compatibility

- Without `chatId`, `changeChar` behaves as today in all three branches, including selecting a loaded character in the same synchronous stretch.
- Before the answer, nothing of the target is written: no `chatPage`, no `lastInteraction`, no selection. An archived character is restored before the question, as today.
- `chatPage` is the only saved field newly written here, with a value the user can reach today. `.bin`, `.rtb` and upstream shapes are untouched (MC-175, MC-223, MC-350).
- No critical contract changes: no format, save order, dirty-tracking dependency or migration.

## Acceptance scenarios

| # | Scenario | Expected |
|---|---|---|
| S1 | A marked, B not; tap for B, character loaded and not selected | No question; the character is selected with `chatPage` already on B |
| S2 | B marked, "Open normally" | One question, about B; B opens |
| S3 | B marked, Cancel | Selection, `chatPage` and `lastInteraction` as before |
| S4 | B marked, "Open as plain text" | B is the plain target; nothing selected; `chatPage` as before |
| S5 | S1 and S2 for an archived character | The same, after the restore |
| S6 | S1 for a group with an archived member | The same, after the members are restored |
| S7 | Character already selected on A, B marked | `changeChar` asks nothing and leaves `chatPage`; `changeChatTo` gets B |
| S8 | B gone, chat id held twice, or character id held twice; A marked | One question, about A; "Open normally" opens the character on A |

## Required tests

New cases T1 to T8 go into `launchTarget.changeChar.svelte.test.ts` (real `changeChar`, `readAt`, `openChatOf`, `chatOpening`). They are T34 of the old plan, split up.

Shared setup:
- Marks are written as the producer writes them: key `risutanium.chat.opening`, a JSON list of `{ chaId, chatId }`.
- `alertSelect` is already mocked. Its implementation records `pendingChatQuestion()?.chatId`, so a test sees which chat was asked about, and returns the answer (`'0'` plain, `'1'` normal, `'2'` cancel).
- Clear the plain target and the `alertSelect` mock between cases.
- `changeChatTo` is mocked, so `chatPage` can only have been moved by `changeChar`.

Pre-fix base for every reproducer: `2ca4c46b3`. All are DESIGNED, NOT DEMONSTRATED.

| Id | Scenario | Class | Pre-fix failure, or what it guards | Fixture and key assertions |
|---|---|---|---|---|
| T1 | S1 | Reproducer | Asks about `zero-chat` (A); nothing selected | Loaded `zero`. No question. A `selectedCharID` subscriber sees `chatPage` 1 at the moment of selection |
| T2 | S2 | Reproducer | Selects on A; the pick asks nothing | Asked list is exactly `['zero-chat2']`; selected; `chatPage` 1. When the mocked `changeChatTo` runs, `openingUnfinished('zero', 'zero-chat2')` is false, so no second question |
| T3 | S3 | Reproducer | `zero` is selected without a question | Asked `['zero-chat2']`; selection -1; `chatPage` 0; `lastInteraction` unchanged; `changeChatTo` not called |
| T4 | S4 | Reproducer | `zero` is selected; no plain target | `plainChatTarget()` is B; selection -1; `chatPage` 0 |
| T5 | S5 | Reproducer (2 cases) | A marked: asks about `alpha-chat`. B marked: selects on A | Archived `alpha` from `buildColdStub` and `coldUnitCharacter`; answer after `landAlpha()`; `chatPage` 1 at selection |
| T6 | S6 | Reproducer | Asks about the group's chat A | Loaded group with two chats and archived member `alpha`; `chatPage` 1 at selection |
| T7 | S7 | Guard, passes before and after | Keeps the selected character with `changeChatTo` | `zero` selected first; `alertSelect` not called; `chatPage` still 0 when `changeChatTo(1)` is called |
| T8 | S8 | Guard, passes before and after (3 rows) | MC-1374 | Rows: chat gone; two chats with the id; two characters with the id. Asked list is A's id only; answer `'1'`; `chatPage` 0; `changeChatTo` not called |
| T9 | Call shape | Existing contract test, updated | Not a defect reproducer | `launchTarget.test.ts` L1 expects `{ chatId: 'alpha-chat2' }` as the third argument |

What `changeChatTo` does for a marked chat of the selected character is already covered in `globalApi.changeChatTo.svelte.test.ts` ("a switch to a chat that did not finish opening").

Run: both `launchTarget*` files above, `launchTarget.resume.test.ts`, `characters.unfinishedChat.svelte.test.ts`, `lastCharacterRestore.changeChar*`, and `pnpm check`.

## Mutants to kill

| Id | Mutant | Must fail |
|---|---|---|
| M1 | The question ignores `chatId` and checks the current chat | T1, T2 |
| M2 | Loaded branch: no move, or the move after `selectedCharID.set` | T1 |
| M3 | Archived branch: no move | T5 |
| M4 | Group branch: no move | T6 |
| M5 | `chatPage` moved before the question | T3 |
| M6 | The exception for the selected character removed | T7 |
| M7 | `readAt` replaced by the first chat with that id | T8, both "held twice" rows |
| M8 | An unresolved name skips the question instead of asking about the current chat | T8 |
| M9 | `openResolved` does not pass `chatId` | T1, T9 |

## Risks and trade-offs

- **Shared function.** `changeChar` has many callers. The change is inert without `chatId`, and the existing suites guard that.
- **B is drawn, then redrawn.** `openChatOf` still calls `changeChatTo`, which redraws the chat already selected. A tap for the current chat does this today. Skipping it would need a new condition for little gain.
- **Known limitation, rare.** If B is deleted while its question is on screen, "Open normally" opens the character on A without asking about A. The question covers the app, so only a plugin or a background change gets there. No mechanism and no test; one line in the PR body.
- **`readAt` logs its "more than one" warning** more than once for an id held twice. Console only.
- **No device run is needed for this diff:** the Kotlin side and the target's shape do not change.

## Premises

All are read from source at the base, not executed.

| Premise | State |
|---|---|
| `changeChar` asks about `chats[chatPage]` before selecting; `openChatOf` runs only after `selected` | REOPENED (`characters.ts`, `launchTarget.ts`) |
| `openingUnfinished` is false for the selected chat | REOPENED (`chatOpening.ts`) |
| `changeChatTo` asks for a marked chat of the selected character | REOPENED (`globalApi.svelte.ts` and its test) |
| `readAt` runs nothing for a chat or character id that is gone or held twice, or for an archived placeholder | REOPENED (`chatOrigin.ts`) |
| A `chatPage` write on an unselected character is saved | REOPENED (`dbWriteHook.ts`, `stores.svelte.ts`, `dbChangeEffects.svelte.ts`; existing tests `dbWriteHook` T12 and `globalApi.saveStore2.viewState` S1) |
| `changeCharOrAlert` forwards its third argument | REOPENED (`characterPick.ts`) |
| `launchTarget.test.ts` L1 pins the two-argument call | REOPENED; the sizing did not name it |
| Reminder targets never call `changeChar` | REOPENED (`openConversationTarget`) |
| No overlap with the notices batch | INHERITED FROM SIZING |

## Open items

None for the maintainer. No new MC entry is proposed: MC-1374, MC-16480 and MC-16482 settle the behavior.

Artifacts: this file only.
