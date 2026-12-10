STATUS: PLAN READY

# #1651 design record (plan v6): out-of-renderer Lua, judged on performance and memory benefit

Design and sizing only; #1651 is a docs-only PR. This file becomes `Agents/stages/1651/PLAN.md` and is the only committed design record: every requirement, invariant, test and decision is stated here. Committed provenance, cited for origin only: `Agents/stages/1651/gates/` `sizing.md`, `advisor1.md`, `gate1r1.md`, `gate1r2.md`, `gate1r3.md`. Earlier plan versions (v1-v5) are not committed and are not cited for content.

Snapshot: worktree `.claude/worktrees/1651`, HEAD `b97b1948a369aaa35b13defc1074924ad8cbbca1` (origin/main), status clean. No code, device or PC run was made. Perf bars are soft; containment, safety and compatibility bars bind (MC-7895, MC-175). Every test is DESIGNED, NOT DEMONSTRATED; none is built under #1651.

Abbreviations (repository paths): `sc` `src/ts/process/scriptings.ts`; `st` `src/ts/process/mcp/scriptTool.ts`; `sh` `src/ts/process/mcp/script/scriptHost.ts`; `sb` `src/ts/process/mcp/script/scriptSandbox.ts`; `wm` `node_modules/wasmoon/dist/index.js` (1.16.0); `SA` `Agents/stages/1447/STAGE_A_HANDOFF.md`; `HP` `Agents/Findings-2026-12-07-heavy-profile.md`; `LAC` `Agents/Findings-2026-12-07-lua-api-cost.md`; `H1464` `Agents/stages/1464/STAGE_HANDOFF.md`; `SPIKE` `Agents/Findings-2026-12-07-lua-worker-kill-spike.md`; `ASYNC` `Agents/Findings-2026-11-28-async-measurements.md`; `M1T` `Agents/Reports/689-s3a-data/m1-note9-mainthread-timings.md`; `raw` `Agents/Findings-2026-12-08-dev-p1c-raw.md`; `RL`/`MA` `RendererLoss.kt`/`MainActivity.kt` in `src-tauri/gen/android/app/src/main/java/io/github/yor42/risutanium/`; `LC` `docs/workflow/live-checks.md`; `G` `Agents/stages/1651/gates/`.
Labels: MEASURED (repository record), INFERRED (from cited source), RECALLED-platform (not checked here), UNMEASURED.

## Summary

