[REJECT]

# Gate 2, #745 stage A (dispatch d745a-gate2, opus-reviewer, fresh)

## Summary
- Snapshot reviewed: the uncommitted worktree `C:/Projects/RisuAI/.claude/worktrees/745-a` against 1f184a026. That is 17 modified files plus 3 untracked test files (20 `git status` entries before and after my review; the worktree was not touched). All 20 files are CRLF with 0 bare LF.
- **The implementation is correct on all six named contracts.** I traced it against the source and executed it:
  - the span table, including the F7 control;
  - the T3 exemption, confined to `buildUnreadableRemove`;
  - the strict ref;
  - the toast rule (I11′);
  - no history-core file changed;
  - the four UI places.
- **It is rejected on the PR's own evidence, not on behaviour.** Three plan-named acceptance rows have no test in the PR, and the mutants that break them survive the PR's tests:
  - S12′ "(a) row 0 whose new row 0 is V2";
  - RA11's drag-abort half;
  - RA16/RA9's disabled state in place (c).
  - Two test names also claim coverage the test does not have: "a drag in progress…" and "…shows the banner".
- **Remediation is small, and I wrote the cases already.** My scratch diagnostics for all three rows pass on the change, and each kills its surviving mutant. Port them, or equivalents, and rename the two tests.
- Spec wording fixes are EDITORIAL.
- No plan-level change is needed.

## Findings

### F1 (SUBSTANTIVE, fix-in-this-PR, plan-level: no): RA11's drag-abort guard is missing, and the test labelled RA11 claims a drag it never starts
- **Where:** `src/lib/Studio/StudioScriptsForm.repair.svelte.test.ts`, describe `'RA11: a drag in progress when a repair lands elsewhere'`.
  - The body only toggles selection mode, checks one box, presses Remove and asserts no checkbox is checked. No pointer drag happens.
- **What the plan requires:** PLAN-r1 RA11 is "Drag aborts when a repair lands; `checked` cleared after repair". It is class C for the abort half (`StudioTriggerEvents.drag` harness). S9 says "A drag in progress when a repair lands elsewhere: the drag aborts and writes nothing". The Gate 2 brief item 6 names "drag abort (#746) unaffected".
- **The mechanism exists:** `StudioTriggerEvents.svelte`, the `$effect` that reads `total` and `editable` and calls `drag.abort()`.
- **No test guards it:**
  - no existing test asserts an abort on a list change (grep of `abort` over the Studio tests);
  - the coder did not list this as a deviation.
- **Executed:** mutant G6 removes `void total` from that effect. All PR tests pass, 0 failing (`g2scratch/g2mutants.txt`).
- **Failure it leaves unguarded:** a list change during a drag stops aborting it, and the drop then plans on indices the person no longer sees.
- **Correction:**
  - Add the drag row. My scratch test `g2scratch/wt/src/lib/Studio/G2diag.drag.svelte.test.ts` builds on the existing drag harness. It does pointer down on E1's handle and a move, presses Remove of the inert event, then asserts one step and the drop line gone. A later move and up write nothing.
  - That test passes on the change and fails under G6.
  - Rename the existing RA11 test to what it checks: selection and checks dropped.

### F2 (SUBSTANTIVE, fix-in-this-PR, plan-level: no): two named acceptance rows are untested, and their mutants survive
- **(i) S12′ Undo row "(a) row 0 when the new row 0 is … V2".**
  - PLAN.md Stage A, Acceptance S12′ lists Lua, V2 and damaged. RA15′ tests only the Lua case.
  - Mutant G1 changes `liveSpanOf(liveAfter) === op.landedSpan()` to `liveSpanOf(liveAfter) !== null` in `postRepairToast`. It survives all PR tests.
  - That mutant is exactly brief failure scenario 4, "a Restore toast whose action is refused":
    - `[{comment:'d', effect:[{type:'x'}]}, HEADER, E1]` stamps `v1` at index 0;
    - after landing, `liveSpanOf` is `v2`;
    - so `triggerRestoreRule` refuses with `modeDiffers` (`triggerRestore.ts`, the `liveSpanOf(rows) !== span` branch).
  - My diagnostic D1 asserts the Undo toast, the refused `restoreDeleted` and the bytes back. It passes on the change and fails under G1.
  - D1b covers the "new row 0 damaged" cell and passes.
- **(ii) RA16/RA9: Remove is disabled with `aria-disabled` when not editable, in every place.**
  - Place (c), the inert V2 event, is never tested in a non-editable form.
  - Mutant G4 drops `disabled`/`aria-disabled` from the (c) button and survives. `removeInert`'s `if (!editable) return` still prevents a write, so the loss is the accessible disabled state and the visual cue.
  - My diagnostic D3 (read-only copy, (c) Remove disabled with `aria-disabled="true"`) passes on the change and fails under G4.
