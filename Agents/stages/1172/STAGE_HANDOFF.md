# Stage handoff: #1172 entry-count trigger for the Android import notice

PR: Refs #1172 (lane A closes by hand). Branch `claude/1172-count-notice`.

## Decisions (maintainer, 2026-12-01)
- The Android notice also shows above `IMPORT_TIME_WARNING_ENTRIES` = 20,000 entries (`src/ts/drive/importEstimate.ts`).
- The count-only notice is qualitative (no minutes) until #1154 calibrates a per-file cost.
- Byte trigger, its text and estimate, and the Android-only gate are unchanged. Both triggers true shows the minutes notice once.

## Changed files
- `src/ts/drive/importEstimate.ts`: the constant.
- `src/ts/drive/storeImport.ts`: `confirmImportScale` branch.
- `src/lang/{en,cn,de,es,ja,ko,vi,zh-Hant}.ts`: key `store2ImportCountWarning`.
- `src/ts/drive/tests/storeImportCountWarning.svelte.test.ts`: boundaries 19,999/20,000/20,001, the 150,070-entry/0.65 GB case, free-space branches, both-true, byte boundary, non-Android. Three tests fail on the base.

## Evidence
Source-scan set (176 files, 6046 tests) passes; svelte-check 0 errors.

## Open
- Korean string is provisional; the maintainer owns the wording.
- Device row owed: the 150k-asset import shows the new notice on the Note 9 (next phone session).
