[REJECT]

# #1716 TL-2 Gate 1 round 3: designer plan v3

## Summary
- The unit-test material that is new in v3 holds. I checked it against source and by execution:
  - TT3's `JSON.parse` comparison: an EXECUTED probe ran 14 engines in 2 modules on a real clock and parsed deep-equal in every case, while the texts differed;
  - the `time 1e20` fallback chat: it encodes as `1e+20`;
  - the non-vacuity counts;
  - the fixed `TT3_CARD` rebuild precondition, which fails on base;
  - TT8a-c against MT14a-c, all traced through `runScripted`, `ensureLuaFactory` and the mutex callback;
  - TT7's assertion order, and the fact that in node `fetch` serves only `json.lua`;
  - the G1 and TT7 placement rules;
  - `shouldClearNativeTimers` (vitest source).
- The mechanism is unchanged from v2, and I have no finding against it.
- One SUBSTANTIVE finding, S4: on both of the plan's own fixtures, the re-entry device rows (DR2, and DR3's "correct Lua result") pass whether or not the rebuild works.
  - ALLOC1715 has no visible Lua output, and HEAVY1462's visible transforms are identities. I read both in TL-1's fixture generator.
  - So the only device check that the module rebuilds after the globals cleanup on the WebView glue branch cannot fail. That branch is the one node tests cannot run.
  - The fix is plan text in DR2 and DR3 only. It does not touch the mechanism.
- 3 EDITORIAL findings: E13, E14 and E15.
- Escalation: round 1 (S1, S2), round 2 (S3) and this round (S4) are three consecutive substantive `[REJECT]`s. AGENTS.md requires an advisor escalation before a fourth revision.
  - Every substantive finding so far has been in test or device-row specification. None has been in the mechanism.
  - Round 2 and I both found "Simpler path: None found".
- No new product trade-off. No rebuttals were made in v3, so nothing is ACCEPTED or NOT ACCEPTED.

## Findings

### S4 SUBSTANTIVE (fix-in-this-PR; plan-level: Device rows DR2 and DR3, and Open items): the re-entry rows pass vacuously on ALLOC1715 and HEAVY1462
- Plan DR2 binds "the card's visible Lua output after the release equals the output before it", compared after canonicalization `C`. DR3 binds "the next send gives the correct Lua result, compared by DR2's `C`". Open items leaves the choice of branch to the runner, because "the plan does not read those fixtures".
- I read the fixtures. TL-1's generator is `C:\Users\yor42\AppData\Local\Temp\risu-b715\1715\gen-combined.mjs` (the provenance named in `Agents/Findings-2026-12-11-1715-lua-memory.md:8`).
  - ALLOC1715 (`:356`): `onInput` builds 64 strings, drops them, calls `collectgarbage()` and returns `nil`. It produces no visible output.
  - HEAVY1462 (`:207-262`), visible transforms:
    - `editOutput` returns `data` on both branches (`string.sub(s, 1, #data + 64) == '' and data or data`);
    - `editDisplay` returns `data` after no-op `gsub('amber','amber')` and `s .. ''`;
    - `editInput` only trims trailing whitespace;
    - `onStart`, `onInput` and `onOutput` write chat variables (`turns`, `inputScan`, `outputScan`, `startTotal`) and return nothing;
    - `onOutput`'s `setChat(id, -1, last.data .. '')` is an identity.
  - TL-1's mock LLM reply is fixed (4,000 B), so what each send displays does not depend on whether Lua ran.
- Consequence: on both cards, the displayed text after the release equals the text before it, whether the rebuilt module works, runs with errors, or never builds.
  - Handler errors are caught and only logged (`scriptings.ts:1484-1486`).
  - None of `C`'s branches can tell these cases apart.
  - The rebuild after `restoreAccessors` on the browser/WebView glue branch (synchronous defines in the constructor) is exercised by no unit test. TT1, TT1g, G1 and TT3 all run node's branch, and Gate 1 r2's `window.mjs` simulated the capture, not a rebuild after a restore.
  - So DR2 and DR3 are the only checks of that path, and as written they cannot fail. A rebuild that breaks only on the device would pass the rows and merge. This is the "missing ones it did / touching ones it did not add" failure scenario of the changed contract, shown on device.
