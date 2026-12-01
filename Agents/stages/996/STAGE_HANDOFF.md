# #996 stage handoff: N2/N3 plan stage (2026-12-01)

- Completed: the plan `Agents/stages/996/N2-N3-PLAN.md` (corpus design, models, prices with sources, per-step caps, spend control, measures, stop rule, privacy). No spend, no network, no harness code.
- Decisions made: Reduced recommended (about $4.6, cap $8.00), Full about $8.2 (cap $15.00), N2 only about $1.4 (cap $3.50); Gate 1 round 1 REJECT fixed in plan rev 2; one judge model (Jev); hybrid-only N3; cheap main model; a real multilingual embedder is required because the synthetic embedder cannot embed this corpus.
- Unresolved: the maintainer's approval of one exact spend (number, models, vendors); whether `engine.ts` accepts supplied vectors without an edit (check at step 3); live prices not fetched (web-fetch role blocked), so the preflight reads `usage.cost`.
- Next stage (only after the maintainer approves): implement the files listed in plan section 10, run S0..S4 under the caps, save raw outputs to `%TEMP%\risu-996n2`, write `Agents/Findings-2026-12-0x-ltm-n2-n3.md`, docs-only PR `Refs #996`, doc-verifier re-running a sample of cells offline.
