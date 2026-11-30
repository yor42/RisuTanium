# #706 stage handoff: stage f done, #706 complete after merge

Completed: stage f (branch claude/706-stage-f, `Closes #706`; the PR number is on the PR). Base origin/main f0f4f4eff (stages a to e merged; stage e was PR #1098). Decisions: MC-6010..MC-6014 in Agents/mc/706-stage-f.md (stage e: MC-5980..5982, stage d: MC-5880..5885, stage c: MC-5660..5663; spec rulings MC-5250..5254). Spec: docs/design/studio/PRESET_SEPARATE_PARAMS_SPEC.md revision 7. There is no next stage of #706; #929 S3 follows (MC-5096).

## What stage f built
- Data module `src/ts/setting/separateParamBlocks.ts` (15 rows in classic order, purposes, purpose model, clamps, `parseSepParamsFile`). Classic `AllSeperateParameters` and `ClaudeThinkingSeparateParams` render from it; goldens G-f1 and G-f2 were recorded on the unmodified base and pass unchanged.
- Registry: 76 session-only rows appended (pair path `presetSepParamsModes`, nominal `textList`, plus 75 value rows `presetSepParam<Purpose><Key>`, `number` or `text`, all `keepForeign`, `holders: []`). Labels name the task through a `qualifier` facet and `fieldLabelText` (MC-6011; `overrides` literal, MC-6013).
- Adapter (`presetTarget.ts`): pair read/check/write (one assignment, refuses non-foreign-pair writes before resolving), foreign readings gated on `keepForeign`, `subSeed: 'empty'` for the separate-parameter blocks only, `presetModeRecord`. `PRESET_FIELDS` is keyed by `PresetFieldPath` (all paths except the pair).
- History: `sessionEdit` multi-op entry on session targets; mode-step shape rule (`modeStep.ts`), replay verdict and whole move, revert pre-decision with `modeSkipped` and the panel note.
- Studio: `presetSepParams.ts` (view, Q4 null display, mode step, import, export) and the form section in the provider group before the API type row (lock row, mode rows, value rows with MC-6010 notes, `overrides` group, import/export inside own tasks). Classic link removed; `studioPresetProviderSettings` replaces `studioPresetProviderClassic` in 8 locales.

## Lessons
- A session that starts in the main checkout gives its subagents a main-checkout `cwd`, so the automatic worktree write grant does not apply; `cd` into the worktree before dispatching writers, and re-`cd` after any command that runs in the main checkout.
- Svelte `$state` records do not keep assignment key order; prove key order on plain copies against the real helper.
- A golden mounted with a plain object cannot catch an effect loop; use a `$state` block for loop guards.
- Register each dispatch with a fresh `logicalJobId` after a rejected or completed job; `allowedWrites` takes relative paths only.

## Test results
Recorded in the PR body (Gate 1 r1 `[REJECT]`, r2 `[EDITORIAL]`; Gate 2 opus-reviewer `[EDITORIAL]`, fixes applied; counts and mutants).

## Unresolved
- Device rows (Note 9) are in the PR body; lane A schedules the run.
- Candidate follow-up: buttons for the four flags classic has none for (MC-5982), not built.
