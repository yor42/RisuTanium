# #1383 Lore Plus: research and options paper

- Ticket: #1383 (Refs, investigation only; no application code in this PR).
- Base: `origin/main` `2c4aa3001`, worktree `1383-research`, branch `claude/1383-research`, 2026-12-05.
- Maintainer rulings taken in this session: MC-8070..MC-8075 (`Agents/mc/1383-research.md`).
- Evidence: four read-only investigations (reports kept in scratch outside the repository) plus the parent's own re-checks, marked "re-checked" below. Line numbers are from this base and must be re-opened before any edit.

## 1. Summary

Upstream added "LoreBook+" (`character.lorePlus`) on 2023-11-13 as an experimental lorebook matcher that ranked entries by embedding similarity to recent chat instead of key matching. Upstream deleted that engine on 2024-04-15 without saying so in the commit message, and left the flag, its toggle, its help text and its card export in place. Upstream and the fork are in the same state today: the flag hides the key, secondary key, insert order, selective, regex and case-sensitive fields in the classic editor, and those hidden fields still take effect. A user who switches it on loses sight of live settings and gets no new behaviour.

The fork already has most of the parts of a real feature: ChroMemory's lore recall (an opt-in, tested hook that adds entries the key scan missed, within the unused budget) has a slot reserved for dense (embedding) ranking that was never filled. Recommended direction, chosen by the maintainer: **Option B, a semantic recall add-on switched by the existing `lorePlus` flag** (section 5).

## 2. What upstream intended (verified from upstream/main history)

- `c3f422104` (2023-11-13, "[feat] lorebook plus", re-checked): added the `lorePlus` character boolean, a Check in the lorebook settings with Help `lorePlus` plus the "experimental" marker, and an `{#if !lorePlus}` block in the entry editor that hides activation keys, secondary keys, activation probability, insert order and the selective and random-activation checkboxes (the regex and case-sensitive checkboxes joined that hidden block later, when they were added). In `process/lorebook.ts`, `loadLoreBookPrompt` returned early into a new `loadLoreBookPlusPrompt()` when the flag was set. That function gathered character, chat and global lore, took the last `scanDepth` messages, embedded them with `HypaProcesser('MiniLM')`, cached each entry's vector in `lore.loreCache` (`{key: content, data: [base64 Float32]}`), sorted entries by similarity and filled `tokenBudget`. Keys, order and selective did not matter in that path, which is why the editor hid them.
- Same-day follow-ups `29c572646`, `adf6965c1`, `bca5d1872`: saving and list fixes only.
- `706e208f5` (2024-04-15, "Refactor loadLoreBookPrompt function in lorebook.ts", re-checked): deleted the `if(char.lorePlus)` branch and the whole `loadLoreBookPlusPrompt`. No later commit restored it. That this was a deliberate abandonment is an inference; the message is silent.
- 2024-05 card V2/V3 import/export put `lorePlus` in `extensions.risuai` (fork `characterCards.ts:1859` import, `:2112` and `:2769` export).
- Help text, reworded since but unchanged in meaning: "LoreBook+ is an experimental feature that uses vectordb instead of plain string matching..." (fork `en.ts` help `lorePlus`; label "LoreBook+"; present in every upstream locale).

### Upstream compatibility constraints (MC-175, MC-774)

- `character.lorePlus?: boolean` (`database.svelte.ts:1625`, `:1723`) is an upstream field: it must keep round-tripping through `.bin` and through `extensions.risuai.lorePlus` in V2/V3 cards. The fork may give it engine meaning; upstream will simply keep ignoring it.
- `loreBook.loreCache?: {key, data[]}` is upstream-declared and exported as `extensions.risu_loreCache` (re-checked: upstream `characterCards.ts:1188`, `:1218`; fork `:2019`, `:2049`). Nothing reads it in either engine. It must be passed through untouched.
- The fields the flag hides (`key`, `secondkey`, `insertorder`, `selective`, `useRegex`, `extentions.risu_case_sensitive`) are live in the fork engine regardless of the flag (`lorebook.svelte.ts:503`, `:795-814`); `activationPercent` acts only through the `@@probability` decorator after `loreEntryMigration.ts` (bookVersion 2).
- Modules and the plugin API do not expose the flag by name. Module lore is shown without it (the flag is only passed to the character and chat lists).

