# #2816 stage handoff

- PR: `claude/rcbsrows`, findings only, no application code. Findings: `Agents/Findings-2026-12-24-rcbs-default-engine-rows.md`.
- Builds measured: `34f043794` (first rows and the older-build comparison), `2dcd07c06` (release and #2868 rows), `af406824` (release re-run).
- Decisions: the `88f0dfff4` before build was not made (memory floor); `34f043794` stood in for it. No MC entries were written.
- Passed their re-run on `af406824`: card state leak (#2896), D4 (#2897), slow first send (#2900).
- Unresolved: legacy-parser out-of-memory restart loop (#2901); known limitations: typing lag in a Studio question title with 30 questions, and the slower `{{lastmessage}}` card open (not re-run).
- Tests: device and PC rows only; no unit tests changed.
- Not run: `pnpm dev` wasm load; the optional host-refusal timing; the `88f0dfff4` build. Follow-ups: #2911 (`pnpm dev` wasm load), #2909 (JDK path).
- Next: no device or PC row is owed under this ticket; the `pnpm dev` check moved to #2911.
