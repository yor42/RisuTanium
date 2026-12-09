# #1583 plugin inventory: what the maintainer's 10 plugins cost and what is worth building, 2026-12-09

Ticket yor42/RisuTanium#1583 (stays open; this PR says `Refs #1583`). Source snapshot: origin/main `9cc133f62`. Companion to [Findings-2026-12-09-1583-plugin-offload.md](Findings-2026-12-09-1583-plugin-offload.md) (placement, measurements, existing containment) and [mc/1583.md](mc/1583.md) (MC-9890 to MC-9893, plus the 2026-12-09 deferral of the Worker host in `Handoffs/pending-mc-7895.md`).

Method and limits. Static analysis only, by one native investigator per plugin (or pair) over the maintainer's own exported files (`C:\Projects\Plugin Export`, 10 files, about 7 MB). The files were treated as untrusted data: nothing was executed, loaded or installed. This document holds counts and short identifiers only, no plugin code, and no key or token values. Labels: SOURCE (read or counted in the file), INFERENCE (reasoned, not provable statically). Nothing is MEASURED, so every cost ranking below is a reading of the code, not a timing. Perf bars are soft (MC-7895). Counts are regex-based and approximate. Per-plugin working reports are scratch under `%TEMP%\risu-b71583-inv\` and are not in the repository.

## 1. Answer up front

