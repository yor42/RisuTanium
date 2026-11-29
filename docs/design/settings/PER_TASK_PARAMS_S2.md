STATUS: PLAN READY, OPEN PRODUCT QUESTIONS

# #929 S2 plan delta: classic per-task parameter rows

## Summary
- Base: worktree 929-s2 at merged main `cce32271b` (S1a + S1b in). Delta to PER_TASK_PARAMS_PLAN.md rev 2, stage S2.
- The classic checkbox goes (MC-5092). Four rows, each "Same as main" / "Own" through `setTaskMode` with a copy into an empty block (N6, MC-5095). A task's editor shows only while Own; `overrides` and other container keys show while any task is Own (the derived flag), as today.
- `setTaskMode` at `cce32271b` has no copy option (`taskParameterModes.ts:71-73`); S2 adds it (plan step 3 named it, S1a deferred it).
- N7 shows whenever by-model is on, also before any Own: the first Own arms by-model for every request, main model included, and a missing entry throws.
- Open: N7 wording, EasyPanel "run" copy, review route. Merge gated by #954 (MC-5097).

## 1. Exact UI (SeparateParametersSection.svelte)
Inside the existing outer `Accordion name={language.seperateParameters}`:
1. Four rows in `TASK_KEYS` order. Row: `<div role="group" aria-label={label}>`, label from the existing `paramLabels` map, and a `SegmentedControl` (size sm) with `same` -> `language.taskParamModes.sameAsMain`, `own` -> `language.taskParamModes.own`. Function binding: get `effectiveTaskModes(DBState.db)[task]`, set `setTaskMode(DBState.db, task, v, { copyIntoEmpty: 'working' })`. No other write path.
2. Under a row, only while that task reads `own` and its block is a plain object: its `Accordion` + `AllSeperateParameters bind:value={DBState.db.seperateParameters[task]} paramKey={task}` (as today). A missing block (hand-made, census U4) shows no editor instead of binding `undefined`.
3. After the rows, only while `DBState.db.seperateParametersEnabled` (= any Own, I1): every other container key except `TASK_MODES_KEY` and the task keys, raw-labelled as today (`overrides`; semantics unchanged, MC-5093).
4. N7 note: text (`text-textcolor2 text-sm`) after the rows, before item 3, while `DBState.db.seperateParametersByModel` is truthy, whatever the modes. The by-model switch stays in EasyPanel Settings; S2 neither shows nor writes it (I7).
5. The `seperateParametersEnabled` `CheckInput` is removed. No theme-pack `data-part` names are added (no registry names the section).

Reused keys: `seperateParameters`, `longTermMemory`, `emotionImage`, `translator`, `others`. New en keys (nested, near `seperateParameters`): `taskParamModes: { sameAsMain: 'Same as main', own: 'Own', byModelNote: <N7> }`. `seperateParametersEnabled` becomes unused and is kept (upstream-shared key; deleting churns 8 locales).

## 2. Behaviour table
Each write is one synchronous step: block copy (if any), a new `taskModes` with all four values from the effective view, flag = any Own (`store`, `taskParameterModes.ts:60-65`).

| Action / state | Stored writes | Shown afterwards |
|---|---|---|
| Legacy flag on, no key (cells 9-16) | none on render (I5) | all Own, four editors, `overrides` |
| Legacy flag off (cells 1-8) | none | all Same, no editors |
| Same -> Own, block empty (missing, non-object or `{}`) | `container[task] = mainValuesAsBlock(db, 'working')` (new object), modes, flag true | editor with the main values |
| Same -> Own, block non-empty | modes, flag true; block kept (N6) | editor with the kept block |
| Own -> Same, others still Own | modes; block kept, dormant | editor hidden |
| Own -> Same, last Own | modes all same, flag false; blocks kept | no editors, `overrides` hidden; requests all main |
| Own -> Same -> Own | the block from the first Own (copy or edits) is non-empty: kept and used again, no re-copy; only a copy that came out `{}` (all main values absent) is copied again | editor with the earlier block |
| Unreadable mode (`'auto'`) | first row write replaces all four (A2) | effective view |

