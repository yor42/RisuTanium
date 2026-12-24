# #2816 stage handoff

- PR: `claude/rcbsrows`, findings only, no application code. Findings: `Agents/Findings-2026-12-24-rcbs-default-engine-rows.md`.
- Builds measured: `34f043794` (first rows and the older-build comparison), `2dcd07c06` (release and #2868 rows).
- Decisions: the `88f0dfff4` before build was not made (memory floor); `34f043794` stood in for it. No MC entries were written.
- Unresolved: D4 button jump (#2897); legacy-parser out-of-memory restart loop on very large expansions (also on `34f043794`); slow first send after import, new after `34f043794`, cause not found; card state leaking between characters with identical text (#2896).
- Tests: device and PC rows only; no unit tests changed.
- Next: a short re-run of D4 and its controls on a build with the #2897 fix, using `rel5-engine.bin` and the probe scripts in the session scratch folder.
