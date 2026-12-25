STATUS: PLAN READY, OPEN PRODUCT QUESTIONS

Plan r1 for #2699, Tier 2, critical contract (persisted read and write with two writers). Base `66924a127`; every `file:line` is on it. Paths are short: `ff/` = `src/ts/storage/store2/fastForward/`, `codec/` = `src/ts/storage/store2/codec/`, `conv/` = `src/ts/process/utility/conversations/`, `T/` = `src/ts/storage/tests/store2/`. Read and grep only; no test was run.

## Summary
- `mergeConversations` gets `collect`, `answers` and `newId`, the three inputs the chat merge already has (`ff/prepare.ts:664-666`), and a fifth result, `conflict`. No new dialog, park reason or loop state.
- Mine: this page's object stays in the peer's order, with no guard entry. Theirs: the existing take. Both: the existing take, plus a copy of mine with a fresh id, placed directly before the original.
- Two gaps found in source would make the row fail in ordinary use, so they are in scope: a both-changed conversation whose peer entry still names an old unit parks (it must be a `need`), and the open view keeps the old assistant after a take (every send is then refused as stale).
- A page where a stopped reply has not finished ending waits before the row is asked.
- Two new `en.ts` strings, 7 locales by the translator. No format change, migration, `server.cjs` or `commit.ts` edit.
- Open: OQ1 (does the copy keep "forget this message" marks; recommended yes, slice S3) and OQ2 (store page limit; recommended park as today). S1 and S2 do not depend on either answer, except the one OQ2 line.

## Requirements and scope
- In: MC-16340 to MC-16343 (product rulings). MC-14666 and MC-15262 (scope cuts) deferred this work to #2699 and are background.
- Kept: converge without asking (MC-15121), wait while busy (MC-15122), edit wins over delete (MC-15260, MC-15263), placeholders by reference (MC-15261), peer order (MC-14674), silent view reload (MC-14669).
- "Both pages changed" includes a saved id that both hold and the acknowledged encoding does not (S1 below).
- Out: a notice on the other page (rejected in MC-16343), a row on the Utility screen (rejected in MC-16340), any change to chat rows.

## Approach and stages
Serial slices, one PR.

### S1: merge and answers (`ff/conversationMerge.ts`, `ff/prepare.ts`, `ff/chatCopy.ts`, `ff/records.ts`)
1. Input gains `collect: boolean`, `answers: ConflictAnswers | undefined`, `newId: () => string`. The result gains `{ kind: 'conflict', conflicts: ConflictRecord[] }`. `prepare.ts:1145-1160` passes `collect`, `input.answers`, `input.newId ?? v4`, and pushes the returned rows into its own `conflicts`, as `prepare.ts:1563` does for a character. `parked('conversations')` stays the reason when the page cannot ask.
2. Both-changed branch (`conversationMerge.ts:342-359`), in this order:
   - a. If `host.unwinding(id)`, add to `waitIds` and continue (busy is already checked at `:328`).
   - b. Name every unit of the entry that is neither in `target.source` nor in `matchingUnitBytesOf`. If any is missing, add it to `needed` and continue. This replaces the `CodecAssembleError` park for a missing unit; a unit that is present and does not assemble still parks.
   - c. Assemble theirs. If `sameContent`, converge exactly as today.
   - d. If `!collect`, `PARK`.
   - e. Build the record, call `answerFor`. No answer: add to `asked`, leave the slot as mine. `mine`: continue with nothing taken and no guard entry. `theirs` or `both`: `taken`, `unchanged = offered`, `guardReplaced(base)`, `convergedGuardEntries(...)` (the converge lines `:358-364`). `both` also records `copies.set(id, mine)`.
