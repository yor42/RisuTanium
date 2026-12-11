[APPROVE]

# #1718 Gate 2 round 1: 5 s trigger-Lua cap (app-owned count hook, app-owned chunk loop)

## Summary
- **Snapshot reviewed.** Worktree `C:/Projects/RisuAI/.claude/worktrees/1718`, HEAD 7e0535e2352c20e30f0c851682849f60023b5191, with uncommitted changes.
  - `git -C <wt> diff -- src` hashes to 126DF3C2...21DD3. That is byte-identical to the supplied `impl.diff`, both before my work and after it.
  - Files changed: `src/ts/process/luaTimeCap.ts` (new), `luaTimeCap.test.ts` (new), `scriptings.timeCap.test.ts` (new), `scriptings.ts`, `en.ts` and the 7 locales.
  - No non-test file outside the plan's list changed.
- **Changed contract.** Trigger-Lua containment, a security boundary. The diff implements plan-v4's mechanism and invariants I-1..I-13, and Gate 1 r3 amendments A-1..A-3 are met in code and tests. A-4..A-6 are PR-text items; the implementer's "PR text owed" list carries them.
- **Tests.**
  - Every scenario I checked is covered by a test that fails on the intended defect.
  - On the base `scriptings.ts`, the 20 regression reproducers fail by assertion. T-17b is the exception: it fails by a 30 s hang, which is the defect itself. T-6 and T-7 pass, as compatibility guards should.
  - All 12 of my own mutants were killed, including every key mutant the brief named.
  - Targeted suites: 18 files, 314 tests, all green. `localeParity` passes now that the 7 locales are in.
  - svelte-check: 0 errors.
- No SUBSTANTIVE finding. Four EDITORIAL or process items follow; none blocks.
- Device rows D-1 and D-2 (Note 9) are still owed to a lane A batch and were not run here; per the brief they are not a reject reason.

## Findings

### 1. EDITORIAL: the implementer report's STATUS line is stale
- Follow-up class: known-limitation (hand-back and PR wording only).
- `impl1-report.md` line 1 and Summary say `localeParity` is red until the translator adds 7 locales.
- The diff now carries all 7 locales, and `src/lang/localeParity.test.ts` passed in my run (see Evidence, R1).
- Do not copy the "red" claim into the PR body or the stage handoff.

### 2. EDITORIAL: new dereference of `char` at engine build
- Follow-up class: known-limitation (unreachable today); an optional one-token hardening.
- The new line is `const builderName = char.type === 'simple' ? '' : char.name` (the engine-build branch of `runScripted`).
  - `char` is `arg.char ?? getCurrentCharacter()`.
  - `getCharacterByIndex` can return `undefined` when nothing is selected (`database.svelte.ts`, `getCharacterByIndex`).
- The base did not dereference `char` at build. If `char` were undefined, the build would now throw after `ScriptingEngineState.code = code`. The state would then keep its `code` with no APIs (the L-1 class).
- It is unreachable from production callers today:
  - `triggers.ts` `triggerlua` passes `char`;
  - `runLuaEditTrigger` and `runLuaInteractionTrigger` pass `char` and already dereference `char.type` themselves;
  - tests pass `{}`, which gives the unnamed notice.
- The declared type excludes `undefined`. `char?.type` / `char?.name` would remove the edge at no cost; it is the owner's choice.

### 3. EDITORIAL (process): intent-to-add index entries in the worktree
- The three new files show as `A` in `git status`. `git ls-files -s` gives the empty blob `e69de29...` (`git add -N`), so someone wrote to the worktree index, presumably to make `git diff -- src` include the new files.
- It is harmless for the review. The committer must stage the real contents of those three paths (named-path staging) and not rely on the existing entries.

### 4. EDITORIAL: T-16/T-16b prove the write gate only through mutants
- On the base, T-16/T-16b fail at the first assertion (`res === 'finished'`), before the `late` write assertion runs.
- That the post-latch write is refused is therefore shown by mutant evidence, not by the base run:
  - my G08 (listener is a no-op, so no revoke at the latch) is killed by T-16 and T-16b;
  - the implementer's M13, M14 and M34 make the same point.
- This is adequate. The PR text should not call T-16 a base reproducer of the write itself.

