# MEMQC sizing: Hybrid LTM (B1, B2) and Quick Chat (C)

Session hv2memqc, discovery only. Base origin/main c79ca0dc9, branch claude/hv2memqc, clean tree. Spec: the untracked maintainer-supplied `Agents/RisuTanium-Hybrid-Assistant-v2.md` (a third-party proposal; its defaults are not approved MC decisions). No production code written. No MC ruling recorded (block MC-12520..12529 unused).

Labels: READ = source opened; INFERRED = reasoned from READ; UNVERIFIED = not checked, with the observation that would settle it. Evidence comes from two registered native investigators (memqc-b-mem, memqc-c-quick; full text is in session scratch, not the repo) plus spot checks by this session. Siblings own: hv2assist (A, send path, file-context marker, D2), hv2folders (D1, D3, D4), hv2recon (inventory, section-3 drift). Not duplicated here.

## 0. Headline findings

1. Spec premise "reuse ChroMemory's shipped pure components" holds for the lexical layer only. READ: `src/ts/process/memory/chroMemory/` has `lexical.ts` (pure, zero imports), `units.ts`, `pack.ts`, `chatIndex.ts`, `records.ts` (`rawHash`). The send adapter `shadow.ts` is RP-coupled and never called by Hybrid.
2. ChroMemory notes (S5 and later) are NOT shipped: grep `ltmData|notesEnabled|LtmNote` over `src` returns 0 (READ). B1's user-managed notes store has no predecessor.
3. No file-context or eligibility marker exists anywhere (READ). B1 and D2 are blocked on hv2assist's marker (section 4).
4. Request sizing does not model output reserve or provider overhead (READ: `utilityConversation.svelte.ts:705-718,1467-1514`, `conversations/compaction.ts:10,68-75`). Spec B1.1's "recompute with overhead and reserve" is new work, not reuse.
5. For C, there is no global-shortcut, window-state or tray plugin (READ: Cargo.toml, Cargo.lock, package.json). The main window is granted only `core:default`, maximize and fullscreen. The frontend maximizes on every desktop boot (`src/ts/bootstrap.ts:96,143`), which overrides any saved bounds. A second full-app WebView is not safe today because the store2 writer generation is process-wide (section 7.3).

## 1. B1 and B2: what shipped from chromemory-spec

| Component | Status | Reusable behind a Hybrid adapter |
|---|---|---|
| `lexical.ts` tokenizer, `Bm25Index`, `rrf`, `rareTerms`, `admits`, `STOPWORDS` | shipped, READ (`lexical.ts:1-38`) | Yes, as is. Pure and erasable TS |
| `units.ts` `splitRecord(text, limit)` (1200 code points; paragraph, sentence, hard cut) | shipped, READ | Yes |
| `pack.ts` `packUnits` (greedy token budget, drops lowest rank first, slot cap) | shipped, READ | Mostly. Header "Earlier in this chat" is a constant (`pack.ts:4`) and line format is `[#label] name: text` (`pack.ts:54`); a Hybrid label needs a parameter (UNVERIFIED how invasive) |
| `chatIndex.ts` `ChatUnitIndex` (incremental, keyed chatId+rawHash, `rankWithContext`) | shipped, READ | Yes if Hybrid turns and notes map to `MessageRecord` (INFERRED) |
| `records.ts` `rawHash` (FNV + cyrb, 32+32 bits + length), `recordTextOf` | shipped, READ | `rawHash` yes, but non-cryptographic: staleness check only, not an integrity or security hash. `SendCapture` is RP-specific |
| `settings.ts` `readLtmSettings` (budget min(2400, 15% of context)) | shipped, READ | Pattern only; the setting is global, not per assistant |
| `dense*.ts`, `vectorPersist.ts` | shipped (S3), READ | Store and math reusable for B2; persistence is chat-keyed and its boot sweep and `.rtb` side row assume character chats (INFERRED risk R5) |
| `shadow.ts`, `lore*.ts`, `memoryEngine.ts` | shipped, READ | No. RP send, character id, history splice, `ltmEngine` gate (`memoryEngine.ts:22-73`, `index.svelte.ts:2072,2540-2554`) |
| Notes (S5), S6, S7 | NOT shipped (READ) | n/a, build new |

Korean tokenization (READ `lexical.ts:11-38`): NFKC, lowercase, then Hangul/Han/kana runs become overlapping code-point bigrams, a one-character run stays a unigram, other words are kept unless English stopwords. No stemming and no josa stripping beyond bigrams. Known corner cases are documented in the file (mixed Han+Hangul cross-script bigrams, a combining mark after Hangul becomes its own token, `lexical.ts:20-25`).

### 1.1 Retrieval quality evidence

All corpora are synthetic roleplay-shaped chat; hardware is a best-case PC (i9-13900KF); real-derived numbers are deliberately not committed (`Agents/Tools/ltm-eval/README.md:165`).

