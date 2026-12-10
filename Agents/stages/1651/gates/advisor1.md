RECOMMENDATION: Do not accept plan v1 as written. Park #1651 (NO-GO for now, with a written reopen trigger) instead of DEFER behind M1/M2; replace the T1/T2/544 MiB rule with one mechanism row; add the missed option (AndroidX JavaScriptSandbox) before any GO is ever offered. 5 blocking flags, 9 should-fix, 4 notes.

# #1651 plan v1 challenge (senior-advisor, dispatch 1651-adv-3), 2026-12-11

## Summary

- Trigger: standing use, expensive-to-reverse plan attacked before acceptance. Eligible.
- Blocking caveat 1: the crashes the maintainer reported predate any script Worker, so no native Lua host can have affected them. The plan says this only as R6 at the bottom.
- Blocking caveat 2: the DEFER gate cannot change the decision. By the plan's own inherited numbers its NO-GO headroom leg is already met (about 1.15 GB against 544 MiB), T1 at n=20 flips to GO on one coincidental loss with 15 to 25 % probability, T2 rests on a loss point that is most plausibly a page V8 heap limit that Worker wasm memory does not count against, and the in-between branch (M5 on the Tab S9) is not runnable under the device policy.
- Blocking caveat 3: the option table misses the one Android route that needs no second Lua build, no JNI ABI, no own Service and no own isolation claim (AndroidX JavaScriptSandbox running the same glue). A GO option must not be presented without it.
- The A1 platform premises are right in substance. The containment design has four gaps (flags 6 to 10) that matter only if a GO is ever taken.
- No product decision is made here. Every trade-off below is the maintainer's.

## Scope, inputs and method

- Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\1651`, origin/main `b97b1948a`. Read only. Paths below are relative to it unless absolute.
- Read in full: `plan1.md`, `sizing.md` (both in `C:\Users\yor42\AppData\Local\Temp\risu-b715\1651\`), `Agents/mc/1447-replan.md`, `Agents/mc/1619.md`, `Agents/stages/1447/STAGE_A_HANDOFF.md`, `Agents/Findings-2026-12-09-1583-plugin-offload.md`, `src/ts/process/mcp/script/scriptHost.ts`, `src/ts/process/mcp/scriptTool.ts`, `src-tauri/gen/android/app/src/main/AndroidManifest.xml`, `RendererLoss.kt`.
- Read in part: `Agents/stages/1619/PLAN.md` (grep hits, lines 14 to 194), `scriptSandbox.ts:80-179`, `scriptings.ts:150-269,1440-1559`, `MainActivity.kt:340-459`, `build.gradle.kts:37-106`, `docs/workflow/live-checks.md:29-44`, `Agents/Tools/device-guard/README.md:1-40` and `adbg.mjs` greps, `Agents/Findings-2026-12-08-dev-p1c.md` (B3 only), installed `node_modules/wasmoon/dist/index.js:1674-1707` (version 1.16.0 per sizing).
- Issue #1651 text read with `gh issue view 1651 --repo yor42/RisuTanium` (open, no comments).
- External: three public AndroidX reference pages on developer.android.com fetched with a generic client and no project data (JavaScriptSandbox, IsolateStartupParameters, the javascriptengine release page); scratch copies deleted. No device, PC app or test run. No secret, keystore or Plugin Export read.
- Labels: VERIFIED (source or document read here), INFERRED (reasoned from verified facts), RECALLED-platform (Android behaviour from memory of AOSP, not re-read today), UNKNOWN.

## Findings (numbered flags)

### Brief question 1: DEFER, the thresholds, n=20

**F1. BLOCKING. The reported crashes cannot involve the script Worker; the plan's framing hides this.**
- Evidence (VERIFIED): MC-9737 (`Agents/mc/1447-replan.md:31`, 2026-12-08) records the maintainer's question before any script code existed; `STAGE_A_HANDOFF.md:5` (2026-12-09): "Nothing calls the host yet"; issue #1651: "the maintainer asked on 2026-12-09 ... since rare WebView crashes happen under heavy load". `scriptTool.ts:135-154` shows a script runs only after a per-call prompt (MC-9735) and for at most 10 s.
- Consequence: a native host can only avoid adding a future contributor that is bounded at 136.1 MiB for at most 10 s per user-approved call. It removes nothing from the conditions under which the crashes were seen.
- Proposed change: make this the first Summary bullet and the first sentence of OQ-1. Move R6 up. Do not describe the ticket to the maintainer as addressing the crashes.

**F2. BLOCKING. T2 and the 544 MiB NO-GO leg are built on a loss point that is probably not a renderer memory ceiling.**
- Evidence (VERIFIED): one loss, "about 1.65 GB PSS in 10 s, held, then died 57 s after" (`Findings-2026-12-08-dev-p1c.md` B3; 1583 findings:72). No loss at 2.07 GB RSS with page heap 608 MB; `jsHeapSizeLimit` 1459 MB (1583 findings:70). Idle PSS 150 to 163 MiB (sizing:Q7).
- Inference (H1): 1459 MB heap limit plus about 160 MiB idle is about 1.62 GB. A plateau followed by death fits a page-isolate V8 heap-limit OOM, and the half-ArrayBuffer run passing 2 GB without loss fits the same reading. The 1583 report reads the two runs as "fast versus slow"; H1 is the more economical reading. What `__p1c.until()` allocates is not stated in the repo (UNKNOWN).
- Consequence if H1 holds: wasm linear memory of a Worker isolate is off-heap and belongs to another isolate, so the Worker's 128 MiB cannot move the renderer toward that loss point at all. "Lowest loss PSS minus chat PSS" then compares unrelated quantities. T2 also mixes PSS (loss) with RSS (Worker peak, no-loss run).
- The deciding bit already exists and was never recorded: `MainActivity.kt:411` logs `renderer gone: didCrash=...`; grep for `didCrash` in `Agents/Findings-2026-12-0*.md`: 0 matches.
- Proposed change: delete T2 and the 544 MiB rule. Replace them with the mechanism row M0 (see NEXT INVESTIGATION).

**F3. BLOCKING. M1 cannot change the decision, T1 is noise-driven toward GO, and the load is a free parameter.**
- Predetermined result: plan Q8 itself computes headroom after four hybrid chats as about 1.15 GB, which already satisfies ">= 544 MiB". Predicted Worker-arm peak is about 216 + 340 + 98 = 654 MiB RSS, one third of the 2.07 GB no-loss point. Stage A already has 0 losses in D2, D4 (20 cycles) and D5 (5 staircases). M1 spends 40+ device runs to restate this.
- T1 arithmetic (INFERRED, simple binomial): if heavy load alone loses the renderer with probability p per run in both arms, P(at least 1 of 20 in the Worker arm and 0 of 20 in control) is 0.15 at p = 1 %, 0.25 at p = 3 %, 0.23 at p = 5 %. One coincidental loss would trigger an expensive-to-reverse GO. One-sided Fisher for 1/20 against 0/20 is p = 0.5.
- The rule of three is quoted correctly (3/20 = 15 %) but a 15 % per-run bound says nothing about a crash described as rare.
- Gameable: "heavy hybrid chat (4 chats opened in turn)" is undefined beyond that, and the chosen load decides the outcome. Arms are not interleaved, no stop rule is fixed in advance, and the fixture is the adversarial staircase, not the accepted corpus (peak 57.6 MiB, `STAGE_A_HANDOFF.md:40`).
- Proposed change: drop M1-3 (20 against 20) and T1. If a frequency row is ever wanted, it needs the mechanism first, an interleaved design and a load pinned by the maintainer's real usage. No threshold may produce GO by itself: results go back to the maintainer as a new OQ-1.

**F4. BLOCKING. The decision rule has a branch that cannot be executed.**
- Evidence (VERIFIED): "Between the two: stay DEFER, re-run on a newer Android (M5)" names the Tab S9. `docs/workflow/live-checks.md:34`: Tab S9 has "No dumpsys, unfiltered logcat ...; stays out of perf batches", every run asked (MC-2776). Guard README:53: restricted serials refuse `logcat`, `am`, `install`, `proc-tasks` with exit 95. M5 needs `dumpsys meminfo`, the events log and a run that tries to kill the renderer.
- Also VERIFIED: the daily phone with the release MVP is the Galaxy Z Fold 7, "Observation only: no adb ... the maintainer answers yes/no" (`live-checks.md:35`). If the crashes were seen there, no Note 9 threshold (6 GB class, Android 10, older low-memory killer) transfers to it, and no agent row can be run on it.
- Proposed change: remove M5 on the Tab S9. Any newer-Android kill-semantics row goes to an emulator and only if a GO is being prepared. Add one maintainer observation question before any measurement (see F14 and NEXT INVESTIGATION step 1).

### Brief question 2: is the maintainer's concern addressed; cheaper levers

**F5. SHOULD-FIX. The Lua that actually lives in the WebView is not the #1447 Worker, and the plan never says so.**
- Evidence (VERIFIED): character and module trigger Lua runs wasmoon on the page main thread (`scriptings.ts:219-257`), through one module-level `luaFactory` for the life of the page (`scriptings.ts:33,1502-1541`). One factory is one wasm module and one linear memory shared by every engine it creates (`wasmoon/dist/index.js:1674,1702-1707`). At least 8 engines are kept per mode (`scriptings.ts:177`). Grep for an allocator bound or cap in `scriptings.ts`: 0 matches for Lua (the 2 hits are the Pyodide worker). Wasm memory does not shrink, so this is a page-lifetime high-water mark with only wasmoon's 2 GiB ceiling (`STAGE_A_HANDOFF.md:22`). Its size in real use is UNKNOWN (never measured).
- It cannot move to the native host: it uses `injectObjects: true` and live host callbacks, and upstream cards must keep working (MC-175).
- Proposed change: state in the Summary that #1651 covers tool scripts only and that trigger Lua stays in the renderer, uncapped. Add a measurement row for its linear size after a heavy Lua-trigger session (MEASURE build, Note 9). A release-after-idle of that factory would follow the MC-9723 and MC-9727 precedents, on all four hosts with no twin; whether to pursue it is a maintainer question, not decided here.

**F6. SHOULD-FIX. R1 is mis-sized, and its example value would break an accepted corpus row.**
- Evidence (VERIFIED rule, INFERRED effect): `growthRefusal` refuses every growing request once `linearNow * 1.2` exceeds the bound (`scriptSandbox.ts:112-121`), so growth stops at bound / 1.2. Linear size moves on a 1.2x ladder from 16 MiB: ... 47.8, 57.6, 68.8, 82.6, 99.1, 119.6. This reproduces the handoff's "staircase `memory-cap` at 119.6 MiB" and the corpus peak 57.6 MiB (`STAGE_A_HANDOFF.md:40`).
- With the plan's "e.g. 64 MiB", refusal starts above 53.3 MiB, so a script sitting at 57.6 MiB can no longer allocate: the corpus peak row would flip from `ok`. Usable choices are ladder rungs (about 72 MiB gives a 68.8 MiB maximum, about 96 MiB gives 82.6).
- The reachable saving is about 50 MiB of a peak that lasts seconds. "Cuts the renderer cost by about half" is not shown.
- Proposed change: present R1 as a rung choice, checked by one PC run of the A4(a) corpus under the changed bound before any maintainer question, or drop R1 as a crash lever and keep it as a tidy-up.

**Cheaper levers the plan missed (candidates; each is a maintainer question if pursued):**
1. Record why the renderer died. `didCrash` is already available at the loss handler; a device-local, durable record of `didCrash`, "script call in flight" and a coarse memory reading would let the maintainer answer the cause question on the Fold 7 by observation. This serves #1619 R-5 (`Agents/stages/1619/PLAN.md:163`) more than #1651.
2. MC-9723 (release ChroMemory stores after idle) is already ruled: about 85 MiB resident per hybrid chat against about 100 MiB for about 1 to 10 s per script call. By exposure it dominates anything #1651 can deliver.
3. Refuse or delay a script call when the system reports low memory (the app process can read that; the page cannot). Same host, no new process. Product behaviour, so the maintainer's.
4. Trigger-Lua factory release after idle (F5).

### Brief question 3: Android A1 platform premises, A2

**F7. BLOCKING for any GO option, should-fix for the document. The option table omits AndroidX JavaScriptSandbox (call it A5).**
- Evidence (VERIFIED against the public AndroidX reference, fetched 2026-12-11; stable 1.1.1): `JavaScriptSandbox` "represents a connection to an isolated process ... exclusive to the calling app"; code in it "does not have any access to data belonging to the original app unless explicitly passed"; feature `JS_FEATURE_WASM_COMPILATION` allows `WebAssembly.compile(ArrayBuffer)`; `JS_FEATURE_PROVIDE_CONSUME_ARRAY_BUFFER` passes named byte data; `close()` on a legacy or dedicated sandbox "terminates the isolated process immediately and all pending evaluations"; a per-isolate maximum heap size exists and exceeding it "will take down the entire sandbox"; `JS_FEATURE_EVALUATE_WITHOUT_TRANSACTION_LIMIT` lifts the Binder size limit; dedicated sandboxes need API 29.
- Why it matters: it would run the same `glue.wasm` and the same TypeScript sandbox code outside the renderer. That removes the second Lua build, the parity corpus over two engines, the NDK C toolchain, the JNI ABI, our own Service and our own isolation claim, and it needs no MC-9720 amendment because it is the JS twin, hosted elsewhere. The in-wasm allocator keeps MC-9731 semantics exactly; the sandbox heap limit is only a backstop.
- UNKNOWN and to be spiked before it is trusted: whether wasmoon's emscripten glue runs in a bare V8 without web APIs (`index.js` references `setTimeout`, `TextDecoder`, `performance.now`); whether the heap limit counts wasm memory; start-up latency; the library's minSdk against the app's 24; behaviour on API 24 to 28 (legacy single sandbox); a classic-script bundle of the sandbox code is a build change.
- Proposed change: add A5 to Q1 with those unknowns; rewrite Q6, Q9 and Q10 as conditional on the engine route; if any spike is ever funded, A5 feasibility comes before M2-2/M2-4 (mlua) and M3.

**F8. NOTE. A1 premises checked.**
- Kill by unbind: right in substance (RECALLED-platform: the activity manager kills an isolated process that has no services left, reason "isolated not needed"; present in Android 10). It holds only while the service is bound and never started. M3-4 measures it.
- `killProcess` across UID: right. `RLIMIT_AS` in a zygote child: right, and unnecessary (see F9).
- Loading `alib` in the isolated child: feasible in principle. Not listed and needed: release builds minify (`build.gradle.kts` release `isMinifyEnabled = true`), so the JNI entry needs a keep check; static initialisers of the whole Tauri library run in the child; the child's zygote and ART baseline is new private memory per call, so under a low-memory-killer hypothesis the native host raises total device memory rather than lowering it.
- Binder: see F10. minSdk 24: see F11.
- A2 is dismissed correctly (same UID, own seccomp code, nothing to exec without legacy packaging). One more reason: Android 12+ limits and kills app-forked child processes (RECALLED-platform).

### Brief question 4: containment equivalence, orphan, OQ-3

**F9. SHOULD-FIX (blocking before any N ticket). OQ-3(a) creates a host-dependent result for the same approved script, and contradicts AC1.**
- Evidence (VERIFIED): MC-9731 second amendment: a script that hits the 128 MiB bound "gets a memory error, and only an uncaught one ends the call"; `scriptHost.ts:14-16` adds that the request "stays refused for the rest of the call". D5(v) shows a script surviving a caught refusal (`STAGE_A_HANDOFF.md:51`). Plan Q3 replaces this with an RSS watchdog kill (uncatchable) and OQ-3 recommends calling it `memory-cap`. AC1 demands the same class on both hosts for every corpus row; RT3 covers only the heap bound.
- Missed design: on a native host all Lua memory passes through the one allocator function. If that allocator serves Lua from a single fixed private region of the second bound's size, growth past it is a refusal (a catchable Lua memory error), exactly as today. No OS limit and no watchdog is then part of the contract. An RSS or low-memory death becomes a host fault and maps to `unavailable`.
- Proposed change: replace OQ-3 part 1 with this design and keep part 2 (`unavailable` for a death with no reply), which is right. The MC-9731 amendment then changes wording only, not behaviour. If the maintainer still prefers the watchdog shape, list the caught-linear rows as declared divergences in AC1.

**F10. SHOULD-FIX. "The same 32 MiB" is not byte-equivalent between wasm32 and a 64-bit native build.**
- Evidence: the count is in Lua's own sizes (`scriptSandbox.ts:124-126,144-158`); the Android build is aarch64 by default (sizing:Q8). INFERRED: Lua strings, tables, closures and prototypes hold pointers and `size_t`, so the same script counts more bytes on a 64-bit host. A script that fits under 32 MiB in the Worker can end `memory-cap` on Android, and scripts travel between devices through `.rtb` (MC-9736).
- The plan's divergence list (float formatting, `size_t` width, error text) omits this class. Only a wasm route (plan option (b), or A5) keeps it identical. Option (b) under an interpreter also changes what finishes within 10 s against V8's compiled wasm (time-cap parity; NOTE).
- Proposed change: add the class to Q6; make AC1 exclude or band near-cap rows; put "same number or same behaviour" to the maintainer with the MC-9731 wording.
- Also here: Binder carries about 1 MiB per process in total and Java strings cross as UTF-16 (RECALLED-platform). Real requests (24 KiB source, 64 KiB arguments, `scriptTool.ts:21`) fit, but the contract's 1 MiB ceiling row (`scriptHost.ts:10-11`, plan MU9) can never reach the child: the transport fails first. Keep request validation and the ceiling page-side before any port, send bytes, and cap at the Kotlin boundary.

**F11. SHOULD-FIX. Orphan and lifecycle premises.**
- Evidence (VERIFIED): a live renderer loss always ends the app process (`RendererLoss.kt:143-145`, `MainActivity.kt:435`). The bindings die with it, so the plan's `unbindAll()` on `RendererLoss` is redundant there, and RT4/MU8 is not a reproducer for the renderer-kill scenario: AC4 passes with or without the hook.
- The uncovered case is a page reload in a living app. The loss client exists only from API 26 (`MainActivity.kt:373-376`), and the existing "new page life" resets run at WebView creation (`MainActivity.kt:341-344`), not on reload.
- A child death with no reply must reach the page promptly as `unavailable`; otherwise the page timer reports it as `time-cap` 10 s later.
- "One child per call" on one declared service relies on a fresh isolated process for every bind cycle (RECALLED-platform); named instances exist only from API 29. The Note 9 is API 29, so API 24 to 28 stays unproven by M3.
- The host channel has a legacy mode without the message listener (`MainActivity.kt:348-368`); the native port does not exist there.
- Proposed change: make single flight a property of the Kotlin client (a new run ends any earlier binding; replies carry a per-call token) instead of relying on a page-death hook; add M3 rows: distinct pid per call across 20 hang-then-next cycles, binder death to `unavailable` latency, one API 24 to 28 emulator pass. State that OQ-2(a) (refuse as `unavailable`) breaks the issue's binding constraint on devices where the native host can never bind, so only (b) or (c) are admissible there; and that (b) silently puts the script back in the renderer under exactly the pressure the host was meant for.

### Brief question 5: desktop

**F12. NOTE. "Keep the Worker on desktop" is consistent with the twin constraint, and narrows the issue's scope.**
- No host loses scripts, so the binding constraint holds. The issue says "Tauri"; Android-only is a scope amendment (MC-091: record the cause and the smallest correction). OQ-4 already asks it, which is right.
- Android-only does not reduce the parity burden: it is still two engines. M4 (WebView2 Worker rows) fills a #1447 Stage A gap and belongs to #1447, not to #1651.

### Brief question 6: measurement tickets

**F13. SHOULD-FIX. Changes to M1 to M5.**
- Missing: M0, the loss-mechanism row (see NEXT INVESTIGATION). It belongs under #1619 R-5.
- Missing: the trigger-Lua linear size row (F5) and a Worker arm on the accepted corpus rather than only the staircase.
- Superfluous now: M1-3 and M1-5 as designed (F3); M2-2 and M2-4 and all of M3 until a GO is being prepared; M5 on the Tab S9 (F4). M2-1 (a documentation read) is cheap and may stay.
- Instruments: `am_kill` records activity-manager kills, not low-memory-killer kills (RECALLED-platform); classify by `didCrash` plus the process-died record. `dumpsys meminfo` at 1 Hz on a large process perturbs the run; use it at marks and `ps` RSS for the series.
- M3 on a debug APK gives unrepresentative latency and skips minification; use the MEASURE release build type as Stage A did.
- Guard: the r11 allowlist admits only `/proc/<pid>/(oom_score_adj|cgroup|stat)` (`adbg.mjs:464`); the Note 9 profile is a denylist (README:26-28), so `cat /proc/meminfo` and the events log should pass on the two Note 9s, but Stage A reported refusals of `/proc/<pid>/status` and `sh -c` loops (`STAGE_A_HANDOFF.md:58`). Dry-run every verb through the guard before the brief is written.
- Rulings needed first: OQ-1 itself (choosing DEFER is what approves any M ticket); the definition of "heavy" from the maintainer's real use; the device lease for any Note 9 row; nothing on the Tab S9 without a new ruling and a scope file, which this report advises against.

### Brief question 7: product questions decided silently

**F14. SHOULD-FIX.**
1. Automatic GO or close by threshold. The Summary lets a number decide ("GO ... if a threshold in Q8 trips, NO-GO and close"). The 2x and 4x multipliers are a risk appetite, not engineering constants. Results must return as a question; closing an issue by hand is on the always-ask list.
2. Default-on at N2. The plan wires the selection in the same ticket that adds the Service. Nothing lands dark. A dark landing (MEASURE-only, the #1696 precedent in sizing:Q3) with the selection flip as its own maintainer decision would make the expensive part cheap to back out.
3. I-N5 states "never retried on another host" as an invariant while OQ-2(c) is still listed as an option.
4. OQ-2(b)'s loss of isolation under pressure is not stated to the maintainer (F11).
5. The Summary's framing implies the ticket bears on the crashes (F1); the maintainer should decide knowing it does not.
6. One observation only the maintainer has is never asked: on which device and build the crashes happened, what was on screen, and whether the app returned to Home by itself.

**F15. NOTE.** The plan's claim that A1 is "the only Android option where the OS, not our code, keeps keys and consent unreachable" is true against A2 and A3 and false once A5 is listed.

**F16. NOTE.** Counts: plan options A1-A3, D1-D2 checked 5 of 5; platform premises named in the brief checked 6 of 6 (4 right in substance, Binder missing from the plan, minSdk 24 incomplete); open questions OQ-1 to OQ-5 checked 5 of 5. COMPLETE for the brief's seven questions; PARTIAL for the plan's Q2 latency estimates and the Q6 CI claims, which were not re-derived.

## ROOT CAUSE

The plan answers the brief's eleven mechanism questions carefully but never tests the causal link between the mechanism and the maintainer's concern. It then builds a numeric gate on one ambiguous loss observation whose mechanism was never classified, on a device that is not where the concern arose, with a load it does not define. The gate therefore cannot inform the decision it guards.

## MISSED INSIGHT

1. Timeline: the crashes predate the Worker (F1).
2. The only loss on record fits a page V8 heap limit, which Worker wasm memory does not count against; the deciding bit (`didCrash`) is already logged and was never recorded (F2).
3. The plan's own numbers already satisfy its own NO-GO headroom rule (F3).
4. The resident, uncapped Lua in the renderer is trigger Lua, which no native host can take (F5).
5. A platform-provided isolated V8 sandbox could run the same glue outside the renderer without a second Lua build (F7).
6. On a native host the second memory bound can stay a catchable refusal by construction, so OQ-3's uncatchable kill is avoidable (F9).

## RECOMMENDED STRATEGY

1. Revise the plan document: F1, F2, F3, F4 and F7 before it goes to the maintainer; F5, F6, F9 to F11, F13 and F14 as edits in the same revision.
2. Put OQ-1 to the maintainer with these options, the first recommended:
   - Park #1651: no implementation, no M1/M2/M3 now. Reopen trigger: the mechanism row shows renderer losses are driven by non-JS-heap renderer memory or by the low-memory killer, and a script call was in flight or the renderer was within about the script bound of the loss point. A reopened design starts from A5 against A1.
   - Defer behind the mechanism row only (one Note 9 session), then ask again.
   - Go now: not supported by any evidence read here.
3. Open the mechanism row under #1619 R-5, where it also decides the ChroMemory and Argon2 native candidates (`Agents/stages/1619/PLAN.md:81,85`).
4. Keep the seam. MC-9737's replaceable host costs nothing to keep and nothing in this report argues for removing it.

## NEXT INVESTIGATION (decidable branches)

1. Maintainer observation (no device, zero cost): which device and build, what was on screen, did the app return to Home by itself, roughly how often.
   - Fold 7 or an upstream build: Note 9 thresholds do not transfer; only the diagnostic-record lever (cheaper lever 1) can produce evidence there.
   - A Note 9 or unknown: continue with step 2.
2. M0 mechanism row (Note 9, MEASURE build, synthetic data, one session): repeat the until-failure allocation in two arms, JS objects only and ArrayBuffers only (written, so resident), n=3 each; record `didCrash`, page heap and `jsHeapSizeLimit` at the last sample, renderer RSS and PSS, and system available memory.
   - JS arm dies near the heap limit with `didCrash=true`, ArrayBuffer arm passes well beyond it: H1 confirmed. Worker wasm memory is irrelevant to that loss class. Park #1651; the levers are page-heap ones.
   - Both arms die with `didCrash=false` at similar system available memory: low-memory-killer driven. A same-app child relocates memory and adds a process baseline; park #1651 unless the maintainer wants "the script dies first" as a property in its own right.
   - ArrayBuffer arm dies with `didCrash=true` at a repeatable renderer size: a real non-heap ceiling exists. Only then is headroom arithmetic meaningful; re-ask OQ-1 with that number and a pinned real-use load.
3. PC only, minutes: run the A4(a) corpus with the linear bound at the candidate rungs to settle F6.
4. Only if a GO is being prepared: A5 feasibility spike (glue in the sandbox, heap-limit semantics, start-up time, kill latency), then, if A5 fails, the plan's M2 and M3 with the F11 and F13 additions.

## DO NOT

- Do not run M1 as designed: its result is predicted by the plan's own numbers and its GO trigger fires on noise (F3).
- Do not let any threshold produce GO or close the issue without a maintainer answer (F14).
- Do not put a stress or perf row on the Tab S9, and never touch the Fold 7 (`live-checks.md:34-35`).
- Do not start M2-2, M2-4 or M3 before the mechanism is known: they size a build whose benefit ceiling is about 136 MiB for seconds.
- Do not adopt OQ-3(a) as worded: it makes one approved script end differently per host (F9).
- Do not present R1 at 64 MiB: it breaks an accepted corpus row (F6).
- Do not tell the maintainer that #1651 moves "Lua memory" out of the WebView without naming trigger Lua as staying (F5).

## UNCERTAINTY

- H1 (heap-limit reading of the 1.65 GB loss) is an inference from two single runs; what `until()` allocated is not in the repo. M0 decides it.
- Which device the maintainer's crashes occurred on is not recorded in anything read here.
- Android facts marked RECALLED-platform were not re-read in AOSP today; M3 rows or a documentation check must confirm them before they carry a design.
- A5's facts come from the public reference only; whether wasmoon's glue runs there is untested, and the library's minSdk was not found on the pages read.
- The Lua struct-size argument in F10 is reasoned from the Lua 5.4 object layout, not measured; a counted-bytes comparison of one fixture on both engines would settle it.
- The size of trigger-Lua linear memory in real use is unmeasured.

## Recommendation (one paragraph)

DEFER is the right instinct with the wrong gate, and GO has no support. The evidence already in the repository shows that the script Worker did not exist when the crashes were seen, that its contribution is bounded at 136 MiB for seconds per user-approved call, that the plan's own NO-GO headroom rule is already met by inherited numbers, and that the single recorded loss is more plausibly a page V8 heap limit than a renderer memory ceiling. I recommend revising the plan to say so plainly, asking the maintainer to park #1651 with a written reopen trigger rather than fund M1 to M3, opening one mechanism row under #1619 R-5 (which also decides the other native-memory candidates), and requiring that any later GO compare AndroidX JavaScriptSandbox running the same glue against the isolated-Service design before a second Lua build is accepted. The fault-isolation value of an out-of-renderer host on principle, the R1 rung, a low-memory refusal, a trigger-Lua release and a crash-cause record are all product choices for the maintainer.
