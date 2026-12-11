# Stage handoff: #1853 (cancel of native Save/Open dialog), 2026-12-12

PR: `claude/1853` (Closes #1853). Maintainer decision MC-10860: keep silent, no notice. Tests only; no app code and no strings changed.

## Code trace (origin/main 4d2a157d4)
- Export (.bin `writeLocalBackup`, .rtb `rtbExport` via `openRtbWriter`): `LocalWriter.init` on Tauri calls plugin-dialog `save`; a null path returns false before any `TauriWriter` exists, so no file. Callers return `{status:'declined', cause:'save-dialog-cancelled'}` and call `session.progress.dismissed()` (wait card off or run card closed, nothing posted).
- Restore: `pickOnDesktop` returns `canceled` on a null `open`, with no source opened and no alert. `restoreFlow` ends the run with `canceled`. Android and web use the DOM input `cancel`/empty-pick, which settles `canceled` too.

## Desktop live run (exe 3f75f10c8, SHA-256 EC0FB3890B41F222EDD827A3097E1D1EB777A61A185F13B74194CCA77C1E1F71, synthetic profile, runner result `%TEMP%\risu-1853\result.md`)
C1 .bin export, C2 .rtb export, C4 .bin retry: dialog observed, typed path then Cancel; no notice, toast, modal or card at 2 s and 7 s, UI idle, typed path absent (Test-Path false). C3 restore: dialog observed, Cancel; no notice, list unchanged by name (44 top-level names matched; the other 6 sit in folders and were not counted). The post-C4 console read failed; C1/C2 showed no exceptions. This closes the UNCERTAIN `.bin` cancel leg of D5.

## Changed files
- `src/ts/drive/tests/backupRouterDesktopCancel.test.ts` (new, 2 tests; a mutant adding an alert on cancel fails it).
- `Agents/mc/1853.md` (MC-10860..10862), this file.

## Unresolved
None. The Save-dialog cancel is covered by the live run and the code trace, not a unit test (`LocalWriter` lives in the heavy `globalApi.svelte.ts`).
