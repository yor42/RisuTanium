# Stage handoff: modicon (#2962, module icons)

- Deliverable: PR from `claude/modicon`, base 18d2b3955. One stage; nothing follows it.
- Decisions: MC-16660 (build it, where it is shown, no placeholder), MC-16661 (`.risum` leaves the icon out and asks first).
- Mechanism:
  - `src/ts/process/moduleIcon.ts` decides which icon is drawn. It ignores the stand-in picture a CharX export adds, recognised by its content-hash key, and every value that is not an `assets/` key. No stored data is changed for that.
  - `ModuleIcon.svelte` draws the thumbnail, used by `ModuleSettings.svelte` and `ModuleChatMenu.svelte`. A missing picture draws nothing.
  - `ModuleMenu.svelte`, Basic Info tab: choose, change, remove. The replaced file is left to the asset cleanup.
  - `exportModuleRow` asks before a `.risum` export of a module with an icon; `snapshotModuleForRisum` drops the `icon` key.
- Unchanged: the CharX path (it already carried the icon as the card's picture, here and upstream), `.bin`, `.rtb`, the store format and the asset keep sets.
- Tests: `moduleIcon.test.ts`, `ModuleIcon.svelte.test.ts`, `ModuleMenu.icon.svelte.test.ts`, new cases in `moduleListOps.test.ts` and `modules.assetRetained.test.ts`. Existing module screen rigs stub `ModuleIcon.svelte`.
- Limitations: a `.risum` written by an older version still carries its icon path, which draws nothing unless that file exists on this device. The Studio module list shows no icons (offered, not selected).
