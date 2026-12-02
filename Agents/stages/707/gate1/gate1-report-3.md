[EDITORIAL]

# Gate 1, #707 spec revision 4 (PRESET_TEMPLATE_SPEC.md), round 3

Reviewer: opus-reviewer, fresh and independent. I did not write the spec and did not review rounds 1 or 2. Date 2026-12-02.

## Summary

- **N1 is fixed.** I checked it at source on `e7029c078`. Spec 4.3 now ties the gate anchor to the browser composition:
  - it is set at `compositionstart`, or at a composing `input` when no anchor exists;
  - it follows each landed write;
  - it is kept through `blur` and cleared at `compositionend` and at `focus`.
- The new rule covers the round 2 failure path. It is consistent with `createCompositionGate` (`toggleBuilderModel.ts:241-269`), the S4 wiring (`StudioPresetAdvancedForm.svelte:509-535, 663-664`) and `fieldFlush.ts:44-65`. `fieldWrite.ts`, `LongTextField.svelte` and the gate itself stay unchanged, and that holds up.
- **Mutants M-a13 to M-a16 are real.** I ran an executed diagnostic: a model of the gate edges over a verbatim copy of `createCompositionGate`. With rendering flushed after each change, each mutant is killed by its named case:
  - M-a14 only by (a)(ii);
  - M-a15 only by (b);
  - M-a16 only by (c);
  - M-a13 by (a)(i) and (a)(ii), and also by (b). The spec does not claim (i) and (ii) are the only ones.
- **The accepted limitation (a write let through onto a deep-equal item) loses no data** (MC-175, MC-350). The edit lands on an item whose content is identical, so the only possible difference is which of the two equal positions carries the edit. The step is undoable.
- **E-n1 to E-n8 are applied.** Round 2's S1 to S4 are not reopened by this revision. The stage-a critical contracts show no new defect: value kind, `valuesEqual`/`cloneValue`, dirty tracking and adapter writes.
- **There are no SUBSTANTIVE findings.** Five EDITORIAL findings need text corrections, which is why the token is `[EDITORIAL]`:
  - One is a test-text defect in stage b's T-b2 that must be corrected before stage b plans (E-r3-1).
  - One is a fixture rule T-a11 needs so that M-a13(i), M-a15 and M-a16 are really killed (E-r3-2).
  - One is a narrow hole that predates this spec, in the gate's stale `composing` (E-r3-3).

Snapshot:
- Worktree `C:\Projects\RisuAI\.claude\worktrees\707-spec`, HEAD `e7029c078`.
- Dirty file: `docs/design/studio/PRESET_TEMPLATE_SPEC.md` (diff against HEAD: +287/-140). `Compare-Object` against the designer's `PRESET_TEMPLATE_SPEC.r4c.md` shows 0 differing lines.
- Untracked: `Agents/stages/707/` (`SIZING.md` has 0 differing lines against `SIZING.r4c.md`) and `Agents/mc/707-spec.md`.
- This is a spec-only review: no vitest run and no `pnpm check`, because no application code changed.

## Findings

### E-r3-1 EDITORIAL (correction required before stage b plans; class: fix in this spec PR, wording): T-b2's `innerFormat` case cannot be refused at `compositionend` alone

The T-b2 text (spec section 7, stage b) says:
- A `defaultText` composition and an `innerFormat` composition are each flushed in mid-composition by `flushStudioFields('leave')`.
- Each then meets an outside reorder.
- "Each is refused `precondition` at `compositionend`."

For the LT field (`innerFormat`) this is false on a correct build:
- A landed flush sets `owed = false` (`fieldWrite.ts:84-89`).
- `compositionEnd` then calls `commit`, which returns at once while nothing is owed (`fieldWrite.ts:67-68, 110-113`).
- So nothing is written and nothing is refused.
- The "refused" assertion fails on the correct build, and M-b5 (the port passes the displayed item) survives, because no write is ever attempted.

T-a11's LT guard case already has the right shape: "then a composing `input` and `compositionend`". With a composing `input` after the reorder:
- `owed` and `base` are re-read from the item now at the position (`fieldWrite.ts:96-98`);
- the LT text check passes;
- only the anchor can refuse.

The mechanism is right and stage b wires the LT edges unchanged. Only the test text is wrong.

