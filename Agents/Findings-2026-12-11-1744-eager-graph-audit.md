# Findings 2026-12-11: eager-graph audit by first use (#1744, cold start G2 of #1732, parent #282)

Docs only. Closes #1744; read together with section 6 (the #1745 device trace refutes that bytes drive the 300-330 ms task, so the ranking is download/worker/memory hygiene, not the cold-start fix); no application code changed in this PR; no maintainer decision, no MC entries (block 10420..10429 unused). Raw files stay in `%TEMP%\p1744` (not committed): `dist\` and `dist-sm\` (production builds), `an.mjs`, `graph.mjs`, `g1.mjs`-`g5.mjs` (analysis scripts), `an-base.json`, `g4.json`, `owner.json`, `chunk-table.md`. Labels: MEASURED = read from a build or an experiment build; MODELED = computed from the static import graph and the build's source maps; INFERENCE = reasoned.

## Conditions

- Code: origin/main `7e0535e23` (PR #1750 merged), worktree `.claude/worktrees/1744` with the `node_modules` junction, no `pnpm install`. Output went to `%TEMP%\p1744`, never into a shared tree. Heavy-job slot A/B and the 14 GB free-RAM check were applied (25-27 GB free; slot B for the experiment build because slot A was taken).
- Builds: `vite build --sourcemap` (minifier `oxc`, the shipped config; 17 s) and the same without source maps (`dist`, 18 s; eager 6,659,039 B min / 2,081,306 B gz vs 6,672,798 / 2,092,581 with the `//# sourceMappingURL` comments). All byte figures below are from the source-map build. "Min" = minified bytes of the chunk file; "gz" = Node `zlib.gzipSync` default level of the chunk file (not brotli, which the Tauri build uses).
- Eager graph: `dist/index.html` carries 277 `modulepreload` links plus the entry `index-*.js`, so 278 chunks. The static closure of the entry is the same 278: every chunk in it is preloaded except the entry itself, and no preloaded chunk is outside it. The brief's 271 and #1732's 270 are earlier snapshots; the graph grew by 7 chunks since. The whole `dist/assets` holds 757 `.js` chunks, 54.1 MB min, 17.5 MB gz; the eager set is 6,672,798 B min (12.3%) and 2,092,581 B gz (11.9%) of that.
- Method for first use: (1) a static-import graph of `src/` from `src/main.ts` (regex over imports, `import type` and all-type imports skipped, `import()` ignored, alias `src/` resolved), validated against the build: 1,349 modules reached vs 1,310 in the source maps; 4,331,280 of 4,332,008 mapped source bytes (99.98%) are reached; the 39 modules reached but absent from the map are type-only, CSS or re-export shells; (2) bytes per source module and per package from the source-map mappings of every eager chunk; (3) for each candidate, the bytes that leave the closure when the named static edge(s) become dynamic, with package dependencies followed by hand for markdown-it, linkify-it and postcss-selector-parser. 912 KB of the eager bytes have no source mapping (bundler glue, Svelte compiled template scaffolding); the model counts mapped bytes only ("modeled KB"), a floor.
- Model check (MEASURED): one scratch build in a throwaway worktree (not committed, removed after the run) turned four edges into `{#await import()}` / `await import("wasmoon")`: `WelcomeRisu` (App), `UtilityScreen` (DefaultChatScreen), `QuickSettingsGUI` (Sidebar), `wasmoon` (scriptings). The model predicted a drop of 727,448 mapped bytes; the build's mapped bytes fell by 727,495 (0.006% apart). The real files shrank more because the unmapped glue shrank with them: eager min 6,672,798 to 5,664,071 (-1,008,727 B, -15.1%), eager gz 2,092,581 to 1,790,160 (-302,421 B, -14.5%), eager chunks 278 to 255. So real min is 1.39x the modeled figure for this combination (n=1); across the whole graph the unmapped share is 14%, so the true factor for other cuts lies between about 1.16 and 1.39. Gz is about 0.30 of the real min drop.

## 1. Answer

**Eager bytes fell 15.1% in a measured four-cut experiment, and about 34-41% is reachable with a larger set (modeled, scaled); the biggest single levers are app surfaces, not third-party packages.** #1732's package list (katex, postcss-selector-parser, yaml, wasmoon, sortablejs) is real but only one third of the movable bytes. The rest is app code the Home render does not touch: the Utility screen (317 KB modeled), the Sidebar panels (QuickSettings, CharConfig, DevTool, ShellSidebar: 347 KB together), the first-run Welcome flow with the backup/restore stack (164 KB), and the chat send pipeline with provider requests (374 KB).

- Of the 278 eager chunks, 199 chunks (1.75 MB min) hold no byte that any candidate below moves; 71 chunks (1.27 MB min, 364 KB gz) are at least 90% movable by those candidates; the remaining chunks mix movable and Home-needed sources (appendix A).
- The largest eager item that no dynamic import moves: `src/lang/en.ts`, 422 KB mapped (the `lang` chunk, 450 KB min, 133 KB gz). Home needs the English table (the #1619 S1 locale split already keeps only English plus the active locale eager). Splitting it by section is an API change (`language.x` is read synchronously, I-4 keeps `setDatabase` synchronous), not a dynamic-import candidate; parked.
- Payoff for the entry task: **see section 6, which supersedes this estimate.** The estimate as first made (INFERENCE, now refuted by #1745): #1732 measured about 55-65% of the 300-330 ms entry task as native (`(program)`, parse/compile). If that share scales with bytes, the measured 15.1% cut is worth about 25-32 ms on the phone, set R1 (about 18-22%) about 30-45 ms, set R3 (about 34-41%) about 55-85 ms. V8 compiles function bodies lazily, so proportional scaling is an upper bound for the compile half; the fetch and module-graph cost of fewer chunks (278 to 255 in the experiment) is extra and unmeasured here. No device was used; desktop numbers are bytes, not milliseconds.

## 2. Candidates by first use

Columns: `alone` = modeled KB leaving the eager graph when only this cut is made; `marginal` = the extra modeled KB when cuts are applied cumulatively in table order C1 to C18 (interactions: C6 only pays off after C1, C8 after C7). Gz is about 0.35-0.42 of the modeled KB (0.30 of real min at a 1.16-1.39 scale factor). "Home" column: whether any Home render needs the code (Home = `selectedCharID < 0`, `DefaultChatScreen.svelte:655-660` renders `HomeShell`). I-n refers to `Agents/stages/1619/PLAN.md` invariants I-1..I-9.

| Id | Candidate (chunk or package) | alone KB | marginal KB | First-use trigger | Home needs it? | Dynamic import without touching a persisted contract or boot invariant? |
|---|---|---:|---:|---|---|---|
| C1 | Sidebar settings panels: `QuickSettingsGUI` 122, `CharConfig` 53, `DevTool` (chunks `settingsOrigin` 409 KB min, part of `index`) | 122 | 122 | `QuickSettings.open`, `botMakerMode`, `devTool` branches (`Sidebar.svelte:572-580`); the panel is not rendered at Home (`{#if !homeLook}`, `Sidebar.svelte:493`) | No | Yes. Follows `App.svelte`'s `lazySurface` pattern; I-4: the new chunk needs a load-failure path that leaves a usable screen. No persisted contract |
| C2 | `UtilityScreen` subtree: `utilityConversation` 78, `WorkspaceManager` 72, `runServerTools`, `yaml` 94 (skills frontmatter, whose only eager consumers are in this subtree) | 317 | 317 | `$utilityOpen && utilityVisible(...)` (`DefaultChatScreen.svelte:657`); opened from `PlusSheet`, `MainMenu`, `hybridEntry` | No | Yes. Same pattern as C1; I-4. Drags `yaml` out with it. The Utility library import (`libraryImport`) reads skill text, not a persisted format |
| C3 | `katex` 237 + `postcss-selector-parser` 60 (+ CSS imports) in `parser.svelte.ts:27,28,32` (chunk `database.svelte`) | 297 | 297 | First chat message render (`parser.svelte.ts` is imported by 20 modules of the eager graph: `Chat`, `AlertComp`, `characterCards`, `scripts`, `translator`, ...) | No (Home does not render markdown; `AlertComp` may, for alerts) | Not a drop-in. The parse path calls both packages synchronously; an async load changes the render path (Tier 2, the G1 of #1732). `katex.min.css` and a hljs theme are side-effect CSS imports in the same file and would load late (flash). No persisted contract, no I-1..I-9 invariant |
| C4 | `WelcomeRisu` (first-run) 164: `welcomeFlow` 143, `settingsRestore` 138, `backupRouter` 104, `backuplocal` 99 | 164 | 164 | `!didFirstSetup` branch (`App.svelte:298-299`); only on the first launch of an install | No | Yes with care. The branch is a full-screen replacement, not an overlay, so a failed chunk on first launch must offer a retry (I-4), or the user is stuck on a blank screen. I-6: the import moves the restore/backup code's load time only, formats untouched; Gate 2 must see the `.bin`/`.rtb` tests unchanged |
| C5 | `wasmoon` 106 (+ `glue.wasm?url`) in `scriptings.ts:4-5` (chunk `database.svelte`) | 105 | 105 | First Lua trigger or script run: `ensureLuaFactory()` -> `makeLuaFactory()` (`scriptings.ts:1506-1545`), already async and cached | No | Yes. `LuaEngine` is used only as a type; `new LuaFactory(luaWasmUrl)` moves behind `await import("wasmoon")`. First Lua run pays one local chunk load. Tests that `vi.mock('wasmoon')` need the mock to cover dynamic import. No persisted contract |
| C6 | `ShellSidebar` 46 (+ shared panel code once C1 is cut) | 46 | 225 | First chat open in shell mode (`shellMode`, `shellEligible()`: `selectedCharID >= 0`, `Sidebar.svelte:545`) | No | Yes, but it sits on the open-chat path: the first chat open waits for one chunk. Together C1+C6 move 347 KB. I-4 failure path required |
| C7 | Send pipeline: `process/index.svelte.ts` 113, `hypav3` 21, `triggers`, `cbs` (7 importers) | 113 | 115 | First send, regenerate or preview (`composerActions`, `multisend`, `previewRunner`, `command`, `flipBlocker`, `devToolActions`, v3 plugin host) | No | Probably, but hot path with 7 edges; touches no stored format. HypaV3/ChroMemory lifecycle code lives in this subtree: Tier 2, name I-8 (store release/persist order) as untouched, review by `opus-reviewer` if any release code moves |
| C8 | `request.ts` 118 + providers `openAI/requests` 34, `anthropic` 29, `google` 16, `@huggingface/jinja` 24, aws signer, `ollama`, `@noble/hashes` | 118 | 259 | First send or first model call (11 importers: translator, supaMemory, hypav2/3, utilityConversation, stableDiff, ...) | No | Yes after C7 (otherwise 11 edges). No persisted contract. |
| C9 | `markdown-it` 49, `entities` 32, `linkify-it` 9, `mdurl`, `uc.micro`, `highlight.js` (AlertComp also imports it) in `parser.svelte.ts:3,24` | 100 | 100 | First message render (same as C3) | No | Same as C3: synchronous render path, ship with C3 as one ticket. `highlight.js` stays eager unless `AlertComp` stops importing it |
| C10 | `sortablejs` 69 (3 importers: `SideChatList`, `RegexList`, `LoreBookList`) | 68 | 68 | First list drag-sort in the chat sidebar, regex list or lorebook list | No | Yes, mostly low. Three call sites in the eager graph (TriggerV1List and PersonaSettings also import it but sit outside the eager closure), each a drag-handler setup; I-4 not needed for a drag feature that can fail soft. Pays off only with C1/C6 (the importers sit in cut subtrees); alone it is a 3-edge change |
| C11 | `web-streams-polyfill` 58 in `polyfill.ts:1` (chunk `index`/`database.svelte`) | 57 | 57 | Only if the engine lacks `ReadableStream`, `WritableStream` or `TransformStream`; the three assignments use `??`, so the ponyfill is dead weight where the engine has them | No | Needs a maintainer ruling first: the supported floor is Chrome/Edge 111, Safari 16.4, Firefox 111 (`vite.config.ts:50`, `corejsTargeted.ts` header, D9/#1635); INFERENCE that all three have native streams there (not source-checked, no network). `polyfill.ts` is the first import of `main.ts` and sets `Buffer` and `safeStructuredClone`: keep the module and its order, change only the three stream lines (feature-detected `await import`, or removal after the ruling). No persisted contract; touches boot import order, so check I-4/I-7 untouched and that the 6 importers still evaluate after it |
| C12 | `sourcemap.ts` 25 + `source-map` 24 in `AlertComp.svelte:41` | 25 | 25 | An error alert with a stack trace: `await translateStackTrace(...)` at `AlertComp.svelte:432` | No | Yes, and nearly free: the call site is already `await`. Keep `AlertComp` itself eager (see Not recommended) |
| C13 | `yaml` 94 alone | 94 | 0 | (falls with C2; its only eager consumers are `skills/registry`, `libraryRecord`, `libraryImport`, all Utility) | No | n/a, covered by C2 |
| C14 | `nodeKey.ts` 32 + `@noble/curves` 31 (importers `util.ts`, `nodeStorage`, `nodeAssetToken`) | 32 | 32 | Node-server host only (signed asset tokens); never on Tauri or Android | No on Tauri/Android | Security-adjacent (asset token signing is a security boundary): Tier 2 with `opus-reviewer`, small payoff. Not recommended now |
| C15 | `ChatShell` 52 (`ChatScreen.svelte:8`) | 52 | 52 | First chat open when `shellEligible()` | No | Same open-chat-path latency as C6; Tier 1 |
| C16 | v3 plugin host `apiV3/v3.svelte.ts` 42 | 42 | 44 | A V3 plugin is installed/enabled | No | Out of scope: plugin load order was ruled keep (#826), V3 iframe cost is #1583 |
| C17 | `core-js` targeted modules 94 (`corejsTargeted.ts`) | 93 | 93 | Engines below the supported floor | No | Already the targeted list (D9, #1635); more only by raising the engine floor (maintainer) |
| C18 | Studio history graph: `fieldRegistry` 70, `historyModel` 39, `presetTarget` 27, `objectListOps` 18, ... (chunk `historyModel` 126 KB, `registry`, `presetTarget`) | 235 | 240 | Opening Studio, or the first edit that records a history entry | No | **No, not as a dynamic import.** 37 static edges from outside reach the Studio modules: `assetOwnerKeys` is imported by `globalApi`, `characterCards`, `assetList`, `modules`, `moduleStubWrite`, `retainedCarry`, `interchangeability`, `moduleUse`, `moduleDuplicates` (asset lifecycle, a critical contract), `studioOpen` by `hotkey`, `uiSound`, `lastCharacterRestore`, `HomeTasks`, `HomeDrawer`, `homeStudio`; `ownerPhase` by `characterMetaLog`. The way out is extracting tiny leaf modules (`assetOwnerKeys`, a flag-only `studioOpen`), a refactor, not a lazy chunk (App.svelte comment at the `Studio` loader names the same static dependency through the Studio Back module) |

Cumulative: C1-C18 together = 2,325 KB modeled (42% of the 5,689,308 B = 5,556 KB modeled eager baseline, about 2.7-3.2 MB real min). Sets used below: R1 = C1, C2, C4, C5, C6, C11, C12: 1,019 KB modeled (18.3%); R2 = R1 + C3 + C9: 1,417 KB (25.5%); R3 = R2 + C7 + C8 + C10 + C15: 1,913 KB (34.4%). Real min is the modeled KB times 1.16-1.39 (section "Model check").

### Package view (minified KB attributed in the eager graph, source maps)

| Package | KB | First use | Movable by |
|---|---:|---|---|
| katex | 237 | chat message with math | C3 |
| wasmoon | 106 | first Lua run | C5 |
| yaml | 94 | skills / Utility library | C2 |
| core-js | 94 | engines below the floor | C17 (maintainer) |
| sortablejs | 69 | drag-sorting a list | C10 |
| svelte runtime | 67 | everything | no |
| postcss-selector-parser | 60 (+ cssesc, util-deprecate) | message CSS scoping | C3 |
| web-streams-polyfill | 58 | engines lacking streams | C11 (ruling) |
| markdown-it | 49 (+ entities 32, linkify-it 9, mdurl, uc.micro) | message render | C9 |
| @risuai/ccardlib | 47 | lorebook/character-card parsing; importers include `lorebook.svelte.ts` and the ChroMemory lore index | not cut: its importers span chat-time and boot code; unmeasured |
| @noble/curves | 31 | Node-host token signing | C14 |
| dompurify | 29 | sanitising markup (parser, v3 plugin host, `hubHtml`, `PluginDefinedIcon`) | no, shared with Home-adjacent surfaces |
| localforage | 28 | 12 importers | no, boot path |
| @lucide/svelte, msgpackr, fflate, buffer | 26, 26, 26, 24 | icons; store codec; compression; polyfill | no (Home/boot or codec) |
| @huggingface/jinja | 24 | chat template rendering | C8 |
| source-map | 24 | stack-trace mapping in error alerts | C12 |
| @tauri-apps/api, highlight.js, @popperjs/core, lodash, tippy.js | 21, 20, 19, 19, 15 | host bridge; code blocks; popovers; utilities | no |

## 3. Ranking and proposed follow-up tickets (none filed)

Rank = modeled bytes saved, discounted by risk (lower tier and fewer touched paths first). Gz figures use the 0.35-0.42 band; real min the 1.16-1.39 band.

| Rank | Proposed ticket | Cuts | Modeled KB | About gz KB | Tier | Why this position |
|---:|---|---|---:|---:|---|---|
| 1 | Lazy Utility screen | C2 (+ C13) | 317 | 110-135 | 1 | Largest low-risk item; one edge; existing `lazySurface` pattern; opened only from three menu entries; yaml leaves with it |
| 2 | Lazy Sidebar panels | C1 + C6 (+ C10 if sortablejs call sites are simple) | 347-415 | 120-175 | 1 (2 if the open-chat path is judged hot) | Panels never render at Home; C6 adds one chunk load to the first chat open; `settingsOrigin` (409 KB min) dissolves; I-4 failure path |
| 3 | Lazy first-run Welcome flow | C4 | 164 | 57-69 | 1 | One edge; first launch only; the restore code leaves with it; needs a retry on a failed chunk (blank-screen risk) and the `.bin`/`.rtb` tests unchanged (I-6) |
| 4 | Lazy Lua engine | C5 | 105 | 37-44 | 1 | One edge, already async API; first Lua run pays one chunk |
| 5 | Chat renderer stack | C3 + C9 | 397 | 139-167 | 2 | Biggest third-party group, but the sync parse path becomes async and side-effect CSS loads late: designer plan, Gate 1; this is #1732's G1 |
| 6 | Send pipeline and provider requests | C7 + C8 (+ C15) | 374-426 | 131-179 | 2 | Large and on the send path (not Home); many edges; first send pays a chunk load; check I-8 if any memory release code moves |
| 7 | Stream ponyfill | C11 | 57 | 20-24 | 1 + a ruling | Needs the engine-floor ruling first; trivial after it |
| 8 | Error-stack mapper | C12 | 25 | 9-10 | 0-1 | Call site already async; tiny but nearly free |
| 9 | Studio entry leaf modules | C18 | 240 | 84-100 | 2, Opus | Not a dynamic import; touches the asset-lifecycle critical contract through `assetOwnerKeys` importers |
| - | Not now | C14, C16, C17 | 32, 44, 93 | | | Security-adjacent, out of scope, maintainer-gated |

Suggested order: tickets 1, 3 and 4 are independent single-edge changes; with the QuickSettings edge of ticket 2 (C1) they are exactly the measured experiment (C2, C4, C5, C1: -15.1% min, -14.5% gz). Ticket 2 completes with C6; 5 and 6 only after a decision to touch the chat paths. Tickets 1-4 plus 7-8 are set R1.

## 4. What did not move, and why

- `AlertComp` (63 KB, plus `sourcemap`, `highlight.js` and `parser.svelte.ts` as importers): `App.svelte` renders it for every alert, and the load-failure path of every lazy chunk calls `alertError`. A lazy `AlertComp` would have to report its own load failure. Keep eager; C12 takes only its stack mapper.
- Home itself (`HomeShell`, `HomeLibrary`/`GridCatalog` 90 KB, `HomeTopBar`, `SeasonalBrand` + `seasonal/host` 54 KB, `bootstrap` 109 KB, `bootDispatch` 84 KB, `fastForward` 51 KB, `saveLoop`, `store2/*`, `themePack` surface gate, `ToastHost`, `TaskHost`): Home needs them.
- `en.ts` and the `lang` chunk: see section 1.
- `globalApi.svelte.ts` 60 KB (93 importers), `database.svelte.ts` 30 KB, `characterCards` 55 KB (16 importers), `modellist` 53 KB (22 importers): hubs whose many static edges make a cut either impossible or a chat-path change; not candidates.
- `settingRegistry`/`SettingRenderer`/`customComponents` 101-84 KB: fall with C1 where their only reachable importers are in the Sidebar subtree; not a separate cut.

## 5. Limits

- Desktop analysis only; no device, no CPU profile. Bytes are exact (MEASURED) for the chunks; the ms payoff is INFERENCE from #1732's native share and from proportional scaling.
- The module graph is a regex reader, not the bundler's: it reproduces 99.98% of mapped source bytes, but cuts that depend on conditional imports (`import.meta.env` branches), side-effect-only imports or tree-shaking are modeled as full edges. Statically eliminated code (a `false` branch) would make the real drop smaller; the experiment (4 cuts) shows no such loss.
- Modeled KB excludes the 14% unmapped glue; the real/modeled factor was measured once (1.39, n=1) and bounded at 1.16 (6,672,798 B real over 5,734,884 B mapped) by the whole-graph share.
- CSS is not in the table (the JS closure only): `katex.min.css`, a highlight.js theme and other side-effect styles move with C3/C9 and their loading order matters.
- "Home needs it" is the static template condition (`App.svelte`, `Sidebar.svelte`, `DefaultChatScreen.svelte`), not a runtime trace of a Home mount; a hidden subscriber could still pull a module at runtime (the lazy chunk then loads at that moment, no behaviour loss, only a later load).
- A lazy chunk adds a request. On the Tauri and Android hosts it is a local asset; on the Node-hosted web build it is an HTTP fetch, and offline it can fail (I-4).
- The experiment worktree and the build outputs sit under `%TEMP%` and the worktrees `1744` and `1744-x`; only this document and the stage handoff are in the PR.

## 6. Reframing after the #1745 device trace (supersedes the payoff estimate in section 1)

`Agents/Findings-2026-12-11-1745-entry-trace.md` (merged as #1752, Note 9, `Tracing.start` before the first module parse, n=5 fine, n=3 coarse, n=3 reload) was read after the byte ranking was built. It changes what the ranking is for:

- MEASURED there: the 314-381 ms entry task is main-thread `v8.evaluateModule` of the entry module. The eager graph's own parse runs on worker threads (0.7-1.06 s of thread CPU, 264-271 modules, ending at 1.9-3.2 s of page time); the main thread only finalises each streamed module (11-25 ms in total, before the task). So the #1732 inference that graph bytes drive the task is refuted, and the "bytes are the lever" premise of this ticket does not hold for the 300-330 ms task. The ms payoff estimate in section 1 (25-85 ms) must not be used.
- What the byte ranking still buys (INFERENCE, none of it measured here): fewer bytes to fetch and verify at install and on the Node-hosted web build, less worker-thread parse CPU and less heap and bytecode memory for code Home never runs, and fewer modulepreload requests (278 to 255 chunks in the experiment). Code moved behind `import()` also leaves the lazy-compile and top-level paths of any module that only existed for it, but that effect on the entry task is not shown. Rank these tickets as hygiene and memory/network work, not as the cold-start fix.
- What the trace points to instead (from #1745, INFERENCE where marked): inside the task about half the time is parse plus compile of functions that run for the first time (1,666 pre-parses and 1,255 full parses in every cold start, 47 and 1 in a warm renderer), the rest is top-level JS, GC and untraced native work (bracket 40-60% parse+compile, remaining about 120-197 ms). Two levers fit that measurement, neither sized: (a) a persisted V8 code cache for the entry chunks, so the first-call functions do not re-parse and re-compile each cold start (`v8.produceModuleCache` already runs 280 times per start; whether a custom-scheme Tauri/Android WebView can persist and reuse it is a platform question nobody has looked at); (b) running less at top level and at first call in the entry graph, which is a per-module attribution job. The #1732 line-level self times (largest module 18 ms at 4x, App.svelte, svelte runtime, msgpackr, dompurify, linkify-it) show no single module to fix, so (b) needs the call count by module from the 1,255 full-parse list, not a byte list.
- Proposed follow-ups in addition to section 3 (none filed): **G4** size a persisted V8 code cache for the entry chunks on Android WebView and WebView2 (measurement plus platform research, Tier 1 scout; this is the lever that matches the measured cost); **G5** attribute the 1,255 first-call full parses and 1,666 pre-parses to source modules (the trace holds the function names and URLs) and list what the entry graph calls at top level that Home does not need.

## Appendix A: all 278 eager chunks (production build of `7e0535e23`)

"Movable share" = share of the chunk's mapped bytes belonging to a candidate (C1-C18, applied cumulatively in that order, so a source is credited to the first cut that frees it); it is not a promise that the chunk disappears, because a chunk is a bundler grouping of modules. Names omit the content hash. Largest sources show the two biggest source files or packages with KB.

| Chunk | Min KB | Gz KB | Movable share (candidate id) | Largest sources |
|---|---:|---:|---|---|
| database.svelte | 2235.9 | 687.3 | 47% (C3 14%, C8 11%, C7 5%) | katex 237; wasmoon 106 |
| index | 1160.5 | 337.3 | 42% (C6 11%, C17 11%, C2 11%) | core-js 94; lib/SideBars/CharConfigPanel.svelte 45 |
| lang | 449.7 | 133.3 | none (Home/boot or shared) | lang/en.ts 422; lodash 12 |
| settingsOrigin | 408.5 | 84.1 | 97% (C6 43%, C1 41%, C10 12%) | lib/SideBars/Scripts/TriggerV2List.svelte 98; lib/Setting/Pages/OtherBotSettings.svelte 42 |
| historyModel | 125.6 | 23.7 | 100% (C18 100%) | ts/studio/history/fieldRegistry.ts 70; ts/studio/history/historyModel.ts 39 |
| browser | 94.7 | 29.1 | 100% (C2 100%) | yaml 94 |
| backuplocal | 90.9 | 29.9 | 99% (C4 99%) | ts/drive/backuplocal.ts 48; ts/drive/exportInline.ts 8 |
| registry | 85.7 | 26.5 | 100% (C2 100%) | ts/skills/frontmatter.ts 1; ts/skills/registry.ts 1 |
| activePack.svelte | 77.6 | 26.3 | none (Home/boot or shared) | ts/themePack/shapeMode.ts 8; ts/themePack/intake.ts 7 |
| measureExportHold | 69.4 | 22.7 | none (Home/boot or shared) | ts/storage/store2/codec/split.ts 24; ts/storage/store2/codec/scoped.ts 14 |
| SettingRenderer | 63.4 | 20.5 | 0% (C18 0%) | svelte-awesome-color-picker 10; colord 6 |
| Chat | 45.6 | 12.9 | none (Home/boot or shared) | lib/ChatScreens/Chat.svelte 27; ts/gui/longtouch.ts 2 |
| saveLoop | 42.9 | 14.4 | none (Home/boot or shared) | ts/storage/store2/saveLoop.ts 25; ts/storage/store2/saveEncoder.ts 7 |
| PartialEditController | 40.0 | 13.8 | none (Home/boot or shared) | lib/ChatScreens/PartialEditController.svelte 10; ts/parser/partialEdit.ts 7 |
| utilityConversation.svelte | 37.9 | 13.3 | 100% (C2 100%) | ts/process/utility/utilityConversation.svelte.ts 22; ts/process/utility/conversations/conversationUsage.ts 3 |
| presetTarget | 37.8 | 10.7 | 100% (C18 100%) | ts/studio/edit/presetFields.ts 18; ts/studio/edit/presetTarget.ts 8 |
| sortable.esm | 36.5 | 12.6 | 100% (C10 98%, C6 2%) | sortablejs 36; ts/windowing/rowReorder.ts 1 |
| pngChunk | 36.4 | 12.2 | none (Home/boot or shared) | buffer 24; ts/pngChunk.ts 6 |
| maintenance | 36.2 | 11.3 | none (Home/boot or shared) | ts/storage/store2/maintenance.ts 7; ts/storage/store2/sweep/keepSet.ts 6 |
| tooltip | 34.7 | 12.0 | none (Home/boot or shared) | @popperjs/core 19; tippy.js 15 |
| client | 34.6 | 13.8 | none (Home/boot or shared) | svelte 33; clsx 0 |
| importTree | 30.5 | 10.6 | 28% (C4 28%) | ts/storage/store2/legacy/convert.ts 7; ts/storage/store2/legacy/importTree.ts 5 |
| shared | 30.5 | 11.8 | none (Home/boot or shared) | svelte 29 |
| uiSound | 29.5 | 15.9 | none (Home/boot or shared) | etc/uisfx/scifi/info.mp3 5; etc/uisfx/studio/info.mp3 5 |
| utils | 29.0 | 7.5 | none (Home/boot or shared) | ts/setting/advancedSettingsData.ts 9; ts/setting/displaySettingsData.svelte.ts 9 |
| sideStoreConfig | 28.8 | 8.9 | none (Home/boot or shared) | localforage 28; ts/drive/rtb/sideStoreConfig.ts 1 |
| mcpOAuthStore | 28.4 | 10.0 | 100% (C2 100%) | ts/process/mcp/library/mcpServerModel.svelte.ts 8; ts/process/mcp/library/mcpOAuthFlow.ts 6 |
| storeRestore | 27.8 | 9.7 | 66% (C4 66%) | ts/drive/nativeExport.ts 9; ts/drive/storeRestore.ts 5 |
| OptionInput | 27.1 | 10.7 | none (Home/boot or shared) | lib/UI/GUI/TextAreaInput.svelte 6; ts/hotkey.ts 5 |
| browser | 26.4 | 10.6 | none (Home/boot or shared) | fflate 26 |
| streamTextHold | 25.7 | 10.0 | 2% (C6 2%) | lib/ChatScreens/SlashSuggest.svelte 5; ts/process/files/multisend.ts 4 |
| format | 24.7 | 7.9 | none (Home/boot or shared) | ts/storage/store2/format/schema.ts 17; ts/storage/store2/format/refsOf.ts 3 |
| folderUndo | 24.4 | 8.4 | none (Home/boot or shared) | ts/process/mcp/folder/folderUndo.ts 15; ts/process/mcp/folder/folderUndoPlan.ts 7 |
| shadow | 23.6 | 9.2 | none (Home/boot or shared) | ts/process/memory/chroMemory/shadow.ts 10; ts/process/memory/chroMemory/dense.ts 4 |
| objectListOps | 21.9 | 6.4 | 100% (C18 100%) | ts/studio/history/objectListOps.ts 18; ts/studio/history/objectLists.ts 2 |
| storeImport | 21.3 | 7.5 | 93% (C4 93%) | ts/drive/storeImport.ts 14; ts/drive/describeOmitted.ts 1 |
| pass | 21.1 | 6.7 | none (Home/boot or shared) | ts/storage/store2/gc/pass.ts 6; ts/storage/store2/backend/tauri.ts 5 |
| keyRules | 20.8 | 7.4 | none (Home/boot or shared) | ts/storage/tauriByteTransport.ts 9; @tauri-apps/plugin-fs 3 |
| nodeHttpStore | 20.4 | 6.7 | none (Home/boot or shared) | ts/storage/store/nodeHttpStore.ts 20 |
| idb | 20.3 | 5.4 | none (Home/boot or shared) | ts/secretFields.ts 8; ts/storage/presetKeep/core.ts 4 |
| vectorPersist | 19.2 | 7.4 | none (Home/boot or shared) | ts/process/memory/chroMemory/vectorPersist.ts 10; ts/chatDraftsModel.ts 2 |
| studioScreen.svelte | 18.8 | 6.8 | 100% (C18 100%) | ts/studio/studioScreen.svelte.ts 6; ts/studio/longText/highlightSpans.ts 3 |
| commit | 18.7 | 5.9 | none (Home/boot or shared) | ts/storage/store2/commit.ts 17; ts/storage/store2/unitUploader.ts 2 |
| workspaceConfig | 18.4 | 5.9 | 100% (C2 100%) | ts/process/utility/workspace/workspaceConfig.ts 16; ts/process/utility/library/libraryRecord.ts 1 |
| CustomModelsSettings | 18.4 | 5.1 | none (Home/boot or shared) | lib/Setting/Pages/Advanced/CustomModelsSettings.svelte 2; lib/Setting/Pages/Advanced/CustomModelFields.svelte 2 |
| toolAudit | 18.0 | 6.5 | 97% (C8 97%) | ts/process/mcp/toolAudit.ts 8; ts/process/mcp/toolCapability.ts 5 |
| ConnectionsLink | 18.0 | 6.4 | none (Home/boot or shared) | lib/UI/GUI/KeyListInput.svelte 4; lib/SettingsShell/connections/ConnectionCard.svelte 2 |
| messageActions.svelte | 16.4 | 6.7 | none (Home/boot or shared) | ts/chatCard.ts 11; ts/process/messageActions.svelte.ts 4 |
| firstLife | 16.3 | 5.7 | none (Home/boot or shared) | ts/storage/store2/recoveryPick.ts 9; ts/storage/store2/firstLife.ts 4 |
| bootText | 14.4 | 4.2 | none (Home/boot or shared) | ts/storage/store2/ui/bootText.ts 14 |
| zip64Reader | 13.6 | 4.8 | none (Home/boot or shared) | ts/drive/rtb/zip64Reader.ts 12; ts/drive/rtb/rangeSource.ts 1 |
| assetBatchPipeline | 13.5 | 4.5 | none (Home/boot or shared) | ts/drive/assetBatchPipeline.ts 8; ts/storage/tauriAssetBatch.ts 4 |
| windowHost.svelte | 13.5 | 5.2 | none (Home/boot or shared) | ts/windowing/windowHost.svelte.ts 5; lib/Others/charListOrder.ts 3 |
| workspaceclient | 13.0 | 5.2 | 100% (C2 100%) | ts/process/mcp/workspaceclient.ts 9; ts/process/utility/library/runSkills.ts 1 |
| PresetLockSwitch | 12.9 | 4.9 | 100% (C1 100%) | lib/UI/ModelGrid.svelte 4; ts/process/templates/templateCheck.ts 1 |
| SegmentedControl | 12.5 | 4.8 | none (Home/boot or shared) | lib/UI/ModelList.svelte 3; lib/UI/GUI/SliderInput.svelte 2 |
| nativeImport | 12.3 | 4.5 | none (Home/boot or shared) | ts/drive/nativeImport.ts 10; ts/drive/nativeListingCheck.ts 1 |
| hitMarks | 12.2 | 4.5 | 74% (C15 74%) | ts/chatShell/hitMarks.ts 5; ts/chatShell/readerIntent.ts 4 |
| folderclient | 12.1 | 5.0 | 100% (C2 100%) | ts/process/mcp/folderclient.ts 9 |
| RealmPopUp | 12.0 | 4.3 | none (Home/boot or shared) | lib/UI/Realm/RealmPopUp.svelte 4; @lucide/svelte 1 |
| assetSetters | 11.4 | 3.7 | 100% (C18 100%) | ts/studio/edit/assetSetters.ts 9; ts/studio/assets/referenceRewrite.ts 2 |
| backupRouter | 10.9 | 4.0 | 100% (C4 100%) | ts/drive/backupRouter.ts 5 |
| runServerTools | 10.5 | 4.3 | 100% (C2 100%) | ts/process/utility/runServerTools.ts 7 |
| composerActions.svelte | 10.5 | 4.0 | none (Home/boot or shared) | ts/process/composerActions.svelte.ts 9; ts/process/sendCharacterMessage.ts 1 |
| leafFallback | 10.4 | 3.9 | none (Home/boot or shared) | ts/drive/rtb/zip64Writer.ts 5; ts/drive/rtb/zip64Format.ts 3 |
| Toggles | 10.2 | 3.9 | none (Home/boot or shared) | lib/SideBars/Toggles.svelte 4; lib/SideBars/CustomSidebar.svelte 1 |
| chatListModel | 9.8 | 3.6 | none (Home/boot or shared) | ts/process/coldstorageData.ts 5; ts/chatShell/chatListModel.ts 3 |
| toastHost.svelte | 9.4 | 3.4 | none (Home/boot or shared) | ts/toast/toastHost.svelte.ts 9 |
| mcpServerRecord | 8.9 | 3.5 | none (Home/boot or shared) | ts/process/mcp/library/mcpServerRecord.ts 9 |
| tauriStore2Batch | 8.6 | 3.5 | none (Home/boot or shared) | ts/storage/tauriStore2Batch.ts 3; ts/storage/store2/format/keys.ts 3 |
| ownerPhase | 8.4 | 2.2 | 100% (C18 100%) | ts/studio/history/sessionKinds.ts 6; ts/studio/history/ownerPhase.ts 2 |
| replyNotifications.svelte | 8.1 | 2.8 | none (Home/boot or shared) | ts/android/hostBridge.ts 6; ts/android/replyNotifications.svelte.ts 2 |
| calendar | 7.9 | 2.8 | none (Home/boot or shared) | ts/seasonal/calendar.ts 4; ts/seasonal/lunarTable.ts 4 |
| customCommands | 7.9 | 2.7 | none (Home/boot or shared) | ts/process/customCommands.ts 4; ts/process/commandRegistry.ts 4 |
| peerUi | 7.7 | 2.8 | none (Home/boot or shared) | ts/storage/store2/ui/peerUi.ts 7 |
| chatFormatSettingsData | 7.4 | 1.7 | none (Home/boot or shared) | ts/setting/botSettingsParamsData.ts 7; ts/setting/chatFormatSettingsData.ts 1 |
| tauriFilesStore | 7.0 | 2.9 | none (Home/boot or shared) | ts/storage/store/tauriFilesStore.ts 3; ts/storage/tauriGateTransport.ts 2 |
| sha2 | 6.9 | 3.2 | 100% (C8 100%) | @noble/hashes 7 |
| PatternWarning | 6.9 | 2.7 | none (Home/boot or shared) | lib/Nexus/pattern/PatternWarning.svelte 3; lib/Nexus/pattern/patternWarning.ts 1 |
| persona | 6.7 | 2.6 | 54% (C4 54%) | ts/personaList.ts 3; ts/persona.ts 3 |
| workspaceZip | 6.5 | 2.7 | 100% (C2 100%) | ts/process/utility/workspace/workspaceZip.ts 6 |
| boot | 6.4 | 2.2 | none (Home/boot or shared) | ts/storage/store2/boot.ts 4; ts/storage/store2/fence.ts 2 |
| scriptApprovals | 6.2 | 2.7 | 100% (C2 100%) | ts/process/mcp/scriptApprovals.ts 4 |
| ShellSheet | 6.0 | 2.8 | 100% (C6 100%) | lib/ChatShell/ShellSheet.svelte 4; ts/chatShell/sheetDrag.ts 1 |
| dbWriteHook | 5.8 | 2.4 | none (Home/boot or shared) | ts/storage/dbWriteHook.ts 5; ts/storage/dbWriteVisit.ts 0 |
| folderCodec | 5.5 | 1.9 | 100% (C18 100%) | ts/studio/assets/folderCodec.ts 5 |
| scriptRecords | 5.5 | 2.0 | 100% (C2 100%) | ts/process/utility/workspace/scriptRecords.ts 5 |
| separateParamBlocks | 5.3 | 1.6 | none (Home/boot or shared) | ts/setting/separateParamBlocks.ts 5 |
| workspaceModel.svelte | 5.1 | 2.0 | 100% (C2 100%) | ts/process/utility/workspace/workspaceModel.svelte.ts 4 |
| importSource | 4.9 | 2.0 | none (Home/boot or shared) | ts/importSource.ts 5 |
| ownerModel | 4.9 | 2.0 | 100% (C18 100%) | ts/studio/ownerModel.ts 5 |
| hybridEntry | 4.7 | 2.2 | none (Home/boot or shared) | ts/chatScreenshot.ts 1; lib/Utility/hybridEntry.ts 0 |
| usageView | 4.5 | 1.9 | 100% (C2 100%) | ts/usage/usageView.ts 3; ts/usage/usageCost.ts 1 |
| plan | 4.4 | 1.9 | none (Home/boot or shared) | ts/storage/store2/oldData/plan.ts 3; ts/storage/store2/lists/legacyList.ts 1 |
| folderBackend | 4.4 | 1.8 | none (Home/boot or shared) | ts/process/mcp/folder/folderBackend.ts 4 |
| inlayBackupExport | 4.3 | 1.8 | 100% (C4 100%) | ts/drive/inlayBackupExport.ts 4 |
| owner | 4.1 | 1.6 | none (Home/boot or shared) | ts/storage/store2/commitKey.ts 2; ts/storage/store2/backend/errors.ts 1 |
| homeEmptyActions | 3.8 | 1.6 | none (Home/boot or shared) | lib/UI/Home/homeEmptyActions.ts 1 |
| tree | 3.7 | 1.5 | none (Home/boot or shared) | ts/storage/store2/tree.ts 3 |
| messageEditorController.svelte | 3.7 | 1.5 | none (Home/boot or shared) | ts/process/messageEditorController.svelte.ts 3 |
| modulePutBack | 3.6 | 1.6 | none (Home/boot or shared) | ts/process/memory/modulePutBack.ts 3 |
| privateNetworkConsent | 3.6 | 1.8 | none (Home/boot or shared) | ts/network/privateNetworkConsent.ts 1 |
| inChatSearch | 3.5 | 1.9 | 100% (C15 100%) | ts/chatShell/inChatSearch.ts 3 |
| connections | 3.5 | 1.5 | none (Home/boot or shared) | ts/connections/connections.ts 3 |
| studioBack.svelte | 3.5 | 1.5 | 100% (C18 100%) | ts/studio/studioBack.svelte.ts 1; ts/studio/edit/riskyConfirm.svelte.ts 1 |
| faults | 3.4 | 1.3 | none (Home/boot or shared) | ts/storage/store2/legacy/faults.ts 3 |
| triggerEffectDisplay | 3.4 | 1.3 | 100% (C6 100%) | ts/triggerEffectDisplay.ts 3 |
| moduleLoader | 3.1 | 1.5 | none (Home/boot or shared) | ts/process/moduleLoader.ts 3 |
| backupContainer | 3.1 | 1.2 | none (Home/boot or shared) | ts/drive/backupContainer.ts 3 |
| studioSearch | 3.0 | 1.4 | 100% (C18 100%) | ts/studio/studioSearch.ts 3 |
| characterPutBack | 3.0 | 1.4 | none (Home/boot or shared) | ts/process/memory/characterPutBack.ts 2; ts/process/memory/keepSet.ts 0 |
| findSession | 2.8 | 1.4 | 100% (C15 100%) | ts/chatShell/findSession.ts 3 |
| patternFocus | 2.8 | 1.3 | none (Home/boot or shared) | lib/Nexus/pattern/patternFocus.ts 2; lib/Nexus/pattern/modalLayers.svelte.ts 0 |
| stdioSpec | 2.8 | 1.1 | 100% (C8 100%) | ts/process/mcp/stdioSpec.ts 3 |
| assetHash | 2.7 | 1.5 | none (Home/boot or shared) | ts/assetHash.ts 3 |
| modules | 2.7 | 1.2 | none (Home/boot or shared) | ts/storage/store2/codec/modules.ts 2; ts/storage/store2/codec/pluginStorage.ts 0 |
| irisDialogue | 2.7 | 1.2 | 100% (C4 100%) | ts/iris/irisDialogue.ts 2 |
| hotkeyChord | 2.6 | 1.1 | none (Home/boot or shared) | ts/hotkeyChord.ts 2 |
| MultiLangDisplay | 2.5 | 1.2 | none (Home/boot or shared) | lib/UI/GUI/MultiLangDisplay.svelte 1 |
| jumpTarget | 2.5 | 1.2 | 100% (C15 100%) | ts/chatShell/jumpTarget.ts 2 |
| WindowedSegment | 2.5 | 1.2 | none (Home/boot or shared) | lib/UI/Windowed/WindowedSegment.svelte 2 |
| chatCardImage | 2.4 | 1.2 | none (Home/boot or shared) | ts/chatCardImage.ts 2; ts/chatCardReadGate.ts 0 |
| mcpServerRows | 2.3 | 1.1 | 100% (C2 100%) | lib/Utility/mcpServerRows.ts 2 |
| loreStatus | 2.3 | 1.0 | 100% (C6 100%) | ts/process/memory/chroMemory/loreStatus.ts 2 |
| itemText | 2.3 | 1.0 | 100% (C18 100%) | ts/studio/itemText.ts 2 |
| ServiceConnectionRow | 2.3 | 1.0 | none (Home/boot or shared) | lib/SettingsShell/connections/ServiceConnectionRow.svelte 1 |
| PatternDialog | 2.2 | 1.2 | none (Home/boot or shared) | lib/Nexus/pattern/PatternDialog.svelte 1 |
| presetBundle | 2.1 | 1.0 | none (Home/boot or shared) | ts/storage/presetBundle.ts 2 |
| settingsPages | 2.1 | 0.7 | none (Home/boot or shared) | ts/settingsShell/settingsPages.ts 2 |
| busyActions | 2.1 | 1.1 | none (Home/boot or shared) | ts/process/memory/busyActions.ts 2 |
| TextInput | 2.1 | 1.1 | none (Home/boot or shared) | lib/UI/GUI/TextInput.svelte 1 |
| scriptHost | 2.1 | 1.0 | none (Home/boot or shared) | ts/process/mcp/script/scriptHost.ts 2 |
| characterMetaThumb | 2.0 | 1.0 | none (Home/boot or shared) | ts/characterMetaThumb.ts 2; ts/characterMetaNotice.ts 0 |
| normalize | 2.0 | 1.0 | none (Home/boot or shared) | ts/storage/store2/codec/normalize.ts 2 |
| moduleListOps | 2.0 | 0.9 | 100% (C1 100%) | ts/process/moduleListOps.ts 2 |
| core | 2.0 | 0.9 | none (Home/boot or shared) | @tauri-apps/api 2 |
| packSafeMode.svelte | 2.0 | 1.0 | none (Home/boot or shared) | ts/themePack/packSafeMode.svelte.ts 1 |
| Help | 1.9 | 1.0 | none (Home/boot or shared) | @lucide/svelte 0; lib/Others/Help.svelte 0 |
| assetPieces | 1.9 | 0.8 | 100% (C4 100%) | ts/drive/assetPieces.ts 2 |
| scrubber | 1.9 | 0.9 | 100% (C15 100%) | ts/chatShell/scrubber.ts 2 |
| workspaceFiles | 1.9 | 0.9 | 100% (C2 100%) | lib/Utility/workspaceFiles.ts 2 |
| platform | 1.9 | 0.9 | none (Home/boot or shared) | ts/platform.ts 2 |
| binReader | 1.8 | 0.9 | 100% (C4 100%) | ts/storage/store2/legacy/binReader.ts 2 |
| CheckInput | 1.8 | 1.0 | none (Home/boot or shared) | lib/UI/GUI/CheckInput.svelte 1 |
| surfaceGate.svelte | 1.7 | 0.9 | none (Home/boot or shared) | ts/themePack/surfaceGate.svelte.ts 1 |
| composerSurface.svelte | 1.7 | 0.8 | none (Home/boot or shared) | ts/process/composerSurface.svelte.ts 1 |
| NumberInput | 1.7 | 0.9 | none (Home/boot or shared) | lib/UI/GUI/NumberInput.svelte 1 |
| modelDataStore | 1.6 | 0.9 | 100% (C1 100%) | ts/model/modelData/modelDataStore.ts 1 |
| switchTarget.svelte | 1.6 | 0.8 | none (Home/boot or shared) | ts/chatShell/switchTarget.svelte.ts 1 |
| characterSaveMarks | 1.6 | 0.8 | none (Home/boot or shared) | ts/storage/characterSaveMarks.ts 1 |
| dragSession | 1.6 | 0.6 | 100% (C6 100%) | ts/chatShell/dragSession.ts 1; ts/chatShell/autoscroll.ts 0 |
| preload-helper | 1.6 | 0.8 | none (Home/boot or shared) |  |
| transition | 1.5 | 0.8 | none (Home/boot or shared) | svelte 1 |
| nearViewport.svelte | 1.5 | 0.8 | none (Home/boot or shared) | ts/gui/nearViewport.svelte.ts 1 |
| inFlightWork | 1.5 | 0.7 | none (Home/boot or shared) | ts/process/inFlightWork.ts 1 |
| NotificationsOffNotice | 1.5 | 0.8 | none (Home/boot or shared) | lib/ChatScreens/NotificationsOffNotice.svelte 0 |
| volume-2 | 1.4 | 0.7 | none (Home/boot or shared) | @lucide/svelte 1 |
| link | 1.4 | 0.6 | none (Home/boot or shared) | @lucide/svelte 1 |
| StudioStatusChip | 1.4 | 0.8 | 100% (C1 100%) | lib/Studio/StudioStatusChip.svelte 1 |
| moduleLorebookRepair | 1.4 | 0.7 | none (Home/boot or shared) | ts/process/moduleLorebookRepair.ts 1 |
| runningReplies.svelte | 1.4 | 0.7 | none (Home/boot or shared) | ts/nativeReply/runningReplies.svelte.ts 1; lang/fill.ts 0 |
| bottomAnchor | 1.4 | 0.7 | 100% (C15 100%) | ts/chatShell/bottomAnchor.ts 1 |
| inlayBackupCodec | 1.4 | 0.7 | none (Home/boot or shared) | ts/drive/inlayBackupCodec.ts 1 |
| toggleSearch | 1.3 | 0.8 | none (Home/boot or shared) | ts/chatShell/toggleSearch.ts 1 |
| types | 1.3 | 0.6 | none (Home/boot or shared) | ts/storage/store2/codec/types.ts 1 |
| charImageLookups | 1.3 | 0.7 | none (Home/boot or shared) | ts/media/charImageLookups.ts 1 |
| classicLinks.svelte | 1.3 | 0.6 | 100% (C18 100%) | ts/studio/classicLinks.svelte.ts 1 |
| inlayKeys | 1.2 | 0.7 | none (Home/boot or shared) | ts/process/files/inlayKeys.ts 1 |
| studioModules | 1.2 | 0.6 | 100% (C18 100%) | ts/studio/studioModules.ts 1 |
| settingsRestore | 1.2 | 0.6 | 100% (C4 100%) | ts/drive/settingsRestore.ts 1 |
| Button | 1.2 | 0.7 | none (Home/boot or shared) | lib/UI/GUI/Button.svelte 1 |
| rolldown-runtime | 1.2 | 0.7 | none (Home/boot or shared) |  |
| Icon | 1.2 | 0.7 | none (Home/boot or shared) | @lucide/svelte 1 |
| crc32Running | 1.1 | 0.6 | none (Home/boot or shared) | ts/drive/rtb/crc32Running.ts 1 |
| thisChatEdits | 1.1 | 0.6 | 100% (C6 100%) | ts/chatShell/thisChatEdits.ts 1 |
| tokenCount | 1.1 | 0.6 | 100% (C2 100%) | ts/studio/longText/tokenCount.ts 1 |
| waypoints | 1.1 | 0.5 | none (Home/boot or shared) | @lucide/svelte 1 |
| moduleStub | 1.1 | 0.6 | none (Home/boot or shared) | ts/storage/moduleStub.ts 1; ts/storage/savePark.ts 0 |
| riskyFlags | 1.0 | 0.4 | 100% (C18 100%) | ts/studio/edit/riskyFlags.ts 1 |
| putBackQuiet | 1.0 | 0.5 | none (Home/boot or shared) | ts/process/memory/putBackQuiet.ts 1 |
| power-off | 1.0 | 0.5 | none (Home/boot or shared) | @lucide/svelte 0 |
| v4 | 1.0 | 0.6 | none (Home/boot or shared) | uuid 1 |
| PluginDefinedIcon | 1.0 | 0.6 | none (Home/boot or shared) | lib/Others/PluginDefinedIcon.svelte 1 |
| CreatorQuote | 0.9 | 0.6 | none (Home/boot or shared) | lib/ChatScreens/CreatorQuote.svelte 0 |
| scriptMode | 0.9 | 0.5 | 100% (C18 100%) | ts/studio/scriptMode.ts 1 |
| settings | 0.9 | 0.5 | none (Home/boot or shared) | @lucide/svelte 0 |
| ChatDeleteConfirm | 0.8 | 0.5 | 100% (C6 100%) | lib/ChatShell/ChatDeleteConfirm.svelte 0 |
| ReplyRunningNotice | 0.8 | 0.5 | none (Home/boot or shared) | lib/ChatScreens/ReplyRunningNotice.svelte 0 |
| sparkles | 0.8 | 0.5 | none (Home/boot or shared) | @lucide/svelte 0 |
| sniff | 0.8 | 0.5 | none (Home/boot or shared) | ts/drive/rtb/sniff.ts 1 |
| currentPreset | 0.8 | 0.5 | none (Home/boot or shared) | @lucide/svelte 0; ts/storage/currentPreset.ts 0 |
| guards | 0.8 | 0.5 | none (Home/boot or shared) | ts/storage/store/guards.ts 1 |
| lists | 0.8 | 0.5 | none (Home/boot or shared) | ts/storage/store2/lists/derive.ts 1 |
| taskPreset | 0.8 | 0.5 | 100% (C4 100%) | ts/process/utility/taskPreset.ts 1 |
| studioSwitch.svelte | 0.8 | 0.5 | 100% (C18 100%) | ts/studio/studioSwitch.svelte.ts 0 |
| caughtErrors | 0.8 | 0.5 | none (Home/boot or shared) | ts/caughtErrors.ts 1 |
| abandonedMarker | 0.7 | 0.4 | none (Home/boot or shared) | ts/storage/store2/abandonedMarker.ts 1 |
| file-music | 0.7 | 0.5 | none (Home/boot or shared) | @lucide/svelte 0 |
| assetKey | 0.7 | 0.4 | none (Home/boot or shared) | ts/storage/store2/sweep/assetKey.ts 1 |
| grip-vertical | 0.7 | 0.4 | none (Home/boot or shared) | @lucide/svelte 0 |
| square-pen | 0.7 | 0.5 | none (Home/boot or shared) | @lucide/svelte 0 |
| share-2 | 0.7 | 0.5 | none (Home/boot or shared) | @lucide/svelte 0 |
| refresh-ccw | 0.7 | 0.4 | none (Home/boot or shared) | @lucide/svelte 0 |
| folder-plus | 0.7 | 0.5 | none (Home/boot or shared) | @lucide/svelte 0 |
| hard-drive-upload | 0.7 | 0.5 | none (Home/boot or shared) | @lucide/svelte 0 |
| pencil | 0.7 | 0.5 | none (Home/boot or shared) | @lucide/svelte 0 |
| languages | 0.6 | 0.4 | none (Home/boot or shared) | @lucide/svelte 0 |
| restoredKeys | 0.6 | 0.4 | none (Home/boot or shared) | ts/connections/restoredKeys.ts 1 |
| characterIds | 0.6 | 0.4 | none (Home/boot or shared) | ts/storage/characterIds.ts 1 |
| triangle-alert | 0.6 | 0.4 | none (Home/boot or shared) | @lucide/svelte 0 |
| restoreInProgress | 0.6 | 0.4 | none (Home/boot or shared) | ts/drive/restoreInProgress.ts 0 |
| list | 0.6 | 0.4 | none (Home/boot or shared) | @lucide/svelte 0 |
| index-client | 0.6 | 0.4 | none (Home/boot or shared) | svelte 0 |
| list-checks | 0.6 | 0.4 | none (Home/boot or shared) | @lucide/svelte 0 |
| circle-alert | 0.6 | 0.4 | none (Home/boot or shared) | @lucide/svelte 0 |
| trash | 0.6 | 0.4 | none (Home/boot or shared) | @lucide/svelte 0 |
| copy | 0.6 | 0.4 | none (Home/boot or shared) | @lucide/svelte 0 |
| json | 0.6 | 0.4 | none (Home/boot or shared) | highlight.js 1 |
| history | 0.6 | 0.4 | none (Home/boot or shared) | @lucide/svelte 0 |
| download | 0.6 | 0.4 | none (Home/boot or shared) | @lucide/svelte 0 |
| upload | 0.6 | 0.4 | none (Home/boot or shared) | @lucide/svelte 0 |
| ellipsis | 0.6 | 0.4 | none (Home/boot or shared) | @lucide/svelte 0 |
| shellSwitch.svelte | 0.6 | 0.4 | none (Home/boot or shared) | ts/chatShell/shellSwitch.svelte.ts 0 |
| undo-2 | 0.6 | 0.4 | none (Home/boot or shared) | @lucide/svelte 0 |
| moduleListWindow | 0.6 | 0.4 | none (Home/boot or shared) | lib/Setting/Pages/Module/moduleListWindow.ts 1 |
| rotate-ccw | 0.6 | 0.4 | none (Home/boot or shared) | @lucide/svelte 0 |
| ownScheme.svelte | 0.6 | 0.4 | none (Home/boot or shared) | lib/UI/ownScheme.svelte.ts 0 |
| previewSelectionWatch.svelte | 0.6 | 0.4 | none (Home/boot or shared) | ts/process/previewSelectionWatch.svelte.ts 0 |
| mcpServerHash | 0.6 | 0.4 | 100% (C2 100%) | ts/process/mcp/library/mcpServerHash.ts 0 |
| user | 0.6 | 0.4 | none (Home/boot or shared) | @lucide/svelte 0 |
| search | 0.6 | 0.4 | none (Home/boot or shared) | @lucide/svelte 0 |
| arrow-left | 0.5 | 0.4 | none (Home/boot or shared) | @lucide/svelte 0 |
| arrow-down | 0.5 | 0.4 | none (Home/boot or shared) | @lucide/svelte 0 |
| arrow-up | 0.5 | 0.4 | none (Home/boot or shared) | @lucide/svelte 0 |
| plus | 0.5 | 0.4 | none (Home/boot or shared) | @lucide/svelte 0 |
| chevron-right | 0.5 | 0.4 | none (Home/boot or shared) | @lucide/svelte 0 |
| x | 0.5 | 0.4 | none (Home/boot or shared) | @lucide/svelte 0 |
| chevron-down | 0.5 | 0.4 | none (Home/boot or shared) | @lucide/svelte 0 |
| chevron-up | 0.5 | 0.4 | none (Home/boot or shared) | @lucide/svelte 0 |
| check | 0.5 | 0.4 | none (Home/boot or shared) | @lucide/svelte 0 |
| enterKey | 0.5 | 0.4 | 100% (C4 100%) | ts/chatShell/enterKey.ts 0 |
| openPresetForm.svelte | 0.5 | 0.3 | 100% (C18 100%) | ts/studio/edit/openPresetForm.svelte.ts 0 |
| settingsRoute | 0.5 | 0.3 | none (Home/boot or shared) | lib/Setting/settingsRoute.ts 0 |
| presetLockLabels | 0.5 | 0.3 | 100% (C1 100%) | ts/storage/presetLockLabels.ts 0 |
| haptics | 0.5 | 0.3 | none (Home/boot or shared) | ts/chatShell/haptics.ts 0 |
| textGuard | 0.5 | 0.3 | 100% (C2 100%) | ts/process/utility/workspace/textGuard.ts 0 |
| assetDeleteHold | 0.4 | 0.3 | none (Home/boot or shared) | ts/storage/assetDeleteHold.ts 0 |
| coldUnitLocation | 0.4 | 0.3 | none (Home/boot or shared) | ts/process/coldUnitLocation.ts 0 |
| uiSoundPrefs | 0.4 | 0.3 | none (Home/boot or shared) | ts/uiSound/uiSoundPrefs.ts 0 |
| internalmcp | 0.4 | 0.3 | 100% (C16 100%) | ts/process/mcp/internalmcp.ts 0 |
| restoredBytes | 0.4 | 0.3 | none (Home/boot or shared) | ts/process/memory/restoredBytes.ts 0 |
| treeToBlockSet | 0.3 | 0.3 | 100% (C4 100%) | ts/storage/treeToBlockSet.ts 0 |
| usageMeter | 0.3 | 0.2 | 100% (C8 100%) | ts/usage/usageMeter.ts 0 |
| thoughts | 0.3 | 0.2 | none (Home/boot or shared) | ts/parser/thoughts.ts 0 |
| dist-js | 0.3 | 0.2 | none (Home/boot or shared) | @tauri-apps/plugin-dialog 0 |
| exportDialogBusy | 0.3 | 0.2 | none (Home/boot or shared) | ts/drive/exportDialogBusy.ts 0 |
| pageStorageMode | 0.3 | 0.2 | none (Home/boot or shared) | ts/storage/pageStorageMode.ts 0 |
| memoryLabels | 0.3 | 0.2 | none (Home/boot or shared) | ts/process/memory/memoryLabels.ts 0 |
| dragTypes | 0.3 | 0.2 | none (Home/boot or shared) | ts/dragTypes.ts 0 |
| utilityGate | 0.3 | 0.2 | none (Home/boot or shared) | lib/Utility/utilityGate.ts 0 |
| keyEventBlocked | 0.2 | 0.2 | none (Home/boot or shared) | ts/keyEventBlocked.ts 0 |
| dist-js | 0.2 | 0.2 | none (Home/boot or shared) | @tauri-apps/plugin-os 0 |
| fieldNameIds | 0.2 | 0.2 | none (Home/boot or shared) | lib/UI/GUI/fieldNameIds.ts 0 |
| settingsShellStoredChoice | 0.2 | 0.2 | none (Home/boot or shared) | ts/settingsShell/settingsShellStoredChoice.ts 0 |
| warnOnReject | 0.2 | 0.2 | none (Home/boot or shared) | ts/warnOnReject.ts 0 |
| bidiEscape | 0.2 | 0.2 | none (Home/boot or shared) | ts/process/mcp/bidiEscape.ts 0 |
| startupCleanupState | 0.2 | 0.2 | none (Home/boot or shared) | ts/storage/startupCleanupState.ts 0 |
| bootActive | 0.2 | 0.1 | none (Home/boot or shared) | ts/storage/store2/bootActive.ts 0 |
| __vite-browser-external | 0.2 | 0.2 | none (Home/boot or shared) | ../../../../../../../../Projects/RisuAI/.claude/worktrees/1744/__vite-browser-external 0 |
| async | 0.2 | 0.2 | none (Home/boot or shared) | svelte 0 |
| formatByteLimit | 0.1 | 0.2 | none (Home/boot or shared) | lang/formatByteLimit.ts 0 |
| shellFocus | 0.1 | 0.1 | 100% (C15 100%) | ts/chatShell/shellFocus.ts 0 |
| irisPersona | 0.1 | 0.1 | none (Home/boot or shared) | ts/iris/irisPersona.ts 0 |
| forkWikiLinks | 0.1 | 0.1 | 100% (C6 100%) | ts/forkWikiLinks.ts 0 |
| compositionGuard | 0.1 | 0.1 | none (Home/boot or shared) | ts/ime/compositionGuard.ts 0 |
| nativeExportFlag | 0.1 | 0.1 | none (Home/boot or shared) | ts/drive/nativeExportFlag.ts 0 |
| importPhaseRing | 0.1 | 0.1 | none (Home/boot or shared) | ts/drive/importPhaseRing.ts 0 |
| measureFlag | 0.1 | 0.1 | none (Home/boot or shared) | ts/process/memory/measureFlag.ts 0 |
