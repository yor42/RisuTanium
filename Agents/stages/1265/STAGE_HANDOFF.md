# STAGE_HANDOFF #1265 (T2 security policy plan), 2026-12-04

Delivered: docs-only plan `Agents/stages/1265/PLAN.md` (v3 plus Gate 1 record and 11 carried amendments) and rulings `Agents/mc/1265-plan.md` (MC-7190..7198). No application code. PR refs #1265 (no closing keyword).

Decisions: one choke point kept; capability class beside legacy ToolClass; per-turn allowance in memory; device-local audit file `consent/tool-audit.json`; grants file v1->v2 with `cap`, `url`, `exp`; instruction-file writes never always; folder binding needs device-local consent; future auto-approve slot lands inert.

Gate 1: round 1 opus-reviewer REJECT (F1-F5), round 2 fresh opus-reviewer EDITORIAL (no blockers).

Stages (each its own PR/session; Orchestrator decides child tickets vs sub-PRs): S1 class table, S2a/b/c gate order + grants v2 + dialog/consent, S3 allowance, S4 audit, S5 inert slot, S6 i18n + device rows (rides each). S1+S2 before T5/T6/T7; S3+S4 before T6; S5 before T7.

Unresolved for later: PLAN.md Open items 1-8 (wording, denyPaths grammar, T3 cap wording per MC-7196, kill-switch UI, folder-consent UI). Cross-ticket needs from #1266 and #1267 are requests, not agreed; sibling plans were not on origin when this was written.

Next stage: the S1 implementation session starts only after the maintainer is asked (MC-3621/3622).

## Final state (S6, 2026-12-12)

S1 to S5 merged (#1299, #1310, #1312, #1351, #1362, #1366; #1368 and #1369 closed their follow-ups). S6, the owed device rows, is in `STAGE_S6_HANDOFF.md`: five rows passed on a Note 9, and the four not run have dispositions (hosted two-page row does not apply; stdio line rides #1268; Hybrid hint rides #1271; stale-grant row stays unit-tested). That PR closes #1265. Scope ruling MC-10740.
