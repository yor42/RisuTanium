STATUS: PLAN READY

## Summary
- Three new optional config-root fields: `irisToolRounds`, `irisCardLimit`, `irisHigherLimits`.
- One reader/setter module, modelled on `process/utility/toolRounds.ts`; two rows under `acc.irisEnabled`, shown only while Iris is on; carriage identical to `utilityToolRounds`.
- Effective value = clamp(stored, MIN, toggle===true ? MAX : DEFAULT). Absent or garbage reads as 25 rounds and 3 cards. Reads never write. Turning the toggle off writes only the toggle (MC-14191, MC-350).
- Iris sets `loop.maxRounds` and a per-run card limit. The cap banner names the capped run's own limit. Continue starts a fresh loop at the limit in force then (MC-13230 item 3).
- Critical contract (persisted format):
  - `.bin` export drops the fields and names them in a new leave-out kind `irisLimits`;
  - `.bin` import keeps this device's values;
  - settings-only `.rtb` carries them;
  - store2 and full `.rtb` carry them verbatim.
  - Gate 2: `opus-reviewer`.
- No migration needed.
- Card range 1..10 is a design choice: MC-13895 gives the upper bound to the designer and Gate 1.

## Requirements and scope
- In scope (MC-14191/MC-14192):
  - rounds: default 25, range 4..250;
  - card limit: default 3;
  - one toggle gates any value above 25 or 3; toggle off clamps reads and keeps stored numbers;
  - placement under `irisEnabled`, shown only while it is on;
  - backups as for `utilityToolRounds`.
- Out of scope, deferred by MC-14190: per-proposal caps (10/5/100k), the pending-delete and pending-create limits (MC-13895), anything in Utility. No model-facing text changes: the afterCap note in `iris.ts` and the sink refusal in `irisclient.ts` name no number.

## Approach and stages
### S1, model: new `src/ts/iris/irisLimits.ts`
Constants:
- `IRIS_TOOL_ROUNDS_DEFAULT = TOOL_LOOP_MAX_ROUNDS` (25), `_MIN = 4` (as Utility, MC-13253), `_MAX = TOOL_ROUNDS_MAX` (250);
- `IRIS_CARD_LIMIT_DEFAULT = 3`, `_MIN = 1`, `_MAX = 10`.

Readers (never throw, never write):
- `irisHigherLimitsOn(db)`: `db?.irisHigherLimits === true`. Any other value counts as off (fails closed).
- `readIrisToolRounds(db)` / `readIrisCardLimit(db)`:
  - not a finite number → DEFAULT;
  - else `Math.trunc` and clamp to [MIN, on ? MAX : DEFAULT].
  - Values below the default are honoured with the toggle off.

Setters `setIrisToolRounds(v)` / `setIrisCardLimit(v)`. Refusals in this order, each changing nothing:
1. `'out-of-range'` (not a safe integer, or outside MIN..MAX);
2. `'needs-opt-in'` (v > DEFAULT and the toggle is not on);
3. `'restoring'`;
4. `'read-only'`.

On success: assign the key, then `requestSaveNow()`, exactly as `setToolRounds` does.

The toggle has no setter. It is a plain `check` row with `bindKey: 'irisHigherLimits'`, like `acc.irisEnabled`, so it writes only itself.

### S2, enforcement and UI
- `irisSession.svelte.ts` `runRequest`:
  - after `newToolLoop(signal)`, set `loop.maxRounds = readIrisToolRounds(DBState.db)` and capture `const cardLimit = readIrisCardLimit(DBState.db)`;
  - the sink tests `>= cardLimit`, and `MAX_UNDECIDED_CARDS` is removed.
  - Send and Continue each read the setting once, when their loop starts.
  - Lowering the limit drops no card; new proposals are refused until the undecided count is below the limit.
- Banner:
  - new `irisSession.capRounds: number | null`, set to `roundLimitOf(loop)` in the `loop.capped` branch and cleared in `clearCapped` and `resetView`;
  - `IrisSheet.svelte` and `IrisModal.svelte` use `irisSession.capRounds ?? TOOL_LOOP_MAX_ROUNDS` instead of the hard-coded constant.
  - Continue is otherwise unchanged.
