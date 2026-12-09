[EDITORIAL]

# #1447 Stage A, Gate 1 round 1 (opus-reviewer, fresh): stageA-plan.md

Reviewed file: `C:\Users\yor42\AppData\Local\Temp\risu-b715\1447a\stageA-plan.md`, SHA-256 `94AA1DEC0F53D729F3671E526FC9E0453712D05D1D7741DA758E5D192AD1C7A4` (re-hashed, matches the brief). Snapshot: worktree `C:/Projects/RisuAI/.claude/worktrees/1447-stage-a`, HEAD `2afae710e1bea449f8d167191f10f800f0b6ebc5`, `git status --short` empty; `node_modules` is a junction to `C:/Projects/RisuAI/node_modules` (wasmoon 1.16.0, vite 8.3.5, vitest 4.1.12); Node v24.19.0.

Changed contract: the security boundary of the script sandbox. (1) Kill containment: a fresh module Worker per call, terminated exactly once, 10 s from call start, never reused, no main-thread fallback. (2) Memory containment: 32 MiB counted Lua heap and 128 MiB Worker linear memory, recoverable refusals, only an uncaught memory error ends the call. (3) No key, consent or app-state material reachable from the Worker. (4) The host interface can be replaced.

## Summary
- Faithful: every Stage A element of the accepted chain (PLAN.md v4, plan3, plan2, plan1b) is present with its accepted meaning. I checked:
  - the allowlist, prelude, runner and engine steps 0-7;
  - the allocator, `growthRefusal` and `blockClass`;
  - the protocol, the host endings, the I5, I6, I13 and I14 invariants;
  - tests A1-A15, T1 and P1, mutants M1-M73, and device rows D1-D5 and D9.
  
  F1-F6 of STAGE_REPLAN_HANDOFF.md are applied (F1 in Risks, F2 in section 5, F3 in section 11 and the mutant lists, F4 under M66, F5 in section 7, F6 in section 2). The designer choices add guards without changing any accepted decision.
