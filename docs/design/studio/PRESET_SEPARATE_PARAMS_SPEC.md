# Studio preset separate parameters (#706, stage f)

Status: **spec, revision 6** (2026-11-29). Ticket yor42/RisuTanium#706, stage f, which is also #929 S3 (MC-5096). Spec only (MC-3902): no application code. This file **extends** [PRESET_PROVIDER_SPEC.md](PRESET_PROVIDER_SPEC.md) (stages a to e and the rules every block shares) and [PRESET_ADVANCED_SPEC.md](PRESET_ADVANCED_SPEC.md) (S4); it does not repeat them. In particular the **one rule** (a shared data module is the only source of row set, order, control kind, options, ranges, predicate and off encoding), the predicate context, the no-editor rule, the per-control-kind off encoding (D3, MC-4729), the nested-container adapter rule (stage c) and the extraction-guard and closure tests are the provider spec's sections 2, 4.2, 5 and 7. Revision 2 replaced the `presetSepParamsEnabled` row by the four per-task mode rows of #929 ([PER_TASK_PARAMS_PLAN.md](../settings/PER_TASK_PARAMS_PLAN.md); mechanism merged in S1a, S1b and S2); revisions 3 and 4 answered Gate 1 rounds 1 and 2. **Revision 5** follows the senior-advisor's direction after Gate 1 round 3 (F5, E16; third substantive reject): the two history paths for modes and flag, the bound group, the restore unit and the partner op are replaced by **one session-only pair path** whose adapter reading is always foreign, plus **one shape-defined mode-step rule**. **Revision 6** folds Gate 1 round 4's editorial findings E17 to E24 (wording and fixtures only; no mechanism change). Decisions: MC-5090 to MC-5096, MC-5190, MC-4721 and MC-4043 as amended by MC-5092 (section 8), MC-4729, MC-4811 and MC-4812 (locks; MC-4920 records the lock rows and notes), MC-4030, MC-3972, MC-3979, MC-4042.

Evidence is source-read on `4b5a2fa8c` (worktree `706-specf`, clean, 2026-11-29). Rows marked (r1) are revision 1's, source-read on `4af04dca0` and not re-read since; (r4) rows were re-read for revision 4; (r5) rows were read or executed for revision 5. `file:line` anchors must be re-read at Gate 1.

## 0. Scope

