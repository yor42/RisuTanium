# Stage handoff: #2990, Studio History steps that grew without bound

- Deliverable: PR #3008 from `claude/histgrow`, closes #2990. Tier 2, critical contracts (what a saved history step holds, persisted read and write, asset retention). Lane A merges.
- Outcome: a revert and a restore line save only their net change. Before, each pair of the two tripled the saved ops: the saved history was emptied at action 12 to 18 and a restore line threw `RangeError` at action 21 to 25. Asset steps grew the same way through reverts alone and are fixed too.
- Rulings: MC-16730 to MC-16733 in `Agents/mc/histgrow.md`, all product rulings. Next free: MC-16734.
- Design: the plan, the writes and the effect stay complete; only the stored and journaled ops are reduced. `netOps.ts` drops a unit directly followed by its exact inverse; all ops of one deleted item are one unit. `planRevert`, `revertStepOps` and `planRestoreWithLines` in `historyModel.ts` use it. `ownerHistory.svelte.ts` empties a visit journal whose changes are known to cancel. `removedOnboarding.ts` judges a revert by its target, also when the step holds no question op.
- No storage format change and no migration. Steps that are already too large are not rewritten.
- Gates: Gate 1 r1 [REJECT], r2 [REJECT], r3 [APPROVE]. Gate 2 r1 [APPROVE WITH CHANGES] for `67d261060`: type errors in two new tests and four comments, both corrected afterwards; no source finding.
- Tests: `netOps.test.ts` (rules), `netOps.compare.test.ts` (300 random histories against a planner that keeps every op; `RISU_NETOPS_RUNS` raises the count), `ownerHistory.netGrowth.svelte.test.ts` (growth), and cases in the objRestore, onboarding, assets and removedOnboarding tests.
- Released readers: 2,000 random histories each against the code of 0.1.4 (`5c72b686f`) and 0.1.5 (`038304591`), run outside the repository. Both read, undo and redo the new records with the same data. Gate 2 repeated this through the released services. The local tag `v0.1.4` is an old upstream tag; use the commits.

## Open
- Known limits are listed in the PR body. None loses saved data, and none has an issue.
- One mutant (M12) survives as equivalent for data.

## Next stage
None. A later change to how a revert or restore line plans its ops must keep the rule that the stored ops, applied in order, lead from the data before to the data after; `netOps.compare.test.ts` pins it.
