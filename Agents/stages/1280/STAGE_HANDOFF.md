# #1280 stage handoff — Iris persona hint described by the hint, not the label

- Branch `claude/1280-iris-hint`; PR number in the lane A message.
- Defect re-verified on origin/main 4f1d1da0b: the persona select's `aria-describedby` held only its own label id (`SelectInput` + `fieldNameIds`); the hint `<p>` in `ShellSettingRow` had no id and was never referenced.
- Change: `ShellSettingRow.svelte` (hint id, `describedBy` to the control), `SettingSelect.svelte` (forwards `describedBy`), `settingRegistry.ts` (wrapper type gains optional `describedBy`).
- Test: `ShellSettingRow.hintDescribes.svelte.test.ts` (mounts the real persona row; fails on the old wiring when the pass-through is removed, passes on the fix). No new en.ts keys.
- Unresolved: other hinted registry rows (non-select controls) still describe themselves only; out of scope.
- Device rows owed: TalkBack on the persona hint (Settings > Input & accessibility, new Settings screen on), and the hint with the new chat screen off.
