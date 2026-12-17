# hybrid-recall-bench

B1.0 spike for the Hybrid Assistant v2 campaign (issue #2162, spec `Agents/RisuTanium-Hybrid-Assistant-v2.md`, sizing `Agents/stages/hybrid-v2/MEMQC-SIZING.md` sections 1.1, 3.1, 5). Results and interpretation: `Agents/stages/hybrid-v2/B1.0-BENCH.md`. No product code is touched or changed; the bench imports the shipped ChroMemory lexical modules as they are.

## What it measures

A Hybrid-shaped synthetic fixture (`gen.ts`, seeded, English and Korean, no real data) runs through `ChatUnitIndex` (`chatIndex.ts`, which uses `lexical.ts` and `units.ts`) and `packUnits` (`pack.ts`):

- Corpora: saved Hybrid conversations (user and assistant turns, about 20 messages each, 20% long assistant replies, half of those one unbroken block) and user notes (one short preference note per record). Language cells: `en`, `ko`, and `mix` (both languages in one index, a bilingual user).
- Planted facts: each has a topic word, a context word and a generated value that occurs in exactly one record (the gold). Confusers share the topic with another context and value. About 30% of the conversation facts sit in an assistant reply, so the per-item token cap can cut them.
- Four query styles per fact: `direct` (the value), `topical` (topic and context), `partial` (topic plus a context word the corpus never contains), `paraphrase` (neither word in the corpus; a control that shows lexical blindness by construction, not a quality figure).
- Quality: rank hit at 1, 5, 8, 30 (scored units only, no recency filler) and the pack hit rate under three profiles: Hybrid starting limits (8 items, 1,024 tokens, 384 per item; the per-item cap and 8-item cap are applied by the bench, `packUnits` has neither), and ChroMemory's `min(2400, 15% of context)` at 32k (2,400) and 8k (1,228) context, with `packUnits` defaults (no `headCount`, default reserve) and the shipped `SHADOW_COUNT_CAP`. A recency-only baseline packs the newest units under the Hybrid limits.
- Cost: fresh index build, append of one user/assistant pair, mid-removal rebuild, `rank` and `rankWithContext` latency, retrieval latency (rank, truncation, pack) with a cold and a warm token-count cache, heap growth of one index (after forced GC, records already held), tokens per code point under the app's default llama3 counter.

## Run

From the repository root (worktrees need a `node_modules` junction; use `node vitest.mjs`, not `pnpm` through a junction):

```powershell
$env:HYBRID_BENCH_OUT = "<dir under the temp folder>"   # default <temp>/hybrid-bench-out
$env:HYBRID_BENCH_QUICK = "1"                           # optional smoke run, two sizes per corpus
node node_modules/vitest/vitest.mjs run --config Agents/Tools/hybrid-recall-bench/vitest.hybrid.config.ts Agents/Tools/hybrid-recall-bench/bench.harness.ts
```

It writes `results.json` (environment block with commit, node, CPU, RAM, and every cell) and `tables.md` to the out folder. A full run takes a few minutes. The harness file is named `*.harness.ts`, so `pnpm test` never collects it, and the fixture checks inside it (determinism, one gold record per value, direct queries find their note) run only here.

## Limits

- Synthetic text: the filler comes from small template vocabularies, so absolute recall is an upper-leaning illustration, not a quality figure for real chats. Compare cells and styles against each other.
- The tokenizer is the app's default llama3 counter; other providers count differently.
- Timings and heap are best-case desktop numbers (named in the results); Android would be slower and was not measured.
- Heap deltas include sliced-string sharing with the held records, which matches the app (the messages stay in the database anyway).
- The Hybrid adapter, notes store and file-context marker do not exist yet; this bench assumes records map one to one to `MessageRecord`.
