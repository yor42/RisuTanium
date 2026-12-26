# Stage handoff: #3006, every conflict question waits for the running reply

PR #3031, branch `claude/askwait`, base `08cb5ba56`. One stage; nothing of #3006 is left for a later one.

## Decisions

- `MC-16840`, `MC-16841` (`Agents/mc/askwait.md`). `MC-16842` to `MC-16849` are unused.
- A pass that found a conflict waits while `host.conversations.replying()` is true, whatever record the conflict is about. The workspace-only condition of #2939 is gone.
- The loop reads the end condition of a merge wait itself (`Deferral.over`, `deferralAdmits` in `saveLoop.ts`). It makes no pass while the condition holds and drops the wait when it is over, without waiting for the timer. A hidden page therefore no longer repeats merge passes that cannot save.
- `setPeerWaiting('question')` is the new line, shown at once. `true` stays the old line after 30 seconds.
- In a side chat the line is a row under the header (`PeerWaitingStrip.svelte`). Over a dialog that covers the page, the note rises above it.

## Changed files

- `src/ts/storage/store2/fastForward/` (`prepare.ts`, `index.ts`, `conversationHost.ts`), `src/ts/storage/store2/saveLoop.ts`
- `src/ts/globalApi.svelte.ts`, `src/ts/stores.svelte.ts`
- `src/lib/Others/SavePopupIcon.svelte`, `src/lib/Others/PeerWaitingStrip.svelte` (new), `src/lib/SideChat/SideChatLayer.svelte`
- `store2Boot.peerWaitingQuestion` in `en.ts` and the 7 locales
- Tests: `workspaceReplyWait`, `ffDefer`, `ffConflictSend`, `ffFixtures`, `SavePopupIcon`, `SavePopupIcon.parts`, `SideChatLayer`, `SideChatNovel`, `appOverlayOrder`

No saved format changed.

## Checks

- On the base, 20 of the 37 rows of `workspaceReplyWait` and `ffDefer` fail on the defect; with the change all pass. The coder's mutants were all killed (`implA-1.md`).
- Gate 1: round 1 rejected (the line was hidden behind a side chat), round 2 editorial.
- Live check: all rows pass, with the substitutions named in `LIVE.md`.
- CI on `89e82f87d` failed in one row of `ffConflictSend`. The question after a reply now opens within milliseconds instead of about a second, and the test answered it before it had read the reply. Fixed in the test (`implA-2-tests.md`).
- Gate 2, round 1: approved for `d518ca644`. CI is green on `d518ca644`; later commits hold records only.
- Not run: a device, a built bundle.

## Open

- Known limitations are in the PR body. No follow-up issue is filed.
- Gate 2, not blocking: the idle-net gate, the peer-tick gate and the `over` of a busy wait have no test of their own. A defect in the first two costs extra passes on a hidden page, not data.

## For a later change here (#2961 part 2, #2998, #2999, #2824)

- A new kind of wait must return `over`, and `settled` must end on the same condition.
- A test that answers a question after a reply must hold the answer until it has seen the reply. The question can open before the test's next look.
