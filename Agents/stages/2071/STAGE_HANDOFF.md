# Stage handoff: #2071 re-entry of a put-back character (single stage)

Date: 2026-12-14. Branch `claude/storesave4` from origin/main 23c2194ea. Closes #2071. Parent: #2030 (PR #2073, MC-11860). Sibling next: #2072 (branch `claude/storesave5`).

## Completed

- `runStore2SaveLoop` (`src/ts/storage/store2/saveLoop.ts`), `netDecision`: a resident's verdict-point turn is held once (`markHeld`) while the live tracker holds trusted view-only evidence for it, so its pending view-marked pass runs first. The next verdict-point turn always verdicts. A held turn sets no clean clock and hands its slot to `spareSlot` as a clock skip does. `markHeld` is pruned with the clean clocks.
- Tests: B14 in `saveLoopNetBackstop.test.ts` (R1, R1R reproducers; guards G1-G11), T-B13 in `restoreBasisPutBack.test.ts` (R2, R3 reproducers through the real hook, port and restore with a sequenced clock; guard G12; production-shaped x with its own `firstMsgIndex`).

## Cause

A put-back character has no clean clock (the prune drops it while the character is a stub). On re-entry `changeChar` writes `lastInteraction` (a view mark whose 500 ms debounce is pending). If an idle-net slot for that character falls inside the debounce, the verdict is dirty on `lastInteraction` alone and the tick encodes the character whole (1.1-1.4 s on the wide fixtures). `viewEntryOf` is never consulted on a tick; the basis is not the cause.

## Architectural decisions

- Mechanism P (loop-only) over a restore claim (round 1, rejected: wrapper and claim-lifetime defects) and over deferring a view-state-only dirty or a view-only tick (both need a body read or change the tick shape).
- Bound: each judgement the base would make is delayed by at most one of that resident's verdict-point turns. Every doubtful state (hidden, backed off, tainted, untrusted hook, content evidence, owed whole turn, a turn right after a hold) verdicts as on base.
- No persisted format, digest, encoder, residency or commit-order change. Cheap to reverse.

## Tests and evidence (scratch `%TEMP%\risu-b715\storesave4`)

- Reproducers red on 23c2194ea, green after: R1, R1R (B14), T-B13 R2-a, R2-b, R3 (10 of 10 runs each side; phase 1 at most 94 ms). Gate 2 reproduced red on base independently (6 failing tests on base, 55/55 on the fix).
- Targeted: store2 folder plus named suites, 384 files / 10025 tests green; `pnpm check` 0 errors (`impl-report.md`).
- Mutants: 13/13 killed (`mut\result.md`).
- Gates: trace `trace-report.md`; plan `plan.md` -> `plan-r2.md` -> `plan-r3.md` + `plan-r3-errata.md`; Gate 1 `g1-opus.md` (REJECT), `g1-opus-r2.md` (REJECT), `g1-opus-r3.md` (REJECT), advisor `adv-esc.md`, probe `probe-report.md`, `g1-opus-r4.md` (EDITORIAL); Gate 2 `g2-opus.md` (EDITORIAL: E1 test title and E3 doc wording fixed; E2 known limit below).
- PC (`pc\result.md`, production MEASURE build, Node server store, synthetic Wide Chats B, 1x, B0 = 23c2194ea vs B1 = fix): 17 valid re-entries per build; no tick encoded the re-entered character on either build, every view pass view-only (8-58 ms, 0 characters). The race window was not hit on either build, so the hold itself was not exercised on the PC. `why-result.md`: nothing between 36b1b8334 and 23c2194ea removed the race; the #2030 rows hit it because a cadence slot fell due during the 0.48 s selection block and ran as the thread freed. On main the block is 0.20-0.28 s, so the hit is rarer but possible (verdict B), and likelier on slower devices with a longer selection block.

## Unresolved / leftovers

- Known limit (Gate 2 E2): no test guards the hold's `!backedOff` term (its mutant survives). Without it a backed-off turn could hold; nothing is lost, only a further delay.
- Known limit (Gate 1 N2): a long-resident wide character re-selected mid-sweep may still be served by its own open sweep on the held turn and ticked whole, as on base.
- Residual: if view marks keep restarting the debounce until the character's next verdict-point turn, that turn verdicts dirty and the whole tick happens once (the bound working).
- Not measured: the hold on a real device (race not hit on PC), Note 9, 4x.
- For #2072: `makeCharacter` fixtures lack `firstMsgIndex`, so their core is split and can never hold a view basis; reproducers must use production-shaped characters. If #2072 changes what makes a view mark trusted (`marksOf`), update the hold predicate in the same PR.

## Next

#2072 in its own PR (`claude/storesave5`) from origin/main after this merges or rebased onto it.
