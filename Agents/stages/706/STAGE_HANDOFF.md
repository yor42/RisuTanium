# #706 stage handoff: stage e done, stage f next

Completed: stage e (branch claude/706-stage-e, `Refs #706` only; the PR number is on the PR). Base origin/main 33afa1234 (contains stages c and d and #1067). Decisions: MC-5980..MC-5982 in Agents/mc/706-stage-e.md (stage d: MC-5880..5885, stage c: MC-5660..5663). Next: stage f (per-task mode rows, separate parameters, import/export, lock row, removes the last classic link, closes #706; own spec PRESET_SEPARATE_PARAMS_SPEC.md); start only after the maintainer is asked (MC-3621, MC-3622).

## What stage e built
- Two session paths: `presetEnableCustomFlags` (bool) and `presetCustomFlags` (number list). presetFields count 155 -> 157; presetPaths.test-helpers has PRESET_706E_PATHS (+ boolean and list lists).
- New history value kind `numberList` (every element finite). Touched: history/fieldAccess.ts (`isNumberList`, `SetValue`, `valueMatchesKind`, `typeofKind`, `cloneValue` fixed for number elements), fieldRegistry.ts (kind, two rows, two presentation rows), historyModel.ts (type only), sessionKinds.ts. Session-only: no stored kind accepts the paths.
- Data module `src/ts/setting/customFlagBlocks.ts` (CUSTOM_FLAG_ROWS, NO_CUSTOM_FLAG_BUTTONS, `customFlagRowsFor`, `toggledFlags`, compile-time closure against `LLMFlags`). Classic BotSettings renders from it; golden G-e1 was recorded on the unmodified base and passes unchanged. Labels are the raw `LLMFlags` key names (no language keys).
- Form: switch row plus `StudioPresetCustomFlags.svelte` group (shown only while the preset's own switch is on), unknown stored entries as read-only chips, foreign note; `presetProvider` view gains `customFlagsOn`, `customFlagRows`.
- `studioPresetProviderClassic` reworded in 8 locales (custom flags leave; separate parameters stay). No other new keys.
- `setPreset`, `savedPresetFor`, `PRESET_NULLISH_FILLS`, `database.svelte.ts`, `presetTarget.ts`, ownerHistory, studioSetters untouched.

## Lessons for stage f
- Stage f has its own spec; the `PresetAbsent.default` type allows only string, boolean, number and string lists, because widening it forces `presetTarget.ts` to change (`[...fallback]` read); a stage that needs more widens it together with that file.
- Add the data-part wrapper in the form through `partOf(path)`: `themePack/areaParts.test.ts` rejects a literal `studio-preset-<path>` name or `data-part={prop}` in a new component.
- Dispatch hygiene as stage d: register each dispatch from a JSON outside `.claude/scratch/dispatches` (the controller writes the file itself; a pre-existing file is "already used"), cwd inside the worktree, translator registered with workClass code.
- Provider-section exact-list tests (`providerPaths()`) must gain every new always-shown path in order; run all `StudioPresetAdvancedForm.*` suites.

## Test results
Recorded in the PR body (Gate 1: round 1 REJECT on the label premise, a missing dirty-tracking test and an unkilled mutant, all applied as a plan addendum; Gate 2: opus-reviewer verdict and counts).

## Unresolved
- Device rows (Note 9) are in the PR body; lane A schedules the run.
- Candidate follow-up: buttons for the four flags classic has none for (MC-5982).
