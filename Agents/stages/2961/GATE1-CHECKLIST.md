# #2961: Gate 1 result and checklist

Gate 1 round 1 rejected plan r2 (`GATE1-R1.md`). Round 2 passed plan r3 (`PLAN.md`) with six editorial remarks (`GATE1-R2.md`). They amend the plan as follows; where they differ from `PLAN.md`, this list wins.

## PR 1 (reader)

1. (C2) Mutant M20 reads: the item rule is recursive and checks the depth only after the descent.
2. (C3) `resolveAlt` and `firstUnresolved` also take the optional `idOf` argument, so R17 can force two items under one id through assembly.
3. (C4) All four casts of a parsed type 25 body use the new union: `assembleChatEntry`, `bodyCountMismatch`, `leafFallback.ts` and `classifyRtbUnitAlone` (`rtb/unitCheck.ts`, added to the file table).
4. (C6) `resolveAlt` puts the lists back into a shallow copy of the record, its `mem` and the store. Only pool items go through `toPlainJson`. A record whose other fields are nested very deep must not throw.
5. (C6) `checkAltMemory` maps the index from `firstUnresolved` to the right Ref, also when a damaged record unit before it has no body. A test covers this.
6. (C6) `characterPutBack.ts` is in `src/ts/process/memory/`.

## PR 2 (writer)

7. (C1) Fix taken, so the borderline label needs no arbiter. For a converted character `weighPlain` also adds 64 bytes for each own key of an object with more than 1,000 keys. W22 gets a case with 1,500 script variables that fails without this term.
8. (C5) Step 1 of "Choice of form" stops at the first list that qualifies, so an unconverted chat reaches the probe without checking the rest. The writer's cost of the item rule (15 to 43 ms per encode in the extreme chat) is stated in the PR.
