# #2816 stage handoff

- PR: `claude/rcbsrows`, findings only, no application code. Findings: `Agents/Findings-2026-12-24-rcbs-default-engine-rows.md`.
- Builds measured: `34f043794` (first rows and the older-build comparison), `2dcd07c06` (release and #2868 rows).
- Decisions: the `88f0dfff4` before build was not made (memory floor); `34f043794` stood in for it. No MC entries were written.
- Unresolved: D4 button jump (#2897); legacy-parser out-of-memory restart loop on very large expansions, also on `34f043794` (#2901); slow first send after import, new after `34f043794` (#2900); card state leaking between characters with identical text (#2896).
- Tests: device and PC rows only; no unit tests changed.
- Not run: `pnpm dev` wasm load; the optional host-refusal timing; the `88f0dfff4` build.
- Next: the PR stays a draft. On one new build with the #2897 and #2900 fixes (lane A sends the commit; start once the PC has about 15 GB free): D4 with its controls (first and ordinary message, both chat screens) and the T8 first send, 2 imports. Use `rel5-engine.bin` and the probe scripts in the session scratch folder.
