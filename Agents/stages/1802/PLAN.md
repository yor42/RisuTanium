# #1802 plan v1: no half-initialised Lua engine after a failed build or a non-trip chunk error

Note: the designer's Write to `C:/Projects/RisuAI/.claude/worktrees/1802/Agents/stages/1802/PLAN.md` was denied by the write-ownership hook ("invalid or ungranted request; role=designer; worktree=none"). This file is the plan; the orchestrator copies it to the named path.

## Summary
- Defect (REOPENED): `runScripted` commits `ScriptingEngineState.code` at S:296, before the factory check (S:298-300), `createEngine` (S:301) and the chunk (S:1401). The real commit already exists at S:1430, after the chunk. Any throw in between leaves `code` committed. The next call of that code in that mode skips the build and the chunk and calls handlers on a missing or half-run engine.
- There are two failure families:
  - (a) Build failures: factory not ready, or `createEngine` rejects. No script code ran, so the next call is a silent no-op until eviction or idle release. A valid script stops working in that mode. This is a pure defect with no product choice. Stage 1.
  - (b) Non-trip chunk error. The next call runs the handlers the chunk defined before the error. Upstream RisuAI has the same early commit, so the behaviour after a fix is a product choice (OQ-1). Stage 2 implements the recommended option.
- Correction: delete the early commit, so `code` is committed only at S:1430. In the chunk catch's rethrow branch, call `forgetLuaState(modeRecord, code)` before the rethrow. Both are under the mode mutex. The trip and back-off branches stay byte-identical.
- Size: about 3 changed source lines in one file; 6 tests and one rig knob in two test files. Tier 2. Critical contract: Lua engine lifecycle (opus-reviewer).

## 1. Sizing packet
- **Trigger:** issue #1802, filed by lane A on 2026-12-11. The issue body says: "a change to engine lifecycle or trigger order is a critical contract (opus-reviewer, maintainer question on any behavior choice)". The issue cites Findings-1715 "L-1"; Grep of that file finds "L-1" only in its title line, so the premise is taken from source.
- **Load-bearing source (REOPENED; base `ce59f1d97`, `S` = `src/ts/process/scriptings.ts`):**
  - S:289 is the only reader of `state.code`. Grep `\.code\b` finds writes only at S:296, S:1430 and S:1800 (`closeEngineState` clears it).
  - S:295 closes the old engine. S:296 commits `code`. S:298-300 throws 'The Lua factory is not ready'. S:301 awaits `createEngine`.
  - S:307-330 installs the cap and listeners synchronously. S:340-1393 holds the synchronous `declareAPI` calls; the awaits in that range sit inside declared closures, not on the build path.
  - Chunk at S:1401. Catch at S:1411-1424: S:1412-1413 rethrows a non-trip, non-back-off error; S:1415-1418 handles back-off; S:1421-1423 handles a trip.
  - S:1430 commits after the chunk. Python commits only at S:1430, after `init` (S:1428), so Python never commits early.
- **Second-call trace, build failure (TRACED):** `code === state.code` makes the call skip the build. `cap` and `editListeners` are undefined. In a handler mode, `luaEngine.global.get` throws TypeError inside the try at S:1472, and the catch at S:1563-1565 only logs it, so the call resolves with `res` undefined. In an edit mode, S:1515 returns `data` unchanged. This lasts until LRU eviction or the idle release (S:1672).
- **How the factory-not-ready path is reached (TRACED):** a second concurrent caller waits on `luaFactoryPromise`. If that build fails, the caller swallows the error at S:1695-1701, reaches S:296-299 with no factory, and throws.
- **Endpoints and modes affected:** every Lua mode, per mode record:
  - `input`, `output`, `start`, `display`, `request` and `manual` via `triggers.ts:1765`;
  - `editInput`, `editOutput`, `editRequest` and `editDisplay` via `runLuaEditTrigger` (S:2227);
  - `onButtonClick` and `onFormSubmit` via `runLuaInteractionTrigger` (S:2276).