## 3. Reference points

### 3.1 Community plugin (read-only, summarised in our words; no code reproduced)

The local community helper plugin is an in-app authoring assistant: it edits characters, modules and lorebooks through a chat UI, with proposals, previews and undo, using the host's LLM call. It does not change which lore activates at send time. It computes no embeddings and never reads the Lore Plus flag or its fields. The parts relevant to us are UX precedents only: a "which lore is active right now" diagnostic built on the host's current-lore API, a check for entries pointing at a missing folder, and capped lore summaries given to its model. The premise that it was a runtime lore enhancer is refuted.

### 3.2 opencode (public docs, opencode.ai/docs: rules, agents, skills, compaction)

opencode layers context by concatenation, never by override: a fixed base, then global and project instruction files root-most to nearest, then directory-scoped instruction files that load only when the agent reads into that directory. Skills show only an id and a one-line description at every step; the full body is added when the model calls a load tool (or the user names the skill), and entries with no description, or with model invocation disabled, are not advertised. Loaded instructions are deduplicated while still visible in history and can be reloaded after compaction drops them; compaction keeps recent turns verbatim beside a running summary. Only the docs were read, not the source.

Transferable ideas: (a) a two-tier lore shape, with an always-on core plus an index of one-line descriptions whose body loads on demand; (b) scene-scoped loading (place, faction, character entries load when the scene touches them), in a deterministic order; (c) "already injected" tracked against what the prompt actually still carries; (d) fixed section order with authors controlling precedence by ordering. Idea (a) is Option D below; (b) and (c) are already approximated by keys, decorators and the recall step's miss-only rule.

## 4. Our engine today (verified unless marked inference)

- Gathering (`lorebook.svelte.ts:181-212`): character `globalLore`, then chat `localLore`, then enabled module lorebooks, cloned. Index order identifies the source.
- Settings (`:241-256`): per-character `loreSettings` (`tokenBudget`, `scanDepth`, `recursiveScanning`, `fullWordMatching`, fork-only `fullWordAsciiBoundary`, `cjkWordStart`) over DB defaults `loreBookDepth`/`loreBookToken`. Module and chat entries follow the character's settings.
- Matching (`:270-437`, `:790-842`): comma-split keys, optional regex keys, case folding unless case-sensitive, full-word or space-stripped substring, secondary keys as an AND query when selective, negative queries from decorators. About 35 decorators (`loreScanDecorators.ts:5-39`) control depth, position, injection, probability, priority, recursion and activation timing.
- Ordering and budget (`:915-967`): actives sorted by priority (default `insertorder`), kept while they fit `tokenBudget` (a too-large entry is skipped and smaller later ones may still fit), `inject_lore` targets settled, then re-sorted by insert order for placement.
- Placement (`index.svelte.ts:1565-1695`, `:2256`, `:2574-2593`): the template's `lorebook` slot, description-adjacent positions, depth 0 after everything, or spliced into history at a depth.
- **Lore recall** (the plug point, re-checked): when ChroMemory is the memory engine and `ltmSettings.searchLore` is on (`index.svelte.ts:1548`), a `LoreRecallTap` is passed into the scan. After the budget cut, it can add entries that were evaluated and missed on their primary key, excluding entries with authored-rule decorators, selective, regex, folder/child/constant, keyless and linked entries. Query: the last 500 characters of the newest sent message. Ranking: BM25 over a per-character lore index built off the send path, with an admission threshold `LORE_TAU = 0.02` (`loreRecall.ts:138`) and at most `LORE_MAX_PICKS = 1` pick per send (`:141`), within `min(unused budget, loreRecallCap)`. The scan enforces miss-only, no duplicates and budget, and skips recall when any entry was cut for budget. The trace type reserves `rank: {lexical, dense: null, fused: null}` (`:113`, `:401`): **dense lore ranking is a reserved, unimplemented slot**.
- Memory engines: supaMemory, hypaV2, hypaV3 and hanuraiMemory summarise and/or embed chat, never lore. ChroMemory does BM25 chat retrieval with optional dense vectors fused by RRF (`retrieval: 'hybrid'`).
- Android embeddings (re-checked): ChroMemory's dense embedder refuses local transformers.js models on phones (`denseEmbedder.ts:29`, reason `local-model-on-phone`), so dense retrieval on the phone works only with a remote provider (custom URL, OpenAI, Voyage). The default model `multiE5Small` is local, so default hybrid degrades to lexical on the phone. Local models download from huggingface.co on first use; no model ships in the APK (not exhaustively checked). There is no verified offline semantic path on Android.
- Stored but unused by the scan: `lorePlus`, `loreCache`, `activationPercent` (only via migration to a decorator), modes `multiple`/`constant` (only ChroMemory reads `constant`). Side finding: `disable_ui_prompt` collects `disabledUIPrompts` in the scan but the array is never returned (`:461`, `:751-757`, `:1106-1116`); not traced further, leftover L2.

