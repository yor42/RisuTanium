# #706 stage f, PR #1117 device row 7 (mode-skipped note): when it fires and why DQ-R13 never saw it

Date: 2026-12-01. Read-only investigation, no GitHub issue. Base: origin/main `fcf5ecc4d`, clean worktree `claude/706-row7`, no application or test file edited. Refs #706.
CI note: this PR changes only `Agents/**`, which `.github/workflows/ci.yml` skips; no CI-covered file imports these two files.

## Verdict

**Working as specified. The device attempts used sequences that cannot show the note. The PR body's row 7 is under-specified (a wording defect of the row, not of the code).** No application change is proposed.

## 1. When the verdict fires (source)

All three conditions must hold, in one `planRevert` call (`src/ts/studio/history/historyModel.ts`):

1. **A mode step is in the reverted range.** The range is `record.done` after the target step, newest first (`historyModel.ts:2508`); the target step itself is not reverted. `isModeStep` (`src/ts/studio/history/modeStep.ts:50-61`) requires every op to be a `set`, exactly one op on `presetSepParamsModes` and every other op on a task value row. That is what Studio's mode change records (copies in classic order, then the pair op).
2. **One op of that step is `failed` at revert time** (`historyModel.ts:2617`). `revertOutcomeOf` (`:1942`) inverts the op, so `applied` means the live value equals the step's recorded `after` (`forwardPreconditionHolds`, `:1543-1546`), `kept` means it equals the recorded `before` (`holdsResultOf`, `:1668-1671`), and `failed` means it equals neither. Comparison is raw (`fieldValueEquals`, `:210`). In practice: the live pair (or a copied value row) was changed by a write that is not in the history (classic `setTaskMode` / `setAllTaskModes`, which write the whole normalised `taskModes` object and the flag, `src/ts/storage/taskParameterModes.ts:73-93`) to a value that is neither the step's `before` nor its `after`.
3. **Some other step in the range lands.** A skipped mode step counts as a per-op failure (`:2617-2621`). If nothing else applied, the plan returns `{ ok:false, reason:'precondition' }` (`:2763-2773`): the generic "value has changed" refusal, with **no** `modeSkipped` in it. `modeSkipped` is carried only on a landed revert (`:2836`) or on the net-nothing `unchanged` result (`:2819`). The panel prints the note from either (`src/lib/Studio/StudioHistoryPanel.svelte:199`, service forwarding `ownerHistory.svelte.ts:1240` and `:1320`).

A revert is offered only on a step with at least one step above it, so the shortest history that can show the note is three steps: an older step (the target), the mode step, and one more landing step. Existing pins: `historyModel.modeStep.test.ts:215-252` (model) and `presetSepParams.history.svelte.test.ts:172-206` (service with classic writers).

## 2. The DQ-R13 sequences against that precondition

Reproduced at service level in a scratch test outside the tree (`%TEMP%\row7scratch\row7.scratch.svelte.test.ts`: the head of `presetSepParams.history.svelte.test.ts` with new sequences, the real service, model, adapter and `setTaskMode`, run through a scratch vitest config whose `root` is this worktree). The existing suites `presetSepParams.history.svelte.test.ts` and `historyModel.modeStep.test.ts` also pass here (36 tests).

| DQ-R13 attempt | Reproduced as | Result | Why no note |
|---|---|---|---|
| Run 2: Studio Emotion Own; classic Same then Own; Undo | `modeStep('emotion','own')`, `setTaskMode` same, own, `undo` | `{ok:true}` | Classic ended on the step's own `after` (raw equal), so the op is `applied`; and Undo is not a revert (the note exists on the revert path only). |
| Run 4a: Studio Others Own then Same; Revert to here on the older step | anchor, otherAx Own, otherAx Same; `revertTo` the Own step, then `revertTo` the anchor | `{ok:true}` both (Others Own after the first, Same after the second; logged, not asserted) | Reverting to the Own step has one step above it, which applies. Nothing failed. |
| Run 4b: then classic Same; Revert on the oldest step | the same history plus classic toggles that end equal | `{ok:true}` in the model (logged, not asserted); the device gave the generic refusal | Not reproduced. The device refusal is a hypothesis: condition 3 (the range held mode steps only, so a failed mode step with no other landing step refuses `precondition`). The preset's pair state before the run is unrecorded. |
| Run 5: absent `taskModes`, Studio Emotion Own, classic Same, Undo | `delete taskModes`, same | `{ok:false, reason:'precondition'}` | Undo, not revert; raw equality: Studio's `before` has no `taskModes`, classic wrote a normalised object. This is the cost the spec already names (revision 7 section 3.6, "Equality is raw", Q1/E21). |

Every device sequence lacked condition 3 (no non-mode step in the range), and runs 2 and 4 also lacked a pair value that is neither `before` nor `after`. The note was unreachable by those sequences; it is not unreachable in general.

## 3. A sequence that shows it (unit, executed)

Anchor edit, Studio memory Own, another Studio edit, classic write to a different task, revert to the anchor:

`editTemperature(11)`, `modeStep('memory','own')`, `editTemperature(99)`, classic `setTaskMode(emotion,'own')`, `revertTo(anchor)` gave `{ok:true, skipped:6, modeSkipped:1}`: temperature back to 11, the mode step and its copies left whole.

Raw-equality variant (the cost the PR body names): the same history, but the classic write is `setTaskMode(memory,'same')` on a preset whose `taskModes` was absent. The pair is then a normalised all-Same object, not the step's absent-key `before`, so the op is `failed` and the revert gave `{ok:true, skipped:6, modeSkipped:1}`. A classic Same-then-Own round trip on the same task (ends raw-equal to `after`) gave `{ok:true}` with no note. Copy edit variant: editing a copied value row outside also fails the op (`presetSepParams.history.svelte.test.ts:184-196`).

## 4. Classification and smallest correction

Working as specified (spec revision 7 section 3.6 "Revert", `PRESET_SEPARATE_PARAMS_SPEC.md:119-120`). The wrong part is the PR body's row 7, "Revert across a mode step after a classic toggle: the mode-skipped note shows": it omits the other landing step and the "a value that is neither before nor after" condition, so a runner following it literally takes the refusal path. No code change. Smallest correction: reword row 7 in any later device brief and use the sequence below.

**Exact device sequence that WOULD show the note** (a preset whose Emotion is Same):

1. In Studio, change any ordinary row (for example Temperature) and let the step close (this is the revert target).
2. Studio Memory to Own (the mode step; copies the main values).
3. Change Temperature again (a second landing step).
4. In classic Settings > Chat Bot > Parameters > Separate Parameters set **Emotion images** to Own (a different task from step 2; do not touch Memory).
5. Back in Studio > History, "Revert to here" on the step from 1.

Expected: Temperature returns to the step-1 value, Memory stays Own with its copies, Emotion stays Own, and the note "A step that changed the task parameter modes was left as it is, because a mode changed since." shows. Skipping step 3 gives the generic refusal instead.

## Limits

- Not run on a device. The scratch test uses the real service, model and adapter over a jsdom `$state` database, not the Android WebView; the panel text is pinned separately by `StudioHistoryPanel.sepParams.svelte.test.ts`.
- The device's pair state before run 4 is not in the findings, so its refusal is explained, not re-created.
- The history-core files are held by #148 B1b; they were read only.
