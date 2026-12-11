# Findings 2026-12-11: the 300-330 ms entry-module evaluation task (#1732, cold start C of #282)

Docs only. Refs #1732; no application code changed, no maintainer decision, no MC entries. Raw files stay in `%TEMP%` (not committed): `p1732-a.cpuprofile` (minified build, 4x CPU throttle), `p1732-n.cpuprofile` (same source built with `--minify false`, 4x), `p1732-r1.cpuprofile` (minified, no throttle, two runs overwrote one file), scripts `prof1732.mjs`, `an1732.mjs`, `pt1732.mjs`, `bytes1732b.mjs`, plus the earlier device profiles `%TEMP%\risu-1731\run\prf-2/3.cpuprofile` (Note 9, 1731) and `%TEMP%\risu-282\p1\nrm-1.json`, `msr-1.json` (LoAF). Labels: MEASURED = read from those files; INFERENCE = reasoned.

## Conditions

- Code: origin/main `89a0d3d53`, two builds from one worktree: `vite build --sourcemap` (minified, as shipped) and `vite build --sourcemap --minify false` (same graph, readable lines for line-level source mapping).
- Method: desktop Chrome (headless, `C:\Program Files\Google\Chrome`), CDP `Profiler.start` (100 us sampling) issued on `about:blank` before `Page.navigate`, so the profile covers the whole load including module fetch, parse, compile and evaluation. CPU throttle 4x (approximates a phone) and 1x. App served by `server/node/server.cjs` from a scratch directory (empty save, so the app shows its first-run screen; boot code after entry evaluation is not the subject). Desktop is not the Note 9: ratios and attribution are the evidence, absolute times are not.
- The device profiles of #1731 (prf-2, prf-3) did start before the 0.7 s task (profile start 473 and 431 ms page time) and are used as a cross-check.

## 1. Result

**The 300-330 ms task is not real top-level JavaScript in a few modules. MEASURED: about 55-65% of the window is `(program)` (native work outside JS frames) and the JavaScript that runs at top level is spread thin over dozens of modules. INFERENCE: the `(program)` share is parse and compile of the eager graph (not split further, see G3).**

- MEASURED, device (Note 9, `%TEMP%\risu-1731\run\prf-2/3`): in the page-time window 450-1000 ms every sample is `(program)` (49-51 ms of every 50 ms), 0-1 ms of samples carry a JS frame; JS frames first appear at 1000 ms. Profiler start-up perturbs the split of the task (the profiled starts show 100 ms tasks at 617-863 ms instead of one 330 ms task), so this is the shape, not a sum.
- MEASURED, desktop, 4x throttle, window 0-1500 ms: 1343 ms busy, of which `(program)` 828-886 ms (62-66%), JS 450-515 ms.
- MEASURED, desktop, no throttle (2 runs, window 0-1500 ms): 239 and 232 ms busy in two runs (only the second profile file survives; the first figure is from the console output), `(program)` 127-140 ms (55-58%), JS about 100 ms. The share is stable across throttle rates.
- LoAF (`nrm-1`, `msr-1`): the task is the `module-script` of the entry chunk (`index-*.js`), `exec` 701-709, `dur` 302-340 ms; this single script entry covers the whole static import graph's evaluation.
- The eager graph is large: `dist/index.html` carries 270 `modulepreload` links; the minified chunks reachable by static import from the entry sum to 6.66 MB (largest: `database.svelte` 2.30 MB, entry `index` 1.19 MB, `lang` 0.46 MB, `settingsOrigin` 0.42 MB, `presetTarget` 0.17 MB).
- INFERENCE: parse and compile of about 6.6 MB of eager JavaScript, not a bad top-level statement, is the 0.7 s task; the "(program)" bucket is V8's native work outside JS frames (parse/compile/module instantiation), which a CPU profile cannot split further.

## 2. Where the real top-level JS goes (MEASURED, `p1732-n`, 4x, ms of self time at line level mapped through the source map)