Requests (S1a resolution, `shared.ts:191-225`, unchanged): by-model off: Own -> block, Same -> main, sub-model follows `otherAx`. By-model on and any Own: main model and every task read `overrides[modelId]`, throwing `errors.separateParamsMissing` if missing (`:198-213`); sub-model needs the entry, then follows `otherAx`. By-model on, all Same: flag off, by-model inert.

EasyPanel (unchanged in S2): "run" calls `setAllTaskModes(db, 'own')` only when no task is Own (`EasyPanel.svelte:71-75`), no copy (O2); its requirement reads the flag, so any Own satisfies it. The Parameters tab edits all four blocks whatever the mode; an edit to a Same block is dormant and a later Own keeps it (N6). Its by-model checkbox (`:159`) writes only the switch; the classic note follows reactively.

Export: a mix can now exist. `.bin`: S1b translation and warning. Preset files: translated, no warning until #954.

## 3. Files
- `src/ts/storage/taskParameterModes.ts`: `setTaskMode(record, task, mode, options?: { copyIntoEmpty?: TaskCopySource })`, record `TaskModeRecord & MainValueFields`. Copies only for `own` with the option and an empty block, in the same step. `setAllTaskModes` unchanged.
- `src/lib/Setting/Pages/SeparateParametersSection.svelte`.
- `src/lang/en.ts` + `cn, de, es, ja, ko, vi, zh-Hant` (translator).
- Tests: `SeparateParametersSection.taskModes.svelte.test.ts` (amended), the helper's existing unit file (S1a T-U1).
- Unchanged: `shared.ts`, `EasyPanel.svelte`, `backuplocal.ts`, preset export, `database.svelte.ts`.

## 4. Tests and mutants
Pre-fix base `cce32271b`; all DESIGNED, NOT DEMONSTRATED. Real section, Accordion and SegmentedControl in jsdom; `AllSeperateParameters` stubbed to a marker recording `paramKey`; DBState mocked as today. Fork data made by `setTaskMode`/`setAllTaskModes`; legacy cells as a bare flag + five blocks, as upstream writes them (`upstreamPresetMirror.ts`, MC-329).

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| S2-R1 | mix (memory Own, rest Same): only memory editor and `overrides` render | regression reproducer | base renders emotion, translate, others editors that requests ignore | mix via `setTaskMode` |
| S2-N1 | four rows, labels, effective value; legacy on reads all Own, off all Same | new-behaviour | base has no row control | legacy, mix |
| S2-N2 | Same -> Own on empty block: block = `mainValuesAsBlock(db,'working')`, other blocks same references, flag true | new-behaviour | no Own control | main values incl. `thinkingTokens: null`, `top_p` absent |
| S2-N3 | Same -> Own keeps a non-empty block (N6) | new-behaviour | no Own control | `{temperature: 1}` |
| S2-N4 | Own -> Same (last) -> Own: flag false then true, block kept, `overrides` hidden while all Same | new-behaviour | no control | as N3 |
| S2-N5 | N7: by-model on + all Same shows; on + some Own shows; off hides | new-behaviour | no note | three dbs |
| S2-G1 | no `taskModes` editor; unknown key and `overrides` render while any Own (T-R10 amended) | compatibility guard, passes before and after | n/a | key present |
| S2-G2 | legacy cells 9 and 13: all four editors as on base | compatibility guard, passes before and after | n/a | bare flag |
| S2-U1 | helper: empty = missing / non-object / `{}`; non-empty kept; `same` and no-option never copy; new object; working keeps absent `top_p` absent; flag derived; unreadable replaced | unit of new code | n/a | pure |
| S2-L | localeParity | existing guard | n/a | `src/lang/localeParity.test.ts` |

Retired: the T-R13 checkbox reproducer and guard (checkbox gone); `setAllTaskModes` stays covered by T-U1 and `EasyPanel.taskModes.svelte.test.ts`.

Mutants: M21 copy into a non-empty block -> S2-N3, S2-U1. M23 row omits `copyIntoEmpty` -> S2-N2. M24 Same task's editor rendered -> S2-R1. M25 other keys regardless of flag -> S2-N4. M26 row writes `taskModes` directly -> S2-N2/N4 flag asserts. M27 N7 only while flag on -> S2-N5 all-Same. M28 N7 regardless of by-model -> S2-N5 off. M29 copy source `'slot'` -> S2-U1, S2-N2 (`top_p` becomes 1). M30 `same` copies -> S2-U1. M31 copy to every task -> S2-N2. M32 row reads the raw key -> S2-N1 legacy on.

