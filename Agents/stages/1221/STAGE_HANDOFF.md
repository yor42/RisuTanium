# Stage handoff, #1221 restore spares foreign vector folders

- Change: `vectorOps.clear` (src/ts/drive/rtb/sideStores.ts) deletes only non-foreign folders and stray keys; `accept` skips backup records under a spared foreign seg (`SideSkip.why = 'foreign-folder'`).
- Decisions: MC-6930..6933 in Agents/mc/1221-restore-foreign.md (maintainer, 2026-12-02, via lane A).
- Tests: src/ts/drive/tests/rtb/vectorsSection.test.ts (reproducers for v1 row, absent, newer; seg collision; failed head read leaves store untouched; G3 and G5 updated). Red on the pre-fix source, green after.
- Unresolved: none. The foreign-folder skip shows in the notice through the existing named-side path; no new string.
- Next stage: none; #1222 (tests in the same area) may start after this PR merges.
