> Source: ticket session for #2548 (follow-up of #2489, MC-14475). MC block 14800..14809; 14800..14802 used. #2560 and #2544 were split to their own sessions.

### MC-14800 — A Studio OpenRouter pick writes the display name like the Settings picker, 2026-12-22

Kind: product ruling

- Tag: studio, presets. Question: behavior of a Studio preset-form OpenRouter pick for `openrouterRequestModelName`.
- Ruling: mirror the Settings picker: every grid pick writes the picked item's display name (blank clears it), as one undo step with the model. Supersedes the scope cut MC-14475 for this part.
- Applies at: `src/ts/studio/edit/presetOpenrouterPick.ts`, `StudioPresetAdvancedForm.svelte`.

### MC-14801 — The name follows the model in the Studio restore sheet, 2026-12-22

Kind: product ruling

- Tag: studio, restore. Question: how the name behaves in the restore sheet.
- Ruling (maintainer): the name follows the model: no extra row; restored or kept together with the model. When a restore point holds only the name (same model, different name) the name shows as its own row under the model's label.
- Applies at: `historyModel.ts` follower rule, `StudioRestoreSheet.svelte`.

### MC-14802 — The Studio grid shows the stored name as the fallback label, 2026-12-22

Kind: product ruling

- Tag: studio, presets. Question: label when the stored model is neither pinned nor listed.
- Ruling (maintainer): show the preset's stored name (Settings picker parity).
- Applies at: `StudioPresetOpenrouterModel.svelte`.