## Gate 1 r3 amendment checklist (implementer table vs diff)
| item | claim | checked against the diff | ruling |
|---|---|---|---|
| A-1 Lua-only same-drain twin | U-12b | `luaTimeCap.test.ts` U-12b: `Promise.resolve(1):next(RW)` sibling, `p:await()`, `marker('after')`; asserts tripped, stop, `marks []` | MET |
| A-2 counters before the delegate, no trap text | both wrappers | `recordClosedCalls` (unit) and `RecordingLuaFactory` (app) increment before `resume(...)`/`remove(...)`; T-17/T-17b/U-13 assert counters and outcome, never a trap text | MET |
| A-3 conditional disarm; run fields named; T-10 unhandled | U-10, comment, T-10 | `armRun`'s disarm checks `slot === listener`; the `closeEngineState` comment names `stopSending, chat, subject, char, setVar, getVar` and the body clears only `engine, code, editListeners, cap`; T-10 ends with `expect(unhandled).toEqual([])` | MET |
| A-4/A-5/A-6 | PR text | listed in `impl1-report.md` "PR text owed" | MET (PR text still to be written) |

## Implementer deviations: rulings
- **`vi.spyOn(performance, 'now')` instead of fake timers.** Accepted. It is the same per-call lookup seam, and fractional steps are needed.
- **U-4b added.** Accepted. It kills the "no sticky count-1" mutant, which T-4 and U-4 cannot see because `settleLuaCall` also reports the trip. I did not re-run M08 myself.
- **`onTrip` posted with `queueMicrotask` plus try/catch, not `detach`.** Accepted.
  - `alertToast` is synchronous (`alert.ts` `alertToast`) and dedupes identical visible info toasts, which meets MC-10445's "not stacked".
  - `callListener` catches a synchronous throw, so no rejection can arise.
  - It keeps `luaTimeCap.ts` importing wasmoon only.
- **`settleLuaCall(cap | undefined)`.** Accepted. In S every Lua call site has a cap.
- **The T-10 600 ms tail wait.** Accepted. It is test hygiene for the shared mocks.
- **"`simple` run reads a missing name" is equivalent.** Agreed. For a `simple` character `builderName` is `''`, and `luaTriggerStopped` treats any falsy name as unnamed, so the text is identical either way.
- **Process note on a stale-buffer re-apply.** No effect: the final diff is what I reviewed and tested.

## Failure-scenario walk (source and execution)

### (a) A legitimate heavy script killed
- **Await time counted.**
  - The epoch bump is queued at each stretch's first firing (`installLuaTimeCap` hook).
  - The chunk loop and the `async()` steps resume only from later microtasks or tasks, so stretches split across awaits.
  - Execution: U-6 and T-6 pass (3000 ms, a 600 s await gap, then 3000 ms: no trip). Mutant G02 is killed by U-6, T-6 and T-7.
- **Stray trips.**
  - `stamp` and `start` belong to each cap. The module-level `epoch` is shared, but every assignment `stamp = epoch` queues its own bump. So `stamp === epoch` only inside the same contiguous main-thread block, and sharing the epoch cannot merge stretches across engines or tasks (reasoned).
- **Too-low budget.** `LUA_CALL_BUDGET_MS = 5000`. T-8: 48k calls (4.8 s) pass and 52k calls (5.2 s) trip.
- **Accepted remainders.** Microtask-only loops (MC-10448), time spent in a long synchronous JS API call counting toward the stretch, and frozen-process time (F5).

### (b) A runaway not stopped
| runaway | tests |
|---|---|
| sync handler | T-1, U-1 |
| resumed `async()` step | T-2, U-2 |
| pcall loop | T-4, U-4/U-4b |
| top-level chunk | T-3, U-3 |
| script-built promise callback | T-5 |
| second in-flight branch | T-16, T-16b |
| sibling runaway during a chunk await | T-17, T-17b |

All were re-run green on the snapshot, and each fails on the base.

### (b) A runaway stopped badly
- **Mode mutex hang.**
  - Every handler and chunk call is raced with `tripSignal`.
  - The trip branch and the chunk catch never await the suspended Lua.
  - G06 (no race) hangs T-5 and T-17b for 30 s.
- **App-caused unhandled rejection.**
  - `tripSignal` is pre-handled.
  - `Promise.race` subscribes to the pending call or loop at once.
  - wasmoon's `awaitPromise` never rejects (`dist/index.js` 859-865).
  - The unit and app tests assert `unhandled` is empty: U-1, U-2, U-13, T-1, T-2, T-10, T-16, T-16b, T-17.
- **Wasm abort.**
  - The hook raises only on its own `L` and never on the main state.
  - G04 (raise on the main state) and G05 (main-state skip removed) are both killed; G05 is caught by U-8.
