STATUS: COMPLETE (grilling, MC-778; not a gate verdict)

# Grill of PLAN r1, #2699 (base 66924a127)

Read and grep only. No tests, builds or pnpm. Paths are under `src/`. `ff/` = `ts/storage/store2/fastForward/`.

## Summary
- Three items deserve a maintainer question that the plan does not ask: Q1 (Hybrid workspace writes), Q2 (the row cannot tell same-titled conversations apart), plus the plan's own OQ1.
- OQ2 is fair but marginal. None of R1 to R6 needs its own maintainer question.
- Two factual statements in the plan need correcting (F1, F2 below).
- Count: 4 question candidates (Q1, Q2, OQ1, OQ2), 2 corrections. COMPLETE for what I checked; unchecked claims are listed at the end.

## Question candidates

### Q1. A Hybrid reply that wrote workspace files still gets the reload prompt, in either tab (not in the plan)
- Situation (a): the other tab's Hybrid reply wrote or edited a file in a workspace kept in the app, and both tabs changed the conversation. No conversation row appears. This tab parks and offers a reload, which loses this tab's version.
- Situation (b): this tab's reply wrote the file. The row appears and Apply commits. The other tab, which has nothing unsaved, then parks with the reload prompt instead of updating quietly.
- Evidence: the workspace tool writes `DBState.db.utilityWorkspaces` (`ts/process/mcp/workspaceclient.ts:277`, `ts/process/utility/workspace/workspaceModel.svelte.ts:241-328`). Any peer change to that list parks the whole page before the conversation merge runs (`ff/prepare.ts:1133-1137`; also `ff/advancePrevious.ts:25-26`, `:136-137`). No planned test or live row uses a workspace (C-L3, LV1 to LV6).
- MC: MC-16340 names Utility or Hybrid conversations and MC-16343 says the other page updates quietly. I found no MC that accepts the workspace park; only the code comment states it. (Searched Maintainer-Context headings for workspace with park, tab or fast-forward; zero relevant hits. This is not proof of absence.)
- Related: after keep theirs, files this tab's dropped reply wrote stay in the workspace, with no reply that records them.
- Options: (1) not in this ticket, build later: file the workspace merge as its own issue, state the limit in the PR body; (2) include a take of a workspace list that only the peer changed; (3) never, keep the park.
- Recommended: (1), as a scope cut with a follow-up issue. The maintainer should know that "Update quietly" does not hold for file-writing Hybrid replies.

### Q2. The row names a conversation by title only
- Situation: a title is the first line of the first message (`ts/process/utility/conversations/conversationStore.ts:230-234`), so side chats, Iris imports and ordinary conversations often share one ("Hi"). The dialog then shows identical rows "Conversation: Hi". With one row, the person may not know which of several "Hi" conversations is meant. Picking mine or theirs on the wrong row drops a version.
- Evidence: plan S1 step 10 gives the label `{ kind: 'conversation', title }`. History tells conversations apart by a Side chat badge, the character name, "earlier", the update time and the workspace (`lib/Utility/ConversationHistory.svelte:75-106`, `:163-175`). Chat rows name character and chat (`ts/storage/store2/ui/peerUi.ts:206`).
- MC: MC-2028 asks for a list of records; it does not fix what names one. Not settled.
- Options: (1) title only, as planned; (2) add the character name for a side chat or import ("Conversation: {character} / {title}"), at one or two more strings in 7 locales; (3) add the last-updated time to every conversation row.
- Recommended: (2). It matches the chat rows and covers the common collision.

### OQ1 (plan's own). Forget marks on the copy
- Claim holds: suppressions match on assistant id, conversation id and text hash, left-out entries on conversation id and text hash (`ts/process/utility/assistants/memoryModel.ts:8-17`; `ts/process/utility/conversations/memoryEligibility.ts:48-53`, `:186-189`). A copy with a new id is not covered.
- MC: none settles it. It is a real question. The recommendation to carry the marks (S3) is sound.

### OQ2 (plan's own). Store page limit
- Claim holds: `MAX_PAGES` is 4096 (`ts/process/utility/conversations/conversationModel.ts:40`), 64 entries per page (`ts/storage/store2/codec/conversations.ts:20`), and the writer skips a readable conversation past the last page (`codec/conversations.ts:305-312`).
- Rare enough that the Orchestrator could ask it as a one-line confirm. Recommended: park as today (nothing is dropped silently).

## R1 to R6: none needs its own question
- R1: same as every other row; nothing to choose.
- R2: keep mine dropping the other version with no restore point is what MC-16340 and MC-2028 offer as "keep mine".
- R3: needs a separate tap in each conversation; follows from MC-16342. A known-limitation line is enough.
- R4: not a question, but the wording needs F1.
- R5: minor, accept.
- R6: scope as ruled.

## Factual corrections

### F1. R4 understates the order of events
- While the dialog is open the original is still this page's version, which already holds the imported pair, so a retry gets `exists` and writes nothing (`conversationStore.ts:443-446`; `ts/process/utility/schedules/scheduleIntake.ts:531-535`). A second copy of the reply can be written only by a retry after Apply.
- Keep theirs within the 120 s ceiling (`ts/studio/edit/saveAck.svelte.ts:32`): the commit after Apply counts as `covered` (`ts/storage/commitWait.ts:93-118`), the outbox is consumed (`scheduleIntake.ts:551-565`) and the scheduled reply is gone, as R4 says. After a timeout the record is held and a later pass imports the reply into the peer's version again, so it comes back despite "keep theirs". No content is lost in that branch. With keep both after a timeout it ends up in both.
- No question needed. It is the person's explicit choice, though the row does not say a scheduled reply is in "this tab's version".

### F2. S5 "the next send asks"
- The count limit (default 200) is asked only when a new conversation is first saved (`ts/process/utility/utilityConversation.svelte.ts:1569`, `saved === undefined`), not at the next send in an existing one. The total-size limit (default 100 MiB, `conversationLimits.ts:28`) does apply to any send, and the copy adds bytes: at the limit the next send asks to delete the oldest, or refuses with storage full (`utilityConversation.svelte.ts:1571-1601`).
- Nothing is deleted without a yes. No question needed; correct the sentence.

## Not listed (settled)
Preselection and no dismiss (MC-16341, MC-2033), which version becomes the copy and the view staying (MC-16342, MC-2034), no notice on the other page (MC-16343), delete versus edit (MC-15260, MC-15263), identical imports converging (MC-15121), waiting on a running reply (MC-15122).

## Checked and not checked
- Checked from source: the merge's two parks and the missing-unit park (`ff/conversationMerge.ts:344-357`, `:381-383`), the side-chat last-match rule (`conversations/sideChat.ts:19-33`), the OQ1 and OQ2 keys and limits, R4's intake path, `reloadOpenConversation` and `showRecordOf` leaving `assistantId` alone.
- Not checked: I3 and I4 (release revisions), S6 card and grant rows other than forget marks, R3's card mechanics, S10 cost, the reproducer claims C-R1 to C-L5.

Artifacts: this file only.
