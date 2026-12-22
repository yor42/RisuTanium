[EDITORIAL]

# Gate 1 round 2: E2a (#2640) plan revision 3

## Summary
- Reviewed: `C:\Users\yor42\AppData\Local\Temp\risu-b715\e2a\PLAN.md` revision 3. I re-hashed it: SHA-256 `262FB556584C0B874A415D9BB322510D73403C7E8F27B8477107F0EBB3AC2A61`, which matches the brief.
- Source: worktree `C:/Projects/RisuAI/.claude/worktrees/e2a` at `7699308c3de4ae7c79980ef835943d724fbbc046` (HEAD checked). `git status --short` shows only the pre-existing untracked `Agents/mc/e2a.md`. I wrote nothing in the repository.
- Authority read: MC-15240..15242 (`Agents/mc/e2a.md`). The round 1 report's readings of DESIGN section 6, MC-14710/14715/15053/15059/14640 and gates.md were reused where revision 3 did not change the plan.
- S1 is closed. I ran a diagnostic that copies revision 3's prescribed leaves faithfully. It loads `importTree.ts` plus the MC-15242 helper under `importTree.test.ts`'s exact node mock set, with `stores.svelte` mocked to throw, and it passes. A positive control confirms the detector fires on `assistantModel.ts`.
- E1, E2 and E3 are applied. Revision 3 introduced no new defect. The full-breadth re-check found no SUBSTANTIVE finding.
- One EDITORIAL finding (R2-E1): name the preset-presence check in the repair branch and cover that branch in T15. One non-blocking improvement.
- No Maintainer question. No new-risk hold.

## Findings

### R2-E1. EDITORIAL: steps 5 and 8 do not name the preset-presence check, and T15 does not cover the repair branch
- Step 5 ("that preset is gone") and step 8 ("when the preset is absent") do not say which check decides presence. Step 3 defines `taskPresetCarriesId` (any object entry with the id, readable or not). The existing `assistantStore.ts:presetExists` (`taskPresets?.some(p => p.id === presetId)`, `assistantStore.ts:29-31`) behaves the same on object entries. Either is correct.
- A readable-only check written by hand would be wrong. In the repair branch it would push a second `BUILTIN_IRIS_PRESET_ID` preset beside an unreadable one, which is the duplicate-preset scenario.
- T15 ("unreadable preset blocks a second push") and its mutant "Only readable presets checked for the id → T15" read as the seed path (step 8). A mutant confined to the repair branch would survive.
- The intent is clear from step 3 and T15, so this is a wording and coverage correction, not a design gap.
- Correction:
  - Steps 5 and 8 say "absent/gone = `!taskPresetCarriesId(BUILTIN_IRIS_PRESET_ID)`".
  - T15 adds a case with a readable built-in pointing at the bundled preset plus an unreadable `{id: BUILTIN_IRIS_PRESET_ID, name: 5}`: the result is `present`, and the preset count stays 1.
  - Add the mutant "repair branch checks only readable presets → T15 (repair case)".

