# Stage handoff: #1852 (smoke F2, does upstream read `botPresets[i].slot`)

- Completed: investigation only; PR is documentation (`Agents/mc/1852.md`, this file). No application code, no new test.
- Decision: none new. MC-2096 already lets `id`, `folderId`, `slot` ride the `.bin` untranslated with no warning; the finding is MC-10850.
- Cause of F2: the fork's one-time `migratePresetSlots` adds slots 1..9 on first load of an upstream-shaped profile; the export carries them.
- Evidence: code read (`presetMeta.ts`, `backuplocal.ts` exportCopyOf, `database.svelte.ts` setDatabase); existing tests G-a, G-F12, G-b/b0/b3 in `presetMetaBinRoundTrip.svelte.test.ts` and B5, B15, b3 in `presetMeta.test.ts`; `src/ts/drive` and `src/ts/storage` run whole (result in the PR body).
- Unresolved: upstream side rests on `upstreamPresetMirror.ts` (transcription of upstream at 4d87a70ff), not vendored source and not an upstream build.
- Next stage: none. Lane A merges.
