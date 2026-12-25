# Stage handoff: #2942 (the settings report for bug reports kept private content), 2026-12-25

- Stage: one PR from `claude/bugreport`, Tier 1. It closes #2942.
- Decisions: MC-16520 (allow-list with checked values), MC-16521 (built-in model names only), MC-16522 (lists shown as counts), all in `Agents/mc/bugreport.md`.
- Mechanism: `src/ts/settingsReport.ts` holds one rule for every field of `Database` and of the legacy key fields. Only switches, finite numbers and members of closed lists keep their value. The file and the clipboard copy are the same text. The stored database is only read.
- A new database field: `pnpm check` and `src/ts/settingsReport.test.ts` fail until it has a rule in `REPORT_RULES`. Use `text`, `count` or `out` for anything a person, a plugin or a provider can write.
- A new option in a menu whose rule is a `choice` shows as `(custom)` until it is added to that list. Nothing leaks in that case.
- Changed: the export button, its tests, a comment in `src/ts/secretFields.ts`, and `docs/wiki/Settings-Advanced.md`, which keeps the warning for 0.1.4.
- Tests: the new reproducer fails on the 0.1.4 component. Mutants that let a choice, a text or an unknown field name through, and a new unclassified database field, all fail the tests.
- The buttons beside it: "Show Request Logs" shows full message text and "Show Statistics" shows counters. Both open only a popup on the person's own screen and write no file, so they are unchanged. The wiki now says that the log contains the message text.
- Release note sentence: "Export settings for bug report no longer includes Utility conversations, workspace files, assistant memory, prompts or other text you wrote; if you shared a report made with 0.1.4 or earlier, check what it contains."
- Next stage: none. Lane A merges and removes the worktree.
