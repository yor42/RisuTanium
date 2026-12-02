[REJECT]

# Gate 2, #707 stage a, round 1 (opus-reviewer)

## Summary
- The verdict is [REJECT] because of two SUBSTANTIVE findings. Both are fix-in-this-PR, neither is plan-level, and both are small: one guard line in the form, plus test additions or repairs.
- The history-core change holds. The adapter path, routing, the no-normalize writer, the save marking, the #148 gate, the restore-point hook, `editWhenAbsent: false`, the switch and its `null` undo, the builders and the compat round trip all check out against the source and the re-executed mutants. M-a1, M-a2, M-a3, M-a7, M-a10, M-a11 and M-a18 all die, and so does R-1 (my structural-rule mutant).
- S1. The enabling switch handler does not re-check `presetHasTemplate`, which spec 5 "Mount" requires. Probe P2 reproduces T-F14 through the real form: an unreadable array that arrives before the switch row re-renders is replaced by `[]`.
- S2. Required guards have test gaps:
  - The T-a1 stored-record parse case is vacuous.
  - The T-a5 focus case does not detect M-a3.
  - The 4.3 rule "the anchor follows the landed write" has no killing test. Mutant R-3 survives the whole stage suite and breaks ordinary IME after any `leave` flush.
  - R-2 also survives (the structural guard against an unrendered outside change).
- The required spec amendments of Gate 1 finding 4 are not in the diff (E1).

## Findings

### S1. SUBSTANTIVE: the switch handler lacks the `presetHasTemplate` re-check (T-F14). Follow-up: fix-in-this-PR. Plan-level: no (spec 5 "Mount", bullet 3).
- Evidence:
  - `src/lib/Studio/StudioPresetAdvancedForm.svelte` `onTemplateSwitch` (diff hunk @@ -367): blur, `flushStudioFields('leave')`, then `service.sessionEdit(owner, templateEnableEdit())`. Nothing re-checks `presetHasTemplate(id)`.
  - `templateEnableEdit` (`src/ts/studio/edit/promptTemplateOps.ts:271-276`) refuses only `had: true`. A codec-refused array reads `{ had: false }` (`presetTarget.ts:166-183` with `isPromptItemList` false), so the builder writes `[]` over it.
  - The spec requires the handler to re-check `presetHasTemplate` in the same synchronous handler and write nothing while it is true (PRESET_TEMPLATE_SPEC.md section 5, Mount, bullet 3). T-F14 names "the handler's re-check" as part of its guard.
- Executed: probe P2 (scratch copy of the form test).
  - Steps: mount preset 0 with no template, assign `[{ big: 1n }]` to `db.promptTemplate`, then click the switch before rendering.
  - Output `P2 0 1`: the stored array is now `[]` and one step was recorded. Its undo would write `null`, so the stored list is lost.
- Reachability:
  - In a browser, a separate task's assignment re-renders the form first, so the row would be gone before a click.
  - The gap is therefore only reachable when the assignment lands in the same task as the click. It is low-probability.
  - It is still the named defence of a critical-contract failure scenario, and it costs one line.
- Fix:
  - In `onTemplateSwitch`, after `flushStudioFields('leave')` and before `sessionEdit`, add `if (presetHasTemplate(id)) { input.checked = false; return }`. `presetHasTemplate` is already imported by the form.
  - Add P2 as a test: it fails now and passes with the line.

### S2. SUBSTANTIVE: test gaps on required guards. Follow-up: fix-in-this-PR (test-only). Plan-level: no (spec 7, T-a1, T-a5, T-a11).
- (a) **T-a1 "stored records of the three kinds parse as before" is vacuous.**
  - Where: `src/ts/studio/history/tests/promptItemListKind.test.ts` (the last T-a1 test).
  - It builds `{ v, key, steps, undone, restore }`, which is not the stored record shape, and asserts `parsed === null || typeof parsed === 'object'`. That cannot fail unless `parseOwnerRecord` throws.
  - Executed (scratch probe): all three parse to `null` (`PROBE [null,null,null]`).
  - The existing record suites (historySetPaths*, historyModel.*Records, fieldRegistry.test) still pass in my targeted run and are the real compatibility guard.
  - Fix: build each kind's record with the real writers (`seedOwner`/`storedRecord` in `studioStoreDoubles`). Include a bias-list step and a `keepForeign` foreign reading, then assert `toEqual` against the parse from pre-change code; or drop the test and cite those suites in the PR as T-a1.
