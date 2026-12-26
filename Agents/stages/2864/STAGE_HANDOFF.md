# #2864: removed onboarding questions and options in Deleted items

PR: the one from branch `claude/studioq2` that closes #2864. #2910, the other ticket of this session, merged as PR #2950. This is the only stage of #2864.

## Decisions
- MC-16330 to MC-16339 (`Agents/mc/studioq.md`) and MC-16600 (`Agents/mc/studioq2.md`).
- The list is computed from the applied steps (`removedOnboardingOf`). Nothing is stored, so the history format is unchanged.
- Options are listed only for a question whose id is present and not shared, in the live list and in every saved list.
- `stillOut` decides whether an option is still missing by its state after each later step. For a restored question it takes the state at the step that removed it.
- After a revert or a restore line, the walk continues from the newest matching earlier list (`wentBackTo`).

## Files
- `src/ts/studio/history/removedOnboarding.ts` (new): the derivation.
- `src/ts/studio/history/historyModel.ts`: `planRestoreOnboarding`, used by `planRestoreDeleted` for an id that no stored item has.
- `src/ts/studio/edit/objListCopy.ts`: `removedOnboardingPreview`, the row text.
- `src/lib/Studio/StudioHistoryPanel.svelte`: merges the derived rows with the stored ones by time.
- `src/lang/*`: `charOnboardingOptionN`.
- Tests: `removedOnboarding.test.ts`, `StudioHistoryPanel.onboardingRemoved.svelte.test.ts` (new); `objListCopy.test.ts`, `StudioOnboardingForm.svelte.test.ts` (changed).

## Checks
- 35 reproducers fail on the base and pass with the change. All planned mutants were killed by the tests named for them.
- The released 0.1.4 code loads a history with these restores and undoes one. 0.1.3 finds it unreadable, as it does any history with an onboarding step.
- Gate 2: rejected twice (an option already back in the form was still listed; then type errors), approved in the third round. That round also type-checked the changed `.ts` files and the panel with the compiler, without errors.
- `svelte-check` and the full test run were done by CI only; this PC never had the free memory for them.
- No device run: the change has no native part and the panel's rows are the existing ones.

## Open
- Accepted limits: the PR's "Known limits".
- Older code, not changed here: a restore line can throw `RangeError` in `planRestoreWithLines` (`lineOps.push(...)`) after many mixed reverts and restore lines in one visit. It throws while planning, before anything is written. The follow-up issue is linked in the PR.

## Next
Nothing further for #2864. A later change that writes onboarding lists through a new kind of step must be handled in `removedOnboarding.ts`, or its removals will not be listed.
