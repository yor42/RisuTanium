STATUS: PLAN READY

Plan r2 after Gate 1 r1 [REJECT]. Intended path `Agents/stages/2665/PLAN.md` (worktree `store2b`). Premises P1-P13 with `file:line` evidence: companion SIZING.md (r2).

## Summary
- A (#2538, MC-15123): one `chats`/`message` shape check in the plugin character write checks, before the id exits; also in setChatToIndex (O1: in).
- C (#2665 item 5, MC-15122): a busy conversation turns the merge's park into a whole-run wait, no cap; the merge decides again once idle.
- B (#2665 item 4, MC-15121): both-changed copies with equal turn ids in order that differ at most in turn `at` and `record.updatedAt` (identical included) converge to the peer's copy.
- One PR, serial slices S1 A, S2 C, S3 B. No format, migration, locale, `scheduleIntake.ts` or Node schedule/runner change. Gate 2 by opus-reviewer.

## Requirements and scope
- A: refuse, before any assignment or mutation of the passed value, a plugin character or chat write whose shape the codec refuses (P1): non-list non-null `chats`; a chat slot or message slot that is not a non-null non-list object (holes, null, primitives); non-list non-null `message`. Refusal style as `pluginV2Problem` (problem string, DBState unchanged); setChatToIndex keeps its warn-and-throw style. Regardless of live state (MC-011).
- B: MC-15121; import untouched (P6). C: MC-15122, no cap.
- Out of scope: #2699, #2700, #2701 (MC-15120, scope cut); G12 both-added stays a park (P11, existing guard unchanged); D0/S3a-2 intake changes; exotic `toJSON`/boxed values (skip-and-report, P2); a deep proxy for P13.

## Approach and stages
S1 (A):
- Add `chatShapeProblem(chat, where)` and `characterChatsProblem(char, where)` to `characterWriteCheck.ts`. Iterate by index (`for i < length`), never `forEach`/`map`, so holes are seen.
- In `characterListProblem` and `singleCharacterProblem`, call `characterChatsProblem` right after the `isCharacterEntry` check and before the missing/usable-id early exit (`continue` / `return null`), both functions (P3).
- In `setChatToIndexImpl`, inside the write branch and before `chatSlotIdHolderElsewhere`/`fillMissingChatSlotId`, call `chatShapeProblem(chat)`; on a problem, warn and throw `...setChatToIndex(i, j) was refused and wrote nothing. <problem>` like the holder refusal.
- Messages name the index path (`characters[i].chats[j].message[k]`), never content. Stubs are checked too (stricter than the codec only for stubs, harmless, P1b).

S2 (C):
- `mergeConversations`: at the three busy sites (P7), add the id to `waitIds` and leave that slot as mine. After the loop: any park wins; else non-empty `waitIds` returns `{kind:'wait', ids}` with no takes, drops or guard entries; else today's result.
- `prepare.ts`: `WaitOn` gains `conversations: string[]`. Hold the ids locally and include them in `waitsOrNull` and every `WaitOn` literal (`waits` is declared later, P8). On `wait` the conversation step contributes nothing; a plan with only conversation waits returns `ready` with `waits`, as send waits do.
- `index.ts` `waitBlocked`: also true while `waits.conversations.some(id => host.conversations?.busy(id))`.
- Reuse the 30 s `peerWaitingSend` line; no cap. After `settled` the loop re-runs the fast-forward from scratch; a run that wrote X then parks (MC-14666).
- Doc comments (`conversationHost.ts`, `prepare.ts` host doc, `conversationBusyHere`): "waits", plus the invariant "no busy period of a conversation awaits a commit; with no cap that would deadlock the page's saves" (N3).

S3 (B), changed-entry branch, for an id with entry present, mine readable, not busy, mine not digest-equal to base:
1. Assemble theirs from `target.source` plus `matchingUnitBytesOf(mine, base, params)`: encode mine's units as `unitBytesOf` does, and supply mine's unit i under `base[i].key` only when its digest equals `base[i].digest`; else omit it. If assembly throws (missing unit or `checkUnit` mismatch, P10), park.
2. Converge when (a) the turn-id lists are equal in order, and (b) every turn pair is equal apart from `at` and the records are equal apart from `updatedAt`. No "at least one differs" clause: identical copies converge (F1).
3. On converge, take theirs as an ordinary take (`taken`, unchanged-bytes map, Guard B base-digest entries); `host.taken` reloads the view. Otherwise park.
Equality: codec canonical form, never `JSON.stringify` key order.

## Expected files
- A: `src/ts/plugins/characterWriteCheck.ts`, `src/ts/plugins/apiV3/v3.svelte.ts`. Tests: `src/ts/plugins/tests/characterWriteCheck.test.ts`, `.../tests/pluginCharacterIdSetters.svelte.test.ts`, `src/ts/plugins/apiV3/tests/v3CharacterIdSetters.svelte.test.ts`, `.../apiV3/tests/v3IdentityFill.svelte.test.ts` (setChatToIndex rows).
- C: `src/ts/storage/store2/fastForward/conversationMerge.ts`, `prepare.ts`, `index.ts`, `conversationHost.ts` (comment), `src/ts/process/utility/utilityConversation.svelte.ts` (comment only). B: `conversationMerge.ts`.
- B/C tests: `src/ts/storage/tests/store2/conversationFastForward.test.ts`, `conversationFastForwardLoop.test.ts`, `ffFixtures.ts`; `src/ts/process/utility/tests/peerConversationDrop.svelte.test.ts` (H4/H4b/H4c only if their park flips).

## Invariants and compatibility
- I1: no stored-format change, migration or locale key; upstream `.bin` round trip untouched (MC-175/MC-223); unreadable data untouched (MC-350).
- I2 (A): for non-stub characters the check refuses exactly the plain-value shapes `normalizeCharacter` refuses and accepts every shape it accepts. For stubs it is stricter and accepts every stub `stubFromEntry` builds (P1b).
- I3 (C): while waiting nothing is applied, the acknowledged encoding is not advanced, marks are kept; a wait never coexists with takes or drops.
- I4 (B): convergence takes the peer's copy only; never a mix, never mine with base advanced. Any difference beyond `at`/`updatedAt` parks.
- I5: dirty-tracking dependencies unchanged; taken and dropped ids flow through the existing after-hooks.

## Acceptance scenarios
- SA1: setDatabase(Lite), proxy assignment of `characters`, setChar/setCharacter, setCharacterToIndex and setChatToIndex reject a P1-malformed value; DBState, the passed chat and the saved copy are unchanged.
- SA2: valid shapes (chats absent/null/[]; message absent/null/[]) and `stubFromEntry` stubs are accepted on every path.
- SA3 (limitation, R7): nested mutation via the V2 proxy is not checked.
- SC1: the peer appends to A while A is busy here: wait, apply nothing, take the peer's A after idle.
- SC2: the peer deletes or adds an id busy here: wait, then drop (with tombstone) or take.
- SC3: a run wrote A during the wait: after idle, park `conversations` (MC-14666).
- SC4: another id parks while A is busy: the park wins.
- SB1: both pages import the same scheduled pair into X: the second committer takes the first's X, no park, no further commit.
- SB2: identical both-changed copies: taken, no park.
- SB3: any content, usage or turn-list difference still parks.

## Required tests
Pre-fix base `origin/main` `26b1065e2`. All R/L rows: DESIGNED, NOT DEMONSTRATED.

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| A-R1 | SA1 chats `{}` / string | regression | `characterListProblem` returns null; expect a problem | getter-shaped char, usable id, `makeChar` |
| A-R2 | SA1 chat slot 5 / null / hole | regression | null; expect a problem | `[validChat, 5]`, `[validChat, null]`, sparse |
| A-R3 | SA1 message `{}`; message slot `"x"`, `null`, hole | regression | null; expect a problem each | chat built like `createChat` output |
| A-R4 | SA1 `singleCharacterProblem`, usable id | regression | null | A-R1..R3 fixtures |
| A-R5 | SA1 setDatabase(Lite), proxy assignment, setChar, setCharacterToIndex | regression | write lands (depends on P4); expect reject, DBState unchanged | S11 harness in pluginCharacterIdSetters / v3CharacterIdSetters |
| A-R7 | SA1 setChatToIndexImpl: `message:{}`, chat `null`, message hole | regression | chat written; expect throw, slot and passed chat unchanged | `setChatToIndexImpl` describe in v3IdentityFill |
| A-G1 | SA2 valid shapes on all paths incl. setChatToIndex | compat guard, passes pre/post | n/a | chats absent/null/[]; message absent/null/[] |
| A-G2 | I2: `normalizeCharacter` throws `CodecInputError` on A-R1..R3 fixtures, accepts A-G1 | compat guard, passes pre/post | n/a | non-stub fixtures via `codec/split.ts` |
| A-G3 | I2 stub: a `stubFromEntry` stub passes both checks | compat guard, passes pre/post | n/a | synthetic shard entry |
| C-R1 | SC1 prepare | regression | `park` `conversations`; expect `ready`, `waits.conversations=['A']`, no apply | ffFixtures busy A, `peerCommits` appendTurn |
| C-R2 | SC1 run, fake timers | regression | `parked`; expect `deferred` while busy, then applied with `taken:A` | ffFixtures `attempt` |
| C-R3 | SC2 peer delete/add of a busy id | regression | park; expect deferred, then dropped/tombstoned or taken | ffFixtures |
| C-R5 | waiting line at 30 s | regression | no line; expect `setPeerWaiting(true)` | fake timers |
| C-L3/L4 | loop L3/L4 rewritten to wait-then-merge | regression | base parks | loop harness |
| C-G1 | SC3 | compat guard, before and after (before: parks at once) | n/a | editTurn on mine during the wait |
| C-G2 | I3 during the wait | compat guard for the new path | n/a | `takeHead`/`planOver` unchanged while pending |
| C-G3 | SC4 | compat guard, passes pre/post | n/a | busy A plus both-changed B |
| C-G4 | busy id the peer left alone neither waits nor parks (G9 half) | compat guard, passes pre/post | n/a | existing G9 |
| B-R1 | SB1 one racing pair | regression | park; expect take: Q's X equals the peer's bytes, `planOver` unchanged, `taken:X` | MC-329: each page runs real `importScheduledPair` plus `addUsage`, different `now`; peer commits first |
| B-R2 | SB1 two pairs in one pass | regression | park; expect take | two successKeys |
| B-R3 | SB1 multi-chunk X, default cap; prefix units from mine | regression | park; expect take with assembled prefix | `seedChain` long X, then race |
| B-R4 | SB2 identical both-changed copies | regression | park; expect take, no park | as B-R1, one shared `now` |
| B-L1 | SB1 loop race, two pages | regression | second page parked; expect both idle, equal X, commit count unchanged after both idle (as L1) | loop harness |
| B-G1 | SB3 text differs | compat guard (park), passes pre/post | n/a | race, one text edited |
| B-G2 | SB3 usage differs | compat guard (park) | n/a | extra `addUsage` on one page |
| B-G3 | SB3 extra local turn | compat guard (park) | n/a | race plus `appendTurn` |
| B-G6 | SB3 different pairs, same length | compat guard (park) | n/a | two successKeys |
| D1 | does a converge fire a commit callback meeting the intake's `saveAndWait` mark? | diagnostic | n/a | loop harness, `getCommittedSaveMarkCount` |

## Mutants to kill
- M-A1 drop `chats` list rule -> A-R1. M-A2 drop chat-slot rule -> A-R2. M-A3 drop `message` list rule -> A-R3. M-A4 drop message-slot rule -> A-R3.
- M-A5 check only in `characterListProblem` -> A-R4/A-R5 (setChar). M-A6 refuse `chats:null` -> A-G1. M-A7 check after the id exits -> A-R1/A-R4. M-A8 iterate with `forEach` -> A-R2/A-R3 hole rows. M-A9 drop the setChatToIndex call -> A-R7.
- M-C1 `waitBlocked` ignores conversations -> C-R2. M-C2 (critical) `prepare` drops the wait, returns `ready` with conversations unchanged and the encoder advanced -> C-G2, C-R2. M-C3 busy check removed -> C-R1. M-C4 wait carries takes -> C-G2. M-C5 wait overrides another park -> C-G3.
- M-B1 ids by length only -> B-G6. M-B2 turn fields ignored -> B-G1. M-B3 record ignored -> B-G2. M-B4 keep mine, advance base -> B-R1. M-B5 unchanged bytes from the wrong index -> B-R3. M-B6 converge while busy -> C-R1 variant with a racing pair. M-B7 restore "at least one pair differs" -> B-R4.
- Run under %TEMP% scratch copies.

## Risks and trade-offs
- R1: C's gain is small until #2699 (P9): most waits end in the same park, later; an uncapped wait can hold the page's view of the peer for a long run, like the send wait (MC-15122).
- R3: B takes the peer's times; the loser's reply time becomes the winner's (MC-15121).
- R4 (S3a-2, semantic only, no shared files): (i) B: D0 T3-19/F30 "loser parks" becomes a converge. (ii) C: S3a-2's runner calls `startUtilityRun`, so its own run makes the conversation busy; its rows C-1/N-2 ("still fast-forwards and parks") become wait, then take after the run (the runner appends no turn). (iii) Advisory (Gate 1 simpler path): import `at` from shared data would make races byte-identical. Name all three to that session.
- R5: A's check runs up to four times per setDatabase; measure with the existing MEASURE `writeProblemMs` on a large synthetic library (soft bar).
- R6: B and C are unreachable from the Node UI until S4b (P5); live evidence is module-driven (CDP import of `importScheduledPair` on two Node pages).
- R7 (F3): nested proxy mutation lands unchecked with today's skip-and-report, like ids and `pluginV2`. State it in the PR body.
- R8 (N6): a park that today refuses a preparing send via `cannotSaveNow` becomes a wait, so the reply runs and the page parks afterwards. State it in the PR body.

## Finding dispositions
- F1 ADDRESSED: clause dropped (S3 step 2); B-R4, M-B7.
- F2 ADDRESSED: placement after `isCharacterEntry`, before the id exits, both functions; M-A7.
- F3 ADDRESSED: limitation named (SA3, R7, PR body); no deep proxy.
- F4 ADDRESSED: O1 in (S1, A-R7, A-G1, M-A9); derived MC note in Open items, to be written to `Agents/mc/store2b.md`.
- F5 ADDRESSED: I2 non-stub, A-G2 non-stub, A-G3 stub; A-R3 null/hole rows; index iteration, M-A8.
- F6 ADDRESSED: R4 (ii). F7 ADDRESSED: S3 step 1 digest rule; B-L1 commit-count assertion.
- N3, N6 adopted (S2 docs, R8). N1, N2, N4, N5: Open items.

## Premises
REOPENED in r2 on `26b1065e2`: P1, P1b, P3, P7, P10, P12, P13. INHERITED FROM SIZING r1: P2, P4 (DESIGNED, NOT DEMONSTRATED), P5, P6, P8, P9, P11.

## Open items
- Derived MC note (next free ID in the session's block), Kind: product ruling (derived from MC-15123, no new question): "MC-15123 also covers V3 setChatToIndex: a chat it would write is refused, with a warning and nothing written, when the chat is not a plain object, its `message` is a non-list, or a message slot is not a plain object. `patchGuards` names setChatToIndex as the way to write a chat, so the same codec rule applies there."
- N1 (Guard B entries with mine's pre-take digests on a converge): not adopted; mine's chunks need not align to `next` identities, and today's consequence is one flip of times. Recommended: follow-up issue (proposed Kind: scope cut).
- N2 (conversation oracle after apply), N4 (round-trip tolerance for a P13-malformed character): recommended follow-up issues (proposed Kind: scope cut).
- N5 (`peerWaitingSend` copy): revisit with #2699.
- O3: if D1 shows the intake holds `not-saved` after a converge on Node, hand to S3a-2; no `scheduleIntake.ts` edit here.
- Gate 2 needs executed red-before-green for A-R5, A-R7, C-R1/R2, B-R1, B-R4, B-L1.
