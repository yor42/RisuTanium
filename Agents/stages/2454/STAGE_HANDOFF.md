# Stage handoff: design of Node always-on S4a (#2453) and S3b (#2454)

Branch `claude/nodes3b4a-design` off origin/main `8262c0059`; docs only (no application code, no tests run). Closes #2453 and #2454 as concept issues; the build stages are new issues.

## Outcome
- Plan of record: `Agents/stages/2454/PLAN-S3b-S4a.md` r4 (S4a supervisor and Docker runner; S3b authority, onException and tool loop), built on the parallel #2457/#2460 workspace design (`claude/nodews-design`, `Agents/stages/2457/DESIGN.md`). Sizing `SIZING-S3b-S4a.md`; code surveys `SURVEY-S3b.md`, `Agents/stages/2453/SURVEY-S4a.md`.
- Rulings: `Agents/mc/nodes3b4a-design.md`: MC-14690..14699 (block used up) and pending nodes3b4a-P1..P7. MC-14691 (design part) and MC-14694 (location) are superseded by the nodews-design rulings MC-14760/14764; this pass dropped its own workspace unit.
- Build stages filed: #2605 S4a-1, #2606 S4a-D (Docker spike first), #2607 S3b-1a, #2608 S3b-1b, #2609 S3b-2 (direction; plan revision and its own Gate 1 after S3a-2, W2a and S3b-1b merge). Follow-ups: #2610 remote asker (MC-14692), #2611 tool steps in imported turn (MC-14698), #2612 HTTP MCP for scheduled runs (P2), #2613 unattended change limit (P4).

## Gates
- Senior-advisor challenge (`ADVISOR.md`): PROCEED WITH CHANGES, C1-C12 dispositioned in the plan.
- Gate 1 (fresh opus-reviewer each round): r1 [REJECT] (`g1-r1.md`, F1-F5), r2 [REJECT] (`g1-r2.md`, R2-F1), r3 delta [EDITORIAL] (`g1-r3.md`, E1-E2 applied by the session).

## Instructions for the next stages
- Order: S3a-1; W1a and M1 any time; S3a-2 and W1b; S3b-1a (#2607) any time; S4a-1 (#2605) after S3a-2; spike, QA-3, S4a-D (#2606); W2a, W2b; S3b-1b (#2608); S3b-2 (#2609) revision and build; FF-conv (#2571) beside any; S4b (#2455) after S3b-2, W2b, M2, FF-conv.
- The S3a-2 brief must carry interface requests I-3, I-6/I-16, I-9..I-11, I-15, I-17..I-19 (plan "Requests to other sessions"); I-10 must be in the delivery seam before it freezes.
- The nodews session receives R-1..R-8 (same section); R-1 (switch epoch in W1b) is a dependency of #2608.
- Open questions, each asked by the stage that meets its condition: QA-3 (Docker seccomp profile vs SYS_ADMIN, after the spike, #2606); QA-5 (sub-task writes) and QS-7 (no report for a run a restore ended), at #2609's revision.
- MC-14540 stands: Node command writes stay closed until S4b; evidence through seams, `nodeServerFixture` and S4a's development-only override.