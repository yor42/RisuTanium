# Findings 2026-12-23: RapidCBS wasm engine timed on the Note 9 floor and on the PC (#2725)

Question from #2725: on the phone floor (Note 9, Exynos 9810, Android 10, WebView 156) and on the PC, what do wasm start-up, a Grayhall frame, a typical chat render, a fallback and the budget-trip case cost, in `@panpka/rapidcbs` 0.3.1 against the fork's current JS parser? Findings only: no product change, no repository edit apart from this document and `Agents/stages/2725/STAGE_HANDOFF.md`. Perf bars are soft (MC-7895); the numbers come first and the judgement is short. A PC number is best case hardware and is never a phone number.

## Verdict

- **Grayhall (the heavy case) is where the engine pays: about 10x faster on the phone.** One frame, compat mode: 127 ms warm against 1,280 ms for the fork's JS parser (median of 10 after 3 warm-ups); 222 ms against 1,591 ms on a freshly loaded page. The fork now has the linear `#each` scan (PR #2772), so the 1.3 s is the fork *after* that fix.
- **Ordinary chats do not feel it.** A pass over 200 messages with 30 macro messages costs 2.0 ms (engine) against 3.1 ms (fork) warm on the Note 9, and 10.9 against 36.6 ms on the first call of a fresh page. That is a few ms per history pass either way, in line with the 0.4-3 % CBS share of #1457. A single small render is slightly slower in the engine (44 µs against 31 µs warm; one host callback costs about 1 µs in either engine).
- **Start-up is small:** wasm compile+instantiate 6.6-12.4 ms median on the phone (p95 17-28 ms, one 149 ms instantiate outlier in 70 loads), 1.0625 MiB initial wasm memory, 1.3-1.6 ms on the PC. The 483 KB download is not in that number.
- **The fallback is the expensive part, and it is not flat.** A first fallback on a fresh page costs 14.5-17 ms engine side on the phone (median of the first call of 10 fresh pages: 14.5 ms engine attempt + 1.4 ms fork re-render, p95 41 ms). Fallbacks 2-26 in the same page cost about 0.3-1.3 ms each, then (from the 27th-30th call on, in two runs) every one costs about 195 ms (274 of 300 calls above 20 ms). On the PC the instance re-creation starts to fail outright after about 124 fallbacks in one page (`WebAssembly.Instance(): Out of memory: Cannot allocate Wasm memory for new instance`). The adapter's output stayed correct in every case (the fork rendered it), but the engine instance is probably a lease on address space that a throw gives away (inferred, not probed).
- **Memory for the 107-char budget case is real on a phone.** The default 64 MiB budget trips after 346 ms (p95 510) and leaves the wasm instance at 129 MiB; a 128 MiB budget succeeds in 582 ms (p95 773) at 183 MiB. In a page that had already leaked many instances, the 128 MiB case died with a wasm `unreachable` trap instead and fell back to the fork, 12.1 s of fork time on the phone (PC 2.5 s); the default case ended in the budget error again.
- Net: a Note 9 cost of tens of ms per render appears only when the fallback is hit repeatedly, and the budget case; the success path is slower than the fork by up to about 75 µs per render in the 1,000-callback ladder (13 µs for the small template) and faster on macro-heavy templates (Grayhall, the 200-message pass).

## What ran, on what

