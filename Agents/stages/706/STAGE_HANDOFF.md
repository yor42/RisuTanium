# #706 stage handoff: stage d done, stage e next

Completed: stage d (branch claude/706-stage-d, `Refs #706` only; the PR number is on the PR). Base origin/main 6de988559 (contains stage c #1075 and #1067's savedPresetFor fix #1079). Decisions: MC-5880..MC-5885 in Agents/mc/706-stage-d.md (stage c: MC-5660..5663). Next: stage e (custom flags, PRESET_PROVIDER_SPEC 3.5, section 7 row e, `'numberList'` history value kind, Gate 2 opus-reviewer for the shared history value type); start only after the maintainer is asked (MC-3621, MC-3622). Stage f follows (own spec, closes #706).

## What stage d built
- 24 new session paths (20 number, 2 text, 2 bool): 15 `NAISettings.*` leaves (db `NAIsettings`), 7 `ainconfig.*` leaves, `NAIadventure`, `NAIappendName`. presetFields count 131 -> 155; presetPaths.test-helpers has PRESET_706D_PATHS (+ number/text/bool lists).
- Data module `src/ts/setting/novelBlocks.ts` (NAI_ROWS, AIN_ROWS, NAI_FLAG_ROWS, predicates `showsNaiParams`, `showsAinParams`, `showsNaiFlags(mainIsNovelAI, subIsNovelAI)`, compile-time closure). Classic BotSettings renders from it; goldens G-d1/G-d2 (BotSettings.novelParams guard, NOVEL_MATRIX/NOVEL_GOLDEN in providerMatrix.test-helpers) were recorded on the unmodified base and pass unchanged.
- Adapter: `PRESET_EFFECTIVE_CONTAINERS = ['ooba','NAISettings','ainconfig']`, classified by `spec.slot` (readBoxOf, containerBlocked, assignOp) so the slot/db name difference cannot make an active write a silent no-op. Three read-default leaves use `absent:{default}`; text rows `{default:''}`; flags `notSet`. `assignOp` keyless branch restores a foreign flag (MC-5883).
- Form: NovelAI and NovelList sections, flags after reverse proxy; presetProvider view gains naiFlagRows, naiParamRows, naiInherited, ainParamRows, ainInherited. 22 new en.ts keys in all 7 locales; `studioPresetProviderClassic` reworded again (custom flags and separate parameters remain).
- History core: only fieldRegistry.ts changed (24 rows). historyModel, ownerHistory, studioSetters etc. untouched.
- Spec text corrected: `setPreset` clones `NAISettings`; no producer aliases it.

## Lessons for stage e (custom flags)
- Reuse: registry rows `{holders:[], absent, editWhenAbsent, keepForeign}`, FIELD_PRESENTATION, sessionKinds setPaths, pin lists as for c and d (presetPaths.test-helpers PRESET_706E_PATHS, fieldRegistry.frozen FROZEN_FIELD_FACTS + F-g foreign list, fieldRegistry.test EXPECTED + order, historyModel.w0a, historySetPaths, presetFields.svelte.test count (now 155), numberKind loops, provider P-aC, presetOoba.closure window).
- `numberList` is a new history value kind: touches the history core (historyModel value types, setPaths equality, studioSetters build, ownerHistory), so this build must hold the history-core slot. Element validation is the adapter's (every element finite); equality element-wise; `customFlags` is cloned by setPreset (spec 4.2), `enableCustomFlags` is derived (MC-5092).
- Do not import a model-list value (modellist.ts) from a module that presetFields imports: `fieldRegistry.probe` mocks globalApi and fails at import. Import enums from `model/types`; where a test file mocks `model/types` without `LLMProvider`, pass booleans from the caller (stage d `showsNaiFlags`).
- Repo-wide scan tests to run before pushing: themePack/areaParts.test.ts, StudioPresetAdvancedForm.provider.svelte.test.ts P-a6 (no API-type value outside storage/copy/key-list code), localeParity, fieldRegistry T-L1, anything readFileSync-scanning src.
- Dispatch hygiene: the session's cwd must be inside its own worktree or subagent writes are denied as ungranted; junction node_modules to the main checkout before dispatching; `allowedWrites` are exact relative paths; use Write/Edit for repo files (a shell write bypasses the guard). Scratch mutants: robocopy the worktree (excluding .git, node_modules, .claude) to a TEMP folder, junction node_modules, apply each mutant by exact string and restore.
- StudioPresetAdvancedForm tests mount the real form; `studioLanguageMock` in studioFixtures.test-helpers needs every settingsPage key a new section reads.

## Test results
Recorded in the PR body (Gate 1: round 1 EDITORIAL, native Sonnet adversarial reviewer; Gate 2: opus-reviewer verdict and counts).

## Unresolved
- Device rows (Note 9: NovelAI and NovelList blocks edit, flags, switch round trip, classic pages unchanged) are in the PR body; lane A schedules the run.
- Leftover MC-5885 (nai.ts absent starter/seperator) is for lane A to ticket.
- Classic Settings link row `studioPresetProviderClassic` still lists custom flags and separate parameters; stage e rewords it again (custom flags leave the list), stage f removes the link.
