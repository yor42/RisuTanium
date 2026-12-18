STATUS: DONE

## Summary
B1b (#2267) implemented in C:\Projects\RisuAI\.claude\worktrees\b1b (base b832fc921). No git writes. `pnpm check`: 0 errors (9 warnings, all pre-existing in unrelated files). Targeted runs: `src/ts/process/utility` plus `src/ts/storage` = 751 files passed, 1 skipped, 17708 tests passed (a wider directory run than required). Mutants MB1..MB28 all killed (MB3, MB7, MB25, MB22 by different tests than the plan names; see table).

## Files changed (all under the worktree, `src/ts/process/utility/`)
- `conversations/conversationModel.ts` (CRLF kept; +14): `MARKER_ERA_KEY`, `readMarkerEra` after `readFileContextMark`.
- `memory/memorySources.ts` (new, LF): `MemoryScope`, `memorySourceTurns`, `turnIsStillSource`.
- `memory/memoryRecall.ts` (new, LF): `recallMemory`, `revalidate`, `renderMemoryBlock`, limits (1,024 / 384), `RecalledItem`.
- `utilityPrompt.ts` (CRLF kept): optional `memory = ''` after `checklist`, blank adds nothing, non-blank after the checklist before the turns; `assembleCompactionPrompt` untouched.
- `utilityConversation.svelte.ts` (CRLF kept; +61/-3): imports; exported `memoryScopeFor`; `GoSend.memoryScope` computed once in `prepareSend`; in `runSendWith`: `memoryVaries`, `assemble(memoryBlock = '')`, `sizeWithoutMemory`, recall try/catch after the compaction block, over-window drop, and `revalidate` + `renderMemoryBlock` in the same synchronous step as `requestChatDataMain`.
- Tests (new): `tests/memorySources.svelte.test.ts`, `memoryRecall.test.ts`, `hybridMemorySend.svelte.test.ts`, `memoryRpIsolation.svelte.test.ts`, `memoryBoundary.test.ts`, `advertisedForMemory.test.ts`. Extended: `tests/utilityPrompt.test.ts`.

## Pre-existing edits preserved
The worktree was clean at start (git status empty). Only the files above are touched. Line endings of the three existing source files and `utilityPrompt.test.ts` preserved (git diff shows only the intended hunks).

## Amendment checklist
1. Files outside the scope list edited: none. `hybridSend.svelte.test.ts` was NOT edited; T-B6 lives in `hybridMemorySend.svelte.test.ts` (the existing T3 key regex in `hybridSend` still passes).
2. UC edits stayed out of the SR-1 regions (`maxRounds`, `registerDelegateSink`, `askInRun`, cap text): yes. UC hunks are: imports; `GoSend` field; `memoryScopeFor` after the `Prepared` type; one line in `prepareSend` (`memoryScope`) plus the `go` object field; `memoryVaries` beside `hookVaries`; `applyUsage` condition; `assemble` signature and `sizeWithoutMemory`; the recall block before `sentThrough`; the revalidate step before `requestChatDataMain`. `advertisedFor.ts`, `advertisedFor.test.ts`, `bootstrap.ts` untouched.
3. Memory writer or en.ts key added: no. B1b reads only (`readMemory`, `assistantAcceptsWork`, `findAssistant`); no writer called by production code. No user-facing string.
4. Runtime import closure of the two new modules (direct runtime imports; type-only erased):
   - `memorySources.ts`: `stores.svelte`, `process/memory/chroMemory/records`, `assistants/memoryModel`, `conversations/conversationModel`, `conversations/memoryEligibility`, `conversations/conversationStore`.
   - `memoryRecall.ts`: `stores.svelte`, `chroMemory/chatIndex`, `chroMemory/records`, `assistants/assistantModel`, `assistants/memoryModel`, `./memorySources`.
   - chroMemory modules reached transitively: exactly `chatIndex`, `dense`, `lexical`, `records`, `units` (asserted by `memoryBoundary.test.ts`; `dense` is reached through `chatIndex`'s constant import, its other imports are type-only). No `defaultAssistant`, `shadow`, `memoryEngine`, `vectorPersist` (runtime), `traceStore`, `settings`, `lore*`, `db.characters`. `lexical`/`units` are reached via `chatIndex`, not imported directly.
5. Tests (all pass; run: `node node_modules/vitest/vitest.mjs run <files>` in the worktree):
   - T-B1 `tests/memorySources.svelte.test.ts` NEW-UNIT, 28 tests.
   - T-B2 `tests/memoryRecall.test.ts` NEW-UNIT, 16 tests.
   - T-B3 `tests/hybridMemorySend.svelte.test.ts` "T-B3" REPRO, 2 tests. Red evidence: scratch copy with the recall call disabled (`if (memoryScope !== null && ...)` -> `if (false)`): both tests fail by assertion (`AssertionError: expected undefined to be defined`, the block is missing from `formated`), not by import.
   - T-B4, T-B5, T-B7, T-B8, T-B13 same file, GUARD (with positive controls: every T-B4/T-B5 case first shows the control fixture carries the block). T-B7 window cases (i)(ii)(iii) use the tokenizer mock hook that fires on the first text holding the canary.
   - T-B6 same file (deviation: not in `hybridSend.svelte.test.ts`), GUARD: Utility, memory-off and no-hit sends byte-identical, no `memory` key.
   - T-B9 `tests/utilityPrompt.test.ts` (extended), GUARD blank / NEW-UNIT placement.
   - T-B10 `tests/memoryRpIsolation.svelte.test.ts`, GUARD.
   - T-B11 `tests/memoryBoundary.test.ts`, GUARD (structural): allowed imports, no defaultAssistant/RP names, reached chroMemory set, importers limited to `process/utility/`, closure of `memoryLifecycle.ts` holds neither `assistantLifecycle` nor UC.
   - T-B12 `tests/advertisedForMemory.test.ts` (new sibling), GUARD with positive control.
6. Mutants (scratch copy of `src` under %TEMP%, text substitution, repository files never edited; script `runmut.ps1`, results `mutants.txt`). All run against the 7 test files above.
   - MB1 killed: memorySources, hybridMemorySend (T-B1, T-B4).
   - MB2 killed: memorySources, hybridMemorySend.
   - MB3 killed: hybridMemorySend (T-B4 default-assistant case). Not T-B11: the mutant lives in UC, outside the memory modules that T-B11 scans.
   - MB4 killed: memorySources, hybridMemorySend. MB5 killed: same.
   - MB6 killed: memorySources, hybridMemorySend.
   - MB7 killed: hybridMemorySend (the `memoryScopeFor` unit case in T-B4); T-B6 cannot see it because Utility sends always carry `assistantId === null`.
   - MB8 killed: utilityPrompt (T-B9) and hybridMemorySend.
   - MB9 killed: hybridMemorySend (T-B8 lastPrompt test).
   - MB10 killed: hybridMemorySend (T-B8 "fits" test, warm conversation with a compaction target).
   - MB11 killed: hybridMemorySend (T-B8 "dropped" test).
   - MB12 killed: hybridMemorySend (T-B8 summary-request test). Mutant: the previous send's block leaks into the summary request. First run SURVIVED because the earlier sends carried no block; the test was strengthened (earlier sends now hit memory) and re-run: killed.
   - MB13 killed: memorySources (Continue test), memoryRecall, hybridMemorySend.
   - MB14 killed: memoryRecall, hybridMemorySend ("a turn added to a source chat is found by the next send").
   - MB15a killed: hybridMemorySend (window (i), (ii), (iii)).
   - MB15b killed: memoryRecall, hybridMemorySend.
   - MB16 killed: memorySources (plus others).
   - MB17 killed: memorySources (workspace, Utility, read-only cases).
   - MB18 killed: hybridMemorySend (T-B4 `memoryScopeFor` unit case; the request itself is also protected by `revalidate`'s live flag check).
   - MB19 killed: memoryRecall. MB20 killed: memoryRecall. MB21 killed: memoryRecall.
   - MB22 killed: memoryBoundary (T-B11 RP-name scan) and hybridMemorySend. NOT killed by T-B10: `revalidate` drops the injected RP items (their note id does not exist), so the request never carries them. T-B11 is the kill.
   - MB23 killed: hybridMemorySend (T-B6 key check).
   - MB24 killed: memorySources (inert cases). MB25 killed: hybridMemorySend (`memoryScopeFor` unit case; the extra `workspaceId === null` guard in `runSendWith` keeps the request itself safe, so the request-level workspace test alone would not catch it).
   - MB26 killed: memoryRecall, hybridMemorySend. MB27 killed: hybridMemorySend (T-B13). MB28 killed: memoryRecall, hybridMemorySend (window (iii)).
7. `pnpm check` (NODE_OPTIONS=--max-old-space-size=8192, slot A `fullrun-slot` taken with owner.txt and released after the run, free RAM 23.3 GB): exit 0, `COMPLETED 11627 FILES 0 ERRORS 9 WARNINGS 6 FILES_WITH_PROBLEMS` (warnings are pre-existing: svelte `state_referenced_locally` in harness test components, tsconfig overwrite notices).
8. Deviations from the plan:
   - T-B6 is in `hybridMemorySend.svelte.test.ts`, not `hybridSend.svelte.test.ts`, to avoid touching a shared harness file; the existing T3 key regex there still guards.
   - T-B12 is a sibling file (`advertisedForMemory.test.ts`) per the brief, not an edit of `advertisedFor.test.ts`.
   - `runSendWith` also requires the live `workspaceId === null` before recalling (second line of defence beside `memoryScopeFor`), so a workspace entered between prepare and run never gets a block.
   - Items are one index unit each (a long note or turn can yield several units, each its own item); `rawHash` on an item is the hash of the whole stored text, which `revalidate` compares.
   - Absent container (no `utilityMemory` at all) is treated as usable for turn sources with an absent choice (era-known chats only); only an inert container gives nothing, as the plan says.
   - `countTokens` passed to the recall is `estimatePrompt([{system, text}])`, which adds the per-message overhead of 4 and returns 0 if the tokenizer fails (caps then do not bind; the over-window check also sees 0).
   - Test fixture note: the asking chat is itself a saved bound Hybrid chat, so `hybridMemorySend` deletes it after each ask to keep later asks from recalling it (legitimate runtime behaviour, noted for the reviewer).

## Verification commands
- Per-file: `node node_modules/vitest/vitest.mjs run <file>` from the worktree for each new/changed test.
- Broad: `node node_modules/vitest/vitest.mjs run src/ts/process/utility src/ts/storage` -> 751 passed, 1 skipped, 17708 tests passed (275 s). Full `pnpm test` was never run.
- `pnpm check` as in item 7; output in `C:\Users\yor42\AppData\Local\Temp\risu-b715\b1b\check.txt`.
- Mutant results: `C:\Users\yor42\AppData\Local\Temp\risu-b715\b1b\mutants.txt` (script `runmut.ps1`); the scratch copy was removed and the worktree `node_modules` junction verified intact.

## Omissions / assumptions
- No device or Note 9 recall bench (F7); the per-send index build cost is unmeasured.
- Korean ranking is covered by one lexical test only.
- Assumed the first hook denial (worktree not recognised) was resolved by the coordinator grant; all edits after the grant succeeded.

## Amendment requests
None.
