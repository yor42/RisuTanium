# Findings 2026-12-07: RapidCBS and other Rust migration candidates (#1456)

Research only; no application code. Snapshot: origin/main `ca9d04ca9`, upstream/main `7be086964` (kwaroran/RisuAI, merge-base `7b2e80bdf`), panpka/rapidcbs `1d89dfb5` (v0.2.0, read as text only: nothing in it was built or run). Evidence packets (full detail, file:line): `%TEMP%\risu-b715\1456\reports\r1456-{hot,sem,adopt,cand}.md`. TRACED = read in source; INFERRED = argued from traced facts; MEASURED = a recorded run, with hardware.

Hardware note: PC numbers (i9-13900KF / RTX 3090, and the RapidCBS author's Ryzen 5 9600X) are best-case lower bounds; the phone floor is the Note 9 (Exynos 9810, Android 10, WebView 156), the server floor a Pi 3. Performance bars are soft targets judged on cost and benefit (MC-7895, 2026-12-05; not yet folded into Maintainer-Context); correctness and compatibility bars stay binding (MC-175).

## Summary

| Candidate | Recommendation | Cheapest decisive experiment |
|---|---|---|
| RapidCBS as the CBS engine | **Do not adopt now.** Spike only if the CBS measurement below shows a payoff. | Node/vitest microbenchmark of `risuChatParser` on a synthetic fixture (about 1-2 h), then a PC counter in a measure build (about 0.5-1 day) |
| Import commit tail (`commitStore2Import`) | **Measure first** (largest unexplained measured cost) | Ring marks inside the commit, rerun the #166 import table on current main (Note 9) |
| Already-native .bin export / import copy | **Close out** (no new Rust) | The owed device rows (#1131 N5/N7b/fresh-library restore; one #1445 tiny-asset row) |
| Asset sweep / orphan delete | **Investigate in JS first** | Find why the manual plan is 70-250x the dry-run before any native sweep |
| .rtb export/restore | **Spike after marks** | Per-phase marks on a Note 9 .rtb export: bridge vs deflate/CRC |
| ChroMemory resident vector index | **Spike first, with #1389** | Worker-decode racing-send row; Rust only if the worker does not remove the interference |
| On-device embedding (native ORT) | **Hold** until product decision D4 | `ort` aarch64-android build proof, then one 100-message timing |
| Tokenizer | **Measure first** | Per-send tokenization total on a 100-message chat; close if under about 50 ms |
| Native hash on the write path, thumbnail encode, native sanitizer/lorebook, per-call native IPC from render code | **Do not** | None needed (measured or structurally refuted, below) |

## Q1. Is CBS parsing a measured hotspot?

**No measurement isolates CBS cost on any hardware.** The 2026-11-29 feasibility findings already record "NONE MEASURED" for CBS, regex scripts, sanitizer, markdown and lorebook matching (`Agents/Findings-2026-11-29-rust-migration-feasibility.md`), and a grep of every `Agents/Findings-*`, Lanes, Tools, Roadmap and ledger file for `risuChatParser`, CBS, parse time and script pass finds no isolated row (TRACED, r1456-hot). The open perf tickets #301, #303, #1131, #1154 concern saves, toggle display scans, export and import copies, not the parser; #1011 is closed and produced the feasibility findings.

The only adjacent number: a Note 9 cold chat select from 2026-10-22 (old chat screen, before the prompt-pass cache; recorded in the lane D records, `Agents/Lanes/lane-D-records.md`, and the investigation ledger, not in a Findings file): 62 `editdisplay` script passes, select to last pass end about 2.8 s. A pass bundles CBS, regex scripts, dynamic assets and Lua/trigger hooks, and that capture was contended (store2 save planning at 109.6 s inclusive; 19 of 31 liveness checks timed out), so it bounds nothing about CBS alone and is stale for today's code.

Call volume (TRACED call sites, INFERRED counts for a 200-message chat, 50 lorebook entries, 30 regex scripts): 326 `risuChatParser(` occurrences in 25 non-test files under `src` (234 in `triggers.ts`).
- **Per send:** about 450-600 calls, dominated by history: each sent message is parsed explicitly (`src/ts/process/index.svelte.ts`, history loop) and again inside `processScriptFull` (`src/ts/process/scripts.ts`, `runScriptPass`), plus once per cbs-flagged script and per cache-key build. System prompt parts add about 10-15, lorebook entries 50-100 (whether non-activated entries are parsed in `lorebook.svelte.ts` is unconfirmed).
- **Per chat open:** the window mounts at most 100 messages (60 in low power), about 2 CBS scans each (the message `$effect.pre` in `ShellMessage.svelte` plus the display script pass), so about 200 calls.
- **Streaming:** the new chat shell does not reparse the whole message per token: `ShellMessage` skips its parse while streaming, and `StreamingView` converts only unfinished blocks on a 100 ms cadence (250 ms in low power, backing off when slow). The legacy chat screen (`Chat.svelte`) still parses the whole message per change.
- **Existing mitigations:** `risuChatParser` returns at once for text with no `{{`, `{#` or role tag (`parser.svelte.ts`, identity fast path); display and prompt-pass script caches; style-decode, closest-match and metadata memos.

So the volume is moderate (hundreds of calls, each cheap when macro-free and linear in length otherwise). The plausible multipliers are the doubled parse per history message and the per-cbs-script cache-key parse; both are fixable in JS if they matter (INFERRED).

**Measurement that would settle it** (specified, not run):
1. A vitest/Node microbenchmark of `risuChatParser` over the fixture texts below: about 1-2 h, gives ratios, excludes store reads (a lower bound).
2. A measure-build counter: wrap the `risuChatParser` entry with `performance.now()` at `callStack === 1`, accumulating count, total ms, bytes in, early-return vs full-scan and a caller tag, ideally as a `kind: 'cbs'` record in the existing `chatPhaseRing.ts` (which already times whole script passes via `noteScriptPass`). Fixture (synthetic only): 200 messages, 30 % with macros including `#if`/`setvar`, 1-5 KB each; 50 lorebook entries (half with CBS); 30 regex scripts (5 cbs-flagged); a preset of about 10 prompt parts. Rows: chat open cold/warm, one send up to request build (network stubbed), one 2,000-token streamed reply in both shells, one edit confirm. Report CBS ms as a share of the row's wall time and of its script-pass ms; record allocation (the parser allocates Maps and arrays per call), since memory leads on this fork. About 0.5-1 day for one coder plus minutes of PC run.
3. A Note 9 row (needs the maintainer, a measure build and a device lease, about 30 min plus build) only if the PC shows CBS at roughly 5 % or more of select or send time. Expect the phone at about 4-6x the PC dev-build figure (#303 ratio).

## Q2. Does the fork's parser still match upstream `risuChatParser`?

Function table: **no CBS function added or dropped.** The only registration difference is the fork's removal of upstream's earlier duplicate `time` entry; upstream's later, args-aware `time` already overwrote it at registration, so this is non-semantic (TRACED, r1456-sem). Upstream has **no** CBS or parser commits since the merge-base (`git log 7b2e80bdf..upstream/main -- src/ts/cbs.ts src/ts/parser/` is empty); its last CBS changes were merged into the fork on 2026-11-10.

The fork's divergences are all **host-state** behaviours; pure-text CBS (arithmetic, strings, arrays, escapes, `#when`/`#if`/`#each`/`#func`) is unchanged. A character, module or preset authored upstream renders identically in the fork except in these cases:

| # | Behaviour | Fork | Upstream |
|---|---|---|---|
| a1 | Prompt-hidden messages in `{{lastmessage}}`, `{{previouschatlog}}`, `{{history}}`, `{{userhistory}}`, `{{charhistory}}`, previous user/char chat, idle duration | skipped when the parse builds a prompt (`promptView`); display parses unchanged | not skipped |
| a2 | Stale first-message index (CHORE-456) | falls back to the default first message; `{{firstmsgindex}}` -1 | `alternateGreetings[fmIndex]` (undefined); raw index |
| a3 | Unset toggles with an author default (#467, fork 5th toggle field) | default applied in `getglobalvar::toggle_X`, `#when::toggle::X`, `@toggle_X`; an empty chat-local or shared value inherits | `null` |
| a4 | `{{jbtoggled}}` | chat-scoped when chat-local globals are on | global `jailbreakToggle` |
| a5 | Group `{{char}}` when the last speaker was a deleted member | that member's recorded name | group/bot fallback |
| a6 | Parses for a non-selected chat (triggers, lorebook scans, background runs) | read and write the target chat (`RunSubject`), with dirty marking | the selected chat |
| a7 | `{{moduleassetlist}}` for a module without assets | `[]` | tag left raw (throws) |

a3 only arises for cards that use the fork's default field, which upstream ignores. Whether every row above is backed by a recorded maintainer decision was not checked: TODO(evidence) (a2 cites CHORE-456 and a3 #467 in source).

**RapidCBS against both.** Its differential oracle is pinned to upstream commit `7be37f64f` (2026-11-14), whose `cbs.ts`, `parser.svelte.ts` and `chatVar.svelte.ts` are byte-identical to upstream/main. That oracle runs upstream's parser with a mocked database: one character, an empty chat, no groups, modules, persona, toggles or hidden messages. So its compatibility evidence covers the text engine only.
- **COMPAT mode** (`CompatFlags::COMPAT`) reproduces upstream quirks: eager `#when` and `call::`, leaked `#func`, call-stack 20 and scope 511 limits, `Object.prototype` leakage in variable lookups, nested-render throw leaving the raw tag, dropped `visualize`, the `/1000` timestamp bug in `{{time}}`/`{{date}}`.
- **PANPKA mode is the library default** and changes observable output: lazy `#when` (side effects in the unselected arm no longer run), `call::` skipped in a false `#if`, no depth limits or "Call stack limit" text, no timestamp division. Adopting PANPKA would break upstream-compatible cards that rely on these quirks (MC-175).
- **Missing in both modes:** `{{history}}`, `{{userhistory}}`, `{{charhistory}}` (left raw) and `{{declare}}`; the modes `consistantChar`, `tokenizeAccurate`, `cbsConditions`, the `chara` override and `displaying` beyond visualize.
- **Equal by design (INFERRED; its JS-string internals were not read in full):** UTF-16 code-unit semantics (CESU-8 `JsStr`, unpaired surrogates kept), JS number formatting (`ryu-js`), `{{pick}}`/`{{rollp}}`/`{{hash}}` if the host passes the same character id, chat id and full message count. `{{random}}`/`{{roll}}` use a seeded in-crate PRNG; values differ but were never reproducible.
- Function-name normalisation: JS `toLocaleLowerCase` vs Rust `to_lowercase` can differ under locale-sensitive casing (corner case).

Every fork divergence a1-a6 would have to be resolved host-side before calling RapidCBS, since it has no notion of a prompt view, toggle defaults or target chats.

## Q3. What would adopting RapidCBS cost?

**Licence:** fine. RapidCBS is GPL-3.0-or-later; this repo and upstream are GPL-3.0. Vendoring or linking yields a GPL-3.0 combined work; keep its notices. The sole author could relicense future versions, so pin (INFERRED legal reading, not legal advice).

**Maturity and supply chain:** very low (TRACED via `gh api` and crates.io). Repo created 2026-11-15, author account 2026-11-11, one contributor, 30 commits, 0 stars, 0 forks, `pka-rapidcbs` on crates.io since 2026-12-05 with 8 downloads (crates.io API, read 2026-12-07). v0.1.1 fixed undefined behaviour in `JsStr` and an infinite loop in `split("")`; v0.1.2 an O(n²) unwind; v0.2.0 (2026-12-07) broke `CompatFlags` a day later. 10 `unsafe` sites in 4 files. Unit tests cover only the JS-compat helpers; the engine is covered only by the 6-file differential corpus (run in CI against a fresh clone of upstream) and a libFuzzer target that is not in CI. Library dependencies: jiff (with `tzdb-bundle-always`, which embeds the IANA tz database), memchr, rustc-hash, ryu-js, thiserror. Mitigation if ever adopted: pin by commit, vendor, and hand-review the unsafe sites; `cargo vet`/`audit` add little for a brand-new single-author crate.

**API and the state boundary (the decisive fact):** `rcbs::render(&JsStr, &Options, &mut Context)` takes everything as one by-value snapshot: user, character (description, greetings, lorebooks, assets), the **whole chat message list**, modules, host info, model info, and all local, global and default variables. There is **no host callback or trait**, so every variable and every piece of chat state must be materialised before each call (variable names can be computed, so a pre-scan cannot narrow it), and mutated locals must be diffed and written back with dirty marking. The fork's parser instead pulls state lazily through callbacks (`getChatVar`, `getGlobalChatVar`, `getModules(subject)`, `pickHashRand`, `getDatabase`, ...) and threads `subject`, `promptView` and `cbsConditions`, none of which RapidCBS has.

**Delivery options:**
- *Native Tauri command (Android/desktop):* **ruled out.** A Note 9 `invoke` round trip is about 10 ms median (p95 12-18 ms, n=1000; 1 MiB payload about 192 ms; `Findings-2026-12-01-phone-measure-run.md`, `Findings-2026-11-28-async-measurements.md`), invoke is async-only, and `risuChatParser` is synchronous at every call site, including Svelte render effects. Backing it with IPC means rewriting hundreds of callers to await, and paying about 10 ms plus a full Context serialisation per call. The parser also recurses through its registered callbacks with a shared `callStack`/`functions` state, so engines cannot be mixed within one call.
- *WASM in the WebView:* the **only fit** (synchronous, no IPC). It is all new: no wasm-bindgen/wasm-pack step exists (the repo has `vite-plugin-wasm` and ships one prebuilt wasm asset). RapidCBS has no wasm feature, and an exact bridge must pass UTF-16 code units (wasm-bindgen's default UTF-8 conversion turns lone surrogates into U+FFFD, breaking parity) plus the serialised Context per call. Size unmeasured: the engine plus the bundled tz database is estimated at 0.5-1.5 MB uncompressed (wide uncertainty; a scratch build settles it). WebView 156 supports the needed WASM features (INFERRED from Chrome history; compile time on the Exynos 9810 unmeasured).
- *Node server:* napi-rs or the same wasm; low value, as CBS runs in the page.

**Test and compat strategy (if ever pursued):** a fork-aware differential suite in the pattern of the existing `src/ts/studio/longText/*.parserDiff.test.ts` tests, comparing COMPAT-mode wasm output against the fork's `risuChatParser` in UTF-16 units, reusing RapidCBS's corpus and fuzz grammar but with a fork oracle that has a non-empty chat, toggles with defaults, hidden messages, groups and modules. Fork-only behaviours either stay in JS (a router per template) or are ported into a vendored fork of the crate.

**Cost in sum (INFERRED):** a vendored crate, a new wasm glue crate with a UTF-16 bridge, a TypeScript Context builder, variable write-back with dirty marking, fork-only tags kept in JS, and a fork-aware differential suite: a multi-ticket subsystem, not a drop-in. The README's 22x-3888x figures are 2M-token corpora on a desktop CPU, and the largest ratios (575x-3888x) are on mostly plain text, which the fork's identity fast path already returns without scanning. On typical inputs of a few KB, the per-call Context build and boundary copy would likely eat most of the gain (INFERRED; unmeasured).

**Verdict:** do not adopt now. First run the Q1 measurement. If CBS turns out to be a material share on the phone, the next cheapest steps are, in order: remove the doubled history parse and the cache-key parses in JS; then a WASM spike in a scratch checkout (wasm32 build, size, and one Context build plus render timing for a long chat on the Note 9) before any adoption decision.

## Q4. Other Rust candidates after what merged

What is native now (TRACED, r1456-cand): the .bin import asset copy (`native_import_*`; #1055, #1077, #1139, #1147, #1162, #1445 syncfs batching on API 28+), the .bin export (`native_export_*`; #1341, #1356, #1363, #1416, #1440, and #1429 making it the Android default; the JS route stays as fallback), and hash plus fill for picked asset saves (`native_asset_fill`; #1209, #1294, #1307). `avatar_preview` remains the over-64 MiB exception path only. Not native: .rtb zip/deflate, ChroMemory vectors, tokenizer, embeddings, the store2 commit, JSON/database decode. `tiktoken-rs` is declared in `src-tauri/Cargo.toml` but unused.

Refuted since the 2026-11-29 list:
- **Native hash on the write path:** no-go (#1141 plans #1132 as NO-GO; the page hash is 5-14 % of a 64 MiB save).
- **Native thumbnail encode:** no gap; main-thread `toDataURL` webp is 4 ms (64x64) to 31-65 ms (168x245) on the Note 9 (n=5). The 4.0 s case was only the blob routes, and production uses `toDataURL` since #1173/#1177 (#1134 closed). Three blob-route callers may remain (`inlays.ts`, `processzip.ts`, `stableDiff.ts`, not re-verified); their fix is JS, not Rust.
- **Native copy as a raw speed-up:** for plain copies of many mid-size files into app storage, native is 17.3 MB/s vs JS 18.3 MB/s (storage-bound; native n=5 loops, JS n=1; `Findings-2026-11-30-rust-slice1-spike.md`). That baseline is a different operation from export and is not comparable to the export figures. The native wins are elsewhere: no page walk, screen-off survival and, for export, the held descriptor (98.6 vs 14.9 MB/s, 6.6x, Note 9, Downloads provider).

Remaining candidates, with the proposed order:

| Order | Candidate | Measured payoff | Risk | Recommendation / experiment |
|---|---|---|---|---|
| 1 | Import commit tail (`commitStore2Import`, unit writes) | 1.27 GB / 18,101-entry import, 548.8 s total: commit 279-297 s (51-54 %), native copy 89.5 s (16 %) (Note 9, n=1, pre-#1445; `Findings-2026-12-04-166-phase-table.md`). No marks inside the commit. | Highest: commit order, store2 generation gate, MC-350 (critical contract) | Measure first: ring marks around unit writes and commit end (measure-only), rerun on current main. Decides IPC count vs JS encode/digest vs fsync. |
| 2 | Close out .bin export and import copy | Export 6.04 GB in about 65 s native vs 6:30-7:05 JS (Note 9, n=1 per arm) | Owed rows | No new Rust; run #1131's owed rows (N5, N7b, fresh-library restore) and one #1445 tiny-asset row (no post-merge device row on record). |
| 3 | CBS (Q1-Q3) and tokenizer | None measured | CBS state crosses the boundary per call; tokenizer counts cut prompts | Measure first (Q1 experiment; per-send tokenization total, close if under about 50 ms). Per-message native calls cannot beat in-process code at about 10 ms per invoke. |
| 4 | Asset sweep / orphan delete | 12.4-12.8 s per 1,000 files (10.3 min at 50k, 42 min at 200k; Note 9, n=1 per size; page stays responsive) | GC safety, 24 h rule: critical contract | Investigate in JS first: the manual plan is 70-250x the census dry-run, cause not investigated. Native sweep only if the fixed JS path stays slow. |
| 5 | .rtb export/restore | 235 MiB export 85.6 s, restore 184.6 s, about 1 GB PSS (n=1, old); page-to-Rust bridge 5-10.6 MiB/s serial, about 40 MiB/s 4 in flight | Persisted format (versioned sections, MC-327/686); deflate bytes differ from fflate | Spike after per-phase marks show whether the bridge or deflate/CRC dominates. |
| 6 | ChroMemory resident vector index | Idle load 0.88 s median (n=5), of which a resident index acts on about 0.36 s; racing send 2.4-2.9 s (n=3), cause unseparated | Overlaps #1389's planned vector cache | Spike with #1389's design: worker decode first; Rust only if that does not remove the interference. |
| 7 | On-device embedding (native ORT) | WASM: 85-91 ms per short message (MiniLM, Note 9) | New NDK crate; model parity | Hold until product decision D4 says the feature ships. |
| - | Save serialization (#301, #150, #303), JSON/db decode, Argon2id | JS-bound | Dirty tracking, persisted | No Rust: structural JS or worker changes (decode folds into experiment 1). |
| - | Android binary byte transport (option B) | Not run | MC-3074 trust | Only if a large page-originated byte flow remains after 1 and 5. |

## Open questions and limits

- No claim above rests on running RapidCBS; all parity claims come from reading its source. Its `jsimpl`, calc parser, array and block internals were not read in full.
- The CBS share of phone time is unknown until the Q1 measurement runs.
- wasm size and wasm32 buildability of RapidCBS are unmeasured (a scratch build outside the repo settles both; it runs the crate's build scripts and proc-macros, so it needs its own authorization).
- Whether a1-a6 are each recorded maintainer decisions: TODO(evidence).
- `src-tauri/Cargo.lock` is gitignored, so the resolved `sha2` version was not checked in the worktree.
- All phone numbers are n=1-5 on one or two Note 9 units; PC numbers are lower bounds.