In scope: the preset's four task modes `seperateParameters.taskModes` (`memory`, `emotion`, `translate`, `otherAx`, each `same` or `own`), the four blocks and `overrides` of the same container, every preset (active or not, MC-3972), with the rows and conditions classic's per-task section shows, plus per-purpose JSON import and export (new in Studio). `seperateParametersEnabled` is **derived** (MC-5092): never a row, read-only in Studio, written only by the mode step (section 3) in the same assignment as the modes. `overrides` rows are classic parity only (section 2). Out of scope: the lock flag `disableSeperateParameterChangeOnPresetChange` (the `separateParameters` lock group, section 3), the global `seperateParametersByModel` (a note only, MC-5093), the per-model map `overrides[<model>]` (`EasyPanel`'s editor), connection fields (MC-3976), and the `.bin` and preset-file translation of the modes (merged in #929 S1b with the MC-5190 confirm; Studio writes the stored shape and nothing else).

## 1. Today (source-read)

| Fact | Anchor (`src/`, `4b5a2fa8c`) |
|---|---|
| Classic's section (#929 S2) shows per task a two-option control ("Same as main" / "Own") whose value is `effectiveTaskModes(db)` and whose change calls `setTaskMode(db, task, mode, { copyIntoEmpty: 'working' })`; the task's editor only while it reads `own` and its block is a plain object; the by-model note while `seperateParametersByModel` is on; every other container key except `taskModes` and the four tasks (in practice `overrides`) only while the flag is on, raw-labelled. | `lib/Setting/Pages/SeparateParametersSection.svelte` 16-31, 35-49, 50-52, 53-59 |
| (r5) The control writes on **every** click, the current value included: `SegmentedControl` assigns `value = opt.value` with no equality test, a bound prop with a setter calls the setter on every assignment, and the compiled section passes `set value` to the binding's setter, which calls `setTaskMode`. So a click on an already-`own` task with an empty block copies, and a click on the shown mode rewrites an unnormalised `taskModes` and flag. | `lib/UI/GUI/SegmentedControl.svelte` 61-63, 93; `node_modules/svelte` 5.57.3 `src/internal/client/reactivity/props.js` 367-385; compiled output (design4 check 3) |
| (r4) Read rule: a member other than `same`/`own`, or a missing or non-object key or container, reads as the flag says; a flag that disagrees with "any own" wins (all four read as the flag). `setTaskMode` writes a new four-member `taskModes` (effective values plus the clicked one, key order `memory`, `emotion`, `translate`, `otherAx`) and the flag in one synchronous step (`store`); with `copyIntoEmpty` and `own` it first creates the container, then stores `mainValuesAsBlock(record, source)` when the block is missing, not an object or `{}`; a record without a usable container first gets the five empty members. `setAllTaskModes` writes all four and the flag. | `ts/storage/taskParameterModes.ts` 37-49, 52-65, 73-89 |
| (r4) A second in-tree mode writer: `EasyPanel` calls `setAllTaskModes(DBState.db, 'own')` (no copy). | `lib/Others/ProTools/EasyPanel.svelte` 74 |
| `mainValuesAsBlock`: the eleven request parameters verbatim in `BLOCK_PARAMETERS` order (`null` copied, absent stays absent); `slot` reads `reasonEffort` and applies `setPreset`'s fallbacks (`top_p` 1, reasoning 0, budget `null`, verbosity 1); `working` reads as it is. Both sources commonly hold `thinkingTokens: null`. | `taskParameterModes.ts` 109-112, 137-160; `ts/storage/database.svelte.ts` 2408, 2583 |
| In a block, `null` is sent as `0` for `temperature`, `frequency_penalty` and `presence_penalty` (`null / 100`) and skipped for `top_k`, `repetition_penalty`, `min_p`, `top_a`, `top_p` and `thinking_tokens`; `reasoning_effort` and `verbosity` go through their helpers; `-1000` and absent are skipped. | `ts/process/request/shared.ts` 238-243, 270-281, 298-305 |
| Every upstream-shaped writer strips or translates `taskModes` per record (`.bin` root and slots, `downloadPreset`, bundles), and preset files confirm first (MC-5190). | `ts/drive/backuplocal.ts` 274-280, 1015-1017; `database.svelte.ts` 2656; `storage/presetBundle.ts` 84; `storage/presetExportConfirm.ts` 14 |
| `setPreset` copies the flag (absent `false`) and clones the container whole (absent: the five empty objects), so `taskModes` travels inside it; with the `separateParameters` lock group on it keeps both working values. The save writes both; `savedPresetFor` keeps a locked group's slot value. Load gives an absent container the five objects and `overrides` `{}`. | `database.svelte.ts` 2561-2563, 2609-2620, 2398-2399, 2445-2457, 614-622; `storage/presetLocks.ts` 44-49 |
| A lock is a switch-time exemption, never a write refusal. Studio renders lock rows for `auxModels`, `sampling`, `reasoning` and `fallbackModels` only. | `presetLocks.ts` 3-7; `lib/Studio/StudioPresetAdvancedForm.svelte` 474-481, 742-812 |
| Preset history is memory-only (a session kind has no stored key); preset paths carry `holders: []`; older builds refuse a stored record that names an unknown path. `parseFieldValue` runs only through `parseOwnerRecord`, which takes a stored owner key and is called only by the history store. | `ts/studio/history/sessionKinds.ts` 1-5; `ownerPhase.ts` 23-25, 143-146; `fieldRegistry.ts` 22-24, 96-98; `historyModel.ts` 382-401, 690, 824, 863; `studioHistoryStore.ts` 483 |
| History values: `FieldValue` admits `{ had:'foreign', value }` (plain JSON); equality of two foreign readings is `sameJsonValue` (deep, key-order insensitive); a `keepForeign` path records any present value not of its kind as foreign and its write puts it back; a stored foreign reading of the path's own kind is malformed (parser only). A pair object is never of any registered kind (`valueMatchesKind` accepts a string, a boolean, a finite number or an array). | `history/fieldAccess.ts` 85-98; `historyModel.ts` 193-210, 382-401; `storage/store2/codec/normalize.ts` 99-110 |
| (r5) `toPlainJson` copies an object by iterating `Object.keys` of the source into a new object, so a plain copy keeps key order; it drops `undefined` members, maps a non-finite number to `null` and throws on a bigint or a cycle. | `normalize.ts` 35-93 |
| (r5) Readers of a path's registered kind (`factsOf(path).value`) outside tests: `valueMatchesKind`; `typeofKind` and `BOOLEAN_SET_PATHS` / `isBooleanSetPath` (no non-test caller); `textPathsFor` (kind `text`) and `valuePathsFor` (`bool` or `number`), the service's intent filters; `parseFieldValue` (stored records only). Focus reads every path with a focus target through the live reader and compares foreign readings with `sameJsonValue`, kind-free. Tests: F-e requires a `textList` path to be session-only; `fieldRegistry.test.ts` forbids `keepForeign` on a `biasList` row other than `biasFix`. | `fieldAccess.ts` 85-113; `historyModel.ts` 145-148, 389-400, 514-522; `studio/ownerFields.ts` 35-45; `studio/historyFocus.ts` 55-60, 76-78; `history/tests/fieldRegistry.frozen.test.ts` 201-209; `history/tests/fieldRegistry.test.ts` 85-90 |
| (r4) Registry facts: the header says a session `number` or `textList` path records its kind and "nothing else"; `keepForeign` requires `editWhenAbsent: true`. Frozen test F-g pins the exact `keepForeign` path list and that each has holders `['character']` or `['module']`. | `fieldRegistry.ts` 19-21, 28-30; `fieldRegistry.frozen.test.ts` 191-199 |
| (r5) `PRESET_FIELDS` holds exactly the preset kind's set paths (a comment and a test pin it); `PresetFieldSpec` names one property, one optional container key. The commit verdict's working keys are the `db` of every `PRESET_FIELDS` row plus `presetRegex`. | `studio/edit/presetFields.ts` 11-13, 36-56; `edit/tests/presetFields.svelte.test.ts` 54; `edit/presetCommitVerdict.ts` 19-25 |
| (r4) The preset adapter routes every read and write by id (active: `db.<prop>`, inactive: slot). Read: a keyed row in a non-object container reads absent, but a `null` container falls through to the kind check; a value not of the kind reads absent or the default. `opAssignable` refuses a blocked container, takes `had` as truthy and kind-checks it; `assignOp`'s branches test `had === true` and otherwise delete. A key write into an absent container creates it from a fresh seed; a container is never deleted; the whole batch is verified, then every op is assigned in batch order in one call. `check` returns `ok` for a gone preset (then `write` returns false, `gone`). No foreign support. | `ts/studio/edit/presetTarget.ts` 72-99, 259-312, 325-385 |
| (r4) The builtin writer's foreign pattern: classify the stored form through `toPlainJson` in a `try` (a refused value reads absent), then of the kind `had:true`, else foreign. | `studio/edit/studioSetters.ts` 163-177, 571-575 |
| Replay: an op whose live value already equals its target is `kept`, not `applied`, and counts in `skipped`; only applied ops count as real. A mixed step's obj half is planned apart and never enters `applied` or `kept`. With nothing applied the step moves with all its ops (`already`); otherwise the moved step holds only the applied ops (plus a mixed step's obj ops), and `applyReplayMove` builds it from `plan.ops`. Undo applies a step's ops in reverse order. The first-message group stops a mix of applied and kept (`pairSplit`). `holdsRowsAndText` is an existing ops-keyed whole-step rule. `commitStep` stores the ops it is given; a null coalesce key is never coalesced. | `history/historyModel.ts` 1519-1540, 1644-1647, 2079-2081, 2174-2202, 2203-2252, 2253-2272, 2300-2305, 3507-3523, 1830-1910, 3454-3479 |
| Revert: a bound step is decided per step before its ops run (`revertOutcomeOf`: applied, kept or failed; any non-value op is `failed`), a stop counts in `pairSkipped`; in the op loop an op already in place counts as a failure (`failedOther`). With nothing applied, a pair stop and no other failure refuses `pairSplit`, any other failure `precondition`. The revert stores a new step of net per-path `set`s (dropping a net-identity `set`) plus the executed obj ops. | `historyModel.ts` 1912-1923, 2558-2600, 2668-2674, 2712-2723, 2759-2787, 2866-2892 |
| Restore point: restores every tracked path whose live value differs from its recorded `before`, except changed-elsewhere paths in `keep`; a path already at `before` gets no op. Restore writes derive from op `before`/`after`, foreign readings included. | `historyModel.ts` 3014-3065, 3454-3458; design4 check 4 output |
| Revert notes: the panel shows `studioHistoryRevertPairSkipped` (names the first message) for `pairSkipped`; the service forwards `pairSkipped` on both the landed and the net-nothing result. There is no shown note for a plain `skipped` count. | `lib/Studio/StudioHistoryPanel.svelte` 181-200; `history/ownerHistory.svelte.ts` 1160-1173, 1233-1249; `lang/en.ts` 3309-3310 |
| (r5) Service intents: `text` accepts only a kind-`text` path of the owner's row, `value` only `bool` or `number`, `field` and `clear` any path of the row; the multi-op `edit` intent is refused without a character target, so no entry records a multi-op step on a session target today. Every session write runs Rule K (path in the kind's row, value kind not checked), the risky-flag gate, then `applySessionWrite`: `check` (a `precondition` answer refuses before any write), then `write` (false: `gone`). | `history/ownerHistory.svelte.ts` 1067-1112, 1308-1325, 1513-1537; `historyModel.ts` 486-511 |
| Refusal texts: `studioRefusalPrecondition` ("The value has changed since, so nothing was changed.") and `studioRefusalPairSplit` (names the first message). | `lang/en.ts` 3085-3086 |
| (r1) The purpose's effective model is `auxSlotModel(seperateModels, purpose) \|\| db.subModel`; for `overrides` it is the literal `overrides`, which `getModelInfo` resolves to the `OpenAIParameters` fallback. | `lib/Others/AllSeperateParameters.svelte` 31-37, `ts/model/modellist.ts` |
| (r1) Per-key conditions, disableable sliders and `-1000`, the two clamps, `outputImageModal` without an editor, and import/export only where `withImportExport` is passed (`EasyPanel`). | `AllSeperateParameters.svelte` (about 62-117), `ClaudeThinkingSeparateParams.svelte` (about 45-83) |
| (r1) Nothing outside the type and the classic editor reads `thinking_type`, `adaptive_thinking_effort`, `deepseek_*` or `outputImageModal`. | grep; premise P-S1 |

## 2. Rows, visibility and encodings (per the one rule)

