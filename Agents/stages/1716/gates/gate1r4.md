[REJECT]

# #1716 TL-2 Gate 1 round 4: designer plan v4 (after senior-advisor escalation)

## Summary
- Mechanism: no finding. Counter-gated synchronous release, the capture window, the identity-checked restore and the single-flight build all match source as earlier rounds found. "Simpler path: None found."
- The v4 delta does what advisor part C asked. I re-checked each "what produces this reading" line against source, wasmoon 1.16.0, the fixture generator, the fixture bytes and an existing build bundle. DR2's B1-B4 and DR3's binding reads are traced correctly. Each one fails on the broken build the class (iv) table names, and none fails on a correct build.
- One SUBSTANTIVE finding, S5. DR1 runs its pre-release segment without a time bound, while TL-2's own 5-minute countdown runs from the send's last Lua call.
  - A runner slower than about 4 minutes from reply-end to `release()` makes the binding reads `released: true`, `before` a number and N2 fail on a correct build.
  - The decidable branches then send the runner to "fix the meter" (N2 false) or to no branch at all (`released: false` with `linearBytes()` null).
  - The fix is plan text in DR1 only: two lines.
  - This is DR1 itself (MC-10692, MC-10695), not "device evidence beyond DR1". So the advisor's stop-and-ask note for a further device-row reject concerns only DR2 and DR3, which hold.
- 2 EDITORIAL findings:
  - E16: B5's `Tried to call a function after closing lua state` cannot appear on a built page, because the build strips wasmoon's `console.warn`. EXECUTED twice. The branches' "B5's text names which" should name B3 instead.
  - E17: DR3 does not say when to read "after the first `null`, `hasNtop()` is false" relative to D1's "no CDP command" window.
- Rebuttals R-a..R-d of round 3's suggested fix: all ACCEPTED. No new product trade-off.

## Findings

### S5 SUBSTANTIVE (fix-in-this-PR; plan-level: Device rows, DR1 sequence and "Decidable branches"): the natural countdown can pre-empt DR1's manual release on a correct build
- What the plan says:
  - DR1: send, wait for the reply, wait 60 s idle, GC, read PSS/Private_Dirty and `before = linearBytes()`, set `__dr1w`, then N1, then N2 (a GC and a separate deref evaluate), then `S0`, then `release()` (PLAN.md:208-213).
  - `release()` "must report `released: true`" (PLAN.md:213).
  - The ordered list sets no time limit.
- The mechanism (PLAN.md:59, :63-68) arms `setTimeout(releaseIdleLua, 300000)` at the exit of the send's last counted call.
  - In a MEASURE build the meter's `release()` becomes `before = await linearBytes(); return { ...releaseIdleLua(), before }` (PLAN.md:70).
  - If the natural countdown has already fired, `releaseIdleLua` step 1 sees `!luaFactory` and returns `{released:false}`, and `before` is `null`.
  - If it fires before `__dr1w` is set, `moduleRef()` returns `null` and N2 is false.
- Budget: 300 s from the last Lua exit, minus the mandated 60 s idle, leaves about 240 s for about 8 CDP/adb steps: GC, meminfo, `linearBytes`, `moduleRef`, N1, discard and GC, N2, `S0`, `release`.
  - Setup names "one device-runner subagent" (PLAN.md:197). A model-driven runner that issues each step as its own tool call can plausibly take 20-30 s per step. Over n = 3 launches on each of 2 cards, at least one run may cross the 5-minute mark. TL-1 never had this clock: its build had no idle release.
  - Status: INFERRED from the plan's own mechanism and setup. Not run.
- Consequence on a correct build: a binding DR1 read fails.
  - "Decidable branches" then misroutes it. N2 false means "moduleRef() targets an object the factory does not retain ... stop and fix the meter" (PLAN.md:211).
  - The `released: false` branch requires `linearBytes()` to be a number (PLAN.md:267), so the pre-empted case (`null`) matches no branch.
  - So a correct build can stop the merge-binding row, or start an investigation of a meter that has no bug.
