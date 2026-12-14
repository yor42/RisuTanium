# Stage handoff: #2072 unchanged tainted pass gives back its re-proved view bases (single stage)

Date: 2026-12-14. Branch `claude/storesave5` from origin/main 5ae3ad23e (includes #2071, PR #2085). Closes #2072. Parent: #2030 (MC-11861). Ruling: MC-12010 (`Agents/mc/storesave4.md`, amends MC-9270).

## Completed

- `saveEncoder.ts` `plan()`: a plan made with `viewBasisReset` remembers the basis its own reset took (`prior`) and the set the reset made (the token). New `SavePlan.settleUnchanged()`: when the token is still the live set and the scoped plan is unchanged, every character this plan encoded whole with an unsplit core that is also in `prior` gets its view basis back. It only adds; any later reset, acknowledgement, adoption or pending attempt replaces the set and voids the give-back.
- `saveLoop.ts`: the unchanged exit (`plan.unchanged && !forced && !saveMine`) calls `plan.settleUnchanged()` before it returns.
- `savePassMeter.ts`: a MEASURE-only tally of bases taken by taint resets and given back.
- Tests: `saveEncoder.test.ts` (E1-E8, P1, P2, N1), `unchangedTaintBasis.test.ts` (loop level R1, R2, G1-G3, ATK1-3, J1, J2), `basisGiveBackMeter.test.ts` (A4 diagnostics). Reproducers use production-shaped characters with their own `firstMsgIndex`.

## Architectural decisions

- Option (a) give-back over option (b) deferring the reset: the probe executed (b) and it lost an unmarked chat change.
- Scope limiter `scoped.basis ∩ prior`: the pass restores only what its own reset took, so no basis is created that did not exist (the "no acknowledge, no basis" rule for foreign encodings holds).
- Token instead of re-checking `pending`/`previous` (advisor A1): the set's identity changes on every replacement.
- No persisted format, digest, manifest or write-order change.

## Tests and evidence (scratch `%TEMP%\risu-b715\storesave5`)

- Probe: `probe-packet.md` (reproducer red on main, option (a) green, option (b) loss reproduced).
- Reproducers red on 5ae3ad23e for the intended reason, green after (`impl-report.md`); store2 folder 386 files / 10025 tests green; `pnpm check` 0 errors.
- Mutants (`mut\result.md`): 12 killed, 1 equivalent, 1 survived (X3, below).
- Gates: plan `plan.md` -> `plan-r2.md`; Gate 1 `g1-opus.md` (EDITORIAL) and `g1-adv.md` (ACCEPT with A1-A6); Gate 2 `g2-opus.md` (EDITORIAL; F2 fixed in the meter test header and an import space).

## Unresolved / leftovers

- Known limit (Gate 2 F1): J1/J2 do not drive #2071's `markHeld` hold; the joint case is covered by composition with T-B13.
- Known limit (Gate 2 F3): the A4 counter sizes only the unchanged-exit give-back; committing tainted passes are not counted.
- Known limit (mutant X3): nothing pins that the forced/saveMine commit path does not settle. Gate 2 judged it equivalent: a commit's `acknowledge` replaces the set.
- Out of scope (plan-r2): a tainted pass that COMMITS still drops the bases of carried residents it did not encode (the taint's protection); the restore-grant overwrite at acknowledge (performance only). Neither has a ticket yet.
- Not measured: PC or device (perf bars soft, MC-7895).

## Next

Nothing further in #2072 once the PR merges.