## 5. N7 wording for maintainer review (English)
`byModelNote` (revision 2, after Gate 1 r1): "Separate Parameters by Model is on. While any task below is set to Own, the main model, Memory, Emotion and Translate use the parameters saved for the model they run on, whichever mode they are set to; Others uses them only while it is set to Own. A request fails if its model has no parameters saved. Setting the first task to Own turns this on."

Gate 1 r1 F1 fix: Others follows its own mode but still needs the entry (`shared.ts` sub-model branch), so the text separates it. Changes from the plan draft: uses the switch's UI label; names the main model (`shared.ts:198-205`); states the failure (census U1, advisor point); covers the state before any Own. Translators reuse their locale's `seperateParametersByModel` label.

## 6. Locale plan
Translator writes the three keys in the 7 locales after the maintainer settles N7, same PR (MC-058), preserving maintainer edits and line endings; Korean terms per the maintainer's glossary. `localeParity.test.ts` passes in the PR. No interpolation.

## 7. Dependency on #954 and risks
- #954 (OPEN) adds the preset-file confirm; MC-5097: S2 ships only after it or a lane A release. Build and gate in parallel, merge after. Both edit the 8 locale files (different keys): serialize translator dispatches or expect a rebase. Before that merge a mix in a preset file would replace Same blocks unwarned.
- With by-model on, the first Own makes main requests read `overrides[modelId]` and throw if missing; N7 discloses it (O3).
- No "all off" control: up to four taps; no data loss.
- `SegmentedControl` has no `aria-pressed`; the group label gives context.
- EasyPanel Parameters tab shows no mode and edits dormant blocks: follow-up candidate.

## Premises
REOPENED: `setTaskMode` lacks the copy (`taskParameterModes.ts:71-73`); `mainValuesAsBlock` sources (`:126-149`); resolution incl. by-model main path (`shared.ts:191-225`); section (`SeparateParametersSection.svelte:17-25`); EasyPanel run, checkbox, tab (`EasyPanel.svelte:23-29, 71-85, 119-160`); by-model shown only in EasyPanel (grep `seperateParametersByModel` in `*.svelte`: 2 hits, COMPLETE for that query); `language.seperateParametersEnabled` used only by the checkbox (1 hit); en keys (`en.ts:988, 3797-3798, 4581`); #954 OPEN (gh issue view); `SegmentedControl` (`:9-21, 61-63`); no theme registry names the section (grep `src/ts/themePack`). INHERITED FROM PLAN rev 2: read rule, I1-I7, N1-N6, census U1/U4.

## Open items
- O1 (maintainer): N7 wording. Recommended: accept as written.
- O2 (product): should EasyPanel "run" also copy into empty blocks? Recommended: no change in S2 (rev 2 step 3 gave `setAllTaskModes` no copy; run is outside S2; cells 9-10 behaviour kept). Alternative: copy for N6 consistency.
- O3 (product): confirm before the first Own when by-model is on and the current model lacks an entry? Recommended: no; N7 discloses.
- O4 (orchestrator): rev 2 routes S2 to native Sonnet Gate 2; the helper now writes persisted blocks on a user action (no format change). Decide whether opus-reviewer applies.
- Artifacts: this file only.

## Revision 2 (Gate 1 r1 REJECT, F1-F4)
- F1: N7 wording corrected (section 5).
- F2: `setTaskMode` creates the container via `containerOf` before writing the block copy; the copy fires on any `own` set with the option and an empty block (a repeat Own set is harmless); the Same->Own table row is the usual case. S2-U1 adds: missing container + copy.
- F3: new mutants M22 editor rendered for a missing/non-object block (U4) -> S2-N1 variant; M33 copy writes a shared reference -> S2-U1; M34 unreadable mode kept on write (A2) -> S2-U1; M35 copy written before the container exists -> S2-U1 container-less case.
- F4: S2-N5 needs a reactive DBState mock so the note updates; wording is not pinned by the test (assert on the key).
