# #1267 stage S2 handoff: workspace config record, resolver, deny fields

PR: from `claude/1267-s2`, `Refs #1267`. Plan: `Agents/stages/1267/PLAN.md` section 3, Amendment 2 (3.x, F20), Amendment 3 (sections 1, 2, 5), Amendment 5 (E3-E9, R3), checklist. MC entries: `Agents/mc/1267-s2.md` (MC-7430..7432).

## Done
- `UtilityWorkspace.config?` type (database.svelte.ts, types only).
- New `src/ts/process/utility/workspace/workspacePolicy.ts`: deny grammar, `classifyConfig` (single readable/unreadable decision), `policyViewOf`, `getWorkspacePolicyView`, `denyPathKey` (final sigma folded), `denyPathMatches` (iterative two-pointer matcher). Leaf: imports paths.ts and DBState only, so T2 can import it.
- New `src/ts/process/utility/workspace/workspaceConfig.ts`: types, `readWorkspaceConfig`, `resolveSkillRefs` (ok / updated / missing / unreadable), mutators `enableSkill`, `removeSkill`, `acceptSkillUpdate`, `setWorkspacePresetId`, `addDenyEntry`, `removeDenyEntry`, and `applyWorkspacePreset`.
- New `src/ts/process/utility/library/libraryRecord.ts`: `LibraryRecord`, pure reader (no Database field, no writer; F20).
- Tests: workspace/tests/{workspacePolicy,workspaceConfig,workspaceConfig.svelte}.test.ts, library/tests/libraryRecord.test.ts, storage/tests/store2/workspaceConfigTravel.test.ts (T2/T46 compatibility guard through the real store2 save loop, rename, both `.bin` import arms and a full `.rtb` round trip).

## Evidence
- Session run on the branch rebased onto origin/main 6f19075ce (source-scan set: localeParity, areaParts, StudioPresetAdvancedForm.provider, fieldRegistry, all 172 `readFileSync` test files, utility, skills, travel test): 197 files, 6,571 passed, 4 skipped. svelte-check: 0 errors, 5 existing warnings.
- Mutants killed: M1, M13-M15, M20, M35, M47-M62, M67 (coder); Ms1-Ms3, Mp1, R1 (remediation, scratch copy); reviewer's R2-R14 (scratch).
- Gate 2 (opus-reviewer): round 1 [REJECT] F1 (final-sigma fail-open in deny matching) and F2 (clearing an unset preset wrote `{v:1}`), both fixed; Opus re-check [EDITORIAL], items applied (two test legs, comment, MC wording, limitation line).

## Next stage
S3a (library persistence) per PLAN.md. Before #1265 S2a, T2 imports `getWorkspacePolicyView` and `denyPathMatches` from workspacePolicy.ts. S5 wires `applyWorkspacePreset` into the workspace picker and shows the preset-missing note.

## Carry-forward (Gate 2 editorial)
- F5: when S3a adds `DBState.db.utilityLibrary`, `acceptSkillUpdate` must read it inside the mutator (or callers pass the live list in the same tick).
- F6: `resolveSkillRefs` returns `[]` if a library list throws; the S5 UI must not read an empty result as "no skills enabled".
- F7: `UtilityWorkspace.config` is typed as the readable shape; always read through workspaceConfig.ts.
- Known limitation: a restored list of 1,024 adversarial deny entries (above the 64-entry write cap) takes about 1.2 s per `denyPathMatches` call on a desktop; a lower read ceiling would be a plan change.

## Unresolved
None for S2. No device rows. Shared-file edits with #1266: none (versions.ts, binLeaveOut.ts, dataLeaveOutSheet.ts, backuplocal.ts, en.ts untouched).