- (b) **The T-a5 focus case does not detect M-a3.**
  - Where: `ownerHistory.presetTemplate.svelte.test.ts`, the T-a5 test.
  - Executed: under M-a3 (`valuesEqual` objects by `===`), 8 tests fail, but this one passes.
  - Why it survives:
    - `changedFieldTarget(before, after)` finds `presetBias` first in registry order, whatever the template comparison says.
    - `changedFieldTarget(after, after)` compares the same object references.
  - The spec says T-a5's focus case is falsified by M-a3. It is meant to pin the 4.8 claim "without the deep comparison every undo would report the template changed".
  - Fix:
    - Assert `changedFieldTarget(after, readOwnerFields(keys[1]))` is `null`: two fresh reads with object entries.
    - Or undo a step of a path that comes before the template in registry order, on a preset whose template holds objects.
- (c) **The anchor-follows-landed-write rule (4.3) is unpinned, and its mutant is a real user-facing defect.**
  - Mutant R-3: `anchor.landed({ ...item, [key]: value })` replaced by a no-op in `StudioPromptItemCard.svelte`.
    - Executed: all 16 form tests pass.
    - The T-a11 case "the same refusal holds after a mid-composition flush landed the held text" cannot tell R-3 apart, because it ends in a refusal either way.
  - Under R-3, a composition flushed mid-way by any `flushStudioFields('leave')` (for example a visibility flush) and then continued with no reorder has its later writes refused, and the field is reset.
  - My probes P5 (LT text) and P6 (name gate) cover that path, with no reorder:
    - They pass on the stage code (`P5 ... "text":"comp2"`, `P6 ... "name":"N2"`).
    - Both fail under R-3 (executed).
  - Fix: add P5 and P6 (or equivalents) to T-a11.
- (d) **R-2 survives the suite.** R-2 makes `structural()` always name the live item, which drops the `unchanged` pre-flush check.
  - Executed: 16 of 16 form tests pass under R-2.
  - Probe P3 kills it: an outside reorder that has not yet rendered, then a click on remove. The stage code refuses and the list stays `[b, a]` (executed). Under R-2 the click removes the other item.
  - Reachability in a browser is low, because Svelte flushes between tasks. The branch exists, though, and nothing pins it. Add P3.
- (e) The form held-write sub-case of T-a7 is not written. That is a text write held in a card's composition and flushed after the template stopped being a list.
  - Probe P1: hold an LT composition, set `db.promptTemplate = null`, then run `flushStudioFields('leave')`.
  - Result: nothing is written, the stored value stays `null` and there are no steps (executed, `P1 null 0`).
  - The stage code is therefore data-safe here. Add P1 as the T-a7 form case.
- Probe file (scratch, not the repository): `C:/Users/yor42/AppData/Local/Temp/risu-b715/707-a/g2/base/src/lib/Studio/zzReviewProbe.svelte.test.ts`. The probes are the last three `describe` blocks after the copied original suite. They use only the original file's harness.

### E1. EDITORIAL: the Gate 1 spec amendments are owed in this PR. Follow-up: fix-in-this-PR (wording; carried from Gate 1 finding 4).
- `git status` shows no change under `docs/design/`.
- Gate 1 finding 4 still requires these spec changes:
  - 4.8: replace "tens of MB", record the no-cap decision and the measured numbers.
  - T-a6 becomes "CG on memory, mutant-backed by M-a7".
  - M-a7 is redefined as the JSON round trip.
  - P3 becomes MEASURED.
  - The page-bound sentence.
