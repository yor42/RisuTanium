[REJECT]

# Gate 1 round 1: #1824 plan v1 (chunk-trip back-off)

Reviewer: opus-reviewer (fresh, read-only). Plan reviewed: `C:\Projects\RisuAI\.claude\worktrees\1824\Agents\stages\1824\PLAN.md` (141 lines). Base: worktree at `9414cad1c46b3167b87d11d73af9cbcb9e5635ec`, clean apart from the session's own `Agents/Findings-2026-12-11-1824-chunk-freeze.md`, `Agents/mc/1824.md` (staged) and `Agents/stages/1824/` (untracked). Changed critical contracts: trigger-Lua containment, engine lifecycle and trigger order.

## Summary

The mechanism is sound. I traced the record (slot write at the trip), P0-P3, the counter, the skip result and the #1718 I-12/I-13 close rules against source and found no path by which a call that starts after the record runs the chunk or a handler. The mutant plan is mostly sound. One finding is SUBSTANTIVE:

- F1: the plan justifies excluding handler trips with a factual claim that is false for edit-listener runaways. I ran a diagnostic on base: a runaway `listenEdit('editDisplay', ...)` listener trips once per editDisplay call (4 calls, 4 toasts). That is the same per-render fan-out this ticket fixes for chunks. The maintainer scoped MC-10731 to "a top-level chunk trip", but the MC-10730 finding behind it said "a SYNC runaway pays one trip per send". The plan has to correct I-2 and the scope rationale, and the session has to put the remaining fan-out shapes to the maintainer: extend the scope, or accept them as a named known-limitation or follow-up. The mechanism itself needs no change if the maintainer keeps the chunk-only scope.

The rest is EDITORIAL. I-7 is ACCEPTED as reasoned (F2). OQ-1's recommendation is acceptable (F8).

## Findings

### F1 SUBSTANTIVE: the handler-trip exclusion rests on a false premise. Edit-listener runaways (and chunk-scheduled strays) keep the per-call fan-out
Follow-up class: fix-in-this-PR (plan text plus a maintainer question or recorded acceptance before Stage 1). Plan-level: yes. Sections: "Requirements and scope / Out of scope", I-2, R-list, Open items.

