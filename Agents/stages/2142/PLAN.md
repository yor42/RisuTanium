STATUS: PLAN READY, OPEN PRODUCT QUESTIONS

Intended path: `C:\Projects\RisuAI\.claude\worktrees\yield2142\Agents\stages\2142\PLAN.md`. The write-scope hook refused that repository Write ("Write/Edit denied: invalid or ungranted request; role=designer"). This copy is in scratch; the Orchestrator can copy it into place.

## Summary
- #2142, Tier 2. Yield to the event loop between the `triggerlua` runs of one `runTrigger` pass. A 50 ms budget limits it to chains whose runs are long; there is no batching, dedup or skipping, and the order, inputs and results stay the same.
- **STOP finding (Q3):** no seam in `triggers.ts` can guarantee that "no other writer touches the chat or variables between two runs". The send lock does not cover several same-chat writers: risu-trigger/risu-btn manual clicks, message edit/remove/shift-truncate, the DevTool variable editor, and a Send during a manual chain. Today a pure-compute chain runs as one task (0-2 ms gaps, findings sec. 3), so these writers cannot land between runs. After the yield they can. The same writers can already land at every existing macrotask point of a chain (v2Wait, alerts, LLM/fetch/image/tokenize calls from Lua, the first factory load). The chain already re-reads all state at use.
- Implementation is blocked on OQ-1. The recommendation is option A: accept the widened window, which is the same class the chain already handles. Stages 1-2 below implement A. Option B adds Stage 3.
- Changed contract: the triggerlua run order and the chat/variable state each run sees. Failure scenario: a manual-trigger click, a message edit/delete or a DevTool variable edit in the same chat lands between run k and run k+1, so run k+1 sees it. A stream chunk or a second send into the same chat cannot land there (it is refused). Verdict: reachable for the first three, not reachable for the last two.
- About 45 app lines plus one new test file. No en.ts keys, no format or persistence change.

## Requirements and scope
- R1: In modes input/start/output/manual, a pass that runs a further `triggerlua` effect after one that has already run yields once to the event loop before that run, but only when at least 50 ms has passed since the pass's first Lua run started or since its last yield.
- R2: There is no yield before the first run, none after the last, and none in display or request (those modes never run `triggerlua`; see I3).
- R3: Every copy runs, in the same order, with the same arguments. Results and variables are identical when nothing interleaves.
- R4: An abort during the yield stops the chain at the existing check. No further run starts, and `setVar` refuses after the abort (triggers.ts:1382-1385).
- R5: On a hidden page there is no yield (see Approach).
- Out of scope: `getFullChat` sharing (Q5, left alone), #1717, #1651, and batching.