- **Closed-state touch.** `runLuaChunk` checks `thread.isClosed()` (wasmoon 1.16.0 `dist/index.js` 342-345, with a parent check) and `stopped()` before every later resume, and skips `global.remove` on a closed global. `jsFunc` is gated by `callbackContext.isClosed()` (`dist/index.js` 737). Mutants: G09 (plan-v3 shape, `doString` plus immediate close) is killed by T-17's counter; the implementer's M17 and M19 are killed by U-13 and T-17.
- **Swallowed trip treated as success.** `settleLuaCall` rejects whenever the cap is tripped at settle; mutant G07 is killed by T-15. The chunk branch tests `chunkCap.tripped`, not the error; mutant G11 is killed by T-3, T-15c, T-17 and T-17b.
- **Writes, LLM calls or dialogs after the stop.**
  - `armRun(revokeAccess)` runs synchronously inside the hook.
  - Every side-effect API I spot-checked is id-gated: `setChatVar`, `alert*`, `sleep`, `reloadDisplay`, `setDescription`, `LLMMain`, `simpleLLM`, `request`, `generateImage`.
  - Mutant G08 is killed by T-16 and T-16b.
- **No close while a wasm frame is live (I-13).**
  - The discard runs only in `runScripted` continuations after an `await` (the handler trip branch and the chunk catch), at run entry, or under the mode mutex (LRU eviction, MEASURE `release`).
  - The hook itself never closes anything.
- **Hook pointer lifetime.**
  - `closeEngineState` calls `global.close()`, then `cap.dispose()` once.
  - Every `global.close()` in S now goes through `closeEngineState` (grep: the run-entry discard, the rebuild, the chunk catch, the handler trip, MEASURE `release`, LRU eviction).

## Comments, types, style, copy
- **Comments** state invariants and consequences. There are no repository line numbers and no investigation history. One comment in `luaTimeCap.ts` names the wasmoon use-after-free that `runLuaChunk` prevents; that is a consequence, which is acceptable.
- **No `any`** in the new files. `unknown` appears only at test boundaries and is narrowed (grep).
- **Line endings.** CRLF is preserved: CR equals LF in `luaTimeCap.ts` (205), `luaTimeCap.test.ts` (354), `scriptings.timeCap.test.ts` (463), `scriptings.ts` (2211), `en.ts`, `ko.ts` and `de.ts`. Each locale diff is a single added line.
- **ui-copy review** (`en.ts` `luaTriggerStopped`: named "{name}'s trigger script was stopped because it ran too long.", unnamed "The trigger script was stopped because it ran too long."):
  - Q1: it states an outcome with no implementation detail, at the routine-error risk level, which is the rule's proportionality.
  - Q2: it is a new key in the function form (`(name: string) =>`), the same pattern as existing function keys; the 7 locales share the signature and `localeParity` passes.
  - Q3: nothing is lost: the action carries on per MC-10441, and no remedy exists beyond MC-10444's retry.
  - Q4: the call site is a toast through `alertToast`, as an info toast.
  - Q5: no added caveat or friendliness.
  - Q6: American English; "trigger script" is the app's own term.
  - Q7: no old text exists to pin.
  - Q8: a plain-text toast, with no markdown or CBS.
  - Each locale uses its own existing `triggerScript` label: de "Auslösungsskript", es "Script de Activación", vi "Tập lệnh kích hoạt", ja "トリガースクリプト", ko "트리거 스크립트", zh-Hant "Trigger 腳本", cn "触发器". Korean wording is the maintainer's (MC-058) and was not judged.

## Previous-round rebuttals
None. This is Gate 2 round 1.

## Evidence
Execution and reasoning are kept apart below. Runtime: node on Windows 11, vitest 4.1.12, wasmoon 1.16.0 (`C:/Projects/RisuAI/node_modules/wasmoon/package.json`). The worktree's `node_modules` is a junction to the main checkout's. All commands ran from the worktree, with no pnpm.