- Rows in `accessibilitySettingsData.ts`, between `acc.irisPersona` and `acc.irisDeleteAll`:
  - `acc.irisLimits`: `custom`, `componentId: 'IrisLimitsSetting'`, `condition: ctx.db.irisEnabled === true`;
  - `acc.irisHigherLimits`: `check`, `bindKey: 'irisHigherLimits'`, `labelKey: 'settingsShellInputIrisHigherLimits'`, `helpKey: 'irisHigherLimits'`, same condition.
  - Numbers come first, so the needs-opt-in text can point at the toggle below them.
- `inputShellSettingsData.ts` places both with `plain(...)` at the same spot: hints `settingsShellInputIrisLimitsHint` and `settingsShellInputIrisHigherLimitsHint`.
- New `src/lib/Setting/Pages/IrisLimitsSetting.svelte`, registered in `customComponents.ts`. Two number inputs on the `ToolRoundsSetting.svelte` pattern: each shows the effective value, its `onchange` calls the setter, and a refusal shows an alert and restores the input. Its `max` follows the current ceiling.
- Number row type: `SettingType 'number'` exists (`types.ts`) but is not used here. Its `options.max` is static and `setValue` cannot report a refusal.

### S3, carriage: every file
1. `database.svelte.ts`: three optional fields, documented like `utilityToolRounds`.
2. `backuplocal.ts`:
   - delete the three keys on `plain` beside `delete plain.irisEnabled`;
   - `irisLimitsLeftOut(db)`: any of the three `!== undefined`, whatever the value;
   - `confirmOmitIrisLimits` (`language.backupIrisLimitsConfirm`), inserted in `perKind` after `confirmOmitIrisHistory`;
   - pass `irisLimits` to `binLeaveOutSummary`;
   - change the comment "seventeen" to "eighteen".
3. `binLeaveOut.ts`: entry `{ kind: 'irisLimits', count: 1 }`, input `irisLimits: boolean`, pushed after `irisHistory`, in per-kind order.
4. `dataLeaveOutSheet.ts`: `case 'irisLimits'` adds `settingsShellDataLeaveOutIrisLimits` to `appItems`; `leftOutKindLabels` returns `settingsShellDataKindIrisLimits`.
5. `rtb/settingsFields.ts`: `IRIS_FIELDS` with the three names, spread into `SETTINGS_FIELDS`; rules `num`, `num`, `bool`.
6. `storeImport.ts`: `pageIrisLimits(db)` (verbatim `toPlainJson` of each key that is present), passed in both request literals (stream and whole).
7. `store2/legacy/importTree.ts`: three `ImportRequest` `JsonValue` fields. `applyImportOverlay` deletes the file's keys, then sets the page's values. Add the names to the `Pick`s of `applyImportOverlay` and `prepareImport`.
8. `store2/legacy/importStream.ts`: the `StreamPrepareRequest` `Pick`.
9. `en.ts` plus all 7 locales.

## Expected files
- New: `src/ts/iris/irisLimits.ts`, `src/lib/Setting/Pages/IrisLimitsSetting.svelte`, the new tests below.
- Modified:
  - `database.svelte.ts`, `irisSession.svelte.ts`, `IrisSheet.svelte`, `IrisModal.svelte`
  - `setting/{accessibilitySettingsData,inputShellSettingsData,customComponents,dataLeaveOutSheet}.ts`
  - `drive/{backuplocal,binLeaveOut,storeImport}.ts`, `drive/rtb/settingsFields.ts`
  - `store2/legacy/{importTree,importStream}.ts`
  - `lang/en.ts` plus `ko, cn, zh-Hant, ja, vi, de, es` (translator, MC-058)
  - existing tests: `irisSettingsRows.test.ts` (count 3→5 and order), `binLeaveOut.test.ts`, `dataLeaveOutSheet.test.ts`.
- en keys. Draft English; the final wording follows the ui-copy skill.
  - top level:
    - `settingsShellInputIrisToolRounds`, `settingsShellInputIrisCardLimit`, `settingsShellInputIrisLimitsHint`
    - `settingsShellInputIrisHigherLimits` ("Allow higher Iris limits")
    - `settingsShellInputIrisHigherLimitsHint`, which must state: replies can take longer and send more requests to your model, at higher cost; off returns to 25 and 3 and keeps your numbers
    - `settingsShellDataLeaveOutIrisLimits`, `settingsShellDataKindIrisLimits`, `backupIrisLimitsConfirm`
  - `help.irisHigherLimits`: same text as the hint, as `irisPrivacy` matches `settingsShellInputIrisHint`
  - `iris.limits.{outOfRange(min,max), needsOptIn(max), restoring, readOnly}`

