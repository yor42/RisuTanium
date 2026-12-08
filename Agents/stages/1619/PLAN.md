STATUS: GATE 1 PASSED ([REJECT] round 1 on T8 tier, [EDITORIAL] round 2; notes N-1, N-2 carried in STAGE_HANDOFF.md). Open product questions D6, D9 belong to the T9 and T11 sessions.

# #1619 Home boot and WebView offload: design and sizing (plan v3, 2026-12-08)

Snapshot: worktree `.claude/worktrees/1619-design`, origin/main 8ababbf11, static read only; no build, device or profile run by the designer. Every payoff not backed by a device row is labelled INFERENCE. Perf bars are soft (MC-7895); correctness, security and data integrity stay binding.

Revision v3: plan v2 with the Gate 1 [REJECT] (gate1-result.md) folded in. F-1 makes T8 a Tier 2 Opus ticket with persist-ordering safety requirements; F-2 states the T1 boot rule; F-3 and F-4 become known limitations. MC-9723 (release after idle) stays the product ruling; only T8's tier and safety requirements change. Premises reopened for v3 in the design worktree: `src/ts/process/memory/chroMemory/shadow.ts:182-245`, `src/ts/process/memory/chroMemory/vectorPersist.ts:445-483,530-638`, `src/ts/storage/database.svelte.ts:3,86,783`, `src/lang/index.ts:1-44`. Everything else is unchanged from v2. The remaining open product questions are D6 and D9. Both are data-gated and belong to their ticket sessions (T9, T11).

Revision v2 (kept): plan v1 with the maintainer decisions of 2026-12-08 (MC-9720..9727) applied.

## Summary

- The only Note 9 phase breakdown is PRE-#827 (build 41ee73703): module graph about 830 ms, store2 read 517-574 ms, `checkNewFormat` 138-145 ms, HomeShell onMount at about 1960 ms (`Agents/Findings-2026-11-27-508-home-boot-phase1.md` Addendum 2, lines 100-126; Addendum P0, lines 81-91). Post-#827 (PR #881) only end-to-end cells exist: warm 2080 ms, cold ready 3441 ms median (`Findings-2026-11-28-owed-rows-note9.md`, #508 cells). A fresh breakdown on current main is ticket S0 and gates the ranking.
- Most of the 830 ms graph is fetch plus compile/evaluate of eager JS. The highest-confidence cheap lever is loading less JS before Home: all 8 locale tables are eager (`src/lang/index.ts:1-9`), about 31% of eager bytes in the last inspected dist (INFERENCE on the current build). Next come the Home-unneeded App surfaces.
- Correction to the brief's framing: F2 (#1504) and F1, F3, F6-F8 have already landed (issues closed COMPLETED 2026-12-07/08). F9 (`findScrollRoot`) runs per chat message row, not on Home, so it is a chat-open lever.
- On Android a Web Worker shares the renderer process (INFERENCE). Workers relieve the main thread but reduce WebView memory only when they are terminated. Rust relocates memory to the app process and always needs a JS twin for the Node server. Policy: workers first (MC-9720).
- #1287 (1 s warm Home): INFERENCE, not reachable with the ranked levers on the Note 9 (estimated 1.4-1.7 s after Stages 1-2). It stays parked; its bar is restated from measured data after S0 and S1 (MC-9721).
- v3: T8 (ChroMemory idle release) changes the persisted-vector write lifecycle, so it is Tier 2 with its own Opus designer plan and `opus-reviewer` (Gate 1 F-1).

## Requirements and scope

