# #1995 copyinv, class E4 and E5 (accessibility, tooltips, onboarding) stage handoff, 2026-12-13

Branch `claude/copyinv-e45`, one PR, `Refs #1995` (issue stays open). MC block 11620..11699 (`Agents/mc/copyinv-e45.md`: MC-11620 to MC-11622; the E2 and E3 PRs use their own files and later numbers).

## What this PR does
- Judges the 71 E4 and E5 paths not judged before, in ko, ja, cn, zh-Hant, de, es and vi (497 pairs): 17 locale edits, 1 maintainer-approved English edit (`onboarding.hideUnusedToolsLater`), everything else kept or reported. Per-pair record: `docs/workflow/ui-copy-coverage-e45.md` and `-keys.md`.
- Edits are in `src/lang/{en,ko,ja,cn,zh-Hant,de,es,vi}.ts` only. Placeholders, interpolations, CBS tags and line endings are unchanged (deterministic AST replace of the value node; diff check passed).
- German: six du strings converted to Sie as approved (two of them in this slice) and `hideUnusedToolsLater` written in Sie because its English changed. The other du strings stay.

## Decisions taken in this stage
- `help.defaultVariables` (es) entered the slice only because "defaultVariables" contains "aria". Help text is class E7 (not in this round), so its one proposed edit is reported under Needs review, not applied.
- A merge-script defect found during the work: edits to function-valued strings (those with `newSource`) were silently dropped from the first edit list. The edit lists were rebuilt and the three classes now count 17 (E4+E5), 396 (E2) and 221 (E3) locale edits. The defect was caught by comparing the first list with the edits already applied in the worktree.

## Evidence
- Diff check against the base (only intended pairs changed, token and arity parity, sample calls of changed functions): 0 problems.
- `node node_modules/vitest/vitest.mjs run src/lang` (localeParity, pluralCounts and the other language tests) and the Welcome tests that read the changed keys: pass. `svelte-check`: 0 errors, 9 warnings (unchanged).
- No test or source file outside `src/lang` contains an old literal of an edited string. The only other mention is the dated record `Agents/mc/1579.md`, which quotes the old English and stays as history.
- Gate 2: fresh Sonnet adversarial-reviewer, [EDITORIAL] (no substantive defect; two doc nits: the ja デフォルト count, fixed; a historical record in Agents/mc/1579.md quotes the old English and stays). Not checked by it: svelte-check (run separately), the key rows of the report beyond a sample, proof of no computed access for the dead key beyond grep.
- Subagent token use is measured and stated in the coverage page. Nothing is native-speaker or device verified.

## Open items for the maintainer
- Korean: one string to review (`onboarding.hideUnusedToolsLater`), listed in the coverage page.
- Six locales are recorded not native-reviewed; no merge waits for that.
- Classes E6 and E7 are untouched; ask before starting them.

## Next stage
E2 and E3 are separate PRs from `origin/main` (branches `claude/copyinv-e2`, `claude/copyinv-e3`), each with its own MC file, coverage pages and stage handoff. After all three merge, fold the new coverage links into `docs/workflow/ui-copy-handoff.md`. This stage starts only after the maintainer is asked (MC-3621, MC-3622).
