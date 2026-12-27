# #3040 stage handoff

- PR: #3049, branch `claude/replyclick`, Tier 1, single stage. Lane A merges.
- Decisions: MC-17000 to MC-17002 (`Agents/mc/replyclick.md`); MC-1374 and MC-1376 apply to the click. MC-17003 to MC-17009 are unused.
- Architecture: the click reuses the Android tap path (`openNoticeChat` in `launchTarget.ts`). `App.svelte` hands the opener to `replyNotice.ts`, because a direct import breaks `memoryBoundary` (PLAN.md, Amendment 1). The engine reports a finished Hybrid or Utility reply through the import-free `utilityReplyEnd.ts`; `utilityReplyNotice.ts` decides whether the conversation is on screen and posts the notice.
- Changed files: `git diff --stat origin/main...claude/replyclick`.
- Tests: the coder ran 60 affected files, 1560 tests, passed; base and mutant runs failed as intended. The four files changed by the fix: 98 tests passed. Windows rows: ROWS.md. CI: see the PR.
- Gate 2: round 1 [REJECT] (five type errors in tests; GATE2-round1.md), round 2 [EDITORIAL], no blocker (GATE2-round2.md). The controller lists the round 2 dispatch as failed because `finish` was first called without a status; the report is the evidence.

Known limitations
- A Hybrid or Utility click closes the manager; text typed in a manager form that is not saved yet is lost. The waiting-question notice already does this.
- A character click while the side-chat or Quick Chat compact layer is open opens the chat under the layer.
- An older Utility notice clicked while the compact view shows another conversation opens inside the compact view.
- A plain-text view that hides the Utility screen gets no notice.
- A minimized or tray window counts as visible (#2580), so the reply of the chat that is open there posts no notice.

Next stage: none here. Leftover: #3042 (the same notice on Android).