3. Both-added branch (`:381-383`): when `mine` is present, run step 2 with an empty base list instead of parking. The helpers take an empty base unchanged (`matchingUnitBytesOf` offers nothing, `convergedGuardEntries` compares with `next` only).
4. `needed` is declared before the id loop so 2b and `:399-411` share it.
5. Precedence stays park, wait, need, then conflict, then ok. The conflict return comes after placement, so a placement park still wins and nothing is asked that could not be applied.
6. Copies are inserted after `placed` is complete. Titles in use = the string titles of every readable placed item. For each `both` id, splice `{ kind: 'fresh', id: newId, value: { id: newId, record: { ...mine.record, title }, turns: mine.turns } }` directly before the placed entry of the original, and add the new title to the set. `mine` is the plain-JSON item of `normalizeConversations`, so every record and turn key travels.
7. Page limit (OQ2): count one copy for every both-changed row, whatever its answer. If `placed.length + rows <= params.maxPages` it fits, because every page holds at least one entry. Otherwise measure with `groupConversationPages` over `worstCaseEntry` (held items by their stored entry), as `pagesFit` does (`conv/conversationStore.ts:212-220`). If it does not fit, `PARK` before asking.
8. The copy goes through `conversationsStep` as an ordinary `fresh` place: same `structuredClone`, same `verify`. It gets no `taken` hook, so the view stays on the original.
9. `chatCopy.ts`: `conversationCopyTitle(title, held)`. It uses the same marker rule and numbering as `copyNameFor` (share the base strip), cuts the base so base plus suffix is at most `TITLE_MAX` code points, and trims, so an empty title gives `(Copy)`. `copyNameFor` keeps its chat output.
10. `records.ts`: label `{ kind: 'conversation', title: string }`; record id `conversation:<id>`; choices mine, theirs, both; `keepBoth: 'copy'`; `preselect: 'both'`; `legacy: 'conversations'`. `prepare.ts` sets no `restorePoint` for it.

### S2: dialog text and open view (`ui/peerUi.ts`, `en.ts`, 7 locales, `utilityConversation.svelte.ts`)
1. `conflictLabelText` gains the `conversation` case (`shownName`, and `language.utility.history.untitled` for an empty title). `rowOf` uses the conversation note when `label.kind === 'conversation'`. `PeerConflicts.svelte` is unchanged.
2. `reloadOpenConversation` also re-derives `utilityConversation.assistantId` from the record, with the expression `openUtilityConversation` uses. Correct the `showRecordOf` comment that says no writer changes the assistant after creation; `bindConversationAssistant` does (`conv/conversationStore.ts:655-672`).

### S3: forget marks follow the copy (only if OQ1 is answered "carry")
1. `ConversationFastForwardHost.copied(from, to)`, run in `conversationsStep.after` before `taken`, mapped in `conversationHost.ts` and `index.ts:134-147` to a new `copyForgetMarks(from, to)` in `src/ts/process/utility/assistants/memoryStore.ts`.
2. It adds, in one assignment, each readable `suppressed` and `chatLeftOut` entry of `from` again with `conversationId: to` (entry spread, so unknown keys travel). An inert container is left alone, because it feeds no recall. Over a cap nothing is written and it is logged.
3. The hook runs before the same attempt plans its commit (`saveLoop.ts:2147-2200`), and every pass encodes the config, so the copy and its marks land in one commit.

### Proposed strings (`en.ts`, block `store2Boot`)
| Key | Text |
|---|---|
| `peerRecordConversation` | `Conversation: {title}` |
| `peerKeepBothConversation` | `The other tab's version stays here, and this tab's version is kept as a copy of the conversation.` |

Reused as they are: `peerConflictTitle`, `peerConflictApply`, `peerKeepMine`, `peerKeepTheirs`, `peerKeepBoth`, `peerSameForAll`, `utility.history.untitled`. `peerKeepBothCopy` is not reused: it says "a copy of the chat", and the Utility screens call these conversations. The `(Copy)` suffix stays untranslated, as for chats.

## Answers to S1 to S13
- **S1.** Two pages alone cannot reach it: ids are random (`irisImport.ts` `randomUuid`; the only creators are `createConversation` and `saveUnsavedWhole`). Three pages can. B deletes X and commits. A and C both edited X and both take B's tree, so each keeps its X with no base record (`conversationMerge.ts:370-374`). A commits; C then meets A's X with no base. That is a saved conversation both changed, so the same row applies (MC-16340). Identical content converges.
- **S2.** `findSideChatIn` returns the last match in list order (`conv/sideChat.ts:19-33`). The copy sits directly before the original, so the original stays current and the copy is listed as an earlier side chat. If the original is read-only in this build and the copy is not, the copy opens; that is correct, since the original cannot run.
- **S3.** The copy keeps `importedFrom`. It therefore stays exempt from the count (`conversationModel.ts:252-254`) and keeps its character target (`sideChat.ts:93-104`). Deleting either one writes the bucket's removed marker (`conversationStore.ts:681-700`). While the other is still listed this changes nothing, because the import is already settled by any readable record of the bucket (`irisImport.ts:79-85`).
- **S4.** `TITLE_MAX` is applied only by `titleOf` (`conversationStore.ts:231-234`); no reader checks it. The copy title is cut to stay within it, so the suffix is always whole. An empty title happens when the first line of the first message is empty.
- **S5.** The writer drops a readable conversation past `maxPages` (`codec/conversations.ts:305-312`), so the merge must check first (S1 step 7). `ENTRY_MAX_BYTES` needs no check: the copy names the same number of chunks, only its id differs, and it is a writer guard for appends, not a reader rule. The copy can take the list over the count limit; the next send asks, as after any peer add.
- **S6.**