- **What the user sees today (TRACED, unless marked otherwise):**
  - **Input send, first call:** `runTrigger` has only try/finally (`triggers.ts:1118-1128`). `sendCharacterMessage.ts:42` awaits it through `raceAbort`, and `composerActions.svelte.ts:527` awaits that. `outcome` stays `'refused'` (`:367`), so the finally (`:577-600`) puts the draft back. No message is appended, there is no toast, and the error reaches the console as a rejection of `send` (the outermost UI catch is UNTRACED).
  - **Input send, second call:** the half engine runs `onInput` if the chunk defined it before the error. The send proceeds as if the script were fine.
  - **Edit modes, first call:** the catch at S:2254-2256 returns the original `content`. That drops the edits of every script in the pass, including scripts after the broken one, which never run.
  - **Edit modes, second call:** listeners registered before the error run, and the other scripts run.
  - **Button and form:** S:2287-2288 rethrows to `messageActions.svelte.ts:187-202`, which has try/finally only, so the rejection is unhandled at the click. On the second call the handler runs.
  - **Output, start and request:** reached through `raceAbort` in `index.svelte.ts` and `request.ts`. Each call site's catch is UNTRACED; this is INHERITED FROM SIZING (1718 Q4, UNCERTAIN).
  - Today the first-call failure also comes back after an idle release (5 min) or an eviction, because both rebuild the engine.
- **Upstream (REOPENED, `upstream/main` `b50f29ab6`):**
  - Same early commit: `code` is set at :92 before `createEngine` at :93; `doString` runs at :1105 and the commit is at :1110.
  - Upstream keeps one state per mode and type (`getOrCreateEngineState(mode, type)`, about :80). A mode that alternates between two scripts therefore rebuilds on every switch and fails again.
  - Script-visible upstream behaviour: a broken chunk rejects the first call in each mode and every call after another script used that mode. Only a single-script mode runs the partial handlers from the second call on. Changing (b) is therefore an MC-175 question, and goes to OQ-1.
- **Smallest coherent correction:** commit `code` only after a completed chunk. A failed chunk closes and forgets its own state under the mutex.
- **Stages:**
  - Stage 1: remove S:296. This fixes (a) and is independent of OQ-1.
  - Stage 2: the chunk-error branch, per the OQ-1 answer. The recommended option A is designed below.
  - Both stages ship in one PR.

## Requirements and scope
- R-1: after a build failure (S:299 or S:301), the next call of that code in that mode builds a new engine and runs the chunk.
- R-2 (option A): after a non-trip, non-back-off chunk error, the engine is closed and the state is removed from the mode map before the call rejects. The next call rebuilds the engine, re-runs the chunk and rejects again, with the same error message as the first call.
- R-3: #1824 is unchanged (MC-10730..10733):
  - the trip branch and the back-off branches (S:261-264, S:303-306, S:1415-1418, S:1441-1446);
  - the trip record (`trippedCodes`) and the toast.
- Out of scope:
  - Python: no early commit. On `init` failure the `PyodideContext` stays open until the next call closes it at S:334 (see Open items).
  - A synchronous throw from S:307-1393 (cap install, `declareAPI`): see Risks RK-3.
  - Any notice or locale change (OQ-2).
  - `triggers.ts`, `runLuaEditTrigger` and the catch policy of `messageActions`.

## Approach and stages
1. **Stage 1, commit point.** Delete `ScriptingEngineState.code = code` at S:296. The single commit is then S:1430, which runs only when the Lua chunk returns normally. The early returns of the trip, back-off and P2 paths never reach it. Invariant: `state.code === code` implies that the engine was built, the cap was installed and the chunk completed.
   - Readers in the window S:295-S:1430: none. S:289 is the only reader. Same-mode calls are serialised by the mutex. Other modes hold other state objects. `releaseIdleLua` cannot run while `luaCallsInFlight > 0` (S:1673). The trip hooks never read `state.code` (REOPENED by Grep).
   - A failed build leaves a state with `engine` and `code` undefined. Nothing is open, because S:295 already closed the old engine and a rejected `createEngine` returned no engine. The next call rebuilds.
