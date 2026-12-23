# Stage handoff: UI-2 (#2648), Iris v2 create and delete cards, trash Undo toast and limit rows

## Completed
- PR from `claude/iriui2` off origin/main 3f69536fc (origin/main 4ef62cebb merged in, no conflicts); `Closes #2648`, refs #2375, #2377. Tier 2, changed contract: asset-lifecycle (the trash write of the new create Undo).
- Plan: `Agents/stages/2648/PLAN.md` (designer revision 2 plus the binding "Gate 1 round 2 editorial corrections"); revision 1 kept as `PLAN-r1.md` for styling, copy and device rows.
- Gate 1 (opus-reviewer): r1 [REJECT] (S1 MC-15572 untested; S2 the reactive row ran on a non-reactive DBState mock), r2 [EDITORIAL] (E1-E4, applied by the orchestrator). Reports `gate/g1-r1.md`, `gate/g1-r2.md`.
- Implementation: sonnet-coder (`gate/impl-1.md`), translator for the 7 locales; the orchestrator restored CRLF on the translator's new lines.
- Gate 2 (opus-reviewer, fresh): [APPROVE], `gate/g2-r1.md`.

## Rulings (Agents/mc/iriui2.md)
- MC-15570 (product ruling): an applied create card shows the trash Undo toast; Undo moves the created character to the trash through the existing trash path.
- MC-15571 (product ruling): UI-1 advisory A2 (an E9 "Allow for this conversation" grant after a side-chat clear still reads X) stays as built; known limitation.
- MC-15572 (product ruling): the create Undo trashes even while the character is open or busy (work stopped, deselected), as the library trash does.
- MC-15573 (scope cut): no busy line on the delete card; follow-up #2766.

## Architecture
- New leaf `src/ts/iris/irisLifecycleState.ts` (`lifecycleSubjectState`): live state of a decided lifecycle subject (listed, trashed, gone), narrowed on `target.k === 'character'`.
- `libraryUndo.ts`: `createdUndoAction` resolves the slot by the created chaId at Undo time and calls `trashCharacterBySlot`; already trashed or gone gives `createUndoGone`, twin, hidden or a throw gives `createUndoFailed`; no second toast.
- `irisCardApply.ts`: the create apply posts one Undo toast after the library write (E5's outcome-first order unchanged). `irisCardNote.ts`: the decided text names a restored delete or a trashed create.
- Visuals in `IrisLifecycleCard.svelte`, `IrisTurnCards.svelte`, `IrisLimitsSetting.svelte`: theme tokens only, draculared destructive frame, escaped proposed text (I10), `aria-invalid`/`aria-describedby` on the limit rows.
- 8 new `iris.*` keys and 2 reworded limit labels, all 8 locales.

## Tests
- Red before green per R row (coder; Gate 2 reproduced base-red: 11 intended-defect failures). 23 plan mutants killed in scratch; Gate 2 reran key mutants (M15 among them) in scratch.
- Gate 2 run: `pnpm check` 0 errors (9 existing warnings); targeted 51 files / 1046 tests pass; broad importer set 272 of 273 files, the one failure `SideChatLayer` T11 (`vi.waitFor` 1 s under load) passes alone.

## Unresolved / owed
- Owed Note 9 device rows D1-D6 (synthetic data, playground rules, device-runner): see the PR body and `PLAN-r1.md` "Device rows owed" plus `PLAN.md` D6.
- Known limitation MC-15571 (A2).
- Leftovers filed: #2766 (busy line, MC-15573), #2769 (stub counts, E5 R3), #2770 (read-only Apply silent, E5 R7), #2771 ("Unnamed" after a permanent delete).
- E6 #2645 runs in parallel on `irisCardApply.ts` (`HybridCardDeps`), `IrisTurnCards.svelte` (live-owned branch, `{#each}` key), `irisCardNote.ts` and `src/lang`: the later PR rebases; `lifecycleSubjectState` already narrows on the target kind.

## Next
- Lane A merges. Any head pushed after Gate 2 gets a fresh independent re-check and a message to lane A.