1. The maintainer's reading was right about DOM and UI, with one refinement. Nine of ten plugins are UI-bound, but most of that DOM is the plugin's own iframe document, not the app's. It still cannot run in a Worker (no `document` there), and it is not the dominant cost. Only dusk_atelier, risuhelper and provider-manager touch the main DOM (through `getRootDocument`), and they do it per node as one RPC each.
2. The dominant cost in nearly every plugin is host-API call volume and payload (axis c), not plugin CPU. The same few host calls recur: whole-database `getDatabase()` or `getDatabase(["characters"])`, whole-character `getCharacter`/`getCharacterFromIndex`, whole-array `setDatabase`, and `readImage` of full-size bytes per thumbnail. Those handlers run on the page main thread in every placement (offload findings, section 2 and E2 4c, E3 R3), so a Worker host does not remove them.
3. Hooks that chat awaits are few (axis e). One plugin registers a hook that is inherent (provider-manager's `addProvider` callbacks), two add per-send host reads (module-manager, godoforganization), dusk_atelier registers about 10 replacer sites, and the rest register none.
4. Worker host: not worth building on this evidence (section 6). A cheaper, narrower, bounded host API is the lever with the best fit. Building a few popular functions into the app is plausible for specific ones (section 6.4). A native unresponsive-renderer guard is a modest backstop. Stop toast alone is adequate for the idle steady state of most of these plugins and not for the burst cases named below.

## 2. Per-plugin summary

Axes: (a) DOM/UI, (b) plugin CPU, (c) host-API volume and payload, (d) memory residency, (e) hooks chat awaits. Levels are INFERENCE from source. "Own doc" means the plugin's hidden or fullscreen iframe document; "main DOM" means `getRootDocument` (SafeDocument, one RPC per touched node).

| Plugin | Size, bundled library | API, kind | DOM | a | b | c | d | e | Idle or background work |
|---|---|---|---|---|---|---|---|---|---|
| AssetGod v3 | 347 KB, none in file; fetches fflate 0.8.2 from esm.sh on first zip | 3.0, V3, asset manager | own doc only (83 `createElement`, 70 `innerHTML`, about 290 `querySelector*`) | Med-High | Med | High while open | Med | none (0 awaited) | none (no interval, 14 `setTimeout` delays) |
| CharacterManagerV5 | 151 KB | V3, character manager with history, trash, backup | own doc, paged re-render (35/90 per page) | Low-Med | Med, spiky | High | Med-High | Low (none registered) | history tick every 5 min by default (user-configurable) once the settings entry has been opened, whole-DB clone each tick |
| dusk_atelier 2.4.8 | 2.8 MB; vendored fflate, noble, msgpackr, re2js are about 9%; about 85% own code | 3.0, V3, large suite | own doc (316 listeners) plus main DOM at about 18 to 21 `getRootDocument` sites | Med | Med | High | Med | Med (about 10 `addRisuReplacer("beforeRequest")` sites (some probably feature-gated, INFERENCE), 2 `afterRequest`, 12 script-handler sites (`input`, `display`, `output`)) | pollers: 6 s main-DOM poll, 1.5 to 15 s watcher polls, visibility-gated |
| folder_master_v3 | 59 KB | V3, folder organiser | own doc, one card per character, no paging | Med-High on big library | Low-Med | Med-High | Med | Low (none) | none |
| godoforganization_v3 | 321 KB, none | 3.0, V3, folder/lore/module organiser | own doc (329 `document.`) | Med | Low-Med | Med-High (payload), Low (call count) | Med | Med (one `beforeRequest` replacer) | none |
| makeAsModule | 15 KB | V3, character-to-module export | none beyond a transient canvas | Low | Med per click | Med (N sequential `readImage`) | Med, transient | Low (none) | none |
| module-manager 2.2.3 | 562 KB; no bundled library, loads codemirror, sortable, fflate and image wasm from esm.sh lazily | 3.0, V3, module manager | own doc (fullscreen modal) | Med-High while open | Med-High on import/export | High on bulk ops | Med | Med (`input` and `display` script handlers, only if persona modules are configured) | none |
| plugin-manager | 312 KB; about 60% bundled acorn, Sortable, fflate | V3, plugin manager | own doc | Low-Med | Low | Med at moments, Low on average | Low-Med | none | none (3 `setInterval`, all inside Sortable and only while dragging) |
| provider-manager | 1.2 MB; one large minified IIFE, one embedded base64 blob not decoded | V3, dual-mode, LLM provider framework | own doc (lit-html UI) plus main DOM for a floating window | Low-Med | Med | Med | Med | High by nature (`addProvider` callbacks are the generation) | 2 Hz tick and up to about 5 `setInnerHTML` RPCs per second while streaming, only when the floating window is enabled |
| risuhelper 1.3.6 | 1.6 MB, none (about 40 own modules) | 3.0, V3, assistant | own doc plus always-on main-DOM listeners (11 event types forwarded, 4 `getRootDocument` calls) | Med | Low idle, Med in use | Med-High while a request is built | Low-Med | Low by default (hooks exist only from user-approved rules, set unknown on the maintainer's profile) | focus-scan RPC chains on keystroke or tap (45 ms debounce); 3 s and 1 s Dusk poll only if Dusk is present |

All ten are V3 (`@api 3.0` or the V3 factory); none is V2.1 (MC-349).

### Host methods by area (call sites, SOURCE, counts approximate)

| Plugin | db | chat/character | assets/files | storage | fetch | UI/panels | hooks |
|---|---|---|---|---|---|---|---|
| AssetGod | `getDatabase()` 8 (all whole-DB), `setDatabase` 7 to 13 depending on counting (whole `characters` or `modules` array) | `setCharacter` 1 (fallback) | `readImage` 14, `saveAsset` 9 | none | none (esm.sh import only) | register 3, show/hide 5 | none |
| CharacterManagerV5 | whole-DB `getDatabase` on every history tick and button action | not traced per site | `readImage` burst per render | not in summary | not in summary | not in summary | none |
| dusk_atelier | `getDatabase` with key lists (`["characters"]` at 8 sites, 1 whole-DB call), `setDatabaseLite` | `getCharacterFromIndex` about 50, `getChatFromIndex` about 20, index getters about 46, set-to-index writes with read-back | `saveAsset` about 5 to 7, `readImage` 3 to 4, `readFile` 1 | `pluginStorage` heavy | `nativeFetch` about 15, `risuFetch` 4, plain `fetch` 3 | `registerButton` 7 to 10, `getRootDocument` about 18 to 21 | about 10 replacers plus handlers |
| folder_master_v3 | whole-DB read per open and per move, `setDatabaseLite` of the order only | none | `readImage` burst on first open, concurrency 6 | none | none | register | none |
| godoforganization | `getDatabase` 3, `setDatabase` 1 literal call (`modules`, `enabledModules` only) | `getCharacter` 2, `setCharacter` 1 (wrappers about 153 sites) | none | `getArgument` 9, `setArgument` 10 | `risuFetch` 5 (user-triggered AI calls) | `registerButton` 2, `registerSetting` 1, `showContainer` 2 | `addRisuReplacer` 1 |
| makeAsModule | none | character read | `readImage` per asset, sequential | none | none | none | none |
| module-manager | 3-key `getDatabase` per send when persona modules are on, whole-`characters` clone on persona change, `setDatabaseLite` | `getCharacterFromIndex`, `setCharacterToIndex` | `saveAsset`/`readImage` fan-out of 16 to 128 concurrent | none | `risuFetch` for wasm | register | 2 script handlers |
| plugin-manager | `getDatabase` 1, `setDatabaseLite` 1 (whole plugins slice each) | none | none | via DB slice | `risuFetch` 1 helper (update probes) | register 2, `onUnload` | none |
| provider-manager | none | none | none | `pluginStorage` get/set heavy (counts not reproduced in the check) | `nativeFetch` 8 and `risuFetch` 4 text matches, plugin-channel messages 18 | `setInnerHTML` loop, `registerSetting` 1, `registerButton` 1 | `addProvider` 6 sites |
| risuhelper | `getDatabase()` whole in scan-all | `getCharacterFromIndex` per catalog item up to 200/500 | file/image I/O module | `pluginStorage` about 45 | none (LLM through host `runLLMModel`) | main-DOM SafeElement chains | declared rules: script handler, replacer, body interceptor, TTS preprocessor, MCP server |

CharacterManagerV5, folder_master_v3 and makeAsModule report rows are filled from the narrative of their working reports; exact per-method counts are in those scratch files (not preserved in the repository).

## 3. Cross-cutting findings

### 3.1 Axis (c) is where the cost is

- Whole-database clone per user action. AssetGod, CharacterManagerV5, folder_master_v3 and godoforganization each call `getDatabase` without a narrow key list (or with `["characters"]`) on open, on every button action or on a timer (SOURCE). Every one of those is a structured clone of every character and chat, paid on both sides of the bridge. Payload scales with library size; the maintainer's library is 500+ characters (memory: real library scale), so this is the lever with the largest size gap between a test fixture and real use (INFERENCE; nothing measured).
- Whole-array writes. AssetGod writes the entire `characters` array back on every edit (undo, rename, reorder, thumbnail, convert). godoforganization writes only `modules` and `enabledModules`. folder_master_v3 writes the order only. plugin-manager writes its whole plugin slice per reorder or toggle (MBs, INFERENCE). Narrower writes already exist as a pattern (`setDatabaseLite`), so the gap is that no field- or element-scoped variant exists for characters.
- Unbounded `readImage` fan-out for thumbnails. AssetGod fires one unawaited `readImage` per image asset on gallery open and one per character with a thumbnail on list open, with no cap, no lazy loading and no downscale. CharacterManagerV5 bursts up to 35 or 90 per render. module-manager fans out 16 to 128 concurrent `saveAsset`/`readImage` with full blobs. dusk_atelier already caps its own heavy database and character calls at 3 concurrent (a gate proxy; it does not gate `readImage` or `saveAsset`) and reportedly batches `readImage` at 4 (not re-checked). Full-size image bytes cross the bridge to produce a thumbnail (SOURCE).
- Library sweeps. dusk_atelier runs `getCharacterFromIndex` over the whole library (N plus 30 full-character clones per sweep) and polls on 1.5 to 15 s tick. risuhelper reads up to 200 or 500 characters one by one for its catalog.
- Per-send reads on the awaited path. godoforganization's `beforeRequest` replacer awaits a whole `getCharacter()` on every send, even with its panel closed, for a UI-only side effect. module-manager's `input` handler awaits about four RPC round trips per send when persona modules are configured. dusk_atelier's replacers do host reads for lore and memory features.
- Background timers. CharacterManagerV5 (5 min history tick after first open, whole-DB clone each time), dusk_atelier (several polls, visibility-gated) and provider-manager (streaming display) are the only plugins that keep working with their UI closed. Everything else is user-triggered.

### 3.2 Axis (a) is mostly inside the plugin iframe

AssetGod, godoforganization, module-manager, plugin-manager, folder_master_v3, CharacterManagerV5 and makeAsModule use only their own iframe document (SOURCE: zero `getRootDocument` where reported). The main-DOM users are dusk_atelier (about 18 to 21 sites, a 6 s poll that sets one attribute per message node through awaited RPCs), risuhelper (11 forwarded host-document event types, a focus scan of sequential SafeElement RPCs) and provider-manager (floating window). Those three are where "DOM work" costs host main-thread time, because SafeDocument calls are host handlers.

### 3.3 Axis (b) plugin CPU is modest and bursty

The CPU-heavy parts are zip and deflate (AssetGod, module-manager, plugin-manager, dusk_atelier), per-byte image loops and canvas encode (makeAsModule), image re-encode wasm (module-manager, already in its own worker), history walks and CRC32 over all chats (CharacterManagerV5), tokenizing and structured clone logging (provider-manager) and regex or hash work in dusk_atelier (re2js, PDF writer). All are user-triggered except provider-manager's per-chunk work while streaming and the CharacterManagerV5 history walk. Nothing in the set is CPU-bound at idle.

### 3.4 Axis (d) memory

Session-resident clones: godoforganization pins a full database clone (`_moduleDbCache`) after first use; AssetGod keeps a whole-DB `database` plus 20-step history snapshots; folder_master_v3 keeps an `avatarCache` of base64 thumbnails for the whole library; plugin-manager keeps all plugin source. AssetGod creates many blob URLs per render (12 `createObjectURL` and 12 `revokeObjectURL` sites in the file, so the counts do not show a leak; whether every created URL is revoked at runtime is not provable statically). CharacterManagerV5 builds multi-hundred-MB export blobs on a phone (INFERENCE). Plugin iframes stay alive for the session, so these clones sit in the shared WebView heap alongside the page (offload findings, section 3.1: about 1 MB RSS per MB allocated on the Note 9). Whole-library payload is also the thing that most raises transient memory, which is the WebView-crash risk the performance direction names.

### 3.5 Axis (e) awaited hooks

| Plugin | Awaited hooks | Per-send cost |
|---|---|---|
| provider-manager | `addProvider` (6 sites) | the provider call is the generation; a stuck provider is a hung generation |
| dusk_atelier | about 10 `beforeRequest` sites, 2 `afterRequest`, 12 script-handler sites | host reads for lore and memory when those features are on |
| module-manager | `input` and `display` script handlers, only with persona modules | about 4 RPCs per send, more on a persona change |
| godoforganization | 1 `beforeRequest` replacer | one whole-`getCharacter()` per send |
| risuhelper | none by default; declared rules add script handler, replacer, interceptor, TTS preprocessor, MCP | small regex bodies with a circuit breaker; unknown which are stored |
| the other five | none | none |

The MC-9893 ruling (no time budget on awaited hooks) stands: the only plugin whose awaited work can be long is provider-manager, and that is the user's own LLM call.

### 3.6 Findings that are not about performance

- provider-manager contains one hard-coded API-key-shaped literal (value not recorded; file noted). The other nine files had none found by the investigators' patterns (a regex search is not proof of absence). This is the maintainer's own plugin; it is reported because the file travels in exports.
- dusk_atelier downloads addon code from GitHub raw and runs it through a blob import (SOURCE per its report), and contacts a self-hosted `duskhub.duckdns.org` endpoint, which the investigator reads as opt-in telemetry (INFERENCE). The iframe CSP is `connect-src 'none'`, so these network paths go through host `nativeFetch`/`risuFetch` (offload findings, section 2). Plugin network and dynamic-code behavior is a security question for the maintainer, not a performance one, and is out of scope here.
- Several plugins load libraries from esm.sh at runtime (AssetGod, module-manager). That needs the network and a host fetch route; offline behavior was not examined.

## 4. Ranked host-API calls by cost contribution (INFERENCE, from call shape and frequency)

1. `getDatabase()` or `getDatabase(["characters"])`, whole-library structured clone. AssetGod (per click and after each convert), CharacterManagerV5 (every 5 min after first open, every button action, up to 5 more per trash verify), folder_master_v3 (open and move), godoforganization (personas, module cache, import), dusk_atelier (8 sites, cached 45 s), risuhelper (scan-all). Best candidate for a narrower accessor.
2. `setDatabase`/`setDatabaseLite` of whole `characters`, `modules` or `plugins` arrays. AssetGod and plugin-manager. Candidate for element-scoped writes.
3. `readImage` of full-size bytes for thumbnails, issued in unbounded bursts. AssetGod, CharacterManagerV5, folder_master_v3, module-manager. Candidate for a downscaled or bounded thumbnail read, or a host-side concurrency cap.
4. `saveAsset` with raw bytes at 16 to 128 concurrent. module-manager, AssetGod (50 per batch). Candidate for a host concurrency cap.
5. `getCharacter`/`getCharacterFromIndex` whole-character reads, per send (godoforganization, module-manager, dusk_atelier) or swept over the library (dusk_atelier, risuhelper). Candidate for a summary accessor that omits chats.
6. SafeDocument node RPCs on the main DOM (dusk_atelier poll, risuhelper focus scan, provider-manager `setInnerHTML` loop). Candidate for batched DOM operations or an app-side feature.
7. `nativeFetch`/`risuFetch` carrying full prompt and response bodies (provider-manager, dusk_atelier). Streaming behavior on the host side was not read; not a candidate without that.

Existing mitigation to note: the #1587 payload cap (64 MiB per call) bounds one call but neither count nor total volume (offload findings, section 4).

## 5. Per-plugin cost split in one line each

- AssetGod: host-API bound while open (readImage burst, whole-DB and whole-characters round trips); DOM own-iframe; no hooks.
- CharacterManagerV5: host-API bound and the only one with a standing timer on whole-DB clones; no hooks.
- dusk_atelier: largest and broadest; host sweeps, main-DOM polls and about 10 replacer sites; the one plugin whose awaited cost scales with its enabled features.
- folder_master_v3: whole-DB clone per open plus a first-open thumbnail burst; nothing in the background.
- godoforganization: user-driven, but one needless whole-character read on every send.
- makeAsModule: one-shot, user-triggered export; sequential, so no flood.
- module-manager: bulk asset fan-out when importing or exporting; per-send handler only with persona modules.
- plugin-manager: smallest host footprint; whole-plugin-slice write per edit.
- provider-manager: host fetch and storage volume, floating-window RPC loop; the awaited cost is the LLM call itself.
- risuhelper: idle focus-scan RPC chains; sweeps when building a request; hooks only if rules were approved.

## 6. Judgement per lever

### 6.1 Worker host for DOM-free parts

Evidence against: every plugin that reports axis (b) as Med or higher also has DOM-bound work (own iframe) and axis (c) at Med-High or High, which a Worker does not touch (host handlers stay on the page main thread; offload findings, section 2). The DOM-free CPU that exists is zip and deflate (module-manager already runs its image wasm in its own worker), CRC and JSON export in CharacterManagerV5, per-byte loops in makeAsModule, and token counting in provider-manager. Those are small, bursty and user-triggered. The plugins that call `getRootDocument` or build UI cannot move at all without a bridge rewrite. No plugin in this set is DOM-free and CPU-heavy, which was the reopening condition recorded for the Worker host (2026-12-09 deferral). Verdict: stay deferred. This matches the maintainer's own reading. Confidence: medium (static only; a measured profile of one real plugin would confirm).

### 6.2 Cheaper, batched or native-backed host API

Evidence for: section 4 ranks the same few calls across seven plugins, and the maintainer's performance direction ("move processes out of the WebView, keep it light", MC-7895 clarification) points at host-side cost. Specific shapes the plugins already want: a character-summary read (names, ids, counts, image paths, no chats) in place of whole-DB reads (CharacterManagerV5, folder_master_v3, godoforganization, dusk_atelier, risuhelper each asked for something like it); element-scoped writes in place of whole-array writes (AssetGod, plugin-manager); a bounded or downscaled thumbnail read (AssetGod, CharacterManagerV5, folder_master_v3, module-manager); a host-side concurrency cap for `readImage`/`saveAsset`. Compatibility: additions are new methods, so upstream plugins keep working unchanged (MC-175); old plugins would not benefit until updated, and a plugin written for new methods would not run on upstream. The maintainer wrote these plugins and can update them, which is a rare condition. Native backing (Rust) for thumbnail downscale and bulk asset reads fits the "workers first, Rust only where no JS twin is needed" ruling (MC-9720) only for the thumbnail case, which has no JS twin on the host side. Verdict: best fit of the levers. Needs a design that names the exact methods before any ticket. Confidence: medium.

### 6.3 Native unresponsive-renderer guard

Evidence: the plugins here run user-triggered bursts (AssetGod gallery open, module-manager bulk import, dusk_atelier sweeps, CharacterManagerV5 export), and provider-manager is the only one with unbounded awaited work. A guard that detects a renderer that stopped answering and offers a restart helps against runaway loops, but a stalled renderer cannot show an in-WebView toast (offload findings, section 4), so only a native guard could, which is the point of the option. None of the ten plugins has an unbounded loop in the code the investigators read (INFERENCE); the burst cases end on their own. Verdict: modest value, no plugin here proves it needs it. Keep as a backstop if the maintainer wants one; nothing in this inventory raises its priority. Confidence: low-medium.

### 6.4 Build popular functions into the app

By plugin function:

| Function | Plugin | What building it in would remove | Size and risk |
|---|---|---|---|
| Asset management | AssetGod | readImage burst, whole-array writes, retained clone | Large (6585 lines of UI). Highest payoff in this set. Product trade-offs are the maintainer's |
| Folder organisation | folder_master_v3, godoforganization | whole-DB clone per open, the per-send replacer in godoforganization | folder_master_v3 is small (59 KB); native folders may already exist in the app, which this inventory did not check |
| Incremental backup and history | CharacterManagerV5 | the 5-minute whole-DB timer, trash verify loops | Overlaps the existing `.rtb` and backup direction; must preserve upstream `.bin` compatibility (MC-175) |
| Module management | module-manager | per-send persona handler, bulk asset fan-out | Large; persona-module injection could be an app feature so no hook is needed |
| Character-to-module export | makeAsModule | N sequential `readImage` and byte loops | Small, one-shot; low payoff |
| Plugin management | plugin-manager | whole-plugin-slice writes | Manages host data; plausible and small |
| Provider management | provider-manager | nothing by size (1.2 MB), though the floating usage window could be an app feature | Not a port candidate |
| Assistant | risuhelper | focus-scan chains | Not indicated |
| dusk_atelier | the suite | the polling and full-character sweeps via a "new bot detector" and a bot-list summary | Too broad to port |

Verdict: worth considering for asset management, folder organisation and incremental backup, because those are the three where the plugin's cost is the library-size host traffic. Not a decision: each is a product scope question for the maintainer, and several overlap fork features already planned. Confidence: medium on cost, low on product fit.

### 6.5 Nothing beyond the Stop toast

For idle use the Stop toast (MC-9892) is nearly enough for folder_master_v3, plugin-manager, makeAsModule, provider-manager and godoforganization; none runs in the background (CharacterManagerV5's timer and dusk_atelier's polls are the exceptions). It is not enough for the burst cases (AssetGod gallery open, module-manager bulk import, CharacterManagerV5 history tick, dusk_atelier sweeps), because a user cannot press Stop while the thread is blocked.

## 7. Recommendations (not decisions)

1. Keep the Worker host deferred. Reopen only if a plugin appears with large DOM-free CPU. None of the maintainer's ten qualifies.
2. If the maintainer wants one performance ticket from this inventory, scope it to a narrow host API: a character-summary read, an element-scoped character or asset-list write, a bounded thumbnail read, and a host concurrency cap for `readImage` and `saveAsset`. Start with a design that names the methods and checks that each is additive and upstream plugins are untouched.
3. Ask the maintainer which of asset management, folder organisation and incremental backup they want in the app (6.4). The inventory shows these three carry the largest library-size host traffic; the choice is product.
4. Ask the maintainer before any change to their own plugins: godoforganization's per-send `getCharacter()` and CharacterManagerV5's timer could be trimmed in the plugins themselves with no app change, which costs no host work at all.
5. Keep the T-A ticket (Stop on the toast, RPC-rate notice) as already ruled. This inventory suggests the RPC-rate counter should count bytes as well as calls, since the dominant cost is payload size (INFERENCE).
6. A measured profile of two plugins on the Note 9 (for example AssetGod gallery open and CharacterManagerV5 history tick, synthetic library) would convert the section 4 ranking from INFERENCE to MEASURED before any host-API ticket is sized. Owed, not run (no device runs in this ticket).
7. The security observations in section 3.6 are for the maintainer; no ticket proposed.

## 8. Gate 2 and not covered

Gate 2 (fresh doc-verifier, 22 claims across 8 plugins): 15 verified, 7 needed correction, all applied above (count drift in AssetGod, godoforganization, dusk_atelier; the CharacterManagerV5 interval is a default; one unsupported leak inference). The doc has no plugin code and no secret value. Not re-verified by it: CharacterManagerV5 paging sizes, module-manager 16 to 128 concurrency and per-send RPC count, risuhelper 11 event types, dusk polling periods, provider-manager 2 Hz tick, plugin-manager 60% bundle share, and the secret search in the nine other files; treat those as INFERENCE-grade.


- Real run-time cost: nothing was executed or measured; all per-axis levels are readings of source.
- Which hooks the maintainer's risuhelper profile has actually stored, and which dusk_atelier features are enabled, are not visible from the files.
- Host-side behavior (whether `nativeFetch` streams, the cost of host clone handling) was not read for this inventory.
- Regex counts miscount in minified files (plugin-manager, provider-manager, dusk_atelier); treat them as order-of-magnitude.
- An absence of a secret is only "none found by the investigators' patterns".
