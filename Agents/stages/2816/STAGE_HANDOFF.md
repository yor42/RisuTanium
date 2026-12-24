# #2816 stage handoff

- PR: `claude/rcbsrows`, findings only, no application code. Findings: `Agents/Findings-2026-12-24-rcbs-default-engine-rows.md`.
- Builds measured: `34f043794` (first rows and the older-build comparison), `2dcd07c06` (release and #2868 rows), `af406824` (release re-run).
- Decisions: the `88f0dfff4` before build was not made (memory floor); `34f043794` stood in for it. No MC entries were written.
- Unresolved: card state leak (#2896), D4 (#2897) and the slow first send (#2900) passed their re-run on `af406824`; legacy-parser out-of-memory restart loop (#2901); typing lag in a Studio question title with 30 questions (reported to lane A).
- Tests: device and PC rows only; no unit tests changed.
- Not run: `pnpm dev` wasm load; the optional host-refusal timing; the `88f0dfff4` build. JDK path follow-up: #2909.
- Next: nothing owed by #2816.
