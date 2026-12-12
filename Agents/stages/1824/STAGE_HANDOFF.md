# #1824 stage handoff: chunk-trip back-off (sizing, plan, implementation, device rows), 2026-12-12

## What this stage was
Phase 1 sized and attributed the ~60 s send freeze under D-2 CHUNK/CHUNK_SIBLING on a Note 9 (`Agents/Findings-2026-12-11-1824-chunk-freeze.md`); lane A then ruled to change MC-10444, so the same PR implements the back-off (Tier 2, critical contract: trigger-Lua containment and engine lifecycle). The PR closes #1824.

## Completed
- Branch `claude/1824` from origin/main `9414cad1c`. Production: `src/ts/process/luaTimeCap.ts` (optional `onTripSync` fired in the hook at the trip), `src/ts/process/scriptings.ts` (module `trippedCodes` set of exact code text; P0 no factory build, P1 skip under the mode mutex with close-and-forget of the mode's cached state, P2 after `createEngine`, P3 in the chunk's `stopped`, P4 between chunk and handler; skipped call returns the no-handler result; toast only from the trip that adds the code). Tests: `luaTimeCap.test.ts` (U-14, U-14b), `scriptings.timeCap.test.ts` (T-3, T-10, T-14, T-15 amended; T-B1..T-B13, T-C1..T-C4, T-C3b new). Records: `Agents/mc/1824.md` (MC-10730..10733), `Agents/stages/1824/**`.

## Architectural decisions
- Any cap trip (chunk, handler, edit listener, stray) records the exact code text for the app run (MC-10731, MC-10733); one existing toast per code (MC-10732); no cap on the record (OQ-1, default); text edit or relaunch retries once.
- The record is written synchronously inside the count hook (`onTripSync`), not in a slot or the catch, so a sibling wake queued in the tripping stretch already sees it (T-C3b, one-hop `coroutine.yield` wake).
- A skipped call keeps its mode-mutex turn; the hook closes nothing (#1718 I-13).

## Gates
| Step | Role | Result |
|---|---|---|
| Plan v1 | designer (Opus) | PLAN READY |
| Gate 1 r1 | opus-reviewer | `[REJECT]` F1: edit-listener runaways keep the per-call fan-out; maintainer widened scope (MC-10733) |
| Plan v2 | designer (Opus) | PLAN READY |
| Gate 1 r2 | fresh opus-reviewer | `[EDITORIAL]` (T-C3b needed a one-hop wake; mutant killer lists) |
| Implementation | sonnet-coder | green, base-red 27 of 74 |
| Mutants | test-warrior, scratch | 25 of 25 runs killed |
| Gate 2 r1 | fresh opus-reviewer | `[EDITORIAL]`: F2 comment fixed; F1 own mutants O1 (P3 skip falls to trip tail) and O2 (P4 without close) survive, accepted as a known limitation (no production observer: `runLuaEditTrigger` reads `res ?? data`) |
Reject streak: one substantive reject, then editorial rounds.

## Test and device results
Targeted vitest (timeCap, luaTimeCap, engineCache, chatReaders): 176 tests pass; Gate 2 re-ran 204/204 and svelte-check 0 errors. Full CI on the PR. Device (Note 9 phone 2, MEASURE build of `3b49b05fb`): see the findings "After the fix" table: a CHUNK send fell from 80.7 s to 0.35 s of long tasks, opening the chat from 25 s to 5.1 s, launching into it from 35 s to 5.2 s; correctness held.

## Known limits
- Gate 2 O1/O2 (edit-mode P3 skip result and P4 close not pinned by a test).
- A legitimate chunk that trips once (throttled phone) stays off for the app run (MC-10731); the toast tells the user once. Memory of the record grows only with distinct tripped texts (edit-and-retry loop on a large script).
- A handler already running when the record is written keeps its later stretches (I-1 (a)).
- #1802 (non-trip chunk error leaves a half-initialised engine) is untouched.
- D-2 SYNC/ASYNC "second send stops again" no longer holds (MC-10733): the second send is clean.

## Next stage
None for #1824. Read this file, PLAN.md and the findings, not the session transcript.
