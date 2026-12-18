STATUS: DONE

## Summary
All Gate 2 round 1 items addressed in the four granted files (hybridMemorySend.svelte.test.ts, memoryRpIsolation.svelte.test.ts, memoryBoundary.test.ts, utilityConversation.svelte.ts). No git writes; no other files touched. `pnpm check` exit 0, 0 errors (9 pre-existing warnings; slot released). Targeted vitest (hybridMemorySend, memoryRpIsolation, memoryBoundary, memorySources, memoryRecall, hybridSend, utilityPrompt, toolRounds, subRun, tokenCap, advertisedFor patterns): 19 files, 391 tests passed.

## Findings
- S1 FIXED. `hybridMemorySend.svelte.test.ts` T-B7 gained four "window after recall" cases with `h.limit` = 100,000: (i) delete source, (ii) disable note, (iii) memory switched off, plus a positive control. A helper `armAfterRecall` uses the `h.recallImpl` seam to arm the mutation when `recallMemory` returns, so it fires on the first tokenizer call after recall (the over-window estimate). The three recall-time cases stay as extra cases (unknown window). Mutant evidence (scratch copy of the worktree under %TEMP%, deleted after; results in `fix1-mutants.txt`): the reviewer's X1 (revalidate moved to right after `recallMemory`, block rendered from the unrevalidated list) is killed by exactly window-after-recall (i), (ii) and (iii) (3 failed of 45) and by the three recall-time cases only when revalidate is also removed from the request step. Unmutated: 45/45 pass.
- E3 FIXED. New describe T-B3b: "a match only in an earlier user message recalls" (the typed message shares no token with the source) and "a match three user messages back is not part of the query". Mutant X8 (`earlier: []` in UC) killed by both (2 failed). Extra mutant: UC `.slice(-2)` changed to `.slice(-3)` SURVIVES, equivalent: `recallMemory` itself keeps only the last two earlier messages (`query.earlier.slice(-2)`), so the UC slice is redundant defence and the limit is pinned at the recall level by the second test.
- E5 FIXED. UC: `revalidate` plus `renderMemoryBlock` now sit in a try/catch inside the same synchronous step as `requestChatDataMain` (no await added); a throw logs `console.error` and the block is `''`. New test T-B13b (module spy `h.revalidateImpl` throwing): the turn settles `done`, `console.error` called, no block, and the request equals the memory-off request byte-for-byte. Mutant: catch rethrows -> killed by T-B13b only (1 failed).
- E1 FIXED (wording). `hybridMemorySend` header now says the GUARD canary assertions hold before and after while each test's positive control or `memoryScopeFor` call needs the feature; `memoryRpIsolation` header likewise; `memoryBoundary` header says "n/a before" (scanned modules absent at base).
- E2 FIXED (titles). T-B4 memory-off test is now "an assistant with memory off carries no block"; T-B6 is now "a memory-off send and a memory-on send with no hit are byte-identical; a Utility send is exactly its own request" (the assertions already matched that).
- E4 accepted as a known limitation: no code change.

## Deviations / notes
- The earlier recall-time cases (unknown window) were kept unchanged, as the brief allowed.
- No new en.ts keys, no writers, no other file edits; CRLF of the edited UC file preserved (edit tool), new test text LF as in the test files.

## Verification
- `node node_modules/vitest/vitest.mjs run hybridMemorySend memoryRpIsolation memoryBoundary memorySources memoryRecall hybridSend utilityPrompt toolRounds subRun tokenCap advertisedFor` (worktree): 19 files, 391 tests passed.
- `NODE_OPTIONS=--max-old-space-size=8192 pnpm check` under slot `fullrun-slot` (removed in finally): `COMPLETED 11643 FILES 0 ERRORS 9 WARNINGS`; output `fix1-check.txt`.
