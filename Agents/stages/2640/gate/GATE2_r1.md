[REJECT]

# Gate 2 round 1: E2a (#2640) built-in Iris, implementation review (opus-reviewer)

## Summary
- Snapshot: worktree `C:/Projects/RisuAI/.claude/worktrees/e2a`, HEAD `7699308c3de4ae7c79980ef835943d724fbbc046`, uncommitted working changes: 26 modified tracked files and 14 untracked entries (12 new `src` files, `Agents/mc/e2a.md`, `Agents/stages/2640/`), 40 lines of `git status --short`. I re-hashed `DIFF.patch`: SHA-256 `0A9124B0961AE2812B416B2259213025CF8D44C13373DCD2614B3E16B5E2DD90`, which matches the brief. I reviewed the working tree itself, with path-scoped `git diff` and the new files read whole.
- Critical contracts checked against source: the save format (fixed-id record and preset), the boot write before `saveDb` with `markBootWrite`, and the content of the import commit (MC-15242 inside `applyImportOverlay`, plus node loadability). All hold in the code as written. No data-loss, format or durability defect found.
- One SUBSTANTIVE finding (S1, verification-gap, fix-in-this-PR). The opt-in gate `irisEnabled !== true` is correct in the source, but no test pins it for the most common real state, where `irisEnabled` is absent. My mutant `=== false` survives all four test files that exercise the seed. Under that mutant, every profile that never turned Iris on would get a record and a preset written at each boot.
- Three EDITORIAL findings: E1, the persona fallback for a built-in whose stored persona is not a string differs from plan step 7 and from the duplicate rule, and checklist item 13 claims otherwise; E2, history words (`mutant`, `AM-1`) in test comments and titles; E3, stale and inaccurate rows in the hand-back checklist.
- No Maintainer question. No new-risk hold.

## Findings

### S1. SUBSTANTIVE: the Iris opt-in gate is unpinned for an absent `irisEnabled`
- Classification: verification-gap. Follow-up class: fix-in-this-PR. Plan-level: no. The plan's T17 says "Iris off at boot"; the gap is in how the test fixtures were chosen, not in the plan.
- Governing contract: MC-14710 makes turning Iris on the privacy opt-in, and MC-14715 seeds at boot only for a profile that "already has Iris on". Reconcile step 1 (`builtinIrisReconcile.ts:36`, `if (DBState.db.irisEnabled !== true) return { kind: 'off' }`) is the only thing between every profile and a boot-time write into `utilityAssistants` and `taskPresets`.
- Reachable input: `irisEnabled` absent. This is the default state of every profile that never turned Iris on, and of every profile after a `.bin` import: the export deletes the key (`backuplocal.ts:391`), and upstream has no such key.
- Expected: no seed, no notice, no `markBootWrite`. The current code does this (`!== true`, verified by reading).
- Observed (executed): the mutant `if (DBState.db.irisEnabled === false)` survives. I ran it on `builtinIris.svelte.test.ts`, `accessibilitySettingsData.irisEnabled.test.ts`, `bootstrap.builtinIris.test.ts` and `rtbBuiltinIrisRestore.test.ts`: 30 of 30 tests pass, exit 0 (`mut-M5.log`).
  - The only fixture for "Iris off" is T17's explicit `irisEnabled: false`.
  - T23 boots with the key absent, but its record is already present, so the reconcile returns `present` before any write.
  - T8b's boots have the key absent but assert nothing about writes on the writable branch.
  - The hand-back's mutant "irisEnabled ignored" (T17) removes the check entirely. It does not cover this direction.
- Affected scope: the boot-time persisted write (migration-like seed) on every profile, and the toggle path.
- Closure condition: a test row where `irisEnabled` is absent and `builtinIrisAtBoot()` leaves `utilityAssistants` and `taskPresets` unchanged, with no notice and no `markBootWrite`. A non-`true` value such as `'yes'` or `1` is also worth covering, to match the import rule's `!== true`. The row must be shown failing under the `=== false` mutant. Adding it to T17 in `builtinIris.svelte.test.ts` is enough.