- The implementer's proposed corrections 1 to 7 (`impl.md`) also belong there, together with the spec deviations in E2 to E6 that the orchestrator accepts rather than fixes.
- `docs/design/**` is CI-covered.

### E2. EDITORIAL: a refused gate write resets the field at once, even during a mid-composition flush. Follow-up: known-limitation, or amend 4.3.
- `StudioPromptItemCard.svelte`: the `nameGate` write callback sets `nameInput.value = name` on every refusal.
- Spec 4.3 (paragraph "A refused held write behaves as...") defers that reset to `compositionend` or `blur` when the refusal comes from a mid-composition flush.
- The S4 form's `commitLine` also resets at once, so the card matches that precedent and not the spec.
- This is data-safe (a later write is refused again by the anchor). The risk is an IME disruption on Android in a rare path: an outside reorder during a composition, then a flush.

### E3. EDITORIAL: the unknown-entry card prints the whole entry as JSON. Follow-up: fix-in-this-PR or known-limitation.
- `StudioPromptItemCard.svelte` uses `language.studioPresetUnknownValue(JSON.stringify(item))`.
- Spec 3 says "{type} (unknown)", or the item fallback name for an entry that is not an object.
- An unknown-type item holding a 2000-character text prints all of it.
- Fix: pass the stored `type` when the entry is an object whose `type` is a string; otherwise show only the title.

### E4. EDITORIAL: two stage-b items ship early in stage a, against the spec text. Follow-up: note in the stage handoff, or amend the spec.
- **`defaultText`.** The authornote `defaultText` is edited through a `LongTextField` (multi-line, `textKey === 'defaultText'`). Spec 3 and stage b say it is a single-line composition-gate field with the gate anchor edges. Stage b must replace this wiring, and T-b2's `defaultText` gate case assumes the gate.
- **Type change.** The type select and `templateRetype` are stage b scope (T-b3, M-b1). Stage a ships them with one builder test and no undo or form test of the type change. The behaviour matches spec 3 (fresh defaults, `name` kept, a whole-list step).

### E5. EDITORIAL: the structural blur also blurs selects and checkboxes. Follow-up: known-limitation until stage c, or a small fix.
- `leaveFocusedField` in `StudioPresetTemplate.svelte` and the switch handler both blur `HTMLSelectElement`, and any `HTMLInputElement` including checkboxes.
- Spec 4.2: "selects hold no pending write and keep focus; after a type change focus stays on the type select."
- Fix: blur only text-entry inputs (`type` text, search and similar), textareas and contenteditable.

### E6. EDITORIAL: two documented differences from 4.3 (both conservative). Amend the spec.
- (a) The anchor is begun from the item the card displays (`begin(item, ...)`), not from the live item. The difference is visible only before a render, and the effect is an extra refusal, never a wrong write.
- (b) The LT port's `read` returns the displayed text and never `null`. A held write after the list stopped being a list is refused by `editItem` instead of being dropped silently: nothing is written (P1), but a refusal line can show.

### E7. EDITORIAL: the DX timing record is service-only, and the DOM keystroke path re-renders every card. Follow-up: a PR record line plus R1.
- Gate 1 and spec T-a6 ask for the end-to-end card keystroke. The PR records only the service edit (2.3 to 3.8 ms).
- Executed, probe P4 (jsdom, i9 PC, best case): with 100 items of 2000 chars, one name keystroke plus `flushSync` took 10.8, 11.1, 12.3, 17.4 and 10.9 ms, and mounting the form took 5.1 s.
- Every keystroke gives every card a new `item` object, because the reader returns a fresh copy and the each block is keyed by index. All 100 cards and their `LongTextField` effects re-run.
- These are jsdom numbers, not WebView numbers. The R1 typing row on the Note 9 must judge the keystroke time and the mount time.