- READ `Agents/Tools/ltm-eval/README.md:161`: S0 gate, ask-turn pack recall (rule: at least 0.5 and baseline+0.15): M4-en 0.818, M4-ko 0.837, NF-real-en 0.558, NF-real-ko 0.525. The src engine exit bar was gate minus 0.05.
- READ `Agents/Findings-2026-11-29-chromem-baseline.md:28,36,44`: lexical P@5 0.155, R@10 0.349, R@30 0.535 (en 0.160/0.363, ko 0.149/0.335), explicitly "not a quality figure". Direct queries put a gold unit first 98.6% of the time; paraphrase queries recall 4% of gold in the top 30. Lexical is strong when the query names a rare token and blind to paraphrase.
- READ `Agents/Findings-2026-11-29-accurate-ltm-engine.md:200`: lexical ranking sub-millisecond to a few ms, best case.
- READ spec targets, not results: p95 added latency at most 100 ms at 2000 messages; lexical index at most 30 MB at 5000 messages.
- READ `Findings-2026-11-28-885-chromemory-vector-load.md:10`: 4,802 units, dim 1536, 29.7 MB, about 32 ms median JS stages (Note 9 IO not measured). Query embedding latency from the spec: MiniLM about 90 ms, bge-m3 about 1.24 s; only the bge-m3 family worked for Korean.
- UNVERIFIED: achieved src s1b recall numbers, baseline values, confidence intervals (read `Agents/Tools/ltm-eval/s1b-recall.harness.ts` output or the S0 gate report); any committed measured lexical index RAM or build time; Note 9 latency (`Agents/device-briefs/dq-r7-chromemory.md`); `ltm-embed-spike` results (its README is methodology only).
- INFERRED consequence: no Korean/English evidence exists for the Hybrid shape (short personal preferences and manual notes). V03 needs a new synthetic Hybrid-shaped fixture. Paraphrase blindness means "recall my preference" phrased differently from the note will miss; this is an expected limit of keyword-first, to be stated to the user in copy, not a defect.

## 2. B1 storage mapping

READ unless marked.

- Hybrid and Utility share `db.utilityConversations: SavedConversation[]` (`database.svelte.ts:971`); `record.mode` is `'utility' | 'hybrid'` (`conversations/conversationModel.ts:44`). `ConversationRecord` and `Turn` have open `[extra: string]: unknown` fields that travel through the codec (so a per-turn eligibility field needs no codec change).
- Codec `codec/conversations.ts`: type 31 page (at most 64 entries or 256 KiB), type 32 record `uc:<id>`, type 33 turn chunks (at most 128 KiB canonical); MAX_PAGES 4096; hard unit 4 MiB. Default limits count 200, turn 256 KiB, summary 64 KiB, conversation 4 MiB, total 100 MiB (`conversationLimits.ts:20-26`).
- Unreadable or newer data becomes a `Placeholder` (damaged or duplicate) carried verbatim; unknown mode, role, state, request or turn id makes the conversation read-only (`conversationModel.ts:142-171`).
- ID collision: codec throws on a duplicate readable id (`conversations.ts:82-84`); on read a repeat becomes a `duplicate` placeholder; the writer returns `exists` (`conversationStore.ts:297-299`).
- Writer: copy-on-write, no await between read and assign, byte totals memoised by identity (`conversationStore.ts:12-24`). Tombstones are an in-memory Set only (`conversationStore.ts:50`), so they do NOT survive restart (R3).
- Dirty tracking: the generic effect 6a deep-reads every top-level `DBState.db` key except characters, botPresets, modules, loadouts, plugins, pluginCustomStorage (`dbChangeEffects.svelte.ts:323-342`), so a new top-level db field is dirty-tracked without code. INFERRED: no conversation-specific dirty code exists (greps found none). Critical-contract note: any new unit kind or a field outside effect 6a must prove every dependency is retained.
- GC and reachability enumerate pages at `format/refsOf.ts:55`, `tree.ts:29`, `treeBytes.ts:307,363`, `recoveryPick.ts:65`. UNVERIFIED: `gc/mark.ts` needs no change.
- Backups today:
  - Settings-only `.rtb` excludes `utilityConversations` and `utilityHistoryLimits` by name (`drive/rtb/settingsFields.ts:209-210`), but INCLUDES `ltmEngine` and `ltmSettings` (`settingsFields.ts:88,176`). `EXCLUDED_BY_NAME` is typed `satisfies readonly (keyof StoredDatabase)[]`.
  - Full `.rtb` carries the store2 tree; ChroMemory vectors travel as side row `derived/chromemory-vectors/` (`rtb/sideStoreConfig.ts:32`).
  - `.bin` deletes the fields (`backuplocal.ts:385-406`) after naming them in the leave-out warning via `binLeaveOut.ts` (kind `utilityConversations` with count, unreadable, limits; lines 32-33,116-119); UI text `dataLeaveOutSheet.ts:99,150` plus locale keys.

### 2.1 Where the B1 data could live (options, not a design)

Notes, suppression set, source hashes and per-assistant enablement are per assistant, not per conversation, so none fits `ConversationRecord`. UNVERIFIED: no assistant-level container exists yet (hv2assist/A owns identity). Two routes:

