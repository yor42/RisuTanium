# Stage handoff: #2263 Hybrid waiting questions over Home

- PR: see the PR for `claude/homeq` (Closes #2263). Tier 2, opus-reviewer Gate 2 (consent surface, display-only). Decisions: MC-13340, MC-13341 (`Agents/mc/homeq.md`).
- Finding: Hybrid cap questions and tool approvals already reached Home (shared engine, unconditional hold in `HomeShell`, global alert queue); proven by guards that pass on the base. The fix is the missing "who asks" label.
- Changed: `stdioSpec.ts` (label normalisers), `utilityConversation.svelte.ts` (`askingRunLines`, `CapPrompt.run`), `utilityQuestions.svelte.ts`, `toolLoop.ts`, `toolAuthorize.ts`, `toolApproval.ts`, `alert.ts`, `ToolApprovalPrompt.svelte`, `en.ts` + 7 locales, tests (5 new files, 9 extended or loosened).
- Tests: targeted directories pass; `toolGrantsV2` failed once in a large directory run and passes alone (it fails the same way on base sources: audit-write leak under load). `svelte-check` 0 errors. Mutants M1-M3, M6, M7, M10, M14, M14a, M16-M19 each fail a test.
- Unresolved: no device row. Open limits in MC-13341 (no mounted Home/Utility screen answers No; untitled wording; invisible characters).
- Next stage: none; lane A merges.
