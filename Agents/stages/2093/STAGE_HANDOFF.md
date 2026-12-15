# Stage handoff: #2093 a spare slot serves no open sweep of a resident whose view pass is pending (single stage)

Date: 2026-12-15. Branch `claude/storesave7` from origin/main 60e10001b (traced and planned on 568be8acc; `saveLoop.ts` is identical on both). Closes #2093. Parent: #2071 (PR #2085, known limit N2). Evidence: `Agents/Findings-2026-12-15-storesave-device-measure.md` (C0, S2). Sibling: #2092 (branch `claude/storesave8`, next PR).

## Completed

- `runStore2SaveLoop` (`src/ts/storage/store2/saveLoop.ts`): the hold's view-pass test is one helper, `viewPassPending(chaId)`. The hold keeps its own `!heldLast && !backedOff` terms. `spareSlot` now applies the helper to the open sweep it picked, after the existing exits and before `sliceVerdictOf`. If that character's view pass is pending, the slot serves nothing and the character joins `markHeld`, so its next verdict-point turn always verdicts. The skip writes nothing else: no clock, no `lastActivityAt`, no sweep or encoder state.
- Tests:
  - `saveLoopNetBackstop.test.ts` (describe S2093): R2, R2b, R2R, R4, guards (untrusted, tainted, content, other) and L1.
  - `saveLoopNetQuiet.test.ts`: R3 and the back-off guards G-H, G-B0.
  - `restoreBasisPutBack.test.ts`: R1 through the real hook, the 500 ms debounce and a production-shaped character with its own `firstMsgIndex`.
  - `store2SaveKit.ts`: an optional `encoder` option on `store2Boot`, test-only.

## Cause

A resident wide character A is re-selected with nothing put back. `changeChar` writes `lastInteraction`, a view mark whose 500 ms debounce is pending. An idle-net slot lands inside the debounce, and the #2071 hold applies to A's turn. The hold then hands the slot to `spareSlot`, which served A's open sweep. The sweep's entry check saw the new `lastInteraction` and answered dirty, so the tick encoded A whole.

- Note 9: 4 of 10 control reps, 1.8-2.6 s.
- PC: 7 of 36 timed re-selections, all on the held entry (`%TEMP%\risu-b715\storesave7\pc1\result.md`).
- This is #2071's known limit N2, in a wider form: `spareSlot` is also reached from a clean-clock skip, a back-off scan and a spent turn. The check sits inside `spareSlot`, so it covers all four entries.

## Architectural decisions

- D1 shares `markHeld`, keeping #2071's one-turn bound: every judgement the base would make is delayed by at most one of that character's verdict-point turns. D2, a separate once-only set, was rejected because it would allow a two-turn bound.
- No encoder change (a non-dirty `movedFieldsMatch` was rejected: it changes verdict semantics), no sweep close, no persisted format, digest, residency or commit-order change. Cheap to reverse.
- The back-off entry has no `backedOff` term. Spare slots run at the base cadence, and a pending view mark makes the page dirty, which ends back-off.

## Tests and evidence (scratch `%TEMP%\risu-b715\storesave7`)

- Trace: `trace-2093.md`.
- PC reproduction: `pc1\result.md`.
- Plan: `plan-2093.md` -> `plan-2093-r2.md`.
- Gate 1:
  - `g1-2093-opus.md`: REJECT. F1: L1 did not exercise the sweep restart.
  - `g1-2093-adv.md`: ACCEPT with AM1-AM6.
  - `g1-2093-opus-r2.md`: EDITORIAL. Re-ran L1 under a no-restart mutant: red.
- Implementation, `impl-2093-report.md`:
  - Reproducers red on base for the intended reason (R1 10 of 10), green after.
  - The store2 folder: 388 files, 10054 tests passed, 72 skipped.
  - `pnpm check`: 0 errors.
- Mutants, `mut-2093\result.md`:
  - M1-M17 and the encoder no-restart mutant killed.
  - M18 (mark-present term) survives, as predicted.
  - H1 (the hold's `!backedOff`) is #2071's known survivor.
  - The G-other guard did not kill M11 independently. The guard was then given a content mark for big, and M11 alone now fails it (re-checked at Gate 2).
- Gate 2, `g2-2093-opus.md`: APPROVE. The reviewer re-ran R1 (x4), R2, R2b, R2R, R3 and R4 red on 60e10001b and green with the fix, and the guards and L1 green on both.
- Closeout evidence (advisor AM6): a timed PC re-run of the pc1 Q1 chain, base 60e10001b vs the fix, in `pc2\result.md`. The result is recorded in the PR when the run finishes.

## Unresolved / leftovers

- Known limit (R-a, accepted at Gate 1, the #2071 kind): the base's incidental early save of a hook-invisible change at the skipped slot is gone. Such a change falls to the sliced net's existing bound: the view pass's acknowledge restarts the sweep, and no certification can skip the changed member (L1).
- Known limit (R-b, as #2071): if the debounce has not fired by the character's next verdict-point turn, that turn verdicts dirty and the character is encoded whole once.
- Known limits (Gate 2 N1, N2): no test pins that the skip leaves `lastActivityAt` alone, or the skip's place after the `unsavable`/`heldForReply` exits. Both mutants are near-equivalent.
- Known survivors: M18 (mark-present term) and H1 (the hold's `!backedOff`, #2071 E2).
- Not measured: the Note 9 rate after the fix. PC only, n as in `pc2\result.md`.
- Not investigated: C0-4, two whole passes naming B on a re-selection of A.

## Next

#2092 in its own PR (`claude/storesave8`) from origin/main once this merges, or rebased onto it. That PR carries `Agents/mc/storesave7.md` (MC-12120, MC-12121).
