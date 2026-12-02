STATUS: DONE (tests and spec only; no application source changed)

## Per finding
- F1: new src/lib/Studio/StudioTriggerEvents.repair.drag.svelte.test.ts (drag harness from the Gate 2 diagnostic): pointer down and move on E1's handle, Remove of the inert event, one step, drop line gone, later move/up write nothing. The old RA11 describe in StudioScriptsForm.repair.svelte.test.ts renamed "RA11: selection state after a repair lands".
- F2 (i): RA15 gains "(a) row 0 tagged v1 whose new row 0 is a V2 header" (Undo toast, restoreDeleted refused, Undo restores bytes) and "(a) ... new row 0 is damaged" (Undo toast). F2 (ii): RA16 gains "(c) a read-only copy disables the Remove of an inert V2 event with aria-disabled" (also asserts no write, no step).
- F3: the old name renamed to "a read-only copy disables the Remove of the interim V1 body with aria-disabled and writes nothing" (loading case not added; no banner claim).
- F4: SCRIPTS_SPEC.md: T3 (repair exempt from offered-mode half, precondition is the strict ref; "two mode-changing plans" -> "mode-changing plans"), 3.11 Unreadable rows (whole-list body with Remove on every inert row incl. row 0), E-a' (row action Remove), TS18-R (RA13 restore line/revert, RA12 live and .bin test named).
- F5: StudioScriptsForm.bin.svelte.test.ts: tripThroughForm(repair = false) seeds EFFECT_STRING and clicks Remove instead of the edit sequence; new RA12 test: the page, exported and saved lists toEqual the original minus index 2 (element order; key order inside objects is the save codec's, so toEqual, not byte compare). Existing TS22 unchanged in behaviour.

## Tests (worktree, node node_modules/vitest/vitest.mjs run)
8 files (both repair files, triggerOps.repair x2, StudioTriggerEvents.svelte, StudioTriggerEvents.drag, bin, parts): 198 passed, exit 0. Repair + drag file alone: 35 passed. CRLF kept (0 bare LF in all touched files). No types touched, pnpm check not rerun.

## Mutants (scratch copy remed-mut, runner remed-mut.mjs, results remed-mutants.txt)
| Mutant | New test | Result |
|---|---|---|
| G1 Restore when live span non-null | RA15 (a) row 0 v1, new row 0 V2 | KILLED (1 failing) |
| G4 (c) Remove without disabled | RA16 (c) read-only | KILLED (1 failing) |
| G6 drag abort without `void total` | drag file | KILLED (1 failing) |
F5 not mutated; its first run failed on a wrong expectation (key order), which shows it reads the real lists.

## Omissions / assumptions
No loading-phase banner case. RA12 order check is element order only. No git operations; main checkout untouched.
