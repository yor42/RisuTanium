[EDITORIAL]

# Gate 1 round 2: #1824 plan v2 (every cap trip records the code)

Reviewer: opus-reviewer (fresh, read-only). Plan: `C:\Projects\RisuAI\.claude\worktrees\1824\Agents\stages\1824\PLAN.md` (v2, 316 lines). Base: worktree at `9414cad1c46b3167b87d11d73af9cbcb9e5635ec`, status unchanged before and after this review (the session's own `Agents/Findings-2026-12-11-1824-chunk-freeze.md`, `Agents/mc/1824.md` and untracked `Agents/stages/1824/` only). Inputs read: the round-1 verdict, MC-10730..10733, `luaTimeCap.ts` (whole), `scriptings.ts` 55-314, 1335-1774, 1880-1890, 1923-1957, 2080-2209, `mutex.ts` (whole), `scriptings.timeCap.test.ts` (whole), the `luaTimeCap.test.ts` and `chatReaders` test outlines, wasmoon 1.16.0 `dist/index.js` 840-900, the #1718 PLAN I-12/I-13, `gen-runaway.mjs` and `NOTES.md`.

Changed contracts reviewed: trigger-Lua containment (security boundary) and engine lifecycle/trigger order.

## Summary

The mechanism holds. Here is what I checked:
- The new write site (`onTripSync` in the hook) is synchronous for every trip kind.
- It can neither close an engine nor call Lua.
- P0-P4 and the P1 close-and-forget respect #1718 I-12/I-13.
- The toast gate gives one toast per code.
- The skip result equals the no-handler result.

I found no SUBSTANTIVE defect in the mechanism, the invariants or the product scope.

One test-design correction is required before implementation (F1). Under the precedent of round-1 F5 (M17), and because R6 already gives the gate this decision, I label it EDITORIAL:
- The plan rests T-C3b, the only listed killer of M10a (record written in `onTrip` instead of `onTripSync`), on the INFERENCE that wasmoon's `:await()` yields the awaited native promise and so wakes the chunk one hop later. That inference is false.
- EXECUTED: `:await()` yields a derived `self.then(...).catch(...)` promise. The chunk wakes 3 microtask hops after the resolve.
- In an executed model on the worktree's own `luaTimeCap.ts`, the T-C3b shape stops B both with and without M10a, so M10a would survive the planned suite.
- A top-level `coroutine.yield(__rigGate()) or __rigGateValue()` wake (one hop) separates them: with M10a, B resumes and trips (50,246 calls); with the synchronous write, it makes 0 calls.

The remaining findings are mapping and wording corrections. The mechanism needs no reconsideration: the synchronous write is still strictly earlier than `onTrip` and costs about 8 lines.

Round count: round 2. Round 1 was a substantive [REJECT]. This round is [EDITORIAL], so it neither counts toward the streak nor breaks it. A targeted check of the F1 correction (the amended T-C3b row, M10a row, A9/R6/Premises text) is enough. No Gate 1 restart is needed.

## Findings

### F1 EDITORIAL: T-C3b does not kill M10a. Its one-hop premise about `:await()` is false
Follow-up class: fix-in-plan before Stage 1 (required correction; the plan's R6 gives the gate this choice). Plan sections: Required tests T-C3b; Mutants M10a; Approach 4(b) first bullet; A9; R6; Premises "INFERENCE ... `:await()` yields the native promise itself".
- Source: wasmoon 1.16.0 `dist/index.js:853-891`. `await` builds `awaitPromise = self.then(...).catch(...)` (`:859-865`) and yields that (`:890-891`), not `self`. runLuaChunk's `await last` (`luaTimeCap.ts:184-185`) therefore wakes after then-reaction, catch pass-through and the await reaction: 3 hops.
- EXECUTED (`hops.mjs`, real wasmoon 1.16.0, a copy of runLuaChunk's loop):
  - `await: yielded native=true sameAsGate=false --resolve-- q1 q2 B-resume`, which is 3 hops.
  - `yield: yielded native=true sameAsGate=true --resolve-- B-resume`, which is 1 hop, but the resumed value is nil (`thread.resume(0)` passes no arguments).
- EXECUTED (`tc3b.mjs`, model on the worktree's `luaTimeCap.ts` with real wasmoon; P3 modelled as `stopped = capB.tripped || recorded`; SYNC records through the armed slot, which fires at the same synchronous hook point as `onTripSync`):

  | variant | B's calls | B tripped |
  |---|---|---|
  | `await` SYNC | 0 | no |
  | `await` MICRO (M10a) | 0 | no |
  | `yield` SYNC | 0 | no |
  | `yield` MICRO | 50,246 | yes |

  The planned T-C3b passes under M10a. The one-hop variant kills it.
- REASONED queue order for the plan's shape: at the end of A's stretch the queue is [epoch, B-hop1, A's tripSignal reaction, onTrip]. B-hop1 queues B-hop2 behind onTrip, so under M10a the record exists before B's `stopped()`.
- Required correction:
  - T-C3b's chunk becomes `local h = coroutine.yield(__rigGate()) or __rigGateValue() if h == 'loop' then ${RW} end function onInput(id) return 'ok' end -- tag`. The rig keeps each gate's value for `__rigGateValue`.
  - Replace the Premises INFERENCE with the verified fact. A9 and 4(b) keep their argument, but name the one-hop wake as a top-level `coroutine.yield(promise)`, not `:await()`.
  - The implementer demonstrates the M10a kill.
- Notes:
  - `luaCodeWrapper` puts user code at the chunk's top level (`scriptings.ts:2085`) and clears only the three `__risuChatRows*` globals (`:1886-1889`). So `__rigGate`/`__rigGateValue` survive and a top-level yield reaches runLuaChunk's loop. This was checked by reading, not executed through `runScripted`.
  - On base, T-C3b still fails as a P3 reproducer: B resumes and trips.

### F2 EDITORIAL: M10b's killer list wrongly includes T-C3
- EXECUTED (`tc3.mjs`, same model with an async `hash`-shaped wrapper): SYNC, MICRO and CATCH (record written in A's catch after `await settleLuaCall`) all stop B with 0 calls. B's `hash` wake takes 4 hops. A's catch is 3 hops after the trip (tripSignal reaction, the settleLuaCall continuation, the caller's continuation), and the trip comes after the crossing.
- M10b is still killed by T-10, T-B13 and T-B11, because a stray trip never reaches the catch. Remove T-C3 from the M10b row.
- T-C3 stays a valid reproducer for P3 (M9) and M16.

### F3 EDITORIAL: M6a's killer list wrongly includes T-B1
- With P1 inside `code !== state.code` (`scriptings.ts:277`), T-B1's non-input modes each get a fresh state (`code` undefined), enter the branch and skip. Engines stay unchanged, so T-B1 passes under M6a.
- T-B6 kills it: the cached `output` engine has `code === state.code`, so `onOutput` runs. T-B7 also kills it, because `resolveEngineState` inserted and evicted first. Replace T-B1 with T-B7 in the M6a row.

### F4 EDITORIAL: test titles that become false
- T-3's title "...the run resolves and the next call rebuilds" (`scriptings.timeCap.test.ts:218`) states the reversed behaviour and must be renamed, as T-14 is.
- T-10's title "...the next run gets a new engine" (`:307`) must also change. The plan says "rewritten" but names no new title.
- T-15's describe still fits.

### F5 EDITORIAL: U-14 pins an order the plan calls equivalent, and its fixture wording is unclear
- U-14 asserts the order `['sync', 'slot', 'signal']`, but "Equivalent, not required" lists the order of `onTripSync` against the slot as equivalent. Either drop the sync-vs-slot ordering from U-14 or remove that equivalence line. The binding parts are "called once, synchronously, before any microtask" and "not again on a second runaway".
- "with a slot armed in a second engine" cannot work: a second engine's slot does not fire at this cap's trip. It should read "with a slot armed on the same cap, in a second run".

### F6 EDITORIAL: minor base expectations and evidence wording
- T-B13's base column "engines 2 and toasts 2 after the second pause" is too low. On base, the `editDisplay` call builds engine 2, which fails the first assertion. The following `input` call closes the stray engine and rebuilds (engine 3), so later counts are higher. The test still fails on base at its first engines assertion.
- T-C4's description says "one hop". EXECUTED (`tc4.mjs`): both wakes take 3 hops. B's continuation is queued first, so B's chunk completes. A's wake then runs and trips before B's settle chain reaches the P4 site: the model shows `B {"chunk":"completed","recordedAtP4":true}` for both SYNC and MICRO. The plan's ordering conclusion holds, but its hop wording should be corrected. T-C4 kills M19 as designed (the model's P4 site sees the record, and without P4 the handler would run). It does not kill M10a, and the plan does not claim it does.

### F7 EDITORIAL (advisory, R1): two cases now cost the whole app run instead of one call
- A legitimate stretch that the OS freezes mid-task (renderer suspended by Android while the app is backgrounded during a Lua stretch) is measured as wall time and can trip. Under MC-10733 that turns the script off for the app run. Before, it cost one call. This is rare: it needs a freeze inside one synchronous stretch.
- An edited script that is reverted to a previously tripped text is skipped silently. Its one toast was already spent (the key is the exact text, I-4).
- Both follow from MC-10731/10733 as decided. Add one line to R1 so the PR body can name them. No new guard is needed.

## Checks that passed (no finding)
- **Synchronous write site.** Every trip passes the single `tripped = true` latch (`luaTimeCap.ts:83-84`), whether or not the slot is armed, and on main or non-main states. The planned `onTripSync` call sits inside that block before `rejectSignal` and the `onTrip` microtask (`:88-89`), wrapped by `callListener` (`:68-74`). The wired callback only does `Set.has`/`Set.add` and assigns a boolean, so it neither closes an engine nor calls Lua (#1718 I-13: "No engine is closed from the hook...", `Agents/stages/1718/PLAN.md:71`). The cap latches once (`:83`), so the callback runs at most once per engine.
- **P1 always runs after an await.** `Mutex.runExclusive` always does `await this.acquire()` (`mutex.ts:37-38`). P1's close therefore never runs synchronously inside a Lua→JS call, even though P0 now skips `await ensureLuaFactory()` for a recorded code. This was the one new path that could have put a close on a live wasm frame.
- **P1 close-and-forget.**
  - Each mode has its own engine map (`scriptings.ts:185-192`, `:1664-1670`). A state in mode N's map is used only by runs under N's mutex, so P1 cannot close a state that a run suspended under another mode's mutex is using.
  - A chunk suspended in `runLuaChunk` holds its own mode's mutex.
  - A closed engine's pending `jsFunc` continuations return before Lua (#1718 table, W:737, MEASURED there). This is the same class as LRU eviction (`:1753-1762`) and the idle release (`:1628-1634`), which already close engines with pending continuations.
  - The close of an already-empty state is a no-op (`:1715-1720`), and `dispose` is idempotent (`luaTimeCap.ts:124-130`).
  - LRU: the lookup takes no refresh and inserts nothing, so it evicts nothing.
  - Counter: the skip returns inside the outer `try`, so `noteLuaCallExit` runs (`:1573-1577`). Without a factory no timer starts (`:1612`).
- **P2, P3 and P4.**
  - P2 closes an engine that has no cap and ran no Lua, under the mutex after `await createEngine`.
  - P3: `stopped()` runs only after an await (`luaTimeCap.ts:194`). The throw precedes any resume, and the `finally` removes the stack index on an open engine (`:200-203`). B's cap is not tripped, so the stop is rethrown (`:148`) and routed by the `backedOffMidChunk` flag. The rethrow branch for other errors stays unchanged.
  - P4: nothing awaits between it and the handler call. `cap.armRun` and the `settleLuaCall` call are synchronous (`:1418`, `luaTimeCap.ts:140`).
- **Toast gate (`addedRecord`).** The flag is per engine (declared in the build block). An engine built before the record that trips later computes `addedRecord = !has(code)`, which is false, so it posts no toast. That is T-B11's case. The first trip of a code always adds the code, so exactly one toast is posted per code per module lifetime (MC-10732/10733).
- **Skip result.**
  - Edit modes return `data`. This is the local `arg.data ?? ''` (`:231`), matching `:1466-1471`.
  - Other modes return `res: undefined`, matching nil globals (`:1425-1509`). `stopSending` is false.
  - For `chat`, the origin expression equals `currentChatFor(state) ?? state.chat` (`:66-71`, `:1566`). Without an origin, `state.chat === chat` (`:271`).
  - Callers read `res ?? data` (`:2157`), `runResult` (`:2194-2208`), and `stopSending` (`triggers.ts:1765` caller, per r1).
  - The S:255 stray close becomes unreachable for Lua as stated.
- **Existing tests that change meaning** (COMPLETE: all 22 `scriptings.timeCap.test.ts` tests at `:190-456` enumerated).
  - Only T-3 (`:226-228`), T-10 (`:314-323`), T-14 (`:359-365`) and T-15 (`:377-378`) call the same tripped code twice. All four are amended in the plan.
  - T-1, T-5 and T-17 use different next code. T-8 uses two different codes.
  - T-6 and T-7 never trip (`:257-277`), so they are unchanged guards.
  - `vi.resetModules()` runs per test (`:121`, `:133`), so each test gets a fresh record.
  - `engineCache` and `chatReaders` contain no trip fixture (grep for `performance`/`trip`/`alertToast`: no clock mock, no runaway). `chatReaders` reuses one code across a test's corpus (`:335-340`) but uses unique tags per test (`:103-107`), so R5's "failure stays in the test that tripped" holds.
- **Designed reproducers on base** (REASONED from source):
  - T-3, T-14, T-15, T-10, T-B1, T-B3, T-B5, T-B6, T-B7, T-B8, T-B10, T-B11, T-B12, T-B13, T-C1, T-C2 and T-C4 fail on base on the intended defect: a rebuild, a re-trip, a second toast, or a cached handler running.
  - T-C3/T-C3b fail on base, because B resumes and trips.
  - U-14 fails on base by a missing call, not an import error. T-B2's edit rows also fail on base.
  - T-B4 and T-B9 are guards, as labelled.
- **Mutant table, besides F1-F3:**
  - M7 is killed through P2 by T-C1's engine count, as stated.
  - M17 is a real counter imbalance, killed by T-B5's release assertion.
  - M11 and M2 are killed by T-B5. M8 by T-C2. M9 by T-C3/T-C3b. M16 by T-C3. M19 by T-C4 (modelled). M18 by T-B11. M20 by T-B6/T-10/T-B13. M22 by T-B2. M23 by U-14.
  - "Refreshes" in M21 is equivalent, because the entry is deleted straight after, so only the "closes others" half is killable (T-B7).
- **Device rows.**
  - DV-7/8 now expect a clean second send (MC-10733).
  - DV-12 fixture recipe: `gen-runaway.mjs` draws uuids in character order, chat id then chaId (`:44-51`, `:53-57`). Appending a sixth entry to `LUA` keeps the five existing characters' uuids, and only persona and preset uuids shift (`:80-82`).
  - The output name is hard-coded (`:93`), so step 3 is needed.
  - `runLuaEditTrigger` runs every trigger whose first effect is `triggerlua` regardless of type (`scriptings.ts:2137`), so the `input`-type trigger also drives `editDisplay`.
  - The `while true do end` listener runs through the same JS-to-Lua call path as RUNAWAY_SYNC's `onInput`, which tripped on device (Findings A3).
  - The after-fix expectations follow from P1. The "before" column is correctly marked REASONED.

## Rebuttals and dispositions from the previous round
Round 1 had no rebuttals. Every finding was marked ADDRESSED. My acceptance of each disposition:
- F1 ACCEPTED: MC-10733 is recorded (`Agents/mc/1824.md:19-23`). I-2, M12, T-B8, T-14, T-15, T-B12, T-B13, DV-7/8/12 and the write site follow it.
- F2 ACCEPTED: I-7 is reworded.
- F3 ACCEPTED: I-1 names P1-P4 and exceptions (a)/(b).
- F4 ACCEPTED: the slot dependency is gone.
- F5 ACCEPTED: M7 and its P2 dependency, M17 redefined, T-B10's base value of 3.
- F6 ACCEPTED: the defaulted local `data`, an undefined-data row, M22.
- F7 ACCEPTED: P1-P4 close and forget, under the mutex.
- F8 ACCEPTED: R2 names the growth case.
- F9 ACCEPTED: I-11 states the reach across characters and modules.

## Evidence

| what | command / source | result |
|---|---|---|
| `:await()` hop count (EXECUTED) | `node %TEMP%\risu-1824\gate1r2\scratch\hops.mjs` (wasmoon 1.16.0 from `C:\Projects\RisuAI\node_modules`, a copy of runLuaChunk's loop) | `await`: derived promise, 3 hops; `yield`: same promise, 1 hop, resumed value nil. Log `hops.log` |
| T-C3b vs M10a (EXECUTED model) | `node ...\scratch\tc3b.mjs`: imports the worktree's `src/ts/process/luaTimeCap.ts` (Node 24 type stripping) and real wasmoon | see F1 table. Log `tc3b.log` |
| T-C3 vs M10a/M10b (EXECUTED model) | `node ...\scratch\tc3.mjs` | SYNC, MICRO and CATCH all give B 0 calls. Log `tc3.log` |
| T-C4 ordering (EXECUTED model) | `node ...\scratch\tc4.mjs` | `chunk completed, recordedAtP4 true` for SYNC and MICRO. Log `tc4.log` |
| mutex always awaits | `src/ts/mutex.ts:37-38` | callback never synchronous |
| tree after runs | `git status --short` in the worktree | unchanged |

Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\1824` at `9414cad1c`, clean apart from the session's own records. Node v24 (type stripping), wasmoon 1.16.0, Windows 11.

The models reproduce `runLuaChunk`, `settleLuaCall` and the cap from the worktree's source. P3 and P4 are modelled as the `stopped` closure and a check after `await settleLuaCall`; they do not run `runScripted`. The plan's own reproducers and mutants were not run (DESIGNED, NOT DEMONSTRATED), and I ran no vitest.

## Open items
- After the F1 correction, the implementer demonstrates M10a's kill by T-C3b (one-hop yield wake) and M19's kill by T-C4.
- The other INFERENCE (wasmoon `createEngine` resolves through microtasks only, relevant to T-B5 under fake `setTimeout`) remains for the implementer to confirm. engineCache TT1 is precedent.

## Simpler path (advisory, MC-777)
None needed. Every trip recording through one synchronous hook line is already the simplest complete write site. The toast gate alone guarantees MC-10732's single toast. P2-P4 only prevent a rare second 5 s trip in cross-mode race windows, at about 15 lines and 5 tests. Dropping them would be a defensible simplification if "once per back-off" is read as covering the toast only, but MC-10733's "one trip per code" intent supports keeping them. Nothing in the subsystem's structure calls for a rewrite.

## Artifacts (outside the repository)
- `C:\Users\yor42\AppData\Local\Temp\risu-1824\gate1r2\result.md` (this file)
- `C:\Users\yor42\AppData\Local\Temp\risu-1824\gate1r2\scratch\hops.mjs`, `tc3b.mjs`, `tc3.mjs`, `tc4.mjs`
- `C:\Users\yor42\AppData\Local\Temp\risu-1824\gate1r2\hops.log`, `tc3b.log`, `tc3.log`, `tc4.log`

No repository file was written.
