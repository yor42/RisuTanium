# STAGE_HANDOFF: #2286 Manager M1 (surface, presets, New Chat only picks)

Date 2026-12-18. Branch `claude/m1`, base origin/main 3628f88cf, merged with origin/main (B1b #2283) before the PR. Refs #2274; closes #2286 only.

## Completed
- Manager full-screen cover surface (`src/lib/Manager/`, `src/ts/manager/`) with presets list and editor, duplicate, delete confirm naming assistants, Start chat gating (Hybrid disabled with a reason without a persona), one pane at a time below 720 px, Back bridge and Escape branch, hidden where `utilityVisible` is false.
- New Chat and Home only pick: inline `TaskPresetEditor` and its tests removed; edit landings open the manager. "Manage" entries on Home, the drawer and the Utility screen.
- Locale keys `language.utility.manager` in en and all 7 locales.

## Decisions
- Gate 1 = the merged #2274 plan (named files unchanged since its base except `UtilityScreen.svelte`, 2 lines, and locales; MC-13430). No theme area (MT adds it; MC-13431). Entries MC-13430..13432 in `Agents/mc/m1.md`.
- Cover-reader classification and key list: `M1_NOTES.md`.

## Gates
Gate 2 round 1 [REJECT] (hidden manager read width 0, leaked a Back handler above Settings'); fixed in `2bfaf8a81` with a test that fails without it; round 2 fresh reviewer [APPROVE]. `svelte-check` 0 errors; targeted vitest green (223 files / 7502 tests after the main merge); 15 mutants killed by the coder.

## Unresolved / for later
- Plan's "Escape as window bubble listener" mutant not run (defaultPrevented and alert mutants stand in). T1.2 and T1.3 not run on the base. T1.15 is tested through `ManagerCover`, not `App`.
- PC rows D1-D3 and D8 not run (device/PC rows need the maintainer's host); D2 persistence is covered by the existing store writers only.
- `utility.editPresets` / `utility.doneEditing` keys have no call site; prune later. Copy name is English "(Copy)".
- Low-confidence translations: es `startNeedsPersona`, `deleteUsedBy`; ja `startPresetGone`.
- Next: MT and M3 after this merges; M2 after M1 (B1b already merged).
