# STAGE_HANDOFF-4 #1234 PR B plan addendum (PLAN-4)

PR: from `claude/1234-plan-4` (Refs #1234, no closing keyword; docs only, no application code). Base origin/main 1b5e36003; PR A (#1323) read at head b0ba2c33f. Decisions: MC-7600..7602 (`Agents/mc/1234-plan4.md`).

## What changed
- `Agents/stages/1234/PLAN-4.md`: PR B = chevron lever (single always-mounted ChevronRight turned by CSS keyed on `aria-expanded`); forced-layout lever as separate gated PR B2 (K1-K3, stop rule B2-0); attribution run P4-0 for the 358.8 ms gap; acceptance S12-B (N = 5 under rule R) and stop options; tests CH1-CH3/W17', mutants MCH1-6; PC before/after.
- Evidence packet (not committed): `%TEMP%\risu-b715\t1234-plan4\inv-report.md` (investigator, PC only).

## Evidence
Gate 1: PASSED (round 1 REJECT, round 2 EDITORIAL applied); record at the end of PLAN-4.md. Evidence was read from the investigator report (MEASURED on PC, not re-run here).

## Unresolved (maintainer, owners in PLAN-4 Open items)
1. Does a gap after all counts are final count under rule R (recommended: yes unless P4-0 shows a sampler/CDP artefact). 2. S12-B N = 5 always or sequential 3+2. 3. Stop choice if S12-B misses. 4. Device ruling: no Note 9 row for PR B alone (recommended).

## Next stage
Start only after the maintainer is asked (MC-3621/3622): PR B (chevron) and P4-0 (Note 9 attribution row, device-runner, NORMAL build of the PR A merge commit) are disjoint and can run in parallel; B2 waits on P4-0 and B2-0.