### E1. EDITORIAL: a built-in with a non-string stored persona sends the preset's persona, not the shipped Iris text
- Plan step 7 says "when the view is the built-in and has no non-blank string persona, return `BUILTIN_IRIS_PERSONA`". Checklist item 13 says the duplicate rule uses "step 7's no-own-persona test".
- The code adds `&& typeof view.persona === 'string'` (`hybridPersona.ts`, second `if` of `sendPersonaOf`). A built-in whose stored `persona` is not a string (view `persona: null`) therefore falls through to `personaOf(preset)`.
- `duplicateAssistant` tests `!(typeof copy.persona === 'string' && copy.persona.trim() !== '')` and so fills the shipped text in the same state. The two rules disagree.
- Executed diagnostic (scratch `g2diag.svelte.test.ts`, output `diag-out.txt`), for a built-in with `persona: { future: 'shape' }`:
  - view persona `null`;
  - sent on the bundled preset: `""`, so `canStartHybrid` is false;
  - sent on another preset: `"PRESET-VOICE"`;
  - duplicate: shipped text (`true`).
- My mutant that drops the `typeof` clause survives all three persona and seed test files (41 of 41 pass, `mut-M4.log`), so neither behaviour is pinned.
- Why EDITORIAL: the state is reachable only from a stored persona this build cannot read, written by a later format or by corruption. MC-350 is forward-only and MC-011 rules out recovery design for corrupted fork state. The Manager shows such a persona as unreadable (`personaUnreadable`), and for ordinary assistants the base already treats it as absent.
- Correction (either):
  - drop the `typeof view.persona === 'string'` clause so that step 7, the duplicate rule and MC-15241's "ahead of any preset" agree, and add one row;
  - or keep the clause and correct the doc comment and checklist item 13 to say that an unreadable persona falls back to the preset, like any assistant.
  The first is the plan's text.

### E2. EDITORIAL: history words in test comments and titles (gates.md comment rule, pattern `mutant`)
- `src/ts/process/utility/assistants/tests/builtinIris.svelte.test.ts` file header: "Rows say which mutant they kill (the plan's mutant table)". No row names a mutant, so the sentence is also inaccurate.
- Same file, test title `'AM-1 repair branch: an unreadable entry with the preset id counts as present, so nothing is pushed'`. `AM-1` is a gate-amendment label, not behaviour.
- `src/ts/process/utility/assistants/tests/assistantStore.svelte.test.ts`, E2-T5 title: "(compatibility guard: pins the existing rule; evidence is the copy-readsAppData mutant)".
- Correction: state the behaviour only, for example "the repair branch counts an unreadable entry with the preset id as present". Drop the mutant references. The `E2-Tn` ids follow the file's existing `T4.14:` convention and may stay.

### E3. EDITORIAL: hand-back checklist rows that are stale or overstated (IMPL.md)
- Row 11 says "PARTIAL: ... T7 not written (path)". T7 exists (`rtbBuiltinIrisRestore.test.ts`) and passes, as the IMPL summary itself says.
- Row 14 says "localeParity fails until then". The translator has since delivered; `src/lang` passes in my run.
- Row 13 says MET; see E1.
- Row "AM-2" cites T22b (f) as evidence. The placement inside the block is real (verified by reading). But my mutant that moves the rule outside the block survives `importTree.test.ts` and `binImportAssistants.svelte.test.ts` (83 of 83, `mut-M1.log`), because the encoder drops `undefined`, as Gate 1 r2 predicted. (f) is a compatibility guard for that placement, not evidence of it.
- Correction: update the rows in the hand-back or PR text. No code change.

## Rebuttals from the previous round
None. This is Gate 2 round 1.

