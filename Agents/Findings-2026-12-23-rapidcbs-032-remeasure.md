# Findings 2026-12-23: RapidCBS 0.3.2 re-measured, group-chat differential and PC and Note 9 rows (#2725)

Follow-up to [Findings-2026-12-23-rapidcbs-phone-timing.md](Findings-2026-12-23-rapidcbs-phone-timing.md) (0.3.1). panpka released `@panpka/rapidcbs` 0.3.2: getBool key `isCharGroup` (the group-chat fix only takes effect once the host supplies it) and a new wasm instance after ANY failed render (budget and render errors included). Findings only: no product change, no repository edit apart from this document and `Agents/stages/2725/STAGE_HANDOFF-032.md`. Perf bars are soft (MC-7895). A PC number is best-case hardware, never a phone number.

## Verdict

- **Group chats: the 17 divergences are gone.** With the adapter supplying `getBool('isCharGroup')`, the differential gives 0 silent differences in 1,019,009 comparisons (chat 999,009 plus E-text 20,000; the 9,009 fixed atoms are a separate run, also 0; 0.3.1: 17), 0 fallback mismatches; nothing else moved (every per-class, per-scenario and per-view cell equals the 0.3.1 run except eq/silent). The control (0.3.2, key always false) brings back exactly the 17, so the key alone closes them. The extra cases the earlier critic found uncovered are equal, with one benign difference (a call count).
- **The 0.3.1 "fallback leak" was our harness, not the SDK.** The 0.3.1 harness kept every wasm `Memory` object in an array (`hooks.mems.push`), which keeps every Memory object, and what it retains, alive (that the instance itself stays alive is inferred). With only the newest Memory tracked (weak tracking), 300 consecutive fallbacks are flat on 0.3.2 and on 0.3.1 alike, on the PC and on the Note 9. Re-enabling the old holding on 0.3.2 reproduces both old symptoms: PC instance creation fails after 124-125 instances were created; Note 9 about 216 ms per call from about call 22-30 (274 of 300 calls over 20 ms). **The merged 0.3.1 findings' fallback row (about 195 ms per fallback after about 26, out-of-memory after about 124) should be read as superseded**; the SDK's discard-and-recreate does not degrade by itself.
- **Budget trip on 0.3.2:** the live instance is back to 1.06 MiB after the trip (0.3.1: 129 MiB stays), which is the promised release, but each trip pays one recreate and leaves the discarded 129 MiB instance as garbage until a GC. On the PC, 100 repeated trips in one page peaked at 3.0-3.7 GiB (3,030 and 3,807 MiB) of renderer private memory before collection. On the Note 9 (60 repeated trips) the page survived with no renderer kill and at most 14 instances alive at once, trips of 250-505 ms per call (step means 252-388 ms); the sandboxed renderer's own memory was not measured. A 128 MiB budget still holds 183 MiB (277 MiB after repeats) in the live instance.
- **Grayhall and ordinary chats are as before:** Grayhall about 10x faster on the Note 9 (135 ms against 1,311 ms warm); the 200-message pass 1.9 against 2.6 ms.
- **The fork's own budget case is the phone problem:** 107 characters cost the fork about 9.7 s (median) on the Note 9. The adapter at the default budget pays the engine's 0.43 s trip and then that fork render (11.2 s total); with a 128 MiB budget the engine renders it in 0.45 s.

## What ran, on what

