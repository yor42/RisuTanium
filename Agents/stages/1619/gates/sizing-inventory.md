STATUS: COMPLETE with UNCERTAIN items (no runtime profiling done; read-only static trace)

# #1619 investigation: main-thread work and offload options

Scope: worktree C:/Projects/RisuAI/.claude/worktrees/1619-design (origin/main 8ababbf11), static read only. No profiling, no build. Paths below are relative to that worktree unless prefixed. Nothing written in the repo.

## Summary

- REFUTED premise A: Argon2id is NOT in a worker. `src/ts/drive/rtb/sealed/kdf.ts:1,20` calls hash-wasm `argon2id` directly; callers `sealWriter.ts:68` and `decryptingSource.ts:260` use `deps.kdf ?? deriveKek`. No Worker is created for it (worker list below). I found no #931 text in `Agents/` (grep for "argon2" in Agents/**/931, Maintainer-Context.md, mc/*.md: 0 matches), so the "#931 worker leaves UI unblocked" finding is UNCERTAIN and not source-backed here.
- REFUTED premise B: a Rust tokenizer exists. `src-tauri/Cargo.toml` lists `tiktoken-rs = "0.4.0"` but `grep tiktoken src-tauri/src` returns 0 matches: the crate is a declared, unused dependency.
- REFUTED premise C: store2 hash/encode is partly native. store2 encode, CRC32 and SHA-256 are JS on the page; Rust only writes durably (`src-tauri/src/store2_put_batch.rs:1-14`, `store2_gate.rs:1-16`). The one native hash is SHA-256 of a picked asset (`native_asset.rs:1-6`, crate `sha2` in Cargo.toml).
- Existing workers are few and all fall back to the main thread: assetHash, stubPack (fflate deflate), studioStore, themePack judge, pyworker, Monaco, pdfjs. The first two are reusable patterns (post/transfer + inline fallback).
- Already designed to be cooperative on the main thread: the save pass yields (`store2/saveLoop.ts:1411-1433`, `storage/saveYield.ts`), and `assetHash.sha256Hex` yields every ~50 ms of work (`assetHash.ts:23`).
- Boot graph: `main.ts` statically imports `./ts/bootstrap` (88 static imports incl. plugins, translator-free), and `App.svelte` statically imports ChatScreen, SettingsSurface, GridCatalog, Sidebar, RealmPopUp, etc. All 8 locales are statically imported in `src/lang/index.ts:1-9`. Only Studio is lazy (`App.svelte:112-114`).

## Existing off-thread inventory (item 9)

`new Worker`/`?worker` (grep over src, count 9 sites):
- `src/lib/Others/MonacoEditor.svelte:6-10` Monaco json/css/html/ts/editor workers (editor only).
- `src/ts/drive/stubPackClient.ts:102` -> `stubPackWorker.ts` (fflate `deflateSync` level 1; exact-same-bytes main-thread fallback; client never rejects, 30 s timeout, `stubPackClient.ts:16`).
- `src/ts/studio/assets/assetHashJob.ts:70` -> `assetHash.worker.ts` (SHA-256; no transfer-list copy rule at `:105-110`; inline fallback `HASH_SLICE_BYTES` 256 KiB per checkpoint `:15`).
- `src/ts/studio/history/studioStoreProxy.ts:43` -> `studioStoreWorker.ts` (IndexedDB studio history).
- `src/ts/themePack/worker/spawnJudgeWorker.ts:6` -> `judgeWorker.ts`.
- `src/ts/process/scriptings.ts:2036` -> `pyworker.ts`; `scriptings.ts:4` Lua via wasmoon (`LuaEngine`, main thread).
- `src/ts/process/dynamicutils/pdf.ts:2`, `files/multisend.ts:161` pdfjs worker.
comlink: 0 matches. `vite.config.ts:74-76` sets `worker.format = 'es'`; `vite-plugin-wasm` is on (`:28`).