## Checklist-table verification (IMPL.md "Amendment checklist" against the diff)
| # | Claim | Verified |
|---|---|---|
| 1 | literals verbatim, hardcoded in base-runnable rows | Yes. `builtinIris.ts` holds both literals; T4, T5b, T9, T22 and T22b repeat them. |
| 2 | `BUILTIN_IRIS_PERSONA = irisPersonaBlock('iris')`; golden unchanged | Yes. `irisPersona.test.ts` passes (run1). `sendPersonaOf` and the duplicate rule use the constant, not `irisPersonaOf`. |
| 3 | re-exports, no importer edits | Yes. `assistantModel.ts` re-exports four names; `irisSession.svelte.ts` re-exports `irisModelId`; `utilityConversation.svelte.ts` re-exports `utilityAvailable`. No other importer appears in the diff. |
| 4 | import graphs | Yes, from the import lines: `builtinIrisImport` imports `assistantRead` and `builtinIris` only; `assistantRead` imports `characterMetaRefs` only; `builtinIris` imports `../../../iris` only; `importTree.ts` adds one import; the reconcile imports no `utilityConversation.svelte`, `irisSession.svelte` or `request/request`. |
| 5 | synchronous reconcile; step 5 by carried id | Yes. There is no `await` in `reconcileBuiltinIris`, and `entries.some(carriesBuiltinId)` covers all entries. |
| 6 | boot step in try/catch; T8b both branches; T23 | Yes. Location: after the module-preset apply, before `getDatabase()`, `loadedStore` and `saveDb`. My mutant that moves the step after `saveDb()` is killed by T8b (`mut-M2.log`). Note: the read-only T8b row boots with Iris absent, so its "writes nothing" assertion does not exercise the read-only gate; T12 covers that gate at library level. |
| 7 | `setValue` with bindKey and dynamic import; `inputShellSettingsData.ts` unchanged | Yes. `setSettingValue` prefers `setValue` (`setting/utils.ts`), and `SettingCheck.svelte` calls `setSettingValue`. |
| 8 | `AssistantRefusal` unwidened; exhaustive switch | Yes. Only `AssistantDeleteResult` gained `'builtin'`, and `deleteFromManager` maps it. `pnpm check`: 0 errors. |
| 9 | existing data-parts only | Yes: `manager-badge` and `manager-assistant-persona-help`. `areaParts.ts` and `styles.css` are not in the diff. |
| 10 | reds on base | Not re-run by me (IMPL table; scratch base). The predicted reds match the code reading: T22 and T22b (b) and (d) depend only on the overlay rule; T9 and T5b depend on the literal id. |
| 11 | producer-built fixtures | Partly stale (E3). The T22 literal-record substitution is stated. |
| 12 | MC-15242 in the overlay only, same reference, doc comment | Yes. `storeImport`, `importStream`, `bootImport` and `storeRestore` are not in the diff; the helper returns `stored` itself when nothing applies; the doc comment names the rule. |
| 13 | duplicate uses step 7's test | Inaccurate (E1). |
| 14 | locales | Done by the translator; `src/lang` passes (run1). |
| 15 | `pnpm check` | Re-run: exit 0, 0 errors, 9 warnings (pre-existing tsconfig, fixture and harness warnings). |
| 16 | T24 | Re-run. Query: 46 raw, 16 node-environment files, the same 16 paths. All pass (run2). |
| AM-1 | repair branch uses `taskPresetCarriesId`; test | Yes in code. The test exists (title wording: E2). |
| AM-2 | rule inside the `utilityAssistants !== undefined` block | Yes in code. The cited test does not distinguish the placement (E3). |