- Fix (plan text, DR1 only; no mechanism change):
  - (a) The segment from reply-finished to `release()` runs as one scripted CDP sequence. The runner records its elapsed time, which must be under 240 s. Bound it from the last ring change rather than from wall time if preferred: the same two-equal-polls rule as DR3's T0.
  - (b) Add a branch. If `before` is `null`, or `moduleRef()` gives `null` at the `__dr1w` step, or `release()` returns `released: false` while `linearBytes()` reads `null`, the natural countdown pre-empted the manual release. The run is void: not a meter or code defect. It is repeated with a faster pre-release segment.
  - (c) Optional, and it helps the D1 question: a pre-empted run whose `linearBytes()` read `null` before 300 s plus margin after the last Lua note is also a free natural-countdown observation. Record it soft.

### E16 EDITORIAL: B5's second text is stripped from every build; the branches should name B3, not B5, to tell build failure from chunk failure
- `vite.config.ts:34-36` applies `@rollup/plugin-strip` (3.0.4) with `include: '**/*.(mjs|js|svelte|ts)'` on `build`. Its default `functions` is `['console.*', 'assert.*']` (plugin `dist/cjs/index.js:40-46`), and the filter does not exclude `node_modules`.
- EXECUTED 1: I ran the plugin's `transform` on `node_modules/wasmoon/dist/index.js` (scratch `strip.mjs`). The text `Tried to call a function after closing lua state` was present before and absent after. The `defineProperty(globalThis` sites were unchanged (2 before, 2 after).
- EXECUTED 2: in an existing main-checkout build, `C:\Projects\RisuAI\dist\assets\database.svelte-BttKz697.js` (built 2026-12-10 21:22, commit not recorded), the wasmoon callback reads `if(this.callbackContext.isClosed())return;`. The warn is gone.
  - The only bundle that still has the text is `script.worker-*.js`, the MCP sandbox Worker, which is a separate global and out of scope.
  - The same main bundle holds exactly one emscripten library-symbol define list with one `inetNtop4`, which supports N1's premise that no second glue defines it first.
- "The Lua factory is not ready" is a thrown `Error`. Where it surfaces:
  - In the edit path it is swallowed (`scriptings.ts:2084-2086` returns `content`).
  - Elsewhere it surfaces only if some caller rethrows it unhandled; every `console.*` on the way is stripped too.
- Consequences:
  - B5 cannot fail on a correct build, so it stays harmless as a binding read.
  - The reason given for A3 ("With `error` only, B5 could pass on K1") does not hold: B5 can pass on K1 either way.
  - "B5's text names which" in DR1's void rule (PLAN.md:215) and in the branch "B1 = 0 ..." (PLAN.md:270) gives the runner a diagnostic that will be silent.
  - The class (iv) table already separates the cases: under K1, B3 is `null` (the build failed); under K2, B3 is a number with B1 = 0 (the chunk failed).
- Fix: in both places, replace "B5's text names which" with "B3 names which: `null`, the build failed; a number with B1 = 0, the chunk failed". Note in B5 that the warn text is stripped from builds, so B5 is kept only as a cheap guard. P14's statement ("is a `console.warn`") is true of the dist source; add "stripped in app builds".

### E17 EDITORIAL: DR3's post-`null` `hasNtop()` read and D1's no-CDP window need an order
- DR3 binds "after the first `null`, `hasNtop()` is `false`" (PLAN.md:235). D1 says "at the first `null` the runner stops polling. With no CDP GC and no CDP command, it reads renderer PSS ... at +120 s and +300 s" (PLAN.md:241).
- Fix: read `hasNtop()` in the same evaluate as the first-`null` poll, for example `linearBytes().then(b => [b === null, typeof Object.getOwnPropertyDescriptor(globalThis,'inetNtop4')?.get === 'function'])` returned by value, or after D1's +300 s read. Either way D1's window carries no extra command.