## Disposition of round 1 findings
- **S1 (SUBSTANTIVE): CLOSED.** Each part of the closure condition was checked:
  - **The static graph of `builtinIrisImport.ts` does not reach `stores.svelte`.** The prescribed graph is `builtinIrisImport` → {`assistantRead` → `characterMetaRefs`; `builtinIris` → `iris.ts`}. I checked it from the actual import lines:
    - `characterMetaRefs.ts` has no import or `from` statement. Its header says "A leaf: it imports nothing".
    - `iris.ts` has only two imports (`:1-2`), and both are `import type`. TypeScript erases them, so `irisPersonaBlock` (`:58`) brings in no runtime graph.
  - **The reader move.** `readAssistants` (`assistantModel.ts:141-167`) uses only `isObject`, `nonEmptyString`, `readIcon`, `readStates`, `isAssistantImageKey`, `isAssistantStateName`, `STATE_NAME_MAX_UNITS` and `RESERVED_STATE_NAMES` (`:56-122`). None of them touches `DBState`; the DBState users are `liveAssistants`, `findAssistant`, `defaultAssistant` and `assistantLabel` (`:175-200`).
    - `assistantsLeftOut` keeps private `isObject` and `nonEmptyString` copies only for name labelling. The readability rule (`v`, `id`, `presetId`, `seen`) stays in one place.
    - The only `vi.mock` of `assistantModel` (`UtilityScreen.bind.svelte.test.ts:44-52`) spreads `importOriginal` and overrides only `findAssistant`, so the re-exports carry through.
    - Calls inside `assistantModel` bind to the imported leaf function, exactly as they bound to the local function before. There is no behaviour change. (Reasoning and source reading; the move itself is not executed.)
  - **The `irisModelId` and `utilityAvailable` leaves.**
    - `irisModelId` (`irisSession.svelte.ts:135-137`) needs only `DBState` and `auxSlotModel`. `auxModelSlot.ts` has one import, which is `import type`.
    - `utilityAvailable` (`utilityConversation.svelte.ts:598-600`) needs only `isDesktopTransport`/`isAndroidTransport` (`tauriByteTransport`) and `getPageStorageMode`.
    - Both leaves keep the reconcile free of `irisSession.svelte` and `utilityConversation.svelte`. This matters because three existing tests (`irisSettingsRows.test.ts:11`, `SettingSelect.irisPersona.svelte.test.ts:26`, `ShellSettingRow.hintDescribes.svelte.test.ts:27`) mock `irisSession.svelte` with factories that lack `irisModelId`. The leaves only re-export; no importer is edited.
    - These leaves are not in the node import graph. `irisModel.ts` legitimately imports `stores.svelte`, and the browser-only reconcile loads it.
  - **Executed diagnostic** (details under Evidence): `importTree` plus a faithful copy of the prescribed helper loads in node with `stores.svelte` mocked to throw. The rule's behaviour also checks out on the overlay output.
  - **Hand-back requirements.**
    - Checklist item 4 names every new file's graph. Item 16 requires the node run of `importTree.test.ts`, `importTreeOnPhase.test.ts` and `importStreamSeams.test.ts`, and the existing `assistantModel.test.ts`.
    - T22b is in the node-environment `importTree.test.ts`. Its `prepareImport` is the only helper the file does not import yet; `buildImport`, `createKeyMint`, `readUnit`, `UNIT_TYPE`, `dbWithCharacters`, `fakeLists`, `seededEnv` and `readerOver` are already imported (`importTree.test.ts:31-55`). (b) and (d) use the literal id, so they can run red on the base.
    - The T24 query reproduces: 46 raw matches, 16 node-environment files, none containing `stores.svelte`, the same 16 paths as the plan's list.
    - T24's query cannot see files that load `importTree` indirectly. That does not weaken the closure: the only modules the graph adds are the two scratch-verified leaves, which are pure, so any node test that loaded `importTree` before still loads it.
- **E1 (EDITORIAL): APPLIED.**
  - Step 5 defines presence as `carriesId` over all entries, readable or not.
  - T2 runs through `reconcileBuiltinIris('toggle')`, `('boot')` and `seedBuiltinIris`.
  - The mutant "reconcile presence check readable-only → T2" is listed.
  - Note: through `seedBuiltinIris` with the preset absent, `createGate` answers `preset-gone` before `present`. T2's "present/refused" wording admits that.
- **E2 (EDITORIAL): APPLIED.** T5, T6, T6b and T11 read "C: pins existing behaviour; new-export producer, so no base run", with the evidence named. The class preamble states the rule.
- **E3 (EDITORIAL): APPLIED.** T4, T5, T5b and T9 cite full paths. The `builtinIrisImport.ts` premise names its module graph down to the leaves.
- **Open item (numbered-backup load): recorded as ruled.** Step 11, requirement 9, A10, Risks and checklist 12 match the round 1 ruling. MC-15242's text ("applying MC-15059 to that path") supports it.

## Rebuttals from the previous round
None. Revision 3 rebutted no finding. It declined the round 1 advisory items, which is allowed for advisory items and is not a rebuttal.

## Full-breadth check against the brief's failure scenarios (source re-opened; reasoning unless marked executed)
- **Duplicate fixed id.**
  - The seed refuses `present` on any entry carrying the id.
  - The reconcile's step 5 uses the same check before any write.
  - `readAssistants` `seen` keeps a second same-id entry unreadable.
  - The import rule rewrites only the first readable built-in (diagnostic case "duplicate id": the second entry is kept by reference). OK.
