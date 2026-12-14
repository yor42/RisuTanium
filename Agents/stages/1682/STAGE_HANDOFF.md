# Stage handoff: #1682 stage 1 (plugin reorder, display names, plugin-manager name import)

#1682 is #1661 T8, module and plugin management. It ships in four staged PRs (MC-11893). This file records stage 1. The issue stays open, and the stage 1 PR says `Refs #1682`.

## Completed

- Stage 1 PR from branch `claude/modplug` (base origin/main 80705f6b2).
- Plan: Gate 1 round 1 [REJECT] (F1-F5 substantive), round 2 [EDITORIAL] (G1-G9, carried as checklist C1-C9; all met). Gate 2 [EDITORIAL] = accept with conditions (H1-H10). H1, H5, H8 and H9 were fixed in the PR; the rest are known limitations below.
- Scratch evidence (not in the repository; hashes are not recorded): `%TEMP%\risu-b715\1682\` holds `sizing.md`, `plan-s1.md`, `plan-s1-r2.md`, `gate1-s1-verdict.md`, `gate1-s1-verdict-r2.md`, `s1-impl-checklist.md`, `implA-report.md`, `implB-report.md`, `tr-report.md`, `gate2-s1-verdict.md` and `fix-report.md`.

## Architectural decisions

- MC-11890..11893 (all stages): persona module sets fall back to the selected persona in unbound chats; module presets are module-only and separate from Loadouts; the device default preset applies at every app start; four stages.
- MC-11894: display names persist in the fork root field `risutaniumPluginMeta` = `{ v: 1, aliases: [{ name, alias }] }`. It is v1 frozen: an unreadable value is kept and never overwritten. It lives in the store2 config root and is carried in `.bin` and the full `.rtb`. The settings-only `.rtb` leaves it out.
- MC-11895: a reorder moves the same entry objects within `db.plugins`. That order is the stored order and the start order. It is not the hook chain order, because hooks run in the order their registrations arrive. Nothing restarts.
- MC-11896: lists show the alias. Permission prompts, the boot ask and the install, update and plugin-write prompts keep `plugin.name`.
- MC-11897: plugin update dropping extra entry keys goes to #2056.
- MC-11898: the legacy page shows the label only; Arrange mode uses Move up and Move down buttons; the import marker is `risutaniumCharMeta.imports.pluginManager`.
- Import: the alias phase runs first in `runPluginImport`. The mark count is taken before the write, and `done` is set only after a confirmed save. An unreadable plugin meta is a transient skip. The Plugins page offer never sets `done`, and it respects the run lock. An alias-only run posts its own Undo.

## Changed files

New: `src/ts/plugins/pluginMeta.ts`, `src/ts/plugins/pluginOrder.ts`, `src/ts/pluginImport/pluginManager.ts`, plus tests under `src/ts/plugins/tests`, `src/ts/pluginImport/tests`, `src/ts/drive/tests`, `src/ts/storage/tests/store2`, `src/ts/setting/tests` and `src/lib/SettingsShell/plugins`.
Edited: `database.svelte.ts` (type line), `characterMeta.ts` (known source), `settingsFields.ts`, `pluginImport/{offer,run,undo}.ts`, `pluginRemoval.ts`, `PluginsShellPage.svelte`, `PluginRow.svelte`, legacy `PluginSettings.svelte`, `pluginUpdateCheck.ts`, `studio/ownerModel.ts`, `studio/ownerSource.svelte.ts`, `dataShellSettingsData.ts`, the `schemeClassCensus.base.json` census baseline, `en.ts` and 7 locales.

## Test results

The PR's CI run is the full run.
- `svelte-check`: 0 errors over 11436 files.
- Targeted vitest over the changed areas is green. GreetingCards.window failed under load and passed when run alone; this diff does not touch it.
- Gate 2 independently ran 446 test files, 16 in-memory mutants (all killed), an identity control and a writer/validator fuzz.
- Implementers killed 30+3 scratch mutants.

## Known limitations (Gate 2)

- H2: a peer conflict on the field shows the raw key name; data is safe through the whole-field merge.
- H3: the `allowedDbKeys` guard reads source text; the runtime A12 legs cover the same rule.
- H4: the unreadable notice posts through a dynamic import.
- H6: some test titles say "guard" for feature tests.
- H7: removal on the legacy page leaves an orphan alias, which the next alias write prunes.
- H10: a no-op test helper remains.
- No test exercises the hook-chain claim of MC-11895 (the harness has no hook runtime); only start order is tested. The copy makes no hook-order claim.

## Unresolved

- #2056: plugin update drops extra entry keys (pre-existing).
- Optional Note 9 row: Arrange, Move up and Rename with TalkBack.

## Next stage (stage 2: module presets with the mobile/desktop default)

Start only after the maintainer is asked (MC-3621, MC-3622), from fresh origin/main once this PR merges.
Authority: MC-9965, MC-11891, MC-11892 and sizing `%TEMP%\risu-b715\1682\sizing.md` section Q1/Q4/Q8(b) (re-run sizing if the scratch is gone).
Expected shape: a new fork root field for module presets, following the `risutaniumPluginMeta` pattern of this stage (frozen v1, copy-then-commit writer, settings-only `.rtb` classification to decide; modules are not in the settings scope); applying a preset replaces `enabledModules`; the device default is applied at boot by `isMobile` (`src/ts/platform.ts`); UI in `ModuleSettings.svelte`. Decide the behaviour for preset ids missing from `db.modules`, and ask the maintainer.
Tier 2; designer, Gate 1 opus-reviewer, Gate 2 opus-reviewer (save-format).
