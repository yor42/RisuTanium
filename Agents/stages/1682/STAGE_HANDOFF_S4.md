# Stage handoff: #1682 stage 4 (module-manager data import)

#1682 is #1661 T8, module and plugin management, shipped in four staged PRs (MC-11893). This file records stage 4, the last stage; stages 1 to 3 are in `STAGE_HANDOFF.md`, `STAGE_HANDOFF_S2.md` and `STAGE_HANDOFF_S3.md`. The stage 4 PR says `Closes #1682`.

## Completed

- Stage 4 PR from branch `claude/modmgrimport` (base origin/main 568be8acc).
- Producer shapes read statically from module-manager v2.2.3 (no execution); the orchestrator checked the two decision-critical offsets again. Both sizing unknowns were settled: a preset value is an array of `{id, enabled, globalEnabled}`, but the active preset can be stored as `{moduleStates, globalEnabledIds}`; folders have no parent key, and nesting is a `/` path inside `name`.
- Maintainer rulings MC-12130..12138 (three amended the same day after the senior-advisor challenge), orchestrator readings MC-12139, all in `Agents/mc/modmgrimport.md`.
- Plan: designer r1 and r2. Gate 1 round 1 [REJECT] (S1-S5: Undo re-add rule, row identity check, stale module memo, missing count, missing Undo tests). A senior-advisor challenge ran with round 1 (proceed with changes: synchronous Undo by store entry identity, one write per row, a rerun guard on `done`; three maintainer flags, answered as the MC-12131, MC-12135 and MC-12138 amendments). Gate 1 round 2 [EDITORIAL] (E1-E10, carried as the implementation checklist).
- A read-only survey of two pages importing the same hidden module before a sync: the fast-forward refuses a module index change, so the second save parks a conflict and no duplicate row appears.
- Implementation in four sequential tracks (A: preset and persona-set import writers; B: total readers in `pluginImport/moduleManager.ts`; C: marker, run phase, Undo, offer state; D: Modules page offer and English copy), then the translator for 7 locales. The Korean strings were approved by the maintainer; the Korean low-level skip line is the maintainer's wording.
- Gate 2 round 1 [REJECT]: F1 (skipped low-level modules counted but not named), F2 (raw persona ids in the Undo note), F3 (three guards without a failing test). F1-F6 and F8 were fixed. Gate 2 round 2 [EDITORIAL]: N1 (six locales said "all at once" for "right away"), N2 (cn and zh-Hant punctuation, zh-Hant "default" term), N4 (one test did not confirm where its stop happened) were fixed in the PR; N3 is a known limitation below.
- Scratch evidence (not in the repository; hashes not recorded): `%TEMP%\risu-b715\1682\s4\` holds `shape.md`, `plan-s4.md`, `oq-answers.md`, `g1-r1.md`, `adv-r1.md`, `plan-s4-r2.md`, `oi-r2.md`, `ff.md`, `g1-r2.md`, `impl-checklist.md`, `implAB-report.md`, `implC-report.md`, `implD-result.md`, `tr-report.md`, `stage4.diff`, `g2-r1.md`, `fix1-report.md`, `tr2-report.md`, `stage4-r2.diff`, `g2-r2.md`, `fix2-report.md` and the orchestrator runs `orch-check.txt` and `orch-vitest.txt`.

## Architectural decisions

- A new import source `moduleManager` in `risutaniumCharMeta.imports`, known to `areImportsReadable`; `done` is set only after a confirmed save, with no transient skip, and never while an imported row is held only in memory.
- `runPluginImport({ only: 'moduleManager' })` runs the phase alone from the Modules page offer under the same run lock; the Settings > Data row runs every source, AssetGod first.
- Readers are total (a throw is `unreadable`), read own data properties only, and never change plugin data (MC-9966). Presets and persona sets go through plan/apply writers in `modulePresets.ts` and `personaModuleSets.ts`, which refuse an unreadable stored value.
- Hidden modules become new `db.modules` rows, each written once with its folder document; ids already in the module list are skipped. A hidden module's stale id leaves `enabledModules` (MC-12135). Folders flatten to "Parent / Child" through the per-owner module pass.
- Undo compares each item with the store's acknowledged entry, synchronously; it removes only unchanged items (MC-12136), re-adds an `enabledModules` id only when it removed that row, clears the defaults the run set, and refuses after a root replacement.

## Changed files

New: `src/ts/pluginImport/moduleManager.ts`, `src/lib/Setting/Pages/Module/ModuleImportOffer.svelte`, and tests (`moduleManagerReaders.test.ts`, `moduleManagerFixture.ts`, `moduleManagerImport.svelte.test.ts`, `moduleManagerUndo.svelte.test.ts`, `moduleManagerOffer.svelte.test.ts`, `ModuleImportOffer.svelte.test.ts`).
Edited: `characterMeta.ts`, `bootWindow.ts` (comment), `pluginImport/{run,undo,offer}.ts`, `process/modulePresets.ts`, `process/personaModuleSets.ts`, `ModuleSettings.svelte`, `SettingsShellPage.svelte`, `setting/dataShellSettingsData.ts`, `themePack/areaParts.ts`, `en.ts` and 7 locales, plus existing tests `modulePresets.test.ts`, `personaModuleSets.test.ts`, `pluginImport/tests/run.svelte.test.ts` and `undo.svelte.test.ts`.

## Test results

The PR's CI run is the full run.
- svelte-check: 0 errors (11487 files; orchestrator run before Gate 2 and implementer runs after each fix).
- Targeted vitest (orchestrator run before Gate 2): 974 files, 22787 tests green; two files in unrelated areas failed under load ("Worker exited unexpectedly") and passed alone. After remediation: 42 files, 646 tests (implementer) and the Gate 2 round 2 reviewer's targeted run.
- Mutants: tracks A and B killed 21; track C killed its plan list (four needed new or stronger tests); Gate 2 round 1 mutants GM2, GM5, GM9 and GM18 survived and are killed after remediation; each remediation fix has its own mutant.
- Red on base: the import, Undo and offer behaviour is new, so the regression evidence is the mutant table rather than a failing base run.
- Not run: an APK or desktop build, and device rows.

## Known limitations

- MC-12137: while module-manager still runs, or after a `.bin` goes to upstream, module-manager lists an imported hidden module twice. The import note says to turn module-manager off.
- MC-12135: archived characters are not checked for the in-use count, and the report says so.
- Two pages on one hosted profile that import before a sync park a conflict on the second save (no duplicate row). The desktop app with several windows is not traced.
- Gate 2 round 2 N3: two branches survive a mutant with bounded effect. RM6: no test produces an `unsavable` save verdict; the done guard and Undo still keep a faulted row safe, but the run does not show the save-unconfirmed stop. RM7: the AssetGod exception in the shared-id folder scan is not separated by a test.
- Gate 2 round 1 F7: each offer evaluation deep-copies the plugin's hidden list through the plugin storage read, until the marker is done or dismissed (soft cost).
- Gate 2 round 1 F9: a module-manager-only run with folders reuses the existing imported-items line, which shows zero memo and thumbnail counts.
- A hidden module's own AssetGod data is not imported in the same run; a later full run imports it while that marker is open.
- An Undo of many large rows hashes each row body synchronously and may stall once (soft).
- Implementation ran on Sonnet, because the workflow controller routes implementation to Sonnet only (MC-2748); T8 had named an Opus coder. Opus did the design reviews and both Gate 2 rounds.
- No separate frontend-design pass on the Modules page offer; it follows stage 1's Plugins page offer pattern and the theme tokens.

## Unresolved

- Follow-up for lane A to file: the AssetGod import has the same rerun gap Gate 1 found for `done` (a rerun can mark done while an earlier stop left work unsaved).
- Device rows (need an APK): the Modules page offer at phone width and with TalkBack on a Note 9; an import from a profile with module-manager data, then Undo. Stages 2 and 3 rows are covered by the separate device session.

## #1682 acceptance

All four stages are merged or in this PR: plugin reorder and display names with the plugin-manager import (stage 1), module presets with the phone and PC default (stage 2), persona module sets (stage 3), and the module-manager import (stage 4). Not yet done: the device rows above and those of stages 1 to 3, and a frontend-design pass on the new surfaces.
