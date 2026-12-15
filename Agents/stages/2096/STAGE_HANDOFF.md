# Stage handoff: #2096 a tail placement of a new character keeps every other view basis (single stage)

Date: 2026-12-15. Branch `claude/storesave10` on origin/main 5a35d641a. Closes #2096. Decision: MC-12160 in `Agents/mc/storesave9.md` (amends MC-9270 as amended by MC-12010). Follows #2087 (known limit, MC-12110).

## Completed

- `src/ts/storage/dbWriteHook.ts`: a `placed` mark of a kind 0 write whose index is the list's last slot after the write carries `tail: true` (a push, an append or an overwrite of the last slot). Every other placement is emitted as before.
- `src/ts/storage/characterSaveMarks.ts`: a module-level held probe (`setHeldChaIdProbe`). A `placed` mark with `tail` skips the taint only when marks are installed, a probe is set and it answers a definite "not held"; no probe, a throwing probe or a refused id taint as before. The content mark and the `judged` schedule are unchanged, so the new character is still read whole.
- `src/ts/storage/store2/saveEncoder.ts`: required member `holdsChaId(chaId)` = the acknowledged encoding holds `<chaId>#0`. Pure, never builds.
- `src/ts/storage/store2/deferredPrevious.ts`: the facade answers held (taint) before the build and after a failed build, and forwards afterwards; it never forces.
- `src/ts/storage/store2/saveLoop.ts`: sets the probe to its encoder at loop start.
- Tests: new `store2/appendTaintBasis.test.ts` (R1-R6, J1, D1, G1-G9); U1 in `dbWriteHook.svelte.test.ts`, U2 in `characterSaveMarks.test.ts`, U4 and the exempt-member row in `store2/deferredPrevious.test.ts`; `process/tests/characterPutBackQuiet.svelte.test.ts` guard G1 title qualified ("with no held probe installed").

## Cause

`markDbWrite` tainted every `placed` mark. A create pushes an untagged new character, so the window's pass reset every view basis (MC-9270), and the committing pass gave bases back only to characters it encoded: each other wide resident was encoded whole once on its next visit (#2087 findings, `Agents/Findings-2026-12-15-2087-tainted-commit-basis.md`).

## Architectural decisions

- The held judgement is made at mark time. Plan r1 made it at pass time; the Gate 1 challenge showed a net tick or a pass in flight that acknowledges the new id first re-taints the window (executed). r1's design is mutant M11, killed by R4 and R5.
- `evidenceTainted` stays the only taint flag; no new tracker field, snapshot copy or fold-back.
- Tail only: a middle-slot or front write of a new id still taints, so the occurrence-ambiguity rule is not made load-bearing.
- A push's `length` write is silent on the patched proxy (probe executed): a push yields one `placed` mark.

## Tests and evidence (scratch `%TEMP%\risu-b715\storesave9`)

- Trace `trace-2096.md`; plan `plan-2096.md` → `plan-2096-r2.md`.
- Gate 1: round 1 `g1-2096-opus.md` [EDITORIAL] and `g1-2096-adv.md` [REJECT] (pass-time judgement; J1 design); round 2 `g1-2096-opus-r2.md` [EDITORIAL].
- Implementation `impl-2096-report.md`: red first 24 failed / 171 passed on 4 files; after the change 195/195; R4, R5, J1 each 10/10 in separate processes; 13 targeted files 490 passed; svelte-check 0 errors.
- Gate 2 `g2-2096-opus.md` [EDITORIAL]: reproducers re-run red on 5a35d641a; all 12 plan mutants killed (M11 5/5); 3 of the reviewer's own 6 mutants killed, 3 equivalent; 18 suites 845 passed. Findings 1-2 (doc comments) applied here; finding 3 (name the last-slot overwrite) applied in MC-12160.

## Unresolved / leftovers

- D1 pins MC-9270's accepted residual: hook-invisible drift on a resident in a create window is healed by the next non-view pass or the idle net, not by the view visit.
- M10 (a third taint reader left reading `evidenceTainted` alone) is moot in r2: there is one flag.
- Not measured on the PC MEASURE build or the Note 9; a C3 rerun of the #2087 recipe should read `basisCommitDrop().commits` 0. Optional, perf bars are soft (MC-7895).

## Next

None for this ticket. Lane A folds MC-12160.