Fix: for the `innerFormat` case, say "then a composing `input` (the composed text written into the DOM value first) and `compositionend`", and note that `compositionend` alone writes nothing in an LT field after a landed flush. The `defaultText` gate case is correct as written, since the gate's `end` always writes (`toggleBuilderModel.ts:255-259`).

### E-r3-2 EDITORIAL (fixture rule; class: fix in this spec PR, wording): T-a11's gate cases need rendering flushed after each change, or three mutant kills and one correct-build pass depend on timing

Without an anchor, a field passes "the item the card displays" (4.3). Whether the card displays the post-change item before the next synthetic DOM event depends on the card's binding:
- A prop fed from an `{#each}` item is updated when the block effect runs, not synchronously.
- The round 2 binding question is related but different: the DOM value of the input is not the same thing as the displayed item used as `expected`.

Executed model (Evidence), with no render between the change and the next event:
- (c) fails on the **correct** build. The non-composing character passes the stale displayed item A', the live item is A'', and the write is refused.
- M-a16 then passes (c), so it is not killed.
- M-a13 survives (a)(i), and M-a15 survives (b). Each passes the stale displayed item, which no longer matches the live item, so the write is refused just as the correct build refuses it.
- Only (a)(ii) still kills M-a13 and M-a14 without a render, because `begin` reads the live list.

The (a)(i) assertion "the field then shows B's name" already presumes a render, but the rule is not stated.

Fix: add a third fixture rule to T-a11, also applied in T-b2: after every reorder or write, the test flushes rendering (`flushSync` or `await tick()`) before the next DOM event, so the card displays the post-change item.

Two smaller points:
- Say that the LT guard case's "A move puts B at A's old position" is an outside reorder (an in-place splice), as the gate case says. A move by section button runs the structural flush first, which would make the "no flush" variant and the "after a flush" variant the same case.
- Optionally list case (b) as also killing M-a13. The model shows it does; the spec's wording does not claim exclusivity, so this is cosmetic.

### E-r3-3 EDITORIAL (class: known-limitation unless the one-clause fix is taken): a gate can hold a non-composing write with no anchor

What the gate does (`toggleBuilderModel.ts:260-263`): `flush` returns early when nothing is held, and in that case it leaves `composing` true. The trigger:
- A `compositionstart` with no composing `input`, then a `blur` with no `compositionend`.
- For example, an IME that sets a composing region when the caret lands in a word, then loses focus untouched.

What follows:
- The gate stays `composing`.
- After the next `focus` (which clears the anchor under 4.3), every **non-composing** `input` is held by the gate (`:248-250`).
- Under 4.3 no anchor is set for it, because only `compositionstart` and a composing `input` call `begin`.
- The held value is written at the next `blur` or flush and passes "the item the card displays".
- If an outside reorder lands while it is held, the write goes to the other item.

Two statements are therefore not quite true:
- 4.3's "every other write ... runs inside the event on a card that shows the current list".
- The section 1 row's "`flush()` writes a held value and sets `composing` false". `composing` is reset only when a value was held.

Executed model: compositionstart, blur, focus, a non-composing `'Aq'`, an outside reorder, then blur. Result: `landed:{"name":"Aq","role":"user"}`, so B's name is overwritten (Evidence).

Impact:
- One field of another item is overwritten. The overwrite is undoable, and for `name` the prompt builder never reads the field (P1).
- It needs a composition opened and abandoned with no input, then a refocus, non-composing typing, and an outside reorder while the field is focused.
- The S4 form already holds such typing until blur today.
- It is far narrower than N1, and it is the gate's own state bug, not this spec's rule.

Fix (one clause, no change to `createCompositionGate`): the card's `begin(live, false)` edge fires on every `input` the gate will hold (`event.isComposing || gate.composing`), not only on a composing one. The anchor is then kept through `blur` and cleared at `focus` as for a composition, and the stale anchor stays inert for the same reasons 4.3 gives. Also correct the section 1 row. Alternatively, record it as a one-line known limitation.

### E-r3-4 EDITORIAL (class: known-limitation): two behaviours from the design report are missing from the spec

`design-report-r4c.md` ("New rules checked for new holes") names two behaviours the spec does not state.

