[REJECT]

# Gate 1 result, #1619 plan-v2 (static review, nothing executed except grep/gh/sed reads)

## Summary
The plan is sound on measurements, multiplatform and ranking. One tier misassignment blocks: T8 (ChroMemory used-store idle release) is Tier 1/Sonnet but changes the persisted-vector write lifecycle, a critical contract. Everything else is EDITORIAL. The fix is a one-row edit (T8 to Tier 2/Opus, A10 extended with a persist-ordering scenario).

## Findings

### F-1 SUBSTANTIVE (plan-level: yes, "Ticket backlog" T8, "Ranked levers" rank 9, Invariants I-8, A10): T8 is a critical contract mislabelled Tier 1
Brief rule: persisted read/write/GC/asset lifecycle is Tier 2 with opus-reviewer. T8 introduces a timer that persists then disposes a store a send used. Existing release path (`src/ts/process/memory/chroMemory/shadow.ts:231-245`) is only for prefetch-only stores, which by construction have no new vectors; the plan extends it to used stores, which normally do have unpersisted vectors, via `requestPersist(store, store.snapshot())` (async, fire-and-forget) then `dispose()` + `denseStores.delete`.
Failure scenario: idle timer fires, `requestPersist` is queued, store deleted; the user sends again at once, `denseStoreFor` builds a fresh store and reads the persisted vectors before the queued write lands, so it misses the just-embedded vectors (re-embeds, cost and latency) or a later persist of the new store races the older queued snapshot (older write overwrites newer, vector loss or duplicate). Also app kill between delete and persist completion. I-8/A10/M13 cover "persist spy called", not ordering against the next read or write completion. This is write-ordering/durability on persisted data, not just memory policy.
Follow-up class: blocks-merge for the plan (fix in plan): T8 Tier 2, Opus, designer plan with real-store fixtures; add acceptance "a send during/after release sees all vectors persisted so far; persist completes (awaited) before the key is removed from `denseStores`; older snapshot never overwrites newer", with mutants for each.

### F-2 EDITORIAL: T1 must keep `setDatabase` synchronous
`changeLanguage` is called inside sync `setDatabase` (`src/ts/storage/database.svelte.ts:86,783`, 11 callers). Awaiting a lazy locale there would change a boot/import/restore function to async. The plan says "boot prefetch ... 7 call sites awaited" but the DB language is only known after the store read, so only the browser language can be prefetched in parallel; for a DB language that differs, the load must be awaited before `setDatabase`/first Home paint (not inside it). State this in T1 scope. Tier 1 stays acceptable because language is not mutated or persisted (I-4), provided the call order before first save is untouched. A3 (ko at first paint) covers the outcome.
Class: fix-in-this-PR (T1 plan).

### F-3 EDITORIAL: S0 gating wording
T3, T4, T7, T8 correctly depend on nothing; T1/T2 depend on T0a only for a baseline (they can start, not "decided" by it). Plan says S0 "decides ranks 1-7"; fine, but note T1/T2 need not wait. Class: known-limitation.

### F-4 EDITORIAL: src-tauri/Cargo.lock is untracked
`git ls-files src-tauri | grep Cargo.lock` = 0 tracked; the plan already says it checked the main checkout's untracked lock and that the APK build's lock is not separately checked. Accurate; T9 must read the APK build's lock. Class: known-limitation.

## Checks per brief
1. Claims: all verified (list below).
2. Tiers: T4, T5, T6, T10 Tier 2/Opus correct. T8 wrong (F-1). T7 (tokenizer worker, no persistence) Tier 1 ok. T1 Tier 1 ok with F-2. T9 Tier 2 ok. T0a Tier 1 ok (marks gated by MEASURE; A0/M16 cover).
3. Multiplatform: worker pattern `new Worker(new URL(..., import.meta.url), {type:'module'})` already used at `stubPackClient.ts:102`, `assetHashJob.ts:70`, `scriptings.ts:2036`, so Node server/web/Tauri URL resolution is an established path; fallbacks (I-5) cover offline/worker failure. Asset compression is Tauri-only. No lever breaks Node/web found.
4. Ranking: sane. Missing levers of obvious weight: none found. Rank 4 (F9) correctly flagged chat-only.
5. Feature loss/migration: none implied; T1 does not rewrite the saved language (M9); T2 accepted first-open load (MC-9726).

## Verified claims
- Locale tables eager: `src/lang/index.ts:1-9` static imports of 7 plus English; 7 `changeLanguage` call sites (grep: welcomeFlow 2, languageSettingsData 2, languageShellSettingsData 1, database 1, productionBootUi 1) CONFIRMED.
- Argon2id on main via hash-wasm, `Kdf` seam `kdf.ts:13,20-30` CONFIRMED. Fresh wasm instance per call: `WASMInterface(wasmJson, 1024)` created per `argon2id` call with `setMemorySize(memorySize*1024+1024)` (hash-wasm dist/index.esm.js ~225-256, 660-665); only the compiled module is cached CONFIRMED (plan wording "fresh instance" is accurate).
- `tiktoken-rs` declared `src-tauri/Cargo.toml:22`, 0 other matches in `src-tauri` rs/toml CONFIRMED unused.
- F9: `findScrollRoot` `nearViewport.svelte.ts:108-118` uses `getComputedStyle` per ancestor; users are `cardAnimationHold` (Chat.svelte:730), SelectCharCard (via SelectCharGrid, imported by AlertComp), LongTextField; none on Home CONFIRMED. bottleneck-hunt F9 "1.1 s in one 4x profile" (INFERRED attribution there) CONFIRMED.
- Issues: #1504 (F2), #1503 (F1), #1508 (F6) CLOSED/COMPLETED; #827 MERGED (gh issue view; PR #881 mapping not independently opened, plan's claim consistent with the recent merges).
- Cargo.lock (main checkout, untracked): tauri 2.12.1, tauri-utils 2.10.1; tauri 2.12.1 Cargo.toml `default` includes "compression" CONFIRMED (cargo registry copy). tauri-utils assets.rs lines not re-read (UNVERIFIED by me).
- Measured numbers spot-checked against sources (9): phase1 Add.2 lines 100-126: 830 ms, ~350 ms fetch, 164 resources, ~275 ms compile/eval, 172 ms unattributed, store2Reads 517 ms, previousOfTree 97 ms (1418-1515), checkNewFormat 145, onMount 1960; P0 table checkNewFormat 138/136; async-measurements Argon2id row (1016/799/845 main; worker gaps 10-28 ms; 18.2 ms JS SHA-256/2 MiB; 192 ms/MiB invoke); dev-p2b decisionMs 54.1/268.8 median/max.
- previousOfTree not moved by #881: not re-verified by code; the Add.2 measurement is pre-#827 (plan itself says the breakdown is stale and S0 resolves it).
- Not verified: 1,887,830/6,063,255 eager bytes (Nov-5 dist, arithmetic = 31.1%); owed-rows cells, PSS +84.6 MiB; MC-9720..9727 texts (answers.md only).

## Simpler path
None found. For T1/T2 the simplest mechanism is the plan's own lazy imports; the Home-only first-paint path is already structurally separable.

## Open items
- T8 re-plan (F-1). D6, D9 remain data-gated in their sessions.