- **Orphan or second preset on a refused or retried seed.**
  - The reconcile is synchronous. Its order is admission (step 7) → preset push (step 8) → record (step 9), and `createGate` refuses `preset-gone` if the record came first.
  - A refused admission writes nothing. A retry finds the preset by id and does not push it again.
  - The repair branch's presence check is R2-E1 (wording only). OK.
- **Re-seed turning reads on.**
  - A present record is never re-seeded, and its reads are never written by the reconcile.
  - Toggle-on after an MC-15242 import finds the record `present` and leaves reads off (T3's second half, T16).
  - The only toggle seed with reads on is the first seed of an absent record (MC-14710). OK.
- **MC-350 never overwriting unreadable data.**
  - Unreadable assistant entries, non-array `utilityAssistants` and non-array `taskPresets` are refused or kept verbatim by the seed, `addSeededPreset` and the import rule.
  - The import rule's `{...raw, readsAppData:false}` keeps unknown keys and the `icon`/`states` asset refs. That matters because `assetList.ts:238` collects refs from `utilityAssistants`, so GC liveness is unchanged.
  - No new key and no migration. OK.
- **Upstream `.bin` round-trip (MC-175, MC-223, MC-774).**
  - Fork → upstream: `backuplocal.ts:391` deletes `irisEnabled`. `assistantsLeftOut` and `taskPresetLabels` name the record and the preset with no filter (`:1318-1319`, `:1462`, `:1477`).
  - Upstream → fork: the file's data is untouched. Only the page's own carried record changes, by MC-15242.
  - Upstream integrations are not touched. OK.
- **Seed during restore or on a read-only page.**
  - `utilityAvailable()` requires `getPageStorageMode().kind === 'store2'`, which excludes `read-only` and `unset` (`pageStorageMode.ts:16-28`). Store2 mode is set inside the boot dispatch (`bootDispatch.ts:452`), before the boot step.
  - `restoreInProgress()` is gated in step 3. OK.
- **Dirty tracking (I6), boot write before `saveDb`.**
  - The step sits at `bootstrap.ts` between the module-preset apply (`:485-505`) and `const db = getDatabase()` (`:506`). That is after the store2 install, which sets the mode, and before `saveDb()` (`:571`).
  - `markBootWrite()` before the window opens sets `bootWriteSeen` (`bootWindow.ts:43-53`). `close()` folds it into `unsaved`, and `globalApi.svelte.ts:1423-1425` then calls `saveTimeoutExecute(true)`.
  - The save loop's "previous" encoding is built from the stored tree the boot read, not from the live database (`deferredPrevious.ts:10-11`, `bootDispatch.ts:425-428`). The seeded config root and task presets therefore differ from it and are written. This is the same mechanism as the boot's `archiveCharacters` write (`bootDispatch.ts:405-410`, "The next pass saves the setting") and the module-preset precedent. OK.
- **Dirty tracking (I6), import-commit write.**
  - The rule changes the resolved tree before `planScopedEncode`, inside `applyImportOverlay` (`importTree.ts:298-412`). Both the whole path (`prepareImport`, `:521`) and the streamed `resolveRoot` (`importStream.ts:184-190`) call it. `resolveRoot` serves both the dry pass and the commit.
  - `adjustRoot` (`backuplocal.ts:3987`, `withFirstSetupDone`) does not touch `irisEnabled`, and no non-test storage code writes `irisEnabled` (Grep: 8 non-test matches, none in storage besides the type).
  - `utilityAssistants` is not a partitioned field (`codec/bodies.ts:14-16`), so it is encoded in the config root through `configFields`.
  - No DBState write and no dirty dependency. OK.
- **Test classes, pre-fix failures and mutant kills.**
  - Demonstrable reds are correctly predicted from base code: T1, T4, T5b (first assertion), T9, T22 (both arms), T22b (b) and (d).
  - Mutant-only and C rows are labelled honestly. T24 is correctly a C guard (a pre-fix red is impossible because the base does not have the defect), and its mutants (helper importing `assistantModel`, leaf importing `stores.svelte`) are the ones my positive control shows would fail at load.
  - Every listed mutant maps to an observing row, except the repair-branch case in R2-E1.

## Non-blocking improvements (advisory)
- **Place the MC-15242 rule inside `if (request.utilityAssistants !== undefined)`.**
  - Problem: step 11's snippet sits after that block. With no carry (the boot `.bin` import, `bootImport.ts`), it assigns `database.utilityAssistants = undefined`, which creates an own key holding `undefined`.
  - Why it is not a defect: the encoder drops `undefined` (`normalize.ts:57-60`, through `configFields`→`plainObject`), so the persisted unit is the same and T22b (f) passes either way.
  - Benefit of the move: the tree keeps "absent means absent", which matches checklist 12's "same reference" intent.
  - Cost: none.
- Round 1's advisory items (synchronous toggle-off, E9 note, reworded-key listing) remain available to the Orchestrator; the plan declined them, which is allowed.

## Maintainer questions
None.

## Simpler path
- The complexity comes from the rulings (MC-14710, MC-14715, MC-15059, MC-15240..15242) and DESIGN C5, not from the subsystem's structure.
- Revision 3's leaf extraction is the minimal fix for S1. It also keeps the assistant format readable by any storage-library consumer in node.
- No bounded rewrite or simpler mechanism would remove a failure class here. None found.

## Evidence and artifacts
- **Commands:**
  - Hash: `Get-FileHash PLAN.md` gave `262FB556...2A61`.
  - Snapshot: `git log -1 --format=%H` and `git status --short` in the worktree.
  - Reading: targeted Grep and Read over the cited files.
  - T24 query rerun (PowerShell): 46 raw, 16 node, 0 with `stores.svelte`; the paths are identical to the plan's list.
  - Diagnostic run, twice, from the worktree with its `vitest.config.ts` (vitest v4.1.12, `@vitest-environment node`): `node node_modules/vitest/vitest.mjs run --dir C:\Users\yor42\AppData\Local\Temp\risu-b715\e2a\g1r2scratch`.
    - Run 1: 2 passed, 1 failed. The failure was the positive control's assertion regex: vitest wraps the throwing factory's error as "There was an error when mocking a module". That confirms the detector fired on `assistantModel`.
    - Run 2, after widening the regex: 3 passed, exit 0.
- **What the diagnostic tested:**
  - Scratch copies of the prescribed `assistantRead.ts` (code copied verbatim from `assistantModel.ts:56-167`), `builtinIris.ts` and `builtinIrisImport.ts`, written from step 11's text.
  - The mock set is exactly `importTree.test.ts:11-29`, plus `stores.svelte` mocked to throw.
  - Test 1: import `importTree` and the helper, run the real `applyImportOverlay` with a page carry, then the rule. The built-in's reads become false with `persona` and unknown keys kept; the other assistant stays true.
  - Test 2: the helper on its own. A duplicate id changes only the first entry. Unreadable entries, a non-array container and a reads-off entry each return the same reference.
  - Test 3 (positive control): importing `assistantModel` fails at the `stores.svelte` mock.
  - This is a diagnostic of the prescribed graph and semantics, not the coder's implementation. The repository files do not exist yet.
- **Executed vs reasoning:** S1's closure on the graph was executed. Everything under "Full-breadth check" is source reading.
- **Not run:** the full suite (PR CI is the full run), `pnpm check` (no code to check), and the plan's tests (they do not exist yet).
- **Artifacts (outside the repository, throwaway):**
  - `C:\Users\yor42\AppData\Local\Temp\risu-b715\e2a\g1r2scratch\assistantRead.ts`
  - `C:\Users\yor42\AppData\Local\Temp\risu-b715\e2a\g1r2scratch\builtinIris.ts`
  - `C:\Users\yor42\AppData\Local\Temp\risu-b715\e2a\g1r2scratch\builtinIrisImport.ts`
  - `C:\Users\yor42\AppData\Local\Temp\risu-b715\e2a\g1r2scratch\graphr2.test.ts`
  - `C:\Users\yor42\AppData\Local\Temp\risu-b715\e2a\g1r2scratch\graphr2.log` (run 1)
  - `C:\Users\yor42\AppData\Local\Temp\risu-b715\e2a\g1r2scratch\graphr2b.log` (run 2)
  - this report.
