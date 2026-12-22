[REJECT]

# Gate 1 round 1: E2a (#2640) plan revision 2 (built-in Iris, bundled preset, seeding, guards, MC-15242 import rule)

## Summary
- Reviewed: `C:\Users\yor42\AppData\Local\Temp\risu-b715\e2a\PLAN.md` revision 2, SHA-256 `32395f85...151418e` (re-hashed, matches the brief). Source: worktree `C:/Projects/RisuAI/.claude/worktrees/e2a` at `7699308c3de4ae7c79980ef835943d724fbbc046` (HEAD checked); `git status --short` shows only the pre-existing untracked `Agents/mc/e2a.md`. Nothing in the repository was written.
- Authority read: DESIGN.md section 2 (I4-I10) and section 6; MC-14710, MC-14715, MC-15053, MC-15059, MC-14640 (Maintainer-Context.md); MC-15240..15242 (`Agents/mc/e2a.md`); gates.md (outcomes, finding classifications, Gate 1 criteria).
- One SUBSTANTIVE finding (S1): the plan prescribes a static import graph for the MC-15242 rule (`importTree.ts` -> `builtinIrisImport.ts` -> `assistantModel.ts`) that pulls `stores.svelte` into the store2 import library. Executed diagnostic: `assistantModel.ts` cannot load under the node-environment mocks of `importTree.test.ts` (`ReferenceError: localStorage is not defined`). The plan as written would break the node-environment import tests that load `importTree.ts`. The fix is small and local; it needs no design change.
- Everything else holds against source: the seed and admission order, the refusal and retry idempotence, reads-on only from the toggle, the boot step's position and `markBootWrite`, the delete guard, the duplicate and persona rules, both `.bin` directions and the overlay placement of MC-15242 on both arms. Three EDITORIAL corrections are listed (E1..E3).
- Open item ruling: **keep** the rule on the numbered-backup load. Do not narrow it to `.bin` only. Reasons are in "Ruling on the Open item".
- No Maintainer question. No new-risk hold.

## Findings

