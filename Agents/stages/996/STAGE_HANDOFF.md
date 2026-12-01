# #996 stage handoff: N2/N3 run stage (2026-12-01)

- Completed: harness and generator code (`Agents/Tools/chromem-bench/`), the paid run S0..S4 under the approved caps, and the findings `Agents/Findings-2026-12-01-ltm-n2-n3.md`. Plan stage: `Agents/stages/996/N2-N3-PLAN.md` (merged earlier).
- Decisions: MC-6400 funded in principle, MC-6401 exact spend (Reduced, cap $8.50), MC-6402 mix row dropped (maintainer answer). SC projection trip ($1.171 vs $1.17 trigger) was put to the maintainer, who chose to run S3 and S4.
- Result: 5 rows (en, es, ja, ko, zh). hybrid jev30 vs base at budget 600 adds packed recall +0.063..+0.133 (all intervals exclude 0) but N3 answer accuracy only +0.036..+0.065 (intervals touch or include 0). Stop rule not met, usefulness not shown. kw3 (free) matches or beats jev30 on N3 in 4 of 5 rows.
- Spend: $3.470 of $8.50 (ledger `%TEMP%\risu996n2\run\spend.jsonl`). Raw outputs in `%TEMP%\risu996n2\run\` (not committed).
- Unresolved: mixed-script row not built; product decision on default-on rerank belongs to the maintainer; stronger main model untested.
- Next stage (only after the maintainer is asked): optional follow-ups listed in the findings "Open points".
