RECOMMENDATION: keep the mechanism unchanged; v4 rewrites only the re-entry device rows (DR2, DR3) to bind on ring and linear-memory readings that only a rebuilt, working engine can produce, adds two non-vacuity lines to DR1, fixes E13-E15 by wording, and must NOT copy two clauses of gate1r3's own S4 fix (the `turns` restart and the 69.2 MiB floor), which would fail on a correct build. No new fixture, no visible-output card, no browser-branch unit test.

# #1716 TL-2 senior-advisor advice after Gate 1 r3 (adv1)

## Summary
- Escalation trigger: applies. Rounds 1, 2 and 3 are three consecutive substantive `[REJECT]`s (S1+S2, S3, S4).
- Question 1, mechanism: KEEP. Three reviewers confirmed it from source and by execution, and I re-checked the decision-critical premises (below) and extended them by execution. I found no defect in it.
- Question 2, test strategy: the strategy is sound; the defect is one habit. Each rejected row bound on a reading that had not been traced to the thing that produces it. Fix that habit once, for every binding device read, instead of one row per round.
- Question 3: the v4 change list is section "RECOMMENDED STRATEGY", part C. It is 13 items; 10 are device-row or wording text, 1 is a one-line test-setup fix, 2 are premises and risks.
- Question 4: six risks the reviewers have not raised are in part D. Two of them go to the maintainer as information (forced-GC readings; backgrounded timers). Neither blocks Gate 1.
- Blocking caveat: none. Everything here is plan text. Nothing was run on a device, a real browser or a WebView.

Labels: VERIFIED = I read the cited source in this session. EXECUTED = I ran it in this session. INFERRED = reasoning from verified facts, not run. RECALLED = from memory, not checked here.

## ROOT CAUSE (of the reject loop, not of the product defect)
- The four substantive findings are one class: a binding row whose reading was never traced to its producer.
  - S1: a precondition that the test file's earlier tests make false.
  - S2: a reading with no pass rule.
  - S3: a reading that depends on something other than the behaviour under test (the hash seed), so it fails on a correct build.
  - S4: a reading that does not depend on the behaviour under test (identity output), so it passes on a broken build.
- v3's re-scan (PLAN.md:143-147) checked three classes: Lua text across engines, real time or engine position, and a base failure from setup. It did not check "can this row pass on a broken build", and it handed a decision-critical premise to the runner: "The plan does not read those fixtures; the runner decides the branch from card source" (PLAN.md:338). S4 came straight out of that line. VERIFIED (plan text, gate1r3.md:28-43).
- The mechanism was never the cause. Each round re-confirmed it and each round's "Simpler path" was "None found" (gate1r1.md:113-116, gate1r2.md:122-123, gate1r3.md:92-93). VERIFIED.

