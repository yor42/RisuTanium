[EDITORIAL]

# Gate 2 round 1: #1824 implementation (every cap trip switches the code off)

Reviewer: opus-reviewer (fresh, read-only). Worktree `C:\Projects\RisuAI\.claude\worktrees\1824`, HEAD `9414cad1c`. The uncommitted diff covers exactly the four named files: `luaTimeCap.ts` +7/-1, `scriptings.ts` +90/-?, `luaTimeCap.test.ts` +41, `scriptings.timeCap.test.ts` +363/-21. The other dirty paths are the session's own records (`Agents/Findings-2026-12-11-1824-chunk-freeze.md`, `Agents/mc/1824.md`, `Agents/stages/1824/`). `git status --short` was the same before and after my runs.

Authority: PLAN.md v2, Gate 1 r1/r2 (r2 F1..F7), MC-10731..10733. The implementer report and the mutant table were treated as claims.

Changed contracts: trigger-Lua containment (security boundary), engine lifecycle and trigger order.

## Summary
The code does what the plan says, and I found no SUBSTANTIVE defect:
- The record is written only at a cap trip, synchronously, through `onTripSync`.
- P0-P4 are where the plan puts them.
- `forgetLuaState` only runs under the mode mutex.
- The toast is posted once per code.
- The skip result equals the no-handler result.
- `luaCallsInFlight` stays balanced.
- P2-P4 leave no half-initialised engine, and no freed state is resumed.

Evidence:
- EXECUTED: all 27 new or amended reproducers fail on base. The implementer's mutants M9, M10a and M19 reproduce exactly.
- `svelte-check`: 0 errors.
- 204/204 tests pass across eight scriptings-related files.

There are two EDITORIAL findings:
- F1: two of my own mutants survive. The P3 skip's result and the P4 close are not pinned, although plan R4 relies on the P3 branch surviving the #1802 merge.
- F2: one comment overstates the invariant.

Neither blocks the merge.

## Findings

### F1 EDITORIAL: the P3 skip result and the P4 close are not pinned by any test (own mutants O1 and O2 survive)
Follow-up class: known-limitation, or a cheap fix in this PR at the session's choice. Plan sections: R4, I-5, I-8.
- **O1** deletes the `if(backedOffMidChunk){ forgetLuaState; return backedOffResult(...) }` block (`scriptings.ts:1415-1418`), so a P3 stop falls through to the trip tail (`:1421-1423`).
  - Result: 74/74 pass.
  - Why it survives: T-C3 and T-C3b run B in `output` mode, where the skip and the tail both return `res: undefined`. The tail also closes the engine, so `rig.engines[0].global.isClosed()` still holds.
  - Effect: the edit-mode P3 skip result (I-5) and the removal of the map entry (I-8) are untested.
- **O2** drops `forgetLuaState` from P4 (`:1443-1446`).
  - Result: 74/74 pass.
  - Why it survives: T-C4 never checks that B's engine (engine 0) is closed.
  - Effect: an open engine of a recorded code whose chunk completed would stay cached until that mode's next P1, an eviction or the idle release. Its script-built continuations could then trip silently once more (the I-1 (b) class).
- Production impact today is nil:
  - The only edit-mode caller, `runLuaEditTrigger`, reads `runResult.res ?? data` (`scriptings.ts:2239`), so O1 cannot be observed there.
  - O2 only matters in the rare P4 race window.
  - The source is correct as written.
- Why it is still worth noting: plan R4 says "A later #1802 fix must keep the `backedOffMidChunk` branch returning the skip". Nothing enforces that yet.
- Cheap fix (two assertions):
  - Run B in T-C3b (or T-C3) as `editDisplay` with `data: 'd'` and expect `'d'`. That kills O1.
  - Add `expect(rig.engines[0].global.isClosed()).toBe(true)` to T-C4. That kills O2: engine 0 is B's, because B is built first.
- Not demonstrated: I did not apply either fix.

### F2 EDITORIAL: the `trippedCodes` comment says "A recorded script is never run again"
- Location: `scriptings.ts:206`.
- I-1 (a)/(b) of the plan keep two exceptions:
  - a handler already called before the record keeps running its later stretches;
  - script-built continuations of an open engine of that code in another mode keep running until that mode's next call, an eviction or the idle release.
- The accurate invariant is the second half of the same sentence. Suggested wording: "No later call of a recorded script runs it: its calls return what a script without the handler returns."

## Plan conformance checks (no finding)
- **Record and write site**
  - `trippedCodes` (`scriptings.ts:209`) is written only at `:315`, inside `onTripSync`.
  - `luaTimeCap.ts:86-89` calls it straight after `tripped = true` through `callListener`. That is before the slot, `rejectSignal` and the `onTrip` microtask, whether or not a slot is armed.
  - The latch fires once, so the callback runs at most once per cap.
  - Nothing else writes the Set: grep for `trippedCodes` outside tests found 7 sites, COMPLETE.
  - No clear, no trim, no mode key.
