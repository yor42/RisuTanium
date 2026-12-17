# Stage handoff: #2162 B1.0 Hybrid recall bench

- Completed: PR for branch `claude/bench2162` (base `b51df35f1`), Tier 1, docs and tooling only, no product code.
- Decisions: MC-12570, MC-12571 (`Agents/mc/2162.md`). Open for the maintainer: the 8-item cap (binding limit) and context fusion.
- Changed files: `Agents/Tools/hybrid-recall-bench/{README.md,gen.ts,bench.harness.ts,vitest.hybrid.config.ts}`, `Agents/stages/hybrid-v2/B1.0-BENCH.md`, `Agents/stages/hybrid-v2/B1.0-bench-results.json`, `Agents/mc/2162.md`, this file.
- Tests: the harness's fixture checks pass (2 tests); the full run (27 cells) completed on the i9-13900KF desktop; the harness is not collected by `pnpm test`.
- Unresolved: Note 9 timings, real Korean text, dedupe and file-context marker are not measured (see B1.0-BENCH.md, Leftovers).
- Next stage: B1a notes store needs the maintainer's storage-route ruling (MEMQC-SIZING 2.1) and an assistant id from A. Start only after the maintainer is asked (MC-3621, MC-3622).