- **Correction:** add D1 (and optionally D1b) to RA15′, and D3 to RA16. The cases are in `g2scratch/wt/src/lib/Studio/G2diag.repair.svelte.test.ts`.

### F3 (EDITORIAL, fix-in-this-PR wording): an RA16 test name claims more than the test checks
- **Test:** `'a loading or read-only form disables every Remove with aria-disabled and shows the banner'`.
  - It mounts only a read-only copy, so loading is not exercised, and it has no banner assertion.
  - For a read-only copy `view` is null (`StudioScriptsForm.svelte`: `view = service && !readOnlyCopy ? … : null`), so `banner` is null and no banner shows.
- **Correction:** rename it to "a read-only copy disables …", or add a loading-phase case with a banner assertion.

### F4 (EDITORIAL, fix-in-this-PR wording): SCRIPTS_SPEC amendments misstate the change in four places
- **T3 (4.3):** the invariant names three exempt plans but keeps "Every plan built now, those two included, starts from the mode it was offered in". The next bullet keeps "The two mode-changing plans are named by what builds them".
  - The repair has no offered mode: it reads `modeOfRows` at build time and checks only the strict ref.
  - Say that the repair is exempt from the offered-mode half and that its precondition is the strict ref.
- **3.11 States row "Unreadable rows":** it lists Remove in "the V2 events list, the V1 list and the Lua and legacy bodies".
  - It omits the whole-list body (a), which now has Remove on every inert row, row 0 included.
  - It still says "The whole list is inert when row 0 is not editor-readable".
- **Section 7 E-a′:** it still says "rows shown as text, no menus, no editor ops", while body (a) now offers Remove.
- **Section 9 TS18-R:** it says "RA13 the `.bin` bytes of the other rows unchanged". RA13 in the tests is the restore-line and revert test, and no `.bin` test was written (RA12 deviation, F5). Reword it to the live-bytes test that exists.

### F5 (EDITORIAL, known-limitation): RA12 `.bin` round trip not written as its own test
- I accept this deviation. RA12 is a class C compatibility guard. The test "the list after a repair is the original array minus one element, in the original key order" pins the live value that the `.bin` export serializes. RA0 (service level, both owner kinds) pins the stored history shapes.
- The existing `StudioScriptsForm.bin.svelte.test.ts` (TS22) harness would make a real round trip cheap, if the session prefers it to a PR known-limitation line.

## Judgement of the listed deviations
| Deviation | Ruling |
|---|---|
| RA12 not a separate test | Accepted (F5, known-limitation line or a cheap TS22-based row) |
| No focus assertion in (c) | Accepted. The windowed list needs layout jsdom lacks, and `deleteEvents` has the same limit. The selection-drop assertion exists and kills G5 |
| `onrepair` callback instead of a direct import | Accepted. There is still one helper (`postRepairToast`). G10 (passing pre-press `[]` from (c)) is killed by RA15′ (c) Restore |
| `makeRig` `onLanded` param; mode group `tabindex=-1` | Accepted |
| Parts count 64→65; `areaParts` untouched | Accepted. The parts test and `areaParts.test.ts` pass |

## Contract checks (traced and executed)
1. **Span (T2, MC-6701/6704).**
   - `buildUnreadableRemove` (`triggerOps.ts`) keys on `modeOfRows(rows)` at build: `v2` → index ≥ 1 `v2`, else untagged; `lua` (incl. `triggercode`) → untagged; otherwise `v1`.
   - `empty` cannot occur, because the index must be in range.
   - Non-objects are untagged `nonEntry`. `list` is never emitted.
   - Restore acceptance: for every Restore path, `triggerRestoreRule` gets matching spans, and `checkTriggerModeKept` holds because a `v1` item at index 0 read V1 at build time. RA2/RA3/RA5 restore to the original bytes, and D1 shows the mismatched case refused.
   - Mutants G2 (v2 at index 0) and G8 (Lua tagged v1) are killed by RA6.
2. **T3.**
   - The repair returns `Built` directly. `finish`/`keepMode` are byte-unchanged.
   - `makeOp` now returns `RepairOp` for every builder, but only the repair sets `span`, so other builders report `landedSpan()` null. That is harmless; nothing reads it except `postRepairToast`, on a repair op.
   - A removal at index ≥ 1 cannot change row 0, so it cannot change the mode or the V2 anchor.
   - The coder's MA1/MA10/MA12 and the existing TS38/last-event tests pass in my run.
3. **Strict ref (MC-5450).**
   - The index must be an integer in range. `canonicalJson(row)` must be non-null and equal `canonicalJson(expected)`. There is no search.
   - An editor-readable row gives `notAllowed`; a non-array list gives `unreadable` through T1.
   - Diagnostic D5 (observation, no finding): the UI passes the live row object as `expected`, so an in-place content edit of the same row before Svelte's repaint is not refused. The insert-above case is refused, as the PR's UI test shows.
     - That case is not reachable by a user press, because Svelte flushes in a microtask before the next input task.
     - The row removed would still be the targeted inert row. A row that became readable gives `notAllowed`.