- Tool scripts (C1, #1651 as written): no performance or memory case. The #1447 Worker already keeps their CPU off the main thread, and their memory (+84.4-98.1 MiB) returns within 5 s. A native host moves memory and adds a cold start. The maintainer wants fault isolation explored (R-b: "Yes, spike first"), so **G0, a scratch-only AndroidX JavaScriptSandbox spike, runs as #1651's next stage** (OQ-G); G1-G4 stay conditional on G0's results returning to the maintainer.
- Trigger Lua is where a real benefit could be: main thread, no cap, one wasm factory never released, 45.4 % of Note 9 busy main-thread time before #1464. Its post-#1464 share and its renderer memory are UNMEASURED. Separate proposed tickets (maintainer): TL-1 measure on one leased Note 9, TL-2 release after idle, TL-3 Worker spike only if TL-1 shows Lua still blocks the main thread. Trigger-Lua caps are sized by their own ticket after TL-1's numbers (OQ-1n). Native trigger Lua is not proposed.
- X1 (device-local exit and loss record) is a settled new ticket under #1619; the Fold 7 gets it when it ships. Relaying its view's text was not in the asked option, so X1's session asks before sizing the view.
- Fold 7 observation: early-Nov 2026 MVP, a Lua-trigger card open at the event, rare, freeze not recovered. Consistent with uncapped main-thread trigger Lua, not evidence of cause; it raises TL-1's and rung 0's relevance and leaves C1's conclusion unchanged.
- Still open, deferred to their sessions: OQ-D (TL-2), OQ-E (after TL-1); C-OQ-a..d only if G0 leads to G1. No single number opens or closes scope.

## Requirements and scope

- In scope (docs only): answers to staging questions Q1-Q11; the per-candidate benefit judgement; the conditional C1 design; G0 rows; proposed tickets with Note 9 rows; settled answers and the Fold 7 observation record; open questions; dispositions of every advisor flag and Gate 1 finding.
- Out of scope: any application, Rust, Kotlin, manifest or CI change; any device or PC run in #1651; any consent, approval or audit change (MC-9733, MC-9735, MC-9736). Agents never touch the Fold 7 (MC-2776, `LC:35`); the Tab S9 only if asked.
- Binding for every candidate: web and Node keep a working path (MC-9732, issue twin constraint); upstream cards keep Lua-visible behaviour (MC-175).
- Binding C1 contract (REOPENED v5, `sh:7-21,31,149`, `st:21,135-154`): `ScriptHost.run(req, signal)`; exported `SCRIPT_CAPS` (10 s with start-up, MC-9730; 32 MiB counted heap, MC-9731; 128 MiB linear; 64 KiB result), imported by the UI; end classes `ok`, `time-cap`, `memory-cap`, `lua-error`, `bad-result`, `unavailable`, `stopped`; one running job, FIFO, a queued call's time starting at its own spawn; exactly one `terminate()` per call; a null port ends `unavailable`, no fallback; over 1 MiB of source plus string arguments ends `unavailable`; a 128 MiB refusal stays refused for the rest of the call. Keep the MC-9737 replaceable-host seam.

## Maintainer answers (settled; AskUserQuestion, 2026-12-11, verbatim labels)

| Question | Answer (verbatim) | Consequence |
|---|---|---|
| Device, symptom | "Fold 7, release MVP"; "freeze, and/or Crash to home." | crash device is observation-only; Note 9 numbers do not transfer |
| OQ-1 | "This ticket is also supposed to serve as performance improvement. build if it has benefit on other sides, such as performance and memory management." | PARK withdrawn; each candidate judged on benefit |
| OQ-2 home | "Phone's home screen" | the app process ended (Q9) |
| OQ-3 record | "Open X1 ticket (Recommended)"; asked description: "A new ticket under #1619: exit reasons, renderer crashes, script-call marks and a memory reading, shown in a read-only copyable view." | X1 is a new ticket under #1619 with those contents (Q11). The asked text has no relay clause, so relaying the view's text is not approved; X1's session asks before sizing the view |
| OQ-4 Fold 7 build | "When X1 ships (Recommended)" | maintainer installs a release MVP carrying X1 and CHORE-667 then |
| Trigger-Lua ticketing | "Separate tickets (Recommended)" | #1651 records the design, stays open for C1; TL-1, TL-2, TL-3 separate proposed tickets; no scope amendment |
| R-b isolation as product property | "Yes, spike first" | G0 before any build; G1-G4 conditional on G0 results; R-b met for the spike only |
| Device lease | "Yes, in TL-1 (Recommended)" | TL-1's session leases one Note 9 (MEASURE build, synthetic data, never the Fold 7); nothing runs in #1651 |
| OQ-1n trigger-Lua caps | "After TL-1 numbers (Recommended)" | TL-1 L1 reports per-handler maxima; a ticket of its own then sizes the hook and carries the top-level-chunk gap (rung 0) |
| OQ-G G0 placement | "#1651 next stage (Recommended)" | G0 runs as #1651's next stage; its results and handoff go under `Agents/stages/1651/`; #1651 stays open |
| OQ-F Fold 7 follow-ups | asked now; answers below | observation record below |
| OQ-5 tool-script levers | "No, not now (Recommended)" | no tool-script lever now; R1 stays an optional tidy-up only |

Plan sequencing, not a ruling: TL-2 after TL-1's result follows from the ticketing and lease answers (OQ-C read as settled); `Agents/mc/1651.md` records it as sequencing.

### Fold 7 observation record

How the phone is read: observation only (MC-2776, `LC:35`): no adb, test build or test data, and no agent action on it. The maintainer answers questions about it, asked through AskUserQuestion as yes/no or multiple-choice options; any wording beyond an offered option is the maintainer's to give.

| Item | Answer (verbatim) |
|---|---|
| crash device, symptom | "Fold 7, release MVP"; "freeze, and/or Crash to home." |
| where a crash ends | "Phone's home screen" |
| installed build | "MVP of early Nov 2026" |
| a card with Lua triggers open at the freeze or crash | "Yes" |
| how often | "Rarely" |
| freeze outcome | "Had to close it" |

Reading (INFERRED; n is tiny and nothing was recorded on the device):

- An early-Nov 2026 build predates the #1447 tool-script Worker (Stage A merged 2026-12-09, PR #1655) and #1464 (merged 2026-12-07), so that phone runs no tool-script host and the pre-#1464 trigger-Lua path (`git log origin/main` merge dates). Whether it carries CHORE-667 (on main 2026-11-09) is UNKNOWN, so "home screen" still reads as in Q9.
- A freeze that did not recover, with a Lua-trigger card open, is consistent with uncapped main-thread trigger Lua (no time cap and no kill, B and rung 0). It is equally consistent with other main-thread hangs or a renderer heading for OOM, so it is not evidence of cause.
- Consequence: it raises the relevance of TL-1 and of the rung-0 cap sizing. It does not change the C1 conclusion: C1 concerns tool scripts, which that build does not run.

## Approach and stages

### A. Benefit: tool scripts (C1)

| Axis | Today (Worker) | Native host (A5/A1) | Gain | Basis |
|---|---|---|---|---|
| Main thread | renderer ~1.0 core in hangs A-D, page answered within 60 ms (`SA:48`); only `DedicatedWorker` busy (`SA:49`) | other process | none | MEASURED |
| Renderer memory | +84.4-98.1 MiB, bound 136.1, back within 5 s, same pid (`SA:52`) | ~+8 MiB control | ~85-100 MiB for ≤10 s per approved call | MEASURED / INFERRED |
| Device memory | in renderer | same bytes plus a process baseline (A1 ART per call; A5 sandbox and V8 isolate) | negative | INFERRED; baseline UNMEASURED (G0-3) |
| Page heap | Worker wasm is outside `jsHeapSizeLimit`, the one recorded loss class (raw:209,211) | outside | none | INFERRED |
| Cold start | 487 ms first, then 248-345 ms (`SPIKE:114`); D1 ~200 ms (`SA:47`) | fork/bind or sandbox start | likely worse | UNMEASURED (G0-2) |
| Speed | wasm | A1 native maybe faster (RECALLED); A5 same | A1 only, and a parity cost | UNMEASURED |
| Run-on after kill | ~0.4-0.55 core ~3 s (`SA:48`), ≤1.5 core-s (`SPIKE:122`) | ends at death | ≤1.5 core-s | MEASURED / INFERRED |
| Background (D9) | Worker kept ~1 core, ended `time-cap` at 10.9 s (`SA:53`) | may be scheduled differently (RECALLED) | unknown (G0-9) | MEASURED |

Only gain: transient renderer relief. The value asked for is fault isolation (a Lua VM escape or host OOM cannot take the renderer down) = R-b.

### B. Benefit: trigger Lua (REOPENED v5)

- Lifetime: one module-level `luaFactory` (`sc:33`), built by `makeLuaFactory`/`ensureLuaFactory` (`sc:1502-1542`), assigned only at `sc:1521`, never released. One factory = one `LuaWasm.initialize`, shared by every engine (`wm:1663-1705`, confirmed by Gate 1 r2), so one linear memory (INFERRED). Eviction calls `global.close()` (`sc:255`; floor 8 per mode, `sc:177`), which does not shrink linear memory: WebAssembly memory only grows (RECALLED-platform). The page keeps a high-water mark for life.
- Thread: main thread; `runScripted` (`sc:191`) is awaited by `triggers.ts:1765`, and via `runLuaEditTrigger` by `scripts.ts:442` and `index.svelte.ts:2946,2953` (INHERITED v4, confirmed by Gate 1 r2).
- Caps: none configured (`createEngine({injectObjects: true, enableProxy: false})`, `sc:257`; no `functionTimeout`/`LuaTimeoutError` in non-test `src`). wasmoon already offers an instruction-count hook timeout (`setTimeout` installs `lua_sethook` every `INSTRUCTION_HOOK_COUNT` = 1000 instructions and raises `LuaTimeoutError`, `wm:82,317-335`; per-run `options.timeout`, `wm:144-180`; engine `functionTimeout`, `wm:754-755,1187`) and a per-engine heap cap (`traceAllocations` + `setMemoryMax`, `wm:516-530,1187-1189`).
- API shape: `declareAPI('<name>', [async]` matches 59 times (COMPLETE for that pattern): 11 async, 4 promise-returning, 5 hidden, **39 card-visible synchronous** (`getChatVar`, `cbs` over live state, `getLoreBooksMain`, `getFullChatMain`, setters), called without `:await()` (INHERITED v4, confirmed by Gate 1 r2).
- Note 9: `crossOriginIsolated=false`, no `SharedArrayBuffer`, 8 cores (`M1T:17`); no COOP/COEP in app source.

Cost (pre-#1464 unless stated):

- Note 9 heavy send: Lua 45.4 % of busy main-thread time; click to visible 2,190 ms warm, 2,543 cold vs 39 ms light (`HP:8,12`).
- PC: Lua handlers 6,970 ms = 47.9 % of busy (`LAC:37`); scripts' own work 83 % (`LAC:41`); `editOutput` 5,141 ms over 3,956 calls = 74 % (`LAC:12,45`); chat-open `editDisplay` 26-33 % of busy (`LAC:61`).
- #1464 step 2 (PC): readers 8.1x; `onInput`+`onOutput`+`onStart` 4.1x (`H1464:44`); those were 1,342 of 6,970 ms (`LAC:45`). INFERRED: ~1,015 ms saved; Lua stays ~85 % of its total; its busy share falls 47.9 % to ~44 %. `editOutput`/`editDisplay` untouched. **The Note 9 row was never run** (`H1464:47`): 45.4 % is an upper reference for the pre-append window; streaming and chat-open shares probably remain.
- The fixture runs one 2,003-line script from 4 triggers (`HP:16,110`); a one-script card may pay ~a quarter (INFERRED).
- **Memory: UNMEASURED.** `HP:76` (229/225/199 MB) is `dumpsys meminfo io.github.yor42.risutanium`, the app process. The repository record keeps the two apart: raw:210-211 polls that command separately from `dumpsys meminfo <renderer pid>` and reports "App (browser) process PSS 177-178 MB" beside the renderer figures (scratch provenance for HP:76 itself: the #1462 run record's header `pid 6462 [io.github.yor42.risutanium]`). Trigger Lua's wasm memory is in the WebView renderer, a separate sandboxed process that #1462 did not measure; the light row also followed a fresh launch. TL-1 L0-L2 measure it by renderer pid. Glue starts at 16 MiB linear (`SA:30`); only touched pages count (RECALLED).
- Cold: `engine:create` 17 ms over 6 engines (PC, `LAC:47`); Note 9 cold-warm ~353 ms (INFERRED to include factory init).

### C. Ladder for trigger Lua (MC-9720: workers first; native only where no JS twin is needed)

0. **Caps on the main thread.** wasmoon's count hook (and optionally `setMemoryMax`). Gain: interrupts pure-Lua infinite loops ("freeze") with no Worker. Limits: no interrupt inside a long sync JS callback (`cbs`); hook and tracing overhead UNMEASURED; `setMemoryMax` bounds each engine's heap, not the shared linear memory. **Top-level-chunk gap:** `functionTimeout` arms only on calls through wasmoon's function extension (`wm:754-755`), which covers the handlers fetched by `luaEngine.global.get('onInput'|...)` (`sc:1370-1438`); the script body runs through `engine.doString(...)` (`sc:1330`), which reaches `callByteCode` and `thread.run(0)` with no timeout option (`wm:1207-1228`), so a top-level infinite loop would still freeze the page. `Thread.setTimeout` (`wm:317-335`) can be armed on the global thread before `doString`; that the new thread inherits the hook (Lua 5.4 `lua_newthread`) is RECALLED-platform. The rung-0 ticket names this gap or accepts it. Card-visible: a long legitimate trigger would error (MC-175). Settled (OQ-1n): sized by its own ticket after TL-1 L1's per-handler maxima.
1. **Release after idle (C2; four hosts, no twin; MC-9723, MC-9727 precedents).** Drop `luaFactory` and all engine states after N idle minutes so wasm memory can be collected (INFERRED that no global keeps the module alive; L3 tests it). Gain: the renderer's page-life Lua high water, size UNMEASURED. Cost: next trigger pays ≤ ~0.35 s once (upper reference); Lua globals reset as on eviction or reload (OQ-D). **GO-after-measurement** (TL-1, TL-2), based on the factory lifetime, not on a memory size.
2. **Worker offload (C3).** Gain: free main thread while Lua computes; hangs inside sync callbacks become killable (pure-Lua loops already covered by rung 0). It does not shorten the send wait (the send path awaits `onInput` and edit listeners before appending, `HP:10`). No renderer memory gain (a Worker is a renderer thread, `SA:48-49`). Blocker: 39 sync APIs must return within the Lua call: a blocking call needs `SharedArrayBuffer`+`Atomics.wait`, hence cross-origin isolation, absent on the Note 9, and COOP/COEP can block cross-origin card assets (RECALLED; MC-175 risk); a snapshot cannot serve `cbs`/`getLoreBooksMain` without moving `risuChatParser`; async APIs break upstream cards (rejected). Sync callbacks also stall while the main thread renders. Sync XHR to native rejected (two IPC hops per callback; `invoke` 16 B median 10.0 ms, `ASYNC:15`; no web twin). **TL-3 spike only if L1 shows Lua still blocks the main thread.**
3. **Native trigger Lua (C4): not proposed.** Needs a JS twin (MC-9720); thousands of sync round trips per send; parity breaks (float/error text, `pairs()` order, `H1464:35`, MC-8810); `injectObjects` passes live JS functions (`sc:257`).

### D. Recommendation per candidate

| Candidate | Recommendation | Deciding | Missing (who) |
|---|---|---|---|
| C1 native tool-script host | **No build on performance or memory. Isolation wanted (R-b, spike only): G0 as #1651's next stage, then the maintainer decides G1.** A1 only if A5 fails | page ≤60 ms today; ~85-100 MiB for ≤10 s; device memory grows | A5 wasm support, start-up, baseline, heap-limit semantics, kill latency, API 24-28 (G0) |
| C2 release after idle | GO-after-measurement | factory never released (`sc:1521`); ≤ ~0.35 s once | renderer high water, release PSS delta, cold penalty (L1-L3) |
| C3 Worker offload | TL-3 only if L1 shows main-thread blocking | 45.4 % upper ref; 39 sync APIs; no SAB | post-#1464 share (L1); isolation and round trip (S1-S3) |
| C4 native trigger Lua | not proposed | MC-9720, MC-175, IPC | none |
| C5 X1 | new ticket under #1619 (maintainer) | Fold 7 is the only crash device | its sizing; relay asked by its session |
| Rung 0 caps | own ticket after TL-1 (OQ-1n settled) | freeze class; card-visible; top-level-chunk gap | per-handler maxima (L1) |

Soft framing only (MC-7895): long Lua tasks of hundreds of ms in L1 make TL-3 worth its cost; L3's PSS delta says what C2 returns, whatever its size. Each result returns to the maintainer.

### Q1 Process model (conditional C1)

| Option | Isolation (Q4) | Kill and memory | Build cost | Verdict |
|---|---|---|---|---|
| A5 AndroidX JavaScriptSandbox running the same `glue.wasm` and TS sandbox code | platform isolated process, app-exclusive, no app data unless passed (RECALLED-platform; provenance `G/advisor1.md`) | `close()` ends process and pending evaluations; isolate heap maximum as backstop; in-wasm allocator keeps MC-9731 exactly | no second Lua build, no JNI, no own Service; classic-script bundle | **first; G0**. UNKNOWN: WebAssembly support in the sandbox (G0-1 stop); glue without web APIs (`setTimeout`, `TextDecoder`, `performance.now`); heap limit vs wasm memory; start-up; library minSdk vs app 24; API 24-28 (one legacy sandbox; dedicated need API 29) |
| A1 `<service android:isolatedProcess="true" android:process=":luahost" android:exported="false">`, bound per call | separate UID, no app files, no INTERNET, no Keystore alias (INFERRED-platform) | unbind lets the system kill it, plus child watchdog `_exit`; `RLIMIT_AS` unusable in a zygote child | second Lua build in `alib`; JNI keep rule under minify; ART baseline per call | second, if A5 fails |
| A2 exec of `lib*.so` | same UID; needs own seccomp-bpf | clean kill, rlimit | legacy packaging; Android 12+ limits forked children (RECALLED-platform) | rejected |
| A3 same-UID `android:process` | fails Q4 (reads `consent/script-approvals.json`) | `killProcess` | small | rejected |
| D1 re-exec `current_exe() --lua-host`; D2 sidecar | same user; desktop keys plaintext (`keyVaultStore.svelte.ts:21-22`, `keyAccess.ts:37`, INHERITED v3) | Job Object / `RLIMIT_AS`+`PDEATHSIG` / macOS watchdog | three OS sandboxes; D2 per-triple builds | only if C-OQ-c |

### Q2 IPC cost (estimate)

Payload ≤24 KiB source (MC-9734) + ≤64 KiB args (`st:21`); reply ≤64 KiB or 4 KiB error. `invoke` 16 B median 10.0 ms (p95 17.9), 1 MiB 192.4 ms (`ASYNC:15`). A1 estimate: ~12-20 ms typical, ~25-45 ms at the largest payload, plus an UNMEASURED, likely dominant cold start; not decision-driving against 10 s and a per-call prompt. Binder (RECALLED-platform): the 1 MiB ceiling would fail in transport, so validation and the ceiling stay page-side and bytes are capped at the Kotlin boundary; A5's transaction-limit feature is G0-8.

### Q3 Memory and kill from outside (same caps, same end classes)

| Limit | Today | Native requirement |
|---|---|---|
| 32 MiB heap | counted allocator refuses: catchable `LUA_ERRMEM` | A5 unchanged. A1 counted allocator in `lua_newstate`, NULL past the cap; aarch64 counts more bytes than wasm32, so "same number or same behaviour" is C-OQ-d |
| 128 MiB bound | `growthRefusal` refuses once `align64k(max(linearNow + block + 1 MiB, 1.2 x linearNow))` > bound (`sb:112-121`); sticky (`sh:14-16`, D5(v) `SA:51`) | A5 unchanged. A1 allocator serves only from one fixed 128 MiB region; growth past it is a catchable refusal. **Latch:** after the first region refusal, every later growing request in that call is refused even after Lua frees space. Near-bound rows are declared bands. No OS limit or RSS watchdog in the contract |
| OS/RSS/low-memory death | n/a | `unavailable`, delivered by a binder death notice, else `time-cap` at 10 s |
| 10 s | page timer, `Worker.terminate()` | JS timer still decides `time-cap`; `terminate()` unbinds once (A1) or `close()` (A5); child self-exits at timeMs + grace |
| one kill per call | `port?.terminate()` once (`sh:149`) | one idempotent cancel |
| single flight | one Worker per host | Kotlin client ends any earlier binding; replies carry a per-call token |
| page death | takes the Worker | a renderer loss already ends the app process (`RL:143-145`, `MA:435`); uncovered: page reload in a living app (AC4) |

End classes: child `done`/`fail{memory, lua-error, bad-result, unavailable}` as today; timer `time-cap`; abort `stopped`; death without reply, bind failure, or legacy bridge mode without the listener (null port) `unavailable`.

### Q4 Key and consent unreachable

Android: A5 or A1 by OS isolation, plus only the five `run` fields cross and the interface exposes only `run` and `cancel` (I-N3); A2 only with an own seccomp allow-list (two fds, mmap/munmap/madvise/brk, futex, clock_gettime, exit_group), rejected. Desktop: no plain spawn (plaintext keys; `RISU_*_KEY|TOKEN` from the environment, INHERITED v1); minimum `env_clear()`, no inherited handles and one sandbox per OS (AppContainer, seccomp or landlock, `sandbox_init` deny-all); recommended: desktop keeps the Worker (C-OQ-c, an MC-091 narrowing). The Worker meets Q4 by construction on every host; native isolation is defence in depth against a Lua memory-corruption escape.

### Q5 Consent and audit unchanged

REOPENED v5: `scriptHash`, `lookupScriptApproval` (`st:140-141`), synchronous `unchanged()` (`st:145`) under the comment "Nothing is awaited between this re-check and the start of the run" (`st:144`), then `scriptHostOnce().run` (`st:154`). The gate pipeline writes gate and audit. A native host is a port behind `createScriptHost` (`sh:122`); MC-9733/9735 untouched. X1's mark keeps this order.

### Q6 Second-build burden

A5: none for Lua; bundle plus G0. A1 (mlua `lua54` vendored): crates pinned with `=`; a CI parity pin pairing `package.json` wasmoon with lua-src (wasmoon's Lua patch release UNKNOWN, M2-1); the same chunks `=prelude`, `=runner`, `=script`, text mode, same validation; one corpus from the real `runSandbox` (MC-329) read by Vitest and `cargo test`; divergence classes float text, error text, `size_t`, 64-bit count near 32 MiB, near-bound linear rows; every wasmoon bump becomes two-host; Kotlin JVM tests run in no workflow. A1 via wasmi over `glue.wasm`: identical Lua, but time-cap parity changes; imports UNKNOWN.

### Q7 Web, Node, unavailable host

Web and Node keep the Worker (MC-9732). `st:28` (`host ??= createScriptHost()`) is the single creation point where a selection would go. Unavailable native host: C-OQ-a.

### Q8 Measurable on the Note 9 (D1-D5, D9)?

Tool scripts: mechanically yes: D5(i)/(ii) renderer rise from +84.4-98.1 MiB to ~+8.1 MiB; D1 likely slower; D2/D4 no main-thread gain; D9 background behaviour of a child is G0-9. Not a loss reduction: Stage A had 0 losses, and renderer PSS headroom from idle (157,309-160,833 kB, raw:234; 160,801 at raw:211) to the one loss (peak 1,667,464 kB, raw:211) is ~1.44 GiB, ~11x the RSS-derived 136.1 MiB bound (`SA:52` samples renderer RSS; the order of magnitude holds across PSS and RSS). Trigger Lua: yes, L0-L3 and S1-S3.

### Q9 Go/no-go and re-ask triggers for C1

- Decision: no build on benefit; R-b fired for a spike only (G0); G1 needs a maintainer decision on G0 results. Context: the only classified loss reads `didCrash=true` (raw:222) after ~23 s near 1.65 GB renderer PSS, page heap limit 1.53 GB (raw:209,211). **H1 (page-heap OOM):** that record supports a page-heap OOM (INFERRED-platform; raw:229 UNCERTAIN). "Phone's home screen" = the app process ended: abort before CHORE-667, an EXIT path after it (background, third loss in 60 s, failed step; `RL:73-77,138`), or a kill. The Fold 7 runs an MVP of early Nov 2026 (maintainer); whether it carries CHORE-667 is UNKNOWN (observation record).
- Re-ask triggers (any one re-asks the maintainer; none decides a build):
  - R-a, per loss event L: Group 1 [(A) RendererLoss `didCrash=true` with page heap < 90 % of `jsHeapSizeLimit` at the latest X1 call mark before L, OR (B) a low-memory kill: RendererLoss `didCrash=false`, an exit record with a low-memory reason, or `lowMemory=true` at L] AND Group 2 [(C) **the latest X1 call mark before L in the same app-process lifetime (process ordinal) is a start mark**, OR (D) a call-end mark within 5 s before L, the return-to-baseline window `SA:52`]. 90 % is soft. M0 runs no tool-script call and can never fire R-a. Decidable on the Fold 7 once its build carries X1.
  - R-b: fired 2026-12-11 for G0; a build needs a new decision.
  - R-c: a ticket raises `SCRIPT_CAPS`.
- Amendments a G1 build needs (proposals): MC-9732 "...the page's own Worker, or on Tauri Android an isolated process with the same caps and classes; never a server process"; MC-9730 "...Worker or sandbox process"; MC-9731 fixed-region wording (A1); MC-9737 settled, "one Worker or sandbox per call"; MC-9720 only for A1 (A5 has no twin).

### Q10 Staged tickets

Path 1, tool scripts (#1651 stays open for C1):

| Step | Scope | Tier / review | Costly to reverse | Starts when |
|---|---|---|---|---|
| stage 1 | this record | Tier 2, Gate 1 and 2 | no | now |
| G0 | A5 spike, scratch, no repository change; rows below | spike; fresh reviewer reads the result | no | #1651's next stage (OQ-G); results and handoff under `Agents/stages/1651/` |
| G1 | core plus conformance (A5 bundle and port; A1 `lua_host` crate, latched region allocator, two-engine corpus) | Tier 2, opus-reviewer | A1: C dependency in every Android build | maintainer decision on G0 |
| G2 | Android port and client landing dark (MEASURE only, #1696 precedent): token, binder death, page-side validation | Tier 2, opus-reviewer + senior-advisor | A1: manifest, JNI ABI, isolation claim | G1 |
| G3 | selection at `st:28`, own decision | Tier 1-2 | no | G2 |
| G4 | desktop | Tier 2 | yes | C-OQ-c |

G0 rows (throwaway APK from a scratch worktree outside the repository; one leased Note 9 as TL-1; synthetic data; API 24-28 on an emulator; results to the maintainer, no threshold decides): **G0-1 first, as G0's stop condition:** the sandbox can run WebAssembly at all. androidx.javascriptengine gates wasm compilation and array-buffer hand-over behind WebView-version-dependent features (`JS_FEATURE_WASM_COMPILATION`, `JS_FEATURE_PROVIDE_CONSUME_ARRAY_BUFFER`; RECALLED-platform, checked by G0-1); record the WebView version with the result. If wasm is unsupported, G0 stops, G0-2..9 are not run and the result returns to the maintainer (A5 fails; A1 is the G1 question). Then, still in G0-1, the same glue and sandbox code under JavaScriptSandbox, missing web APIs and shims; G0-2 create to first result, cold and warm n=20; G0-3 sandbox PSS/RSS idle and at the D5 staircase peak (`dumpsys meminfo <sandbox pid>`), renderer PSS change, sandbox process name, pid differs from the renderer's; G0-4 whether the isolate heap maximum counts wasm memory and how a breach ends; G0-5 `close()` to pid gone over hangs A-D; G0-6 API 24-28 behaviour and library minSdk; G0-7 D5 staircase, D5(v) rows and the real-producer corpus give the Worker's classes; G0-8 1 MiB payload and the transaction-limit feature; G0-9 a hang while backgrounded; APK size added.

Path 2, trigger Lua (separate proposed tickets):

| Ticket | Scope | Tier / review | Costly | Depends on |
|---|---|---|---|---|
| TL-1 | MEASURE-build hook reporting linear bytes with a release action (MC-9724 precedent); rows L0-L3, also #1464's owed row | Tier 1-2; Gate 2 fresh Sonnet | no | none; leases one Note 9 |
| TL-2 | release after idle, four hosts (I-T1..I-T5) | Tier 2, opus-reviewer (MC-175) | no | TL-1 result, OQ-D |
| TL-3 | spike: isolation on four hosts; sync round trip (S1-S3) | spike | no | L1 shows blocking, maintainer (OQ-E) |
| TL-4 | Worker offload design, MC-697 bounded rewrite plan | Tier 2, opus-reviewer, senior-advisor | yes | TL-3, maintainer |
| TL-5/6 | land dark, then flip as its own decision | Tier 2 | yes | TL-4 |
| rung 0 | count-hook cap sizing, including the top-level-chunk gap | own ticket | no | TL-1 L1 maxima (OQ-1n) |

### Q11 Measurement and diagnostic tickets (none runs in #1651)

- **X1 (new ticket under #1619, per the asked option text; R-5 is a risk bullet there, `Agents/stages/1619/PLAN.md:163`).** (1) On start (API 30+): `getHistoricalProcessExitReasons` (reason, status, importance, pss/rss, timestamp, description), `isLowMemoryKillReportSupported()`. (2) Durable RendererLoss event: wall time, `didCrash`, action, foreground; today `didCrash` is only logged (`MA:410-411`); precedent `persistLossTimes` with `commit()` (`RL:85-88`); null detail maps to `false` (`RL:51`). (3) At each loss: `MemoryInfo` `availMem`, `totalMem`, `threshold`, `lowMemory` (R-a B). (4) Durable time-only call marks at start and end (every end class incl. `stopped`): wall time, call ordinal, app-process ordinal, no content; app-side so they survive loss and kill; no await between `unchanged()` and `run` (a lost non-awaited mark is accepted); bounded ring (R-a C, D). (5) Each mark carries `usedJSHeapSize`, `jsHeapSizeLimit` (R-a A). (6) Optional renderer-unresponsive events (API 29). (7) Read-only view, copyable text, no chat or character content. Relaying its text to agents goes beyond answering asked questions (`LC:35`) and was not in the asked option, so it is not approved; X1's session asks the maintainer before sizing the view. (8) Optional linear-bytes sample per trigger engine, only if TL-1 shows a material high water. Platform facts RECALLED, checked in X1's sizing; new persisted kind on the live MVP (MC-350), Tier 2; export exclusion is its MC-774 question.
- **TL-1 rows** (one leased Note 9, MEASURE release APK, synthetic data, never the Fold 7). Fixture: `heavy1462` regenerated by the #1462 generator (seed 1462) and imported through the app's own `.bin` import (real producer, MC-329), plus a synthetic allocation card (`triggerlua` `onInput` building ~64 MiB of Lua strings, then dropping them). The import needs the system picker, which the guard cannot drive. Two routes: a per-run route ruling by the maintainer (`LC:47`; precedent `HP:123`), or the maintainer's own tap on the native picker, which the session asks for (`LC:121`); with neither, the rows are NOT RUN. Instruments: `__risuChatPhases.snapshot()`; `performance.memory`; renderer pid via `ps -A -o PID,RSS,NAME | grep sandboxed` (`SA:52`), then `dumpsys meminfo <renderer pid>` at marks only; app PSS, if recorded, is labelled and never read as Lua memory; linear-bytes hook; long tasks > 50 ms; guard dry-run first; temperature; n=3.
  - L0 cold start, no chat: renderer PSS/RSS, page heap.
  - L1 heavy chat, 3 warm sends: click to visible, busy time, Lua long tasks (count, max), `mode:*` totals and per-call maxima (for the rung-0 ticket, OQ-1n), linear bytes, renderer PSS; #1464's owed row.
  - L2 allocation-card send: linear bytes and renderer PSS before, after, after 60 s idle plus CDP `HeapProfiler.collectGarbage`.
  - L3 release action plus GC: renderer PSS delta = what C2 returns; next heavy send vs L1 warm = cold penalty.
- **TL-3 rows (scratch):** S1 COOP `same-origin` + COEP `credentialless` on the Tauri Android protocol, WebView2, Node, a static host: `crossOriginIsolated`, `typeof SharedArrayBuffer`, whether a synthetic cross-origin image and iframe from loopback still load (block proofs on `*.invalid`). S2 10,000 sync Worker-to-main round trips (`Atomics.wait`): median, p95, main thread idle and with a repeating 200 ms task. S3 S2 on WebView2 and desktop Chrome.
- **M0 (optional, linked to #1619 (R-5)):** Note 9 MEASURE build, allocate to failure, JS-object and ArrayBuffer arms, n=3: `didCrash`, page heap and limit, renderer RSS/PSS, MemAvailable. Tests H1 (page-heap OOM, Q9); no tool-script call.
- **R1 (PC, minutes):** A4(a) corpus at linear rungs. By `sb:112-121`, a 64 MiB bound refuses all growth from 57.6 MiB, so the accepted 57.6 MiB row (`SA:40`) would flip; usable rungs ~72 MiB (max 68.8) or ~96 MiB (max 82.6), saving 30-50 MiB for seconds. Optional tidy-up only (OQ-5 settled: no tool-script lever now).
- **M2-1:** wasmoon 1.16.0's Lua patch release (docs read). **W1 (new ticket):** WebView2 Worker rows on the desktop release exe (D2, D4 20 cycles, D5), a #1447 gap.
- Dropped: M1, M2-2, M2-4, M3, M5, the corpus Worker arm. M3's child rows (distinct pid per call over 20 hang-then-next cycles, binder-death latency, API 24-28 pass) return inside G2 only if A1 is chosen.

## Expected files

- #1651 (docs only): this file as `Agents/stages/1651/PLAN.md`; the gate files under `Agents/stages/1651/gates/` (`sizing.md`, `advisor1.md`, `gate1r1.md`, `gate1r2.md`, `gate1r3.md`); `Agents/mc/1651.md` with every row of the settled-answers table (rulings and the Fold 7 observation answers), each quoting the option text actually asked, under lane A's MC block, and the TL-2-after-TL-1 sequencing recorded as sequencing; `Agents/stages/1651/STAGE_HANDOFF.md` at the stage boundary, since #1651 stays open and G0 is its next stage (MC-3621). No application file; CI skips all of them; no CI-covered file imports them.
- Leads only: G0 none in the repository (its results and handoff later under `Agents/stages/1651/`); TL-1 `sc`, `src/ts/process/chatPhaseRing.ts`; TL-2 `sc`; rung 0 `sc`; X1 `MA`, `RL`, `st`, a view; G1-G3 a sandbox bundle, native port, Kotlin client, `st:28` (A1 adds manifest, Rust crate, JNI).

## Invariants and compatibility

Conditional C1:

- I-N1 same `ScriptHost` contract and `SCRIPT_CAPS`; native host is a port; JS timer, queue, reply guard reused.
- I-N2 prelude allowlist, text chunks only, no host function reachable from Lua except the allocator.
- I-N3 only `type, source, args, schema, caps` cross; no consent, key, env var or file handle; A1 `isolatedProcess="true"`, `exported="false"`.
- I-N4 one child or sandbox per call, token single flight, one cancel, self-exit at timeMs + grace.
- I-N5 web and Node select the Worker; no retry on another host unless C-OQ-a(c), which rewrites I-N5.
- I-N6 the second bound is a catchable refusal on every host, latched for the call; OS or RSS death is `unavailable`.

TL-2 (its plan inherits these):

- I-T1 no release while any Lua call is in flight; the release takes every mode mutex, then re-reads the mode set and repeats until no unheld mode exists, because `getOrCreateModeRecord` creates a mode record synchronously on demand (`sc:1544-1552`) and a call in a new mode can start while the release is acquiring the existing mutexes. Equivalent alternative: every call checks a release generation, not only calls queued behind a held mutex. Without this, such a call keeps an engine of the released module, and the next rebuild leaves two Lua modules live.
- I-T2 a call that passed `ensureLuaFactory` (`sc:220`, which returns at once when the factory is set, `sc:1525`) and then waited on a mutex the release held must not reach `luaFactory.createEngine` (`sc:257`) without a factory: a factory check or rebuild inside the mutex, or a release generation re-checked after the release holds every mutex.
- I-T3 the next call rebuilds the factory with the identical `json.lua` mount and identical results.
- I-T4 no Lua-visible API change (MC-175). I-T5 same on all four hosts.

Rung 0 (its ticket inherits): a cap applies to the top-level chunk as well as to handler calls, or the ticket states the gap as accepted.

Worker offload (TL-4): the 39 sync APIs keep returning inside the Lua call; hosts without isolation keep today's path (same JS, no twin under MC-9720).

Compatibility: no persisted format, `.bin` or `.rtb` change in #1651 or G0; MC-175/223/350 not engaged; scripts stay out of `.bin` (MC-9734). X1's data is fork-only diagnostics (MC-774 for X1).

## Acceptance scenarios

- AC0 (#1651): this file states the per-candidate recommendation with deciding and missing numbers; the trigger-Lua location, rungs 0-3 (with the top-level-chunk gap) and the sync-API blocker with sources; trigger-Lua memory as UNMEASURED; R-a with grouping, same-process (C) and 5 s (D); Q1-Q11 including the full conditional C1 design (Q1-Q7, I-N1..6, AC1-8, RT, MU, G0-G4, C-OQ-a..d); G0 rows with the wasm stop condition first; every settled answer verbatim and the Fold 7 observation record; every advisor flag and Gate 1 r1-r3 finding with disposition; provenance only from committed gate files.
- AC0b: the deferred questions are asked by their owning sessions; closing #1651 by hand is always asked (MC-2744).
- C1: AC1 corpus parity with near-cap and near-bound bands (A1). AC2 hangs A, B, C', D end `time-cap` at ~10 s, child gone within grace. AC3 staircase `memory-cap`; caught heap and linear refusals continue; after a linear refusal growth stays refused even after frees; renderer rise < 8 MiB. AC4 a page reload leaves no live child after timeMs + grace; a new run ends a stale one. AC5 the isolation probe cannot open `consent/` or a socket. AC6 selection per C-OQ-a, never a silent retry. AC7 consent and gate tests pass unchanged. AC8 binder death ends `unavailable` well before 10 s.
- TL-2: AC-T1 release after idle with no call; AC-T2 a call resets the countdown; AC-T3 a release never interleaves with a call, including one queued behind it (I-T2) and one in a mode created during the release (I-T1); AC-T4 the first call after a release gives the same result for a pure card.

## Required tests

None built under #1651. C1 rows target A1; an A5 route drops RT1's dual engine, RT3b and RT8. All DESIGNED, NOT DEMONSTRATED.

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| RT1 | AC1 corpus, both hosts | compatibility guard (passes once both exist) | n/a | corpus from the real `runSandbox` (MC-329) |
| RT2 | AC2 watchdog | regression reproducer | G2 head without watchdog: child with no cancel outlives timeMs + grace | cargo test, hang D |
| RT3 | AC3 caught heap refusal | compatibility guard (before and after) | n/a | `luaFixtures` pcall row |
| RT3b | AC3 region refusal and latch | regression reproducer | (1) G1 head enforcing by kill/abort: `unavailable` instead of `ok survived`; (2) G1 head without latch: after refusal, `collectgarbage()` and a growing request succeed where wasm refuses | real-producer rows (D5(v) shape, refuse-free-grow row from the wasm host) |
| RT4 | AC4 token | regression reproducer | G2 client without token: a stale reply resolves the new call | Kotlin JVM, fake binder (session runs it; not in CI) |
| RT5 | AC5 manifest guard | compatibility guard | n/a | `androidRelease.mjs` on the manifest |
| RT6 | AC6 no retry | regression reproducer | retrying selection returns `ok` where `unavailable` expected | fake port failing `onFailure` |
| RT7 | one cancel | compatibility guard | n/a | scriptHost tests, fake channel |
| RT8 | parity pin | compatibility guard | n/a | `package.json` + `Cargo.toml` pin |
| RT9 | AC8 binder death | regression reproducer | G2 port without death handler ends `time-cap` at 10 s | port dropping without reply |
| RT10 | page-side 1 MiB ceiling | regression reproducer | G2 port validating in the child: oversized request fails in transport | TS test, native port |
| DR | D1-D5, D9, child rows | diagnostic/acceptance | n/a | Note 9 MEASURE build, synthetic |
| TT1 | AC-T1 (fake timers, injected factory seam) | regression reproducer | origin/main `b97b1948a`: past idle the seam reports 0 releases, expected 1 | real wasmoon, synthetic `triggerlua` card |
| TT2 | AC-T3 no release during a call | regression reproducer | TL-2 head releasing without the mutex: an async handler awaiting a held `simpleLLM` sees its engine closed | held-promise fixture as in `scriptings.engineCache.test.ts` |
| TT3 | AC-T4 | compatibility guard (before and after) | n/a | `scriptings.chatReaders.test.ts` goldens after a release |
| TT4 | AC-T2 | regression reproducer | TL-2 head without reset: call at idle-1 s, release at idle+1 s | fake timers |
| TT5 | AC-T3: (a) call queued behind a release (I-T2); (b) call in a mode created during the release (I-T1) | regression reproducer | (a) TL-2 head with I-T1 only: the queued call throws at `luaFactory.createEngine` (factory undefined); (b) TL-2 head that holds only the mutexes present at release start: the new-mode call keeps an engine of the released module and, after the next rebuild, the factory seam reports two live modules, expected one | held mode mutex, fake timers, injected factory seam counting live modules; (b) starts the new-mode call while the release awaits a held mutex |
| G0-1..9, L0-L3, S1-S3 | spikes, measurements | diagnostic | n/a | Q10/Q11 |

The rung-0 ticket designs its own tests (handler cap and top-level-chunk cap); none is listed here because OQ-1n defers its sizing.

## Mutants to kill

MU1 prelude keeps `os` → RT1 globals row. MU2 counted allocator ignores cap → RT1 staircase. MU3 caught heap refusal ends the call → RT3. MU3b region enforced by abort → RT3b(1). MU3c latch removed → RT3b(2). MU4 watchdog removed → RT2. MU5 cancel sent twice → RT7. MU6 `isolatedProcess` false → RT5. MU7 `unavailable` retried → RT6. MU8 token check dropped → RT4. MU9 death handler dropped → RT9. MU10 page-side ceiling dropped → RT10. MT1 idle timer never arms → TT1. MT2 release skips the mutex → TT2. MT3 call does not reset the countdown → TT4. MT4 release leaves `luaFactory` set → TT1 (replaces v4's equivalent mutant: `ensureLuaFactory` already clears `luaFactoryPromise` in `finally`, `sc:1536-1541`). MT5 in-mutex factory check removed → TT5(a). MT6 release skips the mode-set re-read (I-T1) → TT5(b).

## Risks and trade-offs

- P1 Without a native host a tool script adds up to 136 MiB to the renderer for seconds: bounded, approved per call, outside the page heap.
- P2 The Fold 7 crash cause stays unknown until X1 ships and is installed; the observation answers narrow the context (no tool-script host on that build, a Lua-trigger card open) but record nothing.
- P3 A5 may fail G0 (first at the wasm stop condition); A1 then carries a second Lua build, JNI, a manifest component and the latch.
- P4 Release after idle resets Lua globals after idle (OQ-D, MC-175).
- P5 Trigger-Lua numbers predate #1464 on the phone (~85 % of PC Lua time likely remains; fixture runs 4 copies); its memory is UNMEASURED.
- P6 A trigger Worker may be infeasible (COEP, stalls); TL-3 learns that cheaply.
- P7 Rung 0 caps error long legitimate triggers; overhead unmeasured; a handler-only cap leaves the top-level chunk uncapped.
- P8 X1 adds persisted diagnostics to the live MVP beside the consent re-check.

## Rewrite alternative

Not required: Gate 1 r2's and r3's simpler path for C1 is declining a build, and for trigger Lua the main-thread levers (rung 0, C2) before a Worker. TL-4 would itself be an MC-697 plan.

## Finding dispositions

### Gate 1 r3 dispositions (`G/gate1r3.md`, [EDITORIAL])

| Finding | Disposition |
|---|---|
| E1 settle X1 relay; "under #1619" | ADDRESSED: OQ-3 row quotes the asked description verbatim; relay not approved, X1's session asks before sizing the view (Summary, D, Q11 X1 item 7); X1 text says "under #1619"; the relay item left Open items |
| E2 provenance in scratch; raw:234; RSS bound; advisor/sizing labels | ADDRESSED: raw:210-211 cited for the app-versus-renderer distinction beside the scratch #1462 header (B); idle figures cite raw:234 (Q8); "RSS-derived 136.1 MiB bound" with `SA:52` (Q8); JavaScriptSandbox, Binder and Android 12+ facts relabelled RECALLED-platform with `G/advisor1.md` as provenance; sizing facts cite the committed `G/sizing.md` (Premises) |
| E3 undefined "H1" | ADDRESSED: Q9 defines "H1 (page-heap OOM)"; M0 "tests H1 (page-heap OOM, Q9)" |
| E4 Fold 7 free-text vs yes/no | ADDRESSED: the observation record states how the phone is read (observation only; maintainer answers asked questions as yes/no or offered options, wording beyond them is the maintainer's); OQ-F was asked as options and its labels are recorded verbatim |
| E5 `functionTimeout` misses the top-level chunk | ADDRESSED (carried): rung 0 names the gap with `sc:1330,1370-1438`, `wm:754-755,1207-1228,317-335`, hook inheritance RECALLED-platform; settled OQ-1n row and the rung-0 invariant carry it into that ticket; P7 |
| E6 I-T1 misses modes created during the release | ADDRESSED: I-T1 re-reads the mode set until no unheld mode exists (or a per-call release generation), source `sc:1544-1552`; AC-T3, TT5(b), MT6 |
| E7 G0-1 wasm gate | ADDRESSED: G0-1 is G0's first stop condition (wasm compilation and array-buffer features RECALLED-platform, WebView version recorded; stop returns to the maintainer); Q1 A5 UNKNOWN list, D, P3 |
| E8 dispatch lines in the committed copy | ADDRESSED: the artifact and command trailer is replaced by a one-line provenance note; "For the Orchestrator" and the Orchestrator confirmation item removed from Open items. Line 1 stays because the designer report format requires a STATUS line; it now reads `STATUS: PLAN READY`, which stays true of the committed record (no question is asked before merge) |
| E9 second TL-1 import route | ADDRESSED: the maintainer's own picker tap (`LC:121`) named beside the per-run ruling (`LC:47`); NOT RUN only with neither |

No r3 finding is rebutted. Maintainer answers recorded in this revision: X1 option description, OQ-1n, OQ-G, OQ-F (four answers), OQ-5.

### Gate 1 r2 dispositions (kept)

| Finding | Disposition |
|---|---|
| F1 SUBSTANTIVE not self-contained | ADDRESSED (option a): all sections inlined (Q1-Q7, I-N, AC, RT, MU, G0-G4, C-OQs, M0, R1, M2-1, W1, OQ-5, advisor and r1 dispositions); scratch cited as provenance only; `raw` defined |
| F2 SUBSTANTIVE app-process PSS | ADDRESSED: sentence replaced, memory UNMEASURED; C2 rests on the factory lifetime; the "tidy-up if a few MiB" framing removed; TL-1 finds the renderer pid with the Stage A instrument and never reads app PSS as Lua memory (B, C, D, Q11) |
| F3 count-hook timeout omitted | ADDRESSED: rung 0 (plus `setMemoryMax`); "no cap is configured"; Worker kill gain narrowed; OQ-1n |
| F4 I-T1 race; MT4 equivalent | ADDRESSED: I-T2, TT5, MT5; MT4 replaced |
| F5 stale start mark | ADDRESSED: (C) same app-process lifetime; X1 mark carries the process ordinal |
| F6 OQ overlap | ADDRESSED: OQ-A/OQ-B settled by the new answers and removed; remaining questions are distinct |
| F7 OQ-2 follow-ups; relay | ADDRESSED: follow-ups are OQ-F; relay not recorded as approved until the asked text is confirmed; mc entry quotes it (settled in r3: not approved, E1) |
| F8 TL-1 import route | ADDRESSED: per-run ruling, else NOT RUN (second route added in r3, E9) |
| F9 post-#1464 framing | ADDRESSED: arithmetic and 4-copy caveat (B, P5) |
| F10 citations, D9 | ADDRESSED: RECALLED label, INFERRED collection tested by L3, D9 inline (A, Q8, G0-9), "linked to #1619 (R-5)" (X1 now "under #1619" per the asked text, r3 E1) |

No r2 finding was rebutted. Extra correction: `invoke` is `ASYNC:15`, not :14.

### Gate 1 r1 dispositions (kept)

F1 SUBSTANTIVE (R-a grouping, always-true clause, X1 inputs): ADDRESSED, Group 1 AND Group 2 per loss, (D)'s 5 s anchor replaces the always-true clause (a dead renderer's memory cannot be read), X1 carries marks, heap readings, MemoryInfo, exit reasons; M0 cannot fire R-a. F2 "cannot involve": ADDRESSED ("predate"; build then UNKNOWN, now maintainer-reported in the observation record). F3 `didCrash` basis: ADDRESSED (INFERRED-platform, "supports", X1 confirms, raw:229). F4 deleted-rule fact: ADDRESSED (unused). F5 RSS/PSS mix: ADDRESSED (PSS both sides, Q8). F6 M4 on closed #1447, R-5 wording, Worker arm: ADDRESSED (W1, "linked to", dropped). F7 precision: ADDRESSED. F8 latch: ADDRESSED (Q3, I-N6, RT3b(2), MU3c). F9 X1 beyond yes/no; OQ-4 on OQ-3: ADDRESSED (answered; relay settled in r3 as not approved, X1's session asks).

### Senior-advisor flags (kept, content stated here; `G/advisor1.md`)

F1 crashes predate the Worker: ACCEPTED as context (last recorded Fold 7 build predated the script host and CHORE-667; the maintainer now reports an MVP of early Nov 2026, which predates the #1447 Worker; CHORE-667 UNKNOWN). F2 T2 and 544 MiB leg: ACCEPTED, deleted; loss read `didCrash=true` (raw:222). F3 M1 cannot decide: ACCEPTED, M1 and all thresholds dropped. F4 unexecutable branch, no transfer: ACCEPTED, M5 and Tab S9 removed. F5 trigger Lua is the WebView's Lua: ACCEPTED, promoted to the main finding (B, C, TL). F6 R1 mis-sized: ACCEPTED (Q11 R1). F7 A5 omitted: ACCEPTED, A5 first, G0. F8 A1 premises: ACCEPTED (keep rule, ART baseline). F9 host-dependent watchdog result: ACCEPTED, latched region (Q3, I-N6). F10 32 MiB not byte-equal, Binder: ACCEPTED (C-OQ-d, RT10). F11 lifecycle: ACCEPTED (token, binder death, reload, null port, API 24-28). F12 desktop keeps Worker: ACCEPTED (W1, C-OQ-c). F13 measurement changes: ACCEPTED (M0 re-scoped, Worker arm dropped). F14 six silent product items: ACCEPTED (no automatic GO; dark landing then a separate flip; I-N5 conditional; C-OQ-a caveat; framing; observation asked). F15 A1 claim: ACCEPTED (A5 shares it). F16: NOTED. Cheaper levers: 1 = X1, 2 = MC-9723 already ruled, 3 = OQ-5(b) (declined for now), 4 = C2.

## Premises

- REOPENED v6: HEAD and status; raw:208-212,233-235 (app and renderer polled separately, idle figures); `SA:52` (renderer RSS); `LC:35,47,121`; `sc:1326-1332,1368-1372,1543-1552`; `wm:317-336,752-756,1205-1229`; merge dates from `git log origin/main` (#1655 Stage A 2026-12-09; #1469/#1493 for #1464 2026-12-07; CHORE-667 commit `8aa854112` on main 2026-11-09).
- REOPENED v5: `sc:30-34,175-178,189-260,1500-1545`; `wm:82,143-180,315-335,480-532,750-758,1183-1190`, version 1.16.0; `st:18-30,133-158`; `sh:1-24,31,149`; `sb:104-122`; `src/ts/process/utility/runScriptTools.ts:58-72` (advertises, never runs); `RL:24-25,51,73-77,85-88,138,143-145`; `MA:408-412,433-436`; MC-9730..9737 (`Agents/mc/1447-replan.md`); MC-9720..9728 headings (`Agents/mc/1619.md`); `Agents/stages/1619/PLAN.md:163`; `M1T:17`; `ASYNC:14-15`; raw:209,211,222,229; `HP:8,10,12,16,76,78,110,123`; `LAC:9-12,37,41,45,47,61`; `H1464:35,44,47`; `SA:30,40,47-53`; the #1462 run record header (scratch provenance, F2).
- INHERITED v4/v3 (reopened there; counts and callers confirmed by Gate 1 r2): the 59/39 partition, the callers, no COOP/COEP, `wm:1663-1705`, `SPIKE:114,122`, desktop key path, CHORE-667 ancestry and Fold 7 build records.
- INHERITED FROM SIZING (`G/sizing.md`): minSdk 24, `alib` the only Gradle-built Rust lib, build and CI facts, env-secret reads.
- RECALLED-platform: wasm memory only grows; native vs wasm speed; COEP effects; touched-page RSS; `ActivityManager` and exit fields; background scheduling of a separate process; JavaScriptSandbox isolation, `close()` and API-level facts and its wasm and array-buffer feature gates (provenance `G/advisor1.md`, `G/gate1r3.md` E7); Binder transaction size; A2 limits on Android 12+; hook inheritance by `lua_newthread`.
- Maintainer-reported (observation, not measured): Fold 7 build "MVP of early Nov 2026", Lua-trigger card open, "Rarely", "Had to close it".
- UNMEASURED/UNKNOWN: trigger-Lua renderer memory; post-#1464 Note 9 share; rung 0 overhead; A5 wasm support, A5/A1 start-up and baselines; sync round trip; the Fold 7's exact build, CHORE-667 presence and heap limit.

## Open items

Deferred to their owning sessions, each asked there with AskUserQuestion; first option recommended.

- **OQ-D (TL-2's session):** release accepting that Lua globals reset; only when no chat with Lua triggers is open; never.
- **OQ-E (after TL-1):** run TL-3, or stop at release after idle.
- **Conditional (only if G0 leads to G1):** C-OQ-a unavailable host: (b) fall back at selection only (isolation-loss caveat); (a) refuse (breaks the constraint where binding never works); (c) fall back on every failure (I-N5 rewritten). C-OQ-b second bound: latched region; or watchdog with declared divergences. C-OQ-c desktop: keep the Worker; or three OS sandboxes. C-OQ-d A1 heap count: same behaviour (bands); or same number with a 64-bit-adjusted count.
- No location survey needed.

Provenance: plan v6 of the #1651 designer, revised from v5 after Gate 1 r3 ([EDITORIAL]) with read-only reads of the files under Premises.
