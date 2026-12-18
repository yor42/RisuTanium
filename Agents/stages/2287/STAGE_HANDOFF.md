# STAGE_HANDOFF: #2287 MT, the `manager` theme area

Date 2026-12-19. Session: #2287 ticket session, worktree `.claude/worktrees/mt`, branch `claude/mt`, base `origin/main` 5b6ca3dbd. PR closes #2287 only; #2274 stays open for M2, M3, M4.

## Completed

- A judged, screen-gated `manager` area for shape and parts only (MC-13490): `manager.css` is judged and applied while the manager is shown and not under Settings or Studio. A manager-only pack counts as a screen (MC-13491); a popups-only pack stays refused. No colour roles, base stylesheet or light proof.
- 29 `manager-*` parts (17 reach, 12 safe) on `ManagerScreen`, `ManagerPresetList` and `ManagerPresetEditor`; `declareSurface('manager')` in `ManagerScreen`.
- Registration in `src/ts/themePack/` (areaParts, surfaceGate, intake, index, scope, appThemeNames, shapeMode, colourAreas, apply, darkBase, effects, new `registries/manager.ts`), `docs/design/THEMING.md`, the `themePackSkippedAreas` line in `en.ts` and the 7 locales.

## Decisions

- Judge side follows popups (JudgedArea, no tokens, `--pack-*` only), screen side follows Home. `THEME_AREAS` is unchanged, so the reference-parity checks need no edit.
- Plan: `%TEMP%\risu-b715\mt\plan.md` (revision 2). Gate 1: round 1 [REJECT] (AP-5 in `apply.svelte.test.ts` loops `SCREEN_AREAS` over bundled packs and had no planned edit), round 2 [APPROVE]. Gate 2: [EDITORIAL] only.

## Tests

- New: `managerParts`, `managerCriticalClosure`, `apply.manager.svelte`, `surfaceGate.managerArea.svelte`, `ManagerScreen.themeSurface.svelte`. Edited: darkBase, packEffects, selectorAttributes, colourAreas, intake, apply.svelte (AP-5 filtered by `row.areas`), overlayVocabulary, scopeRules, shapeMode, judgeHandler, surfaceGate.manager, activePack.packSafe, themePackInstallFlow.
- svelte-check 0 errors. Vitest over themePack, Manager, Setting/Pages/Display and lang: 145 files, 6310 passed. Mutants killed: scope guard term, mask ignoring `settingsOpen`, reset missing manager, `isAreaPart` arm, allowedTokenNames early return, shapeTokenNames arm, `verdictsOf`, APPLIED_AREAS member, reach moved to safe, declareSurface removed, colour-spec flag, manager arm missing, `isManagerPart` accepting `home-`.
- Reproducers were not run against the pre-registration base; each is tied to a killed mutant that removes the same registration line.

## For the next stages

- **M2 and M3 must extend `MANAGER_PART_NAMES` (`areaParts.ts`) and `MANAGER_REACH` (`registries/manager.ts`) for every part they add**, or `managerParts.test.ts` fails by design. They also keep any new manager markup under the `manager-` prefix.
- A manager-only pack is always in shape mode (colours need the chat sheet's default scheme); the install flow says its colours are held. Colour roles are a later ticket (MC-13490).
- D4 (PC): `manager.css` paints only while the manager is shown; Safe start turns it off. Not run on a device in this PR; the gate and safe-start behaviour are covered by tests.