| Item | Value |
|---|---|
| Fork code | Base commit f4871b072dbcfe2d00d3d2dac95a4f5e67e66c38 (`origin/main` when the scratch copy was exported; main has moved on since, parser files unchanged to the best of a diff check; includes PR #2772 linear `#each` scan), exported with `git archive` into a scratch copy; the main checkout was not used (HEAD 4ef62cebb plus an untracked `cbsScanCursor.ts`). Scratch copy has no local changes. |
| Engine | `@panpka/rapidcbs` 0.3.1 `dist/` from an already-downloaded tarball, `rcbs.wasm` 482,822 B sha256 a327fa1991db0515d5542d171a2b1e5e754135b458ffe2572bafe7b2f6d4cd38 (re-hashed). Read as untrusted data; nothing installed into the repo. `index.js` (12.8 KB) fetches only when given a URL, bytes were passed. |
| Page | A scratch page built with Vite (production, minified, `console.*` stripped as in the product build) from the real fork parser source plus the engine's `index.js` and the prototype host adapter of the #2725 round-2 run. `src/ts/storage/database.svelte`, `globalApi.svelte` and `stores.svelte` are replaced by three small mocks (the same three the CBS unit tests mock). Served from a scratch Node server (loopback, no-store) and measured through CDP. |
| PC | i9-13900KF, 32 logical cores, Windows 11; Chrome 159 (UA 159.0.0.0) spawned through `launch-chrome.mjs` (proxy fail-closed belt); page `crossOriginIsolated` true (finer timer). Host CPU was 43-74 % busy during the run (another workload), so PC p95 is soft. |
| Phone | Note 9 phone 1 (SM-N960N, serial `29f3cde9193f7ece`), Android 10, arm64, 5.75 GB RAM, WebView `com.google.android.webview` 156.0.8078.47. Page loaded inside the already-installed debuggable app (versionName 0.1.3, versionCode 1003) by CDP navigation, over `adb reverse` of an own port. No APK was built or installed. Wi-Fi off (`net-status` read off/no at start and end), lease through `workflow-control`, one device-runner per dispatch, thermal dual gate (battery <= 34.0 C and CPU zone <= 36.0 C) met before every group in the final data set. `crossOriginIsolated` false, so `performance.now()` is coarse (0.1 ms); items under 0.1 ms are timed as batches and shown as per call. |
| Method | Warm = 3 warm-ups then 10 timed samples per item; median / p95 by nearest rank (so p95 of 10 is the maximum). Cold = a fresh page load per sample (10 loads per item), first call only; this is a fresh page in the same renderer process, not a fresh process. |
| Raw data | Scratch only, not committed (large): `%TEMP%\risu-b715\rcbsspike\pc2\*.json`, `ph2\*.json` and `*.step.json` (temperatures, meminfo), `summary.txt`. A first full data set with the harness not yet stripping `console.*` is kept as `pc\v1-*` and `ph1-v1-withconsole\` (superseded; only the warm Grayhall medians agree (fork 514 ms PC, 1,294 ms phone); other rows differ, e.g. PC cold Grayhall fork 609 against 368 ms, PC budget cases about 2x, phone fork-only Grayhall with fallback 2,040 against 1,402 ms). |

Outputs were checked equal between the engine adapter and the fork on both devices (Grayhall, the small chat template, the hidden-message fallback, all 200 chat messages and their variable store, the budget case at default and 128 MiB), see `H.verify()` in the smoke/`w2` outputs. Host-callback counts for one pass of the 30 macro messages: `getText` 60, `getChatVar` 70, `getCurrIndex` 30, `setChatVar` 30.

## Results (ms, median / p95)

### (a) wasm compile + instantiate (`initPanpkaRcbs`, bytes already in memory)

| | Note 9 | PC |
|---|---|---|
| Fresh page, first init (10 loads x 7 engine items = 70 samples on each) | 6.6-12.4 total, p95 17-28 (without the outlier item); compile 6.0-10.9; instantiate 0.5-1.1 | 1.3-1.6 total, p95 1.5-2.6 |
| One 150 ms instantiate outlier | `gray_rcbs` cold, p95 162 (instantiate 149) | none |
| Re-init in a warm page (10 after 3) | 10.6-11.1 (p95 13-16) | 0.63 (p95 0.96) |
| Initial wasm memory | 1.0625 MiB | 1.0625 MiB |

### (b) and (c) Grayhall, one frame (231,535 B template, `runVar`, compat mode)

| | Note 9 warm | Note 9 cold | PC warm | PC cold |
|---|---|---|---|---|
| Engine | 127 / 136 | 222 / 457 | 48.8 / 56.9 | 73.6 / 83.6 |
| Fork (linear `#each`) | 1,280 / 1,369 | 1,591 / 1,731 | 486 / 520 | 368 / 416 |
| Ratio fork / engine | 10.1x | 7.2x | 10.0x | 5.0x |

Wasm memory after a Grayhall frame: 2.3 MiB.

### (d) Typical small chat (200 messages of about 3,000 characters, 30 with macros: `{{char}}`, `{{user}}`, `{{getvar}}`, `{{setvar}}`, `{{#when}}`, `{{#if}}`, `{{chatindex}}`, `{{calc}}`; synthetic, in the style of Findings-2026-12-07)

| | Note 9 warm | Note 9 cold (first call) | PC warm | PC cold |
|---|---|---|---|---|
| Whole pass, engine | 2.00 / 9.80 | 10.9 / 43.5 | 0.96 / 1.34 | 5.20 / 7.49 |
| Whole pass, fork | 3.10 / 4.30 | 36.6 / 80.6 | 1.83 / 2.04 | 7.69 / 10.0 |
| 30 macro messages only, engine | 1.80 / 8.80 | | 0.67 / 1.15 | |
| 30 macro messages only, fork | 3.60 / 11.6 | | 0.73 / 1.35 | |
| One small template (4 macros), engine | 0.044 / 0.096 | 20.5 / 63.6 | 0.004 / 0.007 | 3.64 / 4.73 |
| One small template, fork | 0.031 / 0.069 | 3.70 / 8.40 | 0.011 / 0.014 | 2.60 / 3.38 |

Per-callback cost, `{{user}}` repeated N times (one host callback each), phone warm: N=1 0.008 against 0.008; N=10 0.027 against 0.018; N=100 0.140 against 0.120; N=1000 1.07 against 0.995 (engine against fork). The host callback boundary costs about 1 µs each, the same as the fork's direct store read in this harness. Caveat: the store reads here are the three mocks, not the app's Svelte-proxied store, so both engines' callbacks are cheaper than in the app; the engine pays the same mocked `getText`/`getChatVar` the fork pays.

### (e) Fallback (engine throws on a hidden message, then the fork renders)

| | Note 9 | PC |
|---|---|---|
| Small template, first fallback on a fresh page: engine attempt / fork re-render / total | 14.5 / 1.4 / 17.0 (p95 41.4) | 2.42 / 1.71 / 4.42 |
| Same, fork alone (warm) | 0.052 | 0.006 |
| 300 fallbacks in a row, one page | first 10: 17, 1.2, 0.8, 0.7, 0.8, 0.7, 0.7, 0.6, 0.8, 0.8 ms; from call 26-27 on about 195 ms each (median 195, p95 209, max 219; 274 and 273 of 300 above 20 ms in two runs) | first call 5.6 ms, then 0.1-0.4; first 124 fallbacks under 14 ms, then 176 instance-creation failures (median over 300: 11.4 ms) |
| Engine state after the sequence | still renders (one engine call checked) | still renders (one engine call checked) |
| Grayhall plus a late hidden-message throw (worst case): engine attempt / fork / total | 241 / 1,533 / 1,794 on a fresh page; fork alone 1,402 | 78.8 / 484 / 564; fork alone 505 |

Mechanism, stated as observed and inferred: the SDK discards and recreates the wasm instance after every host-callback throw. Instance creation on the Note 9 turns from about 1 ms into about 195 ms after roughly 26 recreations in one page, and on the PC into an "Out of memory: Cannot allocate Wasm memory for new instance" exception after about 124. The cause is INFERRED (discarded instances, each holding a wasm memory reservation, are only freed by a garbage collection; V8 forces one and retries); it was not confirmed with a heap or address-space probe. The adapter re-renders with the fork on any throw, including the failed re-creation, so output equality was expected; it was checked only in the smoke items (Grayhall, small, one hidden-message fallback, the budget cases, all 200 messages) and not on the 300-fallback runs, the PC out-of-memory regime or the `unreachable` regime.

### (f) Budget trip, `r2\min-case.json` (107-character template; fork reference output is empty)

| | Note 9 cold | PC cold | PC warm |
|---|---|---|---|
| Default budget (64 MiB): engine time until the budget error | 346 / 510 | 147 / 174 | 81 / 137 |
| wasm memory left after that | 129 MiB | 129 MiB | 145 MiB |
| 128 MiB budget: engine time to a successful render | 582 / 773 | 277 / 296 | 147 / 226 |
| wasm memory after | 183 MiB | 183 MiB | 292 MiB |
| Fork alone, same template | not run alone (see below) | | 2,487 / 3,213 ms; JS heap after 1,859 MiB |

- Warm-page memory (145, 292 MiB) is higher than a fresh page's because the sequence grows the same instance; the cold figures are the per-trip peaks.
- On the phone, pages that had already created many instances (the warm group after hundreds of recreations) did not reproduce this: the default budget case raised a wasm `unreachable` trap (instance recreated at about 190 ms) and the 128 MiB case threw the same trap and fell back to the fork, whose re-render took 12.1 s (median; the whole call's p95 was 17.6 s) on the Note 9 for this 107-character template. That 12.1 s is the nearest figure to a fork-only run of this case on the phone; a direct fork-only phone run (`budget_fork`) was not made, see Not measured.
- Phone app-package memory (`dumpsys meminfo io.github.yor42.risutanium`, TOTAL PSS) stayed 224-231 MB across the groups, the Java heap 11-16 MB; it did not show the 129/183 MiB wasm memory, which lives in the WebView renderer process.

### Thermals and load (Note 9)

Battery 33.1-34.0 C, CPU zone 33.8-34.9 C at the start of each final group (battery reached 35.3 C at the end of the 423 s group), 37.9-49.8 C at the end of the longest ones (`w3b`, 423 s; the 10 fresh-page groups 37.9-41.1 C). Every final group's dual gate was met before it started. Battery level stayed at 100 % on USB. The superseded first data set had one group (`c1`) that began at battery 34.0 / CPU 34.6 after a 10 minute gate cap.

## Judgement against the soft bars (MC-7895)

- *Is the success path faster on the phone?* For Grayhall, yes by a decisive factor (127 against 1,280 ms warm). For an ordinary 200-message chat it saves about 1-26 ms a pass (3.1 against 2.0 warm, 36.6 against 10.9 on a fresh page); a lone small render is a coin flip. The warm small template and the callback ladder were slightly slower in the engine (13-75 µs), and the first call of a fresh page costs more (20 ms against 3.7 ms on the phone, small template).
- *Fallback cost.* Cheap while rare (about 1 ms engine side after the first, 15-17 ms for the first on a fresh page); about 195 ms per fallback after a page has recreated roughly 26 instances. The prompt-build path with hidden messages produced 10 % fallbacks on the earlier corpus (Task D, scratch report, not re-checked here: 21-49 % when messages are hidden), so a long session of prompt builds on a phone would sit in the 195 ms regime unless the host avoids throwing. Not decided here: whether the fallback rate in real use is that high.
- *Start-up and memory.* About 10 ms and 1 MiB at start; no cost on first use beyond the first-call tier-up (first call of a fresh page: 3.6 ms PC, 20 ms phone, one outlier 64 ms, against the fork's 3.7 ms). A budget trip holds 129 MiB (183 MiB with a 128 MiB budget) until the instance is replaced; with the upstream fix described below, replaced on every failed render. Whether that is safe on the 6 GB floor next to the rest of the app was not measured (see below).
- *The fork's own budget case* is the larger problem on the phone: 12 s and about 1.9 GiB of JS heap on the PC for 107 characters of CBS; the engine at 128 MiB renders it in 0.6 s. That favours raising the budget over falling back for this class, but the larger budget is the one that holds 183 MiB.

## Unreleased upstream change (lane A note, not measured)

Lane A relayed that panpka/rapidcbs `main` is 3 commits ahead of v0.3.1 (npm latest is still 0.3.1): `45470585` adds a host key `isCharGroup` (fixes the group-chat nested-render limit divergence of Task D), and `b9ff2c49` recreates the wasm instance after every failed render, budget errors included, so grown memory is released (rapidcbs issue #37). 0.3.1, the version measured here, recreates the instance only after a host-callback throw or a wasm trap. Consequences for these numbers, INFERRED, not measured:

- Row (a)'s re-instantiate cost (1-1.7 ms warm, up to about 190 ms once recreations have piled up) becomes a per-failure penalty on top of the failed render, for every budget trip too.
- Row (f) will look different: the 129/183 MiB would be released after each trip instead of staying, but every trip then pays one recreation, and trips would count toward the pile-up in (e).
- Building `main` would need a Rust wasm32 toolchain; none was set up for this run, so (b) and (f) on the fixed SDK are not measured.

## Not measured / limits

- The real app: no render through the app's UI, stores or save path. The page was navigated inside the app's WebView but imports mocked `DBState`/database/globalApi modules; real reactive store reads (Svelte proxies) would raise both engines' host-callback costs.
- A fresh *process* cold start (all "cold" rows are a fresh page in a warm renderer); wasm compile from the network (the 483 KB came from the loopback server and is not in the init time); wasm compile cache behaviour in the real app.
- A fork-only run of the 107-character budget case on the phone; its WebView heap or renderer-kill behaviour; peak renderer PSS in the sandboxed WebView process (the package meminfo did not include it); memory pressure with the full app loaded; battery cost.
- Whether `unreachable` (phone) and the "Out of memory" instance failure (PC) come from wasm memory reservation pressure: INFERRED from timing and the V8 message, not probed.
- Correctness after the PC's instance-creation failures was checked with one engine render, not a corpus: after a failed re-creation the SDK keeps the old, unwound instance; whether that can ever produce wrong output was not tested.
- The `{{// comment}}`, `{{date}}` and group-chat items of the #2725 comments, real card content, plugin-visible state, WebView 32-bit address-space effects, Tab S9, the Fold 7.
- PC p95 values carry noise from a busy host (43-74 % CPU); the phone numbers carry the 0.1 ms timer grain (batched where under 0.1 ms) and the thermal swing within a group (CPU zone rose 4-16 C during a group).

## Side observation, no action

`src/ts/parser/parser.svelte.ts` logs `console.log(matchResult)` at `#func` definition (line 2106) and `console.log(func)` at each call (line 2137). The product build strips `console.*` through `@rollup/plugin-strip`, so it costs nothing in shipped builds; the dev server and unit tests do print. An earlier run flagged it; lane A decides whether to file it.

## Reproduce

Scratch harness (not committed): `%TEMP%\risu-b715\rcbsspike\` (`repo\spike\entry.ts`, `adapter.ts`, `vite.config.spike.mjs`, `drive2.mjs`, `fbseq.mjs`, `phone-step.ps1`, `server.mjs`). Build: `vite build --config vite.config.spike.mjs` in the scratch copy; run: load `h.html`, `H.warm(name)`, `H.cold(name)`, `H.fbSeq(n)`, `H.verify()` over CDP.