| Route | Touches | Tier effect |
|---|---|---|
| R-a, new fork-only top-level db field (precedent `utilityHistoryLimits`, `chatDrafts`, `ltmSettings`) | `database.svelte.ts`, `drive/rtb/settingsFields.ts`, `backuplocal.ts` strip and input, `binLeaveOut.ts`, `dataLeaveOutSheet.ts`, `storeImport.ts`, `importTree.ts`, `importStream.ts` (INFERRED from how `ltmSettings` is threaded), `en.ts` plus 7 locales (cn, de, es, ja, ko, vi, zh-Hant), and tests; about 10-14 source files | Tier 2 plus critical-contract reviewer (persisted read/write, backup allowlists) |
| R-b, new Store2 unit kind | about 25-28 non-test source files (codec manifest/split/assemble/bodies, format schema/types/refsOf, tree, treeBytes, commit, recoveryPick, previousOfTree, fastForward, importTree/importStream/resolve, drive storeImport; the `utilityConversations` grep gives 83 hits in 34 files including tests) | Tier 2, `opus-reviewer` mandatory, `senior-advisor` challenge (expensive to reverse) |

Recommendation (INFERRED, maintainer's to ratify): R-a first, because notes are small, bounded and want settings-only `.rtb` exclusion semantics anyway. Caveat R6: settings-only `.rtb` today includes `ltmSettings`, while spec section 8 wants private notes excluded there; the new field must be named in `EXCLUDED_BY_NAME`, while per-assistant enablement (a boolean, not private text) could ride the assistant record. Chat text indices are derived and rebuilt from eligible conversations, never persisted in B1 (keeps `.bin` and GC surface at zero).

Source references: `continueCapped` re-ids the user turn (`conversationStore.ts:405-432`), so turn-id keyed suppression or provenance can be orphaned (R4). Provenance should key on conversation id + turn id + `rawHash`, and treat a missing or mismatched source as invalid (fail closed), which also covers R3 after restart.

## 3. B1 request integration

- READ `assembleUtilityPrompt(preset, turns, workspaceInstructions, summary, persona)` (`utilityPrompt.ts:18-32`) yields: system message (non-blank of persona, preset instructions, workspace instructions, joined by a blank line), optional second system message `Summary of the earlier part of this conversation:`, then turns after the compaction point. Nothing from characters or lorebooks.
- INFERRED insertion point: after the summary message, before turns, via an optional parameter or inside the `assemble` closure (`utilityConversation.svelte.ts:1466`); omit the message entirely when empty, as `summary === undefined` already does. That keeps the empty-memory request byte-identical, provable by extending `tests/hybridSend.svelte.test.ts:167-184` (exact `formated`, `tools: []`, `useStreaming: true`, `blockPlugins`) and `tests/utilityPrompt.test.ts`.
- Budget recompute: `estimatePrompt(assemble())` runs at lines 1474 and 1502; an incremental shortcut `last.tokens + estimate(new pair)` is used unless `pinnedSkill !== null || hookVaries` (1472); `lastPrompt` is cleared and not persisted when the prompt varied (1400-1407). R1: a per-send varying memory block must set the same flag, else the persisted `lastPrompt` and the shortcut go wrong. R2: auto-compaction triggers at `AUTO_COMPACT_RATIO = 0.8` with no output reserve, and an unknown window never compacts, so a block added near the limit can overflow. Spec "tight budgets drop memory first" therefore needs a pre-send final-size check that this code does not have today.
- Compaction isolation holds by construction: `assembleCompactionPrompt(previousSummary, LabelledTurn[])` (`utilityPrompt.ts:63-75`) sees turns only; memory must be added only inside `assemble()`.
- Tool-enabled detection: no boolean exists. `advertisedFor` returns empty `tools` and `advertised` when `workspace === null` (`advertisedFor.ts:31-41`); `useStreaming: workspaceId === null` (`utilityConversation.svelte.ts:1528`). Today tool-enabled means `workspaceId !== null` (INFERRED equivalence; `tools.length > 0` and `toolLoop.advertised.size > 0` are the same condition). D2 will add workspace-free tool turns, so B1 must read the advertised snapshot, not workspace absence. This is a coupling to hv2assist/D2 (section 4). UNVERIFIED: `request/toolLoop.ts` internals. *[R 2026-12-18: tool presence no longer gates memory (MC-12897 item 1); detection still feeds the budget recompute]*
- Plugin interceptors are suppressed for Hybrid (comment at `utilityConversation.svelte.ts:1296-1299`), so no plugin can read or alter the memory block.
- Untrusted-data handling: no escaping facility for a retrieved block exists in the Hybrid path (INFERRED); the stage must define block framing (delimiter plus a fixed instruction line that the content is quoted history) and strip any marker collisions.

### 3.1 Cost expectations

Measured only on best-case hardware with synthetic data: lexical ranking sub-ms to a few ms; tokenization of CJK bigrams roughly doubles token count per character (INFERRED, so index size for Korean is larger than English at equal length). Spec starting limits (8 items, 1,024 tokens, 384 per item) are the maintainer's to approve; ChroMemory shipped `min(2400, 15% of context)`, so the Hybrid defaults are smaller and untested. Needed measurements, not available: Note 9 index build time and RAM (Android is in scope for the read path since profiles load in place, though shortcuts and file access are desktop; B1 itself has no platform gate in the spec, UNVERIFIED decision), p95 recall latency at 200 conversations (the default count limit), index memory per 1 MB of eligible text.

## 4. Dependency on the file-context eligibility marker (owned by hv2assist)

READ: no marker exists. Existing signals are not markers: `Turn.steps` are stored only for workspace runs, capped at 100 and cut to 123 chars (`utilityConversation.svelte.ts:1416-1421`); `ConversationRecord.workspaceId`; `record.compaction.summary` can carry file-derived text with no marker.

Assumed interface (mine to state, hv2assist to confirm or replace):

1. Per-exchange boolean `fileContext` (or `eligibility: 'clean' | 'file' | 'unknown'`), stored in the open `Turn` extras, written before the request that may carry file data is sent, never after. *[R replaced by the turn-level reply note (MC-12701 Ask A, MC-12780)]*
2. Conversation-level latch: once set, `record` is excluded from automatic indexing for its remainder; survives restart and compaction (set on the record extras, not derived from steps). *[R superseded for user turns by MC-12701 Ask B1; assistant turns at or after the boundary stay excluded]*
3. Default for legacy or unmarked turns: `unknown` is treated as ineligible for automatic extraction only if the conversation has any tool-capable history; otherwise clean (maintainer decision, section 9). Fail closed on parse problems. *[R OPEN (CAND-07, SPEC-RECONCILIATION QA-2)]* *[Ruled by MC-13231 (charter D2): ask once when Hybrid memory is first enabled whether eligible older chats without file-context markers may be used, explaining that they may hold unmarked file text; until the user chooses inclusion they are not ingested; the choice is remembered; inclusion stays within the assistant, project and source boundaries, including MC-13232]*
4. Marker reader is one pure function `isEligibleForMemory(record, turn)` exported by whoever owns it; B1's adapter calls only that function.
5. Compaction summaries inherit the latch (a summary of a latched conversation is ineligible). *[R consistent with the campaign Q6 requirement 'summaries not memory sources']*

B1 sequencing consequence: B1 can build notes (manual, no marker needed) and the retrieval over eligible conversation text only after the marker lands. A B1a stage (manual notes plus retrieval over notes only) has no marker dependency and could ship first (section 5).

## 5. B1 and B2 stage proposals

Tier per MC-2746 (uncertain risk takes the higher tier). Labels of stages are proposals, no issue numbers.

| Stage | Scope | Depends on | Likely tier and reviewers | Principal files |
|---|---|---|---|---|
| B1.0 spike (optional, Tier 1) | Hybrid-shaped synthetic Korean+English fixture and recall/latency/RAM bench over `lexical.ts`/`chatIndex.ts`, in `Agents/Tools/ltm-eval` style, no product code | none | Tier 1, doc-verifier | new files under `Agents/Tools/` |
| B1a notes store | assistant-scoped notes (create, edit, delete, disable, clear), suppression set, settings field, backup allowlist, `.bin` leave-out warning, locales | A (assistant id), maintainer decision on storage route | Tier 2, designer plan, independent Gate 1, `opus-reviewer` Gate 2 (persisted format, backup contract) | route R-a files, section 2.1 |
| B1b adapter and recall | Hybrid adapter over `lexical.ts`/`units.ts`/`pack.ts`/`chatIndex.ts`; lazy bounded index over notes (and over eligible conversation text once the marker exists); block assembly in `utilityPrompt.ts`; budget recompute; invalidation on edit, delete, suppress | B1a; marker (for conversation text) | Tier 2, `opus-reviewer` (request path, provenance, deletion), mutants on invalidation | new adapter module, `utilityPrompt.ts`, `utilityConversation.svelte.ts` (shared with A, D2) |
| B1c UI | notes manager, per-assistant enable, origin and recall-reason display, copy | B1a, B1b | Tier 1 or 2, `ui-copy` skill, translator for 7 locales, localeParity | Svelte settings, `en.ts` and locales |
| B2a extraction (opt-in) | queue, configured model, validated output, reviewable candidates with source turn ids and hashes, commit-time revalidation, cancellation | B1a, B1b, marker | Tier 2 with `senior-advisor` challenge; `opus-reviewer` | new modules; touches send path only for the queue trigger |
| B2b embeddings (opt-in) | reuse `chroMemoryEmbedder` and dense store for notes, provider disclosure UI, keyword fallback (existing: no embedder, 1500 ms timeout, pause 60 s or 10 min after auth failure; READ `shadow.ts:570-613`, `dense.ts:11-21,366-389`) | B1b | Tier 2, `opus-reviewer` | `denseEmbedder.ts` consumer, new vector keying for assistants |

B2 is separable: nothing in B1 reads an extraction or embedding output (INFERRED); B1 index and storage must leave room (candidate state, vector side row) without implementing it.

Shared-file conflicts: `utilityConversation.svelte.ts` and `utilityPrompt.ts` (A selection, D2 tool turns, B1b block, C compact view); `database.svelte.ts` and backup allowlists (A identity, B1a, D1 consent excluded from portable data); `en.ts` and 7 locales (all stages); `SettingsFields`/leave-out sheets. Recommend serializing B1b after D2 merges or after the D2 request-boundary contract is fixed, and having B1b read the advertised snapshot only.

## 6. Tests and Windows PC device rows (B)

Tests:

- Pure: adapter ranking with Korean/English fixtures, near-duplicate dedup against recent turns, deterministic order with recency tie-break, budget drop order.
- Contract: empty or disabled memory leaves `formated` byte-identical (extend `hybridSend.svelte.test.ts:167-184`, `utilityPrompt.test.ts`); tool-enabled request carries no block; block absent from compaction prompt (`compactionGolden.test.ts`). *[R 'tool-enabled request carries no block' is reversed by MC-12897 item 1]*
- Mutants: invalidation on source edit, delete, suppression; tombstone and restart (late async completion must not recreate a deleted note, R3); `continueCapped` re-id (R4).
- Persistence: codec round-trip of unknown fields; `settingsFields` allowlist tests under `drive/tests/rtb/*`; `binLeaveOut.test.ts` and `exportLeaveOutSheet.svelte.test.ts` for the warning; localeParity; ID collision; read-only record; interrupted commit (V02).
- Canary: V03 and V11 canary facts across other assistant, RP, Utility, workspace, unbound, unsaved histories. *[R workspace canaries amended by MC-12897 item 2 (project-local)]* *[MC-13232 (charter D3): an unbound Hybrid chat neither queries nor feeds any assistant's cross-chat memory and is never assigned to the default assistant implicitly; its own history stays available in that chat]*

PC rows (Windows 11 desktop, synthetic profile only, production `dist` or dev server stated; CDP-only per `docs/workflow/live-checks.md:101-109`): B1-R1 Korean preference note recalled in a new chat with source link shown; B1-R2 English same; B1-R3 disable, clear, delete, suppress each stop recall without restart; B1-R4 restart then late-completion check; B1-R5 backup then restore full `.rtb` and settings-only `.rtb` (notes excluded in the latter); B1-R6 `.bin` export shows the named leave-out warning; B1-R7 recall latency and index memory on a synthetic 200-conversation profile. Mock provider rows prove application behavior only; real-model rows are separate (V13). No Note 9 rows unless the maintainer scopes B1 to Android (decision 9).

## 7. C Quick Chat

### 7.1 Current Tauri state (READ)

- `tauri` `~2.12.1` resolves to 2.12.7 (wry 0.57.4, tao 0.37.3, tauri-runtime-wry 2.12.5). Plugins: http 2.8.1, shell 2.4.1, opener 2.7.3, process 2.4.0, dialog 2.8.1, os 2.4.0, fs 2.6.0 wrapped in `fs_guard::Guarded`; desktop only: deep-link 2.6.3, single-instance 2.5.5 (feature deep-link), updater 2.14.1. Registered in `src-tauri/src/lib.rs:884-893` (`app_plugins`) and the `#[cfg(desktop)]` block at `:931-960`.
- `tray-icon` appears in Cargo.lock only transitively; no tray feature is enabled (tauri features: protocol-asset, devtools). No global-shortcut, window-state or tray plugin in Cargo.toml, Cargo.lock or package.json (0 matches).
- `tauri.conf.json`: one unlabeled window (label "main"), 1024x768, min 300x500, resizable, `dragDropEnabled` false, CSP null, `withGlobalTauri` false, asset protocol with `$APPDATA` scopes, deep-link schemes `risutaniumlocal` and `risuailocal`.
- Setup (`lib.rs:963-988`) creates no window and has no `on_window_event`. Run callback (`lib.rs:1093-1142`): ExitRequested records a restart marker only for the restart code; Exit sets `LAUNCH_CONSUMED_ENV` and on Windows releases the roots lock; no `prevent_exit` or CloseRequested handling, so closing the main window ends the app. The invoke handler lists about 100 commands (`lib.rs:989-1090`, not enumerated: UNVERIFIED).
- Capabilities target only window "main": `migrated.json` (core:default, window maximize and set-fullscreen, opener, dialog, http:default, os, process restart), `desktop.json` (updater, shell spawn for node/npm/docker/uvx, fs read/write with `fs:deny-default` and scopes `$APPDATA/**`, `$DOWNLOAD/*`, deny `.folder-roots*`, dialog open), `desktop-npx-windows.json`. Window setters (set-size, set-position, set-always-on-top, set-min-size, set-focus, show, unminimize) are not granted. INFERRED: `core:default` gives read-only getters; UNVERIFIED against the resolved tauri 2.12.7 permission TOML.
- Single-instance (`lib.rs:933-942`): the callback queues launch inputs and calls `get_webview_window("main").expect("no main window").set_focus()`. No show or unminimize (a minimized Windows window may stay minimized: UNVERIFIED, needs a live row), and the `expect` panics if the main window is ever hidden into non-existence.

### 7.2 Global shortcut feasibility

- Plugin: `tauri-plugin-global-shortcut` is the official Tauri 2 plugin (INFERRED from Tauri conventions; version fit with tauri 2.12.7 UNVERIFIED: run `cargo tree` or a dry-run add; repo convention is tilde ranges matching the npm package minor). Add the crate under the existing `cfg(not(any(android, ios)))` dependencies, register it inside the `#[cfg(desktop)]` block, add the npm package at the same minor.
- Registration route: prefer registering from a Rust command so the page needs no JS shortcut permission and the capability stays narrow (register, unregister, is-registered only if the JS route is chosen). Handler should only show, unminimize and focus the main window, then emit a typed event; it must not carry arbitrary payload. CSP is null, so any page script holding the shortcut permission could register system-wide keys; this is the main security argument for the Rust-command route.
- Conflict reporting (INFERRED from the underlying global-hotkey crate, UNVERIFIED): `register` returns an error when another application holds the combination (Windows uses RegisterHotKey). Retain-old-on-failure is implementable by registering the new accelerator first, then unregistering the old. Wayland unsupported (irrelevant to the Windows-validated first release). Unregister on exit: handle in the existing Exit branch.
- Ctrl+Alt+Space proposal (INFERRED): on Windows, Ctrl+Alt+Space combinations may collide with IME toggles or other utilities on some Korean keyboard setups; Hangul/Hanja keys are separate keys. Opt-in default is therefore sound; a conflict row is mandatory (V05).
- Persistence of the shortcut: a new settings field, device-local (spec A.1: "Store device-local shortcuts and grants separately"), so it must not be in portable `.rtb`; this ties to the same allowlist and backup contract as section 2.

### 7.3 Compact presentation in the main WebView

- READ: the only sizing call the frontend makes at boot is `appWindow?.maximize()` (`src/ts/bootstrap.ts:96,143`); the only other window calls are `isFullscreen`/`setFullscreen` (`src/ts/util.ts:377-386`, found by Gate 2); `globalApi.svelte.ts:106` defines `appWindow` but nothing else uses it. There is no window-state plugin and no persisted bounds. Boot maximizes every desktop load, so "previous state" at boot is always maximized and saved bounds would be overridden unless restore runs after `bootstrap.ts:143`.
- Needed new work: capture and restore of outer position, outer size, monitor, scale factor, maximized and fullscreen; clamp to work area after monitor or DPI change (UNVERIFIED whether tauri's `Monitor` exposes a work area versus full bounds, which matters for taskbar overlap); permissions for set-size, set-position, set-min-size (and set-always-on-top only if the maintainer wants pinned); lowering `minHeight` 500 and `minWidth` 300 in `tauri.conf.json` (or setting min size at runtime) to allow a compact window.
- IME: READ the Utility composer textarea (`src/lib/Utility/UtilityScreen.svelte:581-592`) sends only via the Send button, Enter inserts a newline, and its slash handler `handleKey` returns early on `isImeComposing(event)` (`src/lib/ChatScreens/SlashSuggest.svelte:187-188`). So the composition-vs-Enter hazard is smaller than in the RP composer, but a compact view that adds Enter-to-send must guard composition. Focus-loss during composition on WebView2 when the window is shown by hotkey has no repo evidence (INFERRED risk, needs a live row with a real IME).
- Presentation switching in one WebView keeps one conversation owner (`utilityConversation` module singleton, `utilityConversation.svelte.ts:191,1140-1143`; `sendUtility` rejects while `runId` or `preparing` is set), satisfying "one writer, no duplicate run" by construction (INFERRED). A compact layout is a Svelte presentation of existing state, plus a window-size controller.

### 7.4 Separate window: what it would have to prove

READ: no multi-window code (`new WebviewWindow` absent in `src/ts`); the only peer mechanism is BroadcastChannel `risu-db` in the save loop (`globalApi.svelte.ts:1338-1349`). READ: `src-tauri/src/store2_gate.rs:1-21,58-82` `store2_register_page` issues a process-wide generation and refuses gated writes with a stale generation. INFERRED: a second full-app WebView would register a newer generation and make the first page's writes stale, so two full-app WebViews are not one writer. READ: `utilityConversation` is a per-WebView `$state` singleton, so a second window could not Stop a run in the first. All capabilities list `windows: ["main"]`, so a new label has no IPC until added.

A thin second window would have to prove: it never registers a store2 page nor runs the save loop; it receives state by typed events from the owner and sends only narrow commands (send, stop, open-full); event ordering for run start, delta, tool step, approval request, done under reordering and reload; a separate capability file for its label with no fs, shell or http; behavior when the owner window reloads or closes. This is a Tier 2, critical-contract (event ordering, single writer) stage and is why the spec's "reuse main WebView first" is sound. Recommendation: do not size the second window beyond this proof list.

### 7.5 Approval hand-off and gating

- READ `src/lib/Utility/hybridEntry.ts:33-43`: `openUtilityEntry` calls `enterUtilityMode(mode, confirm)`; a live run or unsaved non-empty conversation asks via `alertConfirm`, then sets the `utilityOpen` store; `startHomeConversation` at `:61`. This is the existing confirmation path for "switching an unrelated live or unsaved chat" and the natural "Open full chat" hand-off.- Gating helpers (READ): `src/ts/tauriDesktop.ts:10` `isTauriDesktop = isTauri && !/Android|iPhone|iPad|iPod|webOS/i.test(navigator.userAgent)`; `tauriByteTransport.ts:125,130` `isAndroidTransport`, `isDesktopTransport`; `utilityGate.ts:12` `utilityVisible(mode)`. Gate shortcut and window settings with `isTauriDesktop` or `isDesktopTransport`, not `isTauri` alone (it includes Android); Rust side with `#[cfg(desktop)]` as at `lib.rs:906,931`.
- Approval and consent UI is all in the full UI: `src/lib/Utility/ScriptApprovalDialog.svelte`, `FolderUndoPanel.svelte`, `WorkspacePicker.svelte`, `WorkspaceManager.svelte`, `AllowanceChip.svelte`, `ToolStepList.svelte`, `UtilityScreen.svelte`; native side `src-tauri/src/folder_fs/`. UNVERIFIED which dialog owns each approval. Consequence: the compact view must reveal the full layout (restore window size plus presentation switch) before any prompt renders, and on loss of approval context it must cancel, never auto-resume (spec C).

### 7.6 Stage proposals (C)

| Stage | Scope | Depends on | Tier and reviewers | Principal files |
|---|---|---|---|---|
| C0 plugin and capability spike (Tier 1, no product behavior) | prove `tauri-plugin-global-shortcut` resolves against tauri 2.12.7; list the exact permission identifiers; register and conflict-report from a Rust command; deliver a short capability diff | none | Tier 1, security-relevant so `opus-reviewer` on the capability JSON | Cargo.toml, Cargo.lock, lib.rs, new capability, package.json |
| C1 shortcut and activation | settings field (device-local), Rust command, show/unminimize/focus handler, conflict reporting, unregister on disable and exit, single-instance callback made robust (no `expect` panic, show and unminimize) | A (default assistant), C0 | Tier 2, `opus-reviewer` (security capability, lifecycle) | lib.rs, new shortcut module, capabilities, settings UI, en.ts + 7 locales |
| C2 compact presentation | window-bounds controller (save, compact, restore, clamp), `bootstrap.ts:143` maximize ordering, minimum-size change, compact Svelte layout (assistant identity, recent turns, input, Send/Stop, access indicator, Open full, dismiss), IME guard on any Enter-to-send, hand-off to `utilityOpen` | C1, A | Tier 2, designer plan, independent Gate 1, Gate 2 (focus, state restore) | bootstrap.ts, new window module, UtilityScreen or a new compact component, tauri.conf.json, capabilities |
| C3 approval hand-off | on any approval, folder picker or preview request, reveal full UI for the same conversation; cancel on lost context | C2, D1/D2 prompts existing | Tier 2, `opus-reviewer` (single owner, run lifecycle) | UtilityScreen, approval components |
| C-W separate window (not proposed now) | thin second window with narrow IPC | proof list in 7.4 | Tier 2 plus `senior-advisor` | beyond this sizing |

Shared-file conflicts: `lib.rs` (also D1 native roots, plugin changes), capability JSON (D1/D2 may add fs scopes), `UtilityScreen.svelte` (A, D1, D2 UI), `bootstrap.ts`, `en.ts` and 7 locales. C can proceed independently of B and D except C3 needs the D prompts to exist.

### 7.7 Windows PC rows and tooling limits (C)

READ `docs/workflow/live-checks.md:101-109`: PC rows are driven only through CDP in the agent's own spawned Chrome; OS keyboard or mouse input only on the maintainer's explicit "I'm away" for that run, else the row is NOT RUN. READ `Agents/Findings-2026-12-14-hybrid-folder-pc-rows.md:11,16`: the desktop exe was driven over CDP via `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS` (`Agents/stages/deskbatch/evidence/scripts/desktop/launch.mjs:6`); OS input was limited to the native folder picker, after an AskUserQuestion yes; profile synthetic only.

INFERRED consequences:

- CDP key events reach the page, not `RegisterHotKey`; a real global-hotkey row needs OS SendInput and the maintainer's "I'm away"; otherwise NOT RUN. The callback logic can be tested through a seam (an invokable command the callback calls) and Rust unit tests.
- Real-IME Korean rows need OS input; CDP `Input.imeSetComposition` covers page-level composition events only.
- Window bounds can be read over CDP (`outerWidth`) and via a debug command; monitor removal and DPI change need real displays or are NOT RUN.

Rows: C-R1 shortcut shows and focuses from background (OS input); C-R2 conflict with another app's hotkey keeps the old registration (needs a second process registering the key); C-R3 rebind and disable unregister; C-R4 repeated invocation keeps one run and one saved turn (CDP plus seam); C-R5 Escape dismiss during generation keeps the run, Stop from compact cancels the same run; C-R6 bounds restore after maximize, minimize and second launch; C-R7 DPI and monitor clamp (NOT RUN without hardware); C-R8 Korean IME composition across hotkey show/hide (OS input); C-R9 approval hand-off reveals full UI and refuses on context loss. No Note 9 rows for C (desktop-only by spec).

## 8. Unknowns

1. Plugin version fit and exact permission identifiers (C0 settles).
2. Whether `Monitor` exposes a work area (taskbar clamp) on tauri 2.12.7.
3. `set_focus` on a minimized window, and focus plus IME state after hotkey show on WebView2 (live rows).
4. Whether `pack.ts` can take a Hybrid header and label without touching RP behavior (read the file when planning B1b).
5. Achieved s1b recall numbers, lexical index RAM and build time, Note 9 latency for the lexical path.
6. Whether an assistant-level container will exist at A's merge (decides route R-a placement).
7. `gc/mark.ts` reachability and `drive/exportConversations.ts` for any new store2 unit kind (R-b only).
8. `request/toolLoop.ts` internals relevant to the advertised-key gate (hv2assist).
9. Provider-disclosure strings for embeddings (none found by one regex; targeted search of `ChroMemoryModal` needed).

## 9. Maintainer decisions the sizing needs

| # | Decision | Recommendation | Consequence |
|---|---|---|---|
| 1 | B1 storage route: new top-level db field (R-a) versus new Store2 unit (R-b) | R-a | R-b adds about 15 files and a mandatory advisor challenge for no B1-visible benefit |
| 2 | Unknown or unmarked legacy turns: eligible or ineligible for automatic memory | Ineligible once a conversation has tool-capable history, else eligible; manual notes unaffected | More exclusion means less recall, never leakage *[R OPEN (CAND-07, QA-2); as a consequence of MC-12897 item 2 (this reconciliation's reading) it now also covers legacy workspace chats]* *[Ruled by MC-13231 (charter D2): ask once at first enablement; not ingested until the user chooses inclusion]* |
| 3 | B1 platform reach: desktop-only or all store2 platforms (Android reads in place) | Ship the read path wherever Hybrid runs, but measure on Note 9 before enabling by default | Note 9 RAM and latency are unmeasured |
| 4 | Injection budget: spec 8 items, 1,024 tokens, 384 per item versus ChroMemory's min(2400, 15%) | Spec values as a cap, with a new final-size check | Needs the new output-reserve logic regardless |
| 5 | Notes in settings-only `.rtb`: excluded (spec) even though `ltmSettings` is included today | Exclude notes, include only enablement flags | Behavior differs from the ChroMemory precedent; requires a deliberate allowlist entry |
| 6 | B2 timing and embedding provider disclosure | Defer B2 until B1 ships and is measured | Initial release stays keyword-first |
| 7 | Quick Chat shortcut default (Ctrl+Alt+Space) | Opt-in default off, user-set | App must be running; conflicts reported *[R settled by #2198 (Ctrl+Shift+Space, off by default, issue-text ruling)]* |
| 8 | Quick Chat approvals: reveal full UI (proposal) versus inline in compact view | Reveal full UI | Compact view never executes consent |
| 9 | Second window | Not now; main WebView compact first | Avoids the store2 generation and per-WebView singleton problems |
| 10 | Is Quick Chat allowed to raise `minHeight` below 500 globally, or compact size set at runtime only | Runtime-only if Tauri allows (UNVERIFIED), else lower the config minimum | Affects ordinary window behavior |

## 10. Dependency summary

A (assistant id) before B1a and C1. B1a before B1b before B1c and B2. Marker (hv2assist) before B1b's conversation-text path and before B2a; B1a with manual notes is marker-independent. D2 request-boundary contract before B1b merges (shared send path). C0 before C1 before C2 before C3; C3 after the D1/D2 prompt surfaces exist. Two stages never edit `utilityConversation.svelte.ts` concurrently.

## Reconciliation addendum (2026-12-18)

Appended by the spec reconciliation (`SPEC-RECONCILIATION.md` section 4); nothing above was deleted, and inline `[R ...]` tags mark the affected lines.

- B1 adapter: the section 6 contract "tool-enabled request carries no block" is reversed by MC-12897 item 1; tool detection still feeds the budget recompute, it no longer gates memory.
- W1: the workspace canary is amended by MC-12897 item 2 (project-local recall; crossing only under explicit user control). Classifier change: stub M1-W.
- L1 / legacy turns (section 4 item 3, section 9 item 2): OPEN (CAND-07, QA-2). *[Ruled 2026-12-18 by MC-13231; see the charter addendum below]*
- V11 file-context: section 4 item 1 is replaced by the turn-level reply note (MC-12701 Ask A, MC-12780); item 2's latch holds for assistant turns only (MC-12701 Ask B1); extraction approval applies only after a file boundary (MC-12897 item 3). The rewritten V11 is in SPEC-RECONCILIATION section 2.
- Section 9 item 7 (Quick Chat shortcut) is settled by #2198.

## Charter v1.2 addendum (2026-12-18, charterrec2)

Maintainer rulings recorded in `Agents/mc/charterrec2.md`; nothing above was deleted.

- **MC-13231 (D2), legacy chats:** when Hybrid memory is first enabled, one question asks whether eligible older chats without file-context markers may be used, explaining that they may hold unmarked file text. Until the user chooses inclusion these chats are not ingested; the choice is remembered; inclusion stays subject to the assistant, project and source boundaries, including MC-13232. This answers MC-12897 item 5 (CAND-07, QA-2).
- **MC-13232 (D3), unbound chats:** while a Hybrid chat is unbound it neither queries any assistant's cross-chat memory nor contributes to it; it is never assigned to the default assistant implicitly; its own history stays available in that chat. B1b's assistant scoping key follows this.
- **MC-13234 (D5), board reuse:** B1a and B1b come before the Shared Board. The B1 design accounts for authorship, audience-scoped retrieval and invalidation after edits or removals, so the board can reuse that work, and keeps assistant-private memory separate from shared notes.
- **MC-13230 (D1), recall count:** the recall cap 8 (MC-12895 item 2) stays the default and becomes adjustable when this area is next revised.
