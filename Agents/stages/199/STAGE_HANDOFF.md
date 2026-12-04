# #199 stage handoff: plan (sizing and Gate 1), docs-only PR

Branch claude/199-plan from origin/main f2cfc3b89. No application code. Plan: Agents/stages/199/PLAN.md (rev 5.2). Decisions: Agents/mc/199-plan.md (MC-7350..7355) plus the brief rulings of 2026-12-04 on the issue (manual target, per-section checkboxes, trash snapshot + Restore toast, stubs and running work refused, characters only, no new persisted field, Tier 2).

Gate 1: passed after four rounds. Round 1 both reviewers [REJECT]; round 2 Opus [REJECT], independent [EDITORIAL]; round 3 Opus [REJECT], independent [EDITORIAL]; senior-advisor escalation after the third consecutive reject (keep the projection mechanism; one "installed shape" for every comparison); round 4 both [EDITORIAL], closed by an independent editorial check. The plan's dispositions tables carry every finding.

Architecture (see PLAN.md): the card reader gains a `returnCharacter` path on every card route (no slot added, no import headline); a pure projection gives per-path before/after for preview, apply and Restore; the apply is one synchronous stretch (guards re-checked, snapshot pushed and read back, fields written, both slots marked, markBootWrite); Restore uses the same guards and deep copies. Identity is kept; no new persisted key.

Residuals carried into Stage 1 (PLAN.md Risks and residuals): the no-false-change fixed point holds for characters installed by this build's builder; newGenData/screen-mode mismatch is a known limitation; orphan incoming assets after Cancel are swept in a later page load; the snapshot is purged by upstream after 3 days.

Next: Stage 1 (core: reader change, src/ts/cardUpdate.ts, unit tests and named mutants; critical contracts dirty-dependencies, persisted-read-write-gc, asset-lifecycle; Opus Gate 2), one PR, a new session after the maintainer is asked (MC-3621/3622). Stage 2 (UI, en.ts and all 7 locales) after Stage 1 merges. This PR uses "Refs #199"; #199 stays open.
