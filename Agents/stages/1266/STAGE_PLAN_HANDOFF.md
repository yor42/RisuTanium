# #1266 (T3) sizing stage handoff

Stage: sizing and Gate 1 (docs only). Refs #1266; no closing keyword. Base origin/main 215978d8f.

- Deliverable: `Agents/stages/1266/PLAN.md` (v4, Gate 1 [EDITORIAL] after rounds REJECT, REJECT, EDITORIAL; senior-advisor CHANGE adopted) and rulings MC-7200..7208 in `Agents/mc/1266-plan.md`.
- Architectural decision: a new store2 kind (conversation page -> record leaf + turn-chunk leaves, types 31/32/33, req token `utility-conversations`), not an Iris-style side store; limits live in a config-root field `utilityHistoryLimits` (per-key integer, 0 = off).
- Stages: S1 format/codec/migration/backup (Tier 2, opus-reviewer + senior-advisor), S2 keyed conversations + history UI (opus-reviewer, writer is a dirty-tracking dependency), S3 usage accumulator + cap + display, S4 compaction. Order S1 -> S2 -> S3 -> S4 (S3 and S4 both edit `sendUtility`).
- Unresolved: Q7 device-only note wording (blocks the S2 string change only); TODO(evidence) E2 (sets the hard unit backstop), E3, E4, E12-E15.
- Cross-ticket items for lane A: PLAN.md section CROSS-TICKET (X1 limit-off encoding vs #1267, X2 .bin naming of limits, X5 shared hand-list merge order, X7 step summary vs #1265 S4).
- Next stage starts only after the maintainer is asked (MC-3621/3622). The next orchestrator reads PLAN.md and the repository, not transcripts.
