# #1145 stage C handoff: the remaining pickers opt in to the native asset save

Date: 2026-12-04. Branch `claude/1145-c`, based on origin/main `ecb28d346`. PR: `Refs #1145` only; the issue closes only after rows C-1..C-4 pass, by lane A or the maintainer. Tier 1, no Gate 1.

## Completed

- `{ nativeSource: true }` added to the add-asset picker in `ModuleMenu.svelte`, the add-asset picker and the TTS reference-audio picker in `CharConfigPanel.svelte`, and `chooseMultiple` in `studio/assets/filePicker.ts`.
- The Studio portrait pick (`chooseSingle`) stays unarmed: portrait and emotion saves read the file whole through `saveAsset`, never `saveAssetFromBlob` (MC-7480). The emotion kind shares `chooseMultiple` with `asset`, so its pick is armed and the registered set is never consumed, which is harmless.
- No meter, storage or locale change.

## Tests

- Option assertions added to `ModuleMenu.assets.svelte.test.ts`, `CharConfig.pickedAssetLimit.svelte.test.ts` (two sites) and `filePicker.test.ts` (several-file chooser opts in, single chooser does not). All are compatibility guards.
- Targeted set: 35 passed. Source-scan set (174 files: readFileSync scanners, areaParts, StudioPresetAdvancedForm provider, localeParity, fieldRegistry): 5970 passed, 3 skipped. `pnpm check` (8 GB heap): 0 errors, 5 pre-existing warnings, none in a changed file.

## Gate 2

Native Sonnet adversarial-reviewer, round 1: [APPROVE], no findings. Report outside the tree: `%TEMP%\risu-b715\c1145\gate2-report-1.md`. Assertion strength was argued by inspection, not mutated.

## Device rows C-1..C-4

See the section appended below once run; until then they are owed.

## Next stage

None for #1145 code after C. The MC-6605 go/no-go passed in stage B.