| State | Key | What the copy does |
|---|---|---|
| Reminder cards | `reminderId` in the reminder list | Confirming in one shows confirmed in both; no second reminder while it is listed (`reminderCards.ts` `effectiveOutcome`, `remindCardCommands.ts` `recheck`) |
| Suggestion cards | conversation, turn, item; fingerprint of the facts | Pending in both. An edit card reads stale after the other one was applied. A new-character card can be applied once in each, by two separate taps (R3) |
| Schedules | conversation id | Stay with the original |
| Scheduled import dedupe | turn ids inside one conversation | See R4 |
| Forget marks | conversation id and text hash | Do not follow the copy: OQ1 |
| Memory notes, used memory | ids stored in turns | Carried; a source missing from the original already reads as gone |
| App-data grants | conversation id, in memory | The copy starts with none and asks again |
| Workspace, folder undo | workspace id | Shared by many conversations already |
| Read-aloud | conversation and turn id | No tie to the copy |

- **S7.** Every pass encodes the front, conversations included (`codec/split.ts:1898`, `codec/scoped.ts:590`, `:1105`), so a kept mine differs from `next` and is written with no mark or dirty flag. The page entry is rebuilt from mine's record and chunks, so no peer unit is named by it; unnamed peer units are left to GC, as for any overwritten conversation. Guard B: theirs and both arm base digests and mine's pre-take digests. Mine arms nothing. Arming base digests for mine would be wrong: a chunk mine did not change has exactly the base digest and is a legitimate write when the peer changed that chunk (`ff/guard.ts:73-77`).
- **S8.** `reloadOpenConversation` replaces record-derived state only; the typed draft is the screen's own local state (`UtilityScreen.svelte:128-136`). Busy covers sending and preparing, a held question included. Not covered today: the assistant binding (S2 step 2). Without it, after keep theirs over a bind made here, `bindingMovedSince` refuses every send with empty text until the conversation is reopened (`utilityConversation.svelte.ts:1807-1843`). A reply the person stopped is no longer busy but can still settle a turn, so its late turn would land in the other tab's version; hence step 2a. `waitBlocked` already counts unwinding (`ff/index.ts:205`).
- **S9.** The merge reads no mode or `req`. `normalizeConversations` keeps every record and turn key (`codec/conversations.ts:73-105`), and only `title` is replaced. A conversation holds nothing else that is stored.
- **S10.** Mine: `valueFingerprint({ record, turns })`, the function config rows use. Theirs: `valueFingerprint` of `keysOfEntry(entry)`; a unit key names one content, and an unchanged conversation keeps its keys. Cost: one text pass over mine per run, below the SHA-256 that `digestEqual` already does on it. Any change on either side while the dialog is open asks again.
- **S11.** Converge is step 2c, before the record is built. Placeholders are classified before the id loop (`conversationMerge.ts:251-273`) and never reach it as primary entries.
- **S12.** Each id is its own record. `settle` and the merge fill the same `conflicts` list, so one dialog shows everything. "Same choice for all" works on the row choices, unchanged. A partly answered set asks only the rest, and earlier answers are kept (`saveLoop.ts:1361-1366`).
- **S13.** After theirs or both the original keeps the peer's keys, so the peer sees no change to it and only gains the copy as a peer add. After mine a peer with nothing unsaved is digest-equal and takes it silently. Two pages cannot ask about each other at the same time: a page that asks commits nothing, and the other page meets no foreign commit until the first one lands. Each further question needs a new unsaved edit, so it ends.

