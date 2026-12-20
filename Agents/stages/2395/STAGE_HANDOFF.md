# #2395 D0 stage handoff: Node always-on runner shape, claim and placement design

Ticket #2395 (`Closes #2395`; `Refs #2347, #2260, #2150`), branch `claude/d0design`, base origin/main `c1ae63c43`. Docs only: no application code, no tests run. Tier 2 design (critical contracts: durability/commit order, persisted read/write, security enforcement).

## Completed
- `D0-DESIGN.md` (designer, revision r4): O4 headless-page runner started by an opt-in supervisor; a server-only CAS document `save/__schedule-state.json` with its own routes as the single claim arbiter (every ledger rule stays in page code behind a backend seam of `updateScheduleState`); a lease lock taken only by servers that use schedules; enrol code over the CDP pipe only; remote approval channel with pending approvals in the lock holder's memory; credential interface for #2414; failure scenarios F1-F28; migration (Tauri file unchanged, new wrapper v1, `.bin`/`.rtb` untouched); staged plan S0, S1, S2, S3a, S4a, #2414, S3b, S4b, Pi row with tests and mutants.
- Rulings recorded in `Agents/mc/d0design.md`: MC-14210..MC-14219 (block used up) and d0design-P1..P8 (pending IDs; lane A assigns a new block at fold). MC-14210 and P4 are scope cuts; the rest are product rulings.

## Gates
- Gate 1 (opus-reviewer, fresh each round): `g1-r1.md` [REJECT], `g1-r2.md` [REJECT], `g1-r3.md` [EDITORIAL]; after the advisor's changes, a delta check of r3 to r4 in `g1-r4.md` [EDITORIAL]; its F29-F37 are stage obligations with closure conditions for S1, S2, S3a and S4a (the next stage plans read `g1-r4.md` with `D0-DESIGN.md`).
- Senior-advisor challenge (expensive to reverse): `ADVISOR.md`, PROCEED WITH CHANGES; C1-C5 applied as plan edits, C6-C11 listed as stage obligations.

## #2414 interface (MC-14216)
The runner uses profile keys only and never calls `/api/env-secret`; a `${NAME}` connection is skipped. #2414 narrows env-secret at runtime on a server where a runner is paired, against the predicate the S3a stage exports (`scheduleRunnerPaired()`, `caps.scheduleRunner`); details in `D0-DESIGN.md` section 6. Ordering: #2414 after S3a, before S3b and S4b.

## Next stage
S0 (throwaway viability spike) before any S1 code; its branch table can stop or reshape the plan. Each stage gets its own sizing, designer plan, Gate 1 (opus-reviewer) and its own ticket. The maintainer is asked before the next stage starts (MC-3621, MC-3622).

## Open
- QM-3 (Chromium sandbox in Docker): ask at S4a sizing.
- NQ6 (builds older than the per-run tools member): ask at S3a sizing.
- Proposed follow-up tickets (not filed), `D0-DESIGN.md` section 9: S0, S1, S2, S3a, S4a, S3b, S4b, Docker packaging, unpairing, grants-file write rule on Node, Utility/Hybrid on Node readiness, idle recycle, web push for waiting approvals (P4), orphan ledger pruning, Pi 4 measurement, recording who answered an approval.
- Note for lane A: P1 (unattended runs ask as attended runs; any page gives full answers, "always" included) deviates from the recommended option; the advisor's C10 puts the consequence on the set-time card and the approval dialog.