- Fix (plan text only). Bind re-entry on observables that only the rebuilt engine's Lua can produce, read as primitives per E4:
  - ALLOC1715: after the first post-release send, `linearBytes()` is not null and is at least 69.2 MiB. The 64 MiB build ran in the new module, which also proves the rebuild.
  - HEAVY1462:
    - for that send, the ring shows `engine:create` count ≥ 1 and `mode:input`/`mode:start`/`mode:output` counts equal to a warm send's (4 each in TL-1 L1);
    - the chat variables `inputScan` and `outputScan` change on that send;
    - `turns` restarts: it reads lower than before the release, which also shows the MC-10691 reset.
  - Both cards: no console error or warning from the Lua path during the send (CDP `Runtime.consoleAPICalled`): `The Lua factory is not ready`, `Tried to call a function after closing lua state`, or a chunk error.
  - Keep `C` only if a future card's visible output is Lua-built. For these two cards, record that the visible output is an identity, and say so in Open items.
  - DR3's "correct Lua result" uses the same observables.

### E13 EDITORIAL: reset `factoryControl` in the engineCache `beforeEach`
- `createdEngines` is a `vi.hoisted` array that the file empties in `beforeEach` (`scriptings.engineCache.test.ts:56`, `:83`). The plan adds a hoisted `factoryControl = { constructed: 0, failNext: false }` but does not say to reset it.
- `vi.resetModules()` re-runs the `wasmoon` mock factory, but the hoisted object persists. Every earlier test in the file constructs one factory, so TT1's and TT8a-c's absolute `constructed === 2` would fail on a correct build.
- The failure is loud and immediate, so this is not substantive. Add `factoryControl.constructed = 0; factoryControl.failNext = false` next to `createdEngines.length = 0`, or assert deltas as TT7 does.

### E14 EDITORIAL: I-T6(e) is wider than Stage 2
- `settle = f => f.getLuaModule()`, and the `json.lua` mount runs after the helper has returned.
- A mount that throws would leave the build failed with its records neither restored nor kept: `luaFactoryGlobals` is never set. The browser build's 118 getters would then pin that module for the page's life, because later builds see the keys present (define-if-absent) and record only `buffer`/`asm`.
- Practically unreachable: `mountFileSync` with a top-level path only calls `FS.writeFile` (wasmoon `dist/index.js:1676-1700`), and `fetch` failures are caught in the loop.
- Either move the mount into `settle`, or word I-T6(e) as "a build that fails in the constructor or in `getLuaModule`".

### E15 EDITORIAL: DR3's 10-minute window needs a start mark
- State that it starts when the last send's Lua calls end, for example when the send is done or at the last ring entry. Otherwise "within 10 minutes" is not checkable.