- **Toast gate**
  - `recordedByThisTrip` is per engine (`:311-321`) and set synchronously before `onTrip` reads it.
  - An engine built before the record that trips later posts nothing (T-B11).
- **P0 (`:249`)** skips `ensureLuaFactory` only for a recorded code. The record is never cleared, so P1 still sees it. `Mutex.runExclusive` always awaits, so P1 never runs synchronously inside a Lua-to-JS frame (as Gate 1 r2 checked).
- **P1 (`:261-264`)**
  - Runs after the abort check and before `resolveEngineState`, so the skip inserts no state, refreshes no recency and evicts nothing.
  - `forgetLuaState` (`:1764-1771`) closes and deletes only `states.get(code)`, with no LRU touch.
- **P2 (`:303-306`)** runs straight after the only await (`createEngine`). The engine has no cap and ran no Lua. `closeEngineState` handles `cap` undefined (`:1797-1802`). The map entry is removed. Own mutant O3 (P2 without forget) is killed by T-C2's `isClosed` assertion.
- **P3 (`:1401-1418`)**
  - `stopped` checks `chunkCap?.tripped` first. `backedOffMidChunk` is set only when the record exists and this cap has not tripped.
  - `stopped` is evaluated only after an await, before the resume (`luaTimeCap.ts:199`). A suspended chunk therefore never resumes after the record, and `finally` removes the stack index on the still-open engine before the close.
  - The rethrow condition `!tripped && !backedOffMidChunk` behaves as base did for every other error. The thread-closed stop keeps the base rethrow.
  - The race in `settleLuaCall` has handled B's rejection, so no unhandled rejection: T-C3 asserts `unhandled` is empty and `closedCalls` is 0.
- **P4 (`:1443-1446`)**
  - Sits after the post-chunk abort check. Nothing awaits between it and `armRun` or the handler call: `timedLuaCall` invokes its callback synchronously (`:1864-1866`).
  - On a cached engine it is redundant with P1. That is why the implementer's M6a killed only T-B7 and not T-B6, a plausible deviation from the plan's expected killer list.
- **Skip result (`:1781-1791`)**
  - Edit modes return the local defaulted `data` (`:236`); other modes return `undefined`; `stopSending` is false.
  - `chat` with an origin equals the base's `currentChatFor(state) ?? state.chat` with `state.subject = createRunSubject(origin)`.
  - Under MEASURE, `measureSink.outcome = 'skip'` matches the no-listener branch (`:1515-1519`).
  - `isEditMode` matches the four edit cases in the switch.
- **Counter**: every skip returns inside the outer `try`, so `noteLuaCallExit` runs. Without a factory no timer starts (`:1661`).
- **Beyond the plan**: `isEditMode` is a new private helper (needed). There are no other behaviour changes, no new strings and no persisted change. The S:255 stray close is kept (`:266-269`).
- **Gate 1 r2 corrections**
  - F1: T-C3b uses the top-level `coroutine.yield(__rigGate()) or __rigGateValue()` one-hop wake, and M10a is killed by T-C3b. I re-ran it: see the table below.
  - F3: M6a is killed by T-B7.
  - F4: the T-3 and T-10 titles were renamed.
  - F5: U-14 does not pin the order of sync and slot, arms the slot on the same cap, and U-14b covers the unarmed trip.
  - F2, F6 and F7 concern plan or PR-body wording, not code.
- **Test quality**
  - The four amended tests (T-3, T-10, T-14, T-15) changed honestly. Each old assertion of the reversed behaviour (rebuild, second toast, BOB gets `'ok'`) is replaced by the new behaviour. T-10 keeps the builder-naming check by using an edited text (`${code} v2`) for Bob.
  - Comments state invariants. No repository line numbers appear in comments.
  - All four files are pure CRLF in the working tree; the index is LF (`i/lf w/crlf`), the same as the other files.
- **T-11 on base**: it fails only by cascade from the failing T-10's leaked stray toast, as the implementer reported. It passes with the fix and is not counted as a reproducer.

## Evidence (EXECUTED unless marked)