## Approach and stages
Stage 1: helper. New file `src/ts/process/triggerLuaYield.ts`:
- `TRIGGER_LUA_YIELD_BUDGET_MS = 50` (soft, MC-7895; the same value as the restore copy, rtbRestoreCopy.ts:99).
- `createTriggerLuaYield(): YieldBudget` returns `createYieldBudget({ budgetMs, yieldFn: yieldToEventLoop, skip: pageHidden })` (saveYield.ts:32-50, 60-79).
- `pageHidden` is `typeof document !== 'undefined' && document.visibilityState === 'hidden'`. A hidden page has nothing to paint or tap. A hidden Android WebView can freeze in the middle of a yield, which would stall a background send (the #2040 path). This check is deliberately wider than `shouldBypassFrozenPagePaths` (tauriByteTransport.ts:1238), so `triggers.ts` does not have to import the storage transport.
- Helper choice: `yieldToEventLoop`, not `yieldByMessage`. `scheduler.yield()` lets input and paint through, then continues ahead of other default-priority tasks such as timers and other chats' network chunks. That keeps the window as narrow as a yield can be. `yieldByMessage` is meant to let pending tasks through (saveYield.ts:81-86), which is the opposite of what this needs. The fallback stays: MessageChannel, then setTimeout. Cost per yield is about 0 ms with `scheduler.yield`.

Stage 2: seam in `runTriggerBody` (triggers.ts:1131):
- Add `let luaYield: YieldBudget | null = null`.
- In `case 'triggerlua'` (triggers.ts:1764), before `runScripted`, add `luaYield ??= createTriggerLuaYield()`. The clock starts at the first run.
- In `triggerLoop` (triggers.ts:1404), after the type/manual filter (1408-1418) and **before** the existing `arg.signal?.aborted || !refreshSubject()` check (1423), add `if (luaYield && trigger.effect[0]?.type === 'triggerlua') await luaYield.maybeYield()`.
- Why the trigger level and not the effect level: the trigger's conditions (1427-1506) are evaluated after the yield, so they see the same state as the run they gate.
- Why before the check: an abort, or an origin that becomes gone or ambiguous during the yield, breaks the loop. `refreshSubject` re-resolves `char`/`chat`/`runner`, which the comment at 1142-1148 requires after an await.
- Display/request: `luaYield` stays null, because the allow lists (1031-1044, safeSubset 993-1029) skip `triggerlua` at 1510/1513 before the case. So the gate is structural; no mode list is needed (I3).
- Nested runs (1600, 2022) each get their own body and their own budget.

Stage 3 (only if OQ-1 = B): give a pass that holds a Lua yield a per-chat chain registration. `handleButtonTriggerWithin` (messageActions.svelte.ts:157) and `starterRefusalIn` (sendAdmission.ts:50) refuse new work in that chat while it is set. This needs a product ruling on the refusal feedback and possibly a new string, so it is not designed here.

## Expected files
- `src/ts/process/triggerLuaYield.ts` (new, ~25 lines).
- `src/ts/process/triggers.ts` (+~8 lines: 1 import, the null budget, the yield line, the `??=` line, and two invariant comments).
- `src/ts/process/tests/triggers.luaYield.svelte.test.ts` (new, ~300 lines). It reuses the mock scaffold of `tests/triggers.luaEngineCache.svelte.test.ts:18-161` and adds `vi.mock('../scriptings')` with a recording `runScripted`. It also adds a partial `vi.mock('../../storage/saveYield')` that replaces only `yieldToEventLoop` and keeps the real `createYieldBudget`, with `vi.spyOn(performance, 'now')` as the clock.
- `Agents/mc/2142.md` and the device row, written by the PR session.

## Invariants and compatibility
- I1: Run order, the arguments to `runScripted` (triggers.ts:1765-1775), `markWrite` after each run, `stopSending` and the return value are all unchanged.
- I2: Nothing captured before the yield is used after it without a refresh. `char`/`chat`/`runner` are refreshed at 1423 and 1521. `getVar`/`setVar` resolve the chat at use (1351, 1387). Run-local state is the pass's own and nothing outside the pass can write it: `localVarScopes`, `tempVars`, `stopSending`, `varChanged`, `liveLuaScripts`, `triggers` and `additonalSysPrompt`.
- The only values taken once at pass start are `defaultVariables` (1170) and the module/trigger list (1166). The documented contract of each is unchanged, and both already span awaits today.
- `CurrentTriggerIdStore` (1253-1261, 3058-3060) is process-global. Two passes that interleave can already restore it out of order at any existing await, and the yield widens that. Input/start/output passes set it to null, so the risk is limited to {{trigger_id}} during a manual pass. This is accepted and noted, not fixed.
- I3: `triggerlua` never runs in display or request (they are not in the allow lists), so those modes never yield. This is guarded by test T5.
- I4: The Lua mode mutex (scriptings.ts:258) and engine state are re-bound on every call (scriptings.ts:287-292). Two passes in the same mode that interleave each see their own chat. Lua globals in an engine shared by identical code are shared state. That is already true across passes today, and it widens only for two chats sending at once.
- Compatibility: no data, format, .bin or .rtb change (MC-175/MC-223/MC-350 unaffected). Cards are upstream-compatible: there is no API change, and only the timing of the gaps changes.

### Q1: writers that can reach the chat during a pending yield (source-traced)
| Writer | Same chat? | Excluded by the lock? | Evidence |
|---|---|---|---|
| Second Send during input | same | yes: window and lock refuse it | composerActions.svelte.ts:286, 357-358; sendAdmission.ts:50-58 |
| Second Send during start/output | same | yes: the active unit refuses it | sendAdmission.ts:40-42 |
| Send during a **manual** pass | same | **no**: only a `work` registration, which `starterRefusalIn` ignores | messageActions.svelte.ts:178; sendAdmission.ts:40-58 |
| risu-trigger/risu-btn click (manual pass, Lua button) | same | **no** check in any mode | messageActions.svelte.ts:157-199 |
| Message remove / shift-truncate / partial-edit save | same | **no**: not disabled while busy | Chat.svelte:280-299, 311-329, 870 |
| Reroll/branch controls | same | yes (`treeBusy`) | Chat.svelte:163, 914-935 |
| DevTool variable editor (`bind` to scriptstate) | same | **no** | DevTool.svelte:36-44 |
| Stream chunk of this chat's reply | same | not reachable: input/start run before the request, output runs after it | sendCharacterMessage.ts:42; index.svelte.ts:2030, 3419, 3602 |
| Other chat's send/stream/output pass | other | not excluded, but writes another chat; shares mode engines (I4) | composerActions.svelte.ts:284-288 |
| Stop / chat or character delete | same | the intended path: abort, then the loop breaks | composerActions.svelte.ts:300; stopDelete.svelte.ts:49-65 |
| Peer fast-forward (store2) | same | yes: waits on `writingTargets` | fastForward/index.ts:181 |
| editDisplay Lua `setChatVar` during a render | same | not excluded; already interleaves at microtask level | scriptings.ts:347-350, 2202-2259 |
| Chat switch | n/a | the pass is bound to its origin and stays put | triggers.ts:1149, 1198-1214; sendCharacterMessage.ts:15-18 |

### Q2: existing macrotask boundaries inside a chain
`runScripted` already crosses macrotasks in these places:
- the first factory build after launch or after the 5-minute idle release (`import('./luaRuntime')` and `fetch('/lua/'...)`, scriptings.ts:1638-1662, 202);
- mode-mutex contention (258);
- Lua host calls that await I/O: LLM (907, 954, 1290), tokenize (517), similarity (650-651), fetch (706-709) and images (743-795).

The trigger loop itself already yields in these places:
- `v2Wait` (2630-2632);
- `sleep(1)` every 100 loop steps (1990-1995), which is in safeSubset and so already runs in display/request;
- alerts (1661, 1666, 2564, 2580);
- LLM effects (1692, 2158) and image effects (1751, 2115).

So the yield widens an existing class of window to pure-compute chains. These have none today (MEASURED, findings sec. 3).

## Acceptance scenarios
- S1: N=4 copies, each run longer than 50 ms. The log reads run1, Y, run2, Y, run3, Y, run4. Same order, same arguments, same final variables as the no-yield path.
- S2: runs under the budget (5 ms each): zero yields. Runs of 30 ms each: run1, run2, Y, run3, run4.
- S3: a writer runs inside the yield (pushes a message and sets `$w`). Run 2 sees both changes. Run 1's write survives and the writer's write survives (option A). Under option B, this becomes a refusal test.
- S4: an abort inside the first yield means runs 2-4 are never called and scriptstate holds only run 1's write.
- S5: display and request passes with Lua triggers: `runScripted` is not called and nothing yields.
- S6: on a hidden page all runs complete and nothing yields.
- S7: a real-Lua chain of 4 distinct appending scripts gives `seq = null1234` with the yields forced.
- S8 (device, MC-2713): Note 9 phone 2, the same HEAVY2127 fixture in condition C, MEASURE build. Report the longest task per send against 0.94-1.07 s before, with n and the build stated, as a soft bar (MC-7895).

## Required tests
Pre-fix base for all rows: `origin/main` at 864dc2a8c. Every reproducer below is DESIGNED, NOT DEMONSTRATED. The test never imports the new module directly; it mocks only `yieldToEventLoop` in the existing `saveYield`, so the pre-fix run fails on an assertion, not on an import.

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| T1 | S1 order, arguments and results, parametrized over input/start/output/manual (manual uses `manualName`) | compatibility guard (passes before and after) | passes | 4 `triggerlua` triggers, distinct code; recording `runScripted` that calls `arg.setVar('v'+k, getVar('v'+(k-1))+k)`; clock advanced 200 ms per run |
| T2 | S1 yield placement | regression reproducer | fails: expected log with 3 `Y` entries, received 4 runs only (`yieldToEventLoop` called 0 times) | as T1, with a shared event log |
| T2b | S2 budget | regression reproducer (30 ms case); compatibility guard (5 ms case) | 30 ms case fails: no `Y` before run3; the 5 ms case passes | runs advance the fake clock by 5 or 30 ms |
| T3 | S3 writer inside the yield, origin-bound pass | diagnostic (documents the OQ-1 A window; fails pre-fix only because the writer never runs) | n/a | `origin` with live `DBState.db.characters`; a writer variant also replaces `char.chats[0]` with an object carrying the same id |
| T4 | S4 abort inside the yield | regression reproducer | fails: runs 2-4 are called (no yield, so the abort never lands mid-chain) | the fake `yieldToEventLoop` aborts the controller; the fake `runScripted` ignores the signal |
| T5 | S5 display and request | compatibility guard (passes before and after) | passes | `runTrigger(char,'display',{displayMode:true,...})` and `'request'` with `displayData` as in request.ts:357-363 |
| T6 | S6 hidden page | compatibility guard (passes pre-fix trivially; kills M5 after the fix) | passes | `vi.stubGlobal('document', { visibilityState: 'hidden' })` |
| T7 | S7 real Lua | compatibility guard | passes | the luaEngineCache scaffold with real wasmoon and the real `yieldToEventLoop` (node MessageChannel); `performance.now` spy forces yields |
| D1 | S8 | device row | before: 936-1,067 ms | HEAVY2127, Note 9 phone 2 |

Run with `node vitest.mjs run <file>` (never pnpm through a junction), plus `pnpm check`.

## Mutants to kill
| Mutant | Rule broken | Test that must fail |
|---|---|---|
| M1 | delete the `maybeYield` line | T2 |
| M2 | create the budget at body start and yield before every Lua trigger, the first included | T2 (yield before run1) |
| M3 | yield after `runScripted` inside the case | T2 (trailing Y) |
| M4 | move the yield after the abort/`refreshSubject` check | T4 (run2 called) |
| M5 | drop `skip` | T6 |
| M6 | unconditional `yieldToEventLoop` instead of the budget | T2b (5 ms case yields) |
| M7 | `yieldByMessage` instead of `yieldToEventLoop` | T2 (the mocked `yieldToEventLoop` is not called) |
| M8 | drop the `luaYield &&` guard and yield on every Lua trigger in every mode | T5 |
| M9 | pass a `chat` captured before the yield to `runScripted` | T3 (chat-replacement variant) |

## Risks and trade-offs
- The widened window (OQ-1) is the main risk.
- Intermediate renders: the page now paints between runs, so the user can see run 1's variable or message changes before run 4 finishes (INFERRED). Results are unchanged.
- `CurrentTriggerIdStore` interleaving (I2) is accepted.
- Hidden-page skip: a send backgrounded mid-chain runs the rest as one task, as today.
- `scriptings.ts:1393` `fullChats()` per run (Q5): sharing would need invalidation on every Lua or UI write between runs, so it is not trivially safe. It is left alone.
- The budget value is soft. Light chains (3-6 ms per run, findings sec. 3) never yield, so they behave exactly as today.
- Gate 2: recommend `opus-reviewer`. The changed contract is the state each run sees, even though commit order is untouched.

## Premises
- P1 REOPENED: there are no yields between runs today; awaits only (triggers.ts:1764-1786).
- P2 REOPENED: display and request never run `triggerlua` (triggers.ts:993-1044, 1510-1515).
- P3 REOPENED: the refresh at use and the abort check (triggers.ts:1142-1148, 1198-1214, 1423, 1521, 1382-1385).
- P4 REOPENED: the writer table above.
- P5 REOPENED: the `saveYield` helpers (saveYield.ts:32-101).
- P6 INHERITED FROM FINDINGS (no sizing packet was named in the brief): the 0.94-1.07 s task, 4 `mode:input` windows, gaps of 0-2 ms, and `getFullChat` at 137 ms.
- P7 INHERITED FROM BRIEF: the Note 9 WebView is Chrome 156, so `scheduler.yield` exists there.
- P8 UNVERIFIED: whether group-chat reply units (index.svelte.ts:732, 901) can stream into the same chat while another unit's output pass runs. A bounded investigator check is needed if OQ-1 = A depends on it.

## Open items
- **OQ-1 (product, blocks implementation):** the product decision requires that no other writer touches the chat or variables between two runs. The seam cannot guarantee this. Options:
  - **A (recommended):** accept that the unguarded same-chat writers in the Q1 table can land between runs, as they already do at the chain's existing awaits and during every reply stream. Each run re-reads at use. Stages 1-2.
  - **B:** also refuse manual clicks and Send in a chat whose pass is mid-chain (Stage 3). This adds new refusal behaviour, and edit/remove/DevTool stay unguarded.
  - **C:** also disable edit/remove/DevTool edits while a chain runs. This is a UI scope change.
  - **D:** drop the yield.

  The session asks lane A or the maintainer before implementing.
- OI-2: P8 group-unit concurrency. It needs an investigator check only if the maintainer wants the output-mode row confirmed.
- OI-3: the device row D1 is owed by the PR session (MC-2713).
- OI-4: the repository write of PLAN.md was refused by the hook; the Orchestrator copies this file into `Agents/stages/2142/PLAN.md`.
- Artifacts: only this scratch file, `C:\Users\yor42\AppData\Local\Temp\yield2142-designer\result.md`.

## Maintainer ruling (2026-12-17, via lane A)
OQ-1 = A: accept the widened window as the same class the chain already handles. Stages 1-2 only; B, C, D not taken.
Reachable same-chat writers (attack these): (1) risu-trigger/risu-btn manual clicks (messageActions.svelte.ts:157-199); (2) message remove / shift-truncate / partial-edit save (Chat.svelte:280-329, 870); (3) DevTool variable editor (DevTool.svelte:36-44); (4) Send during a manual pass (sendAdmission.ts:40-58).
Not reachable (attack these): stream chunk of this chat's reply and a second Send into the same chat during input/start/output; reroll/branch (treeBusy); peer fast-forward (waits on writingTargets); display and request modes never run triggerlua.

## Revision r2 (after Gate 1 r1 REJECT: F1, F2 substantive; F3-F5 editorial) - orchestrator amendment
- F1 accepted. T4 pins only abort-between-runs (kills M1/M3 family); it no longer claims M4. New test T8 (regression reproducer for the placement): a trigger gated by a `chatindex` condition and another by an `exists` condition (the closure `chat`), plus a `var`-independent check that `char` used by `risuChatParser` is fresh; a writer inside the fake `yieldToEventLoop` pushes a message and replaces `char.chats[0]` with an object of the same id; assert the gated trigger runs or not on the FRESH state. T8 kills M4 and M9. Pre-fix base: the yield never happens so the writer never runs inside it; T8 asserts the writer ran inside the yield (log entry) and fails pre-fix on that assertion.
- F2 accepted. T2 advances the fake clock (a `performance.now` spy that advances on every read, or a preceding slow non-Lua effect) before run 1 and asserts no `Y` before run1; this kills M2. T6 advances the clock past the 50 ms budget before asserting no yield on a hidden page (kills M5).
- F3 accepted. Seam test is `trigger.effect.some(e => e.type === 'triggerlua')` instead of `effect[0]` only; R1 reads "per trigger that holds a triggerlua effect". T1 manual variant accounts for the mode filter: triggers whose effect[0] is triggerlua/triggercode skip the mode/manualName filter (triggers.ts:1408-1410), so all four copies run in a manual pass. A trigger whose conditions fail still yields; budget-limited, harmless.
- F4 accepted. M8 is killed by T5 by a TypeError or by `yieldToEventLoop` count 0 plus `runScripted` count 0; T5 asserts both.
- F5 accepted as a known limitation (same as existing yield users). D1 adds a background-during-chain observation only if cheap.
- Q1 addition: a manual click is also reachable during input/start/output passes (beginWork never refuses; messageActions.svelte.ts:178 does not call starterRefusalIn); `/trigger` (command.ts:600) and nested runs (triggers.ts:1600, 2022) are further manual-pass entry points. Same class as the accepted OQ-1 = A.

## Gate 1 r2: [EDITORIAL] (accepted; Gate 1 passed)
- T8 asserts the recorded `runScripted` `arg.chat` is the replacement chat object (else M9 survives).
- Drop the "char freshness" check from T8 (the `risuChatParser` mock is an identity function).
- T8 and T6: the gated/hidden trigger holds a `triggerlua` effect, follows at least one Lua run, and the clock is advanced past the 50 ms budget.