## Round 1 and round 2 findings: resolved or not
| finding | status | check |
|---|---|---|
| r1 S1 TT1g precondition | RESOLVED (r2), still holds | Option (b) is unchanged in v3 |
| r1 S2 DR1 binding | RESOLVED | The DR1 decision rule matches MC-10695 (`Agents/mc/1716.md`): PSS primary, median n = 3, +120 s, both cards, ask (a)/(b)/(c) below the bar |
| r1 E1 TT2 sentinel | RESOLVED | Unchanged |
| r1 E2 inherited MT5 / TT5(b) | RESOLVED | Unchanged |
| r1 E3 exact window | RESOLVED | Unchanged |
| r1 E4 CDP hygiene | RESOLVED | Unchanged; S4's observables follow it |
| r1 E5 TT3 cost | RESOLVED | One fixed card, four runs, not a sweep |
| r1 E6 G2 demotion | RESOLVED | Unchanged |
| r1 E7 R2 wording | RESOLVED | Unchanged |
| r2 S3 TT3 seed dependence | RESOLVED, EXECUTED | `tt3parse.mjs`, on the JSON path (`decode`) and the rows path (`ctor`, a Lua constructor with the same insertion order as `luaChatReaders`' `build`, `scriptings.ts:1819-1829`): 14 engines in 2 modules, 150 ms apart. ELIGIBLE gave 13 distinct texts, all parsed deep-equal. The `time 1e20` chat gave 5 distinct, all deep-equal, encoded `1e+20`. Outer length 3, full 10, recent 5. `getChat(id, 0)` returns message 1 (`chatAt` uses `.at(0)`, `:352`), so the outer array has no hole. On base the precondition fails, because the same code string stays cached in mode `'start'`. MT-I3 is killed (`require 'json'`, `:1853`) |
| r2 E8 DR1 arithmetic | RESOLVED | The formula governs; 0.5 × (69.2 − 2) = 33.6 MiB |
| r2 E9 DR2 seed exposure | RESOLVED as worded (no false failure), superseded by S4 (vacuous pass) | |
| r2 E10 placement | RESOLVED | G1 baseline: the file-level `beforeAll` (`luaMemory.test.ts:77-81`) runs before the meter describe. TT7 starts with `release()`. `TT3_CARD` is fixed. In node, the glue loads wasm with `fs` (`instantiateStreaming…n…?Sa(…)`, node excluded from `fetch`), so `mockImplementationOnce` holds the `json.lua` fetch (`:1553`) |
| r2 E11 success-only decrement | RESOLVED, traced | TT8a: a top-level chunk error is rethrown (`:1351-1354`); handler errors are swallowed at `:1484-1486`, so the chunk-level choice matters and is right. The engine is not closed on a non-trip error (only `:1358`/`:1491` close), so `isClosed()` is a real discriminator. MT14a: the rejection skips the decrement, killed. TT8b: the abort return (`:230-232`) resolves `runExclusive` normally, so MT14a survives and MT14b is killed, as the plan says. TT8c: `ensureLuaFactory`'s `finally` clears `luaFactoryPromise` (`:1582-1584`), so B rebuilds. MT14c leaks A's count, killed |
| r2 E12 R7 timers | RESOLVED, VERIFIED | vitest 4.1.12 `test.DNmyFkvJ.js:1834-1850`: a node `Timeout` coerces to a small id below `idCounterStart`, and with `shouldClearNativeTimers === true` it is forwarded to the native `clearTimeout`. Default `true` at `defaults.9aQKnqFk.js:43`. The Lua call path has no faked timer: the only `setTimeout` in `scriptings.ts` is `sleep` (`:492`), `luaTimeCap.ts` uses `setImmediate`, and wasmoon's `setTimeout` sites are thread methods |

## Other checks of new v3 material
- AC-T4's restatement, "up to `pairs()` order, as after a reload", is consistent with MC-10691 and MC-175: the same order change happens today on eviction (`:1688`) and on reload. It is not a new trade-off.
- R8 (`-0`): `toEqual` uses `Object.is` on number primitives. Both sides decode the text of the same path, so this cannot fail falsely. Confirmed by the probe, where the `-0` entry was included.
- DR1: no new issue. `linearBytes() === null` and `inetNtop4` absent would catch a render-triggered rebuild during the +120 s window, so a confounded reading surfaces rather than passing.

## Simpler path (advisory, MC-777)
None found. The three substantive rounds all came from test and device-row specification against wasmoon's debug glue and the fixtures, not from the counter-gated synchronous release. That release is already minimal.

## Evidence
- Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\1716`, HEAD `4eaae6901`. Untracked there: only `Agents/mc/1716.md` and `Agents/stages/1716/` (git status).
- Dependencies: `C:\Projects\RisuAI\node_modules`, wasmoon 1.16.0 and vitest 4.1.12. Runtime: node v24.19.0, Windows 11.
- Read:
  - PLAN.md v3, gate1r1.md, gate1r2.md and `Agents/mc/1716.md` (MC-10690..10695);
  - `Agents/Findings-2026-12-11-1715-lua-memory.md` (all);
  - TL-1 generator `%TEMP%\risu-b715\1715\gen-combined.mjs` `:157-282` and `:356-357`;
  - `scriptings.ts` `:180-290`, `:340-490`, `:1325-1705`, `:1812-1867`, `:2011-2015`;
  - `scriptings.engineCache.test.ts` (all), `tests/scriptings.luaMemory.test.ts` (all), `tests/scriptings.chatReaders.test.ts` (all 721 lines);
  - `triggers.ts:1762-1777`;
  - wasmoon `dist/index.js:1248-1256`, `:1676-1705` and the `instantiateStreaming` site;
  - vitest `test.DNmyFkvJ.js:1825-1855` and the grep for `shouldClearNativeTimers`.
- Greps:
  - `setTimeout|setImmediate` in `scriptings.ts` (1 hit, `sleep`) and in `luaTimeCap.ts` (`setImmediate` only);
  - `setTimeout|clearTimeout` in wasmoon `index.js` (thread-method sites plus the shell-environment glue);
  - `ALLOC1715|HEAVY1462` in the worktree (15 files; only the TL-1 findings were read).
- EXECUTED: `node tt3parse.mjs`, exit 0. Output:
  - `decodeE engines 14 distinct texts 13 parsed deep-equal true len 3 full 10 recent 5`
  - `decodeO engines 14 distinct texts 5 parsed deep-equal true len 3 full 1 recent 1`
  - `ctor engines 14 distinct texts 12 parsed deep-equal true len 3 full 10 recent 5`
  - `odd time text sample: [[{"data":"x","role":"user","time":1e+20}],...`
- Not executed: none of the plan's tests exist, so none were run; no `pnpm check`; no browser, WebView or device. The TT8, TT7 and placement conclusions are traced from source, not executed. S4 is read from the fixture source, not observed on a device.

## Artifacts (outside the repository)
- `C:\Users\yor42\AppData\Local\Temp\risu-b715\1716\g1r3\tt3parse.mjs` (scratch probe)
- `C:\Users\yor42\AppData\Local\Temp\risu-b715\1716\g1r3\verdict.md` (this file)
- No repository file written, no git or index operation, no device touched, no process left running.