- A **separate-parameters module** holds, per key, the row's control kind, range, step, `fixed`, options, predicate and off encoding; classic's `AllSeperateParameters` / `ClaudeThinkingSeparateParams` render from it (extraction guard). Studio's value rows `presetSepParam<Purpose><Key>` for the four purposes and `overrides` are generated from it, at `seperateParameters.<purpose>.<key>` (the provider spec's nested container), each with `keepForeign` (section 3). There is **no flag row** (MC-5092).
- **Mode rows**: one per task, a two-option segmented control labelled by the purpose (`longTermMemory`, `emotionImage`, `translator`, `others`) with options `taskParamModes.sameAsMain` and `taskParamModes.own`. Always shown. The shown value is `effectiveTaskModes` of the edited preset (active: working copy, inactive: slot) computed from the plain-record adapter read (section 3), **never** from the pair path's reading, so an unreadable or disagreeing stored value shows as the read rule resolves it. A change writes only when the chosen mode differs from the shown one (section 3, Q7).
- **Value rows of a purpose**: only while its effective mode is `own` **and** its block is a plain object (classic parity). A `same` task's block is kept and hidden (MC-5090).
- **`overrides` rows and the by-model note**: `overrides` rows only while the edited preset's flag is on; `taskParamModes.byModelNote` while `seperateParametersByModel` is on (global, read as classic; mode code never writes it, MC-5093).
- **Container adapter**: `taskModes` is a **sentinel** for every generic container path: never a purpose, never shown as a block, never a value-row path target, never imported or exported, never dropped by a value edit or an import. Only the pair path (section 3) names it. Any other unknown container key is a sentinel too, untouched and hidden (named deviation: classic shows it raw-labelled while the flag is on; no in-tree writer creates one).
- **Predicate context** (r1): the purpose's model is `seperateModels.<purpose>` of the edited preset, falling back to that preset's `subModel`, then `db.subModel`; an inactive preset reads its slot. For `overrides` the model is the literal `overrides`.
- **Encodings per control kind** (r1, provider 4.2): a disableable slider reads `-1000` or absent as off and writes `-1000`; an enum select has no off state and shows the request's default when absent; `thinking_type` and the `deepseek_*` selects behave as classic.
- **Reading `null`**: a block's `null` is not only a classic-never-writes case: `setTaskMode` copies it (section 1). It is carried exactly (a foreign reading, section 3). How a slider **shows** it is MAINTAINER QUESTION Q4. Until Q4 is answered, the build blocks only that display rule. A foreign value other than `null` shows the existing foreign-value note (`studioModAdvValueForeign`, MC-4869 pattern).
- **`overrides` is a per-model map** (r1): model-id keys are sentinels; import and export apply to the four real purposes only; Studio does not clamp `overrides`; Gate 1 raises the unread top-level rows to the maintainer (MC-4033 style).
- **No-editor rule** (r1): `outputImageModal` has no row and survives every edit and import; `deepseek_thinking_type` shows only while defined. **Clamps** (r1): one shared pure function per clamp, applied to the value written or imported, never on view, never to a hidden value.

## 3. Behaviour

### 3.1 The pair path `presetSepParamsModes`

One session-only row (Q1 recommended): `holders: []`, `editWhenAbsent: true`, `keepForeign`, history label `seperateParameters`, registered value kind `textList` (nominal, 3.4). It replaces revision 4's `presetTaskModes` and `presetSepParamsEnabled`.

- **Reading** of a resolved preset: always `{ had:'foreign', value }`, never `had:true` and never `had:false`. `value` is a plain object with at most two members, in this order:
  - `taskModes`: the stored `taskModes` when the preset's container at its home (active: `db.seperateParameters`, inactive: the slot's) is a plain object holding `taskModes` as an own property; omitted when the key is absent or `undefined`, and when the container is absent, `null` or not a plain object (S4 4.1 container rules);
  - `flag`: the stored `seperateParametersEnabled` at the preset's home when it is an own property not `undefined`; omitted otherwise.
  - Each member is the stored value through `toPlainJson` in a `try` (the builtin pattern); a value it refuses is omitted. A stored `null` is carried as `null`; an array, a partial or extra-key object, a non-string member or a string is carried as it is.
  - A slot with neither key reads `{ had:'foreign', value: {} }`.
- A **gone preset** reads `{ had:false }`. No op on the path ever holds `had:false` (every op is built by the mode step from a resolved preset), so a replay against a gone preset is refused by resolution (`gone`) or fails its precondition.
- **Write** (one adapter assignment, inside the adapter's one `write` call, after the whole batch is verified): when the live reading already equals the value (`sameJsonValue`), nothing is written. Otherwise both stored keys are set or deleted together: `flag` present sets the flag at the home to a plain copy, absent deletes it; `taskModes` present sets the key in the container (created from the five-object seed when absent or `null`, the same seed as the value rows' container), absent deletes the key from a plain-object container. A container is never created for a deletion and never deleted. The container key is assigned first, then the flag, as `store()` does (`taskParameterModes.ts` 60-65), so when either key is new on the record the record-level key order equals the oracle's (E23). No `await`, no other write between the two keys.
- **Check** (`check`, so the outcome is `precondition`, not `gone`; E16): before any write and before resolving the preset, every write on the path that is not `{ had:'foreign', value }` with `value` a plain object whose own keys are a subset of `taskModes`, `flag` is refused `precondition`. That covers `had:true` and `had:false` (the generic `field` and `clear` intents reach any path of the row) and extra members. A write onto a preset whose container is present and not a plain object is refused `precondition` too (named deviation below).
- Exactness: a put-back member is a `toPlainJson` copy, which keeps key order (section 1, design4 check 1), so undo restores each stored key byte for byte under `JSON.stringify`. Equality for preconditions is `sameJsonValue`, key-order insensitive (design4 check 4, arm A4).

### 3.2 The mode step

- The preset is resolved by id at write time (S4 routing). Studio reads a plain copy of the resolved record (flag, container, main values; active: `db`, inactive: slot) through a new preset-adapter read, never through a path reader (which normalises `null`, the `reasonEffort` name and the slot fallbacks away). The mode rows show `effectiveTaskModes` of that copy.
- All of the step's decisions run **inside the builder call** of the session multi-op entry (3.3), which the service runs synchronously with Rule K, the risky-flag gate, `check` and `write`: the builder reads the plain copy through the adapter, compares the chosen mode with `effectiveTaskModes` of that copy, and runs `setTaskMode` on it. Nothing comes from the UI's earlier read, so a block that became non-empty meanwhile is never overwritten by a stale copy (N6, E22).
- A row change writes **only when the chosen mode differs from the shown one** (Q7, recommended; a named deviation from classic, section 1 row 2). Then Studio runs the merged `setTaskMode(copy, task, mode, { copyIntoEmpty })` on the copy, with `copyIntoEmpty` `working` for the active preset and `slot` for an inactive one, and records **one step** through the session multi-op entry, ops in this order:
  1. when N6 copied (MC-5095), one `set` per copied key on the task's value rows, in `BLOCK_PARAMETERS` order, `before` the value row's reading at that moment, `after` the copied value (`null` as a foreign value);
  2. last, one `set` on `presetSepParamsModes`, `before` the pair reading, `after` the pair of the copy (both members, as `setTaskMode` wrote them).
- Order reason: `setTaskMode` stores the block before `taskModes` (`taskParameterModes.ts` 75-83) and the adapter assigns in batch order (`presetTarget.ts` 377-379), so the pair last puts a newly created block key before a newly created `taskModes`, as the oracle does. Undo applies the ops in reverse order (pair first) and writes each recorded `before`.
- The pair op always changes when the chosen mode differs from the shown one (traced): after the step the flag equals "some task own" of the new modes; if the stored members already equal the new modes, the shown mode differed only because the flag disagreed, so the flag changes. So a mode step never holds an identity op. If no op changes anything, nothing is recorded (defensive).
- The step is never coalesced. No other Studio write names the pair path.

### 3.3 Session multi-op entry (F3)

The history service gains one entry that records a multi-op step on a **session** target: a builder called with the session target and the live reader, whose ops pass Rule K, the risky-flag gate (the new paths are not in `RISKY_FLAG_PATHS`) and the adapter's `check`, written by `applySessionWrite` as one step. A refusal writes, marks and records nothing. The mode step and the per-purpose import both use it. It is a change to the shared history service.

### 3.4 Rows, registry and representation

