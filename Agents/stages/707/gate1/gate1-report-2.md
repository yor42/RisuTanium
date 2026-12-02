[REJECT]

# Gate 1, #707 spec revision 4 (PRESET_TEMPLATE_SPEC.md), round 2

Reviewer: opus-reviewer, fresh and independent. I did not write the spec and did not review round 1. Date 2026-12-02.

## Summary

- **S1 to S3 are fixed.** I checked each one at source on `e7029c078`.
- **S4 is fixed for long-text (LT) fields and for the tier question,** and stage c is honestly Tier 1.
- **One new SUBSTANTIVE finding (N1, fix-in-this-PR, small).** Section 4.3 now settles the capture rule for the expected-item guard. For single-line composition gates (`name`, and stage b's `defaultText`), that rule ties the anchor to the gate's hold, not to the browser composition.
  - The real gate's `flush` ends the hold while the browser composition goes on (`toggleBuilderModel.ts:260-268`).
  - The gate's `end` then writes with no anchor, so the write passes "the item the card displays", and the guard compares that item with itself.
  - Result: in the exact T-F13 case the spec names for `name` (a flush in mid-composition, then a reorder), the guard does nothing. No named test drives a gate through that case.
- **The fix is one rule sentence and one test case.** The mechanism does not need to change.
- MC-6690 and MC-6691 are taken as given and not re-litigated.
- Eight EDITORIAL findings follow.

Snapshot:
- Worktree `C:\Projects\RisuAI\.claude\worktrees\707-spec`, HEAD `e7029c078`.
- Dirty: `docs/design/studio/PRESET_TEMPLATE_SPEC.md`, the revision under review. `Compare-Object` against the designer's `PRESET_TEMPLATE_SPEC.r4b.md` shows 0 differing lines.
- Untracked: `Agents/stages/707/` (`SIZING.md` is identical to `SIZING.r4b.md`) and `Agents/mc/707-spec.md`.
- Source was read with Read and Grep. One scratch node diagnostic was run (Evidence). No vitest and no `pnpm check`: this is a spec-only review and no code changed.

## Round 1 findings: verification at source

### S1, RESOLVED

What the spec now says:
- Section 5 "Value kind" and 4.8: `cloneValue` copies every element that is not a string or a number through `toPlainJson`, with no branch on shape.
- `isPromptItemList` catches `CodecInputError`.

Checks:
- Today's body maps every such element to `[item[0], item[1]]` (`fieldAccess.ts:138-143`).
- `toPlainJson` throws only on a bigint or a cycle. It turns an `undefined` array element into `null`, `-0` into `0` and a non-finite number into `null` (`normalize.ts:35-93`).
- `parseFieldValue` asks `valueMatchesKind` before `cloneValue` (`historyModel.ts:425`). A predicate that catches the throw therefore keeps the parser from throwing.
- Existing kinds are unchanged:
  - A text list and a number list have no element that takes the new branch (`isNumberList` requires finite numbers, `:81-83`).
  - A bias row `[string, finite number]` copies to an equal row. `-0` becomes `0`, and `valuesEqual` compares row elements with `===` (`:126-134`).
- `cloneValue` callers checked (Grep, non-test): `presetTarget.ts:167, 509, 526`, `studioSetters.ts:181, 390, 604, 989` and `historyModel.ts:425`. Every caller passes a value that has already passed `valueMatchesKind`, or a recorded value that did.
- Tests: T-a4 names `null`, `true`, `[1, 2, 3]`, a string and a nested object, each carried through a read, an edit of another item, a move and an undo. M-a9 is killed by `true` and `[1, 2, 3]`, and `null` also throws under it. T-a5 has the `-0` CG.

Residual edge cases (non-finite numbers, holes, a list the codec refuses): E-n1 and E-n2.

### S2, RESOLVED

The spec now says the writer does not normalize (2, 4.6, 5 "Adapter").

Checks:
- `assignOp` assigns `cloneValue(op.value.value)` for a key-less row and `null` for `unset: 'null'` (`presetTarget.ts:504-521`). No normalization runs on the adapter path.
- `normalizePromptTemplate` callers (Grep, non-test): load (`database.svelte.ts:206, 537`), the active preset's slot copy built from `db` (`:2374`), `setPreset` (`:2669`) and the import paths (`:2930, 2965, 2980, 3000`). None of them writes back into `db.promptTemplate` from a Studio edit, and none touches an inactive slot outside a switch or an import.
- The recorded `after` is `cloneValue(input)` (`studioSetters.ts:390, 400`). The live reading is `cloneValue(raw)` (`presetTarget.ts:166-167`). Both are plain JSON, so the equality the replay precondition relies on holds.
- The designer's claim that a normalizing writer would rewrite carried values is confirmed: an unknown plain role becomes `system` and an unknown cache role becomes `all` (`database.svelte.ts:3030-3048, 3063, 3076`).
- No loss of upstream data (MC-175, MC-350):
  - Studio carries what it reads.
  - The only thing the plain copy drops is what the store2 codec's `jsonPlain` normalization drops at save anyway (`normalize.ts:10-12`).
  - The page save keeps normalizing the active slot copy, as today.
- Tests: T-a4's value-domain case (undo and redo over `'narrator'`/`'char'`, stored value equal to the recorded value) kills the retargeted M-a2.

### S3, RESOLVED

The registry row is now `editWhenAbsent: false`.

Checks:
- `buildFieldEdit` refuses an absent `before` when the flag is false (`studioSetters.ts:394`). The editField intents `text`, `value` and `field` all go through `buildFieldEdit` (`ownerHistory.svelte.ts:1159-1164`).
- `readPath` returns `{ had: false }` for absent, `null` and a string on a row with no `keepForeign` and a non-object `absent` (`presetTarget.ts:166-181`).
- `sessionEdit` runs the caller's builder and never reads the flag (`:991-1027`).
- Registry rules: `false` on a new row is allowed (`fieldRegistry.ts:25-33`). The only constraint is that `keepForeign` requires `true`, and this row has no `keepForeign`. Character rows already use `false` (frozen test `:14-25, 75, 77`). F-e does not constrain the flag (`:383-387`).
- Layering adopted from round 1: the card port's `null` reading drops a held LT write (`fieldWrite.ts:69-73`).

Note: T-a7's bare `editField` case passes on the pre-stage base (E-n4).

### S4, RESOLVED for LT fields and the tier; gates: see N1

LT capture rule checked against the controller and the field:
- The controller sets `composing` at `compositionStart` or at a composing `input`, and reads `base` when a write becomes owed (`fieldWrite.ts:95-109`).
- `flush` commits without ending the composition (`:119-122`).
- A landed write re-reads `base` (`:84-89`).
- `LongTextField` wraps `compositionstart`, `compositionend`, `input` and `blur` in `around` (`LongTextField.svelte:684, 817-822`). `settle` calls `oncomposing` after the handler has run (`:596-611`).
- So the anchor rule holds for LT fields:
  - The anchor is set at the first composing edge.
  - It is replaced by the written item after a flush.
  - It stays live through the final commit, and is cleared by `oncomposing(false)` after that commit.
- T-a11's LT guard case kills M-a10. After the flush, the next composing input re-reads `base` from the item now at the position, so only the anchor can refuse the write.

Tier: stage c no longer owns a data-integrity guard.
- Its remaining risks are UX failures: a drag that aborts with no write if the flush ordering is wrong (M-c5), or a drop refused when the expected item is read before the flush.
- `docs/workflow/gates.md:11-15`: Tier 1 is "contained logic or UI". The escalation clause in section 7 (any change to the guard, `fieldWrite.ts`, `LongTextField.svelte` or the adapter makes the stage Tier 2) is the right safety valve.

## Findings

### N1 SUBSTANTIVE, fix-in-this-PR (stage a; spec 4.3 "Which item a write addresses", T-a11, T-F13): the gate anchor follows the hold, not the composition

The spec's rule for gates (4.3): "For a composition gate the card's own `compositionstart` or composing `input` handler sets the anchor when the gate starts holding; the gate's write passes it and clears it."

The gate it relies on (`createCompositionGate`, `src/ts/studio/toggleBuilderModel.ts:241-269`):
- `flush()` writes the held value and sets `composing = false` (`:260-268`).
- `end(value)` always writes `value`, held or not (`:255-259`).
- After a flush, a still-composing `input` (`isComposing` true) holds again (`:247-251`).

Unlike the LT controller, whose `flush` keeps `composing` (`fieldWrite.ts:119-122`), a gate flush ends the hold while the browser composition continues. Under the stated rule, a `name` composition that is flushed in mid-composition and then meets a reorder takes one of two paths:
- **No further composing input before `compositionend`.** The anchor was cleared at the flush write. `end(value)` is then an "other write" and passes the card's displayed item, which is the new item at that position. The guard compares that item with itself and lets the write through.
- **A composing input after the reorder.** The gate "starts holding" again, so the anchor is re-captured from the new item at the position. The final write passes it and lands.

Either way, the guard does not refuse the write. This is the T-F13 scenario as the spec states it: "A text or name write held through a reorder (a composition, a flush in mid-composition) lands on the item now at its old position". Section 6 lists T-a11 as its guard.

T-a11 covers this only for LT:
- Its guard case and its "after a mid-composition flush" case drive an LT text field.
- Its `name` case only checks that the flush lands (M-a11).
- A build that implements the gate rule as written passes every named test.
- M-a10 restricted to gates is not killed, because no test exercises the gate guard.

Impact:
- What gets written depends on whether the re-rendered input's DOM value is the old composed text or the new item's name. I did not determine this (UNCERTAIN; it depends on the card's binding).
- The rule itself is a logic defect in a guard the spec presents as settled and gated in stage a. Stage b adds a second gate field, `defaultText`, which the prompt builder reads (P1).
- Reaching it needs a composition that outlives the structural op's blur step (a flush from outside the section, or an outside reorder), so it is narrow in practice. It is still the defence-in-depth case the guard exists for.

Required fix (small; the mechanism is unchanged):
- In 4.3, give gates the LT lifecycle:
  - The anchor is set at `compositionstart`, or at the first composing `input` when no anchor exists.
  - After a gate write lands (a flush included), the anchor is replaced by the item as written, and it is not re-captured while the browser composition lasts.
  - The anchor is cleared only after the write made at `compositionend` or blur.
  - `end` passes the anchor whenever one exists.
  - Equivalent: the card tracks the browser composition (`compositionstart`..`compositionend`/blur), not `gate.composing`.
- Add to T-a11 a gate guard case: a `name` composition in a field that is not `document.activeElement`, then a mid-composition flush (`flushStudioFields`), then an outside reorder that puts another item at its position, then `compositionend`. Assert that the write is refused `precondition` and the other item is unchanged.
- Name M-a10 (or a new M-a13: "the gate anchor is cleared at a flush write") as killed by that case.
- The `defaultText` gate in stage b then reuses the same helper (see E-n6).

### E-n1 EDITORIAL: non-finite numbers and holes escape the plain domain

- The planned `cloneValue` keeps every number element as it is. A top-level `NaN` entry therefore stays `NaN`, while `isPromptItemList` judged the `toPlainJson` copy, where it is `null`.
- `valuesEqual` then compares `NaN === NaN`, which is false. The consequences:
  - Every undo and redo on such a list is refused "changed elsewhere".
  - A no-op edit records a step.
  - `sameFieldRead` reports the template changed around every replay.
- `Array.prototype.map` keeps holes, and `valuesEqual`'s `every` skips them.

Executed diagnostic (scratch; the planned body with JSON semantics standing in for `toPlainJson`):
- The copy of `[NaN, {...}]` is not `valuesEqual` to a second copy (`false`).
- The copy of a holey list keeps the hole (`0 in c` is `false`) and is reported equal to `[null, ...]`.

Reachability is low: store2's `jsonPlain` turns `NaN` into `null` at save, and holes do not survive a decode.

Fix: say that for this kind, an element that is not a string or a **finite** number goes through `toPlainJson`, and that the copy walks indices (a hole becomes `null`). Existing kinds stay identical, because their numbers are finite.

### E-n2 EDITORIAL: a list the codec refuses has two contradictory UIs, and its catch has no test

- Section 5 "Adapter" says a list the kind cannot read keeps the note and the classic button.
- Section 5 "Mount" says the Prompt section renders the component for a template that reads as a list, "the switch row otherwise".
- `readPath` reads such a list as `{ had: false }` (`presetTarget.ts:166-181`), and `templateEnable` builds `[]` "only while the path reads not set". Taken literally, the switch would be offered and would replace the stored array with `[]`. Its undo writes `null`, not the array.
- Reachability is near zero: the store2 codec refuses a bigint or a cycle at save.

Fix:
- State "the switch row only when the stored value is not an array". `templateEnable` refuses while the raw value is an array.
- Add a named case for the `isPromptItemList` catch (a bigint or cyclic entry reads as not of the kind, shows the note and the button, and the reader does not throw), with a mutant that removes the catch.

### E-n3 EDITORIAL: the sizing packet points at the scratch copy

`SIZING.md:3` says the spec under sizing is `PRESET_TEMPLATE_SPEC.r4b.md` "in the session's scratch folder". The repository spec is now that file. Point at `docs/design/studio/PRESET_TEMPLATE_SPEC.md`.

### E-n4 EDITORIAL: T-a7's refusal case is a mutant-backed guard, not a reproducer

- On the pre-stage base, the bare `editField(owner, 'presetPromptTemplate', list)` is refused because the path is unknown. The case passes before and after.
- Its evidence is M-a12, which is correctly named. Label the refusal sub-case as CG, falsified by M-a12. The switch assertions remain the RR part.

### E-n5 EDITORIAL: R1 should exercise stage a's IME path

- Stage a ships the structural flush and the anchors.
- On the Note 9, GBoard composes every word, so on the primary platform every typed write is a held write.
- The only device rows with IME typing near a reorder are R3 and R6, both in stage c.

Add to R1: type in a card's text with the soft keyboard up, then move or remove another card by button. Expected: one structural step, and the text stays on its own item.

### E-n6 EDITORIAL: stage b adds two held-write fields with no guard test

- Stage b says it "adds no guard code". But the `defaultText` gate and the `innerFormat` LT field are new held writes whose anchors the card wires, and no T-b test drives either through a reorder.
- After N1's fix, state that stage b reuses the stage-a anchor helper unchanged.
- Add one T-b2 case per new held field: a composition held through an outside reorder is refused.

### E-n7 EDITORIAL: T-a9 has no mutant

T-a9 (real save hook marks on `db` and on a slot) is a CG with no mutant. That is acceptable for a CG, because the adapter is unchanged. A one-line mutant would make it evidence rather than a pass-before-and-after guard: for example, the writer assigns into `$state.snapshot` of the holder.

### E-n8 EDITORIAL: one line in section 1 understates the gate

The section 1 row on the long-text controller does not mention that the single-line gate behaves differently on `flush` (it ends the hold). Add a row for `createCompositionGate` (`toggleBuilderModel.ts:241-269`), since N1 depends on it.

## Rebuttals from the previous round

The designer rebutted nothing; every round 1 finding is marked ADDRESSED (`design-report-r4b.md`). Per finding:
- S1, S2 and S3: verified ADDRESSED at source.
- S4: ADDRESSED for LT and the tier, with N1 open for gates.
- E1 to E12: spot-checked as present in the spec.
  - E1 and E2: section 11 rows VERIFIED.
  - E3: consumers named in 4.8.
  - E4: wording in 4.3, T-a6 keystroke timing, R6.
  - E5: first `{{slot}}` in 4.4, T-c1.
  - E6: row 24, section 3.
  - E7: rows 11 and 36.
  - E8: R1 picker.
  - E9: T-a2 both directions.
  - E10: T-a6 page bound.
  - E11: T-a11.
  - E12: `templateSetFields` with the patched keys only; type change carries `name`.
- Parity count re-added: 15 + 6 + 12 + 3 = 36, and every row 1 to 36 is assigned exactly once. COMPLETE against the table; I did not re-read the classic files this round.

## Plan-level checks (whole plan)

- **Critical contracts in stage a:**
  - The `FieldValue` union is widened. Readers narrow with their own predicates.
  - `valuesEqual` and `cloneValue`: CG on every kind (T-a5). Focus consumer: `historyFocus.ts:57-60`, the T-a5 focus case, M-a3.
  - Dirty tracking: unchanged adapter, T-a9 (CG).
  - Persisted read/write: `presetTarget.ts` unchanged and verified sufficient (`:448-468, 504-521`).
  - Rule K for `sessionEdit`: `isOpAllowedFor` is a set-path membership check (`historyModel.ts:511-514`).
- **Stage split, models and Gate 2 reviewers:**
  - a: Tier 2, Opus, opus-reviewer, plus its own Gate 1 for the retention cap. Correct.
  - b and c: Tier 1, Sonnet. Acceptable under the section 7 escalation clause.
- **History-core slot:** stage a only. Stage b touches no core file. Stage c touches `windowHost.svelte.ts` (export only), which is not core. The frozen test and `presetPaths.test-helpers.ts` belong to stage a. Correct.
- **Device rows:** R1 (a), R2 (b), R3 to R6 (c). Synthetic data, Fold 7 untouched, Tab S9 asked. See E-n5.
- **Locales (MC-058):** stage a adds 2 keys, stage b none, stage c 16. Each stage that adds keys carries all 7 locales and localeParity. Korean is a proposal only.
- **Test classes:** RRs are labelled DESIGNED, NOT DEMONSTRATED and are mutant-backed. T-a7 needs relabelling (E-n4).

## Simpler path (advisory, MC-777)

- N1 comes from having two hold mechanisms with different `flush` semantics (the LT controller keeps the composition, the gate ends it), each wrapped by its own anchor rule.
- A simpler, uniform rule removes the class: one small card helper that tracks the **browser** composition (`compositionstart` to `compositionend`/blur) for every held field. It sets the anchor once, follows each landed write and clears after the final write. It is then the only `expected` source while a composition is live. This is one rule instead of two, and it needs no change to `fieldWrite.ts`, `LongTextField.svelte` or the gate.
- Otherwise none found. The whole-list `set` mechanism and the S2 "no normalizing writer" choice are the simpler options, and I agree with them.

## Open items

- The retention cap kind and number stay with stage a's Gate 1 (technical).
- N1's impact depends on the card's input binding (whether a re-render rewrites the DOM value during a composition). This is UNCERTAIN and not needed for the fix.
- This is the second consecutive substantive `[REJECT]` on this spec. Per AGENTS.md, the mechanism should be reconsidered at the second rejection. N1 does not implicate it: the whole-list step and the guard design stand, and only the gate lifecycle sentence and one test change.

## Evidence

Source read (Read/Grep, `e7029c078`, reasoning):
- `fieldAccess.ts:1-160`
- `normalize.ts:1-172`
- `historyModel.ts:212-237, 400-426, 511-536`
- `presetTarget.ts:120-209, 440-589`
- `studioSetters.ts:360-430`
- `ownerHistory.svelte.ts:296-386, 975-1034, 1130-1204`
- `fieldRegistry.ts:1-84`
- `fieldRegistry.frozen.test.ts` (Grep: rows and F-e, `:1-160, 379-387`)
- `presetFields.ts:505-559`
- `historyFocus.ts:40-70`
- `fieldWrite.ts:1-134`
- `LongTextField.svelte:580-714`, plus Grep for `oncomposing` and the `controller.*` handlers (`:58, 83, 602, 613, 817-822`)
- `toggleBuilderModel.ts:225-280`
- `database.svelte.ts:3026-3083`
- Grep `normalizePromptTemplate` (10 hits, 9 non-test sites)
- Grep `cloneValue(` / `valuesEqual(` (non-test, 20 hits; 3 unrelated local functions in `pluginListMerge.ts` and `mergePreview.ts`)
- Grep `editWhenAbsent` (non-test enforcement only at `studioSetters.ts:394`)
- `docs/workflow/gates.md:1-27`

Execution:
- `node C:\Users\yor42\AppData\Local\Temp\risu-b715\707-spec\g1r2-clone-diag.mjs` (exit 0) printed:
  `NaN entry: copy [null,{"type":"plain"}] equal to itself copy: false`
  `hole kept by map: false equal to [null,...]: true JSON of plain: [null,{"type":"plain"}]`
- The diagnostic uses the planned `cloneValue` shape, with `JSON.parse(JSON.stringify())` standing in for `toPlainJson`, whose number and array rules it matches (`normalize.ts:48, 73-79`). The first line's JSON print shows `null` for the `NaN` that is actually held. This is a diagnostic, not a test of the build.
- `git diff --stat`: 1 file, +252/-139 (the spec).
- `Compare-Object` spec vs `.r4b.md`: 0 differences. `SIZING.md` vs `SIZING.r4b.md`: 0 differences.

## Artifacts

- This report: `C:\Users\yor42\AppData\Local\Temp\risu-b715\707-spec\gate1-report-2.md`.
- `C:\Users\yor42\AppData\Local\Temp\risu-b715\707-spec\g1r2-diff.txt`: the revision 3 to 4 diff, captured for reading.
- `C:\Users\yor42\AppData\Local\Temp\risu-b715\707-spec\g1r2-clone-diag.mjs`: the scratch diagnostic.
- No repository file was written. No git or index write was made.
