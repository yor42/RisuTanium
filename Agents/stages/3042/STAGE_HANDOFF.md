# #3042 stage handoff

- PR: #3053, branch `claude/replyandroid`, Tier 1, single stage. Lane A merges.
- Decisions: none new. MC-17000 (same behaviour as character chats) and MC-1375 (a launch tap on something that is gone counts as no tap) apply. MC-17090 to MC-17099 are unused.
- Architecture: `utilityReplyNotice.ts` hears each finished Hybrid or Utility reply (#3040) and on Android posts the v2 reply notification with a `conversationId`. Kotlin gives its tap an own intent action, so it never shares the reminder's PendingIntent. `launchTarget.ts` opens it with `openReplyConversation`. `utilityOnScreen.svelte.ts` decides what is on screen and removes the notice.
- Changed files: `git diff --stat origin/main...claude/replyandroid`.
- Tests: 14 new page tests fail on the old source and pass now. Gradle JVM tests: 1391, 0 failed. CI: see the PR.
- Phone rows: ROWS.md, all 13 passed on 4108d4516.
- Gate 2: [APPROVE] on 4108d4516, no findings (GATE2.md). Afterwards only main was merged, with no shared file, and these records were added.

Known limitations
- A tap that starts the app on a saved conversation this build cannot read stays on Home instead of restoring the last character.
- A conversation id longer than 186 characters gets no system notification. Ids made by the app are short.
- A page that Android stalls while hidden would post late. #2195 saw this once with a workspace reply; it was not seen here.

Dropped: a test that the watcher runs on Android only (no visible effect if it regressed); the switch's help text says "a chat" (a copy change in 8 locales).

Next stage: none.