1. **The accepted residual false refusal.** Example: a write to the same item (a select on the card) lands between a blur and a late `compositionend`, and the late `end` is then refused.
   - Data-safe: the blur flush has already landed the held text, the refusal resets the field to the stored item, and that item includes the flushed text.
   - Fix: add it to 4.3's limitation bullet and to section 10's design defaults, beside the deep-equal limitation.
2. **The deferral of the reset after a refused mid-composition gate flush** (4.3, "refused held write") has no test.
   - This is UX only, so it is not blocking.
   - Optional mutant: "a refused flush resets the field at once". It would be killed by asserting that the DOM value is untouched until `compositionend`, in a variant of T-a11 (a) where the reorder comes before the flush.

### E-r3-5 EDITORIAL (class: known-limitation): one source-comment paraphrase is overstated

4.3's `focus` edge says a blur-ended composition with no `compositionend` "`LongTextField` notes is the usual case". The comment (`LongTextField.svelte:594-595`) says that "a composition that ends by blur has no compositionend". It makes no claim about how usual this is. Section 11 already labels the premise INHERITED and the order UNCERTAIN, and the rule does not depend on it. Fix: "which `LongTextField` notes a blur-ended composition lacks".

## N1 verification at source

| Check | Result |
|---|---|
| Gate semantics the rule must survive | `start` sets `composing`; `input` holds while `composing` or `isComposing`; `end` always writes; `flush` writes a held value and resets `composing` (only when held) (`toggleBuilderModel.ts:241-269`). |
| Wiring the card copies | `oncompositionstart` calls `start`, `oninput` calls `input(value, isComposing)`, `oncompositionend` calls `end(currentTarget.value)`, and `onblur` calls `flush` and `closeOpenStep` (`StudioPresetAdvancedForm.svelte:528-535, 663-664`). One registered flush is made for all gates (`:525-527, 535`). `flushStudioFields` runs every registration in order and isolates throws (`fieldFlush.ts:57-65`). |
| Anchor follows the browser composition, not `gate.composing` | Spec 4.3 gate edges: `compositionstart` calls `begin(live, true)`; a composing `input` calls `begin(live, false)`; `compositionend` calls `end`, then `clear`; `blur` flushes and keeps the anchor; `focus` clears. The round 2 path (a flush, then a reorder, then `compositionend` alone, or a composing `input` then `compositionend`) is refused in both variants (model: `none` passes (a)(i) and (a)(ii)). |
| Kept through blur is inert | After a blur flush that held text, `held` is null and `composing` is false, so the registered and teardown flushes write nothing (`:260-263`). A blurred input receives no input events. `focus` clears the anchor. Exception: E-r3-3, the stale `composing` case where nothing was held. |
| LT edges and blur clear | `oncomposing` fires from `settle` after the controller has run (`LongTextField.svelte:596-611`; handlers `:684, 817-822`). After a blur commit, `owed` is false on every path (`fieldWrite.ts:61-65, 67-92, 114-117`), so a late `compositionend` writes nothing. Clearing the LT anchor at blur is therefore sound, and the stated asymmetry with the gate is correct. |
| `createItemAnchor` as specified | `begin(item, replace)`, `expected(displayed)`, `landed(item)` (replaces only an existing anchor) and `clear()` form a complete, minimal API for both edge sets. It lives in `promptTemplateOps.ts` and the card owns the wiring (4.3 Ownership). Stage b reuses it unchanged (section 7, SIZING stages). Changing it makes a later stage Tier 2 (section 7 escalation list). |
| Fixture rule: anchored item differs in a key other than the field | Required and correct. The guard compares whole items (`sameJsonValue`, `normalize.ts:99-110`), so two fresh adds compare equal and could not test it. |
| Outside reorder cannot be an undo in case (a) | Correct. After the flush lands, the last step is the name edit, so an undo would revert the name, not reorder. |

## Mutant table (gate cases; executed model, rendering flushed after each change)

| Mutant | (a)(i) | (a)(ii) | (b) | (c) | Spec claim | Verdict |
|---|---|---|---|---|---|---|
| none (correct) | pass | pass | pass | pass | all pass | holds |
| M-a13 | FAIL | FAIL | FAIL | pass | "(i) and (ii)", not exclusive | holds; (b) also kills it |
| M-a14 | pass | FAIL | pass | pass | (ii) only | holds |
| M-a15 | pass | pass | FAIL | pass | (b) only | holds |
| M-a16 | pass | pass | pass | FAIL | (c) only | holds |

