# Stage handoff: #2939, workspaces both pages changed

- Deliverable: PR #2971 from `claude/wsconflict`, closes #2939. Tier 2, critical contract (persisted read and write of the store2 save loop). Lane A merges.
- Outcome: when two pages on one Node server both changed the Utility and Hybrid workspaces, the page that saves second merges what does not overlap and asks about the rest in the existing conflict dialog. It no longer stops saving for this. The question waits until no reply runs or is being prepared on that page.
- Rulings: MC-16540 to MC-16549 in `Agents/mc/wsconflict.md`, all product rulings. The block is used up. The scope cut MC-16345 (workspaces both pages changed stop the page) is lifted. MC-16541 was extended on 2026-12-26 ("Ask after the reply"), which narrows MC-16349 for workspace questions only.
- Design: `PLAN.md` (r3) and amendment `PLAN-A1.md`. `fastForward/workspaceMerge.ts` compares base (the acknowledged encoding), mine and theirs per workspace and per file and returns a silent step, rows or missing units. `prepare.ts` calls it and holds the wait (`waits.replies`), `index.ts` and `conversationHost.ts` tell it whether a reply runs, `advancePrevious.ts` and `codec/split.ts` advance the base, `ui/peerUi.ts` names the rows. Four new strings in `store2Boot`, in all eight locales.
- Not touched by this ticket: `commit.ts`, `saveLoop.ts`, `utilityConversation.svelte.ts`, `PeerConflicts.svelte`, `server/node/server.cjs`. No save format change.
- Gates: Gate 1 r1 [REJECT], r2 [EDITORIAL]. Gate 2 r1 [REJECT] (test gaps only), r2 [REJECT] (one unstable new test), r3 [APPROVE] for `47f782439`. Amendment A1 with its code, `0e3f13c53`: [APPROVE] for plan and code (`g2-a1.md`). Its optional test, a settings row that waits (RW10), was added after it. RW10 and the records were re-checked at `a83b5b55b`: [EDITORIAL], three wording findings, fixed (`g2-rw10.md`).
- Tests: Gate 2 also ran about 32,000 simulated merges of two and three pages and found no fault in the merge. Live check with three pages on one server: LV9 failed first and led to A1; the rows A1 touches were repeated on `6457e9142` and passed, all others passed on `d7f346e98` (`LIVE.md`). It ran on the dev server, not a production build.

## Open
- LV12, a page of version 0.1.4 beside this one, was not run: it needs a 0.1.4 web build.
- A character, settings or conversation question still stops a running reply at its next tool step. The maintainer wants them to wait too, in a later ticket: #3006.
- R14: a send that starts in the moment between the decision and the question is still stopped. Closing it needs `saveLoop.ts`.
- R15: an unanswered "Allow" question keeps the whole tab unsaved until it is answered or the reply is stopped. The only sign is the line after 30 s.
- R16: a scheduled run that ends while another reply runs can record `not-saved` after 120 s although its reply is saved later.
- While the wait lasts, a hidden tab repeats the merge pass and its 1-second timers add up until the reply ends. No wrong result was seen. Conversation waits already did this; the cause is in `saveLoop.ts`. No issue of its own: it costs work, not data. It is named in #3006, which would make it more common.
- R1 to R13 without R4 in `PLAN.md`. When one row makes several copies, the second copy stands before the first.
- This PC has no git author identity; the commits name it per command.

## Next stage
#3006. Start at `waitBlocked` in `fastForward/index.ts` and `hiddenHeldAdmits` in `saveLoop.ts`; `workspaceReplyWait.test.ts` pins the wait, `workspaceMerge.test.ts` the merge.