## Invariants and compatibility
- I1: Reads never write. A result is always in [MIN, MAX], and never above the DEFAULT unless the toggle is `=== true`.
- I2: Only the setters write the numbers, and only valid ones. The toggle row writes only the toggle.
- I3: No `.bin` database entry has the fields. A `.bin` import keeps the page's values verbatim (junk included) and never takes the file's; a boot import installs none.
- I4: Store2 and full `.rtb` keep the fields verbatim. A settings-only `.rtb` carries kind-valid values and applies them as stored; they are read clamped.
- I5: With nothing stored the behaviour is today's: 25, 3, banner 25, and Utility is untouched.
- Migration (MC-350): none. The fields are new, optional and absent by default, and absent reads as today's fixed constants. Readers never rewrite stored data. Store2 keeps config-root keys it does not partition.
- Upstream (MC-175/223/774): no equivalent field; the export leaves the fields out and names them before the writer opens. Declining writes nothing.

## Acceptance scenarios
- A1: Nothing stored → loop limit 25, card limit 3, banner 25.
- A2: Toggle on, rounds 40 → the loop caps at 40, the banner names 40, Continue gives a fresh loop at 40.
- A3: Toggle off, stored 100 and 7 → effective 25 and 3; the stored values are unchanged afterwards.
- A4: Toggle on, cards 5 → five deliveries accepted, the sixth refused.
- A5: The setter refuses 40 with the toggle off (needs-opt-in), 3, 251 and 40.5 (out-of-range), and anything while restoring or read-only; nothing is stored.
- A6: The rows show only while `irisEnabled === true`, between persona and delete-all.
- A7: A `.bin` export with any field stored names `irisLimits` in the sheet, the per-kind prompt and the result labels; the written entry lacks all three keys; nothing stored → nothing asked.
- A8: A `.bin` import whose file holds `irisToolRounds: 7` ends with the page's 40.
- A9: A settings-only `.rtb` writes and restores all three; a file without them changes nothing.
- A10: Store2 reload keeps the values verbatim, and the setter marks the page dirty.

## Required tests
Pre-fix base for every reproducer: c1ae63c43 (worktree HEAD).

| id | scenario | class | pre-fix expected failure | fixture |
|---|---|---|---|---|
| T1 `iris/tests/irisSession.svelte.test.ts` L1 | A2 | regression reproducer, DESIGNED, NOT DEMONSTRATED | `roundLimitOf(h.requests[0].args.toolLoop)` is 25, expected 40 | existing `h.db` harness, toggle true and rounds 40 |
| T2 same file, L2 | A4 | regression reproducer, DESIGNED, NOT DEMONSTRATED | `deliver(p4)` returns false, expected true | existing `runWith`/`proposalOf` |
| T3 same file, L3 | A1, A3 | compatibility guard (passes before and after) | n/a | stored 100 and 7 with the toggle false or absent: limits 25 and 3, `h.db` unchanged |
| T4 `IrisSheet.svelte.test.ts` and `IrisModal.request.svelte.test.ts` | A2 | regression reproducer, DESIGNED, NOT DEMONSTRATED | the banner shows `toolLoopLimit` with 25, expected 40 | the T-UI4 flow plus db fields |
| T5 `iris/tests/irisLimits.test.ts`, readers | A1, A3 | new-rule guard (missing module before the fix; no reproducer claim) | n/a | absent, `'x'`, NaN, Infinity, null, 2, 10, 40.5, 100, 400; toggle `'true'`, 1, false, true; frozen db |
| T6 same file, setters | A5 | new-rule guard | n/a | mocks as in `toolRounds.svelte.test.ts` |
| T7 `drive/tests/binExportIrisLimits.svelte.test.ts` | A7 | regression reproducer, DESIGNED, NOT DEMONSTRATED | the written entry `hasOwn('irisToolRounds')` is true (the key leaks into the `.bin`) | `binExportToolRounds` harness; page values as the setter stores them (MC-329) |
| T8 `drive/tests/binImportIrisLimits.svelte.test.ts`, whole and stream arms | A8 | regression reproducer, DESIGNED, NOT DEMONSTRATED | the profile holds the file's 7, not the page's 40 | file key written by the legacy block encoder, as in `binImportToolRounds` |
| T9 `drive/tests/rtbSettingsIrisLimits.test.ts` | A9 | regression reproducer, DESIGNED, NOT DEMONSTRATED | the real writer's records lack `irisToolRounds` | as `rtbSettingsToolRounds` |
| T10 `storage/tests/irisLimitsPersist.svelte.test.ts` | A10 | verbatim part: compatibility guard (before and after); dirty part: new-rule guard | n/a | as `toolRoundsPersist` |
| T11 additions to `binLeaveOut.test.ts` and `dataLeaveOutSheet.test.ts` | A7 | new-rule guard | n/a | pure |
| T12 `irisSettingsRows.test.ts` and new `IrisLimitsSetting.svelte.test.ts` | A5, A6 | new-rule guard | n/a | condition, bindKey, order; refusal texts; stored 100 with the toggle off shows 25 |
| T13 existing `localeParity` | keys | compatibility guard | n/a | 7 locales |