### S1. SUBSTANTIVE: the MC-15242 helper's prescribed imports put `stores.svelte` into the store2 import library and break its node-environment tests
- Classification: defect (test/mechanism defect in the plan's prescribed module graph). Follow-up class: fix-in-this-PR.
- Governing contract: the store2 import library loads without the app store in node. `saveActive.ts` documents that `stores.svelte` "cannot load in the node environment" of the storage tests. `assistantFromCharacterNodeLoad.test.ts` says "The `stores.svelte` mock closes the static graph of `assistantModel`". The node-environment import tests rely on `importTree.ts` loading without it (`importTree.test.ts` mocks `database.svelte`, `appStore`, `globalApi.svelte`, `platform` and `@tauri-apps/plugin-fs`, and does not mock `stores.svelte`).
- Input / reachable state: plan step 11 and checklist item 4. `applyImportOverlay` is synchronous, so `importTree.ts` must import `builtinReadsOffAfterImport` statically. That helper "imports only `readAssistants` and `BUILTIN_IRIS_ID`", and checklist item 4 says "`builtinIrisImport.ts`: `assistantModel` and the leaf only". `readAssistants` lives in `src/ts/process/utility/assistants/assistantModel.ts`, which has `import { DBState } from '../../../stores.svelte'` at line 29. `stores.svelte.ts` statically imports `process/modules`, `process/scripts`, `memoryEngine` and so on, and that graph reaches `characterCards.ts` -> `upstreamAgreement.ts`, which reads `localStorage` at module evaluation (`upstreamAgreement.ts:31-34`).
- Expected: `importTree.ts` and every node-environment test that loads it keep loading.
- Observed (executed diagnostic, not a run of the modified file): a scratch test with `importTree.test.ts`'s exact mock set, in `@vitest-environment node`, run with `node node_modules/vitest/vitest.mjs run --dir <scratch>` against the worktree config:
  - `import('src/ts/storage/store2/legacy/importTree')`: passes.
  - the same, then `import('src/ts/iris')` (the leaf's `irisPersonaBlock` source): passes.
  - `import('src/ts/process/utility/assistants/assistantModel')`: fails with `ReferenceError: localStorage is not defined` at `src/ts/upstreamAgreement.ts:34:49` <- `src/ts/characterCards.ts:3:1`.
  - Result: 2 passed, 1 failed, 1 skipped. Log: `...\e2a\g1scratch\graph2.log`.
- Predicted outcome of the plan as written: `importTree.test.ts`, `importTreeOnPhase.test.ts`, `importStreamSeams.test.ts` and other node-environment files that statically load `importTree.ts` without a `stores.svelte` mock fail at module load. By a grep with `stores.svelte` mock exclusion, 20 node-environment files reference the import modules; some of them may already mock enough, so the exact count is not established (PARTIAL). PR CI would go red. The plan's targeted runs (BI, AS, binImportAssistants and so on) are happy-dom files, so the coder's own runs would not show it.
- Affected scope: step 11, checklist item 4, and T22b's harness placement. No runtime data effect: in the browser `stores.svelte` is loaded anyway.
- Closure condition: `builtinIrisImport.ts`'s static graph does not reach `stores.svelte`. One way is to move `readAssistants` and its pure helpers into a DBState-free leaf that `assistantModel.ts` re-exports; then the readability rule stays the model's own and `seen` is not duplicated. Checklist item 4 names the new graph. The hand-back shows the node-environment `importTree.test.ts`, `importTreeOnPhase.test.ts` and `importStreamSeams.test.ts` passing on the changed tree. At least T22b (b) and (d) also run in a node-environment file over `prepareImport` (for example `importTree.test.ts`), so the graph is exercised under node and a reintroduced `stores.svelte` import fails a named test.

### E1. EDITORIAL: reconcile step 5 does not say that "present" includes an unreadable entry carrying the id
Step 5 reads "The built-in is present: `repaired` when the readable built-in ...; otherwise `present`". It does not say that "present" means `carriesId(entry, BUILTIN_IRIS_ID)` for any entry, readable or not. Suppose a coder reads it as readable-only. An unreadable `{id: BUILTIN_IRIS_ID}` then passes steps 6-7, step 8 pushes the preset, and step 9's `seedBuiltinIris` refuses `present`. That leaves the orphan preset the brief names as a failure scenario. T2 already requires "no preset pushed", so the intent is clear. Correction:
- State that step 5 uses `carriesId` over all entries.
- State that T2 runs through `reconcileBuiltinIris('toggle')` and `('boot')`, as well as `seedBuiltinIris`.
- Add the mutant "reconcile presence check readable-only -> T2 (preset count 0)".

### E2. EDITORIAL: some C rows say "passes before and after" but cannot run on the base
T5 and T11 use `seedBuiltinIris`. T6 and T6b use `reconcileBuiltinIris('toggle')` as producer. These are new exports, so a base run is a setup failure, the same as the plan's own "mutant-only" rule. The behaviour they pin (duplicate copies named fields, export naming, import keep, default untouched) is existing, so the class C is right. The phrase "passes before and after" should read: "C: pins existing behaviour; new-export producer, so no base run; evidence is the named mutants (T5, T6) or the existing equivalent row".

### E3. EDITORIAL: premise and file citations to correct
- T5 cites "`assistantStore.svelte.test.ts`"; the file is `src/ts/process/utility/assistants/tests/assistantStore.svelte.test.ts`. T9's `assistantPersona.svelte.test.ts` is in the same folder. Spell out both paths the way T4's is spelled out.
- The premise "`builtinIrisImport.ts`: imports only `readAssistants` and `BUILTIN_IRIS_ID`" should also name the modules those imports load (see S1). An import list that names symbols but not their module graph is what let S1 through.

## Ruling on the Open item (numbered-backup load)
**Keep the rule on the numbered-backup load, as the plan recommends. Do not narrow it to `.bin` only.**
- Same step, same cause. `storeImport.ts` (module doc at lines 41-46) defines the Settings imports of a store2 page as "a `.bin` backup file and an old numbered backup", and both "become the page's profile through `importLegacyTree`". `storeRestore.ts:478` calls the same `commitStore2Import`, which takes the page's assistants (`pageAssistants`). The overlay (`importTree.ts:359-367`) installs them over a tree whose `irisEnabled` comes from the backup (`resolve.ts:492` copies the root; no overlay line touches `irisEnabled`). So a numbered backup that lacks `irisEnabled` lands exactly in MC-15242's situation: "the import does not carry the Iris switch, so Iris is off afterwards".
- MC-15242's operative text is its reason: "applying MC-15059 to that path". MC-15059 (product ruling) is the rule that Iris off means the built-in's reads are off. The ruling names `.bin` because that is the path the question was asked about, not because it carves out a different import through the same step. Narrowing it would leave "Iris off, built-in reads on" reachable through an import. MC-15059 and MC-15242 together exist to prevent that state. It would also cost about 4 files of request-flag plumbing.
- The opposite direction is safe. A numbered backup with `irisEnabled: true` keeps the reads (T22b (a)), and no import ever turns reads on.
- This applies an existing product ruling. It is not a new product trade-off (MC-091), so it is not a Maintainer question. The plan should say so in one line under A10 or Risks. Optional: a T22-style row through `loadStoreRestorePoint` is not required; T22b covers the shared overlay.

## Verified premises and acceptance checks (source re-opened; reasoning unless marked executed)
- **Seed and admission.** `createGate` checks container, then limit, then preset, in that order (`assistantStore.ts:399-411`). `precheckCreateAssistant` exists (:414). `carriesId` is any object entry with the id (:384-386). `readAssistants` `seen` makes a repeated id unreadable and keeps the first readable (`assistantModel.ts:141-167`). The reconcile is synchronous, admission then preset push then record assign, with no await, so a refused seed cannot leave a preset and a retry cannot push a second one (the preset check covers any entry carrying the id). This holds once E1 is clarified. Brief scenarios checked: "refused seed orphan/second preset" and "duplicate fixed id": OK.
- **Reads.** A toggle seed writes reads on and a boot seed writes reads off (MC-14710, MC-14715). On a present record the reconcile never writes reads; toggle-off uses `setAssistantReadsAppData` (:335-346), which spreads the record. Brief scenario "a re-seed turning reads on": a record that exists is never re-seeded, and the one way to reach a toggle seed with reads on is a record that is absent (for example deleted by an older build). That is a first seed by MC-14710's own rule. OK.
- **The toggle reaches `setValue`.** `SettingCheck.svelte:28-29` goes through `setSettingValue` (`setting/utils.ts:54-71`), which prefers `setValue` over `bindKey`. `inputShellSettingsData.ts:87` reuses the item (`irisSettingsRows.test.ts:42` asserts the same object). A search for direct `[bindKey] =` writes found only `SettingSegmented.svelte:43` (not a check) and `utils.ts`. Non-test `irisEnabled` writers: the settings row and the export's delete (`backuplocal.ts:391`), so the plan's count of 8 is confirmed.
- **Boot.** The step sits after `runBootModulePreset` (`bootstrap.ts:486-505`) and before `const db = getDatabase()` (:506), on code shared by both branches, after `postStore2Notices` (:269/:376) and before `loadedStore` (:539). `markBootWrite` before the window closes sets `bootWriteSeen`, and `openBootWindow().close()` turns that into `saveTimeoutExecute(true)` (`bootWindow.ts:46-55`, `globalApi.svelte.ts:1402-1428`), the module-preset precedent. Task presets and the config root are encoded whole on every save (`split.ts:1820-1897`), so no dirty sub-flag is needed (I6). The read-only, unavailable and restoring gates follow the `irisLimitsSet.ts:refusalOf` pattern. `utilityAvailable` = desktop or Android transport with `store2` mode (`utilityConversation.svelte.ts:598-600`). Brief scenarios "boot seed during restore or on a read-only page" and "dirty tracking missing the writes": OK.
- **Delete and duplicate.** `deleteAssistant` confirms before it marks (`assistantLifecycle.ts:91-112`); its only caller is `deleteFromManager` (`assistantActions.ts:44-67`, the switch to extend). `duplicateAssistant` copies a string persona only and never `readsAppData` (`assistantStore.ts:129-169`); its only caller is `duplicateFromManager`.
- **Persona.** `sendPersonaOf` and `canStartHybrid` (`hybridPersona.ts`) are the only assistant persona paths. `utilityConversation.svelte.ts:1305`, `UtilityScreen.svelte:192` and `managerStart.ts:51` all go through them, so the MC-15241 branch reaches every assistant send and gate. The `hasPersona(preset)` callers are preset-only starts and are unaffected.
- **MC-15242 placement.** `applyImportOverlay` is called by `prepareImport` (`importTree.ts:521`) and by the streamed `resolveRoot` (`importStream.ts:184-190`). `resolveRoot` is used by both the dry pass (:235) and the commit (:324), so the arms agree and the dry pass and the commit encode the same value. The page's assistants come from `pageAssistants` (`storeImport.ts:847-849`) as plain JSON, so `{...raw, readsAppData:false}` keeps unknown keys (I5). The boot `.bin` import passes no page carry (`bootImport.ts:198-212` builds the request without assistants; it imports `importTree` dynamically, :229). `.rtb` restores use only `baseManifestOf` from `importTree` (`rtbRestoreInstall.ts:7`). The export comment confirms the premise: "The Iris switch is a fork-only device preference: left out silently, so an import ends with Iris off" (`backuplocal.ts:390-391`).
- **`.bin` both directions (MC-175, MC-223, MC-774, MC-15053).**
  - Fork -> upstream: the record and the preset leave through the existing deletes and are named by `assistantsLeftOut` and `taskPresetLabels` with no filter (`backuplocal.ts:1318-1319`, :1462, :1477).
  - Upstream -> fork: upstream data passes unchanged. The page's record and preset are kept (`importableTaskPresets` keeps every object entry, `taskPreset.ts:196-202`), and their reads go off per MC-15242.
  - Upstream integrations are untouched.
  - `.rtb`: `irisEnabled` is in neither `SETTINGS_FIELDS` nor the exclusions; `utilityAssistants` and `taskPresets` are excluded from settings-only (`settingsFields.ts:224,236`). Settings-only carries none of them, as claimed.
- **MC-350.** No new key and no format change. Unreadable entries and non-array containers are refused or kept verbatim. MC-14640: the seed does not judge the model; T13 is runnable because H-P3 merged at 7699308c3.
- **Test classes and pre-fix reds.**
  - Demonstrable on the base, by reading the base code: T1 (`setSettingValue` writes the flag only), T4 (`deleteAssistant` calls the confirm), T5b first assertion (no `persona` on the copy), T9 (returns the preset's persona), T22 both arms (verbatim carry keeps reads `true`), T22b (b) and (d). These reds are correctly predicted; the coder must still show them run (checklist 10).
  - Mutant-only rows are honestly marked.
  - Every mutant was mapped to a row that observes it. Notable: "record before preset" is killed because `createGate` refuses `preset-gone`; "rule after the overlay in `prepareImport`" is killed by the stream arm. One mutant is missing, see E1.
- **Fixtures (MC-329).** T22's file is a block-format save without `irisEnabled` through the real `LoadLocalBackup` (`binImportAssistants.svelte.test.ts:226-287`), which is how the export produces it (`backuplocal.ts:391`). The named harness files exist: `process/utility/tests/assistantDelete.svelte.test.ts`, `assistants/tests/assistantStore.svelte.test.ts`, `assistants/tests/assistantPersona.svelte.test.ts`, `process/tests/pluginProviderRuns.svelte.test.ts`, `bootstrap.folderGrants.test.ts`, `ManagerAssistantImages.svelte.test.ts`, `binExportAssistants.svelte.test.ts`, `rtb/rtbPersonaRoundTrip.test.ts` and `rtb/rtbRestoreFixtures.ts`. T7's harness remains a lead, as the plan says.
- **Delete restriction fields:** scope, authority, asset, failure prevented, workflow affected and alternative rejected are all present (gates.md "Before Gate 1").

## Non-blocking improvements (advisory)
- **Toggle-off without a chunk load.** The toggle-off branch needs only `setAssistantReadsAppData` and `BUILTIN_IRIS_ID`, which are small and import no UI. Doing it synchronously in `setValue` removes the one way Iris could end off with reads on: a failed dynamic import. The toggle-on reconcile can stay dynamic. Benefit: MC-15059 holds without depending on a chunk load. Cost: a static `assistantStore` import in the settings data module.
- **Name the import rule in E9's plan.** E9's plan should name this import rule beside the toggle-off when it ends the built-in's grants. MC-15059 couples grants to reads; whether an import that turns reads off must also end persisted grants is E9's question, not E2a's.
- **List the reworded keys.** In the T22b and E2a hand-back, list the reworded `help.irisPrivacy` and `settingsShellInputIrisHint` keys among the translator's files, so localeParity alone is not read as proof that they were rewritten.

## Maintainer questions
None.

## Rebuttals from the previous round
None (round 1; no earlier Gate 1 verdict on this plan).

## Simpler path
- The complexity comes from the rulings (MC-14710, MC-14715, MC-15059, MC-15242), not from the subsystem's structure. Two seeding sources with different reads, a repair branch and a fixed preset id are each required by a ruling or by DESIGN C5. No bounded rewrite would remove a failure class here.
- For MC-15242, the overlay is already the minimal point: one condition and one pure function on a path both arms share. A post-reload rule cannot tell an import from the user's own reads choice. Carrying the page's `irisEnabled` through the import would contradict the ruling's premise.
- The rejection (S1) is not structural. It comes from where `readAssistants` lives: a pure reader in a module that imports the page store. Moving the pure reader into a leaf fixes this instance and future ones (any storage-library consumer of the assistant format).
- None found beyond that.

## Evidence and artifacts
- **Commands:**
  - `git log -1 --format=%H` and `git status --short` in the worktree.
  - `certutil -hashfile PLAN.md SHA256`: `32395f8586cd282ab488bbd5f63507958bc70916574b1741d73254939151418e`.
  - Targeted Grep and Read over the cited files.
  - `node node_modules/vitest/vitest.mjs run --dir C:\Users\yor42\AppData\Local\Temp\risu-b715\e2a\g1scratch`, twice, from the worktree, with the worktree's `vitest.config.ts`, vitest v4.1.12, `@vitest-environment node`. Run 1: 1 passed, 1 failed (assistantModel plus iris). Run 2: 2 passed, 1 failed, 1 skipped (the split; failure as quoted in S1).
- **Executed vs reasoning:** S1's load failure was executed, as a diagnostic of the dependency the plan prescribes. The breakage of the specific repository test files is predicted from that diagnostic and their mock sets; it was not run on a modified tree, because this reviewer does not write the repository. Everything under "Verified premises" is source reading.
- **Artifacts (outside the repository; throwaway):**
  - `C:\Users\yor42\AppData\Local\Temp\risu-b715\e2a\g1scratch\graph.test.ts` (diagnostic test)
  - `C:\Users\yor42\AppData\Local\Temp\risu-b715\e2a\g1scratch\graph.log` (run 1)
  - `C:\Users\yor42\AppData\Local\Temp\risu-b715\e2a\g1scratch\graph2.log` (run 2)
  - this report.
- **Not run:** the full suite (PR CI is the full run), `pnpm check` (no code under review), and the plan's tests (none exist yet).