No module exceeds about 18 ms at 4x (about 5 ms unthrottled). Largest in the 0-1500 ms window: `src/App.svelte` 17.8, svelte runtime 11.0, `msgpackr` 10.4, `dompurify` 9.2, `linkify-it` 8.8, `src/ts/assetHash.ts` 8.7, `fflate` 7.6, `AlertComp.svelte` 6.8, `buffer` 6.7, `katex` 6.2, `yaml` parser + lexer 11.9, `src/ts/storage/nodeStorage.ts` 5.5, `entities` decode table 5.1, `src/main.ts` 5.0, `localforage` 4.8, `highlight.js` 4.3. Unattributed 27 ms. (A 98 ms self frame in the minified profile, `index:103:1838`, maps to `AlertComp.svelte`'s effect but sits at 1574-1672 ms, the Home mount after evaluation: it is #1731's mount task, not entry evaluation.) The sum of every named third-party initialiser (msgpackr, dompurify, linkify-it, fflate, buffer, katex, yaml, entities, localforage, highlight.js) is about 75 ms at 4x, about 19 ms unthrottled (INFERENCE, 4x scaling): moving all of them out would not remove the task.

## 3. Eager-byte candidates (INFERENCE for the payoff; bytes MEASURED from the unminified build, so absolute sizes are inflated about 2.2x against the shipped build)

Third-party packages in the eager preload set, unminified bytes: katex 445 KB (plus its CSS import), core-js 261 KB, wasmoon 163 KB, svelte 158 KB, yaml 156 KB, web-streams-polyfill 135 KB, sortablejs 133 KB, postcss-selector-parser 105 KB, markdown-it 93 KB, `@risuai/ccardlib` 81 KB, msgpackr 66 KB, dompurify 65 KB. Of these, `katex` and `postcss-selector-parser` are imported by `src/ts/parser/parser.svelte.ts` (the chat message renderer, line 27 and 32) and `yaml` by `src/ts/skills/frontmatter.ts`; none is needed to paint Home. A lazy import is not a drop-in: `parser.svelte.ts` calls katex synchronously inside the parse path, so the change is a rendering-path change (async or an on-demand load plus re-render), not a top-level-work deferral. No candidate here was built: the combined size of these packages is about 15% of the eager bytes at best, so at the measured 55-65% parse/compile share the payoff is a rough 8-10% of the task (INFERENCE, about 25-30 ms on the phone), below the soft bar and above a Tier 1 change's risk when it touches the message renderer.

## 4. Answer for the ticket

- Which modules run real top-level work: none dominates (section 2). The task is eager-graph size.
- Move top-level work out: no change made. The only lever with measurable payoff is cutting eager bytes further (the #1619 line: S1 already cut 34%), by moving whole subsystems behind `import()` at their first use. That is a bundle-design ticket and every candidate in section 3 is on the chat renderer path.
- Closing keyword: `Refs #1732` (diagnosis only). #1732 itself can be closed by the maintainer as answered, or kept for the eager-byte work.

## 5. Proposed follow-ups (none filed)

| # | Ticket | Tier | Why |
|---|---|---|---|
| G1 | Lazy-load the chat renderer stack (`parser.svelte.ts`: katex, postcss-selector-parser, markdown-it, highlight.js, linkify-it) behind the first chat or message render | 2 (render path, async result) | The largest third-party group on the eager path; payoff INFERENCE about 8-10% of the task |
| G2 | Eager-graph audit: list the 271 chunks by first use and mark those no Home render needs (settings, Studio, plugin runtime, `wasmoon`, `web-streams-polyfill`, `sortablejs`) | measurement + design | Parse/compile cost is proportional to bytes; this is the only broad lever |
| G3 | Device cross-check: Note 9 profile started at `document start` (not after attach) to split `(program)` into parse vs compile vs instantiate with a trace (`v8.compile`, `devtools.timeline`) | measurement | CPU profile cannot split `(program)`; the 60% is the one number all conclusions rest on |

## 6. Limits

Desktop, not the Note 9, for the attribution (the device profiles only show the `(program)` shape, with profiler perturbation). The first-run screen, not Home, is where the app idles after evaluation, but evaluation precedes any boot branch. 4x throttle is an approximation. The `(program)` bucket mixes parse, compile, module instantiation and any native work outside JS (a CPU profile cannot separate them); "compile and parse" is the inference that fits 0 JS frames and the byte size, not a measured split (G3). Bytes per package come from an unminified build and map lines by the first mapped segment of each line, so they are rough. The eager set is the `modulepreload` list of the unminified build.