| Item | Value |
|---|---|
| Fork code | `origin/main` as measured, 751663ef41df5d2c445785255366ad2968f163be (main has moved since; the parser files are unchanged), `git archive` into scratch copies (differential and harness); parser files equal to the 0.3.1 run's base f4871b072 (empty `git diff --stat` over `src/ts/parser`, `src/ts/cbs`, group-member/first-message process files, `util.ts`, `vite.config.ts`, `package.json`). Main checkout untouched. |
| Engine | `@panpka/rapidcbs` 0.3.2: tarball `npm pack`, shasum 3a7df7d2528d9321d4e9f007f64236da4adbac07 (matches the registry `dist.shasum`), sha256 e1745cf072b81de664c908a8d841f0fb6f4e0ed932e78c6dcc2d5aee466f812b; `rcbs.wasm` 483,454 B sha256 9085eef73e716196292a642efaaff3ec51a886348cda390a6f5c0584e0e28cc0 (0.3.1: 482,822 B a327fa19...). Unpacked into its own empty scratch dir, never installed into the repo. Wasm imports (18 `env.*`) and exports (memory, ctx_buf, out_len, out_ptr, render, src_buf) are identical to 0.3.1, read with `node --permission --allow-fs-read`. `index.js` diff against 0.3.1: new BOOL key `isCharGroup`; the `unwound` flag became `discard` (any failed render discards the instance, not on re-entrant calls or when uninitialised); docs say writes made before a budget or render error are still passed to `setChatVar`. |
| Differential | Vitest 4.1.12, happy-dom, pinned clock, the D-proto adapter plus `isCharGroup` (`achara.type === 'group'`, `achara` as `cbs.ts` resolves it), subject-aware reads, `getListLen` throw when there is no chat, pending `undefined` resolved through the default lookup, per-render pending map. Corpus as 0.3.1 (D_NE=5000, D_NC=10000, D_NA=3000); `{{// comment}}` and `{{date}}`/`{{time}}` timestamp arguments excluded as before (controls show the oracle still sees them). Main and control runs 344 s and 338 s. |
| Harness page | Vite production build (minified, `console.*` stripped, the three mocks), real fork parser from the commit above, 0.3.2 SDK, adapter with `isCharGroup` hard-wired false (plain chat). Page hash h.js sha256 4915E7DFFBC473247DD9DFC94807450A95AE8300ECD8C1064B8C3368321DE843. Control build with the 0.3.1 SDK. Differences from the 0.3.1 harness: weak tracking of Memory objects (newest only, `FinalizationRegistry` counts; the SDK keeps its instance private, so every "instances created/collected/alive" figure below counts Memory objects, one per instance); `H.holdAll(true)` restores the old holding as a control. |
| PC | i9-13900KF, Windows 11, Chrome 159.0.8154.59 through `launch-chrome.mjs` (proxy fail-closed belt), CDP only, `crossOriginIsolated` true. Three runs (r1, r3 complete; r2 partial because Chrome exited at its end for an unknown reason). Host CPU 11-100 % (run means about 33, 42 and 62) from unidentified concurrent work, so PC p95 is soft. |
| Phone | Note 9 **phone 2** (SM-N960N, serial 2ac80128013f7ece), Android 10, installed debuggable app 0.1.3 (versionCode 1003), **WebView 159.0.8154.107** (the 0.3.1 run used phone 1 with WebView 156.0.8078.47; phone 1 was leased by another session). `deviceMemory` 4, JS heap limit 1,459 MiB, `crossOriginIsolated` false (0.1 ms timer grain). Page navigated inside the installed app by CDP over `adb reverse` on own ports 6311/6313 and a CDP forward on 6312; no APK built or installed. Lease through `workflow-control` (request rcbs032-n9), one device-runner per dispatch (5 dispatches), thermal dual gate (battery <= 34.0 C and CPU zone <= 36.0 C) met before every step (8 of 14 steps first read above the gate and waited about 30-100 s), Wi-Fi off at start and end of every dispatch, guard log with only pre-device syntax refusals (11 across the dispatches, none reached the phone), end step `workflow-device-reset.mjs end` (pm clear of the app package, released). Method as 0.3.1: warm = 3 warm-ups then 10 samples, cold = a fresh page load per sample (fresh page in a warm renderer, not a fresh process), nearest-rank median / p95. |
| Raw data | Scratch only, not committed: `%TEMP%\risu-b715\rcbs032\` (`diff\diff-result.md` and JSON, `harness\out\pc-r1|pc-r2|pc-r3`, `harness\pc-result.md`, `harness\RUNBOOK.md`, `ph\phA..phD\*.json` and `result.md`). |

## (1) Group-chat differential

| | 0.3.1 | 0.3.2, `isCharGroup` supplied | 0.3.2, key always false (control) |
|---|---|---|---|
| chat(spec) comparisons | 999,009 | 999,009, silent 0 | silent 17 |
| E-text | 20,000, 0 | 20,000, 0 | 0 |
| fixed atoms | 9,009, silent 9 | silent 0 | silent 9 |
| fallback renders / fallback mismatches | 100,396 / 0 | 100,396 / 0 | 100,396 / 0 |

- Per class, scenario, view and signature cell, the control equals the 0.3.1 run (0 differing cells of 234); the supplied run differs only in silent 17 to 0 (identity class 17, lookup 8, history 8, control 8 become 0). The `{{description}}`/`{{personality}}`/`{{scenario}}`/`{{exampledialogue}}` x19/20/21/30 probe: supplied 0 rows differ, control the same 12 as 0.3.1.
- Ablations still bite (hidden throw removed: 25,190 silent; greeting throw removed: 1,833; the 9 fewer in each are the group cases). Known silent differences carried over, adapter-is-right direction: a reused options object (T1) and a shared `functions` Map (T2).
- Extra cases (scratch diagnostic test, evidence is the JSON): (a) group whose last speaker is a character, 270 comparisons per mode, 270/270 equal, `isCharGroup` false exactly where the fork resolves a member object (control: 30 of 270 differ, all in the group-returns-empty cases). (b) subject-resolved non-selected chat, a stub `RunSubject` (not the real `createRunSubject`), 3,928 comparisons, output and variable state equal in all; 18 differ only in the number of `subject.mark` calls (the overlay coalesces writes). Reading the selection instead of the subject makes 2,650 comparisons diverge, so the fixture is not vacuous. (c) no chat (subject gone, or no selected character): 22/22 equal; `{{lastmessage}}`/`{{lastmessageid}}`/`{{lastmessageindex}}` fall back through the `getListLen` throw; without the throw 9 of 22 diverge. (d) pending `undefined` on a defaulted key: 10/10 equal (without the default lookup: `null`/`NaN`). (e) per-render pending state under a re-entrant call: equal (a module-level map loses a write).
- Not covered: the real `createRunSubject`, modules, assets, lorebooks, toggle defaults, `random`, real card content, plugin-visible state.

## (2) Results (ms, median / p95)

### wasm init and Grayhall (231,535 B, `runVar`, compat)

| | Note 9 (0.3.2) | Note 9 (0.3.1, phone 1) | PC (0.3.2, r1 / r2 / r3) | PC (0.3.1) |
|---|---|---|---|---|
| First init in a fresh page, total | 12.0 / 25.5 (cold-a); first 11.0-20.2 in warm groups | 6.6-12.4, p95 17-28 | 1.3-2.4 | 1.3-1.6 |
| Re-init, warm page | 8.5 / 10.6; 13.5 / 16.0 | 10.6-11.1, p95 13-16 | 0.65-1.13 | 0.63 |
| Initial / after Grayhall memory | 1.06 / 2.31 MiB | 1.0625 / 2.3 MiB | same | same |
| Grayhall warm, engine | 135 / 147 | 127 / 136 | 39.7 / 49.5, 56.2 / 60.3, 30.8 / 44.3 | 48.8 / 56.9 |
| Grayhall warm, fork | 1,311 / 1,478 | 1,280 / 1,369 | 453 / 526, 536 / 631, 336 / 419 | 486 / 520 |
| Grayhall cold (first call), engine / fork | 286 / 437 vs 1,547 / 1,648 | 222 / 457 vs 1,591 / 1,731 | 75 / 78, 56 / 64, 77 / 79 vs 501 / 566, 354 / 527, 519 / 530 | 73.6 vs 368 |

Ratios on the Note 9: 9.7x warm, 5.4x cold (0.3.1: 10.1x, 7.2x). The two phones differ in model WebView (159 against 156); differences of 10-30 % between these two data sets are within what that and the thermal swing could explain.

### Typical chat (200 messages of about 3,000 characters, 30 with macros) and small template, Note 9 and PC

| | Note 9 warm engine / fork | Note 9 cold engine / fork | PC warm engine / fork (r1) |
|---|---|---|---|
| 200-message pass | 1.90 / 4.50 vs 2.60 / 20.7 | 25.6 / 79.0 vs 47.8 / 85.7 | 0.350 / 1.89 vs 2.04 / 2.87 |
| 30 macro messages only | 1.60 / 3.60 vs 2.20 / 7.80 | not run | 0.635 / 1.45 vs 1.46 / 1.86 |
| one small template | 0.025 / 0.036 vs 0.041 / 0.142 | 3.60 / 70.1 vs 3.40 / 16.6 | 0.003 / 0.013 vs 0.005 / 0.014 |

Callback ladder (`{{user}}` x N), Note 9 warm, engine against fork: N=1 0.029 against 0.017; N=10 0.036 against 0.023; N=100 0.135 against 0.125; N=1000 1.07 against 1.06 (0.3.1: 1.07 against 0.995). The mocks are the same three as in 0.3.1. Output equality (`H.verify`) held on the phone and in all three PC runs.

### Fallback, small template (engine throws on a hidden message, the fork renders)

| | Note 9 | PC (r1) |
|---|---|---|
| First fallback on a fresh page, adapter whole call / engine attempt / fork re-render | 8.2 / 2.6 / 1.7 (p95 50.4; 0.3.1: 14.5 engine, 17.0 total) | 4.99 / 2.70 / 1.95 |
| Warm adapter (engine throws, fork renders) | 1.50 / 1.70 (engine 1.38, fork 0.074); fork alone 0.048 | 0.162 / 0.364; fork alone 0.010 |
| Grayhall plus a late hidden-message throw, warm: adapter whole / engine part | 1,569 / 1,660 (engine 146 / 162, fork re-render 1,421); fork alone 1,306 | 442 / 514 vs fork alone 409 / 500 |
| Grayhall plus throw, cold first call, whole / engine / fork | 1,814 / 223 / 1,585 (p95 2,006 / 384 / 1,752) | 539 / 73.5 / 466 |

### Fallback in one page (the leak run), one fallback = engine attempt + instance re-creation + fork re-render

| Sequence (one page) | Calls | Per-call median / p95 / max | Over 20 ms | Wasm live | Instances created / collected / alive at end |
|---|---|---|---|---|---|
| Note 9, 0.3.2, weak tracking | 300 | 0.400 / 1.20 / 105 | 11 (first at call 26) | 1.06 MiB constant | 301 / 269 / 32 |
| Note 9, 0.3.1 SDK, same harness | 300 | 0.400 / 5.20 / 120 | 11 (first at call 27) | 1.06 MiB | 301 / 270 / 31 |
| Note 9, 0.3.2, every Memory kept (the 0.3.1 harness's behaviour) | 300 | 216 / 229 / 243 | 274 (first at call 22) | 1.06 MiB | 301 / 0 / 301 |
| PC, 0.3.2, weak tracking (r1, r2, r3) | 300 | 0.080 / 0.290 / 4.38 ; 0.110 / 0.335 / 4.42 ; 0.130 / 0.415 / 5.94 | 0 | 1.06 MiB | 301 / - / 11 |
| PC, 0.3.1 SDK, same harness (r1, r3) | 300 | 0.125 / 0.455 / 8.13 ; 0.140 / 0.420 / 4.49 | 0 | 1.06 MiB | 301 / - / 41 (r1) |
| PC, 0.3.2, every Memory kept (r1, r3) | 300 | 8.77 / 10.9 / 12.0 ; 9.76 / 12.4 / 14.7 | 0 | 1.06 MiB | creation fails after 124 / 125 created |

- Per-fallback time and wasm memory are flat apart from the isolated spikes below. The 11 calls over 20 ms on the phone are isolated 40-120 ms spikes (the first at call 26-27, collections of the discarded instances came in bursts: 26 collected at call 40, 53 at 70, up to 269 at 300); the median stays 0.4 ms. They are the shape of a garbage collection, not the earlier sustained regime (216 ms per call). The cause of the spikes is INFERRED, not probed.
- A separate PC-only 60-fallback run (`seq-fb60`, r1 and r3) is flat too (median 0.08-0.16 ms, 0 calls over 20 ms). There is no separate 60-call phone run; the phone's first 60 calls are part of its 300-call row.
- The old regime (about 195-216 ms per call from call 22-30 on the phone; failed `new WebAssembly.Instance` after 124 on the PC) only appears when every Memory is held, on 0.3.2 and in the 0.3.1 harness. In this harness a page that does not hold the Memory objects does not see it (mechanism inferred); whether the real app holds any is not known (the harness's hold was ours).

### Budget trip (107-character `min-case.json`; the fork's reference output is empty)

| | Note 9 warm (12 after 3) | Note 9 cold (10 loads) | PC warm (r1 / r2 / r3) | PC cold (r1 / r2 / r3) | 0.3.1 (phone cold, PC warm) |
|---|---|---|---|---|---|
| Default (64 MiB): engine time to the budget error, recreate included | 283 / 358 | 333 / 422 | 139 / 163, 85.7 / 111, 109 / 154 | 157 / 178, 115 / 151, 159 / 198 | 346 / 510, 81 / 137 |
| of which synchronous `new WebAssembly.Instance` | 0.300 / 29.6 | 0.300 / 0.600 | 0.130 / 22.5 ... | 0.200 / 0.360 ... | none |
| Wasm memory of the tripped instance, then of the live instance | 129 MiB, then **1.06 MiB** | same | same | same | 129 MiB, stays |
| 128 MiB budget: time to a successful render | 477 / 481 | 603 / 716 | 163 / 202, 126 / 167, 162 / 198 | 242 / 315, 184 / 224, 253 / 294 | 582 / 773 (phone cold) |
| Wasm memory after the 128 MiB render | 277 MiB (same instance grows) | 183 MiB | 277 MiB | 183 MiB | 183 / 292 MiB |

Fork alone, same template: Note 9 **9,717 / 10,284 ms** (n=10 after 3: 6.8-10.3 s; the 0.3.1 report estimated about 12 s from a fallback path, this is the direct number); PC warm 2,373 / 2,947, 1,831 / 2,396, 1,941 / 2,225. The adapter at the default budget on the phone: engine part 431 ms (p95 452), fork re-render 10,926 (p95 14,965), whole call 11,205 (p95 15,402), fell back 10 of 10 samples. The adapter at 128 MiB: 448 (p95 479), engine path 10 of 10. JS heap on the phone stayed 13.6 MiB (the fork's 1.9 GiB-class heap on the PC, 643-1,859 MiB depending on when a GC ran, did not kill the phone page; the phone's limit is 1,459 MiB).

### Repeated budget trips in one page (drift and memory)

| | Calls | Per-call median / p95 / max | Instances created / collected / alive | Memory |
|---|---|---|---|---|
| Note 9, 0.3.2 default budget | 60 | 272 / 331 / 505 (first 505, then 250-305; slight upward drift 270 to 290 in the second half) | 61 / 56 / 5 at end, at most 14 alive | wasm live 1.06 MiB; tripped instance 129 MiB each; JS heap 13.6 MiB; package PSS 227-230 MB before/after, swap PSS 36 MB after the run (not otherwise explained); renderer not measured |
| Note 9, 0.3.2 128 MiB | 30 | 439 / 601 / 715 | 1 / 0 / 1 | wasm 277 MiB from call 4 on |
| PC, 0.3.2 default (r1, r3) | 100 | 145 / 167 / 393 ; 132 / 151 / 287 | alive 11-40 | renderer private peak 3,030 and 3,807 MiB, 2,899 / 563 at end of steps, 45 / 43 MiB after a forced GC |
| PC, 0.3.2 128 MiB (r1, r3) | 40 | 155 / 235 / 248 ; 135 / 187 / 195 | 1 | 322 / 319 MiB |
| PC, 0.3.1 control, default budget | 30 | 128 / 145 / 182 ; 74.3 / 92.6 / 108 | 1 | 129 MiB constant, renderer 180 MiB |

## Judgement against the soft bars (MC-7895)

- *Is the success path faster on the phone?* Unchanged from 0.3.1: Grayhall about 10x warm (1.3 s to 0.135 s); a 200-message pass saves about 1-25 ms; a lone small render is a coin flip; first call on a fresh page costs more in the engine.
- *The fallback cost* is cheap and flat in this harness: about 1.5 ms warm for the small template, 0.4 ms median in a 300-fallback run, an isolated 40-120 ms spike every few dozen calls on the phone. The Grayhall-plus-late-throw worst case still costs the fork render on top (1.57 s warm, 1.8 s cold). The earlier "195 ms regime" was produced by this project's own harness retaining every Memory object, so the 0.3.1 row is not evidence about the SDK; whether the real app retains any instance memory is not measured. Whether the real prompt-build path hits hidden messages often enough to matter is not measured here (the corpus rate was 10 %).
- *Budget trips:* the engine side at the default costs 0.28-0.43 s on the phone, then the fork renders: 11 s for this 107-character case, of which 10.9 s is the fork. A 128 MiB budget turns it into 0.45-0.6 s but the live instance then holds 183-277 MiB. The decision between "default budget plus fork fallback" and "raise to 128 MiB" is the maintainer's. 0.3.2 releases the instance but not instantly (the PC reaches 3-3.8 GiB private before collection; the phone ran 60 trips without a kill at the 6 GB device, with at most 14 discarded instances alive; a heavier template or a lower-RAM device could differ).
- This is a measurement, not a recommendation. The key unmeasured items for an experiment are the sandboxed renderer's memory on the phone (the PC renderer reached 3.0-3.7 GiB private in 100 trips; the phone's package swap PSS grew 36 to 45 MB over the fork-budget step) and the real app (stores, Svelte proxies, save path).

## Not measured / limits

- The real app: no render through the app's UI, stores or save path (three mocks, as in 0.3.1). `isCharGroup` is hard-wired false in the timing harness; the group-chat behaviour is covered by the differential only (synthetic).
- WebView 156: phone 2 runs WebView 159.0.8154.107; phone 1 (WebView 156) was leased elsewhere. The 0.3.1 and 0.3.2 phone columns are different phones and WebViews, so differences are not attributable to the SDK alone; the same-phone controls are the 0.3.1 SDK rows (c31-fb300) and the hold control.
- A phone-side 0.3.1 budget-trip control (0.3.1 SDK on phone 2) and a 0.3.1 Grayhall re-run were not made; the budget-trip memory comparison on the phone uses the 0.3.1 report's numbers (phone 1).
- Sandboxed WebView renderer memory on the phone (only the package `dumpsys meminfo`, which does not contain the wasm memory); the PC renderer private memory was read through Windows `Get-Process`.
- Fresh-process cold start, wasm compile from the network, memory pressure with the full app loaded, battery cost, Tab S9, Fold 7 (never touched).
- PC host load was 17-100 % CPU from unidentified work and one PC Chrome exited unexpectedly during r2; PC p95 is soft. The phone numbers carry the 0.1 ms timer grain (items under 0.1 ms are batched) and a 4-16 C CPU-zone swing within a group.
- The cause of the sparse 40-120 ms spikes, the retained 36 MB swap PSS after the trip runs and why V8 collects the discarded instances in bursts: inferred, not probed.
- The differential uses a stub `RunSubject`; the 0.3.2 wasm source was not read (only its hash, imports and exports and the SDK `index.js` diff).
- `{{// comment}}`, `{{date}}`/`{{time}}` timestamp arguments (maintainer-unsettled), real card content, plugin-visible state, modules/assets/lorebooks.

## Reproduce

Scratch, not committed: `%TEMP%\risu-b715\rcbs032\harness\RUNBOOK.md` (build, serving, phone steps, per-item commands), `harness\build.ps1`, `harness\tools\phone-step.ps1`, `diff\` (adapter `proto\zzDadapter.ts`, harness `zzD.test.ts`, how-to-rerun in `diff-result.md`).
