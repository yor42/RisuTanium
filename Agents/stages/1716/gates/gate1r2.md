[REJECT]

# #1716 TL-2 Gate 1 round 2: designer plan v2

## Summary
- The mechanism holds, and I checked it again from source rather than taking round 1's word for it. A counter rises at the first statement of the Lua path and falls in the outermost `finally`, and the release is synchronous. That covers every engine use in `scriptings.ts` (P1 re-checked below).
- The E3 capture window is exact on the browser/WebView branch of the glue. EXECUTED: a simulated browser branch gave a synchronous set of 118 and 0 keys added later; the node branch gave a synchronous set of 0 and 118 after the build.
- I also confirmed by execution or source: the TT1g restatement, the `vi.waitFor` fake-advance claim, the `untilReal` design, TT2's real-timer sentinel, and that vitest forks are killed at stop (R7 teardown).
- One SUBSTANTIVE finding:
  - S3: TT3 compares the `json.encode` text from the engine before the release with the text from the first engine after it.
  - `json.lua` encodes objects in `pairs()` order. That order follows each engine's hash seed, and the seed differs by engine position even at a fixed clock (EXECUTED).
  - So the required guard fails, or flakes, against a correct implementation. The inherited AC-T4 is scoped to "a pure card".
  - The fix is one plan line. It is a test-spec defect, so the mechanism does not need reconsidering at this second rejection.
- 5 EDITORIAL findings (E8..E12).
- No new product trade-off. Round 1 had no rebuttals; every round 1 finding is resolved (table below).

## Findings

### S3 SUBSTANTIVE (fix-in-this-PR; plan section "Required tests", row TT3, and AC-T4): TT3's parity assertion depends on the hash seed
- TT3 as planned: "A card returning `json.encode` of `getFullChat`, `getRecentChats(id,5)` and `getChat(id,0)` … advance `300000 + 1`, `resetRing()`, run both again … Outputs identical."
- `public/lua/json.lua:89` encodes objects with `for k, v in pairs(val)`. The reader results are arrays of message tables with string keys (`role`, `data`, `time`, `chatId`), so the text follows `pairs()` order.
- `pairs()` order follows the engine's hash seed. The repository already relies on this:
  - `tests/scriptings.chatReaders.test.ts:332`: "the engine's table hash seed follows the stubbed clock";
  - `:385-399`: the golden sweep asserts that insertion-order and constructor key orders do differ across seeds (`toBeGreaterThan(0)`).
