[EDITORIAL]

# Gate 1 round 2 re-check, #1619 plan-v3 (fix diff only)

## Summary
F-1 closed: T8 is Tier 2 / Opus with its own designer plan; I-8 (a)-(d), A10b-A10g and mutants M17-M20 cover send during/after release, persist-before-key-removal, older-never-over-newer, and the app-kill limitation. F-2..F-4 folded. No new SUBSTANTIVE defect; two EDITORIAL notes. Static review only (read diff and source, grep); nothing executed.

## Closure
F-1 CLOSED. Verified in worktree C:/Projects/RisuAI/.claude/worktrees/1619-design:
- shadow.ts:239-241 queues requestPersist(store, store.snapshot()) then dispose + denseStores.delete, no wait. CONFIRMED.
- vectorPersist.ts:601-610 requestPersist returns void (void enqueue). CONFIRMED.
- enqueue (445-460) resolves even when op.run() returns false (op only remembered); runPersist returns false when gated (537; openGate 437: holds or hidden). CONFIRMED, so "written, not merely queued/remembered" in I-8 is needed.
- Chunks written before head (569-579): (d) holds, disk stays readable at previous head.
- Head-generation check at 555 as cited; disposed-store shortcut at 533 applies only without a snapshot, basis for M19. CONFIRMED.
- LRU eviction shadow.ts:194-203 same queue-then-dispose pattern; A10e eviction variant labelled DESIGNED, NOT DEMONSTRATED (honest).
- Tier consistency: rank-9 row, T8 backlog row, Expected files, MC-9723 effect all Tier 2 / Opus. MC-9723 ruling kept. Mutants map one-to-one to A10b-A10f.

F-2 CLOSED. lang/index.ts:15-44 sync changeLanguage; database.svelte.ts:783 calls it inside setDatabase. Plan keeps setDatabase sync, prefetches only the browser language in parallel, awaits a different saved language before setDatabase/first Home paint, call order before first save unchanged (I-4, A3, Expected files).

F-3 CLOSED (known limitation; T1/T2 need T0a only for baseline). F-4 CLOSED (known limitation; T9 reads the APK build's own Cargo.lock).

## New findings
- N-1 EDITORIAL, known-limitation (T8 designer). runPersist returns true for outcomes that wrote nothing: gate skip (536), foreign head (553), head-generation mismatch (555), out-of-range dim (542), nothing to write. I-8 needs "actually written", so the awaitable outcome must separate written / nothing-to-write / not-persisted. Otherwise a release on a skip page or a 555 mismatch drops live vectors and costs a re-embed. Plan's "awaitable persist outcome" leaves room for this; the T8 designer should make it a three-way result.
- N-2 EDITORIAL, known-limitation (T1 designer). setDatabase stays sync and applies only an already-loaded table. Only the boot path is stated to await the saved language. Other setDatabase callers (11 per Gate 1, not re-counted) include import/restore; a restored DB with a different language would show English until reload unless that caller awaits the loader. Unverified suspicion; T1 designer should enumerate callers.

## Simpler path
None found. Awaiting the persist before key removal is already the simplest mechanism closing the T8 failure class.

## Evidence
Read: v2-v3.diff, gate1-result.md, shadow.ts:180-250, vectorPersist.ts:430-645, src/lang/index.ts:1-44. Grep changeLanguage in database.svelte.ts: lines 3, 783 (line 86 not opened). No commands executed beyond reads; no scratch files other than this report.
