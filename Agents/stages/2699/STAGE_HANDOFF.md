# Stage handoff: #2699, a conflict row for conversations both pages changed

- Deliverable: one PR from `claude/convconflict` that closes #2699. Tier 2, critical contract. Lane A merges.
- Outcome: when two pages on one Node server changed the same Utility or Hybrid conversation, the page that saves second shows a row in the existing conflict dialog (keep mine, keep theirs, keep both) and no longer stops saving. A workspace change only the other page made is taken.
- Rulings: MC-16340 to MC-16349 in `Agents/mc/convconflict.md`. The block is used up. MC-16345 is a scope cut: workspaces both pages changed still stop the page. Follow-up #2939.
- Design: `PLAN.md` (r3 and amendment A1). `conversationMerge.ts` collects a record instead of parking, `prepare.ts` holds the workspace step and its check against the peer's tree, `advancePrevious.ts` advances workspaces. The copy of this tab's version sits directly before the original, so `findSideChatIn` still finds the original.
- Not touched: `commit.ts`, `saveLoop.ts`, `server/node/server.cjs`, `PeerConflicts.svelte`.
- Gates: Gate 1 r1 [REJECT], r2 [APPROVE] (`g1-r1.md`, `g1-r2.md`). Gate 2 r1 [APPROVE] with no findings (`g2-r1.md`); it also reviewed A1, which was written after Gate 1. CI's type check then found 10 type errors in `workspaceFastForward.test.ts`; the fix `fc176de80` changes only that test file and was re-checked, [APPROVE] (`g2-fix1.md`).
- Tests: Gate 2 reran 14 files, 545 tests, all passed; without the source change the new tests fail for the intended reasons. Live check on two pages: LV1 to LV10 passed on the dev server (`LIVE.md`).

## Open
- #2939, above.
- Test gaps Gate 2 found by mutants; it checked the behaviour of each another way: no test fails if `prepare.ts` stops reporting a removed workspace (its server connection would stay open until the reply ends, while calls are still refused), if `index.ts` stops passing the encoder's compare (only slower), or if the base digests are not armed after keep theirs or keep both.
- Not measured: the pause of the first workspace take on a large profile (R9).
- Accepted limits: R1 to R11 in `PLAN.md`. A workspace change in the same commit as a conversation that is replying here waits for that reply. The copy of a second imported Iris history can be numbered "(Copy 2)" with no "(Copy)" for that character.

## Next stage
#2939 needs a product ruling first (its issue lists the questions). Start at `workspaceStep` in `prepare.ts` and `workspacesMatch` in `codec/split.ts`; the W-R rows in `workspaceFastForward.test.ts` pin today's behaviour, W-R4 the park.