| id | command | result |
|---|---|---|
| R1 | `node node_modules/vitest/vitest.mjs run` with `luaTimeCap`, `scriptings.timeCap`, `scriptings.accessIds`, `scriptings.engineCache`, `scriptings.test`, `scriptings.untrustedFetch`, `tests/scriptings.chatReaders`, `tests/scriptings.luaMeasure`, `tests/scriptings.luaMemory`, `tests/scriptingsSetFullChat`, `tests/scriptRunAbandon`, `tests/triggers.luaEngineCache.svelte`, `lang/localeParity`, `tests/botPatternsLua`, `tests/requestOriginLua.svelte`, `tests/luaInlayReads.svelte`, `triggerOriginWrites.svelte` | 17 files and 305 tests passed. My argument for `scriptFolderScan` had a wrong path, so it matched nothing; it was re-run as R2 |
| R2 | `... vitest.mjs run src/ts/process/mcp/script/tests/scriptFolderScan.test.ts` | 1 file and 9 tests passed |
| R3 | `node node_modules/svelte-check/bin/svelte-check --tsconfig ./tsconfig.json --output machine` (NODE_OPTIONS 8 GB) | `COMPLETED 11221 FILES 0 ERRORS 5 WARNINGS 3 FILES_WITH_PROBLEMS`. The warnings are in two `*.harness.test.svelte` files and `tsconfig.json`, none in the changed files |
| R4 (red-before-green) | `g2-base.ps1`: base `scriptings.ts` from `git show HEAD:` written over the file, `scriptings.timeCap.test.ts` run, original bytes restored | 20 failed and 2 passed (T-6, T-7). The failures are assertions on the intended defect, for example `expected 'finished' to be undefined` (T-1), `'ok'` (T-3, T-15c, T-17), `'EDITED'` (T-9, T-15b), `expected true to be false` (T-15 flag); T-17b times out at 30 s. SHA-256 before and after: C06D0BBE...02FE48 (equal) |
| R5 (mutants) | `g2-mut.ps1`: single-substring edits on `luaTimeCap.ts`/`scriptings.ts`, run against both new test files, bytes restored from memory | all 12 killed, as listed below |
| R6 (restore check) | SHA-256 of `luaTimeCap.ts` (26AC5C74...84AFBF) and `scriptings.ts` (C06D0BBE...02FE48), before and after; `git diff --stat`; `git diff -- src` hash | identical before and after; the diff hash still equals `impl.diff` |

Mutants in R5 (all killed):

| mutant | killed by |
|---|---|
| G01 cap not installed | 20 T-tests |
| G02 await counted | U-6, T-6, T-7 |
| G03 chunk uncovered (no global hook) | U-3, T-3, T-15c |
| G04 raise on the main state | U-1..U-4b, U-7, U-8, U-10, U-10b, T-2 |
| G05 main-state skip removed | U-8 |
| G06 no trip race | T-5, T-17b (timeouts) |
| G07 swallowed trip treated as success | T-15 |
| G08 no access revoke at the latch | T-16, T-16b |
| G09 chunk through `doString` plus immediate close | T-17 |
| G10 handler trip branch removed | T-1, T-2 |
| G11 chunk catch rethrows on a trip | T-3, T-15c, T-17, T-17b |
| G12 run-entry discard removed | T-10 |

Source read (reasoning):
- S (worktree): `runScripted` entry, engine build, chunk, handler, `finally`, `closeEngineState`, `resolveEngineState`, MEASURE `release`, `runLuaEditTrigger` (`res ?? data`), `runLuaInteractionTrigger`, and the id gates of the side-effect APIs.
- `luaTimeCap.ts` in full.
- wasmoon `dist/index.js`:
  - `Thread` 82-211;
  - `close` / `isClosed` / `assertOk` 308-393;
  - `Global.close` 438-450;
  - `FunctionTypeExtension` / `jsFunc` 625-775;
  - `PromiseTypeExtension.await` 828-892;
  - `LuaEngine.doString` / `callByteCode` 1186-1238.
- `alert.ts` `alertToast`; `database.svelte.ts` `getCharacterByIndex`; `triggers.ts` `triggerlua`; the locale `triggerScript` labels.

Not executed:
- Note 9 rows D-1 and D-2;
- Android WebView behaviour, including the absence of `setImmediate` (the parity with wasmoon is reasoned);
- the full suite (PR CI is the full run).

## Open items
- PR text must carry every item in `impl1-report.md` "PR text owed": MC-10446, MC-10447/10449, E2/I-10, shared-code naming, A-4, A-5, A-6, the continuance slot, `setImmediate`, F4/F5, and coupling to the wasmoon loop. Drop the stale `localeParity` line (Finding 1).
- D-1 and D-2 go to a lane A Note 9 batch (MC-10443).

## Artifacts (scratch only, outside the repository)
- `C:/Users/yor42/AppData/Local/Temp/risu-1718/g2-mut.ps1` and `g2-base.ps1` (scripts).
- `C:/Users/yor42/AppData/Local/Temp/risu-1718/g2-mut/`:
  - `summary.txt`, `G01..G12-*.txt`;
  - `base-run.txt`, `base-hash.txt`;
  - `hashes-before.txt`, `hashes-after.txt`.
- Other outputs: `g2-run1.txt`, `g2-run2.txt`, `g2-check.txt`, `g2-cur.diff`, `g2-cur-after.diff`, `g2-scriptings.base.ts`, `g2-base-scriptings.ts`.
- Temporary worktree edits: `src/ts/process/scriptings.ts` (base swap and mutants) and `src/ts/process/luaTimeCap.ts` (mutants). Each was restored from in-memory bytes, with SHA-256 checked equal and `git diff --stat` unchanged.
- No git or index writes by me.