### E8. EDITORIAL: the add picker is a native select. Follow-up: known-limitation, R1 row.
- MC-4723 and spec 4.1: a picker sheet or menu, with plain as the primary action.
- Stage a uses a native `<select>` with a disabled placeholder, and plain as the first option.
- Picking appends one item as one step; cancelling writes nothing. R1 already covers the picker.

### Carried known limitation
- Gate 1 finding 6, the page-level bound. Session owners are never evicted, so the page holds about 2.4 to 2.7 MiB per edited preset (100-item extreme fixture, PC). The PR body line from Gate 1 applies.

## Checks requested by the brief
- **`presetTarget.ts`, `database.svelte.ts` and retention: unchanged.** Neither file is in `git diff --name-only`. `historyModel.ts` changes only the import and the `FieldValue` union, so MAX_DONE and MAX_UNDONE are unchanged.
- **The `fieldAccess.ts` changes leave existing kinds alone.**
  - `valuesEqual`: the new object branch runs only when both values are non-array objects. Existing readings are text, bool, number or arrays (bias rows are arrays), and foreign readings are compared by `sameFieldRead` and `fieldValueEquals` before `valuesEqual` (`historyFocus.ts:57-60`, `historyModel.ts:224-235`).
  - `cloneValue`: a bias row (`isBiasList`: exactly 2 elements, a string and a finite number, `fieldAccess.ts:69-74`) copies through `toPlainJson` to an equal 2-element row; `-0` becomes `0`, which is equal under `===` and in JSON. Text lists and number lists take the scalar branch.
  - `parseFieldValue` (`historyModel.ts:407-426`) still validates before it copies.
  - The stored-record suites pass (targeted run below).
- **Spec 4.8 consumers.** Each was opened and checked:
  - `historyFocus.sameFieldRead`;
  - `presetTarget` `readPath`, `opAssignable` and `assignOp` (`:154-184, 448-468, 504-521`);
  - `studioSetters` `buildFieldEdit` (`:384-402`) and the copies at `:181, :604, :989`;
  - the `presetFields.svelte.test` sample branch;
  - the frozen rule F-e.
- **Writes.**
  - `assignOp` assigns `cloneValue(...)` (no normalizing) to `homeOf(...)`: `db.promptTemplate` when active, the slot otherwise. `{ had: false }` writes `null` (`unset: 'null'`).
  - `write()` checks `presetWriteGated` and calls `beforeInactivePresetWrite` before assigning (`:636-670`).
  - The save mark goes through the real change effects (T-a9).
  - `editWhenAbsent: false` is enforced in `buildFieldEdit` (`:394`); T-a7 runs it.
  - The switch's undo writes `null` on `db` and on a slot (T-a7).
- **Builders.** `templateSetFields` judges only the patched keys and spreads the item (`promptTemplateOps.ts:220-240`). Unrelated entries stay by reference into `cloneValue`. The compat round trip compares exact JSON bytes and dies under M-a2 (executed).
- **The structural-flush fix and the composition edges.**
  - `structural()` (`StudioPresetTemplate.svelte:58-69`) names the post-flush live item only when the pre-flush live item deep-equals the item shown. A synchronous flush only lands held writes of fields at their own positions, so the item at `index` stays the item clicked.
  - The edges match 4.3: start replaces, a held input begins without replacing, end then clear, blur keeps the anchor, focus clears.
  - The only way a held write lands on another item is the accepted deep-equal limitation.
  - The unpinned branches are S2(c) and S2(d).
- **M-a8b: equivalent, ACCEPTED.**
  - `applyStudioWrite` resolves through `presetAdapter.resolve` (which checks `presetWriteGated` first, `presetTarget.ts:587-589`) and then calls `adapter.write` in the same synchronous call (`ownerHistory.svelte.ts:1375-1397, 1594-1600`, via `ownerTargets.ts:25-31`).
  - Nothing in between can withdraw the form: planning, the risky-flag check and `check` are all pure.
  - No other non-test caller of `presetAdapter.write` exists. A grep of `src` outside tests found one hit only: `ownerHistory.svelte.ts:1600`, through `sessionAdapterOf`.