- The plan's claim (PLAN.md:16, :39) is that a handler trip "costs one trip per call that reaches the looping handler (SYNC: one per send, measured)", and that the 5-16 fan-out "came only from the chunk re-running on every call".
- What the source shows: a handler trip closes the engine (`scriptings.ts:1519-1522`, `closeEngineState`), and `closeEngineState` clears `code` (`scriptings.ts:1718`). The next call in that mode therefore fails `code !== ScriptingEngineState.code` (`scriptings.ts:277`), rebuilds the engine and re-runs the chunk. The chunk re-registers the listener (`__registerEditListener`, `scriptings.ts:298-300`), and the listener is called again (`scriptings.ts:1466-1491`) and trips again. `runScriptPass` and `runLuaEditTrigger` (`scriptings.ts:2132-2157`) call each `triggerlua` once per pass, and editDisplay runs once per rendered message. A runaway editDisplay listener therefore costs one 5 s trip per rendered message, and a listener on editInput, editOutput or editRequest one per pass. That is the CHUNK fan-out shape.
- EXECUTED (diagnostic, base `9414cad1c`): scratch test `D1`, four sequential `runLuaEditTrigger(ALICE{triggerscript:[listenEdit('editDisplay', function(id,v) RW return v end)]}, 'editdisplay', 'msgN')` calls. Output: `D1 outputs ["msg0","msg1","msg2","msg3"] ... toasts 4`, so there were 4 trips in 4 calls. Control `D2` (runaway chunk, same loop) also gave 4 toasts. The engine counter read 0 in this scratch run because the `wasmoon` mock did not attach from outside the repository root. That is a rig artifact; the toast count stands, because every toast comes from a distinct cap's `onTrip` (`luaTimeCap.ts:89`).
- Second shape, traced only: a chunk that schedules a runaway on a promise settling after the chunk run (for example `hash('', 'x'):next(function() RW end)` without awaiting it) trips as a stray (`scriptings.ts:254-257`). The next call then rebuilds and re-schedules it, which is one trip per rebuilt call. The plan excludes stray trips without stating this cost.
- MEASURED context: the device fixture's RUNAWAY_SYNC opened in 0.2 s (Findings, row A3), so it has no edit listener. The edit-listener shape has never been measured on device.
- Consequence: the scope boundary presented to the maintainer (MC-10731 "chunk trips only", I-2) rests on a false premise. A card whose runaway sits in an edit listener still freezes about 5 s per rendered message after this PR.
- Required: correct I-2 and the Out-of-scope text. Add an open question (or the session's AskUserQuestion) on whether the back-off also covers (a) handler trips of edit listeners and (b) chunk-scheduled stray trips, or whether they stay as a named known-limitation or follow-up ticket. If the maintainer extends the scope, the record site changes: for example, write at the handler trip too, or for edit modes only. M12 and T-B8 would then be revised.

### F2 EDITORIAL: I-7 ACCEPTED (removing P0's awaited no-op is not a script-visible order change), but the wording overstates it
- `ensureLuaFactory` with a factory present returns at once (`scriptings.ts:1644`). Skipping its `await` lets a skipped call enqueue on the mode mutex one microtask earlier (`mutex.ts` `runExclusive` -> `acquire`, FIFO `_queue`).
- Within a pass the order is unchanged: `runLuaEditTrigger` awaits each call (`scriptings.ts:2145`), and `runLuaInteractionTrigger` (`:2194`) and `triggers.ts:1765` do the same.
- Across concurrently fired passes, a skipped call can now take its mutex turn before a call issued a tick earlier by another pass. A skipped call has no effects and no Lua, so no script can observe its position. Two non-skipped calls keep their relative order whenever their passes reach them through the same number of skipped calls.
- The claim "same order as with a no-handler script" cannot hold tick-exactly with or without P0. A no-handler script takes many more awaits (`createEngine`, the chunk's resume loop) than a skip. Reword it as "the same order within each trigger list, and the same data".

### F3 EDITORIAL: I-1 overclaims
"A recorded code runs no Lua in any mode or chat" (PLAN.md:38) is false in two ways the plan otherwise accepts:
- (a) A run of the same code in another mode that passed its chunk before the record keeps running its handler, with a valid access id. Example: an `async` `onOutput` suspended in `sleep` resumes after A's trip. Neither P2 nor P3 covers the handler phase.
- (b) Cached engines from I-8 can run their stray continuations.

Reword I-1 as "no call that reaches P1 after the record runs the chunk or a handler; in-flight handlers and I-8 continuations excepted". (a) is reasonable as product (MC-10731: "handlers get no call"), but it should be stated.

### F4 EDITORIAL: the "Equivalent, not required" claim about disarming is inaccurate (harmless)
- PLAN.md:106 says "no trip can occur after the settle within the same run without reaching the stray path". In fact one microtask gap exists after `settleLuaCall` resolves (`luaTimeCap.ts:150-153`) and before `runScripted`'s `await` continuation and the planned `finally` disarm.
- A promise-callback sibling (same engine) tripping in that gap fires the still-armed slot, so the code is recorded. The run then proceeds as a chunk success into `armRun(revokeAccess)`, which revokes at once because the cap is tripped (`luaTimeCap.ts:115-117`), and the handler-trip branch closes the engine (`scriptings.ts:1519-1522`).
- The outcome is one toast and the code recorded. This is consistent with I-2 if the armed window is defined as "until the finally", so correct the sentence.

### F5 EDITORIAL: mutant table mappings
- M7 ("entry check only, no P1 under the mutex") is not killed by T-B6. An entry check that returns the skip before the mutex also skips T-B6's third `output` call, so `res` is undefined and the test passes. M7 is killed by T-C1's `engines 1` assertion only while P2 is present: P2 closes the second engine after `createEngine` and returns the skip, so toasts stay at 1 but engines reach 2. State that dependency, or add a T-C1 variant asserting `risuChatParser` call count or engine count.
- M17 is ill-defined. A return placed before `luaCallsInFlight++` (`scriptings.ts:239-241`) sits outside the `try`, so the outer `finally` never runs and the counter stays balanced. The mutant is then equivalent except for the timer re-arm. The proposed "release still runs" assertion cannot kill it. Either define a real imbalance mutant (a `++` skipped inside the `try`) or drop M17.
- T-B10's base expectation "toasts 2" is at least 3 on base: the direct trip plus one per pass order. The test fails on base either way.

### F6 EDITORIAL: `backedOffResult` must take the defaulted `data`
The no-handler edit branch returns the local `data = arg.data ?? ''` (`scriptings.ts:231`, `:1470`). The helper must receive that local, not `arg.data`. Add one T-B2 row with `data` undefined in an edit mode (expected `''`). Two related points check out:
- The `chat` expression matches `currentChatFor` (`scriptings.ts:66-71`, `:1566`).
- Its single `createRunSubject(origin).resolve()` costs the same one `resolutionCount` increment as the no-handler path (`chatOrigin.ts:375-383`), so tests that count resolutions see no change.

### F7 EDITORIAL (advisory improvement): I-8, R3 and the I-9 exception could close at P1
- Under the mode mutex, P1 could look up `modeRecord.engines.get('lua')?.get(code)` without an LRU refresh, then `closeEngineState` it and delete it.
- That is allowed by #1718 I-13 (a close under the mode mutex) and evicts no other state (T-B7 unaffected).
- It would free the engine that stays open from I-8, remove the stray-toast exception of I-9 for that mode, and stop R3's idle postponement from holding it.
- T-B6's "engine 0 still open" would invert. This is optional and does not block.

### F8 EDITORIAL: OQ-1 memory
- The recommendation (no cap) is acceptable: every entry costs a visible 5 s trip.
- The realistic growth case is the edit-and-retry loop on a large broken script. Every saved version that trips again is retained. A non-Latin-1 string costs 2 bytes per character, and V8 keeps the string itself (the Set holds a reference, not a copy, while the database still holds it).
- Name this case in R2 so the maintainer's answer is informed. A count cap (the alternative) bounds it without any per-call hashing cost. A content digest would add a full-string hash on every call, which is why it should not be the key.

### F9 EDITORIAL: I-11 should name the cross-holder reach explicitly
The key is the exact text (I-4), so one trip disables byte-identical code in every character and module for the app run. A shared module script tripping once in one large chat turns it off everywhere. A3 tests this, but I-11's compatibility statement should say it in words.

## Checks that passed (no finding)

- Record placement: the slot runs synchronously inside the hook before `rejectSignal` and before the queued `onTrip` (`luaTimeCap.ts:83-90`). `callListener` swallows throws. Inside the chunk window the slot is free, because the handler's `armRun(revokeAccess)` comes later (`scriptings.ts:1418`) and no await lies between the chunk's `finally` and it on the Lua path.
- P1 placement: it comes after the abort check (`:250-252`) and before `resolveEngineState` (`:253`, which inserts or refreshes and evicts at `:1744-1762`). The skip therefore takes no slot and evicts nothing (T-B7 kills M6b).
- P0: the record is never cleared, so a code recorded at P0 is still recorded at P1. The "factory not ready" throw (`:286-288`) is unreachable for a skipped call.
- Counter: a skip keeps `++` (`:240`) and the outer `finally` (`:1573-1577`). Without a factory, `noteLuaCallExit` arms no timer (`:1612`). A release is refused while the skip is in flight (`:1624`).
- P2: the only await on the Lua path between P1 and the chunk is `createEngine` (`:289`). I checked this with an indentation grep: other awaits in `:290-1366` sit in `declareAPI` closures (`:487`, `:621`, `:713`, `:720`, `:780`, `:877`, `:924`, `:1161`, `:1260`). From the end of P2 to the first `thread.resume` there is no gap: `settleLuaCall` calls `runLuaChunk` synchronously (`luaTimeCap.ts:140`, `:178-179`). The implementer still confirms this, as the plan says.
- P3: `stopped()` is evaluated only after an await (`luaTimeCap.ts:194`). It throws before any resume, and the `finally` removes the stack index on an open engine (`:200-203`).
  - `settleLuaCall` rethrows the stop because B's own cap is not tripped (`luaTimeCap.ts:146-148`). The new catch condition routes it to close plus skip, under the mutex after an await (I-13 holds), with no freed-state resume.
  - A non-trip rejection of the awaited promise throws from `await last` before `stopped()` is evaluated, so it is still rethrown, the same as base.
  - No new unhandled rejection: B's `tripSignal` never rejects and already has a `.catch` (`luaTimeCap.ts:66`).
- T-C3 ordering: B's chain needs about 2 microtasks from the crossing (the `hash` async wrapper `:779-781`, then `await last`). A's chain needs about 3 from the trip (race reaction, the `settleLuaCall` continuation, the `runScripted` catch). B's continuation therefore runs before A's catch, which is what kills M10 and M9. This is REASONED; R6 correctly leaves it to the demonstration.
- The skip result matches the no-handler branches: edit modes give `res = data` (`:1466-1471`); `input`, `output`, `start`, `onButtonClick`, `onFormSubmit` and default give `undefined` when the global is nil. `stopSending` is false. Callers read `res ?? data` (`:2157`), `runResult` (`:2208`) and `stopSending` (`triggers.ts:1777`).
- `vi.resetModules()` per test (`scriptings.timeCap.test.ts:121,133`) gives each test a fresh record set.

## Evidence

| what | command / source | result |
|---|---|---|
| base suite | `node C:\Projects\RisuAI\node_modules\vitest\vitest.mjs run src/ts/process/scriptings.timeCap.test.ts` from the worktree (the worktree has no `node_modules`; the parent checkout's resolve) | exit 0, 22/22 passed, log `...\gate1r1\base-timecap.log` |
| D1/D2 diagnostic (EXECUTED, base) | same runner with `--dir <scratch>` on `...\gate1r1\scratch\diag.test.ts` (absolute-path mocks of the timeCap rig) | D1: 4 editDisplay calls, 4 toasts, outputs unchanged. D2: 4 toasts. The D1 engines assertion failed because the `wasmoon` mock did not attach outside the root (rig artifact, see F1). Log `...\gate1r1\diag.log` |
| await audit | `Select-String` on `scriptings.ts` awaits with an 8-15 / 16-space indent in `:248-1395` | only `:289` is on the setup path |
| tree after runs | `git status --short` | unchanged (only the session's own files) |

Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\1824` at `9414cad1c`, Node v24.19.0, vitest 4.1.12 (parent checkout's `node_modules`), Windows 11. The P1-P3 race outcomes are REASONED; none of the plan's reproducers or mutants was run (the plan marks them DESIGNED, NOT DEMONSTRATED).

## Rebuttals from the previous round
None (round 1).

## Simpler path (advisory, MC-777)
None found. The P2/P3 guards exist because each mode has its own mutex and engine map. Cross-mode concurrency is the only way a second engine of the same code can reach its chunk. A shared per-code lock or a rewrite would cost more than two short checks. Dropping P2/P3 and accepting a rare second trip is the only simpler option, and it departs from MC-10732's "once per back-off". F7 slightly simplifies the lifecycle (no surviving I-8 engine).

## Artifacts (outside the repository)
- `C:\Users\yor42\AppData\Local\Temp\risu-1824\gate1r1\result.md` (this file)
- `C:\Users\yor42\AppData\Local\Temp\risu-1824\gate1r1\base-timecap.log`
- `C:\Users\yor42\AppData\Local\Temp\risu-1824\gate1r1\diag.log`
- `C:\Users\yor42\AppData\Local\Temp\risu-1824\gate1r1\scratch\diag.test.ts`

Possible side effect: the vitest runs may have updated vite or vitest caches under the parent checkout's `node_modules`. No repository file was written.