With no render between steps, the correct build fails (c), and M-a13(i), M-a15 and M-a16 are not killed (E-r3-2).

## Accepted limitation (deep-equal item after a move): data-loss check

Setup: two items X are deep-equal at positions p and q. A composition is anchored on the X at p. An outside reorder puts the other copy at p. The write lands at p, giving `[p: X', q: X]` where `[p: X, q: X']` was meant.

- **No content is lost or damaged.** The multiset of items equals the intended result apart from which equal position holds the edit.
- The user sees the edit in the card they typed into.
- One undo restores the list exactly.
- **MC-175:** no upstream data path changes.
- **MC-350:** no persisted value is lost. Studio writes through the existing key and the plain-copy writer.
- The anchor is replaced by X' after the landed write, so later writes in the same composition follow X'. They do not keep matching the other copy.
- Accepting it is reasonable. Per-item identity could not follow an outside reorder (4.3), so it would not cure it.

## Spot-check of E-n1 to E-n8

| Item | Applied | Where |
|---|---|---|
| E-n1 | yes | 5 "Value kind": copy by index; a non-string, non-finite-number element goes through `toPlainJson`; a hole or a non-finite number becomes `null`. T-a4 has the `NaN`-and-hole case; M-a17. Matches `toPlainJson` (`normalize.ts:48, 73-79`). Existing kinds are unaffected (`isNumberList` and `isBiasList` require finite numbers, `fieldAccess.ts:66-83`). |
| E-n2 | yes | 5 Mount: the switch row shows only while `presetHasTemplate` is false (`presetTarget.ts:275-281`), and the handler re-checks it. T-F14, T-a12, M-a19, M-a20. `readPath` reads such an array as `{ had: false }` (`presetTarget.ts:166-181`): confirmed. |
| E-n3 | yes | `SIZING.md:3` names the repository spec. |
| E-n4 | yes | T-a7 labels the bare `editField` sub-case CG, falsified by M-a12. |
| E-n5 | yes | R1 includes IME typing near a button move or remove, plus the name field. |
| E-n6 | yes, with E-r3-1 | T-b2 has the held-field cases, M-b4 and M-b5; the escalation list names `createItemAnchor` and `createCompositionGate`. |
| E-n7 | yes | M-a18 is added to T-a9 (it also fails T-a2, so it is not dirty-tracking-specific, but it does make T-a9 non-vacuous). |
| E-n8 | yes, with E-r3-3 | New section 1 row for the gate. Its `flush` sentence is imprecise (E-r3-3). |

## Stage-a critical contracts: new defects from the fixes

- **Value kind and `typeofKind`.** `typeofKind` has no non-test caller besides its definition (Grep), so returning `null` for the new list kind reaches nothing. The `FieldValue` widening is unchanged from round 2.
- **`valuesEqual` and `cloneValue`.** Only E-n1 changed this round.
  - The by-index copy through `toPlainJson` gives plain trees, which `sameJsonValue` compares with `Object.is` on leaves and key order ignored. It handles `null` (`normalize.ts:99-110`).
  - Nested arrays recurse through `valuesEqual`, and their object leaves go through `sameJsonValue`.
  - No new defect.
- **Dirty tracking of `db.promptTemplate` and `slot.promptTemplate`.** The adapter is unchanged, so T-a9 (CG) plus M-a18 cover it. No change this round.
- **`presetAdapter` writes.** `readPath` calls `valueMatchesKind`, then `cloneValue` (`presetTarget.ts:166-167`). With the new catch in `isPromptItemList`, a codec-refused list reads as `{ had: false }`, not a throw, and the switch is not offered for it. The plain-domain writer (S2) is unchanged.
- **History focus.** `readOwnerFields` also reads through the reader, so it cannot throw on a codec-refused list.

## Rebuttals from the previous round