- **T-a6 in CI.**
  - The pool is forks (one process per file), and the same `setFlagsFromString` plus `runInNewContext('gc')` recipe already runs in CI.
  - The test asserts exact counts, uses its own frame and a warm-up, and fails loudly when `gc` is missing.
  - Measured: 2.42 and 2.68 MiB (my run); 2.41 and 2.69 (my M-a2 run); bound 12 MiB.
  - The M-a7 mutant measured 40.89 and 41.48 MiB.
  - Test time is about 0.3 to 1.6 s per case. I judge it stable. This is reasoning about other CI hardware, plus one Windows i9 run.
- **Locales.**
  - All 7 non-English files carry both keys, the `(n: number) =>` signature and `${n}` interpolation. ko is the spec 8.1 proposal.
  - Every modified file is pure CRLF, as at base. The new files are pure LF, per the orchestrator's ruling.
- **Style.**
  - No lazy `any`. `unknown` appears only as `cloneValue`'s internal array view, cast back to `T`.
  - `DBState.db` is used, theme tokens only (`border-darkborderc`, `text-textcolor2`, `text-draculared`), and no comment carries a line number or investigation history.

## Evidence (commands and results)
- **Snapshot.**
  - Worktree `C:/Projects/RisuAI/.claude/worktrees/707-a`, branch `claude/707-a`, HEAD and base `1f184a026` (equal to `origin/main`), with the uncommitted diff of 22 modified and 7 untracked files under `src`.
  - Node v24.19.0, Vitest 4.1.12, Windows 11, i9 PC.
  - `git status --short -- src` was identical before and after all runs (saved to `g2/status-before.txt` and compared: no difference).
- **New test files in the worktree** (`ownerHistory.presetTemplate`, `promptItemListKind`, `promptTemplateOps`, `StudioPresetTemplate.svelte.test`): 4 files, 54 of 54 pass. T-a6 logged inactive 2.42 MiB and active 2.68 MiB; service keystroke 2.86 and 3.84 ms.
- **Targeted and source-scan set in the worktree**: 44 files, 1215 tests, all pass.
  - themePack: areaParts, studioColourRoles, studioCriticalClosure, homeParts, darkBase, stateAttributes, selectorAttributes, sharedTokenConsumers, colourAreas, scopeRules.
  - styles: studioRowCurrent.cascade, cascadeModel.
  - Other source scans: focusRingSweep, StudioScriptsForm.parts, StudioDetail.presetChip, settingLabelKeys.
  - Locales: localeParity, themePackRisk.
  - Studio model and history: ownerModel, fieldRegistry.{frozen, probe, test, types}, numberListKind, historyModel.w0a, historySetPaths, historyFocus.{registry, s1, test}.
  - Preset form: presetFields, presetNovel.closure, presetOoba.closure, ownerHistory.presetLists, ownerHistory.presetNumbers, and all 10 `StudioPresetAdvancedForm*.test.ts`.
  - Log: `g2/targeted.log`.
- **`pnpm check` equivalent:** `node --max-old-space-size=8192 node_modules/svelte-check/bin/svelte-check --tsconfig ./tsconfig.json --output machine`.
  - Result: `COMPLETED 10412 FILES 0 ERRORS 5 WARNINGS`.
  - None of the warnings is in a changed file (StudioToggleRow, the WindowedSegment harness, two tsconfig output notes). Log: `g2/check.log`.
- **Red on the pre-stage base.** A `git archive` of 1f184a026 into `g2/pre`, with the new tests and the new pure module `promptTemplateOps.ts` copied in.
  - Results: promptItemListKind 5 of 8 fail; ownerHistory.presetTemplate 17 of 20 fail; StudioPresetTemplate 14 of 16 fail.
  - The failures are refusals of the unknown path or missing UI, not import errors. The T-a12 form CG passes, as designed. Log: `g2/pre-run.log`.