## Expected files
- Code: `ff/conversationMerge.ts`, `ff/prepare.ts`, `ff/chatCopy.ts`, `ff/records.ts`, `src/ts/storage/store2/ui/peerUi.ts`, `src/ts/process/utility/utilityConversation.svelte.ts`, `src/lang/en.ts` and the 7 locales. S3 only: `ff/conversationHost.ts`, `ff/index.ts`, `assistants/memoryStore.ts`.
- Tests: `T/conversationFastForward.test.ts`, `T/conversationFastForwardLoop.test.ts`, `T/ffConflictMulti.test.ts`, `T/ffConflictKeepBoth.test.ts`, `T/peerUi.test.ts`, `T/ffFixtures.ts` (`AttemptOptions` gains `collect`, `answers`, `newId`). S3 only: `T/conversationHost.test.ts`, `assistants/tests/memoryStore.svelte.test.ts`.
- Not touched: `src/ts/storage/store2/commit.ts`, `saveLoop.ts`, `PeerConflicts.svelte`, `server/node/server.cjs`.

## Invariants and compatibility
- I1. Before Apply the database is unchanged and nothing is committed. A run that asks returns before any step applies.
- I2. After Apply only a version the person dropped is gone.
- I3. No stored shape changes: a copy is an ordinary page entry, record and chunks. Release 0.1.4 (`5c72b686f`) and 0.1.3 (`e69ebe03e`) read page entries with no rule about titles or repeated turn ids, so they list the copy as a normal conversation, open it and save it again.
- I4. An older tab open next to a new one: 0.1.4 has this merge and takes the new build's commit when it changed nothing itself, else parks as today. 0.1.3 has no conversation merge and parks on any peer conversation change, as today.
- I5. Utility conversations are fork-only data (MC-774); `.bin` is untouched. Android data is read in place (MC-350).
- I6. Dirty dependencies are unchanged: one array assigned through `Reflect.set`, hooks after the encoder moves.
- I7. The schedule runner's page has no `resolve` (`ui/runnerBootUi.ts:20-45`), so it never asks.

## Acceptance scenarios
- A1. Both pages change A: the dialog has one conversation row, preselected keep both, and neither the database nor the store changes until Apply.
- A2. Mine: A is this page's version on both pages.
- A3. Theirs: A is the other tab's version; the open view shows it.
- A4. Both: A is the other tab's version and stays open; "<title> (Copy)" holds this page's version, every key kept; both pages end with the same list.
- A5. The row appears whichever units the peer changed, an old turn or only the record included.
- A6. Several conversations and a chat row settle with one Apply.
- A7. A change on either side while the dialog is open asks again.
- A8. A running or stopping reply delays the question.
- A9. A stale writer after theirs or both parks; keep mine never trips the guard.
- A10. Racing imports still converge without a row.

## Required tests
Pre-fix base `66924a127`. Every regression row is DESIGNED, NOT DEMONSTRATED. "Parks" means `prepareFastForward` returns `park` with reason `conversations` although `collect` is true. Fixtures use the real encoder (`seedChain`, `commit`) and the lean peer source (MC-329).

