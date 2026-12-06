# STAGE_HANDOFF — #1427 native .bin export as the Android default

- Branch `claude/flip-1427`; PR closes #1427, refs #1405, #1131.
- Change: `nativeExportEligible(serverExport)` is true on desktop and Android (`src/ts/drive/nativeExport.ts`); `NativeExportKnob` lost `android`; `parseNativeExportKnob` accepts `android` as a no-op and `refuse-open`/`reject-staging` alone; `backuplocal.ts` calls the one-argument form. JS route remains the fallback on a refused open (the `native export: fallback (unavailable)` phase).
- Tests updated: `nativeExport.test.ts` (eligibility, T19 parse/read), `backuplocalExportNativeAndroid.test.ts` (T2-B now a reproducer that the default runs native; measurement switches alone still work), `backuplocalExportAndroid.test.ts` (phase list gains the fallback note). `exportMeasureRelease` and `nativeMeasureKnobsDist` unchanged and green. No `en.ts` keys; no user-facing copy named the old route.
- Conditions: (1) pre-fix files and their stale 0 B picker rows still fail (test phones only); (2) the restore leg was proven on one 4.48 GB export on one Note 9 with a hand-tapped picker row and wrote no assets (already stored), so it proves listing and reading, not an asset-writing restore of a fresh library; (3) N5, N7b and the real-finger rows stay open.
- Device rows owed (not run): N5, N7b, a fresh-library asset-writing restore.
- Verification: drive/storage/lang vitest 847 files pass; themePack areaParts, StudioPresetAdvancedForm.provider, fieldRegistry scans pass (403 tests); svelte-check 0 errors.
