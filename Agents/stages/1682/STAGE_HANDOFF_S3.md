# Stage handoff: #1682 stage 3 (persona module sets)

#1682 is #1661 T8, module and plugin management, shipped in four staged PRs (MC-11893). This file records stage 3; stages 1 and 2 are in `STAGE_HANDOFF.md` and `STAGE_HANDOFF_S2.md`. The issue stays open, and the stage 3 PR says `Refs #1682`.

## Completed

- Stage 3 PR from branch `claude/modpersona` (base origin/main 1330a9029).
- Plan: designer r1 and r2. Gate 1 round 1 [REJECT] (Undo wiring at the persona page delete sites unguarded; no test separating a background run's subject chat from the selected chat; the persona-switch reproducer was not red on base). A senior-advisor challenge ran with round 1 (proceed with changes: drop prune on delete, canonical writer order, plain-copy memo, corrected boot-residency rationale; two maintainer flags, answered as MC-12086 and MC-12087). Gate 1 round 2 [EDITORIAL] (E1-E6, carried into implementation).
- Implementation in three tracks with disjoint files (A: format core and selection; B: Studio helpers; C: persona editor section, Duplicate, en.ts), then the translator for 7 locales (Korean approved by the maintainer as written). Track B's first implementer was lost to a container restart mid-work; a correction run reviewed its partial diff (no leftover mutant) and finished it.
- Gate 2 round 1 [EDITORIAL], findings F1-F7. F2-F7 fixed in the PR and checked by a fresh independent reviewer ([ACCEPT]). F1 is a known limitation below.
- Scratch evidence (not in the repository; hashes not recorded): `%TEMP%\risu-b715\1682\s3\` holds `plan-s3-r1.md`, `plan-s3.md` (r2), `g1-verdict.md`, `advisor.md`, `g1r2-verdict.md`, `implA-report.md`, `implB-partial.diff`, `implB-result.md`, `implC-result.md`, `tr-result.md`, `stage3.diff`, `g2-verdict.md`, `fix1-result.md`, `stage3-after-fix1.diff` and `g2fix-verdict.md`.

## Architectural decisions

- Maintainer rulings MC-12080..12087 in `Agents/mc/modpersona.md`.
- Format: fork root field `risutaniumPersonaModules` = `{ v: 1, sets: [{ persona, modules }] }`, frozen v1, strict reader like `risutaniumModulePresets`; keyed by persona id; refs match modules by id or non-empty namespace, at most 1024 UTF-16 units each and 2000 per persona; writers store a canonical order, never store an empty entry and refuse an unreadable value. Carried in `.bin` and the full `.rtb`; left out of the settings-only `.rtb`. Whole-field peer merge.
- Selection: one rule in the leaf `src/ts/process/personaModuleSets.ts` (persona a chat uses: its bound persona if some persona holds that id, otherwise the selected persona; also with no chat). `referencedModuleIds` takes `personaSet` after the embedded module; `moduleRefIdsOf` feeds it, so `getModules`, the ensure step, the exit net and the put-back in-use rule agree. Direct callers (toggle defaults, Studio classify, owner model, merge counts, lore tester staleness) take the set through the same helper; the Studio inputs are required so a new producer cannot forget it.
- Boot residency is unchanged: it keeps only global lists resident and leaves chat, character and persona refs to the post-boot load, which loads a persona-set stub before a send or fails the send loudly.
- No prune on persona delete (MC-12087): the entry stays inert and Undo makes it apply again. Duplicate copies the set (MC-12085).
- The memo keeps plain frozen copies keyed by the stored root, which every writer replaces.

## Changed files

New: `src/ts/process/personaModuleSets.ts`, `src/lib/SettingsShell/persona/PersonaModuleSection.svelte`, and tests (`personaModuleSets.test.ts`, `personaModuleSetFixtures.ts`, `personaModuleSetDirty.svelte.test.ts`, `toggleDefaultsPersonaSet.svelte.test.ts`, `PersonaModuleSection.svelte.test.ts`, `.rtb`/`.bin`/settings-only/export/fast-forward carriage tests).
Edited: `moduleRefs.ts`, `moduleRefList.ts`, `toggleDefaultsLive.svelte.ts`, `loreTestSession.svelte.ts`, `studioModules.ts`, `ownerModel.ts`, `ownerSource.svelte.ts`, `mergeCounts.ts`, `StudioAssetList.svelte`, `personaList.ts`, `PersonasShellPage.svelte`, `themePack/areaParts.ts`, `database.svelte.ts` (type line), `drive/rtb/settingsFields.ts`, `en.ts` and 7 locales, plus existing tests in `src/ts/process/tests`, `src/ts/studio`, `src/lib/ChatShell`, `src/lib/SettingsShell`, `src/ts/storage/tests/store2`, `src/ts/plugins/tests`, `personaList.test.ts`, `loadout.apply.svelte.test.ts`.

## Test results

The PR's CI run is the full run.
- svelte-check: 0 errors (11479 files) before remediation (orchestrator run) and after it (implementer and independent reviewer).
- Targeted vitest (orchestrator run before remediation): 1363 files, 28695 tests green over the changed tests plus `src/ts/process`, `src/ts/studio`, `src/lib/Studio`, `src/lib/SettingsShell` and localeParity. After remediation (independent reviewer run, [ACCEPT]): 1367 files, 28935 tests green, 3 skipped; svelte-check 0 errors.
- Mutants: Track A 28 of 28 killed; Track B M20, M21 and one extra killed; Track C all killed (M43 after an added test); Gate 2 reviewer mutants run in scratch; remediation killed G7, the helper `return []` and the count mutant.
- Not run: an APK or desktop build, and device rows.

## Known limitations

- Gate 2 F1: plan mutant M38 (the new key skipped by the top-level dirty loop) is equivalent: the loop's own property reads track a whole-root replacement, and every writer replaces the root. Only an in-place edit of the root, which no writer does, would distinguish it.
- MC-12086: after a `.bin` round trip through upstream where the persona's image was changed, upstream has minted a new persona id, so the set no longer applies to that persona.
- MC-12087: a deleted persona's set stays in the save and `.bin` as an inert entry; no cleanup sweep yet.
- Whole-field peer merge: edits to different personas' sets on two devices park as one conflict.
- Boot residency does not keep the selected persona's set resident; it loads after boot with the existing pending state, as chat modules do.
- A persona switch between the ensure step and the send's exit net can fail that send with the existing load-failed text, as a global toggle can today.

## Unresolved

- Device rows (need an APK): Note 9 phone width and TalkBack over the Modules section; a persona switch in an open unbound chat with module unload on (the stub loads, no put-back of the active set).

## Next stage (stage 4: module-manager data import)

Start only after the maintainer is asked (MC-3621, MC-3622), from fresh origin/main once this PR merges.
Authority: MC-11893 item 4, sizing `%TEMP%\risu-b715\1682\sizing.md` sections Q5, Q6 and Q8(d), and the open items there (module-manager's preset value shape and folder parent key are unresolved). Expected shape: a new import source `moduleManager` in `risutaniumCharMeta.imports`, readers for `global_presets`, `persona_modules`, `__mm_disabledModules__` and `__mmAssetFolders__`, writing through the stage 2 and stage 3 writers (`personaModuleSets.ts` writers refuse an unreadable value; persona ids are the key, never `personaInjectedToChar`), hidden disabled modules added as module rows, and nested asset folders flattened as "Parent / Child" through the per-owner module pass. The last stage closes #1682.