## MISSED INSIGHT
1. The MEASURE build already exposes readings that only a rebuilt, working engine can produce. No new fixture, hook or card is needed. VERIFIED from source:
   - `engine:create` is noted only after `createEngine` and the wrapped chunk both succeeded (`scriptings.ts:1368-1370`; the chunk runs at `:1351`; a chunk error leaves through `:1354` or `:1360` before the note). The wrapper starts with `json = require 'json'` (`:1853`), so a rebuild without the `json.lua` mount never notes it.
   - `mode:input` is noted only when `onInput` was found on the engine and its call completed without throwing (`:1406-1408`; `timedLuaCall` notes after the awaited call, `:1710-1718`; `settleLuaCall` rethrows errors and trips, `luaTimeCap.ts:139-151`; the ring's own doc says the same, `chatPhaseRing.ts:81-82`).
   - The `lua` counts are sums kept outside the 2000-record ring (`chatPhaseRing.ts:120-127`, `:245-259`), so a count is exact and `reset()` zeroes it (`:130-137`).
   - `linearBytes()` reads the current factory's module and is `null` when no factory exists (`scriptings.ts:1608-1614`).
   - ALLOC1715's `onInput` holds 64 strings of at least 1 MiB each at the same time (`gen-combined.mjs:356`). The module's start size is 16,777,216 B (TL-1 findings `:17`). So a linear size of at least 67,108,864 B (64 MiB) after a release can only come from `onInput` having run inside a new module. INFERRED from those two facts; TL-1 measured 72,548,352 B on this card (findings `:44`).
2. On the browser/WebView glue branch, a rebuild after a restore is by construction a first build. All 118 records are added keys with no previous descriptor, the restore deletes all of them, and the accessor set equals the pre-build set. EXECUTED by me on the simulated browser branch, three consecutive build / Lua run / close / restore cycles (section Evidence): each cycle recorded 118 synchronously, all 118 added, Lua returned `[1,2,3]` with the Lua global back at 1, the accessor set equalled the baseline after each restore, and all three modules were collected. A control without the restore kept both of its modules alive. This is a node simulation of the glue's browser branch, not a WebView run; it is diagnostic evidence only.
3. gate1r3's suggested S4 fix contains two clauses that fail on a correct build. v4 must not copy them.
   - "`turns` restarts: it reads lower than before the release" (gate1r3.md:49). `turns` is `STATE.turns`, a chunk-level local of the editInput engine, incremented once per editInput call and written to the chat variable (`gen-combined.mjs:161`, `:207-213`). DR1's sequence is one send before the release (PLAN.md:221) and DR2 is one send after it. Both values are then the number of editInput calls in one send, so they are equal, not lower. INFERRED (not run).
   - "`linearBytes()` ... is at least 69.2 MiB" (gate1r3.md:45). 69.2 MiB is TL-1's measured figure, not a property of the card. The first build grew from a module that already held the chat's engines; the rebuild grows from a fresh one, so the final size may differ by a growth step. The card-derived floor is 64 MiB. INFERRED.
   - The chat-variable readings (`inputScan`, `outputScan`) need a way to read chat variables through CDP as primitives. I found no measurement hook for that (grep of `__risu*` names in `src/ts`, 30 listed of more; PARTIAL). They are unnecessary once item 1 is used.
4. DR1's "`inetNtop4` absent" has the same vacuity as S4 unless the key is shown present before the release. If the production bundle did not define those getters, the read passes without the cleanup having done anything. One extra primitive read closes it.
5. The ring cannot see every Lua call. An edit-mode call on code that never subscribed returns before any note (`scriptings.ts:1444-1449`), yet it is a counted call that re-arms the countdown. ALLOC1715 subscribes to nothing (`gen-combined.mjs:356`); HEAVY1462 subscribes to all four edit modes (`:207-241`). So "did Lua run while the chat sat idle" is readable from the ring on HEAVY1462 only. This decides which card DR3 uses. VERIFIED (source), INFERRED (consequence).

## RECOMMENDED STRATEGY

### A. Mechanism: keep (question 1)
- Counter-gated synchronous release: `runScripted` is `async` and its Lua path starts at `scriptings.ts:223-224`, so an increment placed before `await ensureLuaFactory()` runs synchronously at the call. Every engine use sits inside the `runExclusive` callback (`:228-1542`). VERIFIED. Gate 1 r1 and r2 traced all 7 non-test callers (gate1r1.md:81, gate1r2.md:87-89); I did not repeat that enumeration.
- Globals cleanup: wasmoon 1.16.0 (`package.json` version, `pnpm-lock.yaml:2936`) defines `buffer` and `asm` unconditionally (`dist/index.js:1274`, `Va`) and 116 library-symbol names only if absent (`:1382-1383`). Both are top-level statements of the glue's async body, whose only `await` is inside the node branch (`:1252`, under `if(n)`, `n` defined at `:1250`). The `LuaFactory` constructor calls `LuaWasm.initialize` synchronously (`:1664-1675`), which calls the glue body (`:1396`). VERIFIED. So on app hosts the synchronous capture is exact, and item 2 above shows the rebuild after a restore works on that branch.
- Alternatives stay rejected: a dist patch of wasmoon is pinned to one minified build; a Worker move is a rewrite; a single post-build diff reopens the accepted window (E3). None removes a failure class. Changing any of them now would discard three rounds of accepted checks.

### B. Test strategy (question 2)
- Browser-branch unit test: do NOT add one in this PR. Reasons: (i) S4 asks for device-row text only; (ii) a simulation has to hide `process` and define `window` around the constructor, which ties a permanent test to wasmoon's environment sniffing (`index.js:1250`); (iii) a simulation is not native evidence in any case, and the device row is; (iv) the one fact a simulation adds is now EXECUTED (insight 2) and can be cited as a diagnostic premise. If a later ticket upgrades wasmoon, that is the moment for a permanent guard (risk D5).
- Purpose-built visible-output card: do NOT add one. Reasons: the existing cards already give Lua-only readings (insight 1); a new card brings premises nobody has traced (which edit path, whether display caching reuses identical text, a DOM read, a third fixture and a generator change), each a new thing for round 4 to falsify; and visible-output parity after a rebuild is host-independent Lua behaviour that TT3 already covers. Only if the maintainer or a reviewer insists on a visible check: the sound form is an editInput handler that appends a marker built in Lua from a per-send nonce the runner types, read back from the stored user message. It is stored text, so no display cache can supply it.
- Module identity: no new check needed. The old module's WeakRef is dead (DR1) and a new `moduleRef()` is non-null after the send. Dead old plus live new is a different module.
- Redundant and dropped: the canonicalization `C` with its three branches (DR2, DR3, Open items); DR3's second card; every chat-variable and `turns` reading from gate1r3's fix; "equal to a warm send's counts"; DR2 as separate launches (it is DR1's last step).
- Kept untouched: every unit test, mutant and placement rule that r3 marked RESOLVED, including TT3 and the G2 demotion rule. They cost nothing more to keep, and editing an accepted row reopens it.

### C. The v4 change list (question 3). Change these and nothing else.
1. Header: add a "v4 delta" list naming items 2-13, and state that every section not named is unchanged from v3. Round 4 then reviews a delta.
2. DR2 (S4), rewritten as DR1's final step on both cards (so n = 3 per card, no extra launch). Precondition: DR1's +120 s read showed `linearBytes() === null`. Then reset the ring, send, wait for the reply to finish. Binding reads, each a primitive per E4:
   - B1: the `lua` record `engine:create` has count >= 1 (a missing record counts as 0; the ring global exists only after its first note).
   - B2: the `lua` record `mode:input` has count >= 1.
   - B3: `linearBytes()` is a number; on ALLOC1715 it is at least 67,108,864.
   - B4: a new `moduleRef()` is non-null (store it under a second global name, return only a boolean), and the DR1 WeakRef still derefs to undefined.
   - B5: during the send, zero console messages contain either fixed string `The Lua factory is not ready` (`scriptings.ts:267`) or `Tried to call a function after closing lua state` (wasmoon `index.js:738`). Say that "a chunk error" has no fixed text and is covered by B1.
   - Soft: the PSS rise, the `engine:create` time, and the raw counts beside the same launch's pre-release send.
3. DR3, rewritten: one card, HEAVY1462, n = 1 (insight 5). The binding is unchanged in kind: `linearBytes()` reads `null` inside the window, the keys are gone, and the next send passes B1, B2, B3 (a number) and B5.
4. E15: the window starts at T0, the runner's wall time at the first of two consecutive 10 s polls whose total `lua` count is equal after the reply finished. It ends at T0 + 10 minutes. Reset the ring at T0.
5. DR3 decidable failure branch: if there is no `null` by T0 + 10 minutes, read the total `lua` count since T0. Above 0: Lua ran while the chat sat idle, which is a product finding, so ask the maintainer. Equal to 0: a code defect in this PR.
6. DR1, two additions and nothing else:
   - Before `release()`, read that `inetNtop4` is an own accessor of the global. If it is not, the row is not evidence and the session investigates the bundle first (insight 4).
   - A run in which any of the three post-release reads shows a non-null `linearBytes()` is void and is repeated once. A second void run on the same card is the same product finding as item 5.
7. Remove `C` from DR2 and DR3, and mark the E9 disposition "superseded by S4".
8. Open items: replace PLAN.md:338 with the traced fixture facts (generator lines for ALLOC1715 `:356` and HEAVY1462 `:207-263`), and state that both cards' visible output is an identity, so no row binds on visible text.
9. Re-scan: add class (iv), "passes on a broken build", as a table over every binding device read: reading, producer with source line, value on a correct build, value on each named broken build (build throws; no `json.lua` mount; keys not removed; countdown never armed; counter leaked). Insight 1 supplies the producer lines.
10. E13: reset both fields of `factoryControl` in the engineCache `beforeEach`, beside the `createdEngines` reset.
11. E14: reword I-T6(e) to "a build that fails in the constructor or in `getLuaModule`", and add a risk line: a throw from the mount leaves that build's records neither restored nor kept, practically unreachable (gate1r3.md:59-63), accepted. Do not move the mount into `settle`; that changes accepted mechanism text and needs a new mutant and test.
12. Premises and risks: add the advisor probe as an EXECUTED diagnostic premise (three browser-branch cycles, simulation), the ring producer lines, and risks D1, D2 and D5 below.
13. "Gate 1 r3 dispositions": S4 ADDRESSED, with four REBUTTALS of the suggested fix text, each with its reason, so the reviewer can rule on them: no `turns` clause; 64 MiB instead of 69.2 MiB; no chat-variable reads; `>= 1` instead of "equal to a warm send's" (equality across a cold and a warm send is unverified; it is recorded soft).

### D. Risks the reviewers have not raised (question 4)
- D1, forced GC (maintainer information). Every DR1 read follows a CDP-forced GC, and so did inv1's Chrome run. Production has no forced GC. DR1 therefore shows that the memory can come back, not when it does on its own. MC-10695's option text does not mention a forced GC. Recommended: add one soft, non-binding reading to DR3: after the first `null`, with no CDP GC and no CDP call, read renderer PSS through adb at +120 s and +300 s, then check `linearBytes()` once before the next send (non-null voids the reading). Report it to the maintainer beside DR1. MC-10695's rule still decides the merge.
- D2, backgrounded timers (maintainer follow-up, not this PR). All rows run in the foreground with the screen on. MC-10693's option says memory comes back "once you leave a chat or step away". A hidden or frozen WebView may run the 5-minute timer late or only on resume, and then the release costs a rebuild without having freed anything while away. The app's `onPause` does not pause timers itself (`MainActivity.kt:518-521`, VERIFIED); what the Tauri base activity and the system do is RECALLED and unmeasured. Any change here (for example a release on hidden) is a product trade-off for the maintainer.
- D3: copying gate1r3's fix verbatim plants two false failures (insight 3).
- D4: "`inetNtop4` absent" is vacuous without the pre-read (insight 4).
- D5: the "sync set if non-empty" rule silently loses the cleanup if a future wasmoon defines some keys synchronously and the rest later. Nothing breaks; the memory just stops coming back. The lockfile pins 1.16.0. Risk line only: a wasmoon version change re-runs D-G and DR1.
- D6: enabling the CDP Runtime domain for B5 keeps console-argument objects until discarded. E4 already requires the discard before each GC read; B5 makes that requirement load-bearing for DR3's and any later GC read.

## NEXT INVESTIGATION (decidable branches for the device run; nothing to investigate before v4)
- DR1 pre-read: `inetNtop4` is not an own accessor before the release -> stop; the bundle's glue differs from the dist file; investigate before any other read.
- `release()` reports `released: false` while `linearBytes()` is a number -> a counted call never ended; code defect in this PR (or R3 on this fixture); find the call from the ring.
- The WeakRef is alive at +120 s and the keys are absent -> a second retainer exists (P4 false); code defect; take a heap snapshot retainer path as inv1 did.
- The WeakRef is dead and the fall is under the bar -> allocator (H2); the MC-10695 question.
- B1 is 0 or `linearBytes()` is `null` after the send -> the rebuild failed on the WebView; code defect; B5's console text names which.
- B2 >= 1 and ALLOC1715 under 64 MiB -> should be impossible; treat as an instrument or fixture error and check the fixture hash before anything else.
- DR3 without `null`: item C5's two branches.
- If round 4 rejects substantively again on a device-row specification: stop revising rows and ask the maintainer whether device evidence beyond DR1 (MC-10692, MC-10695) is required for merge. That is a proportional-gates decision, not a fifth plan.

## DO NOT
- Do not change the mechanism, the helper's window rule, or where the mount runs: accepted three times; any change reopens it.
- Do not add a fixture, a visible-output card or a permanent browser-branch test in this PR: each adds untraced premises to a plan that is rejected only for untraced premises.
- Do not bind on `turns`, chat variables, 69.2 MiB, or "4 each": false failures or unverified (insight 3).
- Do not let the runner choose a branch from card source: that delegation produced S4.
- Do not edit a row r3 marked RESOLVED beyond items C6 and C10.
- Do not force a GC, or make any CDP call, inside D1's natural reading.
- Do not treat the advisor probe or any simulation as WebView evidence.

## UNCERTAINTY
- Not run: no vitest, no `pnpm check`, no real browser, no WebView, no device. The probe is a node simulation.
- B2's lower bound of 1 is certain; whether a cold send's `mode:input` count equals a warm send's is unknown, hence soft.
- That V8 collects the module without a forced GC within minutes on Android WebView is unknown (RECALLED knowledge only). D1 measures it.
- Background timer behaviour of the WebView under the Tauri activity is RECALLED and unmeasured.
- The editInput call count per send was not traced; insight 3's `turns` argument needs only that it is the same for both sends.
- I did not re-enumerate `runScripted` callers or re-run any reviewer probe; I relied on r1/r2 for those and say so above.

## Evidence
- Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\1716`, HEAD `4eaae69018357b600246d8b8bf4e23634a9cb411`; untracked there only `Agents/mc/1716.md` and `Agents/stages/1716/` (git status). Dependencies from `C:\Projects\RisuAI\node_modules`: wasmoon 1.16.0 (`dist/index.js`, 1729 lines). Node on Windows 11.
- Read in full: PLAN.md v3, gate1r1.md, gate1r2.md, gate1r3.md, inv1.md, `Agents/mc/1716.md`, `g1r2\window.mjs`.
- Read in part: `scriptings.ts` `:186-275`, `:1322-1411`, `:1438-1473`, `:1474-1703`, `:1710-1718`, `:2030-2121`; `luaTimeCap.ts:139-151`; `chatPhaseRing.ts:78-139`, `:240-263`; `gen-combined.mjs:150-379`; `MainActivity.kt:505-534`; wasmoon `dist/index.js:1244-1256`, `:1270-1275`, `:1380-1400`, `:1660-1712`; TL-1 findings (grep hits at `:8-51`).
- EXECUTED (inline `node --expose-gc --input-type=module -`, script on stdin, no file written; helper logic copied from `g1r2\window.mjs`; `process` hidden and `window` defined for the constructor only; wasm served by a `fetch` stub; the worktree's `public/lua/json.lua` mounted; 3 engines per cycle; a 24 MiB Lua allocation), exit 0:
  - `cycle 1: sync 118 records 118 added 118 lua [1,2,3] linearMiB 27.8 restoredToBaseline true`
  - `cycle 2: sync 118 records 118 added 118 lua [1,2,3] linearMiB 27.8 restoredToBaseline true`
  - `cycle 3: sync 118 records 118 added 118 lua [1,2,3] linearMiB 27.8 restoredToBaseline true`
  - `modules collected after restore: true true true external MiB 3.9`
  - `control without restore, collected: false false`
- Artifacts: this file only. No repository write, no git or index operation, no device touched, no process left running.