## Rebuttals from round 3 (S4 suggested fix text)
| rebuttal | ruling | check |
|---|---|---|
| R-a, no `turns` clause | ACCEPTED | `STATE.turns` is a chunk-level local of the engine, incremented only in the `editInput` listener (`gen-combined.mjs:161`, `:207-213`). DR1 starts each run on a fresh launch with one pre-release send, and DR2 has one post-release send, so both values equal one send's `editInput` calls. "Lower" would fail on a correct build |
| R-b, 64 MiB instead of 69.2 MiB | ACCEPTED | `allocLua` (`gen-combined.mjs:356`) holds `chunk` (1,048,576 B) plus 64 strings of 1,048,577-1,048,578 B at once, more than 67,108,864 B of payload. Wasm memory never shrinks. 69.2 MiB is TL-1's measurement (findings `:38`, `:44`), not a property of the card |
| R-c, no chat-variable reads | ACCEPTED | B1/B2 prove a new engine ran the chunk and `onInput`. No primitive CDP hook for chat variables was claimed or needed |
| R-d, `>= 1` instead of "4 each" | ACCEPTED | TL-1's "4" (findings `:23`) is a warm-send count; cold/warm equality is untraced. The soft record is the right place |
| r3 "keep `C` for a future Lua-built output" | ACCEPTED (removed) | No current card has Lua-built visible output |

## Round 1-3 findings and advisor part C: resolved or not
| item | status | check |
|---|---|---|
| r1 S1 TT1g precondition | RESOLVED | unchanged |
| r1 S2 DR1 binding | RESOLVED for the decision rule; see S5 for the new pre-release timing | MC-10695 rule unchanged (PLAN.md:216) |
| r1 E1-E7 | RESOLVED | unchanged |
| r2 S3 TT3 | RESOLVED | unchanged |
| r2 E8, E10-E12 | RESOLVED | unchanged |
| r2 E9 | SUPERSEDED by S4 | as the plan says |
| r3 S4 vacuous re-entry rows | RESOLVED | B1: `engine:create` is noted only after `createEngine` plus the chunk (`scriptings.ts:1347-1370`). B2: `mode:input` only after `onInput` completes (`:1405-1408`, `:1710-1718`). The sums are exact and reset by `reset()` (`chatPhaseRing.ts:120-137`, `:245-259`). B3: `linearBytes()` is `null` without a factory (`scriptings.ts:1608-1613`). The 64 MiB floor is traced (above). B4: once dead, a WeakRef stays dead. Under K1, B3 is `null` and B1 = 0. Under K2, B1 = 0 and B3 is about 16 MiB on ALLOC. Both fail. On a correct build, both cards define `onInput` and the send runs mode `input` (`triggers.ts:1765-1767`, `sendCharacterMessage.ts:42`) |
| r3 E13 `factoryControl` reset | RESOLVED | `beforeEach` runs `vi.resetModules()` and `createdEngines.length = 0` (`scriptings.engineCache.test.ts:82-83`). The added reset sits there, and each test gets a fresh module, so `constructed === 2` is exact |
| r3 E14 I-T6(e) | RESOLVED | reworded; R9 accepted with a reason (`makeLuaFactory` mount after the helper, `scriptings.ts:1560-1564`) |
| r3 E15 DR3 start mark | RESOLVED | T0 from two equal `luaTotal()` polls. On HEAVY1462 every idle-time Lua call is an edit-mode call through `callListenMain` (all four subscribed, `gen-combined.mjs:207-241`), so it is noted. The only other idle callers, `runTrigger` `display`/`request`, match no HEAVY Lua trigger type |
| adv C1 delta list | RESOLVED | PLAN.md:5-20 |
| adv C2 DR2 B1-B5 | RESOLVED (B5 wording: E16) | above |
| adv C3 DR3 HEAVY only, n = 1 | RESOLVED | PLAN.md:229-241 |
| adv C4 T0 | RESOLVED | PLAN.md:231 |
| adv C5 F1/F2 | RESOLVED | PLAN.md:237-239. F2 at total 0 is sound for HEAVY (see E15 row) |
| adv C6 N1 and void rule | RESOLVED as written; the pre-emption case is missing (S5) | A2: after a release every Lua call creates an engine, and P15 holds: edit calls reach `runScripted` for any card with a `triggerlua` trigger, whatever the trigger's type (`scriptings.ts:2061-2077`) |
| adv C7 `C` removed | RESOLVED | |
| adv C8 Open items | RESOLVED | generator lines match (`:157-263`, `:306-309`, `:356-357`) |
| adv C9 class (iv) tables | RESOLVED with S5 and E16 caveats | device table rows checked above; test table rows unchanged from r3 |
| adv C10 E13 | RESOLVED | |
| adv C11 E14 | RESOLVED | |
| adv C12 premises and risks | RESOLVED | P14 needs E16's "stripped in builds" note. Fixture SHA-256 re-executed: matches |
| adv C13 dispositions | RESOLVED | above |
| designer A1-A6 | A1, A2, A4, A5, A6 sound; A3's reason is moot (E16) | |