## Failure scenarios from the brief (source read; executed where marked)
- **Second entry with the fixed id.** The seed refuses `present` on any entry carrying the id (`seedBuiltinIris`), and reconcile step 5 checks the same before any write. Executed: T2 passes on every path. `readAssistants` `seen` is unchanged by the move (the leaf is a verbatim copy; `assistantModel.test.ts` passes).
- **Unreadable entry overwritten or dropped (MC-350).** The seed, the repair branch, `addSeededPreset` (returns false for a non-array) and the import rule leave unreadable entries and non-array containers alone. The import rule spreads the raw entry, so unknown keys and asset refs stay (T22b (b) uses a `future` key).
- **Upstream `.bin` round-trip.** Export code is untouched. T6 shows 'Iris' named in both export lists. On import the page carries are kept, and the file's data is untouched.
- **Seed during a restore, on a read-only page, or with Utility unavailable.** Gated in order: `utilityAvailable()` (store2 only), `read-only`, `restoreInProgress()`. Executed: T12 passes. A null entry in `taskPresets` makes `presetExists` throw before any write; boot contains it in its try/catch, and the toggle `.catch` logs it (accepted plan risk).
- **Refused seed leaving an orphan or a second preset.** The order is admission → preset push → record, synchronously. A `limit` or `container` refusal comes before the push. A retry finds the preset by carried id. Executed: T14 and T15 pass.
- **Reads turned on by a re-seed.** A present record is never written by the reconcile. Executed: my mutant that turns reads on for a present record on toggle is killed by T3 and T16 in BI and AS (`mut-M3.log`).
- **Boot write not marked dirty.** `markBootWrite()` runs on `seeded` and `repaired`. The previous encoding is a pure function of the stored tree (`deferredPrevious.ts` header), so the first save writes the difference. This is the same mechanism as the module-preset boot apply. Reasoning only: no test boots `loadData` with Iris on and checks the saved bytes. This is accepted plan design (T8 uses spies).
- **Import commit (MC-15242).** The rule sits in `applyImportOverlay`, which the whole path and both streamed passes share. It does not touch DBState and does not write after the reload. Executed: T22 passes in both arms, and T22b (a) to (f) pass in node. The import library still loads in node without a `stores.svelte` mock (T24, run2).
- **Toggle interleaving (reasoning).** `setValue` sets the flag synchronously, then each change queues a `.then` on the same dynamic import, and these run in order. The reconcile re-reads the live flag; toggle-off does not. Whichever order they run in, the final state follows MC-15059: reads are off after any off, and the record is never re-seeded.

## Mutants run by this reviewer (scratch copy `g2scratch\mut`, restored after each; `mutants-g2.txt`)
| id | mutation | files run | result |
|---|---|---|---|
| M1 | MC-15242 rule moved outside the `utilityAssistants !== undefined` block | importTree.test.ts, binImportAssistants.svelte.test.ts | survives, 83/83 (equivalent in persisted bytes; see E3) |
| M2 | boot step moved after `saveDb()` | bootstrap.builtinIris.test.ts | killed, 2 T8b failures |
| M3 | toggle reconcile turns reads on for a present record | BI, AS | killed, 3 failures (T3, T16 in BI and AS) |
| M4 | `sendPersonaOf` drops `typeof view.persona === 'string'` | assistantPersona, BI, builtinIrisPlugin | survives, 41/41 (E1) |
| M5 | opt-in gate `irisEnabled === false` | BI, AS, bootstrap.builtinIris, rtbBuiltinIrisRestore | survives, 30/30 (S1) |
| M6 | repair branch copies `subModel` instead of `irisModelId()` | BI | survives, 23/23 (non-blocking improvement) |