4. **Toast rule (I11′).**
   - `postRepairToast` returns early unless the result is `ok:true` with a `stepId`, so a refusal posts nothing.
   - Restore iff `landedDeletedId() !== null` and `liveSpanOf(liveAfter) === landedSpan()`; else `postAssetAction(owner, stepId)`, whose action replays undo with `expectTop: stepId`.
   - `liveAfter` is the form's `rows` `$derived`, read synchronously after `objEdit` returns. Svelte pulls a dirty derived on read; MA18 (coder) and G10 (mine) are killed.
   - `retireAssetToasts` is wired to `onLanded` in `studioHistoryService.svelte.ts` (unchanged).
5. **History core.** `git diff --stat` names none of the 14 listed files, and `studioToasts.ts` is unchanged. The RA0 service-level rows pass for both owner kinds.
6. **UI.**
   - Places (a)/(b)/(d) use `StudioScriptsRows` with `onremove`; (d) uses `start=1 unreadableOnly`. Place (c) is in `StudioTriggerEvents`.
   - Names: `index+1` in the row views, the stored index in V2. These are killed by MA16 and G7.
   - Focus is asserted for (a) and (d). Selection and checks are dropped in (c).
   - The drag abort is intact (my diagnostic), but untested in the PR (F1).
   - (c) disabled is correct, but untested (F2 ii).
- **Comments:** I scanned the added lines for repository line numbers and history words. No line numbers; one false positive ("was recorded" describes an invariant).
- **Locales:** 7 locales carry the 4 keys with signatures identical to `en`. The ko values equal the plan's proposals and are maintainer-owned (MC-058).

## Evidence
| Command (all with `node node_modules/vitest/vitest.mjs run …`) | Snapshot | Result |
|---|---|---|
| 10 files: three repair files, `StudioTriggerEvents.svelte.test.ts`, `StudioScriptsForm.parts.test.ts`, `triggerOps.test.ts`, `triggerOps.service.svelte.test.ts`, `StudioTriggerEvents.drag.svelte.test.ts`, `triggerOps.cardFixture.test.ts`, `areaParts.test.ts` | worktree as is | exit 0, 10 files / 323 tests passed (`g2scratch/run1.txt`) |
| Every `*.test.ts` that names `StudioScriptsForm`, `StudioScriptsRows`, `StudioTriggerEvents` or `triggerOps` (git grep), plus `localeParity.test.ts` and `areaParts.test.ts` | worktree as is | exit 0, 35 files / 1252 tests passed (`g2scratch/run2.txt`) |
| Reviewer diagnostics D1, D1b, D3, D5, drag | scratch overlay = `git archive 1f184a026` + the 20 worktree files (hash-checked identical) | 6/6 passed (`g2scratch/diag1.txt`) |
| Reviewer mutants G1-G10 (`g2scratch/g2mut.mjs`), against the 7 PR/related files + 2 diagnostic files | same overlay, each file restored after its run (hashes checked) | G2, G3, G5, G7, G8, G9 and G10 killed by PR tests. **G1, G4 and G6 survive the PR tests** and are killed only by my diagnostics D1, D3 and drag (`g2scratch/g2mutants.txt`) |

**`pnpm check`:**
- I did not rerun it. The coder's `check.txt` (exit 0, 0 errors) ran at 11:44:03. The 7 non-English locale files were written afterwards (11:45:26).
- Their added lines are 4 keys each, with the same parameter types as `en.ts`, and `localeParity` passes.
- I judged the type risk negligible. That is reasoning, not execution; the PR CI `pnpm check` is the run.

**Red on base:** I did not re-run the coder's base run. The UI and service rows fail on base for lack of the export and the button (import or setup level, as the coder states). The behavioural discrimination is the mutant tables (coder MA1-MA18 and mine).

## Open items
- After F1/F2/F3/F4 are fixed, a targeted remediation review should re-run:
  - the three repair files;
  - the drag file;
  - the `StudioTriggerEvents` test;
  - G1, G4 and G6 against the new tests.
- No other evidence needs redoing.
- KL1, KL2 and the `postDeleted` `failedText` leftover stay as the plan states.

## Artifacts (all outside the repository)
- `C:/Users/yor42/AppData/Local/Temp/risu-b715/745a/g2scratch/wt/`: overlay copy with a `node_modules` junction to `C:\Projects\RisuAI\node_modules`. It holds my two diagnostic files, `src/lib/Studio/G2diag.repair.svelte.test.ts` and `src/lib/Studio/G2diag.drag.svelte.test.ts`.
- `g2scratch/g2mut.mjs` (mutant runner), `g2mutants.txt`, `g2mut-run.log`, `diag1.txt`, `run1.txt`, `run2.txt`.