- Implementable standalone and safe. Each of the six failure scenarios in the brief has a test or row that pins it:
  - hang survives terminate: T1, P1, D2;
  - Worker reused: A10 (two ports);
  - Worker import graph pulls in app modules: A11(e), with serverToolText.ts verified as type-only importing;
  - linear memory past 128 MiB: A4(b), A4(d), A14, D5;
  - allocator installed late: A4 uncaught 40 MiB (M4');
  - MEASURE entry reachable in production: I13, A12, `check:dist` with both markers, and the A12 fake-port leg.
- No SUBSTANTIVE finding. Nine EDITORIAL items (F1-F9). Each one is a precise checklist correction to a test row, a contract sentence or a label. The two that touch the changed contract are:
  - F2: the A10 key-set leg, as written, would not kill a request-spreading mutant.
  - F3: the 128 MiB bound has an unstated precondition on the sizes of the source and arguments.
- Executed by me in scratch (Node, real wasmoon 1.16.0):
  - Hang shape C' needs no `collectgarbage`. The finalizer runs from ordinary allocation, C' keeps one core busy, `terminate()` stops it, and the control without the finalizer finishes.
  - A3's non-function members are exactly `math.huge/maxinteger/mininteger/pi` (numbers) and `utf8.charpattern` (string).
  - `lua_pushinteger` accepts a BigInt and throws on a Number.
  - A request of 2 GiB or more is refused by Lua before it reaches the allocator.
- Rulings: C-1 to C-5 agree. O-1 agrees, with a wider reading (below).

## Findings

### F1 EDITORIAL, known-limitation (MC-329 checklist item): A11 does not hold the pattern its mutant rows name, and it misses dynamic imports
- Evidence:
  - M37 ("error text through wasmoon's full conversion") lists "killed by A11 scan" (stageA-plan.md:327). The chain names the killer as "A11 scan (no typed `lua_tolstring` cwrap call)" (replan/plan2.md:217).
  - A11(b) (stageA-plan.md:297) bans `setMemoryMax, lua_sethook, loadString(, doString, runSync(, Blob, createObjectURL, unpkg, .close(, global.set(` but not the typed cwrap. The gap is inherited: plan2.md:179 has the same list.
  - A9's reply-size leg is only a guard (plan2.md:217), so M37 survives as written. The typed cwrap (`lua.lua_tolstring`, a 'string' return) converts the whole value with UTF8ToString before any clip. That breaks I6's "at most 4 KiB of error text is read from the heap".
- A11(e) parses "import specifiers". It should state that dynamic `import(` and `require(` count, so a lazy app import in a worker file cannot pass.
- Contract (1), no main-thread fallback: A11(e) should also pin that scriptHost.ts imports `./scriptSandbox` only with `import type` and imports nothing from `wasmoon`. A10's LuaFactory spy (M12) catches a fallback only when it actually constructs.
- Fix:
  - A11(b) adds a ban on the typed call, for example `/(?<!_)lua_tolstring\(/` in non-test files, while `module._lua_tolstring(` stays allowed.
  - A11(e) counts dynamic imports and adds the scriptHost.ts import rule.

### F2 EDITORIAL, known-limitation (checklist item): the A10 key-set leg does not kill the spreading half of M71 as written
- Evidence: A10 asserts "the posted message has exactly the keys `type, source, args, schema, caps`" (stageA-plan.md:296). M71 claims that leg as its killer (:346).
- A mutant posting `{type:'run', ...req}` with an ordinary `ScriptRunRequest` posts exactly those five top-level keys. Its `caps` also carries `timeMs`, which the leg does not inspect. So the mutant survives.
- Fix: the leg passes a request that has one extra top-level field (a cast in the test), and it asserts that `caps` keys are exactly `heapBytes, linearBytes, resultBytes`.

### F3 EDITORIAL, known-limitation (checklist item; it touches contract (2)): the 128 MiB bound depends on input sizes that Stage A does not bound
- Evidence:
  - The user source and every string argument are staged through `module._malloc` (stageA-plan.md:89, :100). The result-length slot `lenPtr` is staged the same way (:86).
  - `_malloc` is dlmalloc directly (index.js `e._malloc=J("malloc")`), outside the sandbox allocator. So the linear rule never sees these copies.
  - Stage A sets no source or argument size limit. The bound holds in production only because Stage B limits source to 8 KiB and C1 (C7) caps argument JSON at 64 KiB. Copies of that size fit inside the initial 16.0 MiB of linear memory without any growth (v4 table, `return 2+2`, 16.0 MiB).
  - The MEASURE entry can pass anything. That path is development-only and the page is trusted, so no shipped path breaches the bound.
- Consequence: I6 and the scriptHost.ts contract sentence state the bound unconditionally, but it rests on an unstated precondition.
- Fix, either of:
  - state the precondition in I6 and the module comment ("source and arguments are bounded by the caller");
  - preferred: fold a byte ceiling into O-1's pre-engine validation. The ceiling is derived, not a product figure: for example, UTF-8 source plus arguments at most 1 MiB, far under the 16 MiB initial memory and above Stage B's and C1's limits.

### F4 EDITORIAL, known-limitation (checklist item): "one running Worker per page" is per host instance
- Evidence:
  - `run` uses `createScriptHost({portFactory})` (stageA-plan.md:253).
  - `runWithMemory` uses "the same host, with a port over" the measure Worker (:258). A host has one `portFactory`, so this is a second instance with its own FIFO.
  - C1's `scriptTool.ts` will construct its own host, so a MEASURE page can run two Workers at once.
  - The resource rule (plan1b.md:113, "one running script Worker per page"; Note 9 floor) holds per instance only.
- Fix: say "per host instance" and require C1 to hold one module-level host, or make the queue module-level (tests then need a reset seam).
- Related: the `runWithMemory` port factory must return null when construction throws, as `createScriptWorkerPort` does (assetHashJob.ts:65-83 pattern). That way a failed measure Worker ends `unavailable` and never falls back.

### F5 EDITORIAL, known-limitation (premise correction): Vite 8.3.5 drops dead worker bundles
- Evidence (resolved dependency source, node_modules/vite/dist/node/chunks/node.js):
  - `generateBundle` (:26400-26425) runs in a non-watch build and deletes each directly referenced worker entry whose referrer is not among the output chunks' `moduleIds`. It does this through `getDeadDirectlyReferencedBundles` (:26058-26070), and through `getLiveAssetFileNames` (:26031-26056) it emits only live worker assets.
  - The plan's premise "Vite may bundle a worker when it transforms the referencing module, even when that module is tree-shaken" (stageA-plan.md:262) and its UNCERTAIN item (:432) predate this.
- Expected in Stage A's normal build: neither `script.worker-*.js` nor `scriptMeasure.worker-*.js`, because both referrers are reached only through the folded MEASURE block.
- UNCERTAIN: whether Rolldown's `moduleIds` lists a module whose code was tree-shaken. The section 13 build diagnostic decides it, so keep it and the section 7 stop rule. Record the observed result in the stage handoff, because C1's C11(a) expects a live worker chunk only once scriptTool.ts makes it live (the cross-stage note at :422 stands).

### F6 EDITORIAL, known-limitation (checklist item): the plan text embeds invisible bidi characters
- Evidence: `od -c` of stageA-plan.md:117 shows raw U+061C, U+200E, U+200F, U+202A, U+202E, U+2066 and U+2069 inside the character class.
- Copied by hand, they would put literal bidi controls into a source file.
- Fix: write the class with escapes, exactly as serverToolText.ts:19 does (`/[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g`).

### F7 EDITORIAL, known-limitation (checklist item): device rows need explicit binding and soft labels
- D5(v), kept by C-2 (stageA-plan.md:401):
  - binding: the ending kinds (uncaught 40 MiB `memory-cap`; the `pcall` variant ok `survived:false:not enough memory`; churn ok `finished:8388608`) and the renderer survives;
  - soft (MC-7895): "within 1 s";
  - recorded: RSS back near baseline.
- D3 (:381-383): label it diagnostic, with no pass rule, as the chain does (plan2.md:240).
- D4 (:384-386): label it sensitivity-only.
- The harness README must carry the same labels (section 8).

### F8 EDITORIAL, known-limitation (inherited, harmless): `cut` can disagree with the closing note
- Evidence: `cut = len > resultBytes` (stageA-plan.md:112), while the text is clipped by `capResult` on UTF-8 length (serverToolText.ts:114-133).
- A result of at most 64 KiB of raw bytes that holds invalid UTF-8 grows when decoded (each bad byte becomes the 3-byte U+FFFD). `capResult` then appends the note while `cut` stays false.
- No consumer depends on `cut` in Stage A.
- Fix: define `cut` as "the closing note was appended", or `len > resultBytes || clipped`.

### F9 EDITORIAL, known-limitation (checklist item): T1 and the harness import TypeScript under Node type stripping
- Evidence:
  - `nodeScriptWorker.mjs` imports scriptSandbox.ts natively (stageA-plan.md:302). The harness imports `luaFixtures.ts` the same way (:279).
  - So scriptSandbox.ts, scriptPrelude.ts and, transitively, serverToolText.ts must stay erasable-only: no `enum`, `namespace`, parameter properties or angle-bracket casts.
  - serverToolText.ts is erasable today (grep for those forms: 0 hits).
- Fix: state the rule in the two module comments. T1 fails loudly if the rule breaks, so this is wording only.

## Rebuttals from the previous round
None. This is Stage A's first Gate 1 round, and the plan carries no rebuttal.

## Conflict rulings

- **C-1 (A3 member types): AGREE.**
  - Executed (members.out): the non-function members of `math`, `utf8`, `string` and `table` in wasmoon 1.16.0 are exactly `huge maxinteger mininteger pi` (numbers) and `utf8.charpattern` (string). `_VERSION` is `Lua 5.4`.
  - A3 asserts functions for every other allowlisted member, those five values with their types, `_VERSION` as a string, and `_G`, `math`, `string`, `table`, `utf8` as tables.
- **C-2 (D5 scope): AGREE with reading 2.**
  - advisor2.md:110 replaces the fixture of D5(i)/(ii) ("replace `8 MiB + i*64 KiB x1000` ... with the staircase"). It never removes v2's legs (plan2.md:242).
  - Keep them as D5(v), with the binding and soft split in F7.
- **C-3 (hang shape C'): AGREE.**
  - Executed (cprime.out; Node worker thread; `collectgarbage = nil`; no prelude, traced allocator):
    - the probe variant's finalizer ran from allocation at iteration 199 (`fin-ran-at:199`);
    - C' gave no reply and 407 ms of CPU in 400 ms, `terminate()` exit 1, then 0 ms CPU;
    - the control without the finalizer loop finished `collected` in about 0.42 s.
  - C' checks itself: if a later change stopped allocation-driven finalizers, C' would return `ok 'collected'`, and T1, P1 and D2 (which expect `time-cap`) would fail rather than pass vacuously.
  - Use C' in T1, P1, D2 and D3. The prelude is not part of this execution. T1 runs C' through the real prelude.
- **C-4 (MEASURE fallback site): AGREE with reading 2 (src/main.ts), with three conditions.**
  - main.ts already gates with the statement form `if (MEASURE) bootMark(...)` (main.ts:35) and imports `MEASURE` from measureFlag.ts, whose constant folds at build time (measureFlag.ts:9). main.ts is not on the Stage A forbidden list.
  - Condition 1: use the same statement form with a static import, so a normal build folds the call and drops the module.
  - Condition 2: if the fallback is taken, change A12's scan from "the only non-test caller is maintenance.ts" to name main.ts instead. Never allow both sites.
  - Condition 3: record the D-pre result in the stage handoff.
  - The INFERRED claim that the block runs on Android is supported: `startStore2Maintenance` is called from bootstrap.ts:512 on store2 pages, and importBench, installed from the same block, has device findings (Agents/Findings-2026-12-01-android-byte-transport.md).
- **C-5 (separate MEASURE entry or optional reply field): AGREE with reading 2.**
  - Reading 1 would put MEASURE-only behaviour into the production `script.worker.ts`. It would break "script.worker.ts never passes opts" (plan3.md:66), and in a MEASURE build the production host would see an extra message and end `unavailable` on the type guard.
  - The separate entry keeps the production Worker and protocol byte-identical. Its leak path is closed three ways: the `risu-measure-script-memory` marker, which `checkReleaseDist.mjs` scans in every .js file under dist (listScannedFiles, :33-48); A12's caller scan; and F5's dead-bundle filter.
  - D5(i)'s second run through `run`, which must give the same ending kind, covers the fact that a different Worker is measured.
  - See also Simpler path.
- **O-1 (schema-mismatch argument): AGREE** with `fail unavailable`, fixed detail `arguments do not match the schema`, decided before `createEngine`. Required reading, which makes it one validation step in `runSandbox` step 0, next to the glue guard:
  - Request shape: `type === 'run'`, `source` a string, `args` a plain object whose keys are all in `schema.properties`, and each value matching its type:
    - `string`: a string;
    - `integer`: `Number.isSafeInteger`;
    - `number`: `Number.isFinite`;
    - `boolean`: a boolean.
  - `caps`: `heapBytes`, `linearBytes` and `resultBytes` are positive finite integers. Otherwise the call fails closed.
    - Reason, by the plan's formulas: `used + delta > NaN` and `align64k(...) > NaN` are both false, so a NaN or missing cap would silently disable both bounds (loud-to-silent).
  - The F3 byte ceiling.
  - Tests: one leg per class giving `unavailable`, with the LuaFactory constructor never called (A15's `vi.mock('wasmoon')` file). One new mutant, "validation step removed", killed by those legs.
  - Executed context (pushint.out): `lua_pushinteger` accepts BigInt `2n` and `±9007199254740991n` and gives Lua integers. A plain Number throws `Cannot convert 2 to a BigInt`. So a wrong type is a trap that becomes `unavailable` through the shell's catch, and a non-safe integer would reach the i64 conversion unchecked.

## Simpler path (advisory, MC-777)
- The memory mechanism: none found beyond the plan. The remaining complexity comes from the structure (dlmalloc does not move blocks, wasm memory only grows), and gate1r4 and advisor2 already weighed the rewrite-sized alternatives.
- One optional simplification inside Stage A: drop `scriptMeasure.worker.ts` and `runWithMemory`, and take the plan's own section 7 fallback from the start, as F5's "or the stage says it cannot" allows. D5 then records RSS and the ending kind on the device. The linear end size and refusal counts come from the in-process A4 rows for the same fixture.
  - Support: gate1r4 found the corpus numbers identical across separate processes, and advisor2 reasons that block layout is decided inside the wasm module (not executed on a device).
  - It removes one file, one marker, M72, two A12 legs and one stop rule, at the cost of the on-device check on linear size.
  - It is not required: the separate entry is sound (C-5).

## Evidence

### Reads (source and plan; every one REOPENED by me in this snapshot)
- Plan and chain:
  - stageA-plan.md (whole);
  - Agents/stages/1447/PLAN.md (whole), replan/plan3.md (whole);
  - replan/plan2.md:77-261, replan/plan1b.md:82-286;
  - replan/gate1r4.md (whole), STAGE_REPLAN_HANDOFF.md (whole), Agents/mc/1447-replan.md (whole);
  - advisor2.md (D5 lines, grep);
  - replan/v4scratch/v4.mjs (names `LINES`, `PIN`, `CHURN_BODY`, `COUNT` and `corpus` present; all nine A4(a) names present, 1 hit each), adv2scratch/stair.lua;
  - v2scratch n1.out, drive.mjs, shell.mjs (the original shape C uses `collectgarbage('collect')`, drive.mjs:8).
- wasmoon 1.16.0 (node_modules/wasmoon/dist):
  - index.js:399-428 (the traced allocator; `_realloc`/`_free`);
  - :510-529 (`getMemoryUsed`);
  - :1186-1205 (the LuaEngine constructor; `null`/`Error`/`Promise` globals only with `injectObjects`, :591, :801-804, :899);
  - :1353 (`emscripten_resize_heap`, the 2 GiB limit, 1.2/c steps, 64 KiB alignment);
  - `e._malloc`/`e._free`/`e._realloc`/`e._lua_tolstring` exports;
  - `e.HEAPU8`/`e.HEAPU32` exports and the rebuild in `ya()` (:1262);
  - :1533-1534 (allocf cwraps), :1660-1673 (unpkg only for an undefined location);
  - UMD wrapper (index.js head);
  - luawasm.d.ts:3 (the interface is not exported), :18, :44, :81, :96-98, :111, :125, :139-140; index.d.ts:7; thread.d.ts:11-12; global.d.ts:15;
  - `@types/emscripten` present under `.pnpm/wasmoon@1.16.0/node_modules/@types`.
- Repository:
  - vite.config.ts:74-77 (`worker.format 'es'`, the wasm plugin);
  - vitest.config.ts (no `pool`, so the Vitest 4 default `forks`; `environment: 'happy-dom'`; `testTimeout: 20000`; exclude `**/.claude/**`);
  - vitest.setup.ts:6-12 (glue `?url` mock);
  - tsconfig.json:11-12 (`isolatedModules`, `verbatimModuleSyntax`);
  - main.ts:1, :35;
  - measureFlag.ts:9;
  - maintenance.ts:10, :254-266;
  - bootstrap.ts:512 (the only caller);
  - importBench.ts:1-4;
  - checkReleaseDist.mjs (whole: markers scanned in every .js/.mjs/.cjs/.html/.css under the root);
  - saveRequestProbe.test.ts:97-109;
  - serverToolText.ts:1 (`import type` only), :19-20, :114-133;
  - mcplib.ts imports (app modules, reached by type only);
  - assetHashJob.ts:58-83;
  - scriptings.ts:5, :1505;
  - Agents/Tools/README.md (test-glob rule); Agents/Tools/chatshell-cdp/{launch-chrome.mjs, lib.mjs} and Agents/Tools/run-mutants.mjs present.
- Vite 8.3.5: node_modules/vite/dist/node/chunks/node.js:26031-26070, :26117-26135, :26400-26436 (F5).

### Execution (scratch, outside the repository; Node v24.19.0, Windows 11; wasmoon from `C:/Projects/RisuAI/node_modules/wasmoon/dist/index.js`)
- `node cprime.mjs <wasmoon>` -> cprime.out, exit 0:
  - `probe | fin-ran-at:199@44`;
  - `cprime | (no reply) | cpu ms/400 before 407 | exit 1 | after 0`;
  - `nofin | collected@424 | ... | after 0`.
- `node members.mjs <wasmoon>` -> members.out: `math non-functions = huge:number maxinteger:number mininteger:number pi:number | utf8 non-functions = charpattern:string | string non-functions = | table non-functions = | _VERSION=Lua 5.4`.
- `node pushint.mjs <wasmoon>` -> pushint.out: BigInt `2n`, `9007199254740991n` and `-9007199254740991n` give `integer:` values; Number `2` throws `Cannot convert 2 to a BigInt`.
- `node negsize.mjs <wasmoon>` -> negsize.out. This used my own allocator written from section 2's text, without unsigned normalisation:
  - `string.rep` of 3 GiB and of 2 GiB + 1, plain and under `pcall`, ends with Lua's `resulting string too large`;
  - linear memory 16.0 MiB, 0 refusals, no negative `nsize` reaching the allocator, 0 glue console lines.
  - This refutes my own suspicion that a request over 2 GiB arrives as a negative signed `'iiiii'` argument and skips `growthRefusal`. No finding.
- Not run: Vitest, `pnpm check`, any build, any browser or device, the plan's tests (none exist yet). Nothing here ran with the prelude or inside a WebView. The C' result is Node V8 only; T1, P1 and D2 own the real runs.

### Observation and inference labels
- F1, F2, F4, F6, F8: observed in plan text and source; the mutant survival in F1 and F2 is REASONING from the leg's stated assertion, not a mutant run.
- F3: observed source path (`_malloc` export, plan steps 5 and 6). That production inputs fit in the initial memory is REASONING from the Stage B and C1 limits in the chain.
- F5: observed in Vite source. Whether a tree-shaken module counts in `moduleIds` is UNCERTAIN (no build run).

## Open items
- None blocking. F1-F9 and the O-1 and C-4 conditions go to the Orchestrator as MC-329 checklist items for the Stage A implementer. Gate 2 checks them against the diff and runs the M37, M71 and validation mutants.
- Owed by Stage A as the plan lists: section 11 stop rules 1-6, the build diagnostics (now with F5's expectation), D-pre, and P1 then D1-D5 and D9.

## Artifacts (scratch, mine; no repository writes)
- `C:/Users/yor42/AppData/Local/Temp/risu-b715/1447a/g1r1scratch/`: cprime.mjs, cprime.out, members.mjs, members.out, pushint.mjs, pushint.out, negsize.mjs, negsize.out.
- This file: `C:/Users/yor42/AppData/Local/Temp/risu-b715/1447a/gate1r1.md`.