## Commands and exit codes (all from the worktree unless noted)
- `node node_modules/vitest/vitest.mjs run` on BI, AS, bootstrap.builtinIris, assistantStore, assistantPersona, assistantDelete, binImportAssistants, binExportAssistants, assistantModel, `src/ts/iris/tests`, rtbBuiltinIrisRestore, builtinIrisPlugin, `src/lang`, `src/ts/setting`: 101 files, 1641 tests, exit 0 (`g2scratch\run1.txt`).
- The same runner on the 16 T24 node-environment files, `assistantFromCharacterNodeLoad.test.ts`, `ManagerAssistantDetail.builtin.svelte.test.ts` (jsdom), `src/ts/process/utility/assistants/tests` and `assistantDelete.svelte.test.ts`: 32 files, 851 tests, exit 0 (`run2.txt`).
- T24 query re-run with grep: 46 raw, 16 node-environment files.
- `pnpm check` with `NODE_OPTIONS=--max-old-space-size=8192`: heavy slot `%TEMP%\risu-b715\fullrun-slot` claimed with `owner.txt` at 33.6 GB free RAM and removed after the run. Result: 12313 files, 0 errors, 9 warnings, exit 0 (`check.txt`).
- Mutants: `bash g2scratch\runmut.sh` (M2 to M6) and a separate M1 run, over the scratch copy only (`mutate.mjs` applies and restores from `.g2bak`).
- Diagnostic: scratch `g2diag.svelte.test.ts`, exit 0, output in `diag-out.txt`.
- After all runs, `git -C <worktree> status --short` gives the same 40 lines as at the start; HEAD is unchanged.

## Commit-claims and comments check
- The doc comments for `builtinIris.ts`, `builtinIrisReconcile.ts`, `builtinIrisImport.ts`, `assistantRead.ts`, `applyImportOverlay`, `deleteAssistant`, `duplicateAssistant`, `seedBuiltinIris` and the boot step state invariants and match the code, except the `sendPersonaOf` doc comment's "with no persona of its own" for an unreadable persona (E1).
- Pattern search over added lines (`round [0-9]|MAJOR|MINOR|mutant|brief|first implementation|previously|no longer|used to`): only the E2 hits. A `round` loop variable in the Manager test is not a comment. There are no repository line numbers in comments.
- Test names match their assertions. "reproducer" is used only on rows that run red on the base per the IMPL table; I did not re-run the base.
- No commit message exists yet. The PR text should carry E3's corrected rows.

## UI copy (ui-copy review questions)
- Structural: 8 new keys and 2 rewordings in `en.ts`, all present in the 7 locales; localeParity passes. `builtinSeedFailed(reason)` composes a full sentence plus a reason sentence; each reason (`refusalContainer`, `refusalLimit`, `builtinSeedPresetsUnreadable`) is a complete sentence. `refusalPresetGone` cannot occur on this path.
- In context:
  - `deleteBuiltin` gives the reason and the way out.
  - `builtinSeededNotice` names the place ("Iris's settings under Assistants"), which matches the Manager tab label "Assistants".
  - The privacy rewording (`help.irisPrivacy`, `settingsShellInputIrisHint`) names both model routes: the OtherAx model, or the Auxiliary Model when OtherAx is empty, for the Iris button; Iris's preset model for assistant chats. Its read scope ("characters, chats, modules and presets") is broader than the per-record reads, so it does not understate what is sent.
  - The Reset label and its confirm match the behaviour: Reset removes the own persona, so the built-in falls back to the shipped text.
- No copy finding.

## Non-blocking improvements (advisory)
- M6: no test pins the repair branch's preset model. One assertion in T10's repair row (`model` equals the OtherAx slot) would pin MC-14715's "copy at seed time" for a re-created preset. Cost: one line.
- T8b's read-only row could set `irisEnabled: true`, so that its "writes nothing" assertion actually exercises the read-only gate in `loadData`.

## Maintainer questions
None.

## Artifacts (all outside the repository, under `C:\Users\yor42\AppData\Local\Temp\risu-b715\e2a\`)
- This report: `GATE2_r1.md`.
- `g2scratch\mut\`: a scratch copy of `src`, `patches`, `docs/design` and the root config files, with a `node_modules` junction to `C:\Projects\RisuAI\node_modules`. It also holds the scratch-only `src\ts\process\utility\assistants\tests\g2diag.svelte.test.ts`. Each mutated file has a `.g2bak` backup and was restored.
- `g2scratch\mutate.mjs`, `runmut.sh`, `mutants-g2.txt`, `mut-M1.log` to `mut-M6.log`, `run1.txt`, `run2.txt`, `check.txt`, `diag.log`, `diag-out.txt`.
- No repository file was written; no git or index operation other than reads.