| Id | Scenario | Class | Pre-fix failure | File and fixture |
|---|---|---|---|---|
| C-R1 | A1: `collect`, both edit A. One record: id, label, choices, preselect, `keepBoth`; list byte-equal, no events. An answer given before a further edit of A here, or before a further peer commit to A, asks again | regression | parks | `conversationFastForward`, G1 world |
| C-R2 | A2: answer mine. Same object, no event, guard list has no entry for A, plan over `next` writes A, and `createGuardB` armed with the result does not hit | regression | parks | same, 3-chunk world: mine edits the record only, the peer edits an old turn, so mine's chunk 0 has the base digest |
| C-R3 | A3: answer theirs. List equals the peer's, `taken:A`, plan unchanged, oracle passes | regression | parks | same |
| C-R4 | A4: answer both. Original equals the peer's; the copy directly before it equals mine except id and title; unknown record and turn keys, `req` and an unknown mode kept; only `taken:A` | regression | parks | same, record with extras |
| C-R5 | A5: the peer edits only turns while mine edits only the record, and the reverse on a 3-chunk world: `need` names the withheld units, then the row | regression | parks (`CodecAssembleError`) | same; read back the lean source to prove the unit is withheld |
| C-R6 | A8: `unwinding` holds A and mine changed: wait on A, then the row once cleared | regression | parks | same |
| C-R7 | S1: both pages hold C with no base record, different content: the row; mine, theirs and both each apply | regression | parks | G6 world with `collect` |
| C-R8 | S2: a side chat both changed, answer both: `findSideChatIn` returns the original | regression | parks | same |
| C-R9 | A6: A and B both changed, plus a config field: three rows in one result; answering only A asks B and the field again | regression | parks | same |
| C-R10 | Copy titles: `X (Copy)` held gives `(Copy 2)`; 80 code points stay 80 with a whole suffix; empty gives `(Copy)`; two copies of equal titles differ | regression | parks | same |
| C-R11 | OQ2: `maxPages` one short of the copy: parks before asking; with one more page it asks | new-path guard | n/a | same, `conversationParams` |
| C-R12 | A9: after theirs and after both, mine's pre-take object put back hits Guard B on `uc:A`; a later append to the original does not | regression | parks, so no guard exists | same as N1-R1 |
| C-R13 | S13: two simulated pages with `step`, each choice: both end idle and equal, bounded commit count | regression | the second page parks | D-R5 harness with answers |
| C-L1 | A1 to A4 in the real loop with A open: held dialog, no commit while held; after Apply the store holds the result; the view stays on A | regression | loop parks with today's prompt, `resolve` never called | `conversationFastForwardLoop`, `resolver` held |
| C-L2 | A7: a third page commits a change to A while the dialog is open: asked again with a new theirs fingerprint | regression | `resolve` never called | `ffConflictMulti`, P13 shape |
| C-L3 | MC-16343: the peer page booted at its own tree hears each result: `applied`, no prompt, equal lists | regression | no result to hear | `ffConflictMulti`, `handOver` |
| C-L4 | The own commit loses its race after keep both, and after keep mine, to a peer commit that does not touch A: nothing asked again, the copy or mine is saved | regression | parks before any commit | `ffConflictMulti`, RET8 shape |
| C-L5 | S8: A open and unchanged here, the peer binds an assistant: the view's `assistantId` follows | regression | taken, but `assistantId` stays null | `conversationFastForwardLoop` |
| C-U1 | Label with a title, an empty title and a bidi character; the conversation note; a chat row keeps `peerKeepBothCopy` | new-path guard | n/a | `peerUi.test.ts` |
| C-G1 | No `collect`: G1, G6, B-G1, B-G2, B-G3, B-G6, B-G7, C-G1, C-G3 still park | compatibility guard, passes before and after | n/a | existing |
| C-G2 | B-R1 to B-R4 converge with `collect` on and give no record | compatibility guard, passes before and after | n/a | existing rows, run with `collect` |
| C-G3 | A duplicate or damaged placeholder next to a both-changed A keeps its reference and place after each choice | regression | parks | `dupWorld`, `heldWorld` |
| C-G4 | `copyNameFor` chat results unchanged | compatibility guard, passes before and after | n/a | `ffConflictKeepBoth`, existing |
| C-M1 | S3 only: after keep both, the copy id has every `suppressed` and `chatLeftOut` entry of the original with unknown keys; an inert container is untouched; at the cap nothing is written | new-path guard | n/a | `memoryStore.svelte.test.ts` |
| C-M2 | S3 only: the real host maps `copied`; the marks and the copy are in one commit | new-path guard | n/a | `conversationHost`, `conversationFastForwardLoop` |

Existing row that flips by design: G12 (both pages imported identical conversations) converges instead of parking.

### Live check rows
Two pages P and Q on one scratch Node server on this PC, synthetic data, mock model. Reuse the #2710 setup (`Agents/Findings-2026-12-24-store2-conversation-live.md`), including how that run made Utility reachable. Watch the server's commit key.

| Row | Do | See |
|---|---|---|
| LV1 | Q has X open and streams a reply; P adds a turn to X during it | No question while streaming; then the dialog on Q: "Conversation: X", keep both selected; no commit from Q |
| LV2 | Press Apply | Q still shows X with P's version; History on both pages lists "X (Copy)" with Q's reply; P shows no message; Q can send in X at once |
| LV3 | Repeat, keep mine, with X open on P | P's open view changes to Q's version, no message |
| LV4 | Repeat, keep theirs, with text typed in Q's composer | Q shows P's version; the typed text is still there |
| LV5 | Two conversations and one character chat changed on both pages; "Same choice for all" keep both, Apply | One dialog with three rows; three copies; both pages equal after reload |
| LV6 | After LV5 wait 20 s | No further commit from either page |

