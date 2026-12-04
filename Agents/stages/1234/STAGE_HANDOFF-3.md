# STAGE_HANDOFF-3 #1234 (Stage 2 plan: staged open of the headers)

PR: the docs-only PR from `claude/1234-plan-3` (Refs #1234, no closing keyword). Base origin/main 4d4ade8dc (contains Stage 1 and phone batch E). No application code changed. Decisions: MC-7570..7573 (`Agents/mc/1234-plan3.md`).

## What this stage did
- Read the Stage 1 Note 9 FAIL (Findings 2026-12-04 phone batch E) and profiled on PC (two Sonnet analysts, scratch builds of 4d4ade8dc, reports `%TEMP%\risu-b715\t1234-plan3\pc-report-{A,B}.md`, not committed): the 112-header open alone is 5-9 ms of script plus a 24-34 ms style/layout frame at 1x (80-96 and 150-221 ms at 4x); the body's first layout read pulls that style work into the click task; per body flush 7.3 ms at 1x, nearly all in `LongTextField`; synchronous `runOverlay()` in the colour tick changes nothing.
- Designer plan (Sonnet) `PLAN-3.md`, maintainer rulings (waves allowed, no placeholder), independent Gate 1: round 1 and 2 [REJECT], round 3 [APPROVE] (record at the end of `PLAN-3.md`).

## Plan in one paragraph
PR A: staged open. Expand all on a list over 16 cards opens 16 headers per frame (new `opening` set, item-positional, remapped on move/remove; new stager option `endFrame`), then bodies, then colour; lists of 16 or fewer behave as Stage 1. PR B (conditional): `field-sizing`/header icons for the second-gap margin. Lever 1 and a textarea-second-step body split are rejected with evidence. Bar: keep 120/100; sampling rule R proposed (first-task window every run, staged window 4 of 5 runs); the bar itself remains the maintainer's call after PR A's S12.

## Next
1. A ticket session implements PR A from `PLAN-3.md` (Stage 0 PC profile of the open flush first, non-gating; it may move `OPEN_WAVE` within 12-20). Native `sonnet-coder`; Gate 2 fresh Sonnet; no critical contract.
2. Note 9 S12 on a NORMAL build, 3 runs (plus 2 if the rule allows), same recipe as phone batch E.
3. Still owed from earlier stages: PC 1x/6x before/after, S3a-D1 with workspace files.

## Unresolved
Run 2's 300 ms mid-stage Note 9 outlier has no known cause; linearity of per-header cost on the Note 9 is INFERENCE; bar choice and rule R are the maintainer's after PR A.