| what | command | result |
|---|---|---|
| targeted tests, worktree as is | `node C:\Projects\RisuAI\node_modules\vitest\vitest.mjs run src/ts/process/luaTimeCap.test.ts src/ts/process/scriptings.timeCap.test.ts src/ts/process/scriptings.engineCache.test.ts src/ts/process/tests/scriptings.chatReaders.test.ts src/ts/process/scriptings.accessIds.test.ts src/ts/process/scriptings.untrustedFetch.test.ts src/ts/process/tests/scriptings.luaMeasure.test.ts src/ts/process/tests/scriptings.luaMemory.test.ts`, run from the worktree | exit 0. Test files 8 passed (8). Tests 204 passed (204). Log `run8.log` |
| first run (wrong chatReaders path, so 3 files) | same command, 4 paths, `chatReaders` given under `src/ts/process/` | exit 0. 3 files, 97 tests passed. Log `run4.log`. Superseded by the row above |
| two changed test files alone, scratch head copy | `mut.cjs NONE` | 74/74 pass |
| base red | scratch copy of the worktree `src` with `scriptings.ts` and `luaTimeCap.ts` replaced by `git show 9414cad1c:` blobs; run the two changed test files with `--reporter=json` | 27 failed, 47 passed of 74 (`base.json`, `base.log`). Failing: U-14, U-14b, T-3, T-10, T-11 (cascade), T-14, T-15, T-B1, T-B2 x4 edit rows + undefined-data row, T-B3, T-B5, T-B6, T-B7, T-B8, T-B10, T-B11, T-B12, T-B13, T-C1, T-C2, T-C3, T-C3b, T-C4. Each fails on the intended defect (rebuild, second toast, cached handler runs, B resumes and trips at about 100k parser calls); none is an import or setup failure. Passing on base, as labelled guards: T-B2 non-edit rows, T-B4, T-B9 |
| mutant re-runs (implementer's recipes) | `node %TEMP%\risu-1824\gate2r1\mut.cjs` (exact-string edits on head copies in scratch; two test files) | M10a: T-C3b fails (100,316 parser calls vs < 75,000). M19: T-C4 fails (`'ok'` vs undefined). M9: T-C3 and T-C3b fail (about 100,3xx calls). All match the implementer's table |
| own mutants | same runner | O1 (P3 falls through to the trip tail): **survives** 74/74. O2 (P4 without `forgetLuaState`): **survives** 74/74. O3 (P2 without `forgetLuaState`): killed by T-C2 (`isClosed` false). O4 (`onTripSync` moved after `rejectSignal` and the `onTrip` enqueue, still synchronous in the hook): survives. O4 is equivalent: the call still comes before any microtask runs, and the plan lists the in-hook order as equivalent |
| type check | `svelte-check --tsconfig ./tsconfig.json --output machine` with `NODE_OPTIONS=--max-old-space-size=8192`, worktree, binary from the main checkout's `node_modules` | exit 0. `COMPLETED 11299 FILES 0 ERRORS 9 WARNINGS`. No warning in `scriptings*` or `luaTimeCap*` (`check.log`) |
| mutant table plausibility (reasoned) | `Agents/stages/1824/gates/mutants.md`, `mut/runmut.cjs` | Recipes match the plan's intent. Deviations from the expected killers are explained by source: M6a has P4 redundancy; under M10b the T-B11 stray finds the record already written by the handler-trip branch and stays silent. "Failing count" exceeds the names listed because `test.each` rows are collapsed. Plausible |
| line endings | byte count of CR LF against LF; `git ls-files --eol` | `scriptings.ts` 2381/0, `luaTimeCap.ts` 210/0, `scriptings.timeCap.test.ts` 794/0, `luaTimeCap.test.ts` 395/0. `i/lf w/crlf` |

Snapshot: worktree at `9414cad1c` plus the uncommitted diff above (the same snapshot for every run; the scratch head copies were taken from it). Node v24.19.0, vitest 4.1.12, wasmoon from `C:\Projects\RisuAI\node_modules`, Windows 11. The tests use real wasmoon with a mocked clock and parser. They do not prove native or device behaviour (the DV-1824 rows are pending).

## Rebuttals from the previous round
None. This is the first Gate 2 round.

## Open items
- The session decides F1 (two assertions or a known-limitation line) and F2 (comment wording). Neither needs a Gate 2 restart; a targeted check of the edited lines is enough.
- The DV-1824-1..12 device rows and the DV-12 fixture are not built yet (the implementer's report lists them under Omissions).
- PR body: the plan's R1 additions from Gate 1 r2 F7 (an OS freeze inside one stretch now costs the app run; a text reverted to a tripped version is skipped silently).

## Artifacts (outside the repository)
- `C:\Users\yor42\AppData\Local\Temp\risu-1824\gate2r1\result.md` (this file)
- `...\gate2r1\wt\` (scratch copy: `src`, `public`, `patches` and the config files, plus a `node_modules` junction to the main checkout; its two source files are restored to the head copies)
- `...\gate2r1\base\` and `...\gate2r1\head\` (`scriptings.ts`, `luaTimeCap.ts`)
- `...\gate2r1\mut.cjs`, `mut.log`, `mut-summary.json`, `json-NONE|M10a|M19|M9|O1|O2|O3|O4.json`
- `...\gate2r1\base.json`, `base.log`, `run4.log`, `run8.log`, `check.log`

No repository file was written. I made no git index or ref writes; I used only `git show`, `git diff`, `git status` and `git ls-files`.