- EXECUTED (`seed.mjs`, `seed3.mjs`, node v24.19.0, installed wasmoon 1.16.0, the worktree's `json.lua`). Encoding a message-shaped table:
  - at a fixed `Date.now`, 18 engines in 3 fresh modules gave 4 distinct encodings;
  - the order is set by the engine's position in its module: engine 0 gives `{"time","role","data","chatId"}`, engines 1-2 give `{"time","chatId","data","role"}`, and so on, identical across modules;
  - at real-clock seconds T..T+5, the same engine position gave 5 distinct encodings out of 7.
- In TT3, the engine before the release is the k-th engine of the chatReaders module instance. Earlier tests in that file created many engines, so k > 0. The engine after the release is engine 0 of a fresh module.
  - Their seeds differ, so the JSON key order differs for most k.
  - Date is not faked (`toFake: ['setTimeout','clearTimeout']`). A second boundary between the two creations changes the seed again.
  - So the assertion "Outputs identical" fails against a correct release, deterministically or flakily. It is not the "compatibility guard that passes before and after" the plan claims.
- AC-T4, inherited from `Agents/stages/1651/PLAN.md:250`, is "the same result for a pure card". A seed-dependent encoding is not pure in that sense. The same order change happens today after a reload or eviction, so this is not a release defect (MC-10691). It is a test-spec defect.
- Fix (any one of these):
  - compare `JSON.parse` of the two outputs with `toEqual`, which ignores key order (arrays keep `ipairs` order);
  - have the card emit a canonical form, for example sorted keys per message;
  - pin `Date.now` across both creations, as `sweepGolden` does (`:333`). This alone is not enough, because engine position also changes the seed. Prefer one of the two options above.
- Keep the rebuild precondition and the MT-I3 kill (a missing `json` makes the card throw). Both survive either fix.

### E8 EDITORIAL: DR1's worked bar for ALLOC1715 is miscalculated; state that the formula governs
- The plan says `bar = 0.5 × (median before − 2 MiB)`, "about 31 MiB for ALLOC1715".
- TL-1's L3 `before` for that card is 72,548,352 B = 69.2 MiB (`Agents/Findings-2026-12-11-1715-lua-memory.md:44`). That gives 0.5 × 67.2 = 33.6 MiB. The 31 comes from the "64 MiB" label.
- MC-10695 quotes "about 30 MiB on the 64 MiB card". In the 30-33.6 MiB band the formula says "ask" and the quoted number says "pass".
- The asking path is safe, so this does not block. Correct the number, and say that the formula, with the measured `before`, decides. HEAVY1462's 7 MiB is right (0.5 × (16 − 2)).

### E9 EDITORIAL: DR2's binding "Lua output identical" has the same seed exposure as S3
- If either card's visible Lua output depends on `pairs()` order, DR2 fails against a correct release. A device run's two engines are minutes apart and at different positions.
- Bind on "identical, or differing only in `pairs()` order, as after a reload", or pick an output known to be order-independent, and say which.

### E10 EDITORIAL: test placement constraints that the plan implies but does not state
- G1's baseline must come from the file-level `beforeAll`, or from the first describe. Otherwise the baseline is taken after the existing meter tests.
  - A describe-level `beforeAll` runs only when its describe starts. By then the meter describe (`tests/scriptings.luaMemory.test.ts:92-101`) has left a live rebuilt factory.
  - So the baseline would already contain the factory's 118 keys. G1's call reuses that factory, and "≥ 100 added since baseline" fails after the fix.
- TT7 needs "no factory" at P's start. In that file, a live factory exists from the earlier tests. State that TT7 first calls the meter's `release()` (it proceeds at counter 0), and holds only the next `json.lua` fetch (`mockImplementationOnce`).
- TT3's card must be one fixed code string for all four runs, with no `nextTag` per run. Otherwise `engine:create ≥ 1` holds on base too, because each new tag is a new engine (`:103-107`), and the precondition proves nothing.

### E11 EDITORIAL: mutant gap, decrement only on the success path
- If `luaCallsInFlight--` sits after the body instead of in `finally`, every call that throws leaves the counter above 0, and no release happens for the rest of the page's life. Calls that throw include a script error rethrown at `scriptings.ts:1354` and a failed factory build. The failure is silent, and no listed test kills it.
- Add a mutant, for example MT14, with a test: a call whose chunk raises, then advance `300000 + 1`, then expect the engine closed and the factory count to rise on the next call. Do the same for the abort early return at `:230-232`, which the same `finally` covers.

### E12 EDITORIAL: R7 precision (fake `clearTimeout` against a native countdown; teardown)
- Teardown: vitest 4.1.12 stops a fork with `fork.kill()` and, after 500 ms, SIGKILL (`node_modules/vitest/dist/chunks/cli-api.B0Pz1_R7.js:3166-3181`). A pending 5-minute timer cannot hold a fork. R7's RECALLED premise is VERIFIED; the run-time observation is no longer needed for that reason.
- New, VERIFIED from the vitest-bundled fake-timers (`test.DNmyFkvJ.js:1123`, `:1840-1848`): a faked `clearTimeout` given a native timer id does not clear it. It warns "FakeTimers: clearTimeout was invoked to clear a native timer…" unless `shouldClearNativeTimers` is set.
- So in chatReaders and luaMemory (one module instance per file), a TL-2 fake-timer test that follows real-timer Lua calls leaves the earlier native 5-minute countdown pending, and logs that warning.
- This is harmless unless the file runs past 5 real minutes. Pass `shouldClearNativeTimers: true` in those tests' `useFakeTimers` config, or record the warning as expected.

## Round 1 findings: resolved or not
| r1 | status | check |
|---|---|---|
| S1 TT1g precondition false in engineCache | RESOLVED | Option (b) restatement holds at any position. Each `beforeEach` re-imports, so each test's first call builds (`scriptings.engineCache.test.ts:78-90`), which replaces at least `buffer`/`asm`. The helper's node `before` snapshot is taken synchronously inside that call, so it equals the test's snapshot, and restore returns the snapshot's getter. EXECUTED `window.mjs`: a build over a live factory records `buffer`/`asm` as replaced, and restore returns the live getters with `inetNtop4` untouched. Base and MT7/MT12d fail as stated. G1 is the ≥ 100-key reproducer (placement: E10). |
| S2 DR1 non-binding | RESOLVED | The DR1 rule matches MC-10695: PSS primary, median n = 3, +120 s, both cards, ask (a)/(b)/(c) below the bar, size soft. The arithmetic slip is E8. |
| E1 TT2 failure mode / 50 ms wait | RESOLVED | `Promise.race` against a real-timer sentinel with `res === 1` gives a crisp kill. `vi.waitFor` advancing fake time is VERIFIED at vitest 4.1.12 `test.DNmyFkvJ.js:3380` (`if (vi.isFakeTimers()) vi.advanceTimersByTime(interval)`). `untilReal` is sound: `setImmediate` stays real (`toFake` is honoured as given, `:3304`), and wasmoon's own `setTimeout` sites are the thread method (`index.js:148,178,317,755`), not the global. Lua resumes through `setImmediate` (`:165,169`), and `luaTimeCap` uses `performance.now`/`setImmediate`, so neither is faked. |
| E2 inherited MT5 / TT5(b) | RESOLVED | Both are dispositioned EQUIVALENT/unreachable, with reasons consistent with the counter design. |
| E3 exact window | RESOLVED, verified | See "E3 window" below. |
| E4 CDP hygiene | RESOLVED | Primitive `returnByValue`, the WeakRef parked by `awaitPromise`, a separate evaluate per deref, and object groups released. |
| E5 TT3 cost | RESOLVED for cost; see S3 for correctness | |
| E6 G2 demotion | RESOLVED | Removed from the suite and kept as D-G2. MT4 is kept by TT1, and MT7 by TT1g+G1. |
| E7 R2 wording | RESOLVED | |

Rebuttals from round 1: none were made (all ADDRESSED), so nothing is ACCEPTED or NOT ACCEPTED.

## P1 re-check (counted span), not taken on trust
- Read in the worktree at `4eaae6901`, using greps of `ScriptingModes|luaFactory|luaFactoryPromise|.engine|closeEngineState(|editListeners|ensureLuaFactory|global.(get|set|call)(` in `scriptings.ts`.
  - Every engine or factory use is at `:224-1543`, inside `runScripted`, or in the meter (`:1606-1633`) or `closeEngineState`/`resolveEngineState`. The latter two are called only from those places.
  - `luaFactory` is assigned only at `:1564` (and by the meter).
  - Mutex is `src/ts/mutex.ts` and has no timers.
- Non-test callers of `runScripted`/`runLua*`:
  - `triggers.ts:1765`, `scripts.ts:442`, `index.svelte.ts:2946/2953`, `messageActions.svelte.ts:198/264`, plus internal calls at `scriptings.ts:2067/2106`;
  - all of them go through `runScripted`, so all are counted (COMPLETE for that pattern, src excluding tests).
- Ordering:
  - `runScripted` is `async`, so a `++` placed before `await ensureLuaFactory()` (`:223-224`) runs synchronously at the call. A call queued on a mutex or creating a new mode is counted.
  - The release runs in its own timer task and is synchronous, so it cannot interleave with a Lua stretch.
  - Python touches only `engines.get('py')` (`resolveEngineState` keys by type, `:1667`).
- Detached continuations, such as `sleep`'s `setTimeout` (`:487-495`) and script-built `async`, are outside the counted span. That is R2, accepted.
- I-T7: a build runs only inside a counted call, so the gate `counter > 0 || !luaFactory` turns a release during a build into a no-op. TT7's base failure is real: the meter's `luaFactoryPromise = null` (`:1628`) lets Q start a second build.

## E3 window (new in v2), verified
- Source, wasmoon 1.16.0 `dist/index.js`:
  - `package.json` has only `main: dist/index.js` (no `module`/`exports`), so Vite bundles this file;
  - `LuaFactory`'s constructor calls `LuaWasm.initialize` synchronously (`:1674`), which calls `initWasmModule` synchronously as the operand of its first `await` (`:1396`);
  - a regex scan of `\bawait\b|\byield\b|.then(|queueMicrotask` over `:1244-1400` finds one `await` in the glue body, at `:1252`, which is inside `if(n)` (node; `n` defined at `:1250`), plus promise chains used only for the wasm fetch (`:1270-1272`);
  - `Va("buffer")`/`Va("asm")` (`:1274`) and the define-if-absent list (`:1382-1383`) are top-level statements of the body;
  - no `process` polyfill or define exists in `vite.config.ts` or `src` (grep: 0 hits), so `n` is false on app hosts.
- EXECUTED `window.mjs`: I wrote the helper from the plan text and ran it against installed wasmoon.
  - Node build: `sync 0 records 118 added 118`, Lua `1+1 = 2`; restore leaves the accessor set equal to the baseline.
  - Simulated browser branch, with `process` hidden and `window` defined only for the constructor and wasm served through a `fetch` stub: `sync 118 records 118`, Lua `2`, "accessors added after the constructor and not in the sync set: 0"; restore leaves the set equal to the baseline.
  - Build over a live factory: `records 2 buffer:replaced asm:replaced previous configurable true`.
- This is a node simulation of the glue's browser branch, not a WebView run. DR1/DR3 cover the device.
- The G3d1/d2 and MT12/MT12c/MT12d kills hold by reasoning:
  - MT12 (snapshot after construct) records F but not K in d1;
  - MT12c records F;
  - MT12d records nothing in d2, and in node it records nothing for TT1g/G1.

## Other checks
- TT2: with the fix, the countdown armed at A's exit (t0+300000) fires at counter 1 and is declined. B's exit re-arms it to t0+601000, so the advance of 300001 from t0+301000 closes the engine. With MT2, B never settles, or settles without 1. Either way `res === 1` fails within 5 s of real time.
- TT5a/b/c: the counter rises synchronously at the call, and `vi.advanceTimersByTime` is synchronous, so the kills hold as stated.
- TT4 and TT1: hold.
- TT7: holds (placement: E10).
- G1 robustness: node's own globals do not change descriptor when read. EXECUTED `lazy.mjs`: 5 accessors at start (`process Buffer performance crypto navigator`); after reading every global, only 2 undici symbol data properties were added.
- MC-175: no Lua-visible change beyond the accepted reset. The order of the reset seed is the same as on eviction or reload today.

## Simpler path (advisory, MC-777)
None found. The complexity comes from wasmoon's debug glue. The counter-gated synchronous release is already the simplest form, and E3 cut the capture to a few lines. S3 is a test-spec matter, not a structural one.

## Evidence
- Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\1716`, HEAD `4eaae6901`. Untracked there: only `Agents/mc/1716.md` and `Agents/stages/1716/` (git status).
- Dependencies: `C:\Projects\RisuAI\node_modules`, wasmoon 1.16.0 (`dist/index.js` 151,652 B, 1729 lines) and vitest 4.1.12. Runtime: node v24.19.0, Windows 11.
- Read:
  - PLAN.md v2, gate1r1.md, inv1.md, `Agents/mc/1716.md`, `Agents/stages/1651/PLAN.md:232-237,250,281`, `Agents/Findings-2026-12-11-1715-lua-memory.md:1-59`;
  - `scriptings.ts` `:180-310`, `:484-497`, `:1330-1420`, `:1535-1694`;
  - `scriptings.engineCache.test.ts` (all), `tests/scriptings.luaMemory.test.ts` (all), `tests/scriptings.chatReaders.test.ts` `:1-175`, `:210-464`;
  - `public/lua/json.lua` grep, wasmoon `index.js` sites listed above, vitest `test.DNmyFkvJ.js:3285-3400,3465-3485`, and fake-timer grep and `cli-api.B0Pz1_R7.js:3166-3190`.
- EXECUTED, all exit 0:
  - `node lazy.mjs`, `node window.mjs`, `node seed.mjs` and `node seed3.mjs` (a copy of `seed2.mjs` with per-engine printing; `seed2.mjs` was also run). Outputs are quoted above.
- Not executed: none of the plan's tests (none exist), `pnpm check`, any real browser, WebView or device. Mutant kills other than S3's mechanism are reasoning from source.

## Artifacts (outside the repository)
- `C:\Users\yor42\AppData\Local\Temp\risu-b715\1716\g1r2\lazy.mjs`, `window.mjs`, `seed.mjs`, `seed2.mjs`, `seed3.mjs` (scratch probes)
- `C:\Users\yor42\AppData\Local\Temp\risu-b715\1716\g1r2\verdict.md` (this file)
- No repository file written, no git or index operation, no device touched, no process left running.
