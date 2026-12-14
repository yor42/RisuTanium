# #1919 PC stage (addendum to STAGE_HANDOFF.md and STAGE_HANDOFF_BUILD.md)

## Completed
- Windows PC rows H1 to H4 for PR #2058 (`claude/hybridfolder`, head `30720c25b`) run on a desktop release exe built from that head. All four PASS. Record: `Agents/Findings-2026-12-14-hybrid-folder-pc-rows.md`; MC-11940, MC-11941 in `Agents/mc/h1h4.md`. Docs-only PR from `claude/h1h4`, `Refs #1919` only: PR #2058 closes #1919.

## Verdicts
- H1 PASS, H2 PASS, H3 PASS, H4 PASS (evidence and caveats in the findings file).

## Not observed (not failures)
- The Hybrid audit row an Undo writes (MC-11920); the larger Undo panel (the step's Undo button restored the file directly); a deny-rule control for H4; a streamed Hybrid turn with folder tools.

## Unresolved
- The sandbox profile keeps the run's settings (Custom API with the mock URL), a workspace, a preset and a folder root; remove or reuse as the maintainer prefers.
- #2058 itself stays with its session and lane A: this stage changed no application code and does not merge it.

## Next
- Lane A: merge #2058 on green CI (its PR body says the PC rows were not run; they now were, see the findings file), then this docs PR.
