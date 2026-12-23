# Stage handoff: E6 (#2645), Iris v2 wider writes, part 1 of 2 (E6-1: settings and persona cards)

## Completed
- PR from `claude/irise6-1` off origin/main df95629ab, merged with origin/main after UI-2 (#2648, PR #2774) as 47a796882. `Refs #2645` (part 2 closes it), `Refs #2375, refs #2377`. Tier 2, critical contracts: security boundary, persisted card format, dirty-tracking dependencies.
- Plan: `Agents/stages/2645/PLAN.md` (revision 4; one Gate 1 for both parts). Gate 1 (opus-reviewer): r1 [REJECT] (F1 Low Level Access line placed in E6-2, F2 MCP modules togglable through settings cards, F3 persona read kind undefined, F4 module open rule underspecified, F5 preset restore-gate test contradiction); r2 [REJECT] (MCP refusal missed namespace matches); r3 [REJECT] (MCP refusal missed the module list's dedup by id); senior-advisor escalation (`gate/adv-1.md`: single-row rule plus an exhaustive oracle test); r4 [EDITORIAL]. Reports in `Agents/stages/2645/gate/`.
- Gate 2 (opus-reviewer): r1 [REJECT] (F1 the settings tool advertised an empty-string `theme` enum value, likely refused by Gemini/Vertex function declarations; four editorials), r2 [APPROVE]. Merge with UI-2: independent re-check `gate/mrg1.md` [APPROVE].
- Rulings (`Agents/mc/irise6.md`, maintainer answers via AskUserQuestion 2026-12-23): MC-15540 product ruling (a module card is "open" when the module is attached to the selected character; E6-2); MC-15541 product ruling (persona reads); MC-15542 scope cut (no Undo for settings and persona cards; UI-2 #2648 follow-up); MC-15543 product ruling (Low Level Access fact line). MC IDs 15544..15549 remain free for part 2.

## Architectural decisions
- Owned-card engine (`irisOwnedKind.ts`, `irisOwnedTools.ts`, `irisOwnedApply.ts`): new tools `iris-propose-settings-edit` and `iris-propose-persona-edit`, `free` capability rows, no data-write tool (I2); advertised only on interactive Hybrid app-data runs with propose (I3). The reader dispatches owned tools before the character branch; parse refusal reads `unusable`, snapshot or `fp` mismatch reads `changed`.
- Settings written-key allow-list (temperature, max tokens, theme, line height, global modules; MC-13891 Q4) is its own constant, separate from the read list, and is re-checked inside the synchronous apply block. Theme values are named in the tool description (no enum) and checked at parse.
- Global module toggle: allowed only when exactly one module row matches the id by every runtime matching path (id or namespace, before dedup) and that row has no `mcp`; one generic refusal text, so a refusal does not reveal MCP state. Pinned by a bounded exhaustive oracle against the real `moduleListOf` (`irisModuleToggleOracle.test.ts`). Untouched: `moduleRefs.ts`, `moduleRefList.ts`, `modules.ts`.
- Persona reads: `app_list`/`app_read` gain a persona kind (name, description, note; no icon, no persona module sets), selected persona read from the mirror; persona apply goes through the existing persona list writer and survives `saveUserPersona`.
- No new root key; new card items read as `unknown` (read-only, carried unchanged) in older builds (I5). Proposed text is shown escaped only (I10).

## Changed files
Engine: `src/ts/iris/` (irisCardApply, irisCardFacts, irisCardLive, irisCardSink, irisProposalSink, new irisOwnedKind, irisOwnedTools, irisOwnedApply, irisSettingsProposal, irisPersonaProposal), `process/mcp/` (irisclient, toolCapability, appdata/appDataClient, appDataAdmit, appDataResolve, appDataText), `process/utility/conversations/` (irisCards, irisCardNote). UI: `lib/Utility/IrisTurnCards.svelte`, new `IrisOwnedCard.svelte`. Locales: all 8 (7 new keys, `assistantReadsAppDataHelp` reworded). Tests: new irisModuleToggleOracle, irisOwnedSettings, irisOwnedPersona, appDataPersona, IrisOwnedCard; extended card, compat, capability and advertisedForAppData rows.

## Test results
- Mutants (scratch copies only): 36 of 37 killed; M06 survives as equivalent (zero matching rows already refuse). Gate 2 r2 advisory NB1: apply-block `scalarAllowed` re-check mutant survives because Apply always rebuilds through parse (equivalent in reachable state); a direct-call test is optional.
- Merged tree: `pnpm check` 0 errors (9 existing warnings); vitest over src/lang, src/ts/iris, src/ts/process/mcp, src/ts/process/utility, src/lib/Utility, src/ts/themePack: 18869 passed, 2 failed (UtilityScreen autoRead/readAloud speech timing under load), both pass alone 64/64. Source-walk tests (memoryBoundary T-B11, scriptMeasure A12) and irisScriptGraph T25 can time out under parallel load and pass alone.
- The worktree has its own offline frozen-lockfile install (svelte 5.61.1); the main checkout's node_modules is still on 5.57.3.

## Unresolved / known limitations
- No Undo for settings and persona cards (MC-15542, scope cut; UI-2 #2648 follow-up).
- Optional Gate 2 improvements N2..N5 (`gate/g2a-r1.md`) and NB1 not taken.

## Next stage (E6-2: module and preset cards)
- Branch `claude/irise6-2` off origin/main after this PR merges (it builds on the owned-card engine). Same Gate 1 plan (`PLAN.md`, E6-2 sections); no new Gate 1. Own Gate 2 by opus-reviewer; `Closes #2645`.
- Modules: info, lorebook, regex, background embedding; never `lowLevelAccess` or `mcp`; attached modules only (MC-14362); apply when attached to the selected character (MC-15540); background embedding added to `needsReview` (explicit tick, full escaped text). Namespace/id edits must keep the MCP single-row rule.
- Presets: MC-14361 non-secret set through the `ownerTargets.ts` session adapter, no open rule; never keys, endpoints, model, plugin or proxy paths.
- Locale keys per PLAN.md; translator for the 7 locales; run the full suites listed above plus `pnpm check` before reporting.

# Part 2 of 2 (E6-2: module and preset cards)

## Completed
- PR from `claude/irise6-2` off origin/main 8a5782d6f (after E6-1, PR #2775), merged with origin/main twice (f4871b072, then 8a38cadfb with S4a #2783; no overlapping files). `Closes #2645`, `Refs #2375, refs #2377`. Same Gate 1 plan (`PLAN.md` revision 4).
- Gate 2 (opus-reviewer): r1 [REJECT] (F1 five owned module/preset tool descriptions lost their shared interpolated text; F2 the prompt template card showed raw identifiers such as `type`, `role`, `depth` as labels; editorials E1-E5), r2 [APPROVE]. Reports `gate/g2b-r1.md`, `gate/g2b-r2.md`.
- Ruling MC-15544 (product ruling, maintainer answer 2026-12-23): preset cards include the prompt template and the regex list in this PR. MC IDs 15545..15549 unused.

## Architectural decisions
- Module cards (`irisModuleProposal.ts`): info, lorebook, regex and background embedding of an attached module (MC-14362); never `lowLevelAccess`, `mcp`, id or namespace, so the E6-1 single-row toggle rule still holds. Apply requires the module to be attached to the selected character (MC-15540), re-checked in the apply block; the owner is bound through `openModuleForm.svelte.ts` only for that synchronous block. A stub module shows a Load chip. Background embedding is in `needsReview`: explicit tick, full escaped text (I10).
- Preset cards (`irisPresetProposal.ts`): `IRIS_PRESET_FIELDS` literal (the 14 non-secret info keys, MC-14361), the prompt template tool `iris-propose-preset-template-edit` (1 to 10 changes, one Studio History step) and the preset regex list; never keys, endpoints, model, provider, plugin, proxy, sub-model, `customProxy*` or `openrouter*` paths; resolve through the preset session adapter (`ownerTargets.ts`, unchanged), owner `presetOwnerKey`; no open rule.
- Template rows are labelled with existing language keys (Type, special type, Role, default prompt, Depth); no new en.ts keys beyond the five module/preset card keys.

## Test results
- Mutants (scratch only): first pass 19 of 20 killed, template pass 16 of 17; survivors equivalent (G01: the adapter already refuses a gated preset in the same block).
- Remediation tests red before green: owned tool text (`irisOwnedToolText.test.ts`), no bare identifier titles (`irisOwnedPreset.svelte.test.ts`).
- Merged tree: `pnpm check` 0 errors; vitest over src/lang, src/ts/iris, src/ts/process/mcp, src/ts/process/utility, src/lib/Utility, src/ts/studio, src/ts/themePack green except load timeouts that pass alone (presetOpenrouter R-b6 is the known flake #2761).

## Unresolved / known limitations
- Skipped optional test rows (non-safety per Gate 2): end-to-end MCP attach-by-namespace for module cards, hide-Open-chip component test, chip click to Studio load, R-T1 key comparison, forged G10/G13/G14 tests, full `.bin` exporter round trip (block codec round trip is tested).
- No Undo for settings and persona cards (MC-15542, scope cut; UI-2 #2648 follow-up).

## Next stage
- None for #2645: this PR closes it. Iris v2 follow-ups stay under #2375 / #2377 (design section 16).
