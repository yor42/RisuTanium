# Stage handoff: #2092 the selection effect reports what it fronts, and the snapshot drops the sticky front when nothing is selected (single stage)

Date: 2026-12-15. Branch `claude/storesave8`, planned and implemented on origin/main 60e10001b, rebased onto 0ea90b330 (#2099, #2093) before push. Closes #2092. Evidence: `Agents/Findings-2026-12-15-storesave-device-measure.md` (S1). Sibling: #2093 (PR #2099, merged). Decisions: MC-12120, MC-12121 in `Agents/mc/storesave7.md`.

## Completed

- `toSaveType.fronted` (`src/ts/storage/risuSave.ts`): an optional live-tracker-only field. It holds the raw `chaId` the selection effect last read as selected, `null` when that read found no character, and is absent before the first completed read. It is never copied into a snapshot and never folded back.
- 6b-front (`src/ts/storage/dbChangeEffects.svelte.ts`): writes `fronted` inside its existing `try`, after the read.
- `takeStore2Snapshot` (`src/ts/storage/store2/saveLoop.ts`): when `fronted === null` and no run in `tracker.covers` is live, the trim keeps no sticky front. `toSave` is copied before the trim, so every mark still saves in its own window.
- `mergeUnsavedChanges` (`src/ts/globalApi.svelte.ts`): comment only, naming `fronted` among the fields never folded back.
- Tests:
  - new `store2/saveLoopHomeFront.test.ts`: R1-R7, R3b, G1-G6, U5b. Uses the real save loop, effects and hook.
  - new `store2/snapshotFrontSignal.test.ts`: unit rows U1-U6 on `takeStore2Snapshot`.
  - `chatFamilyThrows.svelte.test.ts`: S1, S2 (the signal under a throwing read).
  - `store2/unchangedTaintBasis.test.ts`: R1, R2 and J1 adapted (below).

## Cause

`takeStore2Snapshot` always kept `tracker.character[0]` as the next window's sticky front. After Home, or at boot with selection -1, no tree is behind that id, so `stickyCarried` can never carry it. It was read whole at every marked pass until the next selection. PC reproduction: 5 of 6 Home re-entries (`%TEMP%\risu-b715\storesave7\pc1\result.md`, Q2). A put-back alone did not reproduce it; Home did.

## Architectural decisions

- The signal is a plain field on the live tracker, written by 6b-front. Absence means never reported, and keeps base behaviour.
- The live-run veto keeps base behaviour if a stale `null` meets a live run (6b-front aborted after Home → A). In normal operation `null` implies no live run.
- `frontLeft` (plan r1) was not shipped. The Home → same-character case is ticket #2098 (MC-12120). This PR closes OQ2 (MC-12121).
- unchangedTaintBasis R1/R2/J1: their setup relied on the defect (resident `a` stayed the sticky front at selection -1). They now select `a` through the switch producer. The view-only edit of the selected `a` is a `chatPage` change, and the saved-value assertion is on `chatPage`. G1-G3, J2 and ATK keep the old setup. Gate 2 accepted this by execution: a give-back mutant in `settleUnchanged` fails the adapted rows.

## Tests and evidence (scratch `%TEMP%\risu-b715\storesave7`)

- Trace: `trace-2092.md`.
- Plan: `plan-2092.md` → `plan-2092-r2.md`.
- Gate 1:
  - `g1-2092-opus.md`: EDITORIAL.
  - `g1-2092-adv.md`: ACCEPT with amendments.
  - `g1-2092-opus-r2.md`: EDITORIAL, E1-E4.
- Implementation, `impl-2092-result.md`:
  - 11 reproducers red on 60e10001b for the intended reason (reads of X or Y = 1, expected 0), green after.
  - Targeted set: 17 files, 846 tests green.
  - svelte-check: 0 errors.
- Mutants, `mut-2092\result.md`: 16 of 16 variants of M1-M13 killed. U6 was then made discriminating (Gate 2 F2), and M13 now fails U6 alone (re-run by the session).
- Gate 2, `g2-2092-opus.md`: EDITORIAL. F1 (S2 label), F2 (U6 live run removed) and F3 (header reflow) are applied in this PR.

## Unresolved / leftovers

- Known limitation (K2): after Home, or on the first selection after a boot at -1, if 6b-front and 6b-char both abort, a stale `null` with no live run leaves the new selection unsticky. Its changes are left to the write hook and the idle-net verdict, which is MC-11720's accepted fail-safe.
- Known exposure (K1, the MC-11488/MC-11570 class): a hook-invisible or hook-error write to a deselected character after the Home window waits for the idle net's verdict at that character's turn, which is the same exposure as after a direct X → A switch on base.
- #2098 (OQ1, Home → same character) is a separate ticket.
- Not measured on Note 9.
- Incident: during implementation, one local verification command ran the whole suite through a bad filter (no repository effect). Its failures were load timeouts, apart from the unchangedTaintBasis rows above.

## Next

None for this ticket. Lane A folds MC-12120 and MC-12121.
