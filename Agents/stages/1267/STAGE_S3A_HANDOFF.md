# #1267 stage S3a handoff: skill library persistence

PR from `claude/1267-s3a`, `Refs #1267`. The plan is `Agents/stages/1267/PLAN.md`: section 1, sections 2.1 and 2.6-2.9, Amendment 2 2.9 (F18), Amendment 4 X1, Amendment 5 S1, S2, E1, R1 and R2, and checklist G6. The MC entry is in `Agents/mc/1267-s3a.md` (MC-7520; 7521-7529 unused).

## Done
- Config-root fields `utilityLibrary` and `utilityLibraryLimits`, added as types only (`database.svelte.ts`). They are not partitioned, and nothing is written while they are absent.
- New leaf `src/ts/process/utility/library/libraryRefs.ts`. It holds the asset name and key patterns, `isLibraryAssetName` (case-folded) and `collectLibraryAssetRefs`, which walks any shape. Both `collectConfigAssets` (assetList.ts) and `getUncleanablesSync` (globalApi.svelte.ts) call it. sweepParity covers it.
- Req token `skill-library` (versions.ts, manifest.ts, split.ts):
  - Raised while `utilityLibrary` is present and not an empty array. A non-array container counts as present.
  - Limits alone do not raise it.
  - It is never lowered.
- `.bin` export (backuplocal.ts):
  - Deletes both fields.
  - Filters `sk-` names from the store listing, the sized listing, the upstream-oversize names (the Node path) and the import oversized walk.
  - Leave-out (binLeaveOut.ts, dataLeaveOutSheet.ts): a `skillLibrary` entry `{count, names, limits}`, plus an optional `configured` list on the `workspaces` entry. `confirmOmitSkillLibrary` is in the per-kind chain.
- `.bin` import (storeImport.ts, importTree.ts, importStream.ts) keeps the page's library and limits verbatim, a non-array container included (G6). The file's own values are always removed.
- Other skips and exclusions:
  - `nativeImportPlan` classes `sk-` entries (any case) as `library` and skips them. Rust is unchanged, and no native-copy vector row was added.
  - The settings-only `.rtb` excludes both fields (settingsFields.ts).
- S2 Gate 2 F5: `acceptSkillUpdate` reads the live `DBState.db.utilityLibrary`, and its `library` parameter is removed.
- 4 en.ts keys with all 7 locales. The Korean strings are provisional, and their "deny rules" term is low-confidence in every locale.

## Evidence
- Tests: new skillLibraryKind (T13, T13b, T32), skillLibraryKeepSet (T11), rtbExportSkillLibrary (T10), settingsExcludesSkillLibrary (T19), binExportSkillLibrary (T14-T16, E1, M63 legs) and binImportSkillLibrary (T17, tree and stream). Added legs: sweepParityGuard (T12), nativeImportPlan (T18, including `SK-`), ffPrepare (T35), binLeaveOut, dataLeaveOutSheet, backupNodePackOversize (Node library leg) and workspaceConfig.svelte (F5).
- Session run before Gate 2 (source-scan set: all 168 `readFileSync` test files, StudioPresetAdvancedForm.provider, fieldRegistry, areaParts, plus `src/lang`, `src/ts/drive`, `src/ts/setting`, `src/ts/storage/tests/store2` and `src/ts/process/utility`): 786 files, 20,006 passed, 27 skipped. svelte-check: 0 errors, 5 existing warnings. After the remediation: 10 touched files, 87 tests passed, and svelte-check showed 0 errors.
- Reproducers red on base d9a68803f: T10, T11, T13, T13b, T14, T15, T17, T18, the T19 exclusion test and the Node oversize library leg.
- Mutants killed: token flag, container count, manifest part, KNOWN_REQ, both walkers, both export deletes, the store and sized listing filters, the oversize filter (M10c), the overlay keeps, the page pass, the settings exclusion, the nativeImportPlan class (M45) and the per-kind chain (M63).
- Gate 2 (opus-reviewer): round 1 was [REJECT] for F1 (the Node-path oversize filter had no test). F1 is fixed, and the editorial items F2 and F4-F6 are applied. The Opus re-check was [APPROVE] with no findings.

## Known limitations
- F3 (Gate 2): the `.bin` import oversized-entry walk that skips `sk-` has no test. Only a hand-made file can carry an `sk-` entry, and `classify` drops it anyway.

## Device row (owed)
- S3a-D1, Note 9: update in place over a main build that holds workspaces. Workspaces, data and configs must stay intact. Use a leased device-runner and synthetic data only.

## Next stage
S3b (import transaction, `readLibraryEntry`, `read_skill` reads, `libraryLimits.ts` reader and setter, workspaceZip per-file limit) per PLAN.md section 2.4, 2.5, 2.10-2.12 and Amendments 2, 4 and 5. It starts only after the maintainer is asked.