- R1: "As fast as reasonably possible": no loss of multiplatform support (web, Node server, Tauri desktop, Tauri Android), no excessive maintenance, no added persistence or security risk (#1287 comments of 2026-12-08, issue #1619).
- R2: Keep the WebView light. Memory and main-thread pressure count as much as speed (same source).
- R3: Native Rust is an optional side route, sized here and not mandated. Workers first; Rust only where no JS twin is needed (build flags) or native already owns the bytes (MC-9720).
- Out of scope: chunk merging (MC-4254, do not re-propose), V3 plugin iframe cost (#1583, its own ticket), plugin/update-check order (maintainer ruled keep order, #826), application edits in this ticket.
- Constraints: MC-350 (in-place read, forward migration), MC-175/223/774 (.bin round trip), AGENTS.md critical contracts route to Tier 2 with `opus-reviewer`.

## Already off the main thread today

| Work | Where it runs | Source |
|---|---|---|
| Durable store2 writes, batch puts, gate | Rust | `src-tauri/src/store2_put_batch.rs`, `store2_gate.rs` (inv-result §1, INHERITED); #1545 native batch put (PR #1592) |
| Byte reads at boot | async native (Tauri) / HTTP (Node) | `read_store2_units`, `read_range` (inv-result §2, INHERITED) |
| .bin import asset copy, .bin export writer, asset fill + SHA-256, avatar preview decode | Rust | `native_import.rs`, `native_export.rs`, `native_asset.rs`, `avatar_preview/*` (inv-result inventory, INHERITED) |
| Stub deflate (fflate) | module worker, main fallback | `src/ts/drive/stubPackClient.ts:102` (REOPENED) |
| Studio asset SHA-256 | module worker, yielding fallback | `src/ts/studio/assets/assetHashJob.ts:70` (REOPENED) |
| Studio history IDB, theme-pack judge, Python scripts | module workers | `studioStoreProxy.ts:43`, `spawnJudgeWorker.ts:6`, `scriptings.ts:2036` (REOPENED) |
| Monaco, pdf.js | library workers | inv-result inventory (INHERITED) |
| Save pass, idle net | main thread but cooperative: `yieldByMessage`/`yieldToEventLoop` | `src/ts/storage/saveYield.ts`, 7 call sites in `store2/saveLoop.ts` (REOPENED by grep count) |
| Heavy libraries (tiktoken, transformers, hash-wasm, Monaco, pdf) | lazy `import()`, not in the eager graph | `src/ts/tokenizer.ts` dynamic imports; dist eager list (inv-result §8, INHERITED) |
| Studio screen | lazy chunk with a load-failure path | `src/App.svelte:112-120` (REOPENED) |

Still on the main thread: store2 encode/hash/framing, boot JSON parse and assemble, Argon2id (`src/ts/drive/rtb/sealed/kdf.ts:20-29`, REOPENED), tokenizers, lorebook scan, DOMPurify, Lua (wasmoon), .bin gunzip/msgpack and zip assembly.

## Ranked levers

Rank = measured cost x confidence / (risk + maintenance). "Phone" = Note 9 SM-N960N. Tier per `docs/workflow/gates.md:11-15`.

| Rank | Lever | Measured cost it targets | Expected payoff | WebView memory | Main thread | Multiplatform | Persistence risk | Security risk | Maintenance | Tier | Verifying measurement |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 0 (prereq) | S0: post-#827 phase breakdown on current main, eager-chunk inventory, boot JS heap/PSS, cold-vs-warm split | breakdown stale (pre-#827); cold 3441 vs warm 2080 ms, about 1.4 s undecomposed (owed-rows #508 cells) | none by itself; decides ranks 1-7 (T1/T2 need it only as their baseline, see Order) | n/a | n/a | measurement only | none | none | small: the marks live in the code behind the existing `MEASURE` flag (`measureFlag.ts:9`, true in dev and in a `VITE_RISU_MEASURE=1` build) and are compiled only into the MEASURE build (MC-9724) | 1 | home-bench boot cells + p0c marks, `device/cold-start.ps1`, `meminfo-snapshot.ps1`/`heap-read.mjs`; phone 1, 1000-char shelf, n=5 |
| 1 | Lazy locale tables: load only English + the active locale | graph about 830 ms (phase1 Add.2: about 350 ms fetch + about 275 ms compile/eval); `lang` chunk 1,887,830 of 6,063,255 eager bytes in the Nov-5 dist (inv-result §8); 7 non-English sources 4,129,341 B (file sizes, REOPENED) | INFERENCE: 100-200 ms warm boot, several MB less JS heap | down (INFERENCE) | less compile/eval before Home | same on all 4 hosts; on the Node server the browser HTTP cache helps further | none (language is a device/DB setting, read unchanged) | none | low: one async loader; `changeLanguage` has 7 call sites (REOPENED); `setDatabase` stays synchronous (F-2). A failed chunk load shows English silently and retries on the next language change or reload (MC-9725) | 1 | S0 inventory before/after (eager bytes), home-bench warm boot n=5 interleaved |
| 2 | Lazy Home-unneeded App surfaces: SettingsSurface, CustomGUISettingMenu, WelcomeRisu, Realm*, Botpreset, ListedPersona, BookmarkList, MemoryModalHost, HypaV3Progress, EasyPanel, PopupEditor, LoadoutModal, IrisModal, CustomSidebarConfig, Legal | same 830 ms graph; bytes per surface unknown (S0) | INFERENCE: tens to low hundreds of ms; first open of each surface pays one local chunk load, accepted (MC-9726) | down (INFERENCE) | less eval before Home | same on all hosts | none | none (`Legal.svelte` is protected: the import site in App.svelte changes, the file does not) | low: the Studio loader pattern exists (`App.svelte:104-120`) | 1 | same as rank 1; first-open latency of Settings on phone |
| 3 | Argon2id in a module worker through the existing `Kdf` seam (`kdf.ts:13`) | 799-1016 ms main block per derivation at the 128 MiB/t=3 default (`policy.ts:12-14`); worker keeps main gaps 10-28 ms (`Findings-2026-11-28-async-measurements.md:17`) | MEASURED main-thread relief during .rtb password export/restore; same wall time | no change: hash-wasm builds a fresh instance per call (`hash-wasm@4.12.0 dist/index.esm.js:225-256,660-665`), so 128 MiB is allocated in the renderer either way | removes a 0.8-1.0 s freeze | worker on all 4 hosts; main-thread fallback | none (same KDF bits; parity vs `sealedReference.ts`) | security enforcement code: output must stay bit-identical; refusal caps unchanged | low (one worker file + client) | 2 | phone row as in async Row 1 item 4 (gap probe, 128 MiB t=3, n=3) |
| 4 | F9: per-row `findScrollRoot` walk (`getComputedStyle` per ancestor, `nearViewport.svelte.ts:108-118`) called per chat row via `cardAnimationHold` (`Chat.svelte:730`, `ShellMessage.svelte`) | 1.1 s in one 4x PC profile of a chat reload (bottleneck-hunt F9, line 106); phone not measured | INFERENCE: most of that on chat open/boot-into-chat; none on Home (no `nearViewport` user on Home) | none | fewer forced style recalcs | DOM only; all hosts | none | none | low (cache the root per list/parent; fail-open kept) | 1 | pcA R0 4x cells + Note 9 chat-open long tasks |
| 5 | `checkNewFormat` duplicate per-character pass on proxies (phase1 P1) | 138-145 ms before Home (phase1 P0 table line 86, Add.2 line 119) | INFERENCE: part of 140 ms | small down (fewer proxy reads) | less pre-Home CPU | all hosts | load order, dirty tracking (critical) | none | medium | 2 | p0c marks `checkNewFormat` span, n=5 |
| 6 | Bootstrap eager imports and post-load sweeps after the first Home frame (`bootstrap.ts` 88 imports in lines 1-87) | 172 ms unattributed `loadData` to `store2Reads` (Add.2 line 110) + its share of the graph bytes (S0) | INFERENCE: unknown until S0; the measured sync parts of the update check, plugins and sweeps are only about 12-20 ms (P0 lines 85, 88, 95) | down (INFERENCE) | less pre-Home eval | all hosts | boot order before the first save (phase1 C9/C11, line 51): critical | none | medium (order-sensitive) | 2 | p0c marks + S0 inventory |
| 7 | `previousOfTree` after the first Home frame; the first save waits for it (MC-9722) | 97 ms inside the store read (Add.2 line 116), not moved by #881 | INFERENCE: up to 97 ms before Home | none | moves 97 ms after paint | all hosts | durability: the first save's reuse decisions depend on it (critical) | none | medium | 2 (Opus, MC-9722) | p0c marks; save-after-boot correctness tests |
| 8 | Tokenizer in a worker that terminates after idle (MC-9727) | 31.25 MB wasm + 5.7 MB native kept after the first send (bottleneck-hunt F5, INFERRED tiktoken); `tokenizeChat` up to 1,556 ms (F6), now cached per text (#1508) | INFERENCE: about 37 MB back after idle; the next send after termination pays the wasm and vocab reload; the main-thread win mostly already taken by #1508 | down after termination; up by a worker isolate while active | off-thread wasm | worker on all hosts; 3 tokenizer libraries | none | none | medium (worker protocol; idle timer) | 1 | heap/PSS after first send and after idle; send push-to-request row |
| 9 | ChroMemory used-store residency: release the stores a send used after N minutes idle, not when the chat closes (MC-9723) | +84.6 MiB renderer PSS at idle with prefetch (owed-rows #930, n=1 per arm); prefetch already gated to hybrid and released if unused (`shadow.ts:216-245`) | INFERENCE: up to about 85 MiB per hybrid chat back once it has been idle for N minutes; the first send after a release pays about 0.8-1 s again (MC-5075: 468/657 vs 1419/1434 ms) | down after the idle release | none | all hosts | critical (Gate 1 F-1): persisted-vector write lifecycle. Today's release path queues the persist fire-and-forget and then disposes and deletes the key (`shadow.ts:239-241`; `requestPersist` returns void, `vectorPersist.ts:601-610`); a used store normally holds unpersisted vectors, so the release must complete the persist before the key leaves `denseStores` (I-8) | none | medium (idle timer per store; awaitable persist outcome; release cancel on reuse) | 2 (Opus, `opus-reviewer`) | PSS before/after the idle window on a hybrid chat; first-send latency after a release |
| 10 | Tauri asset compression off (A/B) and removal of unused `tiktoken-rs` | about 350 ms module-graph fetch span (Add.2 line 106); every embedded asset is brotli-decompressed per request (`tauri-utils-2.10.1/src/assets.rs:167-176`, default feature `compression`, `tauri-2.12.1/Cargo.toml:84-86`) | INFERENCE: tens of ms on boot (off the JS thread already); binary/APK size grows | none | none (Rust thread) | Tauri only; no JS twin needed; web/Node unaffected | none | none | low (Cargo features) | 2 (Tauri platform/build config) | two APKs, home-bench warm and cold cells n=5 interleaved, APK size; outcome decided on the data (D6, open, asked by the T9 session) |
| 11 | Import/export CPU stages to workers (gunzip, msgpack decode, zip assembly) | not measured on phone (D-301 export rows owed, evid-result §e) | INFERENCE | none (transient) | relief during import/export | workers on all hosts | .bin/.rtb format, MC-223/774/3074 (critical) | none | medium per stage | 2 per stage | measure the stage split first (MEASURE build, phone 2) |
| 12 | store2 digest-only worker (F2 step 2) | phone idle verdict slot after #1504: `decisionMs` median 53-55 ms, max 269-286 ms (`Findings-2026-12-08-dev-p2b.md:59-66`); JS SHA-256 about 18 ms per 2 MiB (async Row 1 item 1) | INFERENCE: small | none | small | worker on all hosts | snapshot instant, dirty tracking (critical) | none | medium | 2 | only if S0 shows large-library verdict slots |
| 13 | Trim `core-js/actual` (`src/main.ts:2`) to targeted polyfills | eager bytes unknown (S0) | INFERENCE | down (INFERENCE) | less eval | desktop engines (WebKitGTK, WKWebView) may need polyfills | none | none | medium (minimum-engine policy, D9, open, asked by the T11 session) | 1 | S0 inventory; desktop smoke on each engine |

Not recommended:
- Whole store2 encode in a worker: needs a plain snapshot clone of the reactive tree at the snapshot instant (inv-result §1). INFERENCE: the clone costs about as much as the encode. Critical contracts.
- Boot JSON parse in a worker: the parsed tree is cloned back at about parse cost (INFERENCE). Native parse returns JSON across the bridge anyway.
- Lorebook scan offload: reads live state and runs Lua and plugin hooks. F1 already memoised it (#1503).
- DOMPurify in a worker: it needs `window` (`parser.svelte.ts` instance per config, inv-result §7), and no DOM implementation is shipped. A non-DOM sanitizer would be a security-enforcement rewrite. Possible instead: sanitize less often. The partial-tail variant was rejected in #1509 (`Agents/stages/1509/STAGE_HANDOFF.md:11`).
- Chunk merging (MC-4254).

## Native Rust candidates

Policy (MC-9720): workers first. Rust only where no JS twin is needed (build flags) or where native already owns the bytes. The recommendations below follow it.

| Candidate | Cross-platform cost | What Node server / plain web run instead | Recommendation |
|---|---|---|---|
| Asset compression off (rank 10) | none: build feature, Tauri only | unchanged (browser HTTP + cache) | A/B worth one ticket; decide on data (D6, open, asked by the T9 session) |
| Remove unused `tiktoken-rs` (`src-tauri/Cargo.toml:22`; 0 uses in `src-tauri/src`, inv-result) | none | n/a | fold into the rank-10 ticket; build-time hygiene only |
| Argon2id via an `argon2` crate | new crate plus a command; hash-wasm stays for the Node server and as the reader of every host | hash-wasm (JS) | not worth it: a worker (rank 3) gives the same UI relief with one implementation (MC-9720). Native could move the 128 MiB peak out of the renderer, but only if renderer memory is shown to be the crash cause (R-5) |
| Tokenizing via `tiktoken-rs` | parity with `@dqbd/tiktoken` unverified; covers only the tiktoken encodings, not Gemma/web-tokenizers | the JS libraries | not worth it; a worker covers all hosts (MC-9720) |
| store2 digest/CRC/frame natively | bytes cross the bridge as base64 strings at about 190 ms per MiB (async Row 1 item 2) against 18 ms per 2 MiB in JS; a byte-identical twin is needed for the Node server | JS codec | not worth it |
| Boot JSON parse natively | result crosses as JSON; no gain | JS | no |
| ChroMemory vectors held natively | second index implementation; the Node server would need a server-side twin | JS store | not now (MC-9720); only if R-5 shows renderer memory is the crash cause, and as a separate design |
| More of .bin import/export natively | the format twin must stay byte-identical with the JS path (MC-175/223) | JS path | only per stage after the rank-11 measurement, and only where native already owns the bytes (MC-9720); the existing "native moves bytes, page decides" split (`native_export.rs:1-6`) stays |

## Ticket backlog

| Stage | Ticket | Scope | Tier | Session model | Depends on | Verifying measurement | #1287? |
|---|---|---|---|---|---|---|---|
| S0 | T0a Boot phase breakdown on current main | build current main, list modulepreload chunks and sizes; p0c-equivalent marks kept in the code behind `MEASURE` and compiled only into the MEASURE build (MC-9724); warm and cold cells; boot JS heap and per-phase PSS | 1 | Sonnet | none | Note 9 phone 1, 1000-char shelf, n=5 | decides |
| S0 | T0b Cold-gap and idle-task attribution | split the about 1.4 s cold-vs-warm gap; attribute the 75-85 ms task every 2.1 s on a 965-char library (owed-rows A2, line 66; build before #1504) | diagnostic | Opus (cause unclear) | T0a build | cold-start.ps1 n>=5, CDP trace | decides |
| S1 | T1 Lazy locale tables | `lang/index.ts` async loader. `setDatabase` stays synchronous (`database.svelte.ts:86`; its `changeLanguage` call at :783 only applies a table that is already loaded, never awaits). Only the browser language is prefetched in parallel with the store read, because the saved language is known only after that read. When the saved language differs, its table is loaded and awaited before `setDatabase` is called and before the first Home paint, not inside `setDatabase`. The call order before the first save is unchanged. The other call sites (language settings, welcome flow, shell settings, production boot UI) await the loader. A failed locale chunk shows English silently (no alert) and retries on the next language change or reload; the saved language setting is not changed (MC-9725) | 1 | Sonnet | T0a for the baseline only; may start before it (F-3) | eager bytes; warm boot n=5 | contributes |
| S1 | T2 Lazy App surfaces | dynamic import for the listed surfaces with the Studio-style failure path; the one-time first-open chunk load is accepted (MC-9726) | 1 | Sonnet | T0a for the baseline only; may start before it (F-3) | same + Settings first-open | contributes |
| S1 | T3 F9 scroll-root cache | resolve the scroll root once per list/parent; keep fail-open | 1 | Sonnet | none | 4x chat reload profile; phone chat open | no (chat) |
| S1 | T4 Argon2id worker Kdf | worker `Kdf` + fallback; same params, bits and caps | 2 | Opus (security enforcement) | none | phone gap probe | no |
| S2 | T5 Boot pass trim | `checkNewFormat` single pass; bootstrap import deferral with unchanged call order before the first save | 2 | Opus (critical, multi-subsystem) | T0a | p0c marks n=5 | contributes |
| S2 | T6 `previousOfTree` after Home | compute it after the first Home frame; the first save waits for it (MC-9722) | 2 | Opus (MC-9722) | T0a | p0c marks; save correctness | contributes |
| S3 | T7 Tokenizer worker with idle termination | worker host for all 3 libraries; same counts; the worker terminates after an idle period and the next call starts a new one (MC-9727) | 1 | Sonnet | none (MC-9727 settled) | heap after send/idle; send row | no |
| S3 | T8 ChroMemory residency release | release the stores a send used after N minutes idle; leaving the chat does not release them (MC-9723). Changed contract: persisted-vector write lifecycle (ordering of the release persist against dispose, key removal and the next read or write of the same chat). Its own designer plan with real-store fixtures (MC-329) before Gate 1; implementation reviewed by `opus-reviewer` with that contract and the F-1 failure scenarios named | 2 | Opus | none (MC-9723 settled); its own designer plan | PSS before/after the idle window; first send after a release | no |
| S3 | T9 Asset compression A/B + drop `tiktoken-rs` | Cargo features; APK A/B. `src-tauri/Cargo.lock` is untracked (F-4): the session reads the lock of the build that makes the APKs, not the main checkout's copy | 2 (Tauri config; no critical contract) | Sonnet | D6 (open: the T9 session asks it with the A/B data) | two APKs, boot cells, size | contributes (small) |
| S4 | T10 Import/export stage split, then workers | measure first, then one stage per ticket; workers first (MC-9720) | 2 | Opus | measurement | MEASURE build phone 2 | no |
| S4 | T11 core-js trim | targeted polyfills | 1 | Sonnet | T0a, D9 (open: the T11 session asks it with the S0 bytes) | inventory + desktop engines | small |

Order: S0 first where possible. T1 and T2 need T0a only for their baseline; they may start before it, and T0a then gives their baseline (known limitation, F-3). T3, T4, T7 and T8 depend on nothing in S0. S1 tickets are disjoint files and can run in parallel (T1 `src/lang/index.ts` + call sites; T2 `src/App.svelte`; T3 `src/ts/gui/nearViewport.svelte.ts`; T4 `src/ts/drive/rtb/sealed/*`). T5 and T6 both touch boot order, so they run one after the other. T7 and T8 are no longer waiting on a decision; T8 waits on its own designer plan and Gate 1. #1287 stays parked; after S0 and S1 its bar is restated from the measured data, for example "Home shell paint under X s warm on the Note 9" with the library rows allowed after paint (MC-9721).

## Expected files (per ticket, leads only)

T0a: `src/ts/process/memory/measureFlag.ts` (reused, not changed), mark sites in `src/main.ts`, `src/ts/bootstrap.ts`, `src/ts/storage/database.svelte.ts`, `src/ts/storage/store2/bootDispatch.ts`. T1: `src/lang/index.ts`, `src/ts/storage/database.svelte.ts` (call at :783; `setDatabase` stays synchronous), the boot caller that awaits the saved language before `setDatabase`, `src/ts/storage/store2/ui/productionBootUi.ts` (:50), `src/lib/Others/Welcome/welcomeFlow.svelte.ts`, `src/ts/setting/languageSettingsData.svelte.ts`, `src/ts/setting/languageShellSettingsData.ts`, lang tests. No locale content changes. T2: `src/App.svelte`, `App.*.svelte.test.ts`. T3: `src/ts/gui/nearViewport.svelte.ts` + tests. T4: `src/ts/drive/rtb/sealed/kdf.ts`, new worker + client, call sites (`sealWriter.ts`, `decryptingSource.ts`) only if the default changes. T5/T6: `src/ts/bootstrap.ts`, `src/ts/storage/database.svelte.ts`, `src/ts/storage/store2/bootDispatch.ts` (:337), `previousOfTree.ts`, save loop start. T7: `src/ts/tokenizer.ts`, new worker + client. T8: `src/ts/process/memory/chroMemory/shadow.ts`, `src/ts/process/memory/chroMemory/vectorPersist.ts` (an awaitable persist outcome: `requestPersist` returns void, and the promise of `enqueue` resolves even when the gate only remembered the op, `vectorPersist.ts:445-460,601-610`), tests beside `tests/vectorPersist.test.ts`. T9: `src-tauri/Cargo.toml` (and the APK build's untracked `Cargo.lock`, read only).

## Invariants and compatibility

- I-1: No change to any persisted format, key or commit order in S1 or S3. T5/T6 keep "boot mutations before the first save, first save after the last boot mutation" (phase1 line 51). T6 adds: no store2 commit starts before `previousOfTree` is ready, and the first save's reuse decisions equal those of the current order (MC-9722). T8 changes no vector format; it changes only when a release persist runs relative to dispose and key removal (I-8).
- I-2: The KDF output is bit-identical for every accepted `{m,t,p}`, and the caps in `policy.ts` are unchanged (monotonic rule, `policy.ts:5-8`).
- I-3: Token counts are identical per text and config (`tokenCountCache` keys unchanged). This holds across a worker termination and restart (MC-9727).
- I-4: Every lazy chunk has a load-failure path that leaves a usable screen (Studio pattern). A locale chunk that fails shows English silently, retries on the next language change or reload, and never rewrites the saved language setting (MC-9725). `setDatabase` stays synchronous, and the call order before the first save is unchanged (F-2).
- I-5: Worker paths keep a main-thread fallback with the same output (the stubPack/assetHash pattern).
- I-6: MC-175/223/774/350 untouched: no change to .bin/.rtb reading or writing in S1-S3.
- I-7: Phase marks are absent from a production build made without `VITE_RISU_MEASURE=1` (MC-9724). `MEASURE` is also true in dev (`measureFlag.ts:9`).
- I-8 (MC-9723, safety per Gate 1 F-1): A ChroMemory store is released only after N minutes without use, never on chat exit and never while a send holds it. The release persists a snapshot of the store and awaits the outcome. Until that persist has actually written (not merely queued, and not remembered by a gated page or a hold), the key stays in `denseStores` and the store stays undisposed. A send that arrives in that window reuses the same live store and cancels the release. A gated or failed persist leaves the store resident, and the release is retried later. Consequences:
  - (a) A send during or after a release sees every vector persisted so far: the live store holds them, or the disk does.
  - (b) The persist completes before the key leaves `denseStores`.
  - (c) No fresh store for the same chat is built while an older snapshot of that chat is still queued. So an older snapshot never overwrites a newer one, and the newer store's persist is never skipped by the head-generation check (`vectorPersist.ts:555`).
  - (d) App kill between the release decision and persist completion: the store is still resident, so vectors not yet written are lost from disk and re-embedded on the next send. Chunks are written before the head (`vectorPersist.ts:569-579`), so the persisted folder stays readable at its previous head. This is a stated limitation, equal to today's exposure of any unpersisted vector.
- I-9: The tokenizer worker is never terminated with a request in flight. A call during the idle window resets the timer (MC-9727).

## Acceptance scenarios and required tests (per ticket; all DESIGNED, NOT DEMONSTRATED)

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| A0 | T0a: a production build without `VITE_RISU_MEASURE=1` contains no phase-mark labels | compatibility guard (passes before, since main has no marks; must still pass after) | n/a | real `vite build` output, string search for the mark labels |
| A1 | T1: eager graph does not contain non-active locale tables | regression reproducer | main 8ababbf11: a build-graph test (Vite manifest or import-graph check of `src/lang/index.ts`) finds static imports of 7 locales; fails | real `vite build` manifest |
| A2 | T1: after a language switch every key resolves as before (merge over English) | compatibility guard (passes before and after) | n/a | the real locale files |
| A3 | T1: boot in `ko` shows Korean at first Home paint; `setDatabase` returns synchronously and is called after the saved language's table has loaded | compatibility guard | n/a | component test with the boot language set |
| A3b | T1: a rejected locale import shows English, raises no alert, keeps the saved language setting, and the next `changeLanguage` or boot re-attempts the import | guard of the new failure rule (no pre-fix base: the loader does not exist on main, and a missing-export failure does not qualify as a reproducer); mutants M7-M9 prove it | n/a | throwing dynamic-import mock for one locale, alert spy |
| A4 | T2: Settings opens; a failed chunk closes it and reports | compat guard + reproducer for the failure path, as for Studio | main: no failure path exists for Settings; the throwing-import test fails | throwing dynamic-import mock |
| A5 | T3: a row list with N rows calls `getComputedStyle` O(depth), not O(N x depth) | regression reproducer | main: spy count grows with N; fails | happy-dom list, spy (no layout claim) |
| A6 | T4: worker KDF equals `deriveKek` and `sealedReference` on the vectors | compatibility guard | n/a | `rtbGoldens/v1-sealed-small.rtb` (real export) |
| A7 | T4: no Worker or a throwing Worker falls back to the main thread with the same key | compatibility guard | n/a | missing/throwing Worker |
| A8 | T5/T6: a mutation during the deferred window is saved; the first save's reuse equals the pre-change result | reproducer DESIGNED per the T5/T6 plan | to be named by the T5/T6 designer | store2 fixtures built by the real writer (MC-329) |
| A8b | T6: a save requested after the first Home frame but before `previousOfTree` is ready does not commit until it is ready | reproducer DESIGNED per the T6 plan | to be named by the T6 designer | store2 fixtures built by the real writer (MC-329) |
| A9 | T7: counts equal the main-thread tokenizer for each library | compatibility guard | n/a | fixed strings, 3 libraries |
| A9b | T7: after the idle period with no call the worker is terminated; the next call starts a new worker and returns the same counts; a call in flight or arriving inside the window prevents termination | guard of the new idle rule (no pre-fix base: no worker on main); mutants M10-M11 prove it | n/a | fake timers, Worker stub recording `terminate` |
| A10 | T8: leaving a hybrid chat keeps its used store; after N minutes without use the store is persisted then disposed; a use inside the window resets the timer; a store held by a send in flight is not released | guard of the new release rule (the timer does not exist on main; today a used store stays, `shadow.ts:232`); mutants M12, M14, M15 prove it | n/a | real-store fixture (below), fake timers |
| A10b | T8, F-1 (send during release): with the release persist held mid-write, a send to the same chat reuses the same store object, finds every vector it held, and the release is cancelled (store not disposed, key present) | guard of the new rule; M17 proves it | n/a | real-store fixture with a deferred write on the memory byte store |
| A10c | T8, F-1 (send after release): after the release persist completed and the store was disposed, a send builds a new store whose real `loadVectors` returns every vector the released store held; nothing is re-embedded | guard of the new rule; M19 proves it | n/a | real-store fixture; embedder spy counting calls |
| A10d | T8, F-1 (ordering): while the release persist is held, `denseStores` still has the key and the store is undisposed; the key leaves `denseStores` only after the persist resolved as written | guard of the new rule; M13, M20 prove it | n/a | real-store fixture with a deferred write |
| A10e | T8, F-1 (no older-over-newer): release, then a send adds vectors to the chat and persists; the final disk head is the newer generation and holds the union; the newer persist is not skipped by the head-generation check | guard of the new rule; M20 proves it. If the T8 designer folds in the LRU eviction path (Open items), the same scenario against eviction becomes a regression reproducer: base main 8ababbf11, expected failure that the newer store's persist is skipped (head generation moved by the older queued snapshot) or its load misses the evicted vectors. DESIGNED, NOT DEMONSTRATED (inference from `shadow.ts:194-203` and `vectorPersist.ts:555,616-638`) | see class | real-store fixture with a deferred write; `DENSE_CHAT_CAP + 1` chats for the eviction variant |
| A10f | T8, F-1 (gated persist): with the page hidden or a persist hold active, the idle timer fires but the store is not released; after the gate opens the release completes | guard of the new rule; M18 proves it | n/a | real-store fixture; `holdVectorPersist` or a hidden-document stub |
| A10g | T8, F-1 (app kill, limitation): a kill while the release persist is mid-write leaves the disk at its previous readable head; the next load returns the vectors of that head | diagnostic (documents the stated limitation in I-8 (d); may pass before and after) | n/a | real-store fixture; the deferred write is abandoned and the module state reset (`resetVectorPersistForTests`) before a fresh `loadVectors` |

T8 real-store fixture (MC-329): vectors are embedded into a `DenseStore` and written by the real `requestPersist`/`runPersist` path into `createMemoryByteStore()` (`src/ts/process/files/tests/memoryByteStore`), injected as the app store the way `tests/vectorPersist.test.ts` does; reads go through the real `loadVectors`. A deferred-write wrapper around the memory store holds a chunk or head write to create the in-flight windows. No hand-built chunk or head bytes.

Mutants to kill (designed): M1 restore one static locale import (A1 fails); M2 skip the English merge for a lazy locale (A2 fails); M3 drop the Settings failure handler (A4 fails); M4 remove the scroll-root cache (A5 fails); M5 worker passes `t` as `p` or drops `m` (A6 fails); M6 fallback returns an empty key (A7 fails); M7 the locale failure path raises an alert (A3b fails); M8 the rejected import promise is cached, so no retry (A3b fails); M9 the failure path writes `en` to the saved language setting (A3b fails); M10 the tokenizer worker is never terminated (A9b fails); M11 the idle timer is not reset by a call, or fires with a request in flight (A9b fails); M12 used stores are released on chat exit (A10 fails); M13 the store is disposed before the release persist has written, as in today's fire-and-forget path (A10d fails); M14 a use does not reset the idle timer (A10 fails); M15 a store held by a send in flight is released (A10 fails); M16 a phase mark not guarded by `MEASURE` (A0 fails); M17 a send during the release builds a fresh store instead of reusing the live one and cancelling the release (A10b fails); M18 the release treats a gated (remembered) persist as written and disposes (A10f fails); M19 the release persist passes no snapshot, so the disposed store persists nothing (A10c fails); M20 the key is removed from `denseStores` before the persist resolves while dispose still waits (A10d and A10e fail). T6 mutants (the save not waiting for `previousOfTree`) are named by the T6 designer against A8b. The T8 designer may refine M13 and M17-M20 against its own plan but may not drop the F-1 scenarios they cover.

## Risks and what would invalidate the ranking

- R-1: S0 shows a different split on current main (more or fewer than 164 chunks, a different read share). Ranks 1, 2, 5-7 move with it.
- R-2: Vite may still modulepreload a lazily imported chunk when another static importer shares it. The Nov-5 dist preloads `backuplocal` although `main.ts:48` imports it dynamically (inv-result §8, UNCERTAIN). Each lazy ticket must show the chunk gone from `index.html` modulepreload, or the payoff is nil.
- R-3: Fewer eager bytes may not shorten compile time proportionally. MC-4254 showed bytes-to-time is not linear. Only device rows count.
- R-4: Single device (SM-N960N, Android 10, WebView 156), n=3-5, boot spread 65-150 ms. Gains under about 100 ms are unresolvable (evid-result caveats).
- R-5: The WebView crash cause is unmeasured. If crashes come from GPU/compositor memory (flings add 45-60 MiB, owed-rows A3) or total-process LMK pressure, the JS-heap levers help less. Moving memory to Rust relocates it rather than removing it (INFERENCE).
- R-6: Workers add an isolate per worker in the same renderer (INFERENCE). Ranks 3 and 8 help memory only if the worker is terminated; rank 8 terminates after idle (MC-9727).
- R-7: Boot-order tickets (T5/T6) risk durability. They are Tier 2 with `opus-reviewer`, and the named failure scenario is a boot mutation saved after (or not before) the first commit. For T6 it is also a first save that commits before `previousOfTree` is ready (MC-9722).
- R-8: The cold 1.4 s gap may be outside the app's reach (WebView process spawn, no code cache for intercepted responses: INFERENCE). If so, the cold bar is bounded by the platform.
- R-9: Whether `if (MEASURE)` blocks are removed from a production bundle depends on Rollup folding the imported constant (INFERENCE). A0 decides; if it fails, T0a uses `import.meta.env` directly at the mark sites.
- R-10: T8's failure scenario (Gate 1 F-1): a release that queues the persist and then disposes and deletes the key lets an immediate send build a fresh store that reads the disk before the queued write lands (missed vectors, re-embed cost), or lets the older queued snapshot move the head generation so the newer store's persist is skipped (vector loss on disk). I-8 and A10b-A10f close it. Trade-off: the persist gate defers writes while the page is hidden (`vectorPersist.ts:437`), and I-8 keeps the store resident until the persist writes. So a phone that sits in the background releases nothing until the page is visible again, and the memory payoff of rank 9 is smaller for that usage (INFERENCE).

## Premises

| Premise | Status |
|---|---|
| All 8 locales are statically imported; 7 `changeLanguage` call sites | REOPENED (`src/lang/index.ts:1-44`, re-read for v3; grep) |
| `setDatabase` is synchronous and calls `changeLanguage(data.language)` | REOPENED for v3 (`src/ts/storage/database.svelte.ts:3,86,783`); the caller count (11) is from Gate 1, not re-counted |
| HomeShell is mounted inside `DefaultChatScreen`; ChatScreen and Sidebar render on Home | REOPENED (`DefaultChatScreen.svelte:32,644`; `App.svelte:296-313`) |
| `nearViewport` users: chat rows via `cardAnimationHold`, SelectCharCard, LongTextField; none on Home | REOPENED (grep; `cardAnimationHold.ts:189`) |
| Argon2id on the main thread; defaults 128 MiB t=3; fresh wasm instance per call | REOPENED (`kdf.ts`, `policy.ts:11-16`, hash-wasm 4.12.0 source) |
| F1-F8 closed COMPLETED; F2 fix f13cfb0f2; phone idle row after fix | REOPENED (gh; git log; dev-p2b lines 57-66) |
| Tauri compression default and per-request brotli | REOPENED in the main checkout's untracked `src-tauri/Cargo.lock` (tauri 2.12.1, tauri-utils 2.10.1). The APK build's own lock was not checked; T9 reads it (known limitation, F-4) |
| Prefetch gated to hybrid and released if unused; a used store stays | REOPENED (`shadow.ts:207-245`, re-read for v3) |
| Release and LRU eviction queue the persist fire-and-forget, then dispose and delete the key | REOPENED for v3 (`shadow.ts:194-203,233-245`) |
| Persist ops run on one serial chain; a gated op is remembered and its `enqueue` promise still resolves; `runPersist` skips when the head generation differs from the source's; chunks are written before the head; `loadVectors` reads off the chain | REOPENED for v3 (`vectorPersist.ts:434-460,530-579,616-638`) |
| Existing ChroMemory persistence tests use `createMemoryByteStore` injected as the app store | REOPENED for v3 (`tests/vectorPersist.test.ts:12-19,60-67`) |
| A `MEASURE` flag exists: true in dev and in a `VITE_RISU_MEASURE=1` build | REOPENED for v2 (`src/ts/process/memory/measureFlag.ts:8-9`) |
| Maintainer decisions MC-9720..9727 | INHERITED from answers.md (AskUserQuestion record of 2026-12-08); MC entries themselves not read |
| Phase numbers, cold/warm cells, PSS, long tasks, #881 desktop delta | INHERITED FROM SIZING (evid-result), spot-checked in phase1 lines 81-126 and owed-rows line 66 |
| Existing Tauri commands, crates, save-loop internals, eager-chunk sizes (Nov-5 dist) | INHERITED FROM SIZING (inv-result) |

## Maintainer decisions (2026-12-08)

Asked by the #1619 session with AskUserQuestion; IDs from answers.md.

- MC-9720 (D7, native route policy): workers first. Rust only where no JS twin is needed (build flags) or native already owns the bytes. Effect: the Native Rust table recommendations stand; T10 stages go to workers; Rust stays limited to T9's Cargo features.
- MC-9721 (D8, #1287): it stays parked; the bar is restated from measured data after S0 and S1. Effect: no ticket targets 1 s; the T0a and S1 rows feed the restated bar.
- MC-9722 (D4, durability): `previousOfTree` may run after the first Home frame; the first save waits for it. Tier 2, Opus. Effect: T6 proceeds; I-1 and R-7 extended; A8b added.
- MC-9723 (D5, memory vs latency): ChroMemory used stores are released after N minutes idle, not on close and not kept resident. This stays the product ruling. Effect (revised in v3 per Gate 1 F-1): T8 is Tier 2, Opus, with its own designer plan; I-8, A10-A10g, M12-M15 and M17-M20 carry the persist-ordering safety requirements. The T8 plan states N and its basis.
- MC-9724 (D1): boot phase marks stay in the code, compiled only into the MEASURE build. Effect: T0a is Tier 1; I-7, A0, M16 and R-9 added.
- MC-9725 (D2): a locale chunk that fails to load shows English silently and retries on the next language change or reload. Effect: T1 scope, I-4, A3b and M7-M9.
- MC-9726 (D3): a one-time first-open chunk load for the lazy App surfaces is accepted. Effect: T2 proceeds as scoped.
- MC-9727 (D10): the tokenizer worker terminates after idle. Effect: T7 has no pending decision; I-3, I-9, A9b, M10-M11 added. The T7 plan states the idle period and its basis.

## Gate 1 dispositions

| Finding | Disposition | Where folded |
|---|---|---|
| F-1 SUBSTANTIVE: T8 changes the persisted-vector write lifecycle; Tier 1 was wrong | ADDRESSED | Rank 9 (persistence risk, tier 2), T8 row (Tier 2, Opus, own designer plan, real-store fixtures, `opus-reviewer`), Expected files (T8 adds `vectorPersist.ts`), I-8 (a)-(d), A10-A10g with the real-store fixture, M13 reworded, M17-M20 added, R-10, Premises, MC-9723 effect. The product ruling MC-9723 is unchanged. The app-kill case is stated as a limitation (I-8 (d), diagnostic A10g). The same fire-and-forget pattern in LRU eviction is an open scope item for the T8 designer |
| F-2 EDITORIAL: `setDatabase` must stay synchronous | ADDRESSED | T1 row, rank 1 maintenance, Expected files T1, I-4, A3 |
| F-3 EDITORIAL: T1/T2 need T0a only for a baseline | ADDRESSED as a known limitation | Rank 0 payoff note, T1/T2 "Depends on", Order paragraph |
| F-4 EDITORIAL: `src-tauri/Cargo.lock` is untracked | ADDRESSED as a known limitation | T9 row, Expected files T9, Premises (Tauri compression row) |

## Open items

- D6 (size vs speed, Tauri asset compression), still open and data-gated: (a) run the A/B, then decide on measured boot and APK-size numbers; (b) leave it on and drop the lever. The T9 session asks it with the A/B data.
- D9 (compatibility, `core-js/actual`), still open and data-gated: (a) keep it until S0 shows its bytes matter; (b) set a minimum engine for each desktop WebView and switch to targeted polyfills. The T11 session asks it with the S0 bytes.
- The idle periods (N for T8, the T7 idle timeout) are stated by each ticket's plan. If a value cannot be grounded in measurement, that session asks the maintainer.
- T8 scope (not a product question): LRU eviction in `denseStoreFor` (`shadow.ts:194-203`) uses the same queue-then-dispose pattern that F-1 names. Recommended: the T8 designer writes the A10e eviction variant as a reproducer against main. If it fails there, fold the eviction path into T8 as a shared-cause correction recorded under MC-091. If it does not fail, leave eviction alone and say so in the T8 plan.

Survey needs: none. T5/T6 and T8 each need their own designer plan with real-writer or real-store fixtures (MC-329) before Gate 1.

Artifacts: this file only.