- **Value rows**: `number`, `keepForeign`; `null` and any other non-number are carried as foreign readings.
- **Container seeds**: the `seperateParameters` seed is the five empty objects (= `setPreset`'s default and `setTaskMode`'s) and never holds `taskModes`; a block seeds `{}`.
- **Nominal kind** of the pair row: `textList`. Nothing reads it as the value's kind: a pair object never matches it, the adapter's pair branch never calls `valueMatchesKind`, and `textList` is outside both `textPathsFor` and `valuePathsFor`, so the `text` and `value` intents refuse the path before any read; `field` with a string list builds a `had:true` op that `check` refuses, `clear` a `had:false` op that `check` refuses. `textList` also satisfies F-e (session-only) and keeps `biasList`'s "no `keepForeign`" test untouched (design4 check 2).
- **Registry header** (`fieldRegistry.ts` 19-21) gains: "a session `number` or `textList` path reads and records its kind or, on a `keepForeign` row, a foreign reading; a session path whose adapter reading is composed from several stored keys (`presetSepParamsModes`) reads only foreign readings, and its registered value kind is nominal."
- **Representation**: the pair row is in the preset kind's set row (so Rule K, restore rows and focus see it) but **not** in `PRESET_FIELDS`, which spans one property per path. `PRESET_FIELDS` is keyed by `PresetPath` minus the pair path (its header comment says so, and the `presetFields` test that pins `Object.keys(PRESET_FIELDS)` drops that one path); a separate constant names the pair's two homes (`seperateParametersEnabled`; `seperateParameters` key `taskModes`, each with its `slot` and `db` property). The type split gives **no** compile error: the repository's `tsconfig.json` has `"strict": false` and `pnpm check` is `svelte-check --tsconfig ./tsconfig.json`, so a `PRESET_FIELDS` lookup with a pair path compiles (Gate 1 round 4, E17). A missed dispatch fails only at runtime, either loudly (`PRESET_FIELDS[pair]` is `undefined`, so `spec.key` or `spec.db` throws) or silently (`isPresetPath` false, so the reader reads `{ had:false }` and `write` returns false, `gone`); S-m2, S-m4 and S-m15 fail on either. The dispatch points that handle the pair path first, by name:
  - `isPresetPath` (`presetFields.ts`): returns true for the pair path; it no longer tests only `Object.hasOwn(PRESET_FIELDS, path)`;
  - `presetReader.field` and `readPresetField` (`presetTarget.ts`): the pair reading of 3.1 before `readPath`; `readPath` itself is never called with the pair path;
  - `presetStoredValue`: never called with the pair path (no row shows it); it returns `undefined` for it;
  - `asPresetSet`: accepts a pair-path `set`;
  - `check`: the pair shape test of 3.1 first, then the pair's container test, before the `PRESET_FIELDS` loop, which skips the pair op;
  - `write`, with `opAssignable` and `assignOp`: the pair op is verified and assigned by the pair branch, never through the `PRESET_FIELDS` branches;
  - `presetValueAllowed`: never reached (the form never writes the pair path); it returns false for it.
- Fallback, if Gate 2 or the implementer prefers it: a discriminated `PresetFieldSpec` variant for the pair inside `PRESET_FIELDS`, which keeps `isPresetPath` and the key-set pin unchanged and moves the same dispatch into the spec's variant test. Same behaviour, same tests.
- **Commit verdict**: its working keys add the pair homes' `db` properties, so both `seperateParameters` and `seperateParametersEnabled` stay judged (the value rows also give `seperateParameters`).
- **Focus**: the pair row's focus is the mode-row group of the section; it is registered before the value rows, so a mode step focuses the mode rows (the first changed path in registry order wins).

### 3.5 Adapter foreign support for value rows

For `keepForeign` rows only; rows without it read, check and write exactly as today (S-m14).
- **Read**, in this order: a keyed row whose container is absent, `null` or not a plain object, or that lacks the key as an own property, reads `{ had:false }`; a top-level row whose property is absent or `undefined` reads `{ had:false }`. The present value goes through `toPlainJson` (a refused value reads `{ had:false }`). Of the kind: `had:true`. Otherwise: `{ had:'foreign', value }`.
- **`opAssignable`** gains an explicit branch before today's `if (op.value.had)` (truthy for `'foreign'`): on a `keepForeign` row a foreign value is assignable when the container is not blocked; on any other row it is refused, as today (`write` returns false).
- **`assignOp`** gains an explicit foreign branch before today's `had === true` branches: it writes a plain copy at the property, or at the key of the plain-object container, or into a fresh seed when the container is absent; it writes nothing when the live reading already equals it, so no container is created for nothing.

### 3.6 Undo, redo, revert and restore

S4 4.8's replay rules hold for every step, plus one rule in the history model.