- **Mutants**, run in the scratch copy `g2/base` (copied from the worktree, with a junction to its `node_modules`); each was restored from the worktree source. Log: `g2/muts.log`; T-a6 records in `g2/ta6-muts.log`.

  | Mutant | Result | Killed by |
  |---|---|---|
  | M-a1 (reader returns the live list) | KILLED, 4 | T-a3 reading copy, T-a4 NaN and hole, T-a6 both |
  | M-a2 (writer maps unknown roles; my approximation) | KILLED, 3 | T-a4 value domain, move and remove, compat; T-a6 record 2.41 and 2.69 MiB, so no growth (strings stay shared) |
  | M-a3 (`valuesEqual` objects by `===`) | KILLED, 8 | the T-a5 focus case is **not** among them (S2(b)) |
  | M-a7 (`cloneValue` as a JSON round trip) | KILLED, T-a6 only | 40.89 and 41.48 MiB |
  | M-a10 (the comparison is skipped) | KILLED, 7 | ops tests and T-a11 guard cases |
  | M-a11 (card gate not registered) | KILLED, 4 | button flush x2, gate guard (i) and (ii) |
  | M-a18 (writer assigns into a detached copy) | KILLED, 13 | |
  | R-1 (structural always names the item shown) | KILLED, 1 | the `compositionend`-after-blur case |
  | R-2 (structural always trusts the live item) | **SURVIVED** (16 of 16 pass) | killed by my probe P3 |
  | R-3 (landed write does not replace the anchor) | **SURVIVED** (16 of 16 pass) | killed by my probes P5 and P6 |

- **Probes** (scratch file above; run with `-t 'reviewer probe' --reporter=verbose`; log `g2/probe1.log`). All are executions in jsdom:

  | Probe | Output | What it shows |
  |---|---|---|
  | P1 | `null 0` | A held write after the template became `null` writes nothing |
  | P2 | `0 1` | S1: the switch overwrote the unreadable array |
  | P3 | the list stays `[b, a]`, 0 steps | The structural guard refuses an unrendered outside change |
  | P4 | timings above | E7 |
  | P5 | the final text lands | S2(c), LT text |
  | P6 | the final name lands | S2(c), name gate |

- **Reasoning, not executed:**
  - browser reachability of S1 and S2(d);
  - that persistence through store2 already applies the `toPlainJson` domain, so plain copies of untouched entries change no persisted bytes after reload;
  - WebView performance;
  - T-a6 stability on CI hardware.

## Rebuttals from the previous round
- None. This is Gate 2 round 1.

## Open items
- The R1 device rows (Note 9) must judge typing latency and the mount time of a 100-item template (E7), and the IME paths.
- Decide E2 to E6 as either a fix or a spec amendment in E1.

## Artifacts (scratch, outside the repository; no repository writes)
- `C:/Users/yor42/AppData/Local/Temp/risu-b715/707-a/g2/`:
  - Scripts: `mut.ps1`, `runmuts.ps1`.
  - Logs: `muts.log`, `ta6-muts.log`, `run1.log`, `ta6-run1.log`, `targeted.log`, `check.log`, `pre-run.log`, `probe1.log`.
  - Other files: `status-before.txt`, `pre.tar`.
- `g2/base/`: a scratch copy (`src`, `patches`, `docs/design` and the root config files) with a `node_modules` **junction** to the worktree's `node_modules`. It holds the probe file `src/lib/Studio/zzReviewProbe.svelte.test.ts`.
- `g2/pre/`: the pre-stage base export plus the new tests and `promptTemplateOps.ts`, with a `node_modules` **junction** to the worktree's `node_modules`.
- If anyone cleans these up: delete the junction link itself first. Never remove a junction recursively, because that would delete the shared `node_modules`.
- I removed a temporary `zzReviewProbe.test.ts` (the T-a1 parse probe) from `g2/base` after use.