The pre-fix failures of T1, T2, T4, T7, T8 and T9 must be demonstrated through existing entry points only: the stated assertion fails, not an import error.

## Mutants to kill
- M1: the reader ignores the toggle → T5, T3.
- M2: the toggle check becomes truthy → T5.
- M3: the reader writes back → T5 (frozen), T3.
- M4: the needs-opt-in check is dropped → T6.
- M5: the opt-in test uses `>=` DEFAULT → T6.
- M6: no `loop.maxRounds` → T1.
- M7: the sink is reverted to the constant 3 → T2.
- M8: the card limit is read raw → T3.
- M9: the banner keeps `TOOL_LOOP_MAX_ROUNDS` → T4.
- M10: one export `delete` is removed (`irisCardLimit`) → T7.
- M11: `irisLimitsLeftOut` checks only rounds → T7 (only the card limit stored).
- M12: the overlay keeps the file key → T8.
- M13: the overlay does not set the page value → T8.
- M14: `irisHigherLimits` is dropped from `IRIS_FIELDS` → T9.
- M15: the sheet case is dropped → T11.
- M16: the row condition is always true → T12.

## Risks and trade-offs
- Persisted format spans several seams (two `storeImport` literals and three `Pick`s). T8 runs both arms.
- Up to 250 rounds and higher cost sit behind the toggle; the hint states the risk.
- The toggle row writes without the restore and read-only refusals, like every check row (`irisEnabled`). Accepted for consistency: a restore overwrites a stray write.
- Card max 10: at most 10 frozen cards of up to 100k characters (~2 MB). Gate 1 may revise it (MC-13895).
- `irisSettingsRows.test.ts` expectations change on purpose.

## Premises
- P1, REOPENED: Iris sets no `maxRounds`; `MAX_UNDECIDED_CARDS = 3`; the banner hard-codes 25 (`irisSession.svelte.ts` `runRequest`; `IrisSheet.svelte` and `IrisModal.svelte` `fillLang`).
- P2, REOPENED: `roundLimitOf` honours `maxRounds` up to 250, and `beginToolRound` reads it (`toolLoop.ts`).
- P3, REOPENED: the carriage sites come from a non-test grep for `utilityToolRounds` in `src/ts`, complete for the listed files.
- P4, REOPENED: `irisEnabled` is dropped silently and is not in `SETTINGS_FIELDS`. The new fields follow MC-14192 instead.
- P5, INHERITED from the `toolRoundsPersist` S-T14 comment: store2 keeps unpartitioned config-root keys verbatim; T10 rechecks this. The full `.rtb` is not allowlist-based; inferred because no rtb file other than `settingsFields.ts` names `utilityToolRounds`.
- P6, REOPENED: `'number'` rows have a static `max` and no refusal channel (`types.ts`).
- P7, REOPENED: MC-13895 leaves the upper bound to the designer and Gate 1. MC-13230 item 3 keeps Continue at the effective limit.

## Open items
- O1, records, not product: MC-14190 is tagged `Kind: scope cut`, so under MC-14060 it is background, yet it is the entry that carries the 4..250 range.
  - The plan rests on MC-14191 (product ruling; presupposes both settings and their defaults), MC-13230 and MC-13895; 4..250 is adopted to match Utility.
  - Suggestion: split MC-14190 into a `Kind: product ruling` part (the settings and range) and a `Kind: scope cut` part (the deferred caps).
- O2, Gate 1 check: card range 1..10 (0 would be an unruled "suggestions off").
