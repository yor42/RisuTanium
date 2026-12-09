# #1630 (T6 of #1619) stage handoff: `previousOfTree` after the first Home frame

Date 2026-12-09. Branch `claude/1630-t6`, one PR, "Closes #1630". Plan: `PLAN.md` (v3 plus the Gate 1 round 3 editorial dispositions). Decisions: MC-9910..9912 in `Agents/mc/1619-t6.md` (MC-9911 text corrected at Gate 2: the assemble-failed screen offers only Reload).

## Completed
- `previousOfTree` no longer runs inside the store2 boot. `src/ts/storage/store2/deferredPrevious.ts` holds a memoized deferred value and a lazy `SaveEncoder` facade; the compute runs once, on the first of: the task after Home's first frame (`afterFirstFrame.ts`, scheduled from `bootstrap.ts` after `loadedStore.set(true)`), the top of the save loop's first iteration (the hidden-page fallback), or any consumer that needs it sooner. No consumer gets a provisional answer.
- The save loop forces readiness at the top of every iteration, before any sweep, snapshot or pass. A late failure stops saving with reason `stored-unreadable`, one notice (`savingStoppedStoredUnreadableMessage`, 8 languages), no write, dirty marks kept.
- Residency answers after a failure per MC-9912. A `localStorage` flag holding the failed manifest key makes the next boot compute eagerly at the old position, so it reaches the existing `assemble-failed` screen (MC-9911); a good eager boot or a different stored key clears it.
- MEASURE-only marks: `store2-previousOfTree-start/-end`, `store2-previous-by-frame|-by-loop|-by-demand`, `home-first-frame`, `home-library-mount`; all under the `bootMarks.build.test.ts` guard.

## Gates
- Gate 1: opus-reviewer, [REJECT] r1 and r2 (mutant/test design), [EDITORIAL] r3. Reports in `gates/`.
- Gate 2: opus-reviewer r1 [REJECT] (notice claimed recovery options that do not exist), F2-F6 editorial; all fixed. Re-check r2 (adversarial-reviewer): approve.
- Mutants: 17 of 17 killed in a scratch copy; M-T6m is killed by T10 only.

## Unresolved / for later
- Known limitations: a non-codec late throw (programming error, OOM) also shows the unreadable notice and sets the flag; the next boot computes eagerly, succeeds and clears it. T4 does not load a module stub through the module loader. The world tests' bounds are 15 s.
- Device row A-T6-device (p0c marks, Note 9): see the PR body for whether it ran or is owed. Before data: the #1629 run on phone 2 (`%TEMP%\risu-1629\dev\run`).
- MC-9842 is unchanged: T6 does not move the repairs.