## Simpler path (advisory, MC-777)
None found. S5 comes from running a manual-release measurement inside a build that now has its own idle release, not from the release mechanism. A timing bound plus a void branch removes it without touching the subsystem.

## Evidence
- Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\1716`, HEAD `4eaae6901`; untracked there: `Agents/mc/1716.md` and `Agents/stages/1716/` only (git status). Dependencies: `C:\Projects\RisuAI\node_modules` (wasmoon 1.16.0 `dist/index.js`; `@rollup/plugin-strip` 3.0.4). Runtime: node on Windows 11.
- Read: PLAN.md v4 (all); gate1r3.md, advisor1.md (all); `scriptings.ts` `:200-289`, `:1325-1494`, `:1540-1724`, `:2030-2121`; `chatPhaseRing.ts` (all); `triggers.ts:1755-1794`; `scriptings.engineCache.test.ts:1-120`; `vite.config.ts:25-49`; wasmoon `dist/index.js:734-740`, `:1244-1256`, `:1268-1276`, `:1378-1400`; `gen-combined.mjs:150-380`; TL-1 findings (grep hits).
- Grep: `runScripted(|runLuaEditTrigger(|runTrigger(` over `src`, non-test (21 hits, all listed by the tool, COMPLETE for that query).
- EXECUTED:
  - `node g1r4\strip.mjs`, exit 0: `transformed: true`, `warn text before: true`, `warn text after: false`, `defineProperty(globalThis after: 2 before: 2`, wasmoon `main dist/index.js` (no `module`/`browser`/`exports`).
  - grep of `C:\Projects\RisuAI\dist` (734 js files): the warn text appears only in `script.worker-czgjJ_gl.js`; the main bundle `database.svelte-BttKz697.js` has `isClosed())return;`, 1 library-symbol define list and 1 `inetNtop4`. This dist's source commit is not recorded, and its scriptings code predates the "factory is not ready" text. I used it only for the wasmoon strip fact, which the plugin probe shows independently.
  - `Get-FileHash` of `1715\fixture-combined\risu1715.bin`: 659,364 B, SHA-256 `71283434...A076`, the same as the plan.
- Not executed: no vitest, no `pnpm check`, no device, WebView or browser. S5's timing is inferred from the plan's mechanism and the runner setup.

## Artifacts (outside the repository)
- `C:\Users\yor42\AppData\Local\Temp\risu-b715\1716\g1r4\strip.mjs` (scratch probe)
- `C:\Users\yor42\AppData\Local\Temp\risu-b715\1716\g1r4\verdict.md` (this file)
- No repository write, no git or index operation, no device touched, no process left running.