## 5. Options

Every option keeps `lorePlus`, `loreCache` and the entry fields round-tripping unchanged in `.bin` and cards, and keeps characters without the flag byte-identical in the prompt (guarded by the existing probe and recall parity tests: `lorebookProbe.compat.svelte.test.ts`, `lorebookRecallTap.svelte.test.ts`, `sendChatLoreRecall.svelte.test.ts`, `chroMemory/tests/s0Parity.test.ts`).

### Option A: honest cleanup only

The flag stops hiding fields (or the toggle is hidden), and the help text says it has no effect in this build.
- User value: low; removes a trap.
- Format: none. Mobile UI: trivial.
- Tests and risk: one editor test; negligible risk.
- Size: Tier 1, one PR.

### Option B (recommended, chosen): semantic recall add-on switched by `lorePlus`

Key matching and every decorator stay exactly as they are. With `lorePlus` on, a recall step runs after the budget cut and adds entries chosen by meaning rather than keys: lexical BM25 (existing) fused with dense similarity (new, filling the reserved slot) between the recent chat and each eligible entry, within the unused budget and a pick cap. The editor stops hiding fields, because they work.
- User value: high for large lorebooks and for entries whose keys the chat paraphrases instead of naming; it is what upstream's help text has promised since 2023, done without throwing away keys and decorators.
- Data format: no new persisted entry field. Switch: the existing upstream `lorePlus` boolean (MC-8071), so upstream sees the same field it always had. Settings such as the pick cap go in an optional per-character fork-only key (absent = defaults), on the pattern of `fullWordAsciiBoundary` (exact home, `loreSettings` vs a fork store2 key, is a Stage 1 sizing question; it must be additive and upstream-ignorable, MC-350). Vectors live in a fork-local, rebuildable cache keyed by entry content hash and embedding model, never in `loreCache` (MC-8074). No migration is needed because nothing old is rewritten. A cache built by an older build is discarded and rebuilt rather than reused.
- Compatibility consequence (accepted by the maintainer with MC-8071): a card imported with `lorePlus: true`, from upstream or elsewhere, starts using recall in this fork.
- Android: dense ranking only with a remote embedding provider; without one, recall runs lexical-only and the settings say so (MC-8072). PC may use a local model.
- Engine coupling: the recall step leaves the ChroMemory gate and runs whatever memory engine is selected, reusing ChroMemory's lore index and ranking code (MC-8073). How the existing ChroMemory "search lore" setting relates to `lorePlus` (merge, keep both, or migrate) is an open product question for Stage 1 sizing (Q1).
- Budget: recall fills only budget the key scan left unused, up to a per-character pick cap (default 3, today's hard-coded value is 1) and the existing recall token cap. Key-matched lore is never displaced (MC-8075). Today's rule that skips recall when any entry was cut for budget stays.
- Mobile UI cost: moderate. One toggle (exists), a pick cap, an embedding provider status line ("semantic: on / lexical only: no remote embedding provider"), in both the classic settings and Studio lore settings; 8 locales.
- Tests and risk: parity guards for flag-off characters; recall eligibility, cap and budget tests (existing harness); dense ranking with a fake embedder; a timeout so a slow provider never blocks the send (as `dense.ts` does for chat); a phone fallback test; cache invalidation on content or model change. Risks: send-path latency (embedding the query each send), remote embedding cost and privacy (the recent chat is sent to the embedding provider, which the settings must say), and the cache lifecycle (a persisted-asset/GC contract: Opus review).

### Option C: faithful revival of upstream's 2023 engine

With the flag on, embedding ranking replaces key matching for that character's lore, as upstream did.
- User value: medium; it simplifies authoring but discards keys, decorators, priority and the recursion authors rely on, and it fails outright on the phone without a remote provider.
- Format: could reuse `loreCache` (bloats cards with a multi-KB string per entry, model-specific).
- Tests and risk: high; two engines to keep in parity with the probe and Studio dry run.
- Size: Tier 2, two to three stages. Not recommended.

### Option D: layered lore index (opencode skills pattern)

Entries marked "on demand" send only a one-line description in an index; the full body enters when a scene trigger fires or when the model asks for it through a tool call.
- User value: potentially high for very large worlds, but depends on models with tool calling and adds a round trip per load on the phone.
- Format: a per-entry marker, best carried as a new decorator line (upstream would show it as text, a visible compat cost) or a fork-only field.
- Tests and risk: high; new prompt shape, tool loop, Studio probe changes.
- Size: Tier 2, three or more stages. Worth revisiting after B.

## 6. Proposed stage split for Option B (each its own ticket session and PR)

| Stage | Scope | Tier | Review |
|---|---|---|---|
| S1 | `lorePlus` becomes the recall switch independent of the memory engine. The lexical recall step moves out of the ChroMemory gate. The pick cap becomes a per-character setting (default 3). The classic editor stops hiding live fields. Help text is reworded in 8 locales. Settle Q1. | 2 | designer, Gate 1, Sonnet Gate 2 (send path, no format change) |
| S2 | Dense ranking in the recall step: embedder choice (reuse the ChroMemory embedder resolver, remote-only on phones), RRF fusion, query timeout, fork-local vector cache keyed by content hash and model. | 2 | designer, Gate 1, `opus-reviewer` (cache persistence and GC lifecycle) |
| S3 | UI: pick cap and status line in classic settings and Studio lore settings, provider/privacy note, phone fallback notice; device rows on a Note 9 (remote provider on; no provider gives lexical with the notice). | 1-2 | Sonnet Gate 2, device rows |

S1 is useful alone: lexical recall for every memory engine, switched by the flag users already see.

## 7. Open questions for Stage 1 (product, to ask then)

- Q1: relation between ChroMemory's existing `ltmSettings.searchLore` and `lorePlus` (keep both, make `lorePlus` the only switch and migrate, or have `searchLore` act as a global default).
- Q2: which embedding model Lore Plus uses (the ChroMemory/memory embedding setting, or its own per-character choice).
- Q3: whether Studio keeps the toggle behind `useExperimental` (`StudioLoreSettings.svelte:36`) once it has a real effect.

## 8. Leftovers

- L1: Option B implementation, Stages S1 to S3, new tickets to be filed by lane A when the maintainer schedules them.
- L2: `disable_ui_prompt` collects `disabledUIPrompts` that the scan never returns; trace whether another consumer handles it, or file a defect.
- L3: Whether any embedding model files ship in the APK, and a measured local-model run on the Note 9 floor, only if an offline path is wanted later.
