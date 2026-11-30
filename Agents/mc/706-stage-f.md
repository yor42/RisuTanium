### MC-6010 — #706 stage f: rows no request reads are shown with the "not used" note, 2026-11-30

- Tag: maintainer decision (AskUserQuestion, ticket session). Related: `#706`, `MC-4033`, `MC-4721`, `PRESET_SEPARATE_PARAMS_SPEC.md` section 2 and 9.

The top-level rows of the `overrides` block (requests read only the per-model map `overrides[<model>]`) and the four thinking selects of each task block (`thinking_type`, `adaptive_thinking_effort`, `deepseek_thinking_type`, `deepseek_reasoning_effort`; no request reads them, premise P-S1 confirmed on f0f4f4eff) are shown and editable in Studio with the existing `studioPresetNotUsed` note. Not chosen: no note (classic parity); omitting the rows (contradicts MC-4721).

### MC-6011 — #706 stage f: separate-parameter history entries name their task, 2026-11-30

- Tag: maintainer decision (AskUserQuestion, ticket session). Related: `#706`.

The separate-parameter value rows repeat the same parameters for each of the four tasks and `overrides`. Their Studio history labels name the task as well as the parameter (for example "Temperature (Long-term memory)"), composed from existing label keys. Not chosen: the parameter name only, which stage c used for Ooba rows and which leaves the entries indistinguishable here.

### MC-6012 — #706 stage f: per-task parameter import accepts `null`, 2026-11-30

- Tag: maintainer decision (AskUserQuestion, ticket session); amends `PRESET_SEPARATE_PARAMS_SPEC.md` section 3.7 import validation. Related: `#706`, `MC-4042`, `MC-5095`, `MC-5251` (Q4).

Failure: setting a task to own copies the main values verbatim (`mainValuesAsBlock`), and both copy sources commonly hold `null` (`thinkingTokens`), so an ordinary exported block holds `"thinking_tokens": null`, which the spec's "every key of the right type" rule would refuse on re-import. Correction: `null` is accepted on the eleven request-parameter keys of `BLOCK_PARAMETERS` and stored exactly as `null` (a foreign reading on its row); the clamps leave `null` untouched. A key outside `SeparateParameters` (including `taskModes`) and every other wrong type still refuse the file whole (MC-4042 stands). Not chosen: refusing `null`, which would refuse Studio's and classic's own exports of copied blocks.

### MC-6013 — #706 stage f: the `overrides` block is named by the raw word, 2026-11-30

- Tag: maintainer decision (AskUserQuestion, ticket session). Related: `#706`, `MC-6011`.

No language key names the `overrides` purpose. Its history qualifier and its Studio section heading use the raw word `overrides`, as classic's heading does (for example "Temperature (overrides)"). No new key. Not chosen: a new translated key in 8 locales.

### MC-6014 — #706 stage f: build, gate disposition and leftovers, 2026-12-01

- Tag: records. Related: `#706`, `MC-5250`..`MC-5254`, `MC-6010`..`MC-6013`, `MC-5982`.

Stage f builds `PRESET_SEPARATE_PARAMS_SPEC.md` (now revision 7): four per-task mode rows on one session-only pair path `presetSepParamsModes`, 75 separate-parameter value rows (`keepForeign`), a session multi-op history entry, the mode-step replay and revert rules with `modeSkipped` and `studioHistoryRevertModeSkipped`, per-task JSON import and export, the `separateParameters` lock row, and a shared data module (`src/ts/setting/separateParamBlocks.ts`) that classic's editors now render from. The last classic link of the Studio preset form is removed; `studioPresetProviderClassic` is replaced by `studioPresetProviderSettings` (the Settings sentence, each locale's existing wording kept). No persisted format change: preset history stays memory-only and the new rows are `holders: []`; Studio writes the stored shape classic writes. Gate 1: round 1 `[REJECT]` (import unknown keys and `null`, an unkilled mutant), round 2 `[EDITORIAL]`. Gate 2 (opus-reviewer): `[EDITORIAL]`, three findings (spec wording, a reactive NaN test, a trailing newline) fixed in this PR. Known limits: on Svelte `$state` records JSON key order does not follow assignment order, so the spec's key-order statements are proven on plain copies only; equality is raw (MC-5251 Q1 cost). Leftovers: the four custom flags without buttons (MC-5982) stay a candidate follow-up, not built. The two new Korean strings were confirmed by the maintainer.