The designer rebutted nothing. Every round 2 finding is marked ADDRESSED in `design-report-r4c.md`:
- N1: ADDRESSED, verified at source above.
- E-n1 to E-n8: ADDRESSED, spot-checked above; two carry the follow-ups E-r3-1 and E-r3-3.
- Self-found corrections 1 to 4 (fixture rule, DOM value rule, the deep-equal limitation, the outside reorder not being an undo): checked and agreed with.

## Simpler path (advisory, MC-777)

- The remaining complexity comes from two hold mechanisms with different state rules: the LT controller's `owed` and `composing`, and the gate's `held` and `composing`. Neither tracks the browser composition exactly. E-r3-1 and E-r3-3 are both symptoms of this.
- A bounded simplification would make `createCompositionGate.flush` always reset `composing` and give it a `holding` getter, so the card could anchor on "the gate holds". That would remove the E-r3-3 class. The spec deliberately keeps the gate unchanged, and the one-clause card rule in E-r3-3 reaches the same end without touching the shared gate.
- Otherwise none found. The whole-list `set` step, the content guard and the single anchor helper are the simpler options.

## Open items

- The retention cap kind and number stay with stage a's Gate 1 (technical).
- The browser order of `blur` and `compositionend` on Android WebView is UNCERTAIN. The rule does not depend on it, and R1 exercises IME typing.
- The streak: this round adds no SUBSTANTIVE finding, so no senior-advisor escalation is triggered (an `[EDITORIAL]` round neither counts toward nor breaks the streak).

## Evidence

Source read (Read/Grep, worktree at `e7029c078`; reasoning unless marked executed):
- `src/ts/studio/toggleBuilderModel.ts:225-275`
- `src/ts/studio/fieldFlush.ts:1-66`
- `src/ts/studio/longText/fieldWrite.ts:1-135`
- `src/lib/Studio/LongTextField.svelte:585-619`, plus Grep for `oncomposing`/`controller.*`/`registerStudioField` (`:8, 58, 83, 602, 613, 684, 812-822`)
- `src/lib/Studio/StudioPresetAdvancedForm.svelte:495-540`, plus Grep for gate wiring (`:32, 37, 509-535, 540, 663-664`)
- `src/ts/studio/history/fieldAccess.ts:60-143`
- `src/ts/storage/store2/codec/normalize.ts:28-112`
- `src/ts/studio/edit/presetTarget.ts:155-184, 268-281`
- Grep `typeofKind\(` over `src`, excluding tests: 1 hit, the definition only. COMPLETE for that query.
- `docs/workflow/gates.md:26-49`
- Spec sections 0 to 12, read in full except section 13 (parity table, unchanged since round 2 per the r4b-to-r4c word diff). `SIZING.md` read in full.
- `gate1-report-2.md` and `design-report-r4c.md` read in full.

Commands:
- `git log -1`, `git status --short`, `git diff --stat` in the worktree. Result: HEAD `e7029c078`, 1 modified file plus 2 untracked paths, +287/-140.
- `Compare-Object` spec vs `.r4c.md`: 0. `SIZING.md` vs `SIZING.r4c.md`: 0.
- `git diff --no-index --stat PRESET_TEMPLATE_SPEC.r4b.md PRESET_TEMPLATE_SPEC.r4c.md`: +62/-28. The word diff was saved to scratch and its removed fragments listed: no dropped rule beyond the replaced 4.3 text.
- `node g1r3-anchor-sim.mjs`, exit 0. Output is reproduced in the two tables above, plus `stale-composing hold then outside reorder: landed:{"name":"Aq","role":"user"} ...`.
  - This is a **diagnostic model**: a verbatim copy of `createCompositionGate`, the 4.3 edges as I read them, the mutants as the spec words them, and a "render" switch standing in for Svelte's re-render.
  - It is not a test of any build. Svelte rendering, jsdom event dispatch and the real card are not exercised.

## Artifacts

- This report: `C:\Users\yor42\AppData\Local\Temp\risu-b715\707-spec\gate1-report-3.md`
- `C:\Users\yor42\AppData\Local\Temp\risu-b715\707-spec\g1r3-anchor-sim.mjs`: the scratch diagnostic.
- `C:\Users\yor42\AppData\Local\Temp\risu-b715\707-spec\g1r3-r4b-r4c.txt`: the round-2-to-round-3 word diff.
- No repository file was written. No git or index write was made.
