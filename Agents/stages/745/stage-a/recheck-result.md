[APPROVE]

# #745 stage A Gate 2 re-check (dispatch d745a-recheck, fresh adversarial-reviewer, read-only)

## Summary
F1-F5 are resolved as the Gate 2 verdict asked. The three surviving mutants (G1, G4, G6) are now each killed by exactly one new test. The application files are unchanged by the remediation. No findings.

## Evidence
- **Snapshot:** the uncommitted worktree `C:/Projects/RisuAI/.claude/worktrees/745-a` against 1f184a026. Its `git status` shows 18 modified and 4 untracked entries, the same set as the brief's.
- **Application files untouched by the remediation.** I read this from file mtimes, which is indirect:
  - `triggerOps.ts`, `StudioScriptsForm.svelte`, `StudioScriptsRows.svelte`, `StudioTriggerEvents.svelte` and `en.ts` were last written at 10:44-10:46.
  - The remediation files (the repair tests, the new drag test, the `.bin` test and SCRIPTS_SPEC) were written 12:02-12:05.
  - `StudioScriptsForm.test-helpers.ts` (10:53) and `triggerOpsFixtures.test-helpers.ts` (10:47) are older than the remediation.
- **Line endings.** The 5 files I checked have 0 bare LF (the new drag test, the `.bin` test, the repair form test, SCRIPTS_SPEC and `triggerOps.ts`). The `.bin` test still ends without a trailing newline, as it did at HEAD.
- **Scratch overlay:** `C:/Users/yor42/AppData/Local/Temp/risu-b715/745a/recheck-scratch/wt`.
  - Built from `g2scratch/wt` (HEAD plus the old worktree files) with the 22 changed or untracked worktree files copied over.
  - SHA-256 hashes checked identical to the worktree: 22 files, 0 mismatched.
  - `node_modules` is a junction to the main checkout's.
  - The two Gate 2 diagnostic files (`G2diag.*.svelte.test.ts`) were removed from it.
  - The mutant runner is `recheck-scratch/g2mut.mjs`, a copy of `g2scratch/g2mut.mjs`. It differs only in the scratch paths and in the test list (the new drag test and the `.bin` test added; no diagnostic files). The mutant definitions are unchanged.
  - No worktree file was edited.

## Execution
| Command | Result |
|---|---|
| `node node_modules/vitest/vitest.mjs run` on the overlay: `triggerOps.repair.test.ts`, `triggerOps.repair.svelte.test.ts`, `StudioScriptsForm.repair.svelte.test.ts`, `StudioTriggerEvents.repair.drag.svelte.test.ts`, `StudioScriptsForm.bin.svelte.test.ts`, `StudioTriggerEvents.svelte.test.ts`, `StudioTriggerEvents.drag.svelte.test.ts`, `StudioScriptsForm.parts.test.ts`, `triggerOps.test.ts` | exit 0, 9 files, 250 tests passed |
| `node g2mut.mjs G1 G4 G6` | all three KILLED, with 232 passed and 1 failed each (details below) |

- **G1** (Restore when the live span is non-null) fails `StudioScriptsForm.repair.svelte.test.ts` "RA15 ... (a) row 0 tagged v1 whose new row 0 is a V2 header: an Undo toast ...".
- **G4** (the (c) Remove loses `disabled`/`aria-disabled`) fails "RA1/RA9/RA16 ... (c) a read-only copy disables the Remove of an inert V2 event with aria-disabled".
- **G6** (`void total` removed from the drag-abort effect) fails `StudioTriggerEvents.repair.drag.svelte.test.ts` "RA11: a drag in progress when a repair lands ...".

I did not run `pnpm check` or the full suite. The tests changed, the application and types did not, and PR CI is the full run.

## Per finding
- **F1 (resolved).**
  - The new drag test starts a real pointer-down and move on E1's handle.
  - It asserts the drop line exists, presses the inert event's Remove, then asserts one step and the drop line gone. A later move and up leave the list bytes and the step count unchanged. G6 kills it.
  - The old RA11 describe is renamed "RA11: selection state after a repair lands", which matches what it checks.
- **F2 (i) (resolved).** RA15 gains the V2-header case (Undo toast, restore refused, Undo restores the bytes) and the damaged-row-0 case. G1 kills it.
- **F2 (ii) (resolved).** RA16 gains the (c) read-only case. G4 kills it.
- **F3 (resolved).** The test is renamed "a read-only copy disables the Remove of the interim V1 body with aria-disabled and writes nothing". It no longer claims loading or a banner.
- **F4 (resolved).** I checked each place in the SCRIPTS_SPEC diff against Gate 2's contract trace:
  - T3 now names three exempt plans, and says the repair has no offered mode and that its precondition is the strict ref (index plus exact canonical JSON). "Two mode-changing plans" became "mode-changing plans".
  - The T3 span table matches `buildUnreadableRemove`: untagged `nonEntry`; V2 index 0 untagged; V2 index 1 or more `v2`; V1 `v1`; Lua or legacy untagged.
  - The toast rule (Restore only when the landed span equals the live span after landing, else Undo, nothing for a refused repair) matches `postRepairToast`.
  - The 3.11 "Unreadable rows" row now covers the whole-list body (a), with Remove on every inert row, row 0 included.
  - E-a and E-a′ now name #745 stage A and the row action.
  - The Section 1 non-goal and the D3 mode-switch bullet now point to #745 stage A.
  - The TS18-R row now reads RA13 as the restore line and revert, and RA12 as the live and `.bin` element-order test.
  - The parts count (68, or 67 after SC-12) and the MS-R1 mutation row are consistent with the 64→65 parts test change Gate 2 accepted.
- **F5 (resolved).**
  - `tripThroughForm(repair = false)` takes a separate branch that seeds `EFFECT_STRING` and clicks Remove.
  - The non-repair branch is the original edit sequence, only re-indented inside an `else`. The TS22 expectations are untouched, so TS22 is not weakened. It passed in the run above.
  - The RA12 test asserts that the page, exported and saved lists each `toEqual` the original minus index 2. `toEqual` is the right comparison, because key order within objects is the save codec's. This is a real export and import path, not the live value alone.

## Test hygiene
- Titles name behaviour. The one title carrying a plan label, "the F7 control", is unchanged from the reviewed set.
- I grepped the two repair test files for history words and plan-round tags in comments. I also checked the `.bin` diff's added comment lines. Only two comments were added there, and they are the original lines re-indented. No repository line numbers.

## Findings
None.

## Limitations carried forward
- **KL1, KL2 and the `postDeleted` `failedText` leftover** stay as the plan states.
- **No loading-phase banner case for RA16.** EDITORIAL; the test name no longer claims one.
- **RA12 checks element order only.** It does not compare `.bin` bytes. The reason is stated in the test and the remediation report.
- **`pnpm check` was not rerun after the remediation.** The remediation changed tests only, so the PR CI run covers it.

## Artifacts (outside the repository)
- `C:/Users/yor42/AppData/Local/Temp/risu-b715/745a/recheck-scratch/wt` (overlay and junction)
- `recheck-scratch/g2mut.mjs`
- `recheck-scratch/mutants.txt`