2. **Stage 2 (option A), chunk catch.** In the S:1412 branch (non-trip, non-back-off), call `forgetLuaState(modeRecord, code)` and then rethrow the same `error` object. This runs under the mode mutex, because it is inside `runExclusive`.
   - The state found under `code` is this call's state. `resolveEngineState` inserted or hit it under the same mutex, and only the P2-P4 paths remove it, and those return.
   - `forgetLuaState` closes the engine (S:1797) and disposes the cap (S:1798). It also removes the state, so a broken script holds no cache slot.
   - Branch order stays as it is: the trip check first, then back-off (R4 of #1824: the `backedOffMidChunk` branch keeps returning the skip).
   - The comment states the invariant: a failed chunk leaves no state of its code in this mode, so the next call runs it again.
3. Each failure path:

   | Path | Before the fix | After the fix |
   |---|---|---|
   | S:299 | `code` committed, nothing open | nothing committed, empty state kept |
   | S:301 | `code` committed, nothing open | nothing committed, empty state kept |
   | S:307-1393 synchronous throw | `code` committed, engine open | nothing committed; engine open until the next call (S:295), eviction or release |
   | S:1413 | `code` committed, engine open | engine closed, cap disposed, state removed, then the rethrow |
   | Trip (S:1421) | closes the engine | unchanged |
   | Back-off (S:1416) | forgets the state | unchanged |
   | P2 (S:304) | forgets the state | unchanged |

   The `luaCallsInFlight` pattern is unchanged: the outer try/finally (S:247, S:1622-1625).

## Expected files
- `src/ts/process/scriptings.ts`: delete S:296; add the forget and a comment at S:1412-1414. Net about +3 lines.
- `src/ts/process/scriptings.timeCap.test.ts`: tests T-1802-3, T-1802-4 and T-1802-5.
- `src/ts/process/scriptings.engineCache.test.ts`:
  - the rig knob `factoryControl.failCreateNext`, which throws once before `super.createEngine`, as a rejected wasm allocation would; no engine is pushed;
  - T-1802-1, T-1802-2 and T-1802-6.
- Records (session): `Agents/mc/1802.md`, `Agents/stages/1802/**`. Unchanged: `triggers.ts`, `luaTimeCap.ts`, locales.

## Invariants and compatibility
- I-1: `state.code` equals the code only after a completed chunk on a built engine.
- I-2 (option A): a non-trip, non-back-off chunk error leaves no state of that code in that mode. Its engine is closed and its cap disposed before the rejection settles.
- I-3: the rejection carries the chunk's own error, with the same message on every call (A7 of #1824 holds: it rejects in every mode and records nothing).
- I-4: #1824 I-1..I-13 hold. The trip, back-off and P1-P4 code is byte-identical, and `trippedCodes` is never written by a non-trip error (#1824 I-2).
- I-5: `luaCallsInFlight` is balanced on every new path, and the idle release still runs after failures.
- I-6: compatibility.
  - No persisted, `.bin`, `.rtb` or store2 change; MC-223, MC-350 and MC-774 are not engaged.
  - Script-visible change (option A, needs OQ-1): a card whose chunk errors after defining handlers no longer runs them in any call. Upstream runs them from the second call in a single-script mode.
  - A broken script now rebuilds its engine and re-runs its top-level code on every call, so top-level side effects before the error repeat per call (upstream does this on every mode switch).
  - In an edit pass, the whole pass returns the original text on every call (S:2254-2256), dropping the other scripts' edits, as on today's first call.

## Acceptance scenarios
- A1: after a factory-not-ready failure, a later call of the same valid code in that mode runs its handler.
- A2: after a `createEngine` rejection, a later call of the same valid code in that mode runs its handler.
- A3 (option A): a chunk that defines `onInput` and then errors rejects on the first and the second `input` call with the same message. Each call builds one engine, and every built engine is closed after its rejection. There is no toast.
- A4 (option A): an edit pass `[X broken after listenEdit, Y appends]` returns the unedited text on both passes.
- A5: #1824 behaviour is unchanged: the existing trip and back-off tests pass, T-B9 (A7) passes, and a completed chunk is still reused.
- A6 (option A): a failed chunk takes no cache slot, so a later new script evicts nothing extra.
- A7: the counter is balanced and the idle release still closes engines after the failures.
- A8: device rows DV-1802-1..4.

## Required tests
All new reproducers are DESIGNED, NOT DEMONSTRATED. The pre-fix base is `ce59f1d97`.

`node_modules` is absent in the worktree (`Test-Path` returned False), so the session must provide it before running anything. Command: `node node_modules/vitest/vitest.mjs run src/ts/process/scriptings.timeCap.test.ts src/ts/process/scriptings.engineCache.test.ts`.

Fixtures run real wasmoon through the existing rigs, each with a unique code tag.

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| T-1802-1 | A1, A7 | regression reproducer; the release part is a guard (passes before and after) | third call `res` undefined (expected 1): base skips the build on the committed `code` | engineCache. Set `factoryControl.failNext = true`. Start `a = run(m, counter(m,'T-1802-1'))` and `b = run(m, same)` with no await between them. `a` rejects 'synthetic wasm load failure'; `b` rejects 'The Lua factory is not ready'. Then `(await run(m, same)).res === 1` and `createdEngines.length === 1`. With the fake clock, `advanceTimersByTime(IDLE+1)` closes `createdEngines[0]`. Concurrency order REASONED: `ensureLuaFactory` sets the promise before its first await |
| T-1802-2 | A2 | regression reproducer | second call: `res` undefined (expected 1) and `createdEngines.length` 0 (expected 1) | engineCache. Set `failCreateNext = true`. Call 1 rejects 'synthetic createEngine failure'. Call 2, same code and mode: `res === 1`, one engine |
| T-1802-3 | A3 | regression reproducer | second `input` call resolves with `res === 'half'` (expected rejection 'boom'); `rig.engines[0]` still open after call 1 | timeCap. Code `function onInput(id) return 'half' end error('boom') -- T-1802-3`. Call 1 rejects 'boom', and then `rig.engines[0].global.isClosed()` is true. Call 2 rejects 'boom'; `rig.engines.length === 2`, both closed; `toastTexts()` is empty |
| T-1802-4 | A4 | regression reproducer | pass 2 returns `'base+half+Y'` (expected `'base'`) | timeCap. X: `listenEdit('editDisplay', function(id, v) return v .. '+half' end) error('boom') -- T-1802-4 X`. Y appends `'+Y'`, as in T-B10. `runLuaEditTrigger(charWith(x, y), 'editdisplay', 'base')` twice: both return `'base'` |
| T-1802-5 | A5 | compatibility guard (passes before and after) | n/a | timeCap. `function onInput(id) return 'ok' end -- T-1802-5` called twice in `input`: `'ok'` both times, `rig.engines.length === 1` |
| T-1802-6 | A6 | regression reproducer | A2's engine is closed after Z (expected open): base keeps X's state with its engine open, so Z's insert evicts A2 | engineCache. In mode m, run FLOOR (8) OK counters A1..A8. Broken X (`error('x') -- T-1802-6 X`) rejects; its insert evicts A1, as before the fix. Then OK Z runs. Expected: the engines of A2..A8 and Z are open, and X's engine is closed |
| existing | A5, I-4, I-5 | compatibility guards (pass before and after) | n/a | timeCap T-B9 (A7), T-C2, T-C3, T-C3b, T-C4 (P2-P4 and back-off), T-3, T-14, T-B6, T-B7. engineCache TT8a (the chunk error still lets the release run; with the fix the engine is closed before the release) and TT8c. accessIds T1 and T2 (Python rejections unchanged) |

If OQ-1 picks another option, the designer revises T-1802-3, T-1802-4 and T-1802-6:
- Option C: call 1 resolves `'half'`, and T-B9 is inverted.
- Option D: T-1802-3, T-1802-4 and T-1802-6 are dropped; T-1802-1 and T-1802-2 stay.

## Mutants to kill
| id | mutant | breaks | must fail |
|---|---|---|---|
| MU-1 | restore the early commit at S:296 (keep the S:1412 forget) | I-1 | T-1802-1, T-1802-2 |
| MU-2 | drop the forget at S:1412 (keep the early commit removed) | I-2 | T-1802-3 (engine 0 open after call 1), T-1802-6 |
| MU-3 | `closeEngineState` instead of `forgetLuaState`, so the state stays in the map | I-2 (slot) | T-1802-6 |
| MU-4 | the new branch tests only `!chunkCap?.tripped`, so back-off now rejects | I-4, #1824 R4 | T-C3, T-C3b (existing) |
| MU-5 | the catch swallows the error and returns `{res: undefined}` | I-3 | T-1802-3 (call 1 resolves), T-B9 |
| MU-6 | the forget is placed after the rethrow, so it never runs | I-2 | T-1802-3, T-1802-6 |
| MU-7 | over-fix: never reuse a state (always rebuild) | A5 | T-1802-5 |

Equivalent, not required (listed for the gate):
- **Early commit moved from S:296 to just before the chunk (S:1400).** The build-failure paths are then fixed, and the chunk path forgets the state anyway.
- **The forget placed before the trip check.** The trip branch closes the engine anyway, and P1 forgets the recorded code on the next call.

## Risks and trade-offs
- RK-1 (option A) **Cost.** A broken script rebuilds an engine and re-runs its chunk on every call. In `editDisplay` that is once per rendered row per pass. Cost on a Note 9 is unmeasured (soft bar, MC-7895), and DV-1802-2 observes it. Option B of OQ-1 removes this cost at the price of a sticky error.
- RK-2 **Repeated side effects.** Top-level writes such as `setChatVar` and LLM calls before the error repeat on every call (upstream repeats them on mode switches).
- RK-3 **Synchronous build throws.** A throw at S:307-1393 leaves the engine open until the next call (S:295), eviction or idle release. INFERRED to need wasm out-of-memory. A try around about 1,100 lines would reindent the region. Accepted, same bound as #1824 R3.
- RK-4 **Merge proximity.** The S:1411-1414 lines sit next to the #1824 branches. The reviewer checks that every catch branch except S:1412 is byte-identical to `ce59f1d97`.
- RK-5 **Unproven reproducers.** T-1802-1 relies on microtask order (REASONED). If its base run does not fail as designed, the session reports it, and the gate decides on a deterministic variant.

## Device rows (Note 9, run under a lease by the PR session; synthetic card)
| id | row | expected after the fix (option A); today |
|---|---|---|
| DV-1802-1 | card: `onInput` defined, then `error()`; two sends | both sends refused the same way (draft restored, no message appended), no crash; today: send 2 goes through |
| DV-1802-2 | card: `listenEdit('editDisplay', ...)` then `error()`, plus an OK appending script; open a chat with 4 messages | text renders unedited on every render; note the soft render time per pass; today: the first render is unedited, later renders are edited |
| DV-1802-3 | the DV-1 card, then its text edited to remove the error | the next send runs `onInput`, with no restart |
| DV-1802-4 | OK control card after DV-1 and DV-2 | unchanged: sends complete, chat +2, no toast |

## Rewrite alternative
Not required: the brief does not ask for one, and there is no Gate 1 verdict yet.

## Premises
- P-1 REOPENED: S:296 commits before S:301 and S:1401; S:1430 commits after; S:289 is the only reader.
- P-2 REOPENED: on a second call after a build failure, the handler catch (S:1563) swallows the TypeError, and edit modes return `data` (S:1515).
- P-3 REOPENED: the concurrent factory failure reaches S:299 through S:1695-1701.
- P-4 REOPENED: the caller surfaces for input, edit, button and form. Output, start and request catch sites: INHERITED FROM SIZING (1718 Q4, UNCERTAIN).
- P-5 REOPENED: upstream `b50f29ab6` has the same early commit and one state per mode.
- P-6 REOPENED: the Python path commits only after `init`.
- P-7 INHERITED FROM SIZING: synchronous `declareAPI` and cap install do not throw in practice.
- P-8 REOPENED: the rig hooks exist (`rig.engines`, `createdEngines`, `factoryControl.failNext`); `failCreateNext` is new.

## Open items
- **OQ-1 (product, MC-175; the issue requires a maintainer question): what later calls of a script whose top-level chunk errors (not a time trip) do.**
  - **A (recommended):** rebuild and re-run on every call; every call rejects as the first does today.
    - Deterministic, and a transient top-level failure (network) recovers by itself.
    - Cost: a card that half-works on single-script upstream never runs its handlers on the fork until its text is fixed; every send with it is refused; every edit pass of that character is unedited; and the rebuild and re-run cost applies per call.
  - **B:** remember the failing text for the app run (like the trip record) and fail or skip later calls without re-running.
    - Cheapest per call.
    - A transient error sticks until restart or an edit, and it adds a second module-lifetime record.
  - **C:** contain the error: log it, keep the partial engine and call its handlers on every call, including the first.
    - Closest to upstream's working state.
    - Changes A7: a broken chunk no longer refuses a send, and errors become silent apart from the console.
  - **D:** keep today's chunk-error behaviour (upstream-identical) and fix only the build failures (stage 1).
- **OQ-2 (product):** should a non-trip chunk error show a notice? Today it shows none. Recommended: none in this ticket (no new strings); a follow-up if wanted.
- **Scope (orchestrator):** should the Python `init` failure close its `PyodideContext` at once? Recommended: no. It has no early commit, and the worker closes on the next call.
- **Session:** demonstrate the reproducers on `ce59f1d97` first (`node_modules` is missing in the worktree).
- **INCIDENT:** the repository Write of `Agents/stages/1802/PLAN.md` was denied by the hook (designer, worktree=none). The orchestrator should copy this file there.
