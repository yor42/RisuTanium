# Stage handoff: #2098 the selection effect forgets the previous selection when nothing is selected (single stage)

Date: 2026-12-15. Branch `claude/storesave9`, planned and implemented on d82118488 (PR #2100 head, #2092), rebased onto origin/main after #2100 merged. Closes #2098. Decision: MC-12120 (`Agents/mc/storesave7.md`); no new MC entry.

## Completed

- 6b-front (`src/ts/storage/dbChangeEffects.svelte.ts`): the branch that finds no character selected also sets `frontPrevious = null`. The next run that finds a character then notes nothing (`none`), as the first selection after a boot at -1 already does, and 6b-char's own note (a selection change is `view`) decides the evidence. Home, then the same character, now gives the same evidence as a direct switch A → X: the character is written from its acknowledged entry when it holds a view basis, not encoded whole. A throwing read leaves the signal and the tuple as they were.
- Tests:
  - `store2/saveLoopHomeFront.test.ts`: guard G2 becomes reproducer R8; new R8b, R9, G7-G10, G12, G13, B1.
  - `store2/restoreBasisPutBack.test.ts`: R10 (Home, put-back, re-select; asserts only the passes the re-selection's marks ask for, not net passes).
  - `chatFamilyThrows.svelte.test.ts`: E1-E6 (the evidence 6b-front and 6b-char note, including throwing reads).

## Cause

6b-front wrote `frontPrevious` only when a character was selected. After Home, re-selecting the same character compared against its pre-Home tuple, found it identical, and noted `content` with no part, so the character was read whole once.

## Architectural decisions

- D1: `null`, not a tuple with selection -1. Both Gate 1 reviewers accepted it.
- Home → put-back → re-select is changed by this fix (`changeChar` restores before it selects): it becomes a view-only write. Executed safe (stored equals live) and pinned by R10.
- Known limitation: G13 asserts `lastInteraction` and `personality`, not a deep equality of the stored character; sufficient for its fixture.

## Tests and evidence (scratch `%TEMP%\risu-b715\storesave9`)

- Session trace `sizing-2098.md`; plan `plan-2098.md` → `plan-2098-r2.md` → `plan-2098-r3.md`.
- Gate 1: round 1 `g1-2098-opus.md` [REJECT] and `g1-2098-adv.md` ACCEPT with amendments (both: the put-back path is changed); round 2 `g1-2098-opus-r2.md` [REJECT] (R10 net pass, R8b flushSync); round 3 `g1-2098-opus-r3.md` [EDITORIAL].
- Implementation `impl-2098-report.md`: 7 reproducers red on d82118488 for the intended reason, green after; R8, R8b and R10 10/10 in separate processes; 10 targeted files, 465 tests green; svelte-check 0 errors.
- Gate 2: `g2-2098-opus.md` [REJECT] (F1: G12 did not order a failed Home pass before the re-selection; F2/F3 wording), mutants M1-M6 all killed by the reviewer's own runs. Remediation by the session; re-check `g2-2098-recheck.md` [EDITORIAL] (G12 3/3 on fix and base, killed 3/3 by M6); its header wording item R1 is applied here.

## Unresolved / leftovers

- Not measured on the PC MEASURE build or the Note 9: the defect and fix are pinned by real-loop reproducers; a device run would not change the verdict.
- #2092's K1/K2 limitations are unchanged.

## Next

None for this ticket.