## Mutants to kill
| Mutant | Must fail |
|---|---|
| M1 both-changed still parks with `collect` | C-R1 |
| M2 the record is applied without an answer (preselection used at once) | C-R1, C-L1 |
| M3 mine arms the base digests | C-R2 |
| M4 mine is dropped to theirs | C-R2 |
| M5 theirs or both arms no pre-take digests | C-R12 |
| M6 both makes no copy | C-R4 |
| M7 the copy holds the peer's version | C-R4 |
| M8 the copy keeps the original's id | C-R4 |
| M9 the copy is built from known keys only | C-R4 |
| M10 the copy is placed after the original | C-R8 |
| M11 a missing unit parks instead of `need` | C-R5 |
| M12 no unwinding check | C-R6 |
| M13 both-added still parks | C-R7 |
| M14 only the first conflicting conversation is returned | C-R9 |
| M15 titles in use not updated between copies; suffix cut | C-R10 |
| M16 no page-limit check | C-R11 |
| M17 fingerprint of theirs is constant; of mine is constant | C-R1, C-L2 |
| M18 `sameContent` skipped when `collect` is on | C-G2 |
| M19 the view's assistant is not re-derived | C-L5 |
| M20 the `taken` hook also runs for the copy | C-R4 (events) |
| M21 the conversation row uses the chat note | C-U1 |
| M22 (S3) one of the two mark lists is not copied | C-M1 |

## Risks and trade-offs
- R1. Until Apply this page's version is only in its memory; closing the tab loses it. Same as every other row, and better than today, where the only way on is a reload.
- R2. Keep mine drops the other tab's version with no restore point. That is the choice as worded; keep both is preselected.
- R3. A suggestion card still pending in both versions stays pending in both. A new-character card can then make a character from each. Nothing acts without a tap, and changing the copy's cards would break "this tab's version".
- R4. A scheduled reply imported here may still be waiting for its save when the row is asked. If the wait times out (`commitWait.ts` ceiling), the intake imports it again into the original, so after keep both it can be in both. If the person picks theirs before that, the reply goes with this tab's version, which they dropped.
- R5. After keep both the same text exists twice, so memory recall can return a passage from each.
- R6. Older-build tabs keep today's park (I4).

## Premises
- P1 REOPENED: the merge parks at `conversationMerge.ts:355-357` and `:381-383`, and `prepare.ts:1149-1151` parks the page. CONFIRMED.
- P2 REOPENED: the read does not fetch a unit the acknowledged encoding holds under the same identity (`ff/read.ts:163-179`), and `offered` covers only units mine did not change. So a peer that left a unit alone that mine changed parks today. CONFIRMED by reading; C-R5 demonstrates it.
- P3 REOPENED: a `need` is read and decided again with the same `collect` and `answers` (`ff/index.ts:301-338`); `readEntityUnits` fetches by key whatever the base holds (`ff/read.ts:68-101`). CONFIRMED.
- P4 REOPENED: waits are handled before a conflict (`ff/index.ts:343-367`). CONFIRMED.
- P5 REOPENED: an answer is applied by the next pass under the write lock, after which the same attempt plans and commits (`saveLoop.ts:1349-1376`, `:2147-2200`). CONFIRMED.
- P6 REOPENED: release revisions of 0.1.3 and 0.1.4 from `gh release view`; their conversation readers and the absence of `conversationMerge.ts` in 0.1.3 from `git show` and `git ls-tree`. CONFIRMED for the reader; neither release was run against a copy.
- P7 INHERITED FROM SIZING: `mineOnly` (peer deleted, mine changed) as the precedent that a kept mine is written by the next commit. C-R2 and C-L1 check it for this case.

## Open items
- OQ1 (product). The person can tell memory to forget a message; the mark is stored by conversation id and text (`memoryModel.ts`, `suppressed` and `chatLeftOut`). A copy has a new id, so a forgotten message can be recalled again from it. Options: **carry the marks to the copy (recommended**, slice S3, about 40 lines and one host member); leave them behind and accept it; not in this ticket, build later. Proposed Kind: product ruling, or scope cut with a follow-up issue for the last option.
- OQ2 (error behaviour). The store holds at most 4,096 pages of conversations. If a copy would not fit, saving it would drop a conversation. Options: **park as today (recommended**, since keep both is ruled the starting choice and the case needs thousands of conversations); show the row with only keep mine and keep theirs. Proposed Kind: product ruling.
- For the Orchestrator: S2 step 2 fixes a gap that already exists when only the peer binds an assistant. It is included because keep theirs reaches it (MC-091); C-L5 proves it alone.
- `commit.ts` is not needed by any part of this plan.

Artifacts: this file only.
