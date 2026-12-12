STATUS: PLAN READY

# #1824 plan v2: back off a trigger-Lua code after any cap trip until its text changes or the app restarts

## Summary
- Revision after Gate 1 r1 [REJECT] (F1 substantive, F2-F9 editorial). Scope follows MC-10733: every cap trip records the code (chunk, handler, edit listener, stray continuation). The record is a module-level `Set<string>` of exact code text, never cleared, keyed and lived as in v1 (MC-10731).
- New write site: `installLuaTimeCap` gets an optional `onTripSync` callback. The hook calls it synchronously at the single point every trip passes through (`tripped = true`), whether or not a run holds the slot. `runScripted` passes `() => trippedCodes.add(code)` at engine build. The v1 chunk-slot write is dropped. `luaTimeCap.ts` gains about 8 lines; `runLuaChunk` is untouched (U-11 parity), and the hook still closes nothing (#1718 I-13).
- The toast is posted only by the trip that adds the code, so there is one toast per code per app run with no exception (MC-10732/10733).
- Skip checks: P0 (no factory build), P1 under the mode mutex. P1 now also closes and forgets this mode's cached state of the code (F7 adopted). There are three race guards: P2 after `createEngine`, P3 in the chunk's `stopped`, and a new P4 between the chunk's end and the handler call. They make concurrent first trips cost one trip.
- The skip result equals the no-handler result. It takes the defaulted local `data` (F6).
- Files: `luaTimeCap.ts` (+8), `scriptings.ts` (about +60/-5), `luaTimeCap.test.ts` (U-14), `scriptings.timeCap.test.ts` (T-3, T-10, T-14 and T-15 change; T-B1..T-B13, T-C1..T-C4 and T-C3b are new). No string, locale or persisted change. No open product question.
- One device row (DV-1824-12) needs a new synthetic fixture card. The session builds it from the existing generator (recipe below).

## Requirements and scope
Settled (not reopened):
- MC-10731: skip the exact code in every mode and chat until its text changes or the app restarts.
- MC-10732: the existing `luaTriggerStopped` toast, once per code; skipped calls are silent; no new strings.
- MC-10733: every cap trip of a code records it (chunk, handler such as `onInput`/`onOutput`, edit listener, stray continuation). The key is the exact text, the lifetime is the app run, there is one toast per code, and "action carries on" applies to the tripped call only.
- OQ-1: no cap on the record. The maintainer accepted the recommended default; R2 names the growth case.
- MC-10440..10443 and 10445..10449 stand, and Python is unchanged.

In scope: the Lua path of `runScripted` (`S` = `src/ts/process/scriptings.ts`) for every mode (`input`, `output`, `start`, `onButtonClick`, `onFormSubmit`, the four edit modes, and manual/display names through the default branch), plus one optional callback in `src/ts/process/luaTimeCap.ts`.

Out of scope: non-trip chunk errors (#1802 L-1); Python; a per-card switch; cutting off a handler already running when the record is written (see I-1 (a)).

## Approach and stages
Single stage (Stage 1, one PR).

1. Record (S, near `luaCallsInFlight` S:204): `const trippedCodes = new Set<string>()`. The comment states the invariant: module lifetime, exact text, Lua only, written only by a cap trip, never cleared.

2. Trip callback (`luaTimeCap.ts`):
   - `installLuaTimeCap(engine, options: { onTrip: () => void, onTripSync?: () => void })`.
   - In the hook, inside `if (!tripped && now - start > LUA_CALL_BUDGET_MS)` and right after `tripped = true`: `if (options.onTripSync) callListener(options.onTripSync)`. This comes before the slot and before `rejectSignal`.
   - Doc: "runs synchronously inside the hook at the trip, once per cap, whether or not a run is armed; it must only record state: no close, no Lua call".
   - The cap latches at most one trip, so the callback runs at most once per engine. `armRun`, `settleLuaCall` and `runLuaChunk` are unchanged.

3. Wiring at engine build (S:293-295): `let addedRecord = false` and
   ```ts
   installLuaTimeCap(luaEngine, {
     onTripSync: () => { addedRecord = !trippedCodes.has(code); trippedCodes.add(code) },
     onTrip: () => { if (addedRecord) alertToast(language.luaTriggerStopped(builderName)) },
   })
   ```
   - `code` is `runScripted`'s parameter. An engine only ever runs the code it was built for: it is keyed by `code` (S:1744) and rebuilt when `code !== state.code` (S:277-289).
   - One site covers all four trip kinds. The record exists before any microtask or task runs after the trip, so any later `stopped()`, P1, P2 or P4 evaluation sees it.

4. Why this write site (brief item 1). Three options were compared:
   - (a) A cap option fired inside the hook (chosen). Every trip passes through one line, synchronously, including a stray continuation that trips when no run is armed.
   - (b) Extending the `armRun` slot over the whole run, with `armRun(() => { revokeAccess(); record })` for the handler and a record-only arm for the chunk. This covers the chunk and the handler, but not a stray: the run's `finally` disarms the slot, so nothing holds it when a script-built callback trips later. A stray would need a second mechanism:
     - In `onTrip`: that callback is a microtask queued after the trip's signal reactions. Another engine of the same code whose one-hop wake was queued during the tripping stretch then evaluates `stopped()` before the record exists, resumes and trips again. T-C3b is built to show this.
     - At the next call's stray check (S:255): too late, and it only runs for the stray's own mode.
     So (b) means two mechanisms, and the stray one is late.
   - (c) Recording in the `runScripted` catch blocks: the same lateness as v1's M10. Strays never reach them.

   Cost of (a): about 8 lines in `luaTimeCap.ts`. U-11 (the parity of `doString` and `runLuaChunk`) does not touch the hook. U-10 (slot order) is unchanged, and U-14 pins the new callback. #1718 I-12/I-13 hold, because the callback only adds to a Set.

5. A helper `forgetLuaState(modeRecord, code)` closes and removes this mode's state of the code, if present: `states.get(code)` with no LRU refresh, `closeEngineState`, `states.delete(code)`. P1 to P4 use it. It runs only under the mode mutex (I-13) and touches no other state.

6. P0 (S:243-245): `if (type === 'lua' && !trippedCodes.has(code)) await ensureLuaFactory()`. The record is never cleared, so a code recorded at P0 is still recorded at P1. `luaCallsInFlight++` (S:240) and the outermost `finally` stay unchanged.

7. P1 (inside `runExclusive`, after the abort check S:250-252, before `resolveEngineState` S:253): `if (type === 'lua' && trippedCodes.has(code)) { forgetLuaState(modeRecord, code); return backedOffResult(mode, data, chat, arg.origin, arg.measureSink) }`.
   - The skip inserts no state, refreshes no recency and evicts nothing.
   - It still takes its mutex turn.
   - The cached state it closes is one of three: an engine whose chunk once succeeded here (v1's I-8 engine), an engine that tripped as a stray, or the empty state a handler or chunk trip left (the close clears `code` but leaves the map entry).

8. P2 (straight after `ScriptingEngineState.engine = await factory.createEngine(...)`, S:289, the only await on the Lua path between P1 and the chunk): if the code is recorded, `forgetLuaState` and return the skip. The install, the declarations and the chunk do not run.

9. P3: the chunk's `stopped` becomes `() => { if (chunkCap?.tripped) return true; if (trippedCodes.has(code)) { backedOffMidChunk = true; return true } return false }`, with a run-local `let backedOffMidChunk = false`. In the catch (S:1373):
   - The condition `if(!chunkCap?.tripped && !backedOffMidChunk) throw error` keeps the rethrow branch byte-identical to base for other errors.
   - If `backedOffMidChunk` is set: `forgetLuaState` and return the skip.
   - If the cap tripped: the existing tail, unchanged.
   - `stopped` is evaluated only after an await (`luaTimeCap.ts:194`), so a running stretch is never cut.

10. P4 (new, after the existing abort check S:1395, before `accessKey` S:1398): `if (ScriptingEngineState.type === 'lua' && trippedCodes.has(code)) { forgetLuaState(modeRecord, code); return backedOffResult(...) }`.
    - It closes the gap from the chunk's last resume to the handler call (the `settleLuaCall`/`runLuaChunk` resolution hops). There, a sibling engine's continuation can trip and record.
    - Nothing awaits between P4 and the handler's `call()`: `settleLuaCall` calls it synchronously, so the S:1392-1394 rule still holds.
    - On a cached engine P4 is redundant with P1, and harmless.

11. `backedOffResult(mode, data, chat, origin, measureSink)`:
    - Returns `{ stopSending: false, chat: origin ? (createRunSubject(origin).resolve()?.chat ?? chat) : chat, res: isEditMode(mode) ? data : undefined }`.
    - `data` is the local `arg.data ?? ''` (S:231), never `arg.data` (F6).
    - For an edit mode under `MEASURE` with a sink, it sets `outcome = 'skip'`.
    - It mirrors S:1466-1471 and S:1566-1571.

12. S:255-257 (the stray close in `resolveEngineState`'s caller) is kept unchanged. Under P1 it is unreachable for Lua, because every tripped cap recorded its code. It stays as a guard; deleting it is an equivalent mutant.

13. Tests (below). The implementer confirms by reading that no await lies between `createEngine` and the chunk's first resume other than `createEngine` itself (Gate 1 r1 checked this with an indentation grep).

## Expected files
- `src/ts/process/luaTimeCap.ts`: about +8/-1 (option type, doc, one call).
- `src/ts/process/scriptings.ts`: about +60/-5 (record, wiring with the toast gate, `forgetLuaState`, `backedOffResult`, P0-P4, catch condition).
- `src/ts/process/luaTimeCap.test.ts`: U-14, about +30.
- `src/ts/process/scriptings.timeCap.test.ts`: T-3, T-10, T-14 and T-15 amended; T-B1..T-B13, T-C1..T-C4 and T-C3b new. Rig additions (about +420/-15):
  - a factory construction counter;
  - an optional gate on `createEngine`;
  - `rig.costMs` for the `risuChatParser` mock (default 0.1);
  - `rig.onCross`, called once when the clock first passes 5000 ms;
  - `rig.gates`, a queue of deferreds behind a global `__rigGate` that `RecordingLuaFactory.createEngine` sets on each engine and that returns a native promise. INFERENCE: `luaCodeWrapper` (S:1923) does not clear unknown globals; the implementer confirms.
  - `runLuaEditTrigger` imported from the module.
- Unchanged: `scripts.ts`, `triggers.ts`, `scriptings.engineCache.test.ts`, `scriptings.chatReaders.test.ts`, locales.
- Records (session, not designer): `Agents/mc/1824.md`, `Agents/stages/1824/**`.

## Invariants and compatibility
- I-1 (F3) After the record is written, no call of that code starts a chunk stretch or calls a handler, if it has not already done so:
  - calls reaching the mode mutex later (P1);
  - calls inside `createEngine` (P2);
  - calls suspended in their chunk (P3, no later resume);
  - calls between the chunk's end and the handler call (P4).

  Not covered, as in-flight work:
  - (a) A handler already called before the record keeps running its later stretches, with its valid access id. Example: an `async` `onOutput` suspended in `sleep` in another mode resumes after the trip. If it runs away, it trips silently (I-9) and its engine closes (S:1519-1522). This is consistent with MC-10731 "handlers get no call": the call happened before the record.
  - (b) Script-built continuations of an open engine of that code can run until that engine is closed. Those engines are cached in modes not called since the record. They close at the next call in their mode (P1), at LRU eviction or at the idle release.
- I-2 Every cap trip of an engine writes the record synchronously in the hook (onTripSync): chunk, handler, edit listener, stray, sibling callback. These never write it: a non-trip chunk error (rethrow), a handler error that is not a trip, an abort, Python. This replaces v1's chunk-only I-2 (MC-10733).
- I-3 The record lives for the module lifetime. `releaseIdleLua`, eviction, `closeEngineState`, `forgetLuaState` and engine-map deletion never touch it.
- I-4 The key is the exact `code` string: no trimming, hashing, mode, character or chat. A one-byte edit is a different script.
- I-5 The skip result equals the no-handler result of the same mode and arguments, with `data` defaulted to `''`.
- I-6 `luaCallsInFlight` keeps its pattern. The skip counts. With a factory present, a skip re-arms the idle timer; without one, no timer starts.
- I-7 (F2) A skip keeps its mutex turn, and trigger lists stay sequential (`runLuaEditTrigger` S:2132-2157, `runLuaInteractionTrigger` S:2192, `triggers.ts` `triggerlua`). Other scripts therefore run in the same order within each trigger list and see the same data. P0 removes one awaited no-op before the mutex. Across concurrently fired passes, a skip may take its turn one microtask earlier; it runs no Lua and has no effect, so no script can observe its position.
- I-8 (F7) Under its own mode mutex, a call of a recorded code (P1-P4) closes that mode's state of the code and removes it from the map. A trip never closes another mode's engine: that would happen from the hook or without that mode's mutex (I-13).
- I-9 Exactly one toast per code per app run: only the trip whose onTripSync added the code posts it. Later trips of a recorded code are silent; I-1 (a)/(b) are the only ways they still occur. P2-P4 keep a second trip from happening in the covered windows.
- I-10 #1718 I-12/I-13 hold:
  - The hook only adds to a Set.
  - P1-P4 close under the mode mutex: P1 before any Lua, P2 on an engine that never ran Lua, and P3 after `runLuaChunk` rejected, past an await.
  - P4 closes an engine whose chunk completed, under the mutex after an await.
  - `runLuaChunk` still checks `isClosed`.
- I-11 (F9) Compatibility:
  - No persisted, `.bin`, `.rtb` or store2 change (MC-223/350/774 not engaged).
  - Upstream cards (MC-175) keep their Lua API.
  - Script-visible consequence (accepted, MC-10731/10733): after any trip of a code, every handler of that code stops being called for the app run, until the text changes. That covers `onInput`, `onOutput`, `onStart`, `onButtonClick`, `onFormSubmit`, `listenEdit` listeners and manual triggers.
  - Because the key is the text, one trip disables byte-identical code in every character and module. A shared module script that trips once in one large chat is off everywhere for the run.
  - Before, a later call could succeed when the cost depended on state such as chat length. Upstream has no cap, so such a card runs slowly there but keeps working.

## Acceptance scenarios
- A1 One trip per code across modes after a chunk trip: later `editInput`, `editRequest`, `editOutput`, `editDisplay` x3, `output` and `start` calls build no engine, run no Lua, post no toast and return the no-handler result.
- A2 The skip result equals a no-handler script's result per mode, including `data` undefined in an edit mode giving `''`.
- A3 The skip persists across chats and characters with identical code.
- A4 A changed code string runs again and may trip again, with its own toast.
- A5 `releaseIdleLua` does not clear the record; a skip after a release builds no factory; a skip leaves the counter balanced.
- A6 A handler trip records: later calls of that code in every mode are skipped, and there is one toast (MC-10733; reverses v1's A6).
- A7 A non-trip chunk error is unchanged: it rejects in every mode and is not recorded.
- A8 A non-tripping script in the same trigger list is unaffected in order and output.
- A9 Concurrent first trips cost one trip: same mode queued (P1); other mode in `createEngine` (P2); other mode suspended in its chunk (P3), including a one-hop wake queued during the tripping stretch; other mode between chunk end and handler (P4).
- A10 A skip takes no engine-cache slot and closes only its own code's state.
- A11 An edit-listener runaway costs one trip per code, not one per rendered message.
- A12 A stray trip (handler-scheduled or chunk-scheduled) records; the toast still names the engine's builder.
- A13 A trip of an I-8 engine of a recorded code posts no second toast.
- A14 Device rows DV-1824-1..12.

## Required tests
All new and amended reproducers are DESIGNED, NOT DEMONSTRATED.
- Pre-fix base: origin/main `9414cad1c`.
- Command: `node node_modules/vitest/vitest.mjs run src/ts/process/scriptings.timeCap.test.ts src/ts/process/luaTimeCap.test.ts` from the worktree.
- Fixtures run real wasmoon through the existing rig (the producer is the real engine plus the mocked clock), each with a distinct code tag.
- "Trips" are counted from `risuChatParser` calls: one trip of `RW` is about 50,001 calls, so a bound of < 75,000 means one trip.

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| T-3 (amended) | A1 | regression reproducer | second `input` call rebuilds and trips: engines 2 (expected 1), 2 toasts (expected 1) | existing code; second call: `res` undefined, engines 1, one toast |
| T-14 (amended, renamed "a handler-tripped code is skipped") | A6 | regression reproducer | engines 2, toasts 2 (expected 1, 1) | existing code; second call `res` undefined |
| T-15 (amended) | A6 | regression reproducer | second call rebuilds: engines 2 (expected 1) | existing code |
| T-10 (rewritten) | A12, I-8 | regression reproducer | BOB with the same code gets `'ok'` (expected undefined), engines 2 (expected 1), toasts [Alice, Bob] (expected [Alice]) | ALICE `'ok'`, pause 600 ms, toast [Alice]; BOB same code: `res` undefined, engines 1, engine 0 closed (P1); pause; toasts [Alice]; BOB with `code + ' v2'`: `'ok'`, engines 2, pause, toasts [Alice, Bob] (builder naming kept) |
| T-B1 | A1 | regression reproducer | engines 9, toasts 9, edit `res` undefined | as v1: `${RW} function onInput(id) return 'ok' end listenEdit('editDisplay', ...)`; input, editInput, editRequest, editOutput, editDisplay x3, output, start |
| T-B2 | A2 | regression reproducer (edit rows); other rows are guards (pass before and after) | edit-mode skip `res` undefined, not `data` / `''` | per mode: skip vs no-handler script (`local x = 1 -- tag`), same arguments; plus an edit row with `data` undefined: expected `''` (F6) |
| T-B3 | A3 | regression reproducer | engines 2, toasts 2 | trip as ALICE; same code as BOB, new chat, two modes |
| T-B4 | A4 | compatibility guard (passes before and after) | n/a | `code` then `code + ' '`: engines 2, toasts 2 |
| T-B5 | A5, I-6 | regression reproducer | factories 2 and a second toast | fake `setTimeout`/`clearTimeout` (as engineCache TT1); trip X in `input`; OK Y in `output`; X in `editDisplay` (skip: engines unchanged, factories 1); `advanceTimersByTime(IDLE+1)`; Y's engine closed (release ran); X in `input`: factories 1, no new engine, toasts 1. Microtask flush, not `pause` |
| T-B6 | A10, I-8 | regression reproducer | cached `onOutput` runs: `res === 'ok'` | `rig.costMs = 0`: code in `output` (chunk OK, cached); `costMs = 0.1`: same code in `input` trips; `output` again: `res` undefined, engine 0 closed (F7), toasts 1 |
| T-B7 | A10 | regression reproducer | skipped X inserts a state and evicts the oldest of FLOOR engines | fill mode M with FLOOR OK scripts; trip X in N; X in M: all FLOOR engines open |
| T-B8 (inverted) | A6 | regression reproducer | `output` returns `'ok'` (expected undefined); `input` trips again (toasts 2) | `function onInput(id) ${RW} end function onOutput(id) return 'ok' end`: input trips; output skipped; input skipped; toasts 1, engines 1 |
| T-B9 | A7 | compatibility guard (passes before and after) | n/a | `error('boom') -- tag`: `input` rejects, `output` rejects, no toast |
| T-B10 | A8 | regression reproducer (toast/engine part); output part is a guard | X re-trips once per pass: toasts 3 (expected 1), X engines 3 (F5) | trip X in `editDisplay`; `runLuaEditTrigger(char{[X, Y]}, 'editdisplay', 'base')` and `[Y, X]`, Y appends `'+Y'`: `'base+Y'` both orders; toasts 1; Y's engine built once |
| T-B11 | A13, I-9 | regression reproducer | the I-8 engine's stray posts a second toast (toasts 2) | `function onOutput(id) sleep(id, 200):next(function() ${RW} end):catch(function() end) return 'ok' end function onInput(id) ${RW} end`: output `'ok'`; input trips (toast 1); pause 600 ms: toasts 1 |
| T-B12 | A11 | regression reproducer (base behaviour observed by Gate 1 r1 diagnostic D1: 4 toasts; this test not run) | toasts 4, engines 4 (expected 1, 1) | `listenEdit('editDisplay', function(id, v) ${RW} return v end) -- tag`; four `runLuaEditTrigger(ALICE{triggerscript:[it]}, 'editdisplay', 'msgN')`: outputs `msg0..msg3`, toasts 1, engines 1 |
| T-B13 | A12 | regression reproducer | engines 2 and toasts 2 after the second pause | chunk `hash('', 'x'):next(function() ${RW} end):catch(function() end) function onInput(id) return 'ok' end`, `hasher` resolves after 200 ms: input `'ok'`; pause 600 ms (stray trip, toast 1); `editDisplay` call: `res` = data, engines 1; `input`: `res` undefined, engine 0 closed; pause 600 ms: toasts 1 |
| T-C1 | A9 P1 | regression reproducer | second queued call rebuilds and trips: toasts 2, engines 2 | `Promise.all([run('input', code), run('input', code)])`: engines 1, toasts 1, parser calls < 75,000. Kills M7 only while P2 is present (F5) |
| T-C2 | A9 P2 | regression reproducer | B runs its chunk: parser calls about 2x | createEngine gate: B (`editDisplay`) first, held at the gate; A (`input`) trips; open gate: B returns the skip, B's engine closed, parser count unchanged after the gate, toasts 1 |
| T-C3 | A9 P3 | regression reproducer | B resumes and trips: parser calls about 2x | as v1 (`hash` deferreds, `rig.onCross` resolves B's): B's result is the skip, B's engine closed, toasts 1, 0 unhandled, `closedCalls` 0 |
| T-C3b | A9 P3, write timing | regression reproducer | B resumes and trips | code `local h = __rigGate():await() if h == 'loop' then ${RW} end function onInput(id) return 'ok' end -- tag`; B (`editDisplay`) takes gate 1, A (`input`) gate 2; resolve gate 2 `'loop'`; `rig.onCross` resolves gate 1 `'loop'` (B's one-hop wake queued inside A's stretch, before A's trip microtasks): B's result is the skip, parser calls < 75,000, toasts 1. Ordering REASONED (R6) |
| T-C4 | A9 P4 | regression reproducer | B calls `onOutput`: `res === 'ok'` (expected undefined) | same gate code with `function onOutput(id) return 'ok' end`; B (`output`) gate 1, A (`input`) gate 2; wait until both gates are taken; resolve gate 1 `'fine'` then gate 2 `'loop'` synchronously: B's chunk ends, A's wake runs and trips before B's settle hops; B returns the skip; toasts 1. Ordering REASONED |
| U-14 (`luaTimeCap.test.ts`) | I-2 write timing | regression reproducer (the option does not exist on base: the callback is never called. That is a missing-behaviour failure, not an import failure) | `onTripSync` not called | `installLuaTimeCap(engine, { onTrip, onTripSync })` with no slot armed; `queueMicrotask(() => flag = true)` before a synchronous `settleLuaCall(cap, () => func('id'))` of a runaway handler; `onTripSync` called once, `flag` false at that moment; order `['sync', 'slot', 'signal']` with a slot armed in a second engine; a second runaway on the same cap does not call it again |

Existing tests whose meaning changes, listed explicitly:
- T-3, T-10, T-14 and T-15 (above).
- Unchanged and still passing before and after (compatibility guards):
  - T-1, T-5 and T-17: their next call uses different text.
  - T-8: `under` and `over` differ.
  - T-2, T-4, T-6, T-7, T-9/T-9b, T-11/T-11b, T-13, T-15b, T-15c (a single call; the chunk trip now also records), T-16/T-16b, T-17b.
  - U-1..U-13: `onTripSync` is optional.
  - Every `scriptings.engineCache.test.ts` test: no test trips. TT8b's abort return sits before P1.
- `scriptings.chatReaders.test.ts`: unchanged; see R5.

## Mutants to kill
| mutant | breaks | must fail |
|---|---|---|
| M1 record never written (`onTripSync` no-op) | I-1 | T-3, T-14, T-B1, T-C1 |
| M2 `releaseIdleLua` clears the record | I-3 | T-B5 |
| M3 key trimmed/normalised | I-4 | T-B4 |
| M4 key includes mode | I-4 | T-B1, T-B8 |
| M5 key includes char/chat | I-4 | T-B3 |
| M6a P1 inside `code !== state.code` | I-1 | T-B1 (engines), T-B6 |
| M6b P1 after `resolveEngineState` | A10 | T-B7 |
| M7 entry check only, no P1 under the mutex | I-1 | T-C1 (engines 1; P2 builds and closes a second engine, F5) |
| M8 P2 missing | A9 | T-C2 (parser count) |
| M9 P3 missing | A9 | T-C3, T-C3b |
| M10a record written in `onTrip` (microtask) instead of `onTripSync` | I-2 timing | T-C3b |
| M10b record written in `runScripted` after the settle (chunk catch / S:1519 branch) | I-2 | T-C3, T-B11, T-B13, T-10 |
| M11 P0 missing | I-1 | T-B5 (factories 2) |
| M12 only chunk trips record (v1's chunk slot) | I-2 (MC-10733) | T-14, T-B8, T-B12, T-B13, T-10 |
| M13 any chunk error records | I-2 | T-B9 |
| M14 skip edit `res: undefined` | I-5 | T-B1, T-B2 |
| M15 skip `stopSending: true` | I-5 | T-B2 |
| M16 P3 catch rethrows | A9 | T-C3 (rejects) |
| M17 entry skip return placed after `luaCallsInFlight++` but outside the `try` (counter never decremented; F5) | I-6 | T-B5 (Y stays open: release refused) |
| M18 toast not gated (every trip toasts) | I-9 | T-B11 |
| M19 P4 missing | A9 | T-C4 |
| M20 P1 without `forgetLuaState` | I-8 | T-B6, T-10, T-B13 (engine 0 open) |
| M21 `forgetLuaState` refreshes or closes other states | A10 | T-B7 |
| M22 helper given `arg.data` | I-5 | T-B2 (undefined-data row) |
| M23 `luaTimeCap` defers `onTripSync` (queueMicrotask) | I-2 timing | U-14, T-C3b |

Equivalent, not required:
- the order of `onTripSync` relative to the slot inside the hook (both synchronous; neither reads the other);
- deleting the S:255-257 stray close (unreachable for Lua under P1);
- the `chat` expression for an origin call (no production reader of `.chat` on these results: `triggers.ts` reads `stopSending`, `runLuaEditTrigger` reads `res`, `messageActions.svelte.ts` tests truthiness). It is checked by reading.

## Device rows
Note 9. MEASURE build of the PR head. Fixture `%TEMP%\risu-1824\fx6272\runaway1718.bin` for rows 1-11; the new fixture for row 12. Drivers in `%TEMP%\risu-1824\p`.
- Correctness is binding: the send completes, chat +2 per send, no crash, notice text unchanged, rendered text unchanged.
- Times are soft (MC-7895). Acceptance is the trip count, read as long tasks that are multiples of 5.0 s.

| id | row | expected after the fix (before) |
|---|---|---|
| DV-1824-1 | RUNAWAY_CHUNK open chat, launched on another chat | one ~5.0 s task, notice once (25.4 s) |
| DV-1824-2 | RUNAWAY_CHUNK two sends after DV-1 | no Lua task >= 1 s, reply, chat +2 each, no new notice (80.7 s) |
| DV-1824-3 | RUNAWAY_CHUNK_SIBLING open + two sends | as DV-1/2 (25.2 s / 80.7 s) |
| DV-1824-4 | launch into the CHUNK chat (last chat) | one ~5 s task at launch (35.3 s); the next send clean |
| DV-1824-5 | force-stop and relaunch into the CHUNK chat | one trip again (module lifetime) |
| DV-1824-6 | OK_CONTROL last chat, 2 launches x 2 sends | unchanged: no task >= 500 ms, no notice |
| DV-1824-7 | RUNAWAY_SYNC open + two sends | open ~0.2 s; send 1: one ~5 s task, notice; send 2: clean, no notice, reply, chat +2 (before: ~5.2 s per send) |
| DV-1824-8 | RUNAWAY_ASYNC open + two sends | as DV-7 (before: one trip per send) |
| DV-1824-9 | force-stop and relaunch, RUNAWAY_SYNC send | one trip again |
| DV-1824-10 | CHUNK trip, then switch to OK_CONTROL and send | clean sends; carried-over notice as before |
| DV-1824-11 | CHUNK trip, 5 min 30 s idle (release), send in the CHUNK chat | no trip |
| DV-1824-12 | RUNAWAY_EDITDISPLAY (new card): open chat, then two sends | open: one ~5 s task, notice once, the 4 messages render unchanged; sends: no Lua task >= 1 s, reply renders unchanged, chat +2 (before: REASONED about one trip per rendered message, never measured on device) |

Fixture for DV-12 (built by the session, not by the designer):
1. Copy `%TEMP%\risu-devbatch2\fixture-runaway\gen-runaway.mjs` to a new scratch directory `%TEMP%\risu-1824\fx-edit\`.
2. In the copy, append to `LUA` after `OK_CONTROL`: `RUNAWAY_EDITDISPLAY: "listenEdit('editDisplay', function(id, value)\n  while true do end\n  return value\nend)\nfunction onInput(id)\n  return nil\nend"`. Appending keeps the five existing characters in the same order and with the same uuids. The persona and preset uuids shift, which affects nothing.
3. Change the output name to `runaway1824.bin`.
4. Run it with `MOCK_URL=http://127.0.0.1:6272/v1/chat/completions`.
5. Re-decode it with an adapted `verify.mjs` that expects 6 characters.

The trigger stays type `input` with a `triggerlua` effect: `runLuaEditTrigger` runs every trigger whose first effect is `triggerlua` (S:2137), and the card's `onInput` returns nil. The four RUNAWAY rows and OK_CONTROL can then run from this one file. Rows 1-11 may keep the old file.

## Risks and trade-offs
- R1 A legitimate code that trips once stays off for the run. With MC-10733 this now includes a slow handler on a large chat or a throttled phone, not only the chunk. The margin is about 24x (TL-1 worst legitimate call 210 ms). Accepted (MC-10731/10733); the toast tells the user once.
- R2 (F8) Memory. The record keeps each distinct tripped text. The realistic growth case is edit-and-retry on a large broken script: every saved version that trips again is kept for the run. A non-Latin-1 string costs 2 bytes per character, and the Set holds the string itself, a reference while the database still holds it. Each entry costs a visible 5 s trip. Maintainer default: no cap (OQ-1). A count cap would bound it without per-call hashing; a content digest would hash the whole string on every call.
- R3 An engine of a recorded code in a mode not called since the record stays open until P1 of that mode, eviction or the idle release (I-1 (b)). A skip with a factory re-arms the idle timer.
- R4 #1802 overlap: P3 edits the chunk catch next to #1802's line, so a merge conflict is likely. Reviewer checks:
  - The rethrow branch for a non-trip, non-backed-off error is byte-identical to base.
  - `ScriptingEngineState.code = code` (S:284) stays where it is.
  - P2-P4 end in `forgetLuaState`, so they never leave a half-initialised engine.
  - A later #1802 fix must keep the `backedOffMidChunk` branch returning the skip.
- R5 `scriptings.chatReaders.test.ts` on a slow PC: a trip there now skips that code's later calls in the same file. Tags are unique per test, so the failure stays in the test that tripped, which fails on base too. CI is the authority.
- R6 T-C3, T-C3b and T-C4 depend on microtask order:
  - T-C3b: a one-hop wake queued during A's stretch runs before A's trip microtasks.
  - T-C4: B's settle hops are queued after A's wake.
  If the demonstration shows a mutant survives, the test needs another trigger point; the gate decides. T-C3b and T-C4 also need `__rigGate` to survive `luaCodeWrapper` (INFERENCE).
- R7 `luaTimeCap.ts` changes (one option). U-11 parity and the hook's no-close rule are untouched; U-14 pins the new call.

## Finding dispositions
- F1 ADDRESSED. The maintainer extended the scope (MC-10733):
  - Every trip kind records through one synchronous site (Approach 2-4).
  - I-2 is rewritten; M12 and T-B8 are inverted; T-14 and T-15 are amended.
  - T-B12 (edit listener, the Gate's D1 shape) and T-B13 and T-10 (strays) are added.
  - DV-7 and DV-8 now expect the second send clean; DV-12 is added.
- F2 ADDRESSED. I-7 now reads "same order within each trigger list and the same data", with the cross-pass microtask note.
- F3 ADDRESSED. I-1 now names its guards and exceptions (a) in-flight handlers and (b) continuations of open engines. The new P4 narrows the gap between chunk end and handler.
- F4 ADDRESSED. The record no longer depends on a slot or a disarm point, so v1's sentence and its armed-window definition are gone. A trip in the gap the Gate found records through `onTripSync` like any other.
- F5 ADDRESSED:
  - M7 lists only T-C1 and states its dependency on P2.
  - M17 is redefined as a real imbalance, killed by T-B5's release assertion.
  - T-B10's base expectation is 3 toasts and 3 X engines.
- F6 ADDRESSED. `backedOffResult` takes the defaulted local `data`; T-B2 has an undefined-data edit row; M22.
- F7 ADDRESSED (adopted). P1-P4 close and remove their mode's state of the code (`forgetLuaState`).
  - Consequence: v1's I-8 engine and any tripped stray engine are freed at the first later call in that mode, and the empty state left by a trip is removed.
  - T-B6 inverts ("engine 0 closed").
  - Engines in modes never called again remain until eviction or release (R3).
  - v1's I-9 exception is closed by the toast gate, not by this close.
- F8 ADDRESSED. R2 names the edit-and-retry case. OQ-1 is settled (no cap) per the brief.
- F9 ADDRESSED. I-11 states the cross-character and cross-module reach.

## Premises
- REOPENED (this revision, base `9414cad1c`, worktree clean apart from the session's own records):
  - `luaTimeCap.ts` whole: there is one trip latch; the slot and `rejectSignal` are synchronous in the hook; `onTrip` is queued with `queueMicrotask`; `stopped` is checked only after an await.
  - S:190-310: counter, P0/P1 sites, the S:255 stray close, `code` set at S:284, `createEngine` at S:289, the install at S:293.
  - S:1340-1590: chunk catch; S:1392-1418 abort check and `armRun(revokeAccess)`; the no-listener `res = data`; the handler-trip close at S:1519-1522; the outer `finally`.
  - S:1600-1765: `noteLuaCallExit`, `releaseIdleLua`, `closeEngineState` clears `code` but not the map entry, `resolveEngineState` LRU.
  - S:66-71 `currentChatFor`; S:779-781 the `hash` async wrapper; S:1923 `luaCodeWrapper` head; S:2099-2209 edit and interaction loops (every `triggerlua` trigger, sequential).
  - `scriptings.timeCap.test.ts` whole; `luaTimeCap.test.ts` 60-279; the test outlines of `scriptings.engineCache.test.ts` and `chatReaders`; `gen-runaway.mjs` and `NOTES.md`; Findings; MC-10730..10733; the Gate 1 r1 verdict.
- INHERITED FROM SIZING / v1 (Gate 1 r1 checked):
  - On the Lua setup path, `createEngine` is the only await before the chunk (Gate indentation grep).
  - `createRunSubject` costs one `resolutionCount` increment.
  - `triggers.ts` reads only `stopSending`; `messageActions.svelte.ts` reads truthiness.
  - Mutex FIFO.
  - Note 9 measurements and trip counts; SYNC pays one trip per send on base; the fixture's `input` trigger reaches `runScripted` in mode `input`.
- INFERENCE (the implementer confirms):
  - `luaCodeWrapper` keeps the rig's `__rigGate` global.
  - wasmoon's `:await()` yields the native promise itself, so the T-C3b and T-C4 wake is one hop.
  - wasmoon `createEngine` resolves through microtasks only.

## Open items
- No open product question. MC-10733 settles scope, key, lifetime and the toast. The toast gate implements "same single toast per code"; it is not a new choice.
- The session builds the DV-12 fixture (recipe above) and records its sha256. If the session prefers not to add a device row, DV-12 can be replaced by T-B12 alone. The orchestrator decides.
- Artifacts: `C:\Users\yor42\AppData\Local\Temp\risu-1824\design-n1824\plan-v2.md` (this file). No other scratch written. Nothing was written in the repository.