- **Mode-step shape** (replaces revision 4's bound group): a step is a **mode step** when every op is a `set`, exactly one op is on `presetSepParamsModes`, and every other op is on a separate-parameter value row of `memory`, `emotion`, `translate` or `otherAx`. The model holds that value-row set as a behaviour table (as `RISKY_FLAG_PATHS` is), not as a persisted fact. A step of **any other shape** replays per op exactly as today, including a revert or restore step that also holds obj ops (regex) or other preset rows, and a step holding the pair op beside them (F5). The definition never reads "holds the pair op" alone.
- *Undo and redo* of a mode step: the replay's trial outcomes are read as the first-message rule reads them (`historyModel.ts` 2203-2221); any op neither applied nor kept stops the step whole with refusal `precondition` (`studioRefusalPrecondition`), nothing written. Applied and kept ops may mix and the step lands (unlike the first-message table, which stops a mix: classic's toggle back keeps the copies, so the mixed case is the common one and a stop would block the stack).
- *Moves whole*: a landed mode step moves to the other stack with all of `step.ops`, in step order, kept ops included; the plan's `ops` for it is `step.ops` (the comment on `applyReplayMove`, "carries only the ops that applied", is amended). With nothing applied, today's `already` path already moves all ops. Executed with stand-ins (design4 check 4): after a mixed undo (copies deleted, pair kept) the base move keeps only the copy ops, and a redo of it re-copies without setting the mode; the whole move's redo writes the copies, then the pair, and sets the mode. The mirror (mixed redo, then undo) behaves the same way.
- *Revert*: a mode step in the range is decided in revert's per-step pre-decision, beside the first-message group and before any of its ops runs: if `revertOutcomeOf` of any op is `failed`, the step is left whole, its ops count as skipped and it counts as one per-op failure and in a new `modeSkipped` counter. Otherwise its ops run through today's loop (an op already in place counts there as any field op's does). A revert with nothing else applied therefore refuses `precondition`. A revert stores a new step from what applied; whether that step is a mode step is decided by its own shape.
- *Revert reporting* (Q5, unchanged): with other steps landing, the panel adds `studioHistoryRevertModeSkipped`; the service forwards `modeSkipped` on the landed and the net-nothing result as it forwards `pairSkipped`. Never counted in `pairSkipped`. The mode-step shape and the first-message group cannot both match one step (a mode step holds only preset `set` ops).
- *Restore point*: **no rule**. One path means no unit: `keep` on `presetSepParamsModes` keeps modes and flag together, and a restore never splits them. Limit (r4 E15, unchanged): with the pair kept, copied value rows are still restored, so a kept `own` task can come back with a `{}` block, and N6 never refills an already-`own` task. Accepted as "restore what was not kept".
- *Trade-off*: the copied-key ops are in the mode step, so an outside edit of one copied value also stops undo of the mode change; accepted, because a partial copy left in a `same` task's block would never be refilled under N6. A stopped mode step blocks undo of every older step until the outside change is put back, as `pairSplit` does today; a revert past it still lands the other steps (with the note).
- **Accepted limitations** (stated, not solved):
  - The rule binds only mode-step-shaped steps. In a mixed revert or restore step the copies replay per op, so a later replay of that step can remove copies while the pair op fails. The result (`own` with `{}`) is a legal stored state, the one the restore limit already accepts.
  - Equality is raw, not as read. An absent `taskModes` is the **default state** of every preset whose modes were never set (upstream imports, presets made before #929 S1; load does not add the key), so the first Studio mode step on most presets has an unnormalised `before`. A later classic toggle back writes the normalised object, so undo of that step is refused `precondition`, not "already done", and it blocks every older undo until the mode is set again in classic (the step's `after` is `setTaskMode` output, so it is reachable). Executed on the base model with stand-ins by Gate 1 round 4 (R4). Q1 carries this cost (E21).
  - A stopped mode step blocks older undos until then.
- Every container follows S4 4.1: created from its seed and never deleted. Undo of a copy into an absent block leaves `{}`, and undo of a write into an absent slot container leaves the five-object seed (Q1).

### 3.7 Other rules

- **Known deviations from classic** (MC-011 for the damaged states): (a) a non-object `seperateParameters` or block refuses the step (`check`, `precondition`), where the helper would replace it; (b) a click on the shown mode writes and records nothing (Q7), where classic calls `setTaskMode`.
- **History format**: none persisted. Preset history is memory-only and the new rows are `holders: []`, so no stored record can name them and an older build never meets one. The rows use only existing value kinds (`textList` nominal, `number`) and the existing `keepForeign` fact, each with `editWhenAbsent: true`. No new value kind, op kind or step field. Registry amendments, none a format change: the frozen test appends the new rows and amends F-g (its expected `keepForeign` list gains the new paths, and its holder rule allows `[]` for a session-only row); the header sentence of 3.4.
- **Active vs inactive, #150**: the active preset's step writes `db.*` and copies from the working values; an inactive preset's writes its slot and copies from the slot's values with `setPreset`'s fallbacks. Studio never writes the active slot. Today the save rebuilds it at the next save or switch; with #150 (PR #988, open) the active slot follows the working fields once per save pass, `seperateParameters` and `seperateParametersEnabled` included, unless the group is locked.
- **Cross-copy undo**: a step made on an inactive slot without the flag, undone after switching to that preset, deletes `db.seperateParametersEnabled`. It then reads `false` and the save writes `?? false`, so there is no data impact.
- **Locks** (MC-4811 Q8, MC-4812 Q6): the `separateParameters` group covers the container and the flag together, so a locked switch never splits them, and a lock never refuses a Studio write. Design default (Q3): the section shows the existing lock row for `separateParameters` (switch plus `presetLockNoteActive` / `presetLockNoteInactive`, MC-4920). Active: the edit changes the working value and the slot keeps its own. Inactive: the edit lands in the slot and is not used while locked.
- **Preset switch**: the container moves whole with the flag, so `taskModes` travels with it; no new seeding.
- **Import** (r1 rules): offered only inside an `own` purpose's editor; replaces that block only, as one step through the session multi-op entry (per-key sets and deletes for keys absent from the file; undo restores them exactly); it **never changes the mode or the flag** (Q2), so it never holds the pair op and is never a mode step. Validation: every key a `SeparateParameters` member of the right type, `-1000` and `outputImageModal` accepted; anything else, `taskModes` included, refuses the file whole with `studioPresetSepParamsImportInvalid` and writes nothing (MC-4042). Target resolved at write time; a preset deleted meanwhile gives `studioRefusalPresetGone`.
- **Export** (r1): `parameters-<timestamp>.json` of `JSON.stringify(block, null, 2)`, the purpose's block only, so it never carries `taskModes`.
- **Do not mount** classic's `AllSeperateParameters` (r1: it reads `DBState.db.seperateModels` and `subModel` and writes from effects).
- **`.bin` and preset files**: unchanged. Studio stores the same shape classic stores (modes in the container, derived flag, copied `null` kept); the merged translation and the MC-5190 confirm cover it.

## 4. Changed critical contracts, failure scenarios

Contracts changed:
- persisted `botPresets` slot writes and the working `seperateParameters` / `seperateParametersEnabled` (mode step, batch import);
- the closed `SetPath` registry, its header rule and the frozen tests;
- the shared history service (session multi-op entry; `modeSkipped` forwarding);
- the replay and revert rules of the shared history model (mode-step shape, its verdict and whole move, revert pre-decision and reporting);
- the preset adapter (pair path, foreign readings, `check` refusals) and the commit verdict's working keys;
- the lock interplay.

| # | Failure scenario | Guard |
|---|---|---|
| S-F1 | (r1) A purpose's row set or predicate differs from classic's. | one module; S-a, S-b |
| S-F2 | (r1) A classic `-1000` reads as on, or an edit stores `undefined`. | encodings; S-c |
| S-F3 | (r1) An import writes a foreign key set, drops `outputImageModal`, or refuses a classic `-1000`. | validate whole; S-e |
| S-F4 | (r1) An import lands on the wrong or a deleted preset after the decode. | resolve at write time; S-f |
| S-F5 | (r1) A stored effort value the model rejects, or a view writes a clamp. | clamp at write only; S-d |
| S-F6 | Under the `separateParameters` lock an edit is believed to be in use, or a switch splits flag and modes. | lock row and notes (Q3); group covers both keys; S-g |
| S-F7 | (r1) The seed lacks `overrides`. | S-h |
| S-F8 | A Studio mode write diverges from `setTaskMode` (flag left, one member written, an unreadable value kept, copy into a non-empty block, wrong copy source, a copied `null` dropped, keys in another order). | helper on a plain copy; op order; S-m2, S-m3 |
| S-F9 | An undo, redo or revert lands after an outside write changed a mode member the step did not change, flattening a mix (plan R5). | one pair op; S-m5 |
| S-F10 | Undo leaves `taskModes` where it was absent, a damaged `taskModes` or flag is not put back, `false` is written where the slot had no flag, or a key of a `null` container comes back as `null`. | always-foreign pair, presence rule; S-m4 |
| S-F11 | Flag and modes land apart in any step kind (a revert or restore keeps or restores one of them). | one path, one assignment; S-m6 |
| S-F12 | `taskModes` is shown as a purpose, imported, exported or dropped by a block edit. | sentinel; S-m7 |
| S-F13 | Flag and modes disagree after an outside write and Studio shows or writes the raw member. | rows read `effectiveTaskModes`; the step starts from it; S-m2 |
| S-F14 | A mix on an inactive preset is undone after switching to it, or under a lock that kept the working container. | replay resolves at that moment; precondition refuses; S-m9 |
| S-F15 | A multi-op session step lands partly, or a refused one writes or records. | session entry verifies before writing; S-m13 |
| S-F16 | A landed mode step moves without its kept pair op, so its next redo or undo silently leaves the mode. | moves whole; S-m5b |
| S-F17 | (F5) A revert or restore step holding the pair op beside regex obj ops or other rows can never be undone, or loses per-op replay. | shape definition; S-m5d |
| S-F18 | A revert that skips a mode step is silent or names the first message. | `modeSkipped` and its note; S-m5 |
| S-F19 | An existing preset row (for example `presetThinkingTokens` holding `null`) starts reading or writing foreign values. | foreign support gated on `keepForeign`; S-m14 |
| S-F20 | A generic intent (`field`, `clear`) writes half the pair, `had:true` or `had:false`. | `check` refuses non-foreign-pair writes; S-m15 |
| S-F21 | A mode step lands partly: copies removed and the mode left `own`, or the mode set back with a copy left. | mode-step verdict and revert pre-decision; S-m5 copy arms |
| S-F22 | The pair is written half on a blocked container (flag set, modes not). | `check` before any write; S-m17 |

## 5. Stage and required tests

One stage (f), its own Gate 1 (Tier 2) and Gate 2: **opus-reviewer** (persisted slot and working writes, the shared history service, replay and revert rules, the frozen registry).
- It follows provider stages a to e (stage c's nested-container rule) and #929 S1a.
- It removes the last provider classic link and says `Closes #706`.
- New `en.ts` keys go in all 8 locales, and `localeParity` passes, in the same PR (MC-058).
- Fixtures as S4 section 8. Fork data comes from classic's real writers (`setTaskMode` on the working copy, `EasyPanel`'s `setAllTaskModes`, then `savedPresetFor` / `presetFromWorkingSettings`, which holds `thinkingTokens: null`); upstream-shaped presets from `upstreamPresetMirror.ts` (MC-329). Fork-damaged shapes (a `null` or string container, a string-array `taskModes`, a container without a task's block key) are written directly, named as such.
- Classes: RR reproducer; CG guard (passes before and after); NB new behaviour (fails on the base only because the Studio control, path, rule or entry does not exist; no reproducer claim). No row is an RR: every defect these rows guard is a defect of a designed rule, not of base code.
- Base for every row: `4b5a2fa8c`. All tests are DESIGNED, NOT DEMONSTRATED. The design4 scratch run is a diagnostic of the model with stand-in paths, not a repository test.
- Expected files: `studio/edit/presetFields.ts`, `presetTarget.ts`, `presetCommitVerdict.ts`, `studio/history/fieldRegistry.ts` (rows and header), `sessionKinds.ts`, `historyModel.ts`, `ownerHistory.svelte.ts`, `lib/Studio/StudioHistoryPanel.svelte`, the separate-parameters module and the classic extraction, a Studio section component, `StudioPresetAdvancedForm.svelte`, `lang/*.ts`, tests including `history/tests/fieldRegistry.frozen.test.ts`, `history/tests/presetPaths.test-helpers.ts` and `edit/tests/presetFields.svelte.test.ts`.

Revision 1 tests, unchanged:
- **S-a** CG extraction guard (classic rows over the matrix, before and after the extraction).
- **S-b** NB closure (module rows and registry paths in bijection; the visible set equals the module filtered by the predicate; the purpose axis is the four tasks plus `overrides`).
- **S-c** off encodings and exact undo.
- **S-d** clamps at write only.
- **S-e** import is one step and refuses whole; export bytes.
- **S-e2** `overrides` model-id keys kept; no import or export for it.
- **S-f** import target resolved at write time.

Kept:
- **S-g** NB: with the `separateParameters` lock on, the lock row and the active / inactive note show (Q3). An inactive edit lands in the slot, and a switch to that preset keeps the working container and flag. An active edit changes `db`, and `savedPresetFor` keeps the slot's pair.
- **S-h** (r1) the seed is exactly the five objects (no `taskModes`); an edit on an absent inactive purpose writes the slot copy, not `db`.

| id | scenario | class | fixture |
|---|---|---|---|
| S-m1 | Visibility parity: over modes {same, own} per task x block {object, `{}`, absent} x flag x by-model, Studio's mode rows, value rows, `overrides` rows and note equal classic S2's for the same record | NB (the classic arm is CG) | classic section mounted beside the Studio section on one record |
| S-m2 | The mode step's result {flag, container} equals `setTaskMode` on a clone under `JSON.stringify` (key order included). Cases: an absent `taskModes` with the flag off and on, a mix, an unreadable member, an extra-key and a string-array `taskModes`, a flag disagreeing with the members (stored `[o,s,s,s]`, flag off, memory set `own`: the pair op changes the flag), an absent container, a `null` container, a container without the task's block key (copy creates it, then `taskModes`). One step labelled `seperateParameters`, holding the copy ops in `BLOCK_PARAMETERS` order and then exactly one pair op | NB | real `setTaskMode` as oracle |
| S-m3 | Copy: active copies `working`, inactive `slot` (a slot without `top_p` gives 1; `thinkingTokens: null` gives `thinking_tokens: null` in the block, equal to the oracle); a non-empty block is kept; `same` never copies; active lands in `db`, inactive in the slot only | NB | two presets via `savedPresetFor` |
| S-m4 | Undo restores exactly (`JSON.stringify` of the record equal to before): an absent `taskModes` comes back absent; `{}`, an extra-key, a non-string-member and a string-array `taskModes` come back as they were; a slot with neither key reads `{ had:'foreign', value:{} }`, the step lands and undo deletes both keys; a slot whose `seperateParameters` is `null` reads the pair without `taskModes` and every value row `{ had:false }`, and undo leaves the five-object seed without `taskModes` or copied keys; a slot without the flag comes back without it, a flag `false` as `false`, a flag `null` as `null`; copied keys (including a `null`) are gone and `{}` is kept; redo lands again; an absent block comes back `{}` (Q1) | NB | as S-m2; damaged shapes written directly |
| S-m5 | Refusals. Arms A (classic `setTaskMode` on emotion) and B (`EasyPanel`'s `setAllTaskModes(own)`) after memory set `own` from `[s,s,s,s]`: undo refused `precondition`, nothing written; redo arm (Studio undo first, then the outside write, then redo): refused, nothing written. Copy arm C: memory set `own` with an empty block (copies), then emotion set outside: undo refused, copies and mode unchanged. Copy arm D: a copied value edited outside (value row or classic editor): undo refused, the mode stays `own`, no copy deleted. Revert arms: revert to before the step with nothing else in the range refuses `precondition`; with a later Studio edit of another preset row in the range, that edit is reverted, the mode step is left, the result carries `modeSkipped` and the panel shows `studioHistoryRevertModeSkipped`, never `studioHistoryRevertPairSkipped`; with arm D's outside edit, the revert leaves the whole mode step (no copy deleted, mode unchanged) | NB | as S-m2 |
| S-m5b | Moves whole. Arm 1: the pair before Studio's step is written by classic `setTaskMode` (memory set `own` in classic first), so it is normalised; an absent `taskModes` would make the toggle back fail the pair op instead (E20, the raw-equality limit); emotion block `{}`; Studio sets emotion `own` (copies); classic sets emotion `same` (copies stay); Studio undo lands (copies deleted, pair kept) and the undone step holds every op in step order; redo re-copies and sets emotion `own`, equal to `setTaskMode` on a clone; undo puts it back. Mirror arm: memory, translate and otherAx already `own`; Studio sets emotion `own` (copies); Studio undo; `EasyPanel`'s `setAllTaskModes(own)` writes the same pair without copying; Studio redo lands (copies applied, pair kept), the done step holds every op; undo sets emotion `same` and deletes the copies | NB | as S-m2 |
| S-m5d | (F5 guard) Revert arm: on one preset, edit a regex script, then set memory `own` (copies); revert to before both. The stored revert step holds regex obj ops, the copy ops and the pair op. Its undo lands (regex, copies and mode back), and its redo lands again. Restore arm, in this order: a temperature edit and a mode step; the restore point lands (temperature, copies and pair restored); then classic changes temperature; then undo of the restore lands the pair and the copies and skips only temperature (E24) | NB | as S-m2 plus the regex list harness |
| S-m6 | Restore point over two mode steps: with `presetSepParamsModes` in `keep`, modes and flag are both kept and copied value rows are restored (E15 limit asserted: `own` with `{}`); without it, both are restored | NB | restore with `keep` |
| S-m7 | `taskModes` is never a purpose row; block edits and imports leave it byte-identical; an export has no `taskModes`; a file holding `taskModes` is refused whole | NB | import / export harness |
| S-m8 | Import into an `own` block replaces the block and leaves mode and flag unchanged; no import or export while `same` | NB | component |
| S-m9 | Mode step on inactive P, switch to P, undo applies to `db` (a slot that had no flag leaves `db.seperateParametersEnabled` deleted, reads `false`, and the next save writes `false`); with the lock on, the switch keeps the working container and undo is refused | NB | real `changeToPreset` |
| S-m10 | A Studio-made state exports (`.bin`, `downloadPreset`) exactly as the classic-made same state | the export of a given stored shape is CG (before and after); the Studio-made arm is NB | export harness, both producers |
| S-m11 | Dirty tracking: a mode step on `db` and on a slot (the `taskModes` key, the flag, copied keys) is saved by the real hook | the `db` arm is CG (top-level key, existing loop); the slot arm is NB (nested key inside `botPresets`, stage c pattern) | real hook |
| S-m12 | Frozen facts: the new rows are appended with `holders: []`, `editWhenAbsent: true` and `keepForeign` (pair row `textList`, value rows `number`); F-g's list gains exactly the new paths and its holder rule allows `[]` only for them; F-e and the `biasList` rule still pass; every older row and every older F-g entry is unchanged | the older-row assertions are CG; the new-row and F-g amendments are NB | `history/tests/fieldRegistry.frozen.test.ts` |
| S-m13 | Session multi-op entry: a two-op step on a preset lands as one step; a builder whose op fails Rule K, or an adapter `check` refusal, writes, marks and records nothing; a character owner is unaffected | NB | service with the preset adapter |
| S-m14 | (E11, E16) No regression for rows without `keepForeign`: `presetThinkingTokens` with `db.thinkingTokens = null` reads `{ had:false }` and its undo writes `null` as today; a `{ had:'foreign' }` write on it, and on `presetTemperature`, is refused by the adapter's `write` (returns false, so the service reports `gone`), nothing written, nothing recorded | CG (passes before and after) | active preset from `presetFromWorkingSettings` |
| S-m15 | Every generic entry on the pair path is refused and writes nothing: `field` with a string list and `clear` are refused `precondition` by `check`; `text` and `value` are refused `precondition` by the service's path filters before any read; a direct `check` of `had:true`, `had:false` and a foreign pair with an extra member answers `precondition`, also for a gone preset | NB | service with the preset adapter |
| S-m16 | (Q7) A click on the shown mode writes and records nothing in Studio, including an `own` task with an empty block and an unnormalised `taskModes`. Classic arm: the same click calls `setTaskMode` and copies into the empty block | Studio arm NB; classic arm CG (documents the deviation) | component, classic section beside |
| S-m17 | Pair-only arm (kills M-s30; E19): a preset whose `seperateParameters` is a string, flag on (so every task reads `own`); a task set `same`, which never copies, so the step holds only the pair op: refused `precondition`; flag, container and blocks unchanged; nothing recorded. A direct `check` of a pair-only write on that preset also answers `precondition`. Copy arm: the same container with the flag off and a task set `own` (the step holds copy ops): refused by the value rows' container test, whether or not the pair has its own | NB (both arms; value rows are new) | damaged container written directly |

Mutants (scratch only; each names the test that must fail):
- M-s1 to M-s6 as revision 1 (M-s6: an edit or import rewrites `overrides` whole, S-e2).
- **M-s7** the pair `after` omits the flag member or keeps the old flag (S-m2).
- **M-s8** copy source fixed to `working` (S-m3).
- **M-s9** copy into a non-empty block (S-m3).
- **M-s10a** mode-step verdict removed, so a mode step replays per op (S-m5 copy arms C and D: undo lands partly).
- **M-s10b** mode step not decided in revert's pre-decision (S-m5 revert arm with arm D's edit: the mode is set back and the unedited copies are deleted; the edited copy stays; executed on the base model by Gate 1 round 4, R2).
- **M-s12** foreign reading removed on the value rows, so `null` is dropped (S-m3, S-m4).
- **M-s14** `taskModes` iterated as a purpose or accepted by import (S-m7).
- **M-s15** import sets the mode `own` or the flag (S-m8).
- **M-s16** value rows shown while `same` (S-m1).
- **M-s17** `overrides` rows shown while the flag is off (S-m1).
- **M-s18** the active step writes the slot (S-m3).
- **M-s20** the session entry writes before the check (S-m13).
- **M-s21** (E11) foreign support not gated on `keepForeign` (S-m14).
- **M-s22** the moved mode step keeps only the applied ops (S-m5b arm 1 and mirror: the next redo or undo leaves the mode).
- **M-s24** a mode-step stop counted in `pairSkipped` (S-m5 revert arm: the pair note shows) or in no counter (no note).
- **M-s25** (E9) the value rows' foreign branch read before the container check, so a `null` container's keys read as foreign `null` (S-m4 `null`-container arm).
- **M-s27** mixed applied and kept stops a mode step, as the first-message table does (S-m5b arm 1: undo refused).
- **M-s28** (F5) mode step defined as any step holding the pair op (S-m5d revert arm: undo refused because obj ops are never applied or kept; restore arm: the whole undo refused).
- **M-s29** `check` accepts a `had:true` or `had:false` write on the pair path (S-m15).
- **M-s30** the pair's container test left out of `check` and the flag assigned before the container is verified (S-m17: the flag changes on a refused step).
- **M-s31** the pair op recorded before the copy ops (S-m2 container-without-block-key case: `taskModes` precedes the new block key).
- **M-s32** rule 6 removed: a click on the shown mode runs and records the helper (S-m16).
- **M-s33** the pair reads `{ had:false }` for a resolved preset holding neither key (S-m4 neither-key arm: the forward step lands with a foreign `after`, but its undo writes `{ had:false }`, which `check` refuses `precondition`).

Removed with the revision 4 mechanism: S-m5c, the S-m6 per-path arms, the disagreeing-flag identity-op arms of S-m2 and S-m5, the S-m4 array special case (now one of S-m4's raw shapes), M-s11, M-s13, M-s19, M-s23, M-s26. Not a mutant: "moved ops built as applied then kept". The pair op is last in step order and is the only op that can be kept beside applied copies in the mixed cases, so that order equals step order and no test can tell them apart (design4 check 4). "Pair written as two assignments with a throw between" is not observable as such: the write is synchronous and nothing between the assignments can throw on a verified batch; M-s30 is its observable form.

## 6. Copy

New keys (all 8 locales in the stage; Korean and the other non-English locales from the translator, MC-058):
- `studioPresetSepParamsImportInvalid` ("This file isn't a set of parameters");
- `studioHistoryRevertModeSkipped` (Q5; proposed: "A step that changed the task parameter modes was left as it is, because a mode changed since.");
- `FIELD_PRESENTATION` labels (†) only where classic's label is not an existing top-level key.

Reused:
- `seperateParameters` (the pair path's history label);
- `longTermMemory`, `emotionImage`, `translator`, `others`;
- `taskParamModes.sameAsMain`, `taskParamModes.own`, `taskParamModes.byModelNote`;
- `presetLockNoteActive`, `presetLockNoteInactive`;
- `studioModAdvValueForeign`, `studioRefusalPrecondition`, `studioRefusalPresetGone`;
- `import`, `export`.

Dropped: `seperateParametersEnabled` as a history label (no flag path, r5); from revision 1, `studioPresetSepParamsKept`, `studioPresetSepParamsImport` and `studioPresetSepParamsExport`.

## 7. Premises

| Premise | Status |
|---|---|
| P-S1 no reader of `thinking_*`, `deepseek_*`, `outputImageModal` outside the type and classic editor | (r1) Gate 1 re-greps; a confirmed absence goes to the maintainer (MC-4033 pattern) |
| `getModelInfo('overrides')` returns the `OpenAIParameters` fallback | (r1) Gate 1 confirms |
| The separate-parameter predicates cannot reuse `allBasicParameterItems` | (r1) NOT YET VERIFIED |
| Preset history is memory-only and its paths are `holders: []` | INHERITED (Gate 1 rounds 1 to 3) |
| `setTaskMode`, `store`, the read rule, the copy order and `BLOCK_PARAMETERS` order | REOPENED (r5, `taskParameterModes.ts` 37-89, 109-160) |
| The model carries, compares, nets and replays a foreign reading without reading its kind | REOPENED (r5, source) and executed with stand-ins (design4 check 4) |
| `toPlainJson` keeps key order; `sameJsonValue` is key-order insensitive | REOPENED (r5, `normalize.ts` 35-110) |
| The nominal kind is read only by the intent filters and kind checks listed in section 1 | REOPENED (r5, grep of non-test `src`, design4 check 2) |
| Classic's control calls `setTaskMode` on a click of the current value | REOPENED (r5, Svelte source and compiled output, design4 check 3) |
| A landed mixed mode step moved with `step.ops` sets the mode on its next replay; the base move does not | EXECUTED (r5 diagnostic, stand-in paths, design4 check 4) |
| Replay keeps applied ops only; revert pre-decision, loop and netting; restore records changed paths | REOPENED (r5, source) |
| `applySessionWrite` calls `check` before `write`; `field` and `clear` reach any row path | REOPENED (r5, `ownerHistory.svelte.ts` 1067-1083, 1513-1537) |
| The new paths are not in `RISKY_FLAG_PATHS` | INHERITED (advisor, `riskyFlags.ts` 7) |
| `pnpm check` does not flag a table lookup with a key outside the table's key type (`strict: false`) | REOPENED (r6, `tsconfig.json` 24, `package.json` 16); executed by Gate 1 round 4 (tsc 5.9.3, E17) |
| No entry records a multi-op step on a session target today | REOPENED (Gate 1 F3); INHERITED that the new entry fits the flow |
| A lock never refuses a write; `separateParameters` covers container and flag | INHERITED (Gate 1 round 1) |
| #150 slot sync | NOT ON MAIN (PR #988 open); the design holds with or without it |
| Stage c's nested-container rule exists when stage f starts | NOT YET BUILT; dependency |

## 8. Decisions this spec applies

- **Inherited:** MC-3972, MC-3979, MC-4030, MC-4042 (refuse a foreign import whole), MC-3975 (staged PRs), MC-4869 (foreign-value note pattern), MC-011 (fork-damaged states). The lock decisions are MC-4811 (Q2: a locked slot keeps its own value; Q8: an inactive locked edit writes the slot) and MC-4812 (Q4: one home for locks; Q6: the separate-parameters lock keeps the flag too); MC-4920 records the Studio lock rows and notes that replaced MC-4047's overwrite notes. MC-4043 (global switches stay in Settings) still holds for `seperateParametersByModel` and the lock flag; for separate parameters it reads as the per-task controls (MC-5092).
- **2026-11-28 answers:** MC-4721 (separate parameters fully included, with per-purpose import and export); its "the global switch stays in Settings" is superseded by MC-5092. MC-4729 (off encoding; Q4 asks whether it holds for `null` on the three scaled block keys).
- **#929:** MC-5090 (migration by the flag alone, blocks kept), MC-5091 and MC-5094 (export copies only with the flag on), MC-5092 (derived flag), MC-5093 (sub-model follows `otherAx`; by-model independent), MC-5095 (N6 copy only into an empty block; preset files translate), MC-5096 (S3 comes with stage f), MC-5190 (preset-file confirm).

## 9. Open questions (maintainer)

- **Q1 (history shape; MAINTAINER QUESTION, revised r5):** how a mode change is recorded.
  - Recommended: the **pair path** (3.1): one session-only `keepForeign` row whose reading is always the raw `{ taskModes, flag }`, written in one assignment, plus the value rows for the copy, bound by the mode-step shape rule (3.6). Exact undo of every raw and absent shape, modes and flag never apart, no persisted history change, no new value kind.
  - Cost of the recommended option (E21): equality is raw. Most presets start with no `taskModes` (the default until a first mode change), so after Studio's first mode step on such a preset, a classic toggle back makes that undo refuse `precondition` and block every older undo until the mode is set again in classic. The effective-modes alternative does not have this cost (the toggle back reads as already done) but gives up exact undo of absent shapes.
  - Alternative A: two paths (modes `textList`, flag `bool`) with a group narrowed to mode paths. Sufficient, but keeps identity ops, the partner op and the restore unit and adds scope rules for mixed revert and restore steps.
  - Alternative: a `textList` of the **effective** modes with the flag derived on write. Simpler, but undo no longer puts back raw or absent shapes (S-F10 given up).
  - Alternative: record only the pair op and leave the N6 copy in place on undo, as classic's toggle back does. Needs no model rule, but undo no longer removes the copy.
  - Accepted cost under every option: an absent block or slot container comes back empty, not absent, after undo (S4 4.1).
  - Rejected: a new JSON value kind or op kind (widens every parser); a whole-container path (overlaps every value row); a new step field (a stored-format question for the stored kinds).
- **Q2:** import never changes the mode and is offered only while `own` (recommended). Alternative: offer import on a `same` task and set it `own` in the same step.
- **Q3:** the section shows the `separateParameters` lock row (recommended, as the other four groups do; MC-4920 recorded "no Studio row" when there was no section; MC-4812 Q4's one home stays the panel). Alternative: the note only.
- **Q4 (amends MC-4729 for blocks; MAINTAINER QUESTION):** how a value row shows a stored `null`. The value itself is carried exactly either way.
  - Recommended: show what the request sends. `null` is off for the six other slider keys, and on at `0` for `temperature`, `frequency_penalty` and `presence_penalty`.
  - Rejected: off for every key (revision 1 and D3; it hides a value the request sends as `0`); on for every key (classic's slider check; it shows a value the request skips as sent).
- **Q5 (MAINTAINER QUESTION, copy and reporting; unchanged):** what a revert says when it leaves a mode step.
  - Recommended: refuse `precondition` when nothing else applies; otherwise land the rest and show one new note, `studioHistoryRevertModeSkipped`. One new key, 8 locales.
  - Rejected: reuse `studioHistoryRevertPairSkipped` (names the first message); count it as a plain skip (the panel shows no note for one, so the skip is silent).
  - Blocks only the note text and its locales; the counter and the refusal are built either way.
- **Q7 (new r5; behaviour, MAINTAINER QUESTION):** a click on the mode a task already shows.
  - Recommended: Studio writes and records nothing (rule 6). Every recorded mode step then changes the pair, so no identity op exists. Cost: classic refills an `own` task's empty block on such a click; in Studio the user sets the task `same` and then `own` (two steps), or edits the value rows, which are shown for a `{}` block.
  - Alternative (parity): run `setTaskMode` on every click and record the ops that change something, the pair op only when it changes; a copy-only step is then not a mode step and replays per op.
  - Blocks only the click handler and S-m16.
- Q6 of revision 4 (string-array `taskModes`) is withdrawn: under the pair path an array is a raw member put back exactly, with no exception to the model's rules.
- Carried from revision 1, raised at Gate 1 only: P-S1 and the unread `overrides` top-level rows (MC-4033 pattern). Design defaults open to veto: clamp at write only, `deepseek_thinking_type` not creatable, the module's own row type, unknown container keys hidden, the pair row outside `PRESET_FIELDS` (3.4).

## Changes across revisions 2 to 6

| Section | Change | Why |
|---|---|---|
| Header, 8 | MC-5090..5096, MC-5190 added; MC-4721 / MC-4043 read through MC-5092 (r2). MC-4811 / MC-4812 cited as the lock decisions, MC-4920 as their record (r3). MC-011 for fork-damaged states (r4). Revision 5 mechanism named (r5) | per-task modes merged; Gate 1 E6; advisor |
| 0 | flag row replaced by four modes; flag derived; `.bin` translation out of scope (r2) | PER_TASK_PARAMS_PLAN |
| 1 | facts added in r2 to r4; r5 adds the control's every-click setter, `toPlainJson` key order, the nominal-kind readers, `PRESET_FIELDS` and commit-verdict facts, service intent filters and `check` order; replay row notes kept ops count in `skipped` and the obj half is apart | advisor checks 1 to 3; E16 |
| 2 | mode rows read the plain-record adapter, write only on a different mode (r5) | advisor rule 6 |
| 3 | r5 rewrite: pair path (3.1), mode-step order and rule 6 (3.2), nominal kind, header, representation, commit verdict, focus (3.4), mode-step shape with verdict, whole move, revert pre-decision, no restore rule, accepted limitations (3.6), deviations (3.7). Removed: `presetTaskModes` mapping, `presetSepParamsEnabled`, bound group, restore unit, partner op | Gate 1 round 3 F5; advisor option B |
| 4 | contracts list narrowed; S-F11 and S-F17 reworded; S-F20 to S-F22 added (r5) | as section 3 |
| 5 | S-m2, S-m4, S-m5, S-m5b, S-m6, S-m12 rewritten; S-m5d, S-m15 to S-m17 added; S-m14 reworded (E16); S-m5c removed; M-s10 split, M-s28 to M-s33 added, M-s11, M-s13, M-s19, M-s23, M-s26 removed (r5) | F5, E16, advisor |
| 6 | `seperateParametersEnabled` no longer a history label (r5) | one path |
| 9 | Q1 revised with the advisor's alternatives; Q6 withdrawn; Q7 added (r5) | advisor; check 3 |
| PRESET_PROVIDER_SPEC.md | consistency edits listed for lane A; item 6 reworded and item 11 added in r5 (see design4 report) | pair path outside `PRESET_FIELDS` |
| 3.1, 3.2, 3.4, 3.6, 5, 9 | r6, editorial only: key order inside the pair assignment (E23); decisions inside the builder (E22); the `pnpm check` claim replaced by the named dispatch points and the discriminated-variant fallback (E17); raw-equality frequency (E21); S-m5b arm 1, S-m5d restore arm and S-m17 fixtures pinned (E20, E24, E19); M-s10b and M-s33 parentheticals corrected (E18); Q1 carries the raw-equality cost (E21) | Gate 1 round 4 |