Tauri commands: 73 `#[tauri::command]` in 8 files (`lib.rs` 36, `folder_fs/commands.rs` 13, `native_export.rs` 10, `native_import.rs` 9, `native_measure.rs` 2, `export_append.rs`, `free_space.rs`, `native_asset.rs` 1 each). Registered list `lib.rs:793-866`: durable writes (`write_durable`, `put_assets_batch(_b64)`, `put_store2_units_b64`, `write_chunk(_raw)`, `store2_*`), reads (`get_assets_batch`, `read_store2_units`, `read_range(_text)`), `avatar_preview` (png/jpeg decode+downscale on native thread, `avatar_preview/*`), `native_import_*` (copy .bin assets, #1033), `native_export_*` (.bin writer, #1131), `native_asset_fill` (copy + SHA-256, #1145), `streamed_fetch`, `native_reply_*`, `folder_*` (incl. `folder_hash`).
Rust crates (Cargo.toml): `sha2 0.11`, `png =0.18.1`, `jpeg-decoder =0.3.2` (rayon), `base64`, `reqwest`, `tiktoken-rs` (unused). No zip, flate/zstd, argon2, aes, or msgpack crate is a direct dependency (fdeflate/inflate arrive transitively through png; Cargo.lock not read, so versions are not pinned here).
Node server: `server/hono/` (untracked dir in this checkout's git status; contents not read) plus `NodeStorage`/`nodeHttpStore.ts` (76 KB) on the page side.

## 1. store2 encode, hash, save

Where: encode in `storage/store2/saveEncoder.ts` (48 KB) via `codec/*` (`split.ts` 100 KB, `scoped.ts`, `reuse.ts`); pass control `saveLoop.ts` (150 KB). Frames/CRC32 `format/frame.ts:47-49`, canonical JSON `format/canonicalJson.ts`; unit digest `codec/reuse.ts:4,35` uses `Sha256` from `assetHash.ts`; bucket/shard CRC32 `codec/shard.ts:42`, `chat.ts:151`. Transport: `storage/tauriByteTransport.ts` (invoke at `:382,407,417`), `tauriStore2Batch.ts`, `store/tauriFilesStore.ts`, `store/nodeHttpStore.ts`. Commit protocol `store2/commit.ts` (65 KB).
Off-thread today: PARTIAL. Encode, hash and framing are on the page main thread, chunked with yields (`saveLoop.ts:1411-1433`, `saveYield.ts yieldByMessage/yieldToEventLoop`); the file write is native on Tauri (`store2_put_batch.rs`) and server-side on Node.
Move options: (a) worker for encode+digest of a snapshot; (b) Tauri command for digest/frame only; (c) no change, tune yield budget.
Per platform: worker feasible on all four hosts in principle (same bundle); Tauri command needs a separate web/Node path (Node server cannot call it; plain web has no store anyway) so a native digest implies a JS twin kept byte-identical (cost: dual maintenance + parity vectors `storage/tests/sha256Vectors.json`, `goldenVectors.ts`). Android WebView: worker memory counts in the same renderer process (INFERENCE, no source read).
Data crossing: the input is the live reactive `DBState.db` tree; `postMessage` would structured-clone it (full database, hundreds of MB class per `project-real-character-counts` scale in memory notes: UNCERTAIN) or require a pre-extracted plain snapshot. Output bytes are transferable.
CRITICAL CONTRACT: yes. Dirty-tracking dependencies (marks decide which blocks save; `saveLoop.ts` marks at `:1405-1409`, `characterSaveMarks.ts`, `dbWriteHook.ts`), durability/commit order (`commit.ts`, `store2_gate.rs` page-generation gate), persisted format/CRC (`format/*`), asset lifecycle. Reads of the reactive tree happen at the snapshot instant (`saveEncoder.ts:663-707` comments: live fields taken with the plain tree before any yield), so any worker design must keep that instant.
Size: large (>=8 files; saveLoop/saveEncoder/codec/transport + tests + a worker client). Digest-only worker: small (reuse.ts + assetHashJob-style port).

## 2. store2 read/decode at boot

Where: `bootstrap.ts:51-55,60` -> `store2/bootDispatch.ts` (42 KB), `boot.ts`, `baseContent.ts:223 decodeFrame`, `format/schema.ts:932-941` (`JSON.parse(TextDecoder.decode(payload))`), `codec/assemble.ts` (reassembly), legacy `legacy/binReader.ts:161`, `legacy/convert.ts:338`. Reads via `read_store2_units`/`read_range` (native) on Tauri, `nodeHttpStore.ts` on Node. Legacy `risuSave.ts` decode (`decodeRisuSave` imported `bootstrap.ts:32`).
Off-thread: NO for parse/assemble (JSON.parse is synchronous on the page); the byte read is async native/HTTP.
Options: worker parse of unit bytes returning JSON (clone of parsed tree costs again); lazy boot of only Home-needed data (cold storage already exists: `process/coldstorage.svelte`, `coldMemberRestore`); native parse impossible without a Rust JSON->JS bridge (invoke result is JSON anyway).
Platform: worker works everywhere; Tauri-command parse gives nothing (result crosses as JSON). Data crossing: parsed tree = same size as the live DB, clone-heavy.
CRITICAL CONTRACT: yes (persisted read, migration/first-life conversion, recovery classification `boot.ts classifyBoot`).
Size: large.

## 3. Tokenizing

Where: `src/ts/tokenizer.ts`: dynamic imports at `:268` (@huggingface/transformers GemmaTokenizer), `:280-298` (`@dqbd/tiktoken` wasm + cl100k/o200k json), `:339` (`@mlc-ai/web-tokenizers`), cache `tokenCountCache.ts`. Callers: 36 non-test files import `tokenizer` (count above), hot ones `process/index.svelte.ts`, `lorebook.svelte.ts:6,884,1043`, `scriptings.ts:21`, `memory/hypav2/3`, `cbs.ts`. Eager graph: tokenizer.ts has only `import type` for the heavy libs (`:1,2,10`), so tokenizer wasm and json load lazily on first use.
Off-thread: NO (main-thread wasm/JS). Rust `tiktoken-rs` is unused (0 hits).
Options: worker (wasm loads inside it; the vocab json 2.3 MB o200k, 1.1 MB cl100k in the Nov-5 dist `assets/`); Tauri command via the already-declared `tiktoken-rs` for Tauri only (does not cover Node/web hosts, so JS path stays; exact parity with `@dqbd/tiktoken` not verified: UNCERTAIN); lazy-load already done; defer counts.
Data crossing: strings in, token arrays out (`Uint32Array`/number[], `tokenizer.ts:83` return type), small.
Contract: none directly (counts only; `tokenCountCache` keyed by config). Lorebook budget decisions depend on counts (see 6).
Size: small-medium (tokenizer.ts + a worker + 36 callers unchanged since `encode` already async).

## 4. Import/export (.bin, .rtb, card png/charx, zip)

.bin read: `drive/binDatabaseStream.ts` (fflate Gunzip `:534,578`, CompressionStream check `:606`), store2 import `storage/store2/legacy/importStream.ts`, `importTree.ts`, `storeImport.ts`. .bin write/export inline: `drive/exportInline.ts:14` (fflate deflate/inflate) with the one existing worker offload (stubPack, `stubPackClient.ts`). Native: `native_import.rs` (assets only, header at `:1-5` says bytes never cross the bridge), `native_export.rs` (desktop .bin file writer; page produces sealed database and entries, Rust appends assets). .rtb: `drive/rtb/zip64Writer.ts`, `zip64Reader.ts`, `rtb/sealed/*` (AES-GCM through `crypto.subtle` or @noble/ciphers `aead.ts:5,52,79`, Argon2id kdf). Card/charx/zip: `process/processzip.ts` (29 decode/readFile matches), `characterCards.ts`, `studio/assets/portraitTextChunks.ts`, `process/utility/library/libraryRead/Import`, `themePack/intake.ts`.
Off-thread: PARTIAL. Native asset copy (Android/desktop), stub deflate worker, `crypto.subtle` AES-GCM is async/native; msgpack decode, JSON, gunzip(fflate JS), CRC, zip assembly, Argon2id run on the page.
Options: more worker stages (decode, deflate), more native entries (only for asset bytes today), streaming.
Platform: workers on all; native commands exist only on Tauri (desktop+Android), Node server import/export is page-side so a native path always needs a JS twin; plain web has no store.
Contract: YES. `.bin` upstream round trip and its named-warning omissions (MC-175/223/774, connection-key blanks MC-3074/3076), `.rtb` sealed format (`sealed/format.ts`), asset lifecycle, export closure/GC (`store2/rtb/*`).
Size: per stage small (1-3 files) but each stage touches a format reader/writer.

## 5. Argon2id (.rtb encryption)

Where: `drive/rtb/sealed/kdf.ts:1-30` hash-wasm `argon2id`, params `{m,t,p}` from the sealed header (`format.ts:19,355`; actual values not found in non-test code by my grep: UNCERTAIN). Comment `kdf.ts:16-19`: "one synchronous WASM call after the memory is allocated".
Off-thread: NO (confirmed by absent worker, see inventory). A synchronous wasm call blocks the page for its whole duration (INFERENCE from the comment; no timing taken).
Options: worker (hash-wasm runs in workers; self-contained, input password+salt, output 32 bytes: trivial clone). Tauri: no argon2 crate present; adding one means a Node/web JS twin must stay (restore on any host reading an .rtb).
Platform: worker on all four; allocation of `m` KiB inside the same renderer process on Android (INFERENCE); a worker allocation failure surfaces the same way (error), so memory-failure path is unchanged.
Contract: security/format: the KDF output must stay bit-identical (`kdf.ts` header, format version); injectable `Kdf` seam already exists (`kdf.ts:13`), so a worker `Kdf` can slot in without touching call sites.
Size: small (kdf.ts + worker file + fallback + tests).

## 6. Lorebook scan / prompt assembly

Where: `process/lorebook.svelte.ts:182 loadLoreBookV3Prompt` (async; awaits `tokenize` at `:884,1043`), parser `parser/parser.svelte.ts` (`risuChatParser`), `process/index.svelte.ts` assembly, `process/prompt.ts`, `triggers.ts`, `scriptings.ts` (Lua via wasmoon on main thread).
Off-thread: NO. It reads live `DBState`/chat state, runs CBS parser and Lua/plugins (functions, DOM dependent).
Options: defer/yield; tokenizer worker (item 3) removes only the tokenize part; moving the scan itself needs a plain-data snapshot (large, plugin hooks and Lua callbacks cannot cross).
Platform: n/a (not offloadable cheaply on any host). Data crossing: full lorebooks + chat history per generation.
Contract: none persisted, but generation correctness depends on live reactive state (INFERENCE).
Size: large; not a move candidate in practice.

## 7. DOMPurify sanitization of chat markup

Where: `parser/parser.svelte.ts:1,207 (registerTrimHooks), 1127-1130 (per-config instance), 1180-1192, 1314 DOMPurify.sanitize`; others `hubHtml.ts:1`, `plugins/apiV3/v3.svelte.ts:22,279,1737`, `studio/longText/previewSanitize.ts:8`.
Off-thread: NO and not movable as is: DOMPurify needs a DOM (`DOMPurify(window)` at `:1127`); a worker has no DOM, so it would need a DOM shim (jsdom-class; not present in the app dependencies: UNCERTAIN) and the custom hooks use DOM nodes. Per AGENTS.md, sanitizer output tests need jsdom.
Options: defer/cache/visible-only; not a worker or Tauri candidate.
Contract: security enforcement (sanitizer policy, MC-239 test rule).
Size: n/a for a move.

## 8. Boot-time module graph (Home before first paint)

Entry: `index.html` loads `/src/main.ts`; `main.ts:1-20` static imports: polyfill, `core-js/actual`, `storage/database.svelte` (114 KB source), `App.svelte`, `ts/bootstrap`, hotkey, saveOnHide, QuitPill, store2 boot, boot UI. `bootstrap.ts` has 88 static imports (lines 1-87) incl. `plugins/plugins.svelte` (`:20`), `characterCards`, `update`, `process/modules`, `process/memory/chroMemory/vectorPersist`, `process/mcp/folder/folderUndo`, `process/files/inlayCopy/inlayCleanup`, `drive/nativeImport/nativeExport/backupList`, `model/modellist`, `lang`, `nativeReply/*`. Lazy already: `drive/backuplocal` (`main.ts:48`), `process/index.svelte`, `coldstorage`, `coldMemberRestore` (`bootstrap.ts:572,932-954`), StudioScreen (`App.svelte:114`).
`App.svelte:2-58` static imports Home-unrelated surfaces: `ChatScreen` (`:5`), `SettingsSurface` (`:13`), `Sidebar` (`:3`), `RealmPopUp/RealmFrame` (`:9,24`), `WelcomeRisu`, `CustomGUISettingMenu`, `Botpreset`, `PopupEditor`, `LoadoutModal`, `IrisModal`, `HypaV3Progress`, `MemoryModalHost`, `EasyPanel`, `EasyPanel`, `Legal`. They are rendered under `{#if}` branches (`App.svelte:282-358`), but the static import loads the code before first paint regardless.
Measured sizes (EVIDENCE with caveat: `C:/Projects/RisuAI/dist` is a Nov-5-2026 build, not this commit; the modulepreload list of its `index.html` is 50 js chunks, 6,063,255 bytes total): `database.svelte` 1,975,252; `lang` 1,887,830 (all 8 locale tables, `src/lang/index.ts:1-9`); `index` 1,614,582; next largest 71,625 (`backuplocal`, preloaded despite being `import()` in main.ts, presumably as a dependency of another static importer: UNCERTAIN), 58,663 (`nodeHttpStore`), 45,092 (`importTree`), 39,211 (sortable), 39,035 (`commit`), 37,091 (`storeImport`). No tokenizer, tiktoken, hash-wasm, fflate, pdf, transformers, monaco, bergamot chunk appears in the eager list (grep of names: 0 matches), consistent with their dynamic imports.
Large chunks not eager: `ts.worker` 6.9 MB, `lib-*` 6.1 MB + 4.7 MB, `o200k_base` 2.3 MB, `editor.api` 2.7 MB, `tiktoken_bg.wasm` 5.6 MB, `ort-wasm...jsep.wasm` 21.6 MB, `bergamot` 5.2 MB.
Heaviest eager items Home does not need before paint (INFERENCE from the list above; the current-main build must be regenerated to confirm): the all-locale `lang` bundle (only the active language is needed), chat/settings/sidebar surfaces and their dependencies folded into `index`/`database.svelte` chunks, plugin loading (`loadPlugins`), update check, MCP/folder undo, vector persist, inlay copy/cleanup sweeps, avatar thumb sweep (`bootstrap.ts:65`).
Off-thread: n/a (module evaluation is main-thread). Move options: lazy-load (dynamic `import()` for ChatScreen/Settings/Sidebar/popups; defer boot sweeps after first paint; locale-per-chunk). No worker or Rust involvement.
Contract: dirty-tracking/boot order sensitivity: `database.svelte.ts` is imported first in `main.ts:3`; deferring bootstrap steps (`repair*`, `reconcile*`, sweeps) can change the boot order that save/recovery depends on (INFERENCE; flag for design).
Size: lang chunking small-medium (`lang/index.ts` + `appIntl`); component lazy-loading medium (App.svelte + tests `App.*.svelte.test.ts` x10); bootstrap deferral medium-large (88 imports, order-dependent).

## 9. Platform and WebView constraints (summary)

- Web Worker availability: all four hosts run the same bundle in a WebView/browser; Tauri desktop (WebView2/WKWebView/webkit2gtk) and Android WebView expose `Worker`; the code already tolerates a missing `Worker` and constructor throw (`assetHashJob.ts:66-82`, `stubPackClient.ts:98-130`). Whether an actual worker has run on the maintainer's Android WebView is not established here: UNCERTAIN (a device row would settle it; the stubPack/assetHash workers' device records, if any, are in Agents/ and were not searched).
- Android worker memory: INFERENCE that it shares the WebView renderer process budget; no source read.
- Plain web: has no storage (appStore.ts:67-69 throws `AppStoreUnavailableError`), so a web-only offload story is irrelevant for persistence; the page still hosts other paths (tokenizer).
- A Tauri command always needs a separate Node/JS path: the Node server host and the persisted `.bin/.rtb` semantic must be identical; the repo's existing pattern is "native does the file/asset bytes, page does the decisions" (`native_export.rs:1-6`, `native_import.rs:1-5`).
- `postMessage` clone: Uint8Array transfers are free (`assetHashJob.ts:105-110` copies if a view does not cover its buffer); object graphs (DBState tree, parsed JSON) clone fully; reactive proxies cannot be cloned as is (INFERENCE: svelte `$state` proxies throw `DataCloneError` on clone; needs `$state.snapshot` or plain tree).

## Summary table

| # | Candidate | Runs now | Off-thread? | Options | Contract touched | Size |
|---|---|---|---|---|---|---|
| 1 | store2 encode/hash/save | main, yielded (`saveLoop.ts:1411`), native durable write | partial | worker, digest-only worker, tune yields | dirty tracking, commit order, format | large (digest-only: small) |
| 2 | store2 boot read/decode | main (`schema.ts:941`) | no | worker parse, lazy/cold load | persisted read, migration, recovery | large |
| 3 | tokenizing | main, lazy wasm (`tokenizer.ts:268-339`) | no | worker; unused `tiktoken-rs` for Tauri only | none persisted | small-medium |
| 4 | import/export | main; native asset copy and .bin writer; 1 deflate worker | partial | more workers/native stages | .bin/.rtb format, MC-223/774/3074 | 1-3 files per stage |
| 5 | Argon2id | main (`kdf.ts:20`) | no | worker via `Kdf` seam | security/format | small |
| 6 | lorebook/prompt | main (`lorebook.svelte.ts:182`) | no | only tokenizer part | generation correctness | large, not practical |
| 7 | DOMPurify | main (`parser.svelte.ts:1314`) | no, DOM-bound | cache/defer only | security enforcement | n/a |
| 8 | boot graph | eager static imports | n/a | lazy-load, defer sweeps, lang split | boot order | small to large |
| 9 | existing offload | 7 worker kinds, 73 Rust commands | n/a | reuse assetHash/stubPack port pattern | n/a | n/a |

## Open items (observations that would settle UNCERTAIN)
1. Rebuild current main and read modulepreload sizes (the dist inspected is dated 2026-11-05).
2. Time Argon2id and a store2 save pass on Note 9 (or the #931 findings, not found in repo text).
3. Confirm `Worker` creation and memory on the Android WebView of the device (device row).
4. Read `server/hono/` (untracked here) if a Node-side offload is considered.
5. Cargo.lock was not read (untracked per AGENTS.md note); crate versions above are Cargo.toml ranges, not resolved.

Scratch artifacts: none besides this file.
